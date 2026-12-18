// Panel state and HTML rendering. Pure functions: src/panel-main.ts wires them to the DOM and
// to Orca, and src/panel-model.test.ts tests them in Node.
import type { Texts } from './i18n'
import { MAX_OWNER_TITLE, PRIORITIES, STATUSES } from './data'
import type { Board, Priority, Row, Status } from './protocol'
import { filterRows, isHidden, keyOf, pruneHidden, SORTS, sortRows, type Sort } from './view'

/** A failed request, kept as data so it shows in the current language. */
export type Failure =
  | { kind: 'load'; message: string }
  | { kind: 'open-workspace'; message: string }
  | { kind: 'open-link'; message: string }
  | { kind: 'set-priority'; message: string }
  | { kind: 'set-title'; message: string }

export type State = {
  board: Board | null
  failure: Failure | null
  query: string
  sort: Sort
  sortMenu: boolean
  /** Keys (client + title) of the `done` rows the user hid. */
  hidden: string[]
  showHidden: boolean
  /** Keys of the rows whose link list is open. Only while the panel is open. */
  expanded: string[]
  /** Status chips that are on. None on shows every status. */
  statuses: Status[]
  /** Key of the row whose title is being edited, or null. */
  editing: string | null
}

export const initialState = (): State => ({
  board: null,
  failure: null,
  query: '',
  sort: 'client',
  sortMenu: false,
  hidden: [],
  showHidden: false,
  expanded: [],
  statuses: [],
  editing: null
})

/** Stores a new board and drops hidden keys whose row is no longer `done`. */
export function receive(s: State, board: Board): State {
  const hidden = board.error ? s.hidden : pruneHidden(s.hidden, board.rows)
  return { ...s, board, failure: null, hidden }
}

export const hiddenRows = (s: State): Row[] =>
  s.board ? s.board.rows.filter((r) => isHidden(r, s.hidden)) : []

/** Rows that pass the text filter, without hidden ones. The status chips count these. */
const textRows = (s: State): Row[] =>
  s.board ? filterRows(s.board.rows.filter((r) => !isHidden(r, s.hidden)), s.query) : []

/** Rows per status after the text filter, for the chip counters. */
export function statusCounts(s: State): Record<Status, number> {
  const counts = { working: 0, 'needs-decision': 0, waiting: 0, done: 0 }
  for (const r of textRows(s)) counts[r.status]++
  return counts
}

/** Text filter AND status chips (any of the chips that are on), then sorted. */
export const visibleRows = (s: State): Row[] =>
  sortRows(
    textRows(s).filter((r) => s.statuses.length === 0 || s.statuses.includes(r.status)),
    s.sort
  )

/** Turns one status chip on or off. */
export const toggleStatus = (s: State, status: Status): State => ({
  ...s,
  statuses: s.statuses.includes(status)
    ? s.statuses.filter((x) => x !== status)
    : STATUSES.filter((x) => x === status || s.statuses.includes(x))
})

/** The status chips, with counters and a "Clear" button when any is on. */
export function renderChips(s: State, t: Texts): string {
  const counts = statusCounts(s)
  const chips = STATUSES.map((status) => {
    const on = s.statuses.includes(status)
    return `<button type="button" class="chip c-${status}" data-action="toggle-status" data-status="${status}" aria-pressed="${on}"><span class="dot" aria-hidden="true"></span>${esc(t.status[status])} (${counts[status]})</button>`
  }).join('')
  const clear =
    s.statuses.length > 0
      ? `<button type="button" class="text-button" data-action="clear-statuses">${esc(t.clear)}</button>`
      : ''
  return `<div class="chip-row" role="group" aria-label="${esc(t.statusFilter)}">${chips}${clear}</div>`
}

/** The filter shows once there is something to filter. */
export const showsFilter = (s: State): boolean =>
  !!s.board && s.board.rows.some((r) => !isHidden(r, s.hidden))

