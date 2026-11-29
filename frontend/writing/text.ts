// 正文在后端是纯文本。显示时按换行切成段落；编辑后拼回时，每处段落分隔都按原文那一处的写法还原，
// 开头和结尾的空白也原样保留。这样只改一个字，不会顺带改掉别处的换行。

/** 段落分隔：一个换行，加上后面任意个只有空白的行 */
const GAP = /(\r?\n(?:[^\S\r\n]*\r?\n)*)/

interface Parsed { prefix: string, paras: string[], gaps: string[], suffix: string }

export function parse(body: string): Parsed {
  const parts = body.split(GAP)
  const paras = parts.filter((_, i) => i % 2 === 0)
  const gaps = parts.filter((_, i) => i % 2 === 1)
  let prefix = ''
  let suffix = ''
  if (paras.length > 1 && paras[0]!.trim() === '') prefix = paras.shift()! + gaps.shift()!
  if (paras.length > 1 && paras.at(-1)!.trim() === '') suffix = gaps.pop()! + paras.pop()!
  return { prefix, paras, gaps, suffix }
}

/** 新段落用的分隔：原文里最常见的那种；没有可参考的就用空行 */
function defaultGap(body: string) {
  const counts = new Map<string, number>()
  for (const g of parse(body).gaps) counts.set(g, (counts.get(g) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '\n\n'
}

export function paragraphs(body: string): string[] {
  return parse(body).paras.filter(p => p.trim() !== '')
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export function escapeHtml(s: string) { return s.replace(/[&<>"]/g, c => ESC[c]!) }

/** 每段一个 <p>，段后的分隔记在 data-gap 上。浏览器按回车拆段时会把属性复制给新段 */
export function toHtml(body: string): string {
  const { paras, gaps } = parse(body)
  const shown = paras.map((p, i) => ({ p, gap: gaps[i] })).filter(x => x.p.trim() !== '')
  if (!shown.length) return '<p><br></p>'
  return shown.map(({ p, gap }) => `<p${gap === undefined ? '' : ` data-gap="${encodeURIComponent(gap)}"`}>${escapeHtml(p)}</p>`).join('')
}

/** 块内文字：<br> 记为段内换行，块末尾占位用的 <br> 不算 */
function blockText(el: Node): string {
  let out = ''
  el.childNodes.forEach((n, i, all) => {
    if (n.nodeType === Node.TEXT_NODE) out += n.textContent ?? ''
    else if (n.nodeName === 'BR') { if (i < all.length - 1) out += '\n' }
    else out += blockText(n)
  })
  return out
}

/** 从 contenteditable 读回纯文本。`prev` 是这次输入之前的正文，用来还原开头结尾和新段落的分隔 */
export function fromDom(root: HTMLElement, prev: string): string {
  const { prefix, suffix } = parse(prev)
  const fallback = defaultGap(prev)
  const blocks: { text: string, gap?: string }[] = []
  root.childNodes.forEach(n => {
    const text = n.nodeType === Node.ELEMENT_NODE ? blockText(n) : n.textContent ?? ''
    if (text.trim() === '') return
    const raw = n.nodeType === Node.ELEMENT_NODE ? (n as HTMLElement).dataset.gap : undefined
    blocks.push({ text, gap: raw === undefined ? undefined : decodeURIComponent(raw) })
  })
  return prefix + blocks.map((b, i) => i < blocks.length - 1 ? b.text + (b.gap || fallback) : b.text).join('') + suffix
}

const PUNCT = /[\s，。、；：“”‘’！？…—（）《》,.;:!?'"()\-]/g
export function countOf(body: string) { return body.replace(PUNCT, '').length }
export function excerptOf(body: string, n = 70) { return paragraphs(body).join(' ').slice(0, n) }
