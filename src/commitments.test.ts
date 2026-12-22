import { assert, test } from 'orca/testing'
import { blockersByDevelopment, delay, localDate, parseCommitments, parseCorrections, personStats, sortCommitments, type Commitment } from './commitments'

// Noon, local time (-03 on the owner's machine).
const TODAY = new Date(2026, 11, 21, 12, 0).getTime()
const c = (over: Partial<Commitment>): Commitment => ({
  id: 'c-1', person: 'Ana', task: 'T', development: null, requestedAt: '2026-12-16T10:00:00-03:00', deadlineDays: 2,
  dueOn: '2026-12-18', status: 'open', doneAt: null, requests: 1, blocks: false, purpose: null, consequence: null, links: [], asks: [], notes: [], responses: [], ...over
})

test('parses the documented format tolerantly', () => {
  const { items, totals } = parseCommitments({
    version: 1,
    compromisos: [
      { id: 'c-1', persona: 'Ana Pérez', tarea: 'Credenciales', desarrollo: 'acme store|checkout', pedidoEl: '2026-12-16T10:00:00-03:00', plazoDias: 2, venceEl: '2026-12-18', estado: 'abierto', hechoEl: null, pedidos: ['a', 'b'], frena: true },
      { id: 'c-2', persona: 'Juan', tarea: 'Textos', plazoDias: null, venceEl: null, estado: 'hecho', hechoEl: '2026-12-19T10:00:00-03:00', pedidos: [] },
      { id: '', persona: 'X', tarea: 'sin id' },
      { id: 'c-3', persona: 'Y', tarea: 'Mala fecha', venceEl: '18/12/2026' }
    ],
    totales: { 'ana perez': { persona: 'Ana Pérez', tareas: 4, conPlazo: 3, enPlazo: 2, atrasoDias: 5, pedidos: 7 } }
  })
  assert.deepEqual(items.map((i) => [i.id, i.status, i.requests, i.blocks, i.dueOn, i.development]), [
    ['c-1', 'open', 2, true, '2026-12-18', 'acme store|checkout'],
    ['c-2', 'done', 1, false, null, null],
    ['c-3', 'open', 1, false, null, null]
  ])
  assert.deepEqual(totals['ana perez'], { person: 'Ana Pérez', tasks: 4, withDeadline: 3, onTime: 2, delayDays: 5, requests: 7 })
  assert.throws(() => parseCommitments({ nope: [] }))
  assert.deepEqual(parseCorrections({ pedidos: { a: 3, b: 0, c: 'x', d: 1.5 } }), { a: 3 })
})

test('delay in days for the averages: calendar days from a day late on, a fraction under that', () => {
  assert.equal(delay(c({}), TODAY), 3)
  // Not due yet: negative, the fraction of days left (12-25 23:59:59 minus 12-21 12:00).
  assert.equal(delay(c({ dueOn: '2026-12-25' }), TODAY), -(4 * 86400 + 11 * 3600 + 59 * 60 + 59) / 86400)
  assert.equal(delay(c({ dueOn: '2026-12-21T06:00:00-03:00' }), TODAY), 0.25)
  assert.equal(delay(c({ dueOn: null }), TODAY), null)
  // Done 12-19 23:30 against 12-18 end of day: 23.5 h late, under a day.
  assert.equal(delay(c({ status: 'done', doneAt: new Date(2026, 11, 19, 23, 30).toISOString() }), TODAY), (23.5 * 3600 + 1) / 86400)
  assert.equal(delay(c({ status: 'done', doneAt: new Date(2026, 11, 20, 8, 0).toISOString() }), TODAY), 2)
  assert.equal(localDate(new Date(2026, 0, 5, 0, 10)), '2026-01-05')
})

test('order: blocking first, then most delayed, then oldest request', () => {
  const items = [
    c({ id: 'late5', dueOn: '2026-12-16' }),
    c({ id: 'nodeadline', dueOn: null }),
    c({ id: 'block1', dueOn: '2026-12-20', blocks: true }),
    c({ id: 'late5-older', dueOn: '2026-12-16', requestedAt: '2026-12-01T00:00:00Z' })
  ]
  assert.deepEqual(sortCommitments(items, TODAY).map((i) => i.id), ['block1', 'late5-older', 'late5', 'nodeadline'])
})

