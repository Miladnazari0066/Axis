-- Fix PL/pgSQL output-column ambiguity in activate_trial_atomic.
-- The RETURNS TABLE output variable "expires_at" collided with the
-- subscriptions.expires_at column in the active-subscription guard.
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

  PERFORM 1
  FROM public.users AS u
  WHERE u.telegram_user_id = p_telegram_user_id
  FOR UPDATE;

  SELECT p.*
  INTO v_plan
  FROM public.subscription_plans AS p
  WHERE p.code = 'trial_7d'
    AND p.is_trial = TRUE
    AND p.is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'TRIAL_PLAN_UNAVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  PERFORM public.expire_overdue_subscriptions(p_telegram_user_id);

  IF EXISTS (
    SELECT 1
    FROM public.subscriptions AS s
    WHERE s.telegram_user_id = p_telegram_user_id
      AND (s.trial_lock = 1 OR s.subscription_type = 'trial')
  ) THEN
    RAISE EXCEPTION 'TRIAL_ALREADY_USED' USING ERRCODE = '23505';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.subscriptions AS s
    WHERE s.telegram_user_id = p_telegram_user_id
      AND s.status = 'active'
      AND s.expires_at > v_now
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

  UPDATE public.users AS u
  SET trial_used = TRUE,
      trial_used_at = COALESCE(u.trial_used_at, v_now),
      updated_at = v_now
  WHERE u.telegram_user_id = p_telegram_user_id;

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
