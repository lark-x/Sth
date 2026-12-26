<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view'
import type { ResolvedPos } from 'prosemirror-model'
import { Selection, type EditorState } from 'prosemirror-state'
import { buttonVariants } from '@/components/ui/button'
import { createPlainTextState, focusPlainTextStart, plainTextToSlice, textToDoc } from '../writing/prosemirror-plain'
import type { TextRange } from '../../src/annotations/anchors'

type Marker = { annotationId: string; title: string; number: string; range: TextRange | null }
const props = defineProps<{ body: string; readonly: boolean; markers: Marker[]; activeId: string; locked: boolean }>()
const emit = defineEmits<{ edit: [body: string]; select: [range: TextRange | null]; show: [id: string] }>()
const host = ref<HTMLElement>()
let view: EditorView | undefined
let original = props.body
let external = false
let queued = false

// ProseMirror wraps paragraphs in nodes. Public ranges refer to the original string, including line breaks.
function offsets(text: string) {
  const starts = [0]
  for (const match of text.matchAll(/\n/g)) starts.push(match.index + 1)
  return starts
}

function recordRange($from: ResolvedPos, $to: ResolvedPos) {
  if ($from.pos === $to.pos) { emit('select', null); return }
  const starts = offsets(original)
  emit('select', {
    start: $from.depth ? starts[$from.index(0)] + $from.parentOffset : 0,
    end: $to.depth ? starts[$to.index(0)] + $to.parentOffset : original.length,
  })
}

// The native focus change can precede ProseMirror's asynchronous selectionchange event.
// Take the final DOM range before leaving the text, skipping the non-text marker widgets.
function captureSelection(editor: EditorView, event: Event) {
  const selection = editor.dom.ownerDocument.getSelection()
  if (!selection?.rangeCount || editor.composing) return false
  const range = selection.getRangeAt(0)
  if (!editor.dom.contains(range.commonAncestorContainer) || (event.type === 'blur' && range.collapsed)) return false
  const from = editor.posAtDOM(range.startContainer, range.startOffset)
  const to = editor.posAtDOM(range.endContainer, range.endOffset)
  if (from >= 0 && from <= to && to <= editor.state.doc.content.size) {
    recordRange(editor.state.doc.resolve(from), editor.state.doc.resolve(to))
  }
  return false
}

function pin(marker: Marker) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = buttonVariants({ variant: 'link', size: 'xs' }) + ' record-annotation-marker'
  button.textContent = marker.number
  button.dataset.annotationId = marker.annotationId
  button.setAttribute('aria-label', `注释 ${marker.number} ${marker.title}`)
  button.setAttribute('aria-expanded', String(marker.annotationId === props.activeId))
  button.disabled = props.locked
  button.addEventListener('mousedown', event => event.preventDefault())
  button.addEventListener('click', () => emit('show', marker.annotationId))
  return button
}

function decorations(state: EditorState) {
  if (external || original !== props.body) return DecorationSet.empty
  const starts = offsets(original)
  const positions: number[] = []
  state.doc.forEach((_node, pos) => positions.push(pos + 1))
  function at(offset: number) {
    const i = starts.findLastIndex(start => start <= offset)
    return positions[i] + Math.min(offset - starts[i], state.doc.child(i).content.size)
  }
  const results: Decoration[] = []
  props.markers.forEach((marker, index) => {
    if (!marker.range) return
    const { start, end } = marker.range
    if (start < 0 || end > original.length || start >= end || starts.length !== positions.length) return
    const active = marker.annotationId === props.activeId
    if (active) results.push(Decoration.inline(at(start), at(end), { class: 'record-annotation-highlight' }))
    results.push(Decoration.widget(at(end), () => pin(marker), {
      side: index + 1, stopEvent: () => true, ignoreSelection: true,
      key: [marker.annotationId, marker.number, marker.title, active, props.locked].join(':'),
    }))
  })
  return DecorationSet.create(state.doc, results)
}

function attributes() {
  return {
    role: 'textbox', 'aria-label': '记录正文', 'aria-multiline': 'true',
    'aria-readonly': String(props.readonly), tabindex: '0', id: 'record-body',
    class: 'w-full text-body leading-[1.9] caret-ink outline-none focus-visible:ring-2 focus-visible:ring-ring/30 rounded-md',
  }
}

function sync() {
  if (!view) return
  if (view.composing) { queued = true; return }
  if (original !== props.body) {
    external = true
    try {
      original = props.body
      view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, textToDoc(original).content).setMeta('addToHistory', false))
      emit('select', null)
    } finally { external = false }
  }
  view.setProps({ decorations, editable: () => !props.readonly, attributes })
}

onMounted(() => {
  original = props.body
  view = new EditorView(host.value!, {
    state: createPlainTextState(original), attributes, decorations, editable: () => !props.readonly,
    clipboardTextSerializer: slice => slice.content.textBetween(0, slice.content.size, '\n'),
    clipboardTextParser: text => plainTextToSlice(text),
    handlePaste(editor, event) {
      if (props.readonly) return true
      const text = event.clipboardData?.getData('text/plain')
      if (!text) return true
      editor.dispatch(editor.state.tr.replaceSelection(plainTextToSlice(text)).scrollIntoView())
      return true
    },
    handleDrop: () => true,
    handleKeyDown(editor, event) {
      // Commit the caret move before a marker redraw can restore the old selection.
      if (event.key !== 'Home' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.isComposing) return false
      editor.dispatch(editor.state.tr.setSelection(Selection.atStart(editor.state.doc)).scrollIntoView())
      return true
    },
    handleDOMEvents: {
      keyup: captureSelection, pointerup: captureSelection, blur: captureSelection,
      keydown: (_, event) => event.key === 'Escape' && !event.isComposing,
      compositionend() {
        if (queued) { queued = false; queueMicrotask(sync) }
        return false
      },
    },
    dispatchTransaction(tr) {
      if (!view) return
      const state = view.state.apply(tr)
      if (tr.docChanged && !external && !props.readonly) {
        const rows: string[] = []
        state.doc.forEach(node => rows.push(node.textContent))
        const breaks = original.match(/\r?\n/g) ?? []
        original = rows.map((row, i) => i ? (breaks[i - 1] ?? breaks[0] ?? '\n') + row : row).join('')
        emit('edit', original)
      }
      view.updateState(state)
      if (!external && (tr.selectionSet || tr.docChanged)) recordRange(state.selection.$from, state.selection.$to)
    },
  })
})
watch(() => [props.body, props.readonly, props.markers, props.activeId, props.locked], sync, { flush: 'post' })
defineExpose({ focusStart: () => focusPlainTextStart(view) })
onBeforeUnmount(() => { view?.destroy(); view = undefined })
</script>

<template>
  <div ref="host" class="min-w-0" data-annotated-text />
</template>
