import { assert, test } from 'orca/testing'
import { initialCState } from './commitments-model'
import { initialState, toggleField, toggleStatus, type State } from './panel-model'
import {
  COMMITMENTS_VIEW,
  commitmentsView,
  PROGRESS_VIEW,
  progressView,
  readView,
  restoreCommitmentsView,
  restoreProgressView,
  viewSaver,
  type ViewStorage
} from './view-state'

/** The plugin's storage: one map for the plugin, whatever bot is showing the panel. */
function pluginStorage(initial: Record<string, unknown> = {}) {
  const data = new Map(Object.entries(initial))
  const writes: string[] = []
  const storage: ViewStorage = {
    get: async (key) => (data.has(key) ? structuredClone(data.get(key)) : null),
    set: async (key, value) => {
      writes.push(key)
      data.set(key, structuredClone(value))
    }
  }
  return { storage, data, writes }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** What a panel does when Orca mounts it: read the view and restore it over the initial state. */
async function mountProgress(storage: ViewStorage): Promise<State> {
  return restoreProgressView(initialState(), await readView(storage, PROGRESS_VIEW, { sort: 'sort', fields: 'fields', statuses: 'statuses' }))
}

test('switching bots: filter, fields, chips, sort and open parents survive unmount and mount', async () => {
  const { storage, data } = pluginStorage()
  // Bot A: the person filters and arranges the view.
  let a = await mountProgress(storage)
  const saver = viewSaver(storage, PROGRESS_VIEW, 20)
  a = toggleStatus(toggleField({ ...a, query: 'north', sort: 'priority', showHidden: true, openParents: ['globex|mp'], expanded: ['x\u0000y'], openDescriptions: ['acme|z'] }, 'client'), 'working')
  saver.save(progressView(a))
  // Bot switch: the panel goes away (pagehide flushes) and Orca mounts it again for bot B.
  await saver.flush()
  const b = await mountProgress(storage)
  assert.deepEqual(
    [b.query, b.fields, b.statuses, b.sort, b.showHidden, b.openParents, b.expanded, b.openDescriptions],
    ['north', ['client'], ['working'], 'priority', true, ['globex|mp'], ['x\u0000y'], ['acme|z']]
  )
  // Only preferences: one key, no row data, nothing about the bot or the workspace.
  assert.deepEqual([...data.keys()], [PROGRESS_VIEW])
  assert.deepEqual(Object.keys(data.get(PROGRESS_VIEW) as object).sort(), ['expanded', 'fields', 'idleOnly', 'openDescriptions', 'openParents', 'query', 'showHidden', 'sort', 'statuses'])
  // Menus and edits are not part of the view.
  assert.equal(b.sortMenu || b.fieldMenu || b.editing !== null || b.board !== null, false)
})

test('typing writes once after a pause, and only when the view changed', async () => {
  const { storage, writes } = pluginStorage()
  const saver = viewSaver(storage, PROGRESS_VIEW, 30)
  let s = initialState()
  for (const ch of 'north') {
    s = { ...s, query: s.query + ch }
    saver.save(progressView(s))
  }
  assert.deepEqual(writes, [])
  await wait(60)
  assert.deepEqual(writes, [PROGRESS_VIEW])
  saver.save(progressView(s))
  await wait(60)
  assert.deepEqual(writes, [PROGRESS_VIEW])
  // A value read from storage (another bot's panel) is not written back.
  saver.seen(progressView({ ...s, query: 'otro' }))
  saver.save(progressView({ ...s, query: 'otro' }))
  await saver.flush()
  assert.deepEqual(writes, [PROGRESS_VIEW])
})

test('older keys still restore once; invalid saved values keep the defaults', async () => {
  const { storage } = pluginStorage({ sort: 'urgency', fields: ['stage', 'nope'], statuses: ['blocked'] })
  const s = await mountProgress(storage)
  assert.deepEqual([s.sort, s.fields, s.statuses, s.query], ['urgency', ['stage'], ['blocked'], ''])
  const bad = restoreProgressView(initialState(), { query: 5, sort: 'x', fields: 'client', statuses: ['nope'], openParents: [1, 'a'], showHidden: 'yes' })
  assert.deepEqual([bad.query, bad.sort, bad.fields, bad.statuses, bad.openParents, bad.showHidden], ['', 'client', [], [], ['a'], false])
  assert.equal(restoreProgressView(initialState(), { query: 'x'.repeat(500) }).query.length, 200)
})

test('commitments panel: text, person, chips, sort, folded people and open lists survive a bot switch', async () => {
  const { storage, data } = pluginStorage({ 'commitments.sort': 'due', 'commitments.collapsed': ['juan'] })
  const legacy = { sort: 'commitments.sort', collapsed: 'commitments.collapsed' }
  const first = restoreCommitmentsView(initialCState(), await readView(storage, COMMITMENTS_VIEW, legacy))
  assert.deepEqual([first.sort, first.collapsed], ['due', ['juan']])
  const saver = viewSaver(storage, COMMITMENTS_VIEW, 20)
  saver.save(commitmentsView({ ...first, query: 'PEREZ', person: 'ana perez', overdue: true, blocking: true, showDone: true, sort: 'no-response', openResponses: ['c1'], openNotes: ['c2'] }))
  await saver.flush()
  const again = restoreCommitmentsView(initialCState(), await readView(storage, COMMITMENTS_VIEW, legacy))
  assert.deepEqual(
    [again.query, again.person, again.overdue, again.blocking, again.showDone, again.sort, again.collapsed, again.openResponses, again.openNotes],
    ['PEREZ', 'ana perez', true, true, true, 'no-response', ['juan'], ['c1'], ['c2']]
  )
  assert.equal(again.board, null)
  assert.ok(data.has(COMMITMENTS_VIEW))
})
