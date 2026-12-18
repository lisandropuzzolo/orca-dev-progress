// Tests the HTML panel's state and rendering in Node.
import { assert, test } from 'orca/testing'
import { textsFor } from './i18n'
import { esc, hiddenRows, initialState, receive, renderBody, renderChips, renderTop, showsFilter, statusCounts, toggleStatus, visibleRows, type State } from './panel-model'
import type { Board, Row } from './protocol'

const en = textsFor('en-US')
const es = textsFor('es-AR')

const row = (over: Partial<Row>): Row => ({
  client: 'Acme Store', title: 'Checkout', status: 'working', live: false, progress: 50, detail: '', workspaceId: null, item: null, links: [], updated: null, key: '', priority: 'medium', priorityOverride: null, filePriority: null, originalTitle: null, ...over
})

const BOARD: Board = {
  file: '~/.orca/progress.json',
  error: null,
  omitted: 0,
  rows: [
    row({ client: 'Globex', title: 'API', status: 'working', live: true, progress: 60, detail: 'Endpoints', workspaceId: 'ws-1' }),
    row({ client: 'Acme Store', title: 'Catalog', status: 'done', progress: 100 }),
    row({ client: 'Initech', title: 'Billing', status: 'needs-decision', progress: 80, workspaceId: 'ws-2', item: 620 }),
    row({ client: 'Initech', title: 'Report', status: 'needs-decision', progress: 20 })
  ]
}

const loaded = (over: Partial<State> = {}): State => ({ ...receive(initialState(), BOARD), ...over })

test('groups by client with headings, percentages and colored progress bars', () => {
  const html = renderBody(loaded(), en)
  assert.match(html, /<h2>Globex<\/h2>/)
  assert.match(html, /<h2>Initech<\/h2>/)
  assert.match(html, /<span class="pct p-working">60%<\/span>/)
  assert.match(html, /<progress class="bar b-done" max="100" value="100" aria-label="Progress of Catalog">/)
  assert.match(html, /<progress class="bar b-needs-decision"/)
  assert.match(html, /data-action="open-workspace" data-ws="ws-1"/)
  assert.match(html, /Working<\/span> <span class="live">live<\/span>/)
})

test('needs-decision is an orange dot and text, never a button; the item number is plain text', () => {
  const html = renderBody(loaded(), en)
  assert.equal((html.match(/<span class="needs-you"><span class="dot" aria-hidden="true"><\/span>Needs you<\/span>/g) ?? []).length, 2)
  assert.match(html, /<span class="muted">Item 620<\/span>/)
  assert.equal(html.includes('class="needs-you" data-action'), false)
})

test('Spanish texts for an es-* locale', () => {
  const top = renderTop(loaded({ hidden: ['Acme Store\u0000Catalog'] }), es)
  assert.match(top, /Avance de desarrollos/)
  assert.match(top, /Ocultos \(1\)/)
  assert.match(top, /aria-label="Ordenar"/)
  assert.match(top, /aria-label="Actualizar"/)
  const html = renderBody(loaded({ sortMenu: true }), es)
  assert.match(html, /<\/span>Te necesita<\/span>/)
  assert.match(html, /Ítem 620/)
  assert.match(html, /Trabajando<\/span> <span class="live">en vivo<\/span>/)
  assert.match(html, /Por urgencia/)
  assert.match(html, /aria-label="Ocultar Catalog"/)
})

test('filters, sorts flat with the client, and says when nothing matches', () => {
  const s = loaded({ query: 'GLOBEX' })
  assert.deepEqual(visibleRows(s).map((r) => r.title), ['API'])
  const urgent = loaded({ sort: 'urgency' })
  assert.deepEqual(visibleRows(urgent).map((r) => r.status), ['needs-decision', 'needs-decision', 'working', 'done'])
  assert.match(renderBody(urgent, en), /<span class="muted client">Initech<\/span>/)
  assert.match(renderBody(loaded({ query: 'zzz' }), en), /No development matches “zzz”\./)
  assert.match(renderBody(loaded({ query: 'zzz' }), es), /Ningún desarrollo coincide con «zzz»\./)
})

