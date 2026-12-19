import { db } from 'sdk';
import {
  users,
  subscriptionPlans,
  subscriptions,
  subscriptionHistory,
  paymentRequests,
  adminAuditLogs,
} from '../schema.js';

export default async function () {
  const [
    usersRows,
    plansRows,
    subscriptionsRows,
    historyRows,
    paymentRows,
    auditRows,
  ] = await Promise.all([
    db.select().from(users).all(),
    db.select().from(subscriptionPlans).all(),
    db.select().from(subscriptions).all(),
    db.select().from(subscriptionHistory).all(),
    db.select().from(paymentRequests).all(),
    db.select().from(adminAuditLogs).all(),
  ]);

  const snapshot = {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    counts: {
      users: usersRows.length,
      subscription_plans: plansRows.length,
      subscriptions: subscriptionsRows.length,
      subscription_history: historyRows.length,
      payment_requests: paymentRows.length,
      admin_audit_logs: auditRows.length,
    },
    tables: {
      users: usersRows,
      subscription_plans: plansRows,
      subscriptions: subscriptionsRows,
      subscription_history: historyRows,
      payment_requests: paymentRows,
      admin_audit_logs: auditRows,
    },
  };

  return `__SNAPSHOT_JSON_START__${JSON.stringify(snapshot)}__SNAPSHOT_JSON_END__`;
}
