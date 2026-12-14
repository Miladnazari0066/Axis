import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDataCheckString,
  bytesToHex,
  computeTelegramInitDataHash,
  extractRawInitDataFromRequest,
  parseAdminTelegramIds,
  TelegramAuthError,
  timingSafeEqualBytes,
  timingSafeEqualString,
  verifyTelegramInitData,
} from '../functions/_shared/telegramAuth.ts';

const TEST_BOT_TOKEN = '123456789:TEST_ONLY_SYNTHETIC_BOT_TOKEN_NOT_REAL';

async function buildSignedInitData(
  fields: Record<string, string>,
  botToken = TEST_BOT_TOKEN
): Promise<string> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) {
    params.set(k, v);
  }
  const dcs = buildDataCheckString(params);
  const hashBytes = await computeTelegramInitDataHash(dcs, botToken);
  params.set('hash', bytesToHex(hashBytes));
  return params.toString();
}

describe('Telegram initData cryptographic verification', () => {
  it('accepts valid HMAC-SHA256 signed initData and extracts verified user identity', async () => {
    const nowMs = 1_760_000_000_000;
    const authDateSec = Math.floor(nowMs / 1000) - 30;
    const rawInitData = await buildSignedInitData({
      auth_date: String(authDateSec),
      query_id: 'AAEAAAE_test_query',
      user: JSON.stringify({
        id: 77889900,
        username: 'axis_tester',
        first_name: 'تست',
      }),
    });

    const verified = await verifyTelegramInitData(rawInitData, TEST_BOT_TOKEN, {
      nowMs,
      maxAgeSeconds: 3600,
    });

    assert.equal(verified.user.id, 77889900);
    assert.equal(verified.user.username, 'axis_tester');
    assert.equal(verified.user.first_name, 'تست');
    assert.equal(verified.authDateSec, authDateSec);
    assert.equal(verified.queryId, 'AAEAAAE_test_query');
  });

  it('rejects initData signed with a different bot token (forged signature)', async () => {
    const nowMs = 1_760_000_000_000;
    const rawInitData = await buildSignedInitData(
      {
        auth_date: String(Math.floor(nowMs / 1000) - 10),
        user: JSON.stringify({ id: 10001, first_name: 'User' }),
      },
      '999999999:DIFFERENT_BOT_TOKEN'
    );

    await assert.rejects(
      () => verifyTelegramInitData(rawInitData, TEST_BOT_TOKEN, { nowMs }),
      (err: unknown) =>
        err instanceof TelegramAuthError &&
        err.code === 'INVALID_SIGNATURE' &&
        err.status === 401
    );
  });

  it('rejects tampered user.id even when original hash is preserved', async () => {
    const nowMs = 1_760_000_000_000;
    const validInitData = await buildSignedInitData({
      auth_date: String(Math.floor(nowMs / 1000) - 10),
      user: JSON.stringify({ id: 10001, first_name: 'Legit' }),
    });

    const tamperedParams = new URLSearchParams(validInitData);
    tamperedParams.set('user', JSON.stringify({ id: 99999, first_name: 'Attacker' }));

    await assert.rejects(
      () => verifyTelegramInitData(tamperedParams.toString(), TEST_BOT_TOKEN, { nowMs }),
      (err: unknown) =>
        err instanceof TelegramAuthError &&
        err.code === 'INVALID_SIGNATURE' &&
        err.status === 401
    );
  });

  it('rejects expired auth_date outside maxAgeSeconds window', async () => {
    const nowMs = 1_760_000_000_000;
    const staleAuthDate = Math.floor(nowMs / 1000) - 7200;
    const rawInitData = await buildSignedInitData({
      auth_date: String(staleAuthDate),
      user: JSON.stringify({ id: 10002 }),
    });

    await assert.rejects(
      () =>
        verifyTelegramInitData(rawInitData, TEST_BOT_TOKEN, {
          nowMs,
          maxAgeSeconds: 3600,
        }),
      (err: unknown) =>
        err instanceof TelegramAuthError &&
        err.code === 'EXPIRED_INIT_DATA' &&
        err.status === 401
    );
  });

  it('rejects future-skewed auth_date beyond tolerance', async () => {
    const nowMs = 1_760_000_000_000;
    const futureAuthDate = Math.floor(nowMs / 1000) + 600;
    const rawInitData = await buildSignedInitData({
      auth_date: String(futureAuthDate),
      user: JSON.stringify({ id: 10003 }),
    });

    await assert.rejects(
      () =>
        verifyTelegramInitData(rawInitData, TEST_BOT_TOKEN, {
          nowMs,
          maxFutureSkewSeconds: 120,
        }),
      (err: unknown) =>
        err instanceof TelegramAuthError &&
        err.code === 'INVALID_INIT_DATA' &&
        err.status === 401
    );
  });

  it('rejects missing initData, missing hash, and missing user payload', async () => {
    await assert.rejects(
      () => verifyTelegramInitData('', TEST_BOT_TOKEN),
      (err: unknown) => err instanceof TelegramAuthError && err.code === 'MISSING_INIT_DATA'
    );

    await assert.rejects(
      () => verifyTelegramInitData('auth_date=1760000000&user=%7B%22id%22%3A1%7D', TEST_BOT_TOKEN),
      (err: unknown) => err instanceof TelegramAuthError && err.code === 'INVALID_INIT_DATA'
    );

    const nowMs = 1_760_000_000_000;
    const noUserInitData = await buildSignedInitData({
      auth_date: String(Math.floor(nowMs / 1000)),
    });
    await assert.rejects(
      () => verifyTelegramInitData(noUserInitData, TEST_BOT_TOKEN, { nowMs }),
      (err: unknown) => err instanceof TelegramAuthError && err.code === 'MISSING_USER'
    );
  });

  it('fails closed with 500 when server bot token is missing', async () => {
    await assert.rejects(
      () => verifyTelegramInitData('auth_date=1&hash=abc', ''),
      (err: unknown) =>
        err instanceof TelegramAuthError &&
        err.code === 'SERVER_MISCONFIGURED' &&
        err.status === 500
    );
  });
});

