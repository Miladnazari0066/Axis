import type { SubscriptionBackendStore } from '../functions/_shared/handlers.ts';
import {
  DAY_MS,
  type PlanRow,
  type SubscriptionHistoryRow,
  type SubscriptionRow,
  type UserRow,
} from '../functions/_shared/subscriptionDomain.ts';

export interface InMemoryPaymentRequestRow {
  id: number;
  telegram_user_id: number;
  plan_code: string;
  amount_toman: number;
  tracking_number: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by_admin_id: number | null;
  review_note: string | null;
  reviewed_at: string | null;
}

export interface InMemoryAdminAuditRow {
  id: number;
  admin_telegram_id: number;
  command: string;
  target_telegram_id: number | null;
  arguments_json: Record<string, unknown>;
  result_status: string;
  result_message: string;
  created_at: string;
}

export class InMemorySubscriptionStore implements SubscriptionBackendStore {
  users = new Map<number, UserRow>();
  plans: PlanRow[] = [
    {
      code: 'trial_7d',
      name: 'آزمایشی ۷ روزه',
      duration_days: 7,
      price_toman: 0,
      description: 'دسترسی کامل به تمامی امکانات اکسیس به مدت ۷ روز (یک‌بار برای هر کاربر)',
      is_trial: true,
      is_active: true,
      sort_order: 1,
    },
    {
      code: 'sub_30d',
      name: 'اشتراک ۳۰ روزه',
      duration_days: 30,
      price_toman: null,
      description: 'دسترسی کامل به ثبت، ویرایش و امکانات ویژه اکسیس به مدت ۳۰ روز',
      is_trial: false,
      is_active: true,
      sort_order: 2,
    },
    {
      code: 'sub_90d',
      name: 'اشتراک ۹۰ روزه',
      duration_days: 90,
      price_toman: null,
      description: 'دسترسی کامل سه‌ماهه اکسیس',
      is_trial: false,
      is_active: true,
      sort_order: 3,
    },
  ];
  subscriptions: SubscriptionRow[] = [];
  history: Array<SubscriptionHistoryRow & { telegram_user_id: number; dedup_key: string }> = [];
  paymentRequests: InMemoryPaymentRequestRow[] = [];
  adminAuditLogs: InMemoryAdminAuditRow[] = [];
  rateLimitBuckets = new Map<string, { windowStartMs: number; count: number }>();
  adminReplayKeys = new Map<string, number>();

  private nextSubId = 1;
  private nextHistoryId = 1;
  private nextPaymentId = 1;
  private nextAuditId = 1;
  private readonly getNowMs: () => number;

  constructor(getNowMs: () => number = () => Date.now()) {
    this.getNowMs = getNowMs;
  }

  seedPendingPaymentRequest(input: {
    telegramUserId: number;
    planCode: string;
    amountToman: number;
    trackingNumber: string;
  }): InMemoryPaymentRequestRow {
    const row: InMemoryPaymentRequestRow = {
      id: this.nextPaymentId++,
      telegram_user_id: input.telegramUserId,
      plan_code: input.planCode,
      amount_toman: input.amountToman,
      tracking_number: input.trackingNumber,
      status: 'pending',
      reviewed_by_admin_id: null,
      review_note: null,
      reviewed_at: null,
    };
    this.paymentRequests.push(row);
    return row;
  }

