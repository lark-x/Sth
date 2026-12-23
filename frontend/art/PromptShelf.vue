<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { BookOpenIcon as BookOpen, ArrowPathIcon as LoaderCircle, MagnifyingGlassIcon as Search } from '@heroicons/vue/24/outline'
import { invoke } from '../api/invoke'
import { Button } from '../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/ui/tooltip'
import { useSheetDrag } from '../lib/sheet-drag'
import { friendlyError } from './api'
import {
  activeUserPromptSummaries,
  fullPrompt,
  matchesPrompt,
  promptParts,
  type PromptBootstrap,
  type PromptDetail,
} from './inspiration'

const emit = defineEmits<{
  insert: [text: string]
}>()

const open = ref(false)
const loading = ref(false)
const error = ref('')
const prompts = ref<PromptDetail[]>([])
const selectedId = ref('')
const query = ref('')
const returnFocus = ref<HTMLElement | null>(null)

let requestSeq = 0
let disposed = false

const filteredPrompts = computed(() => prompts.value.filter(item => matchesPrompt(item, query.value)))
const selectedPrompt = computed(() => prompts.value.find(item => item.promptId === selectedId.value) ?? null)
const selectedParts = computed(() => selectedPrompt.value ? promptParts(selectedPrompt.value) : [])
const selectedFullText = computed(() => selectedPrompt.value ? fullPrompt(selectedPrompt.value) : '')

watch(filteredPrompts, list => {
  if (!list.some(item => item.promptId === selectedId.value)) {
    selectedId.value = list[0]?.promptId ?? ''
  }
}, { immediate: true })

async function loadPrompts() {
  const ticket = ++requestSeq
  loading.value = true
  error.value = ''
  try {
    const bootstrap = await invoke<PromptBootstrap>('lab.bootstrap', {})
    const summaries = activeUserPromptSummaries(bootstrap.prompts)
    const details = await Promise.all(summaries.map(item => invoke<PromptDetail>('lab.prompts.get', {
      promptId: item.promptId,
      version: item.activeVersion,
    })))
    if (disposed || ticket !== requestSeq || !open.value) return
    prompts.value = details
    if (!details.some(item => item.promptId === selectedId.value)) {
      selectedId.value = details[0]?.promptId ?? ''
    }
  } catch (cause) {
    if (disposed || ticket !== requestSeq || !open.value) return
    error.value = friendlyError(cause)
  } finally {
    if (!disposed && ticket === requestSeq) loading.value = false
  }
}

watch(open, isOpen => {
  if (isOpen) {
    query.value = ''
    void loadPrompts()
  } else {
    requestSeq += 1
    loading.value = false
  }
})

function setOpen(value: boolean) {
  const wasOpen = open.value
  open.value = value
  if (!value && wasOpen) {
    const target = returnFocus.value
    returnFocus.value = null
    void nextTick(() => {
      if (target?.isConnected) target.focus({ preventScroll: true })
    })
  }
}

function openDialog(event: MouseEvent) {
  returnFocus.value = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  setOpen(true)
}

function insertText(text: string) {
  if (!text.trim()) return
  returnFocus.value = null
  open.value = false
  emit('insert', text)
}

onBeforeUnmount(() => {
  disposed = true
  requestSeq += 1
})

const sheetDrag = useSheetDrag({
  onClose: () => setOpen(false),
  disabled: () => loading.value,
})
</script>

