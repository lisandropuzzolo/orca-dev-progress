// Pure logic: parses the data file and applies Orca's live agent status.
import type { Link, Priority, Row, Status } from './protocol'

export const STATUSES: readonly Status[] = ['working', 'needs-decision', 'waiting', 'done']

/** Spanish status names, still accepted as aliases. */
const STATUS_ALIASES: Record<string, Status> = {
  trabajando: 'working',
  'necesita-decision': 'needs-decision',
  espera: 'waiting',
  listo: 'done'
}

export type Development = {
  client: string
  title: string
  status: Status
  progress: number
  detail: string
  workspace: string
  item: number | null
  links: Link[]
  updated: string | null
  /** Priority written in the file, or null. */
  priority: Priority | null
}

export type Workspace = {
  id: string
  name: string
  path: string
  branch: string | null
  status?: { state: string }
}

/** Agent state Orca reports, per workspace or per terminal pane. */
export type AgentState = 'working' | 'blocked' | 'waiting' | 'done' | 'permission' | string

const text = (...values: unknown[]): string => {
  const v = values.find((x) => typeof x === 'string')
  return typeof v === 'string' ? v : ''
}

function parseStatus(value: unknown): Status {
  if (STATUSES.includes(value as Status)) return value as Status
  return (typeof value === 'string' && STATUS_ALIASES[value]) || 'waiting'
}

/** A related item number: a positive integer of up to 10 digits, else null. */
export function parseItem(value: unknown): number | null {
  const s = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  return ITEM_PATTERN.test(s) ? Number(s) : null
}

export const MAX_LINKS = 20
export const MAX_LINK_TITLE = 120

/** The URL if it is a valid http: or https: URL, else null. Anything else is never opened. */
export function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

/**
 * Parses `links` (or the Spanish alias `enlaces`): `{ title, url }` items, `titulo` as alias.
 * Drops items without a title or with a URL that is not http(s), keeps at most 20, and cuts
 * titles to 120 characters.
 */
export function parseLinks(value: unknown): Link[] {
  if (!Array.isArray(value)) return []
  const out: Link[] = []
  for (const entry of value) {
    if (out.length >= MAX_LINKS) break
    if (!entry || typeof entry !== 'object') continue
    const e = entry as Record<string, unknown>
    const raw = text(e.title, e.titulo).replace(/\s+/g, ' ').trim()
    const url = safeUrl(e.url)
    if (!raw || !url) continue
    const title = raw.length > MAX_LINK_TITLE ? `${raw.slice(0, MAX_LINK_TITLE - 1).trimEnd()}…` : raw
    out.push({ title, url })
  }
  return out
}

/** Highest first, as Jira orders them. */
export const PRIORITIES: readonly Priority[] = ['highest', 'high', 'medium', 'low', 'lowest']

/** The Spanish names the files use (canonical), and the English ones as aliases. */
export const PRIORITY_ES: Record<Priority, 'maxima' | 'alta' | 'media' | 'baja' | 'minima'> = {
  highest: 'maxima',
  high: 'alta',
  medium: 'media',
  low: 'baja',
  lowest: 'minima'
}

const PRIORITY_ALIASES: Record<string, Priority> = Object.fromEntries(
  PRIORITIES.flatMap((p) => [[p, p], [PRIORITY_ES[p], p]])
) as Record<string, Priority>

/**
 * maxima | alta | media | baja | minima, or highest | high | medium | low | lowest; case and
 * accents do not matter ("Máxima"). Anything else is null, which reads as medium.
 */
export function parsePriority(value: unknown): Priority | null {
  if (typeof value !== 'string') return null
  return PRIORITY_ALIASES[value.normalize('NFKD').replace(/\p{Mn}/gu, '').trim().toLowerCase()] ?? null
}

/** Lowercase, no accents, single spaces. Other tools must match it: see key-vectors.json. */
export function normalizeKeyPart(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .join(' ')
}

/** The row key of the owner overrides file: "cliente|titulo" normalized. */
export const rowKey = (client: string, title: string): string =>
  `${normalizeKeyPart(client)}|${normalizeKeyPart(title)}`

/**
 * The owner's overrides file: `{ "prioridades": { "<key>": "alta" } }`. Tolerant: anything that
 * is not a known priority is skipped.
 */
export function parseOverrides(json: unknown): Map<string, Priority> {
  const out = new Map<string, Priority>()
  const map = (json as { prioridades?: unknown } | null)?.prioridades
  if (!map || typeof map !== 'object' || Array.isArray(map)) return out
  for (const [key, value] of Object.entries(map as Record<string, unknown>)) {
    const p = parsePriority(value)
    if (p) out.set(key, p)
  }
  return out
}

