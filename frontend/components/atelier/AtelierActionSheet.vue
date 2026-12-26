<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch, type Component } from 'vue'
import AtelierSheet from './AtelierSheet.vue'
import { Button } from '../ui/button'
import { Dialog, DialogDescription, DialogTitle } from '../ui/dialog'
import { CheckIcon } from '@/components/icons'
import { haptic } from '../../lib/haptics'

export interface ActionSheetItem {
  id: string
  label: string
  description?: string
  icon?: Component
  destructive?: boolean
  active?: boolean
  disabled?: boolean
  group?: number
}

const open = defineModel<boolean>('open', { default: false })

const props = withDefaults(defineProps<{
  title?: string
  description?: string
  items: readonly ActionSheetItem[]
  cancelLabel?: string
  preventRestoreFocus?: boolean
}>(), {
  cancelLabel: '取消',
  preventRestoreFocus: false,
})

const emit = defineEmits<{
  select: [id: string]
}>()

const rendered = ref(open.value)
const visuallyOpen = ref(open.value)
let closeTimer: ReturnType<typeof setTimeout> | undefined
let opener: HTMLElement | null = null

const groupedItems = computed(() => {
  const groups = new Map<number, ActionSheetItem[]>()
  for (const item of props.items) {
    const key = item.group ?? 0
    const bucket = groups.get(key)
    if (bucket) bucket.push(item)
    else groups.set(key, [item])
  }
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, rows]) => rows)
})

watch(open, isOpen => {
  clearTimeout(closeTimer)
  if (isOpen) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    rendered.value = true
    requestAnimationFrame(() => { visuallyOpen.value = true })
  } else {
    visuallyOpen.value = false
    closeTimer = setTimeout(() => {
      rendered.value = false
      if (!props.preventRestoreFocus && opener?.isConnected) opener.focus({ preventScroll: true })
      opener = null
    }, 240)
  }
})

onBeforeUnmount(() => clearTimeout(closeTimer))

function onPick(item: ActionSheetItem) {
  if (item.disabled) return
  haptic('light')
  emit('select', item.id)
  open.value = false
}

function onCancel() {
  haptic('light')
  open.value = false
}

</script>

<template>
  <Dialog :open="visuallyOpen" @update:open="value => { if (!value) onCancel() }">
    <AtelierSheet
      v-if="rendered"
      :data-action-sheet="visuallyOpen ? '' : undefined"
      class="max-h-[85dvh] gap-2 overflow-y-auto overscroll-contain px-2 pt-2 pb-safe-inset md:max-w-lg"
      @close="onCancel"
      @close-auto-focus.prevent
    >
      <div
        v-for="(group, groupIndex) in groupedItems"
        :key="groupIndex"
        class="overflow-hidden rounded-2xl bg-paper"
      >
        <div v-if="groupIndex === 0" class="border-b border-line/70 px-4 py-3">
          <DialogTitle class="font-semibold text-ink-3">{{ title || '操作菜单' }}</DialogTitle>
          <DialogDescription v-if="description" class="mt-0.5 text-meta text-ink-3">{{ description }}</DialogDescription>
        </div>
        <Button
          v-for="item in group"
          :key="item.id"
          type="button"
          :disabled="item.disabled"
          variant="ghost"
          class="min-h-13 w-full justify-start gap-3 rounded-none border-0 px-4 py-2.5 text-left font-medium"
          :class="[
            item.active && 'bg-sel-paper',
            item.disabled && 'pointer-events-none opacity-45',
          ]"
          @click="onPick(item)"
        >
          <component
            :is="item.icon"
            v-if="item.icon"
            class="size-5 shrink-0"
            :class="item.destructive ? 'text-brand' : 'text-ink-2'"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 text-left">
            <span class="block break-words text-row leading-snug">{{ item.label }}</span>
            <span v-if="item.description" class="mt-0.5 block text-cap font-normal text-ink-3">{{ item.description }}</span>
          </span>
          <CheckIcon v-if="item.active" class="size-4.5 shrink-0 text-ink" aria-hidden="true" />
        </Button>
      </div>

      <Button type="button" variant="outline" class="min-h-13 w-full shrink-0 rounded-2xl bg-paper font-semibold" @click="onCancel">
        {{ cancelLabel }}
      </Button>
    </AtelierSheet>
  </Dialog>
</template>
