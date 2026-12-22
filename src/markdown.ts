// A small, safe Markdown renderer for row descriptions. The plugin API has no Markdown renderer
// for HTML panels, so this one covers what descriptions need: headings, lists, bold, italic,
// inline code, code blocks and http(s) links. There is no raw HTML: every piece of text is escaped,
// and links are buttons the panel opens with shell.openExternal, never `href`s.
import { safeUrl } from './data'

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const INLINE = /`([^`\n]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*|_([^_\n]+)_/g

/** Inline Markdown in one line of raw text. Anything that is not a known mark stays as text. */
export function renderInline(raw: string, openLabel: (title: string) => string = (t) => t): string {
  let out = ''
  let last = 0
  for (const m of raw.matchAll(INLINE)) {
    out += escapeHtml(raw.slice(last, m.index))
    last = (m.index ?? 0) + m[0].length
    const [, code, linkText, linkUrl, bold1, bold2, em1, em2] = m
    if (code !== undefined) out += `<code>${escapeHtml(code)}</code>`
    else if (linkText !== undefined) {
      const url = safeUrl(linkUrl)
      // Only http(s) links become buttons; anything else (javascript:, data:, file:) stays as text.
      out += url
        ? `<button type="button" class="link" data-action="open-link" data-url="${escapeHtml(url)}" title="${escapeHtml(url)}" aria-label="${escapeHtml(openLabel(linkText))}">${escapeHtml(linkText)}</button>`
        : escapeHtml(m[0])
    } else if (bold1 !== undefined || bold2 !== undefined) out += `<strong>${escapeHtml(bold1 ?? bold2)}</strong>`
    else out += `<em>${escapeHtml(em1 ?? em2)}</em>`
  }
  return out + escapeHtml(raw.slice(last))
}

/** Block Markdown: headings (#-###), lists (-, *, +, 1.), code fences, paragraphs. */
export function renderMarkdown(source: string, openLabel?: (title: string) => string): string {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let paragraph: string[] = []
  let list: { tag: 'ul' | 'ol'; items: string[] } | null = null
  const flush = () => {
    if (paragraph.length) out.push(`<p>${paragraph.map((l) => renderInline(l, openLabel)).join('<br />')}</p>`)
    paragraph = []
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${i}</li>`).join('')}</${list.tag}>`)
    list = null
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*```/.test(line)) {
      flush()
      const code: string[] = []
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i])
      out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`)
      continue
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      flush()
      // Small headings: a description lives inside a card.
      const level = Math.min(heading[1].length + 3, 6)
      out.push(`<h${level}>${renderInline(heading[2].replace(/\s#+\s*$/, ''), openLabel)}</h${level}>`)
      continue
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d{1,9}[.)]\s+(.*)$/.exec(line)
    if (bullet || numbered) {
      const tag = bullet ? 'ul' : 'ol'
      if (paragraph.length || (list && list.tag !== tag)) flush()
      list = list ?? { tag, items: [] }
      list.items.push(renderInline((bullet ?? numbered)![1], openLabel))
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    if (list) flush()
    paragraph.push(line.trim())
  }
  flush()
  return out.join('')
}
