import assert from 'node:assert/strict';
import test from 'node:test';
import { DAY_MS, createSubscriptionRepo } from './subscriptionLogic.js';

// Simulated Drizzle/SQLite adapter enforcing tgcloud/schema.js primary keys,
// unique indexes, and partial unique index (telegram_user_id WHERE trial_lock = 1).
function createSimulatedSqliteHarness() {
  const store = {
    users: [],
    subscription_plans: [],
    subscriptions: [],
    subscription_history: [],
    payment_requests: [],
    admin_audit_logs: [],
  };
  const autoIds = {
    subscription_plans: 1,
    subscriptions: 1,
    subscription_history: 1,
    payment_requests: 1,
    admin_audit_logs: 1,
  };

  const tables = {
    users: { __name: 'users', telegramUserId: { key: 'telegramUserId' } },
    subscriptionPlans: { __name: 'subscription_plans', code: { key: 'code' } },
    subscriptions: {
      __name: 'subscriptions',
      id: { key: 'id' },
      telegramUserId: { key: 'telegramUserId' },
      status: { key: 'status' },
      expirationTimestamp: { key: 'expirationTimestamp' },
    },
    subscriptionHistory: {
      __name: 'subscription_history',
      id: { key: 'id' },
      telegramUserId: { key: 'telegramUserId' },
      createdAt: { key: 'createdAt' },
      dedupKey: { key: 'dedupKey' },
    },
    paymentRequests: {
      __name: 'payment_requests',
      id: { key: 'id' },
      trackingNumber: { key: 'trackingNumber' },
    },
    adminAuditLogs: { __name: 'admin_audit_logs', id: { key: 'id' } },
  };

  const eq = (col, val) => (row) => row[col.key] === val;
  const lte = (col, val) => (row) => row[col.key] <= val;
  const and = (...preds) => (row) => preds.every((p) => p(row));
  const desc = (col) => ({ key: col.key, dir: 'desc' });

  function makeUniqueErr(msg) {
    const err = new Error(msg);
    err.code = 'SQLITE_CONSTRAINT_UNIQUE';
    return err;
  }

  function assertConstraints(tableName, candidate, ignoreRow = null) {
    const rows = store[tableName].filter((r) => r !== ignoreRow);
    if (tableName === 'users') {
      if (rows.some((r) => r.telegramUserId === candidate.telegramUserId)) {
        throw makeUniqueErr('UNIQUE constraint failed: users.telegram_user_id');
      }
    } else if (tableName === 'subscription_plans') {
      if (rows.some((r) => r.code === candidate.code)) {
        throw makeUniqueErr('UNIQUE constraint failed: subscription_plans.code');
      }
    } else if (tableName === 'subscriptions') {
      // Partial unique index: uidx_subscriptions_trial_user ON (telegram_user_id) WHERE trial_lock = 1
      if (
        candidate.trialLock === 1 &&
        rows.some((r) => r.telegramUserId === candidate.telegramUserId && r.trialLock === 1)
      ) {
        throw makeUniqueErr('UNIQUE constraint failed: uidx_subscriptions_trial_user');
      }
    } else if (tableName === 'subscription_history') {
      if (rows.some((r) => r.dedupKey === candidate.dedupKey)) {
        throw makeUniqueErr('UNIQUE constraint failed: subscription_history.dedup_key');
      }
    } else if (tableName === 'payment_requests') {
      if (rows.some((r) => r.trackingNumber === candidate.trackingNumber)) {
        throw makeUniqueErr('UNIQUE constraint failed: payment_requests.tracking_number');
      }
    }
  }

  class MockEndpointError extends Error {
    constructor(message, parameters) {
      super(message);
      this.name = 'EndpointError';
      this.parameters = parameters;
    }
  }

  const db = {
    select() {
      let tableName = '';
      let predicate = () => true;
      let orderSpecs = [];
      let limitN = Infinity;

      const builder = {
        from(tbl) {
          tableName = tbl.__name;
          return builder;
        },
        where(pred) {
          predicate = pred;
          return builder;
        },
        orderBy(...specs) {
          orderSpecs = specs;
          return builder;
        },
        limit(n) {
          limitN = n;
          return builder;
        },
        async all() {
          await Promise.resolve();
          let out = store[tableName].filter(predicate).map((r) => ({ ...r }));
          if (orderSpecs.length > 0) {
            out.sort((a, b) => {
              for (const spec of orderSpecs) {
                const av = a[spec.key];
                const bv = b[spec.key];
                if (av !== bv) return spec.dir === 'desc' ? bv - av : av - bv;
              }
              return 0;
            });
          }
          return out.slice(0, limitN);
        },
      };
      return builder;
    },

    insert(tbl) {
      const tableName = tbl.__name;
      let payload = null;
      let conflictUpdate = null;

      const builder = {
        values(val) {
          payload = val;
          return builder;
        },
        onConflictDoUpdate(cfg) {
          conflictUpdate = cfg;
          return builder;
        },
        returning() {
          return builder;
        },
        async run() {
          await Promise.resolve();
          const items = Array.isArray(payload) ? payload : [payload];
          const out = [];
          for (const item of items) {
            if (conflictUpdate) {
              const targetKey = conflictUpdate.target.key;
              const existing = store[tableName].find((r) => r[targetKey] === item[targetKey]);
              if (existing) {
                Object.assign(existing, conflictUpdate.set);
                out.push({ ...existing });
                continue;
              }
            }
            const nextRow = { ...item };
            if (tableName !== 'users' && nextRow.id == null) {
              nextRow.id = autoIds[tableName]++;
            }
            assertConstraints(tableName, nextRow);
            store[tableName].push(nextRow);
            out.push({ ...nextRow });
          }
          return out;
        },
      };
      return builder;
    },

    update(tbl) {
      const tableName = tbl.__name;
      let patch = {};
      let predicate = () => true;
      const builder = {
        set(val) {
          patch = val;
          return builder;
        },
        where(pred) {
          predicate = pred;
          return builder;
        },
        returning() {
          return builder;
        },
        async run() {
          await Promise.resolve();
          const out = [];
          for (const row of store[tableName]) {
            if (!predicate(row)) continue;
            const candidate = { ...row, ...patch };
            assertConstraints(tableName, candidate, row);
            Object.assign(row, patch);
            out.push({ ...row });
          }
          return out;
        },
      };
      return builder;
    },
  };

  const repo = createSubscriptionRepo({
    db,
    tables,
    ops: { eq, and, lte, desc },
    ErrorClass: MockEndpointError,
  });

  return { store, repo, MockEndpointError };
}

