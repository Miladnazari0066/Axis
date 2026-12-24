import { buildCorsHeaders, errorResponse, handlePreflight, jsonResponse } from './cors.ts';
import {
  type EnvReader,
  MissingConfigError,
  readAdminMaxInitDataAgeSeconds,
  readAllowedOriginsConfig,
  readOptionalSecret,
  readPositiveIntConfig,
  readRequiredAdminIds,
  readRequiredSecrets,
  SAFE_DEV_DEFAULTS,
} from './envConfig.ts';
import {
  extractClientIp,
  hashRateLimitIdentifier,
  type RateLimitDecision,
} from './rateLimit.ts';
import {
  deriveSubscriptionContextPayload,
  isoToEpochMs,
  mapPostgresRpcError,
  type PlanRow,
  type SubscriptionHistoryRow,
  type SubscriptionRow,
  type UserRow,
  validateAdminActivationInput,
} from './subscriptionDomain.ts';
import {
  extractRawInitDataFromRequest,
  TelegramAuthError,
  timingSafeEqualString,
  verifyTelegramInitData,
} from './telegramAuth.ts';

export interface AdminActivationRpcResult {
  subscriptionId: number;
  planCode: string;
  subscriptionType: string;
  startAt: string;
  expiresAt: string;
}

export interface SubscriptionBackendStore {
  consumeRateLimit: (
    bucketKey: string,
    limit: number,
    windowSeconds: number
  ) => Promise<RateLimitDecision>;
  claimAdminRequestReplay: (replayKey: string, ttlSeconds: number) => Promise<boolean>;
  upsertUser: (input: {
    telegramUserId: number;
    username: string | null;
    firstName: string | null;
    nowIso: string;
  }) => Promise<UserRow>;
  expireOverdueSubscriptions: (telegramUserId: number | null) => Promise<number>;
  getUserContextData: (telegramUserId: number) => Promise<{
    user: UserRow;
    subscriptions: SubscriptionRow[];
    plans: PlanRow[];
    history: SubscriptionHistoryRow[];
  }>;
  getUserSubscriptions: (telegramUserId: number) => Promise<SubscriptionRow[]>;
  activateTrialAtomic: (input: {
    telegramUserId: number;
    username: string | null;
    firstName: string | null;
  }) => Promise<{ ok: true } | { ok: false; pgError: { code?: string; message?: string } }>;
  adminActivateSubscriptionAtomic: (input: {
    adminTelegramId: number;
    targetTelegramUserId: number;
    planCode: string;
    durationDays: number | null;
    mode: 'activate' | 'extend' | 'replace';
    paymentRequestId: number | null;
    paymentReference: string | null;
    note: string | null;
  }) => Promise<
    | { ok: true; data: AdminActivationRpcResult }
    | { ok: false; pgError: { code?: string; message?: string } }
  >;
  insertAdminAuditLog: (entry: {
    adminTelegramId: number;
    command: string;
    targetTelegramId: number | null;
    argumentsJson: Record<string, unknown>;
    resultStatus: string;
    resultMessage: string;
  }) => Promise<void>;
}

export type ServerSecurityLogger = (event: string, details: Record<string, unknown>) => void;

export interface HandlerDependencies {
  env: EnvReader;
  getStore: () => SubscriptionBackendStore;
  nowMs?: () => number;
  logger?: ServerSecurityLogger;
}

function getCurrentMs(deps: HandlerDependencies): number {
  return deps.nowMs ? deps.nowMs() : Date.now();
}

function isConfiguredAdmin(env: EnvReader, telegramUserId: number): boolean {
  try {
    return readRequiredAdminIds(env).has(telegramUserId);
  } catch {
    // Missing or invalid admin allowlist never grants elevated access.
    return false;
  }
}

function emitServerSecurityLog(
  deps: HandlerDependencies,
  event: string,
  details: Record<string, unknown>
): void {
  if (deps.logger) {
    deps.logger(event, details);
    return;
  }
  console.error(JSON.stringify({ level: 'error', event, ...details }));
}

