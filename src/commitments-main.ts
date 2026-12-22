// Wires the "Compromisos de otros" panel to the DOM and to Orca. Rendering: src/commitments-model.ts.
import { personKey, type CommitmentsBoard } from './commitments'
import { safeUrl } from './data'
import { CSORTS, initialCState, keepKnownCollapsed, renderCommitments, renderFilters, type CSort, type CState } from './commitments-model'
import { textsFor } from './i18n'
import { esc } from './panel-model'
import './protocol'
import { COMMITMENTS_VIEW, commitmentsView, readView, restoreCommitmentsView, viewSaver } from './view-state'

const t = textsFor(orca.locale)
document.documentElement.lang = orca.locale
document.title = t.cTitle

const top = document.getElementById('top') as HTMLElement
const filters = document.getElementById('filters') as HTMLElement
// Outside the redrawn parts, so typing keeps the focus and the caret.
const search = document.getElementById('cfilter') as HTMLInputElement
search.placeholder = t.cFilterPlaceholder
search.setAttribute('aria-label', t.cFilter)
search.addEventListener('input', () => setState({ ...state, query: search.value }))
const body = document.getElementById('body') as HTMLElement
let state: CState = initialCState()

const now = (): number => Date.now()
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

function draw(): void {
  top.innerHTML = `<h1>${esc(t.cTitle)}</h1><div class="tools"><button type="button" class="icon-button" data-action="toggle-sort" aria-label="${esc(`${t.cSort}: ${t.cSorts[state.sort]}`)}" title="${esc(`${t.cSort}: ${t.cSorts[state.sort]}`)}" aria-expanded="${state.sortMenu}">⇅</button><button type="button" class="icon-button" data-action="refresh" aria-label="${esc(t.refresh)}" title="${esc(t.refresh)}">↻</button></div>`
  filters.innerHTML = renderFilters(state, t, now())
  body.innerHTML = renderCommitments(state, t, now(), orca.locale)
}

// The view is shared by every bot; Orca mounts this panel again on a bot switch.
const saver = viewSaver(orca.storage, COMMITMENTS_VIEW)
let restored = false

function setState(next: CState): void {
  state = next
  draw()
  if (restored) saver.save(commitmentsView(state))
}

function applyView(saved: unknown): void {
  const next = restoreCommitmentsView(state, saved)
  saver.seen(commitmentsView(next))
  setState(next)
  search.value = state.query
}

/** A new board; folded people that left the file are forgotten (and storage follows). */
function receive(board: CommitmentsBoard): void {
  const collapsed = keepKnownCollapsed(state.collapsed, board)
  setState({ ...state, board, failure: null, collapsed })
}

async function load(): Promise<void> {
  try {
    receive(await orca.plugin.request('commitments.list'))
  } catch (e) {
    setState({ ...state, failure: t.loadFailed(message(e)) })
  }
}

/**
 * The progress panel asks to show one person: it stores the name and Orca opens this panel. Each
 * request applies once: a later mount (another bot) keeps the view the person left.
 */
async function applyFocus(): Promise<void> {
  const focus = (await orca.storage.get('commitments.focus').catch(() => null)) as { person?: unknown; at?: unknown } | null
  const at = typeof focus?.at === 'number' ? focus.at : 0
  const seen = await orca.storage.get('commitments.focusSeen').catch(() => null)
  if (typeof seen === 'number' && at <= seen) return
  void orca.storage.set('commitments.focusSeen', at).catch(() => undefined)
  if (focus && typeof focus.person === 'string') {
    // Coming from a development card: show that person, unfolded.
    const key = personKey(focus.person)
    setState({ ...state, person: key, overdue: false, blocking: false, collapsed: state.collapsed.filter((k) => k !== key) })
  }
}

