import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  type EnvReader,
  MissingConfigError,
  readAdminMaxInitDataAgeSeconds,
  readSupabaseConnectionConfig,
} from '../functions/_shared/envConfig.ts';
import {
  handleActivateTrial,
  handleAdminActivateSubscription,
  handleExpireSubscriptions,
  handleSubscriptionStatus,
  handleVerifyAccess,
  handleVerifyTelegramAuth,
  type HandlerDependencies,
  type ServerSecurityLogger,
} from '../functions/_shared/handlers.ts';
import { DAY_MS } from '../functions/_shared/subscriptionDomain.ts';
import {
  buildDataCheckString,
  bytesToHex,
  computeTelegramInitDataHash,
} from '../functions/_shared/telegramAuth.ts';
import { InMemorySubscriptionStore } from './inMemoryStore.ts';

const SYNTHETIC_BOT_TOKEN = '111222333:SYNTHETIC_LOCAL_TEST_TOKEN_ONLY';
const SYNTHETIC_ADMIN_ID = 900001;
const SYNTHETIC_ADMIN_SECRET = 'synthetic-local-admin-secret-value';
const SYNTHETIC_CRON_SECRET = 'synthetic-local-cron-secret-value';
const ALLOWED_ORIGIN = 'https://miladnazari0066.github.io';

function makeEnv(values: Record<string, string | undefined>): EnvReader {
  return {
    get: (name: string) => values[name],
  };
}

function makeFullTestEnv(overrides: Record<string, string | undefined> = {}): EnvReader {
  return makeEnv({
    SUPABASE_URL: 'http://127.0.0.1:54321',
    SUPABASE_SERVICE_ROLE_KEY: 'synthetic-local-service-role-key',
    TELEGRAM_BOT_TOKEN: SYNTHETIC_BOT_TOKEN,
    ADMIN_TELEGRAM_IDS: String(SYNTHETIC_ADMIN_ID),
    CRON_SECRET: SYNTHETIC_CRON_SECRET,
    ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    MAX_INIT_DATA_AGE_SECONDS: '86400',
    ...overrides,
  });
}

async function createSignedInitData(
  user: { id: number; username?: string; first_name?: string },
  nowMs: number,
  botToken = SYNTHETIC_BOT_TOKEN,
  ageSeconds = 15
): Promise<string> {
  const params = new URLSearchParams();
  params.set('auth_date', String(Math.floor(nowMs / 1000) - ageSeconds));
  params.set('user', JSON.stringify(user));
  const dcs = buildDataCheckString(params);
  const hashBytes = await computeTelegramInitDataHash(dcs, botToken);
  params.set('hash', bytesToHex(hashBytes));
  return params.toString();
}

function makeDeps(
  env: EnvReader,
  store: InMemorySubscriptionStore,
  getNowMs: () => number,
  logger?: ServerSecurityLogger
): HandlerDependencies {
  return {
    env,
    getStore: () => {
      readSupabaseConnectionConfig(env);
      return store;
    },
    nowMs: getNowMs,
    logger,
  };
}