<template>
  <div class="inline-flex">
    <Tooltip>
      <TooltipTrigger as-child>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="h-9 min-h-9 coarse:h-9 min-w-9 rounded-full px-2 text-ink-2 hover:bg-chip hover:text-ink active:bg-chip sm:h-8 sm:min-h-8 sm:min-w-0 sm:px-2.5"
          aria-label="提示词库"
          aria-haspopup="dialog"
          :aria-expanded="open"
          @click.stop="openDialog"
        >
          <BookOpen class="size-4.5" aria-hidden="true" />
          <span class="hidden sm:inline">提示词库</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>提示词库</TooltipContent>
    </Tooltip>

    <Dialog :open="open" @update:open="setOpen">
      <DialogContent
        class="mobile-sheet flex max-h-[88dvh] min-w-0 flex-col gap-0 overflow-hidden bg-sheet-bg p-0 shadow-[var(--shadow-sheet)] max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-t max-md:border-b-0 max-md:border-line max-md:pb-safe-inset md:max-w-2xl md:rounded-2xl md:border md:border-line md:bg-paper"
        :aria-busy="loading"
        @touchstart.passive="sheetDrag.onTouchStart"
        @touchmove="sheetDrag.onTouchMove"
        @touchend="sheetDrag.onTouchEnd()"
        @touchcancel="sheetDrag.onTouchCancel"
        @pointer-down-outside="event => { if (loading) event.preventDefault() }"
      >
        <div data-sheet-handle class="shrink-0">
          <div aria-hidden="true" class="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
          <DialogHeader class="border-b border-line px-5 py-3 pr-12 text-left">
            <DialogTitle>提示词库</DialogTitle>
            <DialogDescription>选择已启用的用户提示词或片段，插入当前创作。</DialogDescription>
          </DialogHeader>
        </div>
        <div class="scroll-sth min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 sm:p-6">

        <div v-if="error" role="alert" class="flex flex-wrap items-center gap-2 rounded-xl bg-side px-3 py-2 text-meta text-brand">
          <span class="min-w-0 flex-1 break-words">{{ error }}</span>
          <Button type="button" variant="ghost" size="sm" :disabled="loading" @click="loadPrompts">重试</Button>
        </div>

        <div v-if="loading && !prompts.length" class="flex items-center justify-center gap-2 rounded-xl bg-side px-4 py-8 text-ui text-ink-3" role="status">
          <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
          正在读取提示词…
        </div>

        <div v-else-if="!prompts.length && !error" class="rounded-xl bg-side px-4 py-8 text-center text-ui text-ink-3">
          还没有已启用的用户提示词或片段。
        </div>

        <div v-else-if="prompts.length" class="space-y-3">
          <div v-if="loading" class="flex items-center gap-2 text-meta text-ink-3" role="status">
            <LoaderCircle class="size-3.5 animate-spin" aria-hidden="true" />
            正在刷新…
          </div>

          <div class="grid gap-4 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
            <div class="min-w-0 space-y-2">
              <label class="relative block">
                <Search class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
                <Input v-model="query" class="pl-8" placeholder="搜索名称或内容" aria-label="搜索提示词" />
              </label>

              <div class="max-h-56 space-y-1 overflow-y-auto pr-1 sm:max-h-96">
                <Button
                  v-for="item in filteredPrompts"
                  :key="item.promptId"
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="h-auto min-h-11 w-full justify-start whitespace-normal px-2.5 py-2 text-left sm:min-h-8"
                  :class="item.promptId === selectedId ? 'bg-sel-side text-ink' : 'text-ink-2'"
                  :aria-pressed="item.promptId === selectedId"
                  @click="selectedId = item.promptId"
                >
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-ui font-medium">{{ item.title }}</span>
                    <span class="mt-0.5 block truncate text-cap text-ink-3">
                      第 {{ item.activeVersion }} 版<template v-if="item.note"> · {{ item.note }}</template>
                    </span>
                  </span>
                </Button>
                <p v-if="!filteredPrompts.length" class="px-2 py-3 text-meta text-ink-3">没有匹配的提示词。</p>
              </div>
            </div>

            <section v-if="selectedPrompt" class="min-w-0 space-y-3" :aria-label="`${selectedPrompt.title} 预览`">
              <header class="space-y-1">
                <div class="flex items-start justify-between gap-3">
                  <h3 class="min-w-0 break-words text-head font-semibold text-ink">{{ selectedPrompt.title }}</h3>
                  <span class="shrink-0 rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3">第 {{ selectedPrompt.activeVersion }} 版</span>
                </div>
                <p v-if="selectedPrompt.note" class="break-words text-meta text-ink-3">{{ selectedPrompt.note }}</p>
                <p v-if="selectedPrompt.variables.length" class="break-words text-cap text-ink-3">
                  变量：{{ selectedPrompt.variables.join('、') }}
                </p>
              </header>

              <div v-if="selectedParts.length" class="space-y-2">
                <article v-for="part in selectedParts" :key="part.key" class="rounded-xl border border-line bg-side p-3">
                  <div class="flex items-center justify-between gap-2">
                    <h4 class="text-meta font-semibold text-ink-2">{{ part.label }}</h4>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      class="min-h-11 min-w-11 sm:min-h-7 sm:min-w-0"
                      @click="insertText(part.text)"
                    >
                      插入
                    </Button>
                  </div>
                  <p class="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-ui text-ink-2">{{ part.text }}</p>
                </article>
              </div>

              <Button v-if="selectedParts.length > 1" type="button" class="w-full" @click="insertText(selectedFullText)">
                插入完整提示词
              </Button>
              <p v-else-if="!selectedParts.length" class="text-meta text-ink-3">这个提示词没有可插入的内容。</p>
            </section>
          </div>
        </div>
        </div>
      </DialogContent>
    </Dialog>
  </div>
</template>