/** Escapes text for HTML content and attribute values. */
export function esc(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Row keys contain a NUL separator; encode them for data attributes. */
export const encodeKey = (key: string): string => encodeURIComponent(key)
export const decodeKey = (value: string): string => decodeURIComponent(value)

function errorText(s: State, t: Texts): string | null {
  const f = s.failure
  if (f?.kind === 'load') return t.loadFailed(f.message)
  if (f?.kind === 'open-workspace') return t.openWorkspaceFailed(f.message)
  if (f?.kind === 'open-link') return t.openLinkFailed(f.message)
  if (f?.kind === 'set-priority') return t.setPriorityFailed(f.message)
  if (f?.kind === 'set-title') return t.setTitleFailed(f.message)
  const b = s.board
  if (!b?.error) return null
  if (b.error.kind === 'missing') return t.fileMissing(b.file)
  if (b.error.kind === 'too-large') return t.fileTooLarge(b.file, Math.ceil(b.error.size / 1024), Math.round(b.error.max / 1024))
  return t.fileUnreadable(b.file, b.error.message)
}

/** Header: title, "Hidden (n)", sort and refresh. */
export function renderTop(s: State, t: Texts): string {
  const hiddenCount = hiddenRows(s).length
  const hiddenButton =
    hiddenCount > 0
      ? `<button type="button" class="text-button" data-action="toggle-hidden" aria-pressed="${s.showHidden}">${esc(t.hidden(hiddenCount))}</button>`
      : ''
  return `<h1>${esc(t.title)}</h1>
<div class="tools">${hiddenButton}<button type="button" class="icon-button" data-action="toggle-sort" aria-label="${esc(t.sort)}" title="${esc(t.sort)}" aria-expanded="${s.sortMenu}">⇅</button><button type="button" class="icon-button" data-action="refresh" aria-label="${esc(t.refresh)}" title="${esc(t.refresh)}">↻</button></div>`
}

function renderSortMenu(s: State, t: Texts): string {
  const options = SORTS.map(
    (value) =>
      `<label class="option"><input type="radio" name="sort" value="${value}"${value === s.sort ? ' checked' : ''} /> ${esc(t.sorts[value])}</label>`
  ).join('')
  return `<fieldset class="menu" role="radiogroup" aria-label="${esc(t.sort)}"><legend>${esc(t.sort)}</legend>${options}</fieldset>`
}

function renderHiddenList(s: State, t: Texts): string {
  const items = hiddenRows(s)
    .map(
      (r) =>
        `<li><span class="hidden-title">${esc(r.title)}</span> <span class="muted">${esc(r.client || t.noClient)}</span> <button type="button" class="text-button" data-action="unhide" data-key="${esc(encodeKey(keyOf(r)))}">${esc(t.show)}</button></li>`
    )
    .join('')
  return `<section class="hidden-list" aria-label="${esc(t.hiddenList)}"><ul>${items}</ul></section>`
}

/** The status label. `needs-decision` is an orange dot and text, like Orca's own label. */
function renderStatus(r: Row, t: Texts): string {
  const name = esc(t.status[r.status])
  const live = r.live ? ` <span class="live">${esc(t.live)}</span>` : ''
  if (r.status === 'needs-decision') {
    return `<span class="needs-you"><span class="dot" aria-hidden="true"></span>${name}</span>${live}`
  }
  return `<span class="status s-${r.status}"><span class="dot" aria-hidden="true"></span>${name}</span>${live}`
}

/** A stable element id for a row's link list. */
function linksId(key: string): string {
  let h = 5381
  for (let i = 0; i < key.length; i++) h = ((h * 33) ^ key.charCodeAt(i)) >>> 0
  return `links-${h.toString(16)}`
}

/** The detail line. With links it is a toggle button (▸ / ▾) that opens the link list. */
/** A row that is not done and has not changed for this many days is stale. */
export const STALE_DAYS = 7

/** "3 d ago" / "hace 3 d" from the row's `updated`, computed when the panel draws. */
function renderAge(r: Row, t: Texts, now: number): string {
  if (!r.updated) return ''
  const ms = Math.max(0, now - Date.parse(r.updated))
  const min = Math.floor(ms / 60000)
  const days = Math.floor(min / 1440)
  const amount = min < 1 ? null : min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h` : `${days} d`
  const text = amount ? t.ago(amount) : t.justNow
  if (r.status !== 'done' && days > STALE_DAYS) {
    return `<span class="age stale" title="${esc(t.staleHint(days))}">${esc(text)} · ${esc(t.stale)}</span>`
  }
  return `<span class="age">${esc(text)}</span>`
}

function renderDetail(r: Row, t: Texts, expanded: boolean, now: number): string {
  const age = renderAge(r, t, now)
  if (r.links.length === 0) {
    const sep = r.detail && age ? ' · ' : ''
    return r.detail || age ? `<p class="detail">${esc(r.detail)}${sep}${age}</p>` : ''
  }
  const key = keyOf(r)
  const id = linksId(key)
  const label = r.detail ? esc(r.detail) : esc(t.links(r.links.length))
  const toggle = `<button type="button" class="detail detail-toggle" data-action="toggle-links" data-key="${esc(encodeKey(key))}" aria-expanded="${expanded}" aria-controls="${id}"><span class="arrow" aria-hidden="true">${expanded ? '▾' : '▸'}</span><span class="detail-text">${label}</span></button>`
  const items = r.links
    .map(
      (l) =>
        `<li><button type="button" class="link" data-action="open-link" data-url="${esc(l.url)}" title="${esc(l.url)}" aria-label="${esc(t.openLink(l.title))}">${esc(l.title)}</button></li>`
    )
    .join('')
  return `<div class="detail-line">${toggle}${age}</div><ul class="links" id="${id}" aria-label="${esc(t.linksOf(r.title))}"${expanded ? '' : ' hidden'}>${items}</ul>`
}

/** Five steps that read without color: ▲▲ ▲ = ▼ ▼▼. */
const PRIORITY_MARK: Record<Priority, string> = { highest: '▲▲', high: '▲', medium: '=', low: '▼', lowest: '▼▼' }

/**
 * The priority control: an arrow mark for the effective priority and a select. "auto" (empty
 * value) follows the file; the other options are the owner's override.
 */
function renderPriority(r: Row, t: Texts): string {
  const selected = r.priorityOverride ?? ''
  const auto = t.priorityAuto(t.priority[r.filePriority ?? 'medium'])
  const options = [
    `<option value=""${selected === '' ? ' selected' : ''}>${esc(auto)}</option>`,
    ...PRIORITIES.map((p) => `<option value="${p}"${selected === p ? ' selected' : ''}>${esc(t.priority[p])}</option>`)
  ].join('')
  return `<span class="prio pr-${r.priority}"><span class="prio-mark" aria-hidden="true">${PRIORITY_MARK[r.priority]}</span><select class="prio-select" data-key="${esc(encodeKey(r.key))}" aria-label="${esc(t.priorityOf(r.title))}">${options}</select></span>`
}

/**
 * The row title. Double-click, F2 or the pencil edit it in place; the owner's title gets a "*"
 * whose tooltip shows the data file's title.
 */
function renderTitle(r: Row, t: Texts, editing: boolean): string {
  const key = esc(encodeKey(r.key))
  if (editing) {
    return `<input class="title-input" type="text" data-edit-key="${key}" value="${esc(r.title)}" maxlength="${MAX_OWNER_TITLE}" aria-label="${esc(t.titleInput(r.originalTitle ?? r.title))}" />`
  }
  const title = esc(r.title)
  const tip = esc(r.originalTitle ? t.titleOriginal(r.originalTitle) : r.workspaceId ? t.openWorkspace : r.title)
  const heading = r.workspaceId
    ? `<button type="button" class="row-title" data-action="open-workspace" data-ws="${esc(r.workspaceId)}" data-edit-key="${key}" title="${tip}" aria-label="${esc(t.openRow(r.title))}">${title}</button>`
    : `<span class="row-title" tabindex="0" data-edit-key="${key}" title="${tip}">${title}</span>`
  const mark = r.originalTitle
    ? `<span class="title-mark" title="${esc(t.titleOriginal(r.originalTitle))}" aria-label="${esc(t.titleOriginal(r.originalTitle))}">*</span>`
    : ''
  const pencil = `<button type="button" class="icon-button edit-title" data-action="edit-title" data-edit-key="${key}" aria-label="${esc(t.editTitle(r.title))}" title="${esc(t.editTitle(r.title))}">✎</button>`
  return heading + mark + pencil
}

function renderRow(r: Row, t: Texts, withClient: boolean, expanded: boolean, now: number, editing: boolean): string {
  const heading = renderTitle(r, t, editing)
  const client = withClient ? `<span class="muted client">${esc(r.client || t.noClient)}</span>` : ''
  const item = r.status === 'needs-decision' && r.item !== null ? `<span class="muted">${esc(t.item(r.item))}</span>` : ''
  const hide = renderPriority(r, t) + (
    r.status === 'done'
      ? `<button type="button" class="hide-button" data-action="hide" data-key="${esc(encodeKey(keyOf(r)))}" aria-label="${esc(t.hideRow(r.title))}"><span aria-hidden="true">✓</span> ${esc(t.hide)}</button>`
      : '')
  const detail = renderDetail(r, t, expanded, now)
  return `<li class="row" data-status="${r.status}" data-priority="${r.priority}">
<div class="row-head">${heading}<span class="pct p-${r.status}">${r.progress}%</span></div>
${client}<div class="row-meta">${renderStatus(r, t)}${item}${hide}</div>
<progress class="bar b-${r.status}" max="100" value="${r.progress}" aria-label="${esc(t.progressOf(r.title))}"></progress>
${detail}</li>`
}

function byClient(rows: readonly Row[]): [string, Row[]][] {
  const groups = new Map<string, Row[]>()
  for (const r of rows) groups.set(r.client, [...(groups.get(r.client) ?? []), r])
  return [...groups]
}

/** Everything below the filter: menus, errors, states and the rows. */
export function renderBody(s: State, t: Texts, now: number = Date.now()): string {
  const parts: string[] = []
  if (s.sortMenu) parts.push(renderSortMenu(s, t))
  if (s.showHidden && hiddenRows(s).length > 0) parts.push(renderHiddenList(s, t))
  const error = errorText(s, t)
  if (error) parts.push(`<div class="callout" role="alert"><strong>${esc(t.staleTitle)}</strong><p>${esc(error)}</p></div>`)

  const b = s.board
  if (b === null) {
    parts.push(`<p class="muted" role="status">${esc(t.loading)}…</p>`)
  } else if (!showsFilter(s)) {
    parts.push(`<div class="empty"><strong>${esc(t.empty)}</strong><p class="muted">${esc(b.file)}</p></div>`)
  } else {
    const rows = visibleRows(s)
    if (rows.length === 0) {
      const q = s.query.trim()
      parts.push(`<p class="muted">${esc(q ? t.noMatch(q) : t.noMatchFilters)}</p>`)
    } else if (s.sort !== 'client') {
      parts.push(`<ul class="rows" aria-label="${esc(t.developments)}">${rows.map((r) => renderRow(r, t, true, s.expanded.includes(keyOf(r)), now, s.editing === r.key)).join('')}</ul>`)
    } else {
      for (const [client, group] of byClient(rows)) {
        const name = esc(client || t.noClient)
        parts.push(`<section class="group"><h2>${name}</h2><ul class="rows" aria-label="${name}">${group.map((r) => renderRow(r, t, false, s.expanded.includes(keyOf(r)), now, s.editing === r.key)).join('')}</ul></section>`)
      }
    }
  }
  if (b && b.omitted > 0) parts.push(`<p class="muted omitted">${esc(t.omitted(b.omitted))}</p>`)
  return parts.join('\n')
}
