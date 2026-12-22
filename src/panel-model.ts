// Panel state and HTML rendering. Pure functions: src/panel-main.ts wires them to the DOM and
// to Orca, and src/panel-model.test.ts tests them in Node.
import { textsFor, type Texts } from './i18n'
import { matchesQuery, MAX_OWNER_TITLE, PRIORITIES, STATUSES } from './data'
import type { Board, Priority, Row, Status } from './protocol'
import { renderMarkdown } from './markdown'
import { buildForest, flatten, leafRows, SEVERITY, type TreeLink, type TreeNode } from './tree'
import { isHidden, keyOf, pruneHidden, SORTS, sortRows, type Sort } from './view'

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
  /** Fields the text filter looks in; none = every field. Saved with the view (src/view-state.ts). */
  fields: Field[]
  fieldMenu: boolean
  /** "No movement" chip: only working tasks whose row has not changed for `idleHours`. */
  idleOnly: boolean
  /** From the plugin setting `idleHours` (default 2). */
  idleHours: number
  /** Keys (client + title) of the `done` rows the user hid. */
  hidden: string[]
  showHidden: boolean
  /** Keys of the rows whose link list is open. Saved with the view (src/view-state.ts). */
  expanded: string[]
  /** Status chips that are on. None on shows every status. */
  statuses: Status[]
  /** Key of the row whose title is being edited, or null. */
  editing: string | null
  /** Keys of the parents whose stages are open. Parents start folded. */
  openParents: string[]
  /** Keys of the rows whose Markdown description is open. Folded by default. */
  openDescriptions: string[]
}

export const initialState = (): State => ({
  board: null,
  failure: null,
  query: '',
  sort: 'client',
  sortMenu: false,
  fields: [],
  fieldMenu: false,
  idleOnly: false,
  idleHours: 2,
  hidden: [],
  showHidden: false,
  expanded: [],
  statuses: [],
  editing: null,
  openParents: [],
  openDescriptions: []
})

/** The rows as a tree (subtasks under their parent); without parents, one node per row. */
export const forestOf = (s: State): TreeNode[] => (s.board ? buildForest(s.board.rows) : [])

/** Stores a new board and drops hidden keys whose row (or parent, as derived) is no longer `done`. */
export function receive(s: State, board: Board): State {
  const shown = flatten(buildForest(board.rows)).map((n) => n.row)
  const hidden = board.error ? s.hidden : pruneHidden(s.hidden, shown)
  return { ...s, board, failure: null, hidden }
}

export const hiddenRows = (s: State): Row[] =>
  flatten(forestOf(s))
    .map((n) => n.row)
    .filter((r) => isHidden(r, s.hidden))

/** Fields the text filter can look in, in menu order. */
export const FIELDS = ['client', 'title', 'detail', 'stage', 'description', 'links', 'status', 'priority', 'item'] as const
export type Field = (typeof FIELDS)[number]

// Status and priority match by their name in either language, and by the file's value.
const LABELS = [textsFor('en'), textsFor('es')]

/** What one field of a row says, for the text filter. "title" is a development's; "stage", a stage's. */
function fieldValues(r: Row, field: Field): (string | null)[] {
  switch (field) {
    case 'client': return [r.client]
    case 'title': return r.parent === null ? [r.title, r.originalTitle] : []
    case 'stage': return r.parent !== null ? [r.title, r.originalTitle] : []
    case 'detail': return [r.detail, r.current]
    case 'description': return [r.description]
    case 'links': return r.links.flatMap((l) => [l.title, l.url])
    case 'status': return [r.status, ...LABELS.map((t) => t.status[r.status])]
    case 'priority': return [r.priority, ...LABELS.map((t) => t.priority[r.priority])]
    case 'item': return r.item === null ? [] : [`#${r.item}`]
  }
}

/** The row contains the text in one of the chosen fields (all of them when none is chosen). */
export function rowMatches(r: Row, query: string, fields: readonly Field[] = []): boolean {
  if (!query.trim()) return true
  return matchesQuery((fields.length ? fields : FIELDS).flatMap((f) => fieldValues(r, f)), query)
}

const matchesText = (r: Row, s: State): boolean => rowMatches(r, s.query, s.fields)

/** Rows that match the text themselves or through a parent (a matching parent brings all its stages). */
function textMatches(forest: TreeNode[], s: State): Set<TreeNode> {
  const out = new Set<TreeNode>()
  const walk = (n: TreeNode, inherited: boolean): void => {
    const ok = inherited || matchesText(n.row, s)
    if (ok) out.add(n)
    for (const c of n.children) walk(c, ok)
  }
  for (const n of forest) walk(n, false)
  return out
}

