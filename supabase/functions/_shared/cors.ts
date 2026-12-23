export const DEFAULT_ALLOWED_ORIGINS = [
  'https://miladnazari0066.github.io',
  'https://axis-supabase-preview.onrender.com',
] as const;

export function parseAllowedOrigins(rawValue: string | undefined): string[] {
  if (!rawValue || !rawValue.trim()) {
    return [...DEFAULT_ALLOWED_ORIGINS];
  }
  const origins = rawValue
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, ''))
    .filter((entry) => entry.length > 0 && entry !== '*');
  return Array.from(new Set([...DEFAULT_ALLOWED_ORIGINS, ...origins]));
}

export function buildCorsHeaders(
  originHeader: string | null,
  allowedOriginsRaw: string | undefined
): Record<string, string> {
  const allowedOrigins = parseAllowedOrigins(allowedOriginsRaw);
  const normalizedOrigin = originHeader ? originHeader.trim().replace(/\/+$/, '') : '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers':
      'authorization, apikey, content-type, x-client-info, x-telegram-init-data',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };

  if (normalizedOrigin && allowedOrigins.includes(normalizedOrigin)) {
    headers['Access-Control-Allow-Origin'] = normalizedOrigin;
  }

  return headers;
}

export function handlePreflight(
  req: Request,
  allowedOriginsRaw: string | undefined
): Response | null {
  if (req.method !== 'OPTIONS') return null;
  const corsHeaders = buildCorsHeaders(req.headers.get('origin'), allowedOriginsRaw);
  return new Response(null, { status: 204, headers: corsHeaders });
}

export function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
      ...(extraHeaders ?? {}),
    },
  });
}

export function errorResponse(
  code: string,
  message: string,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders?: Record<string, string>,
  details?: Record<string, unknown>
): Response {
  return jsonResponse(
    {
      ok: false,
      error: {
        code,
        message,
        ...(details ?? {}),
      },
    },
    status,
    corsHeaders,
    extraHeaders
  );
}
