<script setup lang="ts">
// Konsta UI v5 原生感 iOS 开关（k-toggle）：保留完整可访问性与轻触反馈。
import { kToggle } from 'konsta/vue'
import { haptic } from '../../lib/haptics'
import { KONSTA_TOGGLE_COLORS } from './konsta-colors'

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
    class="group inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg py-1 text-left text-ui text-ink outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-ring/35 disabled:pointer-events-none disabled:opacity-45 sm:min-h-8"
    @click="onToggle"
  >
    <k-toggle
      component="span"
      :checked="modelValue"
      :disabled="disabled"
      :colors="KONSTA_TOGGLE_COLORS"
      class="pointer-events-none shrink-0"
    />
    <span v-if="label || $slots.default" class="min-w-0 text-ui text-ink-2 group-hover:text-ink">
      <slot>{{ label }}</slot>
    </span>
  </button>
</template>
