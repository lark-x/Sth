<script setup lang="ts">
import { computed, inject, watch } from 'vue'
import { ArrowLeft } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { LEGACY, loadLegacyDetail } from './store'
import type { BranchDetail, CompositionDetail, EventDetail, JudgmentDetail, MediaDetail, NarrativeDetail } from './types'

const props = defineProps<{ kind: 'judgment' | 'event' | 'narrative' | 'branch' | 'media' | 'composition', id: string, revision?: number, sceneId?: string, projectId?: string, q?: string }>()
const navigate = inject<(path: string) => void>('navigate', (path: string) => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) })

const historical = computed(() => props.revision !== undefined && props.kind !== 'media' && props.kind !== 'composition')
const detail = computed(() => LEGACY.detail as JudgmentDetail | EventDetail | NarrativeDetail | BranchDetail | MediaDetail | CompositionDetail | null)
const state = computed(() => LEGACY.detailState)
const title = computed(() => {
  const d = detail.value
  if (!d) return '详情'
  if ('title' in d && d.title) return d.title
  if ('name' in d && d.name) return d.name
  if ('compositionId' in d) return d.compositionId
  if ('mediaId' in d) return d.mediaId
  return '详情'
})

function collectionHref() {
  const base = props.kind === 'judgment' ? '/judgments' : props.kind === 'event' ? '/events' : props.kind === 'narrative' ? '/narratives' : props.kind === 'branch' ? '/branches' : props.kind === 'media' ? '/media' : '/compositions'
  // 返回列表时保留 scope（sceneId/projectId）与搜索词 q，回到同一份可见集合
  const params = new URLSearchParams()
  if (props.sceneId) params.set('sceneId', props.sceneId)
  if (props.projectId) params.set('projectId', props.projectId)
  if (props.q) params.set('q', props.q)
  return `${base}${params.size ? `?${params}` : ''}`
}
function back() {
  navigate(collectionHref())
}

watch(() => [props.kind, props.id, props.revision], () => {
  void loadLegacyDetail(props.kind, props.id, props.revision).catch(() => { /* 错误状态由模板展示 */ })
}, { immediate: true })
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-center gap-2 px-5">
      <Button variant="ghost" size="icon-sm" aria-label="返回列表" class="-ml-2 flex-none text-ink-2" data-nav data-current="true" @click="back()"><ArrowLeft class="size-4" /></Button>
      <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">{{ title }}</h1>
      <span v-if="historical" class="flex-none rounded-sm bg-chip px-2 py-1 text-meta text-ink-2">历史修订 {{ props.revision }} · 只读</span>
    </header>

    <ScrollArea class="min-h-0 flex-1">
      <div class="px-5 pb-10 pt-4 sm:px-14">
        <p v-if="state === 'loading'" role="status" class="text-ui text-ink-3">正在读取…</p>
        <div v-else-if="state === 'error'" class="text-ui text-ink-2">
          <p>页面没有读出来。</p>
          <p class="mt-1 text-meta text-ink-3">{{ LEGACY.detailError }}</p>
          <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" @click="loadLegacyDetail(props.kind, props.id, props.revision)">重试</Button>
        </div>

        <template v-else-if="detail">
          <div class="mx-auto max-w-[36em] space-y-5">
            <pre class="whitespace-pre-wrap rounded-md border border-line p-3 text-ui text-ink-2">{{ JSON.stringify(detail, null, 2) }}</pre>
          </div>
        </template>
      </div>
    </ScrollArea>
  </section>
</template>
