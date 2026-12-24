import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildCorsHeaders, parseAllowedOrigins } from '../functions/_shared/cors.ts';
import {
  checkRateLimit,
  extractClientIp,
  hashRateLimitIdentifier,
} from '../functions/_shared/rateLimit.ts';
import {
  DAY_MS,
  deriveSubscriptionContextPayload,
  mapPostgresRpcError,
  validateAdminActivationInput,
  type PlanRow,
  type SubscriptionRow,
  type UserRow,
} from '../functions/_shared/subscriptionDomain.ts';

const DEFAULT_PLANS: PlanRow[] = [
  {
    code: 'trial_7d',
    name: 'آزمایشی ۷ روزه',
    duration_days: 7,
    price_toman: 0,
    description: 'دسترسی آزمایشی',
    is_trial: true,
    is_active: true,
    sort_order: 1,
  },
  {
    code: 'sub_30d',
    name: 'اشتراک ۳۰ روزه',
    duration_days: 30,
    price_toman: null,
    description: 'اشتراک ۳۰ روزه',
    is_trial: false,
    is_active: true,
    sort_order: 2,
  },
  {
    code: 'sub_90d',
    name: 'اشتراک ۹۰ روزه',
    duration_days: 90,
    price_toman: null,
    description: 'اشتراک ۹۰ روزه',
    is_trial: false,
    is_active: true,
    sort_order: 3,
  },
];

const BASE_USER: UserRow = {
  telegram_user_id: 50001,
  username: 'axis_user',
  first_name: 'کاربر',
  trial_used: false,
  trial_used_at: null,
};

