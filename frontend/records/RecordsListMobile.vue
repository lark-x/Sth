<script setup lang="ts">
import {
  BookOpenIcon as BookOpenText,
  CheckIcon as Check,
  ChevronDownIcon as ChevronDown,
  ChevronRightIcon as ChevronRight,
  DocumentDuplicateIcon as Copy,
  Squares2X2Icon as FolderTree,
  Square3Stack3DIcon as Layers,
  ClipboardDocumentCheckIcon as ListChecks,
  AdjustmentsHorizontalIcon as ListFilter,
  EllipsisHorizontalIcon as MoreHorizontal,
  PlusIcon as Plus,
  MagnifyingGlassIcon as Search,
  PencilSquareIcon as SquarePen,
} from '@heroicons/vue/24/outline'
import { AtelierSegmented } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import type { Diary } from '../api/types'
import { LIBRARY } from '../library/library'
import { noteListPreview } from '../lib/text-preview'
import MobileMenuButton from '../layouts/MobileMenuButton.vue'
import type { useRecordBatch } from './batch'
import { RECORDS } from './store'

defineProps<{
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

function recordClock(item: Diary) {
  if (!item.updatedAt) return ''
  const date = new Date(item.updatedAt)
  if (!Number.isFinite(date.getTime())) return ''
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
</script>

<template>
  <aside
    aria-label="记录列表"
    :aria-busy="RECORDS.listState === 'loading'"
    class="mobile-stack-list flex h-full w-full flex-col bg-paper"
    :data-stack-inactive="showEditorOnMobile || undefined"
    :aria-hidden="showEditorOnMobile || undefined"
    :inert="showEditorOnMobile || undefined"
  >
    <header class="mobile-header flex-none" data-mobile-toolbar>
      <MobileMenuButton v-if="!controller.batch.selecting && !controller.batch.pending" />
      <Button
        v-else-if="controller.batch.selecting"
        type="button"
        variant="ghost"
        size="sm"
        class="min-h-11 rounded-full px-3 text-row text-ink-2"
        @click="controller.start"
      >
        取消
      </Button>
      <h1 class="mobile-title">{{ controller.batch.selecting ? '选择记录' : '记录' }}</h1>
      <div v-if="!controller.batch.selecting && !controller.batch.pending" class="mobile-pill">
        <Button type="button" variant="ghost" size="icon" aria-label="新建记录" @click="emit('navigate', '/diaries/new')">
          <SquarePen class="size-5" aria-hidden="true" />
        </Button>
        <DropdownMenu :modal="false">
          <DropdownMenuTrigger as-child>
            <Button variant="ghost" size="icon" aria-label="记录列表更多操作" data-global-search-trigger>
              <MoreHorizontal class="size-5" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-48 rounded-2xl bg-paper p-1.5">
            <DropdownMenuItem class="min-h-11 text-row" @select="controller.start"><ListChecks />多选</DropdownMenuItem>
            <DropdownMenuItem class="min-h-11 text-row" @select="emit('openClusterCreate')"><Layers />新建故事团</DropdownMenuItem>
            <DropdownMenuItem class="min-h-11 text-row" @select="emit('navigate', '/research/find')"><BookOpenText />故事与典故</DropdownMenuItem>
            <DropdownMenuItem class="min-h-11 text-row" @select="emit('openSearch')"><Search />全站搜索</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <Button
        v-else-if="controller.batch.pending"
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
    </header>

    <p v-if="!controller.batch.open && controller.batch.message" role="status" class="flex-none px-4 pb-2 text-meta text-ink-2">{{ controller.batch.message }}</p>
    <p v-if="controller.batch.notes.length === 50" class="flex-none px-4 pb-2 text-meta text-ink-2">每批最多 50 条。</p>

    <div class="flex flex-none items-center gap-2 px-4 pt-2 pb-1">
      <label class="relative min-w-0 flex-1">
        <Search aria-hidden="true" class="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-ink-3" />
        <Input
          v-model="RECORDS.query"
          type="search"
          aria-label="筛选记录"
          placeholder="搜索记录"
          class="mobile-search"
        />
      </label>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        class="size-11 shrink-0 rounded-full bg-chip text-ink-2"
        aria-label="筛选条件"
        :aria-expanded="filtersOpen"
        :class="(filtersOpen || filterSummary) && 'bg-accent-brand-soft text-accent-brand'"
        @click="emit('update:filtersOpen', !filtersOpen)"
      >
        <ListFilter class="size-5" aria-hidden="true" />
      </Button>
    </div>

    <Button
      v-if="!filtersOpen && filterSummary"
      type="button"
      variant="ghost"
      class="mx-4 mb-3 min-h-11 flex-none justify-start rounded-2xl bg-chip px-3 text-row font-normal text-ink-2"
      @click="emit('update:filtersOpen', true)"
    >
      <span class="truncate">{{ filterSummary }}</span>
      <ChevronDown class="ml-auto size-4 shrink-0" aria-hidden="true" />
    </Button>

    <section
      v-if="filtersOpen"
      aria-label="筛选记录"
      class="scroll-sth mx-4 mb-2 max-h-[52dvh] flex-none space-y-3 overflow-y-auto rounded-2xl bg-side/75 p-3.5"
    >
      <AtelierSegmented
        :model-value="RECORDS.filter"
        aria-label="筛选记录状态"
        size="xs"
        full-width
        :options="[
          { value: 'all', label: '全部' },
          { value: 'unused', label: '还没编入' },
          { value: 'used', label: '已入篇' },
        ] as const"
        @update:model-value="emit('setFilter', $event)"
      />

      <div class="flex items-center gap-2">
        <DropdownMenu :modal="false">
          <DropdownMenuTrigger as-child>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="按归属范围筛选"
              class="min-h-11 min-w-0 flex-1 justify-start rounded-2xl bg-paper px-3 text-row font-normal"
            >
              <FolderTree class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              <span class="truncate">{{ scopeLabel }}</span>
              <ChevronDown class="ml-auto size-4 shrink-0 text-ink-3" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" class="w-56 rounded-2xl bg-paper">
            <DropdownMenuRadioGroup :model-value="RECORDS.scope" aria-label="记录归属筛选" @update:model-value="emit('setScope', String($event))">
              <DropdownMenuRadioItem value="all">全部范围</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="unassigned">通用脑洞池</DropdownMenuRadioItem>
              <DropdownMenuRadioItem v-for="project in LIBRARY.projects" :key="project.projectId" :value="project.projectId">
                {{ project.title }}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          v-if="filterSummary"
          type="button"
          variant="ghost"
          class="min-h-11 shrink-0 rounded-2xl px-3 text-row text-ink-3"
          @click="emit('clearFilters')"
        >
          清除
        </Button>
      </div>

      <div v-if="RECORDS.metaError" role="alert" class="space-y-2 rounded-2xl bg-chip p-3 text-row text-ink-2">
        <p>故事团和标签加载失败。{{ RECORDS.metaError }}</p>
        <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full" @click="emit('reloadMeta')">重试加载分类</Button>
      </div>

      <section aria-label="故事团" class="space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <h2 class="mobile-section">故事团</h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="新建故事团"
            class="min-h-11 rounded-full px-3 text-row text-accent-brand"
            @click="emit('openClusterCreate', RECORDS.loaded?.noteId)"
          >
            <Plus class="size-4" aria-hidden="true" />新建
          </Button>
        </div>
        <div v-if="RECORDS.clusters.length" class="scroll-sth flex items-center gap-2 overflow-x-auto pb-1">
          <Button
            v-for="cluster in RECORDS.clusters"
            :key="cluster.clusterId"
            type="button"
            variant="ghost"
            size="sm"
            :aria-pressed="RECORDS.activeClusterId === cluster.clusterId"
            class="min-h-11 shrink-0 rounded-full px-3 text-row"
            :class="RECORDS.activeClusterId === cluster.clusterId
              ? 'bg-chip font-semibold text-ink'
              : 'text-ink-2'"
            @click="emit('selectCluster', cluster.clusterId)"
          >
            <span class="max-w-36 truncate">{{ cluster.title }}</span>
            <span class="shrink-0 text-meta text-ink-3">{{ cluster.itemCount }}</span>
          </Button>
        </div>
        <div v-if="RECORDS.activeClusterId && RECORDS.activeClusterDetail" class="space-y-2 rounded-2xl bg-chip p-3">
          <p v-if="RECORDS.activeClusterDetail.summary" class="text-meta text-ink-2">
            {{ RECORDS.activeClusterDetail.summary }}
          </p>
          <Button v-if="RECORDS.activeClusterDetail.items.length" type="button" variant="outline" size="sm" class="min-h-11 rounded-full" @click="emit('copyCluster')">
            <Copy aria-hidden="true" class="size-4" />{{ clusterCopied ? '已复制' : '复制故事团给 AI' }}
          </Button>
          <p v-if="clusterCopy" role="alert" class="max-h-44 select-all overflow-auto text-meta break-words whitespace-pre-wrap">{{ clusterCopy }}</p>
          <div class="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full px-3" @click="emit('openClusterEdit')">编辑故事团</Button>
            <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-full px-3 text-ink-3" @click="emit('clearClusterFilter')">退出筛选</Button>
          </div>
        </div>
      </section>

      <section v-if="RECORDS.tags.length" aria-label="标签筛选" class="space-y-1.5">
        <h2 class="mobile-section">标签</h2>
        <div class="scroll-sth flex items-center gap-1.5 overflow-x-auto pb-1">
          <Button
            v-for="item in RECORDS.tags"
            :key="item.tag"
            type="button"
            variant="ghost"
            size="sm"
            :aria-pressed="RECORDS.activeTag.toLocaleLowerCase() === item.tag.toLocaleLowerCase()"
            class="min-h-11 shrink-0 rounded-full px-3 text-row"
            :class="RECORDS.activeTag.toLocaleLowerCase() === item.tag.toLocaleLowerCase()
              ? 'bg-chip font-semibold text-ink'
              : 'text-ink-2'"
            @click="emit('toggleTagFilter', item.tag)"
          >
            #{{ item.tag }}
          </Button>
        </div>
      </section>
    </section>

    <div class="scroll-sth min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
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
      <p v-else-if="!filteredItems.length" class="py-10 text-center text-row text-ink-3">{{ emptyListText }}</p>
      <template v-else>
        <section v-for="group in mobileGroups" :key="group.label" :aria-label="group.label">
          <h2 class="mobile-section px-1 pt-5 pb-1.5">{{ group.label }}</h2>
          <ul role="list" class="overflow-hidden rounded-2xl bg-side/65 ios-list [--ios-divider-inset:1rem]">
            <li v-for="item in group.items" :key="item.noteId">
              <Button
                v-if="controller.batch.selecting"
                variant="ghost"
                type="button"
                :aria-pressed="controller.ids.value.has(item.noteId)"
                :disabled="controller.batch.notes.length >= 50 && !controller.ids.value.has(item.noteId)"
                class="h-auto min-h-14 w-full min-w-0 justify-start gap-3 rounded-none px-3.5 py-3 text-left transition active:bg-chip aria-pressed:bg-accent-brand-soft/45 aria-pressed:text-ink"
                @click="controller.toggle(item)"
              >
                <span
                  class="flex size-5 shrink-0 items-center justify-center rounded-full"
                  :class="controller.ids.value.has(item.noteId) ? 'bg-accent-brand text-accent-brand-ink' : 'border border-input'"
                  aria-hidden="true"
                >
                  <Check v-if="controller.ids.value.has(item.noteId)" class="size-3.5 stroke-[2.5]" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-row font-medium text-ink">{{ noteListPreview(item).headline }}</span>
                  <span v-if="noteListPreview(item).excerpt" class="mt-0.5 block truncate text-meta text-ink-3">{{ noteListPreview(item).excerpt }}</span>
                </span>
              </Button>
              <a
                v-else
                :href="`/diaries/${encodeURIComponent(item.noteId)}`"
                class="flex min-h-14 items-center gap-3 px-3.5 py-3 transition-colors active:bg-chip focus-visible:outline-2 focus-visible:outline-ring"
                :aria-current="activeId === item.noteId ? 'page' : undefined"
                @click.prevent="emit('openItem', item.noteId)"
              >
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-row font-medium text-ink">{{ noteListPreview(item).headline }}</span>
                  <span
                    v-if="item.projectId || item.updatedAt || noteListPreview(item).excerpt"
                    class="mt-0.5 block truncate text-meta tabular-nums text-ink-3"
                  >
                    {{ [recordClock(item), item.projectId && projectNameById.get(item.projectId), noteListPreview(item).excerpt].filter(Boolean).join(' · ') }}
                  </span>
                </span>
                <ChevronRight class="size-4 shrink-0 text-ink-3/70" aria-hidden="true" />
              </a>
            </li>
          </ul>
        </section>
      </template>
    </div>
  </aside>
</template>
