import { activityExamples } from './lib/activityExamples'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  activityRuntime,
  createInitialResponse,
  evaluateActivityResponse,
  isResponseComplete,
} from './lib/activityEngine'
import type { Activity, ActivityDetails, ActivityResponse, ActivityType, ChoiceOption, FillBlankSlot, SpotErrorSegment, MarkWordsToken, GridCheckRow, GridCheckColumn, VennZone, VennItem, MatchingPair, ScenarioOption, ScenarioStage, SortingItem } from './lib/activityEngine'
import {
  assignSortingCategory,
  buildCloudSubmitPayload,
  buildMarkWordsInteractiveSegments,
  clearFillBlanksSlot,
  cloudActivityRowToStudentActivity,
  getFillBlanksBankChips,
  getMultiSelectOptionId,
  getSimpleChoiceDisplayOptions,
  isScenarioOptionSelected,
  moveOrderingStepInList,
  omitQuestionFromResponses,
  resolveSelectedScenarioOption,
  selectFillBlanksWord,
  selectMatchingRight,
  selectScenarioOption,
  selectSimpleChoiceResponse,
  selectSpotErrorSegment,
  toggleGridCheckCell,
  toggleMarkWordToken,
  toggleMultiSelectOption,
  toggleVennItemZone,
} from './lib/studentPlayContract'
import { canAccessPanel, createTeacherProfile, getProfile } from './lib/auth'
import type { Profile } from './lib/auth'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import {
  enqueueSyncItemDurable,
  extractEntityKey,
  isSyncItemReadyForRetry,
  isTeacherSyncKind,
  markSyncItemFailedDurable,
  readOwnedTeacherSyncQueue,
  readStudentSyncQueue,
  readSyncQueue,
  removeAttemptSyncItems,
  removeSyncItemDurable,
  removeSyncItemsForEntityIfNotNewer,
  syncQueueChangedEvent,
  updateSyncItemPayload,
  type EnqueueSyncOptions,
  type SyncKind,
  type SyncQueueItem,
} from './lib/sync'
import {
  classifyGuestJoinOrStatusFailure,
  classifyGuestSubmitFailure,
  parseGuestFunctionResponse,
  resolveStudentReceiptEntries,
} from './lib/studentSubmission'
import { detectContentCompatibility, OFFICIAL_IMPORT_PROMPT, type ContentImportDocument, type ContentImportDocumentV1, type ContentImportResultV2, type ContentImportResultV1, type ActivityNeedingRepair, parseContentImport } from './lib/contentImport'
import {
  buildLocalEvalueduV1FromMarkdown,
  convertDocumentsInBrowser,
  DOCUMENT_ACCEPT_ATTR,
  isSupportedDocumentFilename,
  MAX_BROWSER_DOCUMENT_BYTES,
} from './lib/documentConverter'
import { pickFilesFromGoogleDrive } from './lib/googleDrivePicker'
import { TRUE_FALSE_LIMITS, validateTrueFalseDefinition } from './lib/activities/trueFalse'
import { SINGLE_CHOICE_LIMITS, validateSingleChoiceDefinition } from './lib/activities/singleChoice'
import { MULTI_SELECT_LIMITS, validateMultiSelectDefinition } from './lib/activities/multiSelect'
import { FILL_BLANKS_LIMITS, parseTextWithBlanks, scrambleWordBank, validateFillBlanksDefinition } from './lib/activities/fillBlanks'
import { SPOT_ERROR_LIMITS, validateSpotErrorDefinition } from './lib/activities/spotError'
import { MARK_WORDS_LIMITS, parseMarkWordsText, validateMarkWordsDefinition } from './lib/activities/markWords'
import { GRID_CHECK_LIMITS, validateGridCheckActivity } from './lib/activities/gridCheck'
import { VENN_DIAGRAM_LIMITS, validateVennDiagramActivity } from './lib/activities/vennDiagram'
import { SHORT_ANSWER_LIMITS, validateShortAnswerActivity } from './lib/activities/shortAnswer'
import { MATCHING_LIMITS, scrambleRightOptions, validateMatchingDefinition } from './lib/activities/matching'
import { SORTING_LIMITS, scrambleSortingItems, validateSortingDefinition } from './lib/activities/sorting'
import { ORDERING_LIMITS, scrambleOrderingSteps, validateOrderingDefinition } from './lib/activities/ordering'
import { SCENARIO_LIMITS, validateScenarioDefinition } from './lib/activities/scenario'
import {
  IconSun, IconMoon, IconHome, IconContent, IconProposals, IconRooms,
  IconResults, IconUsers, IconAudit, IconTeacher, IconStudent, IconAdmin,
  IconArrowRight, IconHelp, IconTrueFalse, IconSingleChoice, IconMultiSelect, IconFillBlanks, IconSpotError, IconMarkWords, IconGridCheck, IconVennDiagram, IconShortAnswer, IconMatching,
  IconSorting, IconOrdering, IconScenario, IconSparkMascot
} from './lib/icons'
import { TeacherAssistantWidget } from './components/TeacherAssistantWidget'
import {
  canShowTeacherAssistant,
  invokeTeacherHelpAssistant,
  type VaultActionTarget,
} from './lib/helpAssistant'

type Role = 'admin' | 'teacher' | 'student'
type View = 'overview' | 'content' | 'proposals' | 'rooms' | 'results' | 'play' | 'adminUsers' | 'adminAudit'

type ContentConcept = { id: string; name: string; definition: string; example: string }
type ContentSituation = { id: string; title: string; context: string; decision: string; consequence: string }
type EvaluationTemplate = {
  id: string
  title: string
  subject: string
  description: string
  objective: string
  competency: string
  difficulty: 'Inicial' | 'Intermedio' | 'Avanzado'
  concepts: ContentConcept[]
  situations: ContentSituation[]
  processSteps: string[]
  categories: string[]
  status: 'draft' | 'accepted'
  updatedAt: string
  source?: 'manual' | 'json'
  schemaVersion?: number
}

type RoomStatus = 'draft' | 'ready' | 'waiting' | 'active' | 'finished' | 'archived'
type RoomSettings = { name: string; instructions: string; activityIds: string[]; questionCount: number; limit: number; time: number | null; scorePerQuestion: number; shuffleQuestions: boolean; allowBack: boolean }
type Room = RoomSettings & { id: string; code: string; activities: string[]; status: RoomStatus; createdAt: string; startedAt?: string; finishedAt?: string; archivedAt?: string }
type AttemptAnswer = { index: number; activityId: string; occurrenceId?: string; activityTitle: string; activityType: ActivityType; response: string; status: 'answered' | 'omitted'; correct: boolean | null; score: number; timeSeconds: number; hint?: string; explanation?: string }
type AttemptEvent = { type: 'joined' | 'answer_submitted' | 'omitted' | 'navigated_back' | 'finished' | 'timeout'; at: string; detail?: string }
type StudentAttempt = { id: string; roomId: string; roomName: string; roomCode: string; studentName: string; startedAt: string; finishedAt: string; status: 'completed' | 'timeout'; totalQuestions: number; answeredCount: number; omittedCount: number; correctCount: number; score: number; maxScore: number; answers: AttemptAnswer[]; events: AttemptEvent[] }
export type StudentSubmissionStatus = 'working' | 'submitting' | 'confirmed' | 'pending_sync' | 'rejected'

type StudentSessionSnapshot = {
  studentName: string
  roomCode: string
  room: Room
  participantId: string
  guestToken: string
  questionIds: string[]
  occurrenceIds?: string[]
  responses: Record<number, ActivityResponse>
  answerTimes: Record<number, number>
  startedAt: string
  events: AttemptEvent[]
  finished: boolean
  playIndex: number
  submitted: boolean
  submissionStatus?: StudentSubmissionStatus
  logicalAttemptId?: string
  finishedAt?: string
  finishReason?: 'completed' | 'timeout'
  attemptRecord?: StudentAttempt | null
  serverAttemptId?: string | null
  submissionError?: string | null
  durableBackupOk?: boolean
}
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

const studentSessionStorageKey = 'edueval-student-session'

const allowedPanelViews: Record<'teacher' | 'admin', View[]> = {
  teacher: ['overview', 'content', 'proposals', 'rooms', 'results'],
  admin: ['overview', 'adminUsers', 'adminAudit'],
}

const types: Record<ActivityType, { label: string; icon: React.ReactNode; description: string }> = {
  trueFalse: { label: 'Falso / verdadero', icon: <IconTrueFalse size={18} />, description: 'Comprueba una afirmación en un clic.' },
  singleChoice: { label: 'Selección única', icon: <IconSingleChoice size={18} />, description: 'Una sola opción es correcta.' },
  multiSelect: { label: 'Selección de opción múltiple', icon: <IconMultiSelect size={18} />, description: 'Dos o más opciones son correctas.' },
  fillBlanks: { label: 'Completar espacios', icon: <IconFillBlanks size={18} />, description: 'Completa un texto con fichas del banco.' },
  spotError: { label: 'Detección del error', icon: <IconSpotError size={18} />, description: 'Identifica el fragmento que contiene el error.' },
  markWords: { label: 'Marcar palabras clave', icon: <IconMarkWords size={18} />, description: 'Resalta con un toque los términos clave en el texto.' },
  gridCheck: { label: 'Matriz de doble entrada', icon: <IconGridCheck size={18} />, description: 'Compara conceptos contra criterios en una tabla de cotejo.' },
  vennDiagram: { label: 'Diagrama de Venn', icon: <IconVennDiagram size={18} />, description: 'Compara y contrasta conceptos e intersecciones.' },
  shortAnswer: { label: 'Respuesta corta', icon: <IconShortAnswer size={18} />, description: 'Escribe el término conceptual exacto sin opciones visibles.' },
  matching: { label: 'Asociación', icon: <IconMatching size={18} />, description: 'Relaciona conceptos y definiciones.' },
  sorting: { label: 'Clasificación', icon: <IconSorting size={18} />, description: 'Arrastra elementos a su categoría.' },
  ordering: { label: 'Ordenamiento', icon: <IconOrdering size={18} />, description: 'Ordena los pasos de un proceso.' },
  scenario: { label: 'Escenario de decisiones', icon: <IconScenario size={18} />, description: 'Elige una respuesta ante una situación real.' },
}

const initialActivities = activityExamples

const initialRooms: Room[] = [{ id: 'r1', name: 'Diagnóstico 1 · Convivencia', instructions: 'Responde con calma y revisa tu razonamiento.', activityIds: ['a2', 'a6', 'a1'], questionCount: 3, limit: 24, time: null, scorePerQuestion: 10, shuffleQuestions: false, allowBack: true, code: 'ECO-274', activities: ['a2', 'a6', 'a1'], status: 'active', createdAt: '2026-10-20T08:00:00.000Z', startedAt: '2026-10-20T08:15:00.000Z' }]

function normalizeRoom(room: Partial<Room>): Room {
  const activities = room.activities ?? room.activityIds ?? []
  const legacyStatus = room.status === ('closed' as RoomStatus) ? 'finished' : room.status
  return { id: room.id ?? `r${Date.now()}`, name: room.name ?? 'Nueva sala', instructions: room.instructions ?? 'Responde con calma y revisa tu razonamiento.', activityIds: room.activityIds ?? activities, questionCount: room.questionCount ?? (activities.length || 1), limit: room.limit ?? 30, time: room.time ?? null, scorePerQuestion: room.scorePerQuestion ?? 10, shuffleQuestions: room.shuffleQuestions ?? false, allowBack: room.allowBack ?? true, code: room.code ?? 'EDU-000', activities, status: legacyStatus ?? 'waiting', createdAt: room.createdAt ?? new Date().toISOString(), startedAt: room.startedAt, finishedAt: room.finishedAt, archivedAt: room.archivedAt }
}

type CloudTemplateRow = {
  id: string
  title: string
  subject: string
  description: string
  objective: string
  competency: string
  difficulty: EvaluationTemplate['difficulty']
  content: unknown
  status: EvaluationTemplate['status']
  updated_at: string
}

type CloudActivityRow = {
  id: string
  template_id: string | null
  type: ActivityType
  title: string
  topic: string
  difficulty: Activity['difficulty']
  prompt: string
  options: unknown
  answer: unknown
  feedback: string
  details: unknown
  status: Activity['status']
  updated_at?: string
}

type CloudRoomRow = {
  id: string
  owner_id: string
  name: string
  code: string
  instructions: string
  status: RoomStatus
  question_count: number
  student_limit: number
  time_minutes: number | null
  score_per_question: number
  shuffle_questions: boolean
  allow_back: boolean
  created_at: string
  started_at: string | null
  finished_at: string | null
  archived_at: string | null
}

type CloudRoomActivityRow = { room_id: string; activity_id: string; position: number }
type CloudParticipantRow = { id: string; room_id: string; display_name: string; joined_at: string; status: string }
type CloudAttemptRow = { id: string; room_id: string; participant_id: string; started_at: string; finished_at: string; status: string; total_questions: number; answered_count: number; omitted_count: number; correct_count: number; score: number; max_score: number; events: unknown }
type CloudAttemptAnswerRow = { attempt_id: string; activity_id: string | null; question_index: number; response: unknown; response_text: string | null; status: 'answered' | 'omitted'; correct: boolean | null; score: number; time_seconds: number }
export interface Institution {
  id: string
  name: string
  code: string
  planName: string
  licenseLimit: number
  activeLicenses: number
  contactName: string
  contactEmail: string
  status: 'active' | 'trial' | 'suspended'
  validUntil: string
  createdAt: string
  stats: {
    totalEvaluations: number
    activeTeachersPercent: number
  }
}

type AdminUser = { id: string; email: string; displayName: string; role: 'admin' | 'teacher'; roles: ('admin' | 'teacher')[]; status: string; createdAt: string; lastSignInAt: string | null }
type AdminRoom = { id: string; name: string; code: string; status: RoomStatus; questionCount: number; limit: number; ownerName: string; activities: { id: string; title: string; type: ActivityType; position: number }[]; createdAt: string }
type AdminAuditEvent = { id: string; eventType: string; actorName: string; roomName: string; createdAt: string; metadata: unknown }
type AdminSnapshot = { loadedAt: string; users: AdminUser[]; rooms: AdminRoom[]; attempts: StudentAttempt[]; auditEvents: AdminAuditEvent[]; metrics: { users: number; rooms: number; publishedActivities: number; templates: number; attempts: number } }

type CloudTemplateContent = Pick<EvaluationTemplate, 'concepts' | 'situations' | 'processSteps' | 'categories'> & { source?: EvaluationTemplate['source']; schemaVersion?: number }

function isCloudId(value: string | undefined): value is string {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))
}

export function sanitizeCsvCell(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }
  const str = value == null ? '' : String(value)
  if (/^[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/.test(str) || /^[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/.test(str.trimStart())) {
    return `'${str}`
  }
  return str
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function stringOrArray(value: unknown): string | string[] {
  if (typeof value === 'string') return value
  return stringArray(value)
}

function cloudTemplateToLocal(row: CloudTemplateRow): EvaluationTemplate {
  const content = (isRecord(row.content) ? row.content : {}) as Partial<CloudTemplateContent>
  return {
    id: row.id,
    title: row.title,
    subject: row.subject,
    description: row.description,
    objective: row.objective,
    competency: row.competency,
    difficulty: row.difficulty,
    concepts: Array.isArray(content.concepts) ? content.concepts : [],
    situations: Array.isArray(content.situations) ? content.situations : [],
    processSteps: stringArray(content.processSteps),
    categories: stringArray(content.categories),
    status: row.status,
    updatedAt: row.updated_at,
    source: content.source,
    schemaVersion: typeof content.schemaVersion === 'number' ? content.schemaVersion : undefined,
  }
}

function cloudActivityToLocal(row: CloudActivityRow): Activity {
  return cloudActivityRowToStudentActivity(row as unknown as Record<string, unknown>)
}

function mergeCloudItems<T extends { id: string; updatedAt?: string }>(
  current: T[],
  incoming: T[],
  options?: { pendingIds?: ReadonlySet<string> }
): T[] {
  const currentMap = new Map(current.map((item) => [item.id, item]))
  const pendingIds = options?.pendingIds
  const merged = incoming.map((inc) => {
    const local = currentMap.get(inc.id)
    if (!local) return inc

    if (pendingIds?.has(inc.id)) {
      return local
    }

    const localMs = typeof local.updatedAt === 'string' ? Date.parse(local.updatedAt) : Number.NaN
    const incMs = typeof inc.updatedAt === 'string' ? Date.parse(inc.updatedAt) : Number.NaN
    if (Number.isFinite(localMs) && Number.isFinite(incMs) && localMs > incMs) {
      return local
    }
    if (Number.isFinite(localMs) && !Number.isFinite(incMs)) {
      return local
    }

    if (typeof local === 'object' && 'status' in local && typeof inc === 'object' && 'status' in inc) {
      const localStatus = (local as { status: unknown }).status
      const incStatus = (inc as { status: unknown }).status
      // Si el docente ya aprobó la actividad en este dispositivo y la respuesta remota aún dice 'pending',
      // mantener 'published' para que no revierta su estado ante latencia de red.
      if (localStatus === 'published' && incStatus === 'pending') {
        return { ...inc, status: 'published' }
      }
    }
    return inc
  })
  return [...merged, ...current.filter((item) => !isCloudId(item.id))]
}

function cloudRoomToLocal(row: CloudRoomRow, relationRows: CloudRoomActivityRow[] = []): Room {
  const activities = relationRows
    .filter((relation) => relation.room_id === row.id)
    .sort((left, right) => left.position - right.position)
    .map((relation) => relation.activity_id)
  return normalizeRoom({
    id: row.id,
    name: row.name,
    code: row.code,
    instructions: row.instructions,
    activityIds: activities,
    activities,
    questionCount: row.question_count,
    limit: row.student_limit,
    time: row.time_minutes,
    scorePerQuestion: row.score_per_question,
    shuffleQuestions: row.shuffle_questions,
    allowBack: row.allow_back,
    status: row.status,
    createdAt: row.created_at,
    startedAt: row.started_at ?? undefined,
    finishedAt: row.finished_at ?? undefined,
    archivedAt: row.archived_at ?? undefined,
  })
}

function patchRoomFromRealtime(room: Room, row: unknown): Room {
  if (!isRecord(row)) return room
  return normalizeRoom({
    ...room,
    name: typeof row.name === 'string' ? row.name : room.name,
    code: typeof row.code === 'string' ? row.code : room.code,
    instructions: typeof row.instructions === 'string' ? row.instructions : room.instructions,
    status: typeof row.status === 'string' ? row.status as RoomStatus : room.status,
    questionCount: typeof row.question_count === 'number' ? row.question_count : room.questionCount,
    limit: typeof row.student_limit === 'number' ? row.student_limit : room.limit,
    time: typeof row.time_minutes === 'number' || row.time_minutes === null ? row.time_minutes : room.time,
    scorePerQuestion: typeof row.score_per_question === 'number' ? row.score_per_question : room.scorePerQuestion,
    shuffleQuestions: typeof row.shuffle_questions === 'boolean' ? row.shuffle_questions : room.shuffleQuestions,
    allowBack: typeof row.allow_back === 'boolean' ? row.allow_back : room.allowBack,
    createdAt: typeof row.created_at === 'string' ? row.created_at : room.createdAt,
    startedAt: row.started_at === null ? undefined : typeof row.started_at === 'string' ? row.started_at : room.startedAt,
    finishedAt: row.finished_at === null ? undefined : typeof row.finished_at === 'string' ? row.finished_at : room.finishedAt,
    archivedAt: row.archived_at === null ? undefined : typeof row.archived_at === 'string' ? row.archived_at : room.archivedAt,
  })
}

function cloudAttemptToLocal(row: CloudAttemptRow, participant: CloudParticipantRow | undefined, room: Room | undefined, answers: CloudAttemptAnswerRow[], activityById: Map<string, Activity>): StudentAttempt | null {
  if (!participant || !room) return null
  const attemptAnswers: AttemptAnswer[] = answers.map((answer) => {
    const activity = answer.activity_id ? activityById.get(answer.activity_id) : undefined
    const responseValue = isRecord(answer.response) && typeof answer.response.value === 'string' ? answer.response.value : answer.response_text ?? ''
    return { index: answer.question_index, activityId: answer.activity_id ?? '', activityTitle: activity?.title ?? 'Actividad', activityType: activity?.type ?? 'singleChoice', response: responseValue, status: answer.status, correct: answer.correct, score: Number(answer.score ?? 0), timeSeconds: Number(answer.time_seconds ?? 0) }
  })
  const status = row.status === 'timeout' ? 'timeout' : 'completed'
  return { id: row.id, roomId: row.room_id, roomName: room.name, roomCode: room.code, studentName: participant.display_name, startedAt: row.started_at, finishedAt: row.finished_at, status, totalQuestions: row.total_questions, answeredCount: row.answered_count, omittedCount: row.omitted_count, correctCount: row.correct_count, score: Number(row.score ?? 0), maxScore: Number(row.max_score ?? 0), answers: attemptAnswers, events: Array.isArray(row.events) ? row.events as AttemptEvent[] : [] }
}

async function functionErrorMessage(error: unknown, data: unknown, fallback: string): Promise<string> {
  if (isRecord(data)) {
    if (typeof data.error === 'string') return data.error
    if (typeof data.message === 'string') return data.message
  }
  if (isRecord(error) && error.context instanceof Response) {
    try {
      const payload = await error.context.clone().json() as unknown
      if (isRecord(payload)) {
        if (typeof payload.error === 'string') return payload.error
        if (typeof payload.message === 'string') return payload.message
      }
    } catch { /* Keep the friendly fallback when the function response is not JSON. */ }
    if (error.context.status === 401) return 'Tu sesión expiró. Cierra sesión y vuelve a ingresar.'
    if (error.context.status === 403) return 'No tienes permisos de administrador para realizar esta acción.'
  }
  return fallback
}

function buildStudentAttemptRecord(params: {
  attemptId: string
  room: Room
  studentName: string
  questionIds: string[]
  occurrenceIds?: string[]
  activities: Activity[]
  responses: Record<number, ActivityResponse>
  answerTimes: Record<number, number>
  startedAt: string
  finishedAt: string
  status: 'completed' | 'timeout'
  events: AttemptEvent[]
}): StudentAttempt {
  const activityIds = params.questionIds.length ? params.questionIds : params.room.activities
  const answerRows: AttemptAnswer[] = activityIds.map((activityId, index) => {
    const activity = params.activities.find((item) => item.id === activityId)
    const response = params.responses[index]
    const evaluated = activity
      ? evaluateActivityResponse(activity, response, params.room.scorePerQuestion)
      : { response: '', status: 'omitted' as const, correct: null, score: 0 }
    const occurrenceId = params.occurrenceIds?.[index] || undefined
    const activityMeta = activity?.type === 'trueFalse'
      ? { hint: evaluated.status === 'answered' ? (activity.details?.trueFalse?.hint ?? activity.feedback) : '', explanation: activity.details?.trueFalse?.explanation ?? '' }
      : activity?.type === 'singleChoice'
        ? { hint: evaluated.status === 'answered' ? (activity.details?.singleChoice?.hint ?? activity.feedback) : '', explanation: activity.details?.singleChoice?.explanation ?? '' }
        : activity?.type === 'matching'
          ? { hint: evaluated.status === 'answered' ? (activity.details?.matching?.hint ?? activity.feedback) : '', explanation: activity.details?.matching?.explanation ?? '' }
          : activity?.type === 'sorting'
            ? { hint: evaluated.status === 'answered' ? (activity.details?.sorting?.hint ?? activity.feedback) : '', explanation: activity.details?.sorting?.explanation ?? '' }
            : activity?.type === 'ordering'
              ? { hint: evaluated.status === 'answered' ? (activity.details?.ordering?.hint ?? activity.feedback) : '', explanation: activity.details?.ordering?.explanation ?? '' }
              : activity?.type === 'scenario'
                ? { hint: evaluated.status === 'answered' ? (activity.details?.scenario?.hint ?? activity.feedback) : '', explanation: activity.details?.scenario?.explanation ?? '' }
                : {}
    return {
      index,
      activityId,
      occurrenceId,
      activityTitle: activity?.title ?? 'Actividad eliminada',
      activityType: activity?.type ?? 'singleChoice',
      ...evaluated,
      ...activityMeta,
      timeSeconds: params.answerTimes[index] ?? 0,
    }
  })

  return {
    id: params.attemptId,
    roomId: params.room.id,
    roomName: params.room.name,
    roomCode: params.room.code,
    studentName: params.studentName.trim(),
    startedAt: params.startedAt || params.finishedAt,
    finishedAt: params.finishedAt,
    status: params.status,
    totalQuestions: answerRows.length,
    answeredCount: answerRows.filter((answer) => answer.status === 'answered').length,
    omittedCount: answerRows.filter((answer) => answer.status === 'omitted').length,
    correctCount: answerRows.filter((answer) => answer.correct === true).length,
    score: answerRows.reduce((total, answer) => total + answer.score, 0),
    maxScore: answerRows.length * params.room.scorePerQuestion,
    answers: answerRows,
    events: params.events,
  }
}

function removeStudentAttemptGuardKey(roomId: string, name: string) {
  try {
    const key = studentAttemptKey(roomId, name)
    const storedKeys = readStorage<string[]>('edueval-attempts', [])
    localStorage.setItem('edueval-attempts', JSON.stringify(storedKeys.filter((k) => k !== key)))
  } catch {
    // Ignorar error de almacenamiento al limpiar clave de bloqueo
  }
}

function buildLocalActivitiesSnapshot(
  activityIds: readonly string[],
  activitiesList: readonly Activity[],
  existingSnapshot?: Record<string, Activity>
): Record<string, Activity> {
  const snapshot: Record<string, Activity> = {}
  for (const id of activityIds) {
    if (isCloudId(id) || snapshot[id]) continue
    const found = activitiesList.find((item) => item.id === id) ?? existingSnapshot?.[id]
    if (found) snapshot[id] = found
  }
  return snapshot
}

function roleFromUrl(): Role | null {
  if (typeof window === 'undefined') return null
  const requested = new URLSearchParams(window.location.search).get('panel')
  return requested === 'teacher' || requested === 'student' || requested === 'admin' ? requested : null
}

function panelUrl(nextRole: Role) {
  const url = new URL(window.location.href)
  url.search = ''
  url.searchParams.set('panel', nextRole)
  url.hash = ''
  return `${url.pathname}${url.search}`
}

function hasInviteLink() {
  if (typeof window === 'undefined') return false
  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return search.get('type') === 'invite' || hash.get('type') === 'invite'
}

function hasPasswordRecoveryLink() {
  if (typeof window === 'undefined') return false
  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return search.get('type') === 'recovery' || search.get('reset') === 'password' || hash.get('type') === 'recovery'
}

function getAppOrigin(): string {
  if (typeof window !== 'undefined' && window.location.origin) {
    const base = window.location.pathname.startsWith('/EvaluEdu') ? '/EvaluEdu' : ''
    return `${window.location.origin}${base}`
  }
  return (import.meta.env.VITE_PUBLIC_APP_URL?.trim() || 'https://elmeryaletorrez-alt.github.io/EvaluEdu').replace(/\/$/, '')
}

const FEEDBACK_EMAIL = 'elmeryaletorrez@gmail.com'

function authRedirectUrl(role: Role, flow: 'recovery' | 'invite' = 'recovery') {
  const origin = getAppOrigin()
  const url = new URL(origin.endsWith('/') ? origin : `${origin}/`)
  url.searchParams.set('panel', role)
  if (flow === 'invite') url.searchParams.set('type', 'invite')
  return url.toString()
}

function App() {
  const initialRole = roleFromUrl()
  const [role, setRole] = useState<Role>(() => initialRole ?? 'teacher')
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = readStorage<'light' | 'dark' | null>('evaluedu-theme', null)
    if (saved === 'light' || saved === 'dark') return saved
    return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    try { localStorage.setItem('evaluedu-theme', JSON.stringify(theme)) } catch {}
  }, [theme])
  const toggleTheme = () => setTheme((current) => current === 'light' ? 'dark' : 'light')
  const [view, setView] = useState<View>('overview')
  const [activities, setActivities] = useState<Activity[]>(() => readStorage('edueval-activities', initialActivities))
  const [rooms, setRooms] = useState<Room[]>(() => readStorage<Partial<Room>[]>('edueval-rooms', initialRooms).map(normalizeRoom))
  const [templates, setTemplates] = useState<EvaluationTemplate[]>(() => readStorage('edueval-templates', []))
  const [toast, setToast] = useState('')
  const [selectedActivity, setSelectedActivity] = useState<Activity | null>(null)
  const [previewingStudentActivity, setPreviewingStudentActivity] = useState<Activity | null>(null)
  const [studentName, setStudentName] = useState('')
  const [roomCode, setRoomCode] = useState('')
  const [studentRoom, setStudentRoom] = useState<Room | null>(null)
  const [studentParticipantId, setStudentParticipantId] = useState<string | null>(() => readSessionStorage('edueval-student-participant-id'))
  const [studentGuestToken, setStudentGuestToken] = useState<string | null>(() => readSessionStorage('edueval-student-guest-token'))
  const [studentQuestionIds, setStudentQuestionIds] = useState<string[]>([])
  const [studentOccurrenceIds, setStudentOccurrenceIds] = useState<string[]>([])
  const [studentResponses, setStudentResponses] = useState<Record<number, ActivityResponse>>({})
  const [studentAnswerTimes, setStudentAnswerTimes] = useState<Record<number, number>>({})
  const [studentStartedAt, setStudentStartedAt] = useState('')
  const [studentQuestionStartedAt, setStudentQuestionStartedAt] = useState(Date.now())
  const [studentEvents, setStudentEvents] = useState<AttemptEvent[]>([])
  const [studentFinished, setStudentFinished] = useState(false)
  const [studentSubmissionStatus, setStudentSubmissionStatus] = useState<StudentSubmissionStatus>('working')
  const [studentSubmissionError, setStudentSubmissionError] = useState<string | null>(null)
  const [studentDurableBackupOk, setStudentDurableBackupOk] = useState(true)
  const [studentBackupError, setStudentBackupError] = useState<string | null>(null)
  const [studentLogicalAttemptId, setStudentLogicalAttemptId] = useState('')
  const [studentFinishedAt, setStudentFinishedAt] = useState<string | null>(null)
  const [studentFinishReason, setStudentFinishReason] = useState<'completed' | 'timeout' | null>(null)
  const [studentServerAttemptId, setStudentServerAttemptId] = useState<string | null>(null)
  const [playIndex, setPlayIndex] = useState(0)
  const [submitted, setSubmitted] = useState(false)
  const [hasChosenRole, setHasChosenRole] = useState(() => Boolean(initialRole))
  const [inviteFlow, setInviteFlow] = useState(() => hasInviteLink())
  const [passwordRecoveryFlow, setPasswordRecoveryFlow] = useState(() => hasPasswordRecoveryLink())
  const [authChecked, setAuthChecked] = useState(!isSupabaseConfigured)
  const [authSession, setAuthSession] = useState<Session | null>(null)
  const [authProfile, setAuthProfile] = useState<Profile | null>(null)
  const [authProfileError, setAuthProfileError] = useState<string | null>(null)
  const [authProfileChecked, setAuthProfileChecked] = useState(!isSupabaseConfigured)
  const [attempts, setAttempts] = useState<StudentAttempt[]>(() => readStorage('edueval-attempt-records', []))
  const [adminSnapshot, setAdminSnapshot] = useState<AdminSnapshot | null>(null)
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>(() => readSyncQueue())
  const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine)
  const [syncing, setSyncing] = useState(false)
  const [studentSyncing, setStudentSyncing] = useState(false)
  const [lastSyncedAt, setLastSyncedAt] = useState(() => readStorage('edueval-last-sync', ''))
  const syncingRef = useRef(false)
  const studentSyncingRef = useRef(false)
  const finishingAttemptRef = useRef(false)
  const inFlightAttemptKeysRef = useRef<Set<string>>(new Set())
  const activeStudentSessionRef = useRef<{ roomId: string; participantId: string | null } | null>(null)
  const studentPollingBlockedUntilRef = useRef(0)
  const studentPollingDisabledRef = useRef(false)
  const studentAutoFlushBlockedUntilRef = useRef(0)
  const lastMonotonicMsRef = useRef(0)
  const entityRevisionRef = useRef<Map<string, number>>(new Map())
  const inFlightUpdateAbortRef = useRef<Map<string, AbortController>>(new Map())
  activeStudentSessionRef.current = studentRoom ? { roomId: studentRoom.id, participantId: studentParticipantId } : null
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)
  const [appUpdateAvailable, setAppUpdateAvailable] = useState(false)
  const [showPasswordChange, setShowPasswordChange] = useState(false)
  const [showHelpModal, setShowHelpModal] = useState(false)
  const [assistantOpenSignal, setAssistantOpenSignal] = useState(0)
  const [assistantCloseSignal, setAssistantCloseSignal] = useState(0)
  const [showFeedbackModal, setShowFeedbackModal] = useState(false)
  const [currentDate, setCurrentDate] = useState(() => new Date())
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [editingActivity, setEditingActivity] = useState<Activity | null>(null)
  const [preselectedRoomActivityIds, setPreselectedRoomActivityIds] = useState<string[] | null>(null)
  const [lastStudentAttempt, setLastStudentAttempt] = useState<StudentAttempt | null>(null)
  const [adminScope, setAdminScope] = useState<'superadmin' | 'institution'>('superadmin')
  const [institutions, setInstitutions] = useState<Institution[]>(() => readStorage('edueval-institutions', initialInstitutions))
  const [activeInstitutionId, setActiveInstitutionId] = useState<string>('inst-san-simon')
  const [institutionTeachers, setInstitutionTeachers] = useState<Record<string, AdminUser[]>>(() => ({
    'inst-san-simon': demoInstitutionTeachers,
  }))

  useEffect(() => { try { localStorage.setItem('edueval-institutions', JSON.stringify(institutions)) } catch {} }, [institutions])
  const activeInstitution = institutions.find((i) => i.id === activeInstitutionId) || institutions[0] || initialInstitutions[0]
  const currentTeachers = institutionTeachers[activeInstitution.id] || []

  useEffect(() => { try { localStorage.setItem('edueval-activities', JSON.stringify(activities)) } catch {} }, [activities])
  useEffect(() => { try { localStorage.setItem('edueval-rooms', JSON.stringify(rooms)) } catch {} }, [rooms])
  useEffect(() => { try { localStorage.setItem('edueval-templates', JSON.stringify(templates)) } catch {} }, [templates])
  useEffect(() => { try { localStorage.setItem('edueval-attempt-records', JSON.stringify(attempts)) } catch {} }, [attempts])
  useEffect(() => {
    const refreshQueue = () => setSyncQueue(readSyncQueue())
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener(syncQueueChangedEvent, refreshQueue)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener(syncQueueChangedEvent, refreshQueue)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])
  useEffect(() => {
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }
    const handleInstalled = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', handleInstallPrompt)
    window.addEventListener('appinstalled', handleInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])

  // Auto-actualización segura cuando llega una nueva versión del Service Worker
  useEffect(() => {
    const handleUpdateReady = () => {
      const isStudentTakingExam = role === 'student' && Boolean(studentRoom) && !studentFinished
      const hasActiveModal =
        showHelpModal ||
        showPasswordChange ||
        showFeedbackModal ||
        Boolean(editingActivity) ||
        Boolean(selectedActivity) ||
        Boolean(previewingStudentActivity) ||
        (typeof document !== 'undefined' && Boolean(document.querySelector('.modal-backdrop')))

      if (isStudentTakingExam || hasActiveModal) {
        setAppUpdateAvailable(true)
        return
      }

      // Evitar cualquier recarga repetida dentro de una ventana de 15 segundos
      try {
        const lastReloadRaw = window.sessionStorage.getItem('evaluedu-sw-auto-reloaded-at')
        const lastReloadMs = lastReloadRaw ? Number(lastReloadRaw) : 0
        if (Number.isFinite(lastReloadMs) && Date.now() - lastReloadMs < 15_000) {
          setAppUpdateAvailable(true)
          return
        }
        window.sessionStorage.setItem('evaluedu-sw-auto-reloaded-at', String(Date.now()))
      } catch {
        // Si sessionStorage no está disponible, mostrar banner en lugar de recargar a ciegas
        setAppUpdateAvailable(true)
        return
      }
      window.location.reload()
    }

    window.addEventListener('evaluedu-app-update-ready', handleUpdateReady)
    return () => window.removeEventListener('evaluedu-app-update-ready', handleUpdateReady)
  }, [
    role,
    studentRoom,
    studentFinished,
    showHelpModal,
    showPasswordChange,
    showFeedbackModal,
    editingActivity,
    selectedActivity,
    previewingStudentActivity,
  ])
  useEffect(() => { if (toast) { const timer = window.setTimeout(() => setToast(''), 2600); return () => window.clearTimeout(timer) } }, [toast])
  useEffect(() => {
    const timer = window.setInterval(() => setCurrentDate(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    const snapshot = readSessionJson<StudentSessionSnapshot>(studentSessionStorageKey)
    if (role !== 'student' || !snapshot?.room || !snapshot.participantId || !snapshot.guestToken) return
    let mounted = true
    const restoreStudentSession = async () => {
      let restoredRoom = snapshot.room
      let restoredQuestionIds = snapshot.questionIds ?? []
      let restoredOccurrenceIds = snapshot.occurrenceIds ?? []
      let restoredFinished = Boolean(snapshot.finished)
      let restoredLogicalAttemptId = snapshot.logicalAttemptId || `attempt-${restoredRoom.id}-${snapshot.participantId}`
      let restoredFinishedAt = snapshot.finishedAt ?? snapshot.attemptRecord?.finishedAt ?? null
      let restoredFinishReason: 'completed' | 'timeout' | null =
        snapshot.finishReason ?? (snapshot.attemptRecord?.status === 'timeout' ? 'timeout' : restoredFinished ? 'completed' : null)
      let restoredServerAttemptId = snapshot.serverAttemptId?.trim() || null
      let restoredSubmissionError = snapshot.submissionError ?? null
      let restoredDurableBackupOk = snapshot.durableBackupOk ?? true
      let restoredBackupError: string | null = restoredDurableBackupOk ? null : 'El respaldo automático en este dispositivo no estuvo disponible.'
      let restoredAttempt: StudentAttempt | null = snapshot.attemptRecord ?? null
      let resolvedStatus: StudentSubmissionStatus = 'working'

      const buildDeterministicAttempt = (forcedId?: string) => {
        if (restoredAttempt) {
          return forcedId ? { ...restoredAttempt, id: forcedId } : restoredAttempt
        }
        const effectiveFinishTime = restoredFinishedAt || snapshot.startedAt || new Date().toISOString()
        const effectiveReason = restoredFinishReason ?? 'completed'
        return buildStudentAttemptRecord({
          attemptId: forcedId || restoredServerAttemptId || restoredLogicalAttemptId,
          room: restoredRoom,
          studentName: snapshot.studentName,
          questionIds: restoredQuestionIds,
          occurrenceIds: restoredOccurrenceIds,
          activities,
          responses: snapshot.responses ?? {},
          answerTimes: snapshot.answerTimes ?? {},
          startedAt: snapshot.startedAt,
          finishedAt: effectiveFinishTime,
          status: effectiveReason,
          events: snapshot.events ?? [],
        })
      }

      const ensureAttemptQueued = (attemptRec: StudentAttempt) => {
        const alreadyQueued = readStudentSyncQueue().some((item) => {
          const p = isRecord(item.payload) ? item.payload : null
          const rec = p && isRecord(p.record) ? p.record : null
          const pPart = typeof p?.participantId === 'string' ? p.participantId : typeof rec?.participantId === 'string' ? rec.participantId : null
          const pRoom = typeof p?.roomId === 'string' ? p.roomId : typeof rec?.roomId === 'string' ? rec.roomId : null
          const pLogical = typeof p?.logicalAttemptId === 'string' ? p.logicalAttemptId : typeof rec?.id === 'string' ? rec.id : 'single'
          return pPart === snapshot.participantId && (!pRoom || pRoom === restoredRoom.id) && pLogical === restoredLogicalAttemptId
        })
        if (!alreadyQueued) {
          const enqRes = enqueueSyncItemDurable('attempt', {
            record: attemptRec,
            participantId: snapshot.participantId,
            guestToken: snapshot.guestToken,
            roomId: restoredRoom.id,
            roomCode: restoredRoom.code,
            logicalAttemptId: restoredLogicalAttemptId,
            responses: snapshot.responses ?? {},
            occurrenceIds: restoredOccurrenceIds,
            enqueuedAt: attemptRec.finishedAt,
          })
          setSyncQueue(enqRes.queue)
          if (!enqRes.ok) {
            restoredDurableBackupOk = false
            restoredBackupError = enqRes.message || 'No se pudo guardar el respaldo en el almacenamiento local.'
          } else {
            restoredDurableBackupOk = true
            restoredBackupError = null
          }
        }
      }

      const reconcileWithSubmitAttempt = async (attemptRec: StudentAttempt): Promise<{
        status: StudentSubmissionStatus
        serverAttemptId: string | null
        error: string | null
      }> => {
        if (!supabase || !isCloudId(restoredRoom.id)) {
          return { status: 'confirmed', serverAttemptId: attemptRec.id, error: null }
        }
        const payload = buildCloudSubmitPayload({
          roomId: restoredRoom.id,
          roomCode: restoredRoom.code,
          participantId: snapshot.participantId,
          guestToken: snapshot.guestToken,
          activitySequence: attemptRec.answers.map((answer) => ({ activityId: answer.activityId, occurrenceId: answer.occurrenceId })),
          responses: snapshot.responses ?? {},
          answerTimes: Object.fromEntries(attemptRec.answers.map((answer, index) => [index, answer.timeSeconds])),
          startedAt: attemptRec.startedAt,
          finishedAt: attemptRec.finishedAt,
          status: attemptRec.status,
          events: attemptRec.events,
        })
        let invokeData: unknown = null
        let invokeError: unknown = null
        try {
          const res = await supabase.functions.invoke('student-room-guest', {
            body: {
              ...payload,
              attempt: {
                ...payload.attempt,
                totalQuestions: attemptRec.totalQuestions,
                answeredCount: attemptRec.answeredCount,
                omittedCount: attemptRec.omittedCount,
                correctCount: attemptRec.correctCount,
                score: attemptRec.score,
                maxScore: attemptRec.maxScore,
                answers: attemptRec.answers,
              },
            },
          })
          invokeData = res.data
          invokeError = res.error
        } catch (err) {
          invokeError = err
        }
        const rawId = isRecord(invokeData) && typeof invokeData.attemptId === 'string' ? invokeData.attemptId.trim() : ''
        const hasValidId = rawId.length > 0
        if (!invokeError && isRecord(invokeData) && invokeData.ok === true && hasValidId) {
          setIsOnline(true)
          const rm = removeAttemptSyncItems({
            participantId: snapshot.participantId,
            roomId: restoredRoom.id,
            roomCode: restoredRoom.code,
            logicalAttemptId: restoredLogicalAttemptId,
          })
          setSyncQueue(rm.queue)
          return { status: 'confirmed', serverAttemptId: rawId, error: null }
        }
        const parsedSubmit = await parseGuestFunctionResponse(
          invokeError,
          invokeData,
          'No se pudo confirmar el identificador oficial de entrega en el servidor.'
        )
        const classified = classifyGuestSubmitFailure(parsedSubmit, hasValidId)
        if (classified.outcome === 'rejected') {
          const rm = removeAttemptSyncItems({
            participantId: snapshot.participantId,
            roomId: restoredRoom.id,
            roomCode: restoredRoom.code,
            logicalAttemptId: restoredLogicalAttemptId,
          })
          setSyncQueue(rm.queue)
          removeStudentAttemptGuardKey(restoredRoom.id, snapshot.studentName)
          if (classified.httpStatus === 401 || classified.httpStatus === 403 || classified.httpStatus === 404) {
            studentPollingDisabledRef.current = true
          }
          return { status: 'rejected', serverAttemptId: null, error: classified.error }
        }
        if (classified.retryAfterSeconds) {
          studentAutoFlushBlockedUntilRef.current = Math.max(
            studentAutoFlushBlockedUntilRef.current,
            Date.now() + classified.retryAfterSeconds * 1000
          )
        }
        ensureAttemptQueued(attemptRec)
        return { status: 'pending_sync', serverAttemptId: null, error: classified.reason }
      }

      if (supabase && isCloudId(restoredRoom.id)) {
        if (restoredFinished) {
          restoredAttempt = buildDeterministicAttempt()
          if (restoredServerAttemptId) {
            resolvedStatus = 'confirmed'
            restoredAttempt = { ...restoredAttempt, id: restoredServerAttemptId }
          } else if (snapshot.submissionStatus === 'rejected') {
            resolvedStatus = 'rejected'
            studentPollingDisabledRef.current = true
          } else {
            let statusData: unknown = null
            let statusError: unknown = null
            try {
              const res = await supabase.functions.invoke('student-room-guest', {
                body: { action: 'status', code: snapshot.roomCode, participantId: snapshot.participantId, guestToken: snapshot.guestToken },
              })
              statusData = res.data
              statusError = res.error
            } catch (err) {
              statusError = err
            }
            const parsedStatus = await parseGuestFunctionResponse(
              statusError,
              statusData,
              'Sesión estudiantil recuperada del respaldo local.'
            )
            const statusOutcome = classifyGuestJoinOrStatusFailure(parsedStatus)
            if (!statusError && isRecord(statusData) && statusData.room) {
              setIsOnline(true)
              restoredRoom = patchRoomFromRealtime(restoredRoom, statusData.room)
              const statusAttemptId = typeof statusData.attemptId === 'string' ? statusData.attemptId.trim() : ''
              if (statusAttemptId) {
                restoredServerAttemptId = statusAttemptId
                restoredAttempt = { ...restoredAttempt, id: statusAttemptId }
                resolvedStatus = 'confirmed'
                const rm = removeAttemptSyncItems({
                  participantId: snapshot.participantId,
                  roomId: restoredRoom.id,
                  roomCode: restoredRoom.code,
                  logicalAttemptId: restoredLogicalAttemptId,
                })
                setSyncQueue(rm.queue)
              } else if (statusData.alreadyAttempted === true) {
                const rec = await reconcileWithSubmitAttempt(restoredAttempt)
                resolvedStatus = rec.status
                restoredServerAttemptId = rec.serverAttemptId
                restoredSubmissionError = rec.error
                if (rec.serverAttemptId) restoredAttempt = { ...restoredAttempt, id: rec.serverAttemptId }
              } else {
                resolvedStatus = 'pending_sync'
                ensureAttemptQueued(restoredAttempt)
              }
            } else if (statusOutcome === 'terminal_rejected') {
              resolvedStatus = 'rejected'
              restoredSubmissionError = parsedStatus.message
              studentPollingDisabledRef.current = true
              const rm = removeAttemptSyncItems({
                participantId: snapshot.participantId,
                roomId: restoredRoom.id,
                roomCode: restoredRoom.code,
                logicalAttemptId: restoredLogicalAttemptId,
              })
              setSyncQueue(rm.queue)
              removeStudentAttemptGuardKey(restoredRoom.id, snapshot.studentName)
            } else if (statusOutcome === 'already_attempted') {
              const rec = await reconcileWithSubmitAttempt(restoredAttempt)
              resolvedStatus = rec.status
              restoredServerAttemptId = rec.serverAttemptId
              restoredSubmissionError = rec.error
              if (rec.serverAttemptId) restoredAttempt = { ...restoredAttempt, id: rec.serverAttemptId }
            } else {
              resolvedStatus = 'pending_sync'
              ensureAttemptQueued(restoredAttempt)
              setToast('Sesión estudiantil recuperada del respaldo local.')
            }
          }
        } else {
          let joinData: unknown = null
          let joinError: unknown = null
          try {
            const res = await supabase.functions.invoke('student-room-guest', {
              body: {
                action: 'join',
                code: snapshot.roomCode,
                displayName: snapshot.studentName,
                participantId: snapshot.participantId,
                guestToken: snapshot.guestToken,
              },
            })
            joinData = res.data
            joinError = res.error
          } catch (err) {
            joinError = err
          }

          const joinOk = !joinError && isRecord(joinData) && joinData.ok === true && Boolean(joinData.room) && joinData.alreadyAttempted !== true
          if (joinOk && isRecord(joinData)) {
            if (Array.isArray(joinData.activities) && joinData.activities.length > 0) {
              const cloudActivities = joinData.activities.map((item) => cloudActivityToLocal(item as CloudActivityRow))
              setActivities((current) => mergeCloudItems(current, cloudActivities))
              if (!restoredQuestionIds || restoredQuestionIds.length === 0) {
                restoredQuestionIds = joinData.activities.map((item) => String((item as Record<string, unknown>).id))
                restoredOccurrenceIds = Array.isArray(joinData.occurrenceIds)
                  ? joinData.occurrenceIds.map((id: unknown) => String(id))
                  : joinData.activities.map((item) => {
                      const rec = item as Record<string, unknown>
                      return String(rec.occurrenceId || rec.id)
                    })
              }
            }
            setIsOnline(true)
            restoredRoom = patchRoomFromRealtime(restoredRoom, joinData.room)
            resolvedStatus = 'working'
          } else {
            const parsedJoin = await parseGuestFunctionResponse(
              joinError,
              joinData,
              'Sesión estudiantil recuperada del respaldo local.'
            )
            const joinOutcome = classifyGuestJoinOrStatusFailure(parsedJoin)
            if (joinOutcome === 'already_attempted') {
              restoredFinished = true
              restoredFinishedAt = restoredFinishedAt || new Date().toISOString()
              restoredFinishReason = restoredFinishReason ?? 'completed'
              restoredAttempt = buildDeterministicAttempt()

              let statusData: unknown = null
              let statusError: unknown = null
              try {
                const res = await supabase.functions.invoke('student-room-guest', {
                  body: { action: 'status', code: snapshot.roomCode, participantId: snapshot.participantId, guestToken: snapshot.guestToken },
                })
                statusData = res.data
                statusError = res.error
              } catch (err) {
                statusError = err
              }
              const parsedStatus = await parseGuestFunctionResponse(
                statusError,
                statusData,
                'No pudimos verificar el estado de tu entrega.'
              )
              const statusOutcome = classifyGuestJoinOrStatusFailure(parsedStatus)
              if (statusOutcome === 'terminal_rejected') {
                resolvedStatus = 'rejected'
                restoredSubmissionError = parsedStatus.message
                studentPollingDisabledRef.current = true
                const rm = removeAttemptSyncItems({
                  participantId: snapshot.participantId,
                  roomId: restoredRoom.id,
                  roomCode: restoredRoom.code,
                  logicalAttemptId: restoredLogicalAttemptId,
                })
                setSyncQueue(rm.queue)
                removeStudentAttemptGuardKey(restoredRoom.id, snapshot.studentName)
              } else {
                if (isRecord(statusData) && statusData.room) {
                  setIsOnline(true)
                  restoredRoom = patchRoomFromRealtime(restoredRoom, statusData.room)
                }
                const statusAttemptId = isRecord(statusData) && typeof statusData.attemptId === 'string' ? statusData.attemptId.trim() : ''
                if (statusAttemptId) {
                  restoredServerAttemptId = statusAttemptId
                  restoredAttempt = { ...restoredAttempt, id: statusAttemptId }
                  resolvedStatus = 'confirmed'
                  setToast('Tu participación ya había sido confirmada en el servidor docente.')
                } else {
                  const rec = await reconcileWithSubmitAttempt(restoredAttempt)
                  resolvedStatus = rec.status
                  restoredServerAttemptId = rec.serverAttemptId
                  restoredSubmissionError = rec.error
                  if (rec.serverAttemptId) restoredAttempt = { ...restoredAttempt, id: rec.serverAttemptId }
                  if (rec.status === 'confirmed') {
                    setToast('Tu participación ya había sido confirmada en el servidor docente.')
                  } else if (rec.status === 'rejected' && rec.error) {
                    setToast(rec.error)
                  }
                }
              }
            } else if (joinOutcome === 'name_conflict' || joinOutcome === 'terminal_rejected') {
              try { sessionStorage.removeItem(studentSessionStorageKey) } catch {}
              setToast(
                joinOutcome === 'name_conflict'
                  ? (parsedJoin.message || 'Ese nombre ya está en uso en la sala. Ingresa nuevamente.')
                  : (parsedJoin.message || 'Tu sesión estudiantil expiró o la sala ya no existe. Ingresa nuevamente.')
              )
              return
            } else {
              resolvedStatus = 'working'
              setToast('Sesión estudiantil recuperada del respaldo local. La sincronización se reanudará con la conexión.')
            }
          }
        }
      } else {
        if (restoredFinished) {
          restoredAttempt = buildDeterministicAttempt()
          resolvedStatus = snapshot.submissionStatus === 'rejected' ? 'rejected' : 'confirmed'
        } else {
          resolvedStatus = 'working'
        }
      }

      if (!mounted) return
      activeStudentSessionRef.current = { roomId: restoredRoom.id, participantId: snapshot.participantId }
      setStudentName(snapshot.studentName)
      setRoomCode(snapshot.roomCode)
      setStudentParticipantId(snapshot.participantId)
      setStudentGuestToken(snapshot.guestToken)
      setStudentRoom(restoredRoom)
      setStudentQuestionIds(restoredQuestionIds)
      setStudentOccurrenceIds(restoredOccurrenceIds)
      setStudentResponses(snapshot.responses ?? {})
      setStudentAnswerTimes(snapshot.answerTimes ?? {})
      setStudentStartedAt(snapshot.startedAt)
      setStudentQuestionStartedAt(Date.now())
      setStudentEvents(snapshot.events ?? [])
      setStudentFinished(restoredFinished)
      setStudentLogicalAttemptId(restoredLogicalAttemptId)
      setStudentFinishedAt(restoredFinishedAt)
      setStudentFinishReason(restoredFinishReason)
      setStudentServerAttemptId(restoredServerAttemptId)
      setStudentSubmissionError(restoredSubmissionError)
      setStudentDurableBackupOk(restoredDurableBackupOk)
      setStudentBackupError(restoredBackupError)
      setLastStudentAttempt(restoredAttempt)
      setPlayIndex(snapshot.playIndex ?? 0)
      setSubmitted(Boolean(snapshot.submitted) || resolvedStatus === 'confirmed')
      setStudentSubmissionStatus(resolvedStatus)
      setView(restoredFinished ? 'overview' : 'play')
    }
    void restoreStudentSession()
    return () => { mounted = false }
  }, [role])
  useEffect(() => {
    if (role !== 'student' || !studentRoom || !studentParticipantId || !studentGuestToken) return
    const snapshot: StudentSessionSnapshot = {
      studentName,
      roomCode: studentRoom.code,
      room: studentRoom,
      participantId: studentParticipantId,
      guestToken: studentGuestToken,
      questionIds: studentQuestionIds,
      occurrenceIds: studentOccurrenceIds,
      responses: studentResponses,
      answerTimes: studentAnswerTimes,
      startedAt: studentStartedAt,
      events: studentEvents,
      finished: studentFinished,
      playIndex,
      submitted,
      submissionStatus: studentSubmissionStatus,
      logicalAttemptId: studentLogicalAttemptId || undefined,
      finishedAt: studentFinishedAt ?? undefined,
      finishReason: studentFinishReason ?? undefined,
      attemptRecord: lastStudentAttempt,
      serverAttemptId: studentServerAttemptId,
      submissionError: studentSubmissionError,
      durableBackupOk: studentDurableBackupOk,
    }
    try {
      sessionStorage.setItem(studentSessionStorageKey, JSON.stringify(snapshot))
    } catch {
      // Ignorar si sessionStorage no admite escritura
    }
  }, [
    role,
    studentRoom,
    studentParticipantId,
    studentGuestToken,
    studentName,
    roomCode,
    studentQuestionIds,
    studentOccurrenceIds,
    studentResponses,
    studentAnswerTimes,
    studentStartedAt,
    studentEvents,
    studentFinished,
    playIndex,
    submitted,
    studentSubmissionStatus,
    studentLogicalAttemptId,
    studentFinishedAt,
    studentFinishReason,
    lastStudentAttempt,
    studentServerAttemptId,
    studentSubmissionError,
    studentDurableBackupOk,
  ])
  useEffect(() => {
    if (!supabase) return
    let mounted = true
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      if (hasPasswordRecoveryLink() && data.session) setPasswordRecoveryFlow(true)
      setAuthSession(data.session)
      setAuthChecked(true)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return
      if (event === 'PASSWORD_RECOVERY' || (hasPasswordRecoveryLink() && session)) setPasswordRecoveryFlow(true)
      setAuthSession(session)
      setAuthChecked(true)
    })
    return () => { mounted = false; subscription.unsubscribe() }
  }, [])
  useEffect(() => {
    if (!supabase || !authSession) { setAuthProfile(null); setAuthProfileError(null); setAuthProfileChecked(true); return }
    let mounted = true
    if (!authProfile) setAuthProfileChecked(false)
    setAuthProfileError(null)
    getProfile(authSession.user.id).then(({ profile, error }) => { if (mounted) { setAuthProfile(profile); setAuthProfileError(error); setAuthProfileChecked(true) } })
    return () => { mounted = false }
  }, [authSession])
  useEffect(() => {
    if (authSession?.user.app_metadata?.invitation_pending === true && authSession.user.user_metadata?.password_initialized !== true) setInviteFlow(true)
  }, [authSession])
  useEffect(() => {
    const client = supabase
    if (!client || !authSession || !authProfile) return
    let mounted = true
    const loadCloudContent = async () => {
      const [templateResult, activityResult, roomResult] = await Promise.all([
        client.from('evaluation_templates').select('id, title, subject, description, objective, competency, difficulty, content, status, updated_at').eq('owner_id', authProfile.id).order('updated_at', { ascending: false }),
        client.from('activities').select('id, template_id, type, title, topic, difficulty, prompt, options, answer, feedback, details, status, updated_at').eq('owner_id', authProfile.id).order('updated_at', { ascending: false }),
        client.from('rooms').select('id, owner_id, name, code, instructions, status, question_count, student_limit, time_minutes, score_per_question, shuffle_questions, allow_back, created_at, started_at, finished_at, archived_at').eq('owner_id', authProfile.id).order('created_at', { ascending: false }),
      ])
      if (!mounted) return
      if (templateResult.error || activityResult.error || roomResult.error) {
        setToast('No pudimos cargar todo el contenido de Supabase; se conserva el respaldo local.')
        return
      }
      const cloudTemplates = (templateResult.data ?? []).map((row) => cloudTemplateToLocal(row as CloudTemplateRow))
      const cloudActivities = (activityResult.data ?? []).map((row) => cloudActivityToLocal(row as CloudActivityRow))
      const cloudRoomRows = (roomResult.data ?? []) as CloudRoomRow[]
      const relationResult = cloudRoomRows.length
        ? await client.from('room_activities').select('room_id, activity_id, position').in('room_id', cloudRoomRows.map((room) => room.id)).order('position', { ascending: true })
        : { data: [], error: null }
      if (!mounted) return
      if (relationResult.error) {
        setToast('Las salas se cargaron, pero no pudimos recuperar sus actividades.')
        return
      }
      const cloudRooms = cloudRoomRows.map((row) => cloudRoomToLocal(row, (relationResult.data ?? []) as CloudRoomActivityRow[]))
      const roomIds = cloudRooms.map((room) => room.id)
      if (roomIds.length) {
        const [participantResult, attemptResult] = await Promise.all([
          client.from('room_participants').select('id, room_id, display_name, joined_at, status').in('room_id', roomIds),
          client.from('attempts').select('id, room_id, participant_id, started_at, finished_at, status, total_questions, answered_count, omitted_count, correct_count, score, max_score, events').in('room_id', roomIds).neq('status', 'in_progress'),
        ])
        if (!mounted) return
        if (participantResult.error || attemptResult.error) {
          setToast('Las salas se cargaron, pero sus participantes o intentos no pudieron actualizarse.')
        } else {
          const cloudAttemptRows = (attemptResult.data ?? []) as CloudAttemptRow[]
          const answerResult = cloudAttemptRows.length
            ? await client.from('attempt_answers').select('attempt_id, activity_id, question_index, response, response_text, status, correct, score, time_seconds').in('attempt_id', cloudAttemptRows.map((attempt) => attempt.id)).order('question_index', { ascending: true })
            : { data: [], error: null }
          if (!mounted) return
          if (!answerResult.error) {
            const roomById = new Map(cloudRooms.map((room) => [room.id, room]))
            const participantById = new Map(((participantResult.data ?? []) as CloudParticipantRow[]).map((participant) => [participant.id, participant]))
            const answersByAttempt = new Map<string, CloudAttemptAnswerRow[]>()
            for (const answer of (answerResult.data ?? []) as CloudAttemptAnswerRow[]) answersByAttempt.set(answer.attempt_id, [...(answersByAttempt.get(answer.attempt_id) ?? []), answer])
            const activityById = new Map([...cloudActivities, ...activities].map((activity) => [activity.id, activity]))
            const cloudAttempts = cloudAttemptRows.map((attempt) => cloudAttemptToLocal(attempt, participantById.get(attempt.participant_id), roomById.get(attempt.room_id), answersByAttempt.get(attempt.id) ?? [], activityById)).filter(Boolean) as StudentAttempt[]
            setAttempts((current) => {
              const merged = [...cloudAttempts, ...current.filter((attempt) => !cloudAttempts.some((cloudAttempt) => sameAttemptIdentity(cloudAttempt, attempt)))]
              const seen = new Set<string>()
              return merged.filter((attempt) => {
                const identity = `${attempt.roomCode.trim().toUpperCase()}::${attempt.studentName.trim().toLowerCase()}`
                if (seen.has(identity)) return false
                seen.add(identity)
                return true
              })
            })
          }
        }
      }
      const ownedQueue = readOwnedTeacherSyncQueue(authProfile.id)
      const pendingEntityIds = new Set<string>()
      const pendingRoomCodes = new Set<string>()
      for (const qItem of ownedQueue) {
        const key = extractEntityKey(qItem.payload)
        if (key) pendingEntityIds.add(key)
        if (qItem.kind === 'room_transition' && isRecord(qItem.payload) && typeof qItem.payload.roomCode === 'string') {
          pendingRoomCodes.add(qItem.payload.roomCode)
        }
      }
      const pendingRoomIds = new Set<string>(pendingEntityIds)
      for (const r of cloudRooms) {
        if (pendingRoomCodes.has(r.code)) pendingRoomIds.add(r.id)
      }
      setTemplates((current) => mergeCloudItems(current, cloudTemplates, { pendingIds: pendingEntityIds }))
      setActivities((current) => mergeCloudItems(current, cloudActivities, { pendingIds: pendingEntityIds }))
      setRooms((current) => mergeCloudItems(current, cloudRooms, { pendingIds: pendingRoomIds }))
      markSynced()
    }
    void loadCloudContent()
    return () => { mounted = false }
  }, [authSession, authProfile])

  const loadAdminSnapshot = async (showError = true) => {
    if (!supabase || !authSession || !authProfile || authSession.user.is_anonymous || !canAccessPanel(authProfile, 'admin')) {
      setAdminSnapshot(null)
      return
    }

    try {
      const [{ data: cloudInstRows, error: instError }, { data: membershipRows, error: memError }] = await Promise.all([
        supabase.from('institutions').select('*'),
        supabase.from('institution_memberships').select('*'),
      ])

      if (!instError && Array.isArray(cloudInstRows)) {
        const teachersByInst: Record<string, AdminUser[]> = {}
        if (!memError && Array.isArray(membershipRows)) {
          for (const row of membershipRows as any[]) {
            const instId = row.institution_id
            if (!instId) continue
            const mappedStatus =
              row.status === 'disabled'
                ? 'Bloqueado'
                : row.status === 'reserved' || !row.user_id
                  ? 'Reservado'
                  : 'Activo'
            const member: AdminUser = {
              id: row.id,
              displayName: row.display_name || row.email || 'Docente',
              email: row.email || '',
              role: row.role || 'teacher',
              roles: [row.role || 'teacher'],
              status: mappedStatus,
              createdAt: row.created_at || new Date().toISOString(),
              lastSignInAt: null,
            }
            if (!teachersByInst[instId]) teachersByInst[instId] = []
            teachersByInst[instId].push(member)
          }
          setInstitutionTeachers(teachersByInst)
        }

        const mappedCloud: Institution[] = cloudInstRows.map((row: any) => {
          const instTeachers = teachersByInst[row.id] || []
          const activeCount = instTeachers.filter((t) => t.status !== 'Bloqueado').length
          return {
            id: row.id,
            name: row.name,
            code: row.code,
            planName: row.plan_name || 'Licencia Institucional',
            licenseLimit: row.license_limit || 20,
            activeLicenses: activeCount,
            contactName: row.contact_name || '',
            contactEmail: row.contact_email || '',
            status: (row.status === 'suspended' ? 'suspended' : 'active') as Institution['status'],
            validUntil: row.valid_until ? row.valid_until.slice(0, 10) : new Date().toISOString().slice(0, 10),
            createdAt: row.created_at ? row.created_at.slice(0, 10) : new Date().toISOString().slice(0, 10),
            stats: {
              totalEvaluations: 0,
              activeTeachersPercent: 0,
            },
          }
        })
        setInstitutions(mappedCloud)
        if (mappedCloud.length > 0 && !mappedCloud.some((inst) => inst.id === activeInstitutionId)) {
          setActiveInstitutionId(mappedCloud[0].id)
        }
      }
    } catch (err) {
      console.error('Error fetching cloud institutions:', err)
    }

    const { data, error } = await supabase.functions.invoke('admin-platform-data', { body: {} })
    if (error || !data?.ok) {
      if (showError) setToast('No pudimos cargar los datos globales de administración; se conserva el respaldo local.')
      return
    }
    setAdminSnapshot(data as AdminSnapshot)
    if (data.scope === 'institution') {
      setAdminScope('institution')
      const instIds = (data as any).institutionIds
      if (Array.isArray(instIds) && instIds.length > 0) {
        setActiveInstitutionId(instIds[0])
      }
    }
  }

  useEffect(() => {
    void loadAdminSnapshot()
  }, [authSession, authProfile, view])

  const published = activities.filter((item) => item.status === 'published')
  const pending = activities.filter((item) => item.status === 'pending')
  const backendReady = isSupabaseConfigured
  const teacherPendingCount = authProfile?.id ? readOwnedTeacherSyncQueue(authProfile.id).length : 0
  const syncLabel = !backendReady ? 'Respaldo local' : !isOnline ? 'Sin conexión · respaldo local' : syncing ? 'Sincronizando…' : teacherPendingCount ? `${teacherPendingCount} pendiente${teacherPendingCount === 1 ? '' : 's'}` : lastSyncedAt ? 'Sincronizado' : 'Supabase conectado'
  const panelView = role === 'student' ? view : allowedPanelViews[role].includes(view) ? view : 'overview'
  const displayName = authProfile?.display_name?.trim() || authSession?.user.email?.split('@')[0] || 'Docente'
  const firstName = displayName.split(/\s+/)[0]
  const todayLabel = new Intl.DateTimeFormat('es-BO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(currentDate)
  const displayedAttempts = role === 'admin' && adminSnapshot ? adminSnapshot.attempts : attempts
  const hasTemplateDraft = Boolean(readStorage<Partial<EvaluationTemplate> | null>('edueval-template-draft', null)?.title || readStorage<Partial<EvaluationTemplate> | null>('edueval-template-draft', null)?.subject)
  const resultRooms = role === 'admin' && adminSnapshot
    ? adminSnapshot.rooms.map((room) => normalizeRoom({
        id: room.id,
        name: room.name,
        code: room.code,
        status: room.status,
        questionCount: room.questionCount,
        limit: room.limit,
        activities: room.activities.map((activity) => activity.id),
        activityIds: room.activities.map((activity) => activity.id),
        createdAt: room.createdAt,
      }))
    : rooms

  const show = (next: View) => { setView(next); setSelectedActivity(null); setSubmitted(false); setMobileNavOpen(false) }
  const notify = (message: string) => setToast(message)

  const addInstitution = async (data: { name: string; code: string; planName: string; licenseLimit: number; contactName: string; contactEmail: string; validUntil: string }) => {
    const instId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `inst-${Date.now()}`
    const newInst: Institution = {
      id: instId,
      name: data.name.trim(),
      code: data.code.trim().toUpperCase(),
      planName: data.planName.trim(),
      licenseLimit: data.licenseLimit,
      activeLicenses: 0,
      contactName: data.contactName.trim(),
      contactEmail: data.contactEmail.trim(),
      status: 'active',
      validUntil: data.validUntil,
      createdAt: new Date().toISOString().slice(0, 10),
      stats: {
        totalEvaluations: 0,
        activeTeachersPercent: 0,
      },
    }

    if (supabase) {
      try {
        const { data: inserted, error } = await supabase.from('institutions').insert({
          ...(isCloudId(newInst.id) ? { id: newInst.id } : {}),
          name: newInst.name,
          code: newInst.code,
          plan_name: newInst.planName,
          license_limit: newInst.licenseLimit,
          contact_name: newInst.contactName,
          contact_email: newInst.contactEmail,
          status: 'active',
          valid_until: newInst.validUntil ? new Date(newInst.validUntil).toISOString() : new Date().toISOString(),
        }).select().single()
        if (error || !inserted?.id) {
          notify(`Error al registrar institución: ${error?.message || 'No se recibió confirmación del servidor.'}`)
          return
        }
        const confirmedInst: Institution = { ...newInst, id: inserted.id }
        setInstitutions((prev) => [confirmedInst, ...prev])
        notify(`Colegio ${confirmedInst.name} registrado con éxito. Paquete de ${confirmedInst.licenseLimit} licencias activado.`)
      } catch (err) {
        notify(`Error de red al registrar institución: ${err instanceof Error ? err.message : 'Error desconocido'}`)
      }
      return
    }

    setInstitutions((prev) => [newInst, ...prev])
    notify(`Colegio ${newInst.name} registrado con éxito. Paquete de ${newInst.licenseLimit} licencias activado.`)
  }

  const handleDeleteInstitution = async (inst: Institution) => {
    if (!window.confirm(`¿Seguro que deseas eliminar la institución "${inst.name}"? Esta acción no se puede deshacer.`)) return
    if (supabase && isCloudId(inst.id)) {
      try {
        const { error } = await supabase.from('institutions').delete().eq('id', inst.id)
        if (error) {
          notify(`No se pudo eliminar la institución en la nube: ${error.message}`)
          return
        }
      } catch (err) {
        notify(`Error al eliminar institución: ${err instanceof Error ? err.message : 'Error desconocido'}`)
        return
      }
    }
    setInstitutions((prev) => prev.filter((i) => i.id !== inst.id))
    notify(`Institución "${inst.name}" eliminada correctamente.`)
  }

  const handleAddTeacher = async (teacherData: { displayName: string; email: string; password?: string }) => {
    const instId = activeInstitution.id
    const currentList = institutionTeachers[instId] || []
    const activeCount = currentList.filter((t) => t.status !== 'Bloqueado').length

    if (activeCount >= activeInstitution.licenseLimit) {
      notify(`Límite alcanzado: el paquete contratado es de ${activeInstitution.licenseLimit} licencias. Para habilitar más docentes, amplía el cupo en el Panel Maestro.`)
      return
    }

    const teacherUuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `usr-${Date.now()}`
    const normalizedEmail = teacherData.email.trim().toLowerCase()
    const normalizedName = teacherData.displayName.trim()

    if (supabase) {
      try {
        let cloudInstId = isCloudId(instId) ? instId : ''
        if (!cloudInstId) {
          const { data: instRow } = await supabase.from('institutions').select('id').eq('code', activeInstitution.code).maybeSingle()
          if (instRow?.id && isCloudId(instRow.id)) {
            cloudInstId = instRow.id
          }
        }
        if (!cloudInstId) {
          notify('Error: la institución aún no está sincronizada en el servidor.')
          return
        }
        const { data, error } = await supabase.rpc('assign_institution_license', {
          p_institution_id: cloudInstId,
          p_email: normalizedEmail,
          p_display_name: normalizedName,
          p_role: 'teacher',
        })
        if (error || data?.ok === false) {
          notify(`No se pudo asignar la licencia: ${data?.error || error?.message || 'Error del servidor.'}`)
          return
        }
        const membership = data?.membership
        const isReserved = membership?.status === 'reserved' || !membership?.user_id
        const confirmedTeacher: AdminUser = {
          id: membership?.id || teacherUuid,
          displayName: normalizedName,
          email: normalizedEmail,
          role: 'teacher',
          roles: ['teacher'],
          status: isReserved ? 'Reservado' : 'Activo',
          createdAt: membership?.created_at || new Date().toISOString(),
          lastSignInAt: null,
        }
        setInstitutionTeachers((prev) => ({
          ...prev,
          [instId]: [confirmedTeacher, ...(prev[instId] || [])],
        }))
        setInstitutions((prev) => prev.map((inst) => inst.id === instId ? { ...inst, activeLicenses: activeCount + 1 } : inst))
        notify(
          isReserved
            ? `Licencia reservada para ${confirmedTeacher.displayName} (${confirmedTeacher.email}).`
            : `Profesor(a) ${confirmedTeacher.displayName} dado de alta con licencia activa asignada.`
        )
      } catch (err) {
        notify(`Error de red al asignar licencia: ${err instanceof Error ? err.message : 'Error desconocido'}`)
      }
      return
    }

    const newTeacher: AdminUser = {
      id: teacherUuid,
      displayName: normalizedName,
      email: normalizedEmail,
      role: 'teacher',
      roles: ['teacher'],
      status: 'Activo',
      createdAt: new Date().toISOString(),
      lastSignInAt: null,
    }
    setInstitutionTeachers((prev) => ({
      ...prev,
      [instId]: [newTeacher, ...(prev[instId] || [])],
    }))
    setInstitutions((prev) => prev.map((inst) => inst.id === instId ? { ...inst, activeLicenses: activeCount + 1 } : inst))
    notify(`Profesor(a) ${newTeacher.displayName} dado de alta con licencia activa asignada.`)
  }

  const handleToggleTeacherStatus = async (user: AdminUser, action: 'enable' | 'disable') => {
    const instId = activeInstitution.id
    const currentList = institutionTeachers[instId] || []
    const activeCount = currentList.filter((t) => t.status !== 'Bloqueado').length

    if (action === 'enable' && activeCount >= activeInstitution.licenseLimit) {
      notify(`No hay cupos disponibles. El colegio tiene ocupadas ${activeCount} de sus ${activeInstitution.licenseLimit} licencias contratadas.`)
      return
    }

    if (supabase && isCloudId(user.id)) {
      try {
        const { data, error } = await supabase.rpc('toggle_institution_membership_status', {
          p_membership_id: user.id,
          p_action: action,
        })
        if (error || data?.ok === false) {
          notify(`No se pudo actualizar el estado de la licencia: ${data?.error || error?.message || 'Error del servidor.'}`)
          return
        }
      } catch (err) {
        notify(`Error de red al actualizar licencia: ${err instanceof Error ? err.message : 'Error desconocido'}`)
        return
      }
    }

    const updatedStatus = action === 'enable' ? 'Activo' : 'Bloqueado'
    const updatedList = currentList.map((t) => t.id === user.id ? { ...t, status: updatedStatus } : t)

    setInstitutionTeachers((prev) => ({
      ...prev,
      [instId]: updatedList,
    }))

    const newActiveCount = updatedList.filter((t) => t.status !== 'Bloqueado').length
    setInstitutions((prev) => prev.map((inst) => inst.id === instId ? { ...inst, activeLicenses: newActiveCount } : inst))

    if (action === 'disable') {
      notify(`Acceso pausado para ${user.displayName}. Licencia liberada para suplente o vacante.`)
    } else {
      notify(`Licencia reactivada para ${user.displayName}. Acceso restaurado.`)
    }
  }

  const handleUpdateInstitutionQuota = async (institution: Institution, nextLimit: number) => {
    if (!Number.isFinite(nextLimit) || nextLimit < 1) {
      notify('El cupo de licencias debe ser un número entero mayor o igual a 1.')
      return
    }
    if (supabase && isCloudId(institution.id)) {
      try {
        const { data, error } = await supabase.rpc('update_institution_quota', {
          p_institution_id: institution.id,
          p_new_limit: Math.floor(nextLimit),
        })
        if (error || data?.ok === false) {
          notify(`No se pudo actualizar el cupo: ${data?.error || error?.message || 'Error del servidor.'}`)
          return
        }
      } catch (err) {
        notify(`Error de red al actualizar cupo: ${err instanceof Error ? err.message : 'Error desconocido'}`)
        return
      }
    }
    setInstitutions((prev) => prev.map((inst) => inst.id === institution.id ? { ...inst, licenseLimit: Math.floor(nextLimit) } : inst))
    notify(`Cupo de ${institution.name} actualizado a ${Math.floor(nextLimit)} licencias.`)
  }
  const nextMonotonicTimestamp = (previous?: string): string => {
    const nowMs = Date.now()
    const prevMs = previous ? Date.parse(previous) : Number.NaN
    const minRequiredMs = Math.max(
      Number.isFinite(prevMs) ? prevMs + 1 : 0,
      lastMonotonicMsRef.current + 1
    )
    const nextMs = Math.max(nowMs, minRequiredMs)
    lastMonotonicMsRef.current = nextMs
    return new Date(nextMs).toISOString()
  }
  const queueSync = (
    kind: SyncKind,
    payload: unknown,
    message?: string,
    ownerId?: string,
    options?: EnqueueSyncOptions
  ): boolean => {
    const candidateOwner = isTeacherSyncKind(kind) ? (ownerId?.trim() || authProfile?.id?.trim() || undefined) : undefined
    if (isTeacherSyncKind(kind) && !candidateOwner) return false
    const normalizedPayload =
      isTeacherSyncKind(kind) && isRecord(payload) && typeof payload.ownerId !== 'string'
        ? { ...payload, ownerId: candidateOwner }
        : payload
    const res = enqueueSyncItemDurable(kind, normalizedPayload, candidateOwner, options)
    setSyncQueue(res.queue)
    if (res.ok) {
      if (message) notify(message)
      return true
    }
    notify('⚠️ No se pudo guardar el respaldo en el almacenamiento local (espacio agotado o acceso denegado). Los cambios solo siguen en memoria; no cierres esta pestaña.')
    return false
  }
  const markSynced = () => {
    const stamp = new Date().toISOString()
    setLastSyncedAt(stamp)
    localStorage.setItem('edueval-last-sync', JSON.stringify(stamp))
  }
  const installApp = async () => {
    if (!installPrompt) return
    await installPrompt.prompt()
    await installPrompt.userChoice
    setInstallPrompt(null)
  }
  useEffect(() => {
    const client = supabase
    if (!client || !authSession || !authProfile || authSession.user.is_anonymous || (!canAccessPanel(authProfile, 'teacher') && !canAccessPanel(authProfile, 'admin'))) return
    const channel = client
      .channel(`rooms-owner:${authProfile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `owner_id=eq.${authProfile.id}` }, (payload) => {
        const row = payload.new as unknown
        if (payload.eventType === 'DELETE') {
          const deletedId = isRecord(payload.old) && typeof payload.old.id === 'string' ? payload.old.id : null
          if (deletedId) setRooms((current) => current.filter((room) => room.id !== deletedId))
          return
        }
        if (!isRecord(row) || typeof row.id !== 'string') return
        setRooms((current) => current.map((room) => room.id === row.id ? patchRoomFromRealtime(room, row) : room))
      })
      .subscribe()
    return () => { void client.removeChannel(channel) }
  }, [authSession, authProfile])
  useEffect(() => {
    const client = supabase
    if (!client || !authSession?.user.is_anonymous || !studentRoom || !studentParticipantId || !isCloudId(studentRoom.id)) return
    const channel = client
      .channel(`room-status:${studentRoom.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${studentRoom.id}` }, (payload) => {
        const row = payload.new as unknown
        if (!isRecord(row)) return
        const status = typeof row.status === 'string' ? row.status as RoomStatus : null
        if (!status) return
        setStudentRoom((current) => current ? patchRoomFromRealtime(current, row) : current)
        if (status === 'active') {
          setStudentQuestionStartedAt(Date.now())
          setStudentEvents((events) => [...events, { type: 'joined', at: new Date().toISOString(), detail: 'La sala fue iniciada por el docente.' }])
          setView('play')
          notify('La evaluación comenzó.')
        } else if (status === 'finished' || status === 'archived') {
          setStudentFinished(true)
          setView('overview')
          notify('El docente cerró esta sala.')
        }
      })
      .subscribe()
    return () => { void client.removeChannel(channel) }
  }, [authSession, studentRoom?.id, studentParticipantId])
  const changeRole = (next: Role) => {
    if (next !== 'student' && authProfile && !canAccessPanel(authProfile, next)) return notify(`Tu cuenta tiene acceso de ${authProfile.roles.map((item) => item === 'admin' ? 'administrador' : 'docente').join(' y ')}, no de ${next === 'admin' ? 'administrador' : 'docente'}.`)
    setRole(next); setHasChosenRole(true); show('overview')
  }
  const signOut = async (message = 'Sesión cerrada.') => {
    try {
      if (supabase) await supabase.auth.signOut({ scope: 'local' })
    } catch {
      // La interfaz y el almacenamiento de este dispositivo se limpian aunque la red no responda.
    } finally {
      activeStudentSessionRef.current = null
      finishingAttemptRef.current = false
      inFlightAttemptKeysRef.current.clear()
      studentPollingBlockedUntilRef.current = 0
      studentPollingDisabledRef.current = false
      studentAutoFlushBlockedUntilRef.current = 0
      sessionStorage.removeItem(studentSessionStorageKey)
      sessionStorage.removeItem('edueval-student-participant-id')
      sessionStorage.removeItem('edueval-student-guest-token')
      setStudentRoom(null)
      setStudentParticipantId(null)
      setStudentGuestToken(null)
      setLastStudentAttempt(null)
      setStudentFinished(false)
      setStudentSubmissionStatus('working')
      setStudentSubmissionError(null)
      setStudentDurableBackupOk(true)
      setStudentBackupError(null)
      setHasChosenRole(false)
      setRole('teacher')
      setView('overview')
      notify(message)
    }
  }
  useEffect(() => {
    if (!authSession || authSession.user.is_anonymous) return
    const inactivityMs = 30 * 60 * 1000
    let timer = window.setTimeout(() => { void signOut('Tu sesión se cerró por inactividad.') }, inactivityMs)
    const reset = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { void signOut('Tu sesión se cerró por inactividad.') }, inactivityMs) }
    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const
    events.forEach((event) => window.addEventListener(event, reset, { passive: true }))
    return () => { window.clearTimeout(timer); events.forEach((event) => window.removeEventListener(event, reset)) }
  }, [authSession])
  useEffect(() => {
    const keepAppHistory = () => window.history.pushState({ edueval: true }, '', window.location.href)
    const handleBack = () => {
      if (mobileNavOpen) { setMobileNavOpen(false); keepAppHistory(); return }
      if (editingActivity) { setEditingActivity(null); keepAppHistory(); return }
      if (selectedActivity) { setSelectedActivity(null); keepAppHistory(); return }
      if (showPasswordChange) { setShowPasswordChange(false); keepAppHistory(); return }
      if (showHelpModal) { setShowHelpModal(false); keepAppHistory(); return }
      if (showFeedbackModal) { setShowFeedbackModal(false); keepAppHistory(); return }
      if (view === 'play' && playIndex > 0 && studentRoom?.allowBack) { previousStudentQuestion(); return }
      if (view !== 'overview') { show('overview'); keepAppHistory(); return }
      if (!authSession && hasChosenRole) { setHasChosenRole(false); keepAppHistory(); return }
      if (window.confirm('¿Salir de la app? Se cerrará tu sesión en este dispositivo.')) void signOut('Saliste de EvaluEdu.')
      else keepAppHistory()
    }
    window.history.pushState({ edueval: true }, '', window.location.href)
    window.addEventListener('popstate', handleBack)
    return () => window.removeEventListener('popstate', handleBack)
  }, [view, playIndex, studentRoom?.allowBack, selectedActivity, showPasswordChange, authSession, hasChosenRole, mobileNavOpen])
  useEffect(() => {
    const updateModalLock = () => {
      const hasBackdrop = Boolean(document.querySelector('.modal-backdrop')) || mobileNavOpen
      if (hasBackdrop) {
        document.documentElement.classList.add('body-modal-locked')
        document.body.classList.add('body-modal-locked')
      } else {
        document.documentElement.classList.remove('body-modal-locked')
        document.body.classList.remove('body-modal-locked')
      }
    }
    const observer = new MutationObserver(updateModalLock)
    observer.observe(document.body, { childList: true, subtree: true })
    updateModalLock()
    return () => {
      observer.disconnect()
      document.documentElement.classList.remove('body-modal-locked')
      document.body.classList.remove('body-modal-locked')
    }
  }, [mobileNavOpen])
  const clearInviteUrl = () => { window.history.replaceState({}, document.title, window.location.pathname) }
  const cancelInvite = async () => { clearInviteUrl(); setInviteFlow(false); await signOut() }
  const completeInvite = () => { clearInviteUrl(); setInviteFlow(false); setRole('teacher'); setHasChosenRole(true); show('overview'); notify('Acceso docente activado.') }
  const completePasswordRecovery = () => {
    clearInviteUrl()
    setPasswordRecoveryFlow(false)
    const nextRole = authProfile?.role ?? 'teacher'
    setRole(nextRole)
    setHasChosenRole(true)
    show('overview')
    notify('Contraseña actualizada. Ya puedes ingresar a tu panel.')
  }
  const cancelPasswordRecovery = async () => {
    clearInviteUrl()
    setPasswordRecoveryFlow(false)
    await signOut('Recuperación cancelada.')
  }

  const persistCloudActivity = async (activity: Activity, localId: string, queueOnFailure = true): Promise<Activity | null> => {
    if (!supabase || !authProfile) return null
    const readLocalActivityMap = (): Record<string, string> => {
      const stored = readStorage<Record<string, string>>('edueval-local-activity-map', {})
      if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
        return stored
      }
      try {
        const raw = localStorage.getItem('edueval-local-activity-map')
        if (raw) {
          const parsed = JSON.parse(raw)
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, string>
          }
        }
      } catch {}
      return {}
    }
    const writeLocalActivityMap = (map: Record<string, string>): boolean => {
      try {
        localStorage.setItem('edueval-local-activity-map', JSON.stringify(map))
        return true
      } catch {
        return false
      }
    }

    const activityColumns = 'id, template_id, type, title, topic, difficulty, prompt, options, answer, feedback, details, status, updated_at'
    let data: unknown = null
    let error: { message: string } | null = null

    const localMap = readLocalActivityMap()
    const mappedCloudId = localMap[localId]
    let reservedId: string | undefined
    let reservationDurable = true

    if (!isCloudId(localId) && !mappedCloudId) {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        reservedId = crypto.randomUUID()
        const written = writeLocalActivityMap({ ...localMap, [localId]: reservedId })
        reservationDurable = written && readLocalActivityMap()[localId] === reservedId
      } else {
        reservationDurable = false
      }
    }

    if (isCloudId(localId)) {
      const existing = await supabase.from('activities').select(activityColumns).eq('id', localId).maybeSingle()
      data = existing.data
      error = existing.error
    } else if (mappedCloudId) {
      const existing = await supabase.from('activities').select(activityColumns).eq('id', mappedCloudId).eq('owner_id', authProfile.id).maybeSingle()
      data = existing.data
      error = existing.error
    }

    if (!data && !error) {
      // Nunca se genera un ID nuevo si ya existe reserva/mapeo: el reintento reutiliza el mismo ID.
      const candidateId = isCloudId(localId) ? localId : (mappedCloudId ?? reservedId)
      const insertPayload: Record<string, unknown> = {
        owner_id: authProfile.id,
        template_id: isCloudId(activity.templateId) ? activity.templateId : null,
        type: activity.type,
        title: activity.title,
        topic: activity.topic,
        difficulty: activity.difficulty,
        prompt: activity.prompt,
        options: activity.options,
        answer: activity.answer,
        feedback: activity.feedback,
        details: { ...(activity.details ?? {}), client_local_id: localId },
        status: activity.status,
      }
      if (candidateId) {
        insertPayload.id = candidateId
      }
      try {
        const inserted = await supabase.from('activities').insert(insertPayload).select(activityColumns).single()
        data = inserted.data
        error = inserted.error
      } catch (insertError) {
        data = null
        error = { message: insertError instanceof Error ? insertError.message : String(insertError) }
      }
      if ((error || !data) && !reservationDurable) {
        notify('⚠️ No se pudo reservar la identidad de la actividad en el almacenamiento local; si el servidor la guardó, un reintento podría no reconocerla. Revisa tus actividades en la nube antes de reintentar.')
      }
    }

    if (error || !data) {
      if (queueOnFailure) queueSync('activity', { activity, localId, ownerId: authProfile.id }, 'Actividad guardada en el respaldo local; quedó pendiente de sincronización.', authProfile.id)
      return null
    }
    const cloudActivity = cloudActivityToLocal(data as CloudActivityRow)
    writeLocalActivityMap({ ...readLocalActivityMap(), [localId]: cloudActivity.id })

    setActivities((current) => current.map((item) => item.id === localId ? cloudActivity : item))
    try {
      const storedActivities = readStorage<Activity[]>('edueval-activities', [])
      localStorage.setItem('edueval-activities', JSON.stringify(storedActivities.map((item) => item.id === localId ? cloudActivity : item)))
    } catch {
      // Ignorar errores de cuota en respaldo secundario
    }
    markSynced()
    return cloudActivity
  }

  const updateActivity = async (updated: Activity) => {
    const revKey = `activity:${updated.id}`
    const clientRevision = (entityRevisionRef.current.get(revKey) ?? 0) + 1
    entityRevisionRef.current.set(revKey, clientRevision)
    const prevAbort = inFlightUpdateAbortRef.current.get(revKey)
    if (prevAbort) prevAbort.abort()
    const abortController = new AbortController()
    inFlightUpdateAbortRef.current.set(revKey, abortController)

    const existingAct = activities.find((item) => item.id === updated.id)
    const editUpdatedAt = nextMonotonicTimestamp(updated.updatedAt ?? existingAct?.updatedAt)
    const sanitizedDetails =
      updated.details && !updated.needsRepair && updated.details._importRepair
        ? (() => {
            const rest = { ...updated.details }
            delete rest._importRepair
            return Object.keys(rest).length ? rest : undefined
          })()
        : updated.details
    const updatedWithStamp: Activity = { ...updated, details: sanitizedDetails, updatedAt: editUpdatedAt }

    setActivities((current) => current.map((item) => (item.id === updated.id ? updatedWithStamp : item)))
    setEditingActivity(null)
    if (!isCloudId(updated.id) || !supabase || !authProfile) {
      notify('Actividad corregida y actualizada.')
      return
    }
    try {
      const { data, error } = await supabase
        .from('activities')
        .update({
          title: updatedWithStamp.title,
          prompt: updatedWithStamp.prompt,
          options: updatedWithStamp.options,
          answer: updatedWithStamp.answer,
          feedback: updatedWithStamp.feedback,
          details: updatedWithStamp.details ?? {},
          difficulty: updatedWithStamp.difficulty,
          topic: updatedWithStamp.topic,
          type: updatedWithStamp.type,
          updated_at: editUpdatedAt,
        })
        .eq('id', updated.id)
        .eq('owner_id', authProfile.id)
        .or(`updated_at.is.null,updated_at.lte.${editUpdatedAt}`)
        .select('id, updated_at')
        .abortSignal(abortController.signal)

      if (abortController.signal.aborted || entityRevisionRef.current.get(revKey) !== clientRevision) {
        return
      }

      if (error) {
        queueSync(
          'activity_update',
          { activity: updatedWithStamp, ownerId: authProfile.id, updatedAt: editUpdatedAt, clientRevision },
          'Actividad guardada localmente; sincronización en la nube pendiente.',
          authProfile.id,
          { entityVersion: editUpdatedAt, clientRevision }
        )
      } else if (!data || data.length === 0) {
        const { data: currentRow } = await supabase
          .from('activities')
          .select('id, updated_at')
          .eq('id', updated.id)
          .eq('owner_id', authProfile.id)
          .maybeSingle()
        if (abortController.signal.aborted || entityRevisionRef.current.get(revKey) !== clientRevision) {
          return
        }
        if (currentRow && typeof currentRow.updated_at === 'string' && Date.parse(currentRow.updated_at) >= Date.parse(editUpdatedAt)) {
          const rm = removeSyncItemsForEntityIfNotNewer('activity_update', updated.id, authProfile.id, clientRevision, editUpdatedAt)
          setSyncQueue(rm.queue)
          notify('Existe una edición más reciente en la nube; se conservó la versión más nueva.')
        } else {
          queueSync(
            'activity_update',
            { activity: updatedWithStamp, ownerId: authProfile.id, updatedAt: editUpdatedAt, clientRevision },
            'Actividad guardada localmente; sincronización en la nube pendiente.',
            authProfile.id,
            { entityVersion: editUpdatedAt, clientRevision }
          )
        }
      } else {
        const rm = removeSyncItemsForEntityIfNotNewer('activity_update', updated.id, authProfile.id, clientRevision, editUpdatedAt)
        setSyncQueue(rm.queue)
        markSynced()
        notify('Actividad corregida y sincronizada con Supabase.')
      }
    } catch {
      if (abortController.signal.aborted || entityRevisionRef.current.get(revKey) !== clientRevision) {
        return
      }
      queueSync(
        'activity_update',
        { activity: updatedWithStamp, ownerId: authProfile.id, updatedAt: editUpdatedAt, clientRevision },
        'Actividad guardada localmente; sincronización en la nube pendiente.',
        authProfile.id,
        { entityVersion: editUpdatedAt, clientRevision }
      )
    }
  }

  const persistCloudTemplate = async (template: EvaluationTemplate, generated: Activity[], queueOnFailure = true) => {
    if (!supabase || !authProfile) return false
    const templateColumns = 'id, title, subject, description, objective, competency, difficulty, content, status, updated_at'
    let data: unknown = null
    let error: { message: string } | null = null
    if (!queueOnFailure) {
      const existing = await supabase.from('evaluation_templates').select(templateColumns).eq('owner_id', authProfile.id).eq('title', template.title).eq('objective', template.objective).order('updated_at', { ascending: false }).limit(1).maybeSingle()
      data = existing.data
      error = existing.error
    }
    if (!data && !error) {
      const inserted = await supabase.from('evaluation_templates').insert({
        owner_id: authProfile.id,
        title: template.title,
        subject: template.subject,
        description: template.description,
        objective: template.objective,
        competency: template.competency,
        difficulty: template.difficulty,
        content: {
          concepts: template.concepts,
          situations: template.situations,
          processSteps: template.processSteps,
          categories: template.categories,
          source: template.source,
          schemaVersion: template.schemaVersion,
        },
        status: template.status,
        accepted_at: template.status === 'accepted' ? template.updatedAt : null,
      }).select(templateColumns).single()
      data = inserted.data
      error = inserted.error
    }
    if (error || !data) {
      if (queueOnFailure) queueSync('template', { template, generated, ownerId: authProfile.id }, 'Plantilla guardada en el respaldo local; quedó pendiente de sincronización.', authProfile.id)
      return false
    }
    const cloudTemplate = cloudTemplateToLocal(data as CloudTemplateRow)
    setTemplates((current) => current.map((item) => item.id === template.id ? cloudTemplate : item))
    if (template.status !== 'accepted' || !generated.length) {
      notify('Plantilla sincronizada con Supabase.')
      markSynced()
      return true
    }
    const rows = generated.map((activity) => ({
      owner_id: authProfile.id,
      template_id: cloudTemplate.id,
      type: activity.type,
      title: activity.title,
      topic: activity.topic,
      difficulty: activity.difficulty,
      prompt: activity.prompt,
      options: activity.options,
      answer: activity.answer,
      feedback: activity.feedback,
      details: activity.details ?? {},
      status: activity.status,
    }))
    let activityRows: unknown[] | null = null
    let activityError: { message: string } | null = null
    if (!queueOnFailure) {
      const existingActivities = await supabase.from('activities').select('id, template_id, type, title, topic, difficulty, prompt, options, answer, feedback, details, status, updated_at').eq('owner_id', authProfile.id).eq('template_id', cloudTemplate.id)
      activityRows = existingActivities.data
      activityError = existingActivities.error
    }
    if (!activityRows?.length && !activityError) {
      const insertedActivities = await supabase.from('activities').insert(rows).select('id, template_id, type, title, topic, difficulty, prompt, options, answer, feedback, details, status, updated_at')
      activityRows = insertedActivities.data
      activityError = insertedActivities.error
    }
    if (activityError || !activityRows) {
      if (queueOnFailure) queueSync('template', { template, generated, ownerId: authProfile.id }, 'La plantilla se sincronizó, pero sus actividades quedaron pendientes.', authProfile.id)
      return false
    }
    const cloudActivities = (activityRows as CloudActivityRow[]).map(cloudActivityToLocal)
    const localToCloud = new Map<string, Activity>()
    if (cloudActivities.length === generated.length) {
      generated.forEach((localAct, idx) => {
        const cloudAct = cloudActivities[idx]
        if (cloudAct) localToCloud.set(localAct.id, cloudAct)
      })
    } else {
      const cloudBuckets = new Map<string, Activity[]>()
      cloudActivities.forEach((activity) => {
        const bucketKey = `${activity.type}|${activity.title}|${activity.prompt}`
        const list = cloudBuckets.get(bucketKey) ?? []
        list.push(activity)
        cloudBuckets.set(bucketKey, list)
      })
      generated.forEach((localAct) => {
        const bucketKey = `${localAct.type}|${localAct.title}|${localAct.prompt}`
        const match = cloudBuckets.get(bucketKey)?.shift()
        if (match) localToCloud.set(localAct.id, match)
      })
    }

    setActivities((current) => current.map((item) => {
      const cloud = localToCloud.get(item.id)
      if (!cloud) return item
      const currentStatus = item.status
      if (currentStatus !== cloud.status && supabase && authProfile) {
        void supabase.from('activities').update({ status: currentStatus }).eq('id', cloud.id).eq('owner_id', authProfile.id)
      }
      return {
        ...cloud,
        status: currentStatus,
        ...(item.needsRepair
          ? {
              needsRepair: true,
              repairReason: item.repairReason,
              rawImport: item.rawImport,
            }
          : {}),
      }
    }))
    notify('Plantilla y actividades sincronizadas con Supabase.')
    markSynced()
    return true
  }

  const createActivity = (activity: Activity) => {
    const localId = `a${Date.now()}`
    const localActivity = { ...activity, id: localId, status: 'published' as const }
    setActivities((current) => [localActivity, ...current])
    void persistCloudActivity(localActivity, localId)
    notify('Actividad creada y disponible para evaluar el contenido.')
  }

  const deleteActivity = async (activity: Activity) => {
    const localRoomUsesActivity = rooms.filter((room) => room.activities.includes(activity.id) || room.activityIds.includes(activity.id))
    if (localRoomUsesActivity.length) {
      return notify(`No se puede eliminar “${activity.title}” porque forma parte de ${localRoomUsesActivity.length === 1 ? 'una sala' : `${localRoomUsesActivity.length} salas`}. Archiva la sala si ya no la usarás.`)
    }
    if (!window.confirm(`¿Eliminar la actividad “${activity.title}”? Esta acción no se puede deshacer.`)) return
    if (isCloudId(activity.id)) {
      if (!supabase || !authProfile) return notify('No pudimos verificar tu sesión para eliminar esta actividad.')
      const { data: roomLinks, error: roomLinksError } = await supabase.from('room_activities').select('room_id').eq('activity_id', activity.id).limit(1)
      if (roomLinksError) return notify('No pudimos comprobar si la actividad está vinculada a una sala.')
      if (roomLinks?.length) return notify('La actividad está vinculada a una sala y conserva datos de evaluación; no se puede eliminar.')
      const { data: answerLinks, error: answerLinksError } = await supabase.from('attempt_answers').select('id').eq('activity_id', activity.id).limit(1)
      if (answerLinksError) return notify('No pudimos comprobar si la actividad aparece en resultados.')
      if (answerLinks?.length) return notify('La actividad aparece en resultados históricos; consérvala para no romper la trazabilidad.')
      const { error } = await supabase.from('activities').delete().eq('id', activity.id).eq('owner_id', authProfile.id)
      if (error) return notify(`No se pudo eliminar la actividad: ${error.message}`)
      markSynced()
    }
    setActivities((current) => current.filter((item) => item.id !== activity.id))
    setSelectedActivity(null)
    notify('Actividad eliminada.')
  }
  const createTemplate = (template: EvaluationTemplate) => {
    const savedTemplate = { ...template, id: `t${Date.now()}`, updatedAt: new Date().toISOString() }
    setTemplates((current) => [savedTemplate, ...current])
    let generated: Activity[] = []
    if (template.status === 'accepted') {
      generated = buildActivitiesFromTemplate(savedTemplate)
      setActivities((current) => [...generated, ...current])
      notify(`${generated.length} actividad${generated.length === 1 ? '' : 'es'} creada${generated.length === 1 ? '' : 's'} desde la plantilla aprobada.`)
    } else notify('Borrador de plantilla guardado.')
    void persistCloudTemplate(savedTemplate, generated)
  }

  const updateTemplate = async (template: EvaluationTemplate) => {
    const revKey = `template:${template.id}`
    const clientRevision = (entityRevisionRef.current.get(revKey) ?? 0) + 1
    entityRevisionRef.current.set(revKey, clientRevision)
    const prevAbort = inFlightUpdateAbortRef.current.get(revKey)
    if (prevAbort) prevAbort.abort()
    const abortController = new AbortController()
    inFlightUpdateAbortRef.current.set(revKey, abortController)

    const existingTmpl = templates.find((item) => item.id === template.id)
    const updatedStamp = nextMonotonicTimestamp(template.updatedAt ?? existingTmpl?.updatedAt)
    const fullTemplate: EvaluationTemplate = { ...template, updatedAt: updatedStamp }
    setTemplates((current) => current.map((item) => (item.id === template.id ? fullTemplate : item)))
    if (!isCloudId(template.id) || !supabase || !authProfile) {
      notify(`Plantilla "${template.title}" actualizada.`)
      return
    }
    try {
      const { data, error } = await supabase.from('evaluation_templates').update({
        title: fullTemplate.title,
        subject: fullTemplate.subject,
        description: fullTemplate.description,
        objective: fullTemplate.objective,
        competency: fullTemplate.competency,
        difficulty: fullTemplate.difficulty,
        content: {
          concepts: fullTemplate.concepts,
          situations: fullTemplate.situations,
          processSteps: fullTemplate.processSteps,
          categories: fullTemplate.categories,
          source: fullTemplate.source,
          schemaVersion: fullTemplate.schemaVersion,
        },
        status: fullTemplate.status,
        updated_at: updatedStamp,
      })
        .eq('id', template.id)
        .eq('owner_id', authProfile.id)
        .or(`updated_at.is.null,updated_at.lte.${updatedStamp}`)
        .select('id, updated_at')
        .abortSignal(abortController.signal)

      if (abortController.signal.aborted || entityRevisionRef.current.get(revKey) !== clientRevision) {
        return
      }

      if (error) {
        queueSync(
          'template_update',
          { template: fullTemplate, ownerId: authProfile.id, updatedAt: updatedStamp, clientRevision },
          `Plantilla "${template.title}" actualizada localmente; sincronización en la nube pendiente.`,
          authProfile.id,
          { entityVersion: updatedStamp, clientRevision }
        )
      } else if (!data || data.length === 0) {
        const { data: currentRow } = await supabase
          .from('evaluation_templates')
          .select('id, updated_at')
          .eq('id', template.id)
          .eq('owner_id', authProfile.id)
          .maybeSingle()
        if (abortController.signal.aborted || entityRevisionRef.current.get(revKey) !== clientRevision) {
          return
        }
        if (currentRow && typeof currentRow.updated_at === 'string' && Date.parse(currentRow.updated_at) >= Date.parse(updatedStamp)) {
          const rm = removeSyncItemsForEntityIfNotNewer('template_update', template.id, authProfile.id, clientRevision, updatedStamp)
          setSyncQueue(rm.queue)
          notify(`Existe una versión más reciente de "${template.title}" en la nube.`)
        } else {
          queueSync(
            'template_update',
            { template: fullTemplate, ownerId: authProfile.id, updatedAt: updatedStamp, clientRevision },
            `Plantilla "${template.title}" actualizada localmente; sincronización en la nube pendiente.`,
            authProfile.id,
            { entityVersion: updatedStamp, clientRevision }
          )
        }
      } else {
        const rm = removeSyncItemsForEntityIfNotNewer('template_update', template.id, authProfile.id, clientRevision, updatedStamp)
        setSyncQueue(rm.queue)
        markSynced()
        notify(`Plantilla "${template.title}" actualizada.`)
      }
    } catch {
      if (abortController.signal.aborted || entityRevisionRef.current.get(revKey) !== clientRevision) {
        return
      }
      queueSync(
        'template_update',
        { template: fullTemplate, ownerId: authProfile.id, updatedAt: updatedStamp, clientRevision },
        `Plantilla "${template.title}" actualizada localmente; sincronización en la nube pendiente.`,
        authProfile.id,
        { entityVersion: updatedStamp, clientRevision }
      )
    }
  }

  const deleteTemplate = async (template: EvaluationTemplate) => {
    if (!window.confirm(`¿Eliminar la plantilla "${template.title || 'Sin título'}"? Esta acción borrará el tema y sus actividades asociadas para mantener tu biblioteca limpia.`)) {
      return
    }
    setTemplates((current) => current.filter((item) => item.id !== template.id))
    setActivities((current) => current.filter((item) => item.templateId !== template.id))
    if (supabase && authProfile && isCloudId(template.id)) {
      await supabase.from('evaluation_templates').delete().eq('id', template.id).eq('owner_id', authProfile.id)
    }
    notify(`Plantilla "${template.title}" y sus actividades asociadas fueron eliminadas.`)
  }

  const deleteAttempt = async (attemptId: string) => {
    const attempt = attempts.find((a) => a.id === attemptId)
    setAttempts((current) => current.filter((item) => item.id !== attemptId))
    if (attempt) {
      const key = studentAttemptKey(attempt.roomId, attempt.studentName)
      const storedKeys = readStorage<string[]>('edueval-attempts', [])
      localStorage.setItem('edueval-attempts', JSON.stringify(storedKeys.filter((k) => k !== key)))
    }
    if (supabase && isCloudId(attemptId)) {
      await supabase.from('attempts').delete().eq('id', attemptId)
    }
    notify('Intento eliminado de los resultados.')
  }

  const clearAttempts = async (roomId?: string) => {
    if (roomId && roomId !== 'all') {
      const toRemove = attempts.filter((a) => a.roomId === roomId)
      setAttempts((current) => current.filter((a) => a.roomId !== roomId))
      const removeKeys = new Set(toRemove.map((a) => studentAttemptKey(a.roomId, a.studentName)))
      const storedKeys = readStorage<string[]>('edueval-attempts', [])
      localStorage.setItem('edueval-attempts', JSON.stringify(storedKeys.filter((k) => !removeKeys.has(k))))
      if (supabase) {
        for (const a of toRemove) {
          if (isCloudId(a.id)) {
            void supabase.from('attempts').delete().eq('id', a.id)
          }
        }
      }
      notify(`Se eliminaron ${toRemove.length} intento(s) de esta sala.`)
    } else {
      setAttempts([])
      localStorage.setItem('edueval-attempts', JSON.stringify([]))
      if (supabase) {
        for (const a of attempts) {
          if (isCloudId(a.id)) {
            void supabase.from('attempts').delete().eq('id', a.id)
          }
        }
      }
      notify('Todos los resultados fueron eliminados.')
    }
  }
  const importContent = (importPayload: ImportPayload) => {
    const stamp = Date.now()
    if ('version' in importPayload && importPayload.version === 2) {
      const savedTemplate: EvaluationTemplate = {
        id: `t${stamp}`,
        title: importPayload.topic.title,
        subject: importPayload.topic.subject,
        description: importPayload.topic.summary,
        objective: importPayload.topic.objective,
        competency: importPayload.topic.competency,
        difficulty: 'Intermedio',
        concepts: [],
        situations: [],
        processSteps: [],
        categories: [],
        status: 'accepted',
        updatedAt: new Date().toISOString(),
        source: 'json',
        schemaVersion: 2,
      }
      const importedActivities: Activity[] = importPayload.validActivities.map((activity, index) => ({
        ...activity,
        id: activity.id || `a${stamp}-import-${index}`,
        templateId: savedTemplate.id,
        status: 'pending' as const,
      }))

      const repairActivities: Activity[] = (importPayload.activitiesNeedingRepair as ActivityNeedingRepair[]).map((item, index) => {
        const base = item.partialActivity || {}
        const repairMeta = {
          needsRepair: true,
          repairReason: item.reason,
          rawImport: item.raw,
        }
        return {
          id: base.id || `a${stamp}-repair-${index}`,
          templateId: savedTemplate.id,
          title: item.title || `${savedTemplate.title} · ${types[item.type]?.label || item.type}`,
          type: item.type,
          topic: savedTemplate.subject,
          difficulty: 'Intermedio' as const,
          prompt: item.prompt || 'Consigna por revisar',
          options: base.options || [],
          answer: base.answer || '',
          feedback: base.feedback || '',
          details: { ...(base.details ?? {}), _importRepair: repairMeta },
          status: 'pending' as const,
          needsRepair: true,
          repairReason: item.reason,
          rawImport: item.raw,
        }
      })

      const allActivities = [...importedActivities, ...repairActivities]
      setTemplates((current) => [savedTemplate, ...current])
      setActivities((current) => [...allActivities, ...current])
      void persistCloudTemplate(savedTemplate, allActivities)
      const repairCount = repairActivities.length
      const repairNotice = repairCount > 0 ? ` (${repairCount} con observaciones para revisar o corregir en el editor)` : ''
      notify(allActivities.length ? `JSON v2 válido: ${allActivities.length} propuesta${allActivities.length === 1 ? '' : 's'} creada${allActivities.length === 1 ? '' : 's'} para revisión${repairNotice}.` : 'JSON v2 válido, pero no contiene actividades.')
      show('proposals')
      return
    }

    const docV1 = importPayload as ContentImportDocumentV1
    const savedTemplate: EvaluationTemplate = {
      id: `t${stamp}`,
      title: docV1.content.title,
      subject: docV1.content.subject,
      description: docV1.content.description,
      objective: docV1.content.objective,
      competency: docV1.content.competency,
      difficulty: docV1.content.difficulty,
      concepts: docV1.content.concepts.map((concept, index) => ({ ...concept, id: `c-import-${stamp}-${index}`, example: concept.example ?? '' })),
      situations: docV1.content.situations.map((situation, index) => ({ ...situation, id: `s-import-${stamp}-${index}` })),
      processSteps: docV1.content.processSteps,
      categories: docV1.content.categories,
      status: 'accepted',
      updatedAt: new Date().toISOString(),
      source: 'json',
      schemaVersion: docV1.version,
    }
    const generated = buildActivitiesFromTemplate(savedTemplate).map((activity, index) => ({ ...activity, id: `a${stamp}-import-${index}`, status: 'pending' as const }))
    setTemplates((current) => [savedTemplate, ...current])
    setActivities((current) => [...generated, ...current])
    void persistCloudTemplate(savedTemplate, generated)
    notify(generated.length ? `JSON válido: ${generated.length} propuesta${generated.length === 1 ? '' : 's'} creada${generated.length === 1 ? '' : 's'} para revisión.` : 'JSON válido, pero no contiene información suficiente para crear actividades.')
    show('proposals')
  }
  const reviewActivity = (id: string, status: 'published' | 'draft') => {
    const target = activities.find((item) => item.id === id)
    if (status === 'published' && target?.needsRepair) {
      return notify('Corrige primero esta actividad en el editor antes de aprobarla.')
    }
    setActivities((current) => current.map((item) => item.id === id ? { ...item, status } : item))
    if (supabase && authProfile && isCloudId(id)) {
      const ownerId = authProfile.id
      void supabase.from('activities').update({ status }).eq('id', id).eq('owner_id', ownerId).then(({ error }) => {
        if (error) queueSync('activity_status', { id, status, ownerId }, 'El estado se actualizó localmente; quedó pendiente de sincronización.', ownerId)
        else markSynced()
      })
    }
    notify(status === 'published' ? 'Propuesta aprobada y publicada.' : 'Propuesta devuelta a borradores.')
  }

  const reviewBatch = (ids: string[], status: 'published' | 'draft') => {
    if (!ids.length) return
    const repairBlockedIds = new Set(activities.filter((item) => item.needsRepair).map((item) => item.id))
    const eligibleIds = status === 'published' ? ids.filter((id) => !repairBlockedIds.has(id)) : ids
    if (!eligibleIds.length) {
      return notify('Corrige primero las actividades con observaciones antes de publicarlas.')
    }
    const idSet = new Set(eligibleIds)
    setActivities((current) => current.map((item) => idSet.has(item.id) ? { ...item, status } : item))
    if (supabase && authProfile) {
      const client = supabase
      const ownerId = authProfile.id
      const cloudIds = eligibleIds.filter(isCloudId)
      if (cloudIds.length > 0) {
        void client.from('activities').update({ status }).in('id', cloudIds).eq('owner_id', ownerId).then(({ error }) => {
          if (error) {
            cloudIds.forEach((id) => queueSync('activity_status', { id, status, ownerId }, 'El estado se actualizó localmente; quedó pendiente de sincronización.', ownerId))
          } else {
            markSynced()
          }
        })
      }
    }
    notify(status === 'published' ? `${eligibleIds.length} propuesta${eligibleIds.length === 1 ? '' : 's'} aprobada${eligibleIds.length === 1 ? '' : 's'} y publicada${eligibleIds.length === 1 ? '' : 's'}.` : `${eligibleIds.length} propuesta${eligibleIds.length === 1 ? '' : 's'} devuelta${eligibleIds.length === 1 ? '' : 's'} a borradores.`)
  }

  const createRoomFromProposals = (activityIds: string[]) => {
    if (!activityIds.length) return
    const repairBlockedIds = new Set(activities.filter((item) => item.needsRepair).map((item) => item.id))
    const eligibleIds = activityIds.filter((id) => !repairBlockedIds.has(id))
    if (!eligibleIds.length) {
      return notify('Las actividades seleccionadas requieren reparación en el editor antes de ir a una sala.')
    }
    const idSet = new Set(eligibleIds)
    setActivities((current) => current.map((act) => idSet.has(act.id) && act.status === 'pending' ? { ...act, status: 'published' as const } : act))
    if (supabase && authProfile) {
      const ownerId = authProfile.id
      const cloudIds = eligibleIds.filter(isCloudId)
      if (cloudIds.length > 0) {
        void supabase.from('activities').update({ status: 'published' }).in('id', cloudIds).eq('owner_id', ownerId).then(({ error }) => {
          if (error) {
            cloudIds.forEach((id) => queueSync('activity_status', { id, status: 'published', ownerId }, 'Estado publicado pendiente de sincronización.', ownerId))
          } else {
            markSynced()
          }
        })
      }
    }
    setPreselectedRoomActivityIds(eligibleIds)
    show('rooms')
    notify(`Se preparó la sala con ${eligibleIds.length} actividad${eligibleIds.length === 1 ? '' : 'es'}. Configura los ajustes de la evaluación.`)
  }

  const persistCloudRoom = async (
    room: Room,
    localId: string,
    queueOnFailure = true,
    localActivitiesSnapshot?: Record<string, Activity>
  ): Promise<boolean> => {
    if (!supabase) return false
    if (!authProfile) {
      notify('Inicia sesión como docente para sincronizar la sala con la nube.')
      return false
    }

    let currentActivityIds = [...room.activityIds]
    const workingSnapshot = buildLocalActivitiesSnapshot(currentActivityIds, activities, localActivitiesSnapshot)

    const uniqueLocalActivityIds: string[] = []
    const seenLocalIds = new Set<string>()
    for (const id of currentActivityIds) {
      if (!isCloudId(id) && !seenLocalIds.has(id)) {
        seenLocalIds.add(id)
        uniqueLocalActivityIds.push(id)
      }
    }

    const syncLocalRoomRefs = (nextIds: string[]) => {
      setRooms((current) => current.map((r) => (r.id === localId ? { ...r, activityIds: nextIds, activities: nextIds } : r)))
      try {
        const storedRooms = readStorage<Partial<Room>[]>('edueval-rooms', []).map(normalizeRoom)
        localStorage.setItem(
          'edueval-rooms',
          JSON.stringify(storedRooms.map((r) => (r.id === localId ? { ...r, activityIds: nextIds, activities: nextIds } : r)))
        )
      } catch {
        // Ignorar errores de almacenamiento al persistir avance parcial de sala
      }
    }

    if (uniqueLocalActivityIds.length > 0) {
      for (const locId of uniqueLocalActivityIds) {
        const localAct = activities.find((a) => a.id === locId) ?? workingSnapshot[locId]
        if (!localAct) {
          const updatedRoom = { ...room, activityIds: currentActivityIds, activities: currentActivityIds }
          if (queueOnFailure) {
            queueSync(
              'room',
              { room: updatedRoom, localId, ownerId: authProfile.id, localActivitiesSnapshot: workingSnapshot },
              'La sala contiene actividades no encontradas localmente; sincronización pausada.',
              authProfile.id
            )
          }
          return false
        }
        const syncedAct = await persistCloudActivity(localAct, locId, false)
        if (!syncedAct || !isCloudId(syncedAct.id)) {
          const updatedRoom = { ...room, activityIds: currentActivityIds, activities: currentActivityIds }
          setRooms((current) => current.map((r) => (r.id === localId ? updatedRoom : r)))
          if (queueOnFailure) {
            queueSync(
              'room',
              { room: updatedRoom, localId, ownerId: authProfile.id, localActivitiesSnapshot: workingSnapshot },
              'Sala creada en el respaldo local; sus actividades quedaron pendientes de sincronización.',
              authProfile.id
            )
          }
          return false
        }
        delete workingSnapshot[locId]
        currentActivityIds = currentActivityIds.map((id) => (id === locId ? syncedAct.id : id))
        room = { ...room, activityIds: currentActivityIds, activities: currentActivityIds }
        syncLocalRoomRefs(currentActivityIds)

        const patchedQueue = updateSyncItemPayload(
          { kind: 'room', ownerId: authProfile.id, entityKey: localId },
          {
            room,
            localId,
            ownerId: authProfile.id,
            localActivitiesSnapshot: workingSnapshot,
          }
        )
        if (patchedQueue.updated) {
          setSyncQueue(patchedQueue.queue)
        }
      }
    }

    const roomColumns = 'id, owner_id, name, code, instructions, status, question_count, student_limit, time_minutes, score_per_question, shuffle_questions, allow_back, created_at, started_at, finished_at, archived_at'
    let data: unknown = null
    let error: { message: string } | null = null
    if (!queueOnFailure) {
      const existing = await supabase.from('rooms').select(roomColumns).eq('owner_id', authProfile.id).eq('code', room.code).maybeSingle()
      data = existing.data
      error = existing.error
    }
    if (!data && !error) {
      const inserted = await supabase.from('rooms').insert({
        owner_id: authProfile.id,
        name: room.name,
        code: room.code,
        instructions: room.instructions,
        status: room.status,
        question_count: room.questionCount,
        student_limit: room.limit,
        time_minutes: room.time,
        score_per_question: room.scorePerQuestion,
        shuffle_questions: room.shuffleQuestions,
        allow_back: room.allowBack,
        created_at: room.createdAt,
      }).select(roomColumns).single()
      data = inserted.data
      error = inserted.error
    }
    if (error || !data) {
      if (queueOnFailure) {
        queueSync(
          'room',
          { room, localId, ownerId: authProfile.id, localActivitiesSnapshot: workingSnapshot },
          'Sala creada en el respaldo local; quedó pendiente de sincronización.',
          authProfile.id
        )
      }
      return false
    }
    const cloudRoomRow = data as CloudRoomRow
    let relations: CloudRoomActivityRow[] = []
    let relationError: { message: string } | null = null
    let hadExistingRelations = false
    if (!queueOnFailure) {
      const existingRelations = await supabase.from('room_activities').select('room_id, activity_id, position').eq('room_id', cloudRoomRow.id).order('position', { ascending: true })
      relations = (existingRelations.data ?? []) as CloudRoomActivityRow[]
      relationError = existingRelations.error
      hadExistingRelations = relations.length > 0
    }
    if (!relations.length && !relationError) {
      const relationRows = currentActivityIds.map((activityId, position) => ({ room_id: cloudRoomRow.id, activity_id: activityId, position }))
      const relationResult = await supabase.from('room_activities').insert(relationRows)
      relations = relationRows
      relationError = relationResult.error
    }
    if (relationError) {
      if (!hadExistingRelations) {
        await supabase.from('rooms').delete().eq('id', cloudRoomRow.id).eq('owner_id', authProfile.id)
      }
      if (queueOnFailure) {
        queueSync(
          'room',
          { room, localId, ownerId: authProfile.id, localActivitiesSnapshot: workingSnapshot },
          'La sala quedó local; sus actividades quedaron pendientes de vinculación.',
          authProfile.id
        )
      }
      return false
    }
    const cloudRoom = cloudRoomToLocal(cloudRoomRow, relations)
    setRooms((current) => current.map((item) => item.id === localId ? cloudRoom : item))
    try {
      const storedRooms = readStorage<Partial<Room>[]>('edueval-rooms', []).map(normalizeRoom)
      localStorage.setItem('edueval-rooms', JSON.stringify(storedRooms.map((item) => item.id === localId ? cloudRoom : item)))
    } catch {
      // Ignorar errores de almacenamiento al persistir sala sincronizada
    }
    notify('Sala sincronizada con Supabase y lista para compartir.')
    markSynced()
    return true
  }

  const persistCloudRoomTransition = async (room: Room, status: RoomStatus, at: string, queueOnFailure = true) => {
    if (!supabase || !authProfile) return false
    let cloudRoomId: string | null = isCloudId(room.id)
      ? room.id
      : (rooms.find((item) => item.code === room.code && isCloudId(item.id))?.id ?? null)
    if (!cloudRoomId && !queueOnFailure) {
      const { data: foundRoom, error: lookupError } = await supabase
        .from('rooms')
        .select('id')
        .eq('owner_id', authProfile.id)
        .eq('code', room.code)
        .maybeSingle()
      if (!lookupError && foundRoom && typeof foundRoom.id === 'string' && isCloudId(foundRoom.id)) {
        cloudRoomId = foundRoom.id
      }
    }
    if (!cloudRoomId) {
      if (queueOnFailure) {
        queueSync(
          'room_transition',
          { roomCode: room.code, status, at, ownerId: authProfile.id },
          'El cambio de estado quedó pendiente hasta sincronizar la sala.',
          authProfile.id
        )
      }
      return false
    }
    const update: Record<string, string | null> = { status }
    if (status === 'active') update.started_at = at
    if (status === 'finished') update.finished_at = at
    if (status === 'archived') update.archived_at = at
    const { error } = await supabase.from('rooms').update(update).eq('id', cloudRoomId).eq('owner_id', authProfile.id)
    if (error) {
      if (queueOnFailure) {
        queueSync(
          'room_transition',
          { roomCode: room.code, status, at, ownerId: authProfile.id },
          'El estado quedó localmente; el cambio quedó pendiente de sincronización.',
          authProfile.id
        )
      }
      return false
    }
    markSynced()
    return true
  }

  const createRoom = (settings: RoomSettings) => {
    if (settings.activityIds.length < 1) return notify('Selecciona al menos una actividad para crear la sala.')
    const count = settings.activityIds.length
    const room: Room = {
      ...settings,
      questionCount: count,
      id: `r${Date.now()}`,
      code: `EDU-${Math.floor(100 + Math.random() * 899)}`,
      activities: [...settings.activityIds],
      status: 'ready',
      createdAt: new Date().toISOString(),
    }
    setRooms((current) => [room, ...current])
    void persistCloudRoom(room, room.id)
    notify('Sala lista para iniciar. Ábrela cuando quieras compartir el código.')
  }
  const transitionRoom = (id: string, status: RoomStatus) => {
    const room = rooms.find((item) => item.id === id)
    if (!room) return
    const at = new Date().toISOString()
    const nextRoom = { ...room, status, startedAt: status === 'active' ? at : room.startedAt, finishedAt: status === 'finished' ? at : room.finishedAt, archivedAt: status === 'archived' ? at : room.archivedAt }
    setRooms((current) => current.map((item) => item.id === id ? nextRoom : item))
    void persistCloudRoomTransition(room, status, at)
    const labels: Record<RoomStatus, string> = { draft: 'borrador', ready: 'lista para iniciar', waiting: 'abierta para estudiantes', active: 'iniciada', finished: 'finalizada', archived: 'archivada' }
    notify(`Sala ${labels[status]}.`)
  }
  const duplicateRoom = (room: Room) => {
    const copy: Room = { ...room, id: `r${Date.now()}`, code: `EDU-${Math.floor(100 + Math.random() * 899)}`, status: 'ready', createdAt: new Date().toISOString(), startedAt: undefined, finishedAt: undefined, archivedAt: undefined }
    setRooms((current) => [copy, ...current])
    void persistCloudRoom(copy, copy.id)
    notify('Sala duplicada como una nueva evaluación lista para iniciar.')
  }

  const deleteRoom = async (room: Room) => {
    if (!window.confirm(`¿Deseas eliminar la sala “${room.name}” (${room.code}) y todos sus registros asociados? Esta acción dejará limpia la app y no se puede deshacer.`)) return
    if (isCloudId(room.id)) {
      // RC-FIX-03 (LAB-RC-001): una sala en la nube solo se elimina localmente si la nube confirmó cada borrado.
      if (!supabase || !authProfile) {
        notify(`No se pudo eliminar la sala “${room.name}”: inicia sesión con conexión a la nube e inténtalo de nuevo.`)
        return
      }
      const cloud = supabase
      try {
        const steps = [
          { label: 'intentos', run: () => cloud.from('attempts').delete().eq('room_id', room.id) },
          { label: 'participantes', run: () => cloud.from('room_participants').delete().eq('room_id', room.id) },
          { label: 'actividades de la sala', run: () => cloud.from('room_activities').delete().eq('room_id', room.id) },
        ]
        for (const step of steps) {
          const { error: stepError } = await step.run()
          if (stepError) {
            notify(`No se pudo eliminar la sala “${room.name}” (${step.label}): ${stepError.message}. No se borró nada localmente.`)
            return
          }
        }
        const { data: deletedRows, error } = await cloud.from('rooms').delete().eq('id', room.id).eq('owner_id', authProfile.id).select('id')
        if (error || !deletedRows || deletedRows.length === 0) {
          notify(`No se pudo eliminar la sala “${room.name}” en la nube${error ? `: ${error.message}` : ''}. No se borró nada localmente.`)
          return
        }
        markSynced()
      } catch (deleteError) {
        notify(`No se pudo eliminar la sala “${room.name}”: ${deleteError instanceof Error ? deleteError.message : 'error de conexión'}. No se borró nada localmente.`)
        return
      }
    }
    setRooms((current) => current.filter((item) => item.id !== room.id))
    setAttempts((current) => current.filter((a) => a.roomId !== room.id && a.roomCode !== room.code))
    if (studentRoom?.id === room.id) leaveStudentSession()
    notify(`Sala “${room.name}” eliminada correctamente.`)
  }
  const shareRoomCode = async (room: Room) => {
    try { await navigator.clipboard?.writeText(room.code); notify(`Código ${room.code} copiado para compartir.`) } catch { notify(`Comparte el código ${room.code} con tu grupo.`) }
  }

  const persistCloudAttempt = async (
    record: StudentAttempt,
    participantId: string | null,
    guestToken = studentGuestToken,
    responses = studentResponses
  ): Promise<
    | { status: 'confirmed'; attemptId: string; alreadySaved?: boolean }
    | { status: 'pending_sync'; reason: string; httpStatus: number | null; retryAfterSeconds: number | null }
    | { status: 'rejected'; error: string; httpStatus: number | null; code: string | null }
  > => {
    if (!supabase || !participantId || !guestToken || !isCloudId(record.roomId)) {
      return { status: 'rejected', error: 'Parámetros de sesión inválidos o sala local.', httpStatus: null, code: null }
    }
    const basePayload = buildCloudSubmitPayload({
      roomId: record.roomId,
      roomCode: record.roomCode,
      participantId,
      guestToken,
      activitySequence: record.answers.map((answer) => ({ activityId: answer.activityId, occurrenceId: answer.occurrenceId })),
      responses,
      answerTimes: Object.fromEntries(record.answers.map((answer, index) => [index, answer.timeSeconds])),
      startedAt: record.startedAt,
      finishedAt: record.finishedAt,
      status: record.status,
      events: record.events,
    })
    let data: unknown = null
    let error: unknown = null
    try {
      const res = await supabase.functions.invoke('student-room-guest', {
        body: {
          ...basePayload,
          attempt: {
            ...basePayload.attempt,
            totalQuestions: record.totalQuestions,
            answeredCount: record.answeredCount,
            omittedCount: record.omittedCount,
            correctCount: record.correctCount,
            score: record.score,
            maxScore: record.maxScore,
            answers: record.answers,
          },
        },
      })
      data = res.data
      error = res.error
    } catch (invokeErr) {
      error = invokeErr
    }
    const rawAttemptId = isRecord(data) && typeof data.attemptId === 'string' ? data.attemptId.trim() : ''
    const hasValidServerAttemptId = rawAttemptId.length > 0
    if (!error && isRecord(data) && data.ok === true && hasValidServerAttemptId) {
      setIsOnline(true)
      markSynced()
      return { status: 'confirmed', attemptId: rawAttemptId, alreadySaved: Boolean(data.alreadySaved) }
    }
    const parsed = await parseGuestFunctionResponse(error, data, 'No se pudo confirmar el identificador de entrega en el servidor.')
    const classified = classifyGuestSubmitFailure(parsed, hasValidServerAttemptId)
    if (classified.outcome === 'rejected') {
      return { status: 'rejected', error: classified.error, httpStatus: classified.httpStatus, code: classified.code }
    }
    return {
      status: 'pending_sync',
      reason: classified.reason,
      httpStatus: classified.httpStatus,
      retryAfterSeconds: classified.retryAfterSeconds,
    }
  }

  const flushStudentSyncQueue = async (manual = false) => {
    if (!supabase || studentSyncingRef.current) return
    const pending = readStudentSyncQueue()

    // Si la cola en localStorage está vacía (por ejemplo tras QuotaExceededError),
    // permitir el reintento manual directo desde memoria cuando la entrega está pending_sync.
    if (!pending.length) {
      if (
        manual &&
        studentFinished &&
        studentSubmissionStatus === 'pending_sync' &&
        studentRoom &&
        isCloudId(studentRoom.id) &&
        lastStudentAttempt &&
        studentParticipantId &&
        studentGuestToken
      ) {
        const logicalId = studentLogicalAttemptId || lastStudentAttempt.id
        const inFlightKey = `${studentRoom.id}::${studentParticipantId}::${logicalId}`
        if (inFlightAttemptKeysRef.current.has(inFlightKey)) return
        inFlightAttemptKeysRef.current.add(inFlightKey)
        studentSyncingRef.current = true
        setStudentSyncing(true)
        try {
          const targetRoomId = studentRoom.id
          const targetParticipantId = studentParticipantId
          const res = await persistCloudAttempt(lastStudentAttempt, targetParticipantId, studentGuestToken, studentResponses)
          const matchesActive =
            activeStudentSessionRef.current?.roomId === targetRoomId &&
            activeStudentSessionRef.current?.participantId === targetParticipantId
          if (!matchesActive) return
          if (res.status === 'confirmed') {
            setStudentSubmissionStatus('confirmed')
            setStudentSubmissionError(null)
            setStudentServerAttemptId(res.attemptId)
            setStudentDurableBackupOk(true)
            setStudentBackupError(null)
            setLastStudentAttempt((curr) => (curr ? { ...curr, id: res.attemptId } : curr))
            notify('¡Tu evaluación fue sincronizada con éxito en el servidor docente!')
          } else if (res.status === 'rejected') {
            removeStudentAttemptGuardKey(targetRoomId, lastStudentAttempt.studentName)
            setStudentSubmissionStatus('rejected')
            setStudentSubmissionError(res.error)
            if (res.httpStatus === 401 || res.httpStatus === 403 || res.httpStatus === 404) {
              studentPollingDisabledRef.current = true
            }
            notify(res.error)
          } else {
            if (res.retryAfterSeconds) {
              studentAutoFlushBlockedUntilRef.current = Math.max(
                studentAutoFlushBlockedUntilRef.current,
                Date.now() + res.retryAfterSeconds * 1000
              )
            }
            setStudentSubmissionError(res.reason)
            notify(res.reason)
          }
        } finally {
          inFlightAttemptKeysRef.current.delete(inFlightKey)
          studentSyncingRef.current = false
          setStudentSyncing(false)
        }
      }
      return
    }

    studentSyncingRef.current = true
    setStudentSyncing(true)
    try {
      const nowMs = Date.now()
      for (const item of pending) {
        if (!manual && (!isSyncItemReadyForRetry(item, nowMs) || nowMs < studentAutoFlushBlockedUntilRef.current)) {
          continue
        }
        const payload = isRecord(item.payload) ? item.payload : null
        if (!payload || !isRecord(payload.record) || typeof payload.participantId !== 'string') {
          const rm = removeSyncItemDurable(item.id)
          setSyncQueue(rm.queue)
          continue
        }
        const guestToken = typeof payload.guestToken === 'string' && payload.guestToken.trim()
          ? payload.guestToken.trim()
          : ''
        const attemptRecord = payload.record as StudentAttempt
        const roomId = typeof payload.roomId === 'string' ? payload.roomId : attemptRecord.roomId
        const roomCode = typeof payload.roomCode === 'string' ? payload.roomCode : attemptRecord.roomCode
        const logicalAttemptId = typeof payload.logicalAttemptId === 'string' ? payload.logicalAttemptId : attemptRecord.id
        if (!guestToken) {
          const failRes = markSyncItemFailedDurable(item.id, 'Falta el token de invitado original para autenticar la entrega del participante.')
          setSyncQueue(failRes.queue)
          continue
        }
        const inFlightKey = `${roomId}::${payload.participantId}::${logicalAttemptId}`
        if (inFlightAttemptKeysRef.current.has(inFlightKey)) {
          continue
        }
        inFlightAttemptKeysRef.current.add(inFlightKey)
        let result: Awaited<ReturnType<typeof persistCloudAttempt>>
        try {
          const attemptResponses = isRecord(payload.responses) ? (payload.responses as Record<number, ActivityResponse>) : {}
          result = await persistCloudAttempt(attemptRecord, payload.participantId, guestToken, attemptResponses)
        } finally {
          inFlightAttemptKeysRef.current.delete(inFlightKey)
        }

        const matchesActiveSession =
          activeStudentSessionRef.current?.roomId === roomId &&
          activeStudentSessionRef.current?.participantId === payload.participantId

        if (result.status === 'confirmed') {
          const rm = removeAttemptSyncItems({
            id: item.id,
            participantId: payload.participantId,
            roomId,
            roomCode,
            logicalAttemptId,
          })
          setSyncQueue(rm.queue)
          if (matchesActiveSession) {
            setStudentSubmissionStatus('confirmed')
            setStudentSubmissionError(null)
            setStudentServerAttemptId(result.attemptId)
            setStudentDurableBackupOk(true)
            setStudentBackupError(null)
            setLastStudentAttempt((curr) => (curr && curr.id === attemptRecord.id ? { ...curr, id: result.attemptId } : curr))
            notify('¡Tu evaluación fue sincronizada con éxito en el servidor docente!')
          }
        } else if (result.status === 'rejected') {
          const rm = removeAttemptSyncItems({
            id: item.id,
            participantId: payload.participantId,
            roomId,
            roomCode,
            logicalAttemptId,
          })
          setSyncQueue(rm.queue)
          removeStudentAttemptGuardKey(roomId, attemptRecord.studentName)
          if (matchesActiveSession) {
            setStudentSubmissionStatus('rejected')
            setStudentSubmissionError(result.error)
            if (result.httpStatus === 401 || result.httpStatus === 403 || result.httpStatus === 404) {
              studentPollingDisabledRef.current = true
            }
            notify(result.error)
          }
        } else {
          const failRes = markSyncItemFailedDurable(item.id, result.reason, {
            status: result.httpStatus ?? undefined,
            retryAfterSeconds: result.retryAfterSeconds,
          })
          setSyncQueue(failRes.queue)
          if (result.retryAfterSeconds) {
            studentAutoFlushBlockedUntilRef.current = Math.max(
              studentAutoFlushBlockedUntilRef.current,
              Date.now() + result.retryAfterSeconds * 1000
            )
          }
          if (matchesActiveSession) {
            setStudentSubmissionError(result.reason)
            if (manual) notify(result.reason)
          }
        }
      }
    } finally {
      studentSyncingRef.current = false
      setStudentSyncing(false)
    }
  }

  const flushSyncQueue = async (manual = false) => {
    if (!supabase || !authProfile || syncingRef.current) return
    const pending = readOwnedTeacherSyncQueue(authProfile.id)
    if (!pending.length) return
    syncingRef.current = true
    setSyncing(true)
    try {
      const nowMs = Date.now()
      for (const item of pending) {
        if (item.ownerId?.trim() !== authProfile.id) continue
        if (!manual && !isSyncItemReadyForRetry(item, nowMs)) continue

        const payload = isRecord(item.payload) ? item.payload : {}
        let synced = false
        let handledVersionRemoval = false

        if (item.kind === 'activity' && isRecord(payload.activity) && typeof payload.localId === 'string') {
          synced = Boolean(await persistCloudActivity(payload.activity as Activity, payload.localId, false))
        } else if (item.kind === 'activity_update' && isRecord(payload.activity)) {
          const act = payload.activity as Activity
          const editUpdatedAt =
            (typeof act.updatedAt === 'string' && act.updatedAt) ||
            (typeof payload.updatedAt === 'string' && payload.updatedAt) ||
            item.entityVersion ||
            item.createdAt
          const result = await supabase
            .from('activities')
            .update({
              title: act.title,
              prompt: act.prompt,
              options: act.options,
              answer: act.answer,
              feedback: act.feedback,
              details: act.details ?? {},
              difficulty: act.difficulty,
              topic: act.topic,
              type: act.type,
              updated_at: editUpdatedAt,
            })
            .eq('id', act.id)
            .eq('owner_id', authProfile.id)
            .or(`updated_at.is.null,updated_at.lte.${editUpdatedAt}`)
            .select('id, updated_at')

          if (!result.error && result.data?.length) {
            synced = true
          } else if (!result.error) {
            const { data: currentRow, error: lookupError } = await supabase
              .from('activities')
              .select('id, updated_at')
              .eq('id', act.id)
              .eq('owner_id', authProfile.id)
              .maybeSingle()
            if (
              (!lookupError && !currentRow) ||
              (currentRow && typeof currentRow.updated_at === 'string' && Date.parse(currentRow.updated_at) >= Date.parse(editUpdatedAt))
            ) {
              // Registro eliminado en la nube o versión más reciente ya guardada: retirar ítem obsoleto
              synced = true
            }
          } else if (result.error.code === '22P02' || result.error.code === '23503') {
            // Error permanente (UUID temporal obsoleto o referencia eliminada): evitar bucle infinito
            synced = true
          }
          if (synced) {
            const rm = removeSyncItemsForEntityIfNotNewer('activity_update', act.id, authProfile.id, item.clientRevision, editUpdatedAt)
            setSyncQueue(rm.queue)
            handledVersionRemoval = true
            markSynced()
          }
        } else if (item.kind === 'template' && isRecord(payload.template) && Array.isArray(payload.generated)) {
          synced = await persistCloudTemplate(payload.template as EvaluationTemplate, payload.generated as Activity[], false)
        } else if (item.kind === 'template_update' && isRecord(payload.template)) {
          const tmpl = payload.template as EvaluationTemplate
          const editUpdatedAt =
            (typeof tmpl.updatedAt === 'string' && tmpl.updatedAt) ||
            (typeof payload.updatedAt === 'string' && payload.updatedAt) ||
            item.entityVersion ||
            item.createdAt
          const result = await supabase
            .from('evaluation_templates')
            .update({
              title: tmpl.title,
              subject: tmpl.subject,
              description: tmpl.description,
              objective: tmpl.objective,
              competency: tmpl.competency,
              difficulty: tmpl.difficulty,
              content: {
                concepts: tmpl.concepts,
                situations: tmpl.situations,
                processSteps: tmpl.processSteps,
                categories: tmpl.categories,
                source: tmpl.source,
                schemaVersion: tmpl.schemaVersion,
              },
              status: tmpl.status,
              updated_at: editUpdatedAt,
            })
            .eq('id', tmpl.id)
            .eq('owner_id', authProfile.id)
            .or(`updated_at.is.null,updated_at.lte.${editUpdatedAt}`)
            .select('id, updated_at')

          if (!result.error && result.data?.length) {
            synced = true
          } else if (!result.error) {
            const { data: currentRow, error: lookupError } = await supabase
              .from('evaluation_templates')
              .select('id, updated_at')
              .eq('id', tmpl.id)
              .eq('owner_id', authProfile.id)
              .maybeSingle()
            if (
              (!lookupError && !currentRow) ||
              (currentRow && typeof currentRow.updated_at === 'string' && Date.parse(currentRow.updated_at) >= Date.parse(editUpdatedAt))
            ) {
              synced = true
            }
          } else if (result.error.code === '22P02' || result.error.code === '23503') {
            synced = true
          }
          if (synced) {
            const rm = removeSyncItemsForEntityIfNotNewer('template_update', tmpl.id, authProfile.id, item.clientRevision, editUpdatedAt)
            setSyncQueue(rm.queue)
            handledVersionRemoval = true
            markSynced()
          }
        } else if (item.kind === 'room' && isRecord(payload.room) && typeof payload.localId === 'string') {
          const snapshot = isRecord(payload.localActivitiesSnapshot)
            ? (payload.localActivitiesSnapshot as Record<string, Activity>)
            : undefined
          synced = await persistCloudRoom(payload.room as Room, payload.localId, false, snapshot)
        } else if (item.kind === 'room_transition' && typeof payload.roomCode === 'string' && typeof payload.status === 'string' && typeof payload.at === 'string') {
          const room = rooms.find((candidate) => candidate.code === payload.roomCode) ?? normalizeRoom({ id: '', code: payload.roomCode })
          synced = await persistCloudRoomTransition(room, payload.status as RoomStatus, payload.at, false)
          if (!synced) {
            const hasPendingRoomCreate = pending.some(
              (other) => other.kind === 'room' && isRecord(other.payload) && isRecord(other.payload.room) && other.payload.room.code === payload.roomCode
            )
            if (!hasPendingRoomCreate) {
              const { data: existingRoom, error: roomCheckError } = await supabase
                .from('rooms')
                .select('id')
                .eq('owner_id', authProfile.id)
                .eq('code', payload.roomCode)
                .maybeSingle()
              if (!roomCheckError && !existingRoom) {
                // La sala ya fue eliminada en la nube y no hay creación pendiente: limpiar transición huérfana
                synced = true
              }
            }
          }
        } else if (item.kind === 'activity_status' && typeof payload.id === 'string' && typeof payload.status === 'string') {
          const result = await supabase.from('activities').update({ status: payload.status }).eq('id', payload.id).eq('owner_id', authProfile.id)
          synced = !result.error || result.error.code === '22P02' || result.error.code === '23503'
          if (!result.error) markSynced()
        }

        if (synced) {
          if (!handledVersionRemoval) {
            const rm = removeSyncItemDurable(item.id)
            setSyncQueue(rm.queue)
          }
        } else {
          const failRes = markSyncItemFailedDurable(item.id, 'No se pudo completar la sincronización.')
          setSyncQueue(failRes.queue)
        }
      }
    } finally {
      syncingRef.current = false
      setSyncing(false)
    }
  }

  useEffect(() => {
    if (!isOnline || !authSession || !authProfile || syncing) return
    const ownedPending = readOwnedTeacherSyncQueue(authProfile.id)
    if (ownedPending.length === 0) return

    const nowMs = Date.now()
    const readyNow = ownedPending.some((item) => isSyncItemReadyForRetry(item, nowMs))
    if (readyNow) {
      void flushSyncQueue(false)
      return
    }

    const nextWakeMs = ownedPending.reduce((earliest, item) => {
      const t = item.nextRetryAt ? Date.parse(item.nextRetryAt) : nowMs
      return Math.min(earliest, Number.isFinite(t) ? t : nowMs)
    }, Number.POSITIVE_INFINITY)

    if (Number.isFinite(nextWakeMs)) {
      const timer = window.setTimeout(() => {
        void flushSyncQueue(false)
      }, Math.max(250, nextWakeMs - nowMs))
      return () => window.clearTimeout(timer)
    }
  }, [isOnline, authSession, authProfile, syncing, syncQueue])

  useEffect(() => {
    if (role !== 'student' || !isOnline || studentSyncing) return
    if (finishingAttemptRef.current || studentSubmissionStatus === 'submitting') return
    const pendingAttempts = readStudentSyncQueue()
    if (pendingAttempts.length === 0) return

    const nowMs = Date.now()
    const readyNow = pendingAttempts.some((item) => {
      const p = isRecord(item.payload) ? item.payload : null
      const rec = p && isRecord(p.record) ? p.record : null
      const rId = typeof p?.roomId === 'string' ? p.roomId : typeof rec?.roomId === 'string' ? rec.roomId : ''
      const pId = typeof p?.participantId === 'string' ? p.participantId : typeof rec?.participantId === 'string' ? rec.participantId : ''
      const lId = typeof p?.logicalAttemptId === 'string' ? p.logicalAttemptId : typeof rec?.id === 'string' ? rec.id : 'single'
      const key = `${rId}::${pId}::${lId}`
      if (inFlightAttemptKeysRef.current.has(key)) return false
      return isSyncItemReadyForRetry(item, nowMs) && nowMs >= studentAutoFlushBlockedUntilRef.current
    })
    if (readyNow) {
      void flushStudentSyncQueue(false)
      return
    }

    const nextWakeMs = pendingAttempts.reduce((earliest, item) => {
      const t = item.nextRetryAt ? Date.parse(item.nextRetryAt) : nowMs
      const itemMs = Number.isFinite(t) ? t : nowMs
      return Math.min(earliest, Math.max(itemMs, studentAutoFlushBlockedUntilRef.current))
    }, Number.POSITIVE_INFINITY)

    if (Number.isFinite(nextWakeMs)) {
      const timer = window.setTimeout(() => {
        void flushStudentSyncQueue(false)
      }, Math.max(250, nextWakeMs - nowMs))
      return () => window.clearTimeout(timer)
    }
  }, [role, isOnline, studentSyncing, syncQueue, studentSubmissionStatus])

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true)
      if (role === 'student') {
        void flushStudentSyncQueue(false)
      } else if (authProfile) {
        void flushSyncQueue(false)
      }
    }
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [role, authProfile, studentGuestToken, studentParticipantId])

  const finishStudentAttempt = async (reason: 'completed' | 'timeout' = 'completed', finalEvent?: AttemptEvent, responsesOverride?: Record<number, ActivityResponse>) => {
    if (!studentRoom || studentSubmissionStatus === 'submitting' || finishingAttemptRef.current) return
    const targetRoom = studentRoom
    const targetParticipantId = studentParticipantId
    const targetGuestToken = studentGuestToken
    const logicalAttemptId = studentLogicalAttemptId || `attempt-${targetRoom.id}-${targetParticipantId || studentName.trim().toLowerCase()}`
    const inFlightKey = `${targetRoom.id}::${targetParticipantId || 'local'}::${logicalAttemptId}`
    if (inFlightAttemptKeysRef.current.has(inFlightKey)) return

    let closedLocally = false
    finishingAttemptRef.current = true
    inFlightAttemptKeysRef.current.add(inFlightKey)
    try {
      setStudentSubmissionStatus('submitting')
      setStudentSubmissionError(null)
      const effectiveResponses = responsesOverride ?? studentResponses
      const key = studentAttemptKey(targetRoom.id, studentName)
      try {
        const storedKeys = readStorage<string[]>('edueval-attempts', [])
        if (!storedKeys.includes(key)) localStorage.setItem('edueval-attempts', JSON.stringify([...storedKeys, key]))
      } catch {
        // Ignorar error de cuota en clave de bloqueo local; la cola durable reporta backupOk
      }

      const activityIds = studentQuestionIds.length ? studentQuestionIds : targetRoom.activities
      const finishTime = new Date().toISOString()
      const eventsList: AttemptEvent[] = [
        ...studentEvents,
        ...(finalEvent ? [finalEvent] : []),
        { type: reason === 'timeout' ? 'timeout' : 'finished', at: finishTime },
      ]
      let record = buildStudentAttemptRecord({
        attemptId: logicalAttemptId,
        room: targetRoom,
        studentName,
        questionIds: activityIds,
        occurrenceIds: studentOccurrenceIds,
        activities,
        responses: effectiveResponses,
        answerTimes: studentAnswerTimes,
        startedAt: studentStartedAt || finishTime,
        finishedAt: finishTime,
        status: reason,
        events: eventsList,
      })

      setStudentLogicalAttemptId(logicalAttemptId)
      setStudentFinishedAt(finishTime)
      setStudentFinishReason(reason)
      setStudentServerAttemptId(null)
      setAttempts((current) => current.some((item) => studentAttemptKey(item.roomId, item.studentName) === key) ? current : [record, ...current])
      setLastStudentAttempt(record)
      setStudentFinished(true)
      closedLocally = true
      setSubmitted(false)

      const immediateSnapshot: StudentSessionSnapshot = {
        studentName,
        roomCode: targetRoom.code,
        room: targetRoom,
        participantId: targetParticipantId || '',
        guestToken: targetGuestToken || '',
        questionIds: studentQuestionIds,
        occurrenceIds: studentOccurrenceIds,
        responses: effectiveResponses,
        answerTimes: studentAnswerTimes,
        startedAt: studentStartedAt,
        events: eventsList,
        finished: true,
        playIndex,
        submitted: false,
        submissionStatus: 'submitting',
        logicalAttemptId,
        finishedAt: finishTime,
        finishReason: reason,
        attemptRecord: record,
        serverAttemptId: null,
        submissionError: null,
        durableBackupOk: studentDurableBackupOk,
      }
      if (targetParticipantId && targetGuestToken) {
        try {
          sessionStorage.setItem(studentSessionStorageKey, JSON.stringify(immediateSnapshot))
        } catch {
          // Ignorar error de almacenamiento de sesión
        }
      }

      if (supabase && isCloudId(targetRoom.id)) {
        const durableRes = enqueueSyncItemDurable('attempt', {
          record,
          participantId: targetParticipantId,
          guestToken: targetGuestToken,
          roomId: targetRoom.id,
          roomCode: targetRoom.code,
          logicalAttemptId,
          responses: effectiveResponses,
          occurrenceIds: studentOccurrenceIds,
          enqueuedAt: finishTime,
        })
        setSyncQueue(durableRes.queue)
        if (!durableRes.ok) {
          setStudentDurableBackupOk(false)
          setStudentBackupError(durableRes.message || 'No se pudo guardar el respaldo en el almacenamiento local del navegador.')
        } else {
          setStudentDurableBackupOk(true)
          setStudentBackupError(null)
        }

        const res = await persistCloudAttempt(record, targetParticipantId, targetGuestToken, effectiveResponses)
        const matchesActive =
          activeStudentSessionRef.current?.roomId === targetRoom.id &&
          activeStudentSessionRef.current?.participantId === targetParticipantId
        if (!matchesActive) return

        if (res.status === 'confirmed') {
          const rm = removeAttemptSyncItems({
            participantId: targetParticipantId ?? undefined,
            roomId: targetRoom.id,
            roomCode: targetRoom.code,
            logicalAttemptId,
          })
          setSyncQueue(rm.queue)
          record = { ...record, id: res.attemptId }
          setLastStudentAttempt(record)
          setStudentServerAttemptId(res.attemptId)
          setStudentSubmissionStatus('confirmed')
          setStudentSubmissionError(null)
          setStudentDurableBackupOk(true)
          setStudentBackupError(null)
          notify(reason === 'timeout' ? 'El tiempo terminó. Tu entrega fue confirmada por el servidor.' : 'Tu participación fue confirmada por el servidor docente.')
        } else if (res.status === 'pending_sync') {
          if (durableRes.item) {
            const failRes = markSyncItemFailedDurable(durableRes.item.id, res.reason, {
              status: res.httpStatus ?? undefined,
              retryAfterSeconds: res.retryAfterSeconds,
            })
            setSyncQueue(failRes.queue)
          }
          if (res.retryAfterSeconds) {
            studentAutoFlushBlockedUntilRef.current = Math.max(
              studentAutoFlushBlockedUntilRef.current,
              Date.now() + res.retryAfterSeconds * 1000
            )
          }
          setStudentSubmissionStatus('pending_sync')
          setStudentSubmissionError(res.reason)
          notify(
            durableRes.ok
              ? 'Tus respuestas se guardaron en el respaldo local. Quedan pendientes de sincronización.'
              : 'No se pudo confirmar ni respaldar automáticamente en este navegador. Descarga tu comprobante antes de cerrar.'
          )
        } else {
          const rm = removeAttemptSyncItems({
            participantId: targetParticipantId ?? undefined,
            roomId: targetRoom.id,
            roomCode: targetRoom.code,
            logicalAttemptId,
          })
          setSyncQueue(rm.queue)
          removeStudentAttemptGuardKey(targetRoom.id, studentName)
          setStudentSubmissionStatus('rejected')
          setStudentSubmissionError(res.error)
          if (res.httpStatus === 401 || res.httpStatus === 403 || res.httpStatus === 404) {
            studentPollingDisabledRef.current = true
          }
          notify(res.error)
        }
      } else {
        setStudentSubmissionStatus('confirmed')
        setStudentSubmissionError(null)
        notify(reason === 'timeout' ? 'El tiempo terminó. Tu participación fue registrada.' : 'Tu participación fue registrada localmente.')
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Ocurrió un error inesperado al registrar tu entrega.'
      if (!closedLocally) {
        removeStudentAttemptGuardKey(targetRoom.id, studentName)
        setStudentSubmissionStatus('working')
      } else {
        setStudentSubmissionStatus('pending_sync')
      }
      setStudentSubmissionError(errMsg)
      notify(errMsg)
    } finally {
      finishingAttemptRef.current = false
      inFlightAttemptKeysRef.current.delete(inFlightKey)
    }
  }
  const joinRoom = async () => {
    if (!roomCode.trim() || !studentName.trim()) return notify('Escribe tu nombre y el código de sala.')
    let room = rooms.find((item) => item.code.toUpperCase() === roomCode.trim().toUpperCase())
    type CloudJoinResponse = {
      participant?: { id?: string }
      activities?: CloudActivityRow[]
      room?: CloudRoomRow
      activityIds?: string[]
      occurrenceIds?: string[]
      guestToken?: string
      alreadyAttempted?: boolean
      ok?: boolean
    }
    let cloudJoinData: CloudJoinResponse | null = null
    if (!room && supabase) {
      let data: unknown = null
      let error: unknown = null
      try {
        const res = await supabase.functions.invoke('student-room-guest', {
          body: { action: 'join', code: roomCode.trim(), displayName: studentName.trim(), participantId: studentParticipantId, guestToken: studentGuestToken },
        })
        data = res.data
        error = res.error
      } catch (err) {
        error = err
      }
      if (error || !isRecord(data) || data.ok !== true || data.alreadyAttempted === true) {
        const parsed = await parseGuestFunctionResponse(error, data, 'No pudimos registrar tu ingreso. Intenta nuevamente.')
        const outcome = classifyGuestJoinOrStatusFailure(parsed)
        if (outcome === 'already_attempted') return notify('Ya tienes un intento registrado para esta sala.')
        if (outcome === 'name_conflict') return notify(parsed.message || 'Ese nombre ya está participando en la sala. Usa una variante o recupera tu sesión.')
        return notify(parsed.message)
      }
      setIsOnline(true)
      cloudJoinData = data as CloudJoinResponse
      if (typeof cloudJoinData.guestToken === 'string') {
        setStudentGuestToken(cloudJoinData.guestToken)
        try { sessionStorage.setItem('edueval-student-guest-token', cloudJoinData.guestToken) } catch {}
      }
      if (cloudJoinData.room) {
        const relations = (cloudJoinData.activityIds ?? []).map((activityId: string, position: number) => ({ room_id: cloudJoinData!.room!.id, activity_id: activityId, position }))
        room = cloudRoomToLocal(cloudJoinData.room, relations)
        setRooms((current) => mergeCloudItems(current, [room as Room]))
      }
    }
    if (!room) return notify('No encontramos una sala con ese código.')
    if (room.status === 'ready' || room.status === 'draft') return notify('La sala todavía no fue abierta por el docente.')
    if (room.status === 'finished' || room.status === 'archived') return notify('Esta sala ya no acepta participantes.')
    if (hasStudentAttempt(room.id, studentName)) return notify('Ya tienes un intento registrado para esta sala.')
    let participantId: string | null = null
    if (supabase && isCloudId(room.id)) {
      if (!cloudJoinData) {
        let data: unknown = null
        let error: unknown = null
        try {
          const res = await supabase.functions.invoke('student-room-guest', {
            body: { action: 'join', code: room.code, displayName: studentName.trim(), participantId: studentParticipantId, guestToken: studentGuestToken },
          })
          data = res.data
          error = res.error
        } catch (err) {
          error = err
        }
        if (error || !isRecord(data) || data.ok !== true || data.alreadyAttempted === true) {
          const parsed = await parseGuestFunctionResponse(error, data, 'No pudimos registrar tu ingreso. Intenta nuevamente.')
          const outcome = classifyGuestJoinOrStatusFailure(parsed)
          if (outcome === 'already_attempted') return notify('Ya tienes un intento registrado para esta sala.')
          if (outcome === 'name_conflict') return notify(parsed.message || 'Ese nombre ya está participando en la sala. Usa una variante o recupera tu sesión.')
          return notify(parsed.message)
        }
        setIsOnline(true)
        cloudJoinData = data as CloudJoinResponse
        if (typeof cloudJoinData.guestToken === 'string') {
          setStudentGuestToken(cloudJoinData.guestToken)
          try { sessionStorage.setItem('edueval-student-guest-token', cloudJoinData.guestToken) } catch {}
        }
      }
      const data = cloudJoinData
      if (!data) return notify('No pudimos registrar tu ingreso. Intenta nuevamente.')
      if (data.room) {
        const relations = (data.activityIds ?? []).map((activityId: string, position: number) => ({ room_id: data.room!.id, activity_id: activityId, position }))
        const mappedCloudRoom = cloudRoomToLocal(data.room, relations)
        room = normalizeRoom({
          ...mappedCloudRoom,
          activities: mappedCloudRoom.activities.length ? mappedCloudRoom.activities : room.activities,
        })
      }
      participantId = typeof data.participant?.id === 'string' ? data.participant.id : null
      if (typeof data.guestToken === 'string') {
        setStudentGuestToken(data.guestToken)
        try { sessionStorage.setItem('edueval-student-guest-token', data.guestToken) } catch {}
      }
      const cloudActivities = Array.isArray(data.activities) ? data.activities.map((item: CloudActivityRow) => cloudActivityToLocal(item)) : []
      if (cloudActivities.length) setActivities((current) => mergeCloudItems(current, cloudActivities))
    }
    const joinedAt = new Date().toISOString()
    const logicalAttemptId = `attempt-${room.id}-${participantId || studentName.trim().toLowerCase()}-${joinedAt}`
    activeStudentSessionRef.current = { roomId: room.id, participantId }
    finishingAttemptRef.current = false
    studentPollingBlockedUntilRef.current = 0
    studentPollingDisabledRef.current = false
    studentAutoFlushBlockedUntilRef.current = 0
    setStudentRoom(room)
    setStudentParticipantId(participantId)
    if (participantId) {
      try { sessionStorage.setItem('edueval-student-participant-id', participantId) } catch {}
    }
    const serverActivities = Array.isArray(cloudJoinData?.activities) ? cloudJoinData.activities : []
    const serverOccurrenceIds = Array.isArray(cloudJoinData?.occurrenceIds)
      ? cloudJoinData.occurrenceIds.map((id) => String(id))
      : serverActivities.map((a) => {
          const rec = a as unknown as Record<string, unknown>
          return String(rec.occurrenceId || rec.id)
        })
    const initialQuestionIds = serverActivities.length > 0
      ? serverActivities.map((a) => String(a.id))
      : (room.shuffleQuestions ? shuffleItems(room.activities) : room.activities)
    setStudentOccurrenceIds(serverOccurrenceIds)
    setStudentQuestionIds(initialQuestionIds)
    setStudentResponses({})
    setStudentStartedAt(joinedAt)
    setStudentQuestionStartedAt(Date.now())
    setStudentAnswerTimes({})
    setStudentEvents([{ type: 'joined', at: joinedAt }])
    setStudentFinished(false)
    setStudentLogicalAttemptId(logicalAttemptId)
    setStudentFinishedAt(null)
    setStudentFinishReason(null)
    setStudentServerAttemptId(null)
    setStudentSubmissionStatus('working')
    setStudentSubmissionError(null)
    setStudentDurableBackupOk(true)
    setStudentBackupError(null)
    setLastStudentAttempt(null)
    setPlayIndex(0)
    setSubmitted(false)
    if (room.status === 'active') { show('play'); notify('Te has unido a la evaluación.') } else notify('Te has unido. Espera a que el docente inicie la evaluación.')
  }
  const refreshStudentRoom = async (manual = false) => {
    if (!studentRoom) return
    if (!manual && (studentPollingDisabledRef.current || Date.now() < studentPollingBlockedUntilRef.current)) {
      return
    }
    if (supabase && isCloudId(studentRoom.id) && studentParticipantId && studentGuestToken) {
      const targetRoomId = studentRoom.id
      const targetParticipantId = studentParticipantId
      const previousStatus = studentRoom.status
      let data: unknown = null
      let error: unknown = null
      try {
        const res = await supabase.functions.invoke('student-room-guest', {
          body: { action: 'status', code: studentRoom.code, participantId: targetParticipantId, guestToken: studentGuestToken },
        })
        data = res.data
        error = res.error
      } catch (err) {
        error = err
      }
      const matchesActive =
        activeStudentSessionRef.current?.roomId === targetRoomId &&
        activeStudentSessionRef.current?.participantId === targetParticipantId
      if (!matchesActive) return

      if (error || !isRecord(data) || !isRecord(data.room)) {
        const parsed = await parseGuestFunctionResponse(error, data, 'No pudimos actualizar el estado de la sala.')
        const outcome = classifyGuestJoinOrStatusFailure(parsed)
        if (outcome === 'terminal_rejected') {
          studentPollingDisabledRef.current = true
          notify(parsed.message)
          return
        }
        if (parsed.retryAfterSeconds) {
          studentPollingBlockedUntilRef.current = Math.max(
            studentPollingBlockedUntilRef.current,
            Date.now() + parsed.retryAfterSeconds * 1000
          )
        } else if (parsed.httpStatus === 429) {
          studentPollingBlockedUntilRef.current = Math.max(studentPollingBlockedUntilRef.current, Date.now() + 10_000)
        }
        if (manual) notify(parsed.message)
        return
      }
      studentPollingBlockedUntilRef.current = 0
      const roomPayload = data.room as Record<string, unknown>
      const status = roomPayload.status as RoomStatus
      const current = {
        ...studentRoom,
        status,
        startedAt: typeof roomPayload.started_at === 'string' ? roomPayload.started_at : studentRoom.startedAt,
        finishedAt: typeof roomPayload.finished_at === 'string' ? roomPayload.finished_at : studentRoom.finishedAt,
        archivedAt: typeof roomPayload.archived_at === 'string' ? roomPayload.archived_at : studentRoom.archivedAt,
      }
      setStudentRoom(current)
      if (status === 'active' && previousStatus !== 'active') { setStudentQuestionStartedAt(Date.now()); setStudentEvents((events) => [...events, { type: 'joined', at: new Date().toISOString(), detail: 'La sala fue iniciada por el docente.' }]); show('play'); notify('La evaluación comenzó.') }
      else if ((status === 'finished' || status === 'archived') && previousStatus !== status) notify('El docente cerró esta sala.')
      return
    }
    const current = rooms.find((room) => room.code === studentRoom.code)
    if (!current) return notify('La sala ya no está disponible.')
    setStudentRoom(current)
    if (current.status === 'active') { setStudentQuestionStartedAt(Date.now()); setStudentEvents((events) => [...events, { type: 'joined', at: new Date().toISOString(), detail: 'La sala fue iniciada por el docente.' }]); show('play'); notify('La evaluación comenzó.') }
    else if (current.status === 'finished' || current.status === 'archived') notify('El docente cerró esta sala.')
  }
  useEffect(() => {
    if (!studentRoom || !studentParticipantId || !studentGuestToken || !isCloudId(studentRoom.id) || !['waiting', 'active'].includes(studentRoom.status) || studentFinished) return
    const timer = window.setInterval(() => { void refreshStudentRoom(false) }, 2500)
    return () => window.clearInterval(timer)
  }, [studentRoom?.id, studentRoom?.status, studentParticipantId, studentGuestToken, studentFinished])
  const leaveStudentSession = () => {
    activeStudentSessionRef.current = null
    finishingAttemptRef.current = false
    inFlightAttemptKeysRef.current.clear()
    studentPollingBlockedUntilRef.current = 0
    studentPollingDisabledRef.current = false
    studentAutoFlushBlockedUntilRef.current = 0
    setStudentRoom(null)
    setStudentParticipantId(null)
    setStudentGuestToken(null)
    setLastStudentAttempt(null)
    setStudentLogicalAttemptId('')
    setStudentFinishedAt(null)
    setStudentFinishReason(null)
    setStudentServerAttemptId(null)
    setStudentSubmissionStatus('working')
    setStudentSubmissionError(null)
    setStudentDurableBackupOk(true)
    setStudentBackupError(null)
    sessionStorage.removeItem('edueval-student-participant-id')
    sessionStorage.removeItem('edueval-student-guest-token')
    setStudentFinished(false)
    setRoomCode('')
    setStudentResponses({})
    setStudentAnswerTimes({})
    setStudentEvents([])
    setStudentQuestionIds([])
    setStudentOccurrenceIds([])
    sessionStorage.removeItem(studentSessionStorageKey)
    show('overview')
  }
  const exportCsv = (roomIdFilter?: string) => {
    const attemptsToExport = roomIdFilter && roomIdFilter !== 'all'
      ? displayedAttempts.filter((a) => a.roomId === roomIdFilter)
      : displayedAttempts
    const rows = [['intento_id', 'estudiante', 'sala', 'codigo_sala', 'estado', 'inicio', 'finalizacion', 'preguntas', 'respondidas', 'omitidas', 'correctas', 'puntaje', 'puntaje_maximo', 'actividad', 'tipo_actividad', 'estado_respuesta', 'respuesta', 'correcta', 'puntaje_respuesta', 'pista_entregada', 'explicacion_privada', 'tiempo_segundos']]
    attemptsToExport.forEach((attempt) => attempt.answers.forEach((answer) => rows.push([attempt.id, attempt.studentName, attempt.roomName, attempt.roomCode, attempt.status === 'timeout' ? 'tiempo_agotado' : 'finalizada', attempt.startedAt, attempt.finishedAt, String(attempt.totalQuestions), String(attempt.answeredCount), String(attempt.omittedCount), String(attempt.correctCount), String(attempt.score), String(attempt.maxScore), answer.activityTitle, types[answer.activityType].label, answer.status === 'answered' ? 'respondida' : 'omitida', answer.response || 'Sin respuesta', answer.correct === null ? 'no evaluada' : answer.correct ? 'si' : 'no', String(answer.score), answer.hint ?? '', answer.explanation ?? '', String(answer.timeSeconds)])))
    if (rows.length === 1) rows.push(['', 'Sin intentos registrados', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''])
    const csv = rows.map((row) => row.map((cell) => `"${sanitizeCsvCell(cell).replaceAll('"', '""')}"`).join(';')).join('\n')
    const fileName = roomIdFilter && roomIdFilter !== 'all'
      ? `evaluedu-resultados-${attemptsToExport[0]?.roomCode || 'sala'}.csv`
      : 'evaluedu-resultados.csv'
    const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' })); link.download = fileName; link.click(); URL.revokeObjectURL(link.href)
    notify(`${attemptsToExport.length} intento${attemptsToExport.length === 1 ? '' : 's'} exportado${attemptsToExport.length === 1 ? '' : 's'} para abrir en Excel.`)
  }

  const studentActivities = studentRoom
    ? (studentQuestionIds.length ? studentQuestionIds : studentRoom.activities).map((id) => activities.find((item) => item.id === id)).filter(Boolean) as Activity[]
    : activities.filter((item) => item.status === 'published')
  const playActivity = selectedActivity ?? studentActivities[playIndex % Math.max(studentActivities.length, 1)]
  const submitAnswer = (response: ActivityResponse) => { setStudentResponses((current) => ({ ...current, [playIndex]: response })); setStudentAnswerTimes((current) => ({ ...current, [playIndex]: Math.max(0, Math.round((Date.now() - studentQuestionStartedAt) / 1000)) })); setStudentEvents((events) => [...events, { type: 'answer_submitted', at: new Date().toISOString(), detail: studentActivities[playIndex]?.id }]); setSubmitted(true) }
  const goToStudentQuestion = (nextIndex: number) => { setPlayIndex(nextIndex); setStudentQuestionStartedAt(Date.now()); setSubmitted(Object.prototype.hasOwnProperty.call(studentResponses, nextIndex)) }
  const nextStudentQuestion = () => { if (playIndex + 1 >= studentActivities.length) finishStudentAttempt(); else goToStudentQuestion(playIndex + 1) }
  const skipStudentQuestion = () => {
    const event: AttemptEvent = { type: 'omitted', at: new Date().toISOString(), detail: studentActivities[playIndex]?.id }
    const nextResponses = omitQuestionFromResponses(studentResponses, playIndex)
    setStudentResponses(nextResponses)
    setStudentEvents((events) => [...events, event])
    if (playIndex + 1 >= studentActivities.length) finishStudentAttempt('completed', event, nextResponses)
    else goToStudentQuestion(playIndex + 1)
  }
  const previousStudentQuestion = () => { if (studentRoom?.allowBack && playIndex > 0) { setStudentEvents((events) => [...events, { type: 'navigated_back', at: new Date().toISOString(), detail: studentActivities[playIndex - 1]?.id }]); goToStudentQuestion(playIndex - 1) } }

  if (isSupabaseConfigured && !authChecked) return <AuthLoading />
  if (isSupabaseConfigured && passwordRecoveryFlow && !authSession) return <PasswordRecoveryUnavailableScreen onBack={() => { clearInviteUrl(); setPasswordRecoveryFlow(false) }} />
  if (isSupabaseConfigured && passwordRecoveryFlow && authSession) return <PasswordRecoveryScreen email={authSession.user.email ?? ''} onComplete={completePasswordRecovery} onCancel={cancelPasswordRecovery} />
  if (isSupabaseConfigured && authSession && !authProfileChecked && !authProfile) return <AuthLoading />
  if (isSupabaseConfigured && inviteFlow && !authSession) return <InviteLinkErrorScreen onBack={() => { clearInviteUrl(); setInviteFlow(false) }} />
  if (isSupabaseConfigured && inviteFlow && authSession && authProfileError) return <ProfileVerificationErrorScreen email={authSession.user.email ?? ''} error={authProfileError} onBack={cancelInvite} />
  if (isSupabaseConfigured && inviteFlow && authSession && authProfile) return <InviteAcceptanceScreen email={authSession.user.email ?? ''} onComplete={completeInvite} onCancel={cancelInvite} />
  if (isSupabaseConfigured && inviteFlow && authSession && authProfileChecked && !authProfile) return <ProfileUnavailableScreen email={authSession.user.email ?? ''} onBack={cancelInvite} />
  if (isSupabaseConfigured && hasChosenRole && role !== 'student' && !authSession) return <AuthScreen role={role} onBack={() => setHasChosenRole(false)} />
  if (isSupabaseConfigured && hasChosenRole && role !== 'student' && authSession && authProfileError) return <ProfileVerificationErrorScreen email={authSession.user.email ?? ''} error={authProfileError} onBack={signOut} />
  if (isSupabaseConfigured && hasChosenRole && role !== 'student' && authSession && authProfile && !canAccessPanel(authProfile, role)) return <RoleMismatchScreen selectedRole={role} actualRole={authProfile.role} onUseActualRole={() => { setRole(authProfile.role); show('overview') }} onBack={signOut} />
  if (isSupabaseConfigured && hasChosenRole && role === 'teacher' && authSession && !authProfile) return <ProfileSetupScreen user={authSession.user} onBack={signOut} onCreated={setAuthProfile} />
  if (isSupabaseConfigured && hasChosenRole && role === 'admin' && authSession && !authProfile) return <ProfileUnavailableScreen email={authSession.user.email ?? ''} onBack={signOut} />
  return !hasChosenRole ? (
    <RoleLanding
      onChoose={changeRole}
      theme={theme}
      onToggleTheme={toggleTheme}
      canInstall={Boolean(installPrompt)}
      onInstall={() => void installApp()}
    />
  ) : <div className="app-shell">
    <header className="topbar">
      <button className="brand" onClick={() => show('overview')} aria-label="Ir al inicio"><span className="brand-mark mascot-mark"><IconSparkMascot size={22} /></span><span><strong>EvaluEdu</strong><small>aprendizaje activo</small></span></button>
      <div className="topbar-actions">
        {role === 'student' && authSession && (
          <a
            href={panelUrl(authProfile?.roles.includes('teacher') ? 'teacher' : 'admin')}
            className="return-to-panel-link"
            onClick={(e) => {
              if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
                e.preventDefault()
                changeRole(authProfile?.roles.includes('teacher') ? 'teacher' : 'admin')
              }
            }}
            title="Volver a tu panel principal (clic derecho para abrir en nueva pestaña)"
          >
            <span className="return-arrow">↩</span> Volver a {authProfile?.roles.includes('teacher') ? 'Panel Docente' : 'Administración'}
          </a>
        )}
        <span className={`connection-pill ${!isOnline ? 'offline' : 'ready'}`} title={lastSyncedAt ? `Última sincronización: ${formatDate(lastSyncedAt)}` : undefined}><i />{!isOnline ? 'Sin conexión' : backendReady ? 'En línea' : 'Modo local'}</span>{installPrompt && <button className="install-button" type="button" onClick={() => void installApp()}>＋ Instalar app</button>}<button className="theme-toggle-btn" type="button" onClick={toggleTheme} aria-label={theme === 'light' ? 'Cambiar a modo noche' : 'Cambiar a modo día'} title={theme === 'light' ? 'Modo día activo (pulsa para activar modo noche)' : 'Modo noche activo (pulsa para activar modo día)'}><span className="theme-toggle-icon">{theme === 'light' ? <IconSun size={19} /> : <IconMoon size={19} />}</span></button></div>
    </header>
    {role !== 'student' && mobileNavOpen && <button className="mobile-nav-backdrop" type="button" aria-label="Cerrar navegación" onClick={() => setMobileNavOpen(false)} onTouchMove={(event) => event.preventDefault()} />}
    <div className="layout">
      {role !== 'student' && <aside className={`sidebar${mobileNavOpen ? ' mobile-open' : ''}`}><div className="role-label"><span className="role-icon">{role === 'admin' ? <IconAdmin size={18} /> : <IconTeacher size={18} />}</span><div><b>{role === 'admin' ? (adminScope === 'superadmin' ? 'Superadministrador' : activeInstitution.name) : 'Panel docente'}</b><small title={authSession?.user.email ?? undefined}>{authSession?.user.email ?? (role === 'admin' ? (adminScope === 'superadmin' ? 'Administración general' : activeInstitution.contactName) : 'Sesión docente')}</small></div></div><nav>{role === 'admin' ? <><NavButton active={panelView === 'overview'} icon={<IconHome size={18} />} label={adminScope === 'superadmin' ? 'Instituciones' : 'Resumen'} onClick={() => show('overview')} /><NavButton active={panelView === 'adminUsers'} icon={<IconUsers size={18} />} label="Directorio docente" onClick={() => show('adminUsers')} /><NavButton active={panelView === 'adminAudit'} icon={<IconAudit size={18} />} label="Auditoría" onClick={() => show('adminAudit')} /></> : <><NavButton active={panelView === 'overview'} icon={<IconHome size={18} />} label="Inicio" onClick={() => show('overview')} /><NavButton active={panelView === 'content'} icon={<IconContent size={18} />} label="Contenido" onClick={() => show('content')} /><NavButton active={panelView === 'proposals'} icon={<IconProposals size={18} />} label="Propuestas" badge={pending.length} onClick={() => show('proposals')} /><NavButton active={panelView === 'rooms'} icon={<IconRooms size={18} />} label="Salas" onClick={() => show('rooms')} /><NavButton active={panelView === 'results'} icon={<IconResults size={18} />} label="Resultados" onClick={() => show('results')} /></>}</nav><div className="sidebar-footer"><button type="button" className="help-card" onClick={() => { setMobileNavOpen(false); setShowHelpModal(true) }}><span><IconHelp size={16} /></span><p><b>¿Necesitas ayuda?</b><br />Ver la guía rápida de EvaluEdu.</p></button>{role === 'teacher' && <button type="button" className="sidebar-feedback-button" onClick={() => { setMobileNavOpen(false); setShowFeedbackModal(true) }}><span>✎</span>Escribir sugerencia</button>}<div className="sidebar-role-switches" aria-label="Cambio de panel">{canAccessPanel(authProfile, role === 'admin' ? 'teacher' : 'admin') && <a href={panelUrl(role === 'admin' ? 'teacher' : 'admin')} className="sidebar-account-button role-switch-link" onClick={(e) => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) { e.preventDefault(); setMobileNavOpen(false); changeRole(role === 'admin' ? 'teacher' : 'admin') } }} title={`Cambiar a ${role === 'admin' ? 'Panel Docente' : 'Dirección Escolar'} (clic derecho para abrir en nueva pestaña)`}><span>{role === 'admin' ? '🎓' : '🏫'}</span>{role === 'admin' ? 'Ir a Panel Docente' : 'Ir a Dirección Escolar'}</a>}<a href={panelUrl('student')} className="sidebar-account-button role-switch-link student-mode-link" onClick={(e) => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) { e.preventDefault(); setMobileNavOpen(false); changeRole('student') } }} title="Probar tus salas como estudiante (clic derecho para abrir en nueva pestaña)"><span>📱</span>Probar como Estudiante</a></div>{authSession && <div className="sidebar-account-actions" aria-label="Opciones de cuenta">{!authSession.user.is_anonymous && <button type="button" className="sidebar-account-button" onClick={() => { setMobileNavOpen(false); setShowPasswordChange(true) }}><span>🔑</span>Cambiar contraseña</button>}<button type="button" className="sidebar-account-button danger" onClick={() => { setMobileNavOpen(false); void signOut() }}><span>↪</span>Cerrar sesión</button></div>}<small>EvaluEdu · v2.0</small></div></aside>}
      <main className="main-content">{role !== 'student' && <div className="panel-toolbar"><button className="mobile-nav-toggle" type="button" aria-label="Abrir navegación" aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen((current) => { const next = !current; if (next) setAssistantCloseSignal((n) => n + 1); return next })}>{mobileNavOpen ? '×' : '☰'} <span>Navegación</span></button></div>}{role === 'student' && panelView !== 'play' ? studentFinished ? <StudentCompletion room={studentRoom} attempt={lastStudentAttempt} activities={activities} studentResponses={studentResponses} questionOrderIds={studentQuestionIds} submissionStatus={studentSubmissionStatus} submissionError={studentSubmissionError} durableBackupOk={studentDurableBackupOk} backupError={studentBackupError} isOnline={isOnline} syncing={studentSyncing} onRetrySync={() => flushStudentSyncQueue(true)} onLeave={leaveStudentSession} /> : <StudentView room={studentRoom} roomCode={roomCode} setRoomCode={setRoomCode} studentName={studentName} setStudentName={setStudentName} onStart={joinRoom} onRefresh={() => void refreshStudentRoom(true)} onLeave={leaveStudentSession} isTester={Boolean(authSession)} /> : role === 'admin' && panelView === 'overview' ? <AdminDashboard adminScope={adminScope} setAdminScope={setAdminScope} institutions={institutions} onAddInstitution={addInstitution} onUpdateQuota={handleUpdateInstitutionQuota} onDeleteInstitution={handleDeleteInstitution} activeInstitution={activeInstitution} onSelectInstitution={setActiveInstitutionId} teachers={currentTeachers} adminData={adminSnapshot} onNavigate={show} /> : role === 'admin' && panelView === 'adminUsers' ? <AdminUsersView adminScope={adminScope} setAdminScope={setAdminScope} institution={activeInstitution} teachers={currentTeachers} profile={authProfile} adminData={adminSnapshot} onRefresh={() => loadAdminSnapshot(false)} onAddTeacher={handleAddTeacher} onToggleTeacherStatus={handleToggleTeacherStatus} onHome={() => show('overview')} /> : role === 'admin' && panelView === 'adminAudit' ? <AdminAuditView adminScope={adminScope} setAdminScope={setAdminScope} institution={activeInstitution} adminData={adminSnapshot} onHome={() => show('overview')} /> : panelView === 'overview' ? <Overview activities={published} rooms={rooms} pending={pending} templates={templates} attempts={displayedAttempts} onNavigate={show} onSelect={setSelectedActivity} firstName={firstName} todayLabel={todayLabel} /> : panelView === 'content' ? <ContentView templates={templates} activities={activities} onCreateTemplate={createTemplate} onUpdateTemplate={updateTemplate} onDeleteTemplate={deleteTemplate} onCreate={createActivity} onImport={importContent} onSelect={setSelectedActivity} onCreateRoom={(activityIds) => { setPreselectedRoomActivityIds(activityIds); show('rooms') }} onNavigateToProposals={() => show('proposals')} onHome={() => show('overview')} /> : panelView === 'proposals' ? <ProposalsView activities={pending} hasDraft={hasTemplateDraft} onReview={reviewActivity} onReviewBatch={reviewBatch} onEditActivity={(act) => setEditingActivity(act)} onCreateRoomFromProposals={createRoomFromProposals} onPreviewStudent={(act) => setPreviewingStudentActivity(act)} onContinueDraft={() => show('content')} onHome={() => show('overview')} /> : panelView === 'rooms' ? <RoomsView rooms={rooms} activities={activities} templates={templates} initialActivityIds={preselectedRoomActivityIds} onClearInitialActivities={() => setPreselectedRoomActivityIds(null)} onCreate={createRoom} onTransition={transitionRoom} onDuplicate={duplicateRoom} onShare={shareRoomCode} onDelete={(room) => void deleteRoom(room)} onNavigateToContent={() => show('content')} onNavigateToProposals={() => show('proposals')} onHome={() => show('overview')} /> : panelView === 'results' ? <ResultsView attempts={displayedAttempts} rooms={resultRooms} templates={templates} activities={activities} onExport={exportCsv} onDeleteAttempt={deleteAttempt} onClearAttempts={clearAttempts} onHome={() => show('overview')} /> : studentFinished ? <StudentCompletion room={studentRoom} attempt={lastStudentAttempt} activities={activities} studentResponses={studentResponses} questionOrderIds={studentQuestionIds} submissionStatus={studentSubmissionStatus} submissionError={studentSubmissionError} durableBackupOk={studentDurableBackupOk} backupError={studentBackupError} isOnline={isOnline} syncing={studentSyncing} onRetrySync={() => flushStudentSyncQueue(true)} onLeave={leaveStudentSession} /> : <PlayView activity={playActivity} index={playIndex} totalCount={studentActivities.length || 6} allowBack={studentRoom?.allowBack ?? true} timeLimit={studentRoom?.time ?? null} startedAt={studentRoom?.startedAt} savedResponse={studentResponses[playIndex]} responsesRecorded={studentResponses} onGoToQuestion={goToStudentQuestion} submitted={submitted} onSubmit={submitAnswer} onSkip={skipStudentQuestion} onPrevious={previousStudentQuestion} onTimeExpired={() => finishStudentAttempt('timeout')} onNext={nextStudentQuestion} />}</main>
    </div>{toast && (() => {
      const normalizedToast = toast.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      const isWarningToast = toast.startsWith('⚠️') || /\b(error|no se pudo|no pudo|no hay|no encontramos|alcanzo|capacidad maxima|ya esta participando|limite|rechaz|expiro|invalid|pendiente|solo docentes|cerro|cerrada|faltan|corrige|no esta abierta|no esta disponible|bloquead|sin conexion)\b/i.test(normalizedToast)
      const cleanToast = toast.replace(/^(?:✓|⚠️)\s*/, '')
      return <div className={`toast${isWarningToast ? ' toast-warn' : ''}`} role="status">{isWarningToast ? '⚠️' : '✓'} {cleanToast}</div>
    })()}
    {appUpdateAvailable && (
      <div className="app-update-banner" role="status" aria-live="polite">
        <span>Nueva versión de EvaluEdu disponible</span>
        <button
          type="button"
          className="app-update-btn"
          onClick={() => window.location.reload()}
        >
          Actualizar ahora
        </button>
      </div>
    )}
    {showPasswordChange && authSession && <ChangePasswordModal onClose={() => setShowPasswordChange(false)} onSaved={() => { setShowPasswordChange(false); notify('Contraseña actualizada correctamente.') }} />}
    {showHelpModal && (
      <HelpModal
        onClose={() => setShowHelpModal(false)}
        onOpenAssistant={
          canShowTeacherAssistant({ authSession, authProfile, role })
            ? () => {
                setShowHelpModal(false)
                setAssistantOpenSignal((n) => n + 1)
              }
            : undefined
        }
      />
    )}
    {showFeedbackModal && <FeedbackModal defaultEmail={authSession?.user.email ?? ''} defaultName={displayName} onClose={() => setShowFeedbackModal(false)} onSent={() => { setShowFeedbackModal(false); notify('Se abrió tu correo para enviar la sugerencia.') }} />}
    {canShowTeacherAssistant({ authSession, authProfile, role }) && (
      <TeacherAssistantWidget
        context={{
          firstName,
          role,
          view: panelView,
          activeActivityType:
            editingActivity?.type ??
            previewingStudentActivity?.type ??
            (role === 'student' && panelView === 'play' ? playActivity?.type ?? null : null),
          isOnline,
          backendReady,
          pendingSyncCount: readOwnedTeacherSyncQueue(authSession?.user.id).length,
          pendingProposalsCount: pending.length,
        }}
        externalOpenSignal={assistantOpenSignal}
        externalCloseSignal={assistantCloseSignal}
        onOpenChange={(open) => {
          if (open) setMobileNavOpen(false)
        }}
        aiAdapter={isSupabaseConfigured ? invokeTeacherHelpAssistant : undefined}
        onExecuteAction={(target: VaultActionTarget) => {
          if (target === 'modal:help') {
            setAssistantCloseSignal((n) => n + 1)
            setShowHelpModal(true)
            return
          }
          if (target === 'modal:feedback') {
            setAssistantCloseSignal((n) => n + 1)
            setShowFeedbackModal(true)
            return
          }
          if (target === 'role:student') {
            changeRole('student')
            return
          }
          if (target.startsWith('view:')) {
            const nextView = target.slice('view:'.length) as View
            if (role === 'student') {
              changeRole('teacher')
            }
            show(nextView)
          }
        }}
      />
    )}
    {selectedActivity && role !== 'student' && (
      <ActivityPreview
        activity={selectedActivity}
        onClose={() => setSelectedActivity(null)}
        onPreviewStudent={() => {
          setPreviewingStudentActivity(selectedActivity)
          setSelectedActivity(null)
        }}
        onDelete={role === 'teacher' ? () => void deleteActivity(selectedActivity) : undefined}
      />
    )}
    {previewingStudentActivity && (
      <StudentPreviewModal
        activity={previewingStudentActivity}
        onClose={() => setPreviewingStudentActivity(null)}
      />
    )}
    {editingActivity && (
      <ActivityForm
        initialType={editingActivity.type}
        initialActivity={editingActivity}
        onCancel={() => setEditingActivity(null)}
        onSave={(updated) => {
          void updateActivity(updated)
        }}
      />
    )}
  </div>
}

function RoleLanding({
  onChoose,
  theme,
  onToggleTheme,
  canInstall,
  onInstall,
}: {
  onChoose: (role: Role) => void
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  canInstall?: boolean
  onInstall?: () => void
}) {
  const [splashState, setSplashState] = useState<'splash' | 'morphing' | 'ready'>(() => {
    return readSessionStorage('edueval-splash-seen') ? 'ready' : 'splash'
  })

  useEffect(() => {
    if (splashState === 'splash') {
      const timer = window.setTimeout(() => {
        setSplashState('morphing')
      }, 1500)
      return () => window.clearTimeout(timer)
    }
    if (splashState === 'morphing') {
      const timer = window.setTimeout(() => {
        setSplashState('ready')
        try { sessionStorage.setItem('edueval-splash-seen', 'true') } catch {}
      }, 650)
      return () => window.clearTimeout(timer)
    }
  }, [splashState])

  const skipSplash = () => {
    if (splashState === 'splash') {
      setSplashState('morphing')
    } else if (splashState === 'morphing') {
      setSplashState('ready')
      try { sessionStorage.setItem('edueval-splash-seen', 'true') } catch {}
    }
  }

  return (
    <div className="role-landing">
      {splashState !== 'ready' && (
        <div
          className={`splash-overlay ${splashState === 'morphing' ? 'morphing' : ''}`}
          onClick={skipSplash}
          role="button"
          tabIndex={0}
          aria-label="Pantalla de bienvenida, pulsa para continuar"
        >
          <div className="splash-mascot-box">
            <div className="splash-halo" />
            <div className="splash-mascot-graphic">
              <IconSparkMascot size={116} />
            </div>
          </div>
          <div className="splash-title-wrap">
            <p className="eyebrow">BIENVENIDA</p>
            <h1>EvaluEdu</h1>
            <p>Evaluación activa y formativa para transformar cada clase.</p>
            <span className="splash-hint-pill">✨ Toca para continuar</span>
          </div>
        </div>
      )}

      <div className="landing-top-actions">
        {canInstall && onInstall && (
          <button className="install-button" type="button" onClick={onInstall}>
            ＋ Instalar app
          </button>
        )}
        <button
          className="theme-toggle-btn"
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'light' ? 'Cambiar a modo noche' : 'Cambiar a modo día'}
          title={theme === 'light' ? 'Modo día activo (pulsa para activar modo noche)' : 'Modo noche activo (pulsa para activar modo día)'}
        >
          <span className="theme-toggle-icon">{theme === 'light' ? <IconSun size={19} /> : <IconMoon size={19} />}</span>
        </button>
      </div>
      <div className="landing-brand">
        <button
          type="button"
          className="landing-brand-replay"
          onClick={() => setSplashState('splash')}
          title="Ver bienvenida animada"
        >
          <span className="brand-mark mascot-mark"><IconSparkMascot size={26} /></span>
          <div><strong>EvaluEdu</strong><small>aprendizaje activo</small></div>
        </button>
      </div>
      <div className="landing-copy">
        <p className="eyebrow">EVALUACIÓN EDUCATIVA</p>
        <h1>¿Cómo quieres entrar?</h1>
        <p>Elige tu espacio para continuar. Cada rol tiene una experiencia diseñada para sus necesidades.</p>
      </div>
      <div className={`role-cards ${splashState === 'ready' ? 'staggered-in' : ''}`}>
        <RoleCard icon={<IconTeacher size={26} />} title="Docente" description="Crea contenido, prepara actividades y acompaña a tu grupo." onClick={() => onChoose('teacher')} tone="teacher" />
        <RoleCard icon={<IconStudent size={26} />} title="Estudiante" description="Ingresa a una sala con el código de tu docente." onClick={() => onChoose('student')} tone="student" />
        <RoleCard icon={<IconAdmin size={26} />} title="Administrador" description="Gestiona docentes, permisos y configuración general." onClick={() => onChoose('admin')} tone="admin" />
      </div>
      <small className="landing-note">
        EvaluEdu · v2.0 ·{' '}
        <a href="./privacidad.html" target="_blank" rel="noopener noreferrer">Política de privacidad</a>
        {' · '}
        <a href="./terminos.html" target="_blank" rel="noopener noreferrer">Condiciones del servicio</a>
        {' · '}
        <a href="./dpa.html" target="_blank" rel="noopener noreferrer">DPA institucional</a>
      </small>
    </div>
  )
}
function RoleCard({ icon, title, description, onClick, tone }: { icon: React.ReactNode; title: string; description: string; onClick: () => void; tone: string }) {
  return (
    <button className={`role-card ${tone}`} onClick={onClick}>
      <span className="role-card-icon">{icon}</span>
      <span className="role-card-copy"><b>{title}</b><small>{description}</small></span>
      <span className="role-card-arrow"><IconArrowRight size={18} /></span>
    </button>
  )
}

function AuthLoading() { return <div className="auth-shell"><div className="auth-card"><span className="brand-mark">E</span><p className="eyebrow">EVALUDEU</p><h1>Verificando tu sesión</h1><p>Estamos comprobando tu acceso seguro.</p><div className="auth-loader" /></div></div> }

function ChangePasswordModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase) return setError('Supabase no está configurado.')
    if (password.length < 6) return setError('La contraseña debe tener al menos 6 caracteres.')
    if (password !== confirmation) return setError('Las contraseñas no coinciden.')
    setSaving(true)
    setError('')
    const { error: updateError } = await supabase.auth.updateUser({ password, data: { password_initialized: true } })
    setSaving(false)
    if (updateError) return setError(updateError.message)
    onSaved()
  }
  return <div className="modal-backdrop"><form className="modal-card admin-invite-modal auth-form" onSubmit={submit}><div className="modal-head"><div><p className="eyebrow">SEGURIDAD DE LA CUENTA</p><h2>Cambiar contraseña</h2><p className="modal-subtitle">Usa una contraseña personal de al menos seis caracteres.</p></div><button type="button" className="icon-button" onClick={onClose}>×</button></div><label>Nueva contraseña<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" required /></label><label>Repetir contraseña<input type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password" required /></label>{error && <div className="auth-message error">{error}</div>}<div className="modal-actions"><button type="button" className="outline-button" onClick={onClose}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? 'Guardando…' : 'Guardar contraseña'}</button></div></form></div>
}

function HelpModal({ onClose, onOpenAssistant }: { onClose: () => void; onOpenAssistant?: () => void }) {
  const [videoError, setVideoError] = useState(false)
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="help-modal-title">
      <article className="modal-card help-modal">
        <div className="modal-head">
          <div>
            <p className="eyebrow">CENTRO DE AYUDA</p>
            <h2 id="help-modal-title">Video tutorial y asistencia</h2>
            <p className="modal-subtitle">Revisa el video paso a paso o consulta directamente con el asistente de EvaluEdu.</p>
          </div>
          <button type="button" className="icon-button" aria-label="Cerrar centro de ayuda" onClick={onClose}>×</button>
        </div>

        <div className="tutorial-player" aria-label="Reproductor del video tutorial docente">
          {!videoError ? (
            <video
              className="tutorial-video"
              controls
              playsInline
              preload="metadata"
              poster="./tutorial-evaluedu-poster.jpg"
              aria-label="Video tutorial paso a paso para docentes de EvaluEdu"
              onError={() => setVideoError(true)}
            >
              <source src="./tutorial-evaluedu.mp4" type="video/mp4" />
              <track
                kind="captions"
                src="./tutorial-evaluedu.vtt"
                srcLang="es"
                label="Español"
                default
              />
            </video>
          ) : (
            <div className="tutorial-placeholder">
              <span className="tutorial-play-icon" aria-hidden="true">▶</span>
              <div>
                <b>Video tutorial no disponible</b>
                <p>No se pudo cargar el archivo de video en este dispositivo.</p>
                <small>Puedes usar la guía de pasos o consultar directamente con el Asistente Docente.</small>
              </div>
            </div>
          )}
        </div>

        <ol className="tutorial-steps">
          <li>
            <b>Crea o importa documentos</b>
            <span>Usa las 13 actividades oficiales o sube archivos locales (PDF, Word, PPTX) y desde Google Drive.</span>
          </li>
          <li>
            <b>Abre tu sala con código</b>
            <span>Configura tiempo, orden aleatorio y usa «Probar como alumno» antes de iniciar.</span>
          </li>
          <li>
            <b>Alumnos sin registro</b>
            <span>Ingresan solo con código y nombre; la corrección segura corre en el servidor.</span>
          </li>
          <li>
            <b>Reportes CSV y acta Carta</b>
            <span>Sigue el desempeño en vivo, descarga notas en Excel/CSV o imprime tu acta.</span>
          </li>
        </ol>

        <div className="modal-actions">
          {onOpenAssistant && <button type="button" className="primary-button" onClick={onOpenAssistant}>✦ Consultar con el asistente</button>}
          <button type="button" className={onOpenAssistant ? 'outline-button' : 'primary-button'} onClick={onClose}>Entendido</button>
        </div>
      </article>
    </div>
  )
}

function FeedbackModal({ defaultEmail, defaultName, onClose, onSent }: { defaultEmail: string; defaultName: string; onClose: () => void; onSent: () => void }) {
  const [category, setCategory] = useState('Sugerencia')
  const [message, setMessage] = useState('')
  const [replyEmail, setReplyEmail] = useState(defaultEmail)
  const [error, setError] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (message.trim().length < 10) return setError('Escribe al menos 10 caracteres para explicar tu sugerencia.')
    setError('')
    const subject = `[EvaluEdu · ${category}] ${defaultName}`
    const body = [`Tipo: ${category}`, `Docente: ${defaultName}`, `Correo de contacto: ${replyEmail.trim() || 'No indicado'}`, '', 'Mensaje:', message.trim()].join('\n')
    window.location.href = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    onSent()
  }
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="feedback-modal-title"><form className="modal-card feedback-modal auth-form" onSubmit={submit}><div className="modal-head"><div><p className="eyebrow">CONTACTO DOCENTE</p><h2 id="feedback-modal-title">Escribir sugerencia</h2><p className="modal-subtitle">Cuéntanos qué mejorarías o qué necesitas para tus clases. Tu mensaje se preparará para enviarse al equipo.</p></div><button type="button" className="icon-button" aria-label="Cerrar sugerencias" onClick={onClose}>×</button></div><label>Tipo de comentario<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="Sugerencia">Sugerencia</option><option value="Problema">Problema al usar la app</option><option value="Actividad">Comentario sobre una actividad</option><option value="Otro">Otro comentario</option></select></label><label>Mensaje<textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={4} placeholder="Describe tu idea, ajuste o caso de uso en el aula." required /></label><label>Correo para responder<input type="email" value={replyEmail} onChange={(event) => setReplyEmail(event.target.value)} placeholder="docente@institucion.edu" /></label>{error && <div className="auth-message error">{error}</div>}<div className="auth-message success">Se abrirá tu aplicación de correo con el destinatario <b>{FEEDBACK_EMAIL}</b>.</div><div className="modal-actions"><button type="button" className="outline-button" onClick={onClose}>Cancelar</button><button type="submit" className="primary-button">Preparar correo →</button></div></form></div>
}

function InviteAcceptanceScreen({ email, onComplete, onCancel }: { email: string; onComplete: () => void; onCancel: () => void }) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase) return
    if (password.length < 6) return setError('La contraseña debe tener al menos 6 caracteres.')
    if (password !== confirmation) return setError('Las contraseñas no coinciden.')
    setSaving(true)
    setError('')
    const { error: updateError } = await supabase.auth.updateUser({ password, data: { password_initialized: true } })
    setSaving(false)
    if (updateError) return setError(updateError.message)
    onComplete()
  }
  return <div className="auth-shell"><div className="auth-card"><button className="auth-back" onClick={onCancel}>← Cancelar</button><span className="brand-mark">E</span><p className="eyebrow">INVITACIÓN ACEPTADA</p><h1>Activa tu acceso docente</h1><p>La invitación para <b>{email}</b> es válida. Define una contraseña para ingresar a tu panel.</p><form onSubmit={submit} className="auth-form"><label>Nueva contraseña<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} autoComplete="new-password" required /></label><label>Repite la contraseña<input type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} minLength={6} autoComplete="new-password" required /></label>{error && <div className="auth-message error">{error}</div>}<button className="primary-button wide" type="submit" disabled={saving}>{saving ? 'Activando…' : 'Activar acceso docente →'}</button></form><small className="auth-footnote">Después de activarlo podrás entrar con tu correo y esta contraseña desde el panel docente.</small></div></div>
}

function PasswordRecoveryScreen({ email, onComplete, onCancel }: { email: string; onComplete: () => void; onCancel: () => void }) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase) return setError('Supabase no está configurado.')
    if (password.length < 6) return setError('La contraseña debe tener al menos 6 caracteres.')
    if (password !== confirmation) return setError('Las contraseñas no coinciden.')
    setSaving(true)
    setError('')
    const { error: updateError } = await supabase.auth.updateUser({ password, data: { password_initialized: true } })
    setSaving(false)
    if (updateError) return setError(updateError.message)
    onComplete()
  }
  return <div className="auth-shell"><div className="auth-card"><button className="auth-back" onClick={onCancel}>← Cancelar</button><span className="brand-mark">E</span><p className="eyebrow">RECUPERACIÓN DE ACCESO</p><h1>Crea tu contraseña</h1><p>El enlace es válido para <b>{email}</b>. Define una contraseña nueva para continuar.</p><form onSubmit={submit} className="auth-form"><label>Nueva contraseña<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} autoComplete="new-password" required /></label><label>Repite la contraseña<input type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} minLength={6} autoComplete="new-password" required /></label>{error && <div className="auth-message error">{error}</div>}<button className="primary-button wide" type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Guardar contraseña →'}</button></form><small className="auth-footnote">Después podrás entrar con tu correo y la contraseña que acabas de crear.</small></div></div>
}

function PasswordRecoveryUnavailableScreen({ onBack }: { onBack: () => void }) {
  return <div className="auth-shell"><div className="auth-card"><button className="auth-back" onClick={onBack}>← Volver al acceso</button><span className="brand-mark">E</span><p className="eyebrow">RECUPERACIÓN NO DISPONIBLE</p><h1>El enlace ya no es válido</h1><p>El enlace de recuperación expiró o ya fue utilizado. Regresa al acceso y solicita otro enlace con tu correo.</p><div className="auth-message error">Si eres docente, usa “No pude crear mi contraseña” en el formulario de ingreso.</div></div></div>
}

function InviteLinkErrorScreen({ onBack }: { onBack: () => void }) { return <div className="auth-shell"><div className="auth-card"><button className="auth-back" onClick={onBack}>← Volver al inicio</button><span className="brand-mark">E</span><p className="eyebrow">INVITACIÓN NO DISPONIBLE</p><h1>El enlace ya no es válido</h1><p>La invitación pudo haber expirado, haber sido abierta anteriormente o haber sido revisada por el sistema de seguridad del correo.</p><div className="auth-message error">Solicita al administrador que envíe una nueva invitación y ábrela una sola vez desde el mismo navegador.</div><small className="auth-footnote">Para una prueba desde el celular, abre el nuevo enlace con la URL de red local de EvaluEdu.</small></div></div> }

function AuthScreen({ role, onBack }: { role: Role; onBack: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [recoverySent, setRecoverySent] = useState(false)
  const [recoverySending, setRecoverySending] = useState(false)
  const roleLabel = role === 'admin' ? 'administrador' : 'docente'
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase) return
    setError('')
    setRecoverySent(false)
    const result = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (result.error) return setError(result.error.message)
  }
  const requestRecovery = async () => {
    const cleanEmail = email.trim().toLowerCase()
    if (!cleanEmail || !/^\S+@\S+\.\S+$/.test(cleanEmail)) return setError('Escribe primero un correo electrónico válido.')
    if (!supabase) return setError('Supabase no está configurado.')
    setRecoverySending(true)
    setError('')
    setRecoverySent(false)
    const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo: authRedirectUrl(role) })
    setRecoverySending(false)
    if (recoveryError) return setError(recoveryError.message)
    setRecoverySent(true)
  }
  return <div className="auth-shell"><div className="auth-card"><button className="auth-back" onClick={onBack}>← Cambiar rol</button><span className="brand-mark mascot-mark"><IconSparkMascot size={24} /></span><p className="eyebrow">ACCESO VERIFICADO</p><h1>Ingresa a tu panel</h1><p>Cuenta de {roleLabel}. Ingresa tus credenciales para continuar.</p><form onSubmit={submit} className="auth-form"><label>Correo electrónico<input type="email" value={email} onChange={(event) => { setEmail(event.target.value); setRecoverySent(false) }} placeholder="tu@institucion.edu" required /></label><label>Contraseña<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Tu contraseña" minLength={6} required /></label>{error && <div className="auth-message error">{error}</div>}<button className="primary-button wide" type="submit">Ingresar con contraseña →</button></form><button className="recovery-link" type="button" onClick={() => void requestRecovery()} disabled={recoverySending}>{recoverySending ? 'Enviando enlace…' : 'No pude crear mi contraseña / Recuperar acceso'}</button>{recoverySent && <div className="auth-message success">Si el correo está registrado, recibirás un enlace para restablecer tu contraseña. Revisa también la carpeta de spam.</div>}<div className="auth-message success">¿Aún no tienes acceso? Solicita a un administrador el registro de tu cuenta institucional.</div><small className="auth-footnote">Sesión protegida en este dispositivo.</small></div></div>
}

function ProfileSetupScreen({ user, onBack, onCreated }: { user: Session['user']; onBack: () => void; onCreated: (profile: Profile) => void }) {
  const [displayName, setDisplayName] = useState(user.user_metadata?.display_name ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError('')
    const result = await createTeacherProfile(user, displayName)
    setSaving(false)
    if (result.error || !result.profile) return setError(result.error ?? 'No pudimos crear tu perfil.')
    onCreated(result.profile)
  }
  return <div className="auth-shell"><div className="auth-card"><button className="auth-back" onClick={onBack}>← Cerrar sesión</button><span className="brand-mark mascot-mark"><IconSparkMascot size={24} /></span><p className="eyebrow">PRIMER INGRESO</p><h1>Completa tu perfil docente</h1><p>Usaremos este nombre en tus plantillas, salas y resultados privados.</p><form onSubmit={submit} className="auth-form"><label>Nombre visible<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Ej. Lucía Martínez" minLength={2} required /></label><label>Correo verificado<input value={user.email ?? ''} disabled /></label>{error && <div className="auth-message error">{error}</div>}<button className="primary-button wide" type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Guardar perfil →'}</button></form><small className="auth-footnote">Perfil docente institucional.</small></div></div>
}

function ProfileUnavailableScreen({ email, onBack }: { email: string; onBack: () => void }) { return <div className="auth-shell"><div className="auth-card"><button className="auth-back" onClick={onBack}>← Cerrar sesión</button><span className="brand-mark">E</span><p className="eyebrow">ACCESO RESTRINGIDO</p><h1>Cuenta pendiente de asignación</h1><p>La cuenta <b>{email}</b> está autenticada, pero todavía no tiene un perfil administrativo autorizado.</p><div className="auth-message error">Solicita a un administrador que cree tu perfil con el rol correspondiente.</div><small className="auth-footnote">El panel administrativo no se habilita únicamente por elegir el icono Admin.</small></div></div> }

function ProfileVerificationErrorScreen({ email, error, onBack }: { email: string; error: string; onBack: () => void }) { return <div className="auth-shell"><div className="auth-card"><button className="auth-back" onClick={onBack}>← Cerrar sesión</button><span className="brand-mark">E</span><p className="eyebrow">VERIFICACIÓN DETENIDA</p><h1>No pudimos verificar tu rol</h1><p>La sesión de <b>{email}</b> está activa, pero no pudimos leer su perfil autorizado.</p><div className="auth-message error">{error}</div><p className="auth-footnote">Por seguridad no se habilita ningún panel hasta confirmar el rol en Supabase. Revisa la conexión o solicita al administrador que verifique tu perfil.</p></div></div> }

function RoleMismatchScreen({ selectedRole, actualRole, onUseActualRole, onBack }: { selectedRole: Role; actualRole: 'admin' | 'teacher'; onUseActualRole: () => void; onBack: () => void }) {
  const selectedLabel = selectedRole === 'admin' ? 'administrador' : 'docente'
  const actualLabel = actualRole === 'admin' ? 'administrador' : 'docente'
  return <div className="auth-shell"><div className="auth-card"><button className="auth-back" onClick={onBack}>← Cerrar sesión</button><span className="brand-mark">E</span><p className="eyebrow">ROL VERIFICADO</p><h1>Este panel no corresponde a tu cuenta</h1><p>Elegiste <b>{selectedLabel}</b>, pero Supabase verificó que tu cuenta tiene rol de <b>{actualLabel}</b>.</p><div className="auth-message error">El icono de entrada no concede permisos. El rol persistido es el que determina el acceso.</div><button className="primary-button wide" onClick={onUseActualRole}>Entrar como {actualLabel} →</button></div></div>
}

function NavButton({ active, icon, label, badge, onClick }: { active: boolean; icon: React.ReactNode; label: string; badge?: number; onClick: () => void }) {
  return (
    <button className={`nav-button ${active ? 'active' : ''}`} onClick={onClick}>
      <span className="nav-icon">{icon}</span>
      <span className="nav-label">{label}</span>
      {badge ? <em>{badge}</em> : null}
    </button>
  )
}

export const initialInstitutions: Institution[] = [
  {
    id: 'inst-san-simon',
    name: 'Unidad Educativa San Simón',
    code: 'COL-SAN-SIMON',
    planName: 'Licencia Institucional Anual (Secundaria)',
    licenseLimit: 20,
    activeLicenses: 14,
    contactName: 'Lic. Roberto Valdez (Director)',
    contactEmail: 'direccion@sansimon.edu.bo',
    status: 'active',
    validUntil: '2027-12-15',
    createdAt: '2026-02-01',
    stats: {
      totalEvaluations: 184,
      activeTeachersPercent: 85,
    },
  },
  {
    id: 'inst-san-agustin',
    name: 'Colegio San Agustín',
    code: 'COL-SAN-AGUSTIN',
    planName: 'Plan Institucional Pro',
    licenseLimit: 30,
    activeLicenses: 26,
    contactName: 'Dra. María Elena Ramos (Rectora)',
    contactEmail: 'rectoria@sanagustin.edu.bo',
    status: 'active',
    validUntil: '2027-11-30',
    createdAt: '2026-03-10',
    stats: {
      totalEvaluations: 312,
      activeTeachersPercent: 92,
    },
  },
  {
    id: 'inst-los-andes',
    name: 'Instituto Técnico Los Andes',
    code: 'INST-LOS-ANDES',
    planName: 'Plan Básico Institucional',
    licenseLimit: 15,
    activeLicenses: 9,
    contactName: 'Prof. Carlos Villarroel (Director)',
    contactEmail: 'direccion@losandes.edu.bo',
    status: 'trial',
    validUntil: '2026-12-31',
    createdAt: '2026-09-15',
    stats: {
      totalEvaluations: 45,
      activeTeachersPercent: 60,
    },
  },
]

export const demoInstitutionTeachers: AdminUser[] = [
  { id: 'usr-1', displayName: 'Prof. Lucía Martínez', email: 'lucia.martinez@sansimon.edu.bo', role: 'teacher', roles: ['teacher'], status: 'Activo', createdAt: '2026-02-15T08:00:00Z', lastSignInAt: '2026-11-03T08:42:00Z' },
  { id: 'usr-2', displayName: 'Prof. Marco Quispe', email: 'marco.quispe@sansimon.edu.bo', role: 'teacher', roles: ['teacher'], status: 'Activo', createdAt: '2026-03-01T08:00:00Z', lastSignInAt: '2026-11-02T16:20:00Z' },
  { id: 'usr-3', displayName: 'Prof. Carmen Morales', email: 'carmen.morales@sansimon.edu.bo', role: 'teacher', roles: ['teacher'], status: 'Activo', createdAt: '2026-04-10T08:00:00Z', lastSignInAt: '2026-11-01T10:15:00Z' },
  { id: 'usr-4', displayName: 'Prof. Javier Benítez', email: 'javier.benitez@sansimon.edu.bo', role: 'teacher', roles: ['teacher'], status: 'Activo', createdAt: '2026-05-12T08:00:00Z', lastSignInAt: '2026-11-02T11:30:00Z' },
  { id: 'usr-5', displayName: 'Prof. Paola Arce', email: 'paola.arce@sansimon.edu.bo', role: 'teacher', roles: ['teacher'], status: 'Bloqueado', createdAt: '2026-02-20T08:00:00Z', lastSignInAt: '2026-09-15T09:00:00Z' },
  { id: 'usr-6', displayName: 'Prof. Fernando Rojas', email: 'fernando.rojas@sansimon.edu.bo', role: 'teacher', roles: ['teacher'], status: 'Activo', createdAt: '2026-06-01T08:00:00Z', lastSignInAt: '2026-10-30T14:10:00Z' },
  { id: 'usr-7', displayName: 'Prof. Mariana Siles', email: 'mariana.siles@sansimon.edu.bo', role: 'teacher', roles: ['teacher'], status: 'Activo', createdAt: '2026-06-15T08:00:00Z', lastSignInAt: '2026-10-28T09:40:00Z' },
]

function AdminScopeBanner({
  adminScope,
  setAdminScope,
  institution,
  onGoToInstitutionDemo,
  canSwitchScope = true,
}: {
  adminScope: 'superadmin' | 'institution'
  setAdminScope: (scope: 'superadmin' | 'institution') => void
  institution: Institution
  onGoToInstitutionDemo: () => void
  canSwitchScope?: boolean
}) {
  if (adminScope === 'institution') {
    return (
      <div className="admin-scope-banner institution-mode">
        <div className="scope-info">
          <span className="scope-tag">PANEL INSTITUCIONAL</span>
          <h3>{institution.name}</h3>
          <small>{institution.planName} · Código: {institution.code}</small>
        </div>
        {canSwitchScope && (
          <button
            type="button"
            className="scope-switch-btn superadmin-action"
            onClick={() => setAdminScope('superadmin')}
            title="Cambiar a administración general"
          >
            Administración general →
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="admin-scope-banner superadmin-mode">
      <div className="scope-info">
        <span className="scope-tag">ADMINISTRACIÓN GENERAL</span>
        <h3>EvaluEdu · Gestión de Instituciones</h3>
        <small>Supervisión de instituciones afiliadas, planes y licencias docentes</small>
      </div>
      <button
        type="button"
        className="scope-switch-btn demo-action"
        onClick={onGoToInstitutionDemo}
        title={`Abrir panel de ${institution.name}`}
      >
        Panel institucional ({institution.name}) →
      </button>
    </div>
  )
}

function RegisterInstitutionModal({
  onClose,
  onSave,
}: {
  onClose: () => void
  onSave: (data: { name: string; code: string; planName: string; licenseLimit: number; contactName: string; contactEmail: string; validUntil: string }) => void
}) {
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [planName, setPlanName] = useState('Licencia Institucional Anual')
  const [licenseLimit, setLicenseLimit] = useState(25)
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [validUntil, setValidUntil] = useState('2027-12-31')

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    onSave({
      name: name.trim(),
      code: code.trim().toUpperCase() || `COL-${Date.now().toString().slice(-4)}`,
      planName: planName.trim(),
      licenseLimit: Math.max(1, Number(licenseLimit) || 1),
      contactName: contactName.trim(),
      contactEmail: contactEmail.trim().toLowerCase(),
      validUntil,
    })
  }

  return (
    <div className="modal-backdrop">
      <div className="modal-card institution-register-modal">
        <div className="modal-head">
          <div>
            <p className="eyebrow">INSTITUCIONES</p>
            <h2>Registrar institución educativa</h2>
            <p className="modal-subtitle">Asigna un plan, cupo de licencias y el contacto del responsable institucional.</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose}>×</button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label>
            Nombre oficial de la institución
            <input
              type="text"
              placeholder="Ej. Unidad Educativa San Simón"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={3}
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <label>
              Código o sigla
              <input
                type="text"
                placeholder="Ej. COL-SAN-SIMON"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <label>
              Cupo de licencias docentes
              <input
                type="number"
                min={1}
                max={500}
                value={licenseLimit}
                onChange={(e) => setLicenseLimit(Number(e.target.value))}
                required
              />
            </label>
          </div>

          <label>
            Plan institucional
            <input
              type="text"
              placeholder="Ej. Licencia Institucional Anual (Secundaria)"
              value={planName}
              onChange={(e) => setPlanName(e.target.value)}
              required
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <label>
              Nombre del Director o Rector
              <input
                type="text"
                placeholder="Ej. Lic. Roberto Valdez"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                required
              />
            </label>
            <label>
              Correo institucional del contacto
              <input
                type="email"
                placeholder="director@institucion.edu.bo"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                required
              />
            </label>
          </div>

          <label>
            Fecha de vigencia del plan
            <input
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              required
            />
          </label>

          <p className="modal-subtitle" style={{ marginBottom: '12px' }}>
            Marco institucional:{' '}
            <a href="./terminos.html" target="_blank" rel="noopener noreferrer">Condiciones</a>
            {' · '}
            <a href="./dpa.html" target="_blank" rel="noopener noreferrer">DPA</a>
            {' · '}
            <a href="./reembolsos.html" target="_blank" rel="noopener noreferrer">Reembolsos</a>
          </p>

          <div className="modal-actions">
            <button type="button" className="outline-button" onClick={onClose}>Cancelar</button>
            <button type="submit" className="primary-button">Registrar institución</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function AdminDashboard({
  adminScope,
  setAdminScope,
  institutions,
  onAddInstitution,
  onUpdateQuota,
  onDeleteInstitution,
  activeInstitution,
  onSelectInstitution,
  teachers,
  adminData,
  onNavigate,
}: {
  adminScope: 'superadmin' | 'institution'
  setAdminScope: (scope: 'superadmin' | 'institution') => void
  institutions: Institution[]
  onAddInstitution: (data: { name: string; code: string; planName: string; licenseLimit: number; contactName: string; contactEmail: string; validUntil: string }) => void
  onUpdateQuota: (institution: Institution, nextLimit: number) => void
  onDeleteInstitution?: (institution: Institution) => void
  activeInstitution: Institution
  onSelectInstitution: (id: string) => void
  teachers: AdminUser[]
  adminData: AdminSnapshot | null
  onNavigate: (view: View) => void
}) {
  const [showRegisterModal, setShowRegisterModal] = useState(false)
  const canSwitchScope = !adminData || (adminData as any).scope !== 'institution'

  // Cálculos para vista Superadmin
  const totalLicensesSold = institutions.reduce((acc, i) => acc + i.licenseLimit, 0)
  const totalActiveLicenses = institutions.reduce((acc, i) => acc + i.activeLicenses, 0)

  // Cálculos para vista Institucional (Colegio Demo)
  const activeTeachersCount = teachers.filter((t) => t.status !== 'Bloqueado').length
  const availableLicenses = Math.max(0, activeInstitution.licenseLimit - activeTeachersCount)
  const quotaPercent = Math.min(100, Math.round((activeTeachersCount / activeInstitution.licenseLimit) * 100))

  return (
    <>
      <AdminScopeBanner
        adminScope={adminScope}
        setAdminScope={setAdminScope}
        institution={activeInstitution}
        onGoToInstitutionDemo={() => {
          onSelectInstitution(institutions[0]?.id || 'inst-san-simon')
          setAdminScope('institution')
        }}
        canSwitchScope={canSwitchScope}
      />

      {adminScope === 'superadmin' ? (
        <>
          <PageIntro
            eyebrow="ADMINISTRACIÓN GENERAL"
            title="Instituciones Educativas"
            description="Gestión de instituciones suscritas, planes y asignación de licencias docentes."
            action={
              <button className="primary-button" onClick={() => setShowRegisterModal(true)}>
                ＋ Registrar institución
              </button>
            }
          />

          <div className="metric-grid admin-metrics">
            <Metric
              icon="🏫"
              value={institutions.length}
              label="Instituciones"
              trend="Colegios y centros afiliados"
              tone="mint"
            />
            <Metric
              icon="📜"
              value={totalLicensesSold}
              label="Licencias asignadas"
              trend={`${totalActiveLicenses} en uso activo`}
              tone="lavender"
            />
            <Metric
              icon="👨‍🏫"
              value={totalActiveLicenses}
              label="Docentes activos"
              trend="Usuarios con acceso vigente"
              tone="peach"
            />
            <Metric
              icon="✓"
              value="100%"
              label="Estado del servicio"
              trend="Sistemas operativos"
              tone="mint"
            />
          </div>

          <section className="panel" style={{ marginTop: '16px' }}>
            <div className="panel-heading">
              <div>
                <h2>Instituciones registradas ({institutions.length})</h2>
                <p>Nómina de colegios, planes vigentes y consumo de cupos docentes.</p>
              </div>
            </div>

            <div className="table-scroll-hint-bar">
              <span className="table-scroll-hint">↔ Desliza la tabla horizontalmente para ver todos los datos</span>
            </div>

            <div className="results-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Institución</th>
                    <th>Plan</th>
                    <th>Licencias</th>
                    <th>Responsable</th>
                    <th>Vigencia</th>
                    <th>Estado</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {institutions.map((inst) => {
                    return (
                      <tr key={inst.id}>
                        <td>
                          <b>{inst.name}</b>
                          <small style={{ display: 'block' }}>Código: {inst.code}</small>
                        </td>
                        <td>{inst.planName}</td>
                        <td>
                          <strong>{inst.activeLicenses} de {inst.licenseLimit}</strong>
                          <small style={{ display: 'block' }}>
                            {Math.max(0, inst.licenseLimit - inst.activeLicenses)} disponibles
                          </small>
                        </td>
                        <td>
                          <b>{inst.contactName}</b>
                          <small style={{ display: 'block' }}>{inst.contactEmail}</small>
                        </td>
                        <td>{inst.validUntil}</td>
                        <td>
                          <span className={`result-status ${inst.status === 'active' ? '' : 'waiting'}`}>
                            {inst.status === 'active' ? 'Activo' : 'Prueba'}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="primary-button"
                              style={{ fontSize: '11px', padding: '6px 12px', whiteSpace: 'nowrap' }}
                              onClick={() => {
                                onSelectInstitution(inst.id)
                                setAdminScope('institution')
                              }}
                            >
                              Gestionar →
                            </button>
                            <button
                              type="button"
                              className="secondary-button"
                              style={{ fontSize: '11px', padding: '6px 10px', whiteSpace: 'nowrap' }}
                              onClick={() => {
                                const raw = window.prompt(`Nuevo cupo de licencias para ${inst.name}:`, String(inst.licenseLimit))
                                if (raw === null) return
                                const parsed = Number.parseInt(raw.trim(), 10)
                                if (Number.isFinite(parsed) && parsed >= 1) {
                                  onUpdateQuota(inst, parsed)
                                }
                              }}
                            >
                              Ajustar cupo
                            </button>
                            {onDeleteInstitution && (
                              <button
                                type="button"
                                className="outline-button"
                                style={{ fontSize: '11px', padding: '6px 10px', whiteSpace: 'nowrap', color: 'var(--red, #e05252)', borderColor: 'var(--line)' }}
                                onClick={() => onDeleteInstitution(inst)}
                                title={`Eliminar institución ${inst.name}`}
                              >
                                Eliminar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {showRegisterModal && (
            <RegisterInstitutionModal
              onClose={() => setShowRegisterModal(false)}
              onSave={(data) => {
                onAddInstitution(data)
                setShowRegisterModal(false)
              }}
            />
          )}
        </>
      ) : (
        <>
          <PageIntro
            eyebrow="PANEL DIRECTIVO"
            title={activeInstitution.name}
            description="Supervisión de licencias docentes, claustro institucional y métricas de adopción."
            action={<span className="tag published">{activeInstitution.planName}</span>}
          />

          <div className="license-hero-card">
            <div className="license-hero-header">
              <div>
                <h2>{activeInstitution.name}</h2>
                <p>Contacto institucional: {activeInstitution.contactName} ({activeInstitution.contactEmail})</p>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <span className={`license-badge ${availableLicenses === 0 ? 'warning' : ''}`}>
                  {availableLicenses > 0
                    ? `${availableLicenses} disponibles`
                    : 'Cupo completo'}
                </span>
                <span className="license-badge">
                  Vigencia: {activeInstitution.validUntil}
                </span>
              </div>
            </div>

            <div className="license-meter-wrap">
              <div className="license-meter-labels">
                <b>Licencias docentes:</b>
                <span>{activeTeachersCount} de {activeInstitution.licenseLimit} asignadas ({quotaPercent}%)</span>
              </div>
              <div className="license-track">
                <div
                  className={`license-fill ${quotaPercent >= 100 ? 'full' : ''}`}
                  style={{ width: `${quotaPercent}%` }}
                />
              </div>
            </div>

            <div className="license-hero-footer">
              <small>
                Código: {activeInstitution.code} · Plan: {activeInstitution.planName}
              </small>
              <button
                type="button"
                className="primary-button"
                style={{ fontSize: '12px', padding: '7px 14px' }}
                onClick={() => onNavigate('adminUsers')}
              >
                Directorio docente →
              </button>
            </div>
          </div>

          <div className="metric-grid admin-metrics">
            <Metric
              icon="📜"
              value={activeInstitution.licenseLimit}
              label="Plazas contratadas"
              trend={`${availableLicenses} disponibles`}
              tone="mint"
            />
            <Metric
              icon="👨‍🏫"
              value={activeTeachersCount}
              label="Docentes en servicio"
              trend="Nómina activa"
              tone="lavender"
            />
            <Metric
              icon="📈"
              value={`${activeInstitution.stats.activeTeachersPercent}%`}
              label="Tasa de adopción"
              trend="Docentes activos en aula"
              tone="peach"
            />
            <Metric
              icon="📝"
              value={activeInstitution.stats.totalEvaluations}
              label="Evaluaciones del periodo"
              trend="Pruebas aplicadas"
              tone="mint"
            />
          </div>

          <section className="panel" style={{ marginTop: '16px' }}>
            <div className="panel-heading">
              <div>
                <h2>Políticas Institucionales</h2>
                <p>Estándares de operación y resguardo de la información.</p>
              </div>
            </div>
            <div className="health-line">
              <span className="health-dot ready" />
              <div>
                <b>Propiedad del Banco Pedagógico</b>
                <small>Las evaluaciones, plantillas y actividades generadas pertenecen a la institución educativa.</small>
              </div>
              <strong>Institucional</strong>
            </div>
            <div className="health-line">
              <span className="health-dot ready" />
              <div>
                <b>Autonomía de Cátedra y Privacidad</b>
                <small>Los docentes evalúan con autonomía. La dirección gestiona accesos sin invadir los resultados individuales.</small>
              </div>
              <strong>Protegido</strong>
            </div>
            <div className="health-line">
              <span className="health-dot ready" />
              <div>
                <b>Custodia Segura de Datos</b>
                <small>Resguardo estricto y cifrado de los registros y evaluaciones de los estudiantes.</small>
              </div>
              <strong>Conforme</strong>
            </div>
            <div className="health-line">
              <span className="health-dot ready" />
              <div>
                <b>Documentación Legal y Contractual</b>
                <small>
                  <a href="./privacidad.html" target="_blank" rel="noopener noreferrer">Privacidad</a>
                  {' · '}
                  <a href="./terminos.html" target="_blank" rel="noopener noreferrer">Condiciones</a>
                  {' · '}
                  <a href="./dpa.html" target="_blank" rel="noopener noreferrer">DPA institucional</a>
                  {' · '}
                  <a href="./reembolsos.html" target="_blank" rel="noopener noreferrer">Reembolsos</a>
                </small>
              </div>
              <strong>Vigente</strong>
            </div>
          </section>

          <section className="panel admin-quick-actions" style={{ marginTop: '16px' }}>
            <div>
              <p className="eyebrow">ACCIONES INSTITUCIONALES</p>
              <h2>Gestión directa</h2>
              <p>Accede a las áreas principales del colegio.</p>
            </div>
            <div className="admin-action-grid">
              <button className="outline-button" onClick={() => onNavigate('adminUsers')}>
                Directorio docente
              </button>
              <button className="outline-button" onClick={() => onNavigate('adminAudit')}>
                Historial de accesos
              </button>
            </div>
          </section>
        </>
      )}
    </>
  )
}

function AdminUsersView({
  adminScope,
  setAdminScope,
  institution,
  teachers,
  profile,
  adminData,
  onRefresh,
  onAddTeacher,
  onToggleTeacherStatus,
  onHome,
}: {
  adminScope: 'superadmin' | 'institution'
  setAdminScope: (scope: 'superadmin' | 'institution') => void
  institution: Institution
  teachers: AdminUser[]
  profile: Profile | null
  adminData: AdminSnapshot | null
  onRefresh: () => void
  onAddTeacher: (teacher: { displayName: string; email: string; password?: string }) => void
  onToggleTeacherStatus: (user: AdminUser, action: 'enable' | 'disable') => void
  onHome: () => void
}) {
  const [userSource, setUserSource] = useState<'platform' | 'institution'>(() => adminScope === 'superadmin' ? 'platform' : 'institution')
  const [showInvite, setShowInvite] = useState(false)
  const [accessMode, setAccessMode] = useState<'pilot' | 'invite'>('pilot')
  const [email, setEmail] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [pilotPassword, setPilotPassword] = useState('')
  const [pilotConfirmation, setPilotConfirmation] = useState('')
  const [status, setStatus] = useState<{ kind: 'success' | 'error'; message: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [resendingId, setResendingId] = useState<string | null>(null)
  const [searchFilter, setSearchFilter] = useState('')
  const [statusTab, setStatusTab] = useState<'all' | 'active' | 'pending' | 'disabled'>('all')

  const realUsers = adminData?.users ?? []
  const canManageUsers = !isSupabaseConfigured || canAccessPanel(profile, 'admin')

  useEffect(() => {
    setUserSource(adminScope === 'superadmin' ? 'platform' : 'institution')
  }, [adminScope])

  // Cálculos para vista Institucional (Colegio Demo)
  const activeCount = teachers.filter((t) => t.status !== 'Bloqueado').length
  const availableLicenses = Math.max(0, institution.licenseLimit - activeCount)
  const canAddMore = availableLicenses > 0

  const closeInviteModal = () => {
    setShowInvite(false)
    setAccessMode('pilot')
    setEmail('')
    setDisplayName('')
    setPilotPassword('')
    setPilotConfirmation('')
  }

  // --- Operaciones Reales en Supabase (Docentes de la Plataforma) ---
  const createPilotTeacher = async (event: FormEvent) => {
    event.preventDefault()
    if (!canManageUsers) {
      setStatus({ kind: 'error', message: 'Tu perfil no tiene permisos de administrador para crear accesos.' })
      return
    }
    if (pilotPassword.length < 8) {
      setStatus({ kind: 'error', message: 'La contraseña temporal debe tener al menos 8 caracteres.' })
      return
    }
    if (pilotPassword !== pilotConfirmation) {
      setStatus({ kind: 'error', message: 'Las contraseñas no coinciden.' })
      return
    }
    if (!supabase) {
      onAddTeacher({ displayName: displayName.trim(), email: email.trim().toLowerCase(), password: pilotPassword })
      closeInviteModal()
      setStatus({ kind: 'success', message: `Docente ${displayName} registrado localmente.` })
      return
    }
    setSaving(true)
    setStatus(null)
    const { data: refreshedSession, error: refreshError } = await supabase.auth.refreshSession()
    if (refreshError || !refreshedSession.session) {
      setSaving(false)
      setStatus({ kind: 'error', message: 'Tu sesión expiró. Cierra sesión y vuelve a ingresar para continuar.' })
      return
    }
    const { data, error } = await supabase.functions.invoke('admin-create-pilot-teacher', {
      body: { email: email.trim().toLowerCase(), displayName: displayName.trim(), password: pilotPassword },
    })
    setSaving(false)
    if (error || !data?.ok) {
      setStatus({ kind: 'error', message: await functionErrorMessage(error, data, 'No se pudo crear el acceso.') })
      return
    }
    closeInviteModal()
    onRefresh()
    setStatus({ kind: 'success', message: `${data.mode === 'activated' ? 'Acceso reactivado' : 'Acceso creado'} para ${data.email}. El docente ya puede ingresar con esa contraseña.` })
  }

  const inviteTeacher = async (event: FormEvent) => {
    event.preventDefault()
    if (!canManageUsers) {
      setStatus({ kind: 'error', message: 'Tu perfil no tiene permisos de administrador para invitar usuarios.' })
      return
    }
    if (!supabase) {
      onAddTeacher({ displayName: displayName.trim(), email: email.trim().toLowerCase() })
      closeInviteModal()
      setStatus({ kind: 'success', message: `Invitación registrada para ${email}.` })
      return
    }
    setSaving(true)
    setStatus(null)
    const { data: refreshedSession, error: refreshError } = await supabase.auth.refreshSession()
    if (refreshError || !refreshedSession.session) {
      setSaving(false)
      setStatus({ kind: 'error', message: 'Tu sesión expiró. Cierra sesión y vuelve a ingresar para continuar.' })
      return
    }
    const { data, error } = await supabase.functions.invoke('admin-invite-teacher', {
      body: { email: email.trim().toLowerCase(), displayName: displayName.trim(), redirectTo: authRedirectUrl('teacher', 'invite') },
    })
    setSaving(false)
    if (error || !data?.ok) {
      setStatus({ kind: 'error', message: await functionErrorMessage(error, data, 'No se pudo enviar la invitación.') })
      return
    }
    closeInviteModal()
    onRefresh()
    setStatus({ kind: 'success', message: `Invitación enviada a ${data.email}. El docente completará su acceso desde el enlace recibido.` })
  }

  const handleToggleRealUser = async (user: AdminUser, action: 'enable' | 'disable') => {
    if (!canManageUsers || user.roles.includes('admin')) return
    const isDisable = action === 'disable'
    const confirmMsg = isDisable
      ? `¿Desactivar la cuenta de ${user.displayName}? Se pausará su acceso a la plataforma.`
      : `¿Reactivar el acceso para ${user.displayName}?`
    if (!window.confirm(confirmMsg)) return
    if (!supabase) {
      onToggleTeacherStatus(user, action)
      return
    }
    setRemovingId(user.id)
    setStatus(null)
    const { data, error } = await supabase.functions.invoke('admin-remove-user', { body: { userId: user.id, action } })
    setRemovingId(null)
    if (error || !data?.ok) {
      setStatus({ kind: 'error', message: await functionErrorMessage(error, data, isDisable ? 'No se pudo desactivar al usuario.' : 'No se pudo reactivar al usuario.') })
      return
    }
    setStatus({ kind: 'success', message: `${user.displayName} fue ${isDisable ? 'desactivado' : 'reactivado'} correctamente.` })
    onRefresh()
  }

  const handleResendAccess = async (user: AdminUser) => {
    if (!canManageUsers || user.roles.includes('admin') || user.status === 'Bloqueado') return
    if (!window.confirm(`¿Enviar un enlace para que ${user.displayName} cree o restablezca su contraseña?`)) return
    if (!supabase) {
      setStatus({ kind: 'success', message: `Simulación: enlace de recuperación enviado a ${user.email}.` })
      return
    }
    setResendingId(user.id)
    setStatus(null)
    const { data, error } = await supabase.functions.invoke('admin-resend-access', {
      body: { email: user.email, redirectTo: authRedirectUrl('teacher') },
    })
    setResendingId(null)
    if (error || !data?.ok) {
      setStatus({ kind: 'error', message: await functionErrorMessage(error, data, 'No se pudo enviar el enlace de recuperación.') })
      return
    }
    setStatus({ kind: 'success', message: `Se envió un enlace para restablecer contraseña a ${user.email}.` })
  }

  // Operación para la vista Institucional (Colegio Demo)
  const handleCreateInstitutionalTeacher = async (event: FormEvent) => {
    event.preventDefault()
    if (!canAddMore) {
      setStatus({
        kind: 'error',
        message: `El colegio ha alcanzado el límite de ${institution.licenseLimit} licencias contratadas. Pausa a un profesor en desuso para asignar la vacante.`,
      })
      return
    }
    if (accessMode === 'pilot') {
      if (pilotPassword.length < 8) {
        setStatus({ kind: 'error', message: 'La contraseña temporal debe tener al menos 8 caracteres.' })
        return
      }
      if (pilotPassword !== pilotConfirmation) {
        setStatus({ kind: 'error', message: 'Las contraseñas no coinciden.' })
        return
      }
    }
    setSaving(true)
    setStatus(null)
    onAddTeacher({
      displayName: displayName.trim(),
      email: email.trim().toLowerCase(),
      password: accessMode === 'pilot' ? pilotPassword : undefined,
    })
    setSaving(false)
    closeInviteModal()
    setStatus({
      kind: 'success',
      message: accessMode === 'pilot'
        ? `Licencia asignada: El profesor ${displayName} puede ingresar hoy mismo con su contraseña temporal.`
        : `Invitación enviada a ${email}. Se consumió 1 licencia del paquete del colegio.`,
    })
  }

  const activeRoster = userSource === 'platform' ? realUsers : teachers
  const filteredUsers = activeRoster.filter((user) => {
    const matchesSearch =
      user.displayName.toLowerCase().includes(searchFilter.toLowerCase()) ||
      user.email.toLowerCase().includes(searchFilter.toLowerCase())
    if (!matchesSearch) return false

    if (statusTab === 'active') return user.status === 'Activo'
    if (statusTab === 'pending') return user.status === 'Pendiente'
    if (statusTab === 'disabled') return user.status === 'Bloqueado'
    return true
  })

  return (
    <>
      <AdminScopeBanner
        adminScope={adminScope}
        setAdminScope={setAdminScope}
        institution={institution}
        onGoToInstitutionDemo={onHome}
        canSwitchScope={!adminData || (adminData as any).scope !== 'institution'}
      />

      {/* Pestañas de origen de docentes: Directorio de la Plataforma vs Claustro Institucional */}
      <div className="admin-filter-tabs" style={{ marginBottom: '16px', display: 'flex', gap: '8px' }}>
        <button
          type="button"
          className={`admin-filter-tab ${userSource === 'platform' ? 'active' : ''}`}
          onClick={() => {
            setUserSource('platform')
            setAdminScope('superadmin')
            setStatus(null)
          }}
          style={{ fontWeight: 600, padding: '10px 18px', fontSize: '13px' }}
        >
          Docentes de la plataforma ({realUsers.length})
        </button>
        <button
          type="button"
          className={`admin-filter-tab ${userSource === 'institution' ? 'active' : ''}`}
          onClick={() => {
            setUserSource('institution')
            setAdminScope('institution')
            setStatus(null)
          }}
          style={{ fontWeight: 600, padding: '10px 18px', fontSize: '13px' }}
        >
          Claustro institucional ({institution.name})
        </button>
      </div>

      {userSource === 'platform' ? (
        <PageIntro
          eyebrow="ADMINISTRACIÓN GENERAL"
          title="Directorio de Docentes"
          description="Gestión centralizada de cuentas de docentes registradas. Creación de accesos, invitaciones y administración de cuentas."
          action={
            canManageUsers ? (
              <button
                className="primary-button"
                onClick={() => {
                  setStatus(null)
                  setAccessMode('pilot')
                  setShowInvite(true)
                }}
              >
                ＋ Nuevo docente
              </button>
            ) : (
              <span className="demo-admin-tag">Acceso de solo lectura</span>
            )
          }
        />
      ) : (
        <>
          <PageIntro
            eyebrow={`CLAUSTRO DOCENTE · ${institution.name.toUpperCase()}`}
            title="Directorio Docente"
            description={`Gestión de plazas y licencias del personal docente asignado a la institución (${institution.licenseLimit} licencias contratadas).`}
            action={
              <button
                className="primary-button"
                onClick={() => {
                  setStatus(null)
                  setAccessMode('pilot')
                  setShowInvite(true)
                }}
              >
                ＋ Asignar docente
              </button>
            }
          />

          <div className="license-hero-card license-hero-compact">
            <div className="license-compact-inner">
              <div>
                <b className="license-compact-title">
                  Licencias institucionales ({institution.planName})
                </b>
                <div className="license-compact-meta">
                  <b>{activeCount}</b> de <b>{institution.licenseLimit}</b> asignadas ·{' '}
                  <span className={`license-compact-status ${availableLicenses > 0 ? 'available' : 'exhausted'}`}>
                    {availableLicenses > 0 ? `${availableLicenses} disponibles` : 'Sin cupos disponibles'}
                  </span>
                </div>
              </div>
              <div className="license-track license-compact-track">
                <div
                  className={`license-fill ${activeCount >= institution.licenseLimit ? 'full' : ''}`}
                  style={{ width: `${Math.min(100, (activeCount / institution.licenseLimit) * 100)}%` }}
                />
              </div>
            </div>
          </div>
        </>
      )}

      {status && <div className={`auth-message ${status.kind}`}>{status.message}</div>}

      <div className="admin-filter-bar">
        <div className="admin-search-wrap">
          <span className="search-icon">🔍</span>
          <input
            type="text"
            placeholder="Buscar por nombre o correo..."
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
          />
        </div>
        <div className="admin-filter-tabs">
          <button type="button" className={`admin-filter-tab ${statusTab === 'all' ? 'active' : ''}`} onClick={() => setStatusTab('all')}>
            Todos ({activeRoster.length})
          </button>
          <button type="button" className={`admin-filter-tab ${statusTab === 'active' ? 'active' : ''}`} onClick={() => setStatusTab('active')}>
            Activos ({activeRoster.filter((t) => t.status === 'Activo').length})
          </button>
          {userSource === 'platform' && (
            <button type="button" className={`admin-filter-tab ${statusTab === 'pending' ? 'active' : ''}`} onClick={() => setStatusTab('pending')}>
              Pendientes ({activeRoster.filter((t) => t.status === 'Pendiente').length})
            </button>
          )}
          <button type="button" className={`admin-filter-tab ${statusTab === 'disabled' ? 'active' : ''}`} onClick={() => setStatusTab('disabled')}>
            Inactivos ({activeRoster.filter((t) => t.status === 'Bloqueado').length})
          </button>
        </div>
      </div>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>{userSource === 'platform' ? `Docentes registrados (${filteredUsers.length})` : `Claustro de profesores (${filteredUsers.length})`}</h2>
            <p>
              {userSource === 'platform'
                ? 'Historial de registros y gestión de credenciales de acceso.'
                : 'Control de asignación y disponibilidad de plazas del personal docente.'}
            </p>
          </div>
          <span className="tag published">{userSource === 'platform' ? 'Directorio global' : institution.name}</span>
        </div>

        <div className="results-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Docente</th>
                <th>Rol</th>
                <th>Estado</th>
                <th>Fecha de registro</th>
                <th>Último acceso</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.length ? (
                filteredUsers.map((user) => {
                  const isBlocked = user.status === 'Bloqueado'
                  const isAdmin = user.roles.includes('admin')
                  return (
                    <tr key={user.id || user.email}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span className="admin-avatar">
                            {user.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('')}
                          </span>
                          <div>
                            <b>{user.displayName}</b>
                            <small>{user.email}</small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="admin-role">
                          {user.roles.map((r) => (r === 'admin' ? 'Administrador' : 'Docente')).join(' · ')}
                        </span>
                      </td>
                      <td>
                        <span className={`result-status ${isBlocked ? 'timeout' : user.status === 'Pendiente' ? 'waiting' : ''}`}>
                          {isBlocked
                            ? 'Inactivo'
                            : user.status === 'Pendiente'
                            ? 'Pendiente'
                            : 'Activo'}
                        </span>
                      </td>
                      <td>{formatDate(user.createdAt)}</td>
                      <td>{user.lastSignInAt ? formatDate(user.lastSignInAt) : 'Sin ingresos'}</td>
                      <td>
                        {isAdmin ? (
                          <span className="muted">Administrador</span>
                        ) : userSource === 'platform' ? (
                          <div className="table-actions">
                            {isBlocked ? (
                              <button
                                type="button"
                                className="text-button"
                                style={{ color: 'var(--green)' }}
                                disabled={removingId === user.id}
                                onClick={() => void handleToggleRealUser(user, 'enable')}
                              >
                                {removingId === user.id ? 'Reactivando…' : 'Reactivar'}
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="text-button"
                                  disabled={resendingId === user.id}
                                  onClick={() => void handleResendAccess(user)}
                                >
                                  {resendingId === user.id ? 'Enviando…' : user.status === 'Pendiente' ? 'Reenviar acceso' : 'Restablecer clave'}
                                </button>
                                <button
                                  type="button"
                                  className="text-button danger-text-button"
                                  disabled={removingId === user.id}
                                  onClick={() => void handleToggleRealUser(user, 'disable')}
                                >
                                  {removingId === user.id ? 'Pausando…' : 'Desactivar'}
                                </button>
                              </>
                            )}
                          </div>
                        ) : (
                          <div className="table-actions">
                            {isBlocked ? (
                              <button
                                type="button"
                                className="text-button"
                                style={{ color: 'var(--green)' }}
                                onClick={() => onToggleTeacherStatus(user, 'enable')}
                              >
                                Reactivar
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="text-button danger-text-button"
                                onClick={() => onToggleTeacherStatus(user, 'disable')}
                              >
                                Pausar
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })
              ) : (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '24px', color: 'var(--muted)' }}>
                    {userSource === 'platform' && !adminData
                      ? 'Cargando usuarios…'
                      : 'No se encontraron docentes con los filtros aplicados.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal de alta/invitación */}
      {showInvite && (
        <div className="modal-backdrop">
          <div className="modal-card admin-invite-modal">
            <div className="modal-head">
              <div>
                <p className="eyebrow">{userSource === 'platform' ? 'ALTA DE DOCENTE' : 'ASIGNACIÓN DE LICENCIA'}</p>
                <h2>{accessMode === 'pilot' ? 'Asignar credenciales de acceso' : 'Invitar docente por correo'}</h2>
                <p className="modal-subtitle">
                  {accessMode === 'pilot'
                    ? 'Define el nombre del docente y una contraseña temporal para su acceso inmediato.'
                    : 'El docente recibirá un enlace por correo para configurar su contraseña.'}
                </p>
              </div>
              <button type="button" className="icon-button" onClick={closeInviteModal}>×</button>
            </div>

            <div className="access-mode-toggle" role="tablist" aria-label="Tipo de acceso">
              <button
                type="button"
                className={`access-mode-btn ${accessMode === 'pilot' ? 'active' : ''}`}
                onClick={() => { setStatus(null); setAccessMode('pilot') }}
              >
                Contraseña directa
              </button>
              <button
                type="button"
                className={`access-mode-btn ${accessMode === 'invite' ? 'active' : ''}`}
                onClick={() => { setStatus(null); setAccessMode('invite') }}
              >
                Invitación por correo
              </button>
            </div>

            <form className="auth-form" onSubmit={userSource === 'platform' ? (accessMode === 'pilot' ? createPilotTeacher : inviteTeacher) : handleCreateInstitutionalTeacher}>
              <label>
                Nombre completo del docente
                <input
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="Ej. Lucía Martínez"
                  minLength={2}
                  required
                />
              </label>

              <label>
                Correo electrónico
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="docente@institucion.edu"
                  required
                />
              </label>

              {accessMode === 'pilot' && (
                <>
                  <label>
                    Contraseña temporal
                    <input
                      type="password"
                      value={pilotPassword}
                      onChange={(event) => setPilotPassword(event.target.value)}
                      placeholder="Mínimo 8 caracteres"
                      minLength={8}
                      autoComplete="new-password"
                      required
                    />
                  </label>
                  <label>
                    Confirmar contraseña
                    <input
                      type="password"
                      value={pilotConfirmation}
                      onChange={(event) => setPilotConfirmation(event.target.value)}
                      placeholder="Repite la contraseña"
                      minLength={8}
                      autoComplete="new-password"
                      required
                    />
                  </label>
                </>
              )}

              <div className="modal-actions">
                <button type="button" className="outline-button" onClick={closeInviteModal}>Cancelar</button>
                <button type="submit" className="primary-button" disabled={saving}>
                  {saving ? 'Guardando…' : accessMode === 'pilot' ? 'Registrar docente' : 'Enviar invitación'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}

function AdminAuditView({
  adminScope,
  setAdminScope,
  institution,
  adminData,
  onHome,
}: {
  adminScope: 'superadmin' | 'institution'
  setAdminScope: (scope: 'superadmin' | 'institution') => void
  institution: Institution
  adminData: AdminSnapshot | null
  onHome: () => void
}) {
  const [auditSource, setAuditSource] = useState<'platform' | 'institution'>(() => adminScope === 'superadmin' ? 'platform' : 'institution')
  const [searchFilter, setSearchFilter] = useState('')

  useEffect(() => {
    setAuditSource(adminScope === 'superadmin' ? 'platform' : 'institution')
  }, [adminScope])

  // Eventos reales leídos de la tabla PostgreSQL audit_events en Supabase
  const realAuditLogs = (adminData?.auditEvents ?? []).map((event) => {
    const metaDetail = event.metadata && typeof event.metadata === 'object' && 'detail' in event.metadata
      ? String(event.metadata.detail)
      : event.metadata && typeof event.metadata === 'object' && 'action' in event.metadata
      ? `Acción: ${String(event.metadata.action)}`
      : ''
    return {
      id: event.id,
      type: event.eventType,
      subject: event.actorName,
      detail: metaDetail || (event.roomName && event.roomName !== 'Plataforma' ? `Sala: ${event.roomName}` : 'Operación de plataforma'),
      at: event.createdAt,
    }
  })

  // Eventos simulados del Colegio Demo para exposición
  const demoAuditLogs = [
    { id: 'ev-1', type: 'teacher_created', subject: 'Prof. Lucía Martínez', at: '2026-11-03T08:42:00Z', detail: 'Licencia institucional asignada con credencial directa' },
    { id: 'ev-2', type: 'teacher_suspended', subject: 'Prof. Paola Arce', at: '2026-10-25T10:15:00Z', detail: 'Acceso pausado por licencia médica (Cupo liberado)' },
    { id: 'ev-3', type: 'teacher_reactivated', subject: 'Prof. Marco Quispe', at: '2026-10-20T14:30:00Z', detail: 'Licencia reactivada por reincorporación' },
    { id: 'ev-4', type: 'teacher_created', subject: 'Prof. Fernando Rojas', at: '2026-10-10T09:00:00Z', detail: 'Alta de suplente en vacante disponible' },
    { id: 'ev-5', type: 'teacher_access_recovery_sent', subject: 'Prof. Carmen Morales', at: '2026-10-05T11:20:00Z', detail: 'Enlace para restablecer contraseña solicitado' },
  ]

  const activeLogs = auditSource === 'platform' ? realAuditLogs : demoAuditLogs

  const filteredLogs = activeLogs.filter((l) =>
    l.subject.toLowerCase().includes(searchFilter.toLowerCase()) ||
    l.detail.toLowerCase().includes(searchFilter.toLowerCase()) ||
    auditEventLabel(l.type).toLowerCase().includes(searchFilter.toLowerCase())
  )

  return (
    <>
      <AdminScopeBanner
        adminScope={adminScope}
        setAdminScope={setAdminScope}
        institution={institution}
        onGoToInstitutionDemo={onHome}
        canSwitchScope={!adminData || (adminData as any).scope !== 'institution'}
      />

      {/* Selector de origen de auditoría */}
      <div className="admin-filter-tabs" style={{ marginBottom: '16px', display: 'flex', gap: '8px' }}>
        <button
          type="button"
          className={`admin-filter-tab ${auditSource === 'platform' ? 'active' : ''}`}
          onClick={() => {
            setAuditSource('platform')
            setAdminScope('superadmin')
          }}
          style={{ fontWeight: 600, padding: '10px 18px', fontSize: '13px' }}
        >
          Auditoría de plataforma ({realAuditLogs.length})
        </button>
        <button
          type="button"
          className={`admin-filter-tab ${auditSource === 'institution' ? 'active' : ''}`}
          onClick={() => {
            setAuditSource('institution')
            setAdminScope('institution')
          }}
          style={{ fontWeight: 600, padding: '10px 18px', fontSize: '13px' }}
        >
          Auditoría institucional ({institution.name})
        </button>
      </div>

      <PageIntro
        eyebrow={auditSource === 'platform' ? 'REGISTRO DE SEGURIDAD' : `HISTORIAL INSTITUCIONAL · ${institution.name.toUpperCase()}`}
        title="Registro de Auditoría"
        description={
          auditSource === 'platform'
            ? 'Trazabilidad de eventos de seguridad, inicio de sesión y administración de accesos.'
            : 'Historial de asignación de plazas, altas y modificaciones de credenciales docentes.'
        }
        action={<span className="tag published">{auditSource === 'platform' ? 'Registro central' : institution.name}</span>}
      />

      <div className="admin-filter-bar">
        <div className="admin-search-wrap">
          <span className="search-icon">🔍</span>
          <input
            type="text"
            placeholder="Buscar por usuario, acción o detalle..."
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
          />
        </div>
      </div>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>
              {auditSource === 'platform'
                ? `Eventos registrados (${filteredLogs.length})`
                : `Movimientos registrados (${filteredLogs.length})`}
            </h2>
            <p>
              {auditSource === 'platform'
                ? 'Historial de operaciones del sistema protegido contra modificaciones.'
                : 'Registro oficial de movimientos y asignación de licencias del colegio.'}
            </p>
          </div>
        </div>

        <div className="audit-list">
          {filteredLogs.length ? (
            filteredLogs.map((log) => (
              <div className="audit-row" key={log.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span className="audit-icon"><IconAudit size={18} /></span>
                  <div>
                    <b>{auditEventLabel(log.type)}: {log.subject}</b>
                    <small>{log.detail}</small>
                  </div>
                </div>
                <time style={{ fontSize: '11px', color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                  {formatDateTime(log.at)}
                </time>
              </div>
            ))
          ) : (
            <div className="results-empty" style={{ padding: '32px 16px', textAlign: 'center' }}>
              <span>◌</span>
              <h3>No hay eventos registrados</h3>
              <p>
                {auditSource === 'platform' && !adminData
                  ? 'Consultando eventos desde Supabase…'
                  : 'Los eventos aparecerán conforme se creen, pausen o modifiquen accesos.'}
              </p>
            </div>
          )}
        </div>
      </section>
    </>
  )
}

interface FormatCatalogItem {
  id: ActivityType
  icon: string
  title: string
  subtitle: string
  status: 'active' | 'upcoming'
  badge: string
  evaluates: string
  studentExperience: string
  contentRequirements: string
}

const FORMAT_CATALOG: FormatCatalogItem[] = [
  {
    id: 'trueFalse',
    icon: '✓',
    title: 'Falso o Verdadero',
    subtitle: 'Verificación y contraste conceptual',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Capacidad de discernir afirmaciones precisas de conceptos erróneos o confusiones habituales sin depender de la memoria pasiva.',
    studentExperience: 'El estudiante analiza una afirmación. Si la respuesta es incorrecta, la aplicación le envía una pista orientadora para inducir su relectura reflexiva, sin revelarle la clave.',
    contentRequirements: 'Afirmaciones claras con justificación pedagógica y pistas formativas orientadoras.',
  },
  {
    id: 'singleChoice',
    icon: '◉',
    title: 'Opción Única',
    subtitle: 'Discriminación con distractores fundamentados',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Comprensión conceptual profunda y capacidad de descartar alternativas construidas sobre errores conceptuales comunes.',
    studentExperience: 'Opciones barajadas aleatoriamente. Al responder, el alumno recibe retroalimentación explicativa orientada al aprendizaje.',
    contentRequirements: 'Pregunta clara, una única respuesta correcta inequívoca y distractores plausibles del mismo tema.',
  },
  {
    id: 'matching',
    icon: '⇄',
    title: 'Asociación de Conceptos',
    subtitle: 'Correspondencia biunívoca entre elementos',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Relación funcional y definición exacta entre términos, causas, personajes o propiedades emparejadas.',
    studentExperience: 'Términos en una columna y definiciones en otra con selector dinámico o arrastre. Pistas orientadoras en emparejamientos fallidos.',
    contentRequirements: 'Mínimo dos pares inequívocos término ↔ definición sin ambigüedades cruzadas.',
  },
  {
    id: 'sorting',
    icon: '⊞',
    title: 'Clasificación por Categorías',
    subtitle: 'Agrupación taxonómica arrastrar y soltar',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Habilidad para estructurar conceptos o casos bajo etiquetas y criterios taxonómicos rigurosos.',
    studentExperience: 'Cajas de categorías visibles y fichas interactivas para clasificar, con adaptación accesible para pantallas móviles.',
    contentRequirements: 'Categorías bien delimitadas y elementos asignados de forma exclusiva a una categoría.',
  },
  {
    id: 'ordering',
    icon: '↕',
    title: 'Ordenamiento Secuencial',
    subtitle: 'Secuenciación lógica o cronológica de procesos',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Comprensión de procesos paso a paso, cronologías históricas o algoritmos procedimentales de resolución.',
    studentExperience: 'Bloques desordenados con controles táctiles para subir o bajar de posición hasta establecer la secuencia correcta.',
    contentRequirements: 'Pasos o eventos sucesivos con un orden lógico único y justificado.',
  },
  {
    id: 'scenario',
    icon: '✦',
    title: 'Escenario de Decisiones',
    subtitle: 'Criterio situacional con consecuencias reales',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Juicio crítico y toma de decisiones frente a situaciones del mundo real o dilemas profesionales aplicados.',
    studentExperience: 'Lectura inmersiva del caso y toma de postura entre varias opciones. Cada camino despliega consecuencias formativas explicadas.',
    contentRequirements: 'Descripción del contexto situacional, opciones de acción concretas y consecuencias formativas para cada alternativa.',
  },
  // ACTIVIDADES COMPLEMENTARIAS (v2.0)
  {
    id: 'multiSelect',
    icon: '☑',
    title: 'Selección de Opción Múltiple',
    subtitle: 'Múltiples respuestas correctas',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Discriminación analítica integral: identificar todos los factores o características válidas de un fenómeno sin omitir elementos esenciales.',
    studentExperience: 'Casillas de verificación múltiples (ej. «selecciona 3 de 5») con evaluación de aciertos y feedback específico por criterio.',
    contentRequirements: 'Premisa multidimensional y opciones donde dos o más son correctas bajo justificación pedagógica.',
  },
  {
    id: 'fillBlanks',
    icon: '✍',
    title: 'Completar Espacios Guiado',
    subtitle: 'Texto con banco de conceptos',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Precisión terminológica y dominio de vocabulario técnico en un contexto de párrafo fluido o demostración estructurada.',
    studentExperience: 'Párrafo con huecos numerados y banco cerrado de conceptos para encajar en el lugar correcto.',
    contentRequirements: 'Texto descriptivo con términos clave delimitados y distractores léxicos plausibles.',
  },
  {
    id: 'spotError',
    icon: '⚡',
    title: 'Detección del Error',
    subtitle: 'Identificación de inconsistencias conceptuales',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Auditoría crítica y pensamiento analítico: capacidad de encontrar el fallo conceptual o la trampa en un procedimiento o argumento.',
    studentExperience: 'El estudiante revisa un conjunto de pasos o afirmaciones y señala cuál es el que rompe la regla o miente.',
    contentRequirements: 'Caso o procedimiento con un error sutil pero conceptualmente verificable y su fundamentación.',
  },
  {
    id: 'markWords',
    icon: '✏',
    title: 'Marcar Palabras en el Texto',
    subtitle: 'Identificación interactiva en párrafos de lectura',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Comprensión lectora activa y capacidad de discernir términos clave diana dentro de un contexto textual continuo sin caer en distractores.',
    studentExperience: 'El alumno lee el párrafo y resalta con su dedo o cursor los términos que cumplen el criterio pedagógico solicitado.',
    contentRequirements: 'Párrafo estructurado con palabras diana delimitadas y términos distractores del mismo campo semántico.',
  },
  {
    id: 'gridCheck',
    icon: '▦',
    title: 'Matriz de Doble Entrada',
    subtitle: 'Cruce de propiedades multidimensional',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Capacidad de comparar simultáneamente varios conceptos bajo múltiples criterios (ej. mitocondria vs cloroplasto vs núcleo).',
    studentExperience: 'Tabla con casillas de verificación en los cruces entre filas y columnas, con feedback granular por propiedad.',
    contentRequirements: 'Matriz de filas (elementos), columnas (características) y asignaciones booleanas esperadas.',
  },
  {
    id: 'vennDiagram',
    icon: '◫',
    title: 'Diagrama de Venn',
    subtitle: 'Comparación y contraste con intersección central',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Discriminación conceptual profunda: discernir qué atributos pertenecen exclusivamente a un concepto o al otro, y cuáles son compartidos en la intersección.',
    studentExperience: 'Dos conjuntos superpuestos con zona central interactiva. El estudiante clasifica conceptos del banco en Solo A, Ambos o Solo B mediante toques directos.',
    contentRequirements: 'Dos conceptos de contraste, sus características exclusivas y al menos un elemento o propiedad compartida en común.',
  },
  {
    id: 'shortAnswer',
    icon: '✍',
    title: 'Respuesta Corta Conceptual',
    subtitle: 'Evocación activa directa sin alternativas visibles',
    status: 'active',
    badge: 'Activo · v2.0',
    evaluates: 'Recuperación activa de la memoria (Recall) y precisión terminológica: el estudiante debe formular la respuesta exacta en lugar de reconocerla pasivamente entre opciones.',
    studentExperience: 'Campo de texto limpio con teclado accesible. Al responder, el estudiante recibe retroalimentación formativa y comprobante de respuesta.',
    contentRequirements: 'Pregunta concreta e inequívoca con al menos una respuesta válida y sus posibles sinónimos o variantes léxicas autorizadas.',
  },
]

const PEDAGOGICAL_TIPS = [
  'La retroalimentación orientadora enseña más cuando guía al alumno con una pista que cuando le da la respuesta correcta servida.',
  'En preguntas de opción única, un buen distractor debe basarse en un error conceptual frecuente, no en trucos ni ambigüedades.',
  'Los escenarios de decisiones funcionan mejor cuando plantean un dilema del mundo real con consecuencias lógicas para cada camino.',
  'El tiempo por pregunta es opcional: para evaluaciones diagnósticas profundas, es preferible permitir que el estudiante reflexione sin prisa.',
  'En falso o verdadero, contrasta conceptos afines para evaluar si el estudiante distingue los matices y no solo memoriza definiciones.',
  'Las actividades de clasificación permiten verificar si el alumno domina la taxonomía y los criterios de pertenencia de un tema.',
  'El estudiante nunca ve el puntaje final de la prueba, protegiendo el carácter formativo y evitando la ansiedad de calificación.',
  'Puedes exportar los resultados a Excel desde la pantalla de Resultados para analizar qué preguntas requirieron mayor acompañamiento.',
  'Combina formatos de diferente naturaleza (ej. una decisión situacional con una ordenación) para observar distintos tipos de razonamiento.',
  'La preparación de plantillas permite reutilizar tu material pedagógico en múltiples salas y paralelos a lo largo del año.',
]

function Overview({
  activities,
  rooms,
  pending,
  templates = [],
  attempts = [],
  onNavigate,
  onSelect,
  firstName,
  todayLabel,
}: {
  activities: Activity[]
  rooms: Room[]
  pending: Activity[]
  templates?: EvaluationTemplate[]
  attempts?: StudentAttempt[]
  onNavigate: (view: View) => void
  onSelect: (activity: Activity) => void
  firstName: string
  todayLabel: string
}) {
  const [selectedFormat, setSelectedFormat] = useState<FormatCatalogItem | null>(null)
  const [tipIndex] = useState<number>(() => {
    try {
      const cached = sessionStorage.getItem('edueval-session-tip')
      if (cached !== null) {
        const parsed = parseInt(cached, 10)
        if (!isNaN(parsed) && parsed >= 0 && parsed < PEDAGOGICAL_TIPS.length) {
          return parsed
        }
      }
      const randomIndex = Math.floor(Math.random() * PEDAGOGICAL_TIPS.length)
      sessionStorage.setItem('edueval-session-tip', String(randomIndex))
      return randomIndex
    } catch {
      return 0
    }
  })

  const hour = new Date().getHours()
  const greeting = hour >= 5 && hour < 12 ? 'Buenos días' : hour >= 12 && hour < 19 ? 'Buenas tardes' : 'Buenas noches'

  const activeRooms = rooms.filter((r) => !['finished', 'archived'].includes(r.status))
  const recentRooms = rooms.slice(-3).reverse()

  const activeFormats = FORMAT_CATALOG.filter((f) => f.status === 'active')

  return (
    <>
      <PageIntro
        eyebrow={`${todayLabel.toUpperCase()} · PANEL DOCENTE`}
        title={`${greeting}, ${firstName}`}
        description="Bienvenido a tu espacio de evaluación activa y formativa."
        action={
          <button className="primary-button" onClick={() => onNavigate('content')}>
            ＋ Nuevo contenido
          </button>
        }
      />

      <section className="panel friendly-tip-panel friendly-tip-welcome">
        <div className="friendly-tip-head">
          <div className="friendly-tip-badge-wrap">
            <span className="friendly-tip-spark-anim">
              <IconSparkMascot size={28} />
            </span>
            <div>
              <p className="eyebrow friendly-eyebrow">CONSEJO DEL DÍA</p>
              <h3 className="friendly-tip-title">Pistas para tu clase</h3>
            </div>
          </div>
        </div>
        <div className="friendly-tip-bubble">
          <span className="friendly-quote-open" aria-hidden="true">“</span>
          <p className="friendly-tip-text">{PEDAGOGICAL_TIPS[tipIndex]}</p>
          <span className="friendly-quote-close" aria-hidden="true">”</span>
        </div>
      </section>

      <section className="metric-grid">
        <Metric
          icon="◈"
          value={templates.length}
          label="Contenidos preparados"
          trend="Plantillas listas para evaluar"
          tone="mint"
        />
        <Metric
          icon="⌘"
          value={activeRooms.length}
          label="Salas activas"
          trend={activeRooms.length === 1 ? '1 sala en espera o curso' : `${activeRooms.length} en espera o curso`}
          tone="lavender"
        />
        <Metric
          icon="✓"
          value={attempts.length}
          label="Evaluaciones realizadas"
          trend="Privadas en Resultados"
          tone="peach"
        />
      </section>

      <div className="dashboard-grid dashboard-grid-overview">
        <section className="panel activity-panel">
          <div className="panel-heading">
            <div>
              <h2>Actividad de tus salas</h2>
              <p>Lo que está pasando en tus clases.</p>
            </div>
            <button className="text-button" onClick={() => onNavigate('rooms')}>
              Ver salas →
            </button>
          </div>

          {recentRooms.length ? (
            recentRooms.map((room) => {
              const isClosed = ['finished', 'archived'].includes(room.status)
              return (
                <div className="activity-row" key={room.id}>
                  <span className={`row-icon ${isClosed ? 'check' : 'room'}`}>
                    {isClosed ? '✓' : '⌘'}
                  </span>
                  <div>
                    <b>{room.name}</b>
                    <small>
                      {roomStatusLabel(room.status)} · código <b>{room.code}</b> · {room.questionCount} preguntas
                    </small>
                  </div>
                  {isClosed ? (
                    <button
                      type="button"
                      className="text-button btn-small"
                      onClick={() => onNavigate('results')}
                    >
                      Resultados →
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="outline-button btn-small"
                      onClick={() => onNavigate('rooms')}
                    >
                      Ir a sala →
                    </button>
                  )}
                </div>
              )
            })
          ) : (
            <div className="empty-state-mini">
              <span>⌘</span>
              <p>Aún no has abierto salas. Cuando crees una evaluación en vivo, verás su estado aquí.</p>
              <button className="text-button" onClick={() => onNavigate('rooms')}>
                Configurar una sala →
              </button>
            </div>
          )}
        </section>
      </div>

      <section className="section-block formats-catalog-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">CATÁLOGO EDUCATIVO</p>
            <h2>Formatos de evaluación formativa</h2>
            <p className="section-subtitle">
              Conoce los tipos de razonamiento que puedes activar en tus estudiantes.
            </p>
          </div>
        </div>

        <div className="formats-catalog-grid">
          {activeFormats.map((item) => (
            <article key={item.id} className="format-catalog-card active">
              <div className="format-catalog-card-head">
                <span className="format-catalog-icon">{item.icon}</span>
                <span className="format-badge active">{item.badge}</span>
              </div>
              <h3>{item.title}</h3>
              <p>{item.subtitle}</p>
              <div className="format-catalog-card-foot">
                <button
                  type="button"
                  className="outline-button btn-small"
                  onClick={() => setSelectedFormat(item)}
                >
                  Descripción
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {selectedFormat && (
        <FormatDescriptionModal
          format={selectedFormat}
          onClose={() => setSelectedFormat(null)}
        />
      )}
    </>
  )
}

function FormatDescriptionModal({
  format,
  onClose,
}: {
  format: FormatCatalogItem
  onClose: () => void
}) {
  const example = activityExamples.find((activity) => activity.type === format.id)
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="format-modal-title">
      <div className="modal-card format-desc-modal">
        <div className="modal-head">
          <div>
            <div className="format-modal-eyebrow-wrap">
              <span className="modal-format-icon">{format.icon}</span>
              <span className={`format-badge ${format.status}`}>{format.badge}</span>
            </div>
            <h2 id="format-modal-title">{format.title}</h2>
            <p className="modal-subtitle">{format.subtitle}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar descripción">
            ×
          </button>
        </div>

        <div className="format-desc-body">
          <section className="format-desc-block">
            <b>🎯 ¿Qué habilidad evalúa?</b>
            <p>{format.evaluates}</p>
          </section>

          <section className="format-desc-block">
            <b>📱 ¿Cómo lo vive el estudiante?</b>
            <p>{format.studentExperience}</p>
            {example && (
              <div className="format-student-demo" role="region" aria-label={`Ejemplo interactivo de ${format.title}`}>
                <div className="format-demo-heading">
                  <b>Así se ve y se responde</b>
                  <span className="simulator-badge">EJEMPLO INTERACTIVO</span>
                </div>
                <p className="format-demo-note">Prueba los controles como estudiante. Este ejemplo usa datos de muestra; no guarda respuestas ni calificaciones.</p>
                <StudentActivityDemo key={example.id} activity={example} resetLabel="↺ Reiniciar ejemplo" />
              </div>
            )}
          </section>

          <section className="format-desc-block">
            <b>📝 ¿Qué requiere el contenido?</b>
            <p>{format.contentRequirements}</p>
          </section>
        </div>

        <div className="modal-actions">
          <button type="button" className="primary-button" onClick={onClose}>
            Entendido
          </button>
        </div>
      </div>
    </div>
  )
}

function Metric({ icon, value, label, trend, tone }: { icon: string; value: number | string; label: string; trend: string; tone: string }) {
  return (
    <div className={`metric-card ${tone}`}>
      <div className="metric-card-top">
        <span className="metric-icon">{icon}</span>
        <strong>{value}</strong>
      </div>
      <b>{label}</b>
      <small>{trend}</small>
    </div>
  )
}
function PageIntro({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode; onHome?: () => void }) {
  return (
    <div className="page-intro">
      <div className="page-intro-copy">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  )
}
function ActivityCard({ activity, onOpen }: { activity: Activity; onOpen?: () => void }) { return <button type="button" className="activity-card" onClick={onOpen}><div className={`activity-type type-${activity.type}`}><span>{types[activity.type].icon}</span><small>{types[activity.type].label}</small></div><h3>{activity.title}</h3><p>{activity.topic}</p><div className="card-footer"><span className={`status-dot ${activity.status}`} />{activity.status === 'published' ? 'Publicada' : activity.status === 'pending' ? 'Por revisar' : 'Borrador'}<span className="card-arrow">↗</span></div></button> }

function ActivityPreview({
  activity,
  onClose,
  onPreviewStudent,
  onDelete,
}: {
  activity: Activity
  onClose: () => void
  onPreviewStudent?: () => void
  onDelete?: () => void
}) {
  const reusable = activity.status === 'published'
  return (
    <div className="modal-backdrop">
      <div className="modal-card">
        <div className="modal-head">
          <div>
            <p className="eyebrow">FICHA TÉCNICA DE ACTIVIDAD</p>
            <h2>{activity.title}</h2>
            <p className="modal-subtitle">
              {types[activity.type]?.label} · {activity.topic}
            </p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar modal">
            ×
          </button>
        </div>

        <div className="admin-notice">
          <span>{reusable ? '✓' : '!'}</span>
          <div>
            <b>{reusable ? 'Lista para evaluar y reutilizar' : 'Pendiente de publicación'}</b>
            <p>
              {reusable
                ? 'Esta actividad puede seleccionarse directamente al crear o configurar una sala.'
                : 'Aprueba esta actividad desde Propuestas para incluirla en una sala.'}
            </p>
          </div>
        </div>

        <div style={{ margin: '14px 0' }}>
          <p><strong>Consigna:</strong> {activity.prompt}</p>
          {activity.feedback && (
            <p style={{ marginTop: '8px' }}>
              <strong>💡 Pista orientadora para el alumno:</strong> {activity.feedback}
            </p>
          )}
        </div>

        {activity.options?.length ? (
          <div className="activity-check-list">
            {activity.options.map((option, index) => (
              <div className="activity-check" key={`${activity.id}-option-${index}`}>
                <span className="list-type">{index + 1}</span>
                <span><b>{option}</b></span>
              </div>
            ))}
          </div>
        ) : null}

        <div className="modal-actions">
          {onPreviewStudent && (
            <button
              type="button"
              className="primary-button"
              style={{ background: '#2563eb', borderColor: '#2563eb' }}
              onClick={onPreviewStudent}
              title="Experimentar la actividad exactamente como la resolverá un alumno"
            >
              👁 Probar como alumno
            </button>
          )}
          {onDelete && (
            <button type="button" className="outline-button danger-button" onClick={onDelete}>
              Eliminar actividad
            </button>
          )}
          <button type="button" className="outline-button" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  )
}

type ImportPayload =
  | ContentImportDocumentV1
  | { version: 2; topic: { title: string; subject: string; objective: string; competency: string; summary: string }; validActivities: Activity[]; activitiesNeedingRepair: ActivityNeedingRepair[] }

function ContentView({
  templates,
  activities,
  onCreateTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
  onCreate,
  onImport,
  onSelect,
  onCreateRoom,
  onNavigateToProposals,
  onHome,
}: {
  templates: EvaluationTemplate[]
  activities: Activity[]
  onCreateTemplate: (template: EvaluationTemplate) => void
  onUpdateTemplate?: (template: EvaluationTemplate) => void
  onDeleteTemplate?: (template: EvaluationTemplate) => void
  onCreate: (activity: Activity) => void
  onImport: (payload: ImportPayload) => void
  onSelect: (activity: Activity) => void
  onCreateRoom?: (activityIds: string[]) => void
  onNavigateToProposals?: () => void
  onHome: () => void
}) {
  const [showTemplateForm, setShowTemplateForm] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<EvaluationTemplate | null>(null)
  const [activityForTemplate, setActivityForTemplate] = useState<EvaluationTemplate | null>(null)
  const [showJsonImport, setShowJsonImport] = useState(false)
  const hasSavedDraft = Boolean(readStorage<Partial<EvaluationTemplate> | null>('edueval-template-draft', null)?.title || readStorage<Partial<EvaluationTemplate> | null>('edueval-template-draft', null)?.subject)
  const [savedDraftActive, setSavedDraftActive] = useState(() => hasSavedDraft)

  const discardDraft = () => {
    if (window.confirm('¿Descartar el borrador de plantilla guardado automáticamente?')) {
      localStorage.removeItem('edueval-template-draft')
      setSavedDraftActive(false)
    }
  }

  return <>
    <PageIntro eyebrow="BIBLIOTECA DE CONTENIDO" title="Crea experiencias que importan" description="Estructura tus contenidos o impórtalos; EvaluEdu generará las actividades compatibles para evaluar ese contenido." action={<div className="content-actions"><button className="outline-button" onClick={() => setShowJsonImport(true)}>⇧ Importar documento</button><button className="primary-button" onClick={() => setShowTemplateForm(true)}>＋ Nueva plantilla</button></div>} />
    <section className="template-section">
      <div className="section-heading">
        <div>
          <p className="eyebrow">MODELO PEDAGÓGICO</p>
          <h2>Plantillas de contenido</h2>
        </div>
        <span className="muted">La fuente de tus actividades</span>
      </div>
      {savedDraftActive && (
        <div className="admin-notice">
          <span>✎</span>
          <div>
            <b>Tienes un borrador pendiente.</b>
            <p>Continúa la plantilla guardada automáticamente para terminarla y aceptarla.</p>
          </div>
          <div className="draft-notice-actions">
            <button className="outline-button" onClick={() => setShowTemplateForm(true)}>Continuar borrador</button>
            <button className="text-button danger-text-button" onClick={discardDraft} title="Eliminar el borrador guardado">Descartar borrador</button>
          </div>
        </div>
      )}
      {templates.length ? (
        <div className="template-list">
          {templates.map((template) => (
            <TemplateCard
              key={template.id}
              template={template}
              activities={activities}
              onCreateRoom={onCreateRoom}
              onNavigateToProposals={onNavigateToProposals}
              onEditTemplate={() => setEditingTemplate(template)}
              onDeleteTemplate={() => onDeleteTemplate?.(template)}
              onAddActivity={() => setActivityForTemplate(template)}
            />
          ))}
        </div>
      ) : (
        <div className="template-empty">
          <span>◎</span>
          <div>
            <b>Aún no tienes una plantilla estructurada</b>
            <p>Define objetivos, conceptos, situaciones y procesos para que EvaluEdu pueda habilitar los formatos adecuados.</p>
          </div>
          <button className="outline-button" onClick={() => setShowTemplateForm(true)}>Crear la primera</button>
        </div>
      )}
    </section>
    {showTemplateForm && <TemplateBuilder onCancel={() => setShowTemplateForm(false)} onSave={(template) => { onCreateTemplate(template); setShowTemplateForm(false) }} />}
    {editingTemplate && <TemplateBuilder initialTemplate={editingTemplate} onCancel={() => setEditingTemplate(null)} onSave={(template) => { onUpdateTemplate?.(template); setEditingTemplate(null) }} />}
    {showJsonImport && <JsonImportModal onCancel={() => setShowJsonImport(false)} onImport={(payload) => { onImport(payload); setShowJsonImport(false) }} />}
    {activityForTemplate && <ActivityForm initialType="singleChoice" template={activityForTemplate} onCancel={() => setActivityForTemplate(null)} onSave={(activity) => { onCreate(activity); setActivityForTemplate(null) }} />}
  </>
}

type PendingDocumentGuardAction =
  | { kind: 'remove_file'; index: number; fileName: string }
  | { kind: 'clear_all' }
  | { kind: 'change_documents' }
  | { kind: 'close_modal' }

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function getFileExtensionLabel(name: string): string {
  const idx = name.lastIndexOf('.')
  if (idx === -1) return 'DOC'
  return name.slice(idx + 1).toUpperCase().slice(0, 5)
}

function JsonImportModal({ onCancel, onImport }: { onCancel: () => void; onImport: (documentOrPayload: ImportPayload) => void }) {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const [isReady, setIsReady] = useState(false)
  const [isLoadingDrive, setIsLoadingDrive] = useState(false)
  const [isDrivePickerOpen, setIsDrivePickerOpen] = useState(false)
  const [driveStatus, setDriveStatus] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)
  const [processingLabel, setProcessingLabel] = useState('Analizando documentos...')
  const [progressPercent, setProgressPercent] = useState(0)
  const [progressPhase, setProgressPhase] = useState<'local' | 'analyze' | 'validate'>('local')
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [docError, setDocError] = useState('')
  const [pendingGuard, setPendingGuard] = useState<PendingDocumentGuardAction | null>(null)
  const docInputRef = useRef<HTMLInputElement | null>(null)

  const [result, setResult] = useState<ReturnType<typeof parseContentImport> | null>(null)
  const validResult = result?.ok ? result : null
  const compatibleEntries = validResult ? Object.entries(validResult.compatibility).filter(([, item]) => item.available) : []
  const titleText = validResult ? (validResult.version === 2 ? validResult.topic.title : validResult.document.content.title) : ''

  const openFilePicker = () => {
    if (isProcessing || isLoadingDrive) return
    setDocError('')
    if (docInputRef.current) {
      docInputRef.current.value = ''
      docInputRef.current.click()
    }
  }

  const openGoogleDrivePicker = async () => {
    if (isProcessing || isLoadingDrive || validResult) return
    setIsLoadingDrive(true)
    setDriveStatus('Conectando con Google Drive...')
    setDocError('')
    try {
      const filesFromDrive = await pickFilesFromGoogleDrive({
        onStatus: (status) => setDriveStatus(status),
        onPickerVisibilityChange: (visible) => setIsDrivePickerOpen(visible),
      })
      if (filesFromDrive.length > 0) {
        handleIncomingFiles(filesFromDrive)
      }
    } catch (err) {
      const msg = err instanceof Error && err.message
        ? err.message
        : 'No se pudo conectar con Google Drive en este momento.'
      setDocError(msg)
    } finally {
      setIsDrivePickerOpen(false)
      setIsLoadingDrive(false)
      setDriveStatus('')
    }
  }

  const applyAddDocuments = (incoming: File[], resetProcessed: boolean) => {
    if (!incoming.length) return
    const errors: string[] = []
    const accepted: File[] = []

    for (const file of incoming) {
      if (!isSupportedDocumentFilename(file.name)) {
        errors.push(`"${file.name}" tiene un formato no admitido. Usa PDF, PowerPoint, Word, Excel o texto.`)
        continue
      }
      if (file.size > MAX_BROWSER_DOCUMENT_BYTES) {
        errors.push(`"${file.name}" supera el límite de 150 MB por archivo.`)
        continue
      }
      accepted.push(file)
    }

    if (accepted.length) {
      setSelectedFiles((prev) => {
        const next = [...prev]
        for (const file of accepted) {
          const exists = next.some((item) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)
          if (!exists) next.push(file)
        }
        return next
      })
      setIsReady(false)
      if (resetProcessed) {
        setResult(null)
      }
    }

    setDocError(errors.join(' '))
  }

  const handleIncomingFiles = (incomingList: FileList | File[]) => {
    const incoming = Array.from(incomingList)
    if (!incoming.length || validResult) return
    setDocError('')
    applyAddDocuments(incoming, true)
  }

  const requestRemoveDocument = (indexToRemove: number, name: string) => {
    if (isProcessing) return
    if (validResult) {
      setPendingGuard({ kind: 'remove_file', index: indexToRemove, fileName: name })
      return
    }
    setSelectedFiles((prev) => prev.filter((_, idx) => idx !== indexToRemove))
    setIsReady(false)
    setResult(null)
    setDocError('')
  }

  const requestClearAll = () => {
    if (isProcessing) return
    if (validResult) {
      setPendingGuard({ kind: 'clear_all' })
      return
    }
    setSelectedFiles([])
    setIsReady(false)
    setResult(null)
    setDocError('')
  }

  const requestChangeDocuments = () => {
    if (isProcessing || !validResult) return
    setPendingGuard({ kind: 'change_documents' })
  }

  const requestToggleReady = (checked: boolean) => {
    if (isProcessing || validResult) return
    setIsReady(checked)
    if (!checked) {
      setResult(null)
    }
  }

  const requestCloseModal = () => {
    if (isProcessing) return
    if (validResult) {
      setPendingGuard({ kind: 'close_modal' })
      return
    }
    onCancel()
  }

  const confirmGuardAction = () => {
    if (!pendingGuard) return
    const action = pendingGuard
    setPendingGuard(null)

    if (action.kind === 'close_modal') {
      onCancel()
      return
    }
    if (action.kind === 'clear_all') {
      setSelectedFiles([])
      setIsReady(false)
      setResult(null)
      setDocError('')
      return
    }
    if (action.kind === 'change_documents') {
      setIsReady(false)
      setResult(null)
      setDocError('')
      return
    }
    if (action.kind === 'remove_file') {
      setSelectedFiles((prev) => prev.filter((_, idx) => idx !== action.index))
      setIsReady(false)
      setResult(null)
      setDocError('')
    }
  }

  const getGuardMessage = (action: PendingDocumentGuardAction): string => {
    if (action.kind === 'remove_file') {
      return `Ya procesaste tus documentos y las actividades propuestas están listas. Si eliminas "${action.fileName}", se cancelará este análisis y tendrás que procesar los documentos nuevamente.`
    }
    if (action.kind === 'clear_all') {
      return 'Ya procesaste tus documentos y las actividades propuestas están listas. Si quitas todos los archivos, se perderá el análisis actual y tendrás que volver a importar.'
    }
    if (action.kind === 'change_documents') {
      return 'Ya procesaste tus documentos y las actividades propuestas están listas. Si vuelves a modificar los documentos, se descartará este análisis y tendrás que procesar nuevamente.'
    }
    return 'Ya procesaste tus documentos y las actividades propuestas están listas. Si cierras esta ventana sin aceptar, perderás el análisis actual.'
  }

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    setIsDragging(false)
    if (isProcessing) return
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      handleIncomingFiles(event.dataTransfer.files)
    }
  }

  useEffect(() => {
    if (!isProcessing) return
    const timer = window.setInterval(() => {
      setElapsedSeconds((sec) => {
        const nextSec = sec + 1
        if (progressPhase === 'analyze') {
          setProgressPercent((prev) => {
            if (prev >= 88) return prev
            const step = prev < 60 ? 3.2 : prev < 78 ? 1.5 : 0.6
            return Math.min(88, Number((prev + step).toFixed(1)))
          })
          if (nextSec < 8) {
            setProcessingLabel('Extrayendo conceptos, definiciones y casos clave...')
          } else if (nextSec < 20) {
            setProcessingLabel('Generando actividades en los 13 formatos evaluativos...')
          } else if (nextSec < 35) {
            setProcessingLabel('Verificando respuestas, pistas y estructura pedagógica...')
          } else {
            setProcessingLabel('Finalizando análisis en el servidor pedagógico...')
          }
        }
        return nextSec
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [isProcessing, progressPhase])

  const processDocuments = async () => {
    if (!selectedFiles.length || !isReady || isProcessing) return
    setIsProcessing(true)
    setProgressPhase('local')
    setProgressPercent(12)
    setElapsedSeconds(0)
    setProcessingLabel('Leyendo documentos en tu dispositivo...')
    setDocError('')
    setPendingGuard(null)
    setResult(null)

    try {
      // 1. Conversión 100% en el navegador (PC, tablet y celular): el archivo pesado nunca sale del dispositivo
      let localTicks = 0
      const converted = await convertDocumentsInBrowser(selectedFiles, (msg) => {
        localTicks += 1
        setProcessingLabel(msg)
        setProgressPercent((prev) => Math.max(prev, Math.min(34, 12 + localTicks * 6)))
      })
      const filenames = selectedFiles.map((file) => file.name)

      let rawJson = ''

      // 2. Si Supabase está configurado con la Edge Function `teacher-document-analyze`,
      // enviamos únicamente el texto limpio extraído (~10-15 KB) para generar el banco completo con IA
      if (isSupabaseConfigured && supabase) {
        setProgressPhase('analyze')
        setProgressPercent((prev) => Math.max(prev, 38))
        setProcessingLabel('Extrayendo conceptos, definiciones y casos clave...')
        try {
          const { data, error } = await supabase.functions.invoke('teacher-document-analyze', {
            body: {
              markdown: converted.combinedMarkdown,
              filenames,
              prompt: OFFICIAL_IMPORT_PROMPT,
            },
          })
          const fnPayload = data as { ok?: boolean; rawJson?: string } | null
          if (!error && fnPayload?.ok && typeof fnPayload.rawJson === 'string' && fnPayload.rawJson.trim()) {
            rawJson = fnPayload.rawJson
          }
        } catch {
          // Respaldo transparente si la Edge Function aún no está desplegada o sin clave IA
        }
      }

      // 3. Validar respuesta IA y aplicar respaldo estructurado transparente si el esquema no cumple
      setProgressPhase('validate')
      setProgressPercent(93)
      setProcessingLabel('Validando actividades y formatos compatibles...')
      let parsed = rawJson ? parseContentImport(rawJson) : null
      if (!parsed || !parsed.ok) {
        const localDoc = buildLocalEvalueduV1FromMarkdown(converted.combinedMarkdown, filenames)
        parsed = parseContentImport(JSON.stringify(localDoc))
      }

      setProgressPercent(100)
      setResult(parsed)
    } catch (err) {
      const message = err instanceof Error && err.message
        ? err.message
        : 'No se pudieron procesar los documentos seleccionados. Verifica que el archivo no esté dañado ni protegido con contraseña.'
      setDocError(message)
    } finally {
      setIsProcessing(false)
      setProgressPercent(0)
      setElapsedSeconds(0)
      setProgressPhase('local')
      setProcessingLabel('Analizando documentos...')
    }
  }

  const confirmAndProceed = () => {
    if (!validResult) return
    if (validResult.version === 2) {
      onImport({
        version: 2,
        topic: validResult.topic,
        validActivities: validResult.validActivities,
        activitiesNeedingRepair: validResult.activitiesNeedingRepair,
      })
    } else {
      onImport(validResult.document)
    }
  }

  return (
    <div className={`modal-backdrop${isDrivePickerOpen ? ' drive-picker-open' : ''}`}>
      <div className="modal-card json-import-modal doc-import-modal">
        <div className="modal-head">
          <div>
            <p className="eyebrow">IMPORTACIÓN DE MATERIAL</p>
            <h2>Importar documentos</h2>
            <p className="modal-subtitle">
              Adjunta tus materiales de clase, verifica tu selección y marca «Listo» para que EvaluEdu proponga actividades listas para tu revisión.
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={requestCloseModal}
            disabled={isProcessing}
            aria-label="Cerrar ventana"
          >
            ×
          </button>
        </div>

        <div className="doc-import-body">
          <input
            ref={docInputRef}
            type="file"
            multiple
            accept={DOCUMENT_ACCEPT_ATTR}
            className="sr-only"
            onChange={(event) => {
              const picked = event.target.files ? Array.from(event.target.files) : []
              event.target.value = ''
              if (picked.length > 0) handleIncomingFiles(picked)
            }}
          />

          {!validResult && (
            <div
              className={`doc-dropzone ${isDragging ? 'dragging' : ''}`}
              onDragOver={(event) => { event.preventDefault(); setIsDragging(true) }}
              onDragLeave={(event) => { event.preventDefault(); setIsDragging(false) }}
              onDrop={handleDrop}
            >
              <div className="doc-dropzone-icon" aria-hidden="true">📂</div>
              <strong className="doc-dropzone-desktop-title">Arrastra y suelta tus documentos aquí</strong>
              <strong className="doc-dropzone-mobile-title">Selecciona tus documentos desde tu celular o Drive</strong>
              <p>Admite PDF, PowerPoint, Word, Excel, Google Docs, Google Slides o archivos de texto.</p>
              <div className="doc-dropzone-actions">
                <button
                  type="button"
                  className="outline-button"
                  onClick={openFilePicker}
                  disabled={isProcessing || isLoadingDrive}
                >
                  📁 Adjuntar desde mi dispositivo
                </button>
                <button
                  type="button"
                  className="outline-button"
                  onClick={() => void openGoogleDrivePicker()}
                  disabled={isProcessing || isLoadingDrive}
                >
                  {isLoadingDrive ? `☁️ ${driveStatus || 'Conectando con Drive...'}` : '☁️ Adjuntar desde Google Drive'}
                </button>
              </div>
            </div>
          )}

          {selectedFiles.length > 0 && (
            <section className="doc-queue-section" aria-label="Documentos seleccionados">
              <div className="doc-queue-header">
                <strong>
                  {validResult
                    ? `Documentos analizados (${selectedFiles.length})`
                    : `Documentos adjuntados (${selectedFiles.length})`}
                </strong>
                <div className="doc-queue-header-actions">
                  {!validResult ? (
                    <>
                      <button
                        type="button"
                        className="text-button"
                        onClick={openFilePicker}
                        disabled={isProcessing}
                      >
                        ＋ Agregar otro
                      </button>
                      <button
                        type="button"
                        className="text-button danger-text-button"
                        onClick={requestClearAll}
                        disabled={isProcessing}
                      >
                        Quitar todos
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="text-button"
                      onClick={requestChangeDocuments}
                      disabled={isProcessing}
                    >
                      Cambiar documentos
                    </button>
                  )}
                </div>
              </div>

              <ul className="doc-queue-list">
                {selectedFiles.map((file, idx) => (
                  <li key={`${file.name}-${file.size}-${file.lastModified}`} className="doc-queue-item">
                    <span className="doc-ext-badge">{getFileExtensionLabel(file.name)}</span>
                    <div className="doc-queue-info">
                      <b title={file.name}>{file.name}</b>
                      <small>{formatFileSize(file.size)}</small>
                    </div>
                    {validResult && <span className="doc-analyzed-pill">✓ Analizado</span>}
                    <button
                      type="button"
                      className="doc-remove-btn"
                      onClick={() => requestRemoveDocument(idx, file.name)}
                      disabled={isProcessing}
                      title={`Eliminar ${file.name}`}
                      aria-label={`Eliminar ${file.name}`}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>

              {!validResult && (
                <label className={`doc-ready-check ${isReady ? 'checked' : ''}`}>
                  <input
                    type="checkbox"
                    checked={isReady}
                    disabled={isProcessing}
                    onChange={(event) => requestToggleReady(event.target.checked)}
                  />
                  <div>
                    <b>Listo para importar</b>
                    <small>
                      {selectedFiles.length === 1
                        ? 'Confirmo que este documento es correcto y habilito el botón de importación.'
                        : `Confirmo que estos ${selectedFiles.length} documentos son correctos y habilito el botón de importación.`}
                    </small>
                  </div>
                </label>
              )}

              {isProcessing && (
                <div className="doc-progress-card" role="status" aria-live="polite">
                  <div className="doc-progress-head">
                    <b>{processingLabel}</b>
                    <span>
                      {Math.round(progressPercent)}% · {elapsedSeconds} s
                    </span>
                  </div>
                  <div
                    className="doc-progress-track"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progressPercent)}
                    aria-label="Progreso de análisis e importación"
                  >
                    <span className="doc-progress-fill" style={{ width: `${progressPercent}%` }} />
                  </div>
                  <div className="doc-progress-steps">
                    <span className={progressPhase === 'local' ? 'active' : 'done'}>1. Lectura local</span>
                    <span
                      className={
                        progressPhase === 'analyze'
                          ? 'active'
                          : progressPhase === 'validate'
                            ? 'done'
                            : ''
                      }
                    >
                      2. Análisis pedagógico
                    </span>
                    <span className={progressPhase === 'validate' ? 'active' : ''}>3. Validación</span>
                  </div>
                </div>
              )}
            </section>
          )}

          {pendingGuard && (
            <div className="doc-confirm-guard" role="alertdialog" aria-labelledby="doc-guard-title">
              <div className="doc-confirm-guard-head">
                <span aria-hidden="true">⚠️</span>
                <b id="doc-guard-title">Confirmación de seguridad</b>
              </div>
              <p>{getGuardMessage(pendingGuard)}</p>
              <div className="doc-confirm-guard-actions">
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => setPendingGuard(null)}
                >
                  Mantener análisis actual
                </button>
                <button
                  type="button"
                  className="outline-button doc-guard-danger-btn"
                  onClick={confirmGuardAction}
                >
                  Sí, descartar y continuar
                </button>
              </div>
            </div>
          )}

          {docError && (
            <div className="form-error import-errors doc-error-dismissible">
              <div className="doc-error-content">
                <b>No se pudo completar la acción</b>
                <p>{docError}</p>
              </div>
              <button
                type="button"
                className="doc-error-close"
                onClick={() => setDocError('')}
                aria-label="Cerrar aviso"
              >
                ✕
              </button>
            </div>
          )}
        </div>

        {result && !result.ok && (
          <div className="form-error import-errors">
            <b>No se puede importar todavía.</b>
            <ul>
              {result.issues.map((issue, index) => (
                <li key={`${issue.path}-${index}`}>
                  <code>{issue.path}</code> · {issue.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {validResult && (
          <section className="import-validation">
            <div className="admin-notice success">
              <span>✓</span>
              <div>
                <b>Documentos analizados con éxito</b>
                <p>
                  {titleText} · {compatibleEntries.length} formato{compatibleEntries.length === 1 ? '' : 's'} compatible
                  {compatibleEntries.length === 1 ? '' : 's'} listo{compatibleEntries.length === 1 ? '' : 's'} para revisión.
                </p>
              </div>
            </div>
            <div className="compatibility-grid">
              {Object.entries(validResult.compatibility).map(([key, item]) => (
                <div className={`compatibility-item ${item.available ? '' : 'unavailable'}`} key={key}>
                  <span>{item.available ? '✓' : '×'}</span>
                  <b>{types[key as ActivityType].label}</b>
                  <small>{item.available ? 'Se propondrá para revisión' : item.reason}</small>
                </div>
              ))}
            </div>
            {!compatibleEntries.length && (
              <div className="form-error">
                El material se analizó, pero falta contenido suficiente para proponer actividades. Agrega otro documento con conceptos, pasos o casos y vuelve a intentarlo.
              </div>
            )}
          </section>
        )}

        <div className="modal-actions import-bottom-actions">
          <button type="button" className="outline-button" onClick={requestCloseModal} disabled={isProcessing}>
            Cancelar
          </button>
          {!validResult ? (
            <button
              type="button"
              className="primary-button"
              disabled={selectedFiles.length === 0 || !isReady || isProcessing}
              onClick={() => void processDocuments()}
            >
              {isProcessing
                ? processingLabel
                : `Importar documento${selectedFiles.length > 1 ? 's' : ''} →`}
            </button>
          ) : (
            <button
              type="button"
              className="primary-button"
              disabled={!compatibleEntries.length}
              onClick={confirmAndProceed}
            >
              Aceptar e ir a propuestas →
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function compatibility(template: EvaluationTemplate): Record<ActivityType, { available: boolean; reason: string }> {
  return detectContentCompatibility(template)
}

function buildActivitiesFromTemplate(template: EvaluationTemplate): Activity[] {
  const matches = compatibility(template)
  const concepts = template.concepts.filter((item) => item.name.trim() && item.definition.trim())
  const situations = template.situations.filter((item) => item.title.trim() && item.context.trim() && item.decision.trim() && item.consequence.trim())
  const steps = template.processSteps.map((s) => s.trim()).filter(Boolean)
  const categories = template.categories.map((c) => c.trim()).filter(Boolean)
  const firstSituation = situations[0]
  const activities: Activity[] = []

  // 1. FALSO / VERDADERO
  if (matches.trueFalse.available && concepts.length > 0) {
    const c = concepts[0]
    const statement = `${c.name}: ${c.definition}`
    const hint = `Revisa los principios y definiciones clave abordados en ${template.title}.`
    const explanation = `El contenido formativo establece que ${c.name} se define como: ${c.definition}`
    activities.push({
      id: `act-${Date.now()}-tf1`,
      templateId: template.id,
      title: `${template.title} · Comprueba`,
      type: 'trueFalse',
      topic: template.subject,
      difficulty: template.difficulty,
      prompt: statement,
      options: ['Verdadero', 'Falso'],
      answer: 'Verdadero',
      feedback: hint,
      details: {
        trueFalse: {
          statement,
          correct: true,
          hint,
          explanation,
        },
      },
      status: 'published',
    })

    // Si hay un segundo concepto, generamos una segunda variante de contraste con clave Falso
    if (concepts.length >= 2) {
      const c1 = concepts[0]
      const c2 = concepts[1]
      const falseStatement = `${c1.name} se caracteriza principalmente por ${c2.definition}`
      const falseHint = `Compara las características distintivas entre ${c1.name} y los demás conceptos del tema.`
      const falseExplanation = `La afirmación es falsa porque esa definición corresponde a ${c2.name}, no a ${c1.name}.`
      activities.push({
        id: `act-${Date.now()}-tf2`,
        templateId: template.id,
        title: `${template.title} · Discrimina`,
        type: 'trueFalse',
        topic: template.subject,
        difficulty: template.difficulty,
        prompt: falseStatement,
        options: ['Verdadero', 'Falso'],
        answer: 'Falso',
        feedback: falseHint,
        details: {
          trueFalse: {
            statement: falseStatement,
            correct: false,
            hint: falseHint,
            explanation: falseExplanation,
          },
        },
        status: 'published',
      })
    }
  }

  // 2. SELECCIÓN ÚNICA
  if (matches.singleChoice.available && concepts.length > 0) {
    const target = concepts[0]
    const prompt = `¿Cuál de las siguientes opciones define con mayor precisión a "${target.name}"?`
    const hint = `Relaciona el término con su propósito central explicado en el contenido.`
    const explanation = `La opción correcta corresponde a la definición estructurada de ${target.name}.`

    const options: ChoiceOption[] = [
      { id: makeEditorId('choice-'), label: target.definition, correct: true },
    ]
    if (concepts.length > 1) {
      for (let i = 1; i < Math.min(concepts.length, 4); i++) {
        options.push({ id: makeEditorId('choice-'), label: concepts[i].definition, correct: false })
      }
    }
    if (options.length < 3) {
      options.push({ id: makeEditorId('choice-'), label: 'Se enfoca exclusivamente en la gestión sin considerar los factores del entorno.', correct: false })
    }
    if (options.length < 3) {
      options.push({ id: makeEditorId('choice-'), label: 'Sustituye la evaluación sistemática por intervenciones no verificables.', correct: false })
    }
    const shuffledOptions = shuffleItems(options)

    activities.push({
      id: `act-${Date.now()}-sc`,
      templateId: template.id,
      title: `${template.title} · Elige`,
      type: 'singleChoice',
      topic: template.subject,
      difficulty: template.difficulty,
      prompt,
      options: shuffledOptions.map((o) => o.label),
      answer: target.definition,
      feedback: hint,
      details: {
        singleChoice: {
          options: shuffledOptions,
          hint,
          explanation,
        },
      },
      status: 'published',
    })
  }

  // 3. ASOCIACIÓN (MATCHING)
  if (matches.matching.available && concepts.length >= 2) {
    const prompt = 'Relaciona cada concepto con su definición correspondiente.'
    const hint = 'Distingue cada concepto de su función o definición específica en el tema.'
    const cleanPairs: MatchingPair[] = concepts.slice(0, 5).map((c) => ({
      id: makeEditorId('pair-'),
      left: c.name,
      right: c.definition,
    }))
    const options = cleanPairs.map((p) => `${p.left} → ${p.right}`)

    activities.push({
      id: `act-${Date.now()}-mat`,
      templateId: template.id,
      title: `${template.title} · Relaciona`,
      type: 'matching',
      topic: template.subject,
      difficulty: template.difficulty,
      prompt,
      options,
      answer: options,
      feedback: hint,
      details: {
        matching: {
          pairs: cleanPairs,
          hint,
          explanation: 'Correspondencias directas basadas en las definiciones de la plantilla.',
        },
      },
      status: 'published',
    })
  }

  // 4. CLASIFICACIÓN (SORTING)
  if (matches.sorting.available && categories.length >= 2 && concepts.length >= 2) {
    const prompt = 'Clasifica los siguientes elementos en la categoría que les corresponde.'
    const hint = 'Analiza a qué categoría o grupo conceptual pertenece cada elemento.'
    const cleanCategories = categories.slice(0, 4)
    const cleanItems: SortingItem[] = concepts.slice(0, 8).map((c, idx) => ({
      id: makeEditorId('sort-'),
      label: c.name,
      category: cleanCategories[idx % cleanCategories.length],
    }))

    activities.push({
      id: `act-${Date.now()}-sort`,
      templateId: template.id,
      title: `${template.title} · Clasifica`,
      type: 'sorting',
      topic: template.subject,
      difficulty: template.difficulty,
      prompt,
      options: cleanItems.map((item) => item.label),
      answer: cleanItems.map((item) => item.category),
      feedback: hint,
      details: {
        sorting: {
          categories: cleanCategories,
          items: cleanItems,
          hint,
          explanation: 'Clasificación basada en las categorías y conceptos del tema.',
        },
      },
      status: 'published',
    })
  }

  // 5. ORDENAMIENTO (ORDERING)
  if (matches.ordering.available && steps.length >= 2) {
    const prompt = 'Ordena los pasos del proceso según la secuencia pedagógica del contenido.'
    const hint = 'Recuerda cuál es el paso inicial y cómo progresa ordenadamente la secuencia.'
    const cleanSteps = steps.slice(0, 6)

    activities.push({
      id: `act-${Date.now()}-ord`,
      templateId: template.id,
      title: `${template.title} · Ordena`,
      type: 'ordering',
      topic: template.subject,
      difficulty: template.difficulty,
      prompt,
      options: cleanSteps,
      answer: cleanSteps,
      feedback: hint,
      details: {
        ordering: {
          steps: cleanSteps,
          hint,
          explanation: 'Secuencia basada en el orden de las etapas de la plantilla.',
        },
      },
      status: 'published',
    })
  }

  // 6. ESCENARIO DE DECISIONES
  if (matches.scenario.available && firstSituation) {
    const prompt = firstSituation.context
    const hint = 'Evalúa las consecuencias directas de cada decisión antes de confirmar tu respuesta.'
    const explanation = firstSituation.consequence || 'La decisión recomendada previene el riesgo y asegura la sostenibilidad del proceso.'
    const stages: ScenarioStage[] = [
      {
        id: makeEditorId('stage-'),
        title: firstSituation.title || 'Decisión principal',
        prompt: firstSituation.decision || '¿Qué acción debe tomarse primero?',
        options: [
          {
            id: makeEditorId('opt-'),
            text: firstSituation.decision,
            consequence: firstSituation.consequence || 'Se implementa la solución esperada reduciendo el impacto negativo.',
            feedback: 'Decisión fundamentada en la evidencia del contenido.',
            recommended: true,
          },
          {
            id: makeEditorId('opt-'),
            text: 'Postergar la decisión hasta obtener consenso unánime',
            consequence: 'El problema puede escalar y generar consecuencias de mayor gravedad en la comunidad.',
            feedback: 'En situaciones críticas la dilación injustificada incrementa el riesgo.',
            recommended: false,
          },
          {
            id: makeEditorId('opt-'),
            text: 'Delegar la responsabilidad sin supervisión ni protocolo',
            consequence: 'Se pierde trazabilidad y no se garantiza el cumplimiento de los estándares.',
            feedback: 'La toma de decisiones requiere seguimiento estructurado.',
            recommended: false,
          },
        ],
      },
    ]

    activities.push({
      id: `act-${Date.now()}-scen`,
      templateId: template.id,
      title: `${template.title} · Decisión`,
      type: 'scenario',
      topic: template.subject,
      difficulty: template.difficulty,
      prompt,
      options: stages[0].options.map((opt) => opt.text),
      answer: firstSituation.decision,
      feedback: hint,
      details: {
        scenario: {
          situation: firstSituation.context,
          stages,
          hint,
          explanation,
        },
      },
      status: 'published',
    })
  }

  // 12. DIAGRAMA DE VENN (VENN DIAGRAM) v2.0
  if (matches.vennDiagram?.available && (categories.length >= 2 || concepts.length >= 2)) {
    const setA = categories[0] || concepts[0]?.name || 'Concepto A'
    const setB = categories[1] || concepts[1]?.name || 'Concepto B'
    const prompt = `Analiza las siguientes afirmaciones o características y ubícalas en "${setA}", en "${setB}" o en su intersección ("Ambos"):`
    const hint = 'Distingue las características exclusivas de cada concepto de las propiedades compartidas por ambos.'
    const explanation = `Contraste y puntos de convergencia entre ${setA} y ${setB}.`
    const items: VennItem[] = [
      { id: makeEditorId('vitem-'), label: `Característica exclusiva de ${setA}`, zone: 'left' },
      { id: makeEditorId('vitem-'), label: `Propiedad compartida por ${setA} y ${setB}`, zone: 'both' },
      { id: makeEditorId('vitem-'), label: `Característica exclusiva de ${setB}`, zone: 'right' },
    ]
    activities.push({
      id: `act-${Date.now()}-venn`,
      templateId: template.id,
      title: `${template.title} · Diagrama de Venn`,
      type: 'vennDiagram',
      topic: template.subject,
      difficulty: template.difficulty,
      prompt,
      options: items.map((it) => it.label),
      answer: items.map((it) => `${it.label} → ${it.zone}`),
      feedback: hint,
      details: {
        vennDiagram: {
          context: `Comparación y contraste conceptual entre ${setA} y ${setB}.`,
          setA,
          setB,
          intersectionLabel: 'Ambos / Compartido',
          items,
          hint,
          explanation,
        },
      },
      status: 'published',
    })
  }

  // 13. RESPUESTA CORTA CONCEPTUAL (SHORT ANSWER) v2.0
  if (matches.shortAnswer?.available && concepts.length >= 1) {
    const target = concepts[0]
    const prompt = `¿A qué concepto o estructura corresponde la siguiente definición: "${target.definition}"?`
    const hint = `Revisa los conceptos nucleares abordados en ${template.title}.`
    const explanation = `La definición corresponde exactamente a ${target.name}.`
    const acceptedAnswers = [target.name, target.name.toLowerCase()]
    activities.push({
      id: `act-${Date.now()}-sa`,
      templateId: template.id,
      title: `${template.title} · Respuesta Corta`,
      type: 'shortAnswer',
      topic: template.subject,
      difficulty: template.difficulty,
      prompt,
      options: acceptedAnswers,
      answer: acceptedAnswers,
      feedback: hint,
      details: {
        shortAnswer: {
          prompt,
          acceptedAnswers,
          caseSensitive: false,
          ignoreAccents: true,
          placeholder: 'Escribe aquí tu respuesta...',
          hint,
          explanation,
        },
      },
      status: 'published',
    })
  }

  return activities
}

function TemplateCard({
  template,
  activities,
  onCreateRoom,
  onNavigateToProposals,
  onEditTemplate,
  onDeleteTemplate,
  onAddActivity,
}: {
  template: EvaluationTemplate
  activities: Activity[]
  onCreateRoom?: (activityIds: string[]) => void
  onNavigateToProposals?: () => void
  onEditTemplate?: () => void
  onDeleteTemplate?: () => void
  onAddActivity?: () => void
}) {
  const matches = compatibility(template)
  const imported = template.source === 'json'
  const templateActivities = activities.filter((item) => item.templateId === template.id)
  const publishedActivities = templateActivities.filter((item) => item.status === 'published')
  const pendingActivities = templateActivities.filter((item) => item.status === 'pending')

  return (
    <article className="template-card">
      <div className="template-card-head">
        <div>
          <p className="eyebrow">
            {imported
              ? publishedActivities.length > 0
                ? 'CONTENIDO APROBADO · ' + publishedActivities.length + ' ACTIVIDADES LISTAS'
                : 'IMPORTADO · ' + (pendingActivities.length > 0 ? pendingActivities.length + ' PENDIENTES' : 'REVISIÓN PENDIENTE')
              : template.status === 'accepted'
                ? 'CONTENIDO ACEPTADO'
                : 'BORRADOR'}
          </p>
          <h3>{template.title || 'Sin título'}</h3>
          <p>{template.subject || 'Sin asignatura'}</p>
        </div>

        <div className="template-card-top-action">
          {publishedActivities.length > 0 ? (
            <button
              type="button"
              className="primary-button btn-small"
              onClick={() => onCreateRoom?.(publishedActivities.map((a) => a.id))}
              title="Crear una sala con las actividades aprobadas de este tema"
            >
              ＋ Crear sala
            </button>
          ) : pendingActivities.length > 0 ? (
            <button
              type="button"
              className="outline-button btn-small"
              onClick={onNavigateToProposals}
              title="Revisar propuestas pendientes"
            >
              Ver propuestas ({pendingActivities.length})
            </button>
          ) : (
            <span className={`tag ${template.status === 'accepted' ? 'published' : 'draft'}`}>
              {template.status === 'accepted' ? 'Aceptada' : 'Borrador'}
            </span>
          )}
        </div>
      </div>

      <p className="template-description">{template.description || 'Sin descripción todavía.'}</p>
      <div className="template-stats">
        <span>{publishedActivities.length} actividades listas</span>
        {pendingActivities.length > 0 && <span>{pendingActivities.length} por revisar</span>}
        {template.concepts.length > 0 && <span>{template.concepts.length} conceptos</span>}
        {template.situations.length > 0 && <span>{template.situations.length} situaciones</span>}
      </div>

      <div className="compatibility-grid">
        {Object.entries(types).map(([key, value]) => {
          const actType = key as ActivityType
          const publishedOfType = publishedActivities.filter((a) => a.type === actType)
          const pendingOfType = pendingActivities.filter((a) => a.type === actType)
          const legacyAvailable = matches[actType]?.available

          const hasPublished = publishedOfType.length > 0
          const hasPending = pendingOfType.length > 0

          let statusClass = 'unavailable'
          let icon = '×'
          let detail = matches[actType]?.reason || 'Sin contenido'

          if (hasPublished) {
            statusClass = 'available active'
            icon = '✓'
            detail = `${publishedOfType.length} lista${publishedOfType.length === 1 ? '' : 's'} para evaluar`
          } else if (hasPending) {
            statusClass = 'available pending-review'
            icon = '◌'
            detail = `${pendingOfType.length} en propuestas`
          } else if (legacyAvailable) {
            statusClass = 'available'
            icon = '✓'
            detail = 'Compatible con el contenido'
          }

          return (
            <div className={`compatibility-item ${statusClass}`} key={key}>
              <span>{icon}</span>
              <b>{value.label}</b>
              <small>{detail}</small>
            </div>
          )
        })}
      </div>

      <div className="template-card-footer">
        <div className="template-card-meta-info">
          <span className={`status-dot ${template.status === 'accepted' ? 'published' : 'draft'}`} />
          <small>{template.status === 'accepted' ? 'Contenido listo para evaluar' : 'Plantilla en borrador'}</small>
        </div>
        <div className="template-card-actions">
          <button
            type="button"
            className="outline-button btn-small"
            onClick={onAddActivity}
            title="Crear y agregar una actividad manual a este tema"
          >
            ＋ Agregar actividad
          </button>
          <button
            type="button"
            className="outline-button btn-small"
            onClick={onEditTemplate}
            title="Editar y ajustar conceptos o campos de esta plantilla"
          >
            ✎ Editar plantilla
          </button>
          <button
            type="button"
            className="outline-button btn-small danger-text-button"
            onClick={onDeleteTemplate}
            title="Eliminar esta plantilla y sus actividades asociadas"
          >
            🗑 Eliminar
          </button>
        </div>
      </div>
    </article>
  )
}


type TemplateProgress = { percent: number; completed: number; total: number; checks: { label: string; done: boolean }[] }

function getTemplateProgress(title: string, subject: string, objective: string, concepts: ContentConcept[], situations: ContentSituation[], processSteps: string[], categories: string[]): TemplateProgress {
  const checks = [
    { label: 'Título de la plantilla', done: Boolean(title.trim()) },
    { label: 'Asignatura o área', done: Boolean(subject.trim()) },
    { label: 'Objetivo de aprendizaje', done: Boolean(objective.trim()) },
    { label: 'Concepto con definición', done: concepts.some((item) => item.name.trim() && item.definition.trim()) },
    { label: 'Situación con decisión', done: situations.some((item) => item.title.trim() && item.context.trim() && item.decision.trim() && item.consequence.trim()) },
    { label: 'Dos pasos de proceso', done: processSteps.filter(Boolean).length >= 2 },
    { label: 'Dos categorías', done: categories.filter(Boolean).length >= 2 },
  ]
  const completed = checks.filter((item) => item.done).length
  return { percent: Math.round((completed / checks.length) * 100), completed, total: checks.length, checks }
}

function TemplatePreview({ template, onClose, onPrint }: { template: EvaluationTemplate; onClose: () => void; onPrint: () => void }) {
  const matches = compatibility(template)
  return <div className="modal-backdrop"><article className="modal-card template-preview printable-template"><div className="modal-head"><div><p className="eyebrow">VISTA PREVIA DE PLANTILLA</p><h2>{template.title || 'Sin título'}</h2><p className="modal-subtitle">{template.subject || 'Sin asignatura'}</p></div><button type="button" className="icon-button no-print" onClick={onClose}>×</button></div><div className="preview-hero"><p>{template.description || 'Sin descripción breve.'}</p><div><b>Objetivo</b><span>{template.objective || 'Pendiente de completar.'}</span></div><div><b>Competencia</b><span>{template.competency || 'No especificada.'}</span></div></div><div className="preview-grid"><section><p className="eyebrow">CONCEPTOS</p>{template.concepts.filter((item) => item.name.trim() || item.definition.trim()).length ? template.concepts.filter((item) => item.name.trim() || item.definition.trim()).map((item) => <div className="preview-item" key={item.id}><b>{item.name || 'Sin nombre'}</b><span>{item.definition || 'Sin definición'}</span>{item.example && <small>Ejemplo: {item.example}</small>}</div>) : <p className="preview-empty">No hay conceptos cargados.</p>}</section><section><p className="eyebrow">SITUACIONES</p>{template.situations.filter((item) => item.title.trim() || item.context.trim()).length ? template.situations.filter((item) => item.title.trim() || item.context.trim()).map((item) => <div className="preview-item" key={item.id}><b>{item.title || 'Sin título'}</b><span>{item.context || 'Sin contexto'}</span><small>Decisión: {item.decision || 'Pendiente'} · Consecuencia: {item.consequence || 'Pendiente'}</small></div>) : <p className="preview-empty">No hay situaciones cargadas.</p>}</section></div><div className="preview-grid"><section><p className="eyebrow">PROCESO</p>{template.processSteps.length ? <ol className="preview-list">{template.processSteps.map((step, index) => <li key={'preview-step-' + index}>{step}</li>)}</ol> : <p className="preview-empty">No hay pasos cargados.</p>}</section><section><p className="eyebrow">CATEGORÍAS</p>{template.categories.length ? <div className="preview-tags">{template.categories.map((category, index) => <span key={'preview-category-' + index}>{category}</span>)}</div> : <p className="preview-empty">No hay categorías cargados.</p>}</section></div><section className="preview-compatibility"><p className="eyebrow">FORMATOS COMPATIBLES</p><div className="compatibility-grid">{Object.entries(types).map(([key, value]) => <div className={'compatibility-item ' + (matches[key as ActivityType].available ? '' : 'unavailable')} key={key}><span>{matches[key as ActivityType].available ? '✓' : '×'}</span><b>{value.label}</b><small>{matches[key as ActivityType].available ? 'Se generará al aceptar' : matches[key as ActivityType].reason}</small></div>)}</div></section><div className="modal-actions no-print"><button type="button" className="outline-button" onClick={onClose}>Volver a editar</button><button type="button" className="primary-button" onClick={onPrint}>Imprimir / guardar PDF</button></div></article></div>
}

function TemplateBuilder({ initialTemplate, onCancel, onSave }: { initialTemplate?: EvaluationTemplate; onCancel: () => void; onSave: (template: EvaluationTemplate) => void }) {
  const savedDraft = initialTemplate ?? readStorage<Partial<EvaluationTemplate>>('edueval-template-draft', {})
  const [title, setTitle] = useState(savedDraft.title ?? 'Nueva plantilla')
  const [subject, setSubject] = useState(savedDraft.subject ?? '')
  const [description, setDescription] = useState(savedDraft.description ?? '')
  const [objective, setObjective] = useState(savedDraft.objective ?? '')
  const [competency, setCompetency] = useState(savedDraft.competency ?? '')
  const [difficulty, setDifficulty] = useState<EvaluationTemplate['difficulty']>(savedDraft.difficulty ?? 'Intermedio')
  const [concepts, setConcepts] = useState<ContentConcept[]>(savedDraft.concepts?.length ? savedDraft.concepts : [{ id: 'c1', name: '', definition: '', example: '' }])
  const [situations, setSituations] = useState<ContentSituation[]>(savedDraft.situations?.length ? savedDraft.situations : [{ id: 's1', title: '', context: '', decision: '', consequence: '' }])
  const [processSteps, setProcessSteps] = useState((savedDraft.processSteps ?? []).join('\n'))
  const [categories, setCategories] = useState((savedDraft.categories ?? []).join('\n'))
  const [error, setError] = useState('')
  const [autosaveStatus, setAutosaveStatus] = useState('')
  const [showPreview, setShowPreview] = useState(false)
  const processStepList = processSteps.split('\n').map((item) => item.trim()).filter(Boolean)
  const categoryList = categories.split('\n').map((item) => item.trim()).filter(Boolean)
  const currentTemplate: EvaluationTemplate = {
    id: initialTemplate?.id || 'preview',
    title,
    subject,
    description,
    objective,
    competency,
    difficulty,
    concepts,
    situations,
    processSteps: processStepList,
    categories: categoryList,
    status: initialTemplate?.status || 'draft',
    updatedAt: new Date().toISOString(),
  }
  const matches = compatibility(currentTemplate)
  const progress = getTemplateProgress(title, subject, objective, concepts, situations, processStepList, categoryList)

  useEffect(() => {
    if (!initialTemplate) {
      localStorage.setItem('edueval-template-draft', JSON.stringify(currentTemplate))
      setAutosaveStatus('Borrador guardado automáticamente')
      const timer = window.setTimeout(() => setAutosaveStatus(''), 1800)
      return () => window.clearTimeout(timer)
    }
  }, [title, subject, description, objective, competency, difficulty, concepts, situations, processSteps, categories, initialTemplate])

  const handleSave = (status: EvaluationTemplate['status']) => {
    if (!title.trim() || !subject.trim() || !objective.trim()) return setError('Completa título, asignatura y objetivo antes de guardar.')
    if (status === 'accepted' && !Object.values(matches).some((item) => item.available)) return setError('Para aceptar la plantilla, completa al menos un bloque de contenido compatible.')
    setError('')
    if (!initialTemplate) {
      localStorage.removeItem('edueval-template-draft')
    }
    onSave({
      ...currentTemplate,
      id: initialTemplate?.id || '',
      status,
      updatedAt: new Date().toISOString(),
    })
  }
  const updateConcept = (id: string, key: keyof ContentConcept, value: string) => setConcepts((current) => current.map((item) => item.id === id ? { ...item, [key]: value } : item))
  const updateSituation = (id: string, key: keyof ContentSituation, value: string) => setSituations((current) => current.map((item) => item.id === id ? { ...item, [key]: value } : item))
  return <div className="modal-backdrop"><form className="modal-card template-modal" onSubmit={(event) => { event.preventDefault(); handleSave('draft') }}><div className="modal-head"><div><p className="eyebrow">{initialTemplate ? 'EDITAR PLANTILLA DE CONTENIDO' : 'CONSTRUCTOR DE PLANTILLA'}</p><h2>{initialTemplate ? 'Modificar contenido' : 'Estructura tu contenido'}</h2><p className="modal-subtitle">{initialTemplate ? 'Ajusta los objetivos, conceptos o situaciones de este contenido.' : 'La plantilla es la fuente; al aprobarla se generan las actividades compatibles.'}</p></div><button type="button" className="icon-button" onClick={onCancel}>×</button></div><div className="template-progress"><div className="template-progress-head"><div><b>Progreso de la plantilla</b><small>{progress.completed} de {progress.total} criterios completos</small></div><strong>{progress.percent}%</strong></div><div className="progress-track"><span style={{ width: progress.percent + '%' }} /></div><div className="progress-checks">{progress.checks.map((check) => <span className={check.done ? 'done' : ''} key={check.label}>{check.done ? '✓' : '○'} {check.label}</span>)}</div></div><div className="autosave-status">{autosaveStatus || 'Los cambios se guardan localmente mientras editas.'}</div><div className="form-grid"><label>Título de la plantilla *<input required value={title} onChange={(event) => setTitle(event.target.value)} /></label><label>Asignatura o área *<input required value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Ej. Ciencias naturales" /></label><label>Dificultad<select value={difficulty} onChange={(event) => setDifficulty(event.target.value as EvaluationTemplate['difficulty'])}><option value="Inicial">Inicial</option><option value="Intermedio">Intermedio</option><option value="Avanzado">Avanzado</option></select></label></div><label>Descripción breve<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={2} placeholder="¿Qué aprenderá el grupo?" /></label><div className="form-grid"><label>Objetivo de aprendizaje *<textarea required value={objective} onChange={(event) => setObjective(event.target.value)} rows={3} /></label><label>Competencia o capacidad<textarea value={competency} onChange={(event) => setCompetency(event.target.value)} rows={3} /></label></div><label>Respaldo<div className="backup-actions"><button type="button" className="outline-button" onClick={() => setShowPreview(true)}>Vista previa</button><small>Desde la vista previa puedes imprimir o guardar como PDF.</small></div></label><div className="template-block"><div className="block-heading"><div><p className="eyebrow">CONCEPTOS Y DEFINICIONES</p><b>Ideas que deben comprender</b></div><button type="button" className="text-button" onClick={() => setConcepts((current) => [...current, { id: 'c' + Date.now(), name: '', definition: '', example: '' }])}>＋ Agregar concepto</button></div>{concepts.map((concept) => <div className="repeatable-card" key={concept.id}><div className="repeatable-row"><input aria-label="Nombre del concepto" placeholder="Concepto" value={concept.name} onChange={(event) => updateConcept(concept.id, 'name', event.target.value)} /><button type="button" className="remove-button" onClick={() => setConcepts((current) => current.length > 1 ? current.filter((item) => item.id !== concept.id) : current)}>×</button></div><textarea aria-label="Definición" placeholder="Definición" value={concept.definition} onChange={(event) => updateConcept(concept.id, 'definition', event.target.value)} rows={2} /><input aria-label="Ejemplo" placeholder="Ejemplo o característica" value={concept.example} onChange={(event) => updateConcept(concept.id, 'example', event.target.value)} /></div>)}</div><div className="template-block"><div className="block-heading"><div><p className="eyebrow">SITUACIONES Y CONSECUENCIAS</p><b>Casos para decidir y reflexionar</b></div><button type="button" className="text-button" onClick={() => setSituations((current) => [...current, { id: 's' + Date.now(), title: '', context: '', decision: '', consequence: '' }])}>＋ Agregar situación</button></div>{situations.map((situation) => <div className="repeatable-card" key={situation.id}><div className="repeatable-row"><input aria-label="Título de situación" placeholder="Título del caso" value={situation.title} onChange={(event) => updateSituation(situation.id, 'title', event.target.value)} /><button type="button" className="remove-button" onClick={() => setSituations((current) => current.length > 1 ? current.filter((item) => item.id !== situation.id) : current)}>×</button></div><textarea aria-label="Contexto" placeholder="Contexto de la situación" value={situation.context} onChange={(event) => updateSituation(situation.id, 'context', event.target.value)} rows={2} /><div className="form-grid"><input aria-label="Decisión esperada" placeholder="Decisión o pregunta" value={situation.decision} onChange={(event) => updateSituation(situation.id, 'decision', event.target.value)} /><input aria-label="Consecuencia" placeholder="Consecuencia o feedback" value={situation.consequence} onChange={(event) => updateSituation(situation.id, 'consequence', event.target.value)} /></div></div>)}</div><div className="form-grid"><label>Pasos de un proceso<span className="field-hint">Un paso por línea; habilita ordenamiento desde dos pasos.</span><textarea value={processSteps} onChange={(event) => setProcessSteps(event.target.value)} rows={5} placeholder={'Observar\nAnalizar\nDecidir'} /></label><label>Categorías<span className="field-hint">Una categoría por línea; habilita clasificación.</span><textarea value={categories} onChange={(event) => setCategories(event.target.value)} rows={5} placeholder={'Causa\nConsecuencia'} /></label></div><section className="compatibility-preview"><div className="block-heading"><div><p className="eyebrow">COMPATIBILIDAD EN TIEMPO REAL</p><b>Formatos que se generarán al aceptar</b></div></div><div className="compatibility-grid">{Object.entries(types).map(([key, value]) => { const item = matches[key as ActivityType]; return <div className={'compatibility-item ' + (item.available ? '' : 'unavailable')} key={key}><span>{item.available ? '✓' : '×'}</span><b>{value.label}</b><small>{item.available ? 'Se creará automáticamente' : item.reason}</small></div> })}</div></section>{error && <div className="form-error">! {error}</div>}<div className="form-note">✓ Guardar borrador conserva la estructura. Aceptar contenido aprueba la plantilla y crea automáticamente las actividades compatibles; no requiere una segunda aprobación por actividad.</div><div className="modal-actions"><button type="button" className="outline-button" onClick={onCancel}>Cancelar</button><button type="button" className="outline-button" onClick={() => setShowPreview(true)}>Vista previa</button><button type="submit" className="outline-button">Guardar borrador</button><button type="button" className="primary-button" onClick={() => handleSave('accepted')}>Aceptar contenido</button></div>{showPreview && <TemplatePreview template={currentTemplate} onClose={() => setShowPreview(false)} onPrint={() => window.print()} />}</form></div>
}
function optionsForTemplate(template: EvaluationTemplate, type: ActivityType): string[] {
  const concepts = template.concepts.filter((item) => item.name.trim()).map((item) => item.name)
  const definitions = template.concepts.filter((item) => item.name.trim() && item.definition.trim()).map((item) => `${item.name} → ${item.definition}`)
  const situation = template.situations.find((item) => item.title.trim() && item.context.trim())
  if (type === 'ordering') return template.processSteps.filter(Boolean)
  if (type === 'matching') return definitions
  if (type === 'sorting') return concepts
  if (type === 'scenario') return situation ? [situation.decision, 'Analizar otra alternativa antes de decidir', 'Ignorar las consecuencias'] : []
  if (type === 'trueFalse') return ['Verdadero', 'Falso']
  return concepts.length ? [...concepts, 'Ninguna de las anteriores'] : situation ? [situation.decision, 'Revisar otra posibilidad'] : []
}


type ActivityEditorState = {
  trueFalse: { context: string; statement: string; correct: boolean | null; explanation: string; hint: string }
  singleChoice: { context: string; options: ChoiceOption[]; hint: string; explanation: string }
  multiSelect: { context: string; options: ChoiceOption[]; hint: string; explanation: string }
  fillBlanks: { context: string; textWithBlanks: string; blanks: { id: string; answer: string }[]; distractors: string[]; hint: string; explanation: string }
  spotError: { context: string; segments: { id: string; text: string; hasError: boolean }[]; correction: string; hint: string; explanation: string }
  markWords: { context: string; text: string; hint: string; explanation: string }
  gridCheck: { context: string; rows: GridCheckRow[]; columns: GridCheckColumn[]; expectedCells: string[]; hint: string; explanation: string }
  matching: { context: string; pairs: MatchingPair[]; hint: string; explanation: string }
  sorting: { context: string; categories: string[]; items: SortingItem[]; hint: string; explanation: string }
  ordering: { context: string; steps: string[]; hint: string; explanation: string }
  scenario: { situation: string; stages: ScenarioStage[]; hint: string; explanation: string }
  vennDiagram: { context: string; setA: string; setB: string; intersectionLabel: string; items: VennItem[]; hint: string; explanation: string }
  shortAnswer: { context: string; prompt: string; acceptedAnswers: string[]; caseSensitive: boolean; ignoreAccents: boolean; placeholder: string; hint: string; explanation: string }
}

function makeEditorId(prefix: string): string {
  return prefix + Date.now() + Math.random().toString(36).slice(2, 6)
}

function createEditorState(template: EvaluationTemplate | undefined): ActivityEditorState {
  const concepts = template?.concepts.filter((item) => item.name.trim()) ?? []
  const completeConcepts = concepts.filter((item) => item.definition.trim())
  const situation = template?.situations.find((item) => item.title.trim() && item.context.trim())
  const categories = template?.categories.filter(Boolean) ?? []
  const steps = template?.processSteps.filter(Boolean) ?? []
  const firstSituation = situation ? situation.title + ': ' + situation.context : ''
  const scenarioDecision = situation?.decision || template?.objective || ''
  const scenarioConsequence = situation?.consequence || 'Explica qué consecuencia tendría esta decisión.'
  const scenarioOptions: ScenarioOption[] = [
    { id: makeEditorId('option-'), text: scenarioDecision, consequence: scenarioConsequence, feedback: 'Relaciona esta decisión con la situación planteada.', recommended: true },
    { id: makeEditorId('option-'), text: 'Analizar otra alternativa antes de decidir', consequence: 'Se necesita más información para elegir con seguridad.', feedback: 'Compara las consecuencias antes de seleccionar.', recommended: false },
    { id: makeEditorId('option-'), text: 'Ignorar las consecuencias', consequence: 'El problema puede crecer y afectar al grupo.', feedback: 'Considera cómo cada decisión afecta a otras personas.', recommended: false },
  ]
  return {
    // Falso/verdadero: la clave queda sin elegir y la pista/explicación vacías; el docente debe completarlas.
    trueFalse: {
      context: '',
      statement: completeConcepts[0] ? completeConcepts[0].name + ': ' + completeConcepts[0].definition : '',
      correct: null,
      explanation: '',
      hint: '',
    },
    // Selección única: ninguna opción viene marcada como correcta por defecto; el docente debe elegir la clave y redactar la pista.
    singleChoice: {
      context: '',
      options: (concepts.length >= 2 ? concepts.map((item) => item.name) : ['', '']).slice(0, 6).map((label) => ({ id: makeEditorId('choice-'), label, correct: false })),
      hint: '',
      explanation: '',
    },
    // Selección múltiple v2.0: discriminación analítica integral con 2 o más opciones correctas.
    multiSelect: {
      context: '',
      options: concepts.length >= 3
        ? concepts.slice(0, 4).map((c, idx) => ({ id: makeEditorId('ms-'), label: c.name, correct: idx < 2 }))
        : [
            { id: makeEditorId('ms-'), label: 'Opción correcta 1', correct: true },
            { id: makeEditorId('ms-'), label: 'Opción correcta 2', correct: true },
            { id: makeEditorId('ms-'), label: 'Distractor o alternativa no aplicable', correct: false },
          ],
      hint: '',
      explanation: '',
    },
    // Completar espacios v2.0: texto con marcadores {{1}}, {{2}} y banco cerrado de conceptos.
    fillBlanks: {
      context: '',
      textWithBlanks: completeConcepts.length >= 2
        ? `El concepto {{1}} corresponde a ${completeConcepts[0].definition}, mientras que {{2}} define ${completeConcepts[1].definition}.`
        : 'En el proceso formativo, la {{1}} orienta la reflexión del estudiante y la {{2}} constata los aprendizajes.',
      blanks: completeConcepts.length >= 2
        ? [
            { id: makeEditorId('blank-'), answer: completeConcepts[0].name },
            { id: makeEditorId('blank-'), answer: completeConcepts[1].name },
          ]
        : [
            { id: makeEditorId('blank-'), answer: 'retroalimentación' },
            { id: makeEditorId('blank-'), answer: 'evaluación' },
          ],
      distractors: ['memorización', 'calificación'],
      hint: '',
      explanation: '',
    },
    // Detección del error v2.0: 3 a 6 fragmentos donde exactamente uno contiene un error conceptual.
    spotError: {
      context: '',
      segments: completeConcepts.length >= 3
        ? [
            { id: makeEditorId('seg-'), text: `${completeConcepts[0].name}: ${completeConcepts[0].definition}`, hasError: false },
            { id: makeEditorId('seg-'), text: `${completeConcepts[1].name} contradice completamente los principios del tema y no debe aplicarse.`, hasError: true },
            { id: makeEditorId('seg-'), text: `${completeConcepts[2].name}: ${completeConcepts[2].definition}`, hasError: false },
          ]
        : [
            { id: makeEditorId('seg-'), text: 'El agua potable es un recurso vital y limitado para el desarrollo humano.', hasError: false },
            { id: makeEditorId('seg-'), text: 'Dejar correr el agua durante el cepillado ahorra tiempo sin desperdiciar recursos.', hasError: true },
            { id: makeEditorId('seg-'), text: 'Cerrar el grifo disminuye de inmediato el consumo innecesario.', hasError: false },
          ],
      correction: 'Dejar correr el agua provoca una pérdida de varios litros de agua potable por minuto.',
      hint: '',
      explanation: '',
    },
    // Marcar palabras v2.0: párrafo continuo con términos diana [palabra*] y distractores [palabra].
    markWords: {
      context: '',
      text: completeConcepts.length >= 2
        ? `En la gestión ambiental escolar, la [${completeConcepts[0].name}*] y la [${completeConcepts[1].name}*] son acciones clave, frente al [descarte] o la [contaminación].`
        : 'Para una gestión responsable, la [reducción*] en origen y la [reutilización*] son prácticas prioritarias frente a la [incineración] o el [desperdicio].',
      hint: '',
      explanation: '',
    },
    // Matriz de doble entrada v2.0: comparación de conceptos vs criterios.
    gridCheck: {
      context: '',
      rows: (concepts.length >= 2 ? concepts.slice(0, 3) : [{ id: 'r1', name: 'Concepto A' }, { id: 'r2', name: 'Concepto B' }]).map((c, i) => ({ id: `row-${i + 1}`, label: c.name })),
      columns: (categories.length >= 2 ? categories.slice(0, 3) : ['Criterio 1', 'Criterio 2']).map((c, i) => ({ id: `col-${i + 1}`, label: c })),
      expectedCells: ['row-1:col-1', 'row-2:col-2'],
      hint: '',
      explanation: '',
    },
    // Asociación: pares con pista orientadora obligatoria y explicación privada opcional.
    matching: {
      context: '',
      pairs: (completeConcepts.length >= 2 ? completeConcepts : [{ id: 'empty-1', name: '', definition: '', example: '' }, { id: 'empty-2', name: '', definition: '', example: '' }]).slice(0, 6).map((item) => ({ id: makeEditorId('pair-'), left: item.name, right: item.definition })),
      hint: '',
      explanation: '',
    },
    // Clasificación: categorías, elementos, pista orientadora obligatoria y explicación privada opcional.
    sorting: {
      context: '',
      categories: (categories.length >= 2 ? categories : ['Categoría A', 'Categoría B']).slice(0, 6),
      items: (concepts.length ? concepts : [{ id: 'item-1', name: '', definition: '', example: '' }, { id: 'item-2', name: '', definition: '', example: '' }]).slice(0, 12).map((item, index) => ({ id: makeEditorId('sort-'), label: item.name, category: (categories.length >= 2 ? categories : ['Categoría A', 'Categoría B'])[index % 2] })),
      hint: '',
      explanation: '',
    },
    // Ordenamiento: pasos en secuencia lógica, pista orientadora obligatoria y explicación privada opcional.
    ordering: {
      context: '',
      steps: (steps.length >= 3 ? steps : ['Paso inicial', 'Paso intermedio', 'Paso final']).slice(0, 8),
      hint: '',
      explanation: '',
    },
    // Escenario de decisiones: caso contextualizado, etapas con consecuencias pedagógicas, pista orientadora y justificación privada.
    scenario: {
      situation: firstSituation || template?.description || 'En una situación comunitaria se presentan diferentes posturas sobre cómo abordar una problemática compartida.',
      stages: [{ id: makeEditorId('stage-'), title: 'Decisión principal', prompt: situation?.decision || template?.objective || '¿Qué acción debe tomarse primero?', options: scenarioOptions }],
      hint: '',
      explanation: '',
    },
    // Diagrama de Venn v2.0: dos conceptos en contraste, intersección central, items balanceados, pista obligatoria.
    vennDiagram: {
      context: '',
      setA: categories[0] || (concepts[0]?.name ?? 'Conjunto A'),
      setB: categories[1] || (concepts[1]?.name ?? 'Conjunto B'),
      intersectionLabel: 'Ambos',
      items: [
        { id: makeEditorId('vitem-'), label: 'Característica distintiva de ' + (categories[0] || concepts[0]?.name || 'Conjunto A'), zone: 'left' },
        { id: makeEditorId('vitem-'), label: 'Propiedad compartida por ambos conceptos', zone: 'both' },
        { id: makeEditorId('vitem-'), label: 'Característica distintiva de ' + (categories[1] || concepts[1]?.name || 'Conjunto B'), zone: 'right' },
      ],
      hint: '',
      explanation: '',
    },
    // Respuesta Corta v2.0: evocación activa, variantes aceptadas y tolerancia a tildes/mayúsculas.
    shortAnswer: {
      context: '',
      prompt: completeConcepts[0] ? `¿A qué concepto corresponde la definición: "${completeConcepts[0].definition}"?` : 'Escribe aquí la pregunta de respuesta corta:',
      acceptedAnswers: completeConcepts[0] ? [completeConcepts[0].name] : ['Término clave'],
      caseSensitive: false,
      ignoreAccents: true,
      placeholder: 'Escribe tu respuesta aquí...',
      hint: '',
      explanation: '',
    },
  }
}

function activityToEditorState(activity: Activity, template?: EvaluationTemplate): ActivityEditorState {
  const base = createEditorState(template)
  const d = activity.details
  if (activity.type === 'trueFalse') {
    const tf = d?.trueFalse
    const correctBool = tf?.correct !== undefined
      ? tf.correct
      : activity.answer === 'Verdadero'
        ? true
        : activity.answer === 'Falso'
          ? false
          : null
    return {
      ...base,
      trueFalse: {
        context: tf?.context || '',
        statement: tf?.statement || activity.prompt || '',
        correct: correctBool,
        explanation: tf?.explanation || '',
        hint: tf?.hint || activity.feedback || '',
      },
    }
  }
  if (activity.type === 'singleChoice') {
    const sc = d?.singleChoice
    const options: ChoiceOption[] = sc?.options && sc.options.length
      ? sc.options.map((opt) => ({ id: opt.id || makeEditorId('choice-'), label: opt.label, correct: Boolean(opt.correct) }))
      : activity.options.map((opt) => ({
          id: makeEditorId('choice-'),
          label: opt,
          correct: opt === activity.answer,
        }))
    return {
      ...base,
      singleChoice: {
        context: sc?.context || '',
        options: options.length >= 2 ? options : [{ id: makeEditorId('choice-'), label: '', correct: false }, { id: makeEditorId('choice-'), label: '', correct: false }],
        hint: sc?.hint || activity.feedback || '',
        explanation: sc?.explanation || '',
      },
    }
  }
  if (activity.type === 'multiSelect') {
    const ms = d?.multiSelect
    const rawAnswers = Array.isArray(activity.answer) ? activity.answer : [activity.answer]
    const options: ChoiceOption[] = ms?.options && ms.options.length
      ? ms.options.map((opt) => ({ id: opt.id || makeEditorId('ms-'), label: opt.label, correct: Boolean(opt.correct) }))
      : activity.options.map((opt) => ({
          id: makeEditorId('ms-'),
          label: opt,
          correct: rawAnswers.includes(opt),
        }))
    return {
      ...base,
      multiSelect: {
        context: ms?.context || '',
        options: options.length >= 3 ? options : base.multiSelect.options,
        hint: ms?.hint || activity.feedback || '',
        explanation: ms?.explanation || '',
      },
    }
  }
  if (activity.type === 'fillBlanks') {
    const fb = d?.fillBlanks
    const textWithBlanks = fb?.textWithBlanks || activity.prompt || base.fillBlanks.textWithBlanks
    const blanks = fb?.blanks && fb.blanks.length ? fb.blanks : base.fillBlanks.blanks
    const distractors = fb?.distractors && fb.distractors.length ? fb.distractors : base.fillBlanks.distractors
    return {
      ...base,
      fillBlanks: {
        context: fb?.context || '',
        textWithBlanks,
        blanks,
        distractors,
        hint: fb?.hint || activity.feedback || '',
        explanation: fb?.explanation || '',
      },
    }
  }
  if (activity.type === 'spotError') {
    const se = d?.spotError
    const segments = se?.segments && se.segments.length ? se.segments : (
      activity.options.map((opt, i) => ({ id: makeEditorId('seg-'), text: opt, hasError: opt === activity.answer || i === 1 }))
    )
    return {
      ...base,
      spotError: {
        context: se?.context || '',
        segments: segments.length >= 3 ? segments : base.spotError.segments,
        correction: se?.correction || '',
        hint: se?.hint || activity.feedback || '',
        explanation: se?.explanation || '',
      },
    }
  }
  if (activity.type === 'markWords') {
    const mw = d?.markWords
    let text = mw?.text || activity.prompt || base.markWords.text
    if (mw?.words && mw.words.length && !text.includes('[')) {
      const wordMap = new Map(mw.words.map((w) => [w.text.toLowerCase(), w.correct]))
      text = text.split(' ').map((token) => {
        const clean = token.replace(/^[.,;:¡!¿?]+|[.,;:¡!¿?]+$/g, '')
        const isMatch = wordMap.get(clean.toLowerCase())
        if (isMatch !== undefined) {
          return token.replace(clean, `[${clean}${isMatch ? '*' : ''}]`)
        }
        return token
      }).join(' ')
    }
    return {
      ...base,
      markWords: {
        context: mw?.context || '',
        text,
        hint: mw?.hint || activity.feedback || '',
        explanation: mw?.explanation || '',
      },
    }
  }
  if (activity.type === 'gridCheck') {
    const gc = d?.gridCheck
    return {
      ...base,
      gridCheck: {
        context: gc?.context || '',
        rows: gc?.rows && gc.rows.length ? gc.rows : base.gridCheck.rows,
        columns: gc?.columns && gc.columns.length ? gc.columns : base.gridCheck.columns,
        expectedCells: gc?.expectedCells && gc.expectedCells.length ? gc.expectedCells : base.gridCheck.expectedCells,
        hint: gc?.hint || activity.feedback || '',
        explanation: gc?.explanation || '',
      },
    }
  }
  if (activity.type === 'matching') {
    const m = d?.matching
    let pairs: MatchingPair[] = m?.pairs && m.pairs.length ? m.pairs : []
    if (!pairs.length && activity.options.length) {
      pairs = activity.options.map((opt) => {
        const parts = opt.split('→').map((s) => s.trim())
        return { id: makeEditorId('pair-'), left: parts[0] || opt, right: parts[1] || '' }
      })
    }
    return {
      ...base,
      matching: {
        context: m?.context || '',
        pairs: pairs.length >= 2 ? pairs : [{ id: makeEditorId('pair-'), left: '', right: '' }, { id: makeEditorId('pair-'), left: '', right: '' }],
        hint: m?.hint || activity.feedback || '',
        explanation: m?.explanation || '',
      },
    }
  }
  if (activity.type === 'sorting') {
    const s = d?.sorting
    return {
      ...base,
      sorting: {
        context: s?.context || '',
        categories: s?.categories && s.categories.length ? s.categories : ['Categoría A', 'Categoría B'],
        items: s?.items && s.items.length ? s.items : [{ id: makeEditorId('sort-'), label: '', category: '' }],
        hint: s?.hint || activity.feedback || '',
        explanation: s?.explanation || '',
      },
    }
  }
  if (activity.type === 'ordering') {
    const o = d?.ordering
    const steps = o?.steps && o.steps.length ? o.steps : (activity.options.length ? activity.options : ['Paso 1', 'Paso 2'])
    return {
      ...base,
      ordering: {
        context: o?.context || '',
        steps,
        hint: o?.hint || activity.feedback || '',
        explanation: o?.explanation || '',
      },
    }
  }
  if (activity.type === 'scenario') {
    const sc = d?.scenario
    return {
      ...base,
      scenario: {
        situation: sc?.situation || activity.prompt || '',
        stages: sc?.stages && sc.stages.length ? sc.stages : base.scenario.stages,
        hint: sc?.hint || activity.feedback || '',
        explanation: sc?.explanation || '',
      },
    }
  }
  if (activity.type === 'vennDiagram') {
    const vd = d?.vennDiagram
    return {
      ...base,
      vennDiagram: {
        context: vd?.context || '',
        setA: vd?.setA || base.vennDiagram.setA,
        setB: vd?.setB || base.vennDiagram.setB,
        intersectionLabel: vd?.intersectionLabel || 'Ambos',
        items: vd?.items && vd.items.length ? vd.items : base.vennDiagram.items,
        hint: vd?.hint || activity.feedback || '',
        explanation: vd?.explanation || '',
      },
    }
  }
  if (activity.type === 'shortAnswer') {
    const sa = d?.shortAnswer
    const acceptedAnswers = sa?.acceptedAnswers && sa.acceptedAnswers.length
      ? sa.acceptedAnswers
      : (Array.isArray(activity.answer) ? activity.answer : [String(activity.answer || 'Respuesta')])
    return {
      ...base,
      shortAnswer: {
        context: sa?.context || '',
        prompt: sa?.prompt || activity.prompt || '',
        acceptedAnswers,
        caseSensitive: sa?.caseSensitive === true,
        ignoreAccents: sa?.ignoreAccents !== false,
        placeholder: sa?.placeholder || 'Escribe tu respuesta aquí...',
        hint: sa?.hint || activity.feedback || '',
        explanation: sa?.explanation || '',
      },
    }
  }
  return base
}

function validateActivityEditor(type: ActivityType, title: string, prompt: string, value: ActivityEditorState): string {
  if (!title.trim()) return 'Escribe un título para la actividad.'
  if (!prompt.trim()) return 'Escribe la consigna que verá el estudiante.'
  if (type === 'trueFalse') { const issue = validateTrueFalseDefinition(trueFalseEditorToDefinition(value.trueFalse))[0]; if (issue) return trueFalseIssueMessage(issue.path, issue.message) }
  if (type === 'singleChoice') { const issue = validateSingleChoiceDefinition(singleChoiceEditorToDefinition(prompt, value.singleChoice))[0]; if (issue) return singleChoiceIssueMessage(issue.path, issue.message) }
  if (type === 'multiSelect') {
    const def = {
      type: 'multiSelect' as const,
      id: 'editor',
      prompt,
      options: value.multiSelect.options,
      hint: value.multiSelect.hint,
      ...(value.multiSelect.context.trim() ? { context: value.multiSelect.context } : {}),
      ...(value.multiSelect.explanation.trim() ? { explanation: value.multiSelect.explanation } : {}),
    }
    const issues = validateMultiSelectDefinition(def)
    if (issues.length) return issues[0].message
  }
  if (type === 'fillBlanks') {
    const def = {
      type: 'fillBlanks' as const,
      id: 'editor',
      prompt,
      textWithBlanks: value.fillBlanks.textWithBlanks,
      blanks: value.fillBlanks.blanks,
      distractors: value.fillBlanks.distractors,
      hint: value.fillBlanks.hint,
      ...(value.fillBlanks.context.trim() ? { context: value.fillBlanks.context } : {}),
      ...(value.fillBlanks.explanation.trim() ? { explanation: value.fillBlanks.explanation } : {}),
    }
    const issues = validateFillBlanksDefinition(def)
    if (issues.length) return issues[0].message
  }
  if (type === 'spotError') {
    const def = {
      type: 'spotError' as const,
      id: 'editor',
      prompt,
      segments: value.spotError.segments,
      hint: value.spotError.hint,
      ...(value.spotError.correction.trim() ? { correction: value.spotError.correction } : {}),
      ...(value.spotError.context.trim() ? { context: value.spotError.context } : {}),
      ...(value.spotError.explanation.trim() ? { explanation: value.spotError.explanation } : {}),
    }
    const issues = validateSpotErrorDefinition(def)
    if (issues.length) return issues[0].message
  }
  if (type === 'markWords') {
    const parsed = parseMarkWordsText(value.markWords.text)
    const def = {
      type: 'markWords' as const,
      id: 'editor',
      prompt,
      text: value.markWords.text,
      words: parsed.tokens,
      hint: value.markWords.hint,
      ...(value.markWords.context.trim() ? { context: value.markWords.context } : {}),
      ...(value.markWords.explanation.trim() ? { explanation: value.markWords.explanation } : {}),
    }
    const issues = validateMarkWordsDefinition(def)
    if (issues.length) return issues[0].message
  }
  if (type === 'gridCheck') {
    const def = {
      type: 'gridCheck' as const,
      id: 'editor',
      prompt,
      rows: value.gridCheck.rows,
      columns: value.gridCheck.columns,
      expectedCells: value.gridCheck.expectedCells,
      hint: value.gridCheck.hint,
      ...(value.gridCheck.context.trim() ? { context: value.gridCheck.context } : {}),
      ...(value.gridCheck.explanation.trim() ? { explanation: value.gridCheck.explanation } : {}),
    }
    const result = validateGridCheckActivity(def)
    if (!result.valid && result.issues.length) return result.issues[0].message
  }
  if (type === 'matching') { const issue = validateMatchingDefinition(matchingEditorToDefinition(prompt, value.matching))[0]; if (issue) return matchingIssueMessage(issue.path, issue.message) }
  if (type === 'sorting') { const issue = validateSortingDefinition(sortingEditorToDefinition(prompt, value.sorting))[0]; if (issue) return sortingIssueMessage(issue.path, issue.message) }
  if (type === 'ordering') { const issue = validateOrderingDefinition(orderingEditorToDefinition(prompt, value.ordering))[0]; if (issue) return orderingIssueMessage(issue.path, issue.message) }
  if (type === 'scenario') { const issue = validateScenarioDefinition(scenarioEditorToDefinition(prompt, value.scenario))[0]; if (issue) return scenarioIssueMessage(issue.path, issue.message) }
  if (type === 'vennDiagram') {
    const result = validateVennDiagramActivity(vennDiagramEditorToDefinition(prompt, value.vennDiagram))
    if (!result.valid && result.errors.length) return result.errors[0]
  }
  if (type === 'shortAnswer') {
    const result = validateShortAnswerActivity(shortAnswerEditorToDefinition(prompt, value.shortAnswer))
    if (!result.valid && result.errors.length) return result.errors[0]
  }
  return ''
}

function editorStateToActivity(type: ActivityType, value: ActivityEditorState, common: { templateId?: string; title: string; topic: string; difficulty: Activity['difficulty']; prompt: string; feedback: string }): Activity {
  if (type === 'trueFalse') {
    const tf = value.trueFalse
    return { id: '', templateId: common.templateId, title: common.title, type, topic: common.topic, difficulty: common.difficulty, prompt: common.prompt, options: ['Verdadero', 'Falso'], answer: tf.correct ? 'Verdadero' : 'Falso', feedback: tf.hint.trim(), details: { trueFalse: { statement: tf.statement.trim(), correct: tf.correct === true, explanation: tf.explanation.trim(), context: tf.context.trim() || undefined, hint: tf.hint.trim() } }, status: 'published' }
  }
  if (type === 'singleChoice') {
    const sc = value.singleChoice
    const cleanOptions = sc.options.map((option) => ({ id: option.id, label: option.label.trim(), correct: option.correct }))
    const options = cleanOptions.map((option) => option.label)
    const correct = cleanOptions.find((option) => option.correct)?.label ?? ''
    return { id: '', templateId: common.templateId, title: common.title, type, topic: common.topic, difficulty: common.difficulty, prompt: common.prompt, options, answer: correct, feedback: sc.hint.trim(), details: { singleChoice: { options: cleanOptions, context: sc.context.trim() || undefined, hint: sc.hint.trim(), explanation: sc.explanation.trim() || undefined } }, status: 'published' }
  }
  if (type === 'multiSelect') {
    const ms = value.multiSelect
    const cleanOptions = ms.options.map((option) => ({ id: option.id, label: option.label.trim(), correct: option.correct }))
    const options = cleanOptions.map((option) => option.label)
    const correctAnswers = cleanOptions.filter((option) => option.correct).map((option) => option.label)
    return {
      id: '',
      templateId: common.templateId,
      title: common.title,
      type,
      topic: common.topic,
      difficulty: common.difficulty,
      prompt: common.prompt,
      options,
      answer: correctAnswers,
      feedback: ms.hint.trim(),
      details: {
        multiSelect: {
          options: cleanOptions,
          context: ms.context.trim() || undefined,
          hint: ms.hint.trim(),
          explanation: ms.explanation.trim() || undefined,
        },
      },
      status: 'published',
    }
  }
  if (type === 'fillBlanks') {
    const fb = value.fillBlanks
    const cleanBlanks = fb.blanks.map((b) => ({ id: b.id, answer: b.answer.trim() }))
    const cleanDistractors = fb.distractors.map((d) => d.trim()).filter(Boolean)
    const bank = [...cleanBlanks.map((b) => b.answer), ...cleanDistractors]
    return {
      id: '',
      templateId: common.templateId,
      title: common.title,
      type,
      topic: common.topic,
      difficulty: common.difficulty,
      prompt: common.prompt,
      options: bank,
      answer: cleanBlanks.map((b) => b.answer),
      feedback: fb.hint.trim(),
      details: {
        fillBlanks: {
          textWithBlanks: fb.textWithBlanks.trim(),
          blanks: cleanBlanks,
          distractors: cleanDistractors,
          context: fb.context.trim() || undefined,
          hint: fb.hint.trim(),
          explanation: fb.explanation.trim() || undefined,
        },
      },
      status: 'published',
    }
  }
  if (type === 'spotError') {
    const se = value.spotError
    const cleanSegments = se.segments.map((s) => ({ id: s.id, text: s.text.trim(), hasError: s.hasError }))
    const errSegment = cleanSegments.find((s) => s.hasError)
    return {
      id: '',
      templateId: common.templateId,
      title: common.title,
      type,
      topic: common.topic,
      difficulty: common.difficulty,
      prompt: common.prompt,
      options: cleanSegments.map((s) => s.text),
      answer: errSegment?.text ?? cleanSegments[0]?.text ?? '',
      feedback: se.hint.trim(),
      details: {
        spotError: {
          segments: cleanSegments,
          correction: se.correction.trim() || undefined,
          context: se.context.trim() || undefined,
          hint: se.hint.trim(),
          explanation: se.explanation.trim() || undefined,
        },
      },
      status: 'published',
    }
  }
  if (type === 'markWords') {
    const mw = value.markWords
    const parsed = parseMarkWordsText(mw.text)
    const correctWords = parsed.tokens.filter((t) => t.correct).map((t) => t.text)
    return {
      id: '',
      templateId: common.templateId,
      title: common.title,
      type,
      topic: common.topic,
      difficulty: common.difficulty,
      prompt: common.prompt,
      options: parsed.tokens.map((t) => t.text),
      answer: correctWords,
      feedback: mw.hint.trim(),
      details: {
        markWords: {
          text: mw.text.trim(),
          words: parsed.tokens,
          context: mw.context.trim() || undefined,
          hint: mw.hint.trim(),
          explanation: mw.explanation.trim() || undefined,
        },
      },
      status: 'published',
    }
  }
  if (type === 'gridCheck') {
    const gc = value.gridCheck
    const cleanRows = gc.rows.map((r) => ({ id: r.id, label: r.label.trim() }))
    const cleanCols = gc.columns.map((c) => ({ id: c.id, label: c.label.trim() }))
    return {
      id: '',
      templateId: common.templateId,
      title: common.title,
      type,
      topic: common.topic,
      difficulty: common.difficulty,
      prompt: common.prompt,
      options: cleanRows.map((r) => r.label),
      answer: gc.expectedCells,
      feedback: gc.hint.trim(),
      details: {
        gridCheck: {
          rows: cleanRows,
          columns: cleanCols,
          expectedCells: gc.expectedCells,
          context: gc.context.trim() || undefined,
          hint: gc.hint.trim(),
          explanation: gc.explanation.trim() || undefined,
        },
      },
      status: 'published',
    }
  }
  if (type === 'matching') {
    const m = value.matching
    const cleanPairs = m.pairs.map((pair) => ({ id: pair.id, left: pair.left.trim(), right: pair.right.trim() }))
    const options = cleanPairs.map((pair) => pair.left + ' → ' + pair.right)
    return { id: '', templateId: common.templateId, title: common.title, type, topic: common.topic, difficulty: common.difficulty, prompt: common.prompt, options, answer: options, feedback: m.hint.trim(), details: { matching: { pairs: cleanPairs, context: m.context.trim() || undefined, hint: m.hint.trim(), explanation: m.explanation.trim() || undefined } }, status: 'published' }
  }
  if (type === 'sorting') {
    const s = value.sorting
    const cleanCategories = s.categories.map((cat) => cat.trim()).filter(Boolean)
    const cleanItems = s.items.map((item) => ({ id: item.id, label: item.label.trim(), category: item.category.trim() }))
    const options = cleanItems.map((item) => item.label)
    return { id: '', templateId: common.templateId, title: common.title, type, topic: common.topic, difficulty: common.difficulty, prompt: common.prompt, options, answer: cleanItems.map((item) => item.category), feedback: s.hint.trim(), details: { sorting: { categories: cleanCategories, items: cleanItems, context: s.context.trim() || undefined, hint: s.hint.trim(), explanation: s.explanation.trim() || undefined } }, status: 'published' }
  }
  if (type === 'ordering') {
    const o = value.ordering
    const cleanSteps = o.steps.map((step) => step.trim())
    return { id: '', templateId: common.templateId, title: common.title, type, topic: common.topic, difficulty: common.difficulty, prompt: common.prompt, options: cleanSteps, answer: cleanSteps, feedback: o.hint.trim(), details: { ordering: { steps: cleanSteps, context: o.context.trim() || undefined, hint: o.hint.trim(), explanation: o.explanation.trim() || undefined } }, status: 'published' }
  }
  if (type === 'scenario') {
    const sc = value.scenario
    const cleanStages = sc.stages.map((stage) => ({
      id: stage.id,
      title: stage.title.trim(),
      prompt: stage.prompt.trim(),
      options: stage.options.map((option) => ({
        id: option.id,
        text: option.text.trim(),
        consequence: option.consequence.trim(),
        feedback: option.feedback.trim(),
        recommended: option.recommended,
      })),
    }))
    const options = cleanStages.flatMap((stage) => stage.options.map((option) => option.text))
    const recommended = cleanStages.flatMap((stage) => stage.options).find((option) => option.recommended)
    return {
      id: '',
      templateId: common.templateId,
      title: common.title,
      type,
      topic: common.topic,
      difficulty: common.difficulty,
      prompt: common.prompt,
      options,
      answer: recommended?.text ?? options[0] ?? '',
      feedback: sc.hint.trim(),
      details: {
        scenario: {
          situation: sc.situation.trim(),
          stages: cleanStages,
          hint: sc.hint.trim(),
          explanation: sc.explanation.trim() || undefined,
        },
      },
      status: 'published',
    }
  }
  if (type === 'vennDiagram') {
    const vd = value.vennDiagram
    const cleanItems = vd.items.map((it: VennItem) => ({ id: it.id, label: it.label.trim(), zone: it.zone }))
    const options = cleanItems.map((it: { id: string; label: string; zone: VennZone }) => it.label)
    return {
      id: '',
      templateId: common.templateId,
      title: common.title,
      type,
      topic: common.topic,
      difficulty: common.difficulty,
      prompt: common.prompt,
      options,
      answer: cleanItems.map((it: { id: string; label: string; zone: VennZone }) => `${it.label} → ${it.zone}`),
      feedback: vd.hint.trim(),
      details: {
        vennDiagram: {
          setA: vd.setA.trim(),
          setB: vd.setB.trim(),
          intersectionLabel: vd.intersectionLabel.trim() || 'Ambos',
          items: cleanItems,
          context: vd.context.trim() || undefined,
          hint: vd.hint.trim(),
          explanation: vd.explanation.trim() || undefined,
        },
      },
      status: 'published',
    }
  }
  if (type === 'shortAnswer') {
    const sa = value.shortAnswer
    const cleanAnswers = sa.acceptedAnswers.map((a: string) => a.trim()).filter(Boolean)
    return {
      id: '',
      templateId: common.templateId,
      title: common.title,
      type,
      topic: common.topic,
      difficulty: common.difficulty,
      prompt: common.prompt,
      options: cleanAnswers,
      answer: cleanAnswers,
      feedback: sa.hint.trim(),
      details: {
        shortAnswer: {
          prompt: common.prompt.trim(),
          acceptedAnswers: cleanAnswers,
          caseSensitive: sa.caseSensitive,
          ignoreAccents: sa.ignoreAccents,
          placeholder: sa.placeholder.trim() || 'Escribe tu respuesta aquí...',
          context: sa.context.trim() || undefined,
          hint: sa.hint.trim(),
          explanation: sa.explanation.trim() || undefined,
        },
      },
      status: 'published',
    }
  }
  throw new Error(`Tipo de actividad no soportado: ${type as string}`)
}

function ScenarioEditor({ value, onChange }: { value: ActivityEditorState['scenario']; onChange: (value: ActivityEditorState['scenario']) => void }) {
  const updateStage = (id: string, patch: Partial<ScenarioStage>) => onChange({ ...value, stages: value.stages.map((stage) => stage.id === id ? { ...stage, ...patch } : stage) })
  const updateOption = (stageId: string, optionId: string, patch: Partial<ScenarioOption>) => onChange({ ...value, stages: value.stages.map((stage) => stage.id === stageId ? { ...stage, options: stage.options.map((option) => option.id === optionId ? { ...option, ...patch } : option) } : stage) })
  const addStage = () => value.stages.length < SCENARIO_LIMITS.maxStages ? onChange({ ...value, stages: [...value.stages, { id: makeEditorId('stage-'), title: `Etapa ${value.stages.length + 1}`, prompt: '', options: [{ id: makeEditorId('option-'), text: '', consequence: '', feedback: '', recommended: true }, { id: makeEditorId('option-'), text: '', consequence: '', feedback: '', recommended: false }] }] }) : undefined
  const addOption = (stageId: string) => {
    const stage = value.stages.find((s) => s.id === stageId)
    if (!stage || stage.options.length >= SCENARIO_LIMITS.maxOptions) return
    onChange({ ...value, stages: value.stages.map((s) => s.id === stageId ? { ...s, options: [...s.options, { id: makeEditorId('option-'), text: '', consequence: '', feedback: '', recommended: false }] } : s) })
  }
  const removeStage = (id: string) => onChange({ ...value, stages: value.stages.length > SCENARIO_LIMITS.minStages ? value.stages.filter((stage) => stage.id !== id) : value.stages })
  const removeOption = (stageId: string, optionId: string) => onChange({ ...value, stages: value.stages.map((stage) => stage.id === stageId && stage.options.length > SCENARIO_LIMITS.minOptions ? { ...stage, options: stage.options.filter((option) => option.id !== optionId) } : stage) })

  return (
    <section className="editor-section">
      <div className="editor-heading">
        <div>
          <p className="eyebrow">EDITOR DE ESCENARIO</p>
          <b>Dilema, etapas y consecuencias pedagógicas</b>
        </div>
        <button type="button" className="text-button" onClick={addStage} disabled={value.stages.length >= SCENARIO_LIMITS.maxStages}>
          ＋ Agregar etapa
        </button>
      </div>
      <label>
        Situación o caso contextualizado *
        <textarea
          rows={3}
          maxLength={SCENARIO_LIMITS.situation}
          value={value.situation}
          onChange={(event) => onChange({ ...value, situation: event.target.value })}
          placeholder="Describe la situación real, caso profesional o dilema ético que deberá analizar el estudiante."
        />
      </label>
      <p className="editor-help">
        Configura entre 1 y 3 etapas. Cada opción debe incluir su consecuencia real y feedback reflexivo, marcando exactamente una como la decisión recomendada.
      </p>
      {value.stages.map((stage, stageIndex) => (
        <div className="editor-card" key={stage.id}>
          <div className="editor-card-head">
            <b>Etapa {stageIndex + 1}</b>
            <button
              type="button"
              className="remove-button"
              onClick={() => removeStage(stage.id)}
              disabled={value.stages.length <= SCENARIO_LIMITS.minStages}
            >
              ×
            </button>
          </div>
          <div className="form-grid">
            <label>
              Nombre de la etapa
              <input
                maxLength={SCENARIO_LIMITS.stageTitle}
                value={stage.title}
                onChange={(event) => updateStage(stage.id, { title: event.target.value })}
              />
            </label>
            <label>
              Consigna de decisión
              <textarea
                rows={2}
                maxLength={SCENARIO_LIMITS.stagePrompt}
                value={stage.prompt}
                onChange={(event) => updateStage(stage.id, { prompt: event.target.value })}
              />
            </label>
          </div>
          <div className="editor-options">
            {stage.options.map((option, optionIndex) => (
              <div className="editor-option" key={option.id}>
                <div className="editor-card-head">
                  <b>{'Opción ' + (optionIndex + 1)}</b>
                  <button
                    type="button"
                    className="remove-button"
                    onClick={() => removeOption(stage.id, option.id)}
                    disabled={stage.options.length <= SCENARIO_LIMITS.minOptions}
                  >
                    ×
                  </button>
                </div>
                <input
                  maxLength={SCENARIO_LIMITS.optionText}
                  placeholder="Texto de la opción (acción a tomar)"
                  value={option.text}
                  onChange={(event) => updateOption(stage.id, option.id, { text: event.target.value })}
                />
                <input
                  maxLength={SCENARIO_LIMITS.consequence}
                  placeholder="Consecuencia directa en la situación"
                  value={option.consequence}
                  onChange={(event) => updateOption(stage.id, option.id, { consequence: event.target.value })}
                />
                <textarea
                  rows={2}
                  maxLength={SCENARIO_LIMITS.feedback}
                  placeholder="Feedback formativo orientador"
                  value={option.feedback}
                  onChange={(event) => updateOption(stage.id, option.id, { feedback: event.target.value })}
                />
                <label className="radio-row">
                  <input
                    type="radio"
                    name={'recommended-' + stage.id}
                    checked={option.recommended}
                    onChange={() =>
                      onChange({
                        ...value,
                        stages: value.stages.map((item) =>
                          item.id === stage.id
                            ? {
                                ...item,
                                options: item.options.map((entry) => ({ ...entry, recommended: entry.id === option.id })),
                              }
                            : item,
                        ),
                      })
                    }
                  />{' '}
                  Opción pedagógicamente recomendada
                </label>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="text-button"
            onClick={() => addOption(stage.id)}
            disabled={stage.options.length >= SCENARIO_LIMITS.maxOptions}
          >
            ＋ Agregar opción
          </button>
        </div>
      ))}
      <label>
        Pista orientadora para el estudiante *
        <textarea
          rows={2}
          maxLength={SCENARIO_LIMITS.hint}
          value={value.hint}
          onChange={(event) => onChange({ ...value, hint: event.target.value })}
          placeholder="Se muestra tras confirmar las decisiones. Orienta la reflexión global sin delatar la recomendada."
        />
      </label>
      <label>
        Explicación privada docente (opcional)
        <textarea
          rows={2}
          maxLength={SCENARIO_LIMITS.explanation}
          value={value.explanation}
          onChange={(event) => onChange({ ...value, explanation: event.target.value })}
          placeholder="Fundamentación pedagógica y teórica de las opciones recomendadas. Solo para el docente y CSV."
        />
      </label>
    </section>
  )
}

function scenarioEditorToDefinition(prompt: string, value: ActivityEditorState['scenario']) {
  return {
    type: 'scenario' as const,
    id: 'editor',
    prompt,
    situation: value.situation,
    stages: value.stages,
    hint: value.hint,
    ...(value.explanation.trim() ? { explanation: value.explanation } : {}),
  }
}

function scenarioIssueMessage(path: string, message: string): string {
  const field: Record<string, string> = {
    prompt: 'Consigna general',
    situation: 'Situación contextualizada',
    stages: 'Etapas',
    hint: 'Pista orientadora',
    explanation: 'Explicación privada',
  }
  if (path.startsWith('stages[')) return message
  return (field[path] ?? path) + ': ' + message
}

function TrueFalseEditor({ value, onChange }: { value: ActivityEditorState['trueFalse']; onChange: (value: ActivityEditorState['trueFalse']) => void }) {
  const keyValue = value.correct === null ? '' : value.correct ? 'true' : 'false'
  return <section className="editor-section"><div className="editor-heading"><div><p className="eyebrow">EDITOR FALSO / VERDADERO</p><b>Afirmación, clave y orientación</b></div></div><label>Contexto o evidencia (opcional)<textarea rows={3} maxLength={TRUE_FALSE_LIMITS.context} value={value.context} onChange={(event) => onChange({ ...value, context: event.target.value })} placeholder="Fragmento, dato o situación que el estudiante debe interpretar." /></label><label>Afirmación<textarea rows={3} maxLength={TRUE_FALSE_LIMITS.statement} value={value.statement} onChange={(event) => onChange({ ...value, statement: event.target.value })} placeholder="Escribe una afirmación verificable." /></label><label>Respuesta esperada (obligatoria)<select value={keyValue} onChange={(event) => onChange({ ...value, correct: event.target.value === '' ? null : event.target.value === 'true' })}><option value="">— Elige la clave —</option><option value="true">Verdadero</option><option value="false">Falso</option></select></label><label>Pista orientadora para el estudiante<textarea rows={2} maxLength={TRUE_FALSE_LIMITS.hint} value={value.hint} onChange={(event) => onChange({ ...value, hint: event.target.value })} placeholder="Se muestra tras confirmar, igual si acierta o falla. No debe revelar si es verdadera o falsa." /></label><label>Explicación privada (opcional)<textarea rows={2} maxLength={TRUE_FALSE_LIMITS.explanation} value={value.explanation} onChange={(event) => onChange({ ...value, explanation: event.target.value })} placeholder="Justificación de la clave. Solo la ven el docente y el CSV." /></label><p className="editor-help">El estudiante ve el contexto y la afirmación. Tras confirmar ve solo la pista, sin saber si acertó. La clave y la explicación nunca se le muestran. Revisa que la pista no delate la respuesta.</p></section>
}

function trueFalseEditorToDefinition(value: ActivityEditorState['trueFalse']) {
  return { type: 'trueFalse' as const, id: 'editor', statement: value.statement, correct: value.correct ?? undefined, hint: value.hint, ...(value.context.trim() ? { context: value.context } : {}), ...(value.explanation.trim() ? { explanation: value.explanation } : {}) }
}

function trueFalseIssueMessage(path: string, message: string): string {
  const field: Record<string, string> = { statement: 'Afirmación', correct: 'Respuesta esperada', hint: 'Pista orientadora', context: 'Contexto', explanation: 'Explicación privada' }
  if (path === 'correct') return 'Elige la respuesta esperada (Verdadero o Falso) del falso/verdadero.'
  return (field[path] ?? path) + ': ' + message
}

function MatchingEditor({ value, onChange }: { value: ActivityEditorState['matching']; onChange: (value: ActivityEditorState['matching']) => void }) {
  const updatePair = (id: string, patch: Partial<MatchingPair>) => onChange({ ...value, pairs: value.pairs.map((pair) => pair.id === id ? { ...pair, ...patch } : pair) })
  const addPair = () => value.pairs.length < MATCHING_LIMITS.maxPairs ? onChange({ ...value, pairs: [...value.pairs, { id: makeEditorId('pair-'), left: '', right: '' }] }) : undefined
  const removePair = (id: string) => onChange({ ...value, pairs: value.pairs.length > MATCHING_LIMITS.minPairs ? value.pairs.filter((pair) => pair.id !== id) : value.pairs })
  return <section className="editor-section"><div className="editor-heading"><div><p className="eyebrow">EDITOR DE ASOCIACIÓN</p><b>Pares correctos y relación conceptual</b></div><button type="button" className="text-button" onClick={addPair} disabled={value.pairs.length >= MATCHING_LIMITS.maxPairs}>＋ Agregar par</button></div><label>Contexto o marco conceptual (opcional)<textarea rows={2} maxLength={MATCHING_LIMITS.context} value={value.context} onChange={(event) => onChange({ ...value, context: event.target.value })} placeholder="Situación, texto o referencia que orienta la relación entre las dos columnas." /></label><p className="editor-help">Define entre 2 y 6 pares únicos. El estudiante verá las dos columnas separadas (la derecha desordenada) y las enlazará tocando concepto y definición.</p>{value.pairs.map((pair, index) => <div className="form-grid editor-card" key={pair.id}><label>Idea {index + 1}<input maxLength={MATCHING_LIMITS.leftText} value={pair.left} onChange={(event) => updatePair(pair.id, { left: event.target.value })} placeholder="Concepto o actor" /></label><label>Se relaciona con<input maxLength={MATCHING_LIMITS.rightText} value={pair.right} onChange={(event) => updatePair(pair.id, { right: event.target.value })} placeholder="Definición o función" /><button type="button" className="remove-inline" onClick={() => removePair(pair.id)} disabled={value.pairs.length <= MATCHING_LIMITS.minPairs}>Eliminar fila</button></label></div>)}<label>Pista orientadora para el estudiante *<textarea rows={2} maxLength={MATCHING_LIMITS.hint} value={value.hint} onChange={(event) => onChange({ ...value, hint: event.target.value })} placeholder="Se muestra tras confirmar todos los pares, igual si acierta o falla. No debe revelar los enlaces." /></label><label>Explicación privada (opcional)<textarea rows={2} maxLength={MATCHING_LIMITS.explanation} value={value.explanation} onChange={(event) => onChange({ ...value, explanation: event.target.value })} placeholder="Justificación de las relaciones correctas. Solo la ven el docente y el CSV." /></label></section>
}

function matchingEditorToDefinition(prompt: string, value: ActivityEditorState['matching']) {
  return {
    type: 'matching' as const,
    id: 'editor',
    prompt,
    pairs: value.pairs,
    hint: value.hint,
    ...(value.context.trim() ? { context: value.context } : {}),
    ...(value.explanation.trim() ? { explanation: value.explanation } : {}),
  }
}

function matchingIssueMessage(path: string, message: string): string {
  const field: Record<string, string> = {
    prompt: 'Consigna general',
    pairs: 'Pares',
    hint: 'Pista orientadora',
    context: 'Contexto',
    explanation: 'Explicación privada',
  }
  if (path.startsWith('pairs[')) return message
  return (field[path] ?? path) + ': ' + message
}

function SortingEditor({ value, onChange }: { value: ActivityEditorState['sorting']; onChange: (value: ActivityEditorState['sorting']) => void }) {
  const updateItem = (id: string, patch: Partial<SortingItem>) => onChange({ ...value, items: value.items.map((item) => item.id === id ? { ...item, ...patch } : item) })
  const addItem = () => value.items.length < SORTING_LIMITS.maxItems ? onChange({ ...value, items: [...value.items, { id: makeEditorId('sort-'), label: '', category: value.categories[0] || '' }] }) : undefined
  const addCategory = () => value.categories.length < SORTING_LIMITS.maxCategories ? onChange({ ...value, categories: [...value.categories, ''] }) : undefined
  const removeCategory = (index: number) => {
    if (value.categories.length <= SORTING_LIMITS.minCategories) return
    const removed = value.categories[index]
    const nextCategories = value.categories.filter((_, idx) => idx !== index)
    const fallback = nextCategories.find(Boolean) ?? ''
    onChange({
      ...value,
      categories: nextCategories,
      items: value.items.map((item) => item.category === removed ? { ...item, category: fallback } : item),
    })
  }
  const removeItem = (id: string) => onChange({ ...value, items: value.items.length > SORTING_LIMITS.minItems ? value.items.filter((item) => item.id !== id) : value.items })
  const updateCategory = (index: number, next: string) => onChange({ ...value, categories: value.categories.map((category, categoryIndex) => categoryIndex === index ? next : category), items: value.items.map((item) => item.category === value.categories[index] ? { ...item, category: next } : item) })
  return <section className="editor-section"><div className="editor-heading"><div><p className="eyebrow">EDITOR DE CLASIFICACIÓN</p><b>Categorías y elementos</b></div><button type="button" className="text-button" onClick={addItem} disabled={value.items.length >= SORTING_LIMITS.maxItems}>＋ Agregar elemento</button></div><label>Contexto o criterio de análisis (opcional)<textarea rows={2} maxLength={SORTING_LIMITS.context} value={value.context} onChange={(event) => onChange({ ...value, context: event.target.value })} placeholder="Marco teórico o situación que explica bajo qué criterio deben clasificarse los elementos." /></label><p className="editor-help">Define entre 2 y 6 categorías únicas y asigna elementos en al menos dos categorías distintas. El estudiante verá las tarjetas desordenadas para arrastrar o tocar.</p><div className="category-editor"><div className="block-heading"><b>Categorías destino</b><button type="button" className="text-button" onClick={addCategory} disabled={value.categories.length >= SORTING_LIMITS.maxCategories}>＋ Agregar categoría</button></div>{value.categories.map((category, index) => <div className="repeatable-row" key={'category-' + index}><input maxLength={SORTING_LIMITS.categoryName} value={category} placeholder={'Categoría ' + (index + 1)} onChange={(event) => updateCategory(index, event.target.value)} /><button type="button" className="remove-button" onClick={() => removeCategory(index)} disabled={value.categories.length <= SORTING_LIMITS.minCategories}>×</button></div>)}</div><div className="editor-options">{value.items.map((item, index) => <div className="editor-option" key={item.id}><div className="editor-card-head"><b>{'Elemento ' + (index + 1)}</b><button type="button" className="remove-button" onClick={() => removeItem(item.id)} disabled={value.items.length <= SORTING_LIMITS.minItems}>×</button></div><div className="form-grid"><label>Texto<input maxLength={SORTING_LIMITS.itemLabel} value={item.label} onChange={(event) => updateItem(item.id, { label: event.target.value })} /></label><label>Categoría correcta<select value={item.category} onChange={(event) => updateItem(item.id, { category: event.target.value })}><option value="">— Selecciona categoría —</option>{value.categories.filter(Boolean).map((category) => <option key={category} value={category}>{category}</option>)}</select></label></div></div>)}</div><label>Pista orientadora para el estudiante *<textarea rows={2} maxLength={SORTING_LIMITS.hint} value={value.hint} onChange={(event) => onChange({ ...value, hint: event.target.value })} placeholder="Se muestra tras confirmar toda la clasificación, igual si acierta o falla. No debe revelar a qué categoría va cada elemento." /></label><label>Explicación privada (opcional)<textarea rows={2} maxLength={SORTING_LIMITS.explanation} value={value.explanation} onChange={(event) => onChange({ ...value, explanation: event.target.value })} placeholder="Justificación de la clasificación correcta. Solo la ven el docente y el CSV." /></label></section>
}

function sortingEditorToDefinition(prompt: string, value: ActivityEditorState['sorting']) {
  return {
    type: 'sorting' as const,
    id: 'editor',
    prompt,
    categories: value.categories,
    items: value.items,
    hint: value.hint,
    ...(value.context.trim() ? { context: value.context } : {}),
    ...(value.explanation.trim() ? { explanation: value.explanation } : {}),
  }
}

function sortingIssueMessage(path: string, message: string): string {
  const field: Record<string, string> = {
    prompt: 'Consigna general',
    categories: 'Categorías',
    items: 'Elementos',
    hint: 'Pista orientadora',
    context: 'Contexto',
    explanation: 'Explicación privada',
  }
  if (path.startsWith('categories[') || path.startsWith('items[')) return message
  if (path === 'items') return message
  return (field[path] ?? path) + ': ' + message
}

function OrderingEditor({ value, onChange }: { value: ActivityEditorState['ordering']; onChange: (value: ActivityEditorState['ordering']) => void }) {
  const updateStep = (index: number, next: string) => onChange({ ...value, steps: value.steps.map((step, stepIndex) => stepIndex === index ? next : step) })
  const addStep = () => value.steps.length < ORDERING_LIMITS.maxSteps ? onChange({ ...value, steps: [...value.steps, ''] }) : undefined
  const removeStep = (index: number) => onChange({ ...value, steps: value.steps.length > ORDERING_LIMITS.minSteps ? value.steps.filter((_, stepIndex) => stepIndex !== index) : value.steps })
  const moveStep = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= value.steps.length) return
    const nextSteps = [...value.steps]
    const tmp = nextSteps[index]
    nextSteps[index] = nextSteps[target]
    nextSteps[target] = tmp
    onChange({ ...value, steps: nextSteps })
  }
  return (
    <section className="editor-section">
      <div className="editor-heading">
        <div>
          <p className="eyebrow">EDITOR DE ORDENAMIENTO</p>
          <b>Secuencia correcta del proceso</b>
        </div>
        <button type="button" className="text-button" onClick={addStep} disabled={value.steps.length >= ORDERING_LIMITS.maxSteps}>
          ＋ Agregar paso
        </button>
      </div>
      <label>
        Contexto o situación del proceso (opcional)
        <textarea
          rows={2}
          maxLength={ORDERING_LIMITS.context}
          value={value.context}
          onChange={(event) => onChange({ ...value, context: event.target.value })}
          placeholder="Marco explicativo del proceso, caso práctico o experimento a secuenciar."
        />
      </label>
      <p className="editor-help">
        Escribe entre 3 y 8 pasos en el orden exacto y correcto. El estudiante los recibirá desordenados determinísticamente para ordenarlos mediante arrastre o flechas.
      </p>
      <div className="editor-options">
        {value.steps.map((step, index) => (
          <div className="repeatable-row editor-step" key={'step-' + index}>
            <span className="step-number">{index + 1}</span>
            <input
              maxLength={ORDERING_LIMITS.stepText}
              value={step}
              placeholder={`Describe el paso ${index + 1}`}
              onChange={(event) => updateStep(index, event.target.value)}
            />
            <div className="step-arrows">
              <button
                type="button"
                className="step-arrow-btn"
                disabled={index === 0}
                onClick={() => moveStep(index, -1)}
                title="Subir paso"
              >
                ↑
              </button>
              <button
                type="button"
                className="step-arrow-btn"
                disabled={index === value.steps.length - 1}
                onClick={() => moveStep(index, 1)}
                title="Bajar paso"
              >
                ↓
              </button>
            </div>
            <button
              type="button"
              className="remove-button"
              onClick={() => removeStep(index)}
              disabled={value.steps.length <= ORDERING_LIMITS.minSteps}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <label>
        Pista orientadora para el estudiante *
        <textarea
          rows={2}
          maxLength={ORDERING_LIMITS.hint}
          value={value.hint}
          onChange={(event) => onChange({ ...value, hint: event.target.value })}
          placeholder="Se muestra tras confirmar la secuencia, igual si acierta o falla. No debe revelar las posiciones correctas."
        />
      </label>
      <label>
        Explicación privada (opcional)
        <textarea
          rows={2}
          maxLength={ORDERING_LIMITS.explanation}
          value={value.explanation}
          onChange={(event) => onChange({ ...value, explanation: event.target.value })}
          placeholder="Justificación de la secuencia correcta. Solo la ven el docente y el CSV."
        />
      </label>
    </section>
  )
}

function orderingEditorToDefinition(prompt: string, value: ActivityEditorState['ordering']) {
  return {
    type: 'ordering' as const,
    id: 'editor',
    prompt,
    steps: value.steps,
    hint: value.hint,
    ...(value.context.trim() ? { context: value.context } : {}),
    ...(value.explanation.trim() ? { explanation: value.explanation } : {}),
  }
}

function orderingIssueMessage(path: string, message: string): string {
  const field: Record<string, string> = {
    prompt: 'Consigna general',
    steps: 'Pasos',
    hint: 'Pista orientadora',
    context: 'Contexto',
    explanation: 'Explicación privada',
  }
  if (path.startsWith('steps[')) return message
  return (field[path] ?? path) + ': ' + message
}

function SingleChoiceEditor({ value, onChange }: { value: ActivityEditorState['singleChoice']; onChange: (value: ActivityEditorState['singleChoice']) => void }) {
  const updateOption = (id: string, patch: Partial<ChoiceOption>) => onChange({ ...value, options: value.options.map((option) => option.id === id ? { ...option, ...patch } : option) })
  const addOption = () => value.options.length < SINGLE_CHOICE_LIMITS.maxOptions ? onChange({ ...value, options: [...value.options, { id: makeEditorId('choice-'), label: '', correct: false }] }) : undefined
  const removeOption = (id: string) => onChange({ ...value, options: value.options.length > SINGLE_CHOICE_LIMITS.minOptions ? value.options.filter((option) => option.id !== id) : value.options })
  return <section className="editor-section"><div className="editor-heading"><div><p className="eyebrow">EDITOR DE SELECCIÓN MÚLTIPLE</p><b>Opciones con una sola respuesta correcta</b></div><button type="button" className="text-button" onClick={addOption} disabled={value.options.length >= SINGLE_CHOICE_LIMITS.maxOptions}>＋ Agregar opción</button></div><label>Contexto o caso (opcional)<textarea rows={2} maxLength={SINGLE_CHOICE_LIMITS.context} value={value.context} onChange={(event) => onChange({ ...value, context: event.target.value })} placeholder="Situación, dato o fragmento previo que el estudiante debe analizar antes de elegir." /></label><p className="editor-help">Define entre 2 y 6 opciones distintas y marca explícitamente cuál es la única opción correcta.</p><div className="editor-options">{value.options.map((option, index) => <div className="editor-option choice-editor" key={option.id}><div className="editor-card-head"><b>{'Opción ' + (index + 1)}</b><button type="button" className="remove-button" onClick={() => removeOption(option.id)} disabled={value.options.length <= SINGLE_CHOICE_LIMITS.minOptions}>×</button></div><div className="choice-line"><input maxLength={SINGLE_CHOICE_LIMITS.optionLabel} value={option.label} onChange={(event) => updateOption(option.id, { label: event.target.value })} placeholder="Texto de la opción" /><label className="radio-row"><input type="radio" name="single-choice-correct" checked={option.correct} onChange={() => onChange({ ...value, options: value.options.map((item) => ({ ...item, correct: item.id === option.id })) })} /> Correcta</label></div></div>)}</div><label>Pista orientadora para el estudiante *<textarea rows={2} maxLength={SINGLE_CHOICE_LIMITS.hint} value={value.hint} onChange={(event) => onChange({ ...value, hint: event.target.value })} placeholder="Se muestra tras confirmar, igual si acierta o falla. No debe revelar cuál opción es la correcta." /></label><label>Explicación privada (opcional)<textarea rows={2} maxLength={SINGLE_CHOICE_LIMITS.explanation} value={value.explanation} onChange={(event) => onChange({ ...value, explanation: event.target.value })} placeholder="Justificación de la opción correcta. Solo la ven el docente y el CSV." /></label><p className="editor-help">El estudiante ve el contexto, la pregunta y las opciones sin saber cuál es la correcta. Tras confirmar recibe únicamente la pista orientadora.</p></section>
}

function singleChoiceEditorToDefinition(prompt: string, value: ActivityEditorState['singleChoice']) {
  return {
    type: 'singleChoice' as const,
    id: 'editor',
    prompt,
    options: value.options,
    hint: value.hint,
    ...(value.context.trim() ? { context: value.context } : {}),
    ...(value.explanation.trim() ? { explanation: value.explanation } : {}),
  }
}

function singleChoiceIssueMessage(path: string, message: string): string {
  const field: Record<string, string> = {
    prompt: 'Consigna general',
    options: 'Opciones',
    correct: 'Opción correcta',
    hint: 'Pista orientadora',
    context: 'Contexto',
    explanation: 'Explicación privada',
  }
  if (path === 'correct') return message
  if (path.startsWith('options[')) return message
  return (field[path] ?? path) + ': ' + message
}

function vennDiagramEditorToDefinition(prompt: string, value: ActivityEditorState['vennDiagram']) {
  return {
    type: 'vennDiagram' as const,
    id: 'editor',
    prompt,
    setA: value.setA,
    setB: value.setB,
    intersectionLabel: value.intersectionLabel,
    items: value.items,
    hint: value.hint,
    ...(value.context.trim() ? { context: value.context } : {}),
    ...(value.explanation.trim() ? { explanation: value.explanation } : {}),
  }
}

function vennDiagramIssueMessage(path: string, message: string): string {
  const field: Record<string, string> = {
    prompt: 'Consigna general',
    setA: 'Nombre del Conjunto A',
    setB: 'Nombre del Conjunto B',
    intersectionLabel: 'Etiqueta de Intersección',
    items: 'Elementos del diagrama',
    hint: 'Pista orientadora',
    context: 'Contexto',
    explanation: 'Explicación privada',
  }
  if (path.startsWith('items[')) return message
  return (field[path] ?? path) + ': ' + message
}

function VennDiagramEditor({
  value,
  onChange,
}: {
  value: ActivityEditorState['vennDiagram']
  onChange: (value: ActivityEditorState['vennDiagram']) => void
}) {
  const updateItem = (id: string, patch: Partial<VennItem>) => {
    onChange({
      ...value,
      items: value.items.map((it: VennItem) => (it.id === id ? { ...it, ...patch } : it)),
    })
  }

  const addItem = () => {
    if (value.items.length >= VENN_DIAGRAM_LIMITS.maxItems) return
    const nextZone: VennZone = value.items.length % 3 === 0 ? 'left' : value.items.length % 3 === 1 ? 'both' : 'right'
    onChange({
      ...value,
      items: [
        ...value.items,
        { id: makeEditorId('vitem-'), label: '', zone: nextZone },
      ],
    })
  }

  const removeItem = (id: string) => {
    if (value.items.length <= VENN_DIAGRAM_LIMITS.minItems) return
    onChange({
      ...value,
      items: value.items.filter((it: VennItem) => it.id !== id),
    })
  }

  const countLeft = value.items.filter((it: VennItem) => it.zone === 'left').length
  const countBoth = value.items.filter((it: VennItem) => it.zone === 'both').length
  const countRight = value.items.filter((it: VennItem) => it.zone === 'right').length

  return (
    <section className="editor-section">
      <div className="editor-heading">
        <div>
          <p className="eyebrow">EDITOR DE DIAGRAMA DE VENN</p>
          <b>Comparación y contraste con intersección central</b>
        </div>
        <button
          type="button"
          className="text-button"
          onClick={addItem}
          disabled={value.items.length >= VENN_DIAGRAM_LIMITS.maxItems}
        >
          ＋ Agregar concepto
        </button>
      </div>

      <label>
        Contexto o presentación del caso (opcional)
        <textarea
          rows={2}
          maxLength={300}
          value={value.context}
          onChange={(e) => onChange({ ...value, context: e.target.value })}
          placeholder="Ej: Análisis comparativo entre células procariotas y eucariotas en el taller de microbiología."
        />
      </label>

      <div className="form-grid">
        <label>
          Nombre del Conjunto A (Izquierda) *
          <input
            maxLength={VENN_DIAGRAM_LIMITS.maxSetNameLength}
            value={value.setA}
            onChange={(e) => onChange({ ...value, setA: e.target.value })}
            placeholder="Ej: Célula Animal"
          />
        </label>
        <label>
          Nombre del Conjunto B (Derecha) *
          <input
            maxLength={VENN_DIAGRAM_LIMITS.maxSetNameLength}
            value={value.setB}
            onChange={(e) => onChange({ ...value, setB: e.target.value })}
            placeholder="Ej: Célula Vegetal"
          />
        </label>
      </div>

      <label>
        Etiqueta de la Intersección (opcional)
        <input
          maxLength={VENN_DIAGRAM_LIMITS.maxSetNameLength}
          value={value.intersectionLabel}
          onChange={(e) => onChange({ ...value, intersectionLabel: e.target.value })}
          placeholder="Ambos / Compartido"
        />
      </label>

      <div className="venn-editor-balance-bar">
        <b>Distribución de elementos:</b>
        <span className={`badge-pill ${countLeft > 0 ? 'badge-ok' : 'badge-warn'}`}>
          {value.setA || 'Conjunto A'}: {countLeft}
        </span>
        <span className={`badge-pill ${countBoth > 0 ? 'badge-ok' : 'badge-warn'}`}>
          {value.intersectionLabel || 'Ambos'}: {countBoth}
        </span>
        <span className={`badge-pill ${countRight > 0 ? 'badge-ok' : 'badge-warn'}`}>
          {value.setB || 'Conjunto B'}: {countRight}
        </span>
      </div>

      <p className="editor-help">
        Define entre 3 y 8 elementos. Es obligatorio asignar al menos un elemento a la intersección ("Ambos") y al menos uno a las zonas exclusivas.
      </p>

      <div className="editor-options">
        {value.items.map((item: VennItem, index: number) => (
          <div className="editor-option venn-item-editor" key={item.id}>
            <div className="editor-card-head">
              <b>Elemento {index + 1}</b>
              <button
                type="button"
                className="remove-button"
                onClick={() => removeItem(item.id)}
                disabled={value.items.length <= VENN_DIAGRAM_LIMITS.minItems}
                aria-label="Eliminar elemento"
              >
                ×
              </button>
            </div>
            <div className="venn-item-line">
              <input
                maxLength={VENN_DIAGRAM_LIMITS.maxItemLabelLength}
                value={item.label}
                onChange={(e) => updateItem(item.id, { label: e.target.value })}
                placeholder="Texto o rasgo del elemento"
              />
              <div className="venn-zone-selector">
                <button
                  type="button"
                  className={`venn-zone-btn ${item.zone === 'left' ? 'is-active-left' : ''}`}
                  onClick={() => updateItem(item.id, { zone: 'left' })}
                >
                  Solo {value.setA || 'A'}
                </button>
                <button
                  type="button"
                  className={`venn-zone-btn ${item.zone === 'both' ? 'is-active-both' : ''}`}
                  onClick={() => updateItem(item.id, { zone: 'both' })}
                >
                  {value.intersectionLabel || 'Ambos'}
                </button>
                <button
                  type="button"
                  className={`venn-zone-btn ${item.zone === 'right' ? 'is-active-right' : ''}`}
                  onClick={() => updateItem(item.id, { zone: 'right' })}
                >
                  Solo {value.setB || 'B'}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <label>
        Pista orientadora para el estudiante *
        <textarea
          rows={2}
          maxLength={VENN_DIAGRAM_LIMITS.maxHintLength}
          value={value.hint}
          onChange={(e) => onChange({ ...value, hint: e.target.value })}
          placeholder="Pista pedagógica que induce a la reflexión sin decir la clave directamente."
        />
      </label>

      <label>
        Explicación privada del docente (opcional)
        <textarea
          rows={2}
          maxLength={VENN_DIAGRAM_LIMITS.maxExplanationLength}
          value={value.explanation}
          onChange={(e) => onChange({ ...value, explanation: e.target.value })}
          placeholder="Fundamentación académica de las diferencias y semejanzas. Solo visible en reportes docentes y CSV."
        />
      </label>
    </section>
  )
}

function shortAnswerEditorToDefinition(prompt: string, value: ActivityEditorState['shortAnswer']) {
  return {
    type: 'shortAnswer' as const,
    id: 'editor',
    prompt,
    acceptedAnswers: value.acceptedAnswers,
    caseSensitive: value.caseSensitive,
    ignoreAccents: value.ignoreAccents,
    placeholder: value.placeholder,
    hint: value.hint,
    ...(value.context.trim() ? { context: value.context } : {}),
    ...(value.explanation.trim() ? { explanation: value.explanation } : {}),
  }
}

function ShortAnswerEditor({
  value,
  onChange,
}: {
  value: ActivityEditorState['shortAnswer']
  onChange: (value: ActivityEditorState['shortAnswer']) => void
}) {
  const updateAnswer = (index: number, text: string) => {
    const updated = [...value.acceptedAnswers]
    updated[index] = text
    onChange({ ...value, acceptedAnswers: updated })
  }

  const addAnswer = () => {
    if (value.acceptedAnswers.length >= SHORT_ANSWER_LIMITS.maxAcceptedAnswers) return
    onChange({ ...value, acceptedAnswers: [...value.acceptedAnswers, ''] })
  }

  const removeAnswer = (index: number) => {
    if (value.acceptedAnswers.length <= SHORT_ANSWER_LIMITS.minAcceptedAnswers) return
    onChange({ ...value, acceptedAnswers: value.acceptedAnswers.filter((_, i) => i !== index) })
  }

  return (
    <section className="editor-section">
      <div className="editor-heading">
        <div>
          <p className="eyebrow">EDITOR DE RESPUESTA CORTA CONCEPTUAL</p>
          <b>Evocación directa desde la memoria sin opciones visibles</b>
        </div>
        <button
          type="button"
          className="text-button"
          onClick={addAnswer}
          disabled={value.acceptedAnswers.length >= SHORT_ANSWER_LIMITS.maxAcceptedAnswers}
        >
          ＋ Agregar sinónimo o variante
        </button>
      </div>

      <label>
        Contexto o situación previa (opcional)
        <textarea
          rows={2}
          maxLength={300}
          value={value.context}
          onChange={(e) => onChange({ ...value, context: e.target.value })}
          placeholder="Situación previa, fragmento o caso que contextualiza la pregunta."
        />
      </label>

      <div className="form-grid">
        <label>
          Texto de ayuda en el campo (placeholder)
          <input
            value={value.placeholder}
            onChange={(e) => onChange({ ...value, placeholder: e.target.value })}
            placeholder="Ej: Escribe aquí el nombre del orgánulo..."
          />
        </label>
      </div>

      <div className="short-answer-tolerances">
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={value.ignoreAccents}
            onChange={(e) => onChange({ ...value, ignoreAccents: e.target.checked })}
          />
          <b>Tolerar tildes</b> (recomendado: acepta "celula" tanto como "célula")
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={value.caseSensitive}
            onChange={(e) => onChange({ ...value, caseSensitive: e.target.checked })}
          />
          <b>Distinguir mayúsculas / minúsculas</b> (solo si es una sigla como ADN o símbolo químico)
        </label>
      </div>

      <p className="editor-help">
        Define entre 1 y 6 respuestas o variantes correctas. Si el estudiante escribe cualquiera de ellas, se considerará acierto.
      </p>

      <div className="editor-options">
        {value.acceptedAnswers.map((ans: string, index: number) => (
          <div className="editor-option short-answer-item-editor" key={index}>
            <div className="editor-card-head">
              <b>{index === 0 ? 'Respuesta canónica (principal) *' : `Variante / Sinónimo aceptado #${index + 1}`}</b>
              <button
                type="button"
                className="remove-button"
                onClick={() => removeAnswer(index)}
                disabled={value.acceptedAnswers.length <= SHORT_ANSWER_LIMITS.minAcceptedAnswers}
                aria-label="Eliminar variante"
              >
                ×
              </button>
            </div>
            <input
              maxLength={SHORT_ANSWER_LIMITS.maxAnswerLength}
              value={ans}
              onChange={(e) => updateAnswer(index, e.target.value)}
              placeholder={index === 0 ? "Ej: Mitocondria" : "Ej: Las mitocondrias"}
            />
          </div>
        ))}
      </div>

      <label>
        Pista orientadora para el estudiante *
        <textarea
          rows={2}
          maxLength={SHORT_ANSWER_LIMITS.maxHintLength}
          value={value.hint}
          onChange={(e) => onChange({ ...value, hint: e.target.value })}
          placeholder="Pista formativa que induce a la reflexión sin decir directamente la palabra clave."
        />
      </label>

      <label>
        Explicación privada del docente (opcional)
        <textarea
          rows={2}
          maxLength={SHORT_ANSWER_LIMITS.maxExplanationLength}
          value={value.explanation}
          onChange={(e) => onChange({ ...value, explanation: e.target.value })}
          placeholder="Justificación del concepto. Solo visible en reportes docentes y CSV."
        />
      </label>
    </section>
  )
}

function SpecificActivityEditor({ type, value, onChange }: { type: ActivityType; value: ActivityEditorState; onChange: (value: ActivityEditorState) => void }) {
  if (type === 'trueFalse') return <TrueFalseEditor value={value.trueFalse} onChange={(trueFalse) => onChange({ ...value, trueFalse })} />
  if (type === 'singleChoice') return <SingleChoiceEditor value={value.singleChoice} onChange={(singleChoice) => onChange({ ...value, singleChoice })} />
  if (type === 'multiSelect') return <MultiSelectEditor value={value.multiSelect} onChange={(multiSelect) => onChange({ ...value, multiSelect })} />
  if (type === 'fillBlanks') return <FillBlanksEditor value={value.fillBlanks} onChange={(fillBlanks) => onChange({ ...value, fillBlanks })} />
  if (type === 'spotError') return <SpotErrorEditor value={value.spotError} onChange={(spotError) => onChange({ ...value, spotError })} />
  if (type === 'markWords') return <MarkWordsEditor value={value.markWords} onChange={(markWords) => onChange({ ...value, markWords })} />
  if (type === 'gridCheck') return <GridCheckEditor value={value.gridCheck} onChange={(gridCheck) => onChange({ ...value, gridCheck })} />
  if (type === 'matching') return <MatchingEditor value={value.matching} onChange={(matching) => onChange({ ...value, matching })} />
  if (type === 'sorting') return <SortingEditor value={value.sorting} onChange={(sorting) => onChange({ ...value, sorting })} />
  if (type === 'ordering') return <OrderingEditor value={value.ordering} onChange={(ordering) => onChange({ ...value, ordering })} />
  if (type === 'vennDiagram') return <VennDiagramEditor value={value.vennDiagram} onChange={(vennDiagram) => onChange({ ...value, vennDiagram })} />
  if (type === 'shortAnswer') return <ShortAnswerEditor value={value.shortAnswer} onChange={(shortAnswer) => onChange({ ...value, shortAnswer })} />
  return <ScenarioEditor value={value.scenario} onChange={(scenario) => onChange({ ...value, scenario })} />
}

function MultiSelectEditor({
  value,
  onChange,
}: {
  value: ActivityEditorState['multiSelect']
  onChange: (value: ActivityEditorState['multiSelect']) => void
}) {
  const updateOption = (id: string, patch: Partial<ChoiceOption>) =>
    onChange({
      ...value,
      options: value.options.map((opt) => (opt.id === id ? { ...opt, ...patch } : opt)),
    })

  const addOption = () => {
    if (value.options.length >= MULTI_SELECT_LIMITS.maxOptions) return
    onChange({
      ...value,
      options: [
        ...value.options,
        { id: makeEditorId('ms-'), label: '', correct: false },
      ],
    })
  }

  const removeOption = (id: string) => {
    if (value.options.length <= MULTI_SELECT_LIMITS.minOptions) return
    onChange({
      ...value,
      options: value.options.filter((opt) => opt.id !== id),
    })
  }

  const correctCount = value.options.filter((opt) => opt.correct).length

  return (
    <section className="editor-section">
      <div className="editor-heading">
        <div>
          <p className="eyebrow">EDITOR DE SELECCIÓN MÚLTIPLE</p>
          <b>Múltiples opciones correctas y distractores</b>
        </div>
        <button
          type="button"
          className="text-button"
          onClick={addOption}
          disabled={value.options.length >= MULTI_SELECT_LIMITS.maxOptions}
        >
          ＋ Agregar opción
        </button>
      </div>

      <label>
        Contexto o situación del caso (opcional)
        <textarea
          rows={2}
          maxLength={MULTI_SELECT_LIMITS.context}
          value={value.context}
          onChange={(e) => onChange({ ...value, context: e.target.value })}
          placeholder="Marco contextual o caso previo que el estudiante debe analizar antes de responder."
        />
      </label>

      <div className="editor-help" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span>Define entre 3 y 6 opciones. Marca al menos dos como correctas y deja al menos un distractor.</span>
        <span className={`badge-pill ${correctCount >= MULTI_SELECT_LIMITS.minCorrect ? 'badge-ok' : 'badge-warn'}`}>
          {correctCount} de {value.options.length} correctas
        </span>
      </div>

      <div className="editor-options">
        {value.options.map((option, index) => (
          <div className="editor-option choice-editor" key={option.id}>
            <div className="editor-card-head">
              <b>Opción {index + 1}</b>
              <button
                type="button"
                className="remove-button"
                onClick={() => removeOption(option.id)}
                disabled={value.options.length <= MULTI_SELECT_LIMITS.minOptions}
                aria-label="Eliminar opción"
              >
                ×
              </button>
            </div>
            <div className="choice-line">
              <input
                maxLength={MULTI_SELECT_LIMITS.optionLabel}
                value={option.label}
                onChange={(e) => updateOption(option.id, { label: e.target.value })}
                placeholder={`Texto de la opción ${index + 1}`}
              />
              <label className="checkbox-row" style={{ minWidth: '110px' }}>
                <input
                  type="checkbox"
                  checked={option.correct}
                  onChange={(e) => updateOption(option.id, { correct: e.target.checked })}
                />
                <b>{option.correct ? '✓ Correcta' : 'Distractor'}</b>
              </label>
            </div>
          </div>
        ))}
      </div>

      <label>
        Pista orientadora para el estudiante *
        <textarea
          rows={2}
          maxLength={MULTI_SELECT_LIMITS.hint}
          value={value.hint}
          onChange={(e) => onChange({ ...value, hint: e.target.value })}
          placeholder="Pista pedagógica que induce a la reflexión sin decir cuántas ni cuáles son correctas."
        />
      </label>

      <label>
        Explicación privada del docente (opcional)
        <textarea
          rows={2}
          maxLength={MULTI_SELECT_LIMITS.explanation}
          value={value.explanation}
          onChange={(e) => onChange({ ...value, explanation: e.target.value })}
          placeholder="Fundamentación de las opciones correctas y análisis de distractores. Solo visible en reportes docentes y CSV."
        />
      </label>
    </section>
  )
}

function FillBlanksEditor({
  value,
  onChange,
}: {
  value: ActivityEditorState['fillBlanks']
  onChange: (value: ActivityEditorState['fillBlanks']) => void
}) {
  const updateBlankAnswer = (index: number, answer: string) => {
    const next = [...value.blanks]
    if (next[index]) next[index] = { ...next[index], answer }
    onChange({ ...value, blanks: next })
  }

  const addDistractor = () => {
    if (value.distractors.length >= FILL_BLANKS_LIMITS.maxDistractors) return
    onChange({ ...value, distractors: [...value.distractors, ''] })
  }

  const updateDistractor = (index: number, text: string) => {
    const next = [...value.distractors]
    next[index] = text
    onChange({ ...value, distractors: next })
  }

  const removeDistractor = (index: number) => {
    if (value.distractors.length <= FILL_BLANKS_LIMITS.minDistractors) return
    onChange({ ...value, distractors: value.distractors.filter((_, i) => i !== index) })
  }

  const syncBlanksFromText = () => {
    const matches = Array.from(value.textWithBlanks.matchAll(/\{\{(\d+)\}\}/g))
    const uniqueIds = Array.from(new Set(matches.map((m) => m[1])))
    if (uniqueIds.length === 0) return
    const currentMap = new Map(value.blanks.map((b, i) => [String(i + 1), b.answer]))
    const newBlanks = uniqueIds.slice(0, FILL_BLANKS_LIMITS.maxBlanks).map((id) => ({
      id: makeEditorId('blank-'),
      answer: currentMap.get(id) || '',
    }))
    onChange({ ...value, blanks: newBlanks })
  }

  return (
    <section className="editor-section">
      <div className="editor-heading">
        <div>
          <p className="eyebrow">EDITOR DE COMPLETAR ESPACIOS</p>
          <b>Texto con marcadores y banco de fichas</b>
        </div>
      </div>

      <label>
        Contexto del enunciado o situación (opcional)
        <textarea
          rows={2}
          maxLength={FILL_BLANKS_LIMITS.context}
          value={value.context}
          onChange={(e) => onChange({ ...value, context: e.target.value })}
          placeholder="Marco explicativo o instrucciones contextuales."
        />
      </label>

      <label>
        Párrafo con marcadores de huecos *
        <textarea
          rows={3}
          maxLength={FILL_BLANKS_LIMITS.textWithBlanks}
          value={value.textWithBlanks}
          onChange={(e) => onChange({ ...value, textWithBlanks: e.target.value })}
          placeholder="Escribe el texto usando {{1}}, {{2}}... donde quieras ubicar los espacios. Ej: La {{1}} disminuye residuos y la {{2}} alarga la vida útil."
        />
      </label>
      <div style={{ marginBottom: '12px' }}>
        <button type="button" className="outline-button btn-small" onClick={syncBlanksFromText}>
          🔄 Sincronizar ranuras con el texto
        </button>
      </div>

      <div className="editor-heading">
        <div>
          <b>Respuestas correctas para cada ranura</b>
          <p className="editor-help" style={{ margin: 0 }}>Cada hueco numerado debe tener su término exacto correspondiente.</p>
        </div>
      </div>

      <div className="editor-options">
        {value.blanks.map((blank, index) => (
          <div className="editor-option choice-editor" key={blank.id || index}>
            <div className="editor-card-head">
              <b>Ranura {`{{${index + 1}}}`} *</b>
            </div>
            <input
              maxLength={FILL_BLANKS_LIMITS.wordLabel}
              value={blank.answer}
              onChange={(e) => updateBlankAnswer(index, e.target.value)}
              placeholder={`Término exacto para el espacio {{${index + 1}}}`}
            />
          </div>
        ))}
      </div>

      <div className="editor-heading" style={{ marginTop: '16px' }}>
        <div>
          <b>Palabras distractoras adicionales</b>
          <p className="editor-help" style={{ margin: 0 }}>Se mezclan en el banco de fichas del alumno (mínimo 1, máximo 6).</p>
        </div>
        <button
          type="button"
          className="text-button"
          onClick={addDistractor}
          disabled={value.distractors.length >= FILL_BLANKS_LIMITS.maxDistractors}
        >
          ＋ Agregar distractor
        </button>
      </div>

      <div className="editor-options">
        {value.distractors.map((dist, index) => (
          <div className="editor-option choice-editor" key={index}>
            <div className="editor-card-head">
              <b>Distractor {index + 1} *</b>
              <button
                type="button"
                className="remove-button"
                onClick={() => removeDistractor(index)}
                disabled={value.distractors.length <= FILL_BLANKS_LIMITS.minDistractors}
                aria-label="Eliminar distractor"
              >
                ×
              </button>
            </div>
            <input
              maxLength={FILL_BLANKS_LIMITS.wordLabel}
              value={dist}
              onChange={(e) => updateDistractor(index, e.target.value)}
              placeholder={`Palabra o término distractor #${index + 1}`}
            />
          </div>
        ))}
      </div>

      <label>
        Pista orientadora para el estudiante *
        <textarea
          rows={2}
          maxLength={FILL_BLANKS_LIMITS.hint}
          value={value.hint}
          onChange={(e) => onChange({ ...value, hint: e.target.value })}
          placeholder="Pista formativa que induce a la reflexión sin decir cuál ficha va en cada hueco."
        />
      </label>

      <label>
        Explicación privada del docente (opcional)
        <textarea
          rows={2}
          maxLength={FILL_BLANKS_LIMITS.explanation}
          value={value.explanation}
          onChange={(e) => onChange({ ...value, explanation: e.target.value })}
          placeholder="Fundamentación de las respuestas. Solo visible en reportes docentes y CSV."
        />
      </label>
    </section>
  )
}

function SpotErrorEditor({
  value,
  onChange,
}: {
  value: ActivityEditorState['spotError']
  onChange: (value: ActivityEditorState['spotError']) => void
}) {
  const updateSegment = (id: string, patch: Partial<ActivityEditorState['spotError']['segments'][0]>) =>
    onChange({
      ...value,
      segments: value.segments.map((seg) => (seg.id === id ? { ...seg, ...patch } : seg)),
    })

  const setHasError = (id: string) => {
    onChange({
      ...value,
      segments: value.segments.map((seg) => ({ ...seg, hasError: seg.id === id })),
    })
  }

  const addSegment = () => {
    if (value.segments.length >= SPOT_ERROR_LIMITS.maxSegments) return
    onChange({
      ...value,
      segments: [
        ...value.segments,
        { id: makeEditorId('seg-'), text: '', hasError: false },
      ],
    })
  }

  const removeSegment = (id: string) => {
    if (value.segments.length <= SPOT_ERROR_LIMITS.minSegments) return
    const next = value.segments.filter((seg) => seg.id !== id)
    if (!next.some((seg) => seg.hasError) && next.length > 0) {
      next[0].hasError = true
    }
    onChange({ ...value, segments: next })
  }

  return (
    <section className="editor-section">
      <div className="editor-heading">
        <div>
          <p className="eyebrow">EDITOR DE DETECCIÓN DEL ERROR</p>
          <b>Fragmentos analíticos donde exactamente uno contiene el error</b>
        </div>
        <button
          type="button"
          className="text-button"
          onClick={addSegment}
          disabled={value.segments.length >= SPOT_ERROR_LIMITS.maxSegments}
        >
          ＋ Agregar fragmento
        </button>
      </div>

      <label>
        Contexto o presentación del caso (opcional)
        <textarea
          rows={2}
          maxLength={SPOT_ERROR_LIMITS.context}
          value={value.context}
          onChange={(e) => onChange({ ...value, context: e.target.value })}
          placeholder="Marco de referencia o procedimiento a auditar."
        />
      </label>

      <p className="editor-help">
        Configura entre 3 y 6 fragmentos. Marca con el botón de radio exactamente aquel que contiene el error conceptual o procedimental.
      </p>

      <div className="editor-options">
        {value.segments.map((seg, index) => (
          <div className={`editor-option choice-editor ${seg.hasError ? 'chosen' : ''}`} key={seg.id}>
            <div className="editor-card-head">
              <b>Fragmento {String.fromCharCode(65 + index)}</b>
              <button
                type="button"
                className="remove-button"
                onClick={() => removeSegment(seg.id)}
                disabled={value.segments.length <= SPOT_ERROR_LIMITS.minSegments}
                aria-label="Eliminar fragmento"
              >
                ×
              </button>
            </div>
            <div className="choice-line">
              <input
                maxLength={SPOT_ERROR_LIMITS.segmentText}
                value={seg.text}
                onChange={(e) => updateSegment(seg.id, { text: e.target.value })}
                placeholder={`Enunciado del fragmento ${String.fromCharCode(65 + index)}`}
              />
              <label className="radio-row" style={{ minWidth: '135px' }}>
                <input
                  type="radio"
                  name="spot-error-target"
                  checked={seg.hasError}
                  onChange={() => setHasError(seg.id)}
                />
                <b style={{ color: seg.hasError ? '#b45309' : 'inherit' }}>
                  {seg.hasError ? '⚡ Tiene el error' : 'Es correcto'}
                </b>
              </label>
            </div>
          </div>
        ))}
      </div>

      <label>
        Corrección pedagógica del error (opcional)
        <textarea
          rows={2}
          maxLength={SPOT_ERROR_LIMITS.correction}
          value={value.correction}
          onChange={(e) => onChange({ ...value, correction: e.target.value })}
          placeholder="Explica cómo debería redactarse correctamente el enunciado erróneo."
        />
      </label>

      <label>
        Pista orientadora para el estudiante *
        <textarea
          rows={2}
          maxLength={SPOT_ERROR_LIMITS.hint}
          value={value.hint}
          onChange={(e) => onChange({ ...value, hint: e.target.value })}
          placeholder="Pista pedagógica que induce a la revisión reflexiva sin decir directamente cuál fragmento es el erróneo."
        />
      </label>

      <label>
        Explicación privada del docente (opcional)
        <textarea
          rows={2}
          maxLength={SPOT_ERROR_LIMITS.explanation}
          value={value.explanation}
          onChange={(e) => onChange({ ...value, explanation: e.target.value })}
          placeholder="Fundamentación académica del error. Solo visible en reportes docentes y CSV."
        />
      </label>
    </section>
  )
}

function MarkWordsEditor({
  value,
  onChange,
}: {
  value: ActivityEditorState['markWords']
  onChange: (value: ActivityEditorState['markWords']) => void
}) {
  const parsed = parseMarkWordsText(value.text)
  const correctTokens = parsed.tokens.filter((t) => t.correct)
  const distractorTokens = parsed.tokens.filter((t) => !t.correct)

  return (
    <section className="editor-section">
      <div className="editor-heading">
        <div>
          <p className="eyebrow">EDITOR DE MARCAR PALABRAS EN EL TEXTO</p>
          <b>Párrafo interactivo con términos resaltables con un toque</b>
        </div>
      </div>

      <label>
        Contexto o marco conceptual (opcional)
        <textarea
          rows={2}
          maxLength={MARK_WORDS_LIMITS.context}
          value={value.context}
          onChange={(e) => onChange({ ...value, context: e.target.value })}
          placeholder="Marco de referencia o instrucciones específicas para la lectura."
        />
      </label>

      <label>
        Texto del párrafo con marcas de términos [palabra*] o [palabra] *
        <textarea
          rows={4}
          maxLength={MARK_WORDS_LIMITS.text}
          value={value.text}
          onChange={(e) => onChange({ ...value, text: e.target.value })}
          placeholder="Encierra entre corchetes los términos interactivos: agrega asterisco para respuestas correctas [término*] y sin asterisco para distractores [término]."
        />
      </label>

      <div className="admin-notice" style={{ margin: '8px 0 16px' }}>
        <span>ℹ</span>
        <div>
          <b>Sintaxis amigable:</b>
          <p>
            Usa <code>[palabra*]</code> para palabras clave que el alumno debe marcar y <code>[palabra]</code> para términos distractores que no debe marcar.
          </p>
        </div>
      </div>

      <div className="venn-editor-balance-bar">
        <b>Términos interactivos detectados:</b>
        <span className={`badge-pill ${correctTokens.length >= MARK_WORDS_LIMITS.minCorrect ? 'badge-ok' : 'badge-warn'}`}>
          ✓ Correctas a marcar: {correctTokens.length} ({correctTokens.map((t) => t.text).join(', ') || 'ninguna'})
        </span>
        <span className={`badge-pill ${distractorTokens.length >= MARK_WORDS_LIMITS.minDistractors ? 'badge-ok' : 'badge-warn'}`}>
          ○ Distractores: {distractorTokens.length} ({distractorTokens.map((t) => t.text).join(', ') || 'ninguno'})
        </span>
      </div>

      <label>
        Pista orientadora para el estudiante *
        <textarea
          rows={2}
          maxLength={MARK_WORDS_LIMITS.hint}
          value={value.hint}
          onChange={(e) => onChange({ ...value, hint: e.target.value })}
          placeholder="Pista orientadora que estimula la relectura crítica sin delatar qué términos debían resaltarse."
        />
      </label>

      <label>
        Explicación privada del docente (opcional)
        <textarea
          rows={2}
          maxLength={MARK_WORDS_LIMITS.explanation}
          value={value.explanation}
          onChange={(e) => onChange({ ...value, explanation: e.target.value })}
          placeholder="Justificación conceptual de las palabras diana. Solo visible en reportes docentes y CSV."
        />
      </label>
    </section>
  )
}

function GridCheckEditor({
  value,
  onChange,
}: {
  value: ActivityEditorState['gridCheck']
  onChange: (value: ActivityEditorState['gridCheck']) => void
}) {
  const updateRow = (index: number, label: string) => {
    const next = [...value.rows]
    next[index] = { ...next[index], label }
    onChange({ ...value, rows: next })
  }

  const addRow = () => {
    if (value.rows.length >= GRID_CHECK_LIMITS.maxRows) return
    const id = `row-${value.rows.length + 1}`
    onChange({ ...value, rows: [...value.rows, { id, label: `Fila ${value.rows.length + 1}` }] })
  }

  const removeRow = (index: number) => {
    if (value.rows.length <= GRID_CHECK_LIMITS.minRows) return
    const removedId = value.rows[index].id
    const nextRows = value.rows.filter((_, i) => i !== index)
    const nextExpected = value.expectedCells.filter((c) => !c.startsWith(`${removedId}:`))
    onChange({ ...value, rows: nextRows, expectedCells: nextExpected })
  }

  const updateColumn = (index: number, label: string) => {
    const next = [...value.columns]
    next[index] = { ...next[index], label }
    onChange({ ...value, columns: next })
  }

  const addColumn = () => {
    if (value.columns.length >= GRID_CHECK_LIMITS.maxColumns) return
    const id = `col-${value.columns.length + 1}`
    onChange({ ...value, columns: [...value.columns, { id, label: `Criterio ${value.columns.length + 1}` }] })
  }

  const removeColumn = (index: number) => {
    if (value.columns.length <= GRID_CHECK_LIMITS.minColumns) return
    const removedId = value.columns[index].id
    const nextCols = value.columns.filter((_, i) => i !== index)
    const nextExpected = value.expectedCells.filter((c) => !c.endsWith(`:${removedId}`))
    onChange({ ...value, columns: nextCols, expectedCells: nextExpected })
  }

  const toggleCell = (rowId: string, colId: string) => {
    const cellKey = `${rowId}:${colId}`
    const exists = value.expectedCells.includes(cellKey)
    const nextExpected = exists
      ? value.expectedCells.filter((c) => c !== cellKey)
      : [...value.expectedCells, cellKey]
    onChange({ ...value, expectedCells: nextExpected })
  }

  return (
    <section className="editor-section">
      <div className="editor-heading">
        <div>
          <p className="eyebrow">EDITOR DE MATRIZ DE DOBLE ENTRADA</p>
          <b>Cruce multidimensional de conceptos (filas) vs criterios (columnas)</b>
        </div>
      </div>

      <label>
        Contexto o instrucción previa (opcional)
        <textarea
          rows={2}
          maxLength={GRID_CHECK_LIMITS.context}
          value={value.context}
          onChange={(e) => onChange({ ...value, context: e.target.value })}
          placeholder="Marco explicativo de la tabla comparativa."
        />
      </label>

      {/* Filas */}
      <div className="editor-heading" style={{ marginTop: '12px' }}>
        <div>
          <b>Filas (Conceptos o Casos a comparar)</b>
          <p className="editor-help" style={{ margin: 0 }}>Entre 2 y 6 filas.</p>
        </div>
        <button
          type="button"
          className="text-button"
          onClick={addRow}
          disabled={value.rows.length >= GRID_CHECK_LIMITS.maxRows}
        >
          ＋ Agregar fila
        </button>
      </div>

      <div className="editor-options">
        {value.rows.map((row, index) => (
          <div className="repeatable-row" key={row.id}>
            <span className="step-number">{index + 1}</span>
            <input
              maxLength={GRID_CHECK_LIMITS.rowLabel}
              value={row.label}
              onChange={(e) => updateRow(index, e.target.value)}
              placeholder={`Etiqueta de la fila ${index + 1}`}
            />
            <button
              type="button"
              className="remove-button"
              onClick={() => removeRow(index)}
              disabled={value.rows.length <= GRID_CHECK_LIMITS.minRows}
              aria-label="Eliminar fila"
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {/* Columnas */}
      <div className="editor-heading" style={{ marginTop: '16px' }}>
        <div>
          <b>Columnas (Criterios, Propiedades o Características)</b>
          <p className="editor-help" style={{ margin: 0 }}>Entre 2 y 5 columnas.</p>
        </div>
        <button
          type="button"
          className="text-button"
          onClick={addColumn}
          disabled={value.columns.length >= GRID_CHECK_LIMITS.maxColumns}
        >
          ＋ Agregar columna
        </button>
      </div>

      <div className="editor-options">
        {value.columns.map((col, index) => (
          <div className="repeatable-row" key={col.id}>
            <span className="step-number">{String.fromCharCode(65 + index)}</span>
            <input
              maxLength={GRID_CHECK_LIMITS.columnLabel}
              value={col.label}
              onChange={(e) => updateColumn(index, e.target.value)}
              placeholder={`Etiqueta de la columna ${index + 1}`}
            />
            <button
              type="button"
              className="remove-button"
              onClick={() => removeColumn(index)}
              disabled={value.columns.length <= GRID_CHECK_LIMITS.minColumns}
              aria-label="Eliminar columna"
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {/* Matriz interactiva de cotejo */}
      <div className="editor-heading" style={{ marginTop: '16px' }}>
        <div>
          <b>Solución de la matriz: haz clic en las celdas correctas que deben estar marcadas *</b>
        </div>
      </div>

      <div className="grid-check-desktop-view" style={{ marginTop: '8px' }}>
        <table className="grid-check-table">
          <thead>
            <tr>
              <th className="grid-check-th-corner">Concepto / Propiedad</th>
              {value.columns.map((col) => (
                <th key={col.id} className="grid-check-th-col">
                  {col.label || '(Sin nombre)'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {value.rows.map((row) => (
              <tr key={row.id}>
                <td className="grid-check-td-row">
                  <b>{row.label || '(Sin nombre)'}</b>
                </td>
                {value.columns.map((col) => {
                  const key = `${row.id}:${col.id}`
                  const isChecked = value.expectedCells.includes(key)
                  return (
                    <td key={col.id} className="grid-check-td-cell">
                      <button
                        type="button"
                        className={`grid-check-cell-btn ${isChecked ? 'checked' : ''}`}
                        onClick={() => toggleCell(row.id, col.id)}
                        title={`Marcar o desmarcar ${row.label} - ${col.label}`}
                      >
                        <span className="grid-check-cell-icon">{isChecked ? '✓' : ''}</span>
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <label style={{ marginTop: '16px' }}>
        Pista orientadora para el estudiante *
        <textarea
          rows={2}
          maxLength={GRID_CHECK_LIMITS.hint}
          value={value.hint}
          onChange={(e) => onChange({ ...value, hint: e.target.value })}
          placeholder="Pista formativa que induce a contrastar propiedades sin decir qué casillas son las correctas."
        />
      </label>

      <label>
        Explicación privada del docente (opcional)
        <textarea
          rows={2}
          maxLength={GRID_CHECK_LIMITS.explanation}
          value={value.explanation}
          onChange={(e) => onChange({ ...value, explanation: e.target.value })}
          placeholder="Fundamentación de los cruces de la matriz. Solo visible en reportes docentes y CSV."
        />
      </label>
    </section>
  )
}

function ActivityForm({ initialType, template, initialActivity, onCancel, onSave }: { initialType: ActivityType; template?: EvaluationTemplate; initialActivity?: Activity; onCancel: () => void; onSave: (activity: Activity) => void }) {
  const availableTypes = template ? Object.entries(types).filter(([key]) => compatibility(template)[key as ActivityType].available).map(([key]) => key as ActivityType) : Object.keys(types) as ActivityType[]
  const [type, setType] = useState<ActivityType>(initialActivity?.type ?? initialType)
  const [title, setTitle] = useState(initialActivity?.title ?? (template ? template.title + ' · ' + types[initialType].label : 'Nueva actividad'))
  const [prompt, setPrompt] = useState(initialActivity?.prompt ?? (template?.objective ?? 'Escribe aquí la consigna de aprendizaje.'))
  const [topic, setTopic] = useState(initialActivity?.topic ?? (template?.subject ?? 'Convivencia'))
  const difficulty: Activity['difficulty'] = initialActivity?.difficulty ?? (template?.difficulty ?? 'Intermedio')
  const [feedback, setFeedback] = useState(initialActivity?.feedback ?? 'Relaciona tu respuesta con el objetivo de aprendizaje y revisa la evidencia del contenido.')
  const [editorState, setEditorState] = useState<ActivityEditorState>(() => initialActivity ? activityToEditorState(initialActivity, template) : createEditorState(template))
  const [error, setError] = useState('')
  const changeType = (nextType: ActivityType) => {
    setType(nextType)
    setTitle(template ? template.title + ' · ' + types[nextType].label : 'Nueva actividad')
    setEditorState(createEditorState(template))
    setError('')
  }
  const save = (event: React.FormEvent) => {
    event.preventDefault()
    const validation = validateActivityEditor(type, title, prompt, editorState)
    if (validation) return setError(validation)
    const baseCreated = editorStateToActivity(type, editorState, {
      templateId: initialActivity?.templateId ?? template?.id,
      title: title.trim(),
      topic: topic.trim(),
      difficulty,
      prompt: prompt.trim(),
      feedback: feedback.trim(),
    })
    onSave({
      ...baseCreated,
      id: initialActivity?.id || `a${Date.now()}-${type}`,
      status: initialActivity?.status ?? 'published',
      needsRepair: false,
      repairReason: undefined,
    })
  }
  const isEditing = Boolean(initialActivity)
  const hasRepairReason = initialActivity?.needsRepair && initialActivity.repairReason

  return <div className="modal-backdrop"><form className="modal-card activity-editor-modal" onSubmit={save}><div className="modal-head"><div><p className="eyebrow">{initialActivity?.needsRepair ? 'CORREGIR ACTIVIDAD' : isEditing ? 'EDITAR ACTIVIDAD' : template ? 'ACTIVIDAD DESDE PLANTILLA' : 'ACTIVIDAD MANUAL'}</p><h2>{isEditing ? 'Ajustar actividad' : 'Crear actividad'}</h2><p className="modal-subtitle">{template ? 'Contenido fuente: ' + template.title : isEditing ? 'Revisa los campos y guarda los cambios.' : 'Actividad adicional independiente.'}</p></div><button type="button" className="icon-button" onClick={onCancel} aria-label="Cerrar">×</button></div>{hasRepairReason && <div className="admin-notice repair-banner-notice"><span>⚠️</span><div><b>Observación detectada en la importación:</b><p>{initialActivity.repairReason}</p></div></div>}<div className="form-grid"><label>Título de la actividad *<input value={title} onChange={(event) => setTitle(event.target.value)} /></label><label>Tema<input value={topic} onChange={(event) => setTopic(event.target.value)} /></label></div><label>Consigna general *<textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={2} /></label><label>Feedback general<textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} rows={2} /></label><label>Tipo de actividad<select value={type} onChange={(event) => changeType(event.target.value as ActivityType)} disabled={isEditing}>{availableTypes.map((key) => <option key={key} value={key}>{types[key].label}</option>)}</select><span className="field-hint">{types[type].description}</span></label><SpecificActivityEditor type={type} value={editorState} onChange={setEditorState} />{error && <div className="form-error">! {error}</div>}<div className="form-note">✓ Esta actividad guarda un esquema específico para {types[type].label.toLowerCase()}. La aprobación docente ocurre en la plantilla seleccionada.</div><div className="modal-actions"><button type="button" className="outline-button" onClick={onCancel}>Cancelar</button><button className="primary-button">{isEditing ? 'Guardar cambios y habilitar' : 'Crear actividad publicada'}</button></div></form></div>
}

function VariantDrilldownModal({
  type,
  variants,
  selectedIds,
  onToggleSelect,
  onSelectAll,
  onDeselectAll,
  onReviewSingle,
  onEditActivity,
  onPreviewStudent,
  onClose,
}: {
  type: ActivityType
  variants: Activity[]
  selectedIds: string[]
  onToggleSelect: (id: string) => void
  onSelectAll: () => void
  onDeselectAll: () => void
  onReviewSingle: (id: string, status: 'published' | 'draft') => void
  onEditActivity: (activity: Activity) => void
  onPreviewStudent?: (act: Activity) => void
  onClose: () => void
}) {
  const typeMeta = types[type]
  const validVariants = variants.filter((v) => !v.needsRepair)
  const allSelected = validVariants.length > 0 && validVariants.every((v) => selectedIds.includes(v.id))
  const selectedCount = variants.filter((v) => selectedIds.includes(v.id)).length

  return (
    <div className="modal-backdrop">
      <div className="modal-card variant-drilldown-modal">
        <div className="modal-head">
          <div className="variant-modal-title">
            <span className={`list-type type-${type}`}>{typeMeta.icon}</span>
            <div>
              <p className="eyebrow">VARIANTES DISPONIBLES</p>
              <h2>{typeMeta.label}</h2>
              <p className="modal-subtitle">{typeMeta.description}</p>
            </div>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar modal">×</button>
        </div>

        <div className="variant-modal-toolbar">
          <div className="variant-count-info">
            <b>{selectedCount} de {variants.length} seleccionada{variants.length === 1 ? '' : 's'}</b>
            <small>Marca las variantes que deseas incluir en tu evaluación</small>
          </div>
          <div className="variant-bulk-actions">
            {allSelected ? (
              <button type="button" className="outline-button" onClick={onDeselectAll}>
                Deseleccionar todas
              </button>
            ) : (
              <button type="button" className="outline-button" onClick={onSelectAll} disabled={validVariants.length === 0}>
                Seleccionar todas ({validVariants.length})
              </button>
            )}
          </div>
        </div>

        <div className="variant-cards-list">
          {variants.map((activity, index) => {
            const isSelected = selectedIds.includes(activity.id)
            const hasRepair = Boolean(activity.needsRepair)
            return (
              <article
                key={activity.id}
                className={`variant-item-card ${isSelected ? 'selected' : ''} ${hasRepair ? 'needs-repair' : ''}`}
              >
                <div className="variant-item-head">
                  <label className="variant-checkbox-label">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={hasRepair}
                      onChange={() => onToggleSelect(activity.id)}
                    />
                    <span className="variant-number-badge">Variante {index + 1}</span>
                    <strong className="variant-item-title">{activity.title}</strong>
                  </label>
                  {hasRepair && (
                    <span className="repair-chip-warning">
                      ⚠️ Requiere corrección
                    </span>
                  )}
                </div>

                <div className="variant-item-body">
                  <p className="variant-prompt">{activity.prompt}</p>

                  {activity.type === 'trueFalse' && (
                    <div className="variant-preview-details">
                      <span className="preview-label">Respuesta clave:</span>{' '}
                      <b className="preview-val">{activity.answer}</b>
                      {activity.feedback && (
                        <p className="preview-hint">💡 <em>Pista orientadora:</em> {activity.feedback}</p>
                      )}
                    </div>
                  )}

                  {activity.type === 'singleChoice' && activity.details?.singleChoice?.options && (
                    <div className="variant-preview-details">
                      <span className="preview-label">Opciones ({activity.details.singleChoice.options.length}):</span>
                      <ul className="preview-options-list">
                        {activity.details.singleChoice.options.map((opt) => (
                          <li key={opt.id} className={opt.correct ? 'opt-correct' : ''}>
                            {opt.correct && <span className="opt-check">✓</span>}
                            <span>{opt.label}</span>
                          </li>
                        ))}
                      </ul>
                      {activity.feedback && (
                        <p className="preview-hint">💡 <em>Pista orientadora:</em> {activity.feedback}</p>
                      )}
                    </div>
                  )}

                  {activity.type === 'matching' && activity.details?.matching?.pairs && (
                    <div className="variant-preview-details">
                      <span className="preview-label">Pares ({activity.details.matching.pairs.length}):</span>
                      <ul className="preview-pairs-list">
                        {activity.details.matching.pairs.map((p) => (
                          <li key={p.id}>
                            <strong>{p.left}</strong> → <em>{p.right}</em>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {activity.type === 'sorting' && activity.details?.sorting && (
                    <div className="variant-preview-details">
                      <span className="preview-label">Categorías:</span> {activity.details.sorting.categories.join(', ')}
                      <br />
                      <span className="preview-label">Elementos a clasificar ({activity.details.sorting.items.length}):</span>{' '}
                      {activity.details.sorting.items.map((it) => it.label).join(', ')}
                    </div>
                  )}

                  {activity.type === 'ordering' && activity.details?.ordering && (
                    <div className="variant-preview-details">
                      <span className="preview-label">Secuencia de {activity.details.ordering.steps.length} pasos:</span>
                      <ol className="preview-steps-list">
                        {activity.details.ordering.steps.map((st, i) => (
                          <li key={i}>{st}</li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {activity.type === 'scenario' && activity.details?.scenario && (
                    <div className="variant-preview-details">
                      <p className="preview-situation"><strong>Situación:</strong> {activity.details.scenario.situation}</p>
                      <span className="preview-label">Etapas:</span> {activity.details.scenario.stages.length} etapa(s) de decisión
                    </div>
                  )}

                  {hasRepair && (
                    <div className="variant-repair-box">
                      <p>
                        <strong>Observación:</strong> {activity.repairReason || 'Se requiere revisión en su contenido o alternativas.'}
                      </p>
                      <button
                        type="button"
                        className="primary-button repair-action-btn"
                        onClick={() => onEditActivity(activity)}
                      >
                        🛠 Corregir en el editor de actividades
                      </button>
                    </div>
                  )}
                </div>

                <div className="variant-item-actions">
                  {onPreviewStudent && (
                    <button
                      type="button"
                      className="outline-button btn-small preview-student-btn"
                      onClick={() => onPreviewStudent(activity)}
                      title="Probar esta variante interactiva como si fueras un alumno"
                    >
                      👁 Probar
                    </button>
                  )}
                  {!hasRepair && (
                    <button
                      type="button"
                      className="primary-button btn-small"
                      onClick={() => onReviewSingle(activity.id, 'published')}
                      title="Aprobar y publicar esta variante"
                    >
                      ✓ Aprobar variante
                    </button>
                  )}
                  <button
                    type="button"
                    className="outline-button btn-small"
                    onClick={() => onEditActivity(activity)}
                  >
                    ✎ {hasRepair ? 'Corregir' : 'Editar'}
                  </button>
                  <button
                    type="button"
                    className="outline-button btn-small danger-text-button"
                    onClick={() => onReviewSingle(activity.id, 'draft')}
                    title="Devolver a borradores"
                  >
                    Devolver
                  </button>
                </div>
              </article>
            )
          })}
        </div>

        <div className="modal-actions">
          <button type="button" className="primary-button" onClick={onClose}>
            ✓ Listo, volver al resumen de formatos
          </button>
        </div>
      </div>
    </div>
  )
}

function ProposalsView({
  activities,
  hasDraft,
  onReview,
  onReviewBatch,
  onEditActivity,
  onCreateRoomFromProposals,
  onPreviewStudent,
  onContinueDraft,
  onHome,
}: {
  activities: Activity[]
  hasDraft: boolean
  onReview: (id: string, status: 'published' | 'draft') => void
  onReviewBatch: (ids: string[], status: 'published' | 'draft') => void
  onEditActivity: (activity: Activity) => void
  onCreateRoomFromProposals: (activityIds: string[]) => void
  onPreviewStudent?: (act: Activity) => void
  onContinueDraft: () => void
  onHome: () => void
}) {
  const [selectedTypeModal, setSelectedTypeModal] = useState<ActivityType | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>(() => activities.filter((a) => !a.needsRepair).map((a) => a.id))
  const prevActivityIdsRef = useRef<string[]>(activities.map((a) => a.id))

  useEffect(() => {
    const prevIds = prevActivityIdsRef.current
    const prevSet = new Set(prevIds)
    const nextIds = activities.map((a) => a.id)
    const nextSet = new Set(nextIds)
    const removed = prevIds.filter((id) => !nextSet.has(id))
    const added = activities.filter((a) => !prevSet.has(a.id))
    prevActivityIdsRef.current = nextIds

    if (removed.length === 0 && added.length === 0) return

    setSelectedIds((current) => {
      const removedSet = new Set(removed)
      const kept = current.filter((id) => nextSet.has(id))
      const hadSelectedRemoved = current.some((id) => removedSet.has(id))
      const autoAdd = added
        .filter((a) => !a.needsRepair && (hadSelectedRemoved || prevIds.length === 0 || removed.length === 0))
        .map((a) => a.id)
      return Array.from(new Set([...kept, ...autoAdd]))
    })
  }, [activities])

  const typesWithActivities = (Object.keys(types) as ActivityType[]).filter(
    (type) => activities.some((act) => act.type === type)
  )

  const toggleSelect = (id: string) => {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    )
  }

  const selectAllOfType = (type: ActivityType) => {
    const ofTypeIds = activities.filter((a) => a.type === type && !a.needsRepair).map((a) => a.id)
    setSelectedIds((current) => Array.from(new Set([...current, ...ofTypeIds])))
  }

  const deselectAllOfType = (type: ActivityType) => {
    const ofTypeIds = new Set(activities.filter((a) => a.type === type).map((a) => a.id))
    setSelectedIds((current) => current.filter((id) => !ofTypeIds.has(id)))
  }

  const repairCount = activities.filter((a) => a.needsRepair).length
  const selectedTypes = new Set(
    selectedIds.map((id) => activities.find((a) => a.id === id)?.type).filter(Boolean)
  )

  return (
    <>
      <PageIntro
        eyebrow="REVISIÓN Y BANCO DE PREGUNTAS"
        title="Propuestas y variantes"
        description="Explora las variantes generadas por tipo de actividad, selecciona las que usarás en tu evaluación y crea la sala."
      />

      {hasDraft && (
        <div className="admin-notice proposal-draft-notice">
          <span>✎</span>
          <div>
            <b>Tienes una plantilla en borrador.</b>
            <p>La estructura se guardó automáticamente. Puedes continuarla desde el último punto antes de aprobarla.</p>
          </div>
          <button className="outline-button" onClick={onContinueDraft}>Continuar borrador</button>
        </div>
      )}

      {repairCount > 0 && (
        <div className="admin-notice repair-banner-notice">
          <span>⚠️</span>
          <div>
            <b>Hay {repairCount} actividad{repairCount === 1 ? '' : 'es'} con observaciones para revisar</b>
            <p>Puedes pulsar en su formato y usar “Corregir en el editor” para ajustar cualquier detalle sin tener que volver a la IA externa.</p>
          </div>
        </div>
      )}

      <div className="review-banner">
        <span>◌</span>
        <div>
          <b>
            {activities.length
              ? `${activities.length} propuesta${activities.length === 1 ? '' : 's'} en ${typesWithActivities.length} formato${typesWithActivities.length === 1 ? '' : 's'}`
              : 'No hay propuestas pendientes'}
          </b>
          <p>Toca cada formato para ver sus variantes y seleccionar las preguntas para tu sala.</p>
        </div>
      </div>

      {activities.length ? (
        <div className="proposal-group-grid">
          {typesWithActivities.map((typeKey) => {
            const ofType = activities.filter((a) => a.type === typeKey)
            const ofTypeSelected = ofType.filter((a) => selectedIds.includes(a.id))
            const ofTypeRepairs = ofType.filter((a) => a.needsRepair)
            const meta = types[typeKey]

            return (
              <article
                key={typeKey}
                className={`proposal-group-card ${ofTypeSelected.length > 0 ? 'has-selected' : ''}`}
                onClick={() => setSelectedTypeModal(typeKey)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSelectedTypeModal(typeKey) }}
              >
                <div className="proposal-group-header">
                  <div className={`list-type type-${typeKey}`}>
                    {meta.icon}
                  </div>
                  <div>
                    <h3>{meta.label}</h3>
                    <p className="group-variant-count">
                      <b>{ofType.length}</b> variante{ofType.length === 1 ? '' : 's'} disponible{ofType.length === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>

                <p className="group-description">{meta.description}</p>

                <div className="proposal-group-status">
                  <span className={`proposal-selection-pill ${ofTypeSelected.length > 0 ? 'active' : ''}`}>
                    {ofTypeSelected.length > 0
                      ? `✓ ${ofTypeSelected.length} seleccionada${ofTypeSelected.length === 1 ? '' : 's'}`
                      : 'Ninguna seleccionada'}
                  </span>

                  {ofTypeRepairs.length > 0 && (
                    <span className="proposal-repair-badge">
                      ⚠️ {ofTypeRepairs.length} por corregir
                    </span>
                  )}
                </div>

                <div className="proposal-group-footer">
                  <button
                    type="button"
                    className="primary-button group-open-btn"
                    onClick={(e) => {
                      e.stopPropagation()
                      setSelectedTypeModal(typeKey)
                    }}
                  >
                    Ver variantes ({ofType.length}) →
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="empty-state">
          <span>✓</span>
          <h2>Buen trabajo, no hay propuestas pendientes.</h2>
          <p>Las actividades nuevas importadas o generadas aparecerán aquí agrupadas por tipo antes de publicarse.</p>
        </div>
      )}

      {activities.length > 0 && (
        <aside className="proposal-bottom-bar" aria-label="Resumen de selección de actividades">
          <div className="proposal-bottom-info">
            <span className="bottom-count-badge">{selectedIds.length}</span>
            <div>
              <strong>
                Has seleccionado {selectedIds.length} pregunta{selectedIds.length === 1 ? '' : 's'} en {selectedTypes.size} formato{selectedTypes.size === 1 ? '' : 's'}
              </strong>
              <p className="type-limit-ok">
                {selectedIds.length > 0
                  ? 'Listo para configurar la sala con estas actividades.'
                  : 'Selecciona al menos una actividad para crear la sala.'}
              </p>
            </div>
          </div>

          <div className="proposal-bottom-actions">
            <button
              type="button"
              className="outline-button"
              onClick={() => onReviewBatch(activities.filter((a) => !a.needsRepair).map((a) => a.id), 'published')}
              title="Aprobar todas las propuestas válidas"
            >
              ✓ Aprobar todas ({activities.filter((a) => !a.needsRepair).length})
            </button>
            <button
              type="button"
              className="primary-button create-room-btn"
              disabled={selectedIds.length === 0}
              onClick={() => onCreateRoomFromProposals(selectedIds)}
            >
              ⚙ Crear sala con seleccionadas ({selectedIds.length})
            </button>
          </div>
        </aside>
      )}

      {selectedTypeModal && (
        <VariantDrilldownModal
          type={selectedTypeModal}
          variants={activities.filter((a) => a.type === selectedTypeModal)}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onSelectAll={() => selectAllOfType(selectedTypeModal)}
          onDeselectAll={() => deselectAllOfType(selectedTypeModal)}
          onReviewSingle={(id, status) => {
            onReview(id, status)
            const remaining = activities.filter((a) => a.type === selectedTypeModal && a.id !== id)
            if (!remaining.length) setSelectedTypeModal(null)
          }}
          onEditActivity={(act) => {
            setSelectedTypeModal(null)
            onEditActivity(act)
          }}
          onPreviewStudent={onPreviewStudent}
          onClose={() => setSelectedTypeModal(null)}
        />
      )}
    </>
  )
}

function roomStatusLabel(status: RoomStatus): string {
  const labels: Record<RoomStatus, string> = { draft: 'Borrador', ready: 'Lista para iniciar', waiting: 'En espera', active: 'En curso', finished: 'Finalizada', archived: 'Archivada' }
  return labels[status]
}

function RoomContentPicker({
  templates,
  activities,
  onSelectTemplate,
  onOpenDirectBuilder,
  onNavigateToContent,
  onNavigateToProposals,
  onCancel,
}: {
  templates: EvaluationTemplate[]
  activities: Activity[]
  onSelectTemplate: (template: EvaluationTemplate, templateActivities: Activity[]) => void
  onOpenDirectBuilder: () => void
  onNavigateToContent: () => void
  onNavigateToProposals: () => void
  onCancel: () => void
}) {
  const publishedActivities = activities.filter((a) => a.status === 'published')
  const pendingActivities = activities.filter((a) => a.status === 'pending')

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="room-picker-title">
      <div className="modal-card room-content-picker">
        <div className="modal-head">
          <div>
            <p className="eyebrow">CREAR NUEVA SALA</p>
            <h2 id="room-picker-title">Elige el contenido para tu evaluación</h2>
            <p className="modal-subtitle">
              Selecciona el tema que evaluarás con tu grupo. Las actividades aprobadas de ese tema formarán la evaluación.
            </p>
          </div>
          <button type="button" className="icon-button" onClick={onCancel} aria-label="Cerrar selector">×</button>
        </div>

        {templates.length > 0 ? (
          <div className="content-picker-list">
            {templates.map((template) => {
              const ofTemplate = activities.filter((a) => a.templateId === template.id)
              const ofTemplatePublished = ofTemplate.filter((a) => a.status === 'published')
              const ofTemplatePending = ofTemplate.filter((a) => a.status === 'pending')
              const distinctTypes = Array.from(new Set(ofTemplatePublished.map((a) => a.type)))

              return (
                <article key={template.id} className="content-picker-card">
                  <div className="picker-card-info">
                    <div className="picker-card-badges">
                      <span className="picker-subject-badge">{template.subject || 'Sin asignatura'}</span>
                      {ofTemplatePublished.length > 0 ? (
                        <span className="picker-ready-badge">
                          ✓ {ofTemplatePublished.length} actividad{ofTemplatePublished.length === 1 ? '' : 'es'} lista{ofTemplatePublished.length === 1 ? '' : 's'}
                        </span>
                      ) : ofTemplatePending.length > 0 ? (
                        <span className="picker-pending-badge">
                          ◌ {ofTemplatePending.length} por revisar
                        </span>
                      ) : null}
                    </div>
                    <h3>{template.title || 'Plantilla sin título'}</h3>
                    {template.description && <p className="picker-card-desc">{template.description}</p>}

                    {distinctTypes.length > 0 && (
                      <div className="picker-format-chips">
                        {distinctTypes.map((t) => (
                          <span key={t} className={`picker-format-chip type-${t}`}>
                            <i>{types[t].icon}</i> {types[t].label} ({ofTemplatePublished.filter((a) => a.type === t).length})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="picker-card-footer">
                    <span className="picker-card-meta">
                      {ofTemplatePublished.length > 0
                        ? `${ofTemplatePublished.length} actividades preparadas en ${distinctTypes.length} formato${distinctTypes.length === 1 ? '' : 's'}`
                        : ofTemplatePending.length > 0
                        ? `${ofTemplatePending.length} actividades pendientes de aprobación`
                        : 'Sin actividades generadas'}
                    </span>
                    <div className="picker-card-action">
                      {ofTemplatePublished.length > 0 ? (
                        <button
                          type="button"
                          className="primary-button btn-small"
                          onClick={() => onSelectTemplate(template, ofTemplatePublished)}
                        >
                          Evaluar este tema ({ofTemplatePublished.length}) →
                        </button>
                      ) : ofTemplatePending.length > 0 ? (
                        <button
                          type="button"
                          className="outline-button btn-small"
                          onClick={onNavigateToProposals}
                          title="Revisar y aprobar propuestas de este tema"
                        >
                          Aprobar propuestas ({ofTemplatePending.length}) →
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="outline-button btn-small"
                          onClick={onNavigateToContent}
                        >
                          Ver en contenido →
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <div className="empty-state">
            <span>◎</span>
            <h2>Aún no tienes temas estructurados</h2>
            <p>
              Para crear una sala de evaluación, primero define un tema o importa un archivo JSON con actividades y apruébalas en Propuestas.
            </p>
            <div className="empty-state-actions">
              <button
                type="button"
                className="primary-button"
                onClick={onNavigateToContent}
              >
                ＋ Crear o importar plantilla
              </button>
              {pendingActivities.length > 0 && (
                <button
                  type="button"
                  className="outline-button"
                  onClick={onNavigateToProposals}
                >
                  Ver {pendingActivities.length} propuesta{pendingActivities.length === 1 ? '' : 's'} pendiente{pendingActivities.length === 1 ? '' : 's'} →
                </button>
              )}
            </div>
          </div>
        )}

        <div className="modal-actions picker-bottom-actions">
          {publishedActivities.length > 0 && (
            <button
              type="button"
              className="text-button"
              onClick={onOpenDirectBuilder}
            >
              ⚙ Abrir ajustes técnicos con todo el banco ({publishedActivities.length} actividades)
            </button>
          )}
          <button type="button" className="outline-button" onClick={onCancel}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  )
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function generateExamHtmlDocument({
  mode,
  room,
  activities,
  attempt,
  studentResponses,
  questionOrderIds,
  submissionStatus,
  submissionError,
}: {
  mode: 'blank' | 'student'
  room: Room
  activities: Activity[]
  attempt?: StudentAttempt | null
  studentResponses?: Record<number, ActivityResponse>
  questionOrderIds?: string[]
  submissionStatus?: StudentSubmissionStatus
  submissionError?: string | null
}): string {
  const isStudent = mode === 'student'
  const receiptEntries = resolveStudentReceiptEntries({
    mode,
    roomActivityIds: room.activities,
    activities,
    attemptAnswers: attempt?.answers,
    questionOrderIds,
    studentResponses,
  })
  const excludedScenarios: Activity[] = []

  const title = isStudent
    ? `Comprobante de Examen - ${room.code} - ${attempt?.studentName || 'Estudiante'}`
    : `Examen en Blanco - ${room.name} (${room.code})`

  const questionsHtml = receiptEntries.length === 0
    ? `
      <div style="text-align: center; padding: 48px 24px; background: #fffbeb; border: 1px dashed #f59e0b; border-radius: 10px; margin: 20px 0;">
        <div style="font-size: 32px; margin-bottom: 10px;">📱</div>
        <h3 style="color: #92400e; font-size: 17px; margin-bottom: 8px;">Sala configurada exclusivamente con Escenarios de Decisiones</h3>
        <p style="color: #78350f; font-size: 13px; max-width: 520px; margin: 0 auto; line-height: 1.5;">
          Los escenarios de decisiones son experiencias interactivas y secuenciales diseñadas para resolverse en pantalla con retroalimentación inmediata. Para generar una hoja de evaluación impresa en papel de contingencia, agrega a la sala preguntas de opción múltiple, falso/verdadero, asociación, clasificación u ordenamiento.
        </p>
      </div>
    `
    : receiptEntries
        .map((entry, i) => {
          const act = entry.activity
          const qNum = i + 1
          const pts = room.scorePerQuestion
          const formatLabel = types[act.type]?.label || act.type
          const actTitle = act.title
          const actPrompt = act.type === 'trueFalse' ? (act.details?.trueFalse?.statement || act.prompt) : act.prompt

      const studentAnswer = entry.answer
      const wasOmitted = isStudent && (!studentAnswer || studentAnswer.status === 'omitted' || !studentAnswer.response)
      const rawResponse = studentAnswer?.response || ''
      const structuredResp = entry.structuredResponse

      let answerBodyHtml = ''

      if (isStudent && wasOmitted) {
        answerBodyHtml = `
          <div class="answer-omitted-badge">
            ⚠ Pregunta omitida por el estudiante (sin respuesta registrada)
          </div>
        `
      } else if (act.type === 'trueFalse') {
        if (!isStudent) {
          answerBodyHtml = `
            <div class="choice-row" style="margin-top: 8px;">
              <span class="exam-check-box">( &nbsp; ) Verdadero</span>
              <span class="exam-check-box">( &nbsp; ) Falso</span>
            </div>
          `
        } else {
          const val = structuredResp && structuredResp.type === 'trueFalse' ? structuredResp.value : rawResponse
          const isTrue = val.toLowerCase().includes('verdadero')
          const isFalse = val.toLowerCase().includes('falso')
          answerBodyHtml = `
            <div class="answer-badge-student">
              ✓ Respuesta entregada: <b>${escapeHtml(isTrue ? 'Verdadero' : isFalse ? 'Falso' : val)}</b>
            </div>
            <div class="choice-row ${isTrue ? 'choice-selected' : ''}">
              <span class="choice-check">${isTrue ? '●' : '○'}</span>
              <b>Verdadero</b> ${isTrue ? '<span class="selected-tag">← (Elegida por el estudiante)</span>' : ''}
            </div>
            <div class="choice-row ${isFalse ? 'choice-selected' : ''}">
              <span class="choice-check">${isFalse ? '●' : '○'}</span>
              <b>Falso</b> ${isFalse ? '<span class="selected-tag">← (Elegida por el estudiante)</span>' : ''}
            </div>
          `
        }
      } else if (act.type === 'singleChoice') {
        const options = (act.details?.singleChoice?.options || act.options || [])
        const selectedVal = structuredResp && structuredResp.type === 'singleChoice' ? structuredResp.value : rawResponse
        if (!isStudent) {
          answerBodyHtml = options
            .map((opt, idx) => {
              const label = typeof opt === 'string' ? opt : opt.label
              const letter = String.fromCharCode(65 + idx)
              return `
                <div class="choice-row">
                  <span class="choice-letter">(${letter})</span>
                  <span>${escapeHtml(label)}</span>
                </div>
              `
            })
            .join('')
        } else {
          answerBodyHtml = options
            .map((opt, idx) => {
              const label = typeof opt === 'string' ? opt : opt.label
              const letter = String.fromCharCode(65 + idx)
              const isSelected = selectedVal === label || (typeof opt !== 'string' && selectedVal === opt.id)
              return `
                <div class="choice-row ${isSelected ? 'choice-selected' : ''}">
                  <span class="choice-letter">(${letter})</span>
                  <span>${escapeHtml(label)}</span>
                  ${isSelected ? '<span class="selected-tag">← [Respuesta entregada por el estudiante]</span>' : ''}
                </div>
              `
            })
            .join('')
        }
      } else if (act.type === 'matching') {
        const pairs = act.details?.matching?.pairs || []
        if (!isStudent) {
          const rightShuffled = scrambleRightOptions(pairs.map((p) => p.right))
          answerBodyHtml = `
            <div class="grid-2-cols" style="margin-top: 8px;">
              <div>
                <b>Columna A (Conceptos):</b>
                ${pairs.map((p, idx) => `<div class="match-item">${idx + 1}. ${escapeHtml(p.left)}</div>`).join('')}
              </div>
              <div>
                <b>Columna B (Relaciones / Definiciones):</b>
                ${rightShuffled.map((opt) => `<div class="match-item">[ &nbsp;&nbsp; ] ${escapeHtml(opt)}</div>`).join('')}
              </div>
            </div>
          `
        } else {
          let matchedList: { left: string; right: string }[] = []
          if (structuredResp && structuredResp.type === 'matching') {
            matchedList = Object.entries(structuredResp.pairs).map(([left, right]) => ({ left, right }))
          } else {
            const tokens = rawResponse.split('|').map((t) => t.trim()).filter(Boolean)
            matchedList = tokens.map((t) => {
              const parts = t.split('→').map((p) => p.trim())
              return { left: parts[0] || '', right: parts[1] || '' }
            })
          }
          if (!matchedList.length) {
            matchedList = pairs.map((p) => ({ left: p.left, right: rawResponse }))
          }
          answerBodyHtml = `
            <div class="answer-badge-student">✓ Asociaciones registradas por el estudiante:</div>
            <table class="matching-table">
              <thead>
                <tr>
                  <th style="width: 45%;">Concepto (Columna A)</th>
                  <th style="width: 55%;">Relación entregada por el estudiante</th>
                </tr>
              </thead>
              <tbody>
                ${matchedList.map((p, idx) => `
                  <tr>
                    <td><b>${idx + 1}. ${escapeHtml(p.left)}</b></td>
                    <td class="choice-selected">➔ ${escapeHtml(p.right || '(Sin asociar)')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `
        }
      } else if (act.type === 'sorting') {
        const items = act.details?.sorting?.items || []
        const categories = act.details?.sorting?.categories || []
        if (!isStudent) {
          answerBodyHtml = `
            <p class="exam-subtext"><b>Elementos para clasificar:</b> ${items.map((i) => escapeHtml(i.label)).join(' · ')}</p>
            <div class="sorting-grid">
              ${categories.map((cat) => `
                <div class="sorting-col">
                  <div class="sorting-col-title">${escapeHtml(cat)}</div>
                  <div class="sort-lines"><span/><span/><span/></div>
                </div>
              `).join('')}
            </div>
          `
        } else {
          const assignedMap: Record<string, string[]> = {}
          categories.forEach((cat) => { assignedMap[cat] = [] })
          if (structuredResp && structuredResp.type === 'sorting') {
            Object.entries(structuredResp.assignments).forEach(([itemId, cat]) => {
              const itemObj = items.find((i) => i.id === itemId || i.label === itemId)
              const label = itemObj?.label || itemId
              if (assignedMap[cat]) assignedMap[cat].push(label)
              else assignedMap[cat] = [label]
            })
          } else {
            const tokens = rawResponse.split('|').map((t) => t.trim()).filter(Boolean)
            tokens.forEach((t) => {
              const parts = t.split('→').map((p) => p.trim())
              if (parts.length === 2 && assignedMap[parts[1]]) {
                assignedMap[parts[1]].push(parts[0])
              }
            })
          }
          answerBodyHtml = `
            <div class="answer-badge-student">✓ Clasificación entregada por el estudiante:</div>
            <div class="sorting-grid">
              ${categories.map((cat) => `
                <div class="sorting-col">
                  <div class="sorting-col-title">${escapeHtml(cat)}</div>
                  ${(assignedMap[cat] && assignedMap[cat].length)
                    ? assignedMap[cat].map((elem) => `<div class="classified-chip choice-selected">• ${escapeHtml(elem)}</div>`).join('')
                    : '<small style="color:#94a3b8; font-style:italic;">(Ningún elemento asignado)</small>'}
                </div>
              `).join('')}
            </div>
          `
        }
      } else if (act.type === 'shortAnswer') {
        const sa = act.details?.shortAnswer
        const placeholder = sa?.placeholder || 'Escribe tu respuesta aquí...'
        if (!isStudent) {
          answerBodyHtml = `
            <div class="exam-subtext">Escribe con claridad y precisión el término o concepto correspondiente:</div>
            <div style="margin-top:10px; padding:12px; border:1px dashed #94a3b8; border-radius:6px; background:#f8fafc;">
              <span style="color:#64748b; font-size:12px;">Respuesta: </span>
              <span style="display:inline-block; border-bottom:1.5px solid #334155; width:80%; height:18px;"></span>
            </div>
          `
        } else {
          const studentVal = structuredResp && structuredResp.type === 'shortAnswer' ? structuredResp.value : rawResponse
          answerBodyHtml = `
            <div class="answer-badge-student">✓ Respuesta escrita por el estudiante:</div>
            <div class="choice-row choice-selected" style="margin-top:8px; font-size:14px; padding:10px 14px;">
              ✍ <b>${escapeHtml(studentVal || '(Sin respuesta escrita)')}</b>
            </div>
          `
        }
      } else if (act.type === 'vennDiagram') {
        const vd = act.details?.vennDiagram
        const setA = vd?.setA || 'Conjunto A'
        const setB = vd?.setB || 'Conjunto B'
        const inter = vd?.intersectionLabel || 'Ambos'
        const items = vd?.items || []

        if (!isStudent) {
          answerBodyHtml = `
            <div class="exam-subtext">Clasifica cada concepto marcando con una cruz la casilla que corresponda (Solo A, Ambos o Solo B):</div>
            <table class="exam-table" style="width:100%; border-collapse:collapse; margin-top:8px;">
              <thead>
                <tr style="background:#f1f5f9; text-align:left;">
                  <th style="padding:6px 10px; border:1px solid #cbd5e1;">Concepto / Característica</th>
                  <th style="padding:6px 10px; border:1px solid #cbd5e1; text-align:center; width:120px;">Solo ${escapeHtml(setA)}</th>
                  <th style="padding:6px 10px; border:1px solid #cbd5e1; text-align:center; width:120px;">${escapeHtml(inter)}</th>
                  <th style="padding:6px 10px; border:1px solid #cbd5e1; text-align:center; width:120px;">Solo ${escapeHtml(setB)}</th>
                </tr>
              </thead>
              <tbody>
                ${items.map((it) => `
                  <tr>
                    <td style="padding:6px 10px; border:1px solid #cbd5e1;">${escapeHtml(it.label)}</td>
                    <td style="padding:6px 10px; border:1px solid #cbd5e1; text-align:center;">( &nbsp;&nbsp; )</td>
                    <td style="padding:6px 10px; border:1px solid #cbd5e1; text-align:center;">( &nbsp;&nbsp; )</td>
                    <td style="padding:6px 10px; border:1px solid #cbd5e1; text-align:center;">( &nbsp;&nbsp; )</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `
        } else {
          const assignments: Record<string, VennZone> = structuredResp && structuredResp.type === 'vennDiagram'
            ? structuredResp.assignments
            : {}

          const leftAssigned = items.filter((it) => assignments[it.id] === 'left')
          const bothAssigned = items.filter((it) => assignments[it.id] === 'both')
          const rightAssigned = items.filter((it) => assignments[it.id] === 'right')

          answerBodyHtml = `
            <div class="answer-badge-student">✓ Clasificación entregada en el Diagrama de Venn:</div>
            <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px; margin-top:8px;">
              <div style="border:1px solid #93c5fd; background:#eff6ff; border-radius:6px; padding:8px;">
                <b style="color:#1e40af; font-size:12px; display:block; margin-bottom:4px;">Solo ${escapeHtml(setA)}</b>
                ${leftAssigned.length ? leftAssigned.map((it) => `<div style="font-size:11px; margin-bottom:2px;">• ${escapeHtml(it.label)}</div>`).join('') : '<small style="color:#94a3b8; font-style:italic;">(Ninguno)</small>'}
              </div>
              <div style="border:1px solid #c4b5fd; background:#f5f3ff; border-radius:6px; padding:8px;">
                <b style="color:#5b21b6; font-size:12px; display:block; margin-bottom:4px;">${escapeHtml(inter)}</b>
                ${bothAssigned.length ? bothAssigned.map((it) => `<div style="font-size:11px; margin-bottom:2px;">• ${escapeHtml(it.label)}</div>`).join('') : '<small style="color:#94a3b8; font-style:italic;">(Ninguno)</small>'}
              </div>
              <div style="border:1px solid #86efac; background:#f0fdf4; border-radius:6px; padding:8px;">
                <b style="color:#166534; font-size:12px; display:block; margin-bottom:4px;">Solo ${escapeHtml(setB)}</b>
                ${rightAssigned.length ? rightAssigned.map((it) => `<div style="font-size:11px; margin-bottom:2px;">• ${escapeHtml(it.label)}</div>`).join('') : '<small style="color:#94a3b8; font-style:italic;">(Ninguno)</small>'}
              </div>
            </div>
          `
        }
      } else if (act.type === 'ordering') {
        const steps = act.details?.ordering?.steps || []
        if (!isStudent) {
          const scrambled = scrambleOrderingSteps(steps)
          answerBodyHtml = `
            <p class="exam-subtext">Numera del 1 al ${steps.length} los pasos en orden cronológico o procesal:</p>
            ${scrambled.map((step) => `
              <div class="order-row">
                <span class="order-num-box">[ &nbsp;&nbsp; ]</span>
                <span>${escapeHtml(step)}</span>
              </div>
            `).join('')}
          `
        } else {
          let studentSteps: string[] = []
          if (structuredResp && structuredResp.type === 'ordering') {
            studentSteps = structuredResp.order
          } else {
            studentSteps = rawResponse.split('→').map((s) => s.trim()).filter(Boolean)
          }
          if (!studentSteps.length) studentSteps = steps
          answerBodyHtml = `
            <div class="answer-badge-student">✓ Secuencia procesal entregada por el estudiante:</div>
            <div class="order-list-student">
              ${studentSteps.map((step, idx) => `
                <div class="order-row choice-selected">
                  <span class="order-num-badge">Paso ${idx + 1}</span>
                  <span>${escapeHtml(step)}</span>
                </div>
              `).join('')}
            </div>
          `
        }
      } else if (act.type === 'scenario') {
        const situation = act.details?.scenario?.situation || ''
        const stages = act.details?.scenario?.stages || []
        if (!isStudent) {
          answerBodyHtml = `
            ${situation ? `<div class="situation-box"><b>Contexto del dilema:</b> ${escapeHtml(situation)}</div>` : ''}
            ${stages.map((stg, stgIdx) => `
              <div class="scenario-stage-box">
                <b>Etapa ${stgIdx + 1}: ${escapeHtml(stg.prompt)}</b>
                ${stg.options.map((opt, optIdx) => `
                  <div class="choice-row">
                    <span class="choice-letter">(${String.fromCharCode(65 + optIdx)})</span>
                    <span>${escapeHtml(opt.text)}</span>
                  </div>
                `).join('')}
              </div>
            `).join('')}
          `
        } else {
          const stageChoices = rawResponse.split('|').map((t) => t.trim()).filter(Boolean)
          answerBodyHtml = `
            ${situation ? `<div class="situation-box"><b>Contexto del dilema:</b> ${escapeHtml(situation)}</div>` : ''}
            <div class="answer-badge-student">✓ Decisiones tomadas por el estudiante:</div>
            ${stages.map((stg, stgIdx) => {
              let choiceText = ''
              if (structuredResp && structuredResp.type === 'scenario') {
                const choiceId = structuredResp.choices[stg.id]
                const opt = stg.options.find((o) => o.id === choiceId || o.text === choiceId)
                choiceText = opt?.text || choiceId || ''
              } else {
                const studentChoice = stageChoices.find((c) => c.startsWith(`Etapa ${stgIdx + 1}:`)) || stageChoices[stgIdx] || ''
                choiceText = studentChoice.includes(':') ? studentChoice.split(':')[1]?.trim() : studentChoice
              }
              return `
                <div class="scenario-stage-box">
                  <b>Etapa ${stgIdx + 1}: ${escapeHtml(stg.prompt)}</b>
                  <div class="choice-row choice-selected" style="margin-top: 6px;">
                    ➔ <span>${escapeHtml(choiceText || '(Sin decisión registrada)')}</span>
                  </div>
                </div>
              `
            }).join('')}
          `
        }
      } else if (act.type === 'multiSelect') {
        const msDetails = act.details?.multiSelect as any
        const rawOptions = (msDetails?.options || (act as any).options || []) as Array<string | { id?: string; label: string }>
        const options = rawOptions.map((opt, idx) => {
          if (typeof opt === 'string') return { id: `opt-${idx}`, label: opt }
          return { id: opt.id || `opt-${idx}`, label: opt.label || '' }
        })
        if (!isStudent) {
          answerBodyHtml = `
            <div class="exam-subtext">Selecciona todas las opciones que consideres correctas (marca con una cruz las casillas):</div>
            ${options.map((opt, idx) => {
              const letter = String.fromCharCode(65 + idx)
              return `
                <div class="choice-row">
                  <span class="exam-check-box" style="padding: 2px 8px; margin-right: 8px;">[ &nbsp; ]</span>
                  <span class="choice-letter">(${letter})</span>
                  <span>${escapeHtml(opt.label)}</span>
                </div>
              `
            }).join('')}
          `
        } else {
          const studentValues = structuredResp && structuredResp.type === 'multiSelect'
            ? structuredResp.values
            : rawResponse.split(/[,|\n]/).map((s) => s.trim()).filter(Boolean)
          answerBodyHtml = `
            <div class="answer-badge-student">✓ Opciones marcadas por el estudiante:</div>
            ${options.map((opt, idx) => {
              const letter = String.fromCharCode(65 + idx)
              const isSelected = studentValues.includes(opt.id) || studentValues.includes(opt.label)
              return `
                <div class="choice-row ${isSelected ? 'choice-selected' : ''}">
                  <span class="choice-check">${isSelected ? '☑' : '☐'}</span>
                  <span class="choice-letter">(${letter})</span>
                  <span>${escapeHtml(opt.label)}</span>
                  ${isSelected ? '<span class="selected-tag">← [Marcada por el estudiante]</span>' : ''}
                </div>
              `
            }).join('')}
          `
        }
      } else if (act.type === 'fillBlanks') {
        const fbDetails = act.details?.fillBlanks as any
        const textWithBlanks = fbDetails?.textWithBlanks || (act as any).textWithBlanks || act.prompt || ''
        const blanks = (fbDetails?.blanks || (act as any).blanks || []) as Array<{ id: string; answer?: string }>
        const distractors = (fbDetails?.distractors || (act as any).distractors || []) as string[]
        const bank = (fbDetails?.bank && Array.isArray(fbDetails.bank) && fbDetails.bank.length > 0)
          ? fbDetails.bank
          : [...blanks.map((b: any) => b.answer || ''), ...distractors].filter(Boolean)
        if (!isStudent) {
          const renderedText = escapeHtml(textWithBlanks).replace(/\{\{(\d+)\}\}/g, (_m: string, n: string) => `<u>&nbsp;&nbsp;[ Espacio ${n} ]&nbsp;&nbsp;</u>`)
          answerBodyHtml = `
            <div class="exam-subtext">Completa cada espacio numerado seleccionando la palabra adecuada del banco de opciones:</div>
            <div style="font-size: 13.5px; line-height: 1.8; margin-bottom: 12px; padding: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px;">
              ${renderedText}
            </div>
            ${bank.length > 0 ? `
              <div style="margin-top: 8px;">
                <b style="font-size: 12px; color: #475569;">Banco de fichas / palabras disponibles:</b>
                <div style="margin-top: 4px; display: flex; flex-wrap: wrap; gap: 6px;">
                  ${bank.map((w: string) => `<span style="border: 1px solid #cbd5e1; background: #ffffff; padding: 3px 10px; border-radius: 4px; font-size: 12px; font-weight: 600;">${escapeHtml(w)}</span>`).join('')}
                </div>
              </div>
            ` : ''}
          `
        } else {
          const answersMap: Record<string, string> = structuredResp && structuredResp.type === 'fillBlanks'
            ? structuredResp.answers
            : {}
          if (!Object.keys(answersMap).length && rawResponse) {
            rawResponse.split('|').forEach((tok) => {
              const parts = tok.split(':').map((s) => s.trim())
              if (parts.length === 2) answersMap[parts[0]] = parts[1]
            })
          }
          answerBodyHtml = `
            <div class="answer-badge-student">✓ Palabras completadas por el estudiante:</div>
            <div style="font-size: 13.5px; line-height: 1.8; margin-bottom: 12px; padding: 10px; background: #f0fdf4; border: 1px solid #86efac; border-radius: 6px;">
              ${escapeHtml(textWithBlanks).replace(/\{\{(\d+)\}\}/g, (_m: string, n: string) => {
                const blankObj = blanks[Number(n) - 1]
                const ansVal = answersMap[blankObj?.id || `blank_${n}`] || answersMap[n] || answersMap[`Espacio ${n}`] || '(Vacío)'
                return `<b style="text-decoration: underline; color: #166534;">[${escapeHtml(ansVal)}]</b>`
              })}
            </div>
            ${blanks.length > 0 ? `
              <table class="matching-table" style="margin-top: 8px;">
                <thead>
                  <tr>
                    <th style="width: 35%;">Espacio</th>
                    <th style="width: 65%;">Respuesta registrada</th>
                  </tr>
                </thead>
                <tbody>
                  ${blanks.map((b: any, idx: number) => {
                    const val = answersMap[b.id] || answersMap[String(idx + 1)] || answersMap[`Espacio ${idx + 1}`] || rawResponse
                    return `
                      <tr>
                        <td><b>Espacio ${idx + 1} (${escapeHtml(b.id || `blank_${idx + 1}`)})</b></td>
                        <td class="choice-selected">✍ ${escapeHtml(val || '(Sin respuesta)')}</td>
                      </tr>
                    `
                  }).join('')}
                </tbody>
              </table>
            ` : ''}
          `
        }
      } else if (act.type === 'spotError') {
        const seDetails = act.details?.spotError as any
        const rawSegments = (seDetails?.segments || (act as any).segments || []) as Array<{ id?: string; text?: string; hasError?: boolean }>
        const segments = rawSegments.map((s, idx) => ({
          id: s.id || `seg-${idx + 1}`,
          text: s.text || (typeof s === 'string' ? s : ''),
        }))
        if (!isStudent) {
          answerBodyHtml = `
            <div class="exam-subtext">Lee con atención y marca con una cruz (X) cuál de los siguientes fragmentos contiene un error conceptual:</div>
            ${segments.map((seg, idx) => {
              const letter = String.fromCharCode(65 + idx)
              return `
                <div class="choice-row" style="margin-bottom: 6px; padding: 6px 10px; border: 1px solid #e2e8f0; border-radius: 6px;">
                  <span class="exam-check-box" style="padding: 2px 8px; margin-right: 8px;">( &nbsp; )</span>
                  <span class="choice-letter">(${letter})</span>
                  <span>${escapeHtml(seg.text)}</span>
                </div>
              `
            }).join('')}
            <div style="margin-top: 10px; font-size: 12px; color: #64748b;">
              Escribe la corrección del fragmento erróneo:
              <div style="margin-top: 4px; border-bottom: 1px dashed #94a3b8; height: 22px;"></div>
            </div>
          `
        } else {
          const selectedSegId = structuredResp && structuredResp.type === 'spotError' ? structuredResp.value : rawResponse
          answerBodyHtml = `
            <div class="answer-badge-student">✓ Fragmento señalado con error por el estudiante:</div>
            ${segments.map((seg, idx) => {
              const letter = String.fromCharCode(65 + idx)
              const isSelected = selectedSegId === seg.id || selectedSegId === seg.text
              return `
                <div class="choice-row ${isSelected ? 'choice-selected' : ''}" style="margin-bottom: 6px; padding: 6px 10px; border: 1px solid ${isSelected ? '#86efac' : '#e2e8f0'}; border-radius: 6px;">
                  <span class="choice-check">${isSelected ? '●' : '○'}</span>
                  <span class="choice-letter">(${letter})</span>
                  <span>${escapeHtml(seg.text)}</span>
                  ${isSelected ? '<span class="selected-tag">← [Señalado con error]</span>' : ''}
                </div>
              `
            }).join('')}
          `
        }
      } else if (act.type === 'markWords') {
        const mwDetails = act.details?.markWords as any
        const rawText = mwDetails?.text || (act as any).text || act.prompt || ''
        const parsed = parseMarkWordsText(rawText)
        if (!isStudent) {
          const textDisplay = parsed.segments.length > 0
            ? parsed.segments.map((seg) => {
                if (seg.kind === 'text') return escapeHtml(seg.text)
                return `<span style="display: inline-block; border: 1px solid #94a3b8; border-radius: 4px; padding: 1px 6px; background: #ffffff; margin: 0 2px;">( &nbsp; ) <b>${escapeHtml(seg.text)}</b></span>`
              }).join('')
            : escapeHtml(rawText)
          answerBodyHtml = `
            <div class="exam-subtext">Lee el siguiente párrafo y encierra en un círculo o marca las palabras clave solicitadas:</div>
            <div style="font-size: 13.5px; line-height: 2.0; padding: 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px;">
              ${textDisplay}
            </div>
          `
        } else {
          const selectedWords = structuredResp && structuredResp.type === 'markWords'
            ? structuredResp.values
            : rawResponse.split(/[,|\n]/).map((s) => s.trim()).filter(Boolean)
          const studentDisplay = parsed.segments.length > 0
            ? parsed.segments.map((seg) => {
                if (seg.kind === 'text') return escapeHtml(seg.text)
                const isSelected = selectedWords.includes(seg.id) || selectedWords.includes(seg.text)
                return `<span style="display: inline-block; border: 1px solid ${isSelected ? '#86efac' : '#cbd5e1'}; background: ${isSelected ? '#dcfce7' : '#ffffff'}; color: ${isSelected ? '#14532d' : '#334155'}; font-weight: ${isSelected ? '700' : '500'}; border-radius: 4px; padding: 2px 6px; margin: 0 2px;">${isSelected ? '✓ ' : ''}${escapeHtml(seg.text)}</span>`
              }).join('')
            : escapeHtml(rawText)
          answerBodyHtml = `
            <div class="answer-badge-student">✓ Palabras marcadas en el texto por el estudiante:</div>
            <div style="font-size: 13.5px; line-height: 1.8; margin-bottom: 12px; padding: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px;">
              ${studentDisplay}
            </div>
            ${selectedWords.length > 0 ? `
              <div style="font-size: 12px; color: #475569;">
                <b>Términos seleccionados:</b> ${selectedWords.map((w) => escapeHtml(w)).join(' · ')}
              </div>
            ` : '<div style="font-size: 12px; color: #94a3b8; font-style: italic;">(Ningún término marcado)</div>'}
          `
        }
      } else if (act.type === 'gridCheck') {
        const gcDetails = act.details?.gridCheck as any
        const rows = (gcDetails?.rows || (act as any).rows || []) as Array<{ id: string; label: string }>
        const columns = (gcDetails?.columns || (act as any).columns || []) as Array<{ id: string; label: string }>
        if (!isStudent) {
          answerBodyHtml = `
            <div class="exam-subtext">Marca con una cruz (X) en cada casilla según corresponda:</div>
            <table class="exam-table matching-table" style="width: 100%; border-collapse: collapse; margin-top: 8px;">
              <thead>
                <tr style="background: #f1f5f9;">
                  <th style="padding: 8px 10px; border: 1px solid #cbd5e1; text-align: left;">Elemento / Vía</th>
                  ${columns.map((col) => `<th style="padding: 8px 10px; border: 1px solid #cbd5e1; text-align: center;">${escapeHtml(col.label)}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${rows.map((row) => `
                  <tr>
                    <td style="padding: 8px 10px; border: 1px solid #cbd5e1; font-weight: 600;">${escapeHtml(row.label)}</td>
                    ${columns.map(() => `
                      <td style="padding: 8px 10px; border: 1px solid #cbd5e1; text-align: center; font-size: 14px;">
                        [ &nbsp;&nbsp;&nbsp; ]
                      </td>
                    `).join('')}
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `
        } else {
          const markedCells = structuredResp && structuredResp.type === 'gridCheck'
            ? structuredResp.values
            : rawResponse.split(/[,|\n]/).map((s) => s.trim()).filter(Boolean)
          answerBodyHtml = `
            <div class="answer-badge-student">✓ Casillas marcadas por el estudiante en la matriz:</div>
            <table class="exam-table matching-table" style="width: 100%; border-collapse: collapse; margin-top: 8px;">
              <thead>
                <tr style="background: #f1f5f9;">
                  <th style="padding: 8px 10px; border: 1px solid #cbd5e1; text-align: left;">Elemento / Vía</th>
                  ${columns.map((col) => `<th style="padding: 8px 10px; border: 1px solid #cbd5e1; text-align: center;">${escapeHtml(col.label)}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${rows.map((row) => `
                  <tr>
                    <td style="padding: 8px 10px; border: 1px solid #cbd5e1; font-weight: 600;">${escapeHtml(row.label)}</td>
                    ${columns.map((col) => {
                      const cellKey = `${row.id}:${col.id}`
                      const cellKeyAlt = `${row.label}:${col.label}`
                      const isChecked = markedCells.includes(cellKey) || markedCells.includes(cellKeyAlt)
                      return `
                        <td style="padding: 8px 10px; border: 1px solid #cbd5e1; text-align: center; ${isChecked ? 'background: #f0fdf4;' : ''}">
                          ${isChecked ? '<span style="color: #15803d; font-weight: 700; font-size: 14px;">☑ Marcada</span>' : '<span style="color: #94a3b8; font-size: 13px;">☐</span>'}
                        </td>
                      `
                    }).join('')}
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `
        }
      }

      if (isStudent && !wasOmitted && !answerBodyHtml && rawResponse) {
        answerBodyHtml = `
          <div class="answer-badge-student">
            ✓ Respuesta entregada: <b>${escapeHtml(rawResponse)}</b>
          </div>
        `
      }

      if (!isStudent && !answerBodyHtml) {
        answerBodyHtml = `
          <div class="exam-subtext">Responde en el espacio a continuación:</div>
          <div style="margin-top: 8px; border-bottom: 1px dashed #94a3b8; height: 28px;"></div>
        `
      }

      return `
        <article class="question-card">
          <div class="q-top">
            <div class="q-badge">
              <span class="q-num">Pregunta ${qNum}</span>
              <span class="q-type">${escapeHtml(formatLabel)}</span>
            </div>
            <span class="q-score">[${pts} pts]</span>
          </div>
          <h3 class="q-title">${escapeHtml(actTitle)}</h3>
          <p class="q-prompt">${escapeHtml(actPrompt)}</p>
          <div class="answer-block">
            ${answerBodyHtml}
          </div>
        </article>
      `
    })
    .join('')

  const fieldsBlock = !isStudent
    ? `
      <div class="fields-grid">
        <div class="field-row">
          <span class="field-label">Estudiante:</span>
          <span class="field-line"></span>
        </div>
        <div class="field-row">
          <span class="field-label">Fecha:</span>
          <span class="field-line" style="max-width: 180px;"></span>
          <span class="field-label" style="min-width: 60px; margin-left: 16px;">Puntaje:</span>
          <span class="field-line" style="max-width: 140px;"></span>
        </div>
      </div>
    `
    : `
      <div class="fields-grid">
        <div class="field-row">
          <span class="field-label">Estudiante:</span>
          <span class="field-val" style="font-size: 14px; color: #165c4d;">${escapeHtml(attempt?.studentName || '')}</span>
        </div>
        <div class="field-row">
          <span class="field-label">Entrega:</span>
          <span class="field-val">${formatDateTime(attempt?.finishedAt || new Date().toISOString())}</span>
          <span class="field-label" style="min-width: 70px; margin-left: 16px;">Estado:</span>
          <span class="field-val">${attempt?.status === 'timeout' ? 'Tiempo completado' : 'Finalizada y entregada'}</span>
        </div>
        <div class="field-row">
          <span class="field-label">Resumen:</span>
          <span class="field-val"><b>${attempt?.answeredCount || 0}</b> respondidas · <b>${attempt?.omittedCount || 0}</b> omitidas (${attempt?.totalQuestions || receiptEntries.length} preguntas en total)</span>
        </div>
      </div>
    `

  const isConfirmed = submissionStatus === 'confirmed'
  const isRejected = submissionStatus === 'rejected'
  const metaSubtitle = !isStudent
    ? `Código de sala: <b>${escapeHtml(room.code)}</b> · Total preguntas en papel: <b>${receiptEntries.length}</b> · Valor por pregunta: <b>${room.scorePerQuestion} pts</b> (${receiptEntries.length * room.scorePerQuestion} pts totales)${excludedScenarios.length > 0 ? ` · <span style="color:#b45309; font-weight:600;">(${excludedScenarios.length} actividad(es) interactiva(s) omitida(s) para papel)</span>` : ''}`
    : `Código de sala: <b>${escapeHtml(room.code)}</b> · Evaluación: <b>${escapeHtml(room.name)}</b> · Total preguntas: <b>${receiptEntries.length}</b> · Estado: <b>${isConfirmed ? 'Confirmado en servidor' : isRejected ? 'Respaldo local no confirmado (Rechazado)' : 'Respaldo local (Pendiente)'}</b>`

  const footerText = !isStudent
    ? `EvaluEdu · Hoja de evaluación formal para el aula · Aprendizaje activo`
    : isConfirmed
      ? `EvaluEdu · Comprobante oficial de evaluación entregada · Tus respuestas han sido registradas y confirmadas en el servidor docente.`
      : isRejected
        ? `EvaluEdu · Respaldo local no confirmado · El servidor rechazó la entrega${submissionError ? ` (${submissionError})` : ''}. Conserva este documento como respaldo local.`
        : `EvaluEdu · Comprobante de respaldo local (Pendiente de envío) · Las respuestas están pendientes de confirmación remota por el servidor docente.`

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      margin: 1.2cm;
      size: letter portrait;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #1e293b;
      background: #f8fafc;
      line-height: 1.5;
      padding: 24px;
    }
    .doc-container {
      max-width: 820px;
      margin: 0 auto;
      background: #ffffff;
      padding: 32px 36px;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      box-shadow: 0 4px 16px rgba(0,0,0,0.06);
    }
    .doc-actions {
      display: flex;
      justify-content: flex-end;
      gap: 12px;
      max-width: 820px;
      margin: 0 auto 16px auto;
    }
    .btn-action {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 10px 18px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      text-decoration: none;
      border: 1px solid transparent;
      transition: all 0.15s ease;
    }
    .btn-print {
      background: #165c4d;
      color: #ffffff;
    }
    .btn-print:hover {
      background: #12493d;
    }
    .btn-close {
      background: #ffffff;
      color: #475569;
      border-color: #cbd5e1;
    }
    .btn-close:hover {
      background: #f1f5f9;
    }
    .exam-header {
      border-bottom: 2px solid #0f172a;
      padding-bottom: 14px;
      margin-bottom: 20px;
    }
    .brand-badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
    }
    .brand-logo {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      background: #165c4d;
      color: #ffffff;
      border-radius: 6px;
      font-weight: 800;
      font-size: 15px;
    }
    .brand-text {
      font-size: 15px;
      font-weight: 800;
      color: #165c4d;
      letter-spacing: -0.01em;
    }
    .brand-sub {
      font-size: 11px;
      color: #64748b;
      margin-left: 6px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .exam-title {
      font-size: 22px;
      font-weight: 800;
      color: #0f172a;
      margin: 8px 0 4px;
    }
    .exam-meta-line {
      font-size: 12.5px;
      color: #475569;
      margin-bottom: 12px;
    }
    .fields-grid {
      display: grid;
      gap: 8px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 12px 16px;
      margin-top: 10px;
    }
    .field-row {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 12.5px;
    }
    .field-label {
      font-weight: 700;
      color: #334155;
      min-width: 90px;
    }
    .field-val {
      color: #0f172a;
      font-weight: 600;
    }
    .field-line {
      flex: 1;
      height: 1px;
      border-bottom: 1px dashed #94a3b8;
    }
    .instructions-box {
      margin-top: 12px;
      padding: 10px 14px;
      background: #f1f5f9;
      border-left: 4px solid #165c4d;
      border-radius: 4px;
      font-size: 12.5px;
      color: #334155;
    }
    .questions-container {
      display: grid;
      gap: 20px;
      margin-top: 20px;
    }
    .question-card {
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 16px 18px;
      background: #ffffff;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .q-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
    }
    .q-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 700;
    }
    .q-num {
      background: #165c4d;
      color: #ffffff;
      padding: 3px 8px;
      border-radius: 5px;
    }
    .q-type {
      background: #f1f5f9;
      color: #475569;
      padding: 3px 8px;
      border-radius: 5px;
    }
    .q-score {
      font-size: 12px;
      font-weight: 700;
      color: #b45309;
    }
    .q-title {
      font-size: 15px;
      font-weight: 700;
      color: #0f172a;
      margin-bottom: 6px;
    }
    .q-prompt {
      font-size: 13px;
      color: #334155;
      line-height: 1.5;
      margin-bottom: 12px;
    }
    .answer-block {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px dashed #e2e8f0;
    }
    .answer-badge-student {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #ecfdf5;
      border: 1px solid #6ee7b7;
      color: #065f46;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 700;
      margin-bottom: 8px;
    }
    .answer-omitted-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #fffbeb;
      border: 1px solid #fde68a;
      color: #92400e;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
    }
    .choice-row {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 6px 10px;
      border-radius: 6px;
      font-size: 13px;
      margin-bottom: 4px;
    }
    .choice-check {
      font-weight: 700;
      color: #165c4d;
      min-width: 18px;
    }
    .choice-letter {
      font-weight: 700;
      color: #165c4d;
      min-width: 22px;
    }
    .choice-selected {
      background: #f0fdf4;
      border: 1px solid #86efac;
      font-weight: 600;
      color: #14532d;
    }
    .selected-tag {
      font-size: 11px;
      color: #15803d;
      font-weight: 700;
      margin-left: auto;
    }
    .exam-check-box {
      padding: 6px 14px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      background: #f8fafc;
      font-weight: 600;
      font-size: 13px;
      display: inline-block;
      margin-right: 12px;
    }
    .grid-2-cols {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
      font-size: 12.5px;
    }
    .match-item {
      padding: 6px 0;
      border-bottom: 1px dotted #cbd5e1;
    }
    .matching-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
      margin-top: 6px;
    }
    .matching-table th, .matching-table td {
      padding: 8px 10px;
      border: 1px solid #e2e8f0;
      text-align: left;
    }
    .matching-table th {
      background: #f8fafc;
      font-weight: 700;
      color: #334155;
    }
    .sorting-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 12px;
      margin-top: 8px;
    }
    .sorting-col {
      border: 1px dashed #94a3b8;
      border-radius: 8px;
      padding: 10px;
      background: #f8fafc;
      min-height: 90px;
    }
    .sorting-col-title {
      font-size: 12px;
      font-weight: 700;
      color: #165c4d;
      margin-bottom: 6px;
      padding-bottom: 4px;
      border-bottom: 1px solid #cbd5e1;
    }
    .sort-lines span {
      display: block;
      height: 1px;
      border-bottom: 1px dotted #cbd5e1;
      margin: 16px 0;
    }
    .classified-chip {
      font-size: 12px;
      color: #0f172a;
      padding: 3px 0;
    }
    .order-row {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 13px;
      margin-bottom: 6px;
      padding: 5px 8px;
      border-radius: 6px;
    }
    .order-num-box {
      font-family: monospace;
      font-weight: 700;
      color: #475569;
    }
    .order-num-badge {
      background: #165c4d;
      color: #ffffff;
      font-size: 11px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 4px;
    }
    .situation-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 10px;
      font-size: 12.5px;
    }
    .scenario-stage-box {
      margin-top: 8px;
      padding: 8px 10px;
      background: #f8fafc;
      border-radius: 6px;
      font-size: 12.5px;
    }
    .exam-subtext {
      font-size: 12.5px;
      color: #475569;
      margin-bottom: 8px;
    }
    .doc-footer {
      margin-top: 32px;
      padding-top: 14px;
      border-top: 1px solid #cbd5e1;
      font-size: 11px;
      color: #64748b;
      text-align: center;
      line-height: 1.5;
    }
    @media (max-width: 600px) {
      body {
        padding: 10px 8px;
      }
      .doc-container {
        padding: 16px 12px;
        border-radius: 8px;
      }
      .field-row {
        flex-wrap: wrap;
        gap: 6px;
      }
      .field-label {
        min-width: auto;
      }
      .exam-title {
        font-size: 18px;
      }
      .doc-actions {
        flex-wrap: wrap;
        gap: 8px;
      }
      .btn-action {
        flex: 1;
        min-width: 130px;
        justify-content: center;
        text-align: center;
        padding: 8px 12px;
        font-size: 12px;
      }
      .q-top {
        flex-wrap: wrap;
        gap: 6px;
      }
    }
    @media print {
      body {
        padding: 0 !important;
        background: #ffffff !important;
      }
      .doc-container {
        border: none !important;
        box-shadow: none !important;
        padding: 0 !important;
        max-width: 100% !important;
      }
      .doc-actions, .no-print {
        display: none !important;
      }
      .question-card {
        page-break-inside: avoid !important;
        break-inside: avoid !important;
        border: 1px solid #cbd5e1 !important;
      }
    }
  </style>
</head>
<body>
  <div class="doc-actions no-print">
    <button type="button" class="btn-action btn-close" onclick="window.close()">✕ Cerrar</button>
    <button type="button" class="btn-action btn-print" onclick="window.print()">🖨 Imprimir o Guardar PDF</button>
  </div>
  <div class="doc-container">
    <header class="exam-header">
      <div class="brand-badge">
        <span class="brand-logo">E</span>
        <span class="brand-text">EvaluEdu</span>
        <span class="brand-sub">${isStudent ? (isConfirmed ? 'Comprobante oficial de entrega' : isRejected ? 'Respaldo local no confirmado' : 'Comprobante de respaldo local (Pendiente de envío)') : 'Evaluación de aprendizaje activo'}</span>
      </div>
      <h1 class="exam-title">${escapeHtml(room.name)}</h1>
      <div class="exam-meta-line">${metaSubtitle}</div>
      ${fieldsBlock}
      ${room.instructions ? `<div class="instructions-box"><b>Instrucciones:</b> ${escapeHtml(room.instructions)}</div>` : ''}
    </header>

    <main class="questions-container">
      ${questionsHtml}
    </main>

    <footer class="doc-footer">
      ${escapeHtml(footerText)}
    </footer>
  </div>
</body>
</html>`
}

function printExamDocument(html: string) {
  try {
    const iframe = document.createElement('iframe')
    iframe.style.position = 'fixed'
    iframe.style.right = '0'
    iframe.style.bottom = '0'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = '0'
    document.body.appendChild(iframe)

    const doc = iframe.contentWindow?.document || iframe.contentDocument
    if (doc) {
      doc.open()
      doc.write(html)
      doc.close()
      setTimeout(() => {
        iframe.contentWindow?.focus()
        iframe.contentWindow?.print()
        setTimeout(() => {
          try {
            document.body.removeChild(iframe)
          } catch (_) {}
        }, 1200)
      }, 350)
      return
    }
  } catch (err) {
    console.warn('Iframe print falló:', err)
  }

  const win = window.open('', '_blank')
  if (win) {
    win.document.open()
    win.document.write(html)
    win.document.close()
    setTimeout(() => {
      win.focus()
      win.print()
    }, 400)
    return
  }

  window.print()
}

function downloadExamHtmlDocument(filename: string, html: string) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  URL.revokeObjectURL(link.href)
}

function ExamDocumentModal({
  mode,
  room,
  activities,
  attempt,
  studentResponses,
  questionOrderIds,
  submissionStatus,
  submissionError,
  onClose,
}: {
  mode: 'blank' | 'student'
  room: Room
  activities: Activity[]
  attempt?: StudentAttempt | null
  studentResponses?: Record<number, ActivityResponse>
  questionOrderIds?: string[]
  submissionStatus?: StudentSubmissionStatus
  submissionError?: string | null
  onClose: () => void
}) {
  const isStudent = mode === 'student'
  const isConfirmed = submissionStatus === 'confirmed'
  const isRejected = submissionStatus === 'rejected'
  const receiptEntries = resolveStudentReceiptEntries({
    mode,
    roomActivityIds: room.activities,
    activities,
    attemptAnswers: attempt?.answers,
    questionOrderIds,
    studentResponses,
  })
  const excludedScenarios: Activity[] = []
  const hasPrintableQuestions = receiptEntries.length > 0

  const htmlDoc = generateExamHtmlDocument({
    mode,
    room,
    activities,
    attempt,
    studentResponses,
    questionOrderIds,
    submissionStatus,
    submissionError,
  })

  const filename = isStudent
    ? `${isConfirmed ? 'comprobante' : isRejected ? 'respaldo-no-confirmado' : 'respaldo-local'}-${room.code}-${(attempt?.studentName || 'estudiante').trim().replace(/\s+/g, '_')}.html`
    : `examen-${room.code}.html`

  const handlePrint = () => {
    if (!hasPrintableQuestions) return
    printExamDocument(htmlDoc)
  }

  const handleDownload = () => {
    if (!hasPrintableQuestions) return
    downloadExamHtmlDocument(filename, htmlDoc)
  }

  return (
    <div className="modal-backdrop print-active-backdrop">
      <div className="modal-card blank-exam-modal printable-template">
        <div className="modal-head no-print">
          <div>
            <p className="eyebrow">{isStudent ? (isRejected ? 'RESPALDO LOCAL NO CONFIRMADO' : 'COMPROBANTE DE EVALUACIÓN') : 'RESPALDO IMPRESO / CONTINGENCIA'}</p>
            <h2>
              {isStudent
                ? isConfirmed
                  ? 'Comprobante oficial de examen entregado'
                  : isRejected
                    ? 'Respaldo local no confirmado de examen'
                    : 'Respaldo local de examen (Pendiente de envío)'
                : 'Examen en blanco para el aula'}
            </h2>
            <p className="modal-subtitle">
              {isStudent
                ? isRejected
                  ? 'Respaldo local con las respuestas capturadas en tu intento (sin confirmación en el servidor).'
                  : 'Documento con tus respuestas registradas, listo para imprimir o guardar en PDF.'
                : 'Hoja de evaluación lista para fotocopiar o responder en papel si no hay internet o computadoras.'}
            </p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>

        {/* Banner pedagógico informativo cuando se excluyen escenarios en papel */}
        {!isStudent && excludedScenarios.length > 0 && (
          <div className="exam-scenario-warning-banner no-print">
            <span className="warning-banner-icon">💡</span>
            <div className="warning-banner-copy">
              <b>Aviso pedagógico sobre actividades interactivas:</b>
              <p>
                Esta sala incluye {excludedScenarios.length} actividad{excludedScenarios.length === 1 ? '' : 'es'} de tipo <i>Escenario de decisiones</i> ({excludedScenarios.map((s) => `«${s.title}»`).join(', ')}). Debido a que los escenarios requieren interactividad secuencial y retroalimentación inmediata, <b>se han omitido de esta versión impresa</b> para salvaguardar la validez de la evaluación. La prueba en papel se organizó automáticamente con las {receiptEntries.length} actividades restantes ({receiptEntries.length * room.scorePerQuestion} pts totales).
              </p>
            </div>
          </div>
        )}

        {/* Alerta si la sala solo contenía escenarios */}
        {!isStudent && !hasPrintableQuestions && (
          <div className="exam-scenario-warning-banner error no-print">
            <span className="warning-banner-icon">⚠️</span>
            <div className="warning-banner-copy">
              <b>Sala sin preguntas imprimibles en papel:</b>
              <p>
                Esta sala contiene exclusivamente escenarios interactivos para pantalla. Para habilitar la descarga o impresión en papel, agrega al menos una actividad de selección única, falso/verdadero, asociación, clasificación u ordenamiento.
              </p>
            </div>
          </div>
        )}

        <div className="exam-preview-frame-wrap">
          <iframe
            title="Vista previa de examen"
            srcDoc={htmlDoc}
            className="exam-preview-frame"
          />
        </div>

        <div className="modal-actions no-print">
          <button type="button" className="outline-button" onClick={onClose}>
            Cerrar
          </button>
          <button
            type="button"
            className="outline-button"
            onClick={handleDownload}
            disabled={!hasPrintableQuestions}
            title={hasPrintableQuestions ? 'Descargar archivo HTML autónomo para abrir en cualquier dispositivo' : 'No hay preguntas imprimibles'}
          >
            📥 Descargar archivo (.html)
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={handlePrint}
            disabled={!hasPrintableQuestions}
            title={hasPrintableQuestions ? 'Imprimir directamente o guardar en PDF' : 'No hay preguntas imprimibles'}
          >
            🖨 Imprimir o Guardar PDF
          </button>
        </div>
      </div>
    </div>
  )
}

function BlankExamModal({ room, activities, onClose }: { room: Room; activities: Activity[]; onClose: () => void }) {
  return <ExamDocumentModal mode="blank" room={room} activities={activities} onClose={onClose} />
}

function RoomsView({
  rooms,
  activities,
  templates = [],
  initialActivityIds,
  onClearInitialActivities,
  onCreate,
  onTransition,
  onDuplicate,
  onShare,
  onDelete,
  onNavigateToContent,
  onNavigateToProposals,
  onHome,
}: {
  rooms: Room[]
  activities: Activity[]
  templates?: EvaluationTemplate[]
  initialActivityIds?: string[] | null
  onClearInitialActivities?: () => void
  onCreate: (settings: RoomSettings) => void
  onTransition: (id: string, status: RoomStatus) => void
  onDuplicate: (room: Room) => void
  onShare: (room: Room) => void
  onDelete: (room: Room) => void
  onNavigateToContent?: () => void
  onNavigateToProposals?: () => void
  onHome: () => void
}) {
  const [showContentPicker, setShowContentPicker] = useState(false)
  const [showBuilder, setShowBuilder] = useState(() => Boolean(initialActivityIds && initialActivityIds.length > 0))
  const [builderInitialIds, setBuilderInitialIds] = useState<string[] | undefined>(() => initialActivityIds ?? undefined)
  const [builderInitialName, setBuilderInitialName] = useState<string | undefined>()
  const [printingRoom, setPrintingRoom] = useState<Room | null>(null)
  const publishedActivities = activities.filter((item) => item.status === 'published')

  return (
    <>
      <PageIntro
        eyebrow="EXPERIENCIAS EN VIVO"
        title="Salas para tu grupo"
        description="Configura, abre y controla cada evaluación desde un solo lugar."
        action={
          <div className="room-create-actions">
            <button
              className="outline-button"
              onClick={() => {
                setBuilderInitialIds(undefined)
                setBuilderInitialName(undefined)
                setShowBuilder(true)
              }}
              title="Configuración técnica directa"
            >
              ⚙ Ajustes del examen
            </button>
            <button
              className="primary-button"
              onClick={() => setShowContentPicker(true)}
            >
              ＋ Nueva sala
            </button>
          </div>
        }
      />
      <div className="room-rules">
        <span>01</span>
        <p>
          <b>Lista para iniciar</b>
          <br />
          <small>Revisa los ajustes antes de abrirla.</small>
        </p>
        <span>02</span>
        <p>
          <b>En espera</b>
          <br />
          <small>Comparte el código y espera al grupo.</small>
        </p>
        <span>03</span>
        <p>
          <b>En curso</b>
          <br />
          <small>Al iniciar, la sala queda bloqueada.</small>
        </p>
      </div>

      <div className="rooms-list">
        {rooms.map((room) => (
          <article className={'room-card room-' + room.status} key={room.id}>
            <div className="room-card-head">
              <div>
                <span className={'room-status ' + room.status} /> {roomStatusLabel(room.status)}
                <h2>{room.name}</h2>
                <p className="room-instructions">{room.instructions}</p>
              </div>
              <div className="room-code">
                <small>CÓDIGO DE ACCESO</small>
                <b>{room.code}</b>
                {room.status !== 'archived' && room.status !== 'finished' && (
                  <button className="text-button" onClick={() => onShare(room)}>
                    Copiar código
                  </button>
                )}
              </div>
            </div>
            <div className="room-card-meta">
              <span>📅 Creada: {formatDateTime(room.createdAt)}</span>
              <span>⌘ {room.questionCount} preguntas</span>
              <span>♧ Máx. {room.limit} estudiantes</span>
              <span>◷ {room.time ? room.time + ' min' : 'Sin límite'}</span>
              <span>◉ {room.scorePerQuestion} pts/pregunta</span>
              {room.startedAt && <span>▶ Inicio: {formatDateTime(room.startedAt)}</span>}
              {room.finishedAt && <span>⏹ Fin: {formatDateTime(room.finishedAt)}</span>}
            </div>
            <div className="room-activities">
              {room.activities.map((id, index) => {
                const activity = activities.find((item) => item.id === id)
                return (
                  <span key={id + '-' + index}>
                    <i>{index + 1}</i>
                    {activity?.title ?? 'Actividad'}
                  </span>
                )
              })}
            </div>
            <div className="room-card-actions">
              {room.status === 'ready' && (
                <button className="primary-button" onClick={() => onTransition(room.id, 'waiting')}>
                  Abrir sala
                </button>
              )}
              {room.status === 'waiting' && (
                <button className="primary-button" onClick={() => onTransition(room.id, 'active')}>
                  ▶ Iniciar evaluación
                </button>
              )}
              {room.status === 'active' && (
                <button className="primary-button" onClick={() => onTransition(room.id, 'finished')}>
                  Finalizar evaluación
                </button>
              )}
              {room.status === 'finished' && (
                <span className="room-finished-pill">✓ Evaluación finalizada</span>
              )}
              {room.status === 'archived' && (
                <span className="tag archived">Archivada</span>
              )}
              <button
                type="button"
                className="outline-button btn-small"
                onClick={() => setPrintingRoom(room)}
                title="Ver e imprimir evaluación en blanco para el aula o PDF"
              >
                📄 Examen en blanco / PDF
              </button>
              <button className="outline-button danger-button btn-small" onClick={() => onDelete(room)}>
                Eliminar sala
              </button>
            </div>
          </article>
        ))}
      </div>

      {printingRoom && (
        <BlankExamModal
          room={printingRoom}
          activities={activities}
          onClose={() => setPrintingRoom(null)}
        />
      )}

      {showContentPicker && (
        <RoomContentPicker
          templates={templates}
          activities={activities}
          onSelectTemplate={(template, templateActs) => {
            setBuilderInitialIds(templateActs.map((a) => a.id))
            setBuilderInitialName(`Evaluación · ${template.title || 'Tema'}`)
            setShowContentPicker(false)
            setShowBuilder(true)
          }}
          onOpenDirectBuilder={() => {
            setBuilderInitialIds(undefined)
            setBuilderInitialName(undefined)
            setShowContentPicker(false)
            setShowBuilder(true)
          }}
          onNavigateToContent={() => {
            setShowContentPicker(false)
            onNavigateToContent?.()
          }}
          onNavigateToProposals={() => {
            setShowContentPicker(false)
            onNavigateToProposals?.()
          }}
          onCancel={() => setShowContentPicker(false)}
        />
      )}

      {showBuilder && (
        <RoomBuilder
          activities={publishedActivities}
          initialActivityIds={builderInitialIds}
          initialName={builderInitialName}
          onCancel={() => {
            setShowBuilder(false)
            setBuilderInitialIds(undefined)
            setBuilderInitialName(undefined)
            onClearInitialActivities?.()
          }}
          onSave={(settings) => {
            onCreate(settings)
            setShowBuilder(false)
            setBuilderInitialIds(undefined)
            setBuilderInitialName(undefined)
            onClearInitialActivities?.()
          }}
        />
      )}
    </>
  )
}

function RoomBuilder({
  activities,
  initialActivityIds,
  initialName,
  onCancel,
  onSave,
}: {
  activities: Activity[]
  initialActivityIds?: string[]
  initialName?: string
  onCancel: () => void
  onSave: (settings: RoomSettings) => void
}) {
  const [name, setName] = useState(() => initialName || 'Nueva evaluación')
  const [instructions, setInstructions] = useState('Lee cada consigna y responde según el contenido trabajado.')
  const [activityIds, setActivityIds] = useState<string[]>(() =>
    initialActivityIds && initialActivityIds.length ? initialActivityIds : activities.slice(0, 1).map((item) => item.id)
  )
  const [limit, setLimit] = useState(30)
  const [time, setTime] = useState<number | null>(null)
  const [scorePerQuestion, setScorePerQuestion] = useState(10)
  const [shuffleQuestions, setShuffleQuestions] = useState(true)
  const [allowBack, setAllowBack] = useState(true)
  const [error, setError] = useState('')

  const toggleActivity = (id: string) =>
    setActivityIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  const reuseFeatured = () =>
    setActivityIds(activities.filter((item) => item.status === 'published').slice(0, 4).map((item) => item.id))

  const selectedFormatsCount = new Set(
    activities.filter((a) => activityIds.includes(a.id)).map((a) => a.type)
  ).size

  const save = () => {
    if (!name.trim()) return setError('Escribe un nombre para la evaluación.')
    if (!activityIds.length) return setError('Selecciona al menos una actividad.')
    setError('')
    onSave({
      name: name.trim(),
      instructions: instructions.trim(),
      activityIds,
      questionCount: Math.max(1, activityIds.length),
      limit: Math.max(1, limit),
      time,
      scorePerQuestion: Math.max(0, scorePerQuestion),
      shuffleQuestions,
      allowBack,
    })
  }

  return (
    <div className="modal-backdrop">
      <div className="modal-card room-builder room-builder-compact">
        <div className="modal-head">
          <div>
            <p className="eyebrow">CONFIGURACIÓN DE EVALUACIÓN</p>
            <h2>Prepara tu sala</h2>
            <p className="modal-subtitle">Combina libremente los formatos que necesites desde tu banco publicado.</p>
          </div>
          <button type="button" className="icon-button" onClick={onCancel} aria-label="Cerrar">
            ×
          </button>
        </div>

        {/* Formulario de configuración superior compacto en 2 columnas */}
        <div className="room-builder-top-grid">
          <div className="builder-col">
            <label>
              Nombre de la evaluación *
              <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej. Evaluación de Biología" />
            </label>
            <div className="form-grid-inner">
              <label>
                Estudiantes máx.
                <input
                  type="number"
                  min="1"
                  max="200"
                  value={limit}
                  onChange={(event) => setLimit(Number(event.target.value))}
                />
              </label>
              <label>
                Puntos por pregunta
                <input
                  type="number"
                  min="0"
                  max="1000"
                  value={scorePerQuestion}
                  onChange={(event) => setScorePerQuestion(Number(event.target.value))}
                />
              </label>
            </div>
          </div>

          <div className="builder-col">
            <label>
              Instrucciones para el grupo
              <textarea
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                rows={2}
                placeholder="Instrucciones breves visibles para los estudiantes"
              />
            </label>
            <div className="builder-time-options">
              <label>
                Tiempo total
                <select
                  value={time ?? ''}
                  onChange={(event) => setTime(event.target.value ? Number(event.target.value) : null)}
                >
                  <option value="">Sin límite de tiempo</option>
                  <option value="5">5 minutos</option>
                  <option value="10">10 minutos</option>
                  <option value="15">15 minutos</option>
                  <option value="20">20 minutos</option>
                  <option value="30">30 minutos</option>
                  <option value="45">45 minutos</option>
                  <option value="60">60 minutos</option>
                </select>
              </label>
              <div className="settings-checks-compact">
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={shuffleQuestions}
                    onChange={(event) => setShuffleQuestions(event.target.checked)}
                  />{' '}
                  Mezclar orden
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={allowBack}
                    onChange={(event) => setAllowBack(event.target.checked)}
                  />{' '}
                  Volver atrás
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Banco de preguntas enriquecido con conteo en tiempo real */}
        <section className="activity-selection">
          <div className="block-heading">
            <div>
              <p className="eyebrow">BANCO DE PREGUNTAS</p>
              <b>Elige las actividades del examen ({activityIds.length} seleccionadas)</b>
              <small className="field-hint">
                Cada actividad marcada corresponde a una pregunta real en la evaluación.
              </small>
            </div>
            <div className="selection-stats-bar">
              <button
                type="button"
                className="outline-button btn-small"
                onClick={reuseFeatured}
                disabled={!activities.length}
                title="Selecciona rápidamente actividades publicadas"
              >
                Destacadas
              </button>
              <span className="selection-count">
                <b>{activityIds.length}</b> pregunta{activityIds.length === 1 ? '' : 's'} ({selectedFormatsCount} formato{selectedFormatsCount === 1 ? '' : 's'}) · <b>{activityIds.length * scorePerQuestion} pts</b>
              </span>
            </div>
          </div>

          {activities.length ? (
            <div className="activity-check-list-enriched">
              {activities.map((activity) => {
                const checked = activityIds.includes(activity.id)
                return (
                  <label className={`activity-check-card ${checked ? 'selected' : ''}`} key={activity.id}>
                    <div className="activity-check-header">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleActivity(activity.id)}
                      />
                      <span className={`list-type type-${activity.type}`}>
                        {types[activity.type].icon}
                      </span>
                      <span className="activity-check-format-label">
                        {types[activity.type].label}
                      </span>
                      {activity.topic && <span className="activity-check-topic">{activity.topic}</span>}
                      {activity.type === 'scenario' && (
                        <span
                          className="activity-digital-only-pill"
                          title="Formato interactivo secuencial para dispositivos. Se omite automáticamente en la hoja en blanco impresa."
                        >
                          📱 Digital interactivo
                        </span>
                      )}
                    </div>
                    <div className="activity-check-body">
                      <h4 className="activity-check-title">{activity.title}</h4>
                      <p className="activity-check-prompt">{activity.prompt}</p>
                    </div>
                  </label>
                )
              })}
            </div>
          ) : (
            <div className="empty-state">
              <span>◈</span>
              <h2>No hay actividades publicadas</h2>
              <p>Crea o genera actividades desde una plantilla antes de preparar la sala.</p>
            </div>
          )}
        </section>

        {error && <div className="form-error">! {error}</div>}
        <div className="form-note">
          ✓ Una sala iniciada ya no puede modificarse. Las {activityIds.length} preguntas seleccionadas sumarán un puntaje total de {activityIds.length * scorePerQuestion} pts.
        </div>
        <div className="modal-actions">
          <button type="button" className="outline-button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="button" className="primary-button" onClick={save} disabled={!activityIds.length}>
            Crear sala ({activityIds.length} preguntas)
          </button>
        </div>
      </div>
    </div>
  )
}

function ResultsView({
  attempts,
  rooms,
  templates = [],
  activities = [],
  onExport,
  onDeleteAttempt,
  onClearAttempts,
  onHome,
}: {
  attempts: StudentAttempt[]
  rooms: Room[]
  templates?: EvaluationTemplate[]
  activities?: Activity[]
  onExport: (roomId?: string) => void
  onDeleteAttempt?: (attemptId: string) => void
  onClearAttempts?: (roomId?: string) => void
  onHome: () => void
}) {
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null)
  const [selectedRoomFilter, setSelectedRoomFilter] = useState<string>('all')
  const [studentSearch, setStudentSearch] = useState('')
  const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null)

  // Obtiene el título del tema/plantilla asociado a una sala
  const getRoomTemplateTitle = (room: Room): string => {
    const roomActs = activities.filter((a) => room.activities.includes(a.id) || room.activityIds.includes(a.id))
    const templateId = roomActs.find((a) => Boolean(a.templateId))?.templateId
    const t = templates.find((item) => item.id === templateId)
    return t?.title || room.instructions || 'Tema general'
  }

  const roomMap = new Map<string, Room>()
  rooms.forEach((r) => roomMap.set(r.id, r))

  const roomsWithData = rooms.filter((r) => attempts.some((a) => a.roomId === r.id))
  const orphanRoomIds = Array.from(new Set(attempts.map((a) => a.roomId))).filter((id) => !roomMap.has(id))
  const allResultRooms = [
    ...roomsWithData.map((room) => ({
      id: room.id,
      name: room.name,
      code: room.code,
      templateTitle: getRoomTemplateTitle(room),
      status: room.status,
      questionCount: room.questionCount,
      attempts: attempts.filter((a) => a.roomId === room.id),
    })),
    ...orphanRoomIds.map((id) => {
      const roomAtts = attempts.filter((a) => a.roomId === id)
      return {
        id,
        name: roomAtts[0]?.roomName || 'Sala previa',
        code: roomAtts[0]?.roomCode || '---',
        templateTitle: 'Tema archivado',
        status: 'closed' as RoomStatus,
        questionCount: roomAtts[0]?.totalQuestions || 0,
        attempts: roomAtts,
      }
    }),
  ]

  const handleClearRoom = (roomId: string, roomName: string) => {
    if (window.confirm(`¿Deseas eliminar todos los resultados registrados de la sala "${roomName}"? Esta acción dejará limpia la app.`)) {
      onClearAttempts?.(roomId)
      if (activeRoomId === roomId) {
        setActiveRoomId(null)
        setSelectedAttemptId(null)
      }
    }
  }

  const handleDeleteSingleAttempt = (attemptId: string, studentName: string) => {
    if (window.confirm(`¿Eliminar el intento de "${studentName}"?`)) {
      onDeleteAttempt?.(attemptId)
      if (selectedAttemptId === attemptId) setSelectedAttemptId(null)
    }
  }

  const activeRoomData = allResultRooms.find((r) => r.id === activeRoomId)

  // VISTA NIVEL 2: DETALLE DE LA SALA SELECCIONADA
  if (activeRoomId && activeRoomData) {
    const roomAttempts = activeRoomData.attempts
    const filteredAttempts = roomAttempts.filter((a) =>
      a.studentName.toLowerCase().includes(studentSearch.trim().toLowerCase())
    )
    const selectedAttempt = filteredAttempts.find((a) => a.id === selectedAttemptId) ?? (selectedAttemptId ? null : filteredAttempts[0])

    const totalAnswered = roomAttempts.reduce((sum, a) => sum + a.answeredCount, 0)
    const totalQuestions = roomAttempts.reduce((sum, a) => sum + a.totalQuestions, 0)
    const totalScore = roomAttempts.reduce((sum, a) => sum + a.score, 0)
    const totalMaxScore = roomAttempts.reduce((sum, a) => sum + a.maxScore, 0)
    const participationPct = roomAttempts.length ? Math.round((totalAnswered / Math.max(totalQuestions, 1)) * 100) : 0
    const accuracyPct = totalAnswered ? Math.round((roomAttempts.reduce((sum, a) => sum + a.correctCount, 0) / totalAnswered) * 100) : 0

    return (
      <>
        <div className="room-results-backbar">
          <button
            type="button"
            className="outline-button btn-small"
            onClick={() => {
              setActiveRoomId(null)
              setSelectedAttemptId(null)
              setStudentSearch('')
            }}
          >
            ← Volver a salas
          </button>
          <div className="room-results-backbar-info">
            <span className="eyebrow">TEMA: {activeRoomData.templateTitle.toUpperCase()}</span>
            <h2>{activeRoomData.name} <small>({activeRoomData.code})</small></h2>
          </div>
          <div className="room-results-backbar-actions">
            <button
              type="button"
              className="outline-button"
              onClick={() => onExport(activeRoomData.id)}
              title="Descargar las respuestas de esta sala en Excel o CSV"
            >
              ↓ Exportar esta sala
            </button>
            {onClearAttempts && (
              <button
                type="button"
                className="outline-button danger-button"
                onClick={() => handleClearRoom(activeRoomData.id, activeRoomData.name)}
                title="Eliminar todos los intentos de esta sala"
              >
                🗑 Limpiar sala
              </button>
            )}
          </div>
        </div>

        <div className="results-summary">
          <div><strong>{participationPct}%</strong><span>respuestas registradas</span></div>
          <div><strong>{accuracyPct}%</strong><span>aciertos de respondidas</span></div>
          <div><strong>{roomAttempts.length}</strong><span>estudiantes evaluados</span></div>
          <div><strong>{totalMaxScore ? `${totalScore}/${totalMaxScore}` : '—'}</strong><span>puntaje acumulado</span></div>
        </div>

        <section className="panel results-panel">
          <div className="panel-heading results-table-head">
            <div>
              <h2>Resultados por estudiante</h2>
              <p>{roomAttempts.length} intento{roomAttempts.length === 1 ? '' : 's'} registrado{roomAttempts.length === 1 ? '' : 's'} en esta sala.</p>
            </div>
            <div className="student-search-box">
              <input
                type="search"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="🔍 Buscar estudiante por nombre..."
                aria-label="Buscar estudiante por nombre"
              />
            </div>
          </div>

          {filteredAttempts.length ? (
            <>
              <div className="table-scroll-hint-bar">
                <span className="table-scroll-hint">↔ Desliza la tabla horizontalmente para ver todos los datos</span>
              </div>
              <div className="results-table-wrap">
                <table>
                <thead>
                  <tr>
                    <th>Estudiante</th>
                    <th>Participación</th>
                    <th>Puntaje</th>
                    <th>Estado</th>
                    <th>Finalizó</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAttempts.map((attempt) => (
                    <tr key={attempt.id} className={selectedAttempt?.id === attempt.id ? 'selected-result' : ''}>
                      <td><b>{attempt.studentName}</b><small>código: {attempt.roomCode}</small></td>
                      <td>{attempt.answeredCount}/{attempt.totalQuestions} respondidas<br /><small>{attempt.omittedCount} {attempt.omittedCount === 1 ? 'omitida' : 'omitidas'}</small></td>
                      <td><b>{attempt.score}/{attempt.maxScore}</b><small>{attempt.correctCount} {attempt.correctCount === 1 ? 'correcta' : 'correctas'}</small></td>
                      <td><span className={`result-status ${attempt.status}`}>{attempt.status === 'timeout' ? 'Tiempo agotado' : 'Finalizada'}</span></td>
                      <td>{formatDate(attempt.finishedAt)}</td>
                      <td>
                        <div className="table-actions">
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => {
                              setSelectedAttemptId(attempt.id)
                              window.setTimeout(() => document.getElementById('result-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
                            }}
                          >
                            Ver detalle
                          </button>
                          {onDeleteAttempt && (
                            <button
                              type="button"
                              className="text-button danger-text-button"
                              onClick={() => handleDeleteSingleAttempt(attempt.id, attempt.studentName)}
                              title="Eliminar este intento individual"
                            >
                              Eliminar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
          ) : (
            <div className="results-empty">
              <span>🔍</span>
              <h3>No se encontraron estudiantes</h3>
              <p>Ningún participante coincide con el término de búsqueda "{studentSearch}".</p>
            </div>
          )}
        </section>

        {selectedAttempt && (
          <section id="result-detail" className="panel result-detail">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">RESPUESTAS INDIVIDUALES</p>
                <h2>{selectedAttempt.studentName}</h2>
                <p>{formatDate(selectedAttempt.startedAt)} → {formatDate(selectedAttempt.finishedAt)} · {selectedAttempt.events.length} eventos registrados</p>
              </div>
              <div className="detail-score-wrap">
                <div className="detail-score">
                  <strong>{selectedAttempt.score}/{selectedAttempt.maxScore} pts</strong>
                  <small>{selectedAttempt.correctCount} {selectedAttempt.correctCount === 1 ? 'correcta' : 'correctas'} · {selectedAttempt.omittedCount} {selectedAttempt.omittedCount === 1 ? 'omitida' : 'omitidas'}</small>
                </div>
                {onDeleteAttempt && (
                  <button
                    type="button"
                    className="outline-button danger-button btn-small"
                    onClick={() => handleDeleteSingleAttempt(selectedAttempt.id, selectedAttempt.studentName)}
                    title="Eliminar este intento"
                  >
                    🗑 Eliminar intento
                  </button>
                )}
              </div>
            </div>
            <div className="table-scroll-hint-bar">
              <span className="table-scroll-hint">↔ Desliza la tabla horizontalmente para ver todos los datos</span>
            </div>
            <div className="results-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Actividad</th>
                    <th>Estado</th>
                    <th>Respuesta del estudiante</th>
                    <th>Resultado</th>
                    <th>Pista / Explicación</th>
                    <th>Tiempo</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedAttempt.answers.map((answer) => (
                    <tr key={`${selectedAttempt.id}-${answer.index}`}>
                      <td>{answer.index + 1}</td>
                      <td><b>{answer.activityTitle}</b><small>{types[answer.activityType].label}</small></td>
                      <td>{answer.status === 'answered' ? 'Respondida' : 'Omitida'}</td>
                      <td>{answer.response || 'Sin respuesta'}</td>
                      <td>{answer.correct === null ? 'No evaluada' : answer.correct ? `✓ Correcta · ${answer.score} pts` : '◌ Orientación enviada'}</td>
                      <td>{answer.explanation ? <div><b>Explicación:</b> {answer.explanation}{answer.hint ? <><br /><small>Pista: {answer.hint}</small></> : null}</div> : answer.hint || '—'}</td>
                      <td>{answer.timeSeconds}s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="event-strip">
              {selectedAttempt.events.slice(-5).map((event, index) => (
                <span key={`${event.at}-${index}`}>
                  <b>{event.type === 'answer_submitted' ? 'Respuesta' : event.type === 'omitted' ? 'Omisión' : event.type === 'navigated_back' ? 'Regreso' : event.type === 'timeout' ? 'Tiempo agotado' : event.type === 'finished' ? 'Cierre' : 'Ingreso'}</b>
                  {formatDate(event.at)}
                </span>
              ))}
            </div>
          </section>
        )}
      </>
    )
  }

  // Orden cronológico de salas con resultados (más recientes primero)
  const sortedResultRooms = [...allResultRooms].sort((a, b) => {
    const timeA = roomMap.get(a.id)?.createdAt || a.attempts[0]?.startedAt || ''
    const timeB = roomMap.get(b.id)?.createdAt || b.attempts[0]?.startedAt || ''
    return timeB.localeCompare(timeA)
  })

  // VISTA NIVEL 1: LISTADO DE SALAS CON RESULTADOS
  const displayedRooms = selectedRoomFilter === 'none'
    ? []
    : selectedRoomFilter === 'all'
      ? sortedResultRooms
      : sortedResultRooms.filter((r) => r.id === selectedRoomFilter)

  return (
    <>
      <PageIntro
        eyebrow="DATOS PARA ACOMPAÑAR"
        title="Resultados privados"
        description="Revisa evidencias, respuestas, omisiones y tiempos por sala sin exponer resultados frente al grupo."
        action={
          <div className="results-actions">
            <select
              value={selectedRoomFilter}
              onChange={(e) => setSelectedRoomFilter(e.target.value)}
              aria-label="Seleccionar o filtrar sala para exportar"
            >
              <option value="all">
                {sortedResultRooms.length ? `Todas las salas (${sortedResultRooms.length})` : 'Sin salas con datos'}
              </option>
              <option value="none">Ninguna sala</option>
              {sortedResultRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.code}) · {r.templateTitle}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                if (selectedRoomFilter === 'all') {
                  onExport()
                } else if (selectedRoomFilter !== 'none') {
                  onExport(selectedRoomFilter)
                }
              }}
              disabled={selectedRoomFilter === 'none' || attempts.length === 0}
              title={selectedRoomFilter === 'none' ? 'Selecciona una sala o Todas las salas para exportar' : selectedRoomFilter === 'all' ? 'Exportar todos los resultados a CSV' : 'Exportar los resultados de la sala seleccionada a CSV'}
            >
              {selectedRoomFilter === 'all' ? '↓ Exportar todas a CSV' : selectedRoomFilter === 'none' ? '↓ Exportar selección' : '↓ Exportar sala a CSV'}
            </button>
            {selectedRoomFilter !== 'all' && (
              <button
                type="button"
                className="outline-button btn-small"
                onClick={() => setSelectedRoomFilter('all')}
                title="Mostrar todas las salas nuevamente"
              >
                ✕ Ver todas
              </button>
            )}
          </div>
        }
      />

      <section className="results-rooms-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">EVALUACIONES REALIZADAS</p>
            <h2>Resultados por sala</h2>
          </div>
          <span className="muted">
            {selectedRoomFilter === 'all'
              ? `${sortedResultRooms.length} sala${sortedResultRooms.length === 1 ? '' : 's'} con datos`
              : selectedRoomFilter === 'none'
              ? 'Ninguna sala seleccionada'
              : `Mostrando 1 sala de ${sortedResultRooms.length}`}
          </span>
        </div>

        {displayedRooms.length ? (
          <div className="room-results-grid">
            {displayedRooms.map((roomItem) => {
              const rAttempts = roomItem.attempts
              const ansCount = rAttempts.reduce((sum, a) => sum + a.answeredCount, 0)
              const qCount = rAttempts.reduce((sum, a) => sum + a.totalQuestions, 0)
              const partPct = rAttempts.length ? Math.round((ansCount / Math.max(qCount, 1)) * 100) : 0
              const corrCount = rAttempts.reduce((sum, a) => sum + a.correctCount, 0)
              const accPct = ansCount ? Math.round((corrCount / ansCount) * 100) : 0
              const totScore = rAttempts.reduce((sum, a) => sum + a.score, 0)
              const maxTotScore = rAttempts.reduce((sum, a) => sum + a.maxScore, 0)

              return (
                <article key={roomItem.id} className="room-result-card">
                  <div className="room-result-card-head">
                    <div className="room-result-title-wrap">
                      <div className="room-result-badges">
                        <span className="room-result-template-badge">
                          TEMA: {roomItem.templateTitle}
                        </span>
                        <span className={`result-status ${roomItem.status === 'active' ? 'active' : 'closed'}`}>
                          {roomStatusLabel(roomItem.status)}
                        </span>
                      </div>
                      <h3>{roomItem.name}</h3>
                      <div className="room-result-meta-line">
                        <span>Código: <b>{roomItem.code}</b></span>
                        <span>· {roomItem.questionCount} preguntas</span>
                        <span>· {rAttempts.length} participante{rAttempts.length === 1 ? '' : 's'}</span>
                      </div>
                    </div>
                  </div>

                  <div className="room-result-metrics">
                    <div className="room-metric-col">
                      <strong>{partPct}%</strong>
                      <small>Participación</small>
                    </div>
                    <div className="room-metric-col">
                      <strong>{accPct}%</strong>
                      <small>Precisión</small>
                    </div>
                    <div className="room-metric-col">
                      <strong>{rAttempts.length}</strong>
                      <small>Estudiantes</small>
                    </div>
                    <div className="room-metric-col">
                      <strong>{maxTotScore ? `${totScore}/${maxTotScore}` : '—'}</strong>
                      <small>Puntaje total</small>
                    </div>
                  </div>

                  <div className="room-result-footer">
                    <button
                      type="button"
                      className="primary-button btn-small"
                      onClick={() => {
                        setActiveRoomId(roomItem.id)
                        setSelectedAttemptId(null)
                        setStudentSearch('')
                      }}
                    >
                      Ver resultados por estudiante ({rAttempts.length}) →
                    </button>
                    <div className="room-result-actions-secondary">
                      <button
                        type="button"
                        className="outline-button btn-small"
                        onClick={() => onExport(roomItem.id)}
                        title="Exportar los resultados de esta sala a CSV / Excel"
                      >
                        ↓ Exportar CSV
                      </button>
                      {onClearAttempts && (
                        <button
                          type="button"
                          className="outline-button btn-small danger-text-button"
                          onClick={() => handleClearRoom(roomItem.id, roomItem.name)}
                          title="Eliminar todos los intentos registrados de esta sala"
                        >
                          🗑 Eliminar
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        ) : selectedRoomFilter === 'none' ? (
          <div className="results-empty">
            <span>📋</span>
            <h3>Ninguna sala seleccionada</h3>
            <p>Elige "Todas las salas" o una sala específica en el selector superior para revisar sus resultados.</p>
          </div>
        ) : (
          <div className="results-empty">
            <span>↗</span>
            <h3>Aún no hay intentos registrados</h3>
            <p>Cuando un estudiante complete una evaluación en una sala, aquí aparecerán los resultados organizados por sala y por tema pedagógico.</p>
          </div>
        )}
      </section>
      <div className="privacy-note">🔒 Privacidad activa · estos datos solo están disponibles para el docente y el administrador. El estudiante no ve su puntaje final.</div>
    </>
  )
}


function formatDateTime(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return String(value)
  const day = d.getDate().toString().padStart(2, '0')
  const month = (d.getMonth() + 1).toString().padStart(2, '0')
  const year = d.getFullYear()
  const hours = d.getHours().toString().padStart(2, '0')
  const minutes = d.getMinutes().toString().padStart(2, '0')
  return `${day}/${month}/${year} · ${hours}:${minutes}`
}

function formatTimeWithSeconds(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return String(value)
  const day = d.getDate().toString().padStart(2, '0')
  const month = (d.getMonth() + 1).toString().padStart(2, '0')
  const year = d.getFullYear()
  const hours = d.getHours().toString().padStart(2, '0')
  const minutes = d.getMinutes().toString().padStart(2, '0')
  const seconds = d.getSeconds().toString().padStart(2, '0')
  return `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`
}

function formatDurationSeconds(seconds: number): string {
  const safeSeconds = Math.max(0, Math.round(seconds || 0))
  const mins = Math.floor(safeSeconds / 60)
  const secs = safeSeconds % 60
  if (mins > 0) return `${mins} min ${secs} s`
  return `${secs} s`
}

function formatDate(value: string): string {
  return formatDateTime(value)
}

function auditEventLabel(type: string): string {
  switch (type) {
    case 'joined': return 'Ingreso a la evaluación'
    case 'answer_submitted': return 'Respuesta registrada'
    case 'omitted': return 'Pregunta omitida voluntariamente'
    case 'navigated_back': return 'Regreso a pregunta anterior'
    case 'timeout': return 'Tiempo agotado (Cierre de examen)'
    case 'finished': return 'Evaluación entregada a tiempo'
    case 'teacher_created': return 'Alta de docente (Credencial directa)'
    case 'teacher_credential_updated': return 'Credencial docente actualizada'
    case 'teacher_invited': return 'Invitación enviada a docente'
    case 'teacher_suspended': return 'Docente en licencia / Acceso pausado'
    case 'teacher_reactivated': return 'Docente reactivado'
    case 'teacher_access_recovery_sent': return 'Enlace de recuperación enviado'
    default: return type.replaceAll('_', ' ')
  }
}
function studentAttemptKey(roomId: string, name: string): string { return roomId + '::' + name.trim().toLowerCase() }
function sameAttemptIdentity(left: StudentAttempt, right: StudentAttempt): boolean {
  return left.studentName.trim().toLowerCase() === right.studentName.trim().toLowerCase() && (left.roomId === right.roomId || left.roomCode.trim().toUpperCase() === right.roomCode.trim().toUpperCase())
}
function hasStudentAttempt(roomId: string, name: string): boolean { return readStorage<string[]>('edueval-attempts', []).includes(studentAttemptKey(roomId, name)) }
function shuffleItems<T>(items: T[]): T[] { const result = [...items]; for (let index = result.length - 1; index > 0; index -= 1) { const target = Math.floor(Math.random() * (index + 1)); [result[index], result[target]] = [result[target], result[index]] } return result }

function StudentView({ room, roomCode, setRoomCode, studentName, setStudentName, onStart, onRefresh, onLeave, isTester = false }: { room: Room | null; roomCode: string; setRoomCode: (value: string) => void; studentName: string; setStudentName: (value: string) => void; onStart: () => void; onRefresh: () => void; onLeave: () => void; isTester?: boolean }) {
  if (room?.status === 'waiting') {
    return (
      <div className="student-entry">
        <div className="waiting-mascot-box">
          <div className="waiting-mascot-glow">
            <IconSparkMascot size={58} />
          </div>
          <p className="eyebrow">SALA ABIERTA · EN ESPERA</p>
          <h1>¡Todo listo, {studentName.trim().split(' ')[0] || 'estudiante'}!</h1>
          <p>Tu ingreso a <b>{room.name}</b> está confirmado. La evaluación comenzará automáticamente cuando el docente dé inicio a la sala.</p>
        </div>
        <div className="entry-card waiting-card">
          <div className="waiting-code">
            <small>CÓDIGO DE TU SALA</small>
            <strong>{room.code}</strong>
          </div>
          <div className="waiting-state">
            <span className="waiting-pulse" />
            <div>
              <b>Docente preparando el examen</b>
              <small>Esta pantalla se activará sola en cuanto comience la prueba ({room.questionCount} preguntas preparadas).</small>
            </div>
          </div>
          <button type="button" className="primary-button wide" onClick={onRefresh}>
            🔄 Comprobar inicio ahora
          </button>
          <button type="button" className="text-button wide" onClick={onLeave}>
            Cambiar de sala o nombre
          </button>
        </div>
        <div className="student-footer">EvaluEdu · tu participación es privada y segura</div>
      </div>
    )
  }

  return (
    <div className="student-entry">
      <div className="student-orb mascot-mark"><IconSparkMascot size={28} /></div>
      <p className="eyebrow">ENTRADA DE ESTUDIANTES</p>
      <h1>Aprende haciendo.</h1>
      <p>Entra a una sala con el código de tu docente.</p>
      {isTester && (
        <div className="student-tester-notice" role="note">
          <span>💡</span>
          <p><b>Modo de prueba para docentes:</b> Ingresa a cualquiera de tus salas para experimentar la evaluación como un estudiante. Puedes regresar a tu panel con el botón de la cabecera.</p>
        </div>
      )}
      <div className="entry-card">
        <label>
          Nombre completo
          <input
            value={studentName}
            onChange={(event) => setStudentName(event.target.value)}
            placeholder="Escribe tu nombre completo"
          />
        </label>
        <label>
          Código de sala
          <input
            value={roomCode}
            onChange={(event) => setRoomCode(event.target.value.toUpperCase())}
            placeholder="Ej. EDU-274"
          />
        </label>
        <button className="primary-button wide" onClick={onStart}>
          Entrar a la sala →
        </button>
        <small>La evaluación comenzará cuando tu docente dé inicio a la sala.</small>
      </div>
      <div className="student-footer">EvaluEdu · evaluación activa <span>•</span> Modo estudiante</div>
    </div>
  )
}

function StudentCompletion({
  room,
  attempt,
  activities = [],
  studentResponses,
  questionOrderIds,
  submissionStatus = 'confirmed',
  submissionError = null,
  durableBackupOk = true,
  backupError = null,
  isOnline = true,
  syncing = false,
  onRetrySync,
  onLeave,
}: {
  room: Room | null
  attempt?: StudentAttempt | null
  activities?: Activity[]
  studentResponses?: Record<number, ActivityResponse>
  questionOrderIds?: string[]
  submissionStatus?: StudentSubmissionStatus
  submissionError?: string | null
  durableBackupOk?: boolean
  backupError?: string | null
  isOnline?: boolean
  syncing?: boolean
  onRetrySync?: () => Promise<void>
  onLeave: () => void
}) {
  const [showVoucherModal, setShowVoucherModal] = useState(false)
  const isConfirmed = submissionStatus === 'confirmed'
  const isRejected = submissionStatus === 'rejected'
  const isPending = submissionStatus === 'pending_sync'

  const downloadVoucher = () => {
    if (!room || !attempt) return
    const lines = [
      '============================================================',
      `           ${isConfirmed ? 'COMPROBANTE OFICIAL DE ENTREGA' : isRejected ? 'RESPALDO LOCAL NO CONFIRMADO' : 'COMPROBANTE DE RESPALDO LOCAL'}           `,
      '                          EvaluEdu                          ',
      '============================================================',
      `Identificador:       ${attempt.id}`,
      `Código de sala:      ${attempt.roomCode}`,
      `Evaluación:          ${attempt.roomName}`,
      `Estudiante:          ${attempt.studentName}`,
      `Fecha de inicio:     ${formatDateTime(attempt.startedAt)}`,
      `Fecha de entrega:    ${formatDateTime(attempt.finishedAt)}`,
      `Estado:              ${attempt.status === 'timeout' ? 'Tiempo límite completado' : 'Finalizada y entregada'}`,
      `Sincronización:      ${isConfirmed ? 'Confirmada en servidor docente' : isRejected ? 'No confirmada (rechazada por el servidor)' : 'Pendiente de confirmación remota'}`,
      ...(isRejected && submissionError ? [`Motivo del rechazo:  ${submissionError}`] : []),
      `Preguntas totales:   ${attempt.totalQuestions}`,
      `Respondidas:         ${attempt.answeredCount}`,
      `Omitidas:            ${attempt.omittedCount}`,
      '------------------------------------------------------------',
      'DETALLE DE RESPUESTAS REGISTRADAS:',
      ...attempt.answers.map(
        (a, i) =>
          `${i + 1}. [${types[a.activityType]?.label || a.activityType}] ${a.activityTitle}\n   Respuesta entregada: ${a.response ? a.response.replace(/\n/g, ' ') : '(Omitida)'}\n   Tiempo invertido:   ${a.timeSeconds}s\n`
      ),
      '------------------------------------------------------------',
      'Nota pedagógica y de privacidad:',
      ...(isConfirmed
        ? [
            'Este documento certifica la recepción y confirmación de tus',
            'evidencias en el servidor docente de EvaluEdu.',
          ]
        : isRejected
          ? [
              'Este documento es un respaldo local no confirmado por el servidor.',
              'La entrega no pudo ser validada de forma remota.',
            ]
          : [
              'Este documento es un respaldo local de las evidencias',
              'registradas en tu intento. La entrega se encuentra pendiente de',
              'confirmación remota por el servidor docente.',
            ]),
      'Por criterio formativo institucional, la retroalimentación orientadora',
      'ya fue entregada en cada actividad y el puntaje acumulado es de custodia docente.',
      '============================================================',
    ]
    const content = lines.join('\n')
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    const filePrefix = isConfirmed ? 'comprobante' : isRejected ? 'respaldo-no-confirmado' : 'respaldo-local'
    link.download = `${filePrefix}-${attempt.roomCode}-${attempt.studentName.trim().replace(/\s+/g, '_')}.txt`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  const handleDownloadHtmlVoucher = () => {
    if (!room || !attempt) return
    const html = generateExamHtmlDocument({
      mode: 'student',
      room,
      activities,
      attempt,
      studentResponses,
      questionOrderIds,
      submissionStatus,
      submissionError,
    })
    const filePrefix = isConfirmed ? 'comprobante' : isRejected ? 'respaldo-no-confirmado' : 'respaldo-local'
    const filename = `${filePrefix}-${attempt.roomCode}-${attempt.studentName.trim().replace(/\s+/g, '_')}.html`
    downloadExamHtmlDocument(filename, html)
  }

  if (submissionStatus === 'submitting') {
    return (
      <div className="student-entry">
        <div className="student-orb completion-orb waiting-pulse">⏳</div>
        <p className="eyebrow">ENVIANDO EVALUACIÓN</p>
        <h1>Registrando respuestas…</h1>
        <p>Estamos enviando tus evidencias de forma segura al docente. Por favor no cierres esta pestaña.</p>
      </div>
    )
  }

  return (
    <div className="student-entry">
      <div
        className="student-orb completion-orb"
        style={
          isRejected || (isPending && !durableBackupOk)
            ? { background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' }
            : isPending
              ? { background: 'var(--accent-warm-subtle)', color: 'var(--accent-warm)', border: '1px solid var(--accent-warm)' }
              : undefined
        }
      >
        {isConfirmed ? '✓' : isRejected || !durableBackupOk ? '⚠️' : '☁️'}
      </div>
      <p
        className="eyebrow"
        style={
          isRejected || (isPending && !durableBackupOk)
            ? { color: '#b91c1c' }
            : isPending
              ? { color: 'var(--accent-warm)' }
              : undefined
        }
      >
        {isConfirmed
          ? 'PARTICIPACIÓN REGISTRADA'
          : isRejected
            ? 'ENTREGA NO CONFIRMADA'
            : !durableBackupOk
              ? 'RESPALDO AUTOMÁTICO NO DISPONIBLE'
              : 'EVALUACIÓN GUARDADA LOCALMENTE'}
      </p>
      <h1>
        {isConfirmed
          ? '¡Terminaste!'
          : isRejected
            ? 'Entrega no confirmada por el servidor'
            : !durableBackupOk
              ? 'No cierres esta pestaña todavía'
              : 'Tus respuestas están a salvo'}
      </h1>
      <p>
        {isConfirmed ? (
          <>Tu participación en <b>{room?.name ?? 'la evaluación'}</b> fue enviada con éxito al docente.</>
        ) : isRejected ? (
          <>El servidor no pudo confirmar tu entrega en <b>{room?.name ?? 'la evaluación'}</b>. Descarga tu respaldo local no confirmado antes de salir.</>
        ) : !durableBackupOk ? (
          <>Tus respuestas siguen activas en esta pestaña, pero el navegador no permitió guardar el respaldo automático local. Descarga tu respaldo antes de salir.</>
        ) : (
          <>Tus evidencias quedaron respaldadas en este dispositivo. La entrega en el servidor docente está <b>pendiente de sincronización</b> por conexión a internet.</>
        )}
      </p>
      <div className="entry-card completion-card">
        {isConfirmed ? (
          <div className="completion-line">
            <span>✓</span>
            <div>
              <b>Respuesta recibida en el servidor</b>
              <small>Tus evidencias y tiempos quedaron registrados de forma segura.</small>
            </div>
          </div>
        ) : isRejected ? (
          <div className="exam-scenario-warning-banner error" role="alert">
            <span className="warning-banner-icon">⚠️</span>
            <div className="warning-banner-copy">
              <b>Entrega rechazada por el servidor (no confirmada)</b>
              <p>{submissionError || 'El servidor rechazó la entrega de esta evaluación.'}</p>
            </div>
          </div>
        ) : !durableBackupOk ? (
          <div className="exam-scenario-warning-banner error" role="alert">
            <span className="warning-banner-icon">⚠️</span>
            <div className="warning-banner-copy">
              <b>No se pudo guardar el respaldo en el almacenamiento del navegador</b>
              <p>
                {backupError || 'El dispositivo no aceptó el guardado local automático.'} Conserva esta pestaña abierta, descarga tu respaldo (.html o .txt) y reintenta la sincronización cuando haya conexión.
              </p>
            </div>
          </div>
        ) : (
          <div className="completion-line" style={{ background: 'var(--accent-warm-subtle)', border: '1px solid var(--accent-warm)' }}>
            <span style={{ color: 'var(--accent-warm)' }}>⏳</span>
            <div>
              <b style={{ color: 'var(--ink)' }}>Pendiente de sincronización remota</b>
              <small style={{ color: 'var(--muted)' }}>
                {!isOnline
                  ? 'Sin conexión en este momento. Tus respuestas permanecen respaldadas en este dispositivo y se enviarán al recuperar la red.'
                  : submissionError
                    ? `Pendiente de confirmación (${submissionError}). Tus respuestas permanecen respaldadas en este dispositivo.`
                    : 'No te preocupes: tus respuestas están protegidas en este dispositivo. Reintentaremos el envío en cuanto haya red sana.'}
              </small>
            </div>
          </div>
        )}

        {isPending && (
          <div style={{ marginTop: '10px', marginBottom: '4px' }}>
            <button
              type="button"
              className="primary-button wide"
              disabled={syncing}
              onClick={() => void onRetrySync?.()}
            >
              {syncing ? 'Sincronizando con el servidor…' : '🔄 Reintentar sincronización ahora'}
            </button>
          </div>
        )}

        {attempt && room && (
          <div className="completion-voucher-box">
            <div className="voucher-meta">
              <span>Código: <b>{attempt.roomCode}</b></span>
              <span>· {attempt.answeredCount} respondidas</span>
              <span>· {formatDateTime(attempt.finishedAt)}</span>
            </div>
            <div className="completion-voucher-buttons" style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
              <button
                type="button"
                className="primary-button wide"
                onClick={() => setShowVoucherModal(true)}
                title={
                  isConfirmed
                    ? 'Ver e imprimir tu comprobante oficial con formato formal idéntico al examen'
                    : isRejected
                      ? 'Ver e imprimir tu respaldo local no confirmado'
                      : 'Ver e imprimir tu respaldo local con formato formal idéntico al examen'
                }
              >
                {isConfirmed
                  ? '📄 Ver e Imprimir Comprobante Oficial'
                  : isRejected
                    ? '📄 Ver e Imprimir Respaldo Local (No confirmado)'
                    : '📄 Ver e Imprimir Respaldo Local (Pendiente)'}
              </button>
              <button
                type="button"
                className="outline-button wide voucher-download-btn"
                onClick={handleDownloadHtmlVoucher}
                title={
                  isConfirmed
                    ? 'Descargar comprobante oficial en documento HTML'
                    : isRejected
                      ? 'Descargar respaldo local no confirmado en documento HTML'
                      : 'Descargar respaldo local en documento HTML'
                }
              >
                {isConfirmed
                  ? '📥 Descargar Comprobante (.html)'
                  : isRejected
                    ? '📥 Descargar Respaldo Local No Confirmado (.html)'
                    : '📥 Descargar Respaldo Local (.html)'}
              </button>
              <button
                type="button"
                className="text-button wide"
                style={{ fontSize: '11.5px', color: 'var(--muted)', padding: '4px' }}
                onClick={downloadVoucher}
                title={
                  isConfirmed
                    ? 'Descargar comprobante en texto plano'
                    : isRejected
                      ? 'Descargar respaldo local no confirmado en texto plano'
                      : 'Descargar respaldo local en texto plano'
                }
              >
                {isConfirmed
                  ? 'Descargar comprobante ligero (.txt)'
                  : isRejected
                    ? 'Descargar respaldo local no confirmado (.txt)'
                    : 'Descargar respaldo local ligero (.txt)'}
              </button>
            </div>
          </div>
        )}
        <div className="privacy-note">🔒 Privacidad activa: el resultado y calificación final no se exponen al grupo.</div>
        <button className="primary-button wide" onClick={onLeave}>
          Salir de la sala
        </button>
      </div>
      <div className="student-footer">EvaluEdu · gracias por participar</div>

      {showVoucherModal && room && (
        <ExamDocumentModal
          mode="student"
          room={room}
          activities={activities}
          attempt={attempt}
          studentResponses={studentResponses}
          questionOrderIds={questionOrderIds}
          submissionStatus={submissionStatus}
          submissionError={submissionError}
          onClose={() => setShowVoucherModal(false)}
        />
      )}
    </div>
  )
}

function formatSeconds(seconds: number): string { return Math.floor(seconds / 60).toString().padStart(2, '0') + ':' + (seconds % 60).toString().padStart(2, '0') }

function PlayView({
  activity,
  index,
  totalCount,
  allowBack,
  timeLimit,
  startedAt,
  savedResponse,
  responsesRecorded,
  onGoToQuestion,
  submitted,
  onSubmit,
  onSkip,
  onPrevious,
  onTimeExpired,
  onNext,
}: {
  activity?: Activity
  index: number
  totalCount: number
  allowBack: boolean
  timeLimit: number | null
  startedAt?: string
  savedResponse?: ActivityResponse
  responsesRecorded?: Record<number, ActivityResponse>
  onGoToQuestion?: (idx: number) => void
  submitted: boolean
  onSubmit: (response: ActivityResponse) => void
  onSkip: () => void
  onPrevious: () => void
  onTimeExpired: () => void
  onNext: () => void
}) {
  const item = activity
  const remainingSeconds = () =>
    timeLimit
      ? Math.max(0, timeLimit * 60 - Math.floor((Date.now() - (startedAt ? Date.parse(startedAt) : Date.now())) / 1000))
      : null
  const [secondsLeft, setSecondsLeft] = useState<number | null>(remainingSeconds)
  const [draftResponse, setDraftResponse] = useState<ActivityResponse>(() =>
    item ? savedResponse ?? createInitialResponse(item) : { type: 'singleChoice', value: '' }
  )
  const [showConfirmModal, setShowConfirmModal] = useState(false)

  useEffect(() => {
    if (item) setDraftResponse(savedResponse ?? createInitialResponse(item))
  }, [item?.id, savedResponse])

  useEffect(() => {
    setSecondsLeft(remainingSeconds())
  }, [timeLimit, startedAt])

  useEffect(() => {
    if (secondsLeft === null || submitted) return
    const timer = window.setInterval(() => {
      setSecondsLeft((current) => {
        if (current === null) return null
        if (current <= 1) {
          onTimeExpired()
          return 0
        }
        return current - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [secondsLeft, submitted, onTimeExpired])

  if (!item) {
    return (
      <div className="play-wrap">
        <div className="play-card empty-state">
          <span className="brand-mark mascot-mark" style={{ margin: '0 auto 16px' }}>
            <IconSparkMascot size={32} />
          </span>
          <h2>Cargando actividades de la sala…</h2>
          <p>
            No encontramos actividades para esta sala en este momento. Si la evaluación ya comenzó, espera unos segundos
            o vuelve a ingresar.
          </p>
        </div>
      </div>
    )
  }

  const runtime = activityRuntime(item)
  const canSubmit = isResponseComplete(item, draftResponse)
  const changeSimple = (value: string) =>
    setDraftResponse(selectSimpleChoiceResponse(
      item.type,
      value,
      draftResponse.type === 'trueFalse' || draftResponse.type === 'singleChoice' ? draftResponse.value : '',
    ))

  const answeredCount = Object.keys(responsesRecorded ?? {}).length
  const isLastQuestion = index + 1 >= totalCount

  const handleNextClick = () => {
    if (isLastQuestion) {
      if (answeredCount < totalCount) {
        setShowConfirmModal(true)
        return
      }
    }
    onNext()
  }

  return (
    <div className="play-wrap">
      {/* 3.3 Barra de avance visual (Stepper) */}
      <div className="play-stepper-wrap">
        <div className="play-stepper" aria-label="Progreso de actividades">
          {Array.from({ length: totalCount }).map((_, stepIdx) => {
            const isCurrent = stepIdx === index
            const isRecorded = Boolean(responsesRecorded && responsesRecorded[stepIdx])
            return (
              <button
                key={stepIdx}
                type="button"
                disabled={!allowBack && stepIdx < index}
                className={`stepper-node ${isCurrent ? 'active' : ''} ${isRecorded ? 'done' : ''}`}
                onClick={() => onGoToQuestion?.(stepIdx)}
                title={`Actividad ${stepIdx + 1}${isRecorded ? ' (completada)' : isCurrent ? ' (actual)' : ''}`}
              >
                {isRecorded && !isCurrent ? '✓' : stepIdx + 1}
              </button>
            )
          })}
        </div>
      </div>

      <div className="play-top">
        <span>ACTIVIDAD {index + 1} DE {totalCount}</span>
        {(() => {
          const isTimerDanger = secondsLeft !== null && secondsLeft <= 60
          const isTimerWarning = secondsLeft !== null && secondsLeft <= 300 && !isTimerDanger
          const timerClass = isTimerDanger ? 'timer-danger' : isTimerWarning ? 'timer-warning' : ''
          return (
            <span className={`play-timer ${timerClass}`}>
              {secondsLeft === null ? 'Sin límite de tiempo' : '⏱ ' + formatSeconds(secondsLeft)}
            </span>
          )
        })()}
      </div>

      <div className="play-card">
        <div className={'activity-type type-' + item.type}>
          <span>{types[item.type].icon}</span>
          <small>{types[item.type].label}</small>
        </div>
        <h1>{item.title}</h1>
        {item.type === 'trueFalse' && runtime.trueFalse.context ? (
          <p className="editor-help">{runtime.trueFalse.context}</p>
        ) : item.type === 'singleChoice' && runtime.singleChoice.context ? (
          <p className="editor-help">{runtime.singleChoice.context}</p>
        ) : item.type === 'multiSelect' && runtime.multiSelect.context ? (
          <p className="editor-help">{runtime.multiSelect.context}</p>
        ) : item.type === 'fillBlanks' && runtime.fillBlanks.context ? (
          <p className="editor-help">{runtime.fillBlanks.context}</p>
        ) : item.type === 'spotError' && runtime.spotError.context ? (
          <p className="editor-help">{runtime.spotError.context}</p>
        ) : item.type === 'markWords' && runtime.markWords.context ? (
          <p className="editor-help">{runtime.markWords.context}</p>
        ) : item.type === 'gridCheck' && runtime.gridCheck.context ? (
          <p className="editor-help">{runtime.gridCheck.context}</p>
        ) : item.type === 'matching' && runtime.matching.context ? (
          <p className="editor-help">{runtime.matching.context}</p>
        ) : item.type === 'sorting' && runtime.sorting.context ? (
          <p className="editor-help">{runtime.sorting.context}</p>
        ) : item.type === 'ordering' && runtime.ordering.context ? (
          <p className="editor-help">{runtime.ordering.context}</p>
        ) : item.type === 'vennDiagram' && runtime.vennDiagram.context ? (
          <p className="editor-help">{runtime.vennDiagram.context}</p>
        ) : item.type === 'shortAnswer' && runtime.shortAnswer.context ? (
          <p className="editor-help">{runtime.shortAnswer.context}</p>
        ) : null}

        <p className="play-prompt">
          {item.type === 'trueFalse' ? runtime.trueFalse.statement : item.prompt}
        </p>

        <div className={'answer-area answer-' + item.type}>
          {item.type === 'scenario' && draftResponse.type === 'scenario' ? (
            <ScenarioQuestion
              runtime={runtime.scenario}
              response={draftResponse}
              disabled={submitted}
              onChange={(choices) => setDraftResponse({ type: 'scenario', choices })}
            />
          ) : item.type === 'multiSelect' && draftResponse.type === 'multiSelect' ? (
            <MultiSelectQuestion
              runtime={runtime.multiSelect}
              response={draftResponse}
              disabled={submitted}
              onChange={(values) => setDraftResponse({ type: 'multiSelect', values })}
            />
          ) : item.type === 'fillBlanks' && draftResponse.type === 'fillBlanks' ? (
            <FillBlanksQuestion
              runtime={runtime.fillBlanks}
              response={draftResponse}
              disabled={submitted}
              onChange={(answers) => setDraftResponse({ type: 'fillBlanks', answers })}
            />
          ) : item.type === 'spotError' && draftResponse.type === 'spotError' ? (
            <SpotErrorQuestion
              runtime={runtime.spotError}
              response={draftResponse}
              disabled={submitted}
              onChange={(value) => setDraftResponse({ type: 'spotError', value })}
            />
          ) : item.type === 'markWords' && draftResponse.type === 'markWords' ? (
            <MarkWordsQuestion
              runtime={runtime.markWords}
              response={draftResponse}
              disabled={submitted}
              onChange={(values) => setDraftResponse({ type: 'markWords', values })}
            />
          ) : item.type === 'gridCheck' && draftResponse.type === 'gridCheck' ? (
            <GridCheckQuestion
              runtime={runtime.gridCheck}
              response={draftResponse}
              disabled={submitted}
              onChange={(values) => setDraftResponse({ type: 'gridCheck', values })}
            />
          ) : item.type === 'matching' && draftResponse.type === 'matching' ? (
            <MatchingQuestion
              runtime={runtime.matching}
              response={draftResponse}
              disabled={submitted}
              onChange={(pairs) => setDraftResponse({ type: 'matching', pairs })}
            />
          ) : item.type === 'sorting' && draftResponse.type === 'sorting' ? (
            <SortingQuestion
              runtime={runtime.sorting}
              response={draftResponse}
              disabled={submitted}
              onChange={(assignments) => setDraftResponse({ type: 'sorting', assignments })}
            />
          ) : item.type === 'shortAnswer' && draftResponse.type === 'shortAnswer' ? (
            <ShortAnswerQuestion
              runtime={runtime.shortAnswer}
              response={draftResponse}
              disabled={submitted}
              onChange={(value) => setDraftResponse({ type: 'shortAnswer', value })}
            />
          ) : item.type === 'vennDiagram' && draftResponse.type === 'vennDiagram' ? (
            <VennDiagramQuestion
              runtime={runtime.vennDiagram}
              response={draftResponse}
              disabled={submitted}
              onChange={(assignments) => setDraftResponse({ type: 'vennDiagram', assignments })}
            />
          ) : item.type === 'ordering' && draftResponse.type === 'ordering' ? (
            <OrderingQuestion
              runtime={runtime.ordering}
              response={draftResponse}
              disabled={submitted}
              onChange={(order) => setDraftResponse({ type: 'ordering', order })}
            />
          ) : (
            getSimpleChoiceDisplayOptions(item.type, runtime.singleChoice).map(
              (option) => (
                <button
                  key={option.value}
                  className={
                    'answer-option ' +
                    ((draftResponse.type === 'trueFalse' || draftResponse.type === 'singleChoice') &&
                    draftResponse.value === option.value
                      ? 'chosen'
                      : '')
                  }
                  onClick={() => !submitted && changeSimple(option.value)}
                  disabled={submitted}
                >
                  <span className="option-mark">
                    {(draftResponse.type === 'trueFalse' || draftResponse.type === 'singleChoice') &&
                    draftResponse.value === option.value
                      ? '✓'
                      : '○'}
                  </span>
                  {option.label}
                </button>
              )
            )
          )}
        </div>

        {submitted && (
          <div className="feedback-box">
            <span>✦</span>
            <div>
              <b>Respuesta registrada.</b>
              {item.type === 'trueFalse' ? (
                <p>{runtime.trueFalse.hint ?? item.feedback}</p>
              ) : item.type === 'singleChoice' ? (
                <p>{runtime.singleChoice.hint ?? item.feedback}</p>
              ) : item.type === 'multiSelect' ? (
                <p>{runtime.multiSelect.hint ?? item.feedback}</p>
              ) : item.type === 'fillBlanks' ? (
                <p>{runtime.fillBlanks.hint ?? item.feedback}</p>
              ) : item.type === 'spotError' ? (
                <p>{runtime.spotError.hint ?? item.feedback}</p>
              ) : item.type === 'markWords' ? (
                <p>{runtime.markWords.hint ?? item.feedback}</p>
              ) : item.type === 'gridCheck' ? (
                <p>{runtime.gridCheck.hint ?? item.feedback}</p>
              ) : item.type === 'matching' ? (
                <p>{runtime.matching.hint ?? item.feedback}</p>
              ) : item.type === 'sorting' ? (
                <p>{runtime.sorting.hint ?? item.feedback}</p>
              ) : item.type === 'shortAnswer' ? (
                <p>{runtime.shortAnswer.hint ?? item.feedback}</p>
              ) : item.type === 'vennDiagram' ? (
                <p>{runtime.vennDiagram.hint ?? item.feedback}</p>
              ) : item.type === 'ordering' ? (
                <p>{runtime.ordering.hint ?? item.feedback}</p>
              ) : item.type === 'scenario' ? (
                <p>{runtime.scenario.hint ?? item.feedback}</p>
              ) : (
                <p>{item.feedback}</p>
              )}
            </div>
          </div>
        )}

        <div className="play-actions">
          {allowBack && index > 0 && (
            <button className="outline-button" onClick={onPrevious}>
              ← Anterior
            </button>
          )}
          <div className="play-actions-right">
            {!submitted && (
              <button className="outline-button" onClick={onSkip}>
                Omitir por ahora
              </button>
            )}
            {submitted ? (
              <button className="primary-button" onClick={handleNextClick}>
                {index + 1 >= totalCount ? 'Finalizar evaluación →' : 'Siguiente actividad →'}
              </button>
            ) : (
              <button className="primary-button" disabled={!canSubmit} onClick={() => onSubmit(draftResponse)}>
                Comprobar respuesta
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 3.5 Diálogo de confirmación previa al finalizar con lista de preguntas pendientes */}
      {showConfirmModal && (() => {
        const pendingIndices: number[] = []
        for (let i = 0; i < totalCount; i++) {
          if (!responsesRecorded || !responsesRecorded[i]) {
            pendingIndices.push(i)
          }
        }
        return (
          <div className="modal-backdrop">
            <div className="modal-card finish-confirm-modal">
              <div className="modal-head">
                <div>
                  <p className="eyebrow">FINALIZAR EVALUACIÓN</p>
                  <h2>¿Entregar ahora tus respuestas?</h2>
                  <p className="modal-subtitle">
                    Has respondido <b>{answeredCount} de {totalCount}</b> actividades.
                    {totalCount - answeredCount > 0 ? (
                      ` Quedan ${totalCount - answeredCount} pregunta${totalCount - answeredCount === 1 ? '' : 's'} sin responder o pendientes.`
                    ) : (
                      ' Has completado todas las preguntas de la evaluación.'
                    )}
                  </p>
                </div>
              </div>

              {pendingIndices.length > 0 && (
                <div className="finish-pending-section">
                  <span className="finish-pending-title">⚠️ Preguntas sin responder o pendientes:</span>
                  <div className="finish-pending-grid">
                    {pendingIndices.map((pIdx) => (
                      <button
                        key={pIdx}
                        type="button"
                        className="finish-pending-btn"
                        onClick={() => {
                          setShowConfirmModal(false)
                          onGoToQuestion?.(pIdx)
                        }}
                        title={`Ir a responder la pregunta ${pIdx + 1}`}
                      >
                        <span>Pregunta {pIdx + 1}</span>
                        <small>Ir a responder →</small>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="modal-actions">
                <button type="button" className="outline-button" onClick={() => setShowConfirmModal(false)}>
                  ← Volver y revisar
                </button>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => {
                    setShowConfirmModal(false)
                    onNext()
                  }}
                >
                  Entregar evaluación
                </button>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}

function StudentPreviewModal({
  activity,
  onClose,
}: {
  activity: Activity
  onClose: () => void
}) {
  return (
    <div className="modal-backdrop">
      <div className="modal-card student-preview-modal">
        <div className="modal-head">
          <div>
            <span className="simulator-badge">👁 MODO SIMULADOR · EXPERIENCIA DEL ALUMNO</span>
            <h2>{activity.title}</h2>
            <p className="modal-subtitle">
              {types[activity.type]?.label} · Así es como el estudiante interactuará con esta actividad.
            </p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar simulador">
            ×
          </button>
        </div>

        <StudentActivityDemo key={activity.id} activity={activity} />
        <div className="modal-actions">
          <button type="button" className="primary-button" onClick={onClose}>
            ✓ Cerrar simulador
          </button>
        </div>
      </div>
    </div>
  )
}

export function StudentActivityDemo({ activity, resetLabel = '🔄 Reiniciar intento' }: { activity: Activity; resetLabel?: string }) {
  const [submitted, setSubmitted] = useState(false)
  const [draftResponse, setDraftResponse] = useState<ActivityResponse>(() => createInitialResponse(activity))
  const [attempt, setAttempt] = useState(0)
  const reset = () => {
    setSubmitted(false)
    setDraftResponse(createInitialResponse(activity))
    setAttempt((current) => current + 1)
  }
  return (
    <div className="student-activity-demo">
      <PlayView
        key={`${activity.id}:${attempt}`}
        activity={activity}
        index={0}
        totalCount={1}
        allowBack={false}
        timeLimit={null}
        submitted={submitted}
        savedResponse={draftResponse}
        onSubmit={(response) => { setDraftResponse(response); setSubmitted(true) }}
        onSkip={() => setSubmitted(true)}
        onPrevious={() => {}}
        onTimeExpired={() => {}}
        onNext={reset}
      />
      <div className="demo-actions">
        <button type="button" className="outline-button" onClick={reset}>{resetLabel}</button>
      </div>
    </div>
  )
}

function MultiSelectQuestion({
  runtime,
  response,
  disabled,
  onChange,
}: {
  runtime: NonNullable<ActivityDetails['multiSelect']>
  response: Extract<ActivityResponse, { type: 'multiSelect' }>
  disabled: boolean
  onChange: (values: string[]) => void
}) {
  const selectedValues = response.values || []

  const toggleOption = (option: { id?: string; label?: string }) => {
    if (disabled) return
    onChange(toggleMultiSelectOption(selectedValues, option))
  }

  return (
    <div className="structured-question multi-select-board">
      <p className="editor-help">
        Selecciona todas las opciones que consideres correctas. Puedes marcar más de una alternativa.
      </p>
      <div className="multi-select-options" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {runtime.options.map((option) => {
          const identifier = getMultiSelectOptionId(option)
          const isSelected = selectedValues.includes(identifier)
          return (
            <button
              key={option.id}
              type="button"
              disabled={disabled}
              className={`answer-option ${isSelected ? 'chosen' : ''}`}
              onClick={() => toggleOption(option)}
              style={{ textAlign: 'left', display: 'flex', alignItems: 'center', gap: '12px' }}
            >
              <span className="option-mark">{isSelected ? '☑' : '☐'}</span>
              <span style={{ flex: 1 }}>{option.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function FillBlanksQuestion({
  runtime,
  response,
  disabled,
  onChange,
}: {
  runtime: NonNullable<ActivityDetails['fillBlanks']>
  response: Extract<ActivityResponse, { type: 'fillBlanks' }>
  disabled: boolean
  onChange: (answers: Record<string, string>) => void
}) {
  const answers = response.answers || {}
  const [activeSlotId, setActiveSlotId] = useState<string | null>(null)

  const chips = getFillBlanksBankChips(runtime, answers)

  const selectWord = (word: string, chipIndex?: number) => {
    if (disabled) return
    const updated = selectFillBlanksWord({ runtime, answers, activeSlotId, word, chipIndex })
    if (!updated) return
    onChange(updated.nextAnswers)
    setActiveSlotId(updated.nextActiveSlotId)
  }

  const clearSlot = (slotKey: string) => {
    if (disabled) return
    const updated = clearFillBlanksSlot({ runtime, answers, slotKey })
    onChange(updated.nextAnswers)
    setActiveSlotId(updated.nextActiveSlotId)
  }

  const parts = runtime.textWithBlanks.split(/(\{\{\d+\}\})/)

  return (
    <div className="structured-question fill-blanks-board">
      <div className="fill-blanks-bank">
        <span style={{ width: '100%', fontSize: '0.84rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
          Banco de fichas (toca una palabra para insertarla en un espacio):
        </span>
        {chips.map((chip) => (
          <button
            key={`${chip.word}-${chip.chipIndex}`}
            type="button"
            disabled={disabled || chip.used}
            className={`sorting-chip ${chip.used ? 'used-chip' : ''}`}
            onClick={() => selectWord(chip.word, chip.chipIndex)}
            title={chip.used ? 'Palabra ya colocada en un espacio' : 'Colocar en un espacio'}
          >
            {chip.word}
          </button>
        ))}
      </div>

      <div className="fill-blanks-paragraph">
        {parts.map((part, pIdx) => {
          const match = part.match(/^\{\{(\d+)\}\}$/)
          if (match) {
            const num = match[1]
            const blankDef = runtime.blanks[parseInt(num, 10) - 1]
            const slotKey = blankDef?.id ?? num
            const filledWord = answers[slotKey] || answers[num]
            const isActive = activeSlotId === slotKey

            return (
              <span
                key={pIdx}
                role="button"
                tabIndex={0}
                className={`fill-blank-slot ${filledWord ? 'filled' : ''} ${isActive ? 'ready-slot' : ''}`}
                onClick={() => {
                  if (filledWord) clearSlot(slotKey)
                  else setActiveSlotId(slotKey)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    if (filledWord) clearSlot(slotKey)
                    else setActiveSlotId(slotKey)
                  }
                }}
                title={filledWord ? 'Toca para quitar la ficha' : 'Toca para activar este espacio'}
              >
                <span className="fill-blank-number">{num}</span>
                <span>{filledWord || 'Espacio ' + num}</span>
                {filledWord && !disabled && <span className="fill-blank-clear">×</span>}
              </span>
            )
          }
          return <span key={pIdx}>{part}</span>
        })}
      </div>
    </div>
  )
}

function SpotErrorQuestion({
  runtime,
  response,
  disabled,
  onChange,
}: {
  runtime: NonNullable<ActivityDetails['spotError']>
  response: Extract<ActivityResponse, { type: 'spotError' }>
  disabled: boolean
  onChange: (value: string) => void
}) {
  const selectedValue = response.value || ''

  return (
    <div className="structured-question spot-error-board">
      <p className="editor-help">
        Analiza con criterio crítico cada uno de los siguientes enunciados y selecciona cuál es el que contiene el error:
      </p>
      <div className="spot-error-list">
        {runtime.segments.map((seg, idx) => {
          const segValue = selectSpotErrorSegment(seg)
          const isSelected = selectedValue === segValue || selectedValue === seg.text
          return (
            <button
              key={seg.id || idx}
              type="button"
              disabled={disabled}
              className={`spot-error-segment ${isSelected ? 'chosen' : ''}`}
              onClick={() => !disabled && onChange(selectSpotErrorSegment(seg, selectedValue))}
            >
              <span className="spot-error-badge">{String.fromCharCode(65 + idx)}</span>
              <span className="spot-error-text">{seg.text}</span>
              {isSelected && <span className="spot-error-tag">⚡ Error señalado</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function MarkWordsQuestion({
  runtime,
  response,
  disabled,
  onChange,
}: {
  runtime: NonNullable<ActivityDetails['markWords']>
  response: Extract<ActivityResponse, { type: 'markWords' }>
  disabled: boolean
  onChange: (values: string[]) => void
}) {
  const selectedWords = response.values || []
  const segments = buildMarkWordsInteractiveSegments(runtime)

  const toggleWord = (tokenId: string) => {
    if (disabled) return
    onChange(toggleMarkWordToken(selectedWords, tokenId))
  }

  return (
    <div className="structured-question mark-words-board">
      <p className="editor-help">
        Toca sobre los términos del párrafo para resaltarlos con tu dedo o cursor. Vuelve a tocarlos para desmarcarlos.
      </p>
      <div className="mark-words-paragraph">
        {segments.map((segment, idx) => {
          if (segment.kind === 'text') {
            return <span key={idx} className="mark-words-plain">{segment.text}</span>
          }
          const isHighlighted = selectedWords.includes(segment.tokenId)
          return (
            <button
              key={`${segment.tokenId}-${idx}`}
              type="button"
              disabled={disabled}
              className={`mark-word-token ${isHighlighted ? 'highlighted' : ''}`}
              onClick={() => toggleWord(segment.tokenId)}
              title={isHighlighted ? 'Toca para desmarcar' : 'Toca para resaltar'}
            >
              {segment.text}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function GridCheckQuestion({
  runtime,
  response,
  disabled,
  onChange,
}: {
  runtime: NonNullable<ActivityDetails['gridCheck']>
  response: Extract<ActivityResponse, { type: 'gridCheck' }>
  disabled: boolean
  onChange: (values: string[]) => void
}) {
  const selectedCells = response.values || []

  const toggleCell = (rowId: string, colId: string) => {
    if (disabled) return
    onChange(toggleGridCheckCell(selectedCells, rowId, colId))
  }

  return (
    <div className="structured-question grid-check-board">
      <p className="editor-help">
        Marca las casillas en el cruce entre cada concepto (fila) y las propiedades o criterios (columnas) que le correspondan:
      </p>

      {/* Vista de escritorio (Tabla interactiva) */}
      <div className="grid-check-desktop-view">
        <table className="grid-check-table">
          <thead>
            <tr>
              <th className="grid-check-th-corner">Concepto / Criterio</th>
              {runtime.columns.map((col) => (
                <th key={col.id} className="grid-check-th-col">
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {runtime.rows.map((row) => (
              <tr key={row.id}>
                <td className="grid-check-td-row">
                  <b>{row.label}</b>
                </td>
                {runtime.columns.map((col) => {
                  const key = `${row.id}:${col.id}`
                  const isChecked = selectedCells.includes(key)
                  return (
                    <td key={col.id} className="grid-check-td-cell">
                      <button
                        type="button"
                        disabled={disabled}
                        className={`grid-check-cell-btn ${isChecked ? 'checked' : ''}`}
                        onClick={() => toggleCell(row.id, col.id)}
                        title={`Marcar o desmarcar ${row.label} - ${col.label}`}
                      >
                        <span className="grid-check-cell-icon">{isChecked ? '✓' : ''}</span>
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Vista móvil (Tarjetas con Chips) */}
      <div className="grid-check-mobile-view">
        {runtime.rows.map((row, rIdx) => (
          <div key={row.id} className="grid-check-mobile-card">
            <div className="grid-check-card-header">
              <span className="grid-check-card-num">{rIdx + 1}</span>
              <strong className="grid-check-card-title">{row.label}</strong>
            </div>
            <div className="grid-check-chips-group">
              {runtime.columns.map((col) => {
                const key = `${row.id}:${col.id}`
                const isChecked = selectedCells.includes(key)
                return (
                  <button
                    key={col.id}
                    type="button"
                    disabled={disabled}
                    className={`grid-check-chip-btn ${isChecked ? 'active' : ''}`}
                    onClick={() => toggleCell(row.id, col.id)}
                  >
                    <span className="grid-check-chip-check">{isChecked ? '✓' : '○'}</span>
                    <span>{col.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function ScenarioQuestion({
  runtime,
  response,
  disabled,
  onChange,
}: {
  runtime: NonNullable<ActivityDetails['scenario']>;
  response: Extract<ActivityResponse, { type: 'scenario' }>;
  disabled: boolean;
  onChange: (choices: Record<string, string>) => void;
}) {
  const totalStages = runtime.stages.length
  const answeredStages = runtime.stages.filter((stage) => Boolean(response.choices[stage.id])).length

  return (
    <div className="structured-question scenario-board">
      {runtime.situation && (
        <div className="scenario-situation-box">
          <div className="scenario-situation-header">
            <span className="scenario-situation-icon">📋</span>
            <b>Contexto del dilema / Situación</b>
          </div>
          <p className="scenario-situation-text">{runtime.situation}</p>
        </div>
      )}

      <div className="scenario-progress-bar">
        <span>Progreso de decisiones: <b>{answeredStages} de {totalStages}</b> {totalStages === 1 ? 'etapa completada' : 'etapas completadas'}</span>
      </div>

      <div className="scenario-stages-list">
        {runtime.stages.map((stage, sIndex) => {
          const selectedValue = response.choices[stage.id]
          const selectedOption = resolveSelectedScenarioOption(stage.options, selectedValue)
          return (
            <div key={stage.id} className={`scenario-stage-card ${selectedValue ? 'stage-answered' : ''}`}>
              <div className="scenario-stage-header">
                <span className="scenario-stage-badge">Etapa {sIndex + 1}</span>
                <h4 className="scenario-stage-title">{stage.title}</h4>
              </div>
              <p className="scenario-stage-prompt">{stage.prompt}</p>

              <div className="scenario-options-grid">
                {stage.options.map((option) => {
                  const isSelected = isScenarioOptionSelected(stage.options, selectedValue, option)
                  return (
                    <button
                      key={option.id}
                      type="button"
                      disabled={disabled}
                      className={`scenario-choice-card ${isSelected ? 'chosen' : ''}`}
                      onClick={() => {
                        if (!disabled) {
                          onChange(selectScenarioOption(response.choices, stage.id, option))
                        }
                      }}
                    >
                      <div className="scenario-choice-header">
                        <span className="option-mark">{isSelected ? '✓' : '○'}</span>
                        <span className="scenario-choice-text">{option.text}</span>
                      </div>
                    </button>
                  )
                })}
              </div>

              {selectedOption && selectedOption.consequence && (
                <div className="scenario-consequence-box">
                  <div className="scenario-consequence-title">
                    <span>⚡ Consecuencia de tu decisión:</span>
                  </div>
                  <p className="scenario-consequence-content">{selectedOption.consequence}</p>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
function MatchingQuestion({ runtime, response, disabled, onChange }: { runtime: NonNullable<ActivityDetails['matching']>; response: Extract<ActivityResponse, { type: 'matching' }>; disabled: boolean; onChange: (pairs: Record<string, string>) => void }) {
  const [activeLeft, setActiveLeft] = useState<string | null>(null)
  const rightOptions = scrambleRightOptions(runtime.pairs.map((pair) => pair.right))
  const selectLeft = (leftText: string) => {
    if (disabled) return
    if (activeLeft === leftText) {
      setActiveLeft(null)
      return
    }
    setActiveLeft(leftText)
  }
  const selectRight = (rightText: string) => {
    if (disabled) return
    const result = selectMatchingRight(runtime.pairs, response.pairs, activeLeft, rightText)
    if (!result) return
    onChange(result.nextPairs)
    setActiveLeft(result.nextActiveLeft)
  }
  const unlinkPair = (leftText: string) => {
    if (disabled) return
    const nextPairs = { ...response.pairs }
    delete nextPairs[leftText]
    onChange(nextPairs)
    setActiveLeft(leftText)
  }
  return (
    <div className="structured-question matching-board">
      <p className="editor-help">Toca un concepto de la columna izquierda y luego toca su relación en la columna derecha para enlazarlos con el mismo número.</p>
      <div className="matching-columns">
        <div className="matching-column">
          <span className="matching-col-title">Conceptos</span>
          {runtime.pairs.map((pair, index) => {
            const badgeNumber = index + 1
            const linkedRight = response.pairs[pair.left]
            const isSelected = activeLeft === pair.left
            return (
              <button
                key={pair.id}
                type="button"
                disabled={disabled}
                className={`matching-card left ${isSelected ? 'active' : ''} ${linkedRight ? 'linked' : ''}`}
                onClick={() => selectLeft(pair.left)}
              >
                <span className={`matching-badge pair-tone-${(index % 6) + 1}`}>{badgeNumber}</span>
                <span className="matching-card-text">
                  <b>{pair.left}</b>
                  {linkedRight && <small>Enlazado con: {linkedRight}</small>}
                </span>
                {linkedRight && !disabled && (
                  <span
                    role="button"
                    tabIndex={0}
                    className="matching-unlink"
                    title="Quitar enlace"
                    onClick={(event) => { event.stopPropagation(); unlinkPair(pair.left) }}
                    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.stopPropagation(); unlinkPair(pair.left) } }}
                  >
                    ×
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <div className="matching-column">
          <span className="matching-col-title">Relaciones</span>
          {rightOptions.map((option) => {
            const linkedIndex = runtime.pairs.findIndex((pair) => response.pairs[pair.left] === option)
            const linkedNumber = linkedIndex >= 0 ? linkedIndex + 1 : null
            return (
              <button
                key={option}
                type="button"
                disabled={disabled}
                className={`matching-card right ${linkedNumber ? 'linked' : ''} ${activeLeft ? 'ready-to-link' : ''}`}
                onClick={() => selectRight(option)}
              >
                <span className={`matching-badge ${linkedNumber ? `pair-tone-${(linkedIndex % 6) + 1}` : 'unlinked'}`}>
                  {linkedNumber ?? '○'}
                </span>
                <span className="matching-card-text">{option}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
function SortingQuestion({ runtime, response, disabled, onChange }: { runtime: NonNullable<ActivityDetails['sorting']>; response: Extract<ActivityResponse, { type: 'sorting' }>; disabled: boolean; onChange: (assignments: Record<string, string>) => void }) {
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const scrambledItems = scrambleSortingItems(runtime.items)
  const place = (itemId: string, category: string) => {
    if (disabled || !itemId) return
    onChange(assignSortingCategory(response.assignments, itemId, category))
    setSelectedItemId(null)
  }
  const unplace = (itemId: string) => {
    if (disabled) return
    const next = { ...response.assignments }
    delete next[itemId]
    onChange(next)
    setSelectedItemId(itemId)
  }
  return (
    <div className="structured-question">
      <p className="editor-help">Arrastra cada elemento a su categoría o toca una tarjeta y luego toca la caja de destino.</p>
      <div className="sorting-items">
        {scrambledItems.filter((item) => !response.assignments[item.id]).map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={disabled}
            className={`sorting-chip ${selectedItemId === item.id ? 'active-chip' : ''}`}
            draggable={!disabled}
            onDragStart={(event) => event.dataTransfer.setData('text/plain', item.id)}
            onClick={() => !disabled && setSelectedItemId((current) => current === item.id ? null : item.id)}
          >
            {item.label}
            <span>⠿</span>
          </button>
        ))}
      </div>
      <div className="sorting-categories">
        {runtime.categories.map((category) => (
          <div
            className={`sorting-drop ${selectedItemId ? 'ready-drop' : ''}`}
            key={category}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => place(event.dataTransfer.getData('text/plain'), category)}
            onClick={() => selectedItemId && place(selectedItemId, category)}
          >
            <b>{category}</b>
            {scrambledItems.filter((item) => response.assignments[item.id] === category).map((item) => (
              <span key={item.id} className="sorted-pill">
                {item.label}
                {!disabled && (
                  <button
                    type="button"
                    className="sorted-remove"
                    title="Devolver al banco"
                    onClick={(event) => { event.stopPropagation(); unplace(item.id) }}
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
            <small>{selectedItemId ? 'Toca aquí para colocar' : 'Arrastra o toca aquí'}</small>
          </div>
        ))}
      </div>
      <div className="sorting-mobile-fallback">
        {scrambledItems.map((item) => (
          <label className="structured-row" key={`select-${item.id}`}>
            <b>{item.label}</b>
            <select value={response.assignments[item.id] ?? ''} disabled={disabled} onChange={(event) => event.target.value ? place(item.id, event.target.value) : unplace(item.id)}>
              <option value="">Elige una categoría</option>
              {runtime.categories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </label>
        ))}
      </div>
    </div>
  )
}
function OrderingQuestion({ runtime, response, disabled, onChange }: { runtime: NonNullable<ActivityDetails['ordering']>; response: Extract<ActivityResponse, { type: 'ordering' }>; disabled: boolean; onChange: (order: string[]) => void }) {
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null)
  const currentOrder = response.order.length ? response.order : scrambleOrderingSteps(runtime.steps)

  useEffect(() => {
    if (!response.order.length && runtime.steps.length) {
      onChange(scrambleOrderingSteps(runtime.steps))
    }
  }, [response.order.length, runtime.steps, onChange])

  const move = (index: number, direction: -1 | 1) => {
    if (disabled) return
    const nextOrder = moveOrderingStepInList(currentOrder, index, direction)
    if (nextOrder) onChange(nextOrder)
  }

  const handleDragStart = (index: number) => {
    if (disabled) return
    setDraggedIndex(index)
  }

  const handleDrop = (targetIndex: number) => {
    if (disabled || draggedIndex === null || draggedIndex === targetIndex) return
    const order = [...currentOrder]
    const item = order.splice(draggedIndex, 1)[0]
    order.splice(targetIndex, 0, item)
    onChange(order)
    setDraggedIndex(null)
  }

  return (
    <div className="structured-question ordering-board">
      <p className="editor-help">Ordena los pasos del proceso arrastrando las tarjetas o usando los botones ↑ y ↓.</p>
      <div className="ordering-list">
        {currentOrder.map((item, index) => (
          <div
            className={`ordering-item ${draggedIndex === index ? 'dragging' : ''}`}
            key={`${item}-${index}`}
            draggable={!disabled}
            onDragStart={() => handleDragStart(index)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => handleDrop(index)}
          >
            <div className="ordering-drag-handle">⠿</div>
            <span className="ordering-badge">{index + 1}</span>
            <span className="ordering-text">{item}</span>
            <div className="ordering-controls">
              <button
                type="button"
                onClick={() => move(index, -1)}
                disabled={disabled || index === 0}
                aria-label="Subir paso"
                title="Subir"
              >
                ↑
              </button>
              <button
                type="button"
                onClick={() => move(index, 1)}
                disabled={disabled || index === currentOrder.length - 1}
                aria-label="Bajar paso"
                title="Bajar"
              >
                ↓
              </button>
            </div>
          </div>
        ))}
      </div>
      <small className="ordering-source">{runtime.steps.length} pasos en total</small>
    </div>
  )
}

function VennDiagramQuestion({
  runtime,
  response,
  disabled,
  onChange,
}: {
  runtime: NonNullable<ActivityDetails['vennDiagram']>
  response: Extract<ActivityResponse, { type: 'vennDiagram' }>
  disabled: boolean
  onChange: (assignments: Record<string, VennZone>) => void
}) {
  const assignments = response.assignments || {}
  const setA = runtime.setA || 'Conjunto A'
  const setB = runtime.setB || 'Conjunto B'
  const intersectionLabel = runtime.intersectionLabel || 'Ambos'
  const items = runtime.items || []

  const toggleZone = (itemId: string, targetZone: VennZone) => {
    if (disabled) return
    onChange(toggleVennItemZone(assignments, itemId, targetZone))
  }

  const leftItems = items.filter((it) => assignments[it.id] === 'left')
  const bothItems = items.filter((it) => assignments[it.id] === 'both')
  const rightItems = items.filter((it) => assignments[it.id] === 'right')

  const totalAssigned = Object.keys(assignments).length

  return (
    <div className="venn-diagram-container">
      {/* 1. Tablero Visual del Diagrama de Venn */}
      <div className="venn-diagram-board">
        <div className="venn-zone-card venn-zone-left">
          <div className="venn-zone-head">
            <span className="venn-zone-badge venn-badge-left">Solo A</span>
            <span className="venn-zone-title">{setA}</span>
            <span className="venn-zone-count">({leftItems.length})</span>
          </div>
          <div className="venn-zone-chips">
            {leftItems.length === 0 ? (
              <span className="venn-empty-zone">Sin elementos asignados</span>
            ) : (
              leftItems.map((it) => (
                <span key={it.id} className="venn-chip venn-chip-left">
                  {it.label}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="venn-zone-card venn-zone-both">
          <div className="venn-zone-head">
            <span className="venn-zone-badge venn-badge-both">Intersección</span>
            <span className="venn-zone-title">{intersectionLabel}</span>
            <span className="venn-zone-count">({bothItems.length})</span>
          </div>
          <div className="venn-zone-chips">
            {bothItems.length === 0 ? (
              <span className="venn-empty-zone">Propiedades compartidas</span>
            ) : (
              bothItems.map((it) => (
                <span key={it.id} className="venn-chip venn-chip-both">
                  {it.label}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="venn-zone-card venn-zone-right">
          <div className="venn-zone-head">
            <span className="venn-zone-badge venn-badge-right">Solo B</span>
            <span className="venn-zone-title">{setB}</span>
            <span className="venn-zone-count">({rightItems.length})</span>
          </div>
          <div className="venn-zone-chips">
            {rightItems.length === 0 ? (
              <span className="venn-empty-zone">Sin elementos asignados</span>
            ) : (
              rightItems.map((it) => (
                <span key={it.id} className="venn-chip venn-chip-right">
                  {it.label}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="venn-instruction-bar">
        <span>Toca una opción para asignar cada elemento. Si vuelves a tocar la misma opción, se desmarca:</span>
        <span className="venn-progress-badge">{totalAssigned} de {items.length} asignados</span>
      </div>

      {/* 2. Banco interactivo de conceptos con botones táctiles */}
      <div className="venn-concept-list">
        {items.map((item, idx) => {
          const activeZone = assignments[item.id]
          return (
            <div key={item.id} className={`venn-concept-card ${activeZone ? 'is-assigned' : ''}`}>
              <div className="venn-concept-meta">
                <span className="venn-concept-index">{idx + 1}</span>
                <span className="venn-concept-label">{item.label}</span>
              </div>
              <div className="venn-buttons-row">
                <button
                  type="button"
                  className={`venn-btn-choice venn-btn-left ${activeZone === 'left' ? 'is-active' : ''}`}
                  onClick={() => toggleZone(item.id, 'left')}
                  disabled={disabled}
                  title={`Asignar solo a ${setA}`}
                >
                  <span className="venn-btn-indicator">{activeZone === 'left' ? '●' : '○'}</span>
                  <span>Solo {setA}</span>
                </button>
                <button
                  type="button"
                  className={`venn-btn-choice venn-btn-both ${activeZone === 'both' ? 'is-active' : ''}`}
                  onClick={() => toggleZone(item.id, 'both')}
                  disabled={disabled}
                  title="Asignar a ambos (intersección)"
                >
                  <span className="venn-btn-indicator">{activeZone === 'both' ? '●' : '○'}</span>
                  <span>{intersectionLabel}</span>
                </button>
                <button
                  type="button"
                  className={`venn-btn-choice venn-btn-right ${activeZone === 'right' ? 'is-active' : ''}`}
                  onClick={() => toggleZone(item.id, 'right')}
                  disabled={disabled}
                  title={`Asignar solo a ${setB}`}
                >
                  <span className="venn-btn-indicator">{activeZone === 'right' ? '●' : '○'}</span>
                  <span>Solo {setB}</span>
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ShortAnswerQuestion({
  runtime,
  response,
  disabled,
  onChange,
}: {
  runtime: NonNullable<ActivityDetails['shortAnswer']>
  response: Extract<ActivityResponse, { type: 'shortAnswer' }>
  disabled: boolean
  onChange: (value: string) => void
}) {
  const value = response.value || ''
  const placeholder = runtime.placeholder || 'Escribe tu respuesta aquí...'

  return (
    <div className="short-answer-container">
      <div className="short-answer-input-box">
        <input
          type="text"
          className="short-answer-input"
          value={value}
          onChange={(e) => !disabled && onChange(e.target.value)}
          disabled={disabled}
          placeholder={placeholder}
          maxLength={80}
          autoComplete="off"
          autoCorrect="off"
          spellCheck="false"
        />
        {value && !disabled && (
          <button
            type="button"
            className="short-answer-clear-btn"
            onClick={() => onChange('')}
            title="Borrar texto"
            aria-label="Borrar texto"
          >
            ×
          </button>
        )}
      </div>
      <div className="short-answer-counter-bar">
        <span>{value.trim().length > 0 ? '✓ Respuesta ingresada' : 'Escribe tu respuesta con el teclado'}</span>
        <span className="short-answer-char-count">{value.length} / 80 caracteres</span>
      </div>
    </div>
  )
}

function readStorage<T>(key: string, fallback: T): T { try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback } catch { return fallback } }
function readSessionStorage(key: string): string | null { try { return sessionStorage.getItem(key) } catch { return null } }
function readSessionJson<T>(key: string): T | null { const value = readSessionStorage(key); if (!value) return null; try { return JSON.parse(value) as T } catch { return null } }

export default App