function handleCaughtError(
  err: unknown,
  corsHeaders: Record<string, string>,
  deps: HandlerDependencies,
  endpoint: string
): Response {
  if (err instanceof MissingConfigError) {
    emitServerSecurityLog(deps, 'backend_missing_config', {
      endpoint,
      missingConfig: err.missingKeys,
      invalidConfig: err.invalidKeys,
    });
    return errorResponse(err.code, err.publicMessage, err.status, corsHeaders);
  }
  if (err instanceof TelegramAuthError) {
    return errorResponse(err.code, err.message, err.status, corsHeaders);
  }

  const errorName = err instanceof Error ? err.name : 'UnknownError';
  const rawMessage = err instanceof Error ? err.message : String(err);
  const safeMessage = rawMessage
    .replace(/Bearer\\s+[^\\s]+/gi, 'Bearer [REDACTED]')
    .replace(/sb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, '[REDACTED_SUPABASE_KEY]')
    .replace(/bot\\d+:[A-Za-z0-9_-]+/g, '[REDACTED_TELEGRAM_TOKEN]')
    .slice(0, 500);
  // Log only bounded, redacted error details; never log request bodies or credentials.
  emitServerSecurityLog(deps, 'backend_unhandled_error', {
    endpoint,
    errorName,
    errorMessage: safeMessage,
  });
  return errorResponse('INTERNAL_ERROR', 'خطای داخلی سرور رخ داد.', 500, corsHeaders);
}

function sanitizeActionName(raw: unknown): string {
  if (typeof raw !== 'string') return 'general_access';
  const trimmed = raw.trim();
  if (!trimmed || !/^[a-zA-Z0-9_.:-]{1,64}$/.test(trimmed)) {
    return 'general_access';
  }
  return trimmed;
}

function collectMissingConfig(
  deps: HandlerDependencies,
  extraRequiredKeys: readonly string[]
): SubscriptionBackendStore {
  const missing: string[] = [];
  const invalid: string[] = [];

  for (const key of extraRequiredKeys) {
    if (!readOptionalSecret(deps.env, key)) {
      missing.push(key);
    }
  }

  let store: SubscriptionBackendStore | null = null;
  try {
    store = deps.getStore();
  } catch (err) {
    if (err instanceof MissingConfigError) {
      missing.push(...err.missingKeys);
      invalid.push(...err.invalidKeys);
    } else {
      throw err;
    }
  }

  if (missing.length > 0 || invalid.length > 0) {
    throw new MissingConfigError(Array.from(new Set(missing)), Array.from(new Set(invalid)));
  }

  return store!;
}

