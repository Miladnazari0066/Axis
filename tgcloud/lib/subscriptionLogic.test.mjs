import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DAY_MS,
  DEFAULT_PLANS,
  computeRemainingDays,
  deriveEffectiveSubscriptionState,
  extractVerifiedUser,
  isSubscriptionActiveAt,
  isUniqueConstraintError,
} from './subscriptionLogic.js';

test('extractVerifiedUser rejects missing, empty, or invalid Telegram initData', () => {
  assert.throws(() => extractVerifiedUser(undefined), { code: 'UNAUTHORIZED' });
  assert.throws(() => extractVerifiedUser(null), { code: 'UNAUTHORIZED' });
  assert.throws(() => extractVerifiedUser({}), { code: 'UNAUTHORIZED' });
  assert.throws(() => extractVerifiedUser({ initData: null }), { code: 'UNAUTHORIZED' });
  assert.throws(() => extractVerifiedUser({ initData: {} }), { code: 'UNAUTHORIZED' });
  assert.throws(() => extractVerifiedUser({ initData: { user: {} } }), { code: 'UNAUTHORIZED' });
  assert.throws(() => extractVerifiedUser({ initData: { user: { id: 0 } } }), {
    code: 'UNAUTHORIZED',
  });
  assert.throws(() => extractVerifiedUser({ initData: { user: { id: -10 } } }), {
    code: 'UNAUTHORIZED',
  });
  assert.throws(() => extractVerifiedUser({ initData: { user: { id: '12345' } } }), {
    code: 'UNAUTHORIZED',
  });

  const valid = extractVerifiedUser({
    initData: {
      user: { id: 123456789, username: 'milad', first_name: 'Milad' },
    },
  });
  assert.deepEqual(valid, {
    id: 123456789,
    username: 'milad',
    first_name: 'Milad',
  });
});

test('DEFAULT_PLANS provides trial_7d, sub_30d, and sub_90d with valid durations and Toman prices', () => {
  const codes = DEFAULT_PLANS.map((p) => p.code);
  assert.deepEqual(codes, ['trial_7d', 'sub_30d', 'sub_90d']);
  assert.equal(DEFAULT_PLANS[0].durationDays, 7);
  assert.equal(DEFAULT_PLANS[0].priceToman, 0);
  assert.equal(DEFAULT_PLANS[0].isTrial, true);
  assert.equal(DEFAULT_PLANS[1].durationDays, 30);
  assert.equal(DEFAULT_PLANS[1].isTrial, false);
  assert.equal(DEFAULT_PLANS[2].durationDays, 90);
  assert.equal(DEFAULT_PLANS[2].isTrial, false);
});

test('isSubscriptionActiveAt and computeRemainingDays evaluate against current timestamp strictly', () => {
  const start = 1_700_000_000_000;
  const sub = {
    id: 1,
    planCode: 'trial_7d',
    subscriptionType: 'trial',
    trialLock: 1,
    status: 'active',
    startTimestamp: start,
    expirationTimestamp: start + 7 * DAY_MS,
  };

  assert.equal(isSubscriptionActiveAt(sub, start), true);
  assert.equal(isSubscriptionActiveAt(sub, start + 7 * DAY_MS - 1), true);
  assert.equal(isSubscriptionActiveAt(sub, start + 7 * DAY_MS), false);
  assert.equal(isSubscriptionActiveAt({ ...sub, status: 'revoked' }, start), false);

  assert.equal(computeRemainingDays(sub.expirationTimestamp, start), 7);
  assert.equal(computeRemainingDays(sub.expirationTimestamp, start + 6 * DAY_MS + 1000), 1);
  assert.equal(computeRemainingDays(sub.expirationTimestamp, start + 7 * DAY_MS), 0);
});

test('deriveEffectiveSubscriptionState distinguishes none, trial, active, expired, revoked and blocks repeat trial', () => {
  const now = 1_700_000_000_000;

  const fresh = deriveEffectiveSubscriptionState([], { trialUsed: false }, now);
  assert.equal(fresh.status, 'none');
  assert.equal(fresh.authorized, false);
  assert.equal(fresh.trialEligible, true);

  const pastTrial = {
    id: 1,
    planCode: 'trial_7d',
    subscriptionType: 'trial',
    trialLock: 1,
    status: 'active', // intentionally stale stored status to verify timestamp evaluation
    startTimestamp: now - 8 * DAY_MS,
    expirationTimestamp: now - DAY_MS,
  };
  const expiredState = deriveEffectiveSubscriptionState([pastTrial], { trialUsed: true }, now);
  assert.equal(expiredState.status, 'expired');
  assert.equal(expiredState.authorized, false);
  assert.equal(expiredState.trialEligible, false);

  const revokedTrial = { ...pastTrial, status: 'revoked', expirationTimestamp: now + DAY_MS };
  const revokedState = deriveEffectiveSubscriptionState([revokedTrial], { trialUsed: true }, now);
  assert.equal(revokedState.status, 'revoked');
  assert.equal(revokedState.authorized, false);
  assert.equal(revokedState.trialEligible, false);
});

test('isUniqueConstraintError identifies SQLite constraint failures reliably', () => {
  const direct = new Error('UNIQUE constraint failed: subscriptions.telegram_user_id');
  direct.code = 'SQLITE_CONSTRAINT_UNIQUE';
  assert.equal(isUniqueConstraintError(direct), true);

  const nested = new Error('Query failed');
  nested.cause = { code: 'SQLITE_CONSTRAINT', message: 'constraint failed' };
  assert.equal(isUniqueConstraintError(nested), true);

  assert.equal(isUniqueConstraintError(new Error('Network timeout')), false);
});
