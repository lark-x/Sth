<script setup lang="ts">
import { ref, watch } from 'vue'
import { fromDom, toHtml } from '../writing/text'
import { usePlainTextInput } from '../writing/plain-text-input'

const props = defineProps<{ modelValue: string, readonly?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [text: string] }>()
const prose = ref<HTMLElement | null>(null)
const shown = ref(toHtml(props.modelValue))
const { onBeforeInput, onPaste } = usePlainTextInput(prose)
// Parent save acknowledgements never rewrite the active DOM or its selection.
// A conflict resolution or a newly selected buffer does replace the displayed text.
watch(() => props.modelValue, text => {
  if (!prose.value || fromDom(prose.value, text) !== text) shown.value = toHtml(text)
})
function input() { if (prose.value && !props.readonly) emit('update:modelValue', fromDom(prose.value, props.modelValue)) }
function beforeInput(event: InputEvent) {
  if (props.readonly || event.inputType.startsWith('format')) { event.preventDefault(); return }
  onBeforeInput(event)
}
</script>

<template>
  <div ref="prose" role="textbox" aria-label="本幕正文" aria-multiline="true" :aria-readonly="readonly || undefined" :contenteditable="!readonly" tabindex="0"
    class="prose-sth min-h-96 rounded-md border border-input bg-paper p-4 text-body caret-ink focus-visible:outline-2 focus-visible:outline-ring"
    v-html="shown" @beforeinput="beforeInput" @input="input" @paste="onPaste" @drop.prevent />
</template>
