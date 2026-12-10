<script setup lang="ts">
import CatalogNav from '../library/CatalogNav.vue'
import { computed, inject, ref, watch } from 'vue'
import { ArrowLeft, ChevronDown, Plus, Search } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { LIBRARY } from '../library/library'
import { S } from '../writing/store'
import { KIND_LABEL, SOURCES, loadExcerpt, loadSources } from './store'
import type { SourceKind } from './types'

const props = defineProps<{ projectId?: string, kind?: SourceKind, q?: string }>()
const navigate = inject<(path: string) => void>('navigate', (path: string) => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) })
const returnToLibrary = inject<() => void>('domainEscape', () => { S.focus = 'lib' })

const state = computed(() => SOURCES.state)
const list = computed(() => SOURCES.list)
const title = computed(() => props.projectId ? `资料 · ${LIBRARY.projects.find(p => p.projectId === props.projectId)?.title ?? '作品'}` : '资料')
const filtersOpen = ref(false)

watch(() => [props.projectId, props.kind, props.q], () => {
  void loadSources({ kind: props.kind, projectId: props.projectId, q: props.q }, true).catch(() => { /* 错误状态由模板展示 */ })
}, { immediate: true })

watch(list, items => {
  if (!items.some(s => s.sourceId === SOURCES.selectedId)) SOURCES.selectedId = items[0]?.sourceId ?? null
  // 只读当前可见条目的摘要；这里简化为前 20 条，避免 N+1 全量
  items.slice(0, 20).forEach(s => { if (!SOURCES.excerpt[s.sourceId]) void loadExcerpt(s.sourceId) })
}, { immediate: true })

function href(s: { sourceId: string }) {
  const params = new URLSearchParams()
  if (props.projectId) params.set('projectId', props.projectId)
  if (props.kind) params.set('kind', props.kind)
  if (props.q) params.set('q', props.q)
  return `/sources/${s.sourceId}${params.size ? `?${params}` : ''}`
}
function createHref() {
  const params = new URLSearchParams()
  if (props.projectId) params.set('projectId', props.projectId)
  return `/sources/new${params.size ? `?${params}` : ''}`
}
function pick(s: { sourceId: string }) {
  SOURCES.selectedId = s.sourceId
  navigate(href(s))
}
function applySearch(e: Event) {
  const value = (e.target as HTMLInputElement).value
  const params = new URLSearchParams()
  if (props.projectId) params.set('projectId', props.projectId)
  if (props.kind) params.set('kind', props.kind)
  if (value) params.set('q', value)
  navigate(`/sources${params.size ? `?${params}` : ''}`)
}
function setKind(e: Event) {
  const value = (e.target as HTMLSelectElement).value as SourceKind | ''
  const params = new URLSearchParams()
  if (props.projectId) params.set('projectId', props.projectId)
  if (value) params.set('kind', value)
  if (props.q) params.set('q', props.q)
  navigate(`/sources${params.size ? `?${params}` : ''}`)
}
</script>

<template>
  <section data-col="editor" class="flex h-full flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-end px-5 pb-1">
      <Button variant="ghost" size="icon-sm" aria-label="返回资料库" class="-ml-2 mr-1 flex-none text-ink-2 md:hidden" @click="returnToLibrary()"><ArrowLeft class="size-4" /></Button>
      <h2 class="truncate text-head font-bold">{{ title }}</h2>
      <span data-count class="ml-2 flex-none text-ui text-ink-3">{{ list.length }}</span>
      <span class="ml-auto flex-none">
        <Button variant="ghost" size="sm" class="h-11 text-ui text-ink-2 sm:h-8" as="a" :href="createHref()"><Plus class="size-4" />新建资料</Button>
      </span>
    </header>
    <CatalogNav current="/sources" :project-id="projectId" />

    <div class="flex-none border-b border-line/70 px-5 py-2">
      <Button variant="ghost" size="sm" class="h-11 w-full justify-between text-ui text-ink-2 sm:h-8" :aria-expanded="filtersOpen" @click="filtersOpen = !filtersOpen">
        筛选与搜索
        <ChevronDown class="size-4 transition-transform" :class="filtersOpen && 'rotate-180'" />
      </Button>
      <div v-if="filtersOpen" class="space-y-2 pb-2">
        <select :value="props.kind ?? ''" class="h-11 w-full rounded-md border border-input bg-paper px-3 text-base sm:h-9 sm:text-ui coarse:h-11" aria-label="类型" @change="setKind">
          <option value="">全部类型</option>
          <option v-for="(label, k) in KIND_LABEL" :key="k" :value="k">{{ label }}</option>
        </select>
        <div class="relative">
          <Search class="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <Input :value="props.q" placeholder="搜索标题、正文或来源" class="h-11 pl-9 text-base sm:h-9 sm:text-ui coarse:h-11" @change="applySearch" />
        </div>
      </div>
    </div>

    <ScrollArea class="min-h-0 flex-1">
      <p v-if="state === 'loading' && !list.length" role="status" class="px-5 py-4 text-ui text-ink-3">正在读取…</p>
      <div v-else-if="state === 'error'" class="px-5 py-4 text-ui text-ink-2">
        <p>资料列表没有读出来。</p>
        <p class="mt-1 text-meta text-ink-3">{{ SOURCES.error }}</p>
        <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" @click="loadSources({ kind: props.kind, projectId: props.projectId, q: props.q }, true)">重试</Button>
      </div>
      <p v-else-if="!list.length" class="px-5 py-4 text-ui text-ink-3">还没有资料。</p>
      <div v-else role="listbox" :aria-label="title" class="pb-8">
        <a
          v-for="s in list" :key="s.sourceId"
          :href="href(s)"
          role="option" data-nav
          :aria-selected="SOURCES.selectedId === s.sourceId"
          :data-current="SOURCES.selectedId === s.sourceId"
          :tabindex="SOURCES.selectedId === s.sourceId ? 0 : -1"
          :class="cn('relative mx-2 block min-h-11 cursor-default rounded-md px-3.5 py-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/45 sm:min-h-0 coarse:min-h-11',
            SOURCES.selectedId === s.sourceId ? (S.focus === 'editor' ? 'bg-sel-paper-strong' : 'bg-sel-paper') : 'hover:bg-sel-paper/60')"
          @click.prevent="pick(s)"
        >
          <h3 class="truncate text-row font-semibold">{{ s.title }}</h3>
          <p v-if="SOURCES.excerpt[s.sourceId]" class="mt-0.5 line-clamp-2 text-excerpt text-ink-2">{{ SOURCES.excerpt[s.sourceId] }}</p>
          <div class="mt-1.5 flex gap-1.5">
            <span class="rounded-sm bg-chip px-1.5 text-cap text-ink-2">{{ s.projectIds.length ? KIND_LABEL[s.kind] : '个人' }}</span>
          </div>
        </a>
      </div>
    </ScrollArea>
  </section>
</template>
