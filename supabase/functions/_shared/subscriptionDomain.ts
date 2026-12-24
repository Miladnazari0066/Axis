export const DAY_MS = 24 * 60 * 60 * 1000;

export interface PlanRow {
  code: string;
  name: string;
  duration_days: number;
  price_toman: number | null;
  description: string;
  is_trial: boolean;
  is_active: boolean;
  sort_order: number;
}

export interface UserRow {
  telegram_user_id: number;
  username: string | null;
  first_name: string | null;
  trial_used: boolean;
  trial_used_at: string | null;
}

export interface SubscriptionRow {
  id: number;
  telegram_user_id: number;
  plan_code: string;
  subscription_type: 'trial' | 'paid';
  trial_lock: number;
  status: 'active' | 'expired' | 'revoked';
  start_at: string;
  expires_at: string;
  payment_reference: string | null;
  payment_request_id?: number | null;
  granted_by_admin_id?: number | null;
}

export interface SubscriptionHistoryRow {
  id: number;
  event_type: string;
  plan_code: string;
  subscription_type: 'trial' | 'paid';
  start_at: string;
  expires_at: string;
  payment_reference: string | null;
  note: string | null;
  created_at: string;
}

export function isoToEpochMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function isSubscriptionActiveAtMs(
  status: string,
  startTimestamp: number | null,
  expirationTimestamp: number | null,
  nowMs: number
): boolean {
  if (status !== 'active') return false;
  if (
    startTimestamp === null ||
    !Number.isFinite(startTimestamp) ||
    expirationTimestamp === null ||
    !Number.isFinite(expirationTimestamp)
  ) return false;
  return startTimestamp <= nowMs && nowMs < expirationTimestamp;
}

export function computeRemainingDaysMs(
  expirationTimestamp: number | null,
  nowMs: number
): number {
  if (expirationTimestamp === null || !Number.isFinite(expirationTimestamp) || nowMs >= expirationTimestamp) {
    return 0;
  }
  return Math.max(1, Math.ceil((expirationTimestamp - nowMs) / DAY_MS));
}

export function deriveSubscriptionContextPayload(params: {
  user: UserRow;
  subscriptions: SubscriptionRow[];
  plans: PlanRow[];
  history: SubscriptionHistoryRow[];
  nowMs: number;
  isAdmin?: boolean;
}) {
  const { user, subscriptions, plans, history, nowMs } = params;
  const isAdmin = params.isAdmin === true;

  const normalizedSubs = subscriptions
    .map((sub) => ({
      ...sub,
      startMs: isoToEpochMs(sub.start_at) ?? 0,
      expiresMs: isoToEpochMs(sub.expires_at) ?? 0,
    }))
    .sort((a, b) => {
      if (b.startMs !== a.startMs) return b.startMs - a.startMs;
      return b.id - a.id;
    });

  const activeSub =
    normalizedSubs.find((s) => isSubscriptionActiveAtMs(s.status, s.startMs, s.expiresMs, nowMs)) ?? null;
  const hasAnyTrial = Boolean(
    user.trial_used ||
      normalizedSubs.some((s) => s.trial_lock === 1 || s.subscription_type === 'trial')
  );

  const latestSub = activeSub ?? normalizedSubs[0] ?? null;
  const matchedPlan = latestSub ? plans.find((p) => p.code === latestSub.plan_code) ?? null : null;

  let effectiveStatus: 'none' | 'trial' | 'active' | 'expired' | 'revoked' = 'none';
  if (activeSub) {
    effectiveStatus = activeSub.subscription_type === 'trial' ? 'trial' : 'active';
  } else if (latestSub) {
    effectiveStatus = latestSub.status === 'revoked' ? 'revoked' : 'expired';
  }

  return {
    user: {
      telegramUserId: user.telegram_user_id,
      username: user.username,
      firstName: user.first_name,
      trialUsed: hasAnyTrial,
      isAdmin,
    },
    subscription: {
      status: isAdmin ? 'active' : effectiveStatus,
      authorized: isAdmin || Boolean(activeSub),
      planCode: isAdmin ? null : latestSub?.plan_code ?? null,
      planName: isAdmin ? 'دسترسی دائمی ادمین' : matchedPlan?.name ?? null,
      subscriptionType: isAdmin ? null : latestSub?.subscription_type ?? null,
      startTimestamp: isAdmin ? null : latestSub ? latestSub.startMs : null,
      expirationTimestamp: isAdmin ? null : latestSub ? latestSub.expiresMs : null,
      remainingDays: isAdmin ? 0 : activeSub ? computeRemainingDaysMs(activeSub.expiresMs, nowMs) : 0,
      paymentReference: isAdmin ? null : latestSub?.payment_reference ?? null,
      trialEligible: !isAdmin && !activeSub && !hasAnyTrial,
    },
    plans: [...plans]
      .filter((p) => p.is_active)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((p) => ({
        code: p.code,
        name: p.name,
        durationDays: p.duration_days,
        priceToman: p.price_toman,
        description: p.description,
        isTrial: Boolean(p.is_trial),
      })),
    history: history.map((h) => ({
      id: h.id,
      eventType: h.event_type,
      planCode: h.plan_code,
      subscriptionType: h.subscription_type,
      startTimestamp: isoToEpochMs(h.start_at) ?? 0,
      expirationTimestamp: isoToEpochMs(h.expires_at) ?? 0,
      paymentReference: h.payment_reference ?? null,
      note: h.note ?? null,
      createdAt: isoToEpochMs(h.created_at) ?? 0,
    })),
    checkedAt: nowMs,
  };
}