test('hides done rows, lists them, and prunes them when they are no longer done', () => {
  const s = loaded({ hidden: ['Acme Store\u0000Catalog'], showHidden: true })
  assert.deepEqual(hiddenRows(s).map((r) => r.title), ['Catalog'])
  assert.ok(!visibleRows(s).some((r) => r.title === 'Catalog'))
  assert.match(renderBody(s, en), /data-action="unhide" data-key="Acme%20Store%00Catalog">Show<\/button>/)
  const reopened = receive(s, { ...BOARD, rows: BOARD.rows.map((r) => (r.title === 'Catalog' ? { ...r, status: 'working' as const } : r)) })
  assert.deepEqual(reopened.hidden, [])
  assert.equal(renderTop(reopened, en).includes('Hidden ('), false)
})

test('loading, empty and error states', () => {
  assert.match(renderBody(initialState(), en), /Loading developments/)
  const empty = receive(initialState(), { file: '/x/progress.json', error: { kind: 'missing' }, rows: [], omitted: 0 })
  assert.equal(showsFilter(empty), false)
  const html = renderBody(empty, es)
  assert.match(html, /No hay desarrollos/)
  assert.match(html, /role="alert"><strong>Datos posiblemente desactualizados<\/strong><p>No existe \/x\/progress\.json<\/p>/)
  assert.match(renderBody({ ...loaded(), failure: { kind: 'open-workspace', message: 'boom' } }, en), /Could not open the workspace: boom/)
})

test('escapes text from the data file', () => {
  assert.equal(esc(`<img src=x onerror="a">'&`), '&lt;img src=x onerror=&quot;a&quot;&gt;&#39;&amp;')
  const html = renderBody(receive(initialState(), { ...BOARD, rows: [row({ title: '<b>x</b>', detail: '"><script>', client: '<i>' })] }), en)
  assert.equal(/<b>x<\/b>|<script>|<i>/.test(html), false)
})

const LINKS = [
  { title: 'ABC-1 Ticket', url: 'https://tracker.example.com/browse/ABC-1' },
  { title: '<img src=x onerror=alert(1)>', url: 'https://docs.example.com/a?b=1&c="2"' }
]

test('a detail with links is a toggle button with an arrow that opens the list', () => {
  const r = row({ title: 'API', detail: 'Endpoints', workspaceId: 'ws-1', links: LINKS })
  const closed = receive(initialState(), { ...BOARD, rows: [r] })
  const html = renderBody(closed, en)
  assert.match(html, /<button type="button" class="detail detail-toggle" data-action="toggle-links" data-key="Acme%20Store%00API" aria-expanded="false" aria-controls="(links-[0-9a-f]+)"><span class="arrow" aria-hidden="true">▸<\/span><span class="detail-text">Endpoints<\/span><\/button>/)
  const id = /aria-controls="(links-[0-9a-f]+)"/.exec(html)?.[1]
  assert.match(html, new RegExp(`<ul class="links" id="${id}" aria-label="Links of API" hidden>`))

  const open = renderBody({ ...closed, expanded: ['Acme Store\u0000API'] }, en)
  assert.match(open, /aria-expanded="true"/)
  assert.match(open, /<span class="arrow" aria-hidden="true">▾<\/span><span class="detail-text">Endpoints<\/span>/)
  assert.match(open, new RegExp(`<ul class="links" id="${id}" aria-label="Links of API">`))
  assert.match(open, /data-action="open-link" data-url="https:\/\/tracker.example.com\/browse\/ABC-1"[^>]*>ABC-1 Ticket<\/button>/)
  // The toggle is its own button: it is not the workspace or the item button.
  assert.equal(/data-action="toggle-links"[^>]*data-ws=/.test(open), false)
})

