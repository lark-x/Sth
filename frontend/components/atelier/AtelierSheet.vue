<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { DialogContent } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { useSheetDrag } from '../../lib/sheet-drag'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  class?: HTMLAttributes['class']
  disabled?: boolean
  showHandle?: boolean
}>(), {
  showHandle: true,
})

const emit = defineEmits<{ close: [] }>()

const baseClass =
  'mobile-sheet flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden bg-sheet-bg p-0 shadow-[var(--shadow-sheet)] max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-t max-md:border-b-0 max-md:border-line max-md:pb-safe-inset md:rounded-2xl md:border md:border-line'

const sheetDrag = useSheetDrag({
  onClose: () => emit('close'),
  disabled: () => Boolean(props.disabled),
})
</script>

<template>
  <DialogContent
    :show-close-button="false"
    v-bind="$attrs"
    :class="cn(baseClass, props.class)"
    @touchstart.passive="sheetDrag.onTouchStart"
    @touchmove="sheetDrag.onTouchMove"
    @touchend="sheetDrag.onTouchEnd()"
    @touchcancel="sheetDrag.onTouchCancel"
  >
    <div v-if="$slots.header || showHandle" data-sheet-handle class="shrink-0">
      <div v-if="showHandle" aria-hidden="true" class="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
      <slot name="header" />
    </div>
    <slot />
    <slot name="footer" />
  </DialogContent>
</template>