describe('Subscription domain logic & unconfigured plan prices', () => {
  it('grants configured admins permanent access without a subscription or trial', () => {
    const payload = deriveSubscriptionContextPayload({
      user: BASE_USER,
      subscriptions: [],
      plans: DEFAULT_PLANS,
      history: [],
      nowMs: Date.UTC(2026, 11, 24, 12, 0, 0),
      isAdmin: true,
    });

    assert.equal(payload.user.isAdmin, true);
    assert.equal(payload.subscription.authorized, true);
    assert.equal(payload.subscription.status, 'active');
    assert.equal(payload.subscription.planName, 'دسترسی دائمی ادمین');
    assert.equal(payload.subscription.expirationTimestamp, null);
    assert.equal(payload.subscription.remainingDays, 0);
    assert.equal(payload.subscription.trialEligible, false);
  });

  it('returns trialEligible=true for a brand-new user and preserves NULL prices for 30d/90d plans', () => {
    const nowMs = Date.UTC(2026, 5, 1, 12, 0, 0);
    const payload = deriveSubscriptionContextPayload({
      user: BASE_USER,
      subscriptions: [],
      plans: DEFAULT_PLANS,
      history: [],
      nowMs,
    });

    assert.equal(payload.subscription.status, 'none');
    assert.equal(payload.subscription.authorized, false);
    assert.equal(payload.subscription.trialEligible, true);
    assert.equal(payload.subscription.remainingDays, 0);

    const plan30 = payload.plans.find((p) => p.code === 'sub_30d');
    const plan90 = payload.plans.find((p) => p.code === 'sub_90d');
    const planTrial = payload.plans.find((p) => p.code === 'trial_7d');

    assert.equal(planTrial?.priceToman, 0);
    assert.equal(plan30?.priceToman, null);
    assert.equal(plan90?.priceToman, null);
  });

  it('enforces real-time expiration even when DB row status is still active', () => {
    const startMs = Date.UTC(2026, 5, 1, 0, 0, 0);
    const expiresMs = startMs + 7 * DAY_MS;
    const staleActiveTrial: SubscriptionRow = {
      id: 1,
      telegram_user_id: 50001,
      plan_code: 'trial_7d',
      subscription_type: 'trial',
      trial_lock: 1,
      status: 'active',
      start_at: new Date(startMs).toISOString(),
      expires_at: new Date(expiresMs).toISOString(),
      payment_reference: null,
    };

    const atExactExpiry = deriveSubscriptionContextPayload({
      user: { ...BASE_USER, trial_used: true },
      subscriptions: [staleActiveTrial],
      plans: DEFAULT_PLANS,
      history: [],
      nowMs: expiresMs,
    });

    assert.equal(atExactExpiry.subscription.status, 'expired');
    assert.equal(atExactExpiry.subscription.authorized, false);
    assert.equal(atExactExpiry.subscription.remainingDays, 0);
    assert.equal(atExactExpiry.subscription.trialEligible, false);
  });

  it('blocks second trial eligibility when a previous trial was revoked', () => {
    const startMs = Date.UTC(2026, 5, 1, 0, 0, 0);
    const revokedTrial: SubscriptionRow = {
      id: 2,
      telegram_user_id: 50001,
      plan_code: 'trial_7d',
      subscription_type: 'trial',
      trial_lock: 1,
      status: 'revoked',
      start_at: new Date(startMs).toISOString(),
      expires_at: new Date(startMs + 7 * DAY_MS).toISOString(),
      payment_reference: null,
    };

    const payload = deriveSubscriptionContextPayload({
      user: BASE_USER,
      subscriptions: [revokedTrial],
      plans: DEFAULT_PLANS,
      history: [],
      nowMs: startMs + DAY_MS,
    });

    assert.equal(payload.subscription.status, 'revoked');
    assert.equal(payload.subscription.authorized, false);
    assert.equal(payload.subscription.trialEligible, false);
    assert.equal(payload.user.trialUsed, true);
  });

  it('computes active paid subscription status and remaining days accurately', () => {
    const startMs = Date.UTC(2026, 5, 1, 0, 0, 0);
    const paidSub: SubscriptionRow = {
      id: 10,
      telegram_user_id: 50001,
      plan_code: 'sub_30d',
      subscription_type: 'paid',
      trial_lock: 0,
      status: 'active',
      start_at: new Date(startMs).toISOString(),
      expires_at: new Date(startMs + 30 * DAY_MS).toISOString(),
      payment_reference: 'REF-12345',
    };

    const payload = deriveSubscriptionContextPayload({
      user: { ...BASE_USER, trial_used: true },
      subscriptions: [paidSub],
      plans: DEFAULT_PLANS,
      history: [],
      nowMs: startMs + 10 * DAY_MS + 1000,
    });

    assert.equal(payload.subscription.status, 'active');
    assert.equal(payload.subscription.authorized, true);
    assert.equal(payload.subscription.remainingDays, 20);
    assert.equal(payload.subscription.planCode, 'sub_30d');
    assert.equal(payload.subscription.paymentReference, 'REF-12345');
    assert.equal(payload.subscription.trialEligible, false);
  });

  it('does not authorize a queued subscription before its start time', () => {
    const nowMs = Date.UTC(2026, 5, 1, 12, 0, 0);
    const queuedStartMs = nowMs + 30 * DAY_MS;
    const queuedSub: SubscriptionRow = {
      id: 11,
      telegram_user_id: 50001,
      plan_code: 'sub_30d',
      subscription_type: 'paid',
      trial_lock: 0,
      status: 'active',
      start_at: new Date(queuedStartMs).toISOString(),
      expires_at: new Date(queuedStartMs + 30 * DAY_MS).toISOString(),
      payment_reference: 'QUEUED-REF',
    };

    const payload = deriveSubscriptionContextPayload({
      user: { ...BASE_USER, trial_used: true },
      subscriptions: [queuedSub],
      plans: DEFAULT_PLANS,
      history: [],
      nowMs,
    });

    assert.equal(payload.subscription.authorized, false);
    assert.equal(payload.subscription.status, 'expired');
    assert.equal(payload.subscription.remainingDays, 0);
    assert.equal(payload.subscription.startTimestamp, queuedStartMs);
  });

  it('keeps the current subscription authorized while a later paid subscription is queued', () => {
    const nowMs = Date.UTC(2026, 5, 1, 12, 0, 0);
    const currentStartMs = nowMs - DAY_MS;
    const currentExpiryMs = nowMs + 10 * DAY_MS;
    const queuedStartMs = currentExpiryMs;
    const currentSub: SubscriptionRow = {
      id: 12,
      telegram_user_id: 50001,
      plan_code: 'sub_30d',
      subscription_type: 'paid',
      trial_lock: 0,
      status: 'active',
      start_at: new Date(currentStartMs).toISOString(),
      expires_at: new Date(currentExpiryMs).toISOString(),
      payment_reference: 'CURRENT-REF',
    };
    const queuedSub: SubscriptionRow = {
      id: 13,
      telegram_user_id: 50001,
      plan_code: 'sub_90d',
      subscription_type: 'paid',
      trial_lock: 0,
      status: 'active',
      start_at: new Date(queuedStartMs).toISOString(),
      expires_at: new Date(queuedStartMs + 90 * DAY_MS).toISOString(),
      payment_reference: 'QUEUED-REF',
    };

    const payload = deriveSubscriptionContextPayload({
      user: { ...BASE_USER, trial_used: true },
      subscriptions: [queuedSub, currentSub],
      plans: DEFAULT_PLANS,
      history: [],
      nowMs,
    });

    assert.equal(payload.subscription.authorized, true);
    assert.equal(payload.subscription.status, 'active');
    assert.equal(payload.subscription.paymentReference, 'CURRENT-REF');
    assert.equal(payload.subscription.expirationTimestamp, currentExpiryMs);
  });

  it('switches access to the queued subscription exactly at its start time', () => {
    const queuedStartMs = Date.UTC(2026, 5, 11, 12, 0, 0);
    const currentSub: SubscriptionRow = {
      id: 20,
      telegram_user_id: 50001,
      plan_code: 'sub_30d',
      subscription_type: 'paid',
      trial_lock: 0,
      status: 'active',
      start_at: new Date(queuedStartMs - 30 * DAY_MS).toISOString(),
      expires_at: new Date(queuedStartMs).toISOString(),
      payment_reference: 'CURRENT-BOUNDARY-REF',
    };
    const queuedSub: SubscriptionRow = {
      id: 21,
      telegram_user_id: 50001,
      plan_code: 'sub_90d',
      subscription_type: 'paid',
      trial_lock: 0,
      status: 'active',
      start_at: new Date(queuedStartMs).toISOString(),
      expires_at: new Date(queuedStartMs + 90 * DAY_MS).toISOString(),
      payment_reference: 'QUEUED-BOUNDARY-REF',
    };

    const beforeStart = deriveSubscriptionContextPayload({
      user: { ...BASE_USER, trial_used: true },
      subscriptions: [queuedSub, currentSub],
      plans: DEFAULT_PLANS,
      history: [],
      nowMs: queuedStartMs - 1,
    });
    assert.equal(beforeStart.subscription.authorized, true);
    assert.equal(beforeStart.subscription.paymentReference, 'CURRENT-BOUNDARY-REF');
    assert.equal(beforeStart.subscription.expirationTimestamp, queuedStartMs);

    const exactlyAtStart = deriveSubscriptionContextPayload({
      user: { ...BASE_USER, trial_used: true },
      subscriptions: [queuedSub, currentSub],
      plans: DEFAULT_PLANS,
      history: [],
      nowMs: queuedStartMs,
    });
    assert.equal(exactlyAtStart.subscription.authorized, true);
    assert.equal(exactlyAtStart.subscription.status, 'active');
    assert.equal(exactlyAtStart.subscription.paymentReference, 'QUEUED-BOUNDARY-REF');
    assert.equal(exactlyAtStart.subscription.startTimestamp, queuedStartMs);
    assert.equal(exactlyAtStart.subscription.expirationTimestamp, queuedStartMs + 90 * DAY_MS);

    const afterStart = deriveSubscriptionContextPayload({
      user: { ...BASE_USER, trial_used: true },
      subscriptions: [queuedSub, currentSub],
      plans: DEFAULT_PLANS,
      history: [],
      nowMs: queuedStartMs + 1,
    });
    assert.equal(afterStart.subscription.authorized, true);
    assert.equal(afterStart.subscription.paymentReference, 'QUEUED-BOUNDARY-REF');
  });
});

