<script setup lang="ts">
import { Textarea } from '@/components/ui/textarea'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ modelValue: string; readonly?: boolean; compact?: boolean }>()
const emit = defineEmits<{
  'update:modelValue': [value: string]
  next: []
}>()

function finishTitle(event: KeyboardEvent | InputEvent) {
  if (props.readonly || event.isComposing) return
  event.preventDefault()
  if (props.compact && event.currentTarget instanceof HTMLTextAreaElement) {
    event.currentTarget.blur()
    return
  }
  emit('next')
}

function onBeforeInput(event: InputEvent) {
  if (event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph') finishTitle(event)
}

// Keep the single-line title contract when the clipboard contains multiple lines.
function stripLineBreaks(event: Event) {
  const field = event.target as HTMLTextAreaElement
  if (!field.value.includes('\n')) return
  const caret = field.selectionStart
  const prefix = field.value.slice(0, caret).replaceAll('\n', '')
  field.value = field.value.replaceAll('\n', '')
  field.setSelectionRange(prefix.length, prefix.length)
}
</script>

<template>
  <span class="document-title min-w-0" :class="compact && 'document-title--field flex-1'" :data-title="modelValue">
    <Textarea
      v-bind="$attrs"
      rows="1"
      :enterkeyhint="compact ? 'done' : 'next'"
      :readonly="readonly"
      :model-value="modelValue"
      class="min-h-11 overflow-hidden rounded-none border-0 bg-transparent px-0 py-1.5 text-ink caret-accent-brand shadow-none focus-visible:ring-0"
      @update:model-value="emit('update:modelValue', String($event))"
      @input.capture="stripLineBreaks"
      @keydown.enter="finishTitle"
      @beforeinput="onBeforeInput"
    />
  </span>
</template>

<style scoped>
.document-title {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}
.document-title textarea,
.document-title::after {
  grid-area: 1 / 1;
  font-size: var(--doc-title-size);
  font-weight: 600;
  line-height: 1.35;
  white-space: pre-wrap;
  text-wrap: balance;
  overflow-wrap: anywhere;
  letter-spacing: -0.01em;
}
.document-title--field textarea,
.document-title--field::after {
  font-size: var(--input-size);
  font-weight: 400;
  line-height: 1.45;
  padding-block: 0.625rem;
  text-wrap: wrap;
  letter-spacing: normal;
}
/* Older WebViews need a matching grid cell to size the field as the title wraps. */
@supports not (field-sizing: content) {
  .document-title::after {
    content: attr(data-title);
    visibility: hidden;
  }
  .document-title:not(.document-title--field)::after { padding-block: 0.375rem; }
}
</style>
