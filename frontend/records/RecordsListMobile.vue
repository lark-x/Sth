<script setup lang="ts">
import AtelierListRow from '../components/atelier/AtelierListRow.vue'
import { computed, ref } from 'vue'
import { haptic } from '../lib/haptics'
import {
  BookOpenIcon as BookOpenText,
  CheckIcon as Check,
  ChevronDownIcon as ChevronDown,
  DocumentDuplicateIcon as Copy,
  Squares2X2Icon as FolderTree,
  Square3Stack3DIcon as Layers,
  AddToSelectionIcon,
  MultiSelectIcon,
  FilterIcon as ListFilter,
  EllipsisHorizontalIcon as MoreHorizontal,
  PlusIcon as Plus,
  MagnifyingGlassIcon as Search,
  NotebookIcon,
  PencilSquareIcon as SquarePen,
} from '@/components/icons'
import { AtelierActionSheet, AtelierSegmented, AtelierSheet, type ActionSheetItem } from '../components/atelier'
import { Dialog, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Diary } from '../api/types'
import { LIBRARY } from '../library/library'
import { noteListPreview } from '../lib/text-preview'
import MobileSettingsButton from '../layouts/MobileSettingsButton.vue'
import type { useRecordBatch } from './batch'
import { RECORDS } from './store'

const props = defineProps<{
  activeId?: string
  showEditorOnMobile: boolean
  projectNameById: ReadonlyMap<string, string>
  scopeLabel: string
  filtersOpen: boolean
  filterSummary: string
  filteredItems: readonly Diary[]
  mobileGroups: ReadonlyArray<{ label: string; items: readonly Diary[] }>
  emptyListText: string
  controller: ReturnType<typeof useRecordBatch>
  clusterCopied: boolean
  clusterCopy: string
}>()

const emit = defineEmits<{
  'update:filtersOpen': [value: boolean]
  navigate: [path: string]
  openSearch: []
  openItem: [noteId: string]
  setFilter: [value: 'all' | 'unused' | 'used']
  setScope: [value: string]
  clearFilters: []
  selectCluster: [clusterId: string]
  openClusterCreate: [initialNoteId?: string]
  openClusterEdit: []
  clearClusterFilter: []
  copyCluster: []
  toggleTagFilter: [tag: string]
  reloadMeta: []
  reloadList: []
}>()

const moreOpen = ref(false)
const firstRecord = computed(() =>
  RECORDS.listState === 'ready' && !RECORDS.items.length && RECORDS.filter === 'all'
    && !RECORDS.query && !props.filterSummary && !RECORDS.clusters.length,
)

const moreItems = computed<ActionSheetItem[]>(() => [
  { id: 'cluster', label: '新建故事团', icon: Layers, group: 0 },
  { id: 'research', label: '故事与典故', icon: BookOpenText, group: 0 },
  { id: 'search', label: '全站搜索', icon: Search, group: 0 },
  ...(props.filteredItems.length ? [{ id: 'batch', label: '多选', icon: MultiSelectIcon, group: 1 }] : []),
])

const scopeItems = computed<ActionSheetItem[]>(() => [
  { id: 'all', label: '全部范围', active: RECORDS.scope === 'all' },
  { id: 'unassigned', label: '通用脑洞池', active: RECORDS.scope === 'unassigned' },
  ...LIBRARY.projects.map(project => ({
    id: project.projectId,
    label: project.title,
    active: RECORDS.scope === project.projectId,
  })),
])

function onMoreSelect(id: string) {
  if (id === 'batch') props.controller.start()
  else if (id === 'cluster') emit('openClusterCreate')
  else if (id === 'research') emit('navigate', '/research/find')
  else if (id === 'search') emit('openSearch')
}

function selectForBatch(item: Diary) {
  if (!props.controller.batch.selecting) props.controller.start()
  props.controller.toggle(item)
  haptic('light')
}

