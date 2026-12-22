// Runs activate(orca) from src/worker.ts on a mock host and a temporary HOME.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  assert.deepEqual(b.error, { kind: 'missing' })
  assert.match(b.file, /progress\.json$/)
  await worker.deactivate()
})

test('parses item numbers strictly', async () => {
  const { parseItem } = await import('./data')
  assert.equal(parseItem(620), 620)
  assert.equal(parseItem('484'), 484)
  for (const bad of [null, 0, -3, 1.5, '12a', "1'; ls", 12345678901]) assert.equal(parseItem(bad), null)
})

test('refuses files over 512 KB and shows at most 200 rows', async () => {
  withFile('progress.json', { developments: [], padding: 'x'.repeat(600 * 1024) })
  const host = mockHost({ results: { 'workspace.list': { workspaces: [], truncated: false } } })
  let worker = await mountWorker(main, { host })
  const big = await worker.request('progress.list')
  assert.equal(big.error?.kind, 'too-large')
  assert.deepEqual(big.rows, [])
  await worker.deactivate()
  rmSync(home, { recursive: true, force: true })

  withFile('progress.json', { developments: Array.from({ length: 250 }, (_, i) => ({ title: `T${i}`, progress: i % 100 })) })
  worker = await mountWorker(main, { host })
  const many = await worker.request('progress.list')
  assert.equal(many.rows.length, 200)
  assert.equal(many.omitted, 50)
  assert.equal(many.error, null)
  await worker.deactivate()
})

const settle = (ms = 450): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

