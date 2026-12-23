<script setup lang="ts">
import { XMarkIcon } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useSheetDrag } from '../lib/sheet-drag'

const props = defineProps<{ title: string; closeLabel: string; busy?: boolean }>()
const emit = defineEmits<{ close: []; keydown: [event: KeyboardEvent] }>()
const sheetDrag = useSheetDrag({
  onClose: () => emit('close'),
  disabled: () => Boolean(props.busy),
})
</script>

<template>
  <Dialog :open="true" @update:open="!$event && !busy && emit('close')">
    <DialogContent :show-close-button="false" :aria-describedby="undefined"
      class="mobile-sheet flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden bg-sheet-bg p-0 shadow-[var(--shadow-sheet)] max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-t max-md:border-b-0 max-md:border-line max-md:pb-safe-inset md:max-w-xl md:border md:border-line md:bg-paper"
      @touchstart.passive="sheetDrag.onTouchStart"
      @touchmove="sheetDrag.onTouchMove"
      @touchend="sheetDrag.onTouchEnd()"
      @touchcancel="sheetDrag.onTouchCancel"
      @keydown="emit('keydown', $event)" @close-auto-focus.prevent>
      <div data-sheet-handle class="shrink-0">
        <div aria-hidden="true" class="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
        <div class="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-3">
          <DialogTitle class="text-head font-semibold">{{ title }}</DialogTitle>
          <div class="flex items-center gap-1">
            <slot name="action" />
            <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-chip sm:size-10" :aria-label="closeLabel" :disabled="busy" @click="emit('close')">
              <XMarkIcon class="size-4.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
      <div class="scroll-sth min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
        <slot />
      </div>
      <div v-if="$slots.footer" class="shrink-0 border-t border-line px-5 py-3">
        <slot name="footer" />
      </div>
    </DialogContent>
  </Dialog>
</template>
