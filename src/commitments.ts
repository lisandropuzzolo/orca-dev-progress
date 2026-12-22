// Commitments other people made: parsing ~/.orca/compromisos.json and the numbers the panel
// shows. Pure functions; the rules match ~/.orca/bin/compromisos.md and compromisos.py.
import { normalizeKeyPart, parseLinks, safeUrl } from './data'
import type { Late, Link } from './protocol'

export type Commitment = {
  id: string
  person: string
  task: string
  /** Row key of the development it holds up ("cliente|titulo"), compared as a whole, or null. */
  development: string | null
  requestedAt: string
  deadlineDays: number | null
  /** `venceEl` as written: an ISO date-time with zone, or YYYY-MM-DD (the end of that local day); null without a deadline. */
  dueOn: string | null
  status: 'open' | 'done'
  doneAt: string | null
  /** How many times it was asked for, from the file (stored asks + `pedidosExtra`). */
  requests: number
  blocks: boolean
  /** What it is for (`paraQue`), or null. */
  purpose: string | null
  /** What happens if it is not done (`consecuencia`), or null. */
  consequence: string | null
  /** Related links (`enlaces`): http(s) only, at most 10. */
  links: Link[]
  /** Each time it was asked for, oldest first. */
  asks: Ask[]
  /** What the person answered over time (`notas`), in file order. */
  notes: Note[]
  /** Their replies (`respuestas`), in file order. */
  responses: Reply[]
}

/** One time it was asked for. The old format (a bare date) has no channel. */
export type Ask = { at: string; channel: string | null; url: string | null }

/** A dated note in Markdown, at most 500 characters. */
export type Note = { date: string; text: string }
export const MAX_NOTES = 30

/** `notas`: `{fecha, texto}` items; entries without text are dropped; at most 30. */
export function parseNotes(value: unknown): Note[] {
  if (!Array.isArray(value)) return []
  const out: Note[] = []
  for (const n of value) {
    if (!n || typeof n !== 'object') continue
    const o = n as Record<string, unknown>
    const text = typeof o.texto === 'string' ? o.texto.trim().slice(0, 500) : ''
    if (text) out.push({ date: typeof o.fecha === 'string' ? o.fecha : '', text })
  }
  return out.slice(0, MAX_NOTES)
}

/** A reply from the person: partial, or one that covers the whole commitment. */
export type Reply = { date: string; channel: string | null; text: string; url: string | null; coverage: 'partial' | 'total' }
export const MAX_RESPONSES = 30

/** `respuestas`: `{fecha, medio, texto, enlace?, cobertura}`; entries without text are dropped; at most 30. */
export function parseResponses(value: unknown): Reply[] {
  if (!Array.isArray(value)) return []
  const out: Reply[] = []
  for (const r of value) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const text = typeof o.texto === 'string' ? o.texto.trim().slice(0, 500) : ''
    if (!text) continue
    out.push({
      date: str(o.fecha),
      channel: short(o.medio, 20)?.toLowerCase() ?? null,
      text,
      url: safeUrl(o.enlace),
      coverage: o.cobertura === 'total' ? 'total' : 'partial'
    })
  }
  return out.slice(0, MAX_RESPONSES)
}

export const MAX_COMMITMENT_LINKS = 10
export const ASK_CHANNELS = ['slack', 'email', 'jira', 'reunion', 'otro'] as const

const short = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
  return s ? s.slice(0, max) : null
}

/** `pedidos`: objects `{fecha, medio, enlace?}`, or bare dates from the old format. */
export function parseAsks(value: unknown): Ask[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((p): Ask[] => {
    if (typeof p === 'string') return [{ at: p, channel: null, url: null }]
    if (!p || typeof p !== 'object') return []
    const o = p as Record<string, unknown>
    return [{ at: str(o.fecha), channel: short(o.medio, 20)?.toLowerCase() ?? null, url: safeUrl(o.enlace) }]
  })
}

/** Closed commitments already pruned from the file, summed per person. */
export type PersonTotals = {
  person: string
  tasks: number
  withDeadline: number
  onTime: number
  delayDays: number
  requests: number
}

