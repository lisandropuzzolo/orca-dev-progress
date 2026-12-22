// Subtasks: rows with a `parent` form a tree of up to three task levels (development, stage,
// sub-stage). A parent's progress, status, priority, links, "needs you" and "held up by" are
// derived from its children. Pure functions; rows without parents come out exactly as they went in.
import type { Link, Priority, Row, Status } from './protocol'

/** Task levels: development, stage, sub-stage. Deeper rows show as top-level rows. */
export const MAX_DEPTH = 3

/** Worst first: what the parent shows when its children differ. */
/** needs-decision > blocked > working > waiting > done: what most needs attention goes up. */
export const SEVERITY: readonly Status[] = ['needs-decision', 'blocked', 'working', 'waiting', 'done']
const PRIORITY_RANK: Record<Priority, number> = { highest: 0, high: 1, medium: 2, low: 3, lowest: 4 }

/** A link a parent shows: its own, or inherited from a descendant (`from` is that row's title). */
export type TreeLink = Link & { from: string | null }

export type TreeNode = {
  /** What the panel shows: the row itself, or for a parent the derived values. */
  row: Row
  /** The row as it came from the file. */
  own: Row
  children: TreeNode[]
  /** 1 for a top-level row. */
  depth: number
  /** The `parent` key names no row, makes a cycle or is too deep: shown as a top-level row. */
  orphan: boolean
  /** Parent with its own work (stored progress > 0): it counts as a virtual "(own)" child. */
  ownWork: boolean
  /** Direct children per status, and how many are done. Null for a leaf. */
  childStats: { done: number; total: number; byStatus: Record<Status, number> } | null
  /** Own links first, then inherited ones; one entry per URL. */
  links: TreeLink[]
  /** Leaves below (or this row) that need a decision, in file order. */
  needs: Row[]
}

const worst = (a: Status, b: Status): Status => (SEVERITY.indexOf(a) <= SEVERITY.indexOf(b) ? a : b)

/**
 * Builds the forest. A child is attached when its parent exists, is not itself or one of its own
 * descendants, and the result is at most MAX_DEPTH levels deep; otherwise it is an orphan root.
 */
export function buildForest(rows: readonly Row[]): TreeNode[] {
  const byKey = new Map<string, Row>()
  for (const r of rows) if (!byKey.has(r.key)) byKey.set(r.key, r)

  /** The existing parents above a row, up to the first missing one; null when they loop. */
  const ancestors = (r: Row): string[] | null => {
    const chain: string[] = []
    let p = r.parent
    while (p) {
      if (p === r.key || chain.includes(p)) return null
      const parent = byKey.get(p)
      if (!parent) break
      chain.push(p)
      p = parent.parent
    }
    return chain
  }

  // Rows are placed by identity: two rows with the same key are both shown; children go under
  // the first row with their parent key. A parent that became an orphan root keeps its children.
  const attachTo = new Map<Row, string | null>()
  for (const r of rows) {
    const chain = r.parent && byKey.has(r.parent) ? ancestors(r) : null
    attachTo.set(r, chain && chain.length + 1 <= MAX_DEPTH ? r.parent : null)
  }
  const childrenOf = new Map<Row, Row[]>()
  const roots: Row[] = []
  for (const r of rows) {
    const p = attachTo.get(r)
    const parent = p ? (byKey.get(p) as Row) : null
    if (parent) childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), r])
    else roots.push(r)
  }

  const build = (r: Row, depth: number): TreeNode => {
    const kids = depth < MAX_DEPTH ? (childrenOf.get(r) ?? []).map((c) => build(c, depth + 1)) : []
    return derive(r, kids, depth, !!r.parent && !attachTo.get(r))
  }
  // Children of a row deeper than MAX_DEPTH were left out above: show them as roots too.
  const forest = roots.map((r) => build(r, 1))
  const placed = new Set<Row>()
  const walk = (n: TreeNode) => {
    placed.add(n.own)
    n.children.forEach(walk)
  }
  forest.forEach(walk)
  for (const r of rows) if (!placed.has(r)) {
    const n = build(r, 1)
    n.orphan = true
    forest.push(n)
    walk(n)
  }
  return forest
}

function derive(own: Row, children: TreeNode[], depth: number, orphan: boolean): TreeNode {
  const ownLinks: TreeLink[] = own.links.map((l) => ({ ...l, from: null }))
  if (children.length === 0) {
    return {
      row: own,
      own,
      children,
      depth,
      orphan,
      ownWork: false,
      childStats: null,
      links: ownLinks,
      needs: own.status === 'needs-decision' ? [own] : []
    }
  }
  const ownWork = own.progress > 0
  // Progress: weighted average of the children (done = 100), plus "(own)" when it has own work.
  let sum = 0
  let weights = 0
  for (const c of children) {
    sum += c.own.weight * (c.row.status === 'done' ? 100 : c.row.progress)
    weights += c.own.weight
  }
  if (ownWork) {
    sum += own.status === 'done' ? 100 : own.progress
    weights += 1
  }
  let status = children.reduce<Status>((s, c) => worst(s, c.row.status), 'done')
  if (ownWork) status = worst(status, own.status)
  const priority = children.reduce<Priority>(
    (p, c) => (PRIORITY_RANK[c.row.priority] < PRIORITY_RANK[p] ? c.row.priority : p),
    'lowest'
  )

  const byStatus = { 'needs-decision': 0, blocked: 0, working: 0, waiting: 0, done: 0 } as Record<Status, number>
  for (const c of children) byStatus[c.row.status]++

  // Own links first; then each descendant's, marked with where they come from; one per URL.
  const links: TreeLink[] = [...ownLinks]
  const urls = new Set(links.map((l) => l.url))
  for (const c of children) {
    for (const l of c.links) {
      if (urls.has(l.url)) continue
      urls.add(l.url)
      links.push({ ...l, from: l.from ?? c.row.title })
    }
  }

  const needs = [...(ownWork && own.status === 'needs-decision' ? [own] : []), ...children.flatMap((c) => c.needs)]
  const blockers = [own.blockedBy, ...children.map((c) => c.row.blockedBy)].filter(
    (b): b is NonNullable<Row['blockedBy']> => !!b
  )
  const blockedBy = blockers.length
    ? {
        ...blockers.reduce((a, b) => ((b.delay ?? -Infinity) > (a.delay ?? -Infinity) ? b : a)),
        count: blockers.reduce((n, b) => n + b.count, 0)
      }
    : null
  const updated = [own.updated, ...children.map((c) => c.row.updated)]
    .filter((u): u is string => !!u)
    .sort()
    .pop() ?? null

  const row: Row = {
    ...own,
    status,
    progress: Math.round(sum / weights),
    priority,
    priorityOverride: null,
    live: own.live || children.some((c) => c.row.live),
    links: links.map(({ title, url }) => ({ title, url })),
    item: needs.find((r) => r.item !== null)?.item ?? null,
    blockedBy,
    updated
  }
  return {
    row,
    own,
    children,
    depth,
    orphan,
    ownWork,
    childStats: { done: byStatus.done, total: children.length, byStatus },
    links,
    needs
  }
}

/** Every node, depth first. */
export function flatten(forest: readonly TreeNode[]): TreeNode[] {
  return forest.flatMap((n) => [n, ...flatten(n.children)])
}

/** Rows without children: the real tasks. The status bar and the status chips count these. */
export const leafRows = (forest: readonly TreeNode[]): Row[] =>
  flatten(forest)
    .filter((n) => n.children.length === 0)
    .map((n) => n.row)
