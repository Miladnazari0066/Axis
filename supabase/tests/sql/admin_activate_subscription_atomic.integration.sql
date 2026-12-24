-- Isolated PostgreSQL integration tests for admin_activate_subscription_atomic.
-- This script runs only against the disposable PostgreSQL service in GitHub Actions.
\set ON_ERROR_STOP on

DO $$
DECLARE
  v_user_extend BIGINT := 990000001;
  v_user_queue BIGINT := 990000002;
  v_user_replace BIGINT := 990000003;
  v_admin BIGINT := 1908059633;
  v_old_id BIGINT;
  v_new_id BIGINT;
  v_payment_id BIGINT;
  v_old_start TIMESTAMPTZ;
  v_old_expiry TIMESTAMPTZ;
  v_result RECORD;
  v_payment_status TEXT;
  v_old_status TEXT;
BEGIN
  -- EXTEND: preserve the original start and extend the furthest current expiry.
  INSERT INTO public.users (telegram_user_id) VALUES (v_user_extend);
  INSERT INTO public.subscriptions (
    telegram_user_id, plan_code, subscription_type, trial_lock, status,
    start_at, expires_at
  ) VALUES (
    v_user_extend, 'sub_90d', 'paid', 0, 'active',
    NOW() - INTERVAL '2 days', NOW() + INTERVAL '10 days'
  ) RETURNING id, start_at, expires_at INTO v_old_id, v_old_start, v_old_expiry;

  SELECT * INTO v_result
  FROM public.admin_activate_subscription_atomic(
    v_admin, v_user_extend, 'sub_90d', 30, 'extend', NULL, 'it-extend', 'integration test'
  );

  IF v_result.subscription_id <> v_old_id
     OR v_result.start_at <> v_old_start
     OR v_result.expires_at <> v_old_expiry + INTERVAL '30 days' THEN
    RAISE EXCEPTION 'INTEGRATION_FAIL: extend did not preserve start / add 30 days';
  END IF;

  -- QUEUE: a paid activation must start exactly at the existing subscription expiry.
  INSERT INTO public.users (telegram_user_id) VALUES (v_user_queue);
  INSERT INTO public.subscriptions (
    telegram_user_id, plan_code, subscription_type, trial_lock, status,
    start_at, expires_at
  ) VALUES (
    v_user_queue, 'sub_90d', 'paid', 0, 'active',
    NOW() - INTERVAL '1 day', NOW() + INTERVAL '12 days'
  ) RETURNING id, expires_at INTO v_old_id, v_old_expiry;

  SELECT * INTO v_result
  FROM public.admin_activate_subscription_atomic(
    v_admin, v_user_queue, 'sub_180d', NULL, 'activate', NULL, 'it-queue', 'integration test'
  );

  IF v_result.start_at <> v_old_expiry
     OR v_result.expires_at <> v_old_expiry + INTERVAL '180 days' THEN
    RAISE EXCEPTION 'INTEGRATION_FAIL: paid activation was not queued after current expiry';
  END IF;

  -- REPLACE: payment approval, old-subscription revocation and new subscription
  -- creation must succeed together and satisfy the payment consistency trigger.
  INSERT INTO public.users (telegram_user_id) VALUES (v_user_replace);
  INSERT INTO public.subscriptions (
    telegram_user_id, plan_code, subscription_type, trial_lock, status,
    start_at, expires_at
  ) VALUES (
    v_user_replace, 'sub_90d', 'paid', 0, 'active',
    NOW() - INTERVAL '3 days', NOW() + INTERVAL '20 days'
  ) RETURNING id INTO v_old_id;

  INSERT INTO public.payment_requests (
    telegram_user_id, plan_code, amount_toman, tracking_number, status
  ) VALUES (
    v_user_replace, 'sub_90d', 99000, 'it-replace-' || v_user_replace::TEXT, 'pending'
  ) RETURNING id INTO v_payment_id;

  SELECT * INTO v_result
  FROM public.admin_activate_subscription_atomic(
    v_admin, v_user_replace, 'sub_90d', NULL, 'replace',
    v_payment_id, NULL, 'integration test replacement'
  );
  v_new_id := v_result.subscription_id;

  SELECT status INTO v_old_status
  FROM public.subscriptions WHERE id = v_old_id;
  SELECT status INTO v_payment_status
  FROM public.payment_requests WHERE id = v_payment_id;

  IF v_old_status <> 'revoked'
     OR v_payment_status <> 'approved'
     OR v_result.start_at > NOW()
     OR v_result.expires_at <> v_result.start_at + INTERVAL '90 days'
     OR NOT EXISTS (
       SELECT 1 FROM public.subscriptions
       WHERE id = v_new_id AND payment_request_id = v_payment_id
     ) THEN
    RAISE EXCEPTION 'INTEGRATION_FAIL: replace/payment atomic flow assertions failed';
  END IF;

  RAISE NOTICE 'INTEGRATION_OK: extend, queue, and payment-backed replace passed';
END;
$$;
