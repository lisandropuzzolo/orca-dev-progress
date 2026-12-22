// Wires the HTML panel to the DOM and to Orca. Rendering lives in src/panel-model.ts.
import { safeUrl } from './data'
import { textsFor } from './i18n'
import {
  decodeKey,
  FIELDS,
  filterPlaceholder,
  focusRow,
  initialState,
  receive,
  renderBody,
  renderChips,
  renderTop,
  showsFilter,
  toggleField,
  toggleStatus,
  type Failure,
  type Field,
  type State
} from './panel-model'
import { cleanOwnerTitle, PRIORITIES, STATUSES } from './data'
import type { Board, Priority, Status } from './protocol'
import { SORTS, type Sort } from './view'
import { PROGRESS_VIEW, progressView, readView, restoreProgressView, viewSaver } from './view-state'

const t = textsFor(orca.locale)
document.documentElement.lang = orca.locale

const top = document.getElementById('top') as HTMLElement
const body = document.getElementById('body') as HTMLElement
const filter = document.getElementById('filter') as HTMLInputElement
const chips = document.getElementById('chips') as HTMLElement
filter.setAttribute('aria-label', t.filter)

let state: State = initialState()

function draw(): void {
  top.innerHTML = renderTop(state, t)
  filter.placeholder = filterPlaceholder(state, t)
  body.innerHTML = renderBody(state, t)
  filter.hidden = !showsFilter(state)
  chips.hidden = filter.hidden
  chips.innerHTML = chips.hidden ? '' : renderChips(state, t)
}

// The view (filter, chips, sort, what is open) is shared by every bot: Orca mounts this panel
// again when the person switches bots, and it comes back from the plugin's storage.
const saver = viewSaver(orca.storage, PROGRESS_VIEW)
let restored = false

function setState(next: State): void {
  state = next
  draw()
  if (restored) saver.save(progressView(state))
}

/** A saved view: the panel's state and the text box follow it. */
function applyView(saved: unknown): void {
  const next = restoreProgressView(state, saved)
  saver.seen(progressView(next))
  setState(next)
  filter.value = state.query
}

const fail = (failure: Failure): void => setState({ ...state, failure })
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Hidden rows survive restarts in the plugin's storage. */
function saveHidden(): void {
  void orca.storage.set('hidden', state.hidden).catch(() => undefined)
}

function onBoard(board: Board): void {
  const before = state.hidden.length
  setState(receive(state, board))
  if (state.hidden.length !== before) saveHidden()
}

async function load(): Promise<void> {
  try {
    onBoard(await orca.plugin.request('progress.list'))
  } catch (e) {
    fail({ kind: 'load', message: message(e) })
  }
}

async function openWorkspace(workspaceId: string): Promise<void> {
  try {
    await orca.plugin.request('progress.open', { workspaceId })
  } catch (e) {
    fail({ kind: 'open-workspace', message: message(e) })
  }
}

/** Opens an http(s) link in the browser. Runs inside the click: openExternal needs the gesture. */
function openLink(value: string): void {
  const url = safeUrl(value)
  if (!url) return
  if (!orca.shell) {
    fail({ kind: 'open-link', message: 'not available here' })
    return
  }
  orca.shell.openExternal(url).catch((e: unknown) => fail({ kind: 'open-link', message: message(e) }))
}

// ---- title editing ---------------------------------------------------------------------------

/** A single click on a title opens the workspace after this delay, so a double-click can edit. */
const DOUBLE_CLICK_MS = 250
let pendingOpen: ReturnType<typeof setTimeout> | null = null

function cancelPendingOpen(): void {
  if (pendingOpen) clearTimeout(pendingOpen)
  pendingOpen = null
}

const byEditKey = (selector: string, key: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`${selector}[data-edit-key="${CSS.escape(encodeURIComponent(key))}"]`)

function startEdit(key: string): void {
  cancelPendingOpen()
  setState({ ...state, editing: key })
  const input = byEditKey('.title-input', key) as HTMLInputElement | null
  input?.focus()
  input?.select()
}

function endEdit(key: string, save: boolean, value: string): void {
  if (state.editing !== key) return
  setState({ ...state, editing: null })
  byEditKey('.row-title', key)?.focus()
  if (!save) return
  const row = state.board?.rows.find((r) => r.key === key)
  const original = row ? row.originalTitle ?? row.title : ''
  const shown = row?.title ?? ''
  const title = cleanOwnerTitle(value)
  if (title === shown) return
  void setTitle(key, !title || title === original ? null : title)
}

async function setTitle(key: string, title: string | null): Promise<void> {
  try {
    await orca.plugin.request('progress.setTitle', { key, title })
  } catch (e) {
    fail({ kind: 'set-title', message: message(e) })
  }
}