  async consumeRateLimit(bucketKey: string, limit: number, windowSeconds: number) {
    const nowMs = this.getNowMs();
    const windowMs = windowSeconds * 1000;
    const existing = this.rateLimitBuckets.get(bucketKey);

    if (!existing || existing.windowStartMs + windowMs <= nowMs) {
      this.rateLimitBuckets.set(bucketKey, { windowStartMs: nowMs, count: 1 });
      return { allowed: true, remaining: Math.max(limit - 1, 0), retryAfterSeconds: 0 };
    }

    if (existing.count >= limit) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existing.windowStartMs + windowMs - nowMs) / 1000)
      );
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(limit - existing.count, 0),
      retryAfterSeconds: 0,
    };
  }

  async claimAdminRequestReplay(replayKey: string, ttlSeconds: number): Promise<boolean> {
    const nowMs = this.getNowMs();
    for (const [key, expiresAtMs] of this.adminReplayKeys.entries()) {
      if (expiresAtMs <= nowMs) {
        this.adminReplayKeys.delete(key);
      }
    }

    if (this.adminReplayKeys.has(replayKey)) {
      return false;
    }

    const clampedTtl = Math.max(60, Math.min(ttlSeconds, 3600));
    this.adminReplayKeys.set(replayKey, nowMs + clampedTtl * 1000);
    return true;
  }

  async upsertUser(input: {
    telegramUserId: number;
    username: string | null;
    firstName: string | null;
    nowIso: string;
  }): Promise<UserRow> {
    const existing = this.users.get(input.telegramUserId);
    const updated: UserRow = {
      telegram_user_id: input.telegramUserId,
      username: input.username,
      first_name: input.firstName,
      trial_used: existing?.trial_used ?? false,
      trial_used_at: existing?.trial_used_at ?? null,
    };
    this.users.set(input.telegramUserId, updated);
    return { ...updated };
  }

  async expireOverdueSubscriptions(telegramUserId: number | null): Promise<number> {
    const nowMs = this.getNowMs();
    const nowIso = new Date(nowMs).toISOString();
    let expiredCount = 0;

    for (const sub of this.subscriptions) {
      if (telegramUserId !== null && sub.telegram_user_id !== telegramUserId) continue;
      if (sub.status === 'active' && Date.parse(sub.expires_at) <= nowMs) {
        sub.status = 'expired';
        expiredCount += 1;
        this.insertHistoryDedup({
          telegram_user_id: sub.telegram_user_id,
          dedup_key: `expired:${sub.id}`,
          event_type: 'expired',
          plan_code: sub.plan_code,
          subscription_type: sub.subscription_type,
          start_at: sub.start_at,
          expires_at: sub.expires_at,
          payment_reference: sub.payment_reference,
          note: 'انقضای خودکار اشتراک پس از پایان مهلت',
          created_at: nowIso,
        });
      }
    }

    return expiredCount;
  }

  async getUserContextData(telegramUserId: number) {
    const user = this.users.get(telegramUserId);
    if (!user) {
      throw new Error(`User ${telegramUserId} not found`);
    }
    const subscriptions = await this.getUserSubscriptions(telegramUserId);
    const plans = this.plans.filter((p) => p.is_active).map((p) => ({ ...p }));
    const history = this.history
      .filter((h) => h.telegram_user_id === telegramUserId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id)
      .slice(0, 25)
      .map((h) => ({
        id: h.id,
        event_type: h.event_type,
        plan_code: h.plan_code,
        subscription_type: h.subscription_type,
        start_at: h.start_at,
        expires_at: h.expires_at,
        payment_reference: h.payment_reference,
        note: h.note,
        created_at: h.created_at,
      }));

    return { user: { ...user }, subscriptions, plans, history };
  }

  async getUserSubscriptions(telegramUserId: number): Promise<SubscriptionRow[]> {
    return this.subscriptions
      .filter((s) => s.telegram_user_id === telegramUserId)
      .sort((a, b) => Date.parse(b.start_at) - Date.parse(a.start_at) || b.id - a.id)
      .map((s) => ({ ...s }));
  }

  async activateTrialAtomic(input: {
    telegramUserId: number;
    username: string | null;
    firstName: string | null;
  }): Promise<{ ok: true } | { ok: false; pgError: { code?: string; message?: string } }> {
    const nowMs = this.getNowMs();
    const nowIso = new Date(nowMs).toISOString();

    await this.upsertUser({
      telegramUserId: input.telegramUserId,
      username: input.username,
      firstName: input.firstName,
      nowIso,
    });

    const plan = this.plans.find((p) => p.code === 'trial_7d' && p.is_trial && p.is_active);
    if (!plan) {
      return { ok: false, pgError: { code: 'P0001', message: 'TRIAL_PLAN_UNAVAILABLE' } };
    }

    await this.expireOverdueSubscriptions(input.telegramUserId);

    const hasExistingTrial = this.subscriptions.some(
      (s) =>
        s.telegram_user_id === input.telegramUserId &&
        (s.trial_lock === 1 || s.subscription_type === 'trial')
    );
    if (hasExistingTrial) {
      return { ok: false, pgError: { code: '23505', message: 'TRIAL_ALREADY_USED' } };
    }

    const hasActiveSub = this.subscriptions.some(
      (s) =>
        s.telegram_user_id === input.telegramUserId &&
        s.status === 'active' &&
        Date.parse(s.expires_at) > nowMs
    );
    if (hasActiveSub) {
      return { ok: false, pgError: { code: 'P0001', message: 'ACTIVE_SUBSCRIPTION_EXISTS' } };
    }

    const expiresIso = new Date(nowMs + plan.duration_days * DAY_MS).toISOString();
    const subId = this.nextSubId++;
    this.subscriptions.push({
      id: subId,
      telegram_user_id: input.telegramUserId,
      plan_code: plan.code,
      subscription_type: 'trial',
      trial_lock: 1,
      status: 'active',
      start_at: nowIso,
      expires_at: expiresIso,
      payment_reference: null,
      payment_request_id: null,
      granted_by_admin_id: null,
    });

    const user = this.users.get(input.telegramUserId)!;
    user.trial_used = true;
    user.trial_used_at = user.trial_used_at ?? nowIso;

    this.insertHistoryDedup({
      telegram_user_id: input.telegramUserId,
      dedup_key: `trial_activated:${subId}`,
      event_type: 'trial_activated',
      plan_code: plan.code,
      subscription_type: 'trial',
      start_at: nowIso,
      expires_at: expiresIso,
      payment_reference: null,
      note: 'فعال‌سازی دوره آزمایشی ۷ روزه',
      created_at: nowIso,
    });

    return { ok: true };
  }

  async adminActivateSubscriptionAtomic(input: {
    adminTelegramId: number;
    targetTelegramUserId: number;
    planCode: string;
    durationDays: number | null;
    mode: 'activate' | 'extend' | 'replace';
    paymentRequestId: number | null;
    paymentReference: string | null;
    note: string | null;
  }) {
    const nowMs = this.getNowMs();
    const nowIso = new Date(nowMs).toISOString();

    const plan = this.plans.find((p) => p.code === input.planCode && p.is_active);
    if (!plan) {
      return { ok: false as const, pgError: { code: 'P0001', message: 'PLAN_NOT_FOUND' } };
    }

    const days = input.durationDays ?? plan.duration_days;
    if (days <= 0 || days > 3650) {
      return { ok: false as const, pgError: { code: 'P0001', message: 'INVALID_DURATION_DAYS' } };
    }

    if (!this.users.has(input.targetTelegramUserId)) {
      this.users.set(input.targetTelegramUserId, {
        telegram_user_id: input.targetTelegramUserId,
        username: null,
        first_name: null,
        trial_used: false,
        trial_used_at: null,
      });
    }

    await this.expireOverdueSubscriptions(input.targetTelegramUserId);

    let paymentRow: InMemoryPaymentRequestRow | undefined;
    if (input.paymentRequestId !== null) {
      paymentRow = this.paymentRequests.find((p) => p.id === input.paymentRequestId);
      if (!paymentRow) {
        return {
          ok: false as const,
          pgError: { code: 'P0001', message: 'PAYMENT_REQUEST_NOT_FOUND' },
        };
      }
      if (paymentRow.telegram_user_id !== input.targetTelegramUserId) {
        return {
          ok: false as const,
          pgError: { code: 'P0001', message: 'PAYMENT_USER_MISMATCH' },
        };
      }
      if (paymentRow.status !== 'pending') {
        return {
          ok: false as const,
          pgError: { code: '23505', message: 'PAYMENT_ALREADY_PROCESSED' },
        };
      }
      if (this.subscriptions.some((s) => s.payment_request_id === input.paymentRequestId)) {
        return {
          ok: false as const,
          pgError: {
            code: '23505',
            message: 'duplicate key value violates unique constraint "uidx_subscriptions_payment_request"',
          },
        };
      }

      paymentRow.status = 'approved';
      paymentRow.reviewed_by_admin_id = input.adminTelegramId;
      paymentRow.review_note = input.note ?? 'تایید دستی توسط ادمین';
      paymentRow.reviewed_at = nowIso;
    }

    const activeSub =
      this.subscriptions
        .filter(
          (s) =>
            s.telegram_user_id === input.targetTelegramUserId &&
            s.status === 'active' &&
            Date.parse(s.expires_at) > nowMs
        )
        .sort((a, b) => Date.parse(b.expires_at) - Date.parse(a.expires_at) || b.id - a.id)[0] ??
      null;

    const subType: 'trial' | 'paid' = plan.is_trial ? 'trial' : 'paid';
    const trialLock = plan.is_trial ? 1 : 0;

    let subId: number;
    let startIso: string;
    let expiresIso: string;
    let eventType: string;
    let dedupKey: string;

    if (input.mode === 'replace' && activeSub) {
      activeSub.status = 'revoked';
      this.insertHistoryDedup({
        telegram_user_id: input.targetTelegramUserId,
        dedup_key: `revoked:replaced:${activeSub.id}:${nowMs}`,
        event_type: 'revoked',
        plan_code: activeSub.plan_code,
        subscription_type: activeSub.subscription_type,
        start_at: activeSub.start_at,
        expires_at: activeSub.expires_at,
        payment_reference: activeSub.payment_reference,
        note: 'اشتراک قبلی پس از تأیید پرداخت و جایگزینی با طرح جدید لغو شد',
        created_at: nowIso,
      });
      startIso = nowIso;
      expiresIso = new Date(nowMs + days * DAY_MS).toISOString();
      subId = this.nextSubId++;
      this.subscriptions.push({
        id: subId,
        telegram_user_id: input.targetTelegramUserId,
        plan_code: plan.code,
        subscription_type: subType,
        trial_lock: trialLock,
        status: 'active',
        start_at: startIso,
        expires_at: expiresIso,
        payment_reference: input.paymentReference ?? paymentRow?.tracking_number ?? null,
        payment_request_id: input.paymentRequestId,
        granted_by_admin_id: input.adminTelegramId,
      });
      eventType = subType === 'trial' ? 'trial_activated' : 'activated';
      dedupKey = `${eventType}:${subId}`;
    } else if (input.mode === 'extend' && activeSub) {
      subId = activeSub.id;
      startIso = activeSub.start_at;
      expiresIso = new Date(Date.parse(activeSub.expires_at) + days * DAY_MS).toISOString();
      activeSub.expires_at = expiresIso;
      activeSub.payment_reference = input.paymentReference ?? activeSub.payment_reference;
      activeSub.granted_by_admin_id = input.adminTelegramId;
      eventType = 'extended';
      dedupKey = `extended:${subId}:${nowMs}`;
    } else {
      if (trialLock === 1) {
        const hasTrial = this.subscriptions.some(
          (s) => s.telegram_user_id === input.targetTelegramUserId && s.trial_lock === 1
        );
        if (hasTrial) {
          return {
            ok: false as const,
            pgError: {
              code: '23505',
              message: 'duplicate key value violates unique constraint "uidx_subscriptions_trial_user"',
            },
          };
        }
      }

      const startMs =
        activeSub && Date.parse(activeSub.expires_at) > nowMs && subType === 'paid'
          ? Date.parse(activeSub.expires_at)
          : nowMs;
      startIso = new Date(startMs).toISOString();
      expiresIso = new Date(startMs + days * DAY_MS).toISOString();
      subId = this.nextSubId++;
      this.subscriptions.push({
        id: subId,
        telegram_user_id: input.targetTelegramUserId,
        plan_code: plan.code,
        subscription_type: subType,
        trial_lock: trialLock,
        status: 'active',
        start_at: startIso,
        expires_at: expiresIso,
        payment_reference: input.paymentReference ?? paymentRow?.tracking_number ?? null,
        payment_request_id: input.paymentRequestId,
        granted_by_admin_id: input.adminTelegramId,
      });
      eventType = subType === 'trial' ? 'trial_activated' : 'activated';
      dedupKey = `${eventType}:${subId}`;
    }

    if (subType === 'trial') {
      const user = this.users.get(input.targetTelegramUserId)!;
      user.trial_used = true;
      user.trial_used_at = user.trial_used_at ?? nowIso;
    }

    this.insertHistoryDedup({
      telegram_user_id: input.targetTelegramUserId,
      dedup_key: dedupKey,
      event_type: eventType,
      plan_code: plan.code,
      subscription_type: subType,
      start_at: startIso,
      expires_at: expiresIso,
      payment_reference: input.paymentReference ?? paymentRow?.tracking_number ?? null,
      note: input.note ?? 'فعال‌سازی اشتراک توسط ادمین',
      created_at: nowIso,
    });

    await this.insertAdminAuditLog({
      adminTelegramId: input.adminTelegramId,
      command:
        input.mode === 'extend' ? 'admin_extend_subscription' : 'admin_activate_subscription',
      targetTelegramId: input.targetTelegramUserId,
      argumentsJson: {
        plan_code: plan.code,
        duration_days: days,
        mode: input.mode,
        payment_request_id: input.paymentRequestId,
      },
      resultStatus: 'success',
      resultMessage: 'Subscription updated successfully',
    });

    return {
      ok: true as const,
      data: {
        subscriptionId: subId,
        planCode: plan.code,
        subscriptionType: subType,
        startAt: startIso,
        expiresAt: expiresIso,
      },
    };
  }

  async insertAdminAuditLog(entry: {
    adminTelegramId: number;
    command: string;
    targetTelegramId: number | null;
    argumentsJson: Record<string, unknown>;
    resultStatus: string;
    resultMessage: string;
  }) {
    this.adminAuditLogs.push({
      id: this.nextAuditId++,
      admin_telegram_id: entry.adminTelegramId,
      command: entry.command,
      target_telegram_id: entry.targetTelegramId,
      arguments_json: entry.argumentsJson,
      result_status: entry.resultStatus,
      result_message: entry.resultMessage,
      created_at: new Date(this.getNowMs()).toISOString(),
    });
  }

  private insertHistoryDedup(
    entry: Omit<SubscriptionHistoryRow, 'id'> & { telegram_user_id: number; dedup_key: string }
  ) {
    if (this.history.some((h) => h.dedup_key === entry.dedup_key)) return;
    this.history.push({
      id: this.nextHistoryId++,
      ...entry,
    });
  }
}
