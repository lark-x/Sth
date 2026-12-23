<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  BookOpenIcon as BookOpenText,
  ChevronRightIcon as ChevronRight,
  ClockIcon as Clock3,
  LinkIcon as Link2,
  CheckCircleIcon as CircleCheck,
  ClipboardDocumentCheckIcon as ListTodo,
  MagnifyingGlassIcon as Search,
  Cog6ToothIcon as Settings,
  Square3Stack3DIcon as Layers,
  AdjustmentsHorizontalIcon as Type,
} from '@heroicons/vue/24/outline'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../components/ui/dialog'
import ReadingOptions from '../workbench/ReadingOptions.vue'
import { reader, themes } from '../workbench/reading'
import TextModels from '../settings/TextModels.vue'
import { callOperation } from '../api/invoke'
import type { RecentItem } from '../api/types'
import { useMobilePanel, useRouter } from '../navigation/context'
import { formatRelativeTime } from '../lib/time'
import { useSheetDrag } from '../lib/sheet-drag'
import MobileMenuButton from './MobileMenuButton.vue'
import { STUDIO_SHELL } from './studio-state'

const emit = defineEmits<{ connect: [] }>()
const { navigate, openSearch } = useRouter()
const recent = ref<RecentItem[]>([])
const loading = ref(false)
const recentOpen = useMobilePanel('recent')
const recentSheetDrag = useSheetDrag({ onClose: () => { recentOpen.value = false } })
const recentItems = computed(() => recent.value.slice(0, 6))
const themeLabel = computed(() => themes[reader.theme as keyof typeof themes] ?? '')
const mobileRowClass = 'flex min-h-13 w-full items-center justify-start gap-3.5 whitespace-normal rounded-none px-4 py-2.5 text-left transition-colors active:bg-chip focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring'

onMounted(async () => {
  loading.value = true
  try {
    const result = await callOperation('manuscript.recent', { limit: 10 })
    recent.value = result.items
  } catch {
    recent.value = []
  } finally {
    loading.value = false
  }
})

function go(path: string) {
  navigate(path, { transition: 'push' })
}

function openRecent(item: RecentItem) {
  go(item.href)
}

function recentTime(item: RecentItem) {
  return formatRelativeTime(new Date(item.updatedAt).toISOString()) || '最近编辑'
}
</script>