document.addEventListener('dblclick', (event) => {
  const title = (event.target as Element | null)?.closest<HTMLElement>('.row-title[data-edit-key]')
  if (!title?.dataset.editKey) return
  event.preventDefault()
  startEdit(decodeKey(title.dataset.editKey))
})

document.addEventListener('keydown', (event) => {
  const el = event.target as HTMLElement
  if (el.classList.contains('title-input') && el.dataset.editKey) {
    if (event.key === 'Enter') {
      event.preventDefault()
      endEdit(decodeKey(el.dataset.editKey), true, (el as HTMLInputElement).value)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      endEdit(decodeKey(el.dataset.editKey), false, '')
    }
  } else if (event.key === 'F2' && el.classList.contains('row-title') && el.dataset.editKey) {
    event.preventDefault()
    startEdit(decodeKey(el.dataset.editKey))
  }
})

document.addEventListener('focusout', (event) => {
  const el = event.target as HTMLElement
  if (el.classList.contains('title-input') && el.dataset.editKey) {
    endEdit(decodeKey(el.dataset.editKey), true, (el as HTMLInputElement).value)
  }
})

document.addEventListener('click', (event) => {
  const el = (event.target as Element | null)?.closest<HTMLElement>('[data-action]')
  if (!el) return
  const { action, ws, item, key, url } = el.dataset
  if (action === 'open-workspace' && ws) {
    // Keyboard presses (detail 0) open now; a mouse click waits to see if it is a double-click.
    cancelPendingOpen()
    if (event.detail === 0) void openWorkspace(ws)
    else if (event.detail === 1) pendingOpen = setTimeout(() => void openWorkspace(ws), DOUBLE_CLICK_MS)
    return
  }
  if (action === 'edit-title' && el.dataset.editKey) {
    startEdit(decodeKey(el.dataset.editKey))
    return
  }
  if (action === 'toggle-description' && key) {
    const k = decodeKey(key)
    const openDescriptions = state.openDescriptions.includes(k) ? state.openDescriptions.filter((p) => p !== k) : [...state.openDescriptions, k]
    setState({ ...state, openDescriptions })
    document.querySelector<HTMLElement>(`[data-action="toggle-description"][data-key="${CSS.escape(key)}"]`)?.focus()
    return
  }
  if (action === 'toggle-stages' && key) {
    const k = decodeKey(key)
    const openParents = state.openParents.includes(k) ? state.openParents.filter((p) => p !== k) : [...state.openParents, k]
    setState({ ...state, openParents })
    document.querySelector<HTMLElement>(`[data-action="toggle-stages"][data-key="${CSS.escape(key)}"]`)?.focus()
    return
  }
  if (action === 'open-commitments' && el.dataset.person) {
    void orca.plugin.request('commitments.focus', { person: el.dataset.person }).catch((e: unknown) =>
      fail({ kind: 'load', message: message(e) })
    )
    return
  }
  if (action === 'open-link' && url) openLink(url)
  else if (action === 'toggle-links' && key) {
    const k = decodeKey(key)
    const expanded = state.expanded.includes(k) ? state.expanded.filter((e) => e !== k) : [...state.expanded, k]
    setState({ ...state, expanded })
    // Redrawing replaces the button: give focus back to the new one.
    document.querySelector<HTMLElement>(`[data-action="toggle-links"][data-key="${CSS.escape(key)}"]`)?.focus()
  } else if (action === 'toggle-status' && STATUSES.includes(el.dataset.status as Status)) {
    setState(toggleStatus(state, el.dataset.status as Status))
    document.querySelector<HTMLElement>(`[data-action="toggle-status"][data-status="${el.dataset.status}"]`)?.focus()
  } else if (action === 'toggle-idle') {
    setState({ ...state, idleOnly: !state.idleOnly })
    document.querySelector<HTMLElement>('[data-action="toggle-idle"]')?.focus()
  } else if (action === 'clear-statuses') {
    setState({ ...state, statuses: [], idleOnly: false })
    filter.focus()
  } else if (action === 'refresh') void load()
  else if (action === 'toggle-sort') setState({ ...state, sortMenu: !state.sortMenu, fieldMenu: false })
  else if (action === 'toggle-fields') setState({ ...state, fieldMenu: !state.fieldMenu, sortMenu: false })
  else if (action === 'clear-fields') {
    setState({ ...state, fields: [] })
  }
  else if (action === 'toggle-hidden') setState({ ...state, showHidden: !state.showHidden })
  else if (action === 'hide' && key) {
    setState({ ...state, hidden: [...state.hidden, decodeKey(key)] })
    saveHidden()
  } else if (action === 'unhide' && key) {
    const k = decodeKey(key)
    setState({ ...state, hidden: state.hidden.filter((h) => h !== k) })
    saveHidden()
  }
})

