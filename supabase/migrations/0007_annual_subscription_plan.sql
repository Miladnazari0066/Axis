-- Add the approved annual AXIS subscription offer.
-- Existing 90-day and 180-day plans remain unchanged.
INSERT INTO public.subscription_plans (
  code,
  name,
  duration_days,
  price_toman,
  description,
  is_trial,
  is_active,
  sort_order,
  updated_at
)
VALUES (
  'sub_365d',
  'اشتراک سالانه',
  365,
  249000,
  'دسترسی کامل به امکانات AXIS به مدت یک سال؛ بهترین ارزش خرید',
  FALSE,
  TRUE,
  4,
  NOW()
)
ON CONFLICT (code) DO UPDATE
SET
  name = EXCLUDED.name,
  duration_days = EXCLUDED.duration_days,
  price_toman = EXCLUDED.price_toman,
  description = EXCLUDED.description,
  is_trial = FALSE,
  is_active = TRUE,
  sort_order = EXCLUDED.sort_order,
  updated_at = NOW();