describe('PostgreSQL RPC error mapping & admin input validation', () => {
  it('maps trial duplicate, active subscription, and payment conflict errors to HTTP 409', () => {
    assert.equal(
      mapPostgresRpcError({ code: '23505', message: 'TRIAL_ALREADY_USED' }).code,
      'TRIAL_ALREADY_USED'
    );
    assert.equal(
      mapPostgresRpcError({
        code: '23505',
        message: 'duplicate key value violates unique constraint "uidx_subscriptions_trial_user"',
      }).code,
      'TRIAL_ALREADY_USED'
    );
    assert.equal(
      mapPostgresRpcError({ code: 'P0001', message: 'ACTIVE_SUBSCRIPTION_EXISTS' }).status,
      409
    );
    assert.equal(
      mapPostgresRpcError({ code: '23505', message: 'PAYMENT_ALREADY_PROCESSED' }).code,
      'PAYMENT_ALREADY_PROCESSED'
    );
    assert.equal(
      mapPostgresRpcError({ code: 'P0001', message: 'PAYMENT_REQUEST_NOT_FOUND' }).status,
      404
    );
    assert.equal(
      mapPostgresRpcError({ code: '42000', message: 'unexpected internal details' }).code,
      'INTERNAL_ERROR'
    );
  });

  it('validates admin activation payload strictly', () => {
    const ok = validateAdminActivationInput({
      targetTelegramUserId: 123456,
      planCode: 'sub_30d',
      mode: 'activate',
      paymentReference: 'TRACK-001',
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.value.targetTelegramUserId, 123456);
      assert.equal(ok.value.planCode, 'sub_30d');
      assert.equal(ok.value.durationDays, null);
      assert.equal(ok.value.mode, 'activate');
      assert.equal(ok.value.paymentReference, 'TRACK-001');
    }

    assert.equal(
      validateAdminActivationInput({ targetTelegramUserId: -1, planCode: 'sub_30d' }).ok,
      false
    );
    assert.equal(
      validateAdminActivationInput({ targetTelegramUserId: 123, planCode: 'BAD PLAN!' }).ok,
      false
    );
    assert.equal(
      validateAdminActivationInput({
        targetTelegramUserId: 123,
        planCode: 'sub_30d',
        durationDays: 9999,
      }).ok,
      false
    );
    assert.equal(
      validateAdminActivationInput({
        targetTelegramUserId: 123,
        planCode: 'sub_30d',
        mode: 'delete',
      }).ok,
      false
    );

    assert.equal(
      validateAdminActivationInput({
        targetTelegramUserId: 123,
        planCode: 'sub_30d',
        paymentRequestId: 45,
        mode: 'extend',
      }).ok,
      false
    );
    assert.equal(
      validateAdminActivationInput({
        targetTelegramUserId: 123,
        planCode: 'sub_30d',
        paymentRequestId: 45,
        durationDays: 90,
      }).ok,
      false
    );
    assert.equal(
      validateAdminActivationInput({
        targetTelegramUserId: 123,
        planCode: 'sub_30d',
        paymentRequestId: 45,
      }).ok,
      true
    );

    const replacePayment = validateAdminActivationInput({
      targetTelegramUserId: 123,
      planCode: 'sub_365d',
      paymentRequestId: 46,
      mode: 'replace',
    });
    assert.equal(replacePayment.ok, true);
    if (replacePayment.ok) assert.equal(replacePayment.value.mode, 'replace');
  });
});