describe('Runtime missing/placeholder configuration reporting across all Edge Functions', () => {
  it('returns generic 503 BACKEND_NOT_CONFIGURED publicly and records missing env var names only in server logs', async () => {
    const nowMs = Date.UTC(2026, 6, 1, 10, 0, 0);
    const store = new InMemorySubscriptionStore(() => nowMs);
    const unsetEnv = makeEnv({
      SUPABASE_URL: 'https://your-project-ref.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: '',
      TELEGRAM_BOT_TOKEN: 'REPLACE_ME',
      ADMIN_TELEGRAM_IDS: '',
      CRON_SECRET: 'MY_CRON_SECRET',
    });
    const serverLogs: Array<{ event: string; details: Record<string, unknown> }> = [];
    const deps = makeDeps(unsetEnv, store, () => nowMs, (event, details) => {
      serverLogs.push({ event, details });
    });

    const forbiddenPublicTokens = [
      'SUPABASE_URL',
      'SUPABASE_SERVICE_ROLE_KEY',
      'TELEGRAM_BOT_TOKEN',
      'ADMIN_TELEGRAM_IDS',
      'CRON_SECRET',
      'REPLACE_ME',
      'MY_CRON_SECRET',
      'your-project-ref',
    ];

    const statusRes = await handleSubscriptionStatus(
      new Request('https://local.test/functions/v1/subscription-status', {
        method: 'POST',
        headers: { origin: ALLOWED_ORIGIN },
      }),
      deps
    );
    assert.equal(statusRes.status, 503);
    const statusRaw = await statusRes.text();
    const statusJson = JSON.parse(statusRaw) as {
      ok: boolean;
      error: Record<string, unknown> & { code: string; message: string };
    };
    assert.equal(statusJson.ok, false);
    assert.equal(statusJson.error.code, 'BACKEND_NOT_CONFIGURED');
    assert.equal('missingConfig' in statusJson.error, false);
    assert.equal('invalidConfig' in statusJson.error, false);
    for (const token of forbiddenPublicTokens) {
      assert.equal(statusRaw.includes(token), false, `Public response must not leak ${token}`);
    }

    const adminRes = await handleAdminActivateSubscription(
      new Request('https://local.test/functions/v1/admin-activate-subscription', {
        method: 'POST',
        headers: { origin: ALLOWED_ORIGIN },
        body: '{}',
      }),
      deps
    );
    assert.equal(adminRes.status, 503);
    const adminRaw = await adminRes.text();
    const adminJson = JSON.parse(adminRaw) as {
      ok: boolean;
      error: Record<string, unknown> & { code: string };
    };
    assert.equal(adminJson.error.code, 'BACKEND_NOT_CONFIGURED');
    assert.equal('missingConfig' in adminJson.error, false);
    assert.equal('invalidConfig' in adminJson.error, false);
    for (const token of forbiddenPublicTokens) {
      assert.equal(adminRaw.includes(token), false, `Public response must not leak ${token}`);
    }

    const cronRes = await handleExpireSubscriptions(
      new Request('https://local.test/functions/v1/expire-subscriptions', {
        method: 'POST',
      }),
      deps
    );
    assert.equal(cronRes.status, 503);
    const cronRaw = await cronRes.text();
    const cronJson = JSON.parse(cronRaw) as {
      ok: boolean;
      error: Record<string, unknown> & { code: string };
    };
    assert.equal(cronJson.error.code, 'BACKEND_NOT_CONFIGURED');
    assert.equal('missingConfig' in cronJson.error, false);
    assert.equal('invalidConfig' in cronJson.error, false);
    for (const token of forbiddenPublicTokens) {
      assert.equal(cronRaw.includes(token), false, `Public response must not leak ${token}`);
    }

    // Verify server-side logs captured the exact missing env var names without leaking values
    assert.equal(serverLogs.length, 3);
    assert.equal(serverLogs[0].event, 'backend_missing_config');
    assert.equal(serverLogs[0].details.endpoint, 'subscription-status');
    assert.deepEqual(
      [...(serverLogs[0].details.missingConfig as string[])].sort(),
      ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL', 'TELEGRAM_BOT_TOKEN']
    );

    assert.equal(serverLogs[1].event, 'backend_missing_config');
    assert.equal(serverLogs[1].details.endpoint, 'admin-activate-subscription');
    const adminLoggedMissing = serverLogs[1].details.missingConfig as string[];
    assert.ok(adminLoggedMissing.includes('ADMIN_TELEGRAM_IDS'));
    assert.ok(adminLoggedMissing.includes('TELEGRAM_BOT_TOKEN'));

    assert.equal(serverLogs[2].event, 'backend_missing_config');
    assert.equal(serverLogs[2].details.endpoint, 'expire-subscriptions');
    const cronLoggedMissing = serverLogs[2].details.missingConfig as string[];
    assert.ok(cronLoggedMissing.includes('CRON_SECRET'));

    const serializedLogs = JSON.stringify(serverLogs);
    assert.equal(serializedLogs.includes('REPLACE_ME'), false);
    assert.equal(serializedLogs.includes('MY_CRON_SECRET'), false);
  });

  it('flags invalid non-HTTP SUPABASE_URL clearly in MissingConfigError while keeping publicMessage generic', () => {
    const badEnv = makeFullTestEnv({ SUPABASE_URL: 'ftp://invalid-scheme.local' });
    assert.throws(
      () => readSupabaseConnectionConfig(badEnv),
      (err: unknown) =>
        err instanceof MissingConfigError &&
        err.invalidKeys.includes('SUPABASE_URL') &&
        err.status === 503 &&
        !err.publicMessage.includes('SUPABASE_URL')
    );
  });
});

