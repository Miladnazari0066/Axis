-- Scheduled background housekeeping for expired subscriptions.
-- Expiration is ALWAYS evaluated in real time on every Edge Function call;
-- this cron job only keeps stored status and history synchronized for idle users.
--
-- Prerequisites in Supabase Dashboard (Database -> Extensions):
--   Enable `pg_cron` before running this migration in staging/production.
--
-- Runs directly inside PostgreSQL with zero secrets embedded in SQL.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'axis_expire_subscriptions') THEN
      PERFORM cron.unschedule('axis_expire_subscriptions');
    END IF;

    PERFORM cron.schedule(
      'axis_expire_subscriptions',
      '*/15 * * * *',
      $cron$SELECT public.expire_overdue_subscriptions(NULL);$cron$
    );
  END IF;
END;
$$;
