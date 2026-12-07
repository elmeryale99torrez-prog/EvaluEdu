import { describe, expect, it, beforeEach } from 'vitest'
import { buildCorsHeaders, parseAllowedOrigins } from '../../supabase/functions/_shared/cors'
import {
  consumePersistentUserQuota,
  resetPersistentFallbackStores,
} from '../../supabase/functions/_shared/persistentRateLimit'

describe('Endurecimiento de Seguridad · CORS, Cuotas Persistentes y Contrato Backend', () => {
  beforeEach(() => {
    resetPersistentFallbackStores()
  })

  describe('1. Política CORS centralizada (_shared/cors.ts)', () => {
    it('mantiene compatibilidad con * si ALLOWED_ORIGINS no está configurado', () => {
      const headers = buildCorsHeaders(
        new Request('https://api.evaluedu.test/fn', { headers: { origin: 'https://otro.com' } }),
        ''
      )
      expect(headers['Access-Control-Allow-Origin']).toBe('*')
    })

    it('refleja únicamente orígenes autorizados cuando ALLOWED_ORIGINS está configurado', () => {
      const rawAllowed = 'https://evaluedu.app/, https://admin.evaluedu.app'
      expect(parseAllowedOrigins(rawAllowed)).toEqual([
        'https://evaluedu.app',
        'https://admin.evaluedu.app',
      ])

      const allowedReq = new Request('https://api.evaluedu.test/fn', {
        headers: { origin: 'https://admin.evaluedu.app' },
      })
      const allowedHeaders = buildCorsHeaders(allowedReq, rawAllowed)
      expect(allowedHeaders['Access-Control-Allow-Origin']).toBe('https://admin.evaluedu.app')
      expect(allowedHeaders.Vary).toBe('Origin')

      const attackerReq = new Request('https://api.evaluedu.test/fn', {
        headers: { origin: 'https://sitio-malicioso.evil' },
      })
      const blockedHeaders = buildCorsHeaders(attackerReq, rawAllowed)
      expect(blockedHeaders['Access-Control-Allow-Origin']).toBe('https://evaluedu.app')
      expect(blockedHeaders['Access-Control-Allow-Origin']).not.toBe('https://sitio-malicioso.evil')
    })
  })

  describe('2. Cuotas persistentes por usuario (_shared/persistentRateLimit.ts)', () => {
    it('usa la RPC consume_ai_rate_limit en PostgreSQL cuando está disponible', async () => {
      const calls: Array<{ fn: string; args: Record<string, unknown> }> = []
      const mockClient = {
        rpc: async (fn: string, args: Record<string, unknown>) => {
          calls.push({ fn, args })
          return { data: { allowed: false, retryAfter: 42 }, error: null }
        },
      }

      const result = await consumePersistentUserQuota(mockClient, {
        userId: 'user-123',
        bucketKey: 'help_minute',
        limit: 10,
        windowMs: 60_000,
      })

      expect(calls).toHaveLength(1)
      expect(calls[0].fn).toBe('consume_ai_rate_limit')
      expect(calls[0].args).toEqual({
        p_user_id: 'user-123',
        p_bucket_key: 'help_minute',
        p_limit: 10,
        p_window_ms: 60_000,
      })
      expect(result).toEqual({ allowed: false, retryAfter: 42, source: 'database' })
    })

    it('degrada de forma segura al respaldo en memoria si la RPC falla', async () => {
      const mockFailingClient = {
        rpc: async () => ({
          data: null,
          error: { message: 'function public.consume_ai_rate_limit does not exist' },
        }),
      }

      const first = await consumePersistentUserQuota(mockFailingClient, {
        userId: 'teacher-1',
        bucketKey: 'doc_analyze_minute',
        limit: 2,
        windowMs: 60_000,
      })
      const second = await consumePersistentUserQuota(mockFailingClient, {
        userId: 'teacher-1',
        bucketKey: 'doc_analyze_minute',
        limit: 2,
        windowMs: 60_000,
      })
      const third = await consumePersistentUserQuota(mockFailingClient, {
        userId: 'teacher-1',
        bucketKey: 'doc_analyze_minute',
        limit: 2,
        windowMs: 60_000,
      })

      expect(first).toEqual({ allowed: true, retryAfter: 0, source: 'memory_fallback' })
      expect(second).toEqual({ allowed: true, retryAfter: 0, source: 'memory_fallback' })
      expect(third.allowed).toBe(false)
      expect(third.retryAfter).toBeGreaterThan(0)
      expect(third.source).toBe('memory_fallback')
    })
  })

  describe('3. Verificación estática de endurecimiento en Edge Functions críticas y migración SQL', () => {
    it('aplica cuotas persistentes, rate limiting, CORS centralizado y aislamiento de métricas', async () => {
      const fsModuleName = 'node:fs'
      const { readFileSync } = (await import(/* @vite-ignore */ fsModuleName)) as {
        readFileSync: (path: URL, encoding: string) => string
      }

      const helpSource = readFileSync(
        new URL('../../supabase/functions/teacher-help-assistant/index.ts', import.meta.url),
        'utf8'
      )
      const analyzeSource = readFileSync(
        new URL('../../supabase/functions/teacher-document-analyze/index.ts', import.meta.url),
        'utf8'
      )
      const adminPlatformSource = readFileSync(
        new URL('../../supabase/functions/admin-platform-data/index.ts', import.meta.url),
        'utf8'
      )
      const agentSource = readFileSync(
        new URL('../../supabase/functions/agent-event-write/index.ts', import.meta.url),
        'utf8'
      )
      const migrationSource = readFileSync(
        new URL('../../supabase/migrations/20261207141000_persistent_ai_rate_limits.sql', import.meta.url),
        'utf8'
      )

      expect(helpSource).toContain('consumePersistentUserQuota')
      expect(helpSource).toContain('buildCorsHeaders')

      expect(analyzeSource).toContain('consumePersistentUserQuota')
      expect(analyzeSource).toContain('doc_analyze_minute')
      expect(analyzeSource).toContain('doc_analyze_day')
      expect(analyzeSource).toContain('buildCorsHeaders')

      expect(adminPlatformSource).toContain('checkRateLimit')
      expect(adminPlatformSource).toContain("in('owner_id', scopedOwnerIds)")
      expect(adminPlatformSource).toContain("in('room_id', scopedRoomIds)")
      expect(adminPlatformSource).toContain('buildCorsHeaders')

      expect(agentSource).toContain('checkRateLimit')
      expect(agentSource).toContain('MAX_PAYLOAD_BYTES')
      expect(agentSource).toContain('buildCorsHeaders')

      expect(migrationSource).toContain('CREATE TABLE IF NOT EXISTS public.ai_rate_limit_buckets')
      expect(migrationSource).toContain('CREATE OR REPLACE FUNCTION public.consume_ai_rate_limit')
      expect(migrationSource).toContain('REVOKE ALL ON FUNCTION public.consume_ai_rate_limit')
    })
  })
})
