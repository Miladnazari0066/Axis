export interface VerifiedTelegramUser {
  id: number;
  username: string | null;
  first_name: string | null;
}

export interface VerifiedInitDataResult {
  user: VerifiedTelegramUser;
  authDateSec: number;
  queryId: string | null;
  hashHex: string;
}

export class TelegramAuthError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 401) {
    super(message);
    this.name = 'TelegramAuthError';
    this.code = code;
    this.status = status;
  }
}

const encoder = new TextEncoder();

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array | null {
  const normalized = hex.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(normalized) || normalized.length % 2 !== 0) {
    return null;
  }
  const bytes = new Uint8Array(normalized.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) {
    // Compare against self to avoid early exit before returning false
    let dummy = 0;
    for (let i = 0; i < aBytes.length; i += 1) {
      dummy |= aBytes[i] ^ aBytes[i];
    }
    void dummy;
    return false;
  }
  return timingSafeEqualBytes(aBytes, bBytes);
}

async function hmacSha256(keyBytes: Uint8Array, message: string): Promise<Uint8Array> {
  const normalizedKey = new Uint8Array(keyBytes.length);
  normalizedKey.set(keyBytes);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    normalizedKey,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message));
  return new Uint8Array(sig);
}

export function buildDataCheckString(params: URLSearchParams): string {
  const pairs: Array<[string, string]> = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash') continue;
    pairs.push([key, value]);
  }
  pairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return pairs.map(([k, v]) => `${k}=${v}`).join('\n');
}

export async function computeTelegramInitDataHash(
  dataCheckString: string,
  botToken: string
): Promise<Uint8Array> {
  const secretKey = await hmacSha256(encoder.encode('WebAppData'), botToken);
  return hmacSha256(secretKey, dataCheckString);
}

export async function verifyTelegramInitData(
  rawInitData: string | null | undefined,
  botToken: string | null | undefined,
  options?: {
    nowMs?: number;
    maxAgeSeconds?: number;
    maxFutureSkewSeconds?: number;
  }
): Promise<VerifiedInitDataResult> {
  if (!botToken || !botToken.trim()) {
    throw new TelegramAuthError('SERVER_MISCONFIGURED', 'پیکربندی احراز هویت سرور کامل نیست.', 500);
  }

  const trimmed = typeof rawInitData === 'string' ? rawInitData.trim() : '';
  if (!trimmed || trimmed.length > 8192) {
    throw new TelegramAuthError('MISSING_INIT_DATA', 'اطلاعات احراز هویت تلگرام ارسال نشده است.', 401);
  }

  const params = new URLSearchParams(trimmed);
  const receivedHashHex = params.get('hash');
  if (!receivedHashHex) {
    throw new TelegramAuthError('INVALID_INIT_DATA', 'امضای احراز هویت تلگرام یافت نشد.', 401);
  }

  const receivedHashBytes = hexToBytes(receivedHashHex);
  if (!receivedHashBytes || receivedHashBytes.length !== 32) {
    throw new TelegramAuthError('INVALID_INIT_DATA', 'فرمت امضای احراز هویت تلگرام نامعتبر است.', 401);
  }

  const authDateRaw = params.get('auth_date');
  const authDateSec = authDateRaw ? Number(authDateRaw) : NaN;
  if (!Number.isSafeInteger(authDateSec) || authDateSec <= 0) {
    throw new TelegramAuthError('INVALID_INIT_DATA', 'زمان احراز هویت تلگرام نامعتبر است.', 401);
  }

  const nowSec = Math.floor((options?.nowMs ?? Date.now()) / 1000);
  const maxAgeSeconds = options?.maxAgeSeconds ?? 86400;
  const maxFutureSkewSeconds = options?.maxFutureSkewSeconds ?? 120;

  if (nowSec - authDateSec > maxAgeSeconds) {
    throw new TelegramAuthError('EXPIRED_INIT_DATA', 'نشست تلگرام منقضی شده است. مینی‌اپ را مجدداً باز کنید.', 401);
  }
  if (authDateSec - nowSec > maxFutureSkewSeconds) {
    throw new TelegramAuthError('INVALID_INIT_DATA', 'زمان احراز هویت تلگرام نامعتبر است.', 401);
  }

  const dataCheckString = buildDataCheckString(params);
  if (!dataCheckString) {
    throw new TelegramAuthError('INVALID_INIT_DATA', 'ساختار اطلاعات تلگرام نامعتبر است.', 401);
  }

  const expectedHashBytes = await computeTelegramInitDataHash(dataCheckString, botToken.trim());
  if (!timingSafeEqualBytes(expectedHashBytes, receivedHashBytes)) {
    throw new TelegramAuthError('INVALID_SIGNATURE', 'امضای احراز هویت تلگرام معتبر نیست.', 401);
  }

  const rawUserJson = params.get('user');
  if (!rawUserJson) {
    throw new TelegramAuthError('MISSING_USER', 'اطلاعات کاربر در initData موجود نیست.', 401);
  }

  let parsedUser: unknown;
  try {
    parsedUser = JSON.parse(rawUserJson);
  } catch {
    throw new TelegramAuthError('INVALID_USER', 'فرمت اطلاعات کاربر تلگرام نامعتبر است.', 401);
  }

  if (!parsedUser || typeof parsedUser !== 'object') {
    throw new TelegramAuthError('INVALID_USER', 'اطلاعات کاربر تلگرام نامعتبر است.', 401);
  }

  const candidate = parsedUser as Record<string, unknown>;
  if (typeof candidate.id !== 'number' || !Number.isSafeInteger(candidate.id) || candidate.id <= 0) {
    throw new TelegramAuthError('INVALID_USER_ID', 'شناسه کاربر تلگرام نامعتبر است.', 401);
  }

  const username =
    typeof candidate.username === 'string' && candidate.username.trim()
      ? candidate.username.trim()
      : null;
  const firstName =
    typeof candidate.first_name === 'string' && candidate.first_name.trim()
      ? candidate.first_name.trim()
      : null;

  return {
    user: {
      id: candidate.id,
      username,
      first_name: firstName,
    },
    authDateSec,
    queryId: params.get('query_id'),
    hashHex: receivedHashHex.trim().toLowerCase(),
  };
}

export function extractRawInitDataFromRequest(req: Request): string {
  const headerInitData = req.headers.get('x-telegram-init-data');
  if (headerInitData && headerInitData.trim()) {
    return headerInitData.trim();
  }
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('tma ')) {
    return authHeader.slice(4).trim();
  }
  return '';
}

export function parseAdminTelegramIds(rawValue: string | undefined): Set<number> {
  const ids = new Set<number>();
  if (!rawValue) return ids;
  for (const part of rawValue.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const parsed = Number(trimmed);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      ids.add(parsed);
    }
  }
  return ids;
}