test('links are escaped and an empty detail shows the link count', () => {
  const r = row({ title: 'API', detail: '', links: LINKS })
  const s = { ...receive(initialState(), { ...BOARD, rows: [r] }), expanded: ['Acme Store\u0000API'] }
  const html = renderBody(s, en)
  assert.match(html, /<span class="arrow" aria-hidden="true">▾<\/span><span class="detail-text">Links \(2\)<\/span>/)
  assert.match(renderBody(s, es), /<span class="arrow" aria-hidden="true">▾<\/span><span class="detail-text">Enlaces \(2\)<\/span>/)
  assert.equal(html.includes('<img'), false)
  assert.match(html, />&lt;img src=x onerror=alert\(1\)&gt;<\/button>/)
  assert.match(html, /data-url="https:\/\/docs.example.com\/a\?b=1&amp;c=&quot;2&quot;"/)
})

test('a row without links keeps its plain detail text', () => {
  const html = renderBody(receive(initialState(), { ...BOARD, rows: [row({ detail: 'Plain' })] }), en)
  assert.match(html, /<p class="detail">Plain<\/p>/)
  assert.equal(html.includes('toggle-links'), false)
})

test('the hide button on done rows has a check and visible text', () => {
  const html = renderBody(loaded(), en)
  assert.match(html, /<button type="button" class="hide-button" data-action="hide" data-key="Acme%20Store%00Catalog" aria-label="Hide Catalog"><span aria-hidden="true">✓<\/span> Hide<\/button>/)
  assert.match(renderBody(loaded(), es), /<span aria-hidden="true">✓<\/span> Ocultar<\/button>/)
  assert.equal((html.match(/data-action="hide"/g) ?? []).length, 1)
})

test('too large files and omitted rows are explained', () => {
  const big = receive(initialState(), { file: '/x/progress.json', error: { kind: 'too-large', size: 600 * 1024, max: 512 * 1024 }, rows: [], omitted: 0 })
  assert.match(renderBody(big, en), /\/x\/progress\.json is 600 KB; the panel reads files up to 512 KB\./)
  assert.match(renderBody(big, es), /pesa 600 KB; el panel lee archivos de hasta 512 KB\./)
  assert.match(renderBody(loaded({ board: { ...BOARD, omitted: 7 } }), es), /Hay 7 desarrollos más que no se muestran \(límite 200\)\./)
})

test('status chips: none on shows all; several on show any of them', () => {
  const s = loaded()
  assert.equal(visibleRows(s).length, 4)
  const done = toggleStatus(s, 'done')
  assert.deepEqual(visibleRows(done).map((r) => r.title), ['Catalog'])
  const both = toggleStatus(done, 'working')
  assert.deepEqual(both.statuses, ['working', 'done'])
  assert.deepEqual(visibleRows(both).map((r) => r.title).sort(), ['API', 'Catalog'])
  assert.deepEqual(toggleStatus(both, 'done').statuses, ['working'])
})

test('status chips combine with the text filter (AND) and count after it, without hidden rows', () => {
  const s = loaded({ query: 'initech' })
  assert.deepEqual(statusCounts(s), { working: 0, 'needs-decision': 2, waiting: 0, done: 0 })
  assert.deepEqual(visibleRows(toggleStatus(s, 'needs-decision')).map((r) => r.title), ['Billing', 'Report'])
  assert.deepEqual(visibleRows(toggleStatus(s, 'working')), [])
  assert.match(renderBody(toggleStatus(s, 'working'), en), /No development matches “initech”\./)
  assert.match(renderBody(toggleStatus(loaded(), 'waiting'), es), /Ningún desarrollo coincide con los filtros\./)
  const hidden = loaded({ hidden: ['Acme Store\u0000Catalog'] })
  assert.equal(statusCounts(hidden).done, 0)
  assert.equal(statusCounts(loaded()).done, 1)
})