/**
 * Parents opened by the text filter: they do not match (nor does any parent above them), but a stage
 * does. They show unfolded, with only the matching stages, so the match is in sight.
 */
export function openedByQuery(s: State): Set<string> {
  const out = new Set<string>()
  if (!s.query.trim()) return out
  const forest = forestOf(s)
  const matched = textMatches(forest, s)
  const walk = (n: TreeNode): boolean => {
    const below = n.children.map(walk).some(Boolean)
    if (below && !matched.has(n)) out.add(n.row.key)
    return below || matched.has(n)
  }
  for (const n of forest) walk(n)
  return out
}

/**
 * "No movement": a working task (a leaf) whose row has not changed for more than `hours`, in ms
 * since that change, or null. Rows an Orca agent is working on right now (live) are moving.
 */
export function idleMs(r: Row, now: number, hours: number): number | null {
  if (r.status !== 'working' || r.live || !r.updated) return null
  const ms = now - Date.parse(r.updated)
  return Number.isFinite(ms) && ms > hours * 3600000 ? ms : null
}

/** A leaf's own idle time; a parent's, the longest of its working stages. */
export function idleOf(n: TreeNode, now: number, hours: number): number | null {
  const leaves = n.children.length ? flatten(n.children).filter((c) => c.children.length === 0) : [n]
  const times = leaves.map((c) => idleMs(c.row, now, hours)).filter((ms): ms is number => ms !== null)
  return times.length ? Math.max(...times) : null
}

/** Tasks the "No movement" chip would show: after the text filter, without hidden ones. */
export function idleCount(s: State, now: number = Date.now()): number {
  const forest = forestOf(s)
  const hiddenKeys = new Set(flatten(forest).filter((n) => isHidden(n.row, s.hidden)).flatMap((n) => flatten([n]).map((m) => m.own.key)))
  const matched = new Set([...textMatches(forest, s)].map((n) => n.row))
  return leafRows(forest).filter((r) => !hiddenKeys.has(r.key) && matched.has(r) && idleMs(r, now, s.idleHours) !== null).length
}

/** Tasks (rows without stages) per status after the text filter, without hidden ones. */
export function statusCounts(s: State): Record<Status, number> {
  const counts = { working: 0, 'needs-decision': 0, blocked: 0, waiting: 0, done: 0 }
  const forest = forestOf(s)
  const hiddenKeys = new Set(flatten(forest).filter((n) => isHidden(n.row, s.hidden)).flatMap((n) => flatten([n]).map((m) => m.own.key)))
  const matched = new Set([...textMatches(forest, s)].map((n) => n.row))
  for (const r of leafRows(forest)) if (!hiddenKeys.has(r.key) && matched.has(r)) counts[r.status]++
  return counts
}

const sortNodes = (nodes: TreeNode[], sort: Sort): TreeNode[] => {
  const byRow = new Map(nodes.map((n) => [n.row, n]))
  return sortRows(nodes.map((n) => n.row), sort).map((r) => byRow.get(r) as TreeNode)
}

/**
 * Text filter AND status chips, then sorted, at every level. A parent shows when it matches or
 * any of its stages does. When the parent (or its client) matches the text, all its stages show;
 * when only some stages match, only those show. Hidden `done` rows leave the view but still count
 * in the parent's %.
 */
function filterNode(n: TreeNode, s: State, matched: Set<TreeNode>, now: number): TreeNode | null {
  if (isHidden(n.row, s.hidden)) return null
  const self =
    matched.has(n) &&
    (s.statuses.length === 0 || s.statuses.includes(n.row.status)) &&
    (!s.idleOnly || (n.children.length === 0 && idleMs(n.row, now, s.idleHours) !== null))
  const kids = n.children.map((c) => filterNode(c, s, matched, now)).filter((c): c is TreeNode => !!c)
  if (!self && kids.length === 0) return null
  const shown = kids.length > 0 || !self ? kids : n.children.filter((c) => !isHidden(c.row, s.hidden))
  return { ...n, children: sortNodes(shown, s.sort) }
}

export function visibleTree(s: State, now: number = Date.now()): TreeNode[] {
  const forest = forestOf(s)
  const matched = textMatches(forest, s)
  return sortNodes(forest.map((n) => filterNode(n, s, matched, now)).filter((n): n is TreeNode => !!n), s.sort)
}

