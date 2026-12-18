// Panel worker. Reads the data file, adds Orca's live agent status and hands it to the panel.
// It runs in Node with the user's access, so it reads the file directly with node:fs.
import { watch, type FSWatcher } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { buildRows, parseDevelopments, type Development, type Workspace } from './data'
import type { Board } from './protocol'

/** Canonical data file name, and the older Spanish one read as a fallback. */
const FILE_NAMES = ['progress.json', 'progreso.json'] as const

/** Folder of the data file. Computed on use so tests can change HOME. */
export const dataDir = (): string => join(homedir(), '.orca')

let watcher: FSWatcher | null = null
let pending: ReturnType<typeof setTimeout> | null = null

/** Reads `progress.json`; when it does not exist, reads `progreso.json`. */
async function readDataFile(): Promise<{ developments: Development[]; file: string; error: string | null }> {
  const canonical = join(dataDir(), FILE_NAMES[0])
  for (const name of FILE_NAMES) {
    const file = join(dataDir(), name)
    try {
      return { developments: parseDevelopments(JSON.parse(await readFile(file, 'utf8'))), file, error: null }
    } catch (e) {
      const err = e as NodeJS.ErrnoException
      if (err.code === 'ENOENT') continue
      return { developments: [], file, error: `Could not read ${file}: ${err.message}` }
    }
  }
  return { developments: [], file: canonical, error: `${canonical} does not exist` }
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
    return { rows: buildRows(developments, workspaces, byWorkspace), file, error }
  }

  /** Tells open panels. Coalesces bursts of changes into one post. */
  function publish(): void {
    if (pending) clearTimeout(pending)
    pending = setTimeout(() => {
      pending = null
      void buildBoard().then((b) => orca.panels.post('progress.changed', b))
    }, 300)
  }

  orca.panels.handle('progress.list', () => buildBoard())

  orca.panels.handle('progress.open', async ({ workspaceId }) => {
    await orca.host.call('workspace.open', { workspaceId })
    return { opened: true }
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
      if (!name || (FILE_NAMES as readonly string[]).includes(name)) publish()
    })
  } catch (e) {
    orca.log(`Cannot watch ${dataDir()}: ${(e as Error).message}`)
  }
}

export function deactivate(): void {
  watcher?.close()
  watcher = null
  if (pending) clearTimeout(pending)
  pending = null
}
