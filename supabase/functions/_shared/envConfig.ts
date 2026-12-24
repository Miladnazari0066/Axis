import { DEFAULT_ALLOWED_ORIGINS } from './cors.ts';
import { parseAdminTelegramIds } from './telegramAuth.ts';

export interface EnvReader {
  get: (name: string) => string | undefined;
}

export const SAFE_DEV_DEFAULTS = {
  ALLOWED_ORIGINS: DEFAULT_ALLOWED_ORIGINS.join(','),
  MAX_INIT_DATA_AGE_SECONDS: 86400,
  ADMIN_MAX_INIT_DATA_AGE_SECONDS: 300,
} as const;

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /^my_/i,
  /^your_/i,
  /^replace[_-]?me/i,
  /^placeholder/i,
  /^changeme$/i,
  /^todo$/i,
  /^xxx+$/i,
  /^<[^>]+>$/,
  /your-project-ref\.supabase\.co/i,
  /your-bot-token/i,
];

export function isPlaceholderValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export class MissingConfigError extends Error {
  readonly code = 'BACKEND_NOT_CONFIGURED';
  readonly status = 503;
  readonly publicMessage = 'پیکربندی سرویس اشتراک در سرور کامل نیست.';
  readonly missingKeys: string[];
  readonly invalidKeys: string[];

  constructor(missingKeys: string[], invalidKeys: string[] = []) {
    const parts: string[] = [];
    if (missingKeys.length > 0) {
      parts.push(`missing=${missingKeys.join(',')}`);
    }
    if (invalidKeys.length > 0) {
      parts.push(`invalid=${invalidKeys.join(',')}`);
    }
    const detail = parts.length > 0 ? ` (${parts.join(' | ')})` : '';
    super(`Backend configuration incomplete${detail}`);
    this.name = 'MissingConfigError';
    this.missingKeys = missingKeys;
    this.invalidKeys = invalidKeys;
  }
}

export function readOptionalSecret(env: EnvReader, name: string): string | null {
  const raw = env.get(name)?.trim() ?? '';
  if (!raw || isPlaceholderValue(raw)) {
    return null;
  }
  return raw;
}

export function readRequiredSecrets<K extends string>(
  env: EnvReader,
  names: readonly K[]
): Record<K, string> {
  const missing: string[] = [];
  const result = {} as Record<K, string>;

  for (const name of names) {
    const value = readOptionalSecret(env, name);
    if (!value) {
      missing.push(name);
    } else {
      result[name] = value;
    }
  }

  if (missing.length > 0) {
    throw new MissingConfigError(missing);
  }

  return result;
}

export function readSupabaseConnectionConfig(env: EnvReader): {
  supabaseUrl: string;
  serviceRoleKey: string;
} {
  const missing: string[] = [];
  const invalid: string[] = [];

  const url = readOptionalSecret(env, 'SUPABASE_URL');
  // Supabase reserves the SUPABASE_ prefix for platform-managed secrets.
  // Store the project service-role key under this custom name instead.
  const serviceRoleKey = readOptionalSecret(env, 'AXIS_SERVICE_ROLE_KEY');

  if (!url) {
    missing.push('SUPABASE_URL');
  } else if (!isValidHttpUrl(url)) {
    invalid.push('SUPABASE_URL');
  }

  if (!serviceRoleKey) {
    missing.push('AXIS_SERVICE_ROLE_KEY');
  }

  if (missing.length > 0 || invalid.length > 0) {
    throw new MissingConfigError(missing, invalid);
  }

  return {
    supabaseUrl: url!,
    serviceRoleKey: serviceRoleKey!,
  };
}

export function readRequiredAdminIds(env: EnvReader): Set<number> {
  const raw = readOptionalSecret(env, 'ADMIN_TELEGRAM_IDS');
  if (!raw) {
    throw new MissingConfigError(['ADMIN_TELEGRAM_IDS']);
  }
  const ids = parseAdminTelegramIds(raw);
  if (ids.size === 0) {
    throw new MissingConfigError([], ['ADMIN_TELEGRAM_IDS']);
  }
  return ids;
}

export function readPositiveIntConfig(
  env: EnvReader,
  name: string,
  fallback: number
): number {
  const raw = env.get(name)?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function readAdminMaxInitDataAgeSeconds(env: EnvReader): number {
  const configured = readPositiveIntConfig(
    env,
    'ADMIN_MAX_INIT_DATA_AGE_SECONDS',
    SAFE_DEV_DEFAULTS.ADMIN_MAX_INIT_DATA_AGE_SECONDS
  );
  // Strictly cap sensitive admin auth_date freshness at 5 minutes (300 seconds)
  return Math.min(configured, SAFE_DEV_DEFAULTS.ADMIN_MAX_INIT_DATA_AGE_SECONDS);
}

export function readAllowedOriginsConfig(env: EnvReader): string {
  const raw = env.get('ALLOWED_ORIGINS')?.trim();
  if (!raw || isPlaceholderValue(raw)) {
    return SAFE_DEV_DEFAULTS.ALLOWED_ORIGINS;
  }
  return raw;
}
