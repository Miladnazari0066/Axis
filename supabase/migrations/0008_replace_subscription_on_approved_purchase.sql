-- Paid purchases from the profile replace an active subscription only after admin approval.
-- The payment approval and replacement run in the same database transaction.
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
  IF p_mode NOT IN ('activate', 'extend', 'replace') THEN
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

  IF p_mode = 'replace' AND FOUND THEN
    -- Preserve the previous subscription and its history, but stop its remaining time
    -- only after the payment is approved in this same transaction.
    UPDATE public.subscriptions
    SET status = 'revoked',
        updated_at = v_now
    WHERE id = v_active_sub.id;

    INSERT INTO public.subscription_history (
      telegram_user_id, subscription_id, dedup_key, event_type, plan_code,
      subscription_type, start_at, expires_at, payment_reference,
      actor_telegram_id, note, created_at
    )
    VALUES (
      p_target_telegram_id,
      v_active_sub.id,
      'revoked:replaced:' || v_active_sub.id::TEXT || ':' || floor(extract(epoch FROM v_now) * 1000)::BIGINT::TEXT,
      'revoked',
      v_active_sub.plan_code,
      v_active_sub.subscription_type,
      v_active_sub.start_at,
      v_active_sub.expires_at,
      v_active_sub.payment_reference,
      p_admin_telegram_id,
      'اشتراک قبلی پس از تأیید پرداخت و جایگزینی با طرح جدید لغو شد',
      v_now
    )
    ON CONFLICT (dedup_key) DO NOTHING;

    v_start := v_now;
    v_expires := v_now + make_interval(days => v_days);
    v_event_type := CASE WHEN v_sub_type = 'trial' THEN 'trial_activated' ELSE 'activated' END;

    INSERT INTO public.subscriptions (
      telegram_user_id, plan_code, subscription_type, trial_lock, status,
      start_at, expires_at, payment_reference, payment_request_id,
      granted_by_admin_id, created_at, updated_at
    )
    VALUES (
      p_target_telegram_id, v_plan.code, v_sub_type, v_trial_lock, 'active',
      v_start, v_expires,
      COALESCE(p_payment_reference, v_payment.tracking_number),
      p_payment_request_id, p_admin_telegram_id, v_now, v_now
    )
    RETURNING id INTO v_sub_id;

    v_dedup := v_event_type || ':' || v_sub_id::TEXT;
  ELSIF p_mode = 'extend' AND FOUND THEN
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

