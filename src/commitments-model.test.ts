import { assert, test } from 'orca/testing'
import type { Commitment, CommitmentsBoard } from './commitments'
import { initialCState, keepKnownCollapsed, people, renderCommitments, renderFilters, visibleCommitments, type CState } from './commitments-model'
import { textsFor } from './i18n'

// Noon, local time (-03 on the owner's machine).
const TODAY = new Date(2026, 11, 21, 12, 0).getTime()
const es = textsFor('es-AR')
const en = textsFor('en')
const c = (over: Partial<Commitment>): Commitment => ({
  id: 'c-1', person: 'Ana Pérez', task: 'T', development: null, requestedAt: '2026-12-16T10:00:00-03:00', deadlineDays: 2,
  dueOn: '2026-12-18', status: 'open', doneAt: null, requests: 1, blocks: false, purpose: null, consequence: null, links: [], asks: [], notes: [], responses: [], ...over
})
const BOARD: CommitmentsBoard = {
  file: '/tmp/compromisos.json',
  error: null,
  items: [
    c({ id: 'a', task: 'Credenciales <staging>', blocks: true, development: 'acme|checkout', requests: 2 }),
    c({ id: 'b', person: 'Juan', task: 'Textos', dueOn: null }),
    c({ id: 'c', person: 'ana perez', task: 'Home', dueOn: '2026-12-30' }),
    c({ id: 'd', task: 'Vieja', status: 'done', doneAt: '2026-12-17T10:00:00-03:00' })
  ],
  totals: {},
  corrections: { c: 4 },
  developmentTitles: { 'acme|checkout': 'Checkout nuevo' }
}
const loaded = (over: Partial<CState> = {}): CState => ({ ...initialCState(), board: BOARD, ...over })

test('groups open commitments by person with stats, delay in red and requests', () => {
  const html = renderCommitments(loaded(), es, TODAY, 'es-AR')
  assert.match(html, /<span class="person-name">Ana Pérez<\/span><span class="person-counts">2 pendientes · <span class="late-count">1 atrasado<\/span><\/span><\/button><\/h2><p class="stats">100% en plazo · atraso prom\. 0 d · 2,3 pedidos por tarea<\/p>/)
  assert.match(html, /<span class="person-name">Juan<\/span><span class="person-counts">1 pendiente<\/span><\/button><\/h2><p class="stats">1 pedido por tarea · sin cerrados todavía<\/p>/)
  assert.match(html, /<li class="row late blocking" data-id="a">[\s\S]*Credenciales &lt;staging&gt;[\s\S]*<span class="delay late">atrasado 3 días<\/span>/)
  assert.match(html, /value="2" aria-label="Veces que se pidió Credenciales &lt;staging&gt;"/)
  assert.match(html, /class="dev-link blocks"[^>]*>Frena: Checkout nuevo<\/button>/)
  assert.match(html, /data-id="c" data-file="1" value="4"[^>]*\/> veces<\/label><span class="mark" title="Corregido por vos; el archivo dice 1"/)
  assert.match(html, /<span class="delay">sin plazo<\/span>/)
  assert.equal(html.includes('Vieja'), false)
  // Blocking and most delayed first: Ana's group comes before Juan's.
  assert.ok(html.indexOf('Ana Pérez') < html.indexOf('Juan'))
})

test('filters by person, overdue and blocking', () => {
  assert.deepEqual(visibleCommitments(loaded({ person: 'juan' }), TODAY).map((x) => x.id), ['b'])
  assert.deepEqual(visibleCommitments(loaded({ overdue: true }), TODAY).map((x) => x.id), ['a'])
  assert.deepEqual(visibleCommitments(loaded({ blocking: true }), TODAY).map((x) => x.id), ['a'])
  assert.match(renderCommitments(loaded({ person: 'juan', blocking: true }), en, TODAY, 'en'), /No commitment matches the filters\./)
  assert.deepEqual(people(loaded(), TODAY), [{ key: 'ana perez', name: 'Ana Pérez' }, { key: 'juan', name: 'Juan' }])
  const f = renderFilters(loaded({ person: 'juan', overdue: true }), es, TODAY)
  assert.match(f, /<option value="juan" selected>Juan<\/option>/)
  assert.match(f, /data-action="toggle-overdue" aria-pressed="true">Vencidas<\/button>/)
  assert.match(f, /data-action="toggle-blocking" aria-pressed="false">Frenan algo<\/button>/)
})

