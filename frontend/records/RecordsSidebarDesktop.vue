<script setup lang="ts">
import {
  CheckIcon,
  ChevronDownIcon as ChevronDown,
  DocumentDuplicateIcon as Copy,
  Squares2X2Icon as FolderTree,
  Square3Stack3DIcon as Layers,
  PlusIcon as Plus,
  MagnifyingGlassIcon as Search,
  TagIcon as Tag,
} from '@/components/icons'
import { AtelierSegmented } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import type { Diary } from '../api/types'
import { computed } from 'vue'
import { noteListPreview } from '../lib/text-preview'
import { LIBRARY } from '../library/library'
import type { useRecordBatch } from './batch'
import { RECORDS } from './store'

const props = defineProps<{
  activeId?: string
  projectNameById: ReadonlyMap<string, string>
  scopeLabel: string
  filteredItems: readonly Diary[]
  emptyListText: string
  controller: ReturnType<typeof useRecordBatch>
  clusterCopied: boolean
  clusterCopy: string
}>()

const rows = computed(() => props.filteredItems.map(item => ({ item, preview: noteListPreview(item) })))

const emit = defineEmits<{
  navigate: [path: string]
  openItem: [noteId: string]
  setFilter: [value: 'all' | 'unused' | 'used']
  setScope: [value: string]
  selectCluster: [clusterId: string]
  openClusterCreate: [initialNoteId?: string]
  openClusterEdit: []
  clearClusterFilter: []
  copyCluster: []
  toggleTagFilter: [tag: string]
  reloadMeta: []
  reloadList: []
}>()
</script>