/** Top-level rows that pass the filters, sorted (stages are under their node). */
export const visibleRows = (s: State): Row[] => visibleTree(s).map((n) => n.row)

/**
 * Brings one row into view (the commitments panel asked): its parents unfold, and the text,
 * status and "no movement" filters clear if they hide it. Null when the row is not in the file.
 */
export function focusRow(s: State, key: string, now: number = Date.now()): State | null {
  const path: TreeNode[] = []
  const find = (nodes: TreeNode[]): boolean =>
    nodes.some((n) => {
      path.push(n)
      if (n.row.key === key || find(n.children)) return true
      path.pop()
      return false
    })
  if (!find(forestOf(s))) return null
  const openParents = [...new Set([...s.openParents, ...path.slice(0, -1).map((n) => n.row.key)])]
  let next: State = { ...s, openParents }
  const shown = (st: State) => flatten(visibleTree(st, now)).some((n) => n.row.key === key)
  if (!shown(next)) next = { ...next, query: '', statuses: [], idleOnly: false }
  return next
}

/** Turns one status chip on or off. */
export const toggleStatus = (s: State, status: Status): State => ({
  ...s,
  statuses: s.statuses.includes(status)
    ? s.statuses.filter((x) => x !== status)
    : STATUSES.filter((x) => x === status || s.statuses.includes(x))
})

