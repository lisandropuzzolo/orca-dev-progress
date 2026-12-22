// Tests the HTML panel's state and rendering in Node.
import { assert, test } from 'orca/testing'
import { textsFor } from './i18n'
import { currentOf, esc, focusRow, idleCount, idleOf, filterPlaceholder, hiddenRows, initialState, receive, renderBody, renderChips, renderTop, rowMatches, showsFilter, statusCounts, toggleField, toggleStatus, visibleRows, type State, visibleTree } from './panel-model'
import type { Board, Row } from './protocol'

const en = textsFor('en-US')
const es = textsFor('es-AR')

const row = (over: Partial<Row>): Row => ({
  client: 'Acme Store', title: 'Checkout', status: 'working', live: false, progress: 50, detail: '', current: null, workspaceId: null, item: null, links: [], updated: null, due: null, description: null, key: '', priority: 'medium', priorityOverride: null, filePriority: null, originalTitle: null, parent: null, weight: 1, blockedBy: null, ...over
})

const BOARD: Board = {
  file: '/home/user/.orca/progress.json',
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

test('needs-decision is a dot and text; the item number shows as text', () => {
  const html = renderBody(loaded(), en)
  assert.match(html, /<span class="needs-you"><span class="dot" aria-hidden="true"><\/span>Needs you<\/span>/)
  assert.match(html, /Item 620/)
  assert.equal(html.includes('data-action="open-item"'), false)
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
  assert.deepEqual(statusCounts(s), { working: 0, 'needs-decision': 2, blocked: 0, waiting: 0, done: 0 })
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

const QUEUE: Board = {
  file: '~/.orca/progress.json',
  error: null,
  omitted: 0,
  rows: [
    row({ client: '', title: 'Orchestrator queue', key: '|orchestrator queue', progress: 0 }),
    ...Array.from({ length: 49 }, (_, i) => row({ client: '', title: `Q${i}`, key: `|q${i}`, parent: '|orchestrator queue', status: 'waiting', progress: 0 })),
    row({ client: 'Acme Store', title: 'Rollout', key: 'acme store|rollout', progress: 0 }),
    row({ client: 'Acme Store', title: 'Stage A', key: 'acme store|stage a', parent: 'acme store|rollout', status: 'done', progress: 100, links: [{ title: 'Doc', url: 'https://e.com/doc' }] }),
    row({ client: 'Acme Store', title: 'Stage B', key: 'acme store|stage b', parent: 'acme store|rollout', status: 'needs-decision', progress: 40, item: 7, priority: 'highest' }),
    row({ client: 'Acme Store', title: 'Solo', key: 'acme store|solo', status: 'working', progress: 10 })
  ]
}

test('a parent is a folded card: derived %, "N of M done · N waiting", no select, stages hidden', () => {
  const s = receive(initialState(), QUEUE)
  assert.deepEqual(visibleRows(s).map((r) => r.title), ['Orchestrator queue', 'Rollout', 'Solo'])
  const html = renderBody(s, es, NOW)
  assert.match(html, /<li class="row parent" data-status="waiting"[\s\S]*?Orchestrator queue[\s\S]*?<span class="pct p-waiting" title="Promedio ponderado de sus etapas">0%<\/span>/)
  assert.match(html, /aria-expanded="false" aria-controls="stages-[0-9a-f]+"><span class="arrow" aria-hidden="true">▸<\/span>49 etapas<\/button><span class="stage-summary">0 de 49 etapas listas · 49 en espera<\/span>/)
  assert.equal(html.includes('Q12'), false)
  // Rollout: (100 + 40) / 2 = 70; needs-decision from Stage B; priority from it, not editable.
  assert.match(html, /<li class="row parent" data-status="needs-decision" data-priority="highest"[^>]*>[\s\S]*?Rollout[\s\S]*?>70%</)
  assert.match(html, /<span class="prio-derived" title="La mayor de sus etapas">Máxima<\/span>/)
  assert.equal((html.match(/class="prio-select"/g) ?? []).length, 1)
  assert.match(html, /1 de 2 etapas listas · 1 te necesita/)
})

test('opening a parent shows its stages as cards, with inherited links marked', () => {
  const s = { ...receive(initialState(), QUEUE), openParents: ['acme store|rollout'], expanded: ['Acme Store\u0000Rollout'] }
  const html = renderBody(s, es, NOW)
  assert.match(html, /aria-expanded="true"[^>]*><span class="arrow" aria-hidden="true">▾<\/span>2 etapas/)
  assert.match(html, /<ul class="rows stages"[^>]*>[\s\S]*Stage A[\s\S]*Stage B/)
  assert.match(html, />Doc<\/button> <span class="from muted">↳ de Stage A<\/span>/)
  assert.match(html, /1 enlace de sus etapas/)
})

test('filters reach stages; hiding a done stage keeps the parent %; chips count tasks only', () => {
  const s = receive(initialState(), QUEUE)
  assert.deepEqual(visibleRows({ ...s, query: 'stage b' }).map((r) => r.title), ['Rollout'])
  assert.deepEqual(visibleTree({ ...s, query: 'stage b' })[0].children.map((n) => n.row.title), ['Stage B'])
  assert.deepEqual(visibleRows({ ...s, statuses: ['working'] }).map((r) => r.title), ['Solo'])
  const hidden = { ...s, hidden: ['Acme Store\u0000Stage A'] }
  assert.equal(visibleTree(hidden).find((n) => n.row.title === 'Rollout')?.row.progress, 70)
  assert.deepEqual(statusCounts(s), { working: 1, 'needs-decision': 1, blocked: 0, waiting: 49, done: 1 })
})

test('blocked has its own chip and stripe; "due" shows on its own line, red when past and not done', () => {
  const rows = [
    row({ title: 'Wall', key: 'a|wall', status: 'blocked', detail: 'Waiting for the vendor API', due: '2026-12-10' }),
    row({ title: 'Late', key: 'a|late', status: 'working', due: '2026-12-15' }),
    row({ title: 'Future', key: 'a|future', status: 'waiting', due: '2026-12-30' }),
    row({ title: 'Done late', key: 'a|done late', status: 'done', due: '2026-12-01' })
  ]
  const s = receive(initialState(), { ...BOARD, rows })
  assert.match(renderChips(s, es), /data-status="blocked" aria-pressed="false"><span class="dot" aria-hidden="true"><\/span>Bloqueado \(1\)<\/button>/)
  const html = renderBody(s, es, NOW)
  assert.match(html, /<li class="row" data-status="blocked"/)
  assert.match(html, /<span class="status s-blocked"><span class="dot" aria-hidden="true"><\/span>Bloqueado<\/span>/)
  assert.match(html, /<div class="row-flags"><span class="due late" title="pasó la fecha prevista">hasta 10\/12<\/span><\/div>/)
  assert.match(html, /<span class="due">hasta 30\/12<\/span>/)
  assert.match(html, /<span class="due">hasta 1\/12<\/span>/)
  assert.deepEqual(visibleRows({ ...s, sort: 'urgency' }).map((r) => r.title), ['Wall', 'Late', 'Future', 'Done late'])
})

test('a Markdown description is folded behind a toggle and renders safely when open', () => {
  const r = row({ title: 'API', key: 'a|api', description: '## Alcance\n- **Login** con [SSO](https://docs.example.com/sso)\n- <script>alert(1)</script>\n[x](javascript:alert(1))' })
  const s = receive(initialState(), { ...BOARD, rows: [r, row({ title: 'Plain', key: 'a|plain' })] })
  const closed = renderBody(s, es, NOW)
  assert.match(closed, /<button type="button" class="detail-toggle desc-toggle" data-action="toggle-description" data-key="a%7Capi" aria-expanded="false" aria-controls="desc-[0-9a-f]+"><span class="arrow" aria-hidden="true">▸<\/span><span class="detail-text">Descripción<\/span><\/button><div class="md" id="desc-[0-9a-f]+" role="region" aria-label="Descripción de API" hidden><\/div>/)
  assert.equal((closed.match(/toggle-description/g) ?? []).length, 1)
  const open = renderBody({ ...s, openDescriptions: ['a|api'] }, en, NOW)
  assert.match(open, /aria-expanded="true"[^>]*><span class="arrow" aria-hidden="true">▾<\/span><span class="detail-text">Description<\/span>/)
  assert.match(open, /<h5>Alcance<\/h5><ul><li><strong>Login<\/strong> con <button type="button" class="link" data-action="open-link" data-url="https:\/\/docs\.example\.com\/sso"/)
  assert.match(open, /<li>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/li>/)
  assert.equal(/<script|data-url="javascript/i.test(open), false)
})

test('"held up by" says hours under a day late, days after, and is red only when late', () => {
  const board = (blockedBy: Row['blockedBy']): Board => ({ ...BOARD, rows: [row({ key: 'acme store|checkout', blockedBy })] })
  const html = (b: Row['blockedBy']) => renderBody(receive(initialState(), board(b)), es)
  assert.match(html({ person: 'Ana', delay: 3 * 3600000, late: { unit: 'h', n: 3 }, count: 1 }), /class="blocked late"[^>]*>Frenada por Ana · atrasado 3 h<\/button>/)
  assert.match(html({ person: 'Ana', delay: 4 * 86400000, late: { unit: 'd', n: 4 }, count: 2 }), />Frenada por Ana \+1 · atrasado 4 días<\/button>/)
  assert.match(html({ person: 'Ana', delay: -3600000, late: null, count: 1 }), /class="blocked"[^>]*>Frenada por Ana · en plazo<\/button>/)
})

test('text filter: client, title and detail, partial, without case or accents (regression: "distri")', () => {
  const s = (query: string) =>
    loaded({ query, board: { ...BOARD, rows: [
      row({ key: 'northwind traders|catalogo', client: 'Northwind Traders', title: 'Catálogo', detail: 'Importación de precios' }),
      row({ key: 'acme|envio', client: 'Acme', title: 'Envío gratis en listados', detail: 'Ícono y tooltip' })
    ] } })
  const titles = (q: string) => visibleRows(s(q)).map((r) => r.title)
  assert.deepEqual(titles('north'), ['Catálogo'])
  assert.deepEqual(titles('NORTHWIND TRA'), ['Catálogo'])
  assert.deepEqual(titles('  traders '), ['Catálogo'])
  assert.deepEqual(titles('nórthwind'), ['Catálogo'])
  assert.deepEqual(titles('envio'), ['Envío gratis en listados'])
  assert.deepEqual(titles('catalogo'), ['Catálogo'])
  assert.deepEqual(titles('importacion'), ['Catálogo'])
  assert.deepEqual(titles('ICONO'), ['Envío gratis en listados'])
  assert.deepEqual(titles('nada'), [])
})

test('text filter on stages: a matching stage shows its parent unfolded with only the matching stages', () => {
  const board: Board = { ...BOARD, rows: [
    row({ key: 'globex|payments', client: 'Globex', title: 'Globex Payments', status: 'working' }),
    row({ key: 'globex|webhook', client: 'Globex', title: 'Payments webhook', parent: 'globex|payments', status: 'working' }),
    row({ key: 'globex|fin', client: 'Globex', title: 'Pantalla de fin de compra', parent: 'globex|payments', status: 'waiting' }),
    row({ key: 'otro|x', client: 'Otro', title: 'Otra cosa' })
  ] }
  const s = (query: string) => ({ ...receive(initialState(), board), query })
  const stagesOf = (q: string) => visibleTree(s(q)).map((n) => [n.row.title, n.children.map((c) => c.row.title)])
  // Only a stage matches: the parent shows with that stage, unfolded.
  assert.deepEqual(stagesOf('WEBHOOK'), [['Globex Payments', ['Payments webhook']]])
  const html = renderBody(s('webhook'), es)
  assert.match(html, /data-action="toggle-stages"[^>]*aria-expanded="true"/)
  assert.match(html, /Payments webhook/)
  assert.equal(html.includes('Pantalla de fin de compra'), false)
  assert.match(html, /<span class="muted">1 de 2 etapas coincide con el filtro<\/span>/)
  assert.deepEqual(statusCounts(s('webhook')), { working: 1, 'needs-decision': 0, blocked: 0, waiting: 0, done: 0 })
  // The parent or its client matches: all its stages, folded as usual.
  assert.deepEqual(stagesOf('payments'), [['Globex Payments', ['Payments webhook', 'Pantalla de fin de compra']]])
  assert.deepEqual(stagesOf('globex'), [['Globex Payments', ['Payments webhook', 'Pantalla de fin de compra']]])
  assert.match(renderBody(s('payments'), es), /data-action="toggle-stages"[^>]*aria-expanded="false"/)
  assert.deepEqual(statusCounts(s('payments')), { working: 1, 'needs-decision': 0, blocked: 0, waiting: 1, done: 0 })
})

const FIELD_BOARD: Board = { ...BOARD, rows: [
  row({ key: 'northwind|catalogo', client: 'Northwind Traders', title: 'Catálogo', detail: 'Precios mayoristas', description: 'Uses the **API** of Zeta', links: [{ title: 'Ticket ABC-77', url: 'https://jira.example.com/ABC-77' }], status: 'needs-decision', item: 620, priority: 'high' }),
  row({ key: 'globex|mp', client: 'Globex', title: 'Globex Payments', status: 'working' }),
  row({ key: 'globex|webhook', client: 'Globex', title: 'Webhook de catálogo', parent: 'globex|mp', status: 'working' }),
  row({ key: 'globex|fin', client: 'Globex', title: 'Fin de compra', parent: 'globex|mp', status: 'waiting' })
] }
const fieldState = (query: string, fields: State['fields'] = []): State => ({ ...receive(initialState(), FIELD_BOARD), query, fields })
const tree = (s: State) => visibleTree(s).map((n) => [n.row.title, n.children.map((c) => c.row.title)])

test('field menu: the text box looks only in the chosen fields; none chosen looks in all', () => {
  // "catalogo" is in a development title and in a stage title.
  assert.deepEqual(tree(fieldState('catalogo')), [['Catálogo', []], ['Globex Payments', ['Webhook de catálogo']]])
  assert.deepEqual(tree(fieldState('catalogo', ['title'])), [['Catálogo', []]])
  // "Stage / subtask" looks only in stages: the parent shows with the matching stage.
  assert.deepEqual(tree(fieldState('CATÁLOGO', ['stage'])), [['Globex Payments', ['Webhook de catálogo']]])
  assert.match(renderBody(fieldState('catalogo', ['stage']), es), /data-action="toggle-stages"[^>]*aria-expanded="true"/)
  assert.deepEqual(tree(fieldState('north', ['title', 'detail'])), [])
  assert.deepEqual(tree(fieldState('north', ['client'])), [['Catálogo', []]])
  // Client of a parent: all its stages.
  assert.deepEqual(tree(fieldState('globex', ['client'])), [['Globex Payments', ['Webhook de catálogo', 'Fin de compra']]])
})

test('each field: detail, description, links, status, priority and item, without case or accents', () => {
  const r = FIELD_BOARD.rows[0]
  const yes = (q: string, f: State['fields'][number]) => assert.equal(rowMatches(r, q, [f]), true, `${q} in ${f}`)
  const no = (q: string, f: State['fields'][number]) => assert.equal(rowMatches(r, q, [f]), false, `${q} not in ${f}`)
  yes('mayorista', 'detail'); no('mayorista', 'title')
  yes('zeta', 'description'); no('zeta', 'detail')
  yes('abc-77', 'links'); yes('jira.example', 'links'); no('jira', 'description')
  yes('te necesita', 'status'); yes('needs you', 'status'); yes('needs-decision', 'status'); no('trabajando', 'status')
  yes('ALTA', 'priority'); yes('high', 'priority'); no('baja', 'priority')
  yes('620', 'item'); yes('#620', 'item'); no('621', 'item')
  // No field chosen: every field.
  for (const q of ['north', 'zeta', 'abc-77', 'te necesita', 'alta', '620']) assert.equal(rowMatches(r, q), true, q)
})

test('field menu button, menu, "All fields" and placeholder; status chips stay as they are', () => {
  const off = renderTop(fieldState(''), es)
  assert.match(off, /data-action="toggle-fields" aria-label="Campos del filtro: Buscar en todos los campos"[^>]*aria-expanded="false"><svg/)
  assert.equal(off.includes('class="badge"'), false)
  const s = toggleField(toggleField(fieldState(''), 'stage'), 'client')
  assert.deepEqual(s.fields, ['client', 'stage'])
  const on = renderTop({ ...s, fieldMenu: true }, es)
  assert.match(on, /class="icon-button field-button on" data-action="toggle-fields" aria-label="Campos del filtro: 2 campos elegidos"[^>]*aria-expanded="true">.*<span class="badge" aria-hidden="true">2<\/span>/)
  const menu = renderBody({ ...s, fieldMenu: true }, es)
  assert.match(menu, /<fieldset class="menu" aria-label="Campos del filtro"><legend>Campos del filtro<\/legend><button[^>]*>Buscar en todos los campos<\/button><label class="option"><input type="checkbox" name="field" value="client" checked \/> Cliente<\/label><label class="option"><input type="checkbox" name="field" value="title" \/> Título<\/label>/)
  assert.match(menu, /value="stage" checked \/> Etapa\/subtarea/)
  assert.match(menu, /<legend>Campos del filtro<\/legend><button type="button" class="text-button all-fields" data-action="clear-fields" aria-pressed="false">Buscar en todos los campos<\/button>/)
  assert.match(renderBody({ ...fieldState(''), fieldMenu: true }, en), /aria-pressed="true">Search all fields<\/button>/)
  assert.equal(filterPlaceholder(s, es), 'Filtrar por cliente o etapa/subtarea')
  assert.equal(filterPlaceholder(toggleField(s, 'item'), en), 'Filter by client, stage/subtask or item (number)')
  assert.equal(filterPlaceholder(fieldState(''), en), 'Filter in all fields')
  assert.deepEqual(toggleField(s, 'client').fields, ['stage'])
  // The chips count the same with or without chosen fields when there is no text.
  assert.deepEqual(statusCounts(s), statusCounts(fieldState('')))
  assert.equal(renderChips(s, es), renderChips(fieldState(''), es))
})

test('"ahora": a working card shows what is being done now; other states and missing ones show nothing', () => {
  const html = (rows: Row[], texts = es) => renderBody(receive(initialState(), { ...BOARD, rows }), texts)
  const card = html([row({ key: 'a|uno', status: 'working', detail: 'Lanzado: child con plan', current: 'corriendo tests por el QA' })])
  // Same line as the status: "● Trabajando · corriendo tests por el QA"; focusable, full text in title and label.
  assert.match(card, /<div class="row-meta"><span class="status-line"><span class="status s-working"><span class="dot" aria-hidden="true"><\/span>Trabajando<\/span><span class="current" tabindex="0" title="corriendo tests por el QA" aria-label="Ahora: corriendo tests por el QA"><span class="current-sep" aria-hidden="true">·<\/span><span class="current-text" aria-hidden="true">corriendo tests por el QA<\/span><\/span><\/span><span class="prio/)
  // No separate line under the status any more.
  assert.equal(card.includes('<p class="current"'), false)
  // The detail stays as it was.
  assert.match(card, /Lanzado: child con plan/)
  assert.match(html([row({ key: 'a|uno', status: 'working', current: 'x' })], en), /aria-label="Now: x"/)
  // A leftover "ahora" on a row that is not working, or no "ahora": the card is as before.
  assert.equal(html([row({ key: 'a|uno', status: 'waiting', current: 'viejo' })]).includes('class="current"'), false)
  assert.equal(html([row({ key: 'a|uno', status: 'working' })]).includes('class="current"'), false)
})

test('"ahora" on a working parent: its own, else the first working stage with +N', () => {
  const rows = (parentNow: string | null) => [
    row({ key: 'b|mp', client: 'B', title: 'Globex Pay', status: 'waiting', current: parentNow }),
    row({ key: 'b|webhook', client: 'B', title: 'Webhook', parent: 'b|mp', status: 'working', current: 'corrigiendo CSS' }),
    row({ key: 'b|fin', client: 'B', title: 'Fin de compra', parent: 'b|mp', status: 'working', current: 'esperando QA' }),
    row({ key: 'b|otra', client: 'B', title: 'Otra', parent: 'b|mp', status: 'waiting', current: 'viejo' })
  ]
  const top = (r: Row[]) => visibleTree(receive(initialState(), { ...BOARD, rows: r }))[0]
  assert.deepEqual(currentOf(top(rows(null))), { text: 'corrigiendo CSS', stage: 'Webhook', more: 1 })
  const html = renderBody(receive(initialState(), { ...BOARD, rows: rows(null) }), es)
  assert.match(html, /<span class="current" tabindex="0" title="Webhook: corrigiendo CSS" aria-label="Ahora: Webhook: corrigiendo CSS \(\+1 etapa\)"><span class="current-sep" aria-hidden="true">·<\/span><span class="current-text" aria-hidden="true">corrigiendo CSS<\/span><span class="current-more" aria-hidden="true">\+1 etapa<\/span><\/span>/)
  // No stage name on the line (not even a long one): only in the tooltip.
  const long = rows(null).map((r) => (r.key === 'b|webhook' ? { ...r, title: 'Free shipping notice on the cart total' } : r))
  const longHtml = renderBody(receive(initialState(), { ...BOARD, rows: long }), es)
  assert.equal(longHtml.includes('current-stage'), false)
  assert.match(longHtml, /title="Free shipping notice on the cart total: corrigiendo CSS"[^>]*><span class="current-sep" aria-hidden="true">·<\/span><span class="current-text" aria-hidden="true">corrigiendo CSS<\/span>/)
  // A parent's own "ahora" counts only if its own status is working.
  assert.deepEqual(currentOf(top(rows('mirando todo')))?.stage, 'Webhook')
  const own = rows('mirando todo').map((r) => (r.key === 'b|mp' ? { ...r, status: 'working' as const } : r))
  assert.deepEqual(currentOf(top(own)), { text: 'mirando todo', stage: null, more: 0 })
})

test('the "Detail" field of the filter also looks in "ahora"', () => {
  const r = row({ key: 'a|uno', status: 'working', detail: 'Lanzado', current: 'corrigiendo CSS' })
  assert.equal(rowMatches(r, 'css', ['detail']), true)
  assert.equal(rowMatches(r, 'css', ['title']), false)
  assert.equal(rowMatches(r, 'css'), true)
})

const IDLE_NOW = Date.parse('2026-12-21T15:00:00-03:00')
const hoursAgo = (h: number) => new Date(IDLE_NOW - h * 3600000).toISOString()
const IDLE_ROWS = [
  row({ key: 'a|uno', client: 'A', title: 'Uno', status: 'working', updated: hoursAgo(3) }),
  row({ key: 'a|dos', client: 'A', title: 'Dos', status: 'working', updated: hoursAgo(1) }),
  row({ key: 'a|tres', client: 'A', title: 'Tres', status: 'waiting', updated: hoursAgo(9) }),
  row({ key: 'a|vivo', client: 'A', title: 'Vivo', status: 'working', live: true, updated: hoursAgo(9) }),
  row({ key: 'b|madre', client: 'B', title: 'Madre', status: 'waiting', updated: hoursAgo(0) }),
  row({ key: 'b|e1', client: 'B', title: 'Etapa 1', parent: 'b|madre', status: 'working', updated: hoursAgo(26) }),
  row({ key: 'b|e2', client: 'B', title: 'Etapa 2', parent: 'b|madre', status: 'working', updated: hoursAgo(5) })
]
const idleState = (over: Partial<State> = {}): State => ({ ...receive(initialState(), { ...BOARD, rows: IDLE_ROWS }), ...over })

test('"no movement": working leaves past the hours; not waiting, not live; a parent takes its longest stage', () => {
  const html = renderBody(idleState(), es, IDLE_NOW)
  assert.match(html, /Uno[\s\S]*?<span class="idle" title="Trabajando, pero la fila no cambia hace más de 2 h[^"]*">sin movimiento hace 3 h<\/span>/)
  const card = (title: string) => html.slice(html.indexOf(`>${title}<`), html.indexOf('</li>', html.indexOf(`>${title}<`)))
  assert.equal(card('Dos').includes('class="idle"'), false)
  assert.equal(card('Tres').includes('class="idle"'), false)
  assert.equal(card('Vivo').includes('class="idle"'), false)
  const tree = visibleTree(idleState(), IDLE_NOW)
  const madre = tree.find((n) => n.row.title === 'Madre')
  assert.equal(Math.round((idleOf(madre as never, IDLE_NOW, 2) as number) / 3600000), 26)
  assert.match(html, /Madre[\s\S]*?sin movimiento hace 1 d/)
  // The setting changes the hours.
  assert.equal(idleCount(idleState({ idleHours: 4 }), IDLE_NOW), 2)
  assert.match(renderBody(idleState(), en, IDLE_NOW), /no movement for 3 h/)
})

test('"No movement (N)" chip: shows only when some task has none, filters with AND, Clear turns it off', () => {
  assert.equal(idleCount(idleState(), IDLE_NOW), 3)
  assert.match(renderChips(idleState(), es, IDLE_NOW), /<button type="button" class="chip c-idle" data-action="toggle-idle" aria-pressed="false"><span class="dot" aria-hidden="true"><\/span>Sin movimiento \(3\)<\/button><\/div>/)
  const calm = { ...receive(initialState(), { ...BOARD, rows: [row({ key: 'a|uno', status: 'working', updated: hoursAgo(1) })] }) }
  assert.equal(renderChips(calm, es, IDLE_NOW).includes('c-idle'), false)
  const on = idleState({ idleOnly: true })
  assert.deepEqual(visibleTree(on, IDLE_NOW).map((n) => [n.row.title, n.children.map((c) => c.row.title)]), [['Uno', []], ['Madre', ['Etapa 1', 'Etapa 2']]])
  assert.match(renderChips(on, en, IDLE_NOW), /aria-pressed="true">[\s\S]*No movement \(3\)<\/button><button type="button" class="text-button" data-action="clear-statuses">/)
  // AND with the status chips and the text.
  assert.deepEqual(visibleTree({ ...on, query: 'etapa 2' }, IDLE_NOW).map((n) => n.children.map((c) => c.row.title)), [['Etapa 2']])
  // The status chips count as before.
  assert.deepEqual(statusCounts(on), statusCounts(idleState()))
})

test('focusRow: unfolds the parents, clears filters that hide the row, and gives up on unknown rows', () => {
  const rows = [
    row({ key: 'b|madre', client: 'B', title: 'Madre', status: 'waiting' }),
    row({ key: 'b|hija', client: 'B', title: 'Hija', parent: 'b|madre', status: 'waiting' }),
    row({ key: 'b|nieta', client: 'B', title: 'Nieta', parent: 'b|hija', status: 'blocked' }),
    row({ key: 'c|otra', client: 'C', title: 'Otra', status: 'working' })
  ]
  const s = { ...receive(initialState(), { ...BOARD, rows }), query: 'otra', statuses: ['working' as const] }
  const next = focusRow(s, 'b|nieta') as State
  assert.deepEqual(next.openParents.sort(), ['b|hija', 'b|madre'])
  assert.deepEqual([next.query, next.statuses], ['', []])
  // Already in sight: the filters stay.
  const kept = focusRow({ ...s, query: 'nieta', statuses: [] }, 'b|nieta') as State
  assert.equal(kept.query, 'nieta')
  assert.equal(focusRow(s, 'x|nada'), null)
  assert.match(renderBody(next, es), /<li class="row" data-status="blocked" data-priority="medium" data-row="b%7Cnieta">/)
})