test('person stats: closed with a deadline for on time and delay; every task for requests', () => {
  const items = [
    c({ id: 'a', status: 'done', doneAt: '2026-12-17T10:00:00-03:00', requests: 1 }),
    c({ id: 'b', status: 'done', doneAt: '2026-12-21T10:00:00-03:00', requests: 3 }),
    c({ id: 'c', status: 'done', dueOn: null, doneAt: '2026-12-20T10:00:00-03:00', requests: 1 }),
    c({ id: 'd', status: 'open', requests: 2 })
  ]
  const st = personStats(items, { person: 'Ana', tasks: 2, withDeadline: 2, onTime: 1, delayDays: 4, requests: 2 }, { d: 5 }, TODAY)
  // Closed with deadline: a (on time), b (3 d late) + totals 2 (1 on time, 4 d) = 4, 2 on time, 7 d.
  assert.deepEqual(st, { onTimePct: 50, avgDelay: 7 / 4, avgRequests: (1 + 3 + 1 + 5 + 2) / 6, avgResponseDays: null })
  assert.deepEqual(personStats([c({})], undefined, {}, TODAY), { onTimePct: null, avgDelay: null, avgRequests: 1, avgResponseDays: null })
})

test('blockers per development: open ones only, the most delayed person, and a count', () => {
  const map = blockersByDevelopment([
    c({ id: '1', person: 'Ana', development: 'acme|checkout', dueOn: '2026-12-20' }),
    c({ id: '2', person: 'Juan', development: 'acme|checkout', dueOn: '2026-12-10' }),
    c({ id: '3', person: 'Luis', development: 'acme|home', status: 'done' }),
    c({ id: '4', person: 'Eva', development: null })
  ], TODAY)
  // 12-10 23:59:59 to 12-21 12:00, in ms; 11 calendar days for the text.
  const ms = new Date(2026, 11, 21, 12, 0).getTime() - new Date(2026, 11, 10, 23, 59, 59).getTime()
  assert.deepEqual([...map], [['acme|checkout', { person: 'Juan', delay: ms, late: { unit: 'd', n: 11 }, count: 2 }]])
  // Under a day late, the text goes in hours.
  const soon = blockersByDevelopment([c({ development: 'a|b', dueOn: '2026-12-21T09:00:00-03:00' })], TODAY)
  assert.deepEqual(soon.get('a|b')?.late, { unit: 'h', n: 3 })
})

test('reads purpose, consequence, links and asks in the new and the old format', () => {
  const { items } = parseCommitments({ compromisos: [
    { id: 'n', persona: 'Ana', tarea: 'Nueva', paraQue: '  Probar   staging ', consecuencia: 'x'.repeat(300),
      enlaces: [{ titulo: 'Ticket', url: 'https://tracker.example.com/1' }, { titulo: 'Malo', url: 'javascript:alert(1)' }, ...Array.from({ length: 12 }, (_, i) => ({ titulo: `E${i}`, url: `https://e.com/${i}` }))],
      pedidos: [{ fecha: '2026-12-16T10:00:00-03:00', medio: 'Slack', enlace: 'https://chat.example.com/m/1' }, { fecha: '2026-12-18T10:00:00-03:00', medio: null, enlace: 'file:///x' }],
      pedidosExtra: 3 },
    { id: 'v', persona: 'Juan', tarea: 'Vieja', pedidos: ['2026-12-10T10:00:00-03:00', '2026-12-12T10:00:00-03:00'] }
  ] })
  const [n, v] = items
  assert.equal(n.purpose, 'Probar staging')
  assert.equal(n.consequence?.length, 200)
  assert.equal(n.links.length, 10)
  assert.equal(n.links[0].title, 'Ticket')
  assert.deepEqual(n.asks, [
    { at: '2026-12-16T10:00:00-03:00', channel: 'slack', url: 'https://chat.example.com/m/1' },
    { at: '2026-12-18T10:00:00-03:00', channel: null, url: null }
  ])
  assert.equal(n.requests, 5)
  assert.deepEqual(v.asks.map((a) => a.channel), [null, null])
  assert.equal(v.requests, 2)
  assert.deepEqual([v.purpose, v.consequence, v.links], [null, null, []])
})

