// Pure logic: parses the data file and applies Orca's live agent status.
import type { Row, Status } from './protocol'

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
      client: text(d.client, d.cliente).trim() || 'No client',
      title,
      status: parseStatus(d.status ?? d.estado),
      progress: Math.round(Math.min(100, Math.max(0, n))),
      detail: text(d.detail, d.detalle),
      workspace: text(d.workspace).trim()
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
  byWorkspace: ReadonlyMap<string, readonly AgentState[]>
): Row[] {
  return developments.map((d) => {
    const ws = findWorkspace(d.workspace, workspaces)
    const states: AgentState[] = []
    if (ws?.status) states.push(ws.status.state)
    if (ws) states.push(...(byWorkspace.get(ws.id) ?? []))
    const live = liveStatus(states)
    return {
      client: d.client,
      title: d.title,
      status: live ?? d.status,
      live: live !== null,
      progress: d.progress,
      detail: d.detail,
      workspaceId: ws?.id ?? null
    }
  })
}
