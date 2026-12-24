<script setup lang="ts">
import { CheckIcon as IconCheck, XMarkIcon as IconClose } from '@heroicons/vue/24/outline'
import { AtelierSheet } from '../components/atelier'
import { Button } from '../components/ui/button'
import { Dialog, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { Input } from '../components/ui/input'

defineProps<{
  open: boolean
  meta: { title: string; diaryDate: string; tags: string; projectId: string }
  tagError: string
  projects: ReadonlyArray<{ projectId: string; title: string }>
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <AtelierSheet
      class="md:max-w-xl"
      @close="emit('update:open', false)"
      @close-auto-focus.prevent
    >
      <template #header>
        <div class="relative flex shrink-0 items-center justify-end border-b border-line px-4 min-h-13">
          <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">速记选项</DialogTitle>
          <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-chip sm:size-10" aria-label="关闭速记选项" @click="emit('update:open', false)">
            <IconClose class="size-4.5" />
          </Button>
        </div>
      </template>
      <DialogDescription class="sr-only">为这条速记添加可选的标题、日期、标签和作品归属。</DialogDescription>
      <div class="scroll-sth min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">
        <div class="ios-group ios-list">
          <label class="flex min-h-12 items-center gap-3 px-4 py-1.5">
            <span class="w-12 shrink-0 text-ui font-medium text-ink-2">标题</span>
            <Input v-model="meta.title" maxlength="300" placeholder="可选" class="min-w-0 flex-1 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0" />
          </label>
          <label class="flex min-h-12 items-center gap-3 px-4 py-1.5">
            <span class="w-12 shrink-0 text-ui font-medium text-ink-2">日期</span>
            <Input v-model="meta.diaryDate" type="date" class="min-w-0 flex-1 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0" />
          </label>
          <label class="flex min-h-12 items-center gap-3 px-4 py-1.5">
            <span class="w-12 shrink-0 text-ui font-medium text-ink-2">标签</span>
            <Input v-model="meta.tags" maxlength="800" placeholder="用逗号分隔，可选" class="min-w-0 flex-1 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0" />
          </label>
        </div>
        <p v-if="tagError" role="alert" class="px-4 text-meta text-brand">{{ tagError }}</p>
        <p v-else class="px-4 text-meta text-ink-3">标签最多 20 个，每个不超过 40 字。</p>

        <fieldset class="space-y-2">
          <legend class="px-4 text-meta font-medium text-ink-3">归属作品</legend>
          <div class="ios-group ios-list max-h-52 overflow-y-auto">
            <button
              type="button"
              class="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-row font-normal transition active:bg-chip"
              :class="!meta.projectId && 'bg-accent-brand-soft/45'"
              @click="meta.projectId = ''"
            >
              <span class="min-w-0 flex-1 truncate">未归属</span>
              <span
                v-if="!meta.projectId"
                class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink"
                aria-hidden="true"
              >
                <IconCheck class="size-3.5 stroke-[2.5]" />
              </span>
              <span v-else class="size-5 shrink-0 rounded-full border border-input" aria-hidden="true" />
            </button>
            <button
              v-for="project in projects"
              :key="project.projectId"
              type="button"
              class="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-row font-normal transition active:bg-chip"
              :class="meta.projectId === project.projectId && 'bg-accent-brand-soft/45'"
              @click="meta.projectId = project.projectId"
            >
              <span class="min-w-0 flex-1 truncate">{{ project.title }}</span>
              <span
                v-if="meta.projectId === project.projectId"
                class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink"
                aria-hidden="true"
              >
                <IconCheck class="size-3.5 stroke-[2.5]" />
              </span>
              <span v-else class="size-5 shrink-0 rounded-full border border-input" aria-hidden="true" />
            </button>
          </div>
        </fieldset>
      </div>
      <div class="shrink-0 border-t border-line px-4 py-3">
        <Button type="button" class="h-11 w-full rounded-full text-row font-medium sm:h-11" :disabled="!!tagError" @click="emit('update:open', false)">完成</Button>
      </div>
    </AtelierSheet>
  </Dialog>
</template>
