import type { Ref } from 'vue'

// Shared, CSP-safe plain text editing. Keep native undo and paragraph boundaries.
export function usePlainTextInput(prose: Ref<HTMLElement | null>) {
function onBeforeInput(e: InputEvent) {
  const root = prose.value
  const sel = getSelection()
  // 输入法组合中不接管，交给浏览器
  if (!root || !sel?.anchorNode || e.isComposing) return
  if (!sel.isCollapsed) { if (/^(insert|delete)/.test(e.inputType) && replaceAcross(root, sel, e)) e.preventDefault(); return }
  // Enter / Shift+Enter：自己分段，避免浏览器插带 style 的元素
  if (e.inputType === 'insertParagraph') {
    e.preventDefault()
    document.execCommand('insertParagraph')
    return
  }
  if (e.inputType === 'insertLineBreak') {
    e.preventDefault()
    document.execCommand('insertLineBreak')
    return
  }
  if (!e.inputType.startsWith('delete')) return
  const back = e.inputType.endsWith('Backward')
  if (!back && !e.inputType.endsWith('Forward')) return
  const p = (sel.anchorNode.nodeType === Node.ELEMENT_NODE ? sel.anchorNode as Element : sel.anchorNode.parentElement)?.closest('p')
  if (!p || p.parentElement !== root) return
  const range = document.createRange()
  range.selectNodeContents(p)
  if (back) range.setEnd(sel.anchorNode, sel.anchorOffset)
  else range.setStart(sel.anchorNode, sel.anchorOffset)
  const rest = range.cloneContents()
  const brs = rest.querySelectorAll('br').length
  // 光标和段落边缘之间还有文字或段内换行，就不是合段，交给浏览器
  const placeholder = !back && brs === 1 && p.lastChild?.nodeName === 'BR'
  if (rest.textContent !== '' || (brs > 0 && !placeholder)) return
  const into = back ? p.previousElementSibling : p
  const from = back ? p : p.nextElementSibling
  if (into?.tagName !== 'P' || from?.tagName !== 'P') return
  e.preventDefault()
  // 前一段末尾的占位 <br>（空段时浏览器加的）不算内容，边界从它前面开始
  const pad = into.lastChild?.nodeName === 'BR' ? into.lastChild : null
  const text = blockOf(from)
  const r = document.createRange()
  if (pad) r.setStartBefore(pad)
  else r.setStart(into, into.childNodes.length)
  r.setEnd(from, from.childNodes.length)
  sel.removeAllRanges()
  sel.addRange(r)
  if (!text) document.execCommand('delete')
  // insertText 遇到换行会拆成新段，所以按行写，行间用段内换行
  text.split('\n').forEach((line, i) => {
    if (i) document.execCommand('insertLineBreak')
    if (line) document.execCommand('insertText', false, line)
  })
  // 写完后光标在末尾，按字数（段内换行算一个）移回两段的接缝
  const after = getSelection()
  const n = [...new Intl.Segmenter().segment(text)].length
  for (let i = 0; i < n; i++) after?.modify('move', 'backward', 'character')
}
const lineOf = (root: HTMLElement, n: Node) => {
  let el: Node | null = n
  while (el && el.parentNode !== root) el = el.parentNode
  return el?.nodeName === 'P' ? el as HTMLElement : null
}
/**
 * 选区跨了几行时的输入、删除、粘贴：自己把首行改写成「首行选区之前 + 新文字 + 末行选区之后」，
 * 中间的行一起删掉。只处理跨行的选区；同一行里的选区交给浏览器，它不会插样式。返回是否已处理。
 */
function replaceAcross(root: HTMLElement, sel: Selection, e: InputEvent | null, text?: string): boolean {
  const r = sel.getRangeAt(0)
  const first = lineOf(root, r.startContainer)
  const last = lineOf(root, r.endContainer)
  if (!first || !last || first === last) return false
  const insert = text ?? (e?.inputType === 'insertText' || e?.inputType === 'insertReplacementText' ? e.data ?? e.dataTransfer?.getData('text/plain') ?? '' : e?.inputType.startsWith('delete') ? '' : null)
  if (insert === null) return false
  const tail = document.createRange()
  tail.setStart(r.endContainer, r.endOffset)
  tail.setEnd(last, last.childNodes.length)
  const rest = blockOf(tail.cloneContents() as unknown as Element)
  const span = document.createRange()
  span.setStart(r.startContainer, r.startOffset)
  span.setEnd(last, last.childNodes.length)
  sel.removeAllRanges()
  sel.addRange(span)
  const all = insert.replace(/\r\n?/g, '\n') + rest
  if (!all) {
    // 全删除：让浏览器用 delete 命令处理，它会进撤销栈、触发 input 事件、自动处理光标和 DOM
    // 只需要选区已经改成「首行起点到末行末尾」（之前已做）并调用 delete，然后阻止浏览器再执行
    document.execCommand('delete')
    return true
  }
  // 逐行写，行间用 insertParagraph 拆出新行；首行为空时的那次分段已经在预处理里做过，循环不再重复插入
  const lines = all.split('\n')
  const presplit = lines[0] === '' && lines.length > 1
  if (presplit) document.execCommand('insertParagraph')
  lines.forEach((line, i) => {
    if (i && !(presplit && i === 1)) document.execCommand('insertParagraph')
    if (line) document.execCommand('insertText', false, line)
  })
  const after = getSelection()
  const n = [...new Intl.Segmenter().segment(rest)].length
  for (let i = 0; i < n; i++) after?.modify('move', 'backward', 'character')
  return true
}

/** 段落里的纯文字，段内换行（<br>）记为换行，末尾占位 <br> 不算 */
function blockOf(el: Element | DocumentFragment): string {
  let out = ''
  el.childNodes.forEach((n, i, all) => {
    if (n.nodeName === 'BR') { if (i < all.length - 1) out += '\n' }
    else out += n.textContent ?? ''
  })
  return out
}

/** 只接受纯文本粘贴，后端正文是纯文本 */
function onPaste(e: ClipboardEvent) {
  e.preventDefault()
  const text = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n')
  const sel = getSelection()
  if (prose.value && sel && !sel.isCollapsed && replaceAcross(prose.value, sel, null, text)) return
  // 逐行写，行间插入新段；不依赖浏览器对 \n 的原生解读，首尾空行按原样保留
  text.split('\n').forEach((line, i) => {
    if (i) document.execCommand('insertParagraph')
    if (line) document.execCommand('insertText', false, line)
  })
}

return { onBeforeInput, onPaste, blockOf }
}
