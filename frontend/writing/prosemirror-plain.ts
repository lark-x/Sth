// ProseMirror 纯文本段落内核：严格限制为「每段一个 <p>、无任何富文本标记」的确定性文档模型。
import { baseKeymap, splitBlock } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { Fragment, Node as ProseMirrorNode, Schema, Slice } from 'prosemirror-model'
import { EditorState, Selection } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'

export const plainTextSchema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: {
      content: 'text*',
      parseDOM: [{ tag: 'p' }],
      toDOM: () => ['p', 0],
    },
    text: {},
  },
  marks: {},
})

export function textToDoc(body: string): ProseMirrorNode {
  const rows = body.split(/\r?\n/)
  const nodes = rows.map(line =>
    plainTextSchema.node('paragraph', null, line ? [plainTextSchema.text(line)] : undefined),
  )
  return plainTextSchema.node('doc', null, nodes)
}

export function docToText(doc: ProseMirrorNode, eolHint = ''): string {
  const rows: string[] = []
  doc.forEach(node => {
    rows.push(node.textContent)
  })
  const eol = eolHint.includes('\r\n') ? '\r\n' : '\n'
  return rows.join(eol)
}

export function plainTextToSlice(text: string): Slice {
  const rows = text.replace(/\r\n?/g, '\n').split('\n')
  const nodes = rows.map(line =>
    plainTextSchema.node('paragraph', null, line ? [plainTextSchema.text(line)] : undefined),
  )
  return new Slice(Fragment.from(nodes), 1, 1)
}

const { Escape: _escape, Esc: _esc, ...plainBaseKeymap } = baseKeymap

export function createPlainTextState(body: string): EditorState {
  return EditorState.create({
    doc: textToDoc(body),
    plugins: [
      history({ depth: 200, newGroupDelay: 500 }),
      keymap({
        'Mod-z': undo,
        'Shift-Mod-z': redo,
        'Mod-y': redo,
        'Shift-Enter': splitBlock,
      }),
      keymap(plainBaseKeymap),
    ],
  })
}

export function focusPlainTextStart(view?: EditorView | null) {
  if (!view?.editable) return
  view.focus()
  view.dispatch(view.state.tr.setSelection(Selection.atStart(view.state.doc)).scrollIntoView())
}

export { undo, redo }
