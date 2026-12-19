import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchOptionalSubscriptionStatus,
  fetchSubscriptionStatus,
  getSubscriptionIntegrationMode,
  getSupabaseConfigStatus,
  invokeSubscriptionFunction,
  isSupabaseSubscriptionConfigured,
  SupabaseSubscriptionError,
  verifyOptionalSubscriptionAccess,
  verifySubscriptionAccess,
} from '../../src/utils/subscriptionClient.ts';

describe('Frontend Supabase configuration diagnostics', () => {
  it('reports missing variables clearly when unset or containing placeholders', () => {
    const emptyStatus = getSupabaseConfigStatus({});
    assert.equal(emptyStatus.configured, false);
    assert.deepEqual(emptyStatus.missing, ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']);
    assert.deepEqual(emptyStatus.invalid, []);
    assert.ok(emptyStatus.message.includes('VITE_SUPABASE_URL'));
    assert.ok(emptyStatus.message.includes('VITE_SUPABASE_ANON_KEY'));
    assert.equal(isSupabaseSubscriptionConfigured({}), false);

    const placeholderStatus = getSupabaseConfigStatus({
      VITE_SUPABASE_URL: 'https://your-project-ref.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'YOUR_SUPABASE_ANON_KEY',
    });
    assert.equal(placeholderStatus.configured, false);
    assert.deepEqual(placeholderStatus.missing, ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']);
  });

  it('rejects non-HTTP URL schemes in VITE_SUPABASE_URL', () => {
    const badUrlStatus = getSupabaseConfigStatus({
      VITE_SUPABASE_URL: 'javascript:alert(1)',
      VITE_SUPABASE_ANON_KEY: 'synthetic-anon-key',
    });
    assert.equal(badUrlStatus.configured, false);
    assert.deepEqual(badUrlStatus.missing, []);
    assert.deepEqual(badUrlStatus.invalid, ['VITE_SUPABASE_URL']);
  });

  it('accepts valid local or HTTPS Supabase configuration', () => {
    const okStatus = getSupabaseConfigStatus({
      VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
      VITE_SUPABASE_ANON_KEY: 'synthetic-local-anon-key',
    });
    assert.equal(okStatus.configured, true);
    assert.deepEqual(okStatus.missing, []);
    assert.deepEqual(okStatus.invalid, []);
    assert.equal(
      isSupabaseSubscriptionConfigured({
        VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
        VITE_SUPABASE_ANON_KEY: 'synthetic-local-anon-key',
      }),
      true
    );
  });
});

describe('Frontend subscriptionClient request & error handling (mocked fetch, zero network)', () => {
  it('fails fast with SUPABASE_NOT_CONFIGURED and missingConfig without making any network request', async () => {
    let fetchCalled = false;
    await assert.rejects(
      () =>
        fetchSubscriptionStatus({
          envOverride: {},
          initData: 'auth_date=1&hash=abc',
          fetchImpl: (async () => {
            fetchCalled = true;
            return new Response('{}');
          }) as typeof fetch,
        }),
      (err: unknown) =>
        err instanceof SupabaseSubscriptionError &&
        err.code === 'SUPABASE_NOT_CONFIGURED' &&
        err.missingConfig.includes('VITE_SUPABASE_URL') &&
        err.missingConfig.includes('VITE_SUPABASE_ANON_KEY')
    );
    assert.equal(fetchCalled, false);
  });

  it('fails fast with TELEGRAM_INIT_DATA_UNAVAILABLE when Telegram initData is missing', async () => {
    let fetchCalled = false;
    await assert.rejects(
      () =>
        invokeSubscriptionFunction('subscription-status', {
          config: {
            supabaseUrl: 'http://127.0.0.1:54321',
            supabaseAnonKey: 'synthetic-local-anon-key',
          },
          initData: '',
          fetchImpl: (async () => {
            fetchCalled = true;
            return new Response('{}');
          }) as typeof fetch,
        }),
      (err: unknown) =>
        err instanceof SupabaseSubscriptionError && err.code === 'TELEGRAM_INIT_DATA_UNAVAILABLE'
    );
    assert.equal(fetchCalled, false);
  });

  it('sends X-Telegram-Init-Data and apikey headers without sessionToken or raw telegramUserId', async () => {
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';

    const result = await verifySubscriptionAccess('transaction.create', {
      config: {
        supabaseUrl: 'http://127.0.0.1:54321/',
        supabaseAnonKey: 'synthetic-local-anon-key',
      },
      initData: 'auth_date=1760000000&user=%7B%22id%22%3A1%7D&hash=deadbeef',
      fetchImpl: (async (input, init) => {
        capturedUrl = String(input);
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        capturedBody = String(init?.body ?? '');
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              authorized: true,
              status: 'trial',
              planCode: 'trial_7d',
              subscriptionType: 'trial',
              expirationTimestamp: 1760604800000,
              remainingDays: 7,
              readOnlyFallbackAllowed: true,
              action: 'transaction.create',
              checkedAt: 1760000000000,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
    });

    assert.equal(capturedUrl, 'http://127.0.0.1:54321/functions/v1/verify-access');
    assert.equal(capturedHeaders.apikey, 'synthetic-local-anon-key');
    assert.equal(
      capturedHeaders['X-Telegram-Init-Data'],
      'auth_date=1760000000&user=%7B%22id%22%3A1%7D&hash=deadbeef'
    );
    assert.equal('Authorization' in capturedHeaders, false);
    assert.deepEqual(JSON.parse(capturedBody), { action: 'transaction.create' });
    assert.equal(result.authorized, true);
  });

  it('propagates 503 BACKEND_NOT_CONFIGURED missingConfig and 429 Retry-After cleanly', async () => {
    await assert.rejects(
      () =>
        fetchSubscriptionStatus({
          config: {
            supabaseUrl: 'http://127.0.0.1:54321',
            supabaseAnonKey: 'synthetic-local-anon-key',
          },
          initData: 'auth_date=1&hash=abc',
          fetchImpl: (async () =>
            new Response(
              JSON.stringify({
                ok: false,
                error: {
                  code: 'BACKEND_NOT_CONFIGURED',
                  message: 'پیکربندی بک‌اند کامل نیست.',
                  missingConfig: ['TELEGRAM_BOT_TOKEN'],
                },
              }),
              { status: 503 }
            )) as typeof fetch,
        }),
      (err: unknown) =>
        err instanceof SupabaseSubscriptionError &&
        err.code === 'BACKEND_NOT_CONFIGURED' &&
        err.status === 503 &&
        err.missingConfig.includes('TELEGRAM_BOT_TOKEN')
    );

    await assert.rejects(
      () =>
        fetchSubscriptionStatus({
          config: {
            supabaseUrl: 'http://127.0.0.1:54321',
            supabaseAnonKey: 'synthetic-local-anon-key',
          },
          initData: 'auth_date=1&hash=abc',
          fetchImpl: (async () =>
            new Response(
              JSON.stringify({
                ok: false,
                error: { code: 'RATE_LIMITED', message: 'تعداد درخواست‌ها زیاد است.' },
              }),
              { status: 429, headers: { 'Retry-After': '45' } }
            )) as typeof fetch,
        }),
      (err: unknown) =>
        err instanceof SupabaseSubscriptionError &&
        err.code === 'RATE_LIMITED' &&
        err.status === 429 &&
        err.retryAfterSeconds === 45
    );
  });
});

describe('Optional non-blocking integration mode (no credentials or outside Telegram)', () => {
  it('returns unconfigured mode and skips network calls when Supabase env vars are absent', async () => {
    let fetchCalled = false;
    assert.equal(getSubscriptionIntegrationMode({ envOverride: {} }), 'unconfigured');

    const statusRes = await fetchOptionalSubscriptionStatus({
      envOverride: {},
      fetchImpl: (async () => {
        fetchCalled = true;
        return new Response('{}');
      }) as typeof fetch,
    });
    assert.equal(statusRes.mode, 'unconfigured');
    assert.equal(statusRes.data, null);
    assert.equal(statusRes.configStatus.configured, false);
    assert.deepEqual(statusRes.configStatus.missing, [
      'VITE_SUPABASE_URL',
      'VITE_SUPABASE_ANON_KEY',
    ]);

    const accessRes = await verifyOptionalSubscriptionAccess('transaction.create', {
      envOverride: {},
      fetchImpl: (async () => {
        fetchCalled = true;
        return new Response('{}');
      }) as typeof fetch,
    });
    assert.equal(accessRes.mode, 'unconfigured');
    assert.equal(accessRes.allowLocalFallback, true);
    assert.equal(accessRes.data, null);
    assert.equal(fetchCalled, false);
  });

  it('returns outside_telegram mode and skips network calls when initData is absent', async () => {
    let fetchCalled = false;
    const localPlaceholderEnv = {
      VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
      VITE_SUPABASE_ANON_KEY: 'local-test-only-anon-key',
    };

    assert.equal(
      getSubscriptionIntegrationMode({ envOverride: localPlaceholderEnv, initData: '' }),
      'outside_telegram'
    );

    const statusRes = await fetchOptionalSubscriptionStatus({
      envOverride: localPlaceholderEnv,
      initData: '',
      fetchImpl: (async () => {
        fetchCalled = true;
        return new Response('{}');
      }) as typeof fetch,
    });
    assert.equal(statusRes.mode, 'outside_telegram');
    assert.equal(statusRes.configStatus.configured, true);
    assert.equal(statusRes.data, null);
    assert.equal(fetchCalled, false);
  });
});

