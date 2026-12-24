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

-- REJECT: a pending request becomes rejected atomically, is audited, and
-- must not create or alter any subscription for the user.
DO $$
DECLARE
  v_user BIGINT := 990000004;
  v_admin BIGINT := 1908059633;
  v_payment_id BIGINT;
  v_existing_sub_id BIGINT;
  v_existing_expiry TIMESTAMPTZ;
  v_result RECORD;
  v_payment_status TEXT;
  v_subscription_count INTEGER;
  v_audit_count INTEGER;
  v_duplicate_rejected BOOLEAN := FALSE;
BEGIN
  INSERT INTO public.users (telegram_user_id) VALUES (v_user);
  INSERT INTO public.subscriptions (
    telegram_user_id, plan_code, subscription_type, trial_lock, status,
    start_at, expires_at
  ) VALUES (
    v_user, 'sub_90d', 'paid', 0, 'active',
    NOW() - INTERVAL '5 days', NOW() + INTERVAL '25 days'
  ) RETURNING id, expires_at INTO v_existing_sub_id, v_existing_expiry;

  INSERT INTO public.payment_requests (
    telegram_user_id, plan_code, amount_toman, tracking_number, status
  ) VALUES (
    v_user, 'sub_180d', 149000, 'it-reject-' || v_user::TEXT, 'pending'
  ) RETURNING id INTO v_payment_id;

  SELECT * INTO v_result
  FROM public.reject_payment_request_atomic(
    v_payment_id, v_admin, 'integration rejection test'
  );

  SELECT status INTO v_payment_status
  FROM public.payment_requests WHERE id = v_payment_id;
  SELECT COUNT(*) INTO v_subscription_count
  FROM public.subscriptions WHERE telegram_user_id = v_user;
  SELECT COUNT(*) INTO v_audit_count
  FROM public.admin_audit_logs
  WHERE command = 'admin_reject_payment_request'
    AND target_telegram_id = v_user
    AND arguments_json->>'payment_request_id' = v_payment_id::TEXT;

  IF v_result.payment_status <> 'rejected'
     OR v_result.target_telegram_user_id <> v_user
     OR v_payment_status <> 'rejected'
     OR v_subscription_count <> 1
     OR NOT EXISTS (
       SELECT 1 FROM public.subscriptions
       WHERE id = v_existing_sub_id
         AND status = 'active'
         AND expires_at = v_existing_expiry
     )
     OR v_audit_count <> 1 THEN
    RAISE EXCEPTION 'INTEGRATION_FAIL: rejection changed access, missed audit, or returned wrong status';
  END IF;

  BEGIN
    PERFORM * FROM public.reject_payment_request_atomic(
      v_payment_id, v_admin, 'duplicate rejection'
    );
  EXCEPTION WHEN unique_violation THEN
    v_duplicate_rejected := TRUE;
  END;

  IF NOT v_duplicate_rejected THEN
    RAISE EXCEPTION 'INTEGRATION_FAIL: already processed payment was rejected twice';
  END IF;

  RAISE NOTICE 'INTEGRATION_OK: rejected payment remains unactivated, preserves existing access, and cannot be processed twice';
END;
$$;

-- PAYMENT REQUEST GUARDS: one pending request per user, while a new request
-- is allowed after the previous one is rejected. Tracking numbers stay unique.
DO $$
DECLARE
  v_user BIGINT := 990000005;
  v_other_user BIGINT := 990000006;
  v_admin BIGINT := 1908059633;
  v_first_payment_id BIGINT;
  v_duplicate_pending_blocked BOOLEAN := FALSE;
  v_duplicate_tracking_blocked BOOLEAN := FALSE;
