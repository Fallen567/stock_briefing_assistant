/**
 * Study mode: a local-only tool for running a small usability study with this app (PLAN 5b "Evaluation plan", 5e).
 *
 * PRIVACY RULES (enforced here and by tests):
 *  - Off by default. Nothing is recorded unless a study SESSION is running (a visible "Study running" bar is shown).
 *  - Only COARSE UI events are recorded: page view (route pattern, never a stock symbol), the id of the control used,
 *    how it was used (voice / keyboard / pointer), task start and end, and times. Never holdings, amounts, symbols,
 *    question text, transcripts or audio.
 *  - Everything stays in this browser (localStorage). Nothing is sent to any server.
 *  - The participant is a code like P01, never a name.
 *  - Storage is bounded (oldest events are dropped first) and the tool still works, in memory only, when the browser
 *    blocks storage; the screen then says clearly that data will be lost when the tab closes.
 */
import { SUS_ITEMS, susScore } from '@/lib/sus'

export const STUDY_KEY = 'study.v1'
export const MAX_EVENTS = 4000
export const MAX_RESULTS = 400
export const MAX_SESSIONS = 100
export const MAX_SUS = 100

export type Modality = 'voice' | 'keyboard' | 'pointer' | 'gesture'
export type Condition = 'quiet' | 'noisy'
export type Order = 'listed' | 'reversed'
export type Outcome = 'done' | 'gave_up'

export interface StudyTask {
  id: string
  title: string
  /** What the participant is told (the observer reads it, or the participant reads it on the bar). */
  prompt: string
}

/**
 * The defined tasks (PLAN 5b evaluation plan plus the HCI scenarios). They use words from the app's own screens only
 * lightly, so the test is "can people find it", not "can they match words". Task 4 changes holdings: run the study on a
 * sample portfolio, not on your real one.
 */
export const STUDY_TASKS: readonly StudyTask[] = [
  { id: 'T1', title: 'Find today\u2019s change', prompt: 'How much did the whole portfolio change today? Say the amount and whether it went up or down.' },
  { id: 'T2', title: 'What needs attention', prompt: 'Is anything in the portfolio flagged as needing attention? If so, say which holding and why.' },
  { id: 'T3', title: 'Why a stock moved', prompt: 'Pick any holding. Find out what the app says about why its price moved today.' },
  { id: 'T4', title: 'Add a holding', prompt: 'Add 100 shares of HBL that you bought at Rs 100 (practice values). Use the sample portfolio, not real money.' },
  { id: 'T5', title: 'Hear the briefing', prompt: 'Play the audio briefing. When it finishes, say which direction the market went today.' },
  { id: 'T6', title: 'Ask about a holding', prompt: 'Ask the app about one of your holdings. Use your voice if you can; typing is fine if you cannot.' },
  { id: 'T7', title: 'Find a notice', prompt: 'Find the most recent company notice (announcement) for any of your holdings and say what it is about.' },
]

export const SEQ_LABELS = ['Very difficult', 'Difficult', 'Somewhat difficult', 'Neither', 'Somewhat easy', 'Easy', 'Very easy']

export interface StudyEvent {
  /** Milliseconds since 1970 (shown as UTC time in the CSV). */
  t: number
  session: string
  kind: string
  target: string
  modality: Modality | ''
  task: string
}
export interface Session {
  id: string
  participant: string
  condition: Condition
  order: Order
  startedAt: number
  stoppedAt: number | null
  currentTask: string | null
  taskStartedAt: number | null
}
export interface TaskResult {
  session: string
  task: string
  outcome: Outcome
  durationMs: number
  /** Single Ease Question, 1 (very difficult) to 7 (very easy); null if the participant skipped it. */
  seq: number | null
  errors: number
  endedAt: number
}
export interface SusRecord {
  session: string
  responses: number[]
  score: number
  at: number
}
export interface StudyData {
  v: 1
  consentAt: number | null
  sessions: Session[]
  results: TaskResult[]
  sus: SusRecord[]
  events: StudyEvent[]
  /** How many old events were dropped to stay within MAX_EVENTS. */
  dropped: number
}

export const EMPTY_STUDY: StudyData = { v: 1, consentAt: null, sessions: [], results: [], sus: [], events: [], dropped: 0 }

/** P01, PP12: one or two letters then 1 to 3 digits. This keeps names out of the data (it cannot catch every case). */
export const PARTICIPANT_PATTERN = /^[A-Za-z]{1,2}\d{1,3}$/
export const isParticipantCode = (s: string) => PARTICIPANT_PATTERN.test(s.trim())

