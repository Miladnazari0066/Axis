import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const schemaSql = fs.readFileSync(
  path.resolve(process.cwd(), 'supabase/migrations/0001_subscription_schema.sql'),
  'utf8'
);
const cronSql = fs.readFileSync(
  path.resolve(process.cwd(), 'supabase/migrations/0002_expire_cron.sql'),
  'utf8'
);
const rejectionSql = fs.readFileSync(
  path.resolve(process.cwd(), 'supabase/migrations/0003_payment_rejection_rpc.sql'),
  'utf8'
);
const paymentConsistencySql = fs.readFileSync(
  path.resolve(process.cwd(), 'supabase/migrations/0004_payment_subscription_consistency.sql'),
  'utf8'
);
const replacementSql = fs.readFileSync(
  path.resolve(process.cwd(), 'supabase/migrations/0008_replace_subscription_on_approved_purchase.sql'),
  'utf8'
);
const serviceRolePrivilegesSql = fs.readFileSync(
  path.resolve(process.cwd(), 'supabase/migrations/0010_service_role_table_privileges.sql'),
  'utf8'
);

describe('Supabase SQL migration static integrity checks', () => {
  it('creates all 8 tables in strict Foreign Key dependency order', () => {
    const orderedTables = [
      'public.users',
      'public.subscription_plans',
      'public.payment_requests',
      'public.subscriptions',
      'public.subscription_history',
      'public.admin_audit_logs',
      'public.rate_limit_buckets',
      'public.admin_request_replays',
    ];

    const positions = orderedTables.map((table) => {
      const idx = schemaSql.indexOf(`CREATE TABLE IF NOT EXISTS ${table}`);
      assert.ok(idx >= 0, `Missing CREATE TABLE for ${table}`);
      return idx;
    });

    for (let i = 1; i < positions.length; i += 1) {
      assert.ok(
        positions[i] > positions[i - 1],
        `Table ${orderedTables[i]} must be created after ${orderedTables[i - 1]}`
      );
    }
  });

  it('enables Default-Deny RLS and revokes PUBLIC/anon/authenticated privileges on all 8 tables', () => {
    const tables = [
      'public.users',
      'public.subscription_plans',
      'public.payment_requests',
      'public.subscriptions',
      'public.subscription_history',
      'public.admin_audit_logs',
      'public.rate_limit_buckets',
      'public.admin_request_replays',
    ];

    for (const table of tables) {
      assert.ok(
        schemaSql.includes(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`),
        `Missing ENABLE ROW LEVEL SECURITY on ${table}`
      );
      assert.ok(
        schemaSql.includes(`REVOKE ALL ON TABLE ${table} FROM PUBLIC, anon, authenticated;`),
        `Missing REVOKE ALL on ${table}`
      );
    }
  });

  it('keeps sub_30d and sub_90d seed prices NULL with no fabricated prices', () => {
    assert.match(schemaSql, /'trial_7d',\s*'آزمایشی ۷ روزه',\s*7,\s*0,/);
    assert.match(schemaSql, /'sub_30d',\s*'اشتراک ۳۰ روزه',\s*30,\s*NULL,/);
    assert.match(schemaSql, /'sub_90d',\s*'اشتراک ۹۰ روزه',\s*90,\s*NULL,/);
  });

  it('defines partial unique indexes and restricts SECURITY DEFINER RPC execution to service_role only', () => {
    assert.ok(schemaSql.includes('uidx_subscriptions_trial_user'));
    assert.ok(schemaSql.includes('WHERE trial_lock = 1'));
    assert.ok(schemaSql.includes('uidx_subscriptions_payment_request'));
    assert.ok(schemaSql.includes('uidx_payment_one_pending_per_user'));

    const rpcs = [
      'public.consume_rate_limit(TEXT, INTEGER, INTEGER)',
      'public.claim_admin_request_replay(TEXT, INTEGER)',
      'public.expire_overdue_subscriptions(BIGINT)',
      'public.activate_trial_atomic(BIGINT, TEXT, TEXT)',
      'public.admin_activate_subscription_atomic(BIGINT, BIGINT, TEXT, INTEGER, TEXT, BIGINT, TEXT, TEXT)',
    ];
    for (const rpc of rpcs) {
      assert.ok(
        schemaSql.includes(`REVOKE ALL ON FUNCTION ${rpc} FROM PUBLIC, anon, authenticated;`),
        `Missing REVOKE on ${rpc}`
      );
      assert.ok(
        schemaSql.includes(`GRANT EXECUTE ON FUNCTION ${rpc} TO service_role;`),
        `Missing service_role GRANT on ${rpc}`
      );
    }
  });

  it('keeps pg_cron migration idempotent and free of hardcoded secrets or URLs', () => {
    assert.ok(cronSql.includes("extname = 'pg_cron'"));
    assert.ok(cronSql.includes('public.expire_overdue_subscriptions(NULL)'));
    assert.equal(/https?:\/\//i.test(cronSql), false);
    assert.equal(/Bearer\s+/i.test(cronSql), false);
  });
});


describe('Atomic payment rejection SQL migration checks', () => {
  it('locks the pending payment row, rejects only pending requests, and writes the audit log atomically', () => {
    assert.match(rejectionSql, /SELECT \* INTO v_payment[\s\S]*?FROM public\.payment_requests[\s\S]*?FOR UPDATE;/);
    assert.match(rejectionSql, /IF v_payment\.status <> 'pending' THEN/);
    assert.match(rejectionSql, /SET status = 'rejected'[\s\S]*?reviewed_by_admin_id = p_admin_telegram_id[\s\S]*?reviewed_at = v_now/);
    assert.match(rejectionSql, /INSERT INTO public\.admin_audit_logs[\s\S]*?'admin_reject_payment_request'[\s\S]*?'success'/);
    assert.match(rejectionSql, /RETURN QUERY SELECT p_payment_request_id, v_payment\.telegram_user_id, 'rejected'::TEXT, v_now;/);
  });

  it('revokes browser/public execution and grants the RPC only to service_role', () => {
    assert.ok(rejectionSql.includes('REVOKE ALL ON FUNCTION public.reject_payment_request_atomic(BIGINT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;'));
    assert.ok(rejectionSql.includes('GRANT EXECUTE ON FUNCTION public.reject_payment_request_atomic(BIGINT, BIGINT, TEXT) TO service_role;'));
  });
});


describe('Payment-to-subscription consistency migration checks', () => {
  it('locks the referenced payment and enforces approved status, matching user, plan, and admin', () => {
    assert.match(paymentConsistencySql, /FROM public\.payment_requests[\s\S]*?WHERE id = NEW\.payment_request_id[\s\S]*?FOR UPDATE;/);
    assert.match(paymentConsistencySql, /v_payment\.status <> 'approved'/);
    assert.match(paymentConsistencySql, /v_payment\.telegram_user_id <> NEW\.telegram_user_id/);
    assert.match(paymentConsistencySql, /v_payment\.plan_code <> NEW\.plan_code/);
    assert.match(paymentConsistencySql, /v_payment\.reviewed_by_admin_id IS DISTINCT FROM NEW\.granted_by_admin_id/);
    assert.match(paymentConsistencySql, /NEW\.expires_at <> NEW\.start_at \+ make_interval\(days => v_plan_duration\)/);
    assert.match(paymentConsistencySql, /CREATE TRIGGER trg_enforce_payment_subscription_match/);
    assert.match(paymentConsistencySql, /BEFORE INSERT OR UPDATE OF payment_request_id/);
    assert.match(paymentConsistencySql, /REVOKE ALL ON FUNCTION public\.enforce_payment_subscription_match\(\) FROM PUBLIC, anon, authenticated;/);
  });
});


describe('Approved purchase replacement migration checks', () => {
  it('replaces an active subscription only after payment approval in the same transaction', () => {
    assert.match(replacementSql, /IF p_payment_request_id IS NOT NULL THEN[\s\S]*?SET status = 'approved'[\s\S]*?reviewed_at = v_now/);
    assert.match(replacementSql, /IF p_mode = 'replace' AND FOUND THEN[\s\S]*?SET status = 'revoked'[\s\S]*?v_start := v_now/);
    assert.match(replacementSql, /'revoked',[\s\S]*?'اشتراک قبلی پس از تأیید پرداخت/);
  });
});


  it('extends the furthest active or queued paid subscription without resetting its start time', () => {
    assert.match(replacementSql, /ELSIF p_mode = 'extend' AND FOUND THEN[\s\S]*?v_start := v_active_sub\.start_at;[\s\S]*?v_expires := v_active_sub\.expires_at \+ make_interval\(days => v_days\)/);
    assert.match(replacementSql, /UPDATE public\.subscriptions[\s\S]*?SET expires_at = v_expires,[\s\S]*?WHERE id = v_sub_id;/);
  });

  it('queues a new paid activation after the furthest unexpired subscription, but starts trials immediately', () => {
    assert.match(replacementSql, /WHERE telegram_user_id = p_target_telegram_id[\s\S]*?AND status = 'active'[\s\S]*?AND expires_at > v_now[\s\S]*?ORDER BY expires_at DESC, id DESC[\s\S]*?LIMIT 1[\s\S]*?FOR UPDATE;/);
    assert.match(replacementSql, /v_start := CASE[\s\S]*?WHEN FOUND AND v_active_sub\.expires_at > v_now AND v_sub_type = 'paid' THEN v_active_sub\.expires_at[\s\S]*?ELSE v_now[\s\S]*?END;/);
    assert.match(replacementSql, /v_expires := v_start \+ make_interval\(days => v_days\)/);
  });

  it('keeps replacement distinct from extension and records the replaced subscription', () => {
    assert.match(replacementSql, /IF p_mode = 'replace' AND FOUND THEN[\s\S]*?SET status = 'revoked'[\s\S]*?INSERT INTO public\.subscription_history[\s\S]*?'revoked'/);
    assert.match(replacementSql, /ELSIF p_mode = 'extend' AND FOUND THEN/);
  });

describe('Service role privilege migration checks', () => {
  it('grants CRUD and sequence usage only to service_role while preserving browser default-deny', () => {
    for (const table of [
      'public.users',
      'public.subscription_plans',
      'public.payment_requests',
      'public.subscriptions',
      'public.subscription_history',
      'public.admin_audit_logs',
      'public.rate_limit_buckets',
      'public.admin_request_replays',
    ]) {
      assert.ok(serviceRolePrivilegesSql.includes(table));
    }
    assert.match(serviceRolePrivilegesSql, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE[\\s\\S]*?TO service_role;/);
    assert.match(serviceRolePrivilegesSql, /REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;/);
    assert.match(serviceRolePrivilegesSql, /GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;/);
    assert.match(serviceRolePrivilegesSql, /FROM PUBLIC, anon, authenticated;/);
  });
});

describe('Private payment receipt storage migration checks', () => {
  const receiptStorageSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/0005_private_payment_receipts.sql'),
    'utf8'
  );
  it('creates a private bucket with a 5MB limit and a strict MIME allowlist', () => {
    assert.match(receiptStorageSql, /'payment-receipts'[\s\S]*?FALSE[\s\S]*?5242880/);
    assert.match(receiptStorageSql, /image\/jpeg/);
    assert.match(receiptStorageSql, /image\/png/);
    assert.match(receiptStorageSql, /application\/pdf/);
    assert.match(receiptStorageSql, /Intentionally create no anon\/authenticated object policies/);
  });
});


describe('Affordable subscription plans migration checks', () => {
  const pricingSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/0006_affordable_subscription_plans.sql'),
    'utf8'
  );

  it('offers one 7-day trial, a 90-day plan for 99,000 toman, and a 180-day plan for 149,000 toman', () => {
    assert.match(pricingSql, /name = 'اشتراک سه‌ماهه'[\s\S]*?duration_days = 90[\s\S]*?price_toman = 99000/);
    assert.match(pricingSql, /SET[\s\S]*?is_active = FALSE[\s\S]*?WHERE code = 'sub_30d'/);
    assert.match(pricingSql, /'sub_180d',[\s\S]*?'اشتراک شش‌ماهه',[\s\S]*?180,[\s\S]*?149000/);
    assert.match(pricingSql, /ON CONFLICT \(code\) DO UPDATE/);
  });
});
