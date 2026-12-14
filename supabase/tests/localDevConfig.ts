import type { EnvReader } from '../functions/_shared/envConfig.ts';

/**
 * Local-test-only synthetic placeholder configuration.
 * Never used in production Edge Functions or deployed bundles.
 */
export const LOCAL_DEV_TEST_PLACEHOLDERS = {
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_SERVICE_ROLE_KEY: 'local-test-only-service-role-key',
  TELEGRAM_BOT_TOKEN: '111222333:LOCAL_TEST_ONLY_BOT_TOKEN',
  ADMIN_TELEGRAM_IDS: '900001',
  CRON_SECRET: 'local-test-only-cron-secret',
  ALLOWED_ORIGINS: 'https://miladnazari0066.github.io',
  MAX_INIT_DATA_AGE_SECONDS: '86400',
} as const;

export function createLocalTestEnv(
  overrides: Record<string, string | undefined> = {}
): EnvReader {
  const merged: Record<string, string | undefined> = {
    ...LOCAL_DEV_TEST_PLACEHOLDERS,
    ...overrides,
  };
  return {
    get: (name: string) => merged[name],
  };
}
