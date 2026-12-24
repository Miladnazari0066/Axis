import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MissingConfigError } from '../functions/_shared/envConfig.ts';
import { paymentHandlerKnownErrorResponse } from '../functions/_shared/paymentHandlerErrors.ts';
import { TelegramAuthError } from '../functions/_shared/telegramAuth.ts';

const cors = { 'Access-Control-Allow-Origin': 'https://axis-supabase-preview.onrender.com' };

describe('payment handler known error responses', () => {
  it('maps missing Telegram initData to a safe 401 response', async () => {
    const response = paymentHandlerKnownErrorResponse(
      new TelegramAuthError('MISSING_INIT_DATA', 'اطلاعات احراز هویت تلگرام ارسال نشده است.', 401),
      cors
    );
    assert.ok(response);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), cors['Access-Control-Allow-Origin']);
    const body = await response.json() as { ok: boolean; error: { code: string } };
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'MISSING_INIT_DATA');
  });

  it('maps invalid signatures and expired initData to 401 without leaking internal details', async () => {
    for (const [code, message] of [
      ['INVALID_SIGNATURE', 'امضای احراز هویت تلگرام معتبر نیست.'],
      ['EXPIRED_INIT_DATA', 'نشست تلگرام منقضی شده است.'],
    ]) {
      const response = paymentHandlerKnownErrorResponse(new TelegramAuthError(code, message, 401), cors);
      assert.ok(response);
      assert.equal(response.status, 401);
      const raw = await response.text();
      assert.ok(raw.includes(code));
      assert.equal(raw.includes('TELEGRAM_BOT_TOKEN'), false);
    }
  });

  it('preserves the 503 response for missing server configuration', async () => {
    const response = paymentHandlerKnownErrorResponse(new MissingConfigError(['TELEGRAM_BOT_TOKEN']), cors);
    assert.ok(response);
    assert.equal(response.status, 503);
    const body = await response.json() as { error: { code: string } };
    assert.equal(body.error.code, 'BACKEND_NOT_CONFIGURED');
  });

  it('does not swallow unknown internal errors', () => {
    assert.equal(paymentHandlerKnownErrorResponse(new Error('database unavailable'), cors), null);
  });
});