// ---------- parsing (anything read from storage is untrusted: keep only valid, bounded values) ----------

const num = (x: unknown, fallback = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : fallback)
const str = (x: unknown, max = 80) => (typeof x === 'string' ? x.slice(0, max) : '')
const taskIds = new Set(STUDY_TASKS.map((t) => t.id))

export function parseStudy(raw: string | null): StudyData {
  try {
    const o = JSON.parse(raw ?? 'null') as Record<string, unknown> | null
    if (!o || typeof o !== 'object' || o.v !== 1) return EMPTY_STUDY
    const arr = (k: string): Record<string, unknown>[] => (Array.isArray(o[k]) ? (o[k] as Record<string, unknown>[]).filter((x) => x && typeof x === 'object') : [])
    const sessions = arr('sessions').slice(-MAX_SESSIONS).map(
      (s): Session => ({
        id: str(s.id, 40),
        participant: isParticipantCode(str(s.participant, 8)) ? str(s.participant, 8) : 'P00',
        condition: s.condition === 'noisy' ? 'noisy' : 'quiet',
        order: s.order === 'reversed' ? 'reversed' : 'listed',
        startedAt: num(s.startedAt),
        stoppedAt: s.stoppedAt == null ? null : num(s.stoppedAt),
        currentTask: typeof s.currentTask === 'string' && taskIds.has(s.currentTask) ? s.currentTask : null,
        taskStartedAt: s.taskStartedAt == null ? null : num(s.taskStartedAt),
      }),
    )
    return {
      v: 1,
      consentAt: o.consentAt == null ? null : num(o.consentAt),
      sessions,
      results: arr('results').slice(-MAX_RESULTS).map(
        (r): TaskResult => ({
          session: str(r.session, 40),
          task: str(r.task, 8),
          outcome: r.outcome === 'gave_up' ? 'gave_up' : 'done',
          durationMs: Math.max(0, num(r.durationMs)),
          seq: typeof r.seq === 'number' && r.seq >= 1 && r.seq <= 7 ? Math.round(r.seq) : null,
          errors: Math.max(0, Math.min(99, Math.round(num(r.errors)))),
          endedAt: num(r.endedAt),
        }),
      ),
      sus: arr('sus').slice(-MAX_SUS).map(
        (r): SusRecord => {
          const responses = Array.isArray(r.responses) ? (r.responses as unknown[]).map((x) => num(x)) : []
          return { session: str(r.session, 40), responses, score: susScore(responses) ?? 0, at: num(r.at) }
        },
      ).filter((r) => r.responses.length === SUS_ITEMS.length && susScore(r.responses) !== null),
      events: arr('events').slice(-MAX_EVENTS).map(
        (e): StudyEvent => ({
          t: num(e.t),
          session: str(e.session, 40),
          kind: str(e.kind, 30),
          target: str(e.target, 60),
          modality: e.modality === 'voice' || e.modality === 'keyboard' || e.modality === 'pointer' ? e.modality : '',
          task: taskIds.has(str(e.task, 8)) ? str(e.task, 8) : '',
        }),
      ),
      dropped: Math.max(0, num(o.dropped)),
    }
  } catch {
    return EMPTY_STUDY
  }
}

// ---------- the store (one small module-level store, like appSettings) ----------

export interface StudyStorage {
  getItem: (k: string) => string | null
  setItem: (k: string, v: string) => void
  removeItem: (k: string) => void
}
let storage: StudyStorage = {
  getItem: (k) => localStorage.getItem(k),
  setItem: (k, v) => localStorage.setItem(k, v),
  removeItem: (k) => localStorage.removeItem(k),
}
let clock: () => number = () => Date.now()
let idCounter = 0

let data: StudyData = EMPTY_STUDY
/** False when the browser blocks (or has filled) storage: the data then lives in memory and is lost on reload. */
let persistent = true
const listeners = new Set<() => void>()
let snapshot = { data, persistent }

function load(): void {
  try {
    data = parseStudy(storage.getItem(STUDY_KEY))
    persistent = true
  } catch {
    data = EMPTY_STUDY
    persistent = false
  }
  snapshot = { data, persistent }
}