test('missing file and empty states', () => {
  const html = renderCommitments(loaded({ board: { ...BOARD, items: [], error: { kind: 'missing' } } }), es, TODAY, 'es-AR')
  assert.match(html, /No existe \/tmp\/compromisos\.json/)
  assert.match(html, /No hay compromisos abiertos/)
  assert.match(renderCommitments(initialCState(), en, TODAY, 'en'), /Loading developments/)
})

/** The card's right-hand text and whether it is red, for one commitment due at `dueOn`. */
const whenOf = (dueOn: string, texts = es, locale = 'es-AR', now = TODAY): [boolean, string] => {
  const html = renderCommitments(loaded({ board: { ...BOARD, items: [c({ id: 'w', dueOn })], corrections: {} } }), texts, now, locale)
  const m = html.match(/<span class="delay( late| soon)?">([^<]+)<\/span>/) as RegExpMatchArray
  return [m[1] === ' late', m[2]]
}

test('due date and time: minutes, hours, today, tomorrow, a date; red only once it is late', () => {
  // TODAY is 2026-12-21 12:00 local (-03).
  assert.deepEqual(whenOf('2026-12-21T12:25:00-03:00'), [false, 'vence en 25 min'])
  assert.deepEqual(whenOf('2026-12-21T15:30:00-03:00'), [false, 'vence en 3 h'])
  assert.deepEqual(whenOf('2026-12-21T16:00:00-03:00'), [false, 'vence hoy 16:00'])
  assert.deepEqual(whenOf('2026-12-22T10:00:00-03:00'), [false, 'vence mañana 10:00'])
  assert.deepEqual(whenOf('2026-12-22T13:00:00-03:00'), [false, 'vence 22 dic 13:00'])
  // A bare date (old rows) and 23:59 are the end of the day: no time.
  assert.deepEqual(whenOf('2026-12-21'), [false, 'vence hoy'])
  assert.deepEqual(whenOf('2026-12-21T23:59:00-03:00'), [false, 'vence hoy'])
  assert.deepEqual(whenOf('2026-12-24'), [false, 'vence 24 dic'])
  // Another zone: 18:00 UTC is 15:00 here.
  assert.deepEqual(whenOf('2026-12-21T18:00:00Z'), [false, 'vence en 3 h'])
  assert.deepEqual(whenOf('2026-12-21T11:35:00-03:00'), [true, 'atrasado 25 min'])
  assert.deepEqual(whenOf('2026-12-21T10:00:00-03:00'), [true, 'atrasado 2 h'])
  assert.deepEqual(whenOf('2026-12-20T13:00:00-03:00'), [true, 'atrasado 23 h'])
  // From a day late on, calendar days: an old bare date keeps its number (21 - 18 = 3).
  assert.deepEqual(whenOf('2026-12-18'), [true, 'atrasado 3 días'])
  assert.deepEqual(whenOf('2026-12-20T11:00:00-03:00', en, 'en-US'), [true, '1 day late'])
  assert.deepEqual(whenOf('2026-12-21T16:00:00-03:00', en, 'en-US'), [false, 'due today 4:00 PM'])
  assert.deepEqual(whenOf('2026-12-21T12:00:30-03:00', en, 'en-US'), [false, 'due in 1 min'])
  // 23:59:59 of a bare date is still on time; one second later it is late.
  assert.deepEqual(whenOf('2026-12-21', es, 'es-AR', new Date(2026, 11, 21, 23, 59, 59).getTime()), [false, 'vence en 1 min'])
  assert.deepEqual(whenOf('2026-12-21', es, 'es-AR', new Date(2026, 11, 22, 0, 0, 30).getTime()), [true, 'atrasado 1 min'])
  // Late cards also show when it was due.
  const html = renderCommitments(loaded({ board: { ...BOARD, items: [c({ dueOn: '2026-12-21T10:00:00-03:00' })], corrections: {} } }), es, TODAY, 'es-AR')
  assert.match(html, /<span class="muted">venció 21 dic 10:00<\/span>/)
})

