<script setup lang="ts">
// 移动端底部操作表（Action Sheet）：替代桌面 DropdownMenu，支持分组、图标、危险项、单选勾选与下拉关闭。
import { computed, type Component } from 'vue'
import { CheckIcon } from '@/components/icons/solar'
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import AtelierSheet from './AtelierSheet.vue'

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

function onPick(item: ActionSheetItem) {
  if (item.disabled) return
  emit('select', item.id)
  open.value = false
}

function onCloseAutoFocus(event: Event) {
  if (props.preventRestoreFocus) event.preventDefault()
}
</script>

<template>
  <Dialog v-model:open="open">
    <AtelierSheet
      class="md:max-w-sm"
      data-action-sheet
      @close="open = false"
      @close-auto-focus="onCloseAutoFocus"
    >
      <template #header>
        <div v-if="title" class="border-b border-line/70 px-4 py-3 text-center">
          <DialogTitle class="text-row font-semibold text-ink">{{ title }}</DialogTitle>
        </div>
        <DialogTitle v-else class="sr-only">操作菜单</DialogTitle>
      </template>
      <DialogDescription class="sr-only">{{ description || title || '选择一项操作' }}</DialogDescription>

      <div class="scroll-sth min-h-0 space-y-2.5 overflow-y-auto overscroll-contain px-3 pt-3 pb-3">
        <div
          v-for="(group, groupIndex) in groupedItems"
          :key="groupIndex"
          class="ios-group ios-list overflow-hidden rounded-[18px]"
        >
          <button
            v-for="item in group"
            :key="item.id"
            type="button"
            :disabled="item.disabled"
            class="flex min-h-13 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-sel-paper disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
            :class="[
              item.destructive ? 'text-brand' : 'text-ink',
              item.active && 'bg-accent-brand-soft/45',
            ]"
            @click="onPick(item)"
          >
            <component
              :is="item.icon"
              v-if="item.icon"
              class="size-5 shrink-0"
              :class="item.destructive ? 'text-brand' : item.active ? 'text-accent-brand' : 'text-ink-2'"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">
              <span class="block break-words text-row font-medium">{{ item.label }}</span>
              <span v-if="item.description" class="mt-0.5 block text-meta font-normal text-ink-3">{{ item.description }}</span>
            </span>
            <CheckIcon
              v-if="item.active"
              class="size-4.5 shrink-0 text-accent-brand"
              aria-hidden="true"
            />
          </button>
        </div>

        <button
          type="button"
          class="flex min-h-12 w-full items-center justify-center rounded-[18px] bg-grouped-card px-4 text-row font-semibold text-ink shadow-[var(--grouped-shadow)] transition-colors active:bg-sel-paper focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
          @click="open = false"
        >
          {{ cancelLabel }}
        </button>
      </div>
    </AtelierSheet>
  </Dialog>
</template>
