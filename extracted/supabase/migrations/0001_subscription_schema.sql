-- AXIS Subscription Backend — PostgreSQL Schema, RLS, and Transactional RPCs
-- Table creation order strictly respects Foreign Key dependencies:
-- 1. users
-- 2. subscription_plans
-- 3. payment_requests (references users, subscription_plans)
-- 4. subscriptions (references users, subscription_plans, payment_requests)
-- 5. subscription_history (references users, subscriptions, subscription_plans)
-- 6. admin_audit_logs (independent audit trail; no FK to users so unauthorized/unknown targets are still logged)
-- 7. rate_limit_buckets (stateless Edge Function rate limiting store)

-- ============================================================================
-- 1. users
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.users (
  telegram_user_id BIGINT PRIMARY KEY CHECK (telegram_user_id > 0),
  username TEXT,
  first_name TEXT,
  trial_used BOOLEAN NOT NULL DEFAULT FALSE,
  trial_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 2. subscription_plans
-- Paid plan prices (sub_30d, sub_90d) are intentionally NULL until explicitly configured.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  price_toman INTEGER CHECK (price_toman IS NULL OR price_toman >= 0),
  description TEXT NOT NULL,
  is_trial BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_trial_plan_price CHECK (
    (is_trial = TRUE AND price_toman = 0) OR (is_trial = FALSE)
  )
);

-- ============================================================================
-- 3. payment_requests (created before subscriptions so subscriptions.payment_request_id FK is valid)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.payment_requests (
  id BIGSERIAL PRIMARY KEY,
  telegram_user_id BIGINT NOT NULL REFERENCES public.users(telegram_user_id) ON DELETE RESTRICT,
  plan_code TEXT NOT NULL REFERENCES public.subscription_plans(code) ON DELETE RESTRICT,
  amount_toman INTEGER NOT NULL CHECK (amount_toman > 0),
  tracking_number TEXT NOT NULL UNIQUE,
  receipt_file_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by_admin_id BIGINT CHECK (reviewed_by_admin_id IS NULL OR reviewed_by_admin_id > 0),
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_payment_requests_user_status
  ON public.payment_requests (telegram_user_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_payment_one_pending_per_user
  ON public.payment_requests (telegram_user_id)
  WHERE status = 'pending';

-- ============================================================================
-- 4. subscriptions
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id BIGSERIAL PRIMARY KEY,
  telegram_user_id BIGINT NOT NULL REFERENCES public.users(telegram_user_id) ON DELETE RESTRICT,
  plan_code TEXT NOT NULL REFERENCES public.subscription_plans(code) ON DELETE RESTRICT,
  subscription_type TEXT NOT NULL CHECK (subscription_type IN ('trial', 'paid')),
  trial_lock SMALLINT NOT NULL DEFAULT 0 CHECK (trial_lock IN (0, 1)),
  status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'revoked')),
  start_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > start_at),
  payment_reference TEXT,
  payment_request_id BIGINT REFERENCES public.payment_requests(id) ON DELETE RESTRICT,
  granted_by_admin_id BIGINT CHECK (granted_by_admin_id IS NULL OR granted_by_admin_id > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_subscriptions_trial_lock_consistency CHECK (
    (subscription_type = 'trial' AND trial_lock = 1) OR
    (subscription_type = 'paid' AND trial_lock = 0)
  )
);

-- Guarantees at the PostgreSQL engine layer that one Telegram user can obtain
-- at most ONE trial subscription ever, including expired and revoked trials.
CREATE UNIQUE INDEX IF NOT EXISTS uidx_subscriptions_trial_user
  ON public.subscriptions (telegram_user_id)
  WHERE trial_lock = 1;

-- Prevents duplicate activation from the same approved manual payment request.
CREATE UNIQUE INDEX IF NOT EXISTS uidx_subscriptions_payment_request
  ON public.subscriptions (payment_request_id)
  WHERE payment_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_status
  ON public.subscriptions (telegram_user_id, status);

CREATE INDEX IF NOT EXISTS idx_subscriptions_expiry
  ON public.subscriptions (status, expires_at);

