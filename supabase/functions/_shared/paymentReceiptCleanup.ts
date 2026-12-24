import { buildCorsHeaders, errorResponse, handlePreflight, jsonResponse } from './cors.ts';
import {
  type EnvReader,
  MissingConfigError,
  readAllowedOriginsConfig,
  readRequiredSecrets,
} from './envConfig.ts';
import { timingSafeEqualString } from './telegramAuth.ts';

export interface ExpiredPaymentReceipt {
  id: number;
  receipt_file_id: string;
}

export interface PaymentReceiptCleanupDependencies {
  env: EnvReader;
  listExpiredReceipts: (status: 'approved' | 'rejected', reviewedBefore: string) => Promise<ExpiredPaymentReceipt[]>;
  removeReceiptFiles: (paths: string[]) => Promise<void>;
  nowMs?: () => number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const STORAGE_BATCH_SIZE = 100;

export async function handleCleanupExpiredPaymentReceipts(
  req: Request,
  deps: PaymentReceiptCleanupDependencies
): Promise<Response> {
  const allowedOrigins = readAllowedOriginsConfig(deps.env);
  const preflight = handlePreflight(req, allowedOrigins);
  if (preflight) return preflight;

  const corsHeaders = buildCorsHeaders(req.headers.get('origin'), allowedOrigins);
  if (req.method !== 'POST') {
    return errorResponse('METHOD_NOT_ALLOWED', 'فقط درخواست POST مجاز است.', 405, corsHeaders);
  }

  try {
    const { CRON_SECRET: cronSecret } = readRequiredSecrets(deps.env, ['CRON_SECRET']);
    const authHeader = req.headers.get('authorization')?.trim() ?? '';
    const bearerPrefix = 'Bearer ';
    if (!authHeader.startsWith(bearerPrefix)) {
      return errorResponse('UNAUTHORIZED', 'مجوز اجرای پاک‌سازی ارائه نشده است.', 401, corsHeaders);
    }

    const providedToken = authHeader.slice(bearerPrefix.length).trim();
    if (!providedToken || !timingSafeEqualString(providedToken, cronSecret)) {
      return errorResponse('UNAUTHORIZED', 'کلید مجوز پاک‌سازی معتبر نیست.', 401, corsHeaders);
    }

    const nowMs = deps.nowMs?.() ?? Date.now();
    const approvedCutoff = new Date(nowMs - 90 * DAY_MS).toISOString();
    const rejectedCutoff = new Date(nowMs - 30 * DAY_MS).toISOString();

    const [approved, rejected] = await Promise.all([
      deps.listExpiredReceipts('approved', approvedCutoff),
      deps.listExpiredReceipts('rejected', rejectedCutoff),
    ]);

    const uniquePaths = Array.from(new Set(
      [...approved, ...rejected]
        .map((row) => row.receipt_file_id?.trim())
        .filter((path): path is string => Boolean(path))
    ));

    for (let offset = 0; offset < uniquePaths.length; offset += STORAGE_BATCH_SIZE) {
      await deps.removeReceiptFiles(uniquePaths.slice(offset, offset + STORAGE_BATCH_SIZE));
    }

    return jsonResponse({
      ok: true,
      data: {
        checkedAt: nowMs,
        eligibleApprovedCount: approved.length,
        eligibleRejectedCount: rejected.length,
        uniqueFilesProcessed: uniquePaths.length,
        databaseRowsDeleted: 0,
      },
    }, 200, corsHeaders);
  } catch (err) {
    if (err instanceof MissingConfigError) {
      console.error(JSON.stringify({
        level: 'error',
        event: 'backend_missing_config',
        endpoint: 'cleanup-expired-payment-receipts',
        missingConfig: err.missingKeys,
        invalidConfig: err.invalidKeys,
      }));
      return errorResponse('BACKEND_NOT_CONFIGURED', 'سرویس پاک‌سازی هنوز پیکربندی نشده است.', 503, corsHeaders);
    }

    const errorName = err instanceof Error ? err.name : 'UnknownError';
    const rawMessage = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({
      level: 'error',
      event: 'payment_receipt_cleanup_failed',
      errorName,
      errorMessage: rawMessage.replace(/Bearer\\s+[^\\s]+/gi, 'Bearer [REDACTED]').slice(0, 300),
    }));
    return errorResponse('CLEANUP_FAILED', 'پاک‌سازی رسیدها با خطا مواجه شد؛ هیچ رکورد دیتابیسی حذف نشده است.', 500, corsHeaders);
  }
}