// ============================================================================
// 1. verify-telegram-auth
// ============================================================================
export async function handleVerifyTelegramAuth(
  req: Request,
  deps: HandlerDependencies
): Promise<Response> {
  const allowedOrigins = readAllowedOriginsConfig(deps.env);
  const preflight = handlePreflight(req, allowedOrigins);
  if (preflight) return preflight;

  const corsHeaders = buildCorsHeaders(req.headers.get('origin'), allowedOrigins);
  if (req.method !== 'POST') {
    return errorResponse('METHOD_NOT_ALLOWED', 'فقط درخواست POST مجاز است.', 405, corsHeaders);
  }

  try {
    const store = collectMissingConfig(deps, ['TELEGRAM_BOT_TOKEN']);
    const { TELEGRAM_BOT_TOKEN: botToken } = readRequiredSecrets(deps.env, ['TELEGRAM_BOT_TOKEN']);
    const maxInitDataAgeSec = readPositiveIntConfig(
      deps.env,
      'MAX_INIT_DATA_AGE_SECONDS',
      SAFE_DEV_DEFAULTS.MAX_INIT_DATA_AGE_SECONDS
    );

    const ipBucket = await hashRateLimitIdentifier('verify_auth_ip', extractClientIp(req));
    const ipLimit = await store.consumeRateLimit(ipBucket, 20, 60);
    if (!ipLimit.allowed) {
      return errorResponse(
        'RATE_LIMITED',
        'تعداد درخواست‌های احراز هویت بیش از حد مجاز است. لطفاً کمی بعد تلاش کنید.',
        429,
        corsHeaders,
        { 'Retry-After': String(ipLimit.retryAfterSeconds) }
      );
    }

    let rawInitData = extractRawInitDataFromRequest(req);
    if (!rawInitData) {
      try {
        const body = (await req.json()) as Record<string, unknown> | null;
        if (body && typeof body.initData === 'string') {
          rawInitData = body.initData.trim();
        }
      } catch {
        // Empty or invalid JSON body; missing initData is rejected cleanly below
      }
    }

    const nowMs = getCurrentMs(deps);
    const verified = await verifyTelegramInitData(rawInitData, botToken, {
      nowMs,
      maxAgeSeconds: maxInitDataAgeSec,
    });

    const userBucket = await hashRateLimitIdentifier(
      'verify_auth_user',
      String(verified.user.id)
    );
    const userLimit = await store.consumeRateLimit(userBucket, 15, 60);
    if (!userLimit.allowed) {
      return errorResponse(
        'RATE_LIMITED',
        'تعداد درخواست‌های احراز هویت بیش از حد مجاز است. لطفاً کمی بعد تلاش کنید.',
        429,
        corsHeaders,
        { 'Retry-After': String(userLimit.retryAfterSeconds) }
      );
    }

    const userRow = await store.upsertUser({
      telegramUserId: verified.user.id,
      username: verified.user.username,
      firstName: verified.user.first_name,
      nowIso: new Date(nowMs).toISOString(),
    });

    return jsonResponse(
      {
        ok: true,
        data: {
          authenticated: true,
          user: {
            telegramUserId: Number(userRow.telegram_user_id),
            username: userRow.username ?? null,
            firstName: userRow.first_name ?? null,
            trialUsed: Boolean(userRow.trial_used),
            isAdmin: isConfiguredAdmin(deps.env, verified.user.id),
          },
          verifiedAt: nowMs,
        },
      },
      200,
      corsHeaders
    );
  } catch (err) {
    return handleCaughtError(err, corsHeaders, deps, 'verify-telegram-auth');
  }
}

// ============================================================================
// 2. subscription-status
// ============================================================================
export async function handleSubscriptionStatus(
  req: Request,
  deps: HandlerDependencies
): Promise<Response> {
  const allowedOrigins = readAllowedOriginsConfig(deps.env);
  const preflight = handlePreflight(req, allowedOrigins);
  if (preflight) return preflight;

  const corsHeaders = buildCorsHeaders(req.headers.get('origin'), allowedOrigins);
  if (req.method !== 'POST') {
    return errorResponse('METHOD_NOT_ALLOWED', 'فقط درخواست POST مجاز است.', 405, corsHeaders);
  }

  try {
    const store = collectMissingConfig(deps, ['TELEGRAM_BOT_TOKEN']);
    const { TELEGRAM_BOT_TOKEN: botToken } = readRequiredSecrets(deps.env, ['TELEGRAM_BOT_TOKEN']);
    const maxInitDataAgeSec = readPositiveIntConfig(
      deps.env,
      'MAX_INIT_DATA_AGE_SECONDS',
      SAFE_DEV_DEFAULTS.MAX_INIT_DATA_AGE_SECONDS
    );

    const ipBucket = await hashRateLimitIdentifier('sub_status_ip', extractClientIp(req));
    const ipLimit = await store.consumeRateLimit(ipBucket, 30, 60);
    if (!ipLimit.allowed) {
      return errorResponse(
        'RATE_LIMITED',
        'تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی بعد تلاش کنید.',
        429,
        corsHeaders,
        { 'Retry-After': String(ipLimit.retryAfterSeconds) }
      );
    }

    const nowMs = getCurrentMs(deps);
    const verified = await verifyTelegramInitData(extractRawInitDataFromRequest(req), botToken, {
      nowMs,
      maxAgeSeconds: maxInitDataAgeSec,
    });

    const userBucket = await hashRateLimitIdentifier('sub_status_user', String(verified.user.id));
    const userLimit = await store.consumeRateLimit(userBucket, 30, 60);
    if (!userLimit.allowed) {
      return errorResponse(
        'RATE_LIMITED',
        'تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی بعد تلاش کنید.',
        429,
        corsHeaders,
        { 'Retry-After': String(userLimit.retryAfterSeconds) }
      );
    }

    await store.upsertUser({
      telegramUserId: verified.user.id,
      username: verified.user.username,
      firstName: verified.user.first_name,
      nowIso: new Date(nowMs).toISOString(),
    });
    await store.expireOverdueSubscriptions(verified.user.id);

    const contextData = await store.getUserContextData(verified.user.id);
    const payload = deriveSubscriptionContextPayload({
      user: contextData.user,
      subscriptions: contextData.subscriptions,
      plans: contextData.plans,
      history: contextData.history,
      nowMs,
      isAdmin: isConfiguredAdmin(deps.env, verified.user.id),
    });

    return jsonResponse({ ok: true, data: payload }, 200, corsHeaders);
  } catch (err) {
    return handleCaughtError(err, corsHeaders, deps, 'subscription-status');
  }
}