-- ============================================================================
-- 5. subscription_history
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_history (
  id BIGSERIAL PRIMARY KEY,
  telegram_user_id BIGINT NOT NULL REFERENCES public.users(telegram_user_id) ON DELETE RESTRICT,
  subscription_id BIGINT REFERENCES public.subscriptions(id) ON DELETE RESTRICT,
  dedup_key TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL CHECK (event_type IN ('trial_activated', 'activated', 'extended', 'expired', 'revoked')),
  plan_code TEXT NOT NULL REFERENCES public.subscription_plans(code) ON DELETE RESTRICT,
  subscription_type TEXT NOT NULL CHECK (subscription_type IN ('trial', 'paid')),
  start_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  payment_reference TEXT,
  actor_telegram_id BIGINT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscription_history_user_created
  ON public.subscription_history (telegram_user_id, created_at DESC, id DESC);

-- ============================================================================
-- 6. admin_audit_logs
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  admin_telegram_id BIGINT NOT NULL,
  command TEXT NOT NULL,
  target_telegram_id BIGINT,
  arguments_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_status TEXT NOT NULL,
  result_message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_admin_created
  ON public.admin_audit_logs (admin_telegram_id, created_at DESC);

-- ============================================================================
-- 7. rate_limit_buckets (PostgreSQL-backed fixed-window rate limiter)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
  bucket_key TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_updated
  ON public.rate_limit_buckets (updated_at);

-- ============================================================================
-- 8. admin_request_replays (atomic single-use replay protection for sensitive admin requests)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.admin_request_replays (
  replay_key TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_request_replays_expires
  ON public.admin_request_replays (expires_at);

-- ============================================================================
-- Initial Subscription Plans Seed
-- 30-day and 90-day prices are intentionally NULL (unconfigured) — no fabricated prices.
-- ============================================================================
INSERT INTO public.subscription_plans (
  code, name, duration_days, price_toman, description, is_trial, is_active, sort_order
)
VALUES
  (
    'trial_7d',
    'آزمایشی ۷ روزه',
    7,
    0,
    'دسترسی کامل به تمامی امکانات اکسیس به مدت ۷ روز (یک‌بار برای هر کاربر)',
    TRUE,
    TRUE,
    1
  ),
  (
    'sub_30d',
    'اشتراک ۳۰ روزه',
    30,
    NULL,
    'دسترسی کامل به ثبت، ویرایش و امکانات ویژه اکسیس به مدت ۳۰ روز',
    FALSE,
    TRUE,
    2
  ),
  (
    'sub_90d',
    'اشتراک ۹۰ روزه',
    90,
    NULL,
    'دسترسی کامل سه‌ماهه اکسیس',
    FALSE,
    TRUE,
    3
  )
ON CONFLICT (code) DO NOTHING;

-- ============================================================================
-- Row Level Security (Default-Deny for browser anon / authenticated roles)
-- All authenticated user reads/writes execute strictly through Edge Functions using service_role
-- after server-side cryptographic verification of Telegram initData.
-- ============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_request_replays ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.users FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_plans FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.payment_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscriptions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_history FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.admin_audit_logs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.rate_limit_buckets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.admin_request_replays FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- Transactional RPC Functions (executable ONLY by service_role)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_bucket_key TEXT,
  p_limit INTEGER,
  p_window_seconds INTEGER
)
RETURNS TABLE (
  allowed BOOLEAN,
  remaining INTEGER,
  retry_after_seconds INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_window INTERVAL := make_interval(secs => p_window_seconds);
  v_row public.rate_limit_buckets%ROWTYPE;
  v_retry INTEGER;
BEGIN
  IF p_bucket_key IS NULL OR length(trim(p_bucket_key)) = 0 OR p_limit <= 0 OR p_window_seconds <= 0 THEN
    RAISE EXCEPTION 'INVALID_RATE_LIMIT_ARGS';
  END IF;

  INSERT INTO public.rate_limit_buckets (bucket_key, window_start, request_count, updated_at)
  VALUES (p_bucket_key, v_now, 0, v_now)
  ON CONFLICT (bucket_key) DO NOTHING;

  SELECT *
  INTO v_row
  FROM public.rate_limit_buckets
  WHERE bucket_key = p_bucket_key
  FOR UPDATE;

  IF v_row.window_start + v_window <= v_now THEN
    UPDATE public.rate_limit_buckets
    SET window_start = v_now,
        request_count = 1,
        updated_at = v_now
    WHERE bucket_key = p_bucket_key;

    RETURN QUERY SELECT TRUE, GREATEST(p_limit - 1, 0), 0;
    RETURN;
  END IF;

  IF v_row.request_count >= p_limit THEN
    v_retry := GREATEST(1, CEIL(EXTRACT(EPOCH FROM ((v_row.window_start + v_window) - v_now)))::INTEGER);
    RETURN QUERY SELECT FALSE, 0, v_retry;
    RETURN;
  END IF;

  UPDATE public.rate_limit_buckets
  SET request_count = v_row.request_count + 1,
      updated_at = v_now
  WHERE bucket_key = p_bucket_key;

  RETURN QUERY SELECT TRUE, GREATEST(p_limit - (v_row.request_count + 1), 0), 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.expire_overdue_subscriptions(
  p_telegram_user_id BIGINT DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_count INTEGER := 0;
BEGIN
  WITH expired_rows AS (
    UPDATE public.subscriptions
    SET status = 'expired',
        updated_at = v_now
    WHERE status = 'active'
      AND expires_at <= v_now
      AND (p_telegram_user_id IS NULL OR telegram_user_id = p_telegram_user_id)
    RETURNING
      id,
      telegram_user_id,
      plan_code,
      subscription_type,
      start_at,
      expires_at,
      payment_reference
  ),
  inserted_history AS (
    INSERT INTO public.subscription_history (
      telegram_user_id,
      subscription_id,
      dedup_key,
      event_type,
      plan_code,
      subscription_type,
      start_at,
      expires_at,
      payment_reference,
      actor_telegram_id,
      note,
      created_at
    )
    SELECT
      er.telegram_user_id,
      er.id,
      'expired:' || er.id::TEXT,
      'expired',
      er.plan_code,
      er.subscription_type,
      er.start_at,
      er.expires_at,
      er.payment_reference,
      NULL,
      'انقضای خودکار اشتراک پس از پایان مهلت',
      v_now
    FROM expired_rows er
    ON CONFLICT (dedup_key) DO NOTHING
  )
  SELECT COUNT(*) INTO v_count FROM expired_rows;

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.activate_trial_atomic(
  p_telegram_user_id BIGINT,
  p_username TEXT DEFAULT NULL,
  p_first_name TEXT DEFAULT NULL
)
RETURNS TABLE (
  subscription_id BIGINT,
  plan_code TEXT,
  start_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_plan public.subscription_plans%ROWTYPE;
  v_expires TIMESTAMPTZ;
  v_sub_id BIGINT;
BEGIN
  IF p_telegram_user_id IS NULL OR p_telegram_user_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_TELEGRAM_USER_ID' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.users (
    telegram_user_id, username, first_name, trial_used, trial_used_at, created_at, updated_at
  )
  VALUES (
    p_telegram_user_id, p_username, p_first_name, FALSE, NULL, v_now, v_now
  )
  ON CONFLICT (telegram_user_id) DO UPDATE
  SET username = EXCLUDED.username,
      first_name = EXCLUDED.first_name,
      updated_at = v_now;

  -- Serialize per-user trial attempts inside the transaction
  PERFORM 1 FROM public.users WHERE telegram_user_id = p_telegram_user_id FOR UPDATE;

  SELECT *
  INTO v_plan
  FROM public.subscription_plans
  WHERE code = 'trial_7d' AND is_trial = TRUE AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'TRIAL_PLAN_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  PERFORM public.expire_overdue_subscriptions(p_telegram_user_id);

  IF EXISTS (
    SELECT 1
    FROM public.subscriptions
    WHERE telegram_user_id = p_telegram_user_id
      AND (trial_lock = 1 OR subscription_type = 'trial')
  ) THEN
    RAISE EXCEPTION 'TRIAL_ALREADY_USED' USING ERRCODE = '23505';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.subscriptions
    WHERE telegram_user_id = p_telegram_user_id
      AND status = 'active'
      AND expires_at > v_now
  ) THEN
    RAISE EXCEPTION 'ACTIVE_SUBSCRIPTION_EXISTS' USING ERRCODE = 'P0001';
  END IF;

  v_expires := v_now + make_interval(days => v_plan.duration_days);

  INSERT INTO public.subscriptions (
    telegram_user_id,
    plan_code,
    subscription_type,
    trial_lock,
    status,
    start_at,
    expires_at,
    payment_reference,
    payment_request_id,
    granted_by_admin_id,
    created_at,
    updated_at
  )
  VALUES (
    p_telegram_user_id,
    v_plan.code,
    'trial',
    1,
    'active',
    v_now,
    v_expires,
    NULL,
    NULL,
    NULL,
    v_now,
    v_now
  )
  RETURNING id INTO v_sub_id;

  UPDATE public.users
  SET trial_used = TRUE,
      trial_used_at = COALESCE(trial_used_at, v_now),
      updated_at = v_now
  WHERE telegram_user_id = p_telegram_user_id;

  INSERT INTO public.subscription_history (
    telegram_user_id,
    subscription_id,
    dedup_key,
    event_type,
    plan_code,
    subscription_type,
    start_at,
    expires_at,
    payment_reference,
    actor_telegram_id,
    note,
    created_at
  )
  VALUES (
    p_telegram_user_id,
    v_sub_id,
    'trial_activated:' || v_sub_id::TEXT,
    'trial_activated',
    v_plan.code,
    'trial',
    v_now,
    v_expires,
    NULL,
    p_telegram_user_id,
    'فعال‌سازی دوره آزمایشی ۷ روزه',
    v_now
  )
  ON CONFLICT (dedup_key) DO NOTHING;

  RETURN QUERY SELECT v_sub_id, v_plan.code, v_now, v_expires;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_activate_subscription_atomic(
  p_admin_telegram_id BIGINT,
  p_target_telegram_id BIGINT,
  p_plan_code TEXT,
  p_duration_days INTEGER DEFAULT NULL,
  p_mode TEXT DEFAULT 'activate',
  p_payment_request_id BIGINT DEFAULT NULL,
  p_payment_reference TEXT DEFAULT NULL,
  p_note TEXT DEFAULT NULL
)
RETURNS TABLE (
  subscription_id BIGINT,
  plan_code TEXT,
  subscription_type TEXT,
  start_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_plan public.subscription_plans%ROWTYPE;
  v_days INTEGER;
  v_sub_type TEXT;
  v_trial_lock SMALLINT;
  v_active_sub public.subscriptions%ROWTYPE;
  v_payment public.payment_requests%ROWTYPE;
  v_start TIMESTAMPTZ;
  v_expires TIMESTAMPTZ;
  v_sub_id BIGINT;
  v_event_type TEXT;
  v_dedup TEXT;
BEGIN
  IF p_admin_telegram_id IS NULL OR p_admin_telegram_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_ADMIN_ID' USING ERRCODE = 'P0001';
  END IF;
  IF p_target_telegram_id IS NULL OR p_target_telegram_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_TARGET_USER_ID' USING ERRCODE = 'P0001';
  END IF;
  IF p_mode NOT IN ('activate', 'extend') THEN
    RAISE EXCEPTION 'INVALID_ACTIVATION_MODE' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_plan
  FROM public.subscription_plans
  WHERE code = p_plan_code AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PLAN_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  v_days := COALESCE(p_duration_days, v_plan.duration_days);
  IF v_days IS NULL OR v_days <= 0 OR v_days > 3650 THEN
    RAISE EXCEPTION 'INVALID_DURATION_DAYS' USING ERRCODE = 'P0001';
  END IF;

  v_sub_type := CASE WHEN v_plan.is_trial THEN 'trial' ELSE 'paid' END;
  v_trial_lock := CASE WHEN v_plan.is_trial THEN 1 ELSE 0 END;

  INSERT INTO public.users (telegram_user_id, created_at, updated_at)
  VALUES (p_target_telegram_id, v_now, v_now)
  ON CONFLICT (telegram_user_id) DO UPDATE
  SET updated_at = v_now;

  PERFORM 1 FROM public.users WHERE telegram_user_id = p_target_telegram_id FOR UPDATE;
  PERFORM public.expire_overdue_subscriptions(p_target_telegram_id);

  IF p_payment_request_id IS NOT NULL THEN
    SELECT *
    INTO v_payment
    FROM public.payment_requests
    WHERE id = p_payment_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'PAYMENT_REQUEST_NOT_FOUND' USING ERRCODE = 'P0001';
    END IF;
    IF v_payment.telegram_user_id <> p_target_telegram_id THEN
      RAISE EXCEPTION 'PAYMENT_USER_MISMATCH' USING ERRCODE = 'P0001';
    END IF;
    IF v_payment.status <> 'pending' THEN
      RAISE EXCEPTION 'PAYMENT_ALREADY_PROCESSED' USING ERRCODE = '23505';
    END IF;

    UPDATE public.payment_requests
    SET status = 'approved',
        reviewed_by_admin_id = p_admin_telegram_id,
        review_note = COALESCE(p_note, 'تایید دستی توسط ادمین'),
        reviewed_at = v_now
    WHERE id = p_payment_request_id;
  END IF;

  SELECT *
  INTO v_active_sub
  FROM public.subscriptions
  WHERE telegram_user_id = p_target_telegram_id
    AND status = 'active'
    AND expires_at > v_now
  ORDER BY expires_at DESC, id DESC
  LIMIT 1
  FOR UPDATE;

  IF p_mode = 'extend' AND FOUND THEN
    v_sub_id := v_active_sub.id;
    v_start := v_active_sub.start_at;
    v_expires := v_active_sub.expires_at + make_interval(days => v_days);
    v_event_type := 'extended';
    v_dedup := 'extended:' || v_sub_id::TEXT || ':' || floor(extract(epoch FROM v_now) * 1000)::BIGINT::TEXT;

    UPDATE public.subscriptions
    SET expires_at = v_expires,
        payment_reference = COALESCE(p_payment_reference, payment_reference),
        granted_by_admin_id = p_admin_telegram_id,
        updated_at = v_now
    WHERE id = v_sub_id;
  ELSE
    v_start := CASE
      WHEN FOUND AND v_active_sub.expires_at > v_now AND v_sub_type = 'paid' THEN v_active_sub.expires_at
      ELSE v_now
    END;
    v_expires := v_start + make_interval(days => v_days);
    v_event_type := CASE WHEN v_sub_type = 'trial' THEN 'trial_activated' ELSE 'activated' END;

    INSERT INTO public.subscriptions (
      telegram_user_id,
      plan_code,
      subscription_type,
      trial_lock,
      status,
      start_at,
      expires_at,
      payment_reference,
      payment_request_id,
      granted_by_admin_id,
      created_at,
      updated_at
    )
    VALUES (
      p_target_telegram_id,
      v_plan.code,
      v_sub_type,
      v_trial_lock,
      'active',
      v_start,
      v_expires,
      COALESCE(p_payment_reference, v_payment.tracking_number),
      p_payment_request_id,
      p_admin_telegram_id,
      v_now,
      v_now
    )
    RETURNING id INTO v_sub_id;

    v_dedup := v_event_type || ':' || v_sub_id::TEXT;
  END IF;

  IF v_sub_type = 'trial' THEN
    UPDATE public.users
    SET trial_used = TRUE,
        trial_used_at = COALESCE(trial_used_at, v_now),
        updated_at = v_now
    WHERE telegram_user_id = p_target_telegram_id;
  END IF;

  INSERT INTO public.subscription_history (
    telegram_user_id,
    subscription_id,
    dedup_key,
    event_type,
    plan_code,
    subscription_type,
    start_at,
    expires_at,
    payment_reference,
    actor_telegram_id,
    note,
    created_at
  )
  VALUES (
    p_target_telegram_id,
    v_sub_id,
    v_dedup,
    v_event_type,
    v_plan.code,
    v_sub_type,
    v_start,
    v_expires,
    COALESCE(p_payment_reference, v_payment.tracking_number),
    p_admin_telegram_id,
    COALESCE(p_note, 'فعال‌سازی اشتراک توسط ادمین'),
    v_now
  )
  ON CONFLICT (dedup_key) DO NOTHING;

  INSERT INTO public.admin_audit_logs (
    admin_telegram_id,
    command,
    target_telegram_id,
    arguments_json,
    result_status,
    result_message,
    created_at
  )
  VALUES (
    p_admin_telegram_id,
    CASE WHEN p_mode = 'extend' THEN 'admin_extend_subscription' ELSE 'admin_activate_subscription' END,
    p_target_telegram_id,
    jsonb_build_object(
      'plan_code', v_plan.code,
      'duration_days', v_days,
      'mode', p_mode,
      'payment_request_id', p_payment_request_id,
      'payment_reference', COALESCE(p_payment_reference, v_payment.tracking_number)
    ),
    'success',
    'Subscription updated successfully',
    v_now
  );

  RETURN QUERY SELECT v_sub_id, v_plan.code, v_sub_type, v_start, v_expires;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_admin_request_replay(
  p_replay_key TEXT,
  p_ttl_seconds INTEGER DEFAULT 360
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_ttl INTEGER := GREATEST(60, LEAST(COALESCE(p_ttl_seconds, 360), 3600));
  v_inserted INTEGER := 0;
BEGIN
  IF p_replay_key IS NULL OR length(trim(p_replay_key)) = 0 THEN
    RAISE EXCEPTION 'INVALID_REPLAY_KEY' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM public.admin_request_replays
  WHERE expires_at <= v_now;

  INSERT INTO public.admin_request_replays (replay_key, expires_at, created_at)
  VALUES (p_replay_key, v_now + make_interval(secs => v_ttl), v_now)
  ON CONFLICT (replay_key) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_admin_request_replay(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.expire_overdue_subscriptions(BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.activate_trial_atomic(BIGINT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_activate_subscription_atomic(BIGINT, BIGINT, TEXT, INTEGER, TEXT, BIGINT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_admin_request_replay(TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.expire_overdue_subscriptions(BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.activate_trial_atomic(BIGINT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_activate_subscription_atomic(BIGINT, BIGINT, TEXT, INTEGER, TEXT, BIGINT, TEXT, TEXT) TO service_role;
