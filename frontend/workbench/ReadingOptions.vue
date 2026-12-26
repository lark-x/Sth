<script setup lang="ts">
import { TextSizeIcon, XMarkIcon } from '@/components/icons'
import { useMobilePanel } from '../navigation/context'
import { useMediaQuery } from '@vueuse/core'
import { AtelierSegmented, AtelierSheet } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog'
import { densityOptions, measureOptions, reader, sizeOptions, spacingOptions, themeOptions } from './reading'

const mobile = useMediaQuery('(width < 64rem)')
const open = useMobilePanel('reading')
</script>
<template>
  <Dialog :open="mobile ? open : undefined" @update:open="mobile && (open = $event)">
    <DialogTrigger as-child>
      <slot name="trigger">
        <Button variant="ghost" size="icon" aria-label="主题与排版" title="主题与排版" class="size-11 rounded-xl text-ink-2 hover:bg-sel-side hover:text-ink md:size-10"><TextSizeIcon class="size-5" aria-hidden="true" /></Button>
      </slot>
    </DialogTrigger>
    <AtelierSheet class="max-md:pb-0 md:max-w-md" @close="open = false">
      <template #header>
        <header class="relative flex min-h-13 shrink-0 items-center justify-end border-b border-line px-4">
          <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">主题与排版</DialogTitle>
          <DialogClose as-child>
            <Button type="button" variant="ghost" size="icon" class="size-11 rounded-full bg-transparent text-ink-2 hover:bg-chip/60 sm:size-11 md:size-8" aria-label="关闭">
              <XMarkIcon class="size-4.5" aria-hidden="true" />
            </Button>
          </DialogClose>
        </header>
      </template>
      <DialogDescription class="sr-only">切换主题、界面密度、字体大小、行距与正文宽度，同步保存在当前工作区。</DialogDescription>

      <div class="scroll-sth min-h-0 overflow-y-auto overscroll-contain p-4">
        <div class="ios-group ios-list">
          <div class="flex min-h-[var(--row-min-h)] items-center justify-between gap-2 px-4 py-2 sm:gap-3">
            <span class="shrink-0 text-row font-medium text-ink md:text-ui">主题</span>
            <AtelierSegmented
              :model-value="reader.theme"
              :options="themeOptions"
              aria-label="主题"
              size="xs"
              @update:model-value="reader.theme = $event"
            />
          </div>
          <div class="flex min-h-[var(--row-min-h)] items-center justify-between gap-2 px-4 py-2 sm:gap-3">
            <span class="shrink-0 text-row font-medium text-ink md:text-ui">界面密度</span>
            <AtelierSegmented
              :model-value="reader.density"
              :options="densityOptions"
              aria-label="界面密度"
              size="xs"
              @update:model-value="reader.density = $event"
            />
          </div>
          <div class="flex min-h-[var(--row-min-h)] items-center justify-between gap-2 px-4 py-2 sm:gap-3">
            <span class="shrink-0 text-row font-medium text-ink md:text-ui">字体大小</span>
            <AtelierSegmented
              :model-value="reader.size"
              :options="sizeOptions"
              aria-label="字体大小"
              size="xs"
              @update:model-value="reader.size = $event"
            />
          </div>
          <div class="flex min-h-[var(--row-min-h)] items-center justify-between gap-2 px-4 py-2 sm:gap-3">
            <span class="shrink-0 text-row font-medium text-ink md:text-ui">行距</span>
            <AtelierSegmented
              :model-value="reader.spacing"
              :options="spacingOptions"
              aria-label="行距"
              size="xs"
              @update:model-value="reader.spacing = $event"
            />
          </div>
          <div class="hidden min-h-[var(--row-min-h)] items-center justify-between gap-2 px-4 py-2 sm:gap-3 md:flex">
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
    </AtelierSheet>
  </Dialog>
</template>