function commit(next: StudyData): void {
  data = next
  try {
    if (next === EMPTY_STUDY || (next.consentAt === null && next.sessions.length === 0 && next.events.length === 0)) storage.removeItem(STUDY_KEY)
    else storage.setItem(STUDY_KEY, JSON.stringify(next))
  } catch {
    // Blocked or full: keep going in memory (and say so on screen). Try to drop the oldest half of the events once.
    persistent = false
    try {
      const half = Math.floor(next.events.length / 2)
      data = { ...next, events: next.events.slice(half), dropped: next.dropped + half }
      storage.setItem(STUDY_KEY, JSON.stringify(data))
      persistent = true
    } catch {
      /* stays in memory */
    }
  }
  snapshot = { data, persistent }
  listeners.forEach((l) => l())
}

load()

// Another tab changed the study data: re-read it, so this tab never overwrites it with an old copy.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key !== STUDY_KEY && e.key !== null) return
    load()
    listeners.forEach((l) => l())
  })

export const getStudySnapshot = () => snapshot
export const subscribeStudy = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

/** The running session, or null (study mode is off). */
export const activeSession = (d: StudyData = data): Session | null => d.sessions.find((s) => s.stoppedAt === null) ?? null

/** The tasks in the order this session uses (listed, or reversed to balance the order across participants). */
export const orderedTasks = (s: Pick<Session, 'order'>): StudyTask[] => (s.order === 'reversed' ? [...STUDY_TASKS].reverse() : [...STUDY_TASKS])

export function giveConsent(): void {
  commit({ ...data, consentAt: clock() })
}

export function startSession(input: { participant: string; condition: Condition; order: Order }): string | null {
  const participant = input.participant.trim().toUpperCase()
  if (!isParticipantCode(participant) || activeSession()) return null
  const id = `s${clock().toString(36)}${(idCounter++).toString(36)}`
  const session: Session = { id, participant, condition: input.condition, order: input.order, startedAt: clock(), stoppedAt: null, currentTask: null, taskStartedAt: null }
  commit({ ...data, sessions: [...data.sessions, session].slice(-MAX_SESSIONS) })
  pushEvent('study_start', '', '')
  return id
}

export function stopSession(): void {
  const s = activeSession()
  if (!s) return
  pushEvent('study_stop', '', '')
  commit({ ...data, sessions: data.sessions.map((x) => (x.id === s.id ? { ...x, stoppedAt: clock(), currentTask: null, taskStartedAt: null } : x)) })
}

function patchActive(patch: Partial<Session>): void {
  const s = activeSession()
  if (!s) return
  commit({ ...data, sessions: data.sessions.map((x) => (x.id === s.id ? { ...x, ...patch } : x)) })
}

function pushEvent(kind: string, target: string, modality: Modality | ''): void {
  const s = activeSession()
  if (!s) return // study mode is off: nothing is recorded
  const e: StudyEvent = { t: clock(), session: s.id, kind, target: target.slice(0, 60), modality, task: s.currentTask ?? '' }
  let events = [...data.events, e]
  let dropped = data.dropped
  if (events.length > MAX_EVENTS) {
    dropped += events.length - MAX_EVENTS
    events = events.slice(-MAX_EVENTS)
  }
  commit({ ...data, events, dropped })
}

/** Records one coarse event, only while a session runs. `target` must be a control id or a route pattern, never user content. */
export function logStudyEvent(kind: string, target: string, modality: Modality | ''): void {
  pushEvent(kind, sanitizeTarget(target), modality)
}

/** Keeps a target short and free of anything that looks like a symbol, number or free text. */
export function sanitizeTarget(raw: string): string {
  // A real id or route pattern never has spaces; text with spaces is free text, so it is not kept at all.
  if (/\s/.test(raw.trim())) return 'other'
  return raw
    .replace(/[^A-Za-z0-9_:/.?=&-]+/g, '-')
    .replace(/\b[A-Z]{3,6}\b/g, '*') // upper-case words such as OGDC (a company symbol)
    .replace(/\d{2,}/g, '#') // runs of digits (amounts, ids)
    .slice(0, 60)
}

export function startTask(id: string): boolean {
  const s = activeSession()
  if (!s || s.currentTask || !taskIds.has(id) || data.results.some((r) => r.session === s.id && r.task === id)) return false
  patchActive({ currentTask: id, taskStartedAt: clock() })
  pushEvent('task_start', id, '')
  return true
}

