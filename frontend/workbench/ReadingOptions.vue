<script setup lang="ts">
import { useMobilePanel } from '../navigation/context'
import { useMediaQuery } from '@vueuse/core'
import { useSheetDrag } from '../lib/sheet-drag'
import { AdjustmentsHorizontalIcon, XMarkIcon } from '@heroicons/vue/24/outline'
import { AtelierSegmented } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog'
import { reader, themes, sizes, spacing, measures } from './reading'

const mobile = useMediaQuery('(width < 64rem)')
const open = useMobilePanel('reading')
const sheetDrag = useSheetDrag({ onClose: () => { open.value = false } })
const themeOptions = Object.entries(themes).map(([value, label]) => ({ value, label }))
const sizeOptions = Object.entries(sizes).map(([value, label]) => ({ value, label }))
const spacingOptions = Object.entries(spacing).map(([value, label]) => ({ value, label }))
const measureOptions = Object.entries(measures).map(([value, label]) => ({ value, label }))
</script>
<template>
  <Dialog :open="mobile ? open : undefined" @update:open="mobile && (open = $event)">
    <DialogTrigger as-child>
      <slot name="trigger">
        <Button variant="ghost" size="icon" aria-label="主题与排版" title="主题与排版" class="size-10 rounded-xl text-ink-2 hover:bg-sel-side hover:text-ink"><AdjustmentsHorizontalIcon class="size-4" aria-hidden="true" /></Button>
      </slot>
    </DialogTrigger>
    <DialogContent
      :show-close-button="false"
      class="mobile-sheet flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden bg-sheet-bg p-0 shadow-[var(--shadow-sheet)] max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-t max-md:border-b-0 max-md:border-line md:max-w-md md:rounded-2xl md:border md:border-line"
      @touchstart.passive="sheetDrag.onTouchStart"
      @touchmove="sheetDrag.onTouchMove"
      @touchend="sheetDrag.onTouchEnd()"
      @touchcancel="sheetDrag.onTouchCancel"
    >
      <div data-sheet-handle class="shrink-0">
        <div aria-hidden="true" class="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
        <header class="relative flex min-h-13 shrink-0 items-center justify-end border-b border-line px-4">
          <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">主题与排版</DialogTitle>
          <DialogClose as-child>
            <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-transparent text-ink-2 hover:bg-chip/60 sm:size-10 md:size-8" aria-label="关闭">
              <XMarkIcon class="size-4.5" aria-hidden="true" />
            </Button>
          </DialogClose>
        </header>
      </div>
      <DialogDescription class="sr-only">切换主题、字体大小、行距与正文宽度，同步保存在当前工作区。</DialogDescription>

      <div class="p-4">
        <div class="ios-group ios-list">
          <div class="flex min-h-13 items-center justify-between gap-3 px-4 py-2.5">
            <span class="shrink-0 text-row font-medium text-ink md:text-ui">主题</span>
            <AtelierSegmented
              :model-value="reader.theme"
              :options="themeOptions"
              aria-label="主题"
              size="xs"
              @update:model-value="reader.theme = $event"
            />
          </div>
          <div class="flex min-h-13 items-center justify-between gap-3 px-4 py-2.5">
            <span class="shrink-0 text-row font-medium text-ink md:text-ui">字体大小</span>
            <AtelierSegmented
              :model-value="reader.size"
              :options="sizeOptions"
              aria-label="字体大小"
              size="xs"
              @update:model-value="reader.size = $event"
            />
          </div>
          <div class="flex min-h-13 items-center justify-between gap-3 px-4 py-2.5">
            <span class="shrink-0 text-row font-medium text-ink md:text-ui">行距</span>
            <AtelierSegmented
              :model-value="reader.spacing"
              :options="spacingOptions"
              aria-label="行距"
              size="xs"
              @update:model-value="reader.spacing = $event"
            />
          </div>
          <div class="hidden min-h-13 items-center justify-between gap-3 px-4 py-2.5 md:flex">
            <span class="shrink-0 text-row font-medium text-ink md:text-ui">正文宽度</span>
            <AtelierSegmented
              :model-value="reader.measure"
              :options="measureOptions"
              aria-label="正文宽度"
              size="xs"
              @update:model-value="reader.measure = $event"
            />
          </div>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>