<template>
  <section data-more-page class="flex min-h-0 flex-1 flex-col bg-grouped-bg text-ink md:bg-paper">
    <div v-if="STUDIO_SHELL.desktop" class="scroll-sth min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div class="mx-auto w-full max-w-3xl space-y-6 px-4 pb-10 pt-5 sm:px-8 sm:pt-8">
        <header>
          <p class="text-cap font-semibold tracking-[0.16em] text-ink-3">MORE</p>
          <h1 class="mt-1 page-title tracking-tight">更多</h1>
        </header>

        <section aria-labelledby="more-tools" class="space-y-2.5">
          <h2 id="more-tools" class="px-1 text-cap font-semibold tracking-wide text-ink-3">工具</h2>
          <div class="divide-y divide-line overflow-hidden rounded-2xl bg-side/65">
            <button type="button" class="flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left transition hover:bg-sel-paper/70 focus-visible:outline-2 focus-visible:outline-ring" @click="openSearch()">
              <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-chip text-ink-2"><Search class="size-4" aria-hidden="true" /></span>
              <span class="min-w-0 flex-1"><span class="block text-row font-semibold">全站搜索</span><span class="mt-0.5 block text-meta text-ink-3">查找记录、作品、人物和研究</span></span>
              <ChevronRight class="size-4 text-ink-3" aria-hidden="true" />
            </button>
            <button type="button" class="flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left transition hover:bg-sel-paper/70 focus-visible:outline-2 focus-visible:outline-ring" @click="go('/jobs')">
              <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-chip text-ink-2"><ListTodo class="size-4" aria-hidden="true" /></span>
              <span class="min-w-0 flex-1"><span class="block text-row font-semibold">任务</span><span class="mt-0.5 block text-meta text-ink-3">查看生成、批处理和外部研究进度</span></span>
              <ChevronRight class="size-4 text-ink-3" aria-hidden="true" />
            </button>
            <button type="button" class="flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left transition hover:bg-sel-paper/70 focus-visible:outline-2 focus-visible:outline-ring" @click="go('/settings')">
              <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-chip text-ink-2"><Settings class="size-4" aria-hidden="true" /></span>
              <span class="min-w-0 flex-1"><span class="block text-row font-semibold">设置与连接</span><span class="mt-0.5 block text-meta text-ink-3">AI 模型、访问入口和账户</span></span>
              <ChevronRight class="size-4 text-ink-3" aria-hidden="true" />
            </button>
          </div>
        </section>

        <section aria-labelledby="more-connect" class="space-y-2.5">
          <h2 id="more-connect" class="px-1 text-cap font-semibold tracking-wide text-ink-3">工作区</h2>
          <div class="divide-y divide-line overflow-hidden rounded-2xl bg-side/65">
            <button type="button" class="flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left transition hover:bg-sel-paper/70 focus-visible:outline-2 focus-visible:outline-ring" @click="emit('connect')">
              <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-brand-soft text-accent-brand"><Link2 class="size-4" aria-hidden="true" /></span>
              <span class="min-w-0 flex-1"><span class="block text-row font-semibold">配对 AI 助手</span><span class="mt-0.5 block text-meta text-ink-3">生成连接码，让助手访问同一个工作区</span></span>
              <ChevronRight class="size-4 text-ink-3" aria-hidden="true" />
            </button>
            <div class="flex min-h-14 items-center gap-3.5 px-4 py-3">
              <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-chip text-ink-2"><BookOpenText class="size-4" aria-hidden="true" /></span>
              <span class="min-w-0 flex-1"><span class="block text-row font-semibold">AI 模型</span><span class="mt-0.5 block text-meta text-ink-3">管理通用模型与生图模型</span></span>
              <TextModels compact>
                <template #trigger><Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full px-3 sm:min-h-8">管理</Button></template>
              </TextModels>
            </div>
            <div class="flex min-h-14 items-center gap-3.5 px-4 py-3">
              <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-chip text-ink-2"><Layers class="size-4" aria-hidden="true" /></span>
              <span class="min-w-0 flex-1"><span class="block text-row font-semibold">主题与排版</span><span class="mt-0.5 block text-meta text-ink-3">调整阅读主题和正文密度</span></span>
              <ReadingOptions />
            </div>
          </div>
        </section>

        <section aria-labelledby="more-recent" class="space-y-2.5">
          <h2 id="more-recent" class="px-1 text-cap font-semibold tracking-wide text-ink-3">最近编辑</h2>
          <div v-if="loading" role="status" class="rounded-2xl bg-side/65 px-4 py-5 text-meta text-ink-3">正在读取…</div>
          <div v-else-if="!recentItems.length" class="rounded-2xl bg-side/65 px-4 py-5 text-ui text-ink-2">还没有最近编辑的内容。</div>
          <div v-else class="divide-y divide-line overflow-hidden rounded-2xl bg-side/65">
            <button v-for="item in recentItems" :key="item.kind + ':' + item.id" type="button" class="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-sel-paper/70 focus-visible:outline-2 focus-visible:outline-ring" @click="go(item.href)">
              <Clock3 class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              <span class="min-w-0 flex-1"><span class="block truncate text-row font-medium">{{ item.title }}</span><span class="mt-0.5 block text-meta text-ink-3">{{ formatRelativeTime(new Date(item.updatedAt).toISOString()) || '最近编辑' }}</span></span>
              <ChevronRight class="size-4 text-ink-3" aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>
    </div>

    <template v-else>
      <header class="mobile-header">
        <MobileMenuButton />
        <h1 class="mobile-title">更多</h1>
      </header>

      <div class="scroll-sth min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
        <div class="mt-3 space-y-5">
          <section aria-labelledby="mobile-more-workspace" class="space-y-1.5">
            <h2 id="mobile-more-workspace" class="mobile-section px-1">工作空间</h2>
            <div class="ios-group ios-list ios-list-icon">
              <Dialog v-model:open="recentOpen">
                <DialogTrigger as-child>
                  <button type="button" :class="mobileRowClass">
                    <Clock3 class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
                    <span class="min-w-0 flex-1 truncate text-row font-normal text-ink">最近编辑</span>
                    <ChevronRight class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  </button>
                </DialogTrigger>
                <DialogContent
                  class="mobile-sheet top-auto bottom-0 left-0 max-h-[70dvh] max-w-none translate-x-0 translate-y-0 gap-3 overflow-y-auto rounded-t-3xl rounded-b-none border-x-0 border-b-0 bg-sheet-bg p-5 sm:max-w-none"
                  @touchstart.passive="recentSheetDrag.onTouchStart"
                  @touchmove="recentSheetDrag.onTouchMove"
                  @touchend="recentSheetDrag.onTouchEnd()"
                  @touchcancel="recentSheetDrag.onTouchCancel"
                >
                  <div data-sheet-handle class="space-y-3">
                    <div aria-hidden="true" class="mx-auto -mt-2 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
                    <DialogTitle class="text-body font-semibold">最近编辑</DialogTitle>
                  </div>
                  <DialogDescription class="sr-only">打开最近编辑的记录、候选稿或正文。</DialogDescription>
                  <p v-if="loading" role="status" class="py-3 text-meta text-ink-3">正在读取…</p>
                  <p v-else-if="!recentItems.length" class="py-3 text-ui text-ink-2">还没有最近编辑的内容。</p>
                  <div v-else class="ios-group ios-list ios-list-icon">
                    <button
                      v-for="item in recentItems"
                      :key="item.kind + ':' + item.id"
                      type="button"
                      class="flex min-h-13 w-full items-center gap-3.5 px-4 py-2.5 text-left transition-colors active:bg-chip focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                      @click="openRecent(item)"
                    >
                      <Clock3 class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
                      <span class="min-w-0 flex-1 truncate text-row text-ink">{{ item.title || '未命名' }}</span>
                      <span class="shrink-0 text-meta text-ink-3">{{ recentTime(item) }}</span>
                      <ChevronRight class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                    </button>
                  </div>
                </DialogContent>
              </Dialog>

              <button type="button" :class="mobileRowClass" @click="go('/jobs')">
                <CircleCheck class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
                <span class="min-w-0 flex-1 truncate text-row font-normal text-ink">任务</span>
                <ChevronRight class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              </button>
              <button type="button" :class="mobileRowClass" @click="openSearch()">
                <Search class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
                <span class="min-w-0 flex-1 truncate text-row font-normal text-ink">全局搜索</span>
                <ChevronRight class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              </button>
            </div>
          </section>

          <section aria-labelledby="mobile-more-preferences" class="space-y-1.5">
            <h2 id="mobile-more-preferences" class="mobile-section px-1">偏好设置</h2>
            <div class="ios-group ios-list ios-list-icon">
              <ReadingOptions>
                <template #trigger>
                  <Button type="button" variant="ghost" :class="mobileRowClass">
                    <Type class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
                    <span class="min-w-0 flex-1 truncate text-row font-normal text-ink">外观与排版</span>
                    <span v-if="themeLabel" class="shrink-0 text-meta text-ink-3">{{ themeLabel }}</span>
                    <ChevronRight class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  </Button>
                </template>
              </ReadingOptions>
              <button type="button" :class="mobileRowClass" @click="go('/settings')">
                <Settings class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
                <span class="min-w-0 flex-1 truncate text-row font-normal text-ink">设置</span>
                <ChevronRight class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>
      </div>
    </template>
  </section>
</template>

