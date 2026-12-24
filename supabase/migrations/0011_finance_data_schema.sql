-- AXIS personal finance data schema
-- All browser access remains default-deny. Verified Telegram requests use Edge Functions
-- with service_role after server-side initData validation.

CREATE TABLE IF NOT EXISTS public.finance_transactions (
  id UUID PRIMARY KEY,
  telegram_user_id BIGINT NOT NULL REFERENCES public.users(telegram_user_id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  category TEXT NOT NULL CHECK (category IN (
    'food', 'transport', 'housing', 'entertainment', 'bills',
    'installment', 'salary', 'freelance', 'other'
  )),
  amount BIGINT NOT NULL CHECK (amount > 0),
  transaction_date DATE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  installment_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.finance_installments (
  id UUID PRIMARY KEY,
  telegram_user_id BIGINT NOT NULL REFERENCES public.users(telegram_user_id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  amount BIGINT NOT NULL CHECK (amount > 0),
  total_count INTEGER NOT NULL CHECK (total_count > 0),
  paid_count INTEGER NOT NULL DEFAULT 0 CHECK (paid_count >= 0 AND paid_count <= total_count),
  due_day SMALLINT NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  last_paid_month TEXT CHECK (last_paid_month IS NULL OR last_paid_month ~ '^\\d{4}-\\d{2}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.finance_transactions
  DROP CONSTRAINT IF EXISTS finance_transactions_installment_id_fkey;
ALTER TABLE public.finance_transactions
  ADD CONSTRAINT finance_transactions_installment_id_fkey
  FOREIGN KEY (installment_id) REFERENCES public.finance_installments(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.finance_savings_vaults (
  id UUID PRIMARY KEY,
  telegram_user_id BIGINT NOT NULL REFERENCES public.users(telegram_user_id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  target_amount BIGINT NOT NULL CHECK (target_amount > 0),
  current_amount BIGINT NOT NULL DEFAULT 0 CHECK (current_amount >= 0),
  color TEXT NOT NULL CHECK (color IN ('emerald', 'violet', 'amber', 'sky', 'rose')),
  icon TEXT NOT NULL CHECK (icon IN ('shield', 'plane', 'laptop', 'home', 'car', 'sparkles')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.finance_goals (
  id UUID PRIMARY KEY,
  telegram_user_id BIGINT NOT NULL REFERENCES public.users(telegram_user_id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  horizon TEXT NOT NULL CHECK (horizon IN ('short', 'long')),
  target_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.finance_goal_milestones (
  id UUID PRIMARY KEY,
  goal_id UUID NOT NULL REFERENCES public.finance_goals(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.finance_focus_sessions (
  id UUID PRIMARY KEY,
  telegram_user_id BIGINT NOT NULL REFERENCES public.users(telegram_user_id) ON DELETE CASCADE,
  session_date DATE NOT NULL,
  minutes INTEGER NOT NULL CHECK (minutes > 0 AND minutes <= 1440),
  goal_id UUID REFERENCES public.finance_goals(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.finance_user_preferences (
  telegram_user_id BIGINT PRIMARY KEY REFERENCES public.users(telegram_user_id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('dark', 'light')),
  focus_minutes INTEGER NOT NULL DEFAULT 25 CHECK (focus_minutes BETWEEN 1 AND 180),
  short_break_minutes INTEGER NOT NULL DEFAULT 5 CHECK (short_break_minutes BETWEEN 1 AND 60),
  long_break_minutes INTEGER NOT NULL DEFAULT 15 CHECK (long_break_minutes BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_finance_transactions_user_date
  ON public.finance_transactions (telegram_user_id, transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_finance_transactions_user_category
  ON public.finance_transactions (telegram_user_id, category);
CREATE INDEX IF NOT EXISTS idx_finance_installments_user
  ON public.finance_installments (telegram_user_id);
CREATE INDEX IF NOT EXISTS idx_finance_savings_user
  ON public.finance_savings_vaults (telegram_user_id);
CREATE INDEX IF NOT EXISTS idx_finance_goals_user
  ON public.finance_goals (telegram_user_id);
CREATE INDEX IF NOT EXISTS idx_finance_milestones_goal
  ON public.finance_goal_milestones (goal_id);
CREATE INDEX IF NOT EXISTS idx_finance_focus_user_date
  ON public.finance_focus_sessions (telegram_user_id, session_date DESC);

ALTER TABLE public.finance_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_savings_vaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_goal_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_focus_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_user_preferences ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.finance_transactions,
  public.finance_installments,
  public.finance_savings_vaults,
  public.finance_goals,
  public.finance_goal_milestones,
  public.finance_focus_sessions,
  public.finance_user_preferences
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.finance_transactions,
  public.finance_installments,
  public.finance_savings_vaults,
  public.finance_goals,
  public.finance_goal_milestones,
  public.finance_focus_sessions,
  public.finance_user_preferences
TO service_role;