async function setPriority(key: string, value: string): Promise<void> {
  const priority = (PRIORITIES as readonly string[]).includes(value) ? (value as Priority) : null
  try {
    await orca.plugin.request('progress.setPriority', { key, priority })
  } catch (e) {
    fail({ kind: 'set-priority', message: message(e) })
  }
}

document.addEventListener('change', (event) => {
  const input = event.target as HTMLInputElement
  if (input.classList.contains('prio-select') && input.dataset.key) {
    void setPriority(decodeKey(input.dataset.key), input.value)
    return
  }
  if (input.name === 'field' && (FIELDS as readonly string[]).includes(input.value)) {
    // The menu stays open: several fields at once.
    setState(toggleField(state, input.value as Field))
    document.querySelector<HTMLInputElement>(`input[name="field"][value="${input.value}"]`)?.focus()
    return
  }
  if (input.name !== 'sort' || !(SORTS as readonly string[]).includes(input.value)) return
  setState({ ...state, sort: input.value as Sort, sortMenu: false })
})

filter.addEventListener('input', () => setState({ ...state, query: filter.value }))

orca.plugin.on('progress.changed', onBoard)

// Another panel (another bot's) changed the view: follow it, unless it is this panel's own write.
// While the person types here, the text box keeps what they type.
orca.storage.onDidChange(({ key }) => {
  if (key === 'progress.focus' && restored) void applyFocus()
  if (key !== PROGRESS_VIEW || !restored) return
  void orca.storage.get(PROGRESS_VIEW).then((saved) => {
    if (!saved || saver.isOwn(saved)) return
    const typing = document.activeElement === filter
    applyView(typing ? { ...(saved as object), query: state.query } : saved)
  }).catch(() => undefined)
})
/**
 * The commitments panel asks to show a development: the worker stores its key and Orca opens this
 * panel. Each request applies once (a later mount keeps the view the person left).
 */
async function applyFocus(): Promise<void> {
  const focus = (await orca.storage.get('progress.focus').catch(() => null)) as { key?: unknown; at?: unknown } | null
  const at = typeof focus?.at === 'number' ? focus.at : 0
  const seen = await orca.storage.get('progress.focusSeen').catch(() => null)
  if (typeof seen === 'number' && at <= seen) return
  void orca.storage.set('progress.focusSeen', at).catch(() => undefined)
  if (!focus || typeof focus.key !== 'string') return
  const next = focusRow(state, focus.key)
  if (!next) return
  setState(next)
  filter.value = state.query
  const li = document.querySelector<HTMLElement>(`li[data-row="${CSS.escape(encodeURIComponent(focus.key))}"]`)
  if (!li) return
  li.scrollIntoView({ block: 'center', behavior: 'smooth' })
  li.classList.add('flash')
  setTimeout(() => li.classList.add('fading'), 600)
  setTimeout(() => li.classList.remove('flash', 'fading'), 2200)
}

// "No movement after (hours)" comes from the plugin's settings and follows changes.
const idleHoursOf = (v: unknown): number => (typeof v === 'number' && v > 0 ? v : 2)
orca.settings.onDidChange(({ key }) => {
  if (key !== 'idleHours') return
  void orca.settings.get('idleHours').then((v) => setState({ ...state, idleHours: idleHoursOf(v) })).catch(() => undefined)
})
// Ages and "no movement" depend on the clock: redraw every minute, unless a title is being edited.
setInterval(() => {
  if (state.editing === null) draw()
}, 60000)

// Going away (bot switch, panel closed): write what is pending now, not after the debounce.
addEventListener('pagehide', () => void saver.flush())
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void saver.flush()
})

async function start(): Promise<void> {
  draw()
  // The worker words the status bar item in Orca's language, which only the panel knows.
  void orca.storage.set('locale', orca.locale).catch(() => undefined)
  // Without storage the panel still works; the choices just do not persist.
  const [view, hidden] = await Promise.all([
    readView(orca.storage, PROGRESS_VIEW, { sort: 'sort', fields: 'fields', statuses: 'statuses' }),
    orca.storage.get('hidden').catch(() => null)
  ])
  if (Array.isArray(hidden)) state = { ...state, hidden: hidden.filter((h): h is string => typeof h === 'string') }
  state = { ...state, idleHours: idleHoursOf(await orca.settings.get('idleHours').catch(() => null)) }
  applyView(view)
  restored = true
  await load()
  await applyFocus()
}

void start()
