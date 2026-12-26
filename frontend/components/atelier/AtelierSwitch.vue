<script setup lang="ts">
import { haptic } from '../../lib/haptics'

const props = withDefaults(defineProps<{
  id?: string
  modelValue: boolean
  label?: string
  ariaLabel?: string
  disabled?: boolean
}>(), {
  id: undefined,
  label: '',
  ariaLabel: undefined,
  disabled: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

function onToggle() {
  if (props.disabled) return
  haptic('light')
  emit('update:modelValue', !props.modelValue)
}
</script>

<template>
  <button
    :id="id"
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="ariaLabel || label || undefined"
    :disabled="disabled"
    class="group inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg py-1 text-left text-ui text-ink outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-ring/35 disabled:pointer-events-none disabled:opacity-45 md:min-h-8 coarse:min-h-11"
    @click="onToggle"
  >
    <span class="pointer-events-none relative h-7 w-12 shrink-0 rounded-full border border-input transition-colors" :class="modelValue ? 'bg-primary' : 'bg-chip'" aria-hidden="true">
      <span class="absolute top-0.5 size-5.5 rounded-full bg-paper shadow-sm transition-transform" :class="modelValue ? 'translate-x-5.5' : 'translate-x-0.5'" />
    </span>
    <span v-if="label || $slots.default" class="min-w-0 text-ui text-ink-2 group-hover:text-ink">
      <slot>{{ label }}</slot>
    </span>
  </button>
</template>
