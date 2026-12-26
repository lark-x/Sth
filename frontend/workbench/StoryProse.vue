<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useAttrs, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { EditorView } from 'prosemirror-view'
import { Selection } from 'prosemirror-state'
import {
  createPlainTextState,
  docToText,
  focusPlainTextStart,
  plainTextToSlice,
  redo as pmRedo,
  textToDoc,
  undo as pmUndo,
} from '../writing/prosemirror-plain'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  modelValue: string
  readonly?: boolean
  immersive?: boolean
  mobilePaper?: HTMLElement
  mobileHeader?: HTMLElement
}>()
const emit = defineEmits<{
  'update:modelValue': [text: string]
  selection: [text: string]
  blur: [event: FocusEvent]
  compositionstart: [event: CompositionEvent]
  compositionend: [event: CompositionEvent]
}>()

const attrs = useAttrs()
const host = ref<HTMLElement | null>(null)
let view: EditorView | null = null
let eolHint = props.modelValue
let lastText = props.modelValue
let syncingExternal = false
let pendingExternalText: string | undefined

function editorClass(immersive?: boolean): string {
  return immersive
    ? 'prose-sth min-h-[75dvh] w-full flex-1 border-0 bg-transparent p-0 text-body caret-ink outline-none focus-visible:outline-none'
    : 'prose-sth min-h-56 md:min-h-88 w-full flex-1 border-0 bg-transparent p-0 text-body caret-ink outline-none focus-visible:outline-none'
}

function buildAttributes(): Record<string, string> {
  const next: Record<string, string> = {
    role: 'textbox',
    'aria-label': '本幕正文',
    'aria-multiline': 'true',
    tabindex: '0',
    class: editorClass(props.immersive),
  }
  if (typeof attrs.id === 'string' && attrs.id) next.id = attrs.id
  if (props.readonly) next['aria-readonly'] = 'true'
  const invalid = attrs['aria-invalid']
  if (invalid === true || invalid === 'true') next['aria-invalid'] = 'true'
  else if (invalid === 'false') next['aria-invalid'] = 'false'
  const describedBy = attrs['aria-describedby']
  if (typeof describedBy === 'string' && describedBy) next['aria-describedby'] = describedBy
  return next
}

function applyExternalText(text: string): void {
  if (!view) return
  if (docToText(view.state.doc, eolHint) === text) {
    lastText = text
    return
  }
  syncingExternal = true
  try {
    const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, textToDoc(text).content)
    tr.setMeta('addToHistory', false)
    view.dispatch(tr)
    lastText = text
  } finally {
    syncingExternal = false
  }
}

// The sticky header covers the top of ProseMirror's scroll container.
function visibleLines() {
  if (!props.mobilePaper || !props.mobileHeader) return
  const top = props.mobileHeader.getBoundingClientRect().bottom
  const bottom = props.mobilePaper.getBoundingClientRect().bottom
  return { top, bottom }
}

function revealCaret(editor: EditorView) {
  const bounds = visibleLines()
  if (!bounds || !props.mobilePaper || !editor.hasFocus()) return false
  const caret = editor.coordsAtPos(editor.state.selection.head)
  const gap = Math.min(24, (bounds.bottom - bounds.top) / 6)
  if (caret.bottom > bounds.bottom - 4) props.mobilePaper.scrollTop += caret.bottom - bounds.bottom + gap
  else if (caret.top < bounds.top) props.mobilePaper.scrollTop += caret.top - bounds.top - gap
  return true
}

useResizeObserver(() => props.mobilePaper, () => {
  if (view?.editable && view.hasFocus()) revealCaret(view)
})

onMounted(() => {
  if (!host.value) return
  view = new EditorView(host.value, {
    state: createPlainTextState(props.modelValue),
    editable: () => !props.readonly,
    attributes: () => buildAttributes(),
    handleScrollToSelection: revealCaret,
    clipboardTextParser: text => plainTextToSlice(text),
    handlePaste(editorView, event) {
      if (props.readonly) return true
      const types = event.clipboardData?.types
      const text = event.clipboardData?.getData('text/plain')
      if (typeof text === 'string' && (text.length > 0 || types?.includes('text/plain'))) {
        event.preventDefault()
        editorView.dispatch(editorView.state.tr.replaceSelection(plainTextToSlice(text)).scrollIntoView())
        return true
      }
      return false
    },
    handleDrop: () => true,
    handleDOMEvents: {
      keydown(_editorView, event) {
        return event.key === 'Escape' && !event.isComposing
      },
      blur(_editorView, event) {
        emit('blur', event)
        return false
      },
      compositionstart(_editorView, event) {
        emit('compositionstart', event)
        return false
      },
      compositionend(_editorView, event) {
        emit('compositionend', event)
        if (pendingExternalText !== undefined) {
          const next = pendingExternalText
          pendingExternalText = undefined
          queueMicrotask(() => {
            if (view && !view.composing) applyExternalText(next)
          })
        }
        return false
      },
    },
    dispatchTransaction(tr) {
      if (!view) return
      const next = view.state.apply(tr)
      view.updateState(next)
      if (tr.selectionSet || tr.docChanged) {
        const { from, to } = next.selection
        emit('selection', next.doc.textBetween(from, to, '\n'))
      }
      if (tr.docChanged) {
        const text = docToText(next.doc, eolHint)
        if (!syncingExternal && !props.readonly && text !== lastText) {
          lastText = text
          emit('update:modelValue', text)
        }
      }
    },
  })
})

onBeforeUnmount(() => {
  view?.destroy()
  view = null
})

// Parent save acknowledgements match docToText and keep selection + undo history intact.
// Conflict resolution or buffer switches differ and replace the document content.
watch(
  () => props.modelValue,
  text => {
    eolHint = text
    if (!view) {
      lastText = text
      return
    }
    if (view.composing) {
      pendingExternalText = docToText(view.state.doc, text) !== text ? text : undefined
      return
    }
    pendingExternalText = undefined
    applyExternalText(text)
  },
)

watch(
  [
    () => props.readonly,
    () => props.immersive,
    () => attrs.id,
    () => attrs['aria-invalid'],
    () => attrs['aria-describedby'],
  ],
  () => {
    if (!view) return
    view.setProps({
      editable: () => !props.readonly,
      attributes: () => buildAttributes(),
    })
  },
)

function focus(point?: { left: number; top: number }) {
  if (!view?.editable) return
  const bounds = visibleLines()
  if (!point && bounds) {
    const caret = view.coordsAtPos(view.state.selection.head)
    if (caret.top < bounds.top || caret.bottom > bounds.bottom) {
      const text = view.dom.getBoundingClientRect()
      const lineHeight = parseFloat(getComputedStyle(view.dom).lineHeight)
      point = { left: text.left + 1, top: Math.max(text.top, bounds.top) + lineHeight * 0.75 }
    }
  }
  if (point) {
    const hit = view.posAtCoords(point)
    if (hit) view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(hit.pos))))
  }
  view.focus()
  revealCaret(view)
}

defineExpose({
  undo: () => (view ? pmUndo(view.state, view.dispatch) : false),
  redo: () => (view ? pmRedo(view.state, view.dispatch) : false),
  focus,
  focusStart: () => focusPlainTextStart(view),
})
</script>

<template>
  <div ref="host" class="contents" />
</template>
