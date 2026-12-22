-- AXIS pricing update: 3-month and 6-month plans.
-- Keep the legacy 30-day row for historical foreign-key references, but stop offering it.
UPDATE public.subscription_plans
SET
  name = 'اشتراک سه‌ماهه',
  duration_days = 90,
  price_toman = 99000,
  description = 'دسترسی کامل به امکانات AXIS به مدت سه ماه',
  is_trial = FALSE,
  is_active = TRUE,
  sort_order = 2,
  updated_at = NOW()
WHERE code = 'sub_90d';

UPDATE public.subscription_plans
SET
  is_active = FALSE,
  updated_at = NOW()
WHERE code = 'sub_30d';

INSERT INTO public.subscription_plans (
  code, name, duration_days, price_toman, description,
  is_trial, is_active, sort_order, updated_at
)
VALUES (
  'sub_180d',
  'اشتراک شش‌ماهه',
  180,
  149000,
  'دسترسی کامل به امکانات AXIS به مدت شش ماه؛ مقرون‌به‌صرفه‌تر از خرید دو دوره سه‌ماهه',
  FALSE,
  TRUE,
  3,
  NOW()
)
ON CONFLICT (code) DO UPDATE
SET
  name = EXCLUDED.name,
  duration_days = EXCLUDED.duration_days,
  price_toman = EXCLUDED.price_toman,
  description = EXCLUDED.description,
  is_trial = EXCLUDED.is_trial,
  is_active = EXCLUDED.is_active,
  sort_order = EXCLUDED.sort_order,
  updated_at = NOW();