describe('Strict CORS allowlist & PostgreSQL rate limiter helper', () => {
  it('never emits wildcard Access-Control-Allow-Origin and rejects unlisted origins', () => {
    const origins = parseAllowedOrigins('*, https://miladnazari0066.github.io/ ');
    assert.deepEqual(origins, [
      'https://miladnazari0066.github.io',
      'https://axis-supabase-preview.onrender.com',
    ]);

    const allowedHeaders = buildCorsHeaders(
      'https://miladnazari0066.github.io',
      'https://miladnazari0066.github.io'
    );
    assert.equal(allowedHeaders['Access-Control-Allow-Origin'], 'https://miladnazari0066.github.io');

    const blockedHeaders = buildCorsHeaders(
      'https://evil.example',
      'https://miladnazari0066.github.io'
    );
    assert.equal(blockedHeaders['Access-Control-Allow-Origin'], undefined);
  });

  it('extracts client IP, hashes rate-limit keys without leaking raw values, and parses RPC output', async () => {
    const req = new Request('https://example.test/fn', {
      headers: { 'x-forwarded-for': '203.0.113.10, 10.0.0.1' },
    });
    assert.equal(extractClientIp(req), '203.0.113.10');

    const bucketA = await hashRateLimitIdentifier('activate_trial_ip', '203.0.113.10');
    const bucketB = await hashRateLimitIdentifier('activate_trial_ip', '203.0.113.10');
    assert.equal(bucketA, bucketB);
    assert.ok(bucketA.startsWith('activate_trial_ip:'));
    assert.ok(!bucketA.includes('203.0.113.10'));

    const allowedDecision = await checkRateLimit(
      {
        rpc: async () => ({
          data: [{ allowed: true, remaining: 4, retry_after_seconds: 0 }],
          error: null,
        }),
      },
      bucketA,
      5,
      300
    );
    assert.deepEqual(allowedDecision, { allowed: true, remaining: 4, retryAfterSeconds: 0 });

    const blockedDecision = await checkRateLimit(
      {
        rpc: async () => ({
          data: [{ allowed: false, remaining: 0, retry_after_seconds: 120 }],
          error: null,
        }),
      },
      bucketA,
      5,
      300
    );
    assert.deepEqual(blockedDecision, { allowed: false, remaining: 0, retryAfterSeconds: 120 });
  });
});