// ============================================================================
// 3. activate-trial
// ============================================================================
export async function handleActivateTrial(
  req: Request,
  deps: HandlerDependencies
): Promise<Response> {
  const allowedOrigins = readAllowedOriginsConfig(deps.env);
  const preflight = handlePreflight(req, allowedOrigins);
  if (preflight) return preflight;

  const corsHeaders = buildCorsHeaders(req.headers.get('origin'), allowedOrigins);
  if (req.method !== 'POST') {
    return errorResponse('METHOD_NOT_ALLOWED', 'فقط درخواست POST مجاز است.', 405, corsHeaders);
  }

  let stage = 'آماده‌سازی درخواست';
  try {
    stage = 'پیکربندی سرور';
    const store = collectMissingConfig(deps, ['TELEGRAM_BOT_TOKEN']);
    const { TELEGRAM_BOT_TOKEN: botToken } = readRequiredSecrets(deps.env, ['TELEGRAM_BOT_TOKEN']);
    const maxInitDataAgeSec = readPositiveIntConfig(
      deps.env,
      'MAX_INIT_DATA_AGE_SECONDS',
      SAFE_DEV_DEFAULTS.MAX_INIT_DATA_AGE_SECONDS
    );

    stage = 'محدودیت تعداد درخواست‌ها';
    const ipBucket = await hashRateLimitIdentifier('activate_trial_ip', extractClientIp(req));
    const ipLimit = await store.consumeRateLimit(ipBucket, 15, 300);
    if (!ipLimit.allowed) {
      return errorResponse(
        'RATE_LIMITED',
        'تعداد درخواست‌های فعال‌سازی دوره آزمایشی بیش از حد مجاز است. لطفاً کمی بعد تلاش کنید.',
        429,
        corsHeaders,
        { 'Retry-After': String(ipLimit.retryAfterSeconds) }
      );
    }

    stage = 'اعتبارسنجی اطلاعات تلگرام';
    const nowMs = getCurrentMs(deps);
    const verified = await verifyTelegramInitData(extractRawInitDataFromRequest(req), botToken, {
      nowMs,
      maxAgeSeconds: maxInitDataAgeSec,
    });

    stage = 'محدودیت درخواست کاربر';
    const userBucket = await hashRateLimitIdentifier(
      'activate_trial_user',
      String(verified.user.id)
    );
    const userLimit = await store.consumeRateLimit(userBucket, 5, 300);
    if (!userLimit.allowed) {
      return errorResponse(
        'RATE_LIMITED',
        'تعداد تلاش‌های فعال‌سازی دوره آزمایشی برای این حساب بیش از حد مجاز است.',
        429,
        corsHeaders,
        { 'Retry-After': String(userLimit.retryAfterSeconds) }
      );
    }

    stage = 'ثبت دوره آزمایشی در دیتابیس';
    const activation = await store.activateTrialAtomic({
      telegramUserId: verified.user.id,
      username: verified.user.username,
      firstName: verified.user.first_name,
    });

    if ('pgError' in activation) {
      const mapped = mapPostgresRpcError(activation.pgError);
      return errorResponse(mapped.code, mapped.message, mapped.status, corsHeaders);
    }

    stage = 'خواندن وضعیت اشتراک پس از فعال‌سازی';
    const contextData = await store.getUserContextData(verified.user.id);
    stage = 'ساخت پاسخ نهایی';
    const payload = deriveSubscriptionContextPayload({
      user: contextData.user,
      subscriptions: contextData.subscriptions,
      plans: contextData.plans,
      history: contextData.history,
      nowMs,
    });

    return jsonResponse({ ok: true, data: payload }, 200, corsHeaders);
  } catch (err) {
    if (err instanceof MissingConfigError || err instanceof TelegramAuthError) {
      return handleCaughtError(err, corsHeaders, deps, 'activate-trial');
    }
    const errorName = err instanceof Error ? err.name : 'UnknownError';
    const rawMessage = err instanceof Error ? err.message : String(err);
    const safeMessage = rawMessage
      .replace(/Bearer\\s+[^\\s]+/gi, 'Bearer [REDACTED]')
      .replace(/sb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, '[REDACTED_SUPABASE_KEY]')
      .replace(/bot\\d+:[A-Za-z0-9_-]+/g, '[REDACTED_TELEGRAM_TOKEN]')
      .slice(0, 500);
    emitServerSecurityLog(deps, 'trial_activation_stage_failed', {
      endpoint: 'activate-trial',
      stage,
      errorName,
      errorMessage: safeMessage,
    });
    return errorResponse(
      'TRIAL_STAGE_FAILED',
      `خطای سرور در مرحله «${stage}» رخ داد. لطفاً همین متن را برای پشتیبانی ارسال کنید.`,
      500,
      corsHeaders
    );
  }
}

