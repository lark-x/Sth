<script setup lang="ts">
import { X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'

defineProps<{ title: string; closeLabel: string; busy?: boolean }>()
const emit = defineEmits<{ close: []; keydown: [event: KeyboardEvent] }>()
</script>

<template>
  <Dialog :open="true" @update:open="!$event && !busy && emit('close')">
    <DialogContent :show-close-button="false" :aria-describedby="undefined"
      class="mobile-sheet atelier-drawer flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden border-0 p-0 max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-b-none max-md:pb-safe-inset md:max-w-xl"
      @keydown="emit('keydown', $event)" @close-auto-focus.prevent>
      <div class="flex shrink-0 items-center justify-between gap-3 pt-3 pr-4 pl-5 sm:border-b sm:border-line sm:pb-3">
        <DialogTitle class="text-head font-semibold">{{ title }}</DialogTitle>
        <div class="flex items-center gap-1">
          <slot name="action" />
          <Button type="button" variant="ghost" size="icon" class="rounded-full bg-chip" :aria-label="closeLabel" :disabled="busy" @click="emit('close')">
            <X class="size-5" aria-hidden="true" />
          </Button>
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
