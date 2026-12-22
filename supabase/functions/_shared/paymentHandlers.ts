
export async function handleAdminListPaymentRequests(req: Request): Promise<Response> {
  const env = denoEnvReader;
  const origins = readAllowedOriginsConfig(env);
  const preflight = handlePreflight(req, origins);
  if (preflight) return preflight;
  const cors = buildCorsHeaders(req.headers.get('origin'), origins);
  if (req.method !== 'POST') return errorResponse('METHOD_NOT_ALLOWED', 'فقط درخواست POST مجاز است.', 405, cors);

  try {
    const adminIds = readRequiredAdminIds(env);
    const botToken = readRequiredSecrets(env, ['TELEGRAM_BOT_TOKEN']).TELEGRAM_BOT_TOKEN;
    const client = createSupabaseAdminClient(env);

    const ipKey = await hashRateLimitIdentifier('admin_payment_queue_ip', extractClientIp(req));
    const { data: ipLimit, error: ipError } = await client.rpc('consume_rate_limit', {
      p_bucket_key: ipKey, p_limit: 30, p_window_seconds: 60,
    });
    if (ipError) throw ipError;
    if (!ipLimit?.[0]?.allowed) return errorResponse('RATE_LIMITED', 'تعداد درخواست‌های مدیریتی بیش از حد مجاز است.', 429, cors);

    const verified = await verifyTelegramInitData(extractRawInitDataFromRequest(req), botToken, {
      nowMs: Date.now(), maxAgeSeconds: readAdminMaxInitDataAgeSeconds(env),
    });
    if (!adminIds.has(verified.user.id)) {
      return errorResponse('FORBIDDEN', 'شما مجوز مشاهده درخواست‌های پرداخت را ندارید.', 403, cors);
    }

    const adminKey = await hashRateLimitIdentifier('admin_payment_queue_user', String(verified.user.id));
    const { data: adminLimit, error: adminLimitError } = await client.rpc('consume_rate_limit', {
      p_bucket_key: adminKey, p_limit: 30, p_window_seconds: 60,
    });
    if (adminLimitError) throw adminLimitError;
    if (!adminLimit?.[0]?.allowed) return errorResponse('RATE_LIMITED', 'تعداد درخواست‌های مدیریتی بیش از حد مجاز است.', 429, cors);

    const { data, error } = await client.from('payment_requests')
      .select('id, telegram_user_id, plan_code, amount_toman, tracking_number, receipt_file_id, created_at')
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(100);
    if (error) throw error;

    const items = await Promise.all((data ?? []).map(async (row) => {
      const receiptPath = typeof row.receipt_file_id === 'string' ? row.receipt_file_id : null;
      let receiptUrl: string | null = null;
      if (receiptPath) {
        const { data: signed, error: signedError } = await client.storage.from('payment-receipts').createSignedUrl(receiptPath, 300);
        if (signedError) throw signedError;
        receiptUrl = signed.signedUrl;
      }
      return {
        id: Number(row.id),
        telegramUserId: Number(row.telegram_user_id),
        planCode: row.plan_code,
        amountToman: row.amount_toman,
        trackingNumber: row.tracking_number,
        receiptFileId: receiptPath,
        receiptUrl,
        createdAt: Date.parse(row.created_at),
      };
    }));
    return jsonResponse({ ok: true, data: items }, 200, cors);
  } catch (err) {
    if (err instanceof MissingConfigError) return errorResponse(err.code, err.publicMessage, err.status, cors);
    console.error('admin_list_payment_requests_failed', err);
    return errorResponse('INTERNAL_ERROR', 'دریافت صف پرداخت با خطای داخلی مواجه شد.', 500, cors);
  }
}

import { buildCorsHeaders, errorResponse, handlePreflight, jsonResponse } from './cors.ts';
import { readAllowedOriginsConfig, readAdminMaxInitDataAgeSeconds, readOptionalSecret, readRequiredAdminIds, readRequiredSecrets, SAFE_DEV_DEFAULTS, readPositiveIntConfig, MissingConfigError } from './envConfig.ts';
import { extractClientIp, hashRateLimitIdentifier } from './rateLimit.ts';
import { extractRawInitDataFromRequest, verifyTelegramInitData } from './telegramAuth.ts';
import { createSupabaseAdminClient, denoEnvReader } from './supabaseAdmin.ts';

