import { assert, test } from 'orca/testing'
import { renderInline, renderMarkdown } from './markdown'

test('headings, lists, paragraphs and code blocks', () => {
  const html = renderMarkdown('# Plan\n\nPrimer párrafo\nsigue acá.\n\n- uno\n- **dos**\n\n1. a\n2) b\n\n```\nconst x = 1 < 2\n```\n### Fin')
  assert.equal(
    html,
    '<h4>Plan</h4><p>Primer párrafo<br />sigue acá.</p><ul><li>uno</li><li><strong>dos</strong></li></ul><ol><li>a</li><li>b</li></ol><pre><code>const x = 1 &lt; 2</code></pre><h6>Fin</h6>'
  )
})

test('inline marks and http(s) links as buttons', () => {
  assert.equal(
    renderInline('**negrita**, *cursiva*, _otra_, `a<b>` y [Ticket](https://tracker.example.com/1?a=1&b=2)'),
    '<strong>negrita</strong>, <em>cursiva</em>, <em>otra</em>, <code>a&lt;b&gt;</code> y <button type="button" class="link" data-action="open-link" data-url="https://tracker.example.com/1?a=1&amp;b=2" title="https://tracker.example.com/1?a=1&amp;b=2" aria-label="Ticket">Ticket</button>'
  )
})

test('XSS attempts stay text', () => {
  const attacks = [
    '<script>alert(1)</script>',
    '<img src=x onerror="alert(1)">',
    '[click](javascript:alert(1))',
    '[x](data:text/html,<script>alert(1)</script>)',
    '[x](file:///etc/passwd)',
    '**<b onmouseover=alert(1)>hi</b>**',
    '`<svg onload=alert(1)>`',
    '"><iframe src=javascript:alert(1)>',
    '# <a href="javascript:alert(1)">t</a>'
  ]
  for (const a of attacks) {
    const html = renderMarkdown(a)
    assert.equal(/<(script|img|iframe|svg|a|b)[\s>]/i.test(html), false, html)
    assert.equal(/\son\w+=/i.test(html.replace(/&quot;|&#39;/g, '')) && /<[^>]+\son\w+=/i.test(html), false, html)
    // No real tag carries href, and data-url only ever holds an http(s) URL.
    assert.equal(/<[^>]*\shref=|data-url="(?!https?:)/i.test(html), false, html)
  }
  assert.equal(renderMarkdown('[click](javascript:alert(1))'), '<p>[click](javascript:alert(1))</p>')
})