/** The owner's titles are cut to this length, when written and when read. */
export const MAX_OWNER_TITLE = 100

/** Collapses spaces, trims and cuts an owner title to 100 characters; '' when nothing is left. */
export function cleanOwnerTitle(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_OWNER_TITLE).trim()
}

/** The owner's titles: `{ "titulos": { "<key>": "Title" } }` in the same file as the priorities. */
export function parseTitleOverrides(json: unknown): Map<string, string> {
  const out = new Map<string, string>()
  const map = (json as { titulos?: unknown } | null)?.titulos
  if (!map || typeof map !== 'object' || Array.isArray(map)) return out
  for (const [key, value] of Object.entries(map as Record<string, unknown>)) {
    const title = cleanOwnerTitle(value)
    if (title) out.set(key, title)
  }
  return out
}

/** An ISO date the runtime can parse, or null. */
export function parseDate(value: unknown): string | null {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null
}

export const ITEM_PATTERN = /^[1-9][0-9]{0,9}$/

/**
 * Validates the data file. Accepts the English schema and the older Spanish one
 * (`desarrollos`, `cliente`, `titulo`, `estado`, `progreso`, `detalle`). Drops rows without a
 * title and clamps out-of-range values.
 */
export function parseDevelopments(json: unknown): Development[] {
  const root = json as { developments?: unknown; desarrollos?: unknown } | null
  const list = root?.developments ?? root?.desarrollos
  if (!Array.isArray(list)) throw new Error('missing the "developments" list')
  const out: Development[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const d = item as Record<string, unknown>
    const title = text(d.title, d.titulo).trim()
    if (!title) continue
    const raw = d.progress ?? d.progreso
    const n = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0
    out.push({
      // An empty client groups apart; the panel shows it as "No client".
      client: text(d.client, d.cliente).trim(),
      title,
      status: parseStatus(d.status ?? d.estado),
      progress: Math.round(Math.min(100, Math.max(0, n))),
      detail: text(d.detail, d.detalle),
      workspace: text(d.workspace).trim(),
      item: parseItem(d.item),
      links: parseLinks(d.links ?? d.enlaces),
      updated: parseDate(d.updated ?? d.actualizado),
      priority: parsePriority(d.priority ?? d.prioridad)
    })
  }
  return out
}

/** Finds the workspace by id, name, branch, path or folder name. */
export function findWorkspace(ref: string, workspaces: readonly Workspace[]): Workspace | null {
  if (!ref) return null
  const folder = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop()
  return (
    workspaces.find((w) => w.id === ref) ??
    workspaces.find((w) => w.name === ref || w.branch === ref || w.path === ref) ??
    workspaces.find((w) => folder(w.path) === ref) ??
    null
  )
}

/** Maps agent states to a panel status, or null when none takes over. */
export function liveStatus(states: readonly AgentState[]): Status | null {
  if (states.some((s) => s === 'blocked' || s === 'waiting' || s === 'permission')) {
    return 'needs-decision'
  }
  if (states.includes('working')) return 'working'
  return null
}

/**
 * Builds the panel rows. `byWorkspace` holds the agent states that arrived through
 * `agent.status.changed`, by workspace id; they add to the `workspace.list` status.
 */
export function buildRows(
  developments: readonly Development[],
  workspaces: readonly Workspace[],
  byWorkspace: ReadonlyMap<string, readonly AgentState[]>,
  overrides: ReadonlyMap<string, Priority> = new Map(),
  titles: ReadonlyMap<string, string> = new Map()
): Row[] {
  return developments.map((d) => {
    const key = rowKey(d.client, d.title)
    const override = overrides.get(key) ?? null
    const ownerTitle = titles.get(key)
    const renamed = ownerTitle !== undefined && ownerTitle !== d.title
    const ws = findWorkspace(d.workspace, workspaces)
    const states: AgentState[] = []
    if (ws?.status) states.push(ws.status.state)
    if (ws) states.push(...(byWorkspace.get(ws.id) ?? []))
    const live = liveStatus(states)
    return {
      client: d.client,
      title: renamed ? ownerTitle : d.title,
      status: live ?? d.status,
      live: live !== null,
      progress: d.progress,
      detail: d.detail,
      workspaceId: ws?.id ?? null,
      item: d.item,
      links: d.links,
      updated: d.updated,
      key,
      priority: override ?? d.priority ?? 'medium',
      priorityOverride: override,
      filePriority: d.priority,
      originalTitle: renamed ? d.title : null
    }
  })
}
