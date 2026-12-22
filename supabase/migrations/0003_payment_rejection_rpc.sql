-- Atomic payment rejection: status transition and audit trail commit together.
CREATE OR REPLACE FUNCTION public.reject_payment_request_atomic(
  p_payment_request_id BIGINT,
  p_admin_telegram_id BIGINT,
  p_note TEXT DEFAULT NULL
)
RETURNS TABLE (
  payment_request_id BIGINT,
  target_telegram_user_id BIGINT,
  payment_status TEXT,
  reviewed_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.payment_requests%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
  v_note TEXT := COALESCE(NULLIF(LEFT(TRIM(p_note), 500), ''), 'رد درخواست توسط ادمین');
BEGIN
  IF p_payment_request_id IS NULL OR p_payment_request_id <= 0
     OR p_admin_telegram_id IS NULL OR p_admin_telegram_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_REJECTION_ARGS' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_payment
  FROM public.payment_requests
  WHERE id = p_payment_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYMENT_REQUEST_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  IF v_payment.status <> 'pending' THEN
    RAISE EXCEPTION 'PAYMENT_ALREADY_PROCESSED' USING ERRCODE = '23505';
  END IF;

  UPDATE public.payment_requests
  SET status = 'rejected',
      reviewed_by_admin_id = p_admin_telegram_id,
      review_note = v_note,
      reviewed_at = v_now
  WHERE id = p_payment_request_id;

  INSERT INTO public.admin_audit_logs (
    admin_telegram_id, command, target_telegram_id, arguments_json,
    result_status, result_message, created_at
  ) VALUES (
    p_admin_telegram_id, 'admin_reject_payment_request', v_payment.telegram_user_id,
    jsonb_build_object('payment_request_id', p_payment_request_id, 'note', v_note),
    'success', 'Payment request rejected', v_now
  );

  RETURN QUERY SELECT p_payment_request_id, v_payment.telegram_user_id, 'rejected'::TEXT, v_now;
END;
$$;

REVOKE ALL ON FUNCTION public.reject_payment_request_atomic(BIGINT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_payment_request_atomic(BIGINT, BIGINT, TEXT) TO service_role;
