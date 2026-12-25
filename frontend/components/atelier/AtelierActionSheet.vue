<script setup lang="ts">
// Konsta UI v5 原生感 iOS 底部操作表（k-actions）：替代桌面 DropdownMenu 与自绘弹窗。
import { computed, onBeforeUnmount, ref, watch, type Component } from 'vue'
import { kActions, kActionsButton, kActionsGroup, kActionsLabel } from 'konsta/vue'
import { CheckIcon } from '@/components/icons/solar'
import { haptic } from '../../lib/haptics'
import { useSheetDrag } from '../../lib/sheet-drag'
import {
  KONSTA_ACTIONS_BUTTON_COLORS,
  KONSTA_ACTIONS_CANCEL_COLORS,
  KONSTA_ACTIONS_DANGER_COLORS,
} from './konsta-colors'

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

function onEscape(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    event.stopPropagation()
    open.value = false
  }
}

watch(open, isOpen => {
  clearTimeout(closeTimer)
  if (isOpen) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    rendered.value = true
    window.addEventListener('keydown', onEscape, true)
    requestAnimationFrame(() => {
      visuallyOpen.value = true
    })
  } else {
    visuallyOpen.value = false
    window.removeEventListener('keydown', onEscape, true)
    closeTimer = setTimeout(() => {
      rendered.value = false
      if (!props.preventRestoreFocus && opener?.isConnected) {
        opener.focus({ preventScroll: true })
      }
      opener = null
    }, 240)
  }
})

onBeforeUnmount(() => {
  clearTimeout(closeTimer)
  window.removeEventListener('keydown', onEscape, true)
})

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

const sheetDrag = useSheetDrag({
  onClose: onCancel,
  disabled: () => !visuallyOpen.value,
})
</script>

<template>
  <Teleport to="body">
    <div v-if="rendered" class="atelier-konsta-actions">
      <k-actions
        :opened="visuallyOpen"
        class="z-50"
        @backdropclick="onCancel"
      >
        <div
          :data-action-sheet="visuallyOpen ? '' : undefined"
          role="dialog"
          aria-modal="true"
          :aria-label="title || description || '操作菜单'"
          class="space-y-2"
          @touchstart.passive="sheetDrag.onTouchStart"
          @touchmove="sheetDrag.onTouchMove"
          @touchend="sheetDrag.onTouchEnd()"
          @touchcancel="sheetDrag.onTouchCancel"
        >
        <k-actions-group
          v-for="(group, groupIndex) in groupedItems"
          :key="groupIndex"
          class="!mt-0 !rounded-[22px]"
        >
          <k-actions-label
            v-if="groupIndex === 0 && title"
            data-sheet-handle
            class="border-b border-line/70 py-3 font-semibold text-ink-3"
          >
            {{ title }}
          </k-actions-label>
          <k-actions-button
            v-for="item in group"
            :key="item.id"
            :colors="item.destructive ? KONSTA_ACTIONS_DANGER_COLORS : KONSTA_ACTIONS_BUTTON_COLORS"
            font-size-ios="text-base"
            :bold="item.active"
            :disabled="item.disabled"
            class="min-h-13 gap-3 px-4 py-2.5 text-left font-medium justify-start"
            :class="[
              item.active && 'bg-accent-brand-soft/45',
              item.disabled && 'pointer-events-none opacity-45',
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
            <span class="min-w-0 flex-1 text-left">
              <span class="block break-words text-row leading-snug">{{ item.label }}</span>
              <span v-if="item.description" class="mt-0.5 block text-cap font-normal text-ink-3">{{ item.description }}</span>
            </span>
            <CheckIcon
              v-if="item.active"
              class="size-4.5 shrink-0 text-accent-brand"
              aria-hidden="true"
            />
          </k-actions-button>
        </k-actions-group>

        <k-actions-group class="!mt-0 !rounded-[22px]">
          <k-actions-button
            :colors="KONSTA_ACTIONS_CANCEL_COLORS"
            font-size-ios="text-base"
            bold
            class="min-h-13 justify-center font-semibold"
            @click="onCancel"
          >
            {{ cancelLabel }}
          </k-actions-button>
        </k-actions-group>
        </div>
      </k-actions>
    </div>
  </Teleport>
</template>
