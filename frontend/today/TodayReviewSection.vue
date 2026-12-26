<script setup lang="ts">
import { CheckIcon as IconCheck } from '@/components/icons'
import type { ProvenanceState, ResourceKind } from '../api/provenance-types'
import { AtelierSegmented } from '../components/atelier'
import ProvenanceBadge from '../components/ProvenanceBadge.vue'
import { Button } from '../components/ui/button'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { formatRelativeTime } from '../lib/time'
import { workbenchHref, type WorkbenchStep } from '../router'

type LoadState = 'loading' | 'ready' | 'error'
type ReviewFilter = 'all' | 'unseen_ai' | 'discuss'

const kindLabels: Record<ResourceKind, string> = {
  project: '作品',
  character: '人物',
  entity: '地点与设定',
  chapter: '章节',
  scene: '场景',
  draft: '正文',
  decision: '拍板',
  question: '待决问题',
  fact: '世界事实',
  asset: '素材',
  source: '参考资料',
  diary: '记录',
}
const directPaths: Partial<Record<ResourceKind, string>> = {
  diary: 'diaries',
  source: 'sources',
  scene: 'scenes',
  draft: 'drafts',
}
const projectSteps: Partial<Record<ResourceKind, WorkbenchStep>> = {
  project: 'world',
  character: 'cast',
  entity: 'cast',
  chapter: 'story',
  decision: 'canon',
  question: 'canon',
  fact: 'canon',
  asset: 'gallery',
}

defineProps<{
  expanded: boolean
  state: LoadState
  items: readonly ProvenanceState[]
  visibleItems: readonly ProvenanceState[]
  filter: ReviewFilter
  error: string
  actionError: string
  reviewingKeys: ReadonlySet<string>
}>()

const emit = defineEmits<{
  'update:filter': [value: ReviewFilter]
  retry: []
  navigate: [path: string]
  markReviewed: [item: ProvenanceState]
}>()

const reviewKey = (item: ProvenanceState) => `${item.resourceKind}:${item.resourceId}`
const editorLabel = (item: ProvenanceState) => (item.lastEditedByKind === 'human' ? '我' : item.lastEditedByLabel)

function reviewHref(item: ProvenanceState) {
  if (item.resourceKind === 'draft' && item.projectId) return workbenchHref(item.projectId, 'story', item)
  if ((item.resourceKind === 'character' || item.resourceKind === 'entity') && item.projectId) {
    return workbenchHref(item.projectId, 'cast', item)
  }
  const projectId = item.resourceKind === 'project' ? item.resourceId : item.projectId
  if (projectId && projectSteps[item.resourceKind]) {
    const step = projectSteps[item.resourceKind]!
    const target = item.resourceKind === 'scene'
      ? { resourceKind: item.resourceKind, resourceId: item.resourceId, sceneId: item.resourceId }
      : ['chapter', 'character', 'entity'].includes(item.resourceKind)
        ? { resourceKind: item.resourceKind, resourceId: item.resourceId }
        : undefined
    return workbenchHref(projectId, step, target)
  }
  const path = directPaths[item.resourceKind]
  if (path) return `/${path}/${encodeURIComponent(item.resourceId)}`
  if (item.resourceKind === 'character') return `/characters/${encodeURIComponent(item.resourceId)}`
  if (item.resourceKind === 'entity') return `/entities/${encodeURIComponent(item.resourceId)}`
  return '/'
}
</script>

<template>
  <section
    :class="[!expanded && 'max-md:hidden', !items.length && state === 'ready' && 'max-md:hidden']"
    data-today-section="review"
    aria-labelledby="today-review"
    class="shrink-0 space-y-2"
    :aria-busy="state === 'loading'"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2
        id="today-review"
        class="text-head font-semibold text-ink md:tracking-tight"
      >待我过目<span v-if="items.length" class="ml-2 text-meta font-normal tabular-nums text-ink-3">{{ items.length }}</span></h2>
      <AtelierSegmented
        v-if="items.length > 1 || filter !== 'all'"
        :model-value="filter"
        aria-label="筛选待过目内容"
        :full-width="!STUDIO_SHELL.desktop"
        :options="[
          { value: 'all', label: '全部' },
          { value: 'unseen_ai', label: 'AI 新写' },
          { value: 'discuss', label: '待讨论' },
        ] as const"
        @update:model-value="emit('update:filter', $event)"
      />
    </div>
    <p v-if="actionError" role="alert" class="px-1 text-ui text-brand">{{ actionError }}</p>
    <div v-if="state === 'loading'" role="status" class="space-y-2.5 rounded-[var(--card-radius)] border border-line bg-grouped-card p-4">
      <span class="sr-only">正在读取…</span>
      <div class="atelier-skeleton h-10 w-full animate-pulse" aria-hidden="true" />
      <div class="atelier-skeleton h-10 w-4/5 animate-pulse" aria-hidden="true" />
    </div>
    <div v-else-if="state === 'error'" role="alert" class="flex flex-wrap items-center gap-2 rounded-[var(--card-radius)] border border-line bg-grouped-card px-4 py-3">
      <p class="text-ui text-brand">{{ error }}</p>
      <Button type="button" variant="ghost" size="sm" class="min-h-11" @click="emit('retry')">重新读取</Button>
    </div>
    <template v-else-if="!visibleItems.length">
      <p class="text-ui leading-relaxed text-ink-2">
        {{ items.length ? '当前筛选下没有内容。' : '没有新的改动，助手写入的内容会出现在这里。' }}
      </p>
    </template>
    <ul v-else role="list" class="ios-group" :class="STUDIO_SHELL.desktop ? 'divide-y divide-line' : 'ios-list'">
      <li v-for="item in visibleItems" :key="reviewKey(item)" class="group flex items-center gap-2 pr-3 pl-4 py-[var(--row-py)] transition-colors active:bg-sel-paper md:px-4 md:hover:bg-sel-side/60">
        <a :href="reviewHref(item)" class="flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-1" @click.prevent="emit('navigate', reviewHref(item))">
          <span class="mobile-list-title text-ink md:text-row md:font-semibold md:[overflow-wrap:anywhere]">{{ item.title }}</span>
          <span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-ink-3">
            <span class="text-cap text-ink-2">{{ kindLabels[item.resourceKind] }}</span>
            <ProvenanceBadge :state="item" compact class="min-w-0 [overflow-wrap:anywhere]" />
            <span v-if="item.reviewStatus === 'discuss' && item.lastEditedByLabel" class="min-w-0 truncate">{{ editorLabel(item) }}</span>
            <span>{{ formatRelativeTime(item.lastEditedAt) }}</span>
          </span>
        </a>
        <Button
          type="button"
          variant="outline"
          size="sm"
          class="min-h-11 shrink-0 px-2.5 text-ui text-ink-2 md:min-h-8"
          title="标记已阅"
          :aria-label="`标记已阅：${item.title}`"
          :disabled="reviewingKeys.has(reviewKey(item))"
          @click="emit('markReviewed', item)"
        >
          <IconCheck class="size-4" /><span>已阅</span>
        </Button>
      </li>
    </ul>
  </section>
</template>
