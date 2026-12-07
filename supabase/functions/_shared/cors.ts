/**
 * cors.ts
 * Construcción centralizada de cabeceras CORS para Edge Functions de EvaluEdu.
 *
 * - Si la variable de entorno `ALLOWED_ORIGINS` está definida (lista separada por comas,
 *   por ejemplo "https://evaluedu.app,https://www.evaluedu.app"), restringe el acceso
 *   cross-origin a esos orígenes autorizados (más localhost en desarrollo si se incluye).
 * - Si `ALLOWED_ORIGINS` aún no está configurada en Supabase Secrets, mantiene `*`
 *   para no interrumpir entornos en despliegue gradual.
 */

const BASE_CORS_HEADERS = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
} as const

function readEnv(key: string): string {
  const denoGlobal = (globalThis as {
    Deno?: { env?: { get?: (name: string) => string | undefined } }
  }).Deno
  return denoGlobal?.env?.get?.(key) ?? ''
}

export function parseAllowedOrigins(raw = readEnv('ALLOWED_ORIGINS')): string[] {
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0)
}

export function buildCorsHeaders(request?: Request, rawAllowedOrigins?: string): Record<string, string> {
  const allowedOrigins = parseAllowedOrigins(rawAllowedOrigins)
  if (allowedOrigins.length === 0) {
    return {
      ...BASE_CORS_HEADERS,
      'Access-Control-Allow-Origin': '*',
    }
  }

  const requestOrigin = (request?.headers.get('origin') ?? '').trim().replace(/\/+$/, '')
  const matched = allowedOrigins.find((allowed) => allowed === requestOrigin)

  return {
    ...BASE_CORS_HEADERS,
    'Access-Control-Allow-Origin': matched ?? allowedOrigins[0],
    Vary: 'Origin',
  }
}

export function corsJson(
  payload: unknown,
  status = 200,
  request?: Request,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...buildCorsHeaders(request),
      'Content-Type': 'application/json',
      ...(extraHeaders ?? {}),
    },
  })
}