/** The status chips, with counters and a "Clear" button when any is on. */
export function renderChips(s: State, t: Texts, now: number = Date.now()): string {
  const counts = statusCounts(s)
  // Shown only when some task has no movement (or the chip is on), so a calm board stays as it was.
  const idle = idleCount(s, now)
  const idleChip =
    idle > 0 || s.idleOnly
      ? `<button type="button" class="chip c-idle" data-action="toggle-idle" aria-pressed="${s.idleOnly}"><span class="dot" aria-hidden="true"></span>${esc(t.idleChip(idle))}</button>`
      : ''
  const chips = STATUSES.map((status) => {
    const on = s.statuses.includes(status)
    return `<button type="button" class="chip c-${status}" data-action="toggle-status" data-status="${status}" aria-pressed="${on}"><span class="dot" aria-hidden="true"></span>${esc(t.status[status])} (${counts[status]})</button>`
  }).join('')
  const clear =
    s.statuses.length > 0 || s.idleOnly
      ? `<button type="button" class="text-button" data-action="clear-statuses">${esc(t.clear)}</button>`
      : ''
  return `<div class="chip-row" role="group" aria-label="${esc(t.statusFilter)}">${chips}${idleChip}${clear}</div>`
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
<div class="tools">${hiddenButton}${renderFieldButton(s, t)}<button type="button" class="icon-button" data-action="toggle-sort" aria-label="${esc(t.sort)}" title="${esc(t.sort)}" aria-expanded="${s.sortMenu}">⇅</button><button type="button" class="icon-button" data-action="refresh" aria-label="${esc(t.refresh)}" title="${esc(t.refresh)}">↻</button></div>`
}

function renderSortMenu(s: State, t: Texts): string {
  const options = SORTS.map(
    (value) =>
      `<label class="option"><input type="radio" name="sort" value="${value}"${value === s.sort ? ' checked' : ''} /> ${esc(t.sorts[value])}</label>`
  ).join('')
  return `<fieldset class="menu" role="radiogroup" aria-label="${esc(t.sort)}"><legend>${esc(t.sort)}</legend>${options}</fieldset>`
}

// A funnel, drawn so it does not depend on the font.
const FUNNEL = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M2 2.5h12l-4.6 5.4v5.6l-2.8-1.4V7.9z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>'

/** The filter's field menu button; a counter shows how many fields are chosen. */
function renderFieldButton(s: State, t: Texts): string {
  const n = s.fields.length
  const label = n ? `${t.filterFields}: ${t.fieldsChosen(n)}` : `${t.filterFields}: ${t.allFields}`
  const badge = n ? `<span class="badge" aria-hidden="true">${n}</span>` : ''
  return `<button type="button" class="icon-button field-button${n ? ' on' : ''}" data-action="toggle-fields" aria-label="${esc(label)}" title="${esc(label)}" aria-expanded="${s.fieldMenu}">${FUNNEL}${badge}</button>`
}

/** Check boxes, several at once; "All fields" clears them. Same look as the sort menu. */
function renderFieldMenu(s: State, t: Texts): string {
  const options = FIELDS.map(
    (f) => `<label class="option"><input type="checkbox" name="field" value="${f}"${s.fields.includes(f) ? ' checked' : ''} /> ${esc(t.fieldNames[f])}</label>`
  ).join('')
  const all = `<button type="button" class="text-button all-fields" data-action="clear-fields" aria-pressed="${s.fields.length === 0}">${esc(t.allFields)}</button>`
  return `<fieldset class="menu" aria-label="${esc(t.filterFields)}"><legend>${esc(t.filterFields)}</legend>${all}${options}</fieldset>`
}

/** The text box's placeholder: the chosen fields, or the usual text. */
export const filterPlaceholder = (s: State, t: Texts): string =>
  s.fields.length ? t.filterIn(FIELDS.filter((f) => s.fields.includes(f)).map((f) => t.fieldNames[f].toLowerCase())) : t.filterAll

/** Turns one field on or off, keeping menu order. */
export function toggleField(s: State, field: Field): State {
  const on = s.fields.includes(field)
  return { ...s, fields: FIELDS.filter((f) => (f === field ? !on : s.fields.includes(f))) }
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

/** The status label. `needs-decision` is a dot and text like Orca's; with an item it is a button. */
function renderStatus(r: Row, t: Texts, more = 0): string {
  const name = esc(t.status[r.status]) + (more > 0 ? ` +${more}` : '')
  const live = r.live ? ` <span class="live">${esc(t.live)}</span>` : ''
  if (r.status === 'needs-decision') {
    // The related item number, if any, shows as text beside it.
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

function renderDetail(r: Row, t: Texts, expanded: boolean, now: number, treeLinks?: TreeLink[]): string {
  const age = renderAge(r, t, now)
  const links: TreeLink[] = treeLinks ?? r.links.map((l) => ({ ...l, from: null }))
  const inherited = links.filter((l) => l.from !== null).length
  if (links.length === 0) {
    const sep = r.detail && age ? ' · ' : ''
    return r.detail || age ? `<p class="detail">${esc(r.detail)}${sep}${age}</p>` : ''
  }
  const key = keyOf(r)
  const id = linksId(key)
  const own = links.length - inherited
  const count = !inherited ? t.links(links.length) : own ? t.linksCount(links.length, own) : t.linksFromStages(links.length)
  const label = r.detail ? esc(r.detail) + (inherited ? ` <span class="muted">· ${esc(count)}</span>` : '') : esc(count)
  const toggle = `<button type="button" class="detail detail-toggle" data-action="toggle-links" data-key="${esc(encodeKey(key))}" aria-expanded="${expanded}" aria-controls="${id}"><span class="arrow" aria-hidden="true">${expanded ? '▾' : '▸'}</span><span class="detail-text">${label}</span></button>`
  const items = links
    .map(
      (l) =>
        `<li><button type="button" class="link" data-action="open-link" data-url="${esc(l.url)}" title="${esc(l.url)}" aria-label="${esc(t.openLink(l.title))}">${esc(l.title)}</button>${l.from !== null ? ` <span class="from muted">${esc(t.inheritedFrom(l.from))}</span>` : ''}</li>`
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
function renderPriority(r: Row, t: Texts, derived = false): string {
  if (derived) {
    return `<span class="prio pr-${r.priority}"><span class="prio-mark" aria-hidden="true">${PRIORITY_MARK[r.priority]}</span><span class="prio-derived" title="${esc(t.priorityDerived)}">${esc(t.priority[r.priority])}</span></span>`
  }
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

/** "Held up by Ana · 3 d late": open commitments on this development; opens the commitments panel. */
function renderBlocked(r: Row, t: Texts): string {
  const b = r.blockedBy
  if (!b) return ''
  const late = b.late !== null
  const when = b.delay === null ? t.noDeadline : b.late ? t.lateBy(b.late) : t.onTime
  const label = esc(t.openCommitments(b.person))
  return `<button type="button" class="blocked${late ? ' late' : ''}" data-action="open-commitments" data-person="${esc(b.person)}" title="${label}" aria-label="${esc(t.blockedBy(b.person, when, b.count - 1))}. ${label}">${esc(t.blockedBy(b.person, when, b.count - 1))}</button>`
}

/** "Held up by" and the planned date go on their own line, so the status line keeps its shape. */
const flags = (html: string): string => (html ? `<div class="row-flags">${html}</div>` : '')

/** Short id for a parent's stage list. */
const childrenId = (key: string): string => linksId(key).replace('links-', 'stages-')

/** "3 of 5 stages done · 49 waiting": how a parent's direct stages stand. */
function renderStageSummary(n: TreeNode, t: Texts): string {
  const st = n.childStats
  if (!st) return ''
  const parts = [t.stagesDone(st.done, st.total)]
  for (const status of SEVERITY) {
    if (status !== 'done' && st.byStatus[status] > 0) parts.push(`${st.byStatus[status]} ${t.status[status].toLowerCase()}`)
  }
  return `<span class="stage-summary">${esc(parts.join(' · '))}</span>`
}

/**
 * What is being done now, only while the card says "Working". A leaf shows its own `ahora`; a
 * parent its own, else the first working stage's, with "+N" for the other working stages that
 * have one. An `ahora` left on a row that is no longer working never shows.
 */
export function currentOf(n: TreeNode): { text: string; stage: string | null; more: number } | null {
  if (n.row.status !== 'working') return null
  if (n.own.current && n.own.status === 'working') return { text: n.own.current, stage: null, more: 0 }
  const working = flatten(n.children)
    .filter((c) => c.children.length === 0 && c.row.status === 'working' && c.row.current)
    .map((c) => c.row)
  return working.length ? { text: working[0].current as string, stage: working[0].title, more: working.length - 1 } : null
}

function renderCurrent(n: TreeNode, t: Texts): string {
  const c = currentOf(n)
  if (!c) return ''
  const full = c.stage ? t.currentInStage(c.stage, c.text) : c.text
  const more = c.more > 0 ? `<span class="current-more" aria-hidden="true">${esc(t.moreStages(c.more))}</span>` : ''
  // A parent shows only the stage's text, like a task without stages; the stage name stays in
  // the tooltip and the label ("<stage>: <ahora>").
  const label = `${t.current}: ${full}${c.more > 0 ? ` (${t.moreStages(c.more)})` : ''}`
  // Focusable, so the whole text shows (unwrapped) on focus too, not only on hover.
  return `<span class="current" tabindex="0" title="${esc(full)}" aria-label="${esc(label)}"><span class="current-sep" aria-hidden="true">·</span><span class="current-text" aria-hidden="true">${esc(c.text)}</span>${more}</span>`
}

/** "No movement for 3 h", amber, beside the status line. */
function renderIdle(n: TreeNode, s: State, t: Texts, now: number): string {
  const ms = idleOf(n, now, s.idleHours)
  if (ms === null) return ''
  const min = Math.floor(ms / 60000)
  const amount = min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} d`
  return `<span class="idle" title="${esc(t.idleHint(s.idleHours))}">${esc(t.idleFor(amount))}</span>`
}

