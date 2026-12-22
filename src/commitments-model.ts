// "Compromisos de otros" panel: state and HTML rendering. Pure functions; src/commitments-main.ts
// wires them to the DOM and to Orca, and src/commitments-model.test.ts tests them in Node.
import {
  daysWithoutResponse,
  dayOf,
  dueAt,
  dueAtEndOfDay,
  effectiveRequests,
  isOverdue,
  lateness,
  localDate,
  personKey,
  personStats,
  sortCommitments,
  type Commitment,
  type CommitmentsBoard
} from './commitments'
import type { Texts } from './i18n'
import { ASK_CHANNELS, lastResponseDay } from './commitments'
import { matchesQuery } from './data'
import { renderMarkdown } from './markdown'
import { esc } from './panel-model'

/** Sort options of the menu, the default first. */
export const CSORTS = ['delay', 'requested-desc', 'requested-asc', 'due', 'asks', 'no-response', 'person', 'status'] as const
export type CSort = (typeof CSORTS)[number]

export type CState = {
  board: CommitmentsBoard | null
  /** Normalized person to show, or '' for everyone. */
  person: string
  /** Text filter over person, task and development: partial, without case or accents. */
  query: string
  overdue: boolean
  blocking: boolean
  failure: string | null
  /** Ids whose link list is open; ids whose ask list is open. Saved with the view (src/view-state.ts). */
  openLinks: string[]
  openAsks: string[]
  openNotes: string[]
  openResponses: string[]
  /** Saved with the view (src/view-state.ts). */
  sort: CSort
  sortMenu: boolean
  /** Also show commitments already done (the file keeps them 90 days). */
  showDone: boolean
  /** Person keys whose group is folded. Saved in storage; people no longer in the file are dropped. */
  collapsed: string[]
}

export const initialCState = (): CState => ({
  board: null,
  person: '',
  query: '',
  overdue: false,
  blocking: false,
  failure: null,
  openLinks: [],
  openAsks: [],
  openNotes: [],
  openResponses: [],
  sort: 'delay',
  sortMenu: false,
  showDone: false,
  collapsed: []
})

/** Folded people that are still in the file; the others are forgotten. */
export function keepKnownCollapsed(collapsed: readonly string[], board: CommitmentsBoard): string[] {
  const people = new Set(board.items.map((c) => personKey(c.person)))
  return collapsed.filter((k) => people.has(k))
}

/** Open commitments that pass the filters, in panel order. */
/**
 * Sort orders. Each one sorts inside each person's group; ties fall back to "delay", the default:
 * blocking first, then the most days late, then the nearest due date, no deadline last, then the
 * oldest request. "person" orders the groups A-Z and keeps "delay" inside each one.
 */
export function sortFor(items: readonly Commitment[], sort: CSort, now: number, corrections: Record<string, number>): Commitment[] {
  const base = sortCommitments(items, now)
  const rank = new Map(base.map((c, i) => [c, i]))
  const tie = (a: Commitment, b: Commitment) => (rank.get(a) as number) - (rank.get(b) as number)
  const due = (c: Commitment) => dueAt(c) ?? Number.POSITIVE_INFINITY
  const silent = (c: Commitment) => daysWithoutResponse(c, now) ?? -1
  const by: Record<CSort, (a: Commitment, b: Commitment) => number> = {
    delay: tie,
    'requested-desc': (a, b) => b.requestedAt.localeCompare(a.requestedAt) || tie(a, b),
    'requested-asc': (a, b) => a.requestedAt.localeCompare(b.requestedAt) || tie(a, b),
    due: (a, b) => due(a) - due(b) || tie(a, b),
    asks: (a, b) => effectiveRequests(b, corrections).count - effectiveRequests(a, corrections).count || tie(a, b),
    'no-response': (a, b) => silent(b) - silent(a) || tie(a, b),
    person: tie,
    status: (a, b) => Number(a.status === 'done') - Number(b.status === 'done') || tie(a, b)
  }
  // Open ones always come before done ones, whatever the order: what is pending is what matters.
  return [...base].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || by[sort](a, b))
}

