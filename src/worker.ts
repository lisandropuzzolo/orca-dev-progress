// Panel worker. Reads the data file, adds Orca's live agent status and hands it to the panel.
// It runs in Node with the user's access, so it reads the file directly with node:fs.
import { watch, type FSWatcher } from 'node:fs'
import { readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import {
  buildRows,
  parseDevelopments,
  parseOverrides,
  parseTitleOverrides,
  cleanOwnerTitle,
  rowKey,
  PRIORITIES,
  PRIORITY_ES,
  type Development,
  type Workspace
} from './data'
import { blockersByDevelopment, parseCommitments, parseCorrections, type CommitmentsBoard } from './commitments'
import { textsFor } from './i18n'
import { buildForest, leafRows } from './tree'
import type { Board, Priority } from './protocol'

/** Canonical data file name, and the older Spanish one read as a fallback. */
const FILE_NAMES = ['progress.json', 'progreso.json'] as const

/** The owner's priorities, set from the panel. progress.py reads it and never writes it but to prune. */
export const OVERRIDES_FILE = 'progreso.prioridad.json'

type Overrides = { raw: Record<string, unknown>; map: Map<string, Priority>; titles: Map<string, string> }

/** Reads the owner's file (priorities and titles); a missing or broken file means none. */
async function readOverrides(): Promise<Overrides> {
  try {
    const raw = JSON.parse(await readFile(join(dataDir(), OVERRIDES_FILE), 'utf8')) as unknown
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return { raw: raw as Record<string, unknown>, map: parseOverrides(raw), titles: parseTitleOverrides(raw) }
    }
  } catch {
    // Missing or broken: ignore it.
  }
  return { raw: {}, map: new Map(), titles: new Map() }
}

/** A copy of one of the file's maps ("prioridades", "titulos"), or {} when it is not an object. */
function section(raw: Record<string, unknown>, name: string): Record<string, unknown> {
  const value = raw[name]
  return value && typeof value === 'object' && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {}
}

function checkKey(key: unknown): asserts key is string {
  if (typeof key !== 'string' || !key.includes('|') || key.length > 300) {
    throw Object.assign(new Error('invalid key'), { code: 'invalid_params' })
  }
}

/** Writes a JSON file atomically: a temporary file in the same folder, then rename. */
async function writeJsonAtomic(file: string, raw: Record<string, unknown>): Promise<void> {
  const tmp = join(dirname(file), `.${basename(file)}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`)
  await writeFile(tmp, `${JSON.stringify(raw, null, 2)}\n`, 'utf8')
  try {
    await rename(tmp, file)
  } catch (e) {
    await unlink(tmp).catch(() => undefined)
    throw e
  }
}

const writeOverrides = (raw: Record<string, unknown>): Promise<void> => writeJsonAtomic(join(dataDir(), OVERRIDES_FILE), raw)

// ---- commitments (~/.orca/compromisos.json, kept by another agent; read only here) ----------

/** The commitments file; COMPROMISOS_FILE overrides it, as for compromisos.py. */
export const commitmentsPath = (): string => process.env.COMPROMISOS_FILE || join(dataDir(), 'compromisos.json')
/** The owner's corrected request counts, next to it: compromisos.correcciones.json. */
export const correctionsPath = (): string => commitmentsPath().replace(/\.json$/, '') + '.correcciones.json'

async function readJsonObject(file: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = JSON.parse(await readFile(file, 'utf8')) as unknown
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
  } catch {
    return null
  }
}

async function readCommitments(): Promise<Pick<CommitmentsBoard, 'file' | 'error' | 'items' | 'totals' | 'corrections'>> {
  const file = commitmentsPath()
  const corrections = parseCorrections(await readJsonObject(correctionsPath()))
  try {
    const { size } = await stat(file)
    if (size > MAX_FILE_BYTES) return { file, error: { kind: 'too-large', size, max: MAX_FILE_BYTES }, items: [], totals: {}, corrections }
    return { file, error: null, ...parseCommitments(JSON.parse(await readFile(file, 'utf8'))), corrections }
  } catch (e) {
    const err = e as NodeJS.ErrnoException
    if (err.code === 'ENOENT') return { file, error: { kind: 'missing' }, items: [], totals: {}, corrections }
    return { file, error: { kind: 'unreadable', message: err.message }, items: [], totals: {}, corrections }
  }
}

/** The status bar item that counts rows that need the user. */
export const STATUS_BAR_ID = 'needs-you'
/** Backup refresh in case a file change is missed: the status bar stays right without the panel. */
const FALLBACK_MS = 30_000
/** Titles listed in the status bar tooltip. */
const TOOLTIP_TITLES = 5

