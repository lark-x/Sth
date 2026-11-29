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

/** 把 DOM 读成块列表：每个块元素一项，游离的非空文字节点也算一项 */
function blocksOf(root: HTMLElement): string[] {
  const blocks: string[] = []
  root.childNodes.forEach(n => {
    if (n.nodeType === Node.ELEMENT_NODE) blocks.push(blockText(n))
    else if (n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '') blocks.push(n.textContent!)
  })
  return blocks
}

/** 两个段落列表按内容相等求最长公共子序列，返回配对的下标 [旧, 新]，按顺序排列 */
function lcs(a: string[], b: string[]): [number, number][] {
  // 先去掉相同的头尾，中间才需要动态规划
  let s = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  let e = 0
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++
  const A = a.slice(s, a.length - e)
  const B = b.slice(s, b.length - e)
  // 中间段太多（整篇粘贴替换之类）就不找锚点，只靠头尾；分隔最多退回成常见写法，不会丢字
  if (A.length * B.length > 250_000) {
    return [...Array.from({ length: s }, (_, k) => [k, k] as [number, number]), ...Array.from({ length: e }, (_, k) => [a.length - e + k, b.length - e + k] as [number, number])]
  }
  const W = B.length + 1
  const dp = new Uint32Array((A.length + 1) * W)
  for (let i = A.length - 1; i >= 0; i--) {
    for (let j = B.length - 1; j >= 0; j--) {
      dp[i * W + j] = A[i] === B[j] ? dp[(i + 1) * W + j + 1]! + 1 : Math.max(dp[(i + 1) * W + j]!, dp[i * W + j + 1]!)
    }
  }
  const out: [number, number][] = []
  for (let k = 0; k < s; k++) out.push([k, k])
  for (let i = 0, j = 0; i < A.length && j < B.length;) {
    if (A[i] === B[j]) { out.push([s + i, s + j]); i++; j++ }
    else if (dp[(i + 1) * W + j]! >= dp[i * W + j + 1]!) i++
    else j++
  }
  for (let k = e; k > 0; k--) out.push([a.length - k, b.length - k])
  return out
}

export interface Reader {
  /** 从 contenteditable 读回纯文本 */
  read(root: HTMLElement): string
  /** 这次输入覆盖了全文（全选后输入、删除或粘贴）：原文看不见的首尾空白不再保留 */
  replacedAll(): void
}

/**
 * 为一次渲染建一个读回器。`body` 必须是渲染出当前 DOM 的那份正文：编辑期间 DOM 从它演变而来，
 * 每次读回都和它比，而不是和上一次输入后的正文比，这样首尾空白不会被反复叠加。基线本身从不改写，
 * 浏览器撤销把 DOM 恢复成原样时，读回的也是原文。
 *
 * 分隔的还原：先按内容对齐渲染时的段落和此刻的块。内容没变的段落是锚点；两个锚点之间，
 * 新旧段数相同的就逐个配对（这一段被改了字）。相邻两块对应原文里相邻两段时，沿用原来那一处分隔；
 * 只有一侧对得上时，沿用那一侧挨着的原分隔（合段、拆段）；都对不上才用原文最常见的分隔。
 * 一次编辑里改几处都可以，没碰过的分隔不会变。作者留下的空段照样计入，变成多出来的空行。
 */
export function readerFor(body: string): Reader {
  const { prefix, paras, gaps, suffix } = parse(body)
  const keep = paras.map((p, i) => ({ p, i })).filter(x => x.p.trim() !== '')
  // 渲染时跳过的空段并入相邻分隔，基线只保留实际显示出来的段落
  const base = keep.map(x => x.p)
  const baseGaps = keep.slice(0, -1).map((x, k) => {
    let g = ''
    for (let j = x.i; j < keep[k + 1]!.i; j++) g += gaps[j]! + (j + 1 < keep[k + 1]!.i ? paras[j + 1]! : '')
    return g
  })
  const fallback = commonGap(gaps)
  let replaced = false

  function read(root: HTMLElement): string {
    const blocks = blocksOf(root)
    if (blocks.every(b => b.trim() === '')) { replaced = true; return '' }
    // 和渲染时完全一样（没改，或撤销回了原样）：原文原样返回
    if (blocks.length === base.length && blocks.every((b, i) => b === base[i])) { replaced = false; return body }

    const map: (number | undefined)[] = new Array(blocks.length)
    const anchors = lcs(base, blocks)
    for (const [o, n] of anchors) map[n] = o
    // 锚点之间新旧段数相同：逐个配对
    let po = -1
    let pn = -1
    for (const [o, n] of [...anchors, [base.length, blocks.length] as [number, number]]) {
      if (o - po === n - pn) for (let k = 1; k < n - pn; k++) map[pn + k] = po + k
      po = o
      pn = n
    }

    let out = blocks[0]!
    for (let i = 1; i < blocks.length; i++) {
      const l = map[i - 1]
      const r = map[i]
      let gap = fallback
      if (l !== undefined && r === l + 1) gap = baseGaps[l]!
      else if (l !== undefined && l < baseGaps.length) gap = baseGaps[l]!
      else if (r !== undefined && r > 0) gap = baseGaps[r - 1]!
      out += gap + blocks[i]
    }
    // 全文被替换过之后，只有原来的首段（或末段）原样回来（撤销、重新粘回），那一头的空白才保留。
    // 只认内容相同的锚点，不认按段数配对出来的段：全选后输入一段新文字时，段数也是一对一
    const exact = new Set(anchors.map(([o, n]) => `${o}:${n}`))
    const keepHead = !replaced || exact.has(`0:0`)
    const keepTail = !replaced || exact.has(`${base.length - 1}:${blocks.length - 1}`)
    return (keepHead ? prefix : '') + out + (keepTail ? suffix : '')
  }

  return { read, replacedAll() { replaced = true } }
}

/** 选区是否覆盖了编辑区里的全部文字（两头之外只剩空白） */
export function coversAll(root: HTMLElement, sel: Selection | null): boolean {
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false
  const r = sel.getRangeAt(0)
  if (!root.contains(r.commonAncestorContainer)) return false
  const head = document.createRange()
  head.setStart(root, 0)
  head.setEnd(r.startContainer, r.startOffset)
  const tail = document.createRange()
  tail.setStart(r.endContainer, r.endOffset)
  tail.setEnd(root, root.childNodes.length)
  return head.toString().trim() === '' && tail.toString().trim() === ''
}

const PUNCT = /[\s，。、；：“”‘’！？…—（）《》,.;:!?'"()\-]/g
export function countOf(body: string) { return body.replace(PUNCT, '').length }
export function excerptOf(body: string, n = 70) { return paragraphs(body).join(' ').slice(0, n) }
