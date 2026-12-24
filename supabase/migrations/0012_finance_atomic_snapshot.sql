-- Atomic replacement of one user's finance snapshot.
-- IDs must be UUIDs; the client is responsible for normalizing legacy local IDs.

CREATE OR REPLACE FUNCTION public.finance_replace_snapshot(
  p_telegram_user_id BIGINT,
  p_snapshot JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item JSONB;
BEGIN
  IF p_telegram_user_id IS NULL OR p_telegram_user_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_USER_ID' USING ERRCODE = '22023';
  END IF;

  IF p_snapshot IS NULL OR jsonb_typeof(p_snapshot) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_SNAPSHOT' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (VALUES
      ('transactions'), ('installments'), ('savings'), ('goals'), ('focusSessions')
    ) AS required(key)
    WHERE jsonb_typeof(p_snapshot -> required.key) IS DISTINCT FROM 'array'
  ) THEN
    RAISE EXCEPTION 'INVALID_SNAPSHOT_COLLECTIONS' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.users WHERE telegram_user_id = p_telegram_user_id
  ) THEN
    RAISE EXCEPTION 'USER_NOT_FOUND' USING ERRCODE = '23503';
  END IF;

  -- Delete child rows first; all changes roll back together on any error.
  DELETE FROM public.finance_transactions WHERE telegram_user_id = p_telegram_user_id;
  DELETE FROM public.finance_focus_sessions WHERE telegram_user_id = p_telegram_user_id;
  DELETE FROM public.finance_goal_milestones
    WHERE goal_id IN (SELECT id FROM public.finance_goals WHERE telegram_user_id = p_telegram_user_id);
  DELETE FROM public.finance_goals WHERE telegram_user_id = p_telegram_user_id;
  DELETE FROM public.finance_installments WHERE telegram_user_id = p_telegram_user_id;
  DELETE FROM public.finance_savings_vaults WHERE telegram_user_id = p_telegram_user_id;

  INSERT INTO public.finance_installments
    (id, telegram_user_id, title, amount, total_count, paid_count, due_day, last_paid_month)
  SELECT id, p_telegram_user_id, title, amount, total_count, paid_count, due_day, last_paid_month
  FROM jsonb_to_recordset(p_snapshot->'installments') AS x(
    id UUID, title TEXT, amount BIGINT, total_count INTEGER, paid_count INTEGER,
    due_day SMALLINT, last_paid_month TEXT
  );

  INSERT INTO public.finance_transactions
    (id, telegram_user_id, type, category, amount, transaction_date, description, installment_id)
  SELECT id, p_telegram_user_id, type, category, amount, transaction_date, description, installment_id
  FROM jsonb_to_recordset(p_snapshot->'transactions') AS x(
    id UUID, type TEXT, category TEXT, amount BIGINT, transaction_date DATE,
    description TEXT, installment_id UUID
  );

  INSERT INTO public.finance_savings_vaults
    (id, telegram_user_id, title, target_amount, current_amount, color, icon)
  SELECT id, p_telegram_user_id, title, target_amount, current_amount, color, icon
  FROM jsonb_to_recordset(p_snapshot->'savings') AS x(
    id UUID, title TEXT, target_amount BIGINT, current_amount BIGINT, color TEXT, icon TEXT
  );

  INSERT INTO public.finance_goals
    (id, telegram_user_id, title, horizon, target_date)
  SELECT id, p_telegram_user_id, title, horizon, target_date
  FROM jsonb_to_recordset(p_snapshot->'goals') AS x(
    id UUID, title TEXT, horizon TEXT, target_date DATE
  );

  INSERT INTO public.finance_goal_milestones (id, goal_id, title, completed)
  SELECT m.id, g.id, m.title, m.completed
  FROM jsonb_array_elements(p_snapshot->'goals') AS goal(value)
  CROSS JOIN LATERAL jsonb_to_recordset(COALESCE(goal.value->'milestones', '[]'::jsonb)) AS m(
    id UUID, title TEXT, completed BOOLEAN
  )
  JOIN public.finance_goals g ON g.id = (goal.value->>'id')::UUID
  WHERE g.telegram_user_id = p_telegram_user_id;

  INSERT INTO public.finance_focus_sessions
    (id, telegram_user_id, session_date, minutes, goal_id, completed_at)
  SELECT id, p_telegram_user_id, session_date, minutes, goal_id, completed_at
  FROM jsonb_to_recordset(p_snapshot->'focusSessions') AS x(
    id UUID, session_date DATE, minutes INTEGER, goal_id UUID, completed_at TIMESTAMPTZ
  );

  INSERT INTO public.finance_user_preferences
    (telegram_user_id, theme, focus_minutes, short_break_minutes, long_break_minutes)
  VALUES (
    p_telegram_user_id,
    CASE WHEN p_snapshot->'preferences'->>'theme' = 'dark' THEN 'dark' ELSE 'light' END,
    COALESCE(NULLIF(p_snapshot->'preferences'->>'focus_minutes','')::INTEGER, 25),
    COALESCE(NULLIF(p_snapshot->'preferences'->>'short_break_minutes','')::INTEGER, 5),
    COALESCE(NULLIF(p_snapshot->'preferences'->>'long_break_minutes','')::INTEGER, 15)
  )
  ON CONFLICT (telegram_user_id) DO UPDATE SET
    theme = EXCLUDED.theme,
    focus_minutes = EXCLUDED.focus_minutes,
    short_break_minutes = EXCLUDED.short_break_minutes,
    long_break_minutes = EXCLUDED.long_break_minutes,
    updated_at = NOW();

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

REVOKE ALL ON FUNCTION public.finance_replace_snapshot(BIGINT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finance_replace_snapshot(BIGINT, JSONB) TO service_role;
