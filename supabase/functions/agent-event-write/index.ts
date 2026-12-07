import { createClient } from 'npm:@supabase/supabase-js@2'
import { buildCorsHeaders, corsJson } from '../_shared/cors.ts'
import { checkRateLimit, getClientIp } from '../_shared/rateLimiter.ts'

const AGENTS = new Set(['orchestrator', 'centinela', 'nexo', 'archivia', 'brujula', 'sapiens', 'civitas', 'faro', 'fenix'])
const EVENTS = new Set(['task_assigned', 'working', 'result_ready', 'review_requested', 'correction_required', 'blocked', 'approved', 'release_prepared'])
const STATUSES = new Set(['idle', 'working', 'delivering', 'reviewing', 'blocked', 'approved'])
const MAX_PAYLOAD_BYTES = 8_192

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function cleanText(value: unknown, max = 240) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

Deno.serve(async (request) => {
  const json = (payload: unknown, status = 200, extraHeaders?: Record<string, string>) =>
    corsJson(payload, status, request, extraHeaders)

  if (request.method === 'OPTIONS') return new Response('ok', { headers: buildCorsHeaders(request) })
  if (request.method !== 'POST') return json({ error: 'Método no permitido.' }, 405)

  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  const rateLimit = checkRateLimit('general', getClientIp(request), token)
  if (!rateLimit.allowed) {
    return json(
      { error: 'Demasiadas solicitudes de eventos. Espera unos segundos.', retryAfter: rateLimit.retryAfter },
      429,
      { 'Retry-After': String(rateLimit.retryAfter) }
    )
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const publishableKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!supabaseUrl || !publishableKey || !serviceRoleKey) return json({ error: 'Configuración de servidor incompleta.' }, 500)
  if (!token) return json({ error: 'Se requiere autenticación.' }, 401)

  const caller = createClient(supabaseUrl, publishableKey, { global: { headers: { Authorization: `Bearer ${token}` } } })
  const { data: authData, error: authError } = await caller.auth.getUser(token)
  if (authError || !authData.user || authData.user.is_anonymous) return json({ error: 'Sesión de personal no válida.' }, 401)

  const admin = createClient(supabaseUrl, serviceRoleKey)
  const { data: profile, error: profileError } = await admin.from('profiles').select('role, roles').eq('id', authData.user.id).maybeSingle()
  if (profileError) return json({ error: profileError.message }, 500)
  const roles = Array.isArray(profile?.roles) ? profile.roles : []
  if (!profile || !(profile.role === 'admin' || profile.role === 'teacher' || roles.includes('admin') || roles.includes('teacher'))) return json({ error: 'No tienes permisos para coordinar agentes.' }, 403)

  let body: Record<string, unknown>
  try { body = await request.json() } catch { return json({ error: 'El cuerpo no es válido.' }, 400) }
  const sessionId = body.sessionId
  const agentId = cleanText(body.agentId, 32)
  const eventType = cleanText(body.eventType, 40)
  const taskId = cleanText(body.taskId, 80)
  const status = cleanText(body.status, 24)
  const message = cleanText(body.message)
  if (!isUuid(sessionId) || !AGENTS.has(agentId) || !EVENTS.has(eventType) || !taskId) return json({ error: 'Sesión, agente, evento o tarea no válidos.' }, 400)
  if (status && !STATUSES.has(status)) return json({ error: 'Estado de agente no válido.' }, 400)
  const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload) ? body.payload : {}
  if (JSON.stringify(payload).length > MAX_PAYLOAD_BYTES) {
    return json({ error: 'El detalle del evento supera el tamaño permitido.' }, 413)
  }

  const { data: event, error: eventError } = await admin.from('agent_events').insert({ session_id: sessionId, agent_id: agentId, event_type: eventType, task_id: taskId, message, payload }).select('id, session_id, sequence_no, agent_id, event_type, task_id, message, payload, created_at').single()
  if (eventError || !event) return json({ error: eventError?.message ?? 'No se pudo registrar el evento.' }, 500)
  if (status) {
    const { error: snapshotError } = await admin.from('agent_snapshots').upsert({ session_id: sessionId, agent_id: agentId, status, task_id: taskId, message, payload, updated_at: new Date().toISOString() })
    if (snapshotError) return json({ error: snapshotError.message }, 500)
  }
  return json({ ok: true, event }, 201)
})