export function visibleCommitments(s: CState, now: number): Commitment[] {
  const items = (s.board?.items ?? []).filter(
    (c) =>
      (c.status === 'open' || s.showDone) &&
      (!s.person || personKey(c.person) === s.person) &&
      matchesQuery([c.person, c.task, c.development, c.development ? s.board?.developmentTitles[c.development] : null], s.query) &&
      (!s.overdue || isOverdue(c, now)) &&
      (!s.blocking || c.blocks)
  )
  return sortFor(items, s.sort, now, s.board?.corrections ?? {})
}

/** People with open commitments, in the order of their most urgent one. */
export function people(s: CState, now: number): { key: string; name: string }[] {
  const seen = new Map<string, string>()
  for (const c of sortCommitments((s.board?.items ?? []).filter((c) => c.status === 'open'), now)) {
    const key = personKey(c.person)
    if (!seen.has(key)) seen.set(key, c.person)
  }
  return [...seen].map(([key, name]) => ({ key, name }))
}

const fmt = (n: number, locale: string): string => n.toLocaleString(locale, { maximumFractionDigits: 1 })

function formatDate(date: string, locale: string): string {
  const [y, m, d] = date.split('-').map(Number)
  // Numeric day and month, like the planned date on development cards.
  return new Date(y, m - 1, d).toLocaleDateString(locale, { day: 'numeric', month: 'numeric' })
}

export function renderFilters(s: CState, t: Texts, now: number): string {
  const options = [`<option value="">${esc(t.cEveryone)}</option>`]
    .concat(people(s, now).map((p) => `<option value="${esc(p.key)}"${p.key === s.person ? ' selected' : ''}>${esc(p.name)}</option>`))
    .join('')
  const chip = (action: string, on: boolean, label: string) =>
    `<button type="button" class="chip" data-action="${action}" aria-pressed="${on}">${esc(label)}</button>`
  const menu = s.sortMenu
    ? `<fieldset class="menu" role="radiogroup" aria-label="${esc(t.cSort)}"><legend>${esc(t.cSort)}</legend>${CSORTS.map(
        (v) => `<label class="option"><input type="radio" name="csort" value="${v}"${v === s.sort ? ' checked' : ''} /> ${esc(t.cSorts[v])}</label>`
      ).join('')}</fieldset>`
    : ''
  return `<div class="filters" role="group" aria-label="${esc(t.cFilters)}"><select class="person" aria-label="${esc(t.cPerson)}">${options}</select>${chip('toggle-overdue', s.overdue, t.cOverdue)}${chip('toggle-blocking', s.blocking, t.cBlocking)}${chip('toggle-done', s.showDone, t.cShowDone)}</div>${menu}`
}

function renderStats(items: Commitment[], s: CState, key: string, t: Texts, now: number, locale: string): string {
  const b = s.board as CommitmentsBoard
  const st = personStats(items, b.totals[key], b.corrections, now)
  const parts: string[] = []
  if (st.onTimePct !== null) parts.push(t.cOnTimePct(st.onTimePct))
  // Under a day, "0,1 d" says little: hours instead.
  if (st.avgDelay !== null) parts.push(st.avgDelay > 0 && st.avgDelay < 1 ? t.cAvgDelayHours(Math.max(1, Math.round(st.avgDelay * 24))) : t.cAvgDelay(fmt(st.avgDelay, locale)))
  if (st.avgRequests !== null) parts.push(t.cAvgRequests(fmt(st.avgRequests, locale)))
  if (st.avgResponseDays !== null) parts.push(t.cAvgResponse(fmt(st.avgResponseDays, locale)))
  if (st.onTimePct === null) parts.push(t.cNoHistory)
  return `<p class="stats">${parts.map(esc).join(' · ')}</p>`
}

/** 12-hour clock only in English; "16:05" elsewhere. */
const clock = (locale: string): Intl.DateTimeFormatOptions => ({ hour: 'numeric', minute: '2-digit', hour12: locale.toLowerCase().startsWith('en') })

function formatMoment(at: string, locale: string): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return at
  return d.toLocaleString(locale, { day: 'numeric', month: 'numeric', ...clock(locale) })
}

const formatTime = (at: number, locale: string): string => new Date(at).toLocaleTimeString(locale, clock(locale))
/** "24 dic" / "Dec 24". */
const formatDay = (at: number, locale: string): string => new Date(at).toLocaleDateString(locale, { day: 'numeric', month: 'short' }).replace('.', '')