test('a card shows what for, the consequence, links and a folded list of asks', () => {
  const item = c({
    id: 'x', task: 'Credenciales', purpose: 'Probar <staging>', consequence: 'Se corre la entrega',
    links: [{ title: 'ABC-1 Ticket', url: 'https://tracker.example.com/ABC-1' }],
    asks: [
      { at: '2026-12-16T10:00:00-03:00', channel: 'slack', url: 'https://chat.example.com/m/1' },
      { at: '2026-12-19T09:30:00-03:00', channel: null, url: null },
      { at: '2026-12-20T09:30:00-03:00', channel: 'whatsapp', url: null }
    ],
    requests: 4
  })
  const s = loaded({ board: { ...BOARD, items: [item], corrections: {} } })
  const html = renderCommitments(s, es, TODAY, 'es-AR')
  assert.match(html, /<p class="purpose"><span class="label">Para qué:<\/span> Probar &lt;staging&gt;<\/p>/)
  assert.match(html, /<p class="consequence"><span class="warn"><span aria-hidden="true">⚠<\/span> <span class="label">Si no:<\/span><\/span> Se corre la entrega<\/p>/)
  assert.match(html, /data-action="toggle-asks" data-id="x" aria-expanded="false" aria-controls="toggle-asks-x"><span class="arrow" aria-hidden="true">▸<\/span>Pedidos \(4\)<\/button>/)
  assert.match(html, /data-action="toggle-links" data-id="x" aria-expanded="false"[^>]*>.*?Enlaces \(1\)<\/button>/)
  assert.match(html, /<ul class="sublist" id="toggle-asks-x" aria-label="Cada vez que se pidió Credenciales" hidden>/)
  const open = renderCommitments({ ...s, openAsks: ['x'], openLinks: ['x'] }, es, TODAY, 'es-AR')
  assert.match(open, /aria-expanded="true" aria-controls="toggle-asks-x"><span class="arrow" aria-hidden="true">▾<\/span>Pedidos \(4\)/)
  assert.match(open, /<span class="ask-channel">Slack<\/span> · <button type="button" class="link" data-action="open-link" data-url="https:\/\/chat\.example\.com\/m\/1"[^>]*>abrir<\/button>/)
  assert.match(open, /<span class="ask-channel">medio desconocido<\/span><\/li>/)
  assert.match(open, /<span class="ask-channel">whatsapp<\/span>/)
  assert.match(open, /<li class="muted">\+1 pedido anterior, solo contados<\/li>/)
  assert.match(open, /data-action="open-link" data-url="https:\/\/tracker\.example\.com\/ABC-1"[^>]*>ABC-1 Ticket<\/button>/)
  // Without those fields the card stays as before, plus the asks toggle.
  const plain = renderCommitments(loaded(), en, TODAY, 'en')
  assert.equal(plain.includes('class="purpose"') || plain.includes('class="consequence"') || plain.includes('toggle-links'), false)
})

test('"1 time" in the singular; each list sits under its own toggle', () => {
  const html = renderCommitments(loaded({ board: { ...BOARD, items: [c({ id: 'y', links: [{ title: 'T', url: 'https://e.com/' }] })], corrections: {} } }), es, TODAY, 'es-AR')
  assert.match(html, /value="1"[^>]*\/> vez<\/label>/)
  assert.match(html, /<div class="toggle-block"><button[^>]*data-action="toggle-asks"[^>]*>[\s\S]*?<\/button><ul class="sublist" id="toggle-asks-y"[\s\S]*?<\/ul><\/div><div class="toggle-block"><button[^>]*data-action="toggle-links"/)
})

const SORTED: CommitmentsBoard = {
  ...BOARD,
  corrections: { m: 9 },
  items: [
    c({ id: 'late2', person: 'Zoe', dueOn: '2026-12-19', requestedAt: '2026-12-10T10:00:00Z' }),
    c({ id: 'late5', person: 'Zoe', dueOn: '2026-12-16', requestedAt: '2026-12-12T10:00:00Z', requests: 3 }),
    c({ id: 'block', person: 'Zoe', dueOn: '2026-12-28', requestedAt: '2026-12-15T10:00:00Z', blocks: true }),
    c({ id: 'soon', person: 'Zoe', dueOn: '2026-12-23', requestedAt: '2026-12-20T10:00:00Z' }),
    c({ id: 'free', person: 'Zoe', dueOn: null, requestedAt: '2026-12-01T10:00:00Z' }),
    c({ id: 'm', person: 'Ana', dueOn: '2026-12-30', requestedAt: '2026-12-05T10:00:00Z' }),
    c({ id: 'done', person: 'Zoe', status: 'done', dueOn: '2026-12-10', doneAt: '2026-12-12T10:00:00-03:00' })
  ]
}
const ids = (s: CState) => visibleCommitments(s, TODAY).filter((x) => x.person === 'Zoe').map((x) => x.id)