test('the status bar counts rows that need the user, in Orca\'s language, and hides at zero', async () => {
  withFile('progress.json', {
    developments: [
      ...Array.from({ length: 6 }, (_, i) => ({ title: `Decide ${i}`, status: 'needs-decision' })),
      { title: 'Busy', status: 'working' }
    ]
  })
  const host = mockHost({ storage: { locale: 'es-AR' }, results: { 'workspace.list': { workspaces: [], truncated: false }, 'statusBar.update': { ok: true } } })
  const worker = await mountWorker(main, { host })
  await settle()
  const [first] = host.callsOf('statusBar.update') as Record<string, unknown>[]
  assert.equal(first.id, 'needs-you')
  assert.equal(first.text, '6 te necesitan')
  assert.equal(first.icon, 'bell')
  assert.equal(first.tone, 'warning')
  assert.equal(first.visible, true)
  assert.equal(first.tooltip, '• Decide 0\n• Decide 1\n• Decide 2\n• Decide 3\n• Decide 4\ny 1 más')

  writeFileSync(join(home, '.orca', 'progress.json'), JSON.stringify({ developments: [{ title: 'Busy', status: 'working' }] }))
  await worker.emit('workspace.created', { workspaceId: 'w', kind: 'worktree', path: '/w', branch: 'b' })
  await settle()
  const calls = host.callsOf('statusBar.update') as Record<string, unknown>[]
  assert.deepEqual(calls[calls.length - 1], { id: 'needs-you', visible: false })
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('the owner priority wins over the file and is saved atomically in progreso.prioridad.json', async () => {
  withFile('progress.json', {
    developments: [
      { client: 'Acmé Store', title: 'Checkout', priority: 'low' },
      { client: 'Globex', title: 'API', prioridad: 'alta' },
      { client: 'Initech', title: 'Report' }
    ]
  })
  writeFileSync(join(home, '.orca', 'progreso.prioridad.json'), JSON.stringify({ prioridades: { 'globex|api': 'baja' }, otro: 1 }))
  const host = mockHost({ results: { 'workspace.list': { workspaces: [], truncated: false }, 'statusBar.update': { ok: true } } })
  const worker = await mountWorker(main, { host })
  let b = await worker.request('progress.list')
  assert.deepEqual(
    b.rows.map((r) => [r.key, r.priority, r.priorityOverride, r.filePriority]),
    [
      ['acme store|checkout', 'low', null, 'low'],
      ['globex|api', 'low', 'low', 'high'],
      ['initech|report', 'medium', null, null]
    ]
  )
  assert.deepEqual(await worker.request('progress.setPriority', { key: 'acme store|checkout', priority: 'high' }), { ok: true })
  assert.deepEqual(await worker.request('progress.setPriority', { key: 'globex|api', priority: null }), { ok: true })
  const saved = JSON.parse(readFileSync(join(home, '.orca', 'progreso.prioridad.json'), 'utf8'))
  assert.deepEqual(saved, { prioridades: { 'acme store|checkout': 'alta' }, otro: 1 })
  assert.deepEqual(readdirSync(join(home, '.orca')).filter((n) => n.endsWith('.tmp')), [])
  b = await worker.request('progress.list')
  assert.deepEqual(b.rows.map((r) => r.priority), ['high', 'high', 'medium'])
  await assert.rejects(worker.request('progress.setPriority', { key: 'no-pipe', priority: 'high' }))
  await assert.rejects(worker.request('progress.setPriority', { key: 'a|b', priority: 'urgent' as never }))
  await worker.request('progress.setPriority', { key: 'globex|api', priority: 'lowest' })
  await worker.request('progress.setPriority', { key: 'initech|report', priority: 'highest' })
  const five = JSON.parse(readFileSync(join(home, '.orca', 'progreso.prioridad.json'), 'utf8'))
  assert.deepEqual(five.prioridades, { 'acme store|checkout': 'alta', 'globex|api': 'minima', 'initech|report': 'maxima' })
  b = await worker.request('progress.list')
  assert.deepEqual(b.rows.map((r) => r.priority), ['high', 'lowest', 'highest'])
  await worker.deactivate()
})

test('a broken overrides file is ignored', async () => {
  withFile('progress.json', { developments: [{ title: 'A', priority: 'high' }] })
  writeFileSync(join(home, '.orca', 'progreso.prioridad.json'), '{ not json')
  const host = mockHost({ results: { 'workspace.list': { workspaces: [], truncated: false }, 'statusBar.update': { ok: true } } })
  const worker = await mountWorker(main, { host })
  assert.equal((await worker.request('progress.list')).rows[0].priority, 'high')
  await worker.deactivate()
})

test('the owner title is saved next to the priorities, never in the data file', async () => {
  withFile('progress.json', { developments: [{ client: 'Acme', title: 'Checkout', status: 'working' }] })
  const dataBefore = readFileSync(join(home, '.orca', 'progress.json'), 'utf8')
  writeFileSync(join(home, '.orca', 'progreso.prioridad.json'), JSON.stringify({ prioridades: { 'acme|checkout': 'alta' }, otro: 1 }))
  const host = mockHost({ results: { 'workspace.list': { workspaces: [], truncated: false }, 'statusBar.update': { ok: true } } })
  const worker = await mountWorker(main, { host })
  const file = (): unknown => JSON.parse(readFileSync(join(home, '.orca', 'progreso.prioridad.json'), 'utf8'))

  await worker.request('progress.setTitle', { key: 'acme|checkout', title: '  Pago   nuevo ' + 'x'.repeat(200) })
  const saved = file() as { titulos: Record<string, string> }
  assert.equal(saved.titulos['acme|checkout'].length, 100)
  assert.equal(saved.titulos['acme|checkout'].startsWith('Pago nuevo x'), true)
  assert.deepEqual((file() as { prioridades: unknown }).prioridades, { 'acme|checkout': 'alta' })

  await worker.request('progress.setTitle', { key: 'acme|checkout', title: 'Pago nuevo' })
  let [r] = (await worker.request('progress.list')).rows
  assert.deepEqual([r.key, r.title, r.originalTitle], ['acme|checkout', 'Pago nuevo', 'Checkout'])

  // The file's own title, or empty, removes the override.
  await worker.request('progress.setTitle', { key: 'acme|checkout', title: 'Checkout' })
  assert.deepEqual(file(), { prioridades: { 'acme|checkout': 'alta' }, otro: 1, titulos: {} })
  await worker.request('progress.setTitle', { key: 'acme|checkout', title: 'Otro' })
  await worker.request('progress.setTitle', { key: 'acme|checkout', title: null })
  ;[r] = (await worker.request('progress.list')).rows
  assert.deepEqual([r.title, r.originalTitle], ['Checkout', null])

  assert.equal(readFileSync(join(home, '.orca', 'progress.json'), 'utf8'), dataBefore)
  assert.deepEqual(readdirSync(join(home, '.orca')).filter((n) => n.endsWith('.tmp')), [])
  await assert.rejects(worker.request('progress.setTitle', { key: 'nokey', title: 'x' }))
  await worker.deactivate()
})

test('commitments: read from COMPROMISOS_FILE, corrections saved apart, blockers on development rows', async () => {
  withFile('progress.json', { developments: [{ client: 'Acme', title: 'Checkout', status: 'working' }, { client: 'Acme', title: 'Home', status: 'waiting' }] })
  const cfile = join(home, 'otro', 'compromisos.json')
  mkdirSync(join(home, 'otro'))
  const content = JSON.stringify({ version: 1, compromisos: [
    { id: 'c-1', persona: 'Ana', tarea: 'Credenciales', desarrollo: 'acme|checkout', pedidoEl: '2026-12-01T10:00:00-03:00', plazoDias: 1, venceEl: '2026-12-02', estado: 'abierto', hechoEl: null, pedidos: ['x'], frena: true }
  ], totales: {} })
  writeFileSync(cfile, content)
  process.env.COMPROMISOS_FILE = cfile
  try {
    const host = mockHost({ results: { 'workspace.list': { workspaces: [], truncated: false }, 'statusBar.update': { ok: true } } })
    const worker = await mountWorker(main, { host })
    const board = await worker.request('commitments.list')
    assert.equal(board.file, cfile)
    assert.deepEqual(board.items.map((i) => [i.id, i.person, i.blocks]), [['c-1', 'Ana', true]])
    assert.equal(board.developmentTitles['acme|checkout'], 'Checkout')
    const rows = (await worker.request('progress.list')).rows
    assert.equal(rows[0].blockedBy?.person, 'Ana')
    assert.equal((rows[0].blockedBy?.delay ?? 0) > 0, true)
    assert.equal(rows[1].blockedBy, null)

    await worker.request('commitments.setRequests', { id: 'c-1', count: 3 })
    const corrections = join(home, 'otro', 'compromisos.correcciones.json')
    assert.deepEqual(JSON.parse(readFileSync(corrections, 'utf8')), { pedidos: { 'c-1': 3 } })
    assert.deepEqual((await worker.request('commitments.list')).corrections, { 'c-1': 3 })
    await worker.request('commitments.setRequests', { id: 'c-1', count: null })
    assert.deepEqual(JSON.parse(readFileSync(corrections, 'utf8')), { pedidos: {} })
    await assert.rejects(worker.request('commitments.setRequests', { id: 'c-1', count: 0 }))
    assert.equal(readFileSync(cfile, 'utf8'), content)
    await worker.deactivate()
  } finally {
    delete process.env.COMPROMISOS_FILE
  }
})

test('commitments: a missing file is reported, and focus stores the person and opens the panel', async () => {
  home = mkdtempSync(join(tmpdir(), 'dev-progress-'))
  process.env.HOME = home
  const host = mockHost({ results: { 'workspace.list': WORKSPACES, 'statusBar.update': { ok: true } } })
  const worker = await mountWorker(main, { host })
  const board = await worker.request('commitments.list')
  assert.deepEqual(board.error, { kind: 'missing' })
  // Panels cannot open each other: the request only stores what to show.
  assert.deepEqual(await worker.request('commitments.focus', { person: 'Ana' }), { opened: false })
  const stored = host.data().storage['commitments.focus'] as { person: string }
  assert.equal(stored.person, 'Ana')
  // The other way: a commitment's development, for the progress panel.
  assert.deepEqual(await worker.request('progress.focus', { key: 'acme|checkout' }), { opened: false })
  assert.equal((host.data().storage['progress.focus'] as { key: string }).key, 'acme|checkout')
  assert.equal(host.callsOf('terminal.create').length, 0)
  await assert.rejects(worker.request('progress.focus', { key: 'no-bar; rm -rf /' }))
  await worker.deactivate()
})

test('subtasks: padre and peso are read, and the status bar counts tasks, not parents', async () => {
  withFile('progreso.json', { desarrollos: [
    { cliente: 'Acme', titulo: 'Rollout', estado: 'espera' },
    { cliente: 'Acme', titulo: 'Etapa 1', estado: 'necesita-decision', padre: 'ACME|rollout', peso: 3 },
    { cliente: 'Acme', titulo: 'Etapa 2', estado: 'trabajando', padre: 'Acme|Rollout', peso: -1 }
  ] })
  const host = mockHost({ results: { 'workspace.list': { workspaces: [], truncated: false }, 'statusBar.update': { ok: true } } })
  const worker = await mountWorker(main, { host })
  const rows = (await worker.request('progress.list')).rows
  assert.deepEqual(rows.map((r) => [r.key, r.parent, r.weight]), [['acme|rollout', null, 1], ['acme|etapa 1', 'acme|rollout', 3], ['acme|etapa 2', 'acme|rollout', 1]])
  await settle()
  const calls = host.callsOf('statusBar.update') as Record<string, unknown>[]
  assert.match(String(calls[calls.length - 1].text), /^1 (needs you|te necesita)$/)
  await worker.deactivate()
})
