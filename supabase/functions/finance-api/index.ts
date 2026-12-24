import { createClient } from '@supabase/supabase-js';
import { buildCorsHeaders, errorResponse, handlePreflight, jsonResponse } from '../_shared/cors.ts';
import { readAllowedOriginsConfig, readPositiveIntConfig, readRequiredSecrets, SAFE_DEV_DEFAULTS } from '../_shared/envConfig.ts';
import { extractClientIp, hashRateLimitIdentifier, checkRateLimit } from '../_shared/rateLimit.ts';
import { extractRawInitDataFromRequest, verifyTelegramInitData, TelegramAuthError } from '../_shared/telegramAuth.ts';

function requiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing configuration: ${name}`);
  return value;
}

function mapSnapshot(rows: Record<string, any>[]): Record<string, unknown> {
  const [transactions, installments, savings, goals, focusSessions, preferences] = rows as any[];
  const goalRows = goals ?? [];
  return {
    version: 1,
    isSampleData: false,
    theme: preferences?.theme === 'dark' ? 'dark' : 'light',
    transactions: (transactions ?? []).map((r: any) => ({
      id: r.id, type: r.type, category: r.category, amount: Number(r.amount),
      date: r.transaction_date, description: r.description, installmentId: r.installment_id ?? undefined,
    })),
    installments: (installments ?? []).map((r: any) => ({
      id: r.id, title: r.title, amount: Number(r.amount), totalCount: r.total_count,
      paidCount: r.paid_count, dueDay: r.due_day, lastPaidMonth: r.last_paid_month ?? undefined,
    })),
    savings: (savings ?? []).map((r: any) => ({
      id: r.id, title: r.title, targetAmount: Number(r.target_amount),
      currentAmount: Number(r.current_amount), color: r.color, icon: r.icon,
    })),
    goals: goalRows.map((r: any) => ({
      id: r.id, title: r.title, horizon: r.horizon, targetDate: r.target_date ?? undefined,
      milestones: (r.finance_goal_milestones ?? []).map((m: any) => ({
        id: m.id, title: m.title, completed: m.completed,
      })),
    })),
    focusSessions: (focusSessions ?? []).map((r: any) => ({
      id: r.id, date: r.session_date, minutes: r.minutes, goalId: r.goal_id ?? undefined,
      completedAt: r.completed_at,
    })),
    timerSettings: {
      focusMinutes: preferences?.focus_minutes ?? 25,
      shortBreakMinutes: preferences?.short_break_minutes ?? 5,
      longBreakMinutes: preferences?.long_break_minutes ?? 15,
    },
  };
}

Deno.serve(async (req: Request) => {
  const origins = readAllowedOriginsConfig({ get: (name) => Deno.env.get(name) });
  const preflight = handlePreflight(req, origins);
  if (preflight) return preflight;
  const cors = buildCorsHeaders(req.headers.get('origin'), origins);
  if (req.method !== 'POST') return errorResponse('METHOD_NOT_ALLOWED', 'فقط POST مجاز است.', 405, cors);

  try {
    const { TELEGRAM_BOT_TOKEN: botToken } = readRequiredSecrets({ get: (name) => Deno.env.get(name) }, ['TELEGRAM_BOT_TOKEN']);
    const age = readPositiveIntConfig({ get: (name) => Deno.env.get(name) }, 'MAX_INIT_DATA_AGE_SECONDS', SAFE_DEV_DEFAULTS.MAX_INIT_DATA_AGE_SECONDS);
    const verified = await verifyTelegramInitData(extractRawInitDataFromRequest(req), botToken, { maxAgeSeconds: age });

    const supabase = createClient(requiredEnv('SUPABASE_URL'), requiredEnv('AXIS_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const ipKey = await hashRateLimitIdentifier('finance_api_ip', extractClientIp(req));
    const ipLimit = await checkRateLimit(supabase, ipKey, 60, 60);
    const userKey = await hashRateLimitIdentifier('finance_api_user', String(verified.user.id));
    const userLimit = await checkRateLimit(supabase, userKey, 60, 60);
    if (!ipLimit.allowed || !userLimit.allowed) {
      return errorResponse('RATE_LIMITED', 'تعداد درخواست‌ها بیش از حد مجاز است.', 429, cors, {
        'Retry-After': String(Math.max(ipLimit.retryAfterSeconds, userLimit.retryAfterSeconds)),
      });
    }

    const { error: userError } = await supabase.from('users').upsert({
      telegram_user_id: verified.user.id, username: verified.user.username,
      first_name: verified.user.first_name, updated_at: new Date().toISOString(),
    }, { onConflict: 'telegram_user_id' });
    if (userError) throw userError;

    const body = await req.json() as { action?: unknown; data?: unknown };
    if (body?.action === 'save') {
      if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
        return errorResponse('INVALID_PAYLOAD', 'ساختار اطلاعات مالی نامعتبر است.', 400, cors);
      }
      const snapshot = body.data as Record<string, unknown>;
      const { error } = await supabase.rpc('finance_replace_snapshot', {
        p_telegram_user_id: verified.user.id,
        p_snapshot: {
          transactions: snapshot.transactions,
          installments: snapshot.installments,
          savings: snapshot.savings,
          goals: snapshot.goals,
          focusSessions: snapshot.focusSessions,
          preferences: {
            theme: snapshot.theme,
            focus_minutes: (snapshot.timerSettings as any)?.focusMinutes,
            short_break_minutes: (snapshot.timerSettings as any)?.shortBreakMinutes,
            long_break_minutes: (snapshot.timerSettings as any)?.longBreakMinutes,
          },
        },
      });
      if (error) {
        console.error('finance-api save RPC failed', { code: error.code, message: error.message, details: error.details, hint: error.hint });
        return errorResponse('FINANCE_SAVE_FAILED', 'ذخیره اطلاعات مالی انجام نشد.', 400, cors, undefined, {
          details: `${error.code ?? 'UNKNOWN'}: ${error.message}`,
        });
      }
      return jsonResponse({ ok: true, data: { saved: true } }, 200, cors);
    }

    if (body?.action !== 'load') return errorResponse('INVALID_ACTION', 'عملیات نامعتبر است.', 400, cors);

    const [tx, installments, savings, goals, sessions, prefs] = await Promise.all([
      supabase.from('finance_transactions').select('*').eq('telegram_user_id', verified.user.id).order('transaction_date', { ascending: false }),
      supabase.from('finance_installments').select('*').eq('telegram_user_id', verified.user.id),
      supabase.from('finance_savings_vaults').select('*').eq('telegram_user_id', verified.user.id),
      supabase.from('finance_goals').select('*, finance_goal_milestones(*)').eq('telegram_user_id', verified.user.id),
      supabase.from('finance_focus_sessions').select('*').eq('telegram_user_id', verified.user.id).order('session_date', { ascending: false }),
      supabase.from('finance_user_preferences').select('*').eq('telegram_user_id', verified.user.id).maybeSingle(),
    ]);
    const failure = [tx, installments, savings, goals, sessions, prefs].find((r) => r.error);
    if (failure?.error) throw failure.error;
    const data = mapSnapshot([tx.data ?? [], installments.data ?? [], savings.data ?? [], goals.data ?? [], sessions.data ?? [], prefs.data]);
    return jsonResponse({ ok: true, data }, 200, cors);
  } catch (error) {
    if (error instanceof TelegramAuthError) return errorResponse(error.code, error.message, error.status, cors);
    console.error('finance-api failed', error instanceof Error ? error.message : 'unknown error');
    return errorResponse('FINANCE_API_FAILED', 'ارتباط با اطلاعات مالی ناموفق بود.', 500, cors);
  }
});