// ============================================================================
// 4. verify-access
// ============================================================================
export async function handleVerifyAccess(
  req: Request,
  deps: HandlerDependencies
): Promise<Response> {
  const allowedOrigins = readAllowedOriginsConfig(deps.env);
  const preflight = handlePreflight(req, allowedOrigins);
  if (preflight) return preflight;

  const corsHeaders = buildCorsHeaders(req.headers.get('origin'), allowedOrigins);
  if (req.method !== 'POST') {
    return errorResponse('METHOD_NOT_ALLOWED', 'فقط درخواست POST مجاز است.', 405, corsHeaders);
  }

  try {
    const store = collectMissingConfig(deps, ['TELEGRAM_BOT_TOKEN']);
    const { TELEGRAM_BOT_TOKEN: botToken } = readRequiredSecrets(deps.env, ['TELEGRAM_BOT_TOKEN']);
    const maxInitDataAgeSec = readPositiveIntConfig(
      deps.env,
      'MAX_INIT_DATA_AGE_SECONDS',
      SAFE_DEV_DEFAULTS.MAX_INIT_DATA_AGE_SECONDS
    );

    const ipBucket = await hashRateLimitIdentifier('verify_access_ip', extractClientIp(req));
    const ipLimit = await store.consumeRateLimit(ipBucket, 60, 60);
    if (!ipLimit.allowed) {
      return errorResponse(
        'RATE_LIMITED',
        'تعداد درخواست‌های بررسی دسترسی بیش از حد مجاز است.',
        429,
        corsHeaders,
        { 'Retry-After': String(ipLimit.retryAfterSeconds) }
      );
    }

    const nowMs = getCurrentMs(deps);
    const verified = await verifyTelegramInitData(extractRawInitDataFromRequest(req), botToken, {
      nowMs,
      maxAgeSeconds: maxInitDataAgeSec,
    });

    const userBucket = await hashRateLimitIdentifier(
      'verify_access_user',
      String(verified.user.id)
    );
    const userLimit = await store.consumeRateLimit(userBucket, 60, 60);
    if (!userLimit.allowed) {
      return errorResponse(
        'RATE_LIMITED',
        'تعداد درخواست‌های بررسی دسترسی بیش از حد مجاز است.',
        429,
        corsHeaders,
        { 'Retry-After': String(userLimit.retryAfterSeconds) }
      );
    }

    let action = 'general_access';
    try {
      const body = (await req.json()) as Record<string, unknown> | null;
      if (body && typeof body === 'object') {
        action = sanitizeActionName(body.action);
      }
    } catch {
      // Optional JSON body
    }

    const userRow = await store.upsertUser({
      telegramUserId: verified.user.id,
      username: verified.user.username,
      firstName: verified.user.first_name,
      nowIso: new Date(nowMs).toISOString(),
    });
    await store.expireOverdueSubscriptions(verified.user.id);
    const subscriptions = await store.getUserSubscriptions(verified.user.id);

    const context = deriveSubscriptionContextPayload({
      user: userRow,
      subscriptions,
      plans: [],
      history: [],
      nowMs,
      isAdmin: isConfiguredAdmin(deps.env, verified.user.id),
    });

    return jsonResponse(
      {
        ok: true,
        data: {
          authorized: context.subscription.authorized,
          status: context.subscription.status,
          planCode: context.subscription.planCode,
          subscriptionType: context.subscription.subscriptionType,
          expirationTimestamp: context.subscription.expirationTimestamp,
          remainingDays: context.subscription.remainingDays,
          readOnlyFallbackAllowed: true,
          action,
          checkedAt: context.checkedAt,
        },
      },
      200,
      corsHeaders
    );
  } catch (err) {
    return handleCaughtError(err, corsHeaders, deps, 'verify-access');
  }
}