/** "due 24/12", red when the planned date passed and the row is not done. */
function renderDue(r: Row, t: Texts, now: number): string {
  if (!r.due) return ''
  const [, m, d] = r.due.split('-').map(Number)
  const today = new Date(now)
  const p = (n: number) => String(n).padStart(2, '0')
  const late = r.status !== 'done' && r.due < `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}`
  return `<span class="due${late ? ' late' : ''}"${late ? ` title="${esc(t.dueLate)}"` : ''}>${esc(t.dueOn(d, m))}</span>`
}

/** The optional Markdown description: folded behind a toggle, rendered safely when open. */
function renderDescription(r: Row, s: State, t: Texts): string {
  if (!r.description) return ''
  const open = s.openDescriptions.includes(r.key)
  const id = childrenId(r.key).replace('stages-', 'desc-')
  const body = open ? renderMarkdown(r.description, t.openLink) : ''
  return `<div class="description"><button type="button" class="detail-toggle desc-toggle" data-action="toggle-description" data-key="${esc(encodeKey(r.key))}" aria-expanded="${open}" aria-controls="${id}"><span class="arrow" aria-hidden="true">${open ? '▾' : '▸'}</span><span class="detail-text">${esc(t.description)}</span></button><div class="md" id="${id}" role="region" aria-label="${esc(t.descriptionOf(r.title))}"${open ? '' : ' hidden'}>${body}</div></div>`
}

