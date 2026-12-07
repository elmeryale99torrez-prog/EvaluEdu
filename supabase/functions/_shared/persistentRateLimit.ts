/**
 * persistentRateLimit.ts
 * Control de cuotas por usuario respaldado por PostgreSQL (`consume_ai_rate_limit`)
 * con respaldo automático en memoria ante entornos donde la migración aún no se aplicó.
 */

export interface QuotaBucketRecord {
  count: number
  resetAt: number
}

export interface QuotaResult {
  allowed: boolean
  retryAfter: number
  source: 'database' | 'memory_fallback'
}

export interface RpcCapableClient {
  rpc: (
    fn: string,
    args: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message?: string } | null }>
}

export function checkInMemoryQuota(
  buckets: Map<string, QuotaBucketRecord>,
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now()
): { allowed: boolean; retryAfter: number } {
  if (buckets.size > 2000) {
    for (const [k, v] of buckets.entries()) {
      if (v.resetAt <= now) buckets.delete(k)
    }
  }

  const existing = buckets.get(key)
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return { allowed: true, retryAfter: 0 }
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    }
  }

  existing.count += 1
  return { allowed: true, retryAfter: 0 }
}

const fallbackStores = new Map<string, Map<string, QuotaBucketRecord>>()
let warnedRpcFallback = false

function getFallbackStore(bucketKey: string): Map<string, QuotaBucketRecord> {
  let store = fallbackStores.get(bucketKey)
  if (!store) {
    store = new Map<string, QuotaBucketRecord>()
    fallbackStores.set(bucketKey, store)
  }
  return store
}

export async function consumePersistentUserQuota(
  adminClient: RpcCapableClient,
  params: {
    userId: string
    bucketKey: string
    limit: number
    windowMs: number
    fallbackStore?: Map<string, QuotaBucketRecord>
  }
): Promise<QuotaResult> {
  const { userId, bucketKey, limit, windowMs, fallbackStore } = params

  try {
    const { data, error } = await adminClient.rpc('consume_ai_rate_limit', {
      p_user_id: userId,
      p_bucket_key: bucketKey,
      p_limit: limit,
      p_window_ms: windowMs,
    })

    if (!error && data && typeof data === 'object') {
      const rec = data as { allowed?: unknown; retryAfter?: unknown }
      if (typeof rec.allowed === 'boolean') {
        return {
          allowed: rec.allowed,
          retryAfter: Math.max(0, Number(rec.retryAfter ?? 0)),
          source: 'database',
        }
      }
    }

    if (error && !warnedRpcFallback) {
      warnedRpcFallback = true
      console.warn(`[persistentRateLimit] Fallback en memoria para ${bucketKey}: ${error.message ?? 'RPC no disponible'}`)
    }
  } catch (err) {
    if (!warnedRpcFallback) {
      warnedRpcFallback = true
      console.warn(
        `[persistentRateLimit] Excepción en RPC para ${bucketKey}, usando fallback en memoria:`,
        err instanceof Error ? err.message : String(err)
      )
    }
  }

  const store = fallbackStore ?? getFallbackStore(bucketKey)
  const memoryResult = checkInMemoryQuota(store, userId, limit, windowMs)
  return {
    ...memoryResult,
    source: 'memory_fallback',
  }
}

export function resetPersistentFallbackStores(): void {
  fallbackStores.clear()
  warnedRpcFallback = false
}
