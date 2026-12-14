import { db } from 'sdk';
import { eq, inArray } from 'sdk/db';
import {
  users,
  subscriptions,
  subscriptionHistory,
  paymentRequests,
  adminAuditLogs,
} from '../schema.js';
import { subscriptionRepo } from '../lib/subscriptionRepo.js';

const SYNTHETIC_IDS = [
  990000000001,
  990000000002,
  990000000003,
  990000000004,
  990000000005,
];
const SYNTHETIC_TRACKING = 'STAGING-TEST-TRK-001';

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Staging integration assertion failed: ${message}`);
  }
}

async function cleanupSyntheticTestData() {
  // Children/logs before parent user rows (no foreign keys in tgcloud SQLite)
  await db
    .delete(subscriptionHistory)
    .where(inArray(subscriptionHistory.telegramUserId, SYNTHETIC_IDS))
    .run();
  await db
    .delete(paymentRequests)
    .where(inArray(paymentRequests.telegramUserId, SYNTHETIC_IDS))
    .run();
  await db
    .delete(paymentRequests)
    .where(eq(paymentRequests.trackingNumber, SYNTHETIC_TRACKING))
    .run();
  await db
    .delete(adminAuditLogs)
    .where(inArray(adminAuditLogs.targetTelegramId, SYNTHETIC_IDS))
    .run();
  await db
    .delete(subscriptions)
    .where(inArray(subscriptions.telegramUserId, SYNTHETIC_IDS))
    .run();
  await db
    .delete(users)
    .where(inArray(users.telegramUserId, SYNTHETIC_IDS))
    .run();
}

export default async function () {
  const results = [];
  await cleanupSyntheticTestData();

  try {
    const baseNow = Date.now();

    // 1. Concurrent trial activation race test against real SQLite partial unique index
    const u1 = { id: SYNTHETIC_IDS[0], username: 'staging_race', first_name: 'Race' };
    const [r1, r2] = await Promise.allSettled([
      subscriptionRepo.activateTrial(u1, baseNow),
      subscriptionRepo.activateTrial(u1, baseNow),
    ]);
    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
    const rejected = [r1, r2].filter((r) => r.status === 'rejected');
    assert(fulfilled.length === 1, `Expected 1 concurrent fulfillment, got ${fulfilled.length}`);
    assert(rejected.length === 1, `Expected 1 concurrent rejection, got ${rejected.length}`);
    const u1Subs = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.telegramUserId, u1.id))
      .all();
    assert(u1Subs.length === 1, `Expected 1 subscription row for u1, got ${u1Subs.length}`);
    results.push('concurrent_trial_activation_ok');

    // 2. Halfway failure test + idempotent repair
    const u2 = { id: SYNTHETIC_IDS[1], username: 'staging_halfway', first_name: 'Halfway' };
    let halfwayFailed = false;
    try {
      await subscriptionRepo.activateTrial(u2, baseNow, {
        afterSubscriptionInsert: async () => {
          throw new Error('SIMULATED_HALFWAY_FAILURE');
        },
      });
    } catch (err) {
      halfwayFailed = String(err?.message || '').includes('SIMULATED_HALFWAY_FAILURE');
    }
    assert(halfwayFailed, 'Expected simulated halfway failure to throw');

    let secondAttemptBlocked = false;
    try {
      await subscriptionRepo.activateTrial(u2, baseNow + 1000);
    } catch (err) {
      secondAttemptBlocked = err?.parameters?.code === 'TRIAL_ALREADY_USED';
    }
    assert(secondAttemptBlocked, 'Expected retry after halfway failure to reject TRIAL_ALREADY_USED');

    const repairedContext = await subscriptionRepo.getSubscriptionContext(u2, baseNow + 2000);
    assert(repairedContext.subscription.status === 'trial', 'Expected valid active trial after halfway failure');
    assert(repairedContext.history.length >= 1, 'Expected missing trial_activated history to heal idempotently');
    results.push('halfway_failure_recovery_ok');

    // 3. Expired and revoked trial reuse blocked
    const u3 = { id: SYNTHETIC_IDS[2], username: 'staging_expired', first_name: 'Expired' };
    await subscriptionRepo.activateTrial(u3, baseNow - 10 * 24 * 60 * 60 * 1000);
    const expiredStatus = await subscriptionRepo.getSubscriptionContext(u3, baseNow);
    assert(expiredStatus.subscription.status === 'expired', 'Expected past trial to expire immediately');
    let expiredRetryBlocked = false;
    try {
      await subscriptionRepo.activateTrial(u3, baseNow);
    } catch (err) {
      expiredRetryBlocked = err?.parameters?.code === 'TRIAL_ALREADY_USED';
    }
    assert(expiredRetryBlocked, 'Expected expired trial reuse to be rejected');

    const u4 = { id: SYNTHETIC_IDS[3], username: 'staging_revoked', first_name: 'Revoked' };
    await subscriptionRepo.activateTrial(u4, baseNow);
    await db
      .update(subscriptions)
      .set({ status: 'revoked', updatedAt: baseNow })
      .where(eq(subscriptions.telegramUserId, u4.id))
      .run();
    let revokedRetryBlocked = false;
    try {
      await subscriptionRepo.activateTrial(u4, baseNow + 1000);
    } catch (err) {
      revokedRetryBlocked = err?.parameters?.code === 'TRIAL_ALREADY_USED';
    }
    assert(revokedRetryBlocked, 'Expected revoked trial reuse to be rejected');
    results.push('expired_and_revoked_trial_blocked_ok');

    // 4. Duplicate payment tracking number rejected by SQLite unique constraint
    await subscriptionRepo.recordPaymentTrackingConstraintCheck({
      telegramUserId: SYNTHETIC_IDS[0],
      planCode: 'sub_30d',
      amountToman: 99000,
      trackingNumber: SYNTHETIC_TRACKING,
      nowMs: baseNow,
    });
    let duplicateTrackingBlocked = false;
    try {
      await subscriptionRepo.recordPaymentTrackingConstraintCheck({
        telegramUserId: SYNTHETIC_IDS[1],
        planCode: 'sub_30d',
        amountToman: 99000,
        trackingNumber: SYNTHETIC_TRACKING,
        nowMs: baseNow + 10,
      });
    } catch (err) {
      duplicateTrackingBlocked = err?.parameters?.code === 'DUPLICATE_TRACKING_NUMBER';
    }
    assert(duplicateTrackingBlocked, 'Expected duplicate tracking number to be blocked');
    results.push('duplicate_tracking_blocked_ok');

    // 5. Request-time expiration before cron runs
    const u5 = { id: SYNTHETIC_IDS[4], username: 'staging_rt_exp', first_name: 'Realtime' };
    await subscriptionRepo.activateTrial(u5, baseNow);
    const futureNow = baseNow + 8 * 24 * 60 * 60 * 1000;
    const access = await subscriptionRepo.verifyAccess(u5, 'create_transaction', futureNow);
    assert(access.authorized === false, 'Expected verifyAccess to deny past expiration without waiting for cron');
    assert(access.status === 'expired', `Expected status expired, got ${access.status}`);
    results.push('realtime_expiration_ok');

    return { ok: true, passed: results };
  } finally {
    await cleanupSyntheticTestData();
  }
}