test('simultaneous trial activations allow only one trial row via partial unique index', async () => {
  const { store, repo } = createSimulatedSqliteHarness();
  const user = { id: 777001, username: 'concurrent_user', first_name: 'Ali' };
  const now = 1_700_000_000_000;

  const [a, b] = await Promise.allSettled([
    repo.activateTrial(user, now),
    repo.activateTrial(user, now),
  ]);

  const succeeded = [a, b].filter((r) => r.status === 'fulfilled');
  const rejected = [a, b].filter((r) => r.status === 'rejected');

  assert.equal(succeeded.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.parameters.code, 'TRIAL_ALREADY_USED');
  assert.equal(store.subscriptions.length, 1);
  assert.equal(store.subscriptions[0].trialLock, 1);
});

test('halfway activation failure keeps trial safe and heals missing history without granting a second trial', async () => {
  const { store, repo } = createSimulatedSqliteHarness();
  const user = { id: 777002, username: 'halfway_user', first_name: 'Sara' };
  const now = 1_700_000_000_000;

  await assert.rejects(
    () =>
      repo.activateTrial(user, now, {
        afterSubscriptionInsert: async () => {
          throw new Error('SIMULATED_NETWORK_DROP');
        },
      }),
    /SIMULATED_NETWORK_DROP/
  );

  // Subscriptions already committed atomically with trialLock = 1; secondary writes did not run yet
  assert.equal(store.subscriptions.length, 1);
  assert.equal(store.subscription_history.length, 0);
  assert.equal(store.users[0].trialUsed, false);

  // Retry cannot grant a second trial
  await assert.rejects(
    () => repo.activateTrial(user, now + 5000),
    (err) => err?.parameters?.code === 'TRIAL_ALREADY_USED'
  );

  // Next context fetch heals missing history & user mirror idempotently
  const ctx = await repo.getSubscriptionContext(user, now + 6000);
  assert.equal(ctx.subscription.status, 'trial');
  assert.equal(ctx.user.trialUsed, true);
  assert.equal(store.subscription_history.length, 1);
  assert.equal(store.subscription_history[0].eventType, 'trial_activated');
});

