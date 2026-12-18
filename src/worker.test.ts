// Runs activate(orca) from src/worker.ts on a mock host and a temporary HOME.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const ORIGINAL_HOME = process.env.HOME
let home = ''

/** Creates a temporary HOME with ~/.orca/<name>: a file outside the plugin folder. */
function withFile(name: string, content: unknown): void {
  home = mkdtempSync(join(tmpdir(), 'dev-progress-'))
  mkdirSync(join(home, '.orca'))
  writeFileSync(join(home, '.orca', name), JSON.stringify(content))
  process.env.HOME = home
}

afterEach(() => {
  process.env.HOME = ORIGINAL_HOME
  if (home) rmSync(home, { recursive: true, force: true })
  home = ''
})

const WORKSPACES = {
  workspaces: [
    {
      id: 'ws-acme',
      kind: 'worktree',
      name: 'acme-checkout',
      path: '/w/acme-checkout',
      branch: 'feat/checkout',
      hostId: 'local',
      status: { state: 'inactive', unread: false, terminalCount: 1, lastActivityAt: null }
    },
    {
      id: 'ws-globex',
      kind: 'worktree',
      name: 'globex-api',
      path: '/w/globex-api',
      branch: 'main',
      hostId: 'local',
      status: { state: 'working', unread: false, terminalCount: 1, lastActivityAt: 1 }
    }
  ],
  truncated: false
}

const FILE = {
  developments: [
    { client: 'Acme Store', title: 'Checkout redesign', status: 'waiting', progress: 40, detail: 'Needs QA', workspace: 'acme-checkout' },
    { client: 'Globex', title: 'API', status: 'done', progress: 100, detail: '', workspace: 'globex-api' }
  ]
}

test('reads the file outside its folder and a live agent overrides the file', async () => {
  withFile('progress.json', FILE)
  const host = mockHost({ results: { 'workspace.list': WORKSPACES, 'workspace.open': { opened: true } } })
  const worker = await mountWorker(main, { host })
  const b = await worker.request('progress.list')
  assert.equal(b.error, null)
  assert.equal(b.file, join(home, '.orca', 'progress.json'))
  assert.deepEqual(
    b.rows.map((r) => [r.title, r.status, r.live, r.workspaceId]),
    [
      ['Checkout redesign', 'waiting', false, 'ws-acme'],
      ['API', 'working', true, 'ws-globex']
    ]
  )

  await worker.emit('agent.status.changed', {
    workspaceId: 'x',
    workspaceListId: 'ws-acme',
    paneKey: 'p1',
    state: 'blocked',
    receivedAt: 1
  })
  const b2 = await worker.request('progress.list')
  assert.equal(b2.rows[0].status, 'needs-decision')

  assert.deepEqual(await worker.request('progress.open', { workspaceId: 'ws-acme' }), { opened: true })
  assert.deepEqual(host.callsOf('workspace.open'), [{ workspaceId: 'ws-acme' }])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('falls back to progreso.json and accepts the Spanish schema', async () => {
  withFile('progreso.json', {
    desarrollos: [
      { cliente: 'Acme Store', titulo: 'Checkout redesign', estado: 'necesita-decision', progreso: 55, detalle: 'Pick a carrier', workspace: '' },
      { cliente: 'Acme Store', titulo: 'Search tuning', estado: 'listo', progreso: 100 }
    ]
  })
  const host = mockHost({ results: { 'workspace.list': { workspaces: [], truncated: false } } })
  const worker = await mountWorker(main, { host })
  const b = await worker.request('progress.list')
  assert.equal(b.file, join(home, '.orca', 'progreso.json'))
  assert.deepEqual(
    b.rows.map((r) => [r.client, r.title, r.status, r.progress, r.detail]),
    [
      ['Acme Store', 'Checkout redesign', 'needs-decision', 55, 'Pick a carrier'],
      ['Acme Store', 'Search tuning', 'done', 100, '']
    ]
  )
  await worker.deactivate()
})

test('reports a missing file', async () => {
  home = mkdtempSync(join(tmpdir(), 'dev-progress-'))
  process.env.HOME = home
  const host = mockHost({ results: { 'workspace.list': { workspaces: [], truncated: false } } })
  const worker = await mountWorker(main, { host })
  const b = await worker.request('progress.list')
  assert.deepEqual(b.rows, [])
  assert.match(b.error ?? '', /progress\.json does not exist/)
  await worker.deactivate()
})
