<script setup lang="ts">
import { computed, inject, watch } from 'vue'
import { ArrowLeft, ChevronDown, Search } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { S } from '../writing/store'
import { LEGACY, loadBranches, loadCompositions, loadEvents, loadJudgments, loadMedia, loadNarratives } from './store'
import type { BranchSummary, CompositionSummary, EventSummary, JudgmentSummary, MediaSummary, NarrativeSummary } from './types'

const props = defineProps<{ kind: 'judgment' | 'event' | 'narrative' | 'branch' | 'media' | 'composition', q?: string, sceneId?: string, projectId?: string }>()
const navigate = inject<(path: string) => void>('navigate', (path: string) => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) })
const returnToLibrary = inject<() => void>('domainEscape', () => { S.focus = 'lib' })

const title = computed(() => props.kind === 'judgment' ? '判断' : props.kind === 'event' ? '事件' : props.kind === 'narrative' ? '讲述' : props.kind === 'branch' ? 'IF 分支' : props.kind === 'media' ? '媒体' : '构图')
const rawList = computed(() => props.kind === 'judgment' ? LEGACY.judgments : props.kind === 'event' ? LEGACY.events : props.kind === 'narrative' ? LEGACY.narratives : props.kind === 'branch' ? LEGACY.branches : props.kind === 'media' ? LEGACY.media : LEGACY.compositions)
// q 从地址贯穿：服务端旧页面列表没有查询参数，这里按标题/名字前端过滤；地址是唯一来源
const list = computed(() => {
  const q = props.q?.trim().toLowerCase()
  if (!q) return rawList.value
  return rawList.value.filter(x => String((x as { title?: string, name?: string }).title ?? (x as { name?: string }).name ?? '').toLowerCase().includes(q))
})
const idOf = (item: unknown) => String((item as Record<string, unknown>)[`${props.kind}Id`] ?? '')
const rowKey = (item: unknown) => `${props.kind}:${idOf(item)}`
// 没有选中行时回第一行：与 data-current/roving tabindex 配套的键盘起点
watch(list, value => { if (!value.some(x => rowKey(x) === LEGACY.selected)) LEGACY.selected = value[0] ? rowKey(value[0]) : null }, { immediate: true })
const state = computed(() => props.kind === 'judgment' ? LEGACY.judgmentsState : props.kind === 'event' ? LEGACY.eventsState : props.kind === 'narrative' ? LEGACY.narrativesState : props.kind === 'branch' ? LEGACY.branchesState : props.kind === 'media' ? LEGACY.mediaState : LEGACY.compositionsState)
const error = computed(() => props.kind === 'judgment' ? LEGACY.judgmentsError : props.kind === 'event' ? LEGACY.eventsError : props.kind === 'narrative' ? LEGACY.narrativesError : props.kind === 'branch' ? LEGACY.branchesError : props.kind === 'media' ? LEGACY.mediaError : LEGACY.compositionsError)

function load() {
  if (props.kind === 'judgment') return loadJudgments(true)
  if (props.kind === 'event') return loadEvents(true)
  if (props.kind === 'narrative') return loadNarratives(true, props.sceneId)
  if (props.kind === 'branch') return loadBranches(true)
  if (props.kind === 'media') return loadMedia(true)
  return loadCompositions(true, props.projectId)
}
function href(id: string) {
  const base = props.kind === 'judgment' ? '/judgments' : props.kind === 'event' ? '/events' : props.kind === 'narrative' ? '/narratives' : props.kind === 'branch' ? '/branches' : props.kind === 'media' ? '/media' : '/compositions'
  const params = scopeParams()
  return `${base}/${encodeURIComponent(id)}${params.size ? `?${params}` : ''}`
}
// 列表 → 详情 → 返回与搜索统一保留 scope（讲述的 sceneId、构图的 projectId）与搜索词 q
function scopeParams() {
  const params = new URLSearchParams()
  if (props.sceneId) params.set('sceneId', props.sceneId)
  if (props.projectId) params.set('projectId', props.projectId)
  if (props.q) params.set('q', props.q)
  return params
}
function pick(id: string) {
  LEGACY.selected = `${props.kind}:${id}`
  navigate(href(id))
}
function applySearch(e: Event) {
  const value = (e.target as HTMLInputElement).value
  const params = scopeParams()
  if (value) params.set('q', value); else params.delete('q')
  const base = props.kind === 'judgment' ? '/judgments' : props.kind === 'event' ? '/events' : props.kind === 'narrative' ? '/narratives' : props.kind === 'branch' ? '/branches' : props.kind === 'media' ? '/media' : '/compositions'
  navigate(`${base}${params.size ? `?${params}` : ''}`)
}