describe('Edge Function end-to-end user flows (auth, status, trial, access, rate limits)', () => {
  it('handles CORS preflight, rejects non-POST, and verifies Telegram initData without issuing a sessionToken', async () => {
    const nowMs = Date.UTC(2026, 6, 1, 12, 0, 0);
    const store = new InMemorySubscriptionStore(() => nowMs);
    const deps = makeDeps(makeFullTestEnv(), store, () => nowMs);

    const preflight = await handleVerifyTelegramAuth(
      new Request('https://local.test/verify', {
        method: 'OPTIONS',
        headers: { origin: ALLOWED_ORIGIN },
      }),
      deps
    );
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);

    const getRes = await handleVerifyTelegramAuth(
      new Request('https://local.test/verify', { method: 'GET' }),
      deps
    );
    assert.equal(getRes.status, 405);

    const initData = await createSignedInitData(
      { id: 40001, username: 'milad_test', first_name: 'میلاد' },
      nowMs
    );
    const okRes = await handleVerifyTelegramAuth(
      new Request('https://local.test/verify', {
        method: 'POST',
        headers: {
          origin: ALLOWED_ORIGIN,
          'x-telegram-init-data': initData,
        },
      }),
      deps
    );
    assert.equal(okRes.status, 200);
    const body = (await okRes.json()) as {
      ok: boolean;
      data: Record<string, unknown> & {
        authenticated: boolean;
        user: { telegramUserId: number; trialUsed: boolean };
      };
    };
    assert.equal(body.ok, true);
    assert.equal(body.data.authenticated, true);
    assert.equal(body.data.user.telegramUserId, 40001);
    assert.equal(body.data.user.trialUsed, false);
    assert.equal('sessionToken' in body.data, false);
  });

  it('grants permanent access to the configured admin without creating a subscription', async () => {
    const nowMs = Date.UTC(2026, 11, 24, 12, 0, 0);
    const store = new InMemorySubscriptionStore(() => nowMs);
    const deps = makeDeps(makeFullTestEnv(), store, () => nowMs);
    const initData = await createSignedInitData({ id: SYNTHETIC_ADMIN_ID, first_name: 'ادمین' }, nowMs);

    const statusRes = await handleSubscriptionStatus(
      new Request('https://local.test/status', {
        method: 'POST',
        headers: { 'x-telegram-init-data': initData },
      }),
      deps
    );
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as {
      data: { user: { isAdmin: boolean }; subscription: { authorized: boolean; trialEligible: boolean; expirationTimestamp: number | null; planName: string | null } };
    };
    assert.equal(statusJson.data.user.isAdmin, true);
    assert.equal(statusJson.data.subscription.authorized, true);
    assert.equal(statusJson.data.subscription.trialEligible, false);
    assert.equal(statusJson.data.subscription.expirationTimestamp, null);
    assert.equal(statusJson.data.subscription.planName, 'دسترسی دائمی ادمین');

    const accessRes = await handleVerifyAccess(
      new Request('https://local.test/verify-access', {
        method: 'POST',
        headers: { 'x-telegram-init-data': initData, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'general_access' }),
      }),
      deps
    );
    assert.equal(accessRes.status, 200);
    const accessJson = (await accessRes.json()) as { data: { authorized: boolean; status: string } };
    assert.equal(accessJson.data.authorized, true);
    assert.equal(accessJson.data.status, 'active');
    assert.equal(store.subscriptions.length, 0, 'permanent admin access must not create subscription rows');
  });

  it('activates a 7-day trial exactly once under concurrent requests and enforces real-time expiry', async () => {
    let nowMs = Date.UTC(2026, 6, 1, 12, 0, 0);
    const store = new InMemorySubscriptionStore(() => nowMs);
    const deps = makeDeps(makeFullTestEnv(), store, () => nowMs);
    const initData = await createSignedInitData({ id: 40002, first_name: 'تست' }, nowMs);

    // 1. Initial status: none, trialEligible=true, paid prices are NULL
    const beforeRes = await handleSubscriptionStatus(
      new Request('https://local.test/status', {
        method: 'POST',
        headers: { 'x-telegram-init-data': initData },
      }),
      deps
    );
    assert.equal(beforeRes.status, 200);
    const beforeJson = (await beforeRes.json()) as {
      ok: boolean;
      data: {
        subscription: { status: string; trialEligible: boolean; authorized: boolean };
        plans: Array<{ code: string; priceToman: number | null }>;
      };
    };
    assert.equal(beforeJson.data.subscription.status, 'none');
    assert.equal(beforeJson.data.subscription.trialEligible, true);
    assert.equal(beforeJson.data.plans.find((p) => p.code === 'sub_30d')?.priceToman, null);
    assert.equal(beforeJson.data.plans.find((p) => p.code === 'sub_90d')?.priceToman, null);

    // 2. Concurrent trial activation attempts -> exactly one 200 and one 409
    const [resA, resB] = await Promise.all([
      handleActivateTrial(
        new Request('https://local.test/activate-trial', {
          method: 'POST',
          headers: { 'x-telegram-init-data': initData },
        }),
        deps
      ),
      handleActivateTrial(
        new Request('https://local.test/activate-trial', {
          method: 'POST',
          headers: { 'x-telegram-init-data': initData },
        }),
        deps
      ),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);
    assert.equal(store.subscriptions.length, 1);

    // 3. Active verify-access check succeeds
    const accessActive = await handleVerifyAccess(
      new Request('https://local.test/verify-access', {
        method: 'POST',
        headers: {
          'x-telegram-init-data': initData,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ action: 'transaction.create' }),
      }),
      deps
    );
    assert.equal(accessActive.status, 200);
    const activeJson = (await accessActive.json()) as {
      data: { authorized: boolean; status: string; action: string; remainingDays: number };
    };
    assert.equal(activeJson.data.authorized, true);
    assert.equal(activeJson.data.status, 'trial');
    assert.equal(activeJson.data.action, 'transaction.create');
    assert.equal(activeJson.data.remainingDays, 7);

    // 4. Advance clock past 7 days -> real-time expiration blocks access immediately
    nowMs += 7 * DAY_MS + 1000;
    const freshInitData = await createSignedInitData({ id: 40002, first_name: 'تست' }, nowMs);
    const accessExpired = await handleVerifyAccess(
      new Request('https://local.test/verify-access', {
        method: 'POST',
        headers: { 'x-telegram-init-data': freshInitData },
      }),
      deps
    );
    assert.equal(accessExpired.status, 200);
    const expiredJson = (await accessExpired.json()) as {
      data: { authorized: boolean; status: string; readOnlyFallbackAllowed: boolean };
    };
    assert.equal(expiredJson.data.authorized, false);
    assert.equal(expiredJson.data.status, 'expired');
    assert.equal(expiredJson.data.readOnlyFallbackAllowed, true);
    assert.equal(store.subscriptions[0].status, 'expired');

    // 5. Re-activating trial after expiry is rejected with 409 TRIAL_ALREADY_USED
    const retryTrial = await handleActivateTrial(
      new Request('https://local.test/activate-trial', {
        method: 'POST',
        headers: { 'x-telegram-init-data': freshInitData },
      }),
      deps
    );
    assert.equal(retryTrial.status, 409);
    const retryBody = (await retryTrial.json()) as { error: { code: string } };
    assert.equal(retryBody.error.code, 'TRIAL_ALREADY_USED');
  });

  it('enforces per-user rate limit on activate-trial and returns HTTP 429 with Retry-After', async () => {
    const nowMs = Date.UTC(2026, 6, 2, 12, 0, 0);
    const store = new InMemorySubscriptionStore(() => nowMs);
    const deps = makeDeps(makeFullTestEnv(), store, () => nowMs);
    const initData = await createSignedInitData({ id: 40099 }, nowMs);

    // User limit on activate-trial is 5 requests per 300s
    for (let i = 0; i < 5; i += 1) {
      const res = await handleActivateTrial(
        new Request('https://local.test/activate-trial', {
          method: 'POST',
          headers: {
            'x-telegram-init-data': initData,
            'x-forwarded-for': `198.51.100.${i + 1}`,
          },
        }),
        deps
      );
      assert.ok(res.status === 200 || res.status === 409);
    }

    const blocked = await handleActivateTrial(
      new Request('https://local.test/activate-trial', {
        method: 'POST',
        headers: {
          'x-telegram-init-data': initData,
          'x-forwarded-for': '198.51.100.99',
        },
      }),
      deps
    );
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('Retry-After')) > 0);
    const body = (await blocked.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'RATE_LIMITED');
  });
});