test('expired and revoked trials cannot be re-activated', async () => {
  const { store, repo } = createSimulatedSqliteHarness();
  const now = 1_700_000_000_000;

  const expiredUser = { id: 777003, username: 'exp_user', first_name: 'Reza' };
  await repo.activateTrial(expiredUser, now - 10 * DAY_MS);

  const expiredCtx = await repo.getSubscriptionContext(expiredUser, now);
  assert.equal(expiredCtx.subscription.status, 'expired');
  assert.equal(expiredCtx.subscription.trialEligible, false);

  await assert.rejects(
    () => repo.activateTrial(expiredUser, now),
    (err) => err?.parameters?.code === 'TRIAL_ALREADY_USED'
  );

  const revokedUser = { id: 777004, username: 'rev_user', first_name: 'Neda' };
  await repo.activateTrial(revokedUser, now);
  store.subscriptions.find((s) => s.telegramUserId === revokedUser.id).status = 'revoked';

  const revokedCtx = await repo.getSubscriptionContext(revokedUser, now + 1000);
  assert.equal(revokedCtx.subscription.status, 'revoked');
  assert.equal(revokedCtx.subscription.trialEligible, false);

  await assert.rejects(
    () => repo.activateTrial(revokedUser, now + 2000),
    (err) => err?.parameters?.code === 'TRIAL_ALREADY_USED'
  );
});

test('duplicate payment tracking numbers are rejected atomically', async () => {
  const { store, repo } = createSimulatedSqliteHarness();
  const now = 1_700_000_000_000;

  const [p1, p2] = await Promise.allSettled([
    repo.recordPaymentTrackingConstraintCheck({
      telegramUserId: 777001,
      planCode: 'sub_30d',
      amountToman: 99000,
      trackingNumber: 'TRK-998877',
      nowMs: now,
    }),
    repo.recordPaymentTrackingConstraintCheck({
      telegramUserId: 777002,
      planCode: 'sub_30d',
      amountToman: 99000,
      trackingNumber: 'TRK-998877',
      nowMs: now,
    }),
  ]);

  const ok = [p1, p2].filter((r) => r.status === 'fulfilled');
  const fail = [p1, p2].filter((r) => r.status === 'rejected');
  assert.equal(ok.length, 1);
  assert.equal(fail.length, 1);
  assert.equal(fail[0].reason.parameters.code, 'DUPLICATE_TRACKING_NUMBER');
  assert.equal(store.payment_requests.length, 1);
});

test('verifyAccess enforces real-time timestamp expiration immediately before cron runs', async () => {
  const { store, repo } = createSimulatedSqliteHarness();
  const user = { id: 777005, username: 'rt_user', first_name: 'Omid' };
  const start = 1_700_000_000_000;

  await repo.activateTrial(user, start);
  const validNow = await repo.verifyAccess(user, 'create_transaction', start + DAY_MS);
  assert.equal(validNow.authorized, true);
  assert.equal(validNow.status, 'trial');

  // Jump past 7 days without calling expireAllOverdueSubscriptions first
  const pastExpiry = start + 7 * DAY_MS + 1;
  const expiredNow = await repo.verifyAccess(user, 'create_transaction', pastExpiry);
  assert.equal(expiredNow.authorized, false);
  assert.equal(expiredNow.status, 'expired');
  assert.equal(expiredNow.readOnlyFallbackAllowed, true);
  assert.equal(store.subscriptions[0].status, 'expired');
});
