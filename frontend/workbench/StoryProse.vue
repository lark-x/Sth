<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useAttrs, watch } from 'vue'
import { EditorView } from 'prosemirror-view'
import {
  createPlainTextState,
  docToText,
  plainTextToSlice,
  redo as pmRedo,
  textToDoc,
  undo as pmUndo,
} from '../writing/prosemirror-plain'

defineOptions({ inheritAttrs: false })

const props = defineProps<{ modelValue: string; readonly?: boolean; immersive?: boolean }>()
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

onMounted(() => {
  if (!host.value) return
  view = new EditorView(host.value, {
    state: createPlainTextState(props.modelValue),
    editable: () => !props.readonly,
    attributes: () => buildAttributes(),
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

defineExpose({
  undo: () => (view ? pmUndo(view.state, view.dispatch) : false),
  redo: () => (view ? pmRedo(view.state, view.dispatch) : false),
  focus: () => view?.focus(),
})
</script>

<template>
  <div ref="host" class="contents" />
</template>