/** A card. For a parent: derived values, a stage summary and its stages when open. */
function renderNode(n: TreeNode, s: State, t: Texts, withClient: boolean, now: number, opened: Set<string>): string {
  const r = n.row
  const parent = n.children.length > 0 || n.childStats !== null
  const expanded = s.expanded.includes(keyOf(r))
  const heading = renderTitle(r, t, s.editing === r.key)
  const client = withClient ? `<span class="muted client">${esc(r.client || t.noClient)}</span>` : ''
  const item = r.status === 'needs-decision' && r.item !== null ? `<span class="muted">${esc(t.item(r.item))}</span>` : ''
  const hide = renderPriority(r, t, parent) + (
    r.status === 'done'
      ? `<button type="button" class="hide-button" data-action="hide" data-key="${esc(encodeKey(keyOf(r)))}" aria-label="${esc(t.hideRow(r.title))}"><span aria-hidden="true">✓</span> ${esc(t.hide)}</button>`
      : '')
  const detail = renderDetail(r, t, expanded, now, n.links) + renderDescription(r, s, t)
  const pctTitle = parent ? ` title="${esc(t.progressDerived)}"` : ''
  let stages = ''
  if (parent && n.childStats) {
    const open = s.openParents.includes(r.key) || opened.has(r.key)
    const id = childrenId(r.key)
    const toggle = `<button type="button" class="stages-toggle" data-action="toggle-stages" data-key="${esc(encodeKey(r.key))}" aria-expanded="${open}" aria-controls="${id}"><span class="arrow" aria-hidden="true">${open ? '▾' : '▸'}</span>${esc(t.stages(n.childStats.total))}</button>`
    const own = n.ownWork
      ? `<li class="row virtual" data-status="${n.own.status}"><div class="row-head"><span class="row-title muted">${esc(t.ownWork)}</span><span class="pct p-${n.own.status}">${n.own.progress}%</span></div><progress class="bar b-${n.own.status}" max="100" value="${n.own.progress}" aria-label="${esc(t.progressOf(t.ownWork))}"></progress></li>`
      : ''
    const kids = open ? own + n.children.map((c) => renderNode(c, s, t, false, now, opened)).join('') : ''
    // Opened by the filter with stages left out: say so, not the summary of all of them.
    const summary = opened.has(r.key) && n.children.length < n.childStats.total
      ? `<span class="muted">${esc(t.stagesMatching(n.children.length, n.childStats.total))}</span>`
      : renderStageSummary(n, t)
    stages = `<div class="stage-line">${toggle}${summary}</div><ul class="rows stages" id="${id}" aria-label="${esc(t.showStages(r.title))}"${open ? '' : ' hidden'}>${kids}</ul>`
  }
  return `<li class="row${parent ? ' parent' : ''}" data-status="${r.status}" data-priority="${r.priority}" data-row="${esc(encodeKey(r.key))}">
<div class="row-head">${heading}<span class="pct p-${r.status}"${pctTitle}>${r.progress}%</span></div>
${client}<div class="row-meta"><span class="status-line">${renderStatus(r, t, n.needs.length - 1)}${renderCurrent(n, t)}</span>${renderIdle(n, s, t, now)}${item}${hide}</div>${flags(renderBlocked(r, t) + renderDue(r, t, now))}
<progress class="bar b-${r.status}" max="100" value="${r.progress}" aria-label="${esc(t.progressOf(r.title))}"></progress>
${detail}${stages}</li>`
}

function byClient(nodes: readonly TreeNode[]): [string, TreeNode[]][] {
  const groups = new Map<string, TreeNode[]>()
  for (const n of nodes) groups.set(n.row.client, [...(groups.get(n.row.client) ?? []), n])
  return [...groups]
}

/** Everything below the filter: menus, errors, states and the rows. */
export function renderBody(s: State, t: Texts, now: number = Date.now()): string {
  const parts: string[] = []
  if (s.fieldMenu) parts.push(renderFieldMenu(s, t))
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
    const rows = visibleTree(s, now)
    const opened = openedByQuery(s)
    if (rows.length === 0) {
      const q = s.query.trim()
      parts.push(`<p class="muted">${esc(q ? t.noMatch(q) : t.noMatchFilters)}</p>`)
    } else if (s.sort !== 'client') {
      parts.push(`<ul class="rows" aria-label="${esc(t.developments)}">${rows.map((n) => renderNode(n, s, t, true, now, opened)).join('')}</ul>`)
    } else {
      for (const [client, group] of byClient(rows)) {
        const name = esc(client || t.noClient)
        parts.push(`<section class="group"><h2>${name}</h2><ul class="rows" aria-label="${name}">${group.map((n) => renderNode(n, s, t, false, now, opened)).join('')}</ul></section>`)
      }
    }
  }
  if (b && b.omitted > 0) parts.push(`<p class="muted omitted">${esc(t.omitted(b.omitted))}</p>`)
  return parts.join('\n')
}
