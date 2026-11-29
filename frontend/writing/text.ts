// 正文在后端是纯文本。按换行切成段落显示；编辑后按原来的分隔方式拼回去，避免一次保存改掉全篇格式。

export type Sep = '\n' | '\n\n'

export function sepOf(body: string): Sep { return body.includes('\n\n') ? '\n\n' : '\n' }

export function paragraphs(body: string): string[] {
  return body.split(/\r?\n/).map(s => s.trimEnd()).filter(s => s.trim() !== '')
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export function escapeHtml(s: string) { return s.replace(/[&<>"]/g, c => ESC[c]!) }

export function toHtml(body: string): string {
  const ps = paragraphs(body)
  return ps.length ? ps.map(p => `<p>${escapeHtml(p)}</p>`).join('') : '<p><br></p>'
}

/** 从 contenteditable 读回纯文本：每个块级子元素一段，块内的 <br> 视为段内换行 */
export function fromDom(root: HTMLElement, sep: Sep): string {
  const blocks: string[] = []
  root.childNodes.forEach(n => {
    const text = n.nodeType === Node.ELEMENT_NODE ? (n as HTMLElement).innerText : n.textContent ?? ''
    for (const line of text.split('\n')) if (line.trim() !== '') blocks.push(line.trimEnd())
  })
  return blocks.join(sep)
}

const PUNCT = /[\s，。、；：“”‘’！？…—（）《》,.;:!?'"()\-]/g
export function countOf(body: string) { return body.replace(PUNCT, '').length }
export function excerptOf(body: string, n = 70) { return paragraphs(body).join(' ').slice(0, n) }