test('notas: text trimmed and cut to 500, empty ones dropped, at most 30', async () => {
  const { parseNotes } = await import('./commitments')
  const notes = parseNotes([{ fecha: '2026-12-20', texto: '  hola  ' }, { fecha: '2026-12-21', texto: '   ' }, { texto: 'x'.repeat(600) }, 'nope'])
  assert.deepEqual(notes.map((n) => [n.date, n.text.length]), [['2026-12-20', 4], ['', 500]])
  assert.equal(parseNotes(Array.from({ length: 40 }, (_, i) => ({ fecha: '2026-12-01', texto: `n${i}` }))).length, 30)
})

test('replies: parsed tolerantly; days without a reply; average days to the first reply', async () => {
  const { parseResponses, daysWithoutResponse, lastResponseDay } = await import('./commitments')
  const replies = parseResponses([
    { fecha: '2026-12-18', medio: 'Slack', texto: ' ok ', cobertura: 'parcial', enlace: 'javascript:alert(1)' },
    { fecha: '2026-12-19T09:00:00-03:00', texto: 'listo', cobertura: 'total', enlace: 'https://x.test/r' },
    { fecha: '2026-12-20', texto: '  ', cobertura: 'total' },
    { texto: 'x'.repeat(600), cobertura: 'rara' },
    'nope'
  ])
  assert.deepEqual(replies.map((r) => [r.date, r.channel, r.text.length, r.url, r.coverage]), [
    ['2026-12-18', 'slack', 2, null, 'partial'],
    ['2026-12-19T09:00:00-03:00', null, 5, 'https://x.test/r', 'total'],
    ['', null, 500, null, 'partial']
  ])
  assert.equal(parseResponses(Array.from({ length: 40 }, (_, i) => ({ texto: `r${i}` }))).length, 30)
  const answered = c({ responses: replies })
  assert.equal(lastResponseDay(answered), '2026-12-19')
  assert.equal(daysWithoutResponse(answered, TODAY), 2)
  // Never answered: from the last ask, or from the request without asks.
  assert.equal(daysWithoutResponse(c({ asks: [{ at: '2026-12-17T10:00:00-03:00', channel: null, url: null }] }), TODAY), 4)
  assert.equal(daysWithoutResponse(c({}), TODAY), 5)
  const st = personStats([answered, c({ id: 'b', requestedAt: '2026-12-10T10:00:00-03:00', responses: [replies[1]] }), c({ id: 'c' })], undefined, {}, TODAY)
  // a: asked 12-16, first reply 12-18 = 2 d; b: asked 12-10, first reply 12-19 = 9 d; c has none.
  assert.equal(st.avgResponseDays, 11 / 2)
})

test('on time and "overdue" compare date and time', async () => {
  const { isOverdue } = await import('./commitments')
  const due = '2026-12-20T16:00:00-03:00'
  const st = personStats([
    c({ id: 'a', status: 'done', dueOn: due, doneAt: '2026-12-20T16:00:00-03:00' }),
    c({ id: 'b', status: 'done', dueOn: due, doneAt: '2026-12-20T16:01:00-03:00' })
  ], undefined, {}, TODAY)
  assert.equal(st.onTimePct, 50)
  assert.equal(st.avgDelay, 60000 / 86400000 / 2)
  assert.equal(isOverdue(c({ dueOn: '2026-12-21T11:59:00-03:00' }), TODAY), true)
  assert.equal(isOverdue(c({ dueOn: '2026-12-21T12:01:00-03:00' }), TODAY), false)
  assert.equal(isOverdue(c({ dueOn: '2026-12-21' }), TODAY), false)
})
