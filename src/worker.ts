// Panel worker. Reads the data file, adds Orca's live agent status and hands it to the panel.
// It runs in Node with the user's access, so it reads the file directly with node:fs.
import { watch, type FSWatcher } from 'node:fs'
import { readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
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
import { textsFor } from './i18n'
import type { Board, Priority } from './protocol'

/** Canonical data file name, and the older Spanish one read as a fallback. */
const FILE_NAMES = ['progress.json', 'progreso.json'] as const

/** The owner overrides file: priorities and titles the owner sets in the panel. */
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

/** Writes the overrides file atomically: a temporary file in the same folder, then rename. */
async function writeOverrides(raw: Record<string, unknown>): Promise<void> {
  const file = join(dataDir(), OVERRIDES_FILE)
  const tmp = join(dataDir(), `.${OVERRIDES_FILE}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`)
  await writeFile(tmp, `${JSON.stringify(raw, null, 2)}\n`, 'utf8')
  try {
    await rename(tmp, file)
  } catch (e) {
    await unlink(tmp).catch(() => undefined)
    throw e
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
    return {
      rows: buildRows(shown, workspaces, byWorkspace, overrides, titles),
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
    const needs = board.rows.filter((r) => r.status === 'needs-decision')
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
    }, 300)
  }

  orca.panels.handle('progress.list', () => buildBoard())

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
      if (!name || name === OVERRIDES_FILE || (FILE_NAMES as readonly string[]).includes(name)) publish()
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