describe('Request extraction, constant-time comparison, and admin ID parsing', () => {
  it('extracts initData from x-telegram-init-data header or Authorization tma scheme', () => {
    const req1 = new Request('https://example.test/fn', {
      headers: { 'x-telegram-init-data': 'auth_date=1&hash=aa' },
    });
    assert.equal(extractRawInitDataFromRequest(req1), 'auth_date=1&hash=aa');

    const req2 = new Request('https://example.test/fn', {
      headers: { authorization: 'tma auth_date=2&hash=bb' },
    });
    assert.equal(extractRawInitDataFromRequest(req2), 'auth_date=2&hash=bb');

    const req3 = new Request('https://example.test/fn', {
      headers: { authorization: 'Bearer some-other-token' },
    });
    assert.equal(extractRawInitDataFromRequest(req3), '');
  });

  it('compares byte arrays and strings in constant time', () => {
    assert.equal(timingSafeEqualBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3])), true);
    assert.equal(timingSafeEqualBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4])), false);
    assert.equal(timingSafeEqualBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3])), false);

    assert.equal(timingSafeEqualString('secret-token', 'secret-token'), true);
    assert.equal(timingSafeEqualString('secret-token', 'secret-tokeN'), false);
    assert.equal(timingSafeEqualString('short', 'longer-secret'), false);
  });

  it('parses only valid positive integer admin IDs from comma-separated secret', () => {
    const ids = parseAdminTelegramIds(' 1001, 2002 , invalid, -5, 0, 3.14, 3003 ');
    assert.deepEqual([...ids], [1001, 2002, 3003]);
    assert.equal(parseAdminTelegramIds(undefined).size, 0);
  });
});
