// The view's preferences, shared by every bot: what each panel shows and how, never row data.
// One key per panel in the plugin's own storage (one file for the plugin, not per bot or
// workspace). Orca mounts the panel again on a bot switch; it restores from here.
import type { CSort, CState } from './commitments-model'
import { CSORTS } from './commitments-model'
import { STATUSES } from './data'
import type { Field, State } from './panel-model'
import { FIELDS } from './panel-model'
import { SORTS, type Sort } from './view'

export const PROGRESS_VIEW = 'view.progress'
export const COMMITMENTS_VIEW = 'view.commitments'

/** Open lists keep at most this many keys, so stale ones do not pile up. */
const MAX_KEYS = 200

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
export type ViewStorage = { get(key: string): Promise<unknown>; set(key: string, value: Json): Promise<void> }

const strings = (v: unknown): string[] | null =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-MAX_KEYS) : null
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => ((list as readonly unknown[]).includes(v) ? (v as T) : null)
const subset = <T extends string>(list: readonly T[], v: unknown): T[] | null => (Array.isArray(v) ? list.filter((x) => v.includes(x)) : null)
const text = (v: unknown, max = 200): string | null => (typeof v === 'string' ? v.slice(0, max) : null)
const flag = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** Developments panel: filter text and fields, status chips, sort, "Hidden" list, what is open. */
export function progressView(s: State): Json {
  return {
    query: s.query,
    fields: s.fields,
    statuses: s.statuses,
    idleOnly: s.idleOnly,
    sort: s.sort,
    showHidden: s.showHidden,
    openParents: s.openParents.slice(-MAX_KEYS),
    expanded: s.expanded.slice(-MAX_KEYS),
    openDescriptions: s.openDescriptions.slice(-MAX_KEYS)
  }
}

/** Puts back a saved view; anything missing or invalid keeps the current value. */
export function restoreProgressView(s: State, saved: unknown): State {
  const v = obj(saved)
  return {
    ...s,
    query: text(v.query) ?? s.query,
    fields: subset<Field>(FIELDS, v.fields) ?? s.fields,
    statuses: subset(STATUSES, v.statuses) ?? s.statuses,
    idleOnly: flag(v.idleOnly) ?? s.idleOnly,
    sort: oneOf<Sort>(SORTS, v.sort) ?? s.sort,
    showHidden: flag(v.showHidden) ?? s.showHidden,
    openParents: strings(v.openParents) ?? s.openParents,
    expanded: strings(v.expanded) ?? s.expanded,
    openDescriptions: strings(v.openDescriptions) ?? s.openDescriptions
  }
}

/** Commitments panel: filter text, person, chips, sort, folded people, what is open. */
export function commitmentsView(s: CState): Json {
  return {
    query: s.query,
    person: s.person,
    overdue: s.overdue,
    blocking: s.blocking,
    showDone: s.showDone,
    sort: s.sort,
    collapsed: s.collapsed.slice(-MAX_KEYS),
    openLinks: s.openLinks.slice(-MAX_KEYS),
    openAsks: s.openAsks.slice(-MAX_KEYS),
    openNotes: s.openNotes.slice(-MAX_KEYS),
    openResponses: s.openResponses.slice(-MAX_KEYS)
  }
}

export function restoreCommitmentsView(s: CState, saved: unknown): CState {
  const v = obj(saved)
  return {
    ...s,
    query: text(v.query) ?? s.query,
    person: text(v.person) ?? s.person,
    overdue: flag(v.overdue) ?? s.overdue,
    blocking: flag(v.blocking) ?? s.blocking,
    showDone: flag(v.showDone) ?? s.showDone,
    sort: oneOf<CSort>(CSORTS, v.sort) ?? s.sort,
    collapsed: strings(v.collapsed) ?? s.collapsed,
    openLinks: strings(v.openLinks) ?? s.openLinks,
    openAsks: strings(v.openAsks) ?? s.openAsks,
    openNotes: strings(v.openNotes) ?? s.openNotes,
    openResponses: strings(v.openResponses) ?? s.openResponses
  }
}

/**
 * Saves a view after `delay` ms of quiet (typing in the filter writes once, not per key), and only
 * when it changed. `flush` writes a pending one now (the panel is going away). `seen` records a
 * value read from storage, so it is not written back.
 */
export function viewSaver(storage: ViewStorage, key: string, delay = 400) {
  let last = ''
  let pending: Json | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const write = async (): Promise<void> => {
    if (timer) clearTimeout(timer)
    timer = null
    if (pending === null) return
    const value = pending
    pending = null
    const json = JSON.stringify(value)
    if (json === last) return
    last = json
    await storage.set(key, value).catch(() => undefined)
  }
  return {
    save(value: Json): void {
      if (JSON.stringify(value) === last) {
        pending = null
        return
      }
      pending = value
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void write(), delay)
    },
    flush: write,
    seen(value: unknown): void {
      last = JSON.stringify(value)
    },
    /** True when this value is what this panel last saved or saw (its own write coming back). */
    isOwn(value: unknown): boolean {
      return JSON.stringify(value) === last
    }
  }
}

/** Reads the saved view; before it existed, the older keys (sort, fields, chips, folded people). */
export async function readView(storage: ViewStorage, key: string, legacy: Record<string, string>): Promise<unknown> {
  const saved = await storage.get(key).catch(() => null)
  if (saved && typeof saved === 'object') return saved
  const out: Record<string, unknown> = {}
  for (const [field, oldKey] of Object.entries(legacy)) {
    const v = await storage.get(oldKey).catch(() => null)
    if (v !== null) out[field] = v
  }
  return out
}
