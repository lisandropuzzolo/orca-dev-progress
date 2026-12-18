import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import { parseDevelopments, parseLinks, parseOverrides, parsePriority, rowKey, safeUrl } from './data'

test('opens only http and https URLs', () => {
  assert.equal(safeUrl('https://tracker.example.com/browse/ABC-1'), 'https://tracker.example.com/browse/ABC-1')
  assert.equal(safeUrl(' http://example.com '), 'http://example.com/')
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'file:///etc/passwd', 'orca://bot/x', 'data:text/html,<b>', 'mailto:a@example.com', 'ftp://example.com', '//example.com', 'not a url', '', 42, null]) {
    assert.equal(safeUrl(bad), null, String(bad))
  }
})

test('drops links without a title or with an unsafe URL, and cuts long titles', () => {
  const links = parseLinks([
    { title: 'ABC-1 Ticket', url: 'https://tracker.example.com/browse/ABC-1' },
    { title: '', url: 'https://example.com' },
    { url: 'https://example.com' },
    { title: 'Bad', url: 'javascript:alert(1)' },
    { title: 'Local', url: 'file:///tmp/x' },
    'not an object',
    { title: 'x'.repeat(300), url: 'https://example.com/long' }
  ])
  assert.deepEqual(links.map((l) => l.title.length), [12, 120])
  assert.equal(links[1].title.endsWith('…'), true)
  assert.deepEqual(parseLinks('nope'), [])
})

test('keeps at most 20 links', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ title: `Doc ${i}`, url: `https://example.com/${i}` }))
  const links = parseLinks(many)
  assert.equal(links.length, 20)
  assert.equal(links[19].title, 'Doc 19')
})

test('reads links and the Spanish alias enlaces / titulo', () => {
  const [en, es] = parseDevelopments({
    developments: [
      { title: 'A', links: [{ title: 'Spec', url: 'https://docs.example.com/spec' }] },
      { titulo: 'B', enlaces: [{ titulo: 'Ticket', url: 'https://tracker.example.com/ABC-2' }] }
    ]
  })
  assert.deepEqual(en.links, [{ title: 'Spec', url: 'https://docs.example.com/spec' }])
  assert.deepEqual(es.links, [{ title: 'Ticket', url: 'https://tracker.example.com/ABC-2' }])
  assert.deepEqual(parseDevelopments({ developments: [{ title: 'C' }] })[0].links, [])
})

test('reads updated or actualizado as an ISO date', () => {
  const [a, b, c] = parseDevelopments({ desarrollos: [
    { titulo: 'A', actualizado: '2026-12-01T10:00:00+00:00' },
    { title: 'B', updated: 'not a date' },
    { title: 'C' }
  ] })
  assert.equal(a.updated, '2026-12-01T10:00:00+00:00')
  assert.equal(b.updated, null)
  assert.equal(c.updated, null)
})

// The row key other tools must reproduce: see src/key-vectors.json.
const VECTORS_FILE = new URL('./key-vectors.json', import.meta.url)

test('row keys match src/key-vectors.json', () => {
  const { vectors } = JSON.parse(readFileSync(VECTORS_FILE, 'utf8')) as { vectors: { cliente: string; titulo: string; key: string }[] }
  for (const v of vectors) assert.equal(rowKey(v.cliente, v.titulo), v.key, JSON.stringify(v))
})

test('priorities: english or spanish, anything else is null', () => {
  assert.deepEqual(['alta', 'Media', ' baja ', 'high', 'medium', 'LOW', 'urgente', 3, null].map(parsePriority), ['high', 'medium', 'low', 'high', 'medium', 'low', null, null, null])
  assert.deepEqual(['maxima', 'Máxima', 'highest', 'minima', 'MÍNIMA', 'lowest'].map(parsePriority), ['highest', 'highest', 'highest', 'lowest', 'lowest', 'lowest'])
  const [a, b] = parseDevelopments({ desarrollos: [{ titulo: 'A', prioridad: 'alta' }, { title: 'B', priority: 'low' }] })
  assert.equal(a.priority, 'high')
  assert.equal(b.priority, 'low')
  assert.deepEqual([...parseOverrides({ prioridades: { 'a|b': 'alta', 'c|d': 'x', 'e|f': 'low' } })], [['a|b', 'high'], ['e|f', 'low']])
  assert.deepEqual([...parseOverrides('broken')], [])
})

test('owner titles: cleaned, cut to 100, empty ones skipped; equal to the file title means no rename', async () => {
  const { buildRows, cleanOwnerTitle, parseTitleOverrides } = await import('./data')
  assert.equal(cleanOwnerTitle('  a \n  b  '), 'a b')
  assert.equal(cleanOwnerTitle('x'.repeat(150)).length, 100)
  assert.equal(cleanOwnerTitle(42), '')
  const titles = parseTitleOverrides({ titulos: { 'a|uno': ' Nuevo ', 'a|dos': '   ', 'a|tres': 7 }, prioridades: {} })
  assert.deepEqual([...titles], [['a|uno', 'Nuevo']])
  assert.deepEqual([...parseTitleOverrides('broken')], [])
  const devs = parseDevelopments({ desarrollos: [{ cliente: 'A', titulo: 'Uno' }, { cliente: 'A', titulo: 'Dos' }] })
  const rows = buildRows(devs, [], new Map(), new Map(), new Map([['a|uno', 'Nuevo'], ['a|dos', 'Dos']]))
  assert.deepEqual(rows.map((r) => [r.key, r.title, r.originalTitle]), [['a|uno', 'Nuevo', 'Uno'], ['a|dos', 'Dos', null]])
})