// ============================================================================
// 5. admin-activate-subscription
// ============================================================================
export async function handleAdminActivateSubscription(
  req: Request,
  deps: HandlerDependencies
): Promise<Response> {
  const allowedOrigins = readAllowedOriginsConfig(deps.env);
  const preflight = handlePreflight(req, allowedOrigins);
  if (preflight) return preflight;

  const corsHeaders = buildCorsHeaders(req.headers.get('origin'), allowedOrigins);
  if (req.method !== 'POST') {
    return errorResponse('METHOD_NOT_ALLOWED', 'فقط درخواست POST مجاز است.', 405, corsHeaders);
  }

  try {
    const missing: string[] = [];
    const invalid: string[] = [];

    let adminIds: Set<number> | null = null;
    try {
      adminIds = readRequiredAdminIds(deps.env);
    } catch (err) {
      if (err instanceof MissingConfigError) {
        missing.push(...err.missingKeys);
        invalid.push(...err.invalidKeys);
      } else {
        throw err;
      }
    }

    const configuredBotToken = readOptionalSecret(deps.env, 'TELEGRAM_BOT_TOKEN');
    if (!configuredBotToken) {
      missing.push('TELEGRAM_BOT_TOKEN');
    }

    let store: SubscriptionBackendStore | null = null;
    try {
      store = deps.getStore();
    } catch (err) {
      if (err instanceof MissingConfigError) {
        missing.push(...err.missingKeys);
        invalid.push(...err.invalidKeys);
      } else {
        throw err;
      }
    }

    if (missing.length > 0 || invalid.length > 0 || !store || !adminIds || !configuredBotToken) {
      throw new MissingConfigError(Array.from(new Set(missing)), Array.from(new Set(invalid)));
    }

    const ipBucket = await hashRateLimitIdentifier('admin_activate_ip', extractClientIp(req));
    const ipLimit = await store.consumeRateLimit(ipBucket, 30, 60);
    if (!ipLimit.allowed) {
      return errorResponse(
        'RATE_LIMITED',
        'تعداد درخواست‌های مدیریتی بیش از حد مجاز است.',
        429,
        corsHeaders,
        { 'Retry-After': String(ipLimit.retryAfterSeconds) }
      );
    }

    // Only cryptographically verified Telegram initData (strictly <= 5 minutes old) is permitted.
    const nowMs = getCurrentMs(deps);
    const adminMaxInitDataAgeSec = readAdminMaxInitDataAgeSeconds(deps.env);
    const verified = await verifyTelegramInitData(
      extractRawInitDataFromRequest(req),
      configuredBotToken,
      { nowMs, maxAgeSeconds: adminMaxInitDataAgeSec }
    );

    if (!adminIds.has(verified.user.id)) {
      await store.insertAdminAuditLog({
        adminTelegramId: verified.user.id,
        command: 'admin_activate_subscription',
        targetTelegramId: null,
        argumentsJson: { auth_method: 'telegram_init_data' },
        resultStatus: 'unauthorized',
        resultMessage: 'Verified Telegram user is not an authorized admin',
      });
      return errorResponse('FORBIDDEN', 'شما مجوز اجرای عملیات مدیریتی ندارید.', 403, corsHeaders);
    }

    const adminTelegramId = verified.user.id;
    const verifiedInitHashHex = verified.hashHex;

    const adminBucket = await hashRateLimitIdentifier(
      'admin_activate_user',
      String(adminTelegramId)
    );
    const adminLimit = await store.consumeRateLimit(adminBucket, 30, 60);
    if (!adminLimit.allowed) {
      return errorResponse(
        'RATE_LIMITED',
        'تعداد درخواست‌های مدیریتی بیش از حد مجاز است.',
        429,
        corsHeaders,
        { 'Retry-After': String(adminLimit.retryAfterSeconds) }
      );
    }

    let rawBody: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return errorResponse(
          'INVALID_REQUEST',
          'بدنه درخواست باید یک آبجکت JSON معتبر باشد.',
          400,
          corsHeaders
        );
      }
      rawBody = parsed as Record<string, unknown>;
    } catch {
      return errorResponse('INVALID_REQUEST', 'ساختار JSON بدنه درخواست نامعتبر است.', 400, corsHeaders);
    }

    const safeTargetId =
      typeof rawBody.targetTelegramUserId === 'number' &&
      Number.isSafeInteger(rawBody.targetTelegramUserId)
        ? rawBody.targetTelegramUserId
        : null;

    const validated = validateAdminActivationInput(rawBody);
    if ('message' in validated) {
      await store.insertAdminAuditLog({
        adminTelegramId,
        command: 'admin_activate_subscription',
        targetTelegramId: safeTargetId,
        argumentsJson: { auth_method: 'telegram_init_data' },
        resultStatus: 'validation_failed',
        resultMessage: validated.message,
      });
      return errorResponse('INVALID_REQUEST', validated.message, 400, corsHeaders);
    }

    const input = validated.value;

    // Atomic single-use replay key strictly bound to verified admin identity + admin operation.
    // TTL (360s) exceeds the maximum 300s admin auth_date window, permanently closing replays.
    const replayKey = await hashRateLimitIdentifier(
      'admin_activate_subscription',
      `${adminTelegramId}:${verifiedInitHashHex}`
    );
    const replayClaimed = await store.claimAdminRequestReplay(replayKey, 360);
    if (!replayClaimed) {
      await store.insertAdminAuditLog({
        adminTelegramId,
        command:
          input.mode === 'extend' ? 'admin_extend_subscription' : 'admin_activate_subscription',
        targetTelegramId: input.targetTelegramUserId,
        argumentsJson: {
          auth_method: 'telegram_init_data',
          plan_code: input.planCode,
          mode: input.mode,
          payment_request_id: input.paymentRequestId,
        },
        resultStatus: 'replay_blocked',
        resultMessage: 'Duplicate or replayed sensitive admin request rejected',
      });
      return errorResponse(
        'REPLAY_DETECTED',
        'این درخواست حساس قبلاً پردازش شده است و اجرای مجدد آن مجاز نیست.',
        409,
        corsHeaders
      );
    }

    const rpcResult = await store.adminActivateSubscriptionAtomic({
      adminTelegramId,
      targetTelegramUserId: input.targetTelegramUserId,
      planCode: input.planCode,
      durationDays: input.durationDays,
      mode: input.mode,
      paymentRequestId: input.paymentRequestId,
      paymentReference: input.paymentReference,
      note: input.note,
    });

    if ('pgError' in rpcResult) {
      const mapped = mapPostgresRpcError(rpcResult.pgError);
      await store.insertAdminAuditLog({
        adminTelegramId,
        command:
          input.mode === 'extend' ? 'admin_extend_subscription' : 'admin_activate_subscription',
        targetTelegramId: input.targetTelegramUserId,
        argumentsJson: {
          auth_method: 'telegram_init_data',
          plan_code: input.planCode,
          duration_days: input.durationDays,
          mode: input.mode,
          payment_request_id: input.paymentRequestId,
        },
        resultStatus: 'failed',
        resultMessage: mapped.code,
      });
      return errorResponse(mapped.code, mapped.message, mapped.status, corsHeaders);
    }

    return jsonResponse(
      {
        ok: true,
        data: {
          subscriptionId: rpcResult.data.subscriptionId,
          targetTelegramUserId: input.targetTelegramUserId,
          adminTelegramId,
          planCode: rpcResult.data.planCode,
          subscriptionType: rpcResult.data.subscriptionType,
          startTimestamp: isoToEpochMs(rpcResult.data.startAt) ?? 0,
          expirationTimestamp: isoToEpochMs(rpcResult.data.expiresAt) ?? 0,
          activatedAt: nowMs,
        },
      },
      200,
      corsHeaders
    );
  } catch (err) {
    return handleCaughtError(err, corsHeaders, deps, 'admin-activate-subscription');
  }
}