const HOUR = 3600000

/**
 * Open and not late yet: under an hour "in 25 min", under 4 h "in 3 h", then "today 16:00",
 * "tomorrow 10:00" (within 24 h), and "Dec 24" further on. The time is left out at the end of a day.
 */
function dueText(c: Commitment, now: number, t: Texts, locale: string): string {
  const due = dueAt(c) as number
  const left = due - now
  if (left < HOUR) return t.cDueInMin(Math.max(1, Math.ceil(left / 60000)))
  if (left < 4 * HOUR) return t.cDueInHours(Math.floor(left / HOUR))
  const time = dueAtEndOfDay(c) ? null : formatTime(due, locale)
  const dueDay = localDate(new Date(due))
  const today = new Date(now)
  if (dueDay === localDate(today)) return t.cDueToday(time)
  const tomorrow = localDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1))
  if (dueDay === tomorrow && left <= 24 * HOUR) return t.cDueTomorrow(time)
  return t.cDueOn(formatDay(due, locale), time)
}

function channelText(a: { channel: string | null }, t: Texts): string {
  if (!a.channel) return t.cUnknownChannel
  return (ASK_CHANNELS as readonly string[]).includes(a.channel) ? t.cChannels[a.channel as (typeof ASK_CHANNELS)[number]] : a.channel
}

/** A toggle (▸ / ▾) and the list it opens, like the link lists on development cards. */
function toggleList(
  action: string,
  id: string,
  open: boolean,
  label: string,
  listLabel: string,
  items: string
): { button: string; list: string } {
  const listId = `${action}-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`
  return {
    button: `<button type="button" class="toggle" data-action="${action}" data-id="${esc(id)}" aria-expanded="${open}" aria-controls="${listId}"><span class="arrow" aria-hidden="true">${open ? '▾' : '▸'}</span>${esc(label)}</button>`,
    list: `<ul class="sublist" id="${listId}" aria-label="${esc(listLabel)}"${open ? '' : ' hidden'}>${items}</ul>`
  }
}

