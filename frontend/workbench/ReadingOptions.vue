<script setup lang="ts">
import { useMobilePanel } from '../navigation/context'
import { useMediaQuery } from '@vueuse/core'
import { Check, Type, X } from '@lucide/vue'
import { AtelierSegmented } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog'
import { reader, themes, sizes, spacing, measures } from './reading'
const mobile = useMediaQuery('(width < 64rem)')
const open = useMobilePanel('reading')
const groups = [
  ['theme', '主题', themes], ['size', '正文字号', sizes],
  ['measure', '正文宽度', measures], ['spacing', '行距', spacing],
] as const
const sizeOptions = Object.entries(sizes).map(([value, label]) => ({ value, label }))
const spacingOptions = Object.entries(spacing).map(([value, label]) => ({ value, label }))
</script>
<template>
  <Dialog :open="mobile ? open : undefined" @update:open="mobile && (open = $event)">
    <DialogTrigger as-child>
      <slot name="trigger">
        <Button variant="ghost" size="icon" aria-label="主题与排版" title="主题与排版"><Type aria-hidden="true" /></Button>
      </slot>
    </DialogTrigger>
    <DialogContent
      :show-close-button="false"
      class="mobile-sheet atelier-drawer max-h-[90dvh] overflow-y-auto bg-paper max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:flex max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:flex-col max-md:gap-0 max-md:overflow-hidden max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 max-md:p-0 md:max-w-lg"
    >
      <header class="relative flex shrink-0 items-center justify-end max-md:min-h-14 max-md:px-3 md:block">
        <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:text-left md:text-lg">主题与排版</DialogTitle>
        <DialogClose as-child>
          <Button type="button" variant="ghost" size="sm" class="text-ink md:hidden">完成</Button>
        </DialogClose>
      </header>
      <DialogClose as-child>
        <Button type="button" variant="ghost" size="icon" class="absolute top-4 right-4 hidden md:inline-flex" aria-label="关闭"><X aria-hidden="true" /></Button>
      </DialogClose>
      <DialogDescription class="hidden md:block">同步保存在当前工作区。字号、宽度与行距用于正文。</DialogDescription>

      <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pt-1 pb-5 md:hidden">
        <fieldset>
          <legend class="mb-2 text-meta font-medium text-ink-2">主题</legend>
          <div class="grid grid-cols-3 gap-2">
            <Button
              v-for="(title, id) in themes"
              :key="id"
              type="button"
              variant="ghost"
              class="relative h-auto min-h-0 flex-col gap-2 rounded-2xl border p-1.5 text-ink sm:h-auto coarse:h-auto"
              :class="reader.theme === id ? 'border-ink bg-chip hover:bg-chip' : 'border-line bg-paper hover:bg-side'"
              :aria-label="title"
              :aria-pressed="reader.theme === id"
              @click="reader.theme = String(id)"
            >
              <span
                aria-hidden="true"
                class="reading-swatch relative flex h-16 w-full items-center justify-center rounded-xl border border-line text-title"
                :data-swatch="id"
              >
                Aa
                <span v-if="reader.theme === id" class="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Check class="size-3" />
                </span>
              </span>
              <span aria-hidden="true" class="block w-full text-center text-meta font-medium text-ink">{{ title }}</span>
            </Button>
          </div>
        </fieldset>

        <fieldset>
          <legend class="mb-2 text-meta font-medium text-ink-2">正文字号</legend>
          <AtelierSegmented
            :model-value="reader.size"
            :options="sizeOptions"
            aria-label="正文字号"
            size="xs"
            full-width
            @update:model-value="reader.size = $event"
          />
        </fieldset>

        <fieldset>
          <legend class="mb-2 text-meta font-medium text-ink-2">行距</legend>
          <AtelierSegmented
            :model-value="reader.spacing"
            :options="spacingOptions"
            aria-label="行距"
            size="xs"
            full-width
            @update:model-value="reader.spacing = $event"
          />
        </fieldset>

        <div class="rounded-2xl border border-line bg-side px-4 py-4">
          <p class="prose-sth m-0"><span class="reader-sample">风从雾港吹来，远处的帆慢慢亮了。</span></p>
        </div>
      </div>

      <div class="hidden md:contents">
        <fieldset v-for="[field, label, choices] in groups" :key="field">
          <legend class="mb-2 text-ui font-medium">{{ label }}</legend>
          <div class="flex flex-wrap gap-2">
            <Button v-for="(title, id) in choices" :key="id" :aria-pressed="reader[field] === id"
              :variant="reader[field] === id ? 'default' : 'outline'" @click="reader[field] = String(id)">{{ title }}</Button>
          </div>
        </fieldset>
        <p class="prose-sth rounded-lg border border-line p-4"><span class="reader-sample">风从雾港吹来，远处的帆慢慢亮了。</span></p>
      </div>
    </DialogContent>
  </Dialog>
</template>