test('sort orders inside each person; delay is the default with blocking first', () => {
  const s = { ...initialCState(), board: SORTED }
  assert.deepEqual(ids(s), ['block', 'late5', 'late2', 'soon', 'free'])
  assert.deepEqual(ids({ ...s, sort: 'requested-desc' }), ['soon', 'block', 'late5', 'late2', 'free'])
  assert.deepEqual(ids({ ...s, sort: 'requested-asc' }), ['free', 'late2', 'late5', 'block', 'soon'])
  assert.deepEqual(ids({ ...s, sort: 'due' }), ['late5', 'late2', 'soon', 'block', 'free'])
  assert.deepEqual(ids({ ...s, sort: 'asks' }), ['late5', 'block', 'late2', 'soon', 'free'])
  assert.deepEqual(ids({ ...s, sort: 'status', showDone: true }), ['block', 'late5', 'late2', 'soon', 'free', 'done'])
  // Done ones go after the open ones in every order.
  assert.deepEqual(ids({ ...s, sort: 'due', showDone: true }), ['late5', 'late2', 'soon', 'block', 'free', 'done'])
  assert.equal(ids(s).includes('done'), false)
})

test('"person" orders the groups A-Z; other orders put first the group of the first item', () => {
  const s = { ...initialCState(), board: SORTED }
  const groups = (st: CState) => [...renderCommitments(st, es, TODAY, 'es-AR').matchAll(/<span class="person-name">([^<]+)<\/span>/g)].map((m) => m[1])
  assert.deepEqual(groups(s), ['Zoe', 'Ana'])
  assert.deepEqual(groups({ ...s, sort: 'person' }), ['Ana', 'Zoe'])
  assert.deepEqual(groups({ ...s, sort: 'asks' }), ['Ana', 'Zoe'])
})

test('the sort menu and the done chip; done cards say how they ended, not in red', () => {
  const s = { ...initialCState(), board: SORTED, sortMenu: true, sort: 'due' as const, showDone: true }
  const f = renderFilters(s, es, TODAY)
  assert.match(f, /<fieldset class="menu" role="radiogroup" aria-label="Ordenar"><legend>Ordenar<\/legend><label class="option"><input type="radio" name="csort" value="delay" \/> Por atraso \(primero lo que frena\)<\/label>/)
  assert.match(f, /value="due" checked \/> Por fecha de entrega/)
  assert.match(f, /data-action="toggle-done" aria-pressed="true">Cumplidos<\/button>/)
  const html = renderCommitments(s, es, TODAY, 'es-AR')
  assert.match(html, /<li class="row done" data-id="done">[\s\S]*?<span class="delay">cumplido con 2 días de atraso<\/span>/)
  assert.equal(renderFilters({ ...s, sortMenu: false }, en, TODAY).includes('radiogroup'), false)
  const doneCard = html.slice(html.indexOf('data-id="done"'))
  assert.match(doneCard, /<span class="asked">pedido 1 vez<\/span>/)
  assert.equal(doneCard.slice(0, doneCard.indexOf('</li>')).includes('req-input'), false)
})


test('each person is a folding group: counts in the heading, cards hidden when folded', () => {
  const s = loaded()
  const html = renderCommitments(s, es, TODAY, 'es-AR')
  assert.match(html, /<h2><button type="button" class="group-toggle" data-action="toggle-person" data-person="ana perez" aria-expanded="true" aria-controls="person-ana_perez"><span class="arrow" aria-hidden="true">▾<\/span>/)
  const folded = renderCommitments({ ...s, collapsed: ['ana perez'] }, en, TODAY, 'en')
  assert.match(folded, /<section class="group folded"><h2><button[^>]*aria-expanded="false" aria-controls="person-ana_perez"><span class="arrow" aria-hidden="true">▸<\/span><span class="person-name">Ana Pérez<\/span><span class="person-counts">2 pending · <span class="late-count">1 late<\/span><\/span>/)
  assert.match(folded, /<ul class="rows" id="person-ana_perez" aria-label="Ana Pérez" hidden><\/ul>/)
  assert.equal(folded.includes('Credenciales'), false)
  assert.ok(folded.includes('Textos'))
  // A filter that leaves a person with nothing hides the group, folded or not.
  const onlyLate = renderCommitments({ ...s, collapsed: ['juan'], overdue: true }, es, TODAY, 'es-AR')
  assert.equal(onlyLate.includes('Juan'), false)
  assert.match(onlyLate, /1 pendiente · <span class="late-count">1 atrasado<\/span>/)
})

