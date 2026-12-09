// 正文在后端是纯文本。编辑区所见即所存：正文的每一行是一个 <p>，空行就是空的 <p>。
// 读回时按行用 \n 拼起来，不需要猜原来的分隔，撤销、合段、全选替换都不用特殊处理。
// 唯一的例外是 \r\n：显示时不区分，读回时按原文的写法还原（原文用 \r\n 就全部用 \r\n）。

export function lines(body: string): string[] {
  return body.split(/\r?\n/)
}

/** 有字的行，供概览计数、比稿和摘要使用 */
export function paragraphs(body: string): string[] {
  return lines(body).filter(p => p.trim() !== '')
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export function escapeHtml(s: string) { return s.replace(/[&<>"]/g, c => ESC[c]!) }

/** 每行一个 <p>，空行用 <br> 撑开，否则浏览器不给空段高度，光标也放不进去 */
export function toHtml(body: string): string {
  return lines(body).map(p => `<p>${p === '' ? '<br>' : escapeHtml(p)}</p>`).join('')
}

/** 块内文字。块里出现 <br>（Shift+Enter 或浏览器插入的）也记为换行，末尾占位用的 <br> 不算 */
function blockText(el: Node): string {
  let out = ''
  el.childNodes.forEach((n, i, all) => {
    if (n.nodeType === Node.TEXT_NODE) out += n.textContent ?? ''
    else if (n.nodeName === 'BR') { if (i < all.length - 1) out += '\n' }
    else if (n.nodeName === 'P' || n.nodeName === 'DIV') out += (out && !out.endsWith('\n') ? '\n' : '') + blockText(n)
    else out += blockText(n)
  })
  return out
}

/**
 * 从 contenteditable 读回纯文本。`prev` 只用来决定换行写法（\n 还是 \r\n）。
 * 编辑区只剩一个空 <p> 时读作空串。
 */
export function fromDom(root: HTMLElement, prev = ''): string {
  const rows: string[] = []
  root.childNodes.forEach(n => {
    if (n.nodeType === Node.ELEMENT_NODE) rows.push(blockText(n))
    else if (n.nodeType === Node.TEXT_NODE && n.textContent) rows.push(n.textContent)
  })
  const eol = prev.includes('\r\n') ? '\r\n' : '\n'
  return rows.join('\n').replace(/\r?\n/g, eol)
}

const PUNCT = /[\s，。、；：“”‘’！？…—（）《》,.;:!?'"()\-]/g
export function countOf(body: string) { return body.replace(PUNCT, '').length }
export function excerptOf(body: string, n = 70) { return paragraphs(body).join(' ').slice(0, n) }
