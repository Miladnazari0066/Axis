import test from 'node:test';
import assert from 'node:assert/strict';
import { transformSnapshot, importSnapshotToSupabase } from './import-tgcloud-snapshot.mjs';

function fixture() {
  const now = 1760000000000;
  return {
    schemaVersion: 2,
    exportedAt: new Date(now).toISOString(),
    tables: {
      users: [{
        telegramUserId: 123456,
        username: 'milad',
        firstName: 'Milad',
        trialUsed: true,
        trialUsedAt: now,
        createdAt: now,
        updatedAt: now,
      }],
      subscription_plans: [
        { id: 1, code: 'trial_7d', name: 'Trial', durationDays: 7, priceToman: 0, description: 'Trial', isTrial: true, isActive: true, sortOrder: 1, updatedAt: now },
        { id: 2, code: 'sub_30d', name: '30 days', durationDays: 30, priceToman: 99000, description: 'Paid', isTrial: false, isActive: true, sortOrder: 2, updatedAt: now },
      ],
      subscriptions: [{
        id: 9, telegramUserId: 123456, planCode: 'trial_7d', subscriptionType: 'trial', trialLock: 1,
        status: 'active', startTimestamp: now, expirationTimestamp: now + 7 * 86400000,
        paymentReference: null, grantedByAdminId: null, createdAt: now, updatedAt: now,
      }],
      subscription_history: [{
        id: 10, telegramUserId: 123456, subscriptionId: 9, dedupKey: 'trial_activated:9',
        eventType: 'trial_activated', planCode: 'trial_7d', subscriptionType: 'trial',
        startTimestamp: now, expirationTimestamp: now + 7 * 86400000, paymentReference: null,
        actorTelegramId: 123456, note: 'trial', createdAt: now,
      }],
      payment_requests: [{
        id: 11, telegramUserId: 123456, planCode: 'sub_30d', amountToman: 99000,
        trackingNumber: 'TRACK-1', receiptFileId: null, status: 'approved',
        reviewedByAdminId: 777, reviewNote: null, createdAt: now, reviewedAt: now,
      }],
      admin_audit_logs: [{
        id: 12, adminTelegramId: 777, command: 'activate', targetTelegramId: 123456,
        argumentsJson: '{"plan":"trial_7d"}', resultStatus: 'success',
        resultMessage: 'ok', createdAt: now,
      }],
    },
  };
}

test('transforms legacy snapshot, preserves IDs and converts epoch milliseconds to ISO', () => {
  const result = transformSnapshot(fixture());
  assert.equal(result.records.users[0].telegram_user_id, 123456);
  assert.equal(result.records.subscriptions[0].id, 9);
  assert.equal(result.records.subscriptions[0].payment_request_id, null);
  assert.equal(result.records.users[0].created_at, new Date(1760000000000).toISOString());
  assert.deepEqual(result.records.admin_audit_logs[0].arguments_json, { plan: 'trial_7d' });
  assert.equal(result.counts.payment_requests, 1);
  assert.deepEqual(result.planCodes.sort(), ['sub_30d', 'trial_7d']);
});

test('rejects unsupported snapshot versions and broken foreign-key references', () => {
  const old = fixture();
  old.schemaVersion = 1;
  assert.throws(() => transformSnapshot(old), /schemaVersion/);

  const broken = fixture();
  broken.tables.subscriptions[0].telegramUserId = 999;
  assert.throws(() => transformSnapshot(broken), /missing user/);
});

test('rejects duplicate trial records and multiple pending payments for one user', () => {
  const duplicateTrial = fixture();
  duplicateTrial.tables.subscriptions.push({ ...duplicateTrial.tables.subscriptions[0], id: 13 });
  assert.throws(() => transformSnapshot(duplicateTrial), /Multiple trial rows/);

  const duplicatePending = fixture();
  duplicatePending.tables.payment_requests[0].status = 'pending';
  duplicatePending.tables.payment_requests.push({ ...duplicatePending.tables.payment_requests[0], id: 14, trackingNumber: 'TRACK-2' });
  assert.throws(() => transformSnapshot(duplicatePending), /Multiple pending/);
});

test('dry-run reports counts without requiring credentials or making requests', async () => {
  const transformed = transformSnapshot(fixture());
  const result = await importSnapshotToSupabase({ transformed, dryRun: true });
  assert.equal(result.mode, 'dry-run');
  assert.equal(result.imported.users, undefined);
  assert.equal(result.counts.users, 1);
});
