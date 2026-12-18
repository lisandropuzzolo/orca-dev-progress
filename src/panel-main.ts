// Wires the HTML panel to the DOM and to Orca. Rendering lives in src/panel-model.ts.
import { safeUrl } from './data'
import { textsFor } from './i18n'
import {
  decodeKey,
  initialState,
  receive,
  renderBody,
  renderChips,
  renderTop,
  showsFilter,
  toggleStatus,
  type Failure,
  type State
} from './panel-model'
import { cleanOwnerTitle, PRIORITIES, STATUSES } from './data'
import type { Board, Priority, Status } from './protocol'
import { SORTS, type Sort } from './view'

const t = textsFor(orca.locale)
document.documentElement.lang = orca.locale

const top = document.getElementById('top') as HTMLElement
const body = document.getElementById('body') as HTMLElement
const filter = document.getElementById('filter') as HTMLInputElement
const chips = document.getElementById('chips') as HTMLElement
filter.placeholder = t.filterPlaceholder
filter.setAttribute('aria-label', t.filter)

let state: State = initialState()

function draw(): void {
  top.innerHTML = renderTop(state, t)
  body.innerHTML = renderBody(state, t)
  filter.hidden = !showsFilter(state)
  chips.hidden = filter.hidden
  chips.innerHTML = chips.hidden ? '' : renderChips(state, t)
}

function saveStatuses(): void {
  void orca.storage.set('statuses', state.statuses)
}

function setState(next: State): void {
  state = next
  draw()
}

const fail = (failure: Failure): void => setState({ ...state, failure })
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Sort and hidden rows survive restarts in the plugin's storage. */
function saveHidden(): void {
  void orca.storage.set('hidden', state.hidden)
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
  const { action, ws, key, url } = el.dataset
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
  if (action === 'open-link' && url) openLink(url)
  else if (action === 'toggle-links' && key) {
    const k = decodeKey(key)
    const expanded = state.expanded.includes(k) ? state.expanded.filter((e) => e !== k) : [...state.expanded, k]
    setState({ ...state, expanded })
    // Redrawing replaces the button: give focus back to the new one.
    document.querySelector<HTMLElement>(`[data-action="toggle-links"][data-key="${CSS.escape(key)}"]`)?.focus()
  } else if (action === 'toggle-status' && STATUSES.includes(el.dataset.status as Status)) {
    setState(toggleStatus(state, el.dataset.status as Status))
    saveStatuses()
    document.querySelector<HTMLElement>(`[data-action="toggle-status"][data-status="${el.dataset.status}"]`)?.focus()
  } else if (action === 'clear-statuses') {
    setState({ ...state, statuses: [] })
    saveStatuses()
    filter.focus()
  } else if (action === 'refresh') void load()
  else if (action === 'toggle-sort') setState({ ...state, sortMenu: !state.sortMenu })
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
  if (input.name !== 'sort' || !(SORTS as readonly string[]).includes(input.value)) return
  setState({ ...state, sort: input.value as Sort, sortMenu: false })
  void orca.storage.set('sort', state.sort)
})

filter.addEventListener('input', () => setState({ ...state, query: filter.value }))

orca.plugin.on('progress.changed', onBoard)

async function start(): Promise<void> {
  draw()
  // The worker words the status bar item in Orca's language, which only the panel knows.
  void orca.storage.set('locale', orca.locale).catch(() => undefined)
  try {
    const [sort, hidden, statuses] = await Promise.all([
      orca.storage.get('sort'),
      orca.storage.get('hidden'),
      orca.storage.get('statuses')
    ])
    setState({
      ...state,
      sort: (SORTS as readonly unknown[]).includes(sort) ? (sort as Sort) : state.sort,
      hidden: Array.isArray(hidden) ? hidden.filter((h): h is string => typeof h === 'string') : state.hidden,
      statuses: Array.isArray(statuses) ? STATUSES.filter((x) => statuses.includes(x)) : state.statuses
    })
  } catch {
    // Without storage the panel still works; the choices just do not persist.
  }
  await load()
}

void start()
