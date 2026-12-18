// Tests the panel against a stubbed worker.
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { Board } from './protocol'

const BOARD: Board = {
  file: '/home/user/.orca/progress.json',
  error: null,
  rows: [
    { client: 'Globex', title: 'API', status: 'working', live: true, progress: 60, detail: 'Endpoints', workspaceId: 'ws-1' },
    { client: 'Acme Store', title: 'Catalog', status: 'done', live: false, progress: 100, detail: '', workspaceId: null }
  ]
}

test('shows each development by client and opens its workspace', async () => {
  const opened: string[] = []
  const host = mockHost({
    requests: {
      'progress.list': () => BOARD,
      'progress.open': ({ workspaceId }) => {
        opened.push(workspaceId)
        return { opened: true }
      }
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Globex' }))
  assert.ok(view.find({ text: 'Acme Store' }))
  assert.ok(view.find({ text: '60%' }))
  assert.ok(view.find({ text: 'Working · live' }))
  assert.ok(view.find({ label: 'Progress of API' }))

  await view.press({ text: /API/ })
  assert.deepEqual(opened, ['ws-1'])

  await view.post('progress.changed', { ...BOARD, rows: [] })
  assert.ok(view.find({ type: 'EmptyState' }))
  assert.equal(view.find({ text: 'Globex' }), null)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('filters case-insensitive and keeps the sort choice', async () => {
  const host = mockHost({ requests: { 'progress.list': () => BOARD } })
  const view = await mount(panel, { host })

  await view.type({ label: 'Filter' }, 'GLOBEX')
  assert.ok(view.find({ text: 'Globex' }))
  assert.equal(view.find({ text: 'Acme Store' }), null)

  await view.type({ label: 'Filter' }, 'zzz', { replace: true })
  assert.ok(view.find({ text: 'No development matches “zzz”.' }))

  await view.type({ label: 'Filter' }, '', { replace: true })
  await view.press({ label: 'Sort' })
  await view.select({ label: 'Sort', role: 'radiogroup' }, 'progress-desc')
  assert.equal(view.persisted.plugin?.sort, 'progress-desc')
  assert.equal(view.find({ role: 'radiogroup' }), null)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('hides a done row, restores it, and shows it again when it is no longer done', async () => {
  const host = mockHost({ requests: { 'progress.list': () => BOARD } })
  const view = await mount(panel, { host })
  assert.equal(view.find({ text: /^Hidden/ }), null)

  await view.press({ label: 'Hide Catalog' })
  assert.equal(view.find({ text: 'Acme Store' }), null)
  assert.ok(view.find({ text: 'Hidden (1)' }))
  assert.deepEqual(view.persisted.plugin?.hidden, ['Acme Store\u0000Catalog'])

  await view.press({ text: 'Hidden (1)' })
  await view.press({ text: 'Show' })
  assert.ok(view.find({ text: 'Acme Store' }))
  assert.equal(view.find({ text: /^Hidden/ }), null)

  await view.press({ label: 'Hide Catalog' })
  const reopened = { ...BOARD.rows[1], status: 'working' as const }
  await view.post('progress.changed', { ...BOARD, rows: [BOARD.rows[0], reopened] })
  assert.ok(view.find({ text: 'Acme Store' }))
  assert.deepEqual(view.persisted.plugin?.hidden, [])
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('the percentage carries the status tone', async () => {
  const host = mockHost({ requests: { 'progress.list': () => BOARD } })
  const view = await mount(panel, { host })
  assert.equal(view.find({ text: '60%' })?.props.tone, 'accent')
  assert.equal(view.find({ text: '100%' })?.props.tone, 'success')
  await view.unmount()
})
