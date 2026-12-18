// Filtering, sorting and hiding of panel rows. Pure functions.
import type { Row, Status } from './protocol'

export type Sort = 'client' | 'urgency' | 'progress-desc' | 'progress-asc'

export const SORTS: readonly { value: Sort; label: string }[] = [
  { value: 'client', label: 'By client' },
  { value: 'urgency', label: 'By urgency' },
  { value: 'progress-desc', label: 'By progress (high to low)' },
  { value: 'progress-asc', label: 'By progress (low to high)' }
]

const URGENCY: Record<Status, number> = {
  'needs-decision': 0,
  working: 1,
  waiting: 2,
  done: 3
}

/** Keeps the rows whose client, title or detail contain the text, case-insensitive. */
export function filterRows(rows: readonly Row[], query: string): Row[] {
  const q = query.trim().toLocaleLowerCase()
  if (!q) return [...rows]
  return rows.filter((r) =>
    [r.client, r.title, r.detail].some((v) => v.toLocaleLowerCase().includes(q))
  )
}

/** Sorts without grouping. `client` keeps the file order; the panel does the grouping. */
export function sortRows(rows: readonly Row[], sort: Sort): Row[] {
  const copy = [...rows]
  if (sort === 'urgency') copy.sort((a, b) => URGENCY[a.status] - URGENCY[b.status])
  if (sort === 'progress-desc') copy.sort((a, b) => b.progress - a.progress)
  if (sort === 'progress-asc') copy.sort((a, b) => a.progress - b.progress)
  return copy
}

/** Identifies a row to hide it: client + title. */
export const keyOf = (r: Row): string => `${r.client}\u0000${r.title}`

/** A row is hidden only if the user hid it and it is still `done`. */
export const isHidden = (r: Row, hidden: readonly string[]): boolean =>
  r.status === 'done' && hidden.includes(keyOf(r))

/**
 * Drops hidden keys whose row is no longer `done` or no longer exists. A hidden development that
 * changes status shows again, and is not hidden again when it is done a second time.
 */
export function pruneHidden(hidden: readonly string[], rows: readonly Row[]): string[] {
  const done = new Set(rows.filter((r) => r.status === 'done').map(keyOf))
  return hidden.filter((k) => done.has(k))
}
