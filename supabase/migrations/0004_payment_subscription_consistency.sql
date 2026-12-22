-- Enforce that a paid subscription created from a payment request matches
-- the exact user, plan, and reviewing admin recorded on that request.
CREATE OR REPLACE FUNCTION public.enforce_payment_subscription_match()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.payment_requests%ROWTYPE;
  v_plan_duration INTEGER;
BEGIN
  IF NEW.payment_request_id IS NULL THEN
    IF TG_OP = 'UPDATE' AND OLD.payment_request_id IS NOT NULL THEN
      RAISE EXCEPTION 'PAYMENT_SUBSCRIPTION_MISMATCH' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  SELECT *
  INTO v_payment
  FROM public.payment_requests
  WHERE id = NEW.payment_request_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_payment.status <> 'approved'
     OR v_payment.telegram_user_id <> NEW.telegram_user_id
     OR v_payment.plan_code <> NEW.plan_code
     OR v_payment.reviewed_by_admin_id IS DISTINCT FROM NEW.granted_by_admin_id
     OR NEW.subscription_type <> 'paid' THEN
    RAISE EXCEPTION 'PAYMENT_SUBSCRIPTION_MISMATCH' USING ERRCODE = 'P0001';
  END IF;

  SELECT duration_days
  INTO v_plan_duration
  FROM public.subscription_plans
  WHERE code = NEW.plan_code AND is_active = TRUE;

  IF v_plan_duration IS NULL
     OR NEW.expires_at <> NEW.start_at + make_interval(days => v_plan_duration) THEN
    RAISE EXCEPTION 'PAYMENT_SUBSCRIPTION_DURATION_MISMATCH' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_payment_subscription_match ON public.subscriptions;
CREATE TRIGGER trg_enforce_payment_subscription_match
BEFORE INSERT OR UPDATE OF payment_request_id, telegram_user_id, plan_code, granted_by_admin_id, subscription_type, start_at, expires_at
ON public.subscriptions
FOR EACH ROW
EXECUTE FUNCTION public.enforce_payment_subscription_match();

REVOKE ALL ON FUNCTION public.enforce_payment_subscription_match() FROM PUBLIC, anon, authenticated;