async function parseBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const value = await req.json();
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}

export async function handleCreatePaymentRequest(req: Request): Promise<Response> {
  const env = denoEnvReader;
  const origins = readAllowedOriginsConfig(env);
  const preflight = handlePreflight(req, origins);
  if (preflight) return preflight;
  const cors = buildCorsHeaders(req.headers.get('origin'), origins);
  if (req.method !== 'POST') return errorResponse('METHOD_NOT_ALLOWED', 'فقط درخواست POST مجاز است.', 405, cors);

  try {
    const botToken = readRequiredSecrets(env, ['TELEGRAM_BOT_TOKEN']).TELEGRAM_BOT_TOKEN;
    const client = createSupabaseAdminClient(env);
    const ipKey = await hashRateLimitIdentifier('payment_request_ip', extractClientIp(req));
    const { data: ipLimit, error: ipError } = await client.rpc('consume_rate_limit', { p_bucket_key: ipKey, p_limit: 20, p_window_seconds: 300 });
    if (ipError) throw ipError;
    if (!ipLimit?.[0]?.allowed) return errorResponse('RATE_LIMITED', 'تعداد درخواست‌های پرداخت بیش از حد مجاز است.', 429, cors, { 'Retry-After': String(ipLimit?.[0]?.retry_after_seconds ?? 60) });

    const nowMs = Date.now();
    const verified = await verifyTelegramInitData(extractRawInitDataFromRequest(req), botToken, {
      nowMs,
      maxAgeSeconds: readPositiveIntConfig(env, 'MAX_INIT_DATA_AGE_SECONDS', SAFE_DEV_DEFAULTS.MAX_INIT_DATA_AGE_SECONDS),
    });
    const userKey = await hashRateLimitIdentifier('payment_request_user', String(verified.user.id));
    const { data: userLimit, error: userLimitError } = await client.rpc('consume_rate_limit', { p_bucket_key: userKey, p_limit: 5, p_window_seconds: 3600 });
    if (userLimitError) throw userLimitError;
    if (!userLimit?.[0]?.allowed) return errorResponse('RATE_LIMITED', 'تعداد درخواست پرداخت برای این حساب بیش از حد مجاز است.', 429, cors, { 'Retry-After': String(userLimit?.[0]?.retry_after_seconds ?? 3600) });

    const body = await parseBody(req);
    if (!body) return errorResponse('INVALID_REQUEST', 'بدنه درخواست نامعتبر است.', 400, cors);
    const planCode = typeof body.planCode === 'string' ? body.planCode.trim() : '';
    const trackingNumber = typeof body.trackingNumber === 'string' ? body.trackingNumber.trim() : '';
    const receiptBase64 = typeof body.receiptBase64 === 'string' ? body.receiptBase64 : '';
    const receiptMimeType = typeof body.receiptMimeType === 'string' ? body.receiptMimeType.toLowerCase() : '';
    if (!/^[a-z0-9_]{2,32}$/.test(planCode)) return errorResponse('INVALID_PLAN', 'طرح اشتراک انتخاب‌شده معتبر نیست.', 400, cors);
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(trackingNumber)) return errorResponse('INVALID_TRACKING_NUMBER', 'شماره پیگیری باید ۴ تا ۶۴ کاراکتر انگلیسی، عدد یا خط تیره باشد.', 400, cors);
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(receiptMimeType)) return errorResponse('INVALID_RECEIPT_TYPE', 'رسید باید JPG، PNG، WebP یا PDF باشد.', 400, cors);
    if (!receiptBase64 || receiptBase64.length > 7_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(receiptBase64)) return errorResponse('INVALID_RECEIPT', 'فایل رسید نامعتبر یا بیش از حد بزرگ است.', 400, cors);
    let receiptBytes: Uint8Array;
    try {
      const binary = atob(receiptBase64);
      if (binary.length === 0 || binary.length > 5 * 1024 * 1024) return errorResponse('INVALID_RECEIPT', 'حجم رسید باید حداکثر ۵ مگابایت باشد.', 413, cors);
      receiptBytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    } catch {
      return errorResponse('INVALID_RECEIPT', 'محتوای فایل رسید قابل خواندن نیست.', 400, cors);
    }

    const startsWith = (bytes: number[]) => bytes.every((value, index) => receiptBytes[index] === value);
    const signatureValid = receiptMimeType === 'image/jpeg'
      ? startsWith([0xff, 0xd8, 0xff])
      : receiptMimeType === 'image/png'
        ? startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
        : receiptMimeType === 'image/webp'
          ? startsWith([0x52, 0x49, 0x46, 0x46]) && String.fromCharCode(...receiptBytes.slice(8, 12)) === 'WEBP'
          : String.fromCharCode(...receiptBytes.slice(0, 5)) === '%PDF-';
    if (!signatureValid) return errorResponse('INVALID_RECEIPT_CONTENT', 'محتوای فایل با نوع اعلام‌شده مطابقت ندارد.', 400, cors);

    const nowIso = new Date(nowMs).toISOString();
    const { error: userError } = await client.from('users').upsert({
      telegram_user_id: verified.user.id,
      username: verified.user.username,
      first_name: verified.user.first_name,
      updated_at: nowIso,
    }, { onConflict: 'telegram_user_id' });
    if (userError) throw userError;

    const { data: plan, error: planError } = await client.from('subscription_plans')
      .select('code, price_toman, is_trial, is_active')
      .eq('code', planCode).eq('is_active', true).maybeSingle();
    if (planError) throw planError;
    if (!plan || plan.is_trial || !Number.isSafeInteger(plan.price_toman) || plan.price_toman <= 0) {
      return errorResponse('PLAN_UNAVAILABLE', 'قیمت این طرح هنوز تعیین نشده یا طرح قابل خرید نیست.', 409, cors);
    }

    const extension = receiptMimeType === 'image/jpeg' ? 'jpg' : receiptMimeType === 'image/png' ? 'png' : receiptMimeType === 'image/webp' ? 'webp' : 'pdf';
    const receiptPath = `${verified.user.id}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await client.storage.from('payment-receipts').upload(receiptPath, receiptBytes, {
      contentType: receiptMimeType,
      upsert: false,
    });
    if (uploadError) throw uploadError;

    const { data: payment, error: insertError } = await client.from('payment_requests').insert({
      telegram_user_id: verified.user.id,
      plan_code: plan.code,
      amount_toman: plan.price_toman,
      tracking_number: trackingNumber,
      receipt_file_id: receiptPath,
      status: 'pending',
    }).select('id, plan_code, amount_toman, tracking_number, status, created_at').single();

    if (insertError) {
      await client.storage.from('payment-receipts').remove([receiptPath]);
      if (insertError.code === '23505' && insertError.message.includes('uidx_payment_one_pending_per_user')) {
        return errorResponse('PENDING_PAYMENT_EXISTS', 'برای حساب شما یک درخواست پرداخت در انتظار بررسی وجود دارد.', 409, cors);
      }
      if (insertError.code === '23505') return errorResponse('TRACKING_NUMBER_EXISTS', 'این شماره پیگیری قبلاً ثبت شده است.', 409, cors);
      throw insertError;
    }

    return jsonResponse({ ok: true, data: {
      id: payment.id, planCode: payment.plan_code, amountToman: payment.amount_toman,
      trackingNumber: payment.tracking_number, status: payment.status,
      createdAt: Date.parse(payment.created_at),
    } }, 201, cors);
  } catch (err) {
    if (err instanceof MissingConfigError) return errorResponse(err.code, err.publicMessage, err.status, cors);
    console.error('create_payment_request_failed', err);
    return errorResponse('INTERNAL_ERROR', 'ثبت درخواست پرداخت با خطای داخلی مواجه شد.', 500, cors);
  }
}

export async function handleAdminRejectPaymentRequest(req: Request): Promise<Response> {
  const env = denoEnvReader;
  const origins = readAllowedOriginsConfig(env);
  const preflight = handlePreflight(req, origins);
  if (preflight) return preflight;
  const cors = buildCorsHeaders(req.headers.get('origin'), origins);
  if (req.method !== 'POST') return errorResponse('METHOD_NOT_ALLOWED', 'فقط درخواست POST مجاز است.', 405, cors);

  try {
    const adminIds = readRequiredAdminIds(env);
    const botToken = readOptionalSecret(env, 'TELEGRAM_BOT_TOKEN');
    if (!botToken) throw new MissingConfigError(['TELEGRAM_BOT_TOKEN'], []);
    const client = createSupabaseAdminClient(env);
    const ipKey = await hashRateLimitIdentifier('admin_reject_payment_ip', extractClientIp(req));
    const { data: ipLimit, error: ipError } = await client.rpc('consume_rate_limit', { p_bucket_key: ipKey, p_limit: 30, p_window_seconds: 60 });
    if (ipError) throw ipError;
    if (!ipLimit?.[0]?.allowed) return errorResponse('RATE_LIMITED', 'تعداد درخواست‌های مدیریتی بیش از حد مجاز است.', 429, cors);

    const nowMs = Date.now();
    const verified = await verifyTelegramInitData(extractRawInitDataFromRequest(req), botToken, {
      nowMs, maxAgeSeconds: readAdminMaxInitDataAgeSeconds(env),
    });
    if (!adminIds.has(verified.user.id)) return errorResponse('FORBIDDEN', 'شما مجوز اجرای عملیات مدیریتی ندارید.', 403, cors);

    const adminKey = await hashRateLimitIdentifier('admin_reject_payment_user', String(verified.user.id));
    const { data: adminLimit, error: adminLimitError } = await client.rpc('consume_rate_limit', { p_bucket_key: adminKey, p_limit: 30, p_window_seconds: 60 });
    if (adminLimitError) throw adminLimitError;
    if (!adminLimit?.[0]?.allowed) return errorResponse('RATE_LIMITED', 'تعداد درخواست‌های مدیریتی بیش از حد مجاز است.', 429, cors);

    const body = await parseBody(req);
    const paymentRequestId = body?.paymentRequestId;
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : '';
    if (typeof paymentRequestId !== 'number' || !Number.isSafeInteger(paymentRequestId) || paymentRequestId <= 0) {
      return errorResponse('INVALID_REQUEST', 'شناسه درخواست پرداخت نامعتبر است.', 400, cors);
    }
    const replayKey = await hashRateLimitIdentifier('admin_reject_payment', `${verified.user.id}:${verified.hashHex}`);
    const { data: replayClaimed, error: replayError } = await client.rpc('claim_admin_request_replay', { p_replay_key: replayKey, p_ttl_seconds: 360 });
    if (replayError) throw replayError;
    if (!replayClaimed) return errorResponse('REPLAY_DETECTED', 'این درخواست قبلاً پردازش شده است.', 409, cors);

    const { data: rejectedRows, error: rejectError } = await client.rpc('reject_payment_request_atomic', {
      p_payment_request_id: paymentRequestId,
      p_admin_telegram_id: verified.user.id,
      p_note: note || null,
    });
    if (rejectError) {
      if (rejectError.message.includes('PAYMENT_REQUEST_NOT_FOUND')) return errorResponse('PAYMENT_NOT_FOUND', 'درخواست پرداخت پیدا نشد.', 404, cors);
      if (rejectError.message.includes('PAYMENT_ALREADY_PROCESSED')) return errorResponse('PAYMENT_NOT_PENDING', 'این درخواست قبلاً بررسی شده است.', 409, cors);
      throw rejectError;
    }
    const rejected = Array.isArray(rejectedRows) ? rejectedRows[0] : rejectedRows;
    if (!rejected) throw new Error('Empty rejection RPC result');

    return jsonResponse({ ok: true, data: {
      paymentRequestId: rejected.payment_request_id, targetTelegramUserId: rejected.target_telegram_user_id,
      status: rejected.payment_status, reviewedAt: Date.parse(rejected.reviewed_at),
    } }, 200, cors);
  } catch (err) {
    if (err instanceof MissingConfigError) return errorResponse(err.code, err.publicMessage, err.status, cors);
    console.error('admin_reject_payment_request_failed', err);
    return errorResponse('INTERNAL_ERROR', 'رد درخواست پرداخت با خطای داخلی مواجه شد.', 500, cors);
  }
}