export interface MappedPgError {
  status: number;
  code: string;
  message: string;
}

export function mapPostgresRpcError(error: { code?: string; message?: string } | null): MappedPgError {
  const pgCode = error?.code ?? '';
  const msg = (error?.message ?? '').toUpperCase();

  if (msg.includes('TRIAL_ALREADY_USED') || (pgCode === '23505' && msg.includes('UIDX_SUBSCRIPTIONS_TRIAL_USER'))) {
    return {
      status: 409,
      code: 'TRIAL_ALREADY_USED',
      message: 'دوره آزمایشی ۷ روزه فقط یک‌بار برای هر کاربر قابل فعال‌سازی است.',
    };
  }
  if (msg.includes('ACTIVE_SUBSCRIPTION_EXISTS')) {
    return {
      status: 409,
      code: 'ACTIVE_SUBSCRIPTION_EXISTS',
      message: 'شما هم‌اکنون اشتراک فعال دارید.',
    };
  }
  if (msg.includes('TRIAL_PLAN_UNAVAILABLE')) {
    return {
      status: 400,
      code: 'TRIAL_PLAN_UNAVAILABLE',
      message: 'طرح آزمایشی در حال حاضر غیرفعال است.',
    };
  }
  if (msg.includes('PAYMENT_ALREADY_PROCESSED') || (pgCode === '23505' && msg.includes('UIDX_SUBSCRIPTIONS_PAYMENT_REQUEST'))) {
    return {
      status: 409,
      code: 'PAYMENT_ALREADY_PROCESSED',
      message: 'این درخواست پرداخت قبلاً بررسی و اعمال شده است.',
    };
  }
  if (msg.includes('PAYMENT_REQUEST_NOT_FOUND')) {
    return {
      status: 404,
      code: 'PAYMENT_REQUEST_NOT_FOUND',
      message: 'درخواست پرداخت مورد نظر یافت نشد.',
    };
  }
  if (msg.includes('PAYMENT_USER_MISMATCH')) {
    return {
      status: 400,
      code: 'PAYMENT_USER_MISMATCH',
      message: 'شناسه کاربر با درخواست پرداخت مطابقت ندارد.',
    };
  }
  if (msg.includes('PLAN_NOT_FOUND')) {
    return {
      status: 400,
      code: 'PLAN_NOT_FOUND',
      message: 'طرح اشتراک انتخاب‌شده یافت نشد یا غیرفعال است.',
    };
  }
  if (msg.includes('INVALID_DURATION_DAYS') || msg.includes('INVALID_TARGET_USER_ID') || msg.includes('INVALID_ACTIVATION_MODE')) {
    return {
      status: 400,
      code: 'INVALID_REQUEST',
      message: 'پارامترهای ارسالی نامعتبر است.',
    };
  }
  if (pgCode === '23505') {
    return {
      status: 409,
      code: 'CONFLICT',
      message: 'عملیات تکراری است و قبلاً ثبت شده است.',
    };
  }

  return {
    status: 500,
    code: 'INTERNAL_ERROR',
    message: 'خطای داخلی سرور رخ داد.',
  };
}