/** `endedAt` is when the participant pressed "I'm done" or "Give up", so answering the rating questions is not timed. */
export function endTask(outcome: Outcome, rating: { seq: number | null; errors: number }, endedAt = clock()): boolean {
  const s = activeSession()
  if (!s || !s.currentTask || s.taskStartedAt === null) return false
  const seq = rating.seq !== null && Number.isInteger(rating.seq) && rating.seq >= 1 && rating.seq <= 7 ? rating.seq : null
  if (outcome === 'done' && seq === null) return false
  pushEvent('task_end', outcome, '')
  const result: TaskResult = {
    session: s.id,
    task: s.currentTask,
    outcome,
    durationMs: Math.max(0, endedAt - s.taskStartedAt),
    seq,
    errors: Math.max(0, Math.min(99, Math.round(rating.errors) || 0)),
    endedAt,
  }
  commit({
    ...data,
    results: [...data.results, result].slice(-MAX_RESULTS),
    sessions: data.sessions.map((x) => (x.id === s.id ? { ...x, currentTask: null, taskStartedAt: null } : x)),
  })
  return true
}

export function saveSus(responses: number[]): number | null {
  const s = activeSession()
  const score = susScore(responses)
  if (!s || score === null || responses.length !== SUS_ITEMS.length) return null
  const rec: SusRecord = { session: s.id, responses: [...responses], score, at: clock() }
  commit({ ...data, sus: [...data.sus.filter((r) => r.session !== s.id), rec].slice(-MAX_SUS) })
  pushEvent('sus_saved', '', '')
  return score
}

/** Deletes everything this tool has stored (consent included) and stops any running session. */
export function deleteAllStudyData(): void {
  commit(EMPTY_STUDY)
}

// ---------- CSV export ----------

/**
 * Stable columns (documented in docs/design-rationale.md and on the Study screen). One row per record:
 *  record_type : event | task | sus_item | sus_total
 *  participant, condition (quiet|noisy), order (listed|reversed) : who and how (from the session)
 *  task_id     : T1..T7 (events: the task that was running, if any)
 *  timestamp_utc : ISO 8601, UTC
 *  event       : event kind (page_view, click, shortcut, ask_submit, task_start, task_end, study_start, study_stop, sus_saved)
 *  target      : route pattern or control id (never user content)
 *  modality    : voice | keyboard | pointer (events only, when known)
 *  outcome     : done | gave_up (task rows)
 *  duration_ms : time on task (task rows)
 *  seq_1_7     : ease rating after the task, 1 very difficult to 7 very easy (task rows)
 *  errors      : mistakes counted for the task (task rows)
 *  sus_item    : 1..10 (sus_item rows)
 *  sus_response: 1..5 (sus_item rows)
 *  sus_score   : 0..100 SUS score (sus_total rows)
 */
export const CSV_COLUMNS = [
  'record_type', 'participant', 'condition', 'order', 'task_id', 'timestamp_utc', 'event', 'target', 'modality',
  'outcome', 'duration_ms', 'seq_1_7', 'errors', 'sus_item', 'sus_response', 'sus_score',
] as const

/**
 * One CSV cell. Quotes cells with commas, quotes or line breaks (doubling inner quotes). Text that starts with
 * = + - @ or a tab/return would be run as a formula by Excel or Sheets ("CSV injection"), so it gets a leading '.
 */
export function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : ''
  let s = v
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function buildCsv(d: StudyData = data): string {
  const meta = new Map(d.sessions.map((s) => [s.id, s]))
  const iso = (t: number) => new Date(t).toISOString()
  const rows: (string | number | null)[][] = []
  const who = (id: string) => {
    const s = meta.get(id)
    return [s?.participant ?? '', s?.condition ?? '', s?.order ?? '']
  }
  for (const e of d.events) rows.push(['event', ...who(e.session), e.task, iso(e.t), e.kind, e.target, e.modality, '', null, null, null, null, null, null])
  for (const r of d.results) rows.push(['task', ...who(r.session), r.task, iso(r.endedAt), 'task_result', '', '', r.outcome, r.durationMs, r.seq, r.errors, null, null, null])
  for (const r of d.sus) {
    r.responses.forEach((x, i) => rows.push(['sus_item', ...who(r.session), '', iso(r.at), 'sus_answer', '', '', '', null, null, null, i + 1, x, null]))
    rows.push(['sus_total', ...who(r.session), '', iso(r.at), 'sus_score', '', '', '', null, null, null, null, null, r.score])
  }
  return [CSV_COLUMNS.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n') + '\r\n'
}

// ---------- test hooks ----------

export function _setStudyEnvironment(env: { storage?: StudyStorage; clock?: () => number }): void {
  if (env.storage) storage = env.storage
  if (env.clock) clock = env.clock
  load()
  listeners.forEach((l) => l())
}
