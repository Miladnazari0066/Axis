import { handleActivateTrial } from '../_shared/handlers.ts';
import { createSupabaseSubscriptionStore, denoEnvReader } from '../_shared/supabaseAdmin.ts';

Deno.serve(async (req: Request): Promise<Response> => {
  try {
    return await handleActivateTrial(req, {
      env: denoEnvReader,
      getStore: () => createSupabaseSubscriptionStore(denoEnvReader),
    });
  } catch (err) {
    // Last-resort boundary: prevent opaque Edge Runtime 500s and expose a safe diagnostic code.
    const errorName = err instanceof Error ? err.name : 'UnknownError';
    const rawMessage = err instanceof Error ? err.message : String(err);
    const safeMessage = rawMessage
      .replace(/Bearer\s+[^\s]+/gi, 'Bearer [REDACTED]')
      .replace(/sb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, '[REDACTED_SUPABASE_KEY]')
      .replace(/bot\d+:[A-Za-z0-9_-]+/g, '[REDACTED_TELEGRAM_TOKEN]')
      .slice(0, 300);
    console.error(JSON.stringify({
      level: 'error',
      event: 'activate_trial_entrypoint_failed',
      errorName,
      errorMessage: safeMessage,
    }));
    return new Response(JSON.stringify({
      ok: false,
      error: {
        code: 'TRIAL_ENTRYPOINT_FAILED',
        message: 'خطای داخلی در راه‌اندازی تابع فعال‌سازی رخ داد.',
      },
    }), {
      status: 500,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }
});