/** Larger files are not read: the panel shows an error instead. */
export const MAX_FILE_BYTES = 512 * 1024
/** The panel shows at most this many rows. */
export const MAX_ROWS = 200

/** Folder of the data file. Computed on use so tests can change HOME. */
export const dataDir = (): string => join(homedir(), '.orca')

let watcher: FSWatcher | null = null
let pending: ReturnType<typeof setTimeout> | null = null
let fallback: ReturnType<typeof setInterval> | null = null

/** Reads `progress.json`; when it does not exist, reads `progreso.json`. */
async function readDataFile(): Promise<{ developments: Development[]; file: string; error: Board['error'] }> {
  const canonical = join(dataDir(), FILE_NAMES[0])
  for (const name of FILE_NAMES) {
    const file = join(dataDir(), name)
    try {
      const { size } = await stat(file)
      if (size > MAX_FILE_BYTES) {
        return { developments: [], file, error: { kind: 'too-large', size, max: MAX_FILE_BYTES } }
      }
      return { developments: parseDevelopments(JSON.parse(await readFile(file, 'utf8'))), file, error: null }
    } catch (e) {
      const err = e as NodeJS.ErrnoException
      if (err.code === 'ENOENT') continue
      return { developments: [], file, error: { kind: 'unreadable', message: err.message } }
    }
  }
  return { developments: [], file: canonical, error: { kind: 'missing' } }
}

