import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  type EnvReader,
  readPositiveIntConfig,
  readRequiredSecrets,
  readSupabaseConnectionConfig,
} from './envConfig.ts';
import type { AdminActivationRpcResult, SubscriptionBackendStore } from './handlers.ts';
import { checkRateLimit } from './rateLimit.ts';
import type {
  PlanRow,
  SubscriptionHistoryRow,
  SubscriptionRow,
  UserRow,
} from './subscriptionDomain.ts';

export const denoEnvReader: EnvReader = {
  get: (name: string) => Deno.env.get(name),
};

export function getRequiredEnv(name: string): string {
  return readRequiredSecrets(denoEnvReader, [name])[name];
}

export function getOptionalNumberEnv(name: string, fallback: number): number {
  return readPositiveIntConfig(denoEnvReader, name, fallback);
}

export function createSupabaseAdminClient(env: EnvReader = denoEnvReader): SupabaseClient {
  const { supabaseUrl, serviceRoleKey } = readSupabaseConnectionConfig(env);
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function createSupabaseSubscriptionStore(
  env: EnvReader = denoEnvReader
): SubscriptionBackendStore {
  const supabase = createSupabaseAdminClient(env);

  return {
    consumeRateLimit(bucketKey, limit, windowSeconds) {
      return checkRateLimit(supabase, bucketKey, limit, windowSeconds);
    },

    async claimAdminRequestReplay(replayKey, ttlSeconds) {
      const { data, error } = await supabase.rpc('claim_admin_request_replay', {
        p_replay_key: replayKey,
        p_ttl_seconds: ttlSeconds,
      });
      if (error) {
        throw new Error(`Failed to claim admin request replay key: ${error.message}`);
      }
      return Boolean(data);
    },

    async upsertUser({ telegramUserId, username, firstName, nowIso }) {
      const { data, error } = await supabase
        .from('users')
        .upsert(
          {
            telegram_user_id: telegramUserId,
            username,
            first_name: firstName,
            updated_at: nowIso,
          },
          { onConflict: 'telegram_user_id' }
        )
        .select('telegram_user_id, username, first_name, trial_used, trial_used_at')
        .single();

      if (error || !data) {
        throw new Error(`Failed to upsert user: ${error?.message ?? 'empty row'}`);
      }
      return data as UserRow;
    },

    async expireOverdueSubscriptions(telegramUserId) {
      const { data, error } = await supabase.rpc('expire_overdue_subscriptions', {
        p_telegram_user_id: telegramUserId,
      });
      if (error) {
        throw new Error(`Failed to expire overdue subscriptions: ${error.message}`);
      }
      return typeof data === 'number' ? data : Number(data ?? 0);
    },

    async getUserContextData(telegramUserId) {
      const [userResult, subsResult, plansResult, historyResult] = await Promise.all([
        supabase
          .from('users')
          .select('telegram_user_id, username, first_name, trial_used, trial_used_at')
          .eq('telegram_user_id', telegramUserId)
          .single(),
        supabase
          .from('subscriptions')
          .select(
            'id, telegram_user_id, plan_code, subscription_type, trial_lock, status, start_at, expires_at, payment_reference, payment_request_id, granted_by_admin_id'
          )
          .eq('telegram_user_id', telegramUserId)
          .order('start_at', { ascending: false })
          .order('id', { ascending: false }),
        supabase
          .from('subscription_plans')
          .select(
            'code, name, duration_days, price_toman, description, is_trial, is_active, sort_order'
          )
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
        supabase
          .from('subscription_history')
          .select(
            'id, event_type, plan_code, subscription_type, start_at, expires_at, payment_reference, note, created_at'
          )
          .eq('telegram_user_id', telegramUserId)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(25),
      ]);

      const queryFailures = [
        ['users', userResult.error],
        ['subscriptions', subsResult.error],
        ['subscription_plans', plansResult.error],
        ['subscription_history', historyResult.error],
      ] as const;
      const failedQuery = queryFailures.find(([, error]) => error);
      if (failedQuery) {
        const [table, error] = failedQuery;
        throw new Error(
          `Failed to load subscription context (${table}): ${error?.code ?? 'UNKNOWN'} ${error?.message ?? 'unknown database error'}`
        );
      }
      if (!userResult.data) {
        throw new Error('Failed to load subscription context (users): no matching user row');
      }

      return {
        user: userResult.data as UserRow,
        subscriptions: (subsResult.data ?? []) as SubscriptionRow[],
        plans: (plansResult.data ?? []) as PlanRow[],
        history: (historyResult.data ?? []) as SubscriptionHistoryRow[],
      };
    },

    async getUserSubscriptions(telegramUserId) {
      const { data, error } = await supabase
        .from('subscriptions')
        .select(
          'id, telegram_user_id, plan_code, subscription_type, trial_lock, status, start_at, expires_at, payment_reference, payment_request_id, granted_by_admin_id'
        )
        .eq('telegram_user_id', telegramUserId)
        .order('start_at', { ascending: false })
        .order('id', { ascending: false });

      if (error) {
        throw new Error(`Failed to fetch user subscriptions: ${error.message}`);
      }
      return (data ?? []) as SubscriptionRow[];
    },

    async activateTrialAtomic({ telegramUserId, username, firstName }) {
      const { error } = await supabase.rpc('activate_trial_atomic', {
        p_telegram_user_id: telegramUserId,
        p_username: username,
        p_first_name: firstName,
      });
      if (error) {
        return { ok: false, pgError: { code: error.code, message: error.message } };
      }
      return { ok: true };
    },

    async adminActivateSubscriptionAtomic(input) {
      const { data, error } = await supabase.rpc('admin_activate_subscription_atomic', {
        p_admin_telegram_id: input.adminTelegramId,
        p_target_telegram_id: input.targetTelegramUserId,
        p_plan_code: input.planCode,
        p_duration_days: input.durationDays,
        p_mode: input.mode,
        p_payment_request_id: input.paymentRequestId,
        p_payment_reference: input.paymentReference,
        p_note: input.note,
      });

      if (error) {
        return { ok: false, pgError: { code: error.code, message: error.message } };
      }

      const row = Array.isArray(data) ? data[0] : data;
      if (!row || typeof row !== 'object') {
        throw new Error('Unexpected empty result from admin_activate_subscription_atomic');
      }
      const record = row as Record<string, unknown>;
      const result: AdminActivationRpcResult = {
        subscriptionId: Number(record.subscription_id),
        planCode: String(record.plan_code),
        subscriptionType: String(record.subscription_type),
        startAt: String(record.start_at),
        expiresAt: String(record.expires_at),
      };
      return { ok: true, data: result };
    },

    async insertAdminAuditLog(entry) {
      await supabase.from('admin_audit_logs').insert({
        admin_telegram_id: entry.adminTelegramId,
        command: entry.command,
        target_telegram_id: entry.targetTelegramId,
        arguments_json: entry.argumentsJson,
        result_status: entry.resultStatus,
        result_message: entry.resultMessage,
      });
    },
  };
}