// ============================================================================
// 6. expire-subscriptions
// ============================================================================
export async function handleExpireSubscriptions(
  req: Request,
  deps: HandlerDependencies
): Promise<Response> {
  const allowedOrigins = readAllowedOriginsConfig(deps.env);
  const preflight = handlePreflight(req, allowedOrigins);
  if (preflight) return preflight;

  const corsHeaders = buildCorsHeaders(req.headers.get('origin'), allowedOrigins);
  if (req.method !== 'POST') {
    return errorResponse('METHOD_NOT_ALLOWED', 'فقط درخواست POST مجاز است.', 405, corsHeaders);
  }

  try {
    const store = collectMissingConfig(deps, ['CRON_SECRET']);
    const { CRON_SECRET: cronSecret } = readRequiredSecrets(deps.env, ['CRON_SECRET']);

    const authHeader = req.headers.get('authorization')?.trim() ?? '';
    const bearerPrefix = 'Bearer ';
    if (!authHeader.startsWith(bearerPrefix)) {
      return errorResponse('UNAUTHORIZED', 'مجوز اجرای سرویس انقضا ارائه نشده است.', 401, corsHeaders);
    }

    const providedToken = authHeader.slice(bearerPrefix.length).trim();
    if (!providedToken || !timingSafeEqualString(providedToken, cronSecret)) {
      return errorResponse('UNAUTHORIZED', 'کلید مجوز سرویس انقضا معتبر نیست.', 401, corsHeaders);
    }

    const expiredCount = await store.expireOverdueSubscriptions(null);
    return jsonResponse(
      {
        ok: true,
        data: {
          checkedAt: getCurrentMs(deps),
          expiredCount,
        },
      },
      200,
      corsHeaders
    );
  } catch (err) {
    return handleCaughtError(err, corsHeaders, deps, 'expire-subscriptions');
  }
}