<template>
  <aside
    aria-label="记录列表"
    :aria-busy="RECORDS.listState === 'loading'"
    class="mobile-stack-list flex h-full w-full flex-col bg-paper md:w-68 md:flex-none md:border-r md:border-line md:bg-side lg:w-80 xl:w-84"
  >
    <div class="flex flex-col gap-3 px-4 pb-1 pt-safe safe-top-base-3 md:gap-2.5 md:border-b md:border-line md:px-4 md:pb-3 md:pt-5">
      <div class="flex items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-1">
          <h1 class="truncate text-head font-semibold text-ink">{{ controller.batch.selecting ? '选择记录' : '全部记录' }}</h1>
        </div>
        <div class="flex items-center gap-1">
          <Button v-if="controller.batch.pending" variant="outline" size="sm" class="rounded-lg" @click="controller.show">核对上次操作</Button>
          <Button v-else variant="ghost" size="sm" class="min-h-11 rounded-lg px-2 text-meta text-ink-2 md:min-h-8" @click="controller.start">{{ controller.batch.selecting ? '取消' : '多选' }}</Button>
          <Button v-if="controller.batch.selecting" size="sm" class="min-h-11 rounded-lg sm:min-h-8" :disabled="!controller.batch.notes.length" @click="controller.show">处理 {{ controller.batch.notes.length }} 条</Button>
          <Button v-else-if="!controller.batch.pending" type="button" size="sm" aria-label="新建记录" class="min-h-8 min-w-11 rounded-lg px-2.5 text-meta" @click="emit('navigate', '/diaries/new')">
            <Plus class="size-5 md:size-3.5" aria-hidden="true" /><span class="hidden md:inline">新建记录</span>
          </Button>
        </div>
      </div>

      <p v-if="!controller.batch.open && controller.batch.message" role="status" class="text-meta text-ink-2">{{ controller.batch.message }}</p>
      <p v-if="controller.batch.notes.length === 50" class="text-meta text-ink-2">每批最多 50 条。</p>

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

      <div class="flex items-center gap-1.5">
        <div class="relative min-w-0 flex-1">
          <Search aria-hidden="true" class="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-ink-3 md:left-2.5 md:size-3.5" />
          <Input
            v-model="RECORDS.query"
            type="search"
            aria-label="筛选记录"
            placeholder="搜索记录"
            class="min-h-9 rounded-lg bg-paper pl-8 text-ui shadow-none"
          />
        </div>
        <DropdownMenu :modal="false">
          <DropdownMenuTrigger as-child>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="按归属范围筛选"
              class="min-h-11 max-w-28 shrink-0 justify-between gap-1 rounded-lg bg-paper px-2 text-meta font-normal sm:min-h-9"
            >
              <FolderTree class="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
              <span class="truncate">{{ scopeLabel }}</span>
              <ChevronDown class="size-3 shrink-0 text-ink-3" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-56 rounded-xl bg-paper">
            <DropdownMenuRadioGroup :model-value="RECORDS.scope" aria-label="记录归属筛选" @update:model-value="emit('setScope', String($event))">
              <DropdownMenuRadioItem value="all">全部范围</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="unassigned">通用脑洞池</DropdownMenuRadioItem>
              <DropdownMenuRadioItem v-for="project in LIBRARY.projects" :key="project.projectId" :value="project.projectId">
                {{ project.title }}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>

    <div class="scroll-sth min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5 pb-8 md:pb-4">
      <div v-if="RECORDS.metaError" role="alert" class="space-y-2 px-2 text-ui text-ink-2">
        <p>故事团和标签加载失败。{{ RECORDS.metaError }}</p>
        <Button type="button" variant="outline" size="sm" @click="emit('reloadMeta')">重试加载分类</Button>
      </div>
      <!-- 故事团（单行紧凑横滑条，释放列表空间） -->
      <section aria-label="故事团" class="space-y-1 px-0.5">
        <div class="flex items-center justify-between gap-2">
          <span class="flex items-center gap-1 text-ui font-medium text-ink-2 md:text-cap">
            <Layers class="size-3" aria-hidden="true" />故事团
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="新建故事团"
            class="min-h-11 rounded-lg px-2 text-ui font-medium text-accent-brand hover:bg-accent-brand-soft sm:min-h-6 md:text-cap"
            @click="emit('openClusterCreate', RECORDS.loaded?.noteId)"
          >
            <Plus class="size-3" aria-hidden="true" />新建
          </Button>
        </div>
        <div v-if="RECORDS.clusters.length" class="scroll-sth flex items-center gap-1.5 overflow-x-auto pb-1">
          <Button
            v-for="cluster in RECORDS.clusters"
            :key="cluster.clusterId"
            type="button"
            variant="ghost"
            size="sm"
            :aria-pressed="RECORDS.activeClusterId === cluster.clusterId"
            class="min-h-11 shrink-0 rounded-lg px-2.5 text-cap sm:min-h-7"
            :class="RECORDS.activeClusterId === cluster.clusterId
              ? 'bg-accent-brand-soft font-semibold text-accent-brand'
              : 'border border-line bg-paper text-ink-2 hover:bg-sel-side'"
            @click="emit('selectCluster', cluster.clusterId)"
          >
            <span class="max-w-36 truncate">{{ cluster.title }}</span>
            <span class="shrink-0 opacity-70">{{ cluster.itemCount }}</span>
          </Button>
        </div>
        <div v-if="RECORDS.activeClusterId && RECORDS.activeClusterDetail" class="atelier-inset space-y-1.5 rounded-xl p-2.5">
          <p v-if="RECORDS.activeClusterDetail.summary" class="text-cap text-ink-2">
            {{ RECORDS.activeClusterDetail.summary }}
          </p>
          <Button v-if="RECORDS.activeClusterDetail.items.length" type="button" variant="outline" size="sm" class="min-h-11 sm:min-h-8" @click="emit('copyCluster')">
            <Copy aria-hidden="true" class="size-4" />{{ clusterCopied ? '已复制' : '复制整个故事团给 AI' }}
          </Button>
          <p v-if="clusterCopy" role="alert" class="max-h-44 select-all overflow-auto text-meta break-words whitespace-pre-wrap">{{ clusterCopy }}</p>
          <div class="flex flex-wrap items-center gap-1.5">
            <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-lg px-2.5 text-cap sm:min-h-7" @click="emit('openClusterEdit')">
              编辑故事团
            </Button>
            <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-lg px-2.5 text-cap text-ink-3 sm:min-h-7" @click="emit('clearClusterFilter')">
              退出筛选
            </Button>
          </div>
        </div>
      </section>

      <!-- 标签快速筛选（紧凑单行横滑） -->
      <section v-if="RECORDS.tags.length" aria-label="标签筛选" class="scroll-sth flex items-center gap-1 overflow-x-auto px-0.5 pb-0.5">
        <Tag class="size-3 shrink-0 text-ink-3" aria-hidden="true" />
        <Button
          v-for="item in RECORDS.tags"
          :key="item.tag"
          type="button"
          variant="ghost"
          size="sm"
          :aria-pressed="RECORDS.activeTag.toLocaleLowerCase() === item.tag.toLocaleLowerCase()"
          class="min-h-11 shrink-0 rounded-lg px-2 text-cap sm:min-h-6"
          :class="RECORDS.activeTag.toLocaleLowerCase() === item.tag.toLocaleLowerCase()
            ? 'bg-accent-brand-soft font-semibold text-accent-brand'
            : 'bg-chip text-ink-2 hover:bg-sel-side'"
          @click="emit('toggleTagFilter', item.tag)"
        >
          #{{ item.tag }}
        </Button>
      </section>

      <div v-if="RECORDS.listState === 'loading' && !RECORDS.items.length" role="status" class="space-y-2.5 px-2 py-3">
        <p class="px-1 text-meta text-ink-3">正在读取记录…</p>
        <div class="atelier-skeleton h-16 w-full animate-pulse" aria-hidden="true" />
        <div class="atelier-skeleton h-16 w-full animate-pulse" aria-hidden="true" />
        <div class="atelier-skeleton h-14 w-5/6 animate-pulse" aria-hidden="true" />
      </div>
      <div v-else-if="RECORDS.listState === 'error'" role="alert" class="space-y-2 px-3 py-4 text-ui">
        <p class="text-brand">{{ RECORDS.listError }}</p>
        <Button type="button" variant="outline" size="sm" @click="emit('reloadList')">重试</Button>
      </div>
      <p v-else-if="!filteredItems.length" class="px-3 py-6 text-ui text-ink-2">{{ emptyListText }}</p>
      <ul v-else role="list" class="divide-line max-md:divide-y md:space-y-1">
        <li v-for="{ item, preview } in rows" :key="item.noteId">
          <Button v-if="controller.batch.selecting" variant="ghost" type="button" :aria-pressed="controller.ids.value.has(item.noteId)"
            :disabled="controller.batch.notes.length >= 50 && !controller.ids.value.has(item.noteId)"
            class="h-auto min-h-11 w-full min-w-0 justify-start rounded-none px-3 py-2.5 text-left aria-pressed:bg-accent-brand-soft aria-pressed:text-accent-brand"
            @click="controller.toggle(item)">
            <span aria-hidden="true" class="grid size-4.5 shrink-0 place-items-center rounded-full"
              :class="controller.ids.value.has(item.noteId) ? 'bg-accent-brand text-accent-brand-ink' : 'border border-input'">
              <CheckIcon v-if="controller.ids.value.has(item.noteId)" class="size-3.5" />
            </span>
            <span class="min-w-0">
              <span class="block truncate text-row">{{ preview.headline }}</span>
              <span v-if="preview.excerpt" class="mt-1 block truncate text-excerpt text-ink-2">{{ preview.excerpt }}</span>
            </span>
          </Button>
          <a v-else
            :href="`/diaries/${encodeURIComponent(item.noteId)}`"
            class="block min-h-11 rounded-xl px-3 py-3 transition-colors focus-visible:outline-2 focus-visible:outline-ring"
            :aria-current="activeId === item.noteId ? 'page' : undefined"
            :class="activeId === item.noteId ? 'bg-accent-brand-soft text-accent-brand' : 'text-ink hover:bg-sel-side'"
            @click.prevent="emit('openItem', item.noteId)"
          >
            <span class="flex min-w-0 items-baseline justify-between gap-2">
              <span class="line-clamp-2 text-row font-semibold text-balance [overflow-wrap:anywhere]">{{ preview.headline }}</span>
              <time v-if="item.diaryDate" :datetime="item.diaryDate" class="shrink-0 text-cap tabular-nums text-ink-3">{{ item.diaryDate }}</time>
            </span>
            <span v-if="preview.excerpt" class="mt-1 line-clamp-2 text-excerpt text-ink-2 [overflow-wrap:anywhere]">{{ preview.excerpt }}</span>
            <span v-if="item.projectId || item.tags?.length" class="mt-1.5 flex items-center gap-2 overflow-hidden">
              <span v-if="item.projectId" class="truncate text-cap text-ink-3">
                {{ projectNameById.get(item.projectId) ?? '作品' }}
              </span>
              <span v-for="t in (item.tags ?? []).slice(0, 3)" :key="t" class="truncate text-cap text-accent-brand">
                #{{ t }}
              </span>
            </span>
          </a>
        </li>
      </ul>
    </div>
  </aside>
</template>
