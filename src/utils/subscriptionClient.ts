import type {
  SubscriptionContextResponse,
  TelegramAuthVerificationResponse,
  VerifyAccessResponse,
} from '../types/subscription';
import { getTelegramInitData } from './telegram';

export interface SupabaseSubscriptionConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export interface SupabaseConfigStatus {
  configured: boolean;
  missing: string[];
  invalid: string[];
  message: string;
}

export interface SubscriptionEnvelope<TData> {
  ok: boolean;
  data?: TData;
  error?: {
    code?: string;
    message?: string;
    missingConfig?: string[];
    invalidConfig?: string[];
  };
}

export class SupabaseSubscriptionError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryAfterSeconds: number | null;
  readonly missingConfig: string[];
  readonly invalidConfig: string[];

  constructor(
    code: string,
    message: string,
    status = 0,
    retryAfterSeconds: number | null = null,
    missingConfig: string[] = [],
    invalidConfig: string[] = []
  ) {
    super(message);
    this.name = 'SupabaseSubscriptionError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
    this.missingConfig = missingConfig;
    this.invalidConfig = invalidConfig;
  }
}

const FRONTEND_PLACEHOLDER_PATTERNS: RegExp[] = [
  /^my_/i,
  /^your_/i,
  /^replace[_-]?me/i,
  /^placeholder/i,
  /^changeme$/i,
  /^todo$/i,
  /^xxx+$/i,
  /^<[^>]+>$/,
  /your-project-ref\.supabase\.co/i,
];

function isPlaceholderFrontendValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return FRONTEND_PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function isValidSupabaseHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function readEnvRecord(
  envOverride?: Record<string, string | undefined>
): Record<string, string | undefined> {
  if (envOverride) return envOverride;
  return (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
}

export function getSupabaseConfigStatus(
  envOverride?: Record<string, string | undefined>
): SupabaseConfigStatus {
  const env = readEnvRecord(envOverride);
  const rawUrl = typeof env.VITE_SUPABASE_URL === 'string' ? env.VITE_SUPABASE_URL.trim() : '';
  const rawAnonKey =
    typeof env.VITE_SUPABASE_ANON_KEY === 'string' ? env.VITE_SUPABASE_ANON_KEY.trim() : '';

  const missing: string[] = [];
  const invalid: string[] = [];

  if (!rawUrl || isPlaceholderFrontendValue(rawUrl)) {
    missing.push('VITE_SUPABASE_URL');
  } else if (!isValidSupabaseHttpUrl(rawUrl)) {
    invalid.push('VITE_SUPABASE_URL');
  }

  if (!rawAnonKey || isPlaceholderFrontendValue(rawAnonKey)) {
    missing.push('VITE_SUPABASE_ANON_KEY');
  }

  if (missing.length === 0 && invalid.length === 0) {
    return {
      configured: true,
      missing: [],
      invalid: [],
      message: 'تنظیمات اتصال به سرویس اشتراک آماده است.',
    };
  }

  const parts: string[] = [];
  if (missing.length > 0) {
    parts.push(`متغیرهای تنظیم‌نشده: ${missing.join(', ')}`);
  }
  if (invalid.length > 0) {
    parts.push(`متغیرهای نامعتبر: ${invalid.join(', ')}`);
  }

  return {
    configured: false,
    missing,
    invalid,
    message: `تنظیمات اتصال به سرویس اشتراک کامل نیست (${parts.join(' | ')}).`,
  };
}

export function getSupabaseSubscriptionConfig(
  envOverride?: Record<string, string | undefined>
): SupabaseSubscriptionConfig | null {
  const status = getSupabaseConfigStatus(envOverride);
  if (!status.configured) {
    return null;
  }
  const env = readEnvRecord(envOverride);
  return {
    supabaseUrl: env.VITE_SUPABASE_URL!.trim().replace(/\/+$/, ''),
    supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY!.trim(),
  };
}

export function isSupabaseSubscriptionConfigured(
  envOverride?: Record<string, string | undefined>
): boolean {
  return getSupabaseConfigStatus(envOverride).configured;
}

export interface InvokeSubscriptionOptions {
  body?: Record<string, unknown>;
  initData?: string;
  config?: SupabaseSubscriptionConfig;
  envOverride?: Record<string, string | undefined>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export async function invokeSubscriptionFunction<TResult>(
  functionName:
    | 'verify-telegram-auth'
    | 'subscription-status'
    | 'activate-trial'
    | 'verify-access'
    | 'create-payment-request'
    | 'admin-reject-payment-request'
    | 'admin-list-payment-requests'
    | 'admin-activate-subscription',
  options?: InvokeSubscriptionOptions
): Promise<TResult> {
  let config: SupabaseSubscriptionConfig | null = options?.config ?? null;
  if (!config) {
    const status = getSupabaseConfigStatus(options?.envOverride);
    if (!status.configured) {
      throw new SupabaseSubscriptionError(
        'SUPABASE_NOT_CONFIGURED',
        status.message,
        0,
        null,
        status.missing,
        status.invalid
      );
    }
    config = getSupabaseSubscriptionConfig(options?.envOverride);
  }

  if (!config) {
    throw new SupabaseSubscriptionError(
      'SUPABASE_NOT_CONFIGURED',
      'تنظیمات اتصال به سرویس اشتراک هنوز پیکربندی نشده است.',
      0,
      null,
      ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']
    );
  }

  const initData = (options?.initData ?? getTelegramInitData()).trim();
  if (!initData) {
    throw new SupabaseSubscriptionError(
      'TELEGRAM_INIT_DATA_UNAVAILABLE',
      'اطلاعات احراز هویت تلگرام در دسترس نیست. لطفاً مینی‌اپ را از داخل تلگرام باز کنید.',
      0
    );
  }

  const timeoutMs = options?.timeoutMs ?? 15000;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && timeoutMs > 0
      ? setTimeout(() => {
          controller.abort();
        }, timeoutMs)
      : null;

  const fetchFn = options?.fetchImpl ?? fetch;
  const url = `${config.supabaseUrl.replace(/\/+$/, '')}/functions/v1/${functionName}`;

  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: config.supabaseAnonKey,
        'X-Telegram-Init-Data': initData,
      },
      body: JSON.stringify(options?.body ?? {}),
      signal: controller?.signal,
    });

    const retryHeader = response.headers.get('Retry-After');
    const retryAfterSeconds =
      retryHeader && /^\d+$/.test(retryHeader.trim()) ? Number(retryHeader.trim()) : null;

    let parsed: SubscriptionEnvelope<TResult> | null = null;
    try {
      parsed = (await response.json()) as SubscriptionEnvelope<TResult>;
    } catch {
      parsed = null;
    }

    if (!response.ok || !parsed || !parsed.ok || parsed.data === undefined) {
      const code =
        parsed?.error?.code ??
        (response.status === 429
          ? 'RATE_LIMITED'
          : response.status === 503
            ? 'BACKEND_NOT_CONFIGURED'
            : 'SUBSCRIPTION_REQUEST_FAILED');
      const message =
        parsed?.error?.message ??
        (response.status === 429
          ? 'تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.'
          : response.status === 503
            ? 'پیکربندی بک‌اند اشتراک هنوز کامل نیست.'
            : 'ارتباط با سرویس اشتراک با خطا مواجه شد.');
      const missingConfig = Array.isArray(parsed?.error?.missingConfig)
        ? parsed.error.missingConfig
        : [];
      const invalidConfig = Array.isArray(parsed?.error?.invalidConfig)
        ? parsed.error.invalidConfig
        : [];
      throw new SupabaseSubscriptionError(
        code,
        message,
        response.status,
        retryAfterSeconds,
        missingConfig,
        invalidConfig
      );
    }

    return parsed.data;
  } catch (err) {
    if (err instanceof SupabaseSubscriptionError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new SupabaseSubscriptionError(
        'REQUEST_TIMEOUT',
        'پاسخ‌دهی سرویس اشتراک بیش از حد طول کشید. لطفاً دوباره تلاش کنید.',
        0
      );
    }
    const errorType = err instanceof Error ? err.name : typeof err;
    const errorMessage = err instanceof Error ? err.message.slice(0, 180) : 'unknown';
    const origin = typeof window !== 'undefined' ? window.location.origin : 'unknown';
    throw new SupabaseSubscriptionError(
      'NETWORK_ERROR',
      `خطا در ارتباط با سرویس اشتراک (نوع: ${errorType}، جزئیات: ${errorMessage || 'بدون جزئیات'}، مبدأ: ${origin}).`,
      0
    );
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

export async function verifyTelegramAuth(
  options?: Omit<InvokeSubscriptionOptions, 'body'>
): Promise<TelegramAuthVerificationResponse> {
  return invokeSubscriptionFunction<TelegramAuthVerificationResponse>(
    'verify-telegram-auth',
    options
  );
}

export async function fetchSubscriptionStatus(
  options?: Omit<InvokeSubscriptionOptions, 'body'>
): Promise<SubscriptionContextResponse> {
  return invokeSubscriptionFunction<SubscriptionContextResponse>('subscription-status', options);
}

export async function activateTrial(
  options?: Omit<InvokeSubscriptionOptions, 'body'>
): Promise<SubscriptionContextResponse> {
  return invokeSubscriptionFunction<SubscriptionContextResponse>('activate-trial', options);
}

export async function verifySubscriptionAccess(
  action = 'general_access',
  options?: Omit<InvokeSubscriptionOptions, 'body'>
): Promise<VerifyAccessResponse> {
  return invokeSubscriptionFunction<VerifyAccessResponse>('verify-access', {
    ...options,
    body: { action },
  });
}


export interface CreatePaymentRequestInput {
  planCode: string;
  trackingNumber: string;
  receiptBase64: string;
  receiptMimeType: string;
}

export interface CreatePaymentRequestResponse {
  id: number;
  planCode: string;
  amountToman: number;
  trackingNumber: string;
  status: 'pending';
  createdAt: number;
}

export interface AdminRejectPaymentRequestResponse {
  paymentRequestId: number;
  targetTelegramUserId: number;
  status: 'rejected';
  reviewedAt: number;
}

export async function createPaymentRequest(
  input: CreatePaymentRequestInput,
  options?: Omit<InvokeSubscriptionOptions, 'body'>
): Promise<CreatePaymentRequestResponse> {
  return invokeSubscriptionFunction<CreatePaymentRequestResponse>('create-payment-request', {
    ...options,
    body: { ...input },
  });
}

export async function adminRejectPaymentRequest(
  paymentRequestId: number,
  note?: string,
  options?: Omit<InvokeSubscriptionOptions, 'body'>
): Promise<AdminRejectPaymentRequestResponse> {
  return invokeSubscriptionFunction<AdminRejectPaymentRequestResponse>('admin-reject-payment-request', {
    ...options,
    body: { paymentRequestId, note },
  });
}


export interface AdminPaymentRequest {
  id: number;
  telegramUserId: number;
  planCode: string;
  amountToman: number;
  trackingNumber: string;
  receiptFileId: string | null;
  receiptUrl: string | null;
  createdAt: number;
}

export async function fetchAdminPaymentRequests(
  options?: Omit<InvokeSubscriptionOptions, 'body'>
): Promise<AdminPaymentRequest[]> {
  return invokeSubscriptionFunction<AdminPaymentRequest[]>('admin-list-payment-requests', options);
}

export async function adminApprovePaymentRequest(
  payment: Pick<AdminPaymentRequest, 'id' | 'telegramUserId' | 'planCode'>,
  options?: Omit<InvokeSubscriptionOptions, 'body'>
): Promise<{ subscriptionId: number; targetTelegramUserId: number }> {
  return invokeSubscriptionFunction<{ subscriptionId: number; targetTelegramUserId: number }>('admin-activate-subscription', {
    ...options,
    body: {
      targetTelegramUserId: payment.telegramUserId,
      planCode: payment.planCode,
      mode: 'activate',
      paymentRequestId: payment.id,
      note: 'تأیید پرداخت از پنل مدیریت AXIS',
    },
  });
}

export type SubscriptionIntegrationMode = 'live' | 'unconfigured' | 'outside_telegram';

export interface OptionalSubscriptionStatusResult {
  mode: SubscriptionIntegrationMode;
  configStatus: SupabaseConfigStatus;
  data: SubscriptionContextResponse | null;
}

export interface OptionalAccessCheckResult {
  mode: SubscriptionIntegrationMode;
  configStatus: SupabaseConfigStatus;
  data: VerifyAccessResponse | null;
  allowLocalFallback: boolean;
}

export function getSubscriptionIntegrationMode(
  options?: Pick<InvokeSubscriptionOptions, 'config' | 'envOverride' | 'initData'>
): SubscriptionIntegrationMode {
  const hasConfig = Boolean(options?.config) || isSupabaseSubscriptionConfigured(options?.envOverride);
  if (!hasConfig) {
    return 'unconfigured';
  }
  const initData = (options?.initData ?? getTelegramInitData()).trim();
  if (!initData) {
    return 'outside_telegram';
  }
  return 'live';
}

export async function fetchOptionalSubscriptionStatus(
  options?: Omit<InvokeSubscriptionOptions, 'body'>
): Promise<OptionalSubscriptionStatusResult> {
  const configStatus = options?.config
    ? {
        configured: true,
        missing: [],
        invalid: [],
        message: 'تنظیمات اتصال به سرویس اشتراک آماده است.',
      }
    : getSupabaseConfigStatus(options?.envOverride);

  const mode = getSubscriptionIntegrationMode(options);
  if (mode !== 'live') {
    return {
      mode,
      configStatus,
      data: null,
    };
  }

  const data = await fetchSubscriptionStatus(options);
  return {
    mode: 'live',
    configStatus,
    data,
  };
}

export async function verifyOptionalSubscriptionAccess(
  action = 'general_access',
  options?: Omit<InvokeSubscriptionOptions, 'body'>
): Promise<OptionalAccessCheckResult> {
  const configStatus = options?.config
    ? {
        configured: true,
        missing: [],
        invalid: [],
        message: 'تنظیمات اتصال به سرویس اشتراک آماده است.',
      }
    : getSupabaseConfigStatus(options?.envOverride);

  const mode = getSubscriptionIntegrationMode(options);
  if (mode !== 'live') {
    return {
      mode,
      configStatus,
      data: null,
      allowLocalFallback: true,
    };
  }

  const data = await verifySubscriptionAccess(action, options);
  return {
    mode: 'live',
    configStatus,
    data,
    allowLocalFallback: data.readOnlyFallbackAllowed,
  };
}

