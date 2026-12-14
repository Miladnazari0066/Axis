import {
  table,
  integer,
  text,
  boolean,
  index,
  uniqueIndex,
  check,
  sql,
} from 'sdk/db';

// Telegram Serverless SQLite runs with foreign keys OFF (.references() / foreignKey() are unsupported).
// Cross-table integrity is enforced in application logic alongside explicit unique constraints.

export const users = table('users', {
  telegramUserId: integer('telegram_user_id').primaryKey(),
  username: text('username'),
  firstName: text('first_name'),
  trialUsed: boolean('trial_used').notNull().default(false),
  trialUsedAt: integer('trial_used_at'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const subscriptionPlans = table(
  'subscription_plans',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    durationDays: integer('duration_days').notNull(),
    priceToman: integer('price_toman').notNull(),
    description: text('description').notNull(),
    isTrial: boolean('is_trial').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => ({
    uidxPlansCode: uniqueIndex('uidx_plans_code').on(t.code),
    chkPlanDuration: check('chk_plan_duration', sql`duration_days > 0`),
    chkPlanPrice: check('chk_plan_price', sql`price_toman >= 0`),
  })
);

export const subscriptions = table(
  'subscriptions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    telegramUserId: integer('telegram_user_id').notNull(),
    planCode: text('plan_code').notNull(),
    subscriptionType: text('subscription_type').notNull(), // 'trial' | 'paid'
    trialLock: integer('trial_lock').notNull().default(0), // 1 for all trial rows (active, expired, revoked); 0 for paid
    status: text('status').notNull(), // 'active' | 'expired' | 'revoked'
    startTimestamp: integer('start_timestamp').notNull(),
    expirationTimestamp: integer('expiration_timestamp').notNull(),
    paymentReference: text('payment_reference'),
    grantedByAdminId: integer('granted_by_admin_id'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => ({
    uidxSubscriptionsTrialUser: uniqueIndex('uidx_subscriptions_trial_user')
      .on(t.telegramUserId)
      .where(sql`trial_lock = 1`),
    idxSubscriptionsUserStatus: index('idx_subscriptions_user_status').on(
      t.telegramUserId,
      t.status
    ),
    idxSubscriptionsExpiry: index('idx_subscriptions_expiry').on(
      t.status,
      t.expirationTimestamp
    ),
    chkTrialLock: check('chk_subscriptions_trial_lock', sql`trial_lock in (0, 1)`),
    chkSubType: check('chk_subscriptions_type', sql`subscription_type in ('trial', 'paid')`),
    chkSubStatus: check('chk_subscriptions_status', sql`status in ('active', 'expired', 'revoked')`),
  })
);

export const subscriptionHistory = table(
  'subscription_history',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    telegramUserId: integer('telegram_user_id').notNull(),
    subscriptionId: integer('subscription_id'),
    dedupKey: text('dedup_key').notNull(),
    eventType: text('event_type').notNull(), // 'trial_activated' | 'activated' | 'extended' | 'expired' | 'revoked'
    planCode: text('plan_code').notNull(),
    subscriptionType: text('subscription_type').notNull(),
    startTimestamp: integer('start_timestamp').notNull(),
    expirationTimestamp: integer('expiration_timestamp').notNull(),
    paymentReference: text('payment_reference'),
    actorTelegramId: integer('actor_telegram_id'),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    uidxHistoryDedupKey: uniqueIndex('uidx_history_dedup_key').on(t.dedupKey),
    idxHistoryUserCreated: index('idx_history_user_created').on(
      t.telegramUserId,
      t.createdAt
    ),
  })
);

// Phase 3 & Phase 4 tables defined in Phase 2 schema to keep future migrations clean.
export const paymentRequests = table(
  'payment_requests',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    telegramUserId: integer('telegram_user_id').notNull(),
    planCode: text('plan_code').notNull(),
    amountToman: integer('amount_toman').notNull(),
    trackingNumber: text('tracking_number').notNull(),
    receiptFileId: text('receipt_file_id'),
    status: text('status').notNull(), // 'pending' | 'approved' | 'rejected'
    reviewedByAdminId: integer('reviewed_by_admin_id'),
    reviewNote: text('review_note'),
    createdAt: integer('created_at').notNull(),
    reviewedAt: integer('reviewed_at'),
  },
  (t) => ({
    uidxPaymentTrackingNumber: uniqueIndex('uidx_payment_tracking_number').on(t.trackingNumber),
    idxPaymentUserStatus: index('idx_payment_user_status').on(t.telegramUserId, t.status),
  })
);

export const adminAuditLogs = table(
  'admin_audit_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    adminTelegramId: integer('admin_telegram_id').notNull(),
    command: text('command').notNull(),
    targetTelegramId: integer('target_telegram_id'),
    argumentsJson: text('arguments_json').notNull(),
    resultStatus: text('result_status').notNull(),
    resultMessage: text('result_message').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    idxAdminAuditCreated: index('idx_admin_audit_created').on(
      t.adminTelegramId,
      t.createdAt
    ),
  })
);