test('chips render as toggle buttons with counters and a Clear button when any is on', () => {
  const off = renderChips(loaded(), es)
  assert.match(off, /role="group" aria-label="Filtrar por estado"/)
  assert.match(off, /<button type="button" class="chip c-working" data-action="toggle-status" data-status="working" aria-pressed="false"><span class="dot" aria-hidden="true"><\/span>Trabajando \(1\)<\/button>/)
  assert.match(off, /Te necesita \(2\)/)
  assert.match(off, /En espera \(0\)/)
  assert.match(off, /Listo \(1\)/)
  assert.equal(off.includes('clear-statuses'), false)
  const on = renderChips(toggleStatus(loaded(), 'done'), en)
  assert.match(on, /data-status="done" aria-pressed="true"/)
  assert.match(on, /data-action="clear-statuses">Clear<\/button>/)
})

const NOW = Date.parse('2026-12-18T12:00:00Z')
const daysAgo = (d: number): string => new Date(NOW - d * 86400000).toISOString()

test('shows the age next to the detail, computed at draw time', () => {
  const rows = [
    row({ title: 'A', detail: 'Doing', updated: daysAgo(3) }),
    row({ title: 'B', detail: '', updated: new Date(NOW - 2 * 3600000).toISOString() }),
    row({ title: 'C', detail: 'No date' }),
    row({ title: 'D', detail: 'X', updated: new Date(NOW - 20000).toISOString() })
  ]
  const s = receive(initialState(), { ...BOARD, rows })
  const html = renderBody(s, en, NOW)
  assert.match(html, /<p class="detail">Doing · <span class="age">3 d ago<\/span><\/p>/)
  assert.match(html, /<p class="detail"><span class="age">2 h ago<\/span><\/p>/)
  assert.match(html, /<p class="detail">No date<\/p>/)
  assert.match(html, /<span class="age">just now<\/span>/)
  assert.match(renderBody(s, es, NOW), /<span class="age">hace 3 d<\/span>/)
})

test('marks rows not done and unchanged for more than 7 days as stale', () => {
  const rows = [
    row({ title: 'Old', status: 'waiting', updated: daysAgo(9) }),
    row({ title: 'Old done', status: 'done', updated: daysAgo(30) }),
    row({ title: 'Week', status: 'working', updated: daysAgo(7) })
  ]
  const html = renderBody(receive(initialState(), { ...BOARD, rows }), es, NOW)
  assert.match(html, /<span class="age stale" title="Sin cambios hace 9 días">hace 9 d · estancada<\/span>/)
  assert.equal((html.match(/age stale/g) ?? []).length, 1)
})

test('with links the age sits beside the toggle, outside the button', () => {
  const r = row({ title: 'L', detail: 'Doc', updated: daysAgo(1), links: [{ title: 'T', url: 'https://e.com/' }] })
  const html = renderBody(receive(initialState(), { ...BOARD, rows: [r] }), en, NOW)
  assert.match(html, /<div class="detail-line"><button[^>]*data-action="toggle-links"[^>]*>.*?<\/button><span class="age">1 d ago<\/span><\/div>/)
})

test('each row has a priority mark and select with five levels; auto shows the file priority', () => {
  const rows = [
    row({ title: 'Own', key: 'acme store|own', priority: 'highest', priorityOverride: 'highest', filePriority: 'low' }),
    row({ title: 'File', key: 'acme store|file', priority: 'lowest', filePriority: 'lowest' }),
    row({ title: 'None', key: 'acme store|none' })
  ]
  const html = renderBody(receive(initialState(), { ...BOARD, rows }), es, NOW)
  assert.match(html, /<span class="prio pr-highest"><span class="prio-mark" aria-hidden="true">▲▲<\/span><select class="prio-select" data-key="acme%20store%7Cown" aria-label="Prioridad de Own"><option value="">Baja \(auto\)<\/option><option value="highest" selected>Máxima<\/option><option value="high">Alta<\/option><option value="medium">Media<\/option><option value="low">Baja<\/option><option value="lowest">Mínima<\/option><\/select>/)
  assert.match(html, /<span class="prio pr-lowest"><span class="prio-mark" aria-hidden="true">▼▼<\/span>.*?<option value="" selected>Mínima \(auto\)<\/option>/)
  assert.match(html, /<span class="prio pr-medium"><span class="prio-mark" aria-hidden="true">=<\/span>.*?<option value="" selected>Media \(auto\)<\/option>/)
  const en = renderBody(receive(initialState(), { ...BOARD, rows }), textsFor('en'), NOW)
  assert.match(en, /<option value="highest" selected>Highest<\/option>.*<option value="lowest">Lowest<\/option>/)
})