describe('Admin activation & scheduled expiration Edge Function flows', () => {
  it('blocks unauthorized users and logs audit entries, then allows verified admin activation, payment approval, and extension', async () => {
    const nowMs = Date.UTC(2026, 6, 3, 12, 0, 0);
    const store = new InMemorySubscriptionStore(() => nowMs);
    const deps = makeDeps(makeFullTestEnv(), store, () => nowMs);

    const targetUserId = 50055;
    const paymentReq = store.seedPendingPaymentRequest({
      telegramUserId: targetUserId,
      planCode: 'sub_30d',
      amountToman: 250000,
      trackingNumber: 'TRX-998877',
    });

    // 1. Non-admin Telegram user (even if spoofing adminTelegramId in body) -> 403 + unauthorized audit log
    const nonAdminInitData = await createSignedInitData({ id: 50055 }, nowMs);
    const forbiddenRes = await handleAdminActivateSubscription(
      new Request('https://local.test/admin-activate', {
        method: 'POST',
        headers: {
          'x-telegram-init-data': nonAdminInitData,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          adminTelegramId: SYNTHETIC_ADMIN_ID,
          targetTelegramUserId: targetUserId,
          planCode: 'sub_30d',
          paymentRequestId: paymentReq.id,
        }),
      }),
      deps
    );
    assert.equal(forbiddenRes.status, 403);
    assert.equal(store.adminAuditLogs.at(-1)?.result_status, 'unauthorized');
    assert.equal(store.adminAuditLogs.at(-1)?.admin_telegram_id, 50055);

    // 2. Valid admin via Telegram initData approves payment request and activates sub_30d
    const adminInitData = await createSignedInitData({ id: SYNTHETIC_ADMIN_ID }, nowMs);
    const activateRes = await handleAdminActivateSubscription(
      new Request('https://local.test/admin-activate', {
        method: 'POST',
        headers: {
          'x-telegram-init-data': adminInitData,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          targetTelegramUserId: targetUserId,
          planCode: 'sub_30d',
          paymentRequestId: paymentReq.id,
        }),
      }),
      deps
    );
    assert.equal(activateRes.status, 200);
    const activateJson = (await activateRes.json()) as {
      ok: boolean;
      data: {
        adminTelegramId: number;
        planCode: string;
        subscriptionType: string;
        expirationTimestamp: number;
      };
    };
    assert.equal(activateJson.ok, true);
    assert.equal(activateJson.data.adminTelegramId, SYNTHETIC_ADMIN_ID);
    assert.equal(activateJson.data.planCode, 'sub_30d');
    assert.equal(activateJson.data.subscriptionType, 'paid');
    assert.equal(paymentReq.status, 'approved');

    // 3. Re-approving same paymentRequestId with a fresh admin initData -> 409 PAYMENT_ALREADY_PROCESSED
    const freshAdminInitData = await createSignedInitData(
      { id: SYNTHETIC_ADMIN_ID },
      nowMs,
      SYNTHETIC_BOT_TOKEN,
      5
    );
    const dupPaymentRes = await handleAdminActivateSubscription(
      new Request('https://local.test/admin-activate', {
        method: 'POST',
        headers: {
          'x-telegram-init-data': freshAdminInitData,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          targetTelegramUserId: targetUserId,
          planCode: 'sub_30d',
          paymentRequestId: paymentReq.id,
        }),
      }),
      deps
    );
    assert.equal(dupPaymentRes.status, 409);
    const dupBody = (await dupPaymentRes.json()) as { error: { code: string } };
    assert.equal(dupBody.error.code, 'PAYMENT_ALREADY_PROCESSED');

    // 4. Valid admin via fresh Telegram initData extends subscription by 90 days (ignores body adminTelegramId)
    const extendInitData = await createSignedInitData(
      { id: SYNTHETIC_ADMIN_ID },
      nowMs,
      SYNTHETIC_BOT_TOKEN,
      2
    );
    const extendRes = await handleAdminActivateSubscription(
      new Request('https://local.test/admin-activate', {
        method: 'POST',
        headers: {
          'x-telegram-init-data': extendInitData,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          adminTelegramId: 99999999,
          targetTelegramUserId: targetUserId,
          planCode: 'sub_90d',
          mode: 'extend',
          note: 'تمدید سه‌ماهه',
        }),
      }),
      deps
    );
    assert.equal(extendRes.status, 200);
    const extendJson = (await extendRes.json()) as {
      data: { adminTelegramId: number; expirationTimestamp: number };
    };
    assert.equal(extendJson.data.adminTelegramId, SYNTHETIC_ADMIN_ID);
    assert.equal(
      extendJson.data.expirationTimestamp - activateJson.data.expirationTimestamp,
      90 * DAY_MS
    );
  });

  it('rejects admin requests without valid Telegram initData even when x-admin-backend-secret and ADMIN_BACKEND_SECRET match', async () => {
    const nowMs = Date.UTC(2026, 6, 3, 15, 0, 0);
    const store = new InMemorySubscriptionStore(() => nowMs);
    const envWithLegacySecret = makeFullTestEnv({
      ADMIN_BACKEND_SECRET: SYNTHETIC_ADMIN_SECRET,
    });
    const deps = makeDeps(envWithLegacySecret, store, () => nowMs);

    // 1. Exact matching x-admin-backend-secret + valid adminTelegramId in body, NO Telegram initData -> 401
    const noInitDataRes = await handleAdminActivateSubscription(
      new Request('https://local.test/admin-activate', {
        method: 'POST',
        headers: {
          'x-admin-backend-secret': SYNTHETIC_ADMIN_SECRET,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          adminTelegramId: SYNTHETIC_ADMIN_ID,
          targetTelegramUserId: 60201,
          planCode: 'sub_30d',
        }),
      }),
      deps
    );
    assert.equal(noInitDataRes.status, 401);
    const noInitDataJson = (await noInitDataRes.json()) as { error: { code: string } };
    assert.equal(noInitDataJson.error.code, 'MISSING_INIT_DATA');

    // 2. Exact matching x-admin-backend-secret + forged initData signed with wrong bot token -> 401
    const forgedInitData = await createSignedInitData(
      { id: SYNTHETIC_ADMIN_ID },
      nowMs,
      '999888777:WRONG_BOT_TOKEN'
    );
    const forgedRes = await handleAdminActivateSubscription(
      new Request('https://local.test/admin-activate', {
        method: 'POST',
        headers: {
          'x-admin-backend-secret': SYNTHETIC_ADMIN_SECRET,
          'x-telegram-init-data': forgedInitData,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          adminTelegramId: SYNTHETIC_ADMIN_ID,
          targetTelegramUserId: 60201,
          planCode: 'sub_30d',
        }),
      }),
      deps
    );
    assert.equal(forgedRes.status, 401);
    const forgedJson = (await forgedRes.json()) as { error: { code: string } };
    assert.equal(forgedJson.error.code, 'INVALID_SIGNATURE');

    // 3. Matching x-admin-backend-secret + verified NON-admin initData + spoofed body adminTelegramId -> 403
    const nonAdminInitData = await createSignedInitData({ id: 60299 }, nowMs);
    const spoofRes = await handleAdminActivateSubscription(
      new Request('https://local.test/admin-activate', {
        method: 'POST',
        headers: {
          'x-admin-backend-secret': SYNTHETIC_ADMIN_SECRET,
          'x-telegram-init-data': nonAdminInitData,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          adminTelegramId: SYNTHETIC_ADMIN_ID,
          targetTelegramUserId: 60201,
          planCode: 'sub_30d',
        }),
      }),
      deps
    );
    assert.equal(spoofRes.status, 403);
    assert.equal(store.adminAuditLogs.at(-1)?.admin_telegram_id, 60299);
    assert.equal(store.adminAuditLogs.at(-1)?.result_status, 'unauthorized');
    assert.equal(store.subscriptions.length, 0);
  });

  it('enforces a strict 5-minute (300s) auth_date cap on admin operations even if env configures a longer window', async () => {
    const nowMs = Date.UTC(2026, 6, 4, 12, 0, 0);
    const store = new InMemorySubscriptionStore(() => nowMs);
    const permissiveEnv = makeFullTestEnv({
      MAX_INIT_DATA_AGE_SECONDS: '86400',
      ADMIN_MAX_INIT_DATA_AGE_SECONDS: '3600',
    });
    assert.equal(readAdminMaxInitDataAgeSeconds(permissiveEnv), 300);
    assert.equal(
      readAdminMaxInitDataAgeSeconds(makeFullTestEnv({ ADMIN_MAX_INIT_DATA_AGE_SECONDS: '120' })),
      120
    );

    const deps = makeDeps(permissiveEnv, store, () => nowMs);

    // 301 seconds old -> rejected by sensitive admin endpoint (strict 5-minute ceiling)
    const staleAdminInitData = await createSignedInitData(
      { id: SYNTHETIC_ADMIN_ID },
      nowMs,
      SYNTHETIC_BOT_TOKEN,
      301
    );
    const staleAdminRes = await handleAdminActivateSubscription(
      new Request('https://local.test/admin-activate', {
        method: 'POST',
        headers: {
          'x-telegram-init-data': staleAdminInitData,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          targetTelegramUserId: 60101,
          planCode: 'sub_30d',
        }),
      }),
      deps
    );
    assert.equal(staleAdminRes.status, 401);
    const staleAdminJson = (await staleAdminRes.json()) as { error: { code: string } };
    assert.equal(staleAdminJson.error.code, 'EXPIRED_INIT_DATA');

    // Same 301-second-old initData remains valid on normal non-admin status endpoint
    const normalStatusRes = await handleSubscriptionStatus(
      new Request('https://local.test/status', {
        method: 'POST',
        headers: { 'x-telegram-init-data': staleAdminInitData },
      }),
      deps
    );
    assert.equal(normalStatusRes.status, 200);

    // 60 seconds old -> accepted by sensitive admin endpoint
    const freshAdminInitData = await createSignedInitData(
      { id: SYNTHETIC_ADMIN_ID },
      nowMs,
      SYNTHETIC_BOT_TOKEN,
      60
    );
    const freshAdminRes = await handleAdminActivateSubscription(
      new Request('https://local.test/admin-activate', {
        method: 'POST',
        headers: {
          'x-telegram-init-data': freshAdminInitData,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          targetTelegramUserId: 60101,
          planCode: 'sub_30d',
        }),
      }),
      deps
    );
    assert.equal(freshAdminRes.status, 200);
  });

  it('blocks replayed and concurrent duplicate sensitive admin requests bound to verified admin identity and operation', async () => {
    let nowMs = Date.UTC(2026, 6, 5, 12, 0, 0);
    const store = new InMemorySubscriptionStore(() => nowMs);
    const deps = makeDeps(makeFullTestEnv(), store, () => nowMs);

    // 1. Sequential replay of identical verified Telegram initData -> 409 REPLAY_DETECTED + audit log
    const singleUseInitData = await createSignedInitData(
      { id: SYNTHETIC_ADMIN_ID },
      nowMs,
      SYNTHETIC_BOT_TOKEN,
      20
    );
    const firstAdminRes = await handleAdminActivateSubscription(
      new Request('https://local.test/admin-activate', {
        method: 'POST',
        headers: {
          'x-telegram-init-data': singleUseInitData,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          targetTelegramUserId: 61001,
          planCode: 'sub_30d',
        }),
      }),
      deps
    );
    assert.equal(firstAdminRes.status, 200);

    const storedReplayKeys = Array.from(store.adminReplayKeys.keys());
    assert.equal(storedReplayKeys.length, 1);
    assert.ok(storedReplayKeys[0].startsWith('admin_activate_subscription:'));
    assert.equal(storedReplayKeys[0].includes(String(SYNTHETIC_ADMIN_ID)), false);

    const replayAdminRes = await handleAdminActivateSubscription(
      new Request('https://local.test/admin-activate', {
        method: 'POST',
        headers: {
          'x-telegram-init-data': singleUseInitData,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          targetTelegramUserId: 61002,
          planCode: 'sub_90d',
        }),
      }),
      deps
    );
    assert.equal(replayAdminRes.status, 409);
    const replayBody = (await replayAdminRes.json()) as { error: { code: string } };
    assert.equal(replayBody.error.code, 'REPLAY_DETECTED');
    assert.equal(store.adminAuditLogs.at(-1)?.result_status, 'replay_blocked');
    assert.equal(store.adminAuditLogs.at(-1)?.admin_telegram_id, SYNTHETIC_ADMIN_ID);

    // 2. Concurrent replay race with identical admin initData -> exactly one 200 and one 409
    const raceInitData = await createSignedInitData(
      { id: SYNTHETIC_ADMIN_ID },
      nowMs,
      SYNTHETIC_BOT_TOKEN,
      10
    );
    const [raceA, raceB] = await Promise.all([
      handleAdminActivateSubscription(
        new Request('https://local.test/admin-activate', {
          method: 'POST',
          headers: {
            'x-telegram-init-data': raceInitData,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            targetTelegramUserId: 61003,
            planCode: 'sub_30d',
          }),
        }),
        deps
      ),
      handleAdminActivateSubscription(
        new Request('https://local.test/admin-activate', {
          method: 'POST',
          headers: {
            'x-telegram-init-data': raceInitData,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            targetTelegramUserId: 61003,
            planCode: 'sub_30d',
          }),
        }),
        deps
      ),
    ]);
    assert.deepEqual([raceA.status, raceB.status].sort((a, b) => a - b), [200, 409]);

    // 3. Even after replay TTL expires (> 360s), the same initData is permanently rejected by the 300s auth_date cap
    nowMs += 370 * 1000;
    const lateReplayRes = await handleAdminActivateSubscription(
      new Request('https://local.test/admin-activate', {
        method: 'POST',
        headers: {
          'x-telegram-init-data': singleUseInitData,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          targetTelegramUserId: 61004,
          planCode: 'sub_30d',
        }),
      }),
      deps
    );
    assert.equal(lateReplayRes.status, 401);
    const lateReplayJson = (await lateReplayRes.json()) as { error: { code: string } };
    assert.equal(lateReplayJson.error.code, 'EXPIRED_INIT_DATA');
  });

  it('requires valid Bearer CRON_SECRET and expires overdue subscriptions idempotently', async () => {
    let nowMs = Date.UTC(2026, 6, 1, 0, 0, 0);
    const store = new InMemorySubscriptionStore(() => nowMs);
    const deps = makeDeps(makeFullTestEnv(), store, () => nowMs);

    await store.activateTrialAtomic({ telegramUserId: 70001, username: 'u1', firstName: 'A' });
    await store.activateTrialAtomic({ telegramUserId: 70002, username: 'u2', firstName: 'B' });

    // Unauthorized without bearer token
    const noAuth = await handleExpireSubscriptions(
      new Request('https://local.test/expire', { method: 'POST' }),
      deps
    );
    assert.equal(noAuth.status, 401);

    // Unauthorized with wrong bearer token
    const wrongAuth = await handleExpireSubscriptions(
      new Request('https://local.test/expire', {
        method: 'POST',
        headers: { authorization: 'Bearer invalid-cron-token' },
      }),
      deps
    );
    assert.equal(wrongAuth.status, 401);

    // Move clock forward 8 days so both trials are overdue
    nowMs += 8 * DAY_MS;

    const firstRun = await handleExpireSubscriptions(
      new Request('https://local.test/expire', {
        method: 'POST',
        headers: { authorization: `Bearer ${SYNTHETIC_CRON_SECRET}` },
      }),
      deps
    );
    assert.equal(firstRun.status, 200);
    const firstJson = (await firstRun.json()) as { data: { expiredCount: number } };
    assert.equal(firstJson.data.expiredCount, 2);

    // Idempotent second run expires 0 additional rows
    const secondRun = await handleExpireSubscriptions(
      new Request('https://local.test/expire', {
        method: 'POST',
        headers: { authorization: `Bearer ${SYNTHETIC_CRON_SECRET}` },
      }),
      deps
    );
    assert.equal(secondRun.status, 200);
    const secondJson = (await secondRun.json()) as { data: { expiredCount: number } };
    assert.equal(secondJson.data.expiredCount, 0);
  });
});
