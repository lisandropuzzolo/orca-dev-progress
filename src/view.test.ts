import { assert, test } from 'orca/testing'
import type { Row } from './protocol'
import { filterRows, isHidden, pruneHidden, sortRows } from './view'

const row = (client: string, title: string, status: Row['status'], progress: number, detail = ''): Row => ({
  client, title, status, progress, detail, current: null, live: false, workspaceId: null, item: null, links: [], updated: null, due: null, description: null, key: '', priority: 'medium', priorityOverride: null, filePriority: null, originalTitle: null, parent: null, weight: 1, blockedBy: null
})
const ROWS = [
  row('Acme Store', 'Checkout redesign', 'done', 100),
  row('Globex', 'Catalog import', 'working', 40, 'Photos for ACME'),
  row('Initech', 'Billing report', 'needs-decision', 70),
  row('Acme Store', 'Search tuning', 'waiting', 10)
]

test('filters by client, title and detail, case-insensitive', () => {
  assert.deepEqual(filterRows(ROWS, 'acme').map((r) => r.title), ['Checkout redesign', 'Catalog import', 'Search tuning'])
  assert.deepEqual(filterRows(ROWS, 'BILLING').map((r) => r.title), ['Billing report'])
  assert.equal(filterRows(ROWS, '  ').length, 4)
})

test('sorts by urgency and by progress', () => {
  assert.deepEqual(sortRows(ROWS, 'urgency').map((r) => r.status), ['needs-decision', 'working', 'waiting', 'done'])
  assert.deepEqual(sortRows(ROWS, 'progress-desc').map((r) => r.progress), [100, 70, 40, 10])
  assert.deepEqual(sortRows(ROWS, 'progress-asc').map((r) => r.progress), [10, 40, 70, 100])
  assert.deepEqual(sortRows(ROWS, 'client'), ROWS)
})

test('prunes hidden keys that are no longer done or no longer exist', () => {
  const hidden = ['Acme Store\u0000Checkout redesign', 'Acme Store\u0000Search tuning', 'Nobody\u0000Old']
  assert.deepEqual(pruneHidden(hidden, ROWS), ['Acme Store\u0000Checkout redesign'])
  assert.equal(isHidden(ROWS[0], hidden), true)
  assert.equal(isHidden(ROWS[3], hidden), false)
})
