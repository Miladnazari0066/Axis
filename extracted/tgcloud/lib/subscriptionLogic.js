export const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_PLANS = Object.freeze([
  {
    code: 'trial_7d',
    name: 'آزمایشی ۷ روزه',
    durationDays: 7,
    priceToman: 0,
    description: 'دسترسی کامل به تمامی امکانات اکسیس به مدت ۷ روز (یک‌بار برای هر کاربر)',
    isTrial: true,
    isActive: true,
    sortOrder: 1,
  },
  {
    code: 'sub_30d',
    name: 'اشتراک ۳۰ روزه',
    durationDays: 30,
    priceToman: 99000,
    description: 'دسترسی کامل به ثبت، ویرایش و امکانات ویژه اکسیس به مدت ۳۰ روز',
    isTrial: false,
    isActive: true,
    sortOrder: 2,
  },
  {
    code: 'sub_90d',
    name: 'اشتراک ۹۰ روزه',
    durationDays: 90,
    priceToman: 249000,
    description: 'دسترسی کامل سه ماهه اکسیس با صرفه اقتصادی بیشتر',
    isTrial: false,
    isActive: true,
    sortOrder: 3,
  },
]);

export function extractVerifiedUser(ctx) {
  if (!ctx || typeof ctx !== 'object') {
    const err = new Error('Missing request context');
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  const user = ctx.initData && typeof ctx.initData === 'object' ? ctx.initData.user : null;
  if (!user || typeof user !== 'object') {
    const err = new Error('Missing verified Telegram initData user');
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  if (!Number.isSafeInteger(user.id) || user.id <= 0) {
    const err = new Error('Invalid Telegram user ID in initData');
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  return {
    id: user.id,
    username: typeof user.username === 'string' && user.username.trim() ? user.username.trim() : null,
    first_name:
      typeof user.first_name === 'string' && user.first_name.trim() ? user.first_name.trim() : null,
  };
}

export function isUniqueConstraintError(err) {
  let curr = err;
  for (let depth = 0; depth < 5 && curr; depth += 1) {
    const code = typeof curr.code === 'string' ? curr.code.toUpperCase() : '';
    const msg = typeof curr.message === 'string' ? curr.message.toUpperCase() : '';
    if (
      code.includes('SQLITE_CONSTRAINT') ||
      code === 'UNIQUE_CONSTRAINT' ||
      msg.includes('UNIQUE CONSTRAINT') ||
      msg.includes('SQLITE_CONSTRAINT_UNIQUE') ||
      msg.includes('CONSTRAINT FAILED')
    ) {
      return true;
    }
    curr = curr.cause;
  }
  return false;
}

export function isSubscriptionActiveAt(sub, nowMs) {
  if (!sub || sub.status !== 'active') return false;
  if (!Number.isFinite(sub.expirationTimestamp)) return false;
  return nowMs < sub.expirationTimestamp;
}

export function computeRemainingDays(expirationTimestamp, nowMs) {
  if (!Number.isFinite(expirationTimestamp) || nowMs >= expirationTimestamp) {
    return 0;
  }
  return Math.max(1, Math.ceil((expirationTimestamp - nowMs) / DAY_MS));
}

export function deriveEffectiveSubscriptionState(subscriptionsList, userRecord, nowMs) {
  const sorted = [...(subscriptionsList || [])].sort((a, b) => {
    if (b.startTimestamp !== a.startTimestamp) return b.startTimestamp - a.startTimestamp;
    return (b.id ?? 0) - (a.id ?? 0);
  });

  const activeSub = sorted.find((sub) => isSubscriptionActiveAt(sub, nowMs)) ?? null;
  const trialRow =
    sorted.find((sub) => sub.trialLock === 1 || sub.subscriptionType === 'trial') ?? null;
  const hasAnyTrial = Boolean(trialRow || userRecord?.trialUsed);

  if (activeSub) {
    return {
      status: activeSub.subscriptionType === 'trial' ? 'trial' : 'active',
      authorized: true,
      activeSubscription: activeSub,
      latestSubscription: activeSub,
      remainingDays: computeRemainingDays(activeSub.expirationTimestamp, nowMs),
      expirationTimestamp: activeSub.expirationTimestamp,
      trialEligible: false,
      trialUsed: true,
      hasExpiredTrialOrPaid: false,
    };
  }

  const latest = sorted[0] ?? null;
  let effectiveStatus = 'none';
  if (latest) {
    if (latest.status === 'revoked') {
      effectiveStatus = 'revoked';
    } else {
      effectiveStatus = 'expired';
    }
  }

  return {
    status: effectiveStatus,
    authorized: false,
    activeSubscription: null,
    latestSubscription: latest,
    remainingDays: 0,
    expirationTimestamp: latest ? latest.expirationTimestamp : null,
    trialEligible: !hasAnyTrial,
    trialUsed: hasAnyTrial,
    hasExpiredTrialOrPaid: Boolean(latest),
  };
}

export function createSubscriptionRepo({ db, tables, ops, ErrorClass }) {
  const { users, subscriptionPlans, subscriptions, subscriptionHistory, paymentRequests } = tables;
  const { eq, and, lte, desc } = ops;

  function makeAppError(message, parameters) {
    if (ErrorClass) {
      return new ErrorClass(message, parameters);
    }
    const err = new Error(message);
    err.parameters = parameters;
    return err;
  }

  async function upsertUser(tgUser, nowMs) {
    const rows = await db
      .insert(users)
      .values({
        telegramUserId: tgUser.id,
        username: tgUser.username ?? null,
        firstName: tgUser.first_name ?? null,
        trialUsed: false,
        trialUsedAt: null,
        createdAt: nowMs,
        updatedAt: nowMs,
      })
      .onConflictDoUpdate({
        target: users.telegramUserId,
        set: {
          username: tgUser.username ?? null,
          firstName: tgUser.first_name ?? null,
          updatedAt: nowMs,
        },
      })
      .returning()
      .run();
    return rows[0];
  }

  async function ensureDefaultPlans(nowMs) {
    const existing = await db.select().from(subscriptionPlans).all();
    const existingCodes = new Set(existing.map((p) => p.code));

    for (const plan of DEFAULT_PLANS) {
      if (existingCodes.has(plan.code)) continue;
      try {
        await db
          .insert(subscriptionPlans)
          .values({
            ...plan,
            updatedAt: nowMs,
          })
          .returning()
          .run();
      } catch (err) {
        if (!isUniqueConstraintError(err)) throw err;
      }
    }

    const allPlans = await db.select().from(subscriptionPlans).all();
    return [...allPlans].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }

  async function insertHistoryIdempotent(entry) {
    try {
      await db.insert(subscriptionHistory).values(entry).returning().run();
      return true;
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return false;
      }
      throw err;
    }
  }

  async function expireOverdueRows(overdueRows, nowMs) {
    let expiredCount = 0;
    for (const sub of overdueRows) {
      const updated = await db
        .update(subscriptions)
        .set({ status: 'expired', updatedAt: nowMs })
        .where(and(eq(subscriptions.id, sub.id), eq(subscriptions.status, 'active')))
        .returning()
        .run();

      if (updated.length > 0) {
        expiredCount += 1;
        await insertHistoryIdempotent({
          telegramUserId: sub.telegramUserId,
          subscriptionId: sub.id,
          dedupKey: `expired:${sub.id}`,
          eventType: 'expired',
          planCode: sub.planCode,
          subscriptionType: sub.subscriptionType,
          startTimestamp: sub.startTimestamp,
          expirationTimestamp: sub.expirationTimestamp,
          paymentReference: sub.paymentReference ?? null,
          actorTelegramId: null,
          note: 'انقضای خودکار اشتراک پس از پایان مهلت',
          createdAt: nowMs,
        });
      }
    }
    return expiredCount;
  }

  async function expireUserOverdueSubscriptions(telegramUserId, nowMs) {
    const overdue = await db
      .select()
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.telegramUserId, telegramUserId),
          eq(subscriptions.status, 'active'),
          lte(subscriptions.expirationTimestamp, nowMs)
        )
      )
      .all();

    if (overdue.length === 0) return 0;
    return expireOverdueRows(overdue, nowMs);
  }

  async function expireAllOverdueSubscriptions(nowMs = Date.now()) {
    const overdue = await db
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.status, 'active'), lte(subscriptions.expirationTimestamp, nowMs)))
      .all();

    if (overdue.length === 0) {
      return { checkedAt: nowMs, expiredCount: 0 };
    }
    const expiredCount = await expireOverdueRows(overdue, nowMs);
    return { checkedAt: nowMs, expiredCount };
  }

  async function healTrialArtifactsIfNeeded(userRow, userSubs, nowMs) {
    const trialRow = userSubs.find(
      (sub) => sub.trialLock === 1 || sub.subscriptionType === 'trial'
    );
    if (!trialRow) return userRow;

    await insertHistoryIdempotent({
      telegramUserId: trialRow.telegramUserId,
      subscriptionId: trialRow.id,
      dedupKey: `trial_activated:${trialRow.id}`,
      eventType: 'trial_activated',
      planCode: trialRow.planCode,
      subscriptionType: trialRow.subscriptionType,
      startTimestamp: trialRow.startTimestamp,
      expirationTimestamp: trialRow.expirationTimestamp,
      paymentReference: trialRow.paymentReference ?? null,
      actorTelegramId: trialRow.telegramUserId,
      note: 'فعال‌سازی دوره آزمایشی ۷ روزه',
      createdAt: trialRow.createdAt ?? nowMs,
    });

    if (userRow && !userRow.trialUsed) {
      const updated = await db
        .update(users)
        .set({
          trialUsed: true,
          trialUsedAt: trialRow.createdAt ?? nowMs,
          updatedAt: nowMs,
        })
        .where(eq(users.telegramUserId, userRow.telegramUserId))
        .returning()
        .run();
      return updated[0] ?? userRow;
    }

    return userRow;
  }

  async function getSubscriptionContext(tgUser, nowMs = Date.now()) {
    let userRow = await upsertUser(tgUser, nowMs);
    const plans = await ensureDefaultPlans(nowMs);

    await expireUserOverdueSubscriptions(tgUser.id, nowMs);

    const userSubs = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.telegramUserId, tgUser.id))
      .all();

    userRow = await healTrialArtifactsIfNeeded(userRow, userSubs, nowMs);

    const state = deriveEffectiveSubscriptionState(userSubs, userRow, nowMs);

    const history = await db
      .select()
      .from(subscriptionHistory)
      .where(eq(subscriptionHistory.telegramUserId, tgUser.id))
      .orderBy(desc(subscriptionHistory.createdAt), desc(subscriptionHistory.id))
      .limit(25)
      .all();

    const activePlan = state.latestSubscription
      ? plans.find((p) => p.code === state.latestSubscription.planCode) ?? null
      : null;

    return {
      user: {
        telegramUserId: userRow.telegramUserId,
        username: userRow.username,
        firstName: userRow.firstName,
        trialUsed: state.trialUsed,
      },
      subscription: {
        status: state.status,
        authorized: state.authorized,
        planCode: state.latestSubscription?.planCode ?? null,
        planName: activePlan?.name ?? null,
        subscriptionType: state.latestSubscription?.subscriptionType ?? null,
        startTimestamp: state.latestSubscription?.startTimestamp ?? null,
        expirationTimestamp: state.expirationTimestamp,
        remainingDays: state.remainingDays,
        paymentReference: state.latestSubscription?.paymentReference ?? null,
        trialEligible: state.trialEligible,
      },
      plans: plans
        .filter((p) => p.isActive)
        .map((p) => ({
          code: p.code,
          name: p.name,
          durationDays: p.durationDays,
          priceToman: p.priceToman,
          description: p.description,
          isTrial: Boolean(p.isTrial),
        })),
      history: history.map((h) => ({
        id: h.id,
        eventType: h.eventType,
        planCode: h.planCode,
        subscriptionType: h.subscriptionType,
        startTimestamp: h.startTimestamp,
        expirationTimestamp: h.expirationTimestamp,
        paymentReference: h.paymentReference ?? null,
        note: h.note ?? null,
        createdAt: h.createdAt,
      })),
      checkedAt: nowMs,
    };
  }

  async function activateTrial(tgUser, nowMs = Date.now(), testHooks = undefined) {
    await upsertUser(tgUser, nowMs);
    const plans = await ensureDefaultPlans(nowMs);
    const trialPlan = plans.find((p) => p.code === 'trial_7d' && p.isTrial && p.isActive);
    if (!trialPlan) {
      throw makeAppError('طرح آزمایشی در حال حاضر غیرفعال است.', {
        code: 'TRIAL_PLAN_UNAVAILABLE',
      });
    }

    await expireUserOverdueSubscriptions(tgUser.id, nowMs);

    const existingSubs = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.telegramUserId, tgUser.id))
      .all();

    if (existingSubs.some((sub) => sub.trialLock === 1 || sub.subscriptionType === 'trial')) {
      throw makeAppError('دوره آزمایشی ۷ روزه فقط یک‌بار برای هر کاربر قابل فعال‌سازی است.', {
        code: 'TRIAL_ALREADY_USED',
      });
    }

    if (existingSubs.some((sub) => isSubscriptionActiveAt(sub, nowMs))) {
      throw makeAppError('شما هم‌اکنون اشتراک فعال دارید.', {
        code: 'ACTIVE_SUBSCRIPTION_EXISTS',
      });
    }

    const expirationTimestamp = nowMs + trialPlan.durationDays * DAY_MS;

    // Single documented atomic INSERT protected by partial unique index
    // uidx_subscriptions_trial_user ON (telegram_user_id) WHERE trial_lock = 1
    let createdSub;
    try {
      const inserted = await db
        .insert(subscriptions)
        .values({
          telegramUserId: tgUser.id,
          planCode: trialPlan.code,
          subscriptionType: 'trial',
          trialLock: 1,
          status: 'active',
          startTimestamp: nowMs,
          expirationTimestamp,
          paymentReference: null,
          grantedByAdminId: null,
          createdAt: nowMs,
          updatedAt: nowMs,
        })
        .returning()
        .run();
      createdSub = inserted[0];
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw makeAppError('دوره آزمایشی ۷ روزه قبلاً برای حساب شما فعال شده است.', {
          code: 'TRIAL_ALREADY_USED',
        });
      }
      throw err;
    }

    if (testHooks && typeof testHooks.afterSubscriptionInsert === 'function') {
      await testHooks.afterSubscriptionInsert(createdSub);
    }

    await db
      .update(users)
      .set({
        trialUsed: true,
        trialUsedAt: nowMs,
        updatedAt: nowMs,
      })
      .where(eq(users.telegramUserId, tgUser.id))
      .run();

    await insertHistoryIdempotent({
      telegramUserId: tgUser.id,
      subscriptionId: createdSub.id,
      dedupKey: `trial_activated:${createdSub.id}`,
      eventType: 'trial_activated',
      planCode: trialPlan.code,
      subscriptionType: 'trial',
      startTimestamp: nowMs,
      expirationTimestamp,
      paymentReference: null,
      actorTelegramId: tgUser.id,
      note: 'فعال‌سازی دوره آزمایشی ۷ روزه',
      createdAt: nowMs,
    });

    return getSubscriptionContext(tgUser, nowMs);
  }

  async function verifyAccess(tgUser, action = 'general', nowMs = Date.now()) {
    const context = await getSubscriptionContext(tgUser, nowMs);
    return {
      authorized: context.subscription.authorized,
      status: context.subscription.status,
      planCode: context.subscription.planCode,
      subscriptionType: context.subscription.subscriptionType,
      expirationTimestamp: context.subscription.expirationTimestamp,
      remainingDays: context.subscription.remainingDays,
      readOnlyFallbackAllowed: true,
      action: typeof action === 'string' && action.trim() ? action.trim() : 'general',
      checkedAt: nowMs,
    };
  }

  async function recordPaymentTrackingConstraintCheck({
    telegramUserId,
    planCode,
    amountToman,
    trackingNumber,
    nowMs = Date.now(),
  }) {
    const normalizedTracking = typeof trackingNumber === 'string' ? trackingNumber.trim() : '';
    if (!normalizedTracking) {
      throw makeAppError('شماره پیگیری نامعتبر است.', { code: 'INVALID_TRACKING_NUMBER' });
    }
    try {
      const inserted = await db
        .insert(paymentRequests)
        .values({
          telegramUserId,
          planCode,
          amountToman,
          trackingNumber: normalizedTracking,
          receiptFileId: null,
          status: 'pending',
          reviewedByAdminId: null,
          reviewNote: null,
          createdAt: nowMs,
          reviewedAt: null,
        })
        .returning()
        .run();
      return inserted[0];
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw makeAppError('این شماره پیگیری قبلاً ثبت شده است.', {
          code: 'DUPLICATE_TRACKING_NUMBER',
        });
      }
      throw err;
    }
  }

  return {
    upsertUser,
    ensureDefaultPlans,
    expireUserOverdueSubscriptions,
    expireAllOverdueSubscriptions,
    getSubscriptionContext,
    activateTrial,
    verifyAccess,
    recordPaymentTrackingConstraintCheck,
  };
}