export type CommitmentsBoard = {
  file: string
  error: { kind: 'missing' } | { kind: 'unreadable'; message: string } | { kind: 'too-large'; size: number; max: number } | null
  items: Commitment[]
  /** By normalized person name. */
  totals: Record<string, PersonTotals>
  /** The owner's corrected request counts, by commitment id. */
  corrections: Record<string, number>
  /** Development titles by row key, to show which one a commitment holds up. */
  developmentTitles: Record<string, string>
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null)
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Reads the commitments file tolerantly: drops entries without id, person or task. */
export function parseCommitments(json: unknown): { items: Commitment[]; totals: Record<string, PersonTotals> } {
  const root = json as { compromisos?: unknown; totales?: unknown } | null
  if (!root || !Array.isArray(root.compromisos)) throw new Error('missing the "compromisos" list')
  const items: Commitment[] = []
  for (const raw of root.compromisos) {
    if (!raw || typeof raw !== 'object') continue
    const c = raw as Record<string, unknown>
    const id = str(c.id).trim()
    const person = str(c.persona).trim()
    const task = str(c.tarea).trim()
    if (!id || !person || !task) continue
    const due = str(c.venceEl)
    const dueOk = DATE.test(due) || (/^\d{4}-\d{2}-\d{2}T/.test(due) && !Number.isNaN(Date.parse(due)))
    items.push({
      id,
      person,
      task,
      development: str(c.desarrollo).trim() || null,
      requestedAt: str(c.pedidoEl),
      deadlineDays: int(c.plazoDias),
      dueOn: dueOk ? due : null,
      status: c.estado === 'hecho' ? 'done' : 'open',
      doneAt: str(c.hechoEl) || null,
      requests: Math.max(1, (Array.isArray(c.pedidos) ? c.pedidos.length : 0) + (int(c.pedidosExtra) ?? 0)),
      blocks: c.frena === true,
      purpose: short(c.paraQue, 200),
      consequence: short(c.consecuencia, 200),
      links: parseLinks(c.enlaces).slice(0, MAX_COMMITMENT_LINKS),
      asks: parseAsks(c.pedidos),
      notes: parseNotes(c.notas),
      responses: parseResponses(c.respuestas)
    })
  }
  const totals: Record<string, PersonTotals> = {}
  const rawTotals = root.totales
  if (rawTotals && typeof rawTotals === 'object' && !Array.isArray(rawTotals)) {
    for (const [key, value] of Object.entries(rawTotals as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue
      const t = value as Record<string, unknown>
      totals[key] = {
        person: str(t.persona) || key,
        tasks: int(t.tareas) ?? 0,
        withDeadline: int(t.conPlazo) ?? 0,
        onTime: int(t.enPlazo) ?? 0,
        delayDays: typeof t.atrasoDias === 'number' && t.atrasoDias >= 0 ? t.atrasoDias : 0,
        requests: int(t.pedidos) ?? 0
      }
    }
  }
  return { items, totals }
}

/** `{ "pedidos": { "<id>": N } }`; anything else is skipped. */
export function parseCorrections(json: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  const map = (json as { pedidos?: unknown } | null)?.pedidos
  if (!map || typeof map !== 'object' || Array.isArray(map)) return out
  for (const [id, n] of Object.entries(map as Record<string, unknown>)) {
    if (typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 999) out[id] = n
  }
  return out
}

/** Local calendar date of a moment, YYYY-MM-DD. */
export function localDate(at: Date | string): string | null {
  const d = typeof at === 'string' ? new Date(at) : at
  if (Number.isNaN(d.getTime())) return null
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const dayNumber = (date: string): number => {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86400000
}

const MINUTE = 60000
const HOUR = 3600000
const DAY = 86400000

/** When it is due, in ms. A bare date is the end of that local day (23:59:59). null without a deadline. */
export function dueAt(c: Commitment): number | null {
  if (!c.dueOn) return null
  if (DATE.test(c.dueOn)) {
    const [y, m, d] = c.dueOn.split('-').map(Number)
    return new Date(y, m - 1, d, 23, 59, 59).getTime()
  }
  const at = Date.parse(c.dueOn)
  return Number.isNaN(at) ? null : at
}

/** True when the deadline is the end of a day (a bare date, or 23:59): texts then leave the time out. */
export function dueAtEndOfDay(c: Commitment): boolean {
  const at = dueAt(c)
  if (!c.dueOn || at === null) return false
  const d = new Date(at)
  return DATE.test(c.dueOn) || (d.getHours() === 23 && d.getMinutes() === 59)
}

/** Open: now. Done: when it was done (now if that is unknown). */
const endOf = (c: Commitment, now: number): number => {
  const done = c.status === 'done' && c.doneAt ? Date.parse(c.doneAt) : NaN
  return Number.isNaN(done) ? now : done
}

/** Ms late: now (or when it was done) minus the deadline; > 0 is late. null without a deadline. */
export function lateMs(c: Commitment, now: number): number | null {
  const due = dueAt(c)
  return due === null ? null : endOf(c, now) - due
}

/** How late, for texts: minutes under an hour, hours under a day, then calendar days. null when on time. */
export function lateness(c: Commitment, now: number): Late | null {
  const ms = lateMs(c, now)
  if (ms === null || ms <= 0) return null
  if (ms < HOUR) return { unit: 'min', n: Math.max(1, Math.floor(ms / MINUTE)) }
  if (ms < DAY) return { unit: 'h', n: Math.floor(ms / HOUR) }
  const days = dayNumber(localDate(new Date(endOf(c, now))) as string) - dayNumber(localDate(new Date(dueAt(c) as number)) as string)
  return { unit: 'd', n: Math.max(1, days) }
}

/**
 * Days late for the averages: calendar days from a day late on (as before, so old rows keep their
 * numbers), a fraction of a day under that, negative when on time. null without a deadline.
 */
export function delay(c: Commitment, now: number): number | null {
  const ms = lateMs(c, now)
  if (ms === null) return null
  const late = lateness(c, now)
  return late?.unit === 'd' ? late.n : ms / DAY
}

/** Local day of a stored date: a bare YYYY-MM-DD as is, a moment in local time. */
export const dayOf = (value: string): string | null => (DATE.test(value) ? value : value ? localDate(value) : null)

/** Local day of the newest reply, or null without replies. */
export function lastResponseDay(c: Commitment): string | null {
  const days = c.responses.map((r) => dayOf(r.date)).filter((d): d is string => d !== null)
  return days.length ? days.reduce((a, b) => (b > a ? b : a)) : null
}

/** Days since the last reply; without one, since the last time it was asked for. null when no date is readable. */
export function daysWithoutResponse(c: Commitment, now: number): number | null {
  const today = localDate(new Date(now)) as string
  const asks = [c.requestedAt, ...c.asks.map((a) => a.at)].map(dayOf).filter((d): d is string => d !== null)
  const from = lastResponseDay(c) ?? (asks.length ? asks.reduce((a, b) => (b > a ? b : a)) : null)
  return from === null ? null : dayNumber(today) - dayNumber(from)
}

export const isOverdue = (c: Commitment, now: number): boolean => c.status === 'open' && (lateMs(c, now) ?? 0) > 0

export function effectiveRequests(c: Commitment, corrections: Record<string, number>): { count: number; corrected: boolean } {
  const fixed = corrections[c.id]
  return fixed ? { count: fixed, corrected: true } : { count: c.requests, corrected: false }
}

export const personKey = (person: string): string => normalizeKeyPart(person)

/** What blocks first, then the most delayed (date and time), then the oldest request. */
export function sortCommitments(items: readonly Commitment[], now: number): Commitment[] {
  const d = (c: Commitment) => lateMs(c, now) ?? Number.NEGATIVE_INFINITY
  return [...items].sort(
    (a, b) => Number(b.blocks) - Number(a.blocks) || d(b) - d(a) || a.requestedAt.localeCompare(b.requestedAt)
  )
}

export type PersonStats = {
  /** Closed on time over closed with a deadline, 0-100, or null when there are none. */
  onTimePct: number | null
  /** Average positive delay of closed commitments with a deadline, in days, or null. */
  avgDelay: number | null
  /** Effective requests per commitment, open and closed, or null. */
  avgRequests: number | null
  /** Average days from the request to the first reply, over commitments in the file with replies, or null. */
  avgResponseDays: number | null
}

/** Header numbers for one person: the commitments in the file plus their pruned totals. */
export function personStats(
  items: readonly Commitment[],
  totals: PersonTotals | undefined,
  corrections: Record<string, number>,
  now: number
): PersonStats {
  let withDeadline = totals?.withDeadline ?? 0
  let onTime = totals?.onTime ?? 0
  let delayDays = totals?.delayDays ?? 0
  let requests = totals?.requests ?? 0
  let tasks = totals?.tasks ?? 0
  let replied = 0
  let responseDays = 0
  for (const c of items) {
    tasks++
    const asked = dayOf(c.requestedAt)
    const first = c.responses.map((r) => dayOf(r.date)).filter((d): d is string => d !== null).sort()[0]
    if (asked && first) {
      replied++
      responseDays += Math.max(0, dayNumber(first) - dayNumber(asked))
    }
    requests += effectiveRequests(c, corrections).count
    if (c.status !== 'done') continue
    const d = delay(c, now)
    if (d === null) continue
    withDeadline++
    if (d <= 0) onTime++
    delayDays += Math.max(0, d)
  }
  return {
    onTimePct: withDeadline ? Math.round((onTime / withDeadline) * 100) : null,
    avgDelay: withDeadline ? delayDays / withDeadline : null,
    avgRequests: tasks ? requests / tasks : null,
    avgResponseDays: replied ? responseDays / replied : null
  }
}

/** What holds up each development: open commitments by row key, the most delayed first. */
export type Blocker = { person: string; delay: number | null; late: Late | null; count: number }

export function blockersByDevelopment(items: readonly Commitment[], now: number): Map<string, Blocker> {
  const out = new Map<string, Blocker>()
  for (const c of sortCommitments(items.filter((c) => c.status === 'open' && c.development), now)) {
    const key = c.development as string
    const seen = out.get(key)
    if (seen) seen.count++
    else out.set(key, { person: c.person, delay: lateMs(c, now), late: lateness(c, now), count: 1 })
  }
  return out
}