export interface ValidatedAdminActivationInput {
  targetTelegramUserId: number;
  planCode: string;
  durationDays: number | null;
  mode: 'activate' | 'extend' | 'replace';
  paymentRequestId: number | null;
  paymentReference: string | null;
  note: string | null;
}

export function validateAdminActivationInput(
  rawBody: unknown
): { ok: true; value: ValidatedAdminActivationInput } | { ok: false; message: string } {
  if (!rawBody || typeof rawBody !== 'object') {
    return { ok: false, message: 'بدنه درخواست باید یک آبجکت JSON معتبر باشد.' };
  }
  const body = rawBody as Record<string, unknown>;

  const targetId = body.targetTelegramUserId;
  if (typeof targetId !== 'number' || !Number.isSafeInteger(targetId) || targetId <= 0) {
    return { ok: false, message: 'شناسه کاربر هدف نامعتبر است.' };
  }

  const planCode = typeof body.planCode === 'string' ? body.planCode.trim() : '';
  if (!planCode || !/^[a-z0-9_]{2,32}$/.test(planCode)) {
    return { ok: false, message: 'کد طرح اشتراک نامعتبر است.' };
  }

  let durationDays: number | null = null;
  if (body.durationDays !== undefined && body.durationDays !== null) {
    if (
      typeof body.durationDays !== 'number' ||
      !Number.isSafeInteger(body.durationDays) ||
      body.durationDays <= 0 ||
      body.durationDays > 3650
    ) {
      return { ok: false, message: 'تعداد روز اشتراک باید عددی بین ۱ تا ۳۶۵۰ باشد.' };
    }
    durationDays = body.durationDays;
  }

  const modeRaw = body.mode === undefined ? 'activate' : body.mode;
  if (modeRaw !== 'activate' && modeRaw !== 'extend' && modeRaw !== 'replace') {
    return { ok: false, message: 'حالت فعال‌سازی نامعتبر است.' };
  }

  let paymentRequestId: number | null = null;
  if (body.paymentRequestId !== undefined && body.paymentRequestId !== null) {
    if (
      typeof body.paymentRequestId !== 'number' ||
      !Number.isSafeInteger(body.paymentRequestId) ||
      body.paymentRequestId <= 0
    ) {
      return { ok: false, message: 'شناسه درخواست پرداخت نامعتبر است.' };
    }
    paymentRequestId = body.paymentRequestId;
  }

  if (paymentRequestId !== null && ((modeRaw !== 'activate' && modeRaw !== 'replace') || durationDays !== null)) {
    return {
      ok: false,
      message: 'برای تأیید درخواست پرداخت، حالت باید activate یا replace باشد و مدت اشتراک باید از پلن ثبت‌شده خوانده شود.',
    };
  }

  const paymentReference =
    typeof body.paymentReference === 'string' && body.paymentReference.trim()
      ? body.paymentReference.trim().slice(0, 128)
      : null;

  const note =
    typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : null;

  return {
    ok: true,
    value: {
      targetTelegramUserId: targetId,
      planCode,
      durationDays,
      mode: modeRaw,
      paymentRequestId,
      paymentReference,
      note,
    },
  };
}
