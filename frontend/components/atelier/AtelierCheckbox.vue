<script setup lang="ts">
// 客户端精工复选框：自定义弹性对勾动效与 44px 触控热区，取代原生 <input type="checkbox">。
import { CheckIcon as Check } from '@/components/icons'

const props = withDefaults(defineProps<{
  id?: string
  modelValue: boolean
  label?: string
  disabled?: boolean
}>(), {
  id: undefined,
  label: '',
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
    role="checkbox"
    :aria-checked="modelValue"
    :disabled="disabled"
    class="group inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-1 py-1 text-left text-ui text-ink-2 outline-none transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-ring/35 disabled:pointer-events-none disabled:opacity-45 md:min-h-7 coarse:min-h-11"
    @click="toggle"
  >
    <span
      aria-hidden="true"
      class="flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-all duration-150 ease-[var(--ease-press)]"
      :class="modelValue
        ? 'border-accent-brand bg-accent-brand text-accent-brand-ink shadow-xs'
        : 'border-input bg-paper group-hover:border-ink-3'"
    >
      <Transition name="icon-pop">
        <Check v-if="modelValue" class="size-3" stroke-width="3" />
      </Transition>
    </span>
    <span class="min-w-0">
      <slot>{{ label }}</slot>
    </span>
  </button>
</template>