BEGIN
  INSERT INTO public.users (telegram_user_id)
  VALUES (v_user), (v_other_user);

  INSERT INTO public.payment_requests (
    telegram_user_id, plan_code, amount_toman, tracking_number, status
  ) VALUES (
    v_user, 'sub_180d', 149000, 'it-unique-track-' || v_user::TEXT, 'pending'
  ) RETURNING id INTO v_first_payment_id;

  BEGIN
    INSERT INTO public.payment_requests (
      telegram_user_id, plan_code, amount_toman, tracking_number, status
    ) VALUES (
      v_user, 'sub_90d', 99000, 'it-second-pending-' || v_user::TEXT, 'pending'
    );
  EXCEPTION WHEN unique_violation THEN
    v_duplicate_pending_blocked := TRUE;
  END;

  IF NOT v_duplicate_pending_blocked THEN
    RAISE EXCEPTION 'INTEGRATION_FAIL: multiple pending payment requests allowed for one user';
  END IF;

  BEGIN
    INSERT INTO public.payment_requests (
      telegram_user_id, plan_code, amount_toman, tracking_number, status
    ) VALUES (
      v_other_user, 'sub_90d', 99000, 'it-unique-track-' || v_user::TEXT, 'pending'
    );
  EXCEPTION WHEN unique_violation THEN
    v_duplicate_tracking_blocked := TRUE;
  END;

  IF NOT v_duplicate_tracking_blocked THEN
    RAISE EXCEPTION 'INTEGRATION_FAIL: duplicate tracking number was accepted';
  END IF;

  PERFORM * FROM public.reject_payment_request_atomic(
    v_first_payment_id, v_admin, 'release pending slot for integration test'
  );

  INSERT INTO public.payment_requests (
    telegram_user_id, plan_code, amount_toman, tracking_number, status
  ) VALUES (
    v_user, 'sub_90d', 99000, 'it-after-rejection-' || v_user::TEXT, 'pending'
  );

  IF (SELECT COUNT(*) FROM public.payment_requests
      WHERE telegram_user_id = v_user AND status = 'pending') <> 1 THEN
    RAISE EXCEPTION 'INTEGRATION_FAIL: pending slot did not reopen after rejection';
  END IF;

  RAISE NOTICE 'INTEGRATION_OK: pending uniqueness, tracking uniqueness, and slot reopening after rejection';
END;
$$;


-- PRIVILEGE BOUNDARY: service_role can perform Edge Function CRUD, while browser
-- roles have no direct table or sequence access. RLS remains enabled.
DO $$
DECLARE
  v_table RECORD;
  v_sequence RECORD;
BEGIN
  FOR v_table IN
    SELECT unnest(ARRAY[
      'users',
      'subscription_plans',
      'payment_requests',
      'subscriptions',
      'subscription_history',
      'admin_audit_logs',
      'rate_limit_buckets',
      'admin_request_replays'
    ]) AS table_name
  LOOP
    IF NOT has_table_privilege('service_role', 'public.' || v_table.table_name, 'SELECT')
       OR NOT has_table_privilege('service_role', 'public.' || v_table.table_name, 'INSERT')
       OR NOT has_table_privilege('service_role', 'public.' || v_table.table_name, 'UPDATE')
       OR NOT has_table_privilege('service_role', 'public.' || v_table.table_name, 'DELETE') THEN
      RAISE EXCEPTION 'INTEGRATION_FAIL: service_role CRUD privileges missing on %', v_table.table_name;
    END IF;

    IF has_table_privilege('anon', 'public.' || v_table.table_name, 'SELECT')
       OR has_table_privilege('anon', 'public.' || v_table.table_name, 'INSERT')
       OR has_table_privilege('authenticated', 'public.' || v_table.table_name, 'SELECT')
       OR has_table_privilege('authenticated', 'public.' || v_table.table_name, 'INSERT') THEN
      RAISE EXCEPTION 'INTEGRATION_FAIL: browser table privileges unexpectedly granted on %', v_table.table_name;
    END IF;

    IF NOT (SELECT relrowsecurity FROM pg_class
            WHERE oid = ('public.' || quote_ident(v_table.table_name))::regclass) THEN
      RAISE EXCEPTION 'INTEGRATION_FAIL: RLS disabled on %', v_table.table_name;
    END IF;
  END LOOP;

  FOR v_sequence IN
    SELECT c.oid::regclass AS sequence_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'S'
  LOOP
    IF NOT has_sequence_privilege('service_role', v_sequence.sequence_name, 'USAGE')
       OR has_sequence_privilege('anon', v_sequence.sequence_name, 'USAGE')
       OR has_sequence_privilege('authenticated', v_sequence.sequence_name, 'USAGE') THEN
      RAISE EXCEPTION 'INTEGRATION_FAIL: sequence privilege boundary incorrect for %', v_sequence.sequence_name;
    END IF;
  END LOOP;

  RAISE NOTICE 'INTEGRATION_OK: service_role CRUD and sequence privileges; browser roles denied';
END;
$$;
