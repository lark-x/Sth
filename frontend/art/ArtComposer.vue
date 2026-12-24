<script setup lang="ts">
import { AdjustmentsHorizontalIcon, ArrowUturnLeftIcon, XMarkIcon } from '@heroicons/vue/24/outline'
import PromptShelf from './PromptShelf.vue'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { AtelierSegmented, AtelierSheet } from '../components/atelier'
import { Button } from '../components/ui/button'
import { Dialog, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { Textarea } from '../components/ui/textarea'
import type { ArtBranchState, ArtCandidateCount, ArtServiceId, ArtSettings } from './api'

const imageModeOptions = [
  { value: 'edit', label: '原图修改' },
  { value: 'redraw', label: '按词重画' },
] as const
const refineOptions = [
  { value: 'refine', label: 'AI 整理' },
  { value: 'raw', label: '原文出图' },
] as const
const candidateSegOptions = [
  { value: '1', label: '1 张' },
  { value: '2', label: '2 张' },
  { value: '4', label: '4 张' },
] as const

defineProps<{
  state: ArtBranchState | null
  settings: ArtSettings | null
  loading: boolean
  busy: boolean
  draftConflict: boolean
  draftResolving: boolean
  hasPending: boolean
  canGenerate: boolean
  serviceWarning: string
  referenceKey: string | undefined
  referenceHref: string
  imageMode: 'edit' | 'redraw'
  previewOpen: boolean
  previewPrompt: string
  composer: string
  compactOptionsLabel: string
  optionsOpen: boolean
  refine: boolean
  candidateCount: ArtCandidateCount
  comfyAvailable: boolean
  selectedService: 'auto' | ArtServiceId
  serviceSegOptions: Array<{ value: string; label: string }>
}>()

const emit = defineEmits<{
  'update:imageMode': [value: 'edit' | 'redraw']
  'update:previewOpen': [value: boolean]
  'update:previewPrompt': [value: string]
  'update:composer': [value: string]
  'update:optionsOpen': [value: boolean]
  'update:refine': [value: boolean]
  'update:candidateCount': [value: ArtCandidateCount]
  chooseService: [value: 'auto' | ArtServiceId]
  goToSettings: []
  openImage: [key: string | undefined]
  clearReference: []
  fillPreviewFromComposer: []
  submitGenerate: []
  insertPrompt: [text: string]
  switchToImageBranch: [key: string | undefined]
  sendChat: [purpose: 'chat' | 'prompt']
  openPreview: []
}>()
</script>

<template>
  <aside
    class="art-controls shrink-0 bg-paper px-3 pt-1.5 lg:flex lg:flex-col lg:justify-end lg:p-4"
    :class="STUDIO_SHELL.mobileKeyboard ? 'pb-1.5 lg:pb-4' : 'pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] lg:pb-4'"
  >
    <div
      v-if="serviceWarning"
      class="mb-2 flex items-center justify-between gap-2 rounded-2xl bg-side px-3.5 py-2 text-meta text-ink-2"
    >
      <span class="min-w-0 flex-1">{{ serviceWarning }}</span>
      <Button variant="ghost" size="sm" class="h-8 min-h-8 coarse:h-8 shrink-0 rounded-full px-2.5 text-meta font-medium text-accent-brand" @click="emit('goToSettings')">
        前往设置
      </Button>
    </div>

    <div class="art-card rounded-[22px] border border-line bg-grouped-card px-3.5 pt-2.5 pb-2 shadow-(--mobile-composer-shadow) transition-[border-color,box-shadow] focus-within:border-input lg:shadow-none">
      <!-- Integrated reference image bar -->
      <div v-if="referenceKey" class="mb-2 flex items-center gap-2 border-b border-line/60 pb-2">
        <button
          type="button"
          class="size-10 shrink-0 overflow-hidden rounded-xl bg-side focus-visible:outline-2 focus-visible:outline-ring lg:size-12"
          aria-label="查看参考图"
          @click="emit('openImage', referenceKey)"
        >
          <img :src="referenceHref" alt="当前参考图" class="size-full object-cover" />
        </button>
        <AtelierSegmented
          :model-value="imageMode"
          :options="imageModeOptions"
          aria-label="生成方式"
          size="xs"
          @update:model-value="emit('update:imageMode', $event)"
        />
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label="清除参考图"
          class="ml-auto size-8 shrink-0 rounded-full text-ink-3 hover:bg-chip hover:text-ink sm:size-8 coarse:size-8"
          @click="emit('clearReference')"
        >
          <XMarkIcon class="size-4" aria-hidden="true" />
        </Button>
      </div>

      <!-- Preview prompt mode -->
      <template v-if="previewOpen">
        <div class="mb-1.5 flex items-center justify-between gap-2">
          <label for="art-preview-prompt" class="text-meta font-medium text-ink-2">本次实际提示词</label>
          <div class="flex items-center gap-1">
            <Button size="sm" variant="ghost" class="h-7 min-h-7 coarse:h-7 rounded-full px-2.5 text-cap text-ink-2 hover:bg-chip" @click="emit('fillPreviewFromComposer')">
              从输入框填入
            </Button>
            <Button size="sm" variant="ghost" class="h-7 min-h-7 coarse:h-7 rounded-full px-2.5 text-cap text-ink-3 hover:bg-chip" @click="emit('update:previewOpen', false)">
              收起
            </Button>
          </div>
        </div>
        <Textarea
          id="art-preview-prompt"
          :model-value="previewPrompt"
          rows="2"
          maxlength="12000"
          class="art-textarea max-h-36 min-h-14 w-full resize-none rounded-none border-0 bg-transparent px-0.5 py-1 text-field leading-6 shadow-none focus-visible:ring-0 lg:max-h-56 lg:min-h-24"
          placeholder="可继续修改完整提示词…"
          @update:model-value="emit('update:previewPrompt', String($event))"
        />
        <div class="art-actions mt-1.5 flex items-center justify-between gap-2">
          <span class="truncate text-cap text-ink-3">修改后直接生成</span>
          <Button
            type="button"
            size="sm"
            class="h-9 min-h-9 coarse:h-9 shrink-0 rounded-full px-4 text-meta font-semibold transition active:scale-[0.97] disabled:opacity-100"
            :class="canGenerate ? 'bg-accent-brand text-accent-brand-ink hover:bg-accent-brand/92' : 'bg-chip text-ink-3'"
            :disabled="!canGenerate"
            @click="emit('submitGenerate')"
          >
            {{ busy ? '提交中…' : '生成' }}
          </Button>
        </div>
      </template>

      <!-- Normal composer mode -->
      <template v-else>
        <label for="art-composer" class="sr-only">写下感想或画面</label>
        <Textarea
          id="art-composer"
          :model-value="composer"
          rows="1"
          enterkeyhint="enter"
          maxlength="12000"
          :disabled="loading || !state || draftResolving"
          class="art-textarea max-h-36 min-h-9 w-full resize-none rounded-none border-0 bg-transparent px-0.5 py-1 text-field leading-6 shadow-none focus-visible:ring-0 lg:max-h-56 lg:min-h-24"
          placeholder="描述画面或继续聊聊…"
          @update:model-value="emit('update:composer', String($event))"
        />
        <div class="art-actions mt-1.5 flex items-center justify-between gap-1.5">
          <div class="flex min-w-0 items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              class="h-9 min-h-9 coarse:h-9 min-w-0 rounded-full bg-chip/75 px-2.5 text-meta font-medium text-ink-2 hover:bg-chip"
              :aria-expanded="optionsOpen"
              @click="emit('update:optionsOpen', true)"
            >
              <AdjustmentsHorizontalIcon class="size-4 shrink-0" aria-hidden="true" />
              <span class="truncate">{{ compactOptionsLabel }}</span>
            </Button>
            <PromptShelf @insert="emit('insertPrompt', $event)" />
            <Button
              v-if="state?.branch.parentKey"
              type="button"
              variant="ghost"
              size="icon"
              aria-label="回到上一张"
              title="回到上一张"
              class="size-9 shrink-0 rounded-full text-ink-3 hover:bg-chip hover:text-ink sm:size-9 coarse:size-9"
              @click="emit('switchToImageBranch', state.branch.parentKey)"
            >
              <ArrowUturnLeftIcon class="size-4" aria-hidden="true" />
            </Button>
          </div>
          <div class="flex shrink-0 items-center gap-1.5">
            <Button
              v-if="settings?.textModelReady"
              type="button"
              variant="ghost"
              size="sm"
              class="h-9 min-h-9 coarse:h-9 rounded-full px-3 text-meta font-medium text-ink-2 hover:bg-chip"
              :disabled="busy || !state || hasPending || draftConflict"
              @click="emit('sendChat', 'chat')"
            >
              聊聊
            </Button>
            <Button
              v-else
              type="button"
              variant="ghost"
              size="sm"
              class="h-9 min-h-9 coarse:h-9 rounded-full px-3 text-meta font-medium text-accent-brand"
              @click="emit('goToSettings')"
            >
              配置模型
            </Button>
            <Button
              v-if="settings?.promptPreview"
              type="button"
              size="sm"
              class="h-9 min-h-9 coarse:h-9 shrink-0 rounded-full px-4 text-meta font-semibold transition active:scale-[0.97] disabled:opacity-100"
              :class="!(busy || !state || hasPending || draftConflict || (!composer.trim() && !previewPrompt.trim())) ? 'bg-accent-brand text-accent-brand-ink hover:bg-accent-brand/92' : 'bg-chip text-ink-3'"
              :disabled="busy || !state || hasPending || draftConflict || (!composer.trim() && !previewPrompt.trim())"
              @click="emit('openPreview')"
            >
              查看提示词
            </Button>
            <Button
              v-else-if="settings"
              type="button"
              size="sm"
              class="h-9 min-h-9 coarse:h-9 shrink-0 rounded-full px-4 text-meta font-semibold transition active:scale-[0.97] disabled:opacity-100"
              :class="canGenerate ? 'bg-accent-brand text-accent-brand-ink hover:bg-accent-brand/92' : 'bg-chip text-ink-3'"
              :disabled="!canGenerate"
              @click="emit('submitGenerate')"
            >
              {{ busy ? '提交中…' : '生成' }}
            </Button>
          </div>
        </div>
      </template>
    </div>
  </aside>

  <!-- Creation options bottom sheet -->
  <Dialog :open="optionsOpen" @update:open="emit('update:optionsOpen', $event)">
    <AtelierSheet class="md:max-w-md" @close="emit('update:optionsOpen', false)">
      <template #header>
        <header class="relative flex min-h-13 shrink-0 items-center justify-end border-b border-line px-4">
          <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">
            创作选项
          </DialogTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            class="size-10 rounded-full bg-transparent text-ink-2 hover:bg-chip/60 sm:size-10 md:size-8"
            aria-label="关闭创作选项"
            @click="emit('update:optionsOpen', false)"
          >
            <XMarkIcon class="size-4.5" aria-hidden="true" />
          </Button>
        </header>
      </template>
      <DialogDescription class="sr-only">调整提示词整理方式与候选图片数量。</DialogDescription>

      <div class="p-4">
        <div class="ios-group ios-list">
          <template v-if="settings?.textModelReady && !previewOpen">
            <div class="flex min-h-13 items-center justify-between gap-3 px-4 py-2.5">
              <span class="shrink-0 text-row font-medium text-ink md:text-ui">提示词处理</span>
              <AtelierSegmented
                :model-value="refine ? 'refine' : 'raw'"
                :options="refineOptions"
                aria-label="提示词处理"
                size="xs"
                @update:model-value="emit('update:refine', $event === 'refine')"
              />
            </div>
            <button
              type="button"
              class="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-ui font-medium text-accent-brand transition active:bg-chip disabled:opacity-45"
              :disabled="busy || hasPending || !composer.trim()"
              @click="emit('update:optionsOpen', false); emit('sendChat', 'prompt')"
            >
              <span>只整理提示词</span>
              <span class="text-meta font-normal text-ink-3">仅润色，暂不出图</span>
            </button>
          </template>

          <div class="flex min-h-13 items-center justify-between gap-3 px-4 py-2.5">
            <span class="shrink-0 text-row font-medium text-ink md:text-ui">候选数量</span>
            <AtelierSegmented
              :model-value="String(candidateCount)"
              :options="candidateSegOptions"
              aria-label="候选数量"
              size="xs"
              @update:model-value="emit('update:candidateCount', Number($event) as ArtCandidateCount)"
            />
          </div>

          <div v-if="comfyAvailable" class="flex min-h-13 items-center justify-between gap-3 px-4 py-2.5">
            <span class="shrink-0 text-row font-medium text-ink md:text-ui">生图通道</span>
            <AtelierSegmented
              :model-value="selectedService"
              :options="serviceSegOptions"
              aria-label="生图通道"
              size="xs"
              @update:model-value="emit('chooseService', $event as 'auto' | ArtServiceId)"
            />
          </div>
        </div>
      </div>
    </AtelierSheet>
  </Dialog>
</template>
