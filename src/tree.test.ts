import { assert, test } from 'orca/testing'
import type { Row } from './protocol'
import { buildForest, flatten, leafRows } from './tree'

const row = (key: string, over: Partial<Row> = {}): Row => ({
  client: 'Acme', title: key.split('|')[1] ?? key, status: 'waiting', live: false, progress: 0, detail: '', current: null, workspaceId: null,
  item: null, links: [], updated: null, due: null, description: null, key, priority: 'medium', priorityOverride: null, filePriority: null, originalTitle: null,
  parent: null, weight: 1, blockedBy: null, ...over
})

test('rows without parents come out unchanged', () => {
  const rows = [row('a|uno'), row('a|dos', { status: 'done', progress: 100 })]
  const forest = buildForest(rows)
  assert.deepEqual(forest.map((n) => n.row), rows)
  assert.equal(forest.every((n) => n.children.length === 0 && !n.orphan && n.childStats === null), true)
})

test('a parent derives a weighted %, the worst status, the highest priority and stage counts', () => {
  const forest = buildForest([
    row('a|rollout', { progress: 0 }),
    row('a|etapa 1', { parent: 'a|rollout', status: 'done', progress: 80, weight: 2, priority: 'low' }),
    row('a|etapa 2', { parent: 'a|rollout', status: 'working', progress: 50, weight: 1, priority: 'high' }),
    row('a|etapa 3', { parent: 'a|rollout', status: 'waiting', progress: 0, weight: 1 })
  ])
  assert.equal(forest.length, 1)
  const p = forest[0]
  // (2*100 + 1*50 + 1*0) / 4 = 62.5 -> 63; done counts as 100 whatever its stored %.
  assert.deepEqual([p.row.progress, p.row.status, p.row.priority, p.row.priorityOverride], [63, 'working', 'high', null])
  assert.deepEqual(p.childStats, { done: 1, total: 3, byStatus: { 'needs-decision': 0, blocked: 0, working: 1, waiting: 1, done: 1 } })
  assert.equal(p.ownWork, false)
})

test('own work counts as a virtual stage with its stored %', () => {
  const [p] = buildForest([
    row('a|padre', { progress: 40, status: 'working' }),
    row('a|hija', { parent: 'a|padre', status: 'done', progress: 100 })
  ])
  assert.equal(p.ownWork, true)
  assert.equal(p.row.progress, 70)
  assert.equal(p.row.status, 'working')
})

test('"needs you" and blockers go up; links are own plus inherited, one per URL', () => {
  const [p] = buildForest([
    row('a|padre', { links: [{ title: 'Spec', url: 'https://e.com/spec' }] }),
    row('a|uno', { parent: 'a|padre', status: 'needs-decision', item: 620, links: [{ title: 'T1', url: 'https://e.com/1' }, { title: 'Spec again', url: 'https://e.com/spec' }], blockedBy: { person: 'Ana', delay: 2, late: { unit: 'd', n: 2 }, count: 1 } }),
    row('a|dos', { parent: 'a|padre', status: 'needs-decision', item: 621, links: [{ title: 'T1 dup', url: 'https://e.com/1' }], blockedBy: { person: 'Juan', delay: 5, late: { unit: 'd', n: 5 }, count: 1 } })
  ])
  assert.equal(p.row.status, 'needs-decision')
  assert.equal(p.row.item, 620)
  assert.equal(p.needs.length, 2)
  assert.deepEqual(p.row.blockedBy, { person: 'Juan', delay: 5, late: { unit: 'd', n: 5 }, count: 2 })
  assert.deepEqual(p.links.map((l) => [l.title, l.from]), [['Spec', null], ['T1', 'uno']])
})

test('three levels at most; cycles and missing parents become top-level orphans', () => {
  const forest = buildForest([
    row('a|n1'),
    row('a|n2', { parent: 'a|n1' }),
    row('a|n3', { parent: 'a|n2' }),
    row('a|n4', { parent: 'a|n3' }),
    row('a|x', { parent: 'a|y' }),
    row('a|y', { parent: 'a|x' }),
    row('a|huerfana', { parent: 'a|no existe' }),
    row('a|nieta de huerfana', { parent: 'a|huerfana' })
  ])
  assert.deepEqual(forest.map((n) => [n.own.key, n.orphan]), [
    ['a|n1', false], ['a|n4', true], ['a|x', true], ['a|y', true], ['a|huerfana', true]
  ])
  assert.deepEqual(flatten([forest[0]]).map((n) => [n.own.key, n.depth]), [['a|n1', 1], ['a|n2', 2], ['a|n3', 3]])
  assert.deepEqual(forest[4].children.map((n) => n.own.key), ['a|nieta de huerfana'])
  assert.deepEqual(leafRows(forest).map((r) => r.key), ['a|n3', 'a|n4', 'a|x', 'a|y', 'a|nieta de huerfana'])
})

test('blocked sits between needs-decision and working when a parent takes the worst status', () => {
  const p = (statuses: Row['status'][]) =>
    buildForest([row('a|p'), ...statuses.map((s, i) => row(`a|c${i}`, { parent: 'a|p', status: s }))])[0].row.status
  assert.equal(p(['working', 'blocked']), 'blocked')
  assert.equal(p(['blocked', 'needs-decision']), 'needs-decision')
  assert.equal(p(['waiting', 'done']), 'waiting')
})
