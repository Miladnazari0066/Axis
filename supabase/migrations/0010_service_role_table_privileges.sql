-- Grant the Supabase service role the table and sequence privileges used by Edge Functions.
-- Browser roles remain denied; RLS stays enabled with no browser policies.

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.users,
  public.subscription_plans,
  public.payment_requests,
  public.subscriptions,
  public.subscription_history,
  public.admin_audit_logs,
  public.rate_limit_buckets,
  public.admin_request_replays
TO service_role;

-- BIGSERIAL-backed IDs require sequence privileges for inserts and returned IDs.
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Explicitly preserve the default-deny browser boundary.
REVOKE ALL ON TABLE
  public.users,
  public.subscription_plans,
  public.payment_requests,
  public.subscriptions,
  public.subscription_history,
  public.admin_audit_logs,
  public.rate_limit_buckets,
  public.admin_request_replays
FROM PUBLIC, anon, authenticated;
