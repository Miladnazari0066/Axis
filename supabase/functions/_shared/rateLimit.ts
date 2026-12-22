import { bytesToHex } from './telegramAuth.ts';

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimitRpcClient {
  rpc: (
    fn: string,
    params: Record<string, unknown>
  ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
}

const encoder = new TextEncoder();

export function extractClientIp(req: Request): string {
  const cfIp = req.headers.get('cf-connecting-ip');
  if (cfIp && cfIp.trim()) return cfIp.trim();

  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded && forwarded.trim()) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  const realIp = req.headers.get('x-real-ip');
  if (realIp && realIp.trim()) return realIp.trim();

  return 'unknown';
}

export async function hashRateLimitIdentifier(scope: string, identifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`${scope}:${identifier}`)
  );
  return `${scope}:${bytesToHex(new Uint8Array(digest)).slice(0, 32)}`;
}

export async function checkRateLimit(
  client: RateLimitRpcClient,
  bucketKey: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitDecision> {
  const { data, error } = await client.rpc('consume_rate_limit', {
    p_bucket_key: bucketKey,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });

  if (error) {
    throw new Error(`Rate limit RPC failed: ${error.message || 'unknown error'}`);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') {
    throw new Error('Rate limit RPC returned unexpected shape');
  }

  const record = row as Record<string, unknown>;
  return {
    allowed: Boolean(record.allowed),
    remaining: typeof record.remaining === 'number' ? record.remaining : 0,
    retryAfterSeconds:
      typeof record.retry_after_seconds === 'number' ? record.retry_after_seconds : 0,
  };
}
