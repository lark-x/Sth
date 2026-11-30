<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { ArrowLeft, ChevronDown, Search } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { S } from '../writing/store'
import { GENERATION, loadGenerations } from './store'
import type { GenerationListItem } from './types'

const props = defineProps<{ q?: string }>()
const navigate = inject<(path: string) => void>('navigate', (path: string) => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) })
const returnToLibrary = inject<() => void>('domainEscape', () => { S.focus = 'lib' })

const state = computed(() => GENERATION.generationsState)
const list = computed(() => GENERATION.generations)
const filtersOpen = ref(false)

void loadGenerations(true).catch(() => { /* 错误状态由模板展示 */ })

function pick(item: GenerationListItem) {
  navigate(item.href)
}
function applySearch(e: Event) {
  const value = (e.target as HTMLInputElement).value
  const params = new URLSearchParams()
  if (value) params.set('q', value)
  navigate(`/generations${params.size ? `?${params}` : ''}`)
}
</script>

<template>
  <section data-col="editor" class="flex h-full flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-end px-5 pb-1">
      <Button variant="ghost" size="icon-sm" aria-label="返回资料库" class="-ml-2 mr-1 flex-none text-ink-2 md:hidden" @click="returnToLibrary()"><ArrowLeft class="size-4" /></Button>
      <h2 class="page-title truncate">生成记录</h2>
      <span data-count class="ml-2 flex-none text-ui text-ink-3">{{ list.length }}</span>
      <span class="ml-auto flex-none">
        <Button variant="ghost" size="sm" class="h-11 text-ui text-ink-2 sm:h-8" :aria-expanded="filtersOpen" @click="filtersOpen = !filtersOpen">
          筛选与搜索
          <ChevronDown class="size-4 transition-transform" :class="filtersOpen && 'rotate-180'" />
        </Button>
      </span>
    </header>

    <div v-if="filtersOpen" class="flex-none border-b border-line/70 px-5 py-2">
      <div class="relative">
        <Search class="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
        <Input :value="props.q" placeholder="搜索标题" class="h-11 pl-9 text-ui sm:h-9 coarse:h-11" @change="applySearch" />
      </div>
    </div>

    <ScrollArea class="min-h-0 flex-1">
      <p v-if="state === 'loading' && !list.length" role="status" class="px-5 py-4 text-ui text-ink-3">正在读取…</p>
      <div v-else-if="state === 'error'" class="px-5 py-4 text-ui text-ink-2">
        <p>生成记录没有读出来。</p>
        <p class="mt-1 text-meta text-ink-3">{{ GENERATION.generationsError }}</p>
        <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" @click="loadGenerations(true)">重试</Button>
      </div>
      <p v-else-if="!list.length" class="px-5 py-4 text-ui text-ink-3">还没有生成记录。</p>
      <div v-else role="listbox" aria-label="生成记录" class="pb-8">
        <a
          v-for="item in list" :key="item.generationId"
          :href="item.href"
          role="option" data-nav
          class="relative mx-2 block min-h-11 cursor-default rounded-md px-3.5 py-2.5 outline-none transition-colors hover:bg-sel-paper/60 focus-visible:ring-2 focus-visible:ring-ring/45 sm:min-h-0 coarse:min-h-11"
          @click.prevent="pick(item)"
        >
          <h3 class="truncate text-row font-semibold">{{ item.title }}</h3>
          <p class="mt-0.5 line-clamp-2 text-excerpt text-ink-2">{{ item.createdAt }}</p>
          <div class="mt-1.5 flex gap-1.5">
            <span class="rounded-sm bg-chip px-1.5 text-cap text-ink-2">{{ item.mode === 'current-chat' ? '当前对话' : '委托' }}</span>
            <span class="rounded-sm bg-chip px-1.5 text-cap text-ink-2">{{ item.status }}</span>
          </div>
        </a>
      </div>
    </ScrollArea>
  </section>
</template>
