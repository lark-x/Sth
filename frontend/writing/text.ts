// 正文在后端是纯文本。显示时按换行切成段落；编辑后拼回时，没动过的段落分隔按原文那一处的写法还原，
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
function commonGap(gaps: string[]) {
  const counts = new Map<string, number>()
  for (const g of gaps) counts.set(g, (counts.get(g) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '\n\n'
}

export function paragraphs(body: string): string[] {
  return parse(body).paras.filter(p => p.trim() !== '')
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export function escapeHtml(s: string) { return s.replace(/[&<>"]/g, c => ESC[c]!) }

/** 每段一个 <p>。分隔不写进 DOM，读回时由 readerFor 按渲染时的正文还原 */
export function toHtml(body: string): string {
  const shown = parse(body).paras.filter(p => p.trim() !== '')
  if (!shown.length) return '<p><br></p>'
  return shown.map(p => `<p>${escapeHtml(p)}</p>`).join('')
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

const SEP = '\u0000'

/**
 * 为一次渲染建一个读回函数。`body` 必须是渲染出当前 DOM 的那份正文：编辑期间 DOM 从它演变而来，
 * 每次读回都和它比，而不是和上一次输入后的正文比，这样首尾空白不会被反复叠加。
 *
 * 分隔的还原：把渲染时的段落和此刻的块各自用分隔符连起来，取公共前缀和公共后缀。
 * 落在没改动区域里的边界还是原来那一处，沿用原分隔；落在改动区域里的是新边界，用原文最常见的分隔。
 * 合段、拆段、跨段删除都按这个规则处理，不依赖浏览器会复制或丢掉的属性。
 * 作者留下的空段照样计入（变成多出来的空行），不会在保存时消失。
 */
export function readerFor(body: string): (root: HTMLElement) => string {
  let { prefix, paras, gaps, suffix } = parse(body)
  const keep = paras.map((p, i) => ({ p, i })).filter(x => x.p.trim() !== '')
  // 渲染时跳过的空段并入相邻分隔，基线只保留实际显示出来的段落
  let base = keep.map(x => x.p)
  let baseGaps = keep.slice(0, -1).map((x, k) => {
    let g = ''
    for (let j = x.i; j < keep[k + 1]!.i; j++) g += gaps[j]! + (j + 1 < keep[k + 1]!.i ? paras[j + 1]! : '')
    return g
  })
  const fallback = commonGap(gaps)

  return root => {
    const blocks: string[] = []
    root.childNodes.forEach(n => {
      if (n.nodeType === Node.ELEMENT_NODE) blocks.push(blockText(n))
      else if (n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '') blocks.push(n.textContent!)
    })
    if (blocks.every(b => b.trim() === '')) {
      // 编辑区被清空（全选删除）：原来的首尾空白和分隔都不再有意义，之后按新内容重新开始
      prefix = suffix = ''
      base = []
      baseGaps = []
      return ''
    }
    const before = base.join(SEP)
    const after = blocks.join(SEP)
    let head = 0
    while (head < before.length && head < after.length && before[head] === after[head]) head++
    let tail = 0
    const room = Math.min(before.length, after.length) - head
    while (tail < room && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++

    // 旧串里每个分隔符的位置 → 它是第几处边界
    const oldAt = new Map<number, number>()
    for (let i = 0, k = 0; i < before.length; i++) if (before[i] === SEP) oldAt.set(i, k++)
    let out = ''
    for (let i = 0; i < after.length; i++) {
      if (after[i] !== SEP) { out += after[i]; continue }
      const old = i < head ? i : i >= after.length - tail ? i - after.length + before.length : -1
      const k = old >= 0 ? oldAt.get(old) : undefined
      out += k === undefined ? fallback : baseGaps[k]!
    }
    return prefix + out + suffix
  }
}

const PUNCT = /[\s，。、；：“”‘’！？…—（）《》,.;:!?'"()\-]/g
export function countOf(body: string) { return body.replace(PUNCT, '').length }
export function excerptOf(body: string, n = 70) { return paragraphs(body).join(' ').slice(0, n) }