document.addEventListener('click', (event) => {
  const el = (event.target as Element | null)?.closest<HTMLElement>('[data-action]')
  const action = el?.dataset.action
  if (action === 'open-link' && el?.dataset.url) {
    // Runs inside the click: openExternal needs the gesture. Only http(s) ever opens.
    const url = safeUrl(el.dataset.url)
    if (url && orca.shell) {
      orca.shell.openExternal(url).catch((e: unknown) => setState({ ...state, failure: t.openLinkFailed(message(e)) }))
    }
    return
  }
  const lists = { 'toggle-links': 'openLinks', 'toggle-asks': 'openAsks', 'toggle-notes': 'openNotes', 'toggle-responses': 'openResponses' } as const
  if (action && action in lists && el?.dataset.id) {
    const id = el.dataset.id
    const key = lists[action as keyof typeof lists]
    const open = state[key].includes(id) ? state[key].filter((x) => x !== id) : [...state[key], id]
    setState({ ...state, [key]: open })
    document.querySelector<HTMLElement>(`[data-action="${action}"][data-id="${CSS.escape(id)}"]`)?.focus()
    return
  }
  if (action === 'open-development' && el?.dataset.key) {
    orca.plugin.request('progress.focus', { key: el.dataset.key }).catch((e: unknown) => setState({ ...state, failure: t.loadFailed(message(e)) }))
    return
  }
  if (action === 'refresh') void load()
  else if (action === 'toggle-overdue') setState({ ...state, overdue: !state.overdue })
  else if (action === 'toggle-blocking') setState({ ...state, blocking: !state.blocking })
  else if (action === 'toggle-done') setState({ ...state, showDone: !state.showDone })
  else if (action === 'toggle-sort') setState({ ...state, sortMenu: !state.sortMenu })
  else if (action === 'toggle-person' && el?.dataset.person) {
    const key = el.dataset.person
    const collapsed = state.collapsed.includes(key) ? state.collapsed.filter((k) => k !== key) : [...state.collapsed, key]
    setState({ ...state, collapsed })
    document.querySelector<HTMLElement>(`[data-action="toggle-person"][data-person="${CSS.escape(key)}"]`)?.focus()
  }
})

document.addEventListener('change', (event) => {
  const el = event.target as HTMLInputElement | HTMLSelectElement
  if ((el as HTMLInputElement).name === 'csort' && (CSORTS as readonly string[]).includes(el.value)) {
    setState({ ...state, sort: el.value as CSort, sortMenu: false })
    return
  }
  if (el.classList.contains('person')) {
    setState({ ...state, person: el.value })
    return
  }
  if (el.classList.contains('req-input') && el.dataset.id) {
    const value = Number(el.value)
    if (!Number.isInteger(value) || value < 1 || value > 999) return
    // Back to the file's number removes the correction.
    const count = value === Number(el.dataset.file) ? null : value
    orca.plugin.request('commitments.setRequests', { id: el.dataset.id, count }).catch((e: unknown) => {
      setState({ ...state, failure: t.cSetRequestsFailed(message(e)) })
    })
  }
})

// A redraw while the owner types a count would drop the field: wait until it loses focus.
let pendingBoard: CommitmentsBoard | null = null
orca.plugin.on('commitments.changed', (board: CommitmentsBoard) => {
  if ((document.activeElement as HTMLElement | null)?.classList.contains('req-input')) pendingBoard = board
  else receive(board)
})
document.addEventListener('focusout', (event) => {
  if (!(event.target as HTMLElement).classList.contains('req-input') || !pendingBoard) return
  const board = pendingBoard
  pendingBoard = null
  setTimeout(() => receive(board), 0)
})
orca.storage.onDidChange(({ key }) => {
  if (key === 'commitments.focus') void applyFocus()
  // Another bot's panel changed the view: follow it (not this panel's own write, nor what is being typed).
  if (key === COMMITMENTS_VIEW && restored) {
    void orca.storage.get(COMMITMENTS_VIEW).then((saved) => {
      if (!saved || saver.isOwn(saved)) return
      applyView(document.activeElement === search ? { ...(saved as object), query: state.query } : saved)
    }).catch(() => undefined)
  }
})
addEventListener('pagehide', () => void saver.flush())
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void saver.flush()
})

async function start(): Promise<void> {
  draw()
  applyView(await readView(orca.storage, COMMITMENTS_VIEW, { sort: 'commitments.sort', collapsed: 'commitments.collapsed' }))
  restored = true
  await applyFocus()
  await load()
}

// "Due in 25 min" goes stale: redraw every minute, unless the owner is typing a count.
setInterval(() => {
  if (!(document.activeElement as HTMLElement | null)?.classList.contains('req-input')) draw()
}, 60000)

void start()