test('sort by priority: high first, ties by status urgency', () => {
  const rows = [
    row({ title: 'Lowest', priority: 'lowest', status: 'needs-decision' }),
    row({ title: 'Highest', priority: 'highest', status: 'done' }),
    row({ title: 'Low', priority: 'low', status: 'needs-decision' }),
    row({ title: 'High waiting', priority: 'high', status: 'waiting' }),
    row({ title: 'Medium', priority: 'medium', status: 'working' }),
    row({ title: 'High urgent', priority: 'high', status: 'needs-decision' })
  ]
  const s = { ...receive(initialState(), { ...BOARD, rows }), sort: 'priority' as const }
  assert.deepEqual(visibleRows(s).map((r) => r.title), ['Highest', 'High urgent', 'High waiting', 'Medium', 'Low', 'Lowest'])
  assert.match(renderBody({ ...s, sortMenu: true }, es, NOW), /Por prioridad/)
})

test('the owner title shows with a * mark whose tooltip has the original title', () => {
  const r = row({ title: 'Pago <nuevo>', originalTitle: 'Checkout', key: 'acme store|checkout', workspaceId: 'ws-1' })
  const html = renderBody(receive(initialState(), { ...BOARD, rows: [r] }), es, NOW)
  assert.match(html, /<button type="button" class="row-title" data-action="open-workspace" data-ws="ws-1" data-edit-key="acme%20store%7Ccheckout" title="Título original: Checkout" aria-label="Abrir Pago &lt;nuevo&gt;">Pago &lt;nuevo&gt;<\/button><span class="title-mark" title="Título original: Checkout"[^>]*>\*<\/span>/)
  assert.match(html, /data-action="edit-title" data-edit-key="acme%20store%7Ccheckout" aria-label="Editar el título de Pago &lt;nuevo&gt; \(F2\)"/)
  const plain = renderBody(receive(initialState(), { ...BOARD, rows: [row({ title: 'Plain', key: 'a|plain' })] }), en, NOW)
  assert.equal(plain.includes('title-mark'), false)
  assert.match(plain, /<span class="row-title" tabindex="0" data-edit-key="a%7Cplain" title="Plain">Plain<\/span>/)
})

test('editing renders an escaped input limited to 100 characters instead of the title', () => {
  const r = row({ title: 'A "quoted" <title>', key: 'acme store|a' })
  const s = { ...receive(initialState(), { ...BOARD, rows: [r] }), editing: 'acme store|a' }
  const html = renderBody(s, en, NOW)
  assert.match(html, /<input class="title-input" type="text" data-edit-key="acme%20store%7Ca" value="A &quot;quoted&quot; &lt;title&gt;" maxlength="100" aria-label="New title for A &quot;quoted&quot; &lt;title&gt;\. Enter saves, Escape cancels; empty restores the original\." \/>/)
  assert.equal(html.includes('data-action="open-workspace"'), false)
})

test('the text filter finds a row by the owner title and by the original title', () => {
  const r = row({ title: 'Pago nuevo', originalTitle: 'Checkout', key: 'acme store|checkout' })
  const s = receive(initialState(), { ...BOARD, rows: [r] })
  assert.equal(visibleRows({ ...s, query: 'pago' }).length, 1)
  assert.equal(visibleRows({ ...s, query: 'CHECKOUT' }).length, 1)
  // Hiding and the link toggle key off the original title, so renaming keeps them.
  assert.equal(hiddenRows({ ...receive(initialState(), { ...BOARD, rows: [{ ...r, status: 'done' }] }), hidden: ['Acme Store\u0000Checkout'] }).length, 1)
})