test('folded people that left the file are forgotten', () => {
  assert.deepEqual(keepKnownCollapsed(['ana perez', 'nadie', 'juan'], BOARD), ['ana perez', 'juan'])
})

test('notes: folded "Notes (N)", newest first with their date, Markdown rendered safely', () => {
  const item = c({ id: 'n1', task: 'Accesos', notes: [
    { date: '2026-12-17', text: 'Dijo que **el lunes**' },
    { date: '2026-12-20', text: 'Falta `prod` y <script>alert(1)</script>' },
    { date: '2026-12-20', text: 'Segunda del mismo día' }
  ] })
  const s = loaded({ board: { ...BOARD, items: [item], corrections: {} } })
  const closed = renderCommitments(s, es, TODAY, 'es-AR')
  assert.match(closed, /data-action="toggle-notes" data-id="n1" aria-expanded="false" aria-controls="toggle-notes-n1"><span class="arrow" aria-hidden="true">▸<\/span>Notas \(3\)<\/button><ul class="sublist" id="toggle-notes-n1" aria-label="Notas de Accesos" hidden>/)
  const open = renderCommitments({ ...s, openNotes: ['n1'] }, en, TODAY, 'en-US')
  const order = [...open.matchAll(/<div class="md"><p>([^<]+)/g)].map((m) => m[1])
  assert.deepEqual(order, ['Segunda del mismo día', 'Falta ', 'Dijo que '])
  assert.match(open, /<span class="note-date">12\/20<\/span>/)
  assert.match(open, /<strong>el lunes<\/strong>/)
  assert.match(open, /<code>prod<\/code> y &lt;script&gt;/)
  assert.equal(open.includes('<script'), false)
  assert.equal(renderCommitments(loaded(), es, TODAY, 'es-AR').includes('toggle-notes'), false)
})

test('replies: folded "Replies (N)", newest first with channel, coverage chip and link; last reply on the card', () => {
  const item = c({ id: 'r1', task: 'Accesos', responses: [
    { date: '2026-12-17', channel: 'slack', text: 'Lo miro **mañana**', url: null, coverage: 'partial' },
    { date: '2026-12-19T09:30:00-03:00', channel: 'email', text: 'Te pasé `prod` <img src=x>', url: 'https://x.test/r', coverage: 'total' }
  ] })
  const s = loaded({ board: { ...BOARD, items: [item, c({ id: 'r2', task: 'Otro' })], corrections: {} } })
  const closed = renderCommitments(s, es, TODAY, 'es-AR')
  assert.match(closed, /data-action="toggle-responses" data-id="r1" aria-expanded="false" aria-controls="toggle-responses-r1"><span class="arrow" aria-hidden="true">▸<\/span>Respuestas \(2\)<\/button><ul class="sublist" id="toggle-responses-r1" aria-label="Respuestas sobre Accesos" hidden>/)
  assert.match(closed, /<span class="muted response-age">última respuesta hace 2 d<\/span>/)
  assert.match(closed, /data-id="r2"[\s\S]*<span class="muted response-age">sin respuesta<\/span>/)
  assert.match(closed, /<p class="stats">[^<]*responde en ~1 d · sin cerrados todavía<\/p>/)
  const open = renderCommitments({ ...s, openResponses: ['r1'] }, en, TODAY, 'en-US')
  const order = [...open.matchAll(/<div class="md"><p>([^<]+)/g)].map((m) => m[1])
  assert.deepEqual(order, ['Te pasé ', 'Lo miro '])
  assert.match(open, /<span class="note-date">12\/19, 9:30 AM · Email <span class="coverage total">total<\/span> <button type="button" class="link" data-action="open-link" data-url="https:\/\/x.test\/r"/)
  assert.match(open, /<span class="note-date">12\/17 · Slack <span class="coverage partial">partial<\/span><\/span>/)
  assert.match(open, /last reply 2 d ago/)
  assert.equal(open.includes('<img'), false)
  // Without replies nothing new shows but "no reply", and the header keeps its numbers.
  const none = renderCommitments(loaded(), es, TODAY, 'es-AR')
  assert.equal(none.includes('toggle-responses') || none.includes('responde en'), false)
})