function recordClock(item: Diary) {
  if (!item.updatedAt) return ''
  const date = new Date(item.updatedAt)
  if (!Number.isFinite(date.getTime())) return ''
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

const previewGroups = computed(() => props.mobileGroups.map(group => ({
  label: group.label,
  rows: group.items.map(item => ({
    item,
    preview: noteListPreview(item),
    clock: recordClock(item),
    project: item.projectId ? props.projectNameById.get(item.projectId) ?? '' : '',
  })),
})))
</script>

<template>
  <aside
    aria-label="记录列表"
    :aria-busy="RECORDS.listState === 'loading'"
    class="flex min-h-0 flex-1 flex-col bg-canvas"
  >
    <header class="mobile-header flex-none" data-mobile-toolbar>
      <template v-if="!controller.batch.selecting && !controller.batch.pending">
        <div class="flex min-w-0 items-baseline gap-2.5 max-[359px]:gap-1.5">
          <h1 class="mobile-root-title shrink-0">记录</h1>
          <p v-if="!firstRecord" class="text-meta whitespace-nowrap tabular-nums text-ink-3 max-[359px]:text-cap">
            {{ filteredItems.length }}<span :class="filteredItems.length >= 100 && 'max-[359px]:sr-only'"> 条</span>
          </p>
        </div>
        <div class="mobile-pill">
          <Button type="button" variant="ghost" size="icon" aria-label="新建记录" @click="emit('navigate', '/diaries/new')">
            <SquarePen class="size-5 text-accent-brand" aria-hidden="true" />
          </Button>
          <Button
            v-if="filteredItems.length"
            type="button"
            variant="ghost"
            size="sm"
            class="min-h-11 rounded-full px-2.5 text-row text-ink-2"
            aria-label="选择记录进行批量整理"
            @click="controller.start"
          >
            选择
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="记录列表更多操作"
            data-global-search-trigger
            aria-haspopup="dialog"
            :aria-expanded="moreOpen"
            @click="moreOpen = true"
          >
            <MoreHorizontal class="size-5" aria-hidden="true" />
          </Button>
          <MobileSettingsButton />
        </div>
      </template>
      <template v-else>
        <Button
          v-if="controller.batch.selecting"
          type="button"
          variant="ghost"
          size="sm"
          class="min-h-11 rounded-full px-3 text-row text-ink-2"
          @click="controller.start"
        >
          取消
        </Button>
        <span v-else class="w-11 shrink-0" aria-hidden="true" />
        <h1 class="mobile-title">{{ controller.batch.selecting ? '选择记录' : '记录' }}</h1>
        <Button
          v-if="controller.batch.pending"
          type="button"
          variant="outline"
          size="sm"
          class="min-h-11 rounded-full px-3"
          @click="controller.show"
        >
          核对上次操作
        </Button>
        <Button
          v-else
          type="button"
          size="sm"
          class="min-h-11 rounded-full px-4 text-row"
          :disabled="!controller.batch.notes.length"
          @click="controller.show"
        >
          处理 {{ controller.batch.notes.length }} 条
        </Button>
      </template>
    </header>

    <p v-if="!controller.batch.open && controller.batch.message" role="status" class="flex-none px-4 pb-2 text-meta text-ink-2">{{ controller.batch.message }}</p>
    <p v-if="controller.batch.notes.length === 50" class="flex-none px-4 pb-2 text-meta text-ink-2">每批最多 50 条。</p>

    <div v-if="!firstRecord" class="mx-4 mt-1 mb-1.5 sm:mx-8 flex flex-none items-center rounded-xl border border-line bg-paper focus-within:ring-2 focus-within:ring-ring/40">
      <label class="relative min-w-0 flex-1">
        <Search aria-hidden="true" class="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-ink-3" />
        <Input
          v-model="RECORDS.query"
          type="search"
          aria-label="筛选记录"
          placeholder="搜索记录"
          class="h-11 min-h-11 rounded-xl border-0 bg-transparent pr-2 pl-10 text-field shadow-none focus-visible:ring-0"
        />
      </label>
      <span class="h-5 w-px bg-line-strong" aria-hidden="true" />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        class="min-h-11 shrink-0 gap-1.5 rounded-xl text-ui has-[>svg]:px-3"
        aria-label="筛选条件"
        :aria-expanded="filtersOpen"
        :class="(filtersOpen || filterSummary) ? 'bg-accent-brand-soft text-accent-brand' : 'text-ink-2'"
        @click="emit('update:filtersOpen', !filtersOpen)"
      >
        <ListFilter class="size-4.5" aria-hidden="true" />
        <span>筛选</span>
      </Button>
    </div>

    <div v-if="!controller.batch.selecting && !firstRecord" class="flex flex-none px-4 sm:px-8">
      <AtelierSegmented
        :model-value="RECORDS.filter"
        aria-label="筛选记录状态"
        size="xs"
        full-width
        :options="[
          { value: 'all', label: '全部' },
          { value: 'unused', label: '未编入' },
          { value: 'used', label: '已入篇' },
        ] as const"
        @update:model-value="emit('setFilter', $event)"
      />
    </div>

    <Button
      v-if="!filtersOpen && filterSummary"
      type="button"
      variant="ghost"
      class="mx-4 mt-1.5 min-h-11 sm:mx-8 flex-none justify-start rounded-xl bg-paper px-3.5 text-ui font-normal text-ink-2"
      @click="emit('update:filtersOpen', true)"
    >
      <span class="truncate">{{ filterSummary }}</span>
      <ChevronDown class="ml-auto size-4 shrink-0" aria-hidden="true" />
    </Button>

    <div class="scroll-sth min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-8">
      <div v-if="RECORDS.listState === 'loading' && !RECORDS.items.length" role="status" class="space-y-3 py-4">
        <p class="text-meta text-ink-3">正在读取记录…</p>
        <div class="atelier-skeleton h-16 w-full animate-pulse" aria-hidden="true" />
        <div class="atelier-skeleton h-16 w-full animate-pulse" aria-hidden="true" />
        <div class="atelier-skeleton h-14 w-5/6 animate-pulse" aria-hidden="true" />
      </div>
      <div v-else-if="RECORDS.listState === 'error'" role="alert" class="space-y-2 py-4 text-row">
        <p class="text-brand">{{ RECORDS.listError }}</p>
        <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full" @click="emit('reloadList')">重试</Button>
      </div>
      <div v-else-if="firstRecord" class="workspace-empty">
        <NotebookIcon aria-hidden="true" />
        <h2 class="text-head font-semibold">还没有记录</h2>
        <p class="text-ui text-ink-2">先写一句话，稍后再补标题和归属作品。</p>
        <Button type="button" variant="default" @click="emit('navigate', '/diaries/new')">
          <SquarePen aria-hidden="true" />写第一条记录
        </Button>
      </div>
      <div v-else-if="!filteredItems.length" class="workspace-empty">
        <p class="text-row text-ink-2">{{ emptyListText }}</p>
        <Button v-if="RECORDS.query" type="button" variant="outline" @click="RECORDS.query = ''">清除搜索</Button>
        <Button v-else-if="filterSummary || RECORDS.filter !== 'all'" type="button" variant="outline" @click="emit('clearFilters')">查看全部记录</Button>
      </div>
      <template v-else>
        <section v-for="group in previewGroups" :key="group.label" :aria-label="group.label" class="pt-2 first:pt-0">
          <div class="mobile-group-heading sticky top-0 z-10 -mx-4 bg-canvas px-4">
            <h2 class="tabular-nums">{{ group.label }}</h2>
            <span class="text-meta tabular-nums text-ink-3">{{ group.rows.length }} 条</span>
          </div>
          <div class="ios-group ios-list" :class="controller.batch.selecting && '[--ios-divider-inset:3rem]'">
          <div
            v-for="{ item, preview, clock, project } in group.rows"
            :key="item.noteId"
            class="relative flex min-w-0 items-stretch transition-colors"
            :class="controller.batch.selecting && controller.ids.value.has(item.noteId) ? 'bg-accent-brand-soft/45' : ''"
          >
            <AtelierListRow
              :link-component="controller.batch.selecting ? 'button' : 'a'"
              :link-props="controller.batch.selecting
                ? { type: 'button', 'aria-pressed': controller.ids.value.has(item.noteId), disabled: controller.batch.notes.length >= 50 && !controller.ids.value.has(item.noteId) }
                : { href: `/diaries/${encodeURIComponent(item.noteId)}`, 'aria-current': activeId === item.noteId ? 'page' : undefined }"
              :title-wrap-class="controller.batch.selecting ? 'mobile-list-title' : 'mobile-list-title pr-9'"
              :title="preview.headline"
              content-class="min-w-0 flex-1"
              @click.prevent="controller.batch.selecting ? controller.toggle(item) : emit('openItem', item.noteId)"
            >
              <template v-if="controller.batch.selecting" #media>
                <span
                  class="flex size-5 shrink-0 items-center justify-center rounded-full"
                  :class="controller.ids.value.has(item.noteId) ? 'bg-accent-brand text-accent-brand-ink' : 'border border-input'"
                  aria-hidden="true"
                >
                  <Check v-if="controller.ids.value.has(item.noteId)" class="size-3.5 stroke-[2.5]" />
                </span>
              </template>
              <template v-if="preview.excerpt" #subtitle>
                <span class="mobile-excerpt mt-1.5 line-clamp-2 text-ink-2">{{ preview.excerpt }}</span>
              </template>
              <template v-if="clock || project" #text>
                <span class="mt-1.5 flex items-center gap-2 text-cap text-ink-3">
                  <time v-if="clock" class="shrink-0 tabular-nums">{{ clock }}</time>
                  <span v-if="clock && project" aria-hidden="true" class="h-3 w-px shrink-0 bg-line-strong" />
                  <span v-if="project" class="truncate">{{ project }}</span>
                </span>
              </template>
            </AtelierListRow>
            <Button
              v-if="!controller.batch.selecting"
              type="button"
              variant="ghost"
              size="icon"
              class="absolute top-0 right-1 size-11 rounded-xl text-ink-3 sm:size-11"
              :aria-label="'加入批量选择：' + preview.headline"
              :disabled="controller.batch.notes.length >= 50"
              @click="selectForBatch(item)"
            >
              <AddToSelectionIcon class="size-5" aria-hidden="true" />
            </Button>
          </div>
          </div>
        </section>
      </template>
    </div>

    <Dialog :open="filtersOpen" @update:open="value => { if (!value) emit('update:filtersOpen', false) }">
      <AtelierSheet
        class="max-h-[85dvh] gap-0 overflow-y-auto overscroll-contain px-4 pb-safe-inset"
        @close="emit('update:filtersOpen', false)"
      >
        <template #header>
          <header class="flex items-center justify-between gap-3 px-1 pt-2 pb-3">
            <div class="min-w-0">
              <DialogTitle class="text-head text-ink">筛选记录</DialogTitle>
              <DialogDescription class="mt-1 text-meta text-ink-3">按归属、故事团或标签缩小列表</DialogDescription>
            </div>
            <Button type="button" variant="ghost" class="min-h-11 shrink-0 rounded-xl px-3 text-row" @click="emit('update:filtersOpen', false)">
              完成
            </Button>
          </header>
        </template>

        <div class="space-y-5 pb-2">
          <section aria-label="按归属作品筛选" class="space-y-2">
            <div class="flex items-center gap-2 px-1">
              <FolderTree class="size-4 text-ink-2" aria-hidden="true" />
              <h2 class="text-row font-semibold text-ink">归属</h2>
              <span class="ml-auto max-w-44 truncate text-meta text-ink-3">{{ scopeLabel }}</span>
            </div>
            <div class="scroll-sth flex gap-2 overflow-x-auto pb-1">
              <Button
                v-for="item in scopeItems"
                :key="item.id"
                type="button"
                variant="ghost"
                size="sm"
                :aria-pressed="item.active"
                class="min-h-11 max-w-56 shrink-0 rounded-xl px-3 text-row"
                :class="item.active ? 'bg-sel-paper font-semibold text-ink' : 'bg-paper text-ink-2'"
                @click="emit('setScope', item.id)"
              >
                <span class="truncate">{{ item.label }}</span>
              </Button>
            </div>
          </section>

          <section aria-label="按故事团筛选" class="space-y-2">
            <div class="flex items-center justify-between gap-2 px-1">
              <h2 class="text-row font-semibold text-ink">故事团</h2>
              <Button type="button" variant="ghost" size="sm" aria-label="新建故事团" class="min-h-11 rounded-xl px-3 text-row text-ink-2" @click="emit('openClusterCreate', RECORDS.loaded?.noteId)">
                <Plus class="size-4" aria-hidden="true" />新建
              </Button>
            </div>
            <div v-if="RECORDS.clusters.length" class="scroll-sth flex gap-2 overflow-x-auto pb-1">
              <Button
                v-for="cluster in RECORDS.clusters"
                :key="cluster.clusterId"
                type="button"
                variant="ghost"
                size="sm"
                :aria-pressed="RECORDS.activeClusterId === cluster.clusterId"
                class="min-h-11 shrink-0 gap-2 rounded-xl px-3 text-row"
                :class="RECORDS.activeClusterId === cluster.clusterId ? 'bg-sel-paper font-semibold text-ink' : 'bg-paper text-ink-2'"
                @click="emit('selectCluster', cluster.clusterId)"
              >
                <span class="max-w-36 truncate">{{ cluster.title }}</span>
                <span class="text-meta tabular-nums text-ink-3">{{ cluster.itemCount }}</span>
              </Button>
            </div>
            <p v-else class="rounded-xl bg-paper px-3 py-3 text-meta text-ink-3">还没有故事团</p>
            <div v-if="RECORDS.activeClusterId && RECORDS.activeClusterDetail" class="space-y-2 rounded-xl bg-paper p-3">
              <p v-if="RECORDS.activeClusterDetail.summary" class="text-meta leading-relaxed text-ink-2">{{ RECORDS.activeClusterDetail.summary }}</p>
              <div class="flex flex-wrap gap-2">
                <Button v-if="RECORDS.activeClusterDetail.items.length" type="button" variant="outline" size="sm" class="min-h-11 rounded-xl" @click="emit('copyCluster')">
                  <Copy aria-hidden="true" class="size-4" />{{ clusterCopied ? '已复制' : '复制故事团给 AI' }}
                </Button>
                <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-xl px-3" @click="emit('openClusterEdit')">编辑故事团</Button>
                <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-xl px-3 text-ink-2" @click="emit('clearClusterFilter')">退出筛选</Button>
              </div>
              <p v-if="clusterCopy" role="alert" class="max-h-44 select-all overflow-auto text-meta break-words whitespace-pre-wrap">{{ clusterCopy }}</p>
            </div>
          </section>

          <section v-if="RECORDS.tags.length" aria-label="按标签筛选" class="space-y-2">
            <h2 class="px-1 text-row font-semibold text-ink">标签</h2>
            <div class="scroll-sth flex gap-2 overflow-x-auto pb-1">
              <Button
                v-for="item in RECORDS.tags"
                :key="item.tag"
                type="button"
                variant="ghost"
                size="sm"
                :aria-pressed="RECORDS.activeTag.toLocaleLowerCase() === item.tag.toLocaleLowerCase()"
                class="min-h-11 shrink-0 rounded-xl px-3 text-row"
                :class="RECORDS.activeTag.toLocaleLowerCase() === item.tag.toLocaleLowerCase() ? 'bg-sel-paper font-semibold text-ink' : 'bg-paper text-ink-2'"
                @click="emit('toggleTagFilter', item.tag)"
              >
                #{{ item.tag }}
              </Button>
            </div>
          </section>

          <div v-if="RECORDS.metaError" role="alert" class="space-y-2 rounded-xl bg-paper p-3 text-row text-ink-2">
            <p>故事团和标签加载失败。{{ RECORDS.metaError }}</p>
            <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-xl" @click="emit('reloadMeta')">重试加载分类</Button>
          </div>
          <Button v-if="filterSummary || RECORDS.filter !== 'all'" type="button" variant="outline" class="min-h-11 w-full rounded-xl" @click="emit('clearFilters')">清除全部筛选</Button>
        </div>
      </AtelierSheet>
    </Dialog>

    <AtelierActionSheet
      v-model:open="moreOpen"
      title="记录操作"
      :items="moreItems"
      prevent-restore-focus
      @select="onMoreSelect"
    />
  </aside>
</template>