watch(() => [props.kind, props.sceneId, props.projectId], () => { void load().catch(() => { /* 错误状态由模板展示 */ }) }, { immediate: true })

// 讲述/构图依赖范围参数：缺参时不请求，明确提示而不是伪装无数据
const missingScope = computed(() => (props.kind === 'narrative' && !props.sceneId) || (props.kind === 'composition' && !props.projectId))
</script>

<template>
  <section data-col="editor" class="flex h-full flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-end px-5 pb-1">
      <Button variant="ghost" size="icon-sm" aria-label="返回资料库" class="-ml-2 mr-1 flex-none text-ink-2 md:hidden" @click="returnToLibrary()"><ArrowLeft class="size-4" /></Button>
      <h2 class="page-title truncate">{{ title }}</h2>
      <span data-count class="ml-2 flex-none text-ui text-ink-3">{{ list.length }}</span>
    </header>

    <ScrollArea class="min-h-0 flex-1">
      <p v-if="state === 'loading' && !list.length" role="status" class="px-5 py-4 text-ui text-ink-3">正在读取…</p>
      <div v-else-if="state === 'error'" class="px-5 py-4 text-ui text-ink-2">
        <p>{{ title }}没有读出来。</p>
        <p class="mt-1 text-meta text-ink-3">{{ error }}</p>
        <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" @click="load()">重试</Button>
      </div>
      <p v-else-if="missingScope" class="px-5 py-4 text-ui text-ink-3">
        {{ kind === 'narrative' ? '讲述按幕列出，这个地址没带幕（sceneId）。从某一幕的讲述入口进来才会看到。' : '构图按作品列出，这个地址没带作品（projectId）。从某一作品的构图入口进来才会看到。' }}
      </p>
      <p v-else-if="!list.length" class="px-5 py-4 text-ui text-ink-3">{{ props.q ? `没有标题带「${props.q}」的${title}。` : `还没有${title}。` }}</p>
      <div v-else role="listbox" :aria-label="title" class="pb-8">
        <a
          v-for="item in list" :key="idOf(item)"
          :href="href(idOf(item))"
          role="option" data-nav
          :aria-selected="LEGACY.selected === rowKey(item)"
          :data-current="LEGACY.selected === rowKey(item)"
          :tabindex="LEGACY.selected === rowKey(item) ? 0 : -1"
          :class="cn('relative mx-2 block min-h-11 cursor-default rounded-md px-3.5 py-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/45 sm:min-h-0 coarse:min-h-11',
            LEGACY.selected === rowKey(item) ? (S.focus === 'editor' ? 'bg-sel-paper-strong' : 'bg-sel-paper') : 'hover:bg-sel-paper/60')"
          @click.prevent="pick(idOf(item))"
        >
          <h3 class="truncate text-row font-semibold">{{ (item as any).title ?? (item as any).name }}</h3>
          <p class="mt-0.5 text-excerpt text-ink-2">修订 {{ (item as any).revision ?? (item as any).selectionRevision }}</p>
        </a>
      </div>
    </ScrollArea>
  </section>
</template>