test('"days without a reply" sorts the longest silence first, inside each person, done ones last', () => {
  const items = [
    c({ id: 'quiet', requestedAt: '2026-12-10T10:00:00-03:00' }),
    c({ id: 'answered', requestedAt: '2026-12-01T10:00:00-03:00', responses: [{ date: '2026-12-20', channel: null, text: 'ok', url: null, coverage: 'partial' }] }),
    c({ id: 'asked-again', requestedAt: '2026-12-01T10:00:00-03:00', asks: [{ at: '2026-12-19T10:00:00-03:00', channel: null, url: null }] }),
    c({ id: 'done', status: 'done', doneAt: '2026-12-02T10:00:00-03:00', requestedAt: '2026-11-01T10:00:00-03:00' })
  ]
  const s = loaded({ board: { ...BOARD, items, corrections: {} }, sort: 'no-response', showDone: true })
  assert.deepEqual(visibleCommitments(s, TODAY).map((i) => i.id), ['quiet', 'asked-again', 'answered', 'done'])
  assert.match(renderFilters({ ...s, sortMenu: true }, es, TODAY), /value="no-response" checked \/> Días sin respuesta/)
})

test('due soon stands out without red; done late says so; average delay under a day in hours', () => {
  const html = (items: Commitment[]) => renderCommitments(loaded({ board: { ...BOARD, items, corrections: {} }, showDone: true }), es, TODAY, 'es-AR')
  assert.match(html([c({ dueOn: '2026-12-21T12:25:00-03:00' })]), /<span class="delay soon">vence en 25 min<\/span>/)
  assert.match(html([c({ dueOn: '2026-12-21T16:00:00-03:00' })]), /<span class="delay">vence hoy 16:00<\/span>/)
  const done = html([c({ status: 'done', dueOn: '2026-12-17T12:00:00-03:00', doneAt: '2026-12-17T15:00:00-03:00' })])
  assert.match(done, /<span class="delay">cumplido con 3 h de atraso<\/span>/)
  assert.match(done, /atraso prom\. 3 h/)
  assert.match(done, /<span class="muted">venció 17 dic 12:00<\/span>/)
})

test('text filter over person, task and development: partial, without case or accents', () => {
  const s = (query: string) => loaded({ query })
  const ids = (q: string) => visibleCommitments(s(q), TODAY).map((c) => c.id)
  assert.deepEqual(ids('PEREZ').sort(), ['a', 'c'])
  assert.deepEqual(ids('pér'), ids('per'))
  assert.deepEqual(ids('credenc'), ['a'])
  // By the development's title ("Checkout nuevo") and by its key.
  assert.deepEqual(ids('checkout NUEVO'), ['a'])
  assert.deepEqual(ids('acme'), ['a'])
  assert.deepEqual(ids('juan'), ['b'])
  assert.match(renderCommitments(s('zzz'), es, TODAY, 'es-AR'), /Ningún compromiso coincide con los filtros\./)
})

test('"Holds up: X" links to the development\'s row; a development no longer in the file is dimmed, without a link', () => {
  const s = loaded({ board: { ...BOARD, items: [
    c({ id: 'k', task: 'Con fila', blocks: true, development: 'acme|checkout' }),
    c({ id: 'g', task: 'Sin fila', blocks: true, development: 'acme|vieja' }),
    c({ id: 'n', task: 'No frena', development: 'acme|checkout' })
  ], corrections: {} } })
  const html = renderCommitments(s, es, TODAY, 'es-AR')
  assert.match(html, /<button type="button" class="dev-link blocks" data-action="open-development" data-key="acme\|checkout" title="Mostrar Checkout nuevo en el panel Avance de desarrollos">Frena: Checkout nuevo<\/button>/)
  assert.match(html, /<span class="blocks gone" title="Ya no está en el archivo de progreso">Frena: vieja<\/span>/)
  assert.match(html, /<button type="button" class="dev-link muted" data-action="open-development" data-key="acme\|checkout"[^>]*>Checkout nuevo<\/button>/)
})