function renderCommitment(c: Commitment, s: CState, t: Texts, now: number, locale: string): string {
  const b = s.board as CommitmentsBoard
  const dueMs = dueAt(c)
  const lateBy = lateness(c, now)
  const done = c.status === 'done'
  // Done ones are not red: they say how they ended. Open and not late: when it is due.
  const late = !done && lateBy !== null
  const when = done
    ? dueMs !== null && lateBy ? t.cDoneLate(lateBy) : t.cDone(dueMs === null ? t.noDeadline : t.onTime)
    : dueMs === null
      ? t.noDeadline
      : lateBy
        ? t.lateBy(lateBy)
        : dueText(c, now, t, locale)
  // Due within 4 h: stands out without red (red is only for what is late).
  const soon = !done && !late && dueMs !== null && dueMs - now < 4 * HOUR
  // The due date on its own only when the line above does not already say it (late or done).
  const due =
    dueMs !== null && (late || done)
      ? `<span class="muted">${esc(t.cDue(dueAtEndOfDay(c) ? formatDay(dueMs, locale) : `${formatDay(dueMs, locale)} ${formatTime(dueMs, locale)}`))}</span>`
      : ''
  const { count, corrected } = effectiveRequests(c, b.corrections)
  const mark = corrected ? `<span class="mark" title="${esc(t.cCorrected(c.requests))}" aria-label="${esc(t.cCorrected(c.requests))}">*</span>` : ''
  // Without a known title, show the title part of the key, not the raw "client|title".
  const dev = c.development ? b.developmentTitles[c.development] ?? c.development.split('|').slice(1).join('|') : null
  // A development still in the progress file is a link to its row there; a gone one is plain, dimmed.
  const known = !!c.development && c.development in b.developmentTitles
  const devLink = (label: string, cls: string) =>
    known
      ? `<button type="button" class="dev-link ${cls}" data-action="open-development" data-key="${esc(c.development as string)}" title="${esc(t.cOpenDevelopment(dev as string))}">${esc(label)}</button>`
      : `<span class="${cls}${c.development ? ' gone' : ''}"${c.development ? ` title="${esc(t.cDevelopmentGone)}"` : ''}>${esc(label)}</span>`
  const blocks = c.blocks && !done
    ? dev
      ? devLink(t.cBlocks(dev), 'blocks')
      : `<span class="blocks">${esc(t.cBlocksSomething)}</span>`
    : dev
      ? devLink(dev, 'muted')
      : ''
  const purpose = c.purpose ? `<p class="purpose"><span class="label">${esc(t.cPurpose)}:</span> ${esc(c.purpose)}</p>` : ''
  const consequence = c.consequence
    ? `<p class="consequence"><span class="warn"><span aria-hidden="true">⚠</span> <span class="label">${esc(t.cConsequence)}:</span></span> ${esc(c.consequence)}</p>`
    : ''
  const links = c.links.length
    ? toggleList(
        'toggle-links',
        c.id,
        s.openLinks.includes(c.id),
        t.cLinks(c.links.length),
        t.cLinksOf(c.task),
        c.links
          .map((l) => `<li><button type="button" class="link" data-action="open-link" data-url="${esc(l.url)}" title="${esc(l.url)}" aria-label="${esc(t.openLink(l.title))}">${esc(l.title)}</button></li>`)
          .join('')
      )
    : null
  // Notes: newest first (by date; same date, the one added later first), date on each one.
  const notes = c.notes.length
    ? toggleList(
        'toggle-notes',
        c.id,
        s.openNotes.includes(c.id),
        t.cNotes(c.notes.length),
        t.cNotesOf(c.task),
        c.notes
          .map((n, i) => ({ n, i }))
          .sort((a, b) => b.n.date.localeCompare(a.n.date) || b.i - a.i)
          .map(({ n }) => `<li class="note"><span class="note-date">${esc(n.date.length > 10 ? formatMoment(n.date, locale) : formatDate(n.date, locale))}</span><div class="md">${renderMarkdown(n.text, t.openLink)}</div></li>`)
          .join('')
      )
    : null
  // Replies: newest first, like notes; each one says how and how much it covered.
  const responses = c.responses.length
    ? toggleList(
        'toggle-responses',
        c.id,
        s.openResponses.includes(c.id),
        t.cResponses(c.responses.length),
        t.cResponsesOf(c.task),
        c.responses
          .map((r, i) => ({ r, i, day: dayOf(r.date) ?? '' }))
          .sort((a, b) => b.day.localeCompare(a.day) || b.r.date.localeCompare(a.r.date) || b.i - a.i)
          .map(
            ({ r }) =>
              `<li class="note reply"><span class="note-date">${esc(r.date.length > 10 ? formatMoment(r.date, locale) : formatDate(r.date, locale))} · ${esc(channelText(r, t))} <span class="coverage ${r.coverage}">${esc(t.cCoverage[r.coverage])}</span>${r.url ? ` <button type="button" class="link" data-action="open-link" data-url="${esc(r.url)}" title="${esc(r.url)}">${esc(t.cOpenAsk)}</button>` : ''}</span><div class="md">${renderMarkdown(r.text, t.openLink)}</div></li>`
          )
          .join('')
      )
    : null
  // Done ones do not wait for a reply: the card says nothing about it.
  const silence = daysWithoutResponse(c, now)
  const replied = done
    ? ''
    : `<span class="muted response-age">${esc(lastResponseDay(c) !== null && silence !== null ? t.cLastResponse(silence) : t.cNoResponse)}</span>`
  const older = c.requests - c.asks.length
  const asks = toggleList(
    'toggle-asks',
    c.id,
    s.openAsks.includes(c.id),
    t.cAsks(count),
    t.cAsksOf(c.task),
    c.asks
      .map(
        (a) =>
          `<li><span class="ask-date">${esc(formatMoment(a.at, locale))}</span> · <span class="ask-channel">${esc(channelText(a, t))}</span>${a.url ? ` · <button type="button" class="link" data-action="open-link" data-url="${esc(a.url)}" title="${esc(a.url)}">${esc(t.cOpenAsk)}</button>` : ''}</li>`
      )
      .join('') + (older > 0 ? `<li class="muted">${esc(t.cOlderAsks(older))}</li>` : '')
  )
  return `<li class="row${late ? ' late' : ''}${done ? ' done' : ''}${c.blocks ? ' blocking' : ''}" data-id="${esc(c.id)}">
<div class="row-head"><span class="row-title">${esc(c.task)}</span><span class="delay${late ? ' late' : soon ? ' soon' : ''}">${esc(when)}</span></div>
${purpose}${consequence}<div class="row-meta">${due}${done ? `<span class="asked">${esc(t.cAsked)} ${count} ${esc(t.cTimes(count))}</span>` : `<label class="asked">${esc(t.cAsked)} <input class="req-input" type="number" min="1" max="999" step="1" data-id="${esc(c.id)}" data-file="${c.requests}" value="${count}" aria-label="${esc(t.cRequestsOf(c.task))}" /> ${esc(t.cTimes(count))}</label>`}${mark}${replied}${blocks}</div>
${responses ? `<div class="toggle-block">${responses.button}${responses.list}</div>` : ''}${notes ? `<div class="toggle-block">${notes.button}${notes.list}</div>` : ''}<div class="toggle-block">${asks.button}${asks.list}</div>${links ? `<div class="toggle-block">${links.button}${links.list}</div>` : ''}
</li>`
}

