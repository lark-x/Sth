<script setup lang="ts">
import { XMarkIcon } from '@heroicons/vue/24/outline'
import { AtelierSheet } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'

const props = defineProps<{ title: string; closeLabel: string; busy?: boolean }>()
const emit = defineEmits<{ close: []; keydown: [event: KeyboardEvent] }>()
</script>

<template>
  <Dialog :open="true" @update:open="!$event && !busy && emit('close')">
    <AtelierSheet
      :disabled="busy"
      :aria-describedby="undefined"
      class="md:max-w-xl md:bg-paper"
      @close="emit('close')"
      @keydown="emit('keydown', $event)"
      @close-auto-focus.prevent
    >
      <template #header>
        <div class="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-3">
          <DialogTitle class="text-head font-semibold">{{ title }}</DialogTitle>
          <div class="flex items-center gap-1">
            <slot name="action" />
            <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-chip sm:size-10" :aria-label="closeLabel" :disabled="busy" @click="emit('close')">
              <XMarkIcon class="size-4.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </template>
      <div class="scroll-sth min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
        <slot />
      </div>
      <div v-if="$slots.footer" class="shrink-0 border-t border-line px-5 py-3">
        <slot name="footer" />
      </div>
    </AtelierSheet>
  </Dialog>
</template>
