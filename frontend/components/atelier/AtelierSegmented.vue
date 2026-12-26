<script setup lang="ts" generic="T extends string = string">
import { Button } from '../ui/button'
import { haptic } from '../../lib/haptics'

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
  <div
    role="group"
    :aria-label="ariaLabel"
    class="segmented inline-flex max-w-full shrink-0 items-center gap-1 rounded-xl md:bg-side md:p-1"
    :class="[fullWidth ? 'w-full' : 'w-auto', disabled ? 'opacity-60' : '']"
  >
    <Button
      v-for="opt in options"
      :key="opt.value"
      type="button"
      :disabled="disabled"
      :aria-pressed="modelValue === opt.value"
      variant="ghost"
      class="gap-1 whitespace-nowrap rounded-lg md:border md:border-transparent"
      :class="[
        size === 'xs' ? 'h-8 min-w-12 px-2' : 'h-9 min-w-13 px-3',
        fullWidth && 'min-w-0 flex-1',
        modelValue === opt.value ? 'text-ink font-semibold md:bg-seg-thumb md:border-line' : 'text-ink-2 md:text-ink-3',
      ]"
      @click="onSelect(opt.value)"
    >
      <span class="whitespace-nowrap">{{ opt.label }}</span>
      <span v-if="opt.badge !== undefined" class="rounded-full bg-chip px-1.5 text-cap tabular-nums text-ink-3">{{ opt.badge }}</span>
    </Button>
  </div>
</template>

<style scoped>
@media (width < 64rem) {
  /* The track is inset within the hit area, so the whole 44px row stays tappable. */
  .segmented {
    position: relative;
    isolation: isolate;
    gap: 0;
    padding-inline: 3px;
  }
  .segmented::before,
  .segmented > button[aria-pressed="true"]::before {
    content: "";
    position: absolute;
    z-index: -1;
    pointer-events: none;
  }
  .segmented::before {
    inset: 3px 0;
    border-radius: var(--radius-xl);
    background: var(--side);
  }
  .segmented > button {
    position: relative;
    isolation: isolate;
    min-width: 44px;
    min-height: 44px;
    padding-inline: 0.375rem;
    background: transparent;
  }
  .segmented > button[aria-pressed="true"]::before {
    inset: 6px 0;
    border-radius: var(--radius);
    background: var(--seg-thumb);
    border: 1px solid var(--line);
  }
}
</style>