/** Groups by person: a heading with the person's numbers, then a card per open commitment. */
export function renderCommitments(s: CState, t: Texts, now: number, locale: string): string {
  const b = s.board
  if (!b) return `<p class="muted" role="status">${esc(t.loading)}…</p>`
  const parts: string[] = []
  const error =
    s.failure ??
    (b.error?.kind === 'missing'
      ? t.fileMissing(b.file)
      : b.error?.kind === 'too-large'
        ? t.fileTooLarge(b.file, Math.ceil(b.error.size / 1024), Math.round(b.error.max / 1024))
        : b.error?.kind === 'unreadable'
          ? t.fileUnreadable(b.file, b.error.message)
          : null)
  if (error) parts.push(`<div class="callout" role="alert"><strong>${esc(t.staleTitle)}</strong><p>${esc(error)}</p></div>`)
  if (!b.items.some((c) => c.status === 'open' || s.showDone)) {
    parts.push(`<div class="empty"><strong>${esc(t.cEmpty)}</strong></div>`)
    return parts.join('\n')
  }
  const rows = visibleCommitments(s, now)
  if (rows.length === 0) {
    parts.push(`<p class="muted">${esc(t.cNoMatch)}</p>`)
    return parts.join('\n')
  }
  const groups = new Map<string, Commitment[]>()
  for (const c of rows) groups.set(personKey(c.person), [...(groups.get(personKey(c.person)) ?? []), c])
  const ordered = [...groups]
  if (s.sort === 'person') ordered.sort((a, b) => a[1][0].person.localeCompare(b[1][0].person, locale))
  for (const [key, group] of ordered) {
    const all = b.items.filter((c) => personKey(c.person) === key)
    const open = !s.collapsed.includes(key)
    const id = `person-${key.replace(/[^a-z0-9_-]/gi, '_')}`
    // Counts follow the filters: what this group holds right now.
    const pending = group.filter((c) => c.status === 'open')
    const late = pending.filter((c) => isOverdue(c, now)).length
    const counts = [t.cPending(pending.length)]
    const lateText = late > 0 ? ` · <span class="late-count">${esc(t.cLateCount(late))}</span>` : ''
    const header = `<h2><button type="button" class="group-toggle" data-action="toggle-person" data-person="${esc(key)}" aria-expanded="${open}" aria-controls="${id}"><span class="arrow" aria-hidden="true">${open ? '▾' : '▸'}</span><span class="person-name">${esc(group[0].person)}</span><span class="person-counts">${esc(counts.join(''))}${lateText}</span></button></h2>`
    // Folded: the heading and its summary stay; the cards are not drawn.
    const cards = open ? group.map((c) => renderCommitment(c, s, t, now, locale)).join('') : ''
    parts.push(
      `<section class="group${open ? '' : ' folded'}">${header}${renderStats(all, s, key, t, now, locale)}<ul class="rows" id="${id}" aria-label="${esc(group[0].person)}"${open ? '' : ' hidden'}>${cards}</ul></section>`
    )
  }
  return parts.join('\n')
}
