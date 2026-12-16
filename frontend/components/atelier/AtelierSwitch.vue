<script setup lang="ts">
// 顺滑滑块开关：替代硬切布尔切换按钮。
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

function toggle() {
  if (props.disabled) return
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
    class="group inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg py-1 text-left text-ui text-ink outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/35 disabled:pointer-events-none disabled:opacity-45 sm:min-h-8"
    @click="toggle"
  >
    <span
      aria-hidden="true"
      class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors duration-200 ease-[var(--ease-out-expo)]"
      :class="modelValue ? 'border-accent-brand bg-accent-brand' : 'border-input bg-chip group-hover:border-ink-3'"
    >
      <span
        class="block size-3.5 rounded-full bg-paper shadow-xs transition-transform duration-200 ease-[var(--ease-spring)] motion-reduce:transition-none"
        :class="modelValue ? 'translate-x-4' : 'translate-x-0'"
      />
    </span>
    <span v-if="label || $slots.default" class="min-w-0 text-ui text-ink-2 group-hover:text-ink">
      <slot>{{ label }}</slot>
    </span>
  </button>
</template>