export default function activate(orca: OrcaWorkerApi): void {
  /** Last state of each terminal pane with an agent: paneKey -> workspace and state. */
  const panes = new Map<string, { ws: string; state: string }>()

  async function buildBoard(): Promise<Board> {
    const { developments, file, error } = await readDataFile()
    let workspaces: Workspace[] = []
    try {
      workspaces = (await orca.host.call('workspace.list', { includeStatus: true })).workspaces
    } catch (e) {
      orca.log(`workspace.list failed: ${(e as Error).message}`)
    }
    const byWorkspace = new Map<string, string[]>()
    for (const { ws, state } of panes.values()) {
      byWorkspace.set(ws, [...(byWorkspace.get(ws) ?? []), state])
    }
    const shown = developments.slice(0, MAX_ROWS)
    const { map: overrides, titles } = await readOverrides()
    const blockers = blockersByDevelopment((await readCommitments()).items, Date.now())
    return {
      rows: buildRows(shown, workspaces, byWorkspace, overrides, titles).map((r) => ({ ...r, blockedBy: blockers.get(r.key) ?? null })),
      file,
      error,
      omitted: developments.length - shown.length
    }
  }

  /** Orca's UI language: the panel stores it; until then, the process locale. */
  async function uiLocale(): Promise<string> {
    const stored = await orca.storage.get('locale').catch(() => null)
    return typeof stored === 'string' ? stored : process.env.LC_ALL || process.env.LANG || 'en'
  }

  let lastStatusBar = ''

  /** "N need you" with a bell while some row needs the user; hidden otherwise. */
  async function updateStatusBar(board: Board): Promise<void> {
    // Only tasks count: a parent's "needs you" comes from its stages, already counted.
    const needs = leafRows(buildForest(board.rows)).filter((r) => r.status === 'needs-decision')
    const t = textsFor(await uiLocale())
    const titles = needs.slice(0, TOOLTIP_TITLES).map((r) => `• ${r.title}`)
    if (needs.length > TOOLTIP_TITLES) titles.push(t.andMore(needs.length - TOOLTIP_TITLES))
    const params =
      needs.length === 0
        ? { id: STATUS_BAR_ID, visible: false }
        : {
            id: STATUS_BAR_ID,
            text: t.needYou(needs.length),
            icon: 'bell' as const,
            tone: 'warning' as const,
            tooltip: titles.join('\n'),
            visible: true
          }
    const signature = JSON.stringify(params)
    if (signature === lastStatusBar) return
    lastStatusBar = signature
    await orca.host.call('statusBar.update', params).catch((e: Error) => {
      lastStatusBar = ''
      orca.log(`statusBar.update failed: ${e.message}`)
    })
  }

  /** Tells open panels and the status bar. Coalesces bursts of changes into one refresh. */
  function publish(): void {
    if (pending) clearTimeout(pending)
    pending = setTimeout(() => {
      pending = null
      void buildBoard().then((b) => {
        orca.panels.post('progress.changed', b)
        return updateStatusBar(b)
      })
      void buildCommitments().then((c) => orca.panels.post('commitments.changed', c))
    }, 300)
  }

  orca.panels.handle('progress.list', () => buildBoard())

  async function buildCommitments(): Promise<CommitmentsBoard> {
    const base = await readCommitments()
    const { developments } = await readDataFile()
    const { titles } = await readOverrides()
    const developmentTitles: Record<string, string> = {}
    for (const d of developments) {
      const key = rowKey(d.client, d.title)
      developmentTitles[key] = titles.get(key) ?? d.title
    }
    return { ...base, developmentTitles }
  }

  orca.panels.handle('commitments.list', () => buildCommitments())

  // The owner's correction of how many times something was asked; the agent's file never changes.
  orca.panels.handle('commitments.setRequests', async ({ id, count }) => {
    if (typeof id !== 'string' || !id || id.length > 60) throw Object.assign(new Error('invalid id'), { code: 'invalid_params' })
    if (count !== null && (!Number.isInteger(count) || count < 1 || count > 999)) {
      throw Object.assign(new Error('invalid count'), { code: 'invalid_params' })
    }
    const raw = (await readJsonObject(correctionsPath())) ?? {}
    const map = section(raw, 'pedidos')
    if (count === null) delete map[id]
    else map[id] = count
    await writeJsonAtomic(correctionsPath(), { ...raw, pedidos: map })
    publish()
    return { ok: true }
  })

  // Panels cannot open other panels. A link from one panel to the other stores what to show; the
  // other panel applies it when it is open (it listens to storage) or the next time it opens.
  orca.panels.handle('commitments.focus', async ({ person }) => {
    if (typeof person !== 'string' || person.length > 120) throw Object.assign(new Error('invalid person'), { code: 'invalid_params' })
    await orca.storage.set('commitments.focus', { person, at: Date.now() })
    return { opened: false }
  })

  orca.panels.handle('progress.focus', async ({ key }) => {
    checkKey(key)
    await orca.storage.set('progress.focus', { key, at: Date.now() })
    return { opened: false }
  })

  orca.panels.handle('progress.open', async ({ workspaceId }) => {
    await orca.host.call('workspace.open', { workspaceId })
    return { opened: true }
  })

  orca.panels.handle('progress.setPriority', async ({ key, priority }) => {
    checkKey(key)
    if (priority !== null && !PRIORITIES.includes(priority)) {
      throw Object.assign(new Error('invalid priority'), { code: 'invalid_params' })
    }
    const { raw } = await readOverrides()
    const map = section(raw, 'prioridades')
    if (priority === null) delete map[key]
    else map[key] = PRIORITY_ES[priority]
    await writeOverrides({ ...raw, prioridades: map })
    publish()
    return { ok: true }
  })

  // The owner's title never touches the data file: the row keeps the file's key.
  orca.panels.handle('progress.setTitle', async ({ key, title }) => {
    checkKey(key)
    if (title !== null && typeof title !== 'string') {
      throw Object.assign(new Error('invalid title'), { code: 'invalid_params' })
    }
    const wanted = cleanOwnerTitle(title)
    const original = (await readDataFile()).developments.find((d) => rowKey(d.client, d.title) === key)?.title
    const { raw } = await readOverrides()
    const titles = section(raw, 'titulos')
    if (!wanted || wanted === original) delete titles[key]
    else titles[key] = wanted
    await writeOverrides({ ...raw, titulos: titles })
    publish()
    return { ok: true }
  })

  orca.events.on('agent.status.changed', (p) => {
    const ws = p.workspaceListId
    if (!ws || p.state === 'done') panes.delete(p.paneKey)
    else panes.set(p.paneKey, { ws, state: p.state })
    publish()
  })
  orca.events.on('workspace.created', publish)
  orca.events.on('workspace.removed', publish)

  // Watch the folder, not the file: the writer may replace the file instead of editing it.
  try {
    watcher = watch(dataDir(), (_event, name) => {
      const watched = [OVERRIDES_FILE, basename(commitmentsPath()), basename(correctionsPath()), ...FILE_NAMES]
      if (!name || watched.includes(name)) publish()
    })
  } catch (e) {
    orca.log(`Cannot watch ${dataDir()}: ${(e as Error).message}`)
  }
  fallback = setInterval(publish, FALLBACK_MS)
  publish()
}

export function deactivate(): void {
  watcher?.close()
  watcher = null
  if (pending) clearTimeout(pending)
  pending = null
  if (fallback) clearInterval(fallback)
  fallback = null
}
