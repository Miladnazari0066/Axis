-- Use explicit digit ranges to avoid backslash escaping ambiguity in PostgreSQL regex.
ALTER TABLE public.finance_installments
  DROP CONSTRAINT IF EXISTS finance_installments_last_paid_month_check;

ALTER TABLE public.finance_installments
  ADD CONSTRAINT finance_installments_last_paid_month_check
  CHECK (
    last_paid_month IS NULL
    OR last_paid_month ~ '^[0-9]{4}-[0-9]{2}$'
  );
