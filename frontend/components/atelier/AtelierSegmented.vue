<script setup lang="ts" generic="T extends string = string">
// Konsta UI v5 原生感 iOS 滑动分段控件（k-segmented / k-segmented-button）。
import { kSegmented, kSegmentedButton } from 'konsta/vue'
import { haptic } from '../../lib/haptics'
import { KONSTA_SEGMENTED_COLORS } from './konsta-colors'

export interface SegmentOption<V extends string = string> {
  value: V
  label: string
  badge?: string | number
}

const props = withDefaults(defineProps<{
  modelValue: T
  options: ReadonlyArray<SegmentOption<T>>
  ariaLabel?: string
  size?: 'xs' | 'sm'
  fullWidth?: boolean
  disabled?: boolean
}>(), {
  size: 'sm',
  fullWidth: false,
  disabled: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: T]
}>()

function onSelect(value: T) {
  if (props.disabled || value === props.modelValue) return
  haptic('light')
  emit('update:modelValue', value)
}
</script>

<template>
  <k-segmented
    role="group"
    :aria-label="ariaLabel"
    strong
    rounded
    :colors="KONSTA_SEGMENTED_COLORS"
    class="max-w-full shrink-0"
    :class="[fullWidth ? 'w-full' : 'w-auto', disabled ? 'opacity-60' : '']"
  >
    <k-segmented-button
      v-for="opt in options"
      :key="opt.value"
      type="button"
      :disabled="disabled"
      :active="modelValue === opt.value"
      :aria-pressed="modelValue === opt.value"
      :small="size === 'xs'"
      :colors="{ segmentedStrongTextIos: modelValue === opt.value ? 'text-ink font-semibold' : 'text-ink-3 font-medium' }"
      class="gap-1 whitespace-nowrap"
      :class="[
        size === 'xs' ? 'h-7.5 min-w-12 px-2 max-[359px]:min-w-10 max-[359px]:px-1 md:h-7' : 'h-8 min-w-13 px-3 md:h-7.5',
      ]"
      @click="onSelect(opt.value)"
    >
      <span class="whitespace-nowrap">{{ opt.label }}</span>
      <span v-if="opt.badge !== undefined" class="rounded-full bg-chip px-1.5 text-cap tabular-nums text-ink-3">{{ opt.badge }}</span>
    </k-segmented-button>
  </k-segmented>
</template>
