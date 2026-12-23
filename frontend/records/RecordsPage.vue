<script setup lang="ts">
// 碎片工作室与全部记录页（/diaries、/diaries/new、/diaries/:id、/diaries/:id?revision=N）。
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { createReusableTemplate, useMediaQuery } from '@vueuse/core'
import {
  BookOpenIcon as BookOpenText,
  CheckIcon as Check,
  ChevronDownIcon as ChevronDown,
  ChevronRightIcon as ChevronRight,
  DocumentDuplicateIcon as Copy,
  Squares2X2Icon as FolderTree,
  Square3Stack3DIcon as Layers,
  LinkIcon as Link2,
  ClipboardDocumentCheckIcon as ListChecks,
  AdjustmentsHorizontalIcon as ListFilter,
  EllipsisHorizontalIcon as MoreHorizontal,
  PlusIcon as Plus,
  ArrowDownOnSquareIcon as Save,
  MagnifyingGlassIcon as Search,
  SparklesIcon as Sparkles,
  PencilSquareIcon as SquarePen,
  TagIcon as Tag,
  XMarkIcon as X,
} from '@heroicons/vue/24/outline'
import { AtelierSegmented } from '@/components/atelier'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { callOperation } from '../api/invoke'
import { subscribeLiveEvents } from '../api/live-events'
import type { Diary } from '../api/types'
import DocumentExport from '../export/DocumentExport.vue'
import { LIBRARY, loadLibrary } from '../library/library'
import { dayLabel } from '../lib/time'
import { noteListPreview } from '../lib/text-preview'
import { useMobilePanel, useRouter } from '../navigation/context'
import DiaryBacklinks from '../writing/DiaryBacklinks.vue'
import LastEditor from '../writing/LastEditor.vue'
import MobileBackButton from '../layouts/MobileBackButton.vue'
import MobileMenuButton from '../layouts/MobileMenuButton.vue'
import { useVisit } from '../layouts/visits'
import { useRecordBatch } from './batch'
import BatchDialog from './BatchDialog.vue'
import { recordPrompt } from './prompt'
import RecordBody from './RecordBody.vue'
import RecordSheet from './RecordSheet.vue'
import RecordClusterDialog from './RecordClusterDialog.vue'
import RecordRelationsDrawer from './RecordRelationsDrawer.vue'
import {
  RECORDS,
  acceptRecordRefresh,
  editRecordDraft,
  isRecordDirty,
  loadRecordList,
  loadRecordMeta,
  loadRelated,
  openRecord,
  organizeCurrentRecord,
  reloadConflictRecord,
  resolveConflictKeepMine,
  resolveConflictUseServer,
  saveCurrentRecord,
  type ClusterDetail,
} from './store'

const props = defineProps<{ id?: string; revision?: number; annotation?: string }>()
const { navigate, openSearch, replace: replaceRoute } = useRouter()
const desktop = useMediaQuery('(min-width: 64rem)')
const [DefineProperties, RecordProperties] = createReusableTemplate()
const [DefineRelations, RelationsButton] = createReusableTemplate()
const detailsOpen = useMobilePanel('record')
const titleFocused = ref(false)
const header = ref<HTMLElement>()
function closeDetails() {
  detailsOpen.value = false
  void nextTick(() => header.value?.querySelector<HTMLElement>('[data-more]')?.focus({ preventScroll: true }))
}
const bodySession = ref(0)
const bodyRef = ref<InstanceType<typeof RecordBody>>()
const recordScroll = ref<HTMLElement>()

const backlinkRefresh = ref(0)
const controller = useRecordBatch(() => { backlinkRefresh.value++ })
const { batch, ids } = controller
const copied = ref(false)
const copyFallback = ref('')
const relationsOpen = ref(false)
const tagInputOpen = ref(false)
const tagDraft = ref('')
const clusterDialogOpen = ref(false)
const editingCluster = ref<ClusterDetail | null>(null)
const clusterInitialNoteId = ref<string | undefined>(undefined)

let disposed = false
let liveTimer: ReturnType<typeof setTimeout> | undefined
let unsubscribeLiveEvents: (() => void) | undefined

const projectNameById = computed(() => {
  const map = new Map<string, string>()
  for (const project of LIBRARY.projects) map.set(project.projectId, project.title)
  return map
})

const scopeLabel = computed(() => {
  if (RECORDS.scope === 'all') return '全部范围'
  if (RECORDS.scope === 'unassigned') return '通用脑洞池'
  return projectNameById.value.get(RECORDS.scope) ?? '指定作品'
})
const filtersOpen = ref(false)
const filterSummary = computed(() => [
  RECORDS.filter === 'unused' ? '还没编入' : RECORDS.filter === 'used' ? '已入篇' : '',
  RECORDS.scope !== 'all' && scopeLabel.value,
  RECORDS.activeClusterId && (RECORDS.activeClusterDetail?.title || '故事团'),
  RECORDS.activeTag && '#' + RECORDS.activeTag,
].filter(Boolean).join(' · '))

const activeRecordProjectId = computed(() =>
  props.id === 'new' ? RECORDS.newProjectId : (RECORDS.loaded?.projectId ?? ''),
)

const activeRecordTags = computed(() =>
  props.id === 'new' ? RECORDS.newTags : (RECORDS.loaded?.tags ?? []),
)

const currentRecordScopeLabel = computed(() => {
  const pid = activeRecordProjectId.value
  if (!pid) return '通用脑洞池'
  return projectNameById.value.get(pid) ?? '指定作品'
})

const defaultClusterProjectId = computed(() => {
  if (activeRecordProjectId.value) return activeRecordProjectId.value
  if (RECORDS.scope !== 'all' && RECORDS.scope !== 'unassigned') return RECORDS.scope
  return ''
})

const filteredItems = computed(() => {
  const q = RECORDS.query.trim().toLocaleLowerCase()
  if (!q) return RECORDS.items
  return RECORDS.items.filter(item =>
    [item.title, item.body, item.diaryDate ?? '', ...(item.tags ?? [])].some(text =>
      text.toLocaleLowerCase().includes(q),
    ),
  )
})

const mobileGroups = computed(() => {
  const groups = new Map<string, Diary[]>()
  for (const item of filteredItems.value) {
    const date = item.diaryDate && new Date(item.diaryDate + 'T00:00:00').getTime()
    const label = dayLabel(date || item.updatedAt)
    const rows = groups.get(label)
    if (rows) rows.push(item)
    else groups.set(label, [item])
  }
  return [...groups].map(([label, items]) => ({ label, items }))
})

function recordClock(item: Diary) {
  if (!item.updatedAt) return ''
  const date = new Date(item.updatedAt)
  if (!Number.isFinite(date.getTime())) return ''
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

const emptyListText = computed(() =>
  RECORDS.query.trim() || RECORDS.activeTag || RECORDS.activeClusterId || RECORDS.scope !== 'all'
    ? '当前筛选条件下没有匹配的碎片。'
    : RECORDS.filter === 'unused'
      ? '记录都已经编进故事了。'
      : RECORDS.filter === 'used'
        ? '还没有已经编入故事的记录。'
        : '还没有记录，写下一句话就能保存。',
)

const dirty = computed(() => isRecordDirty())

const mobileCanSave = computed(() =>
  !RECORDS.readonly && !RECORDS.write.conflict && (dirty.value || RECORDS.write.uncertain),
)

const visitContent = computed(() => {
  const loaded = RECORDS.loaded
  if (!loaded || loaded.noteId !== props.id || desktop.value || RECORDS.readonly || props.revision) return undefined
  return {
    kind: 'diary' as const,
    id: loaded.noteId,
    title: loaded.title || '无标题记录',
    ...(loaded.projectId ? { projectId: loaded.projectId } : {}),
  }
})

useVisit(visitContent, recordScroll)

const showEditorOnMobile = computed(() => !!props.id)
watch(
  [desktop, showEditorOnMobile],
  ([isDesktop, showDetail]) => {
    STUDIO_SHELL.mobileChromeMode = !isDesktop && showDetail ? 'contextual' : 'tabs'
  },
  { immediate: true, flush: 'sync' },
)

const suggestedCount = computed(() => RECORDS.related?.suggested.length ?? 0)
const relationTotalCount = computed(() => {
  const rel = RECORDS.related
  if (!rel) return 0
  return rel.confirmed.length + rel.suggested.length + rel.autoRelated.length + rel.clusters.length
})

const saveStatusText = computed(() => {
  if (RECORDS.readonly) return `历史修订 ${RECORDS.loaded?.revision ?? ''}（只读）`
  if (RECORDS.write.saving) return '正在保存…'
  if (RECORDS.write.conflict) return '版本冲突 · 草稿已保留'
  if (RECORDS.write.uncertain) return '结果未确认 · 可重试核对'
  if (dirty.value) return '有未保存修改'
  if (RECORDS.savedAt) return '已保存'
  return RECORDS.loaded ? `修订 ${RECORDS.loaded.revision}` : '新建记录'
})

const exportTarget = computed(() => {
  if (!RECORDS.loaded) return undefined
  return {
    target: 'document' as const,
    kind: 'diary' as const,
    id: RECORDS.loaded.noteId,
    revision: RECORDS.loaded.revision,
  }
})

function setFilter(next: 'all' | 'unused' | 'used') {
  if (RECORDS.filter === next) return
  RECORDS.filter = next
  void loadRecordList()
}

function setScope(next: string) {
  if (RECORDS.scope === next) return
  RECORDS.scope = next
  void loadRecordList()
}

function clearFilters() {
  RECORDS.filter = 'all'
  RECORDS.scope = 'all'
  RECORDS.activeTag = ''
  RECORDS.activeClusterId = ''
  RECORDS.activeClusterDetail = null
  void loadRecordList()
}

function toggleTagFilter(tag: string) {
  RECORDS.activeTag = RECORDS.activeTag.toLocaleLowerCase() === tag.toLocaleLowerCase() ? '' : tag
  void loadRecordList()
}

function selectCluster(clusterId: string) {
  RECORDS.activeClusterId = RECORDS.activeClusterId === clusterId ? '' : clusterId
  void loadRecordMeta()
  void loadRecordList()
}

function clearClusterFilter() {
  if (!RECORDS.activeClusterId) return
  RECORDS.activeClusterId = ''
  RECORDS.activeClusterDetail = null
  void loadRecordList()
}

function openClusterCreate(initialNoteId?: string) {
  editingCluster.value = null
  clusterInitialNoteId.value = initialNoteId
  clusterDialogOpen.value = true
}

const clusterCopy = ref('')
const clusterCopied = ref(false)
watch(() => [RECORDS.activeClusterId, RECORDS.activeClusterDetail?.revision], () => {
  clusterCopy.value = ''
  clusterCopied.value = false
})
async function copyCluster() {
  const cluster = RECORDS.activeClusterDetail
  if (!cluster?.items.length) return
  const text = recordPrompt(cluster.items, location.origin, cluster)
  clusterCopy.value = ''
  clusterCopied.value = false
  try {
    await navigator.clipboard.writeText(text)
    if (RECORDS.activeClusterDetail === cluster) clusterCopied.value = true
  } catch {
    if (RECORDS.activeClusterDetail === cluster) clusterCopy.value = text
  }
}

function openClusterEdit() {
  if (!RECORDS.activeClusterDetail) return
  editingCluster.value = RECORDS.activeClusterDetail
  clusterInitialNoteId.value = undefined
  clusterDialogOpen.value = true
}

function onClusterSaved(cluster: ClusterDetail) {
  RECORDS.activeClusterId = cluster.clusterId
  RECORDS.activeClusterDetail = cluster
  void loadRecordMeta()
  void loadRecordList()
}

function openItem(noteId: string) {
  navigate(`/diaries/${encodeURIComponent(noteId)}`)
}

function handleSave() {
  void saveCurrentRecord(createdId => {
    replaceRoute(`/diaries/${encodeURIComponent(createdId)}`)
  })
}

function onEditorKeydown(event: KeyboardEvent) {
  if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    handleSave()
  }
}

async function onChangeRecordProject(nextScope: string) {
  await organizeCurrentRecord({ projectId: nextScope ? nextScope : null })
}

async function addTag() {
  const next = tagDraft.value.trim()
  if (!next) return
  const existing = activeRecordTags.value
  const merged = existing.some(t => t.toLocaleLowerCase() === next.toLocaleLowerCase()) ? existing : [...existing, next]
  const ok = await organizeCurrentRecord({ tags: merged })
  if (ok) {
    tagDraft.value = ''
    tagInputOpen.value = false
  }
}

async function removeTag(tag: string) {
  const next = activeRecordTags.value.filter(t => t.toLocaleLowerCase() !== tag.toLocaleLowerCase())
  await organizeCurrentRecord({ tags: next })
}

async function copyPrompt() {
  if (!RECORDS.loaded) return
  const text = recordPrompt([RECORDS.loaded], location.origin)
  copied.value = false
  copyFallback.value = ''
  try {
    await navigator.clipboard.writeText(text)
    copied.value = true
  } catch {
    copyFallback.value = text
  }
}

watch(
  () => [props.id, props.revision] as const,
  ([id, rev], previous) => {
    // Saving a new note replaces the URL while its selection or lookup is still active.
    if (previous?.[0] === 'new' && id === RECORDS.loaded?.noteId && id === RECORDS.currentKey && !rev) return
    titleFocused.value = false
    bodySession.value++
    copied.value = false
    copyFallback.value = ''
    tagInputOpen.value = false
    tagDraft.value = ''
    if (!id || id === 'new') relationsOpen.value = false
    void openRecord(id, rev)
  },
  { immediate: true },
)

async function refreshFromLive(refreshDiary: boolean) {
  if (disposed || document.visibilityState !== 'visible') return
  await Promise.all([loadRecordMeta(), loadRecordList()])
  if (disposed || !RECORDS.loaded) return
  backlinkRefresh.value++
  void loadRelated(RECORDS.loaded.noteId)
  if (refreshDiary && !bodyRef.value?.editing && !RECORDS.readonly && !isRecordDirty() && !RECORDS.write.saving && !RECORDS.write.conflict) {
    try {
      const latest = await callOperation('diary.read', { noteId: RECORDS.loaded.noteId })
      if (!disposed && !props.revision && !bodyRef.value?.editing && latest.revision > RECORDS.baselineRevision) acceptRecordRefresh(latest)
    } catch {
      /* Ignore transient background refresh failures. */
    }
  }
}

onMounted(() => {
  if (LIBRARY.state === 'error') void loadLibrary()
  void loadRecordMeta()
  void loadRecordList()
  let refreshDiary = false
  unsubscribeLiveEvents = subscribeLiveEvents(event => {
    if (event.type !== 'write' || disposed || document.visibilityState !== 'visible') return
    refreshDiary ||= event.source === 'harness' || event.operationId === 'diary.annotations.change' || event.operationId === 'diary.revise'
    clearTimeout(liveTimer)
    liveTimer = setTimeout(() => {
      void refreshFromLive(refreshDiary)
      refreshDiary = false
    }, 220)
  })
})

onBeforeUnmount(() => {
  disposed = true
  clearTimeout(liveTimer)
  unsubscribeLiveEvents?.()
  STUDIO_SHELL.mobileChromeMode = 'tabs'
})
</script>

<template>
  <DefineRelations>
    <Button
      v-if="RECORDS.loaded"
      type="button"
      :variant="desktop ? 'outline' : 'ghost'"
      size="sm"
      :aria-expanded="relationsOpen"
      aria-label="关联与线索"
      class="min-h-11 min-w-11 rounded-full px-2.5 text-row md:min-h-8 md:rounded-lg md:px-3 md:text-ui"
      :class="relationsOpen ? 'border-accent-brand/40 bg-accent-brand-soft text-accent-brand' : ''"
      @click="relationsOpen = !relationsOpen"
    >
      <Sparkles v-if="suggestedCount > 0" class="size-3.5 text-accent-brand" aria-hidden="true" />
      <Link2 v-else class="size-4" aria-hidden="true" />
      <span v-if="desktop">关联与线索</span>
      <span v-if="relationTotalCount > 0" class="hidden rounded-full bg-chip px-1.5 text-cap font-semibold tabular-nums text-ink sm:inline">
        {{ relationTotalCount }}
      </span>
    </Button>
  </DefineRelations>
  <DefineProperties>
    <div class="flex flex-wrap items-center gap-2 md:border-b md:border-line md:pb-3">
      <LastEditor v-if="desktop && RECORDS.loaded" kind="diary" :id="RECORDS.loaded.noteId" :revision="RECORDS.loaded.revision" compact />

      <div class="flex w-full items-center gap-3 md:w-auto">
        <label for="record-date" class="shrink-0 text-row text-ink-2 md:sr-only">日期</label>
        <Input
          id="record-date"
          :model-value="RECORDS.diaryDate"
          :readonly="RECORDS.readonly"
          placeholder="填写日期"
          class="h-11 flex-1 rounded-lg md:w-32 md:flex-auto border-transparent bg-chip/65 px-2.5 text-base text-ink-2 shadow-none transition-colors hover:border-line focus-visible:border-input focus-visible:bg-paper sm:h-7 sm:text-meta"
          @update:model-value="editRecordDraft({ diaryDate: String($event) })"
        />
      </div>

      <DropdownMenu v-if="!RECORDS.readonly" :modal="false">
        <DropdownMenuTrigger as-child>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="设置记录归属作品"
            :disabled="RECORDS.organizing"
            class="min-h-11 max-w-full rounded-lg bg-side/70 px-2.5 text-meta font-normal text-ink-2 sm:min-h-7"
          >
            <FolderTree class="size-3.5 text-ink-3" aria-hidden="true" />
            <span class="truncate">归属：{{ currentRecordScopeLabel }}</span>
            <ChevronDown class="size-3 text-ink-3" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="w-56 rounded-xl bg-paper">
          <DropdownMenuRadioGroup
            :model-value="activeRecordProjectId"
            aria-label="选择归属作品"
            @update:model-value="onChangeRecordProject(String($event))"
          >
            <DropdownMenuRadioItem value="">通用脑洞池（不绑作品）</DropdownMenuRadioItem>
            <DropdownMenuRadioItem v-for="project in LIBRARY.projects" :key="project.projectId" :value="project.projectId">
              {{ project.title }}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <span v-else-if="activeRecordProjectId" class="rounded-lg bg-chip px-2.5 py-0.5 text-meta text-ink-2">
        归属：{{ currentRecordScopeLabel }}
      </span>

      <template v-for="tag in activeRecordTags" :key="tag">
        <Button
          v-if="!RECORDS.readonly"
          type="button"
          variant="ghost"
          size="sm"
          :aria-label="`移除标签：${tag}`"
          title="点击移除标签"
          :disabled="RECORDS.organizing"
          class="min-h-11 max-w-full rounded-lg bg-accent-brand-soft/60 px-2.5 text-meta font-medium text-accent-brand hover:bg-accent-brand-soft sm:min-h-7"
          @click="removeTag(tag)"
        >
          <span class="truncate">#{{ tag }}</span>
          <X class="size-3 opacity-75" aria-hidden="true" />
        </Button>
        <span v-else class="rounded-lg bg-chip px-2.5 py-0.5 text-meta text-ink-2">#{{ tag }}</span>
      </template>

      <form v-if="tagInputOpen && !RECORDS.readonly" class="inline-flex max-w-full items-center gap-1" @submit.prevent="addTag">
        <Input
          v-model="tagDraft"
          maxlength="40"
          aria-label="输入标签名"
          placeholder="输入标签后回车"
          class="min-h-11 w-36 min-w-0 rounded-lg bg-side px-2.5 text-base sm:min-h-7 sm:text-meta"
        />
        <Button type="submit" size="sm" class="min-h-11 rounded-lg px-3 text-meta sm:min-h-7" :disabled="!tagDraft.trim() || RECORDS.organizing">
          添加
        </Button>
        <Button type="button" variant="ghost" size="sm" aria-label="取消添加标签" class="min-h-11 rounded-lg px-2 text-meta sm:min-h-7" @click="tagInputOpen = false; tagDraft = ''">
          取消
        </Button>
      </form>
      <Button
        v-else-if="!RECORDS.readonly"
        type="button"
        variant="ghost"
        size="sm"
        class="min-h-11 rounded-lg px-2 text-meta text-ink-3 hover:text-ink sm:min-h-7"
        @click="tagInputOpen = true"
      >
        <Plus class="size-3.5" aria-hidden="true" />标签
      </Button>

      <Button
        v-for="cluster in RECORDS.related?.clusters ?? []"
        :key="cluster.clusterId"
        type="button"
        variant="ghost"
        size="sm"
        class="min-h-11 max-w-full rounded-lg bg-chip px-2.5 text-meta text-ink-2 hover:text-ink sm:min-h-7"
        @click="detailsOpen = false; relationsOpen = true"
      >
        <Layers class="size-3.5 text-ink-3" aria-hidden="true" /><span class="truncate">{{ cluster.title }}</span>
      </Button>
    </div>

    <p v-if="RECORDS.organizeError" role="alert" class="text-meta text-brand">{{ RECORDS.organizeError }}</p>
  </DefineProperties>
  <div data-records-page class="mobile-stack-host flex min-h-0 flex-1 overflow-hidden bg-paper text-ink">
    <!-- 左侧碎片工作室筛选、故事团与列表 -->
    <aside
      v-if="desktop"
      aria-label="记录列表"
      :aria-busy="RECORDS.listState === 'loading'"
      class="mobile-stack-list flex h-full w-full flex-col bg-paper md:w-64 md:flex-none md:border-r md:border-line md:bg-side lg:w-72"
    >
      <div class="flex flex-col gap-3 px-4 pb-1 pt-safe safe-top-base-3 md:gap-2 md:border-b md:border-line md:px-3 md:pb-3">
        <div class="flex items-center justify-between gap-2">
          <div class="flex min-w-0 items-center gap-1">
            <h1 class="truncate text-head font-semibold text-ink">{{ batch.selecting ? '选择记录' : '全部记录' }}</h1>
          </div>
          <div class="flex items-center gap-1">
            <Button v-if="batch.pending" variant="outline" size="sm" class="rounded-lg" @click="controller.show">核对上次操作</Button>
            <Button v-else variant="ghost" size="sm" class="min-h-11 rounded-lg px-2 text-meta text-ink-2 md:min-h-7" @click="controller.start">{{ batch.selecting ? '取消' : '多选' }}</Button>
            <Button v-if="batch.selecting" size="sm" class="min-h-11 rounded-lg sm:min-h-7" :disabled="!batch.notes.length" @click="controller.show">处理 {{ batch.notes.length }} 条</Button>
            <Button v-else-if="!batch.pending" type="button" size="sm" aria-label="新建记录" class="min-h-8 min-w-11 rounded-full px-2.5 text-meta" @click="navigate('/diaries/new')">
              <Plus class="size-5 md:size-3.5" aria-hidden="true" /><span class="hidden md:inline">新建记录</span>
            </Button>
          </div>
        </div>

        <p v-if="!batch.open && batch.message" role="status" class="text-meta text-ink-2">{{ batch.message }}</p>
        <p v-if="batch.notes.length === 50" class="text-meta text-ink-2">每批最多 50 条。</p>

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
          @update:model-value="setFilter($event)"
        />

        <div class="flex items-center gap-1.5">
          <div class="relative min-w-0 flex-1">
            <Search aria-hidden="true" class="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-ink-3 md:left-2.5 md:size-3.5" />
            <Input
              v-model="RECORDS.query"
              type="search"
              aria-label="筛选记录"
              placeholder="搜索记录…"
              class="min-h-11 rounded-full border-transparent bg-chip/75 pl-10 text-field shadow-none md:min-h-9 md:border-input md:bg-paper md:pl-8 md:text-meta"
            />
          </div>
          <DropdownMenu :modal="false">
            <DropdownMenuTrigger as-child>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="按归属范围筛选"
                class="min-h-11 max-w-28 shrink-0 justify-between gap-1 rounded-lg bg-paper px-2 text-cap font-normal sm:min-h-8"
              >
                <FolderTree class="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
                <span class="truncate">{{ scopeLabel }}</span>
                <ChevronDown class="size-3 shrink-0 text-ink-3" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-56 rounded-xl bg-paper">
              <DropdownMenuRadioGroup :model-value="RECORDS.scope" aria-label="记录归属筛选" @update:model-value="setScope(String($event))">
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
          <Button type="button" variant="outline" size="sm" @click="loadRecordMeta">重试加载分类</Button>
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
              @click="openClusterCreate(RECORDS.loaded?.noteId)"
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
              @click="selectCluster(cluster.clusterId)"
            >
              <span class="max-w-36 truncate">{{ cluster.title }}</span>
              <span class="shrink-0 opacity-70">{{ cluster.itemCount }}</span>
            </Button>
          </div>
          <div v-if="RECORDS.activeClusterId && RECORDS.activeClusterDetail" class="atelier-inset space-y-1.5 rounded-xl p-2.5">
            <p v-if="RECORDS.activeClusterDetail.summary" class="text-cap text-ink-2">
              {{ RECORDS.activeClusterDetail.summary }}
            </p>
            <Button v-if="RECORDS.activeClusterDetail.items.length" type="button" variant="outline" size="sm" class="min-h-11 sm:min-h-8" @click="copyCluster">
              <Copy aria-hidden="true" class="size-4" />{{ clusterCopied ? '已复制' : '复制整个故事团给 AI' }}
            </Button>
            <p v-if="clusterCopy" role="alert" class="max-h-44 select-all overflow-auto text-meta break-words whitespace-pre-wrap">{{ clusterCopy }}</p>
            <div class="flex flex-wrap items-center gap-1.5">
              <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-lg px-2.5 text-cap sm:min-h-7" @click="openClusterEdit">
                编辑故事团
              </Button>
              <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-lg px-2.5 text-cap text-ink-3 sm:min-h-7" @click="clearClusterFilter">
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
            @click="toggleTagFilter(item.tag)"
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
          <Button type="button" variant="outline" size="sm" @click="loadRecordList">重试</Button>
        </div>
        <p v-else-if="!filteredItems.length" class="px-3 py-6 text-ui text-ink-2">
          {{
            RECORDS.query.trim() || RECORDS.activeTag || RECORDS.activeClusterId || RECORDS.scope !== 'all'
              ? '当前筛选条件下没有匹配的碎片。'
              : RECORDS.filter === 'unused'
                ? '记录都已经编进故事了。'
                : RECORDS.filter === 'used'
                  ? '还没有已经编入故事的记录。'
                  : '还没有记录，写下一句话就能保存。'
          }}
        </p>
        <ul v-else role="list" class="divide-line max-md:divide-y md:space-y-1">
          <li v-for="item in filteredItems" :key="item.noteId">
            <Button v-if="batch.selecting" variant="ghost" type="button" :aria-pressed="ids.has(item.noteId)"
              :disabled="batch.notes.length >= 50 && !ids.has(item.noteId)"
              class="h-auto min-h-11 w-full min-w-0 justify-start rounded-none px-3 py-2.5 text-left aria-pressed:bg-accent-brand-soft aria-pressed:text-accent-brand"
              @click="controller.toggle(item)">
              <span aria-hidden="true">{{ ids.has(item.noteId) ? '✓' : '○' }}</span>
              <span class="min-w-0">
                <span class="block truncate text-row">{{ item.title }}</span>
                <span class="block truncate text-excerpt text-ink-2">{{ item.body }}</span>
              </span>
            </Button>
            <a v-else
              :href="`/diaries/${encodeURIComponent(item.noteId)}`"
              class="block min-h-11 px-2 py-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-ring max-md:border-l-2 md:rounded-xl md:px-3 md:py-3"
              :aria-current="props.id === item.noteId ? 'page' : undefined"
              :class="props.id === item.noteId ? 'border-l-accent-brand bg-accent-brand-soft/45 md:bg-accent-brand-soft' : 'border-l-transparent hover:bg-sel-paper/70 md:hover:bg-sel-side'"
              @click.prevent="openItem(item.noteId)"
            >
              <span v-if="!item.untitled || item.diaryDate" class="flex items-baseline justify-between gap-2 md:block">
                <span v-if="!item.untitled" class="block truncate text-head font-semibold text-ink md:text-ui md:font-medium">{{ item.title }}</span>
                <span v-if="item.diaryDate" class="block shrink-0 text-meta text-ink-3 md:mt-0.5 md:text-cap">{{ item.diaryDate }}</span>
              </span>
              <span v-if="item.body" class="mt-0.5 line-clamp-2 break-words"
                :class="item.untitled ? 'text-cmp text-ink md:text-ui' : 'text-row text-ink-2 md:mt-1 md:text-excerpt'">{{ item.body }}</span>
              <span v-if="item.projectId || item.tags?.length" class="mt-1.5 flex flex-wrap gap-1">
                <span v-if="item.projectId" class="rounded-md bg-chip px-1.5 py-0.5 text-cap text-ink-2">
                  {{ projectNameById.get(item.projectId) ?? '作品' }}
                </span>
                <span v-for="t in (item.tags ?? []).slice(0, 3)" :key="t" class="rounded-md bg-accent-brand-soft/60 px-1.5 py-0.5 text-cap text-accent-brand">
                  #{{ t }}
                </span>
              </span>
            </a>
          </li>
        </ul>
      </div>
    </aside>

    <!-- 手机记录列表：搜索、筛选与按日期分组的简洁列表 -->
    <aside
      v-else
      aria-label="记录列表"
      :aria-busy="RECORDS.listState === 'loading'"
      class="mobile-stack-list flex h-full w-full flex-col bg-paper"
      :data-stack-inactive="showEditorOnMobile || undefined"
      :aria-hidden="showEditorOnMobile || undefined"
      :inert="showEditorOnMobile || undefined"
    >
      <header class="mobile-header flex-none" data-mobile-toolbar>
        <MobileMenuButton v-if="!batch.selecting && !batch.pending" />
        <Button
          v-else-if="batch.selecting"
          type="button"
          variant="ghost"
          size="sm"
          class="min-h-11 rounded-full px-3 text-row text-ink-2"
          @click="controller.start"
        >
          取消
        </Button>
        <h1 class="mobile-title">{{ batch.selecting ? '选择记录' : '记录' }}</h1>
        <div v-if="!batch.selecting && !batch.pending" class="mobile-pill">
          <Button type="button" variant="ghost" size="icon" aria-label="新建记录" @click="navigate('/diaries/new')">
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
              <DropdownMenuItem class="min-h-11 text-row" @select="openClusterCreate()"><Layers />新建故事团</DropdownMenuItem>
              <DropdownMenuItem class="min-h-11 text-row" @select="navigate('/research/find')"><BookOpenText />故事与典故</DropdownMenuItem>
              <DropdownMenuItem class="min-h-11 text-row" @select="openSearch()"><Search />全站搜索</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <Button
          v-else-if="batch.pending"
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
          :disabled="!batch.notes.length"
          @click="controller.show"
        >
          处理 {{ batch.notes.length }} 条
        </Button>
      </header>

      <p v-if="!batch.open && batch.message" role="status" class="flex-none px-4 pb-2 text-meta text-ink-2">{{ batch.message }}</p>
      <p v-if="batch.notes.length === 50" class="flex-none px-4 pb-2 text-meta text-ink-2">每批最多 50 条。</p>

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
          @click="filtersOpen = !filtersOpen"
        >
          <ListFilter class="size-5" aria-hidden="true" />
        </Button>
      </div>

      <Button
        v-if="!filtersOpen && filterSummary"
        type="button"
        variant="ghost"
        class="mx-4 mb-3 min-h-11 flex-none justify-start rounded-2xl bg-chip px-3 text-row font-normal text-ink-2"
        @click="filtersOpen = true"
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
          @update:model-value="setFilter($event)"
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
              <DropdownMenuRadioGroup :model-value="RECORDS.scope" aria-label="记录归属筛选" @update:model-value="setScope(String($event))">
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
            @click="clearFilters"
          >
            清除
          </Button>
        </div>

        <div v-if="RECORDS.metaError" role="alert" class="space-y-2 rounded-2xl bg-chip p-3 text-row text-ink-2">
          <p>故事团和标签加载失败。{{ RECORDS.metaError }}</p>
          <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full" @click="loadRecordMeta">重试加载分类</Button>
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
              @click="openClusterCreate(RECORDS.loaded?.noteId)"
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
              @click="selectCluster(cluster.clusterId)"
            >
              <span class="max-w-36 truncate">{{ cluster.title }}</span>
              <span class="shrink-0 text-meta text-ink-3">{{ cluster.itemCount }}</span>
            </Button>
          </div>
          <div v-if="RECORDS.activeClusterId && RECORDS.activeClusterDetail" class="space-y-2 rounded-2xl bg-chip p-3">
            <p v-if="RECORDS.activeClusterDetail.summary" class="text-meta text-ink-2">
              {{ RECORDS.activeClusterDetail.summary }}
            </p>
            <Button v-if="RECORDS.activeClusterDetail.items.length" type="button" variant="outline" size="sm" class="min-h-11 rounded-full" @click="copyCluster">
              <Copy aria-hidden="true" class="size-4" />{{ clusterCopied ? '已复制' : '复制故事团给 AI' }}
            </Button>
            <p v-if="clusterCopy" role="alert" class="max-h-44 select-all overflow-auto text-meta break-words whitespace-pre-wrap">{{ clusterCopy }}</p>
            <div class="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full px-3" @click="openClusterEdit">编辑故事团</Button>
              <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-full px-3 text-ink-3" @click="clearClusterFilter">退出筛选</Button>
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
              @click="toggleTagFilter(item.tag)"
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
          <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full" @click="loadRecordList">重试</Button>
        </div>
        <p v-else-if="!filteredItems.length" class="py-10 text-center text-row text-ink-3">{{ emptyListText }}</p>
        <template v-else>
          <section v-for="group in mobileGroups" :key="group.label" :aria-label="group.label">
            <h2 class="mobile-section px-1 pt-5 pb-1.5">{{ group.label }}</h2>
            <ul role="list" class="overflow-hidden rounded-2xl bg-side/65 ios-list [--ios-divider-inset:1rem]">
              <li v-for="item in group.items" :key="item.noteId">
              <Button
                v-if="batch.selecting"
                variant="ghost"
                type="button"
                :aria-pressed="ids.has(item.noteId)"
                :disabled="batch.notes.length >= 50 && !ids.has(item.noteId)"
                class="h-auto min-h-14 w-full min-w-0 justify-start gap-3 rounded-none px-3.5 py-3 text-left transition active:bg-chip aria-pressed:bg-accent-brand-soft/45 aria-pressed:text-ink"
                @click="controller.toggle(item)"
              >
                <span
                  class="flex size-5 shrink-0 items-center justify-center rounded-full"
                  :class="ids.has(item.noteId) ? 'bg-accent-brand text-accent-brand-ink' : 'border border-input'"
                  aria-hidden="true"
                >
                  <Check v-if="ids.has(item.noteId)" class="size-3.5 stroke-[2.5]" />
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
                :aria-current="props.id === item.noteId ? 'page' : undefined"
                @click.prevent="openItem(item.noteId)"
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

    <!-- 右侧记录详情/无缝全幅纸面编辑区 -->
    <main
      ref="recordScroll"
      aria-label="记录内容"
      class="mobile-stack-detail mobile-record-detail scroll-sth flex min-w-0 flex-1 scroll-py-16 flex-col overflow-y-auto bg-paper max-md:overscroll-contain md:scroll-py-0"
      :data-stack-inactive="(!desktop && !showEditorOnMobile) || undefined"
      :aria-hidden="(!desktop && !showEditorOnMobile) || undefined"
      :inert="(!desktop && !showEditorOnMobile) || undefined"
      @keydown="onEditorKeydown"
    >
      <header
        v-if="!desktop && showEditorOnMobile"
        ref="header"
        data-record-header
        class="mobile-header sticky top-0 z-20 flex-none bg-paper"
      >
        <MobileBackButton fallback="/diaries" />
        <h1 class="mobile-title">{{ props.id === 'new' ? '新记录' : '记录' }}</h1>
        <div v-if="RECORDS.detailState === 'ready'" class="mobile-pill">
          <Button
            v-if="mobileCanSave"
            type="button"
            variant="ghost"
            size="sm"
            class="min-h-11 rounded-full px-3 text-row text-accent-brand"
            :disabled="RECORDS.write.saving || !RECORDS.body.trim()"
            data-record-status
            @click="handleSave"
          >
            {{ RECORDS.write.saving ? '保存中' : RECORDS.write.uncertain ? '核对' : '保存' }}
          </Button>
          <span v-else role="status" data-record-status
            class="max-w-16 truncate pl-2.5 text-meta text-ink-3 sm:max-w-36"
            :class="RECORDS.write.conflict && 'text-brand'" :title="saveStatusText">
            {{ RECORDS.write.conflict ? '版本冲突' : RECORDS.readonly ? '只读' : saveStatusText }}
          </span>
          <Button
            data-more
            type="button"
            variant="ghost"
            size="icon"
            aria-label="记录更多操作"
            aria-haspopup="dialog"
            :aria-expanded="detailsOpen"
            @click="detailsOpen = true"
          >
            <MoreHorizontal class="size-5" aria-hidden="true" />
          </Button>
        </div>
      </header>

      <div
        class="mx-auto flex w-full max-w-4xl flex-col"
        :class="desktop ? 'min-h-full flex-auto px-5 sm:px-8 md:py-8 lg:px-12' : 'min-h-0 flex-1 px-4 pb-0 pt-3'"
      >
        <div
          v-if="desktop"
          ref="header"
          data-record-header
          class="mb-4 flex flex-none items-center justify-between gap-2 border-b border-line pb-2.5"
        >
          <div class="flex min-w-0 items-center gap-2">
            <span class="truncate text-meta" :class="dirty ? 'font-medium text-accent-brand' : 'text-ink-3'" data-record-status>{{ saveStatusText }}</span>
          </div>
          <div v-if="RECORDS.detailState === 'ready'" class="flex shrink-0 items-center gap-1">
            <Button
              v-if="!RECORDS.readonly && !RECORDS.write.conflict && (dirty || RECORDS.write.uncertain)"
              type="button"
              variant="default"
              size="sm"
              class="min-h-8 rounded-lg px-3"
              :disabled="RECORDS.write.saving || !RECORDS.body.trim()"
              @click="handleSave"
            >
              <Save class="size-3.5" aria-hidden="true" />{{ RECORDS.write.saving ? '正在保存…' : RECORDS.write.uncertain ? '核对保存' : '保存' }}
            </Button>
            <Button
              v-if="RECORDS.loaded"
              type="button"
              variant="outline"
              size="sm"
              aria-label="复制给 AI 的指令"
              class="min-h-8 rounded-lg px-3"
              @click="copyPrompt"
            >
              <Transition name="icon-pop" mode="out-in">
                <Check v-if="copied" key="copied" class="size-3.5 text-accent-brand" aria-hidden="true" />
                <Copy v-else key="copy" class="size-3.5" aria-hidden="true" />
              </Transition>
              <span>{{ copied ? '已复制' : '交给 AI' }}</span>
            </Button>
            <DocumentExport v-if="RECORDS.loaded" compact :target="exportTarget" :dirty="dirty" />
            <RelationsButton />
          </div>
        </div>

        <div v-if="desktop && copyFallback" role="alert" class="mb-4 space-y-1 rounded-xl border border-line bg-side p-3">
          <p class="text-meta text-brand">无法写入剪贴板，请手动复制：</p>
          <p class="select-all whitespace-pre-wrap break-words text-meta text-ink-2">{{ copyFallback }}</p>
        </div>

        <div v-if="!props.id" class="my-auto space-y-3 py-12 text-center">
          <h2 class="text-head font-semibold text-ink">随手记一笔，或者从左侧选一条记录</h2>
          <p class="text-ui text-ink-2">标题、日期、作品归属都可以留空；打开右上方「关联与线索」可随时把零散片段串起来。</p>
          <Button type="button" class="min-h-11 rounded-lg px-5 sm:min-h-9" @click="navigate('/diaries/new')">
            <Plus class="size-4" aria-hidden="true" />新建记录
          </Button>
        </div>

        <p v-else-if="RECORDS.detailState === 'loading'" role="status" class="py-8 text-ui text-ink-3">正在读取记录…</p>

        <div v-else-if="RECORDS.detailState === 'missing'" class="space-y-4 rounded-xl border border-line bg-paper p-5">
          <h2 class="text-head font-semibold text-ink">没有找到这条记录</h2>
          <p class="text-ui text-ink-2">{{ RECORDS.detailError }}</p>
          <Button variant="outline" @click="navigate('/diaries')">回到全部记录</Button>
        </div>

        <div v-else-if="RECORDS.detailState === 'error'" role="alert" class="space-y-3 rounded-xl border border-line p-5">
          <p class="text-ui text-brand">{{ RECORDS.detailError }}</p>
          <Button variant="outline" @click="openRecord(props.id, props.revision)">重新读取</Button>
        </div>

        <template v-else-if="RECORDS.detailState === 'ready'">
          <div v-if="RECORDS.readonly && RECORDS.loaded" class="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-side px-4 py-2.5">
            <p class="text-ui text-ink-2">正在查看历史修订 {{ RECORDS.loaded.revision }}（只读）。</p>
            <Button type="button" variant="outline" size="sm" class="min-h-11 sm:min-h-8" @click="navigate(`/diaries/${encodeURIComponent(RECORDS.loaded.noteId)}`)">
              查看最新版
            </Button>
          </div>

          <div v-if="RECORDS.write.conflict" role="alert" class="mb-4 space-y-3 rounded-xl border border-brand/50 bg-side p-4">
            <p class="text-ui font-medium text-brand">记录已在别处更新{{ RECORDS.write.latest ? `到修订 ${RECORDS.write.latest.revision}` : '' }}。你的修改还留在这里：</p>
            <div v-if="RECORDS.write.latest" class="max-h-40 overflow-y-auto rounded-lg border border-line bg-paper p-3 text-ui whitespace-pre-wrap text-ink-2" aria-label="最新正文，只读">{{ RECORDS.write.latest.body }}</div>
            <div class="flex flex-wrap gap-2">
              <Button v-if="RECORDS.write.latest" type="button" variant="outline" size="sm" class="min-h-11 sm:min-h-9" @click="resolveConflictUseServer">改用最新版本</Button>
              <Button v-if="RECORDS.write.latest" type="button" size="sm" class="min-h-11 sm:min-h-9" @click="resolveConflictKeepMine">用我的内容覆盖</Button>
              <Button v-else type="button" variant="outline" size="sm" class="min-h-11 sm:min-h-9" :disabled="RECORDS.write.readingLatest" @click="reloadConflictRecord">{{ RECORDS.write.readingLatest ? '读取中…' : '重新读取最新版本' }}</Button>
            </div>
          </div>

          <p v-else-if="RECORDS.write.error" role="alert" class="mb-4 text-ui text-brand">{{ RECORDS.write.error }}</p>

          <div class="flex min-h-0 flex-1 flex-col gap-3">
            <div v-if="desktop || RECORDS.title || titleFocused">
              <label for="record-title" class="sr-only">记录标题（可选）</label>
              <Input
                id="record-title"
                @focus="titleFocused = true" @blur="titleFocused = false"
                :model-value="RECORDS.title"
                :readonly="RECORDS.readonly"
                placeholder="标题（可选）"
                class="h-auto min-h-11 border-0 bg-transparent px-0 text-title font-semibold shadow-none focus-visible:ring-0"
                @update:model-value="editRecordDraft({ title: String($event) })"
              />
            </div>

            <RecordProperties v-if="desktop" />

            <RecordBody :key="bodySession" ref="bodyRef" :annotation="props.annotation" :desktop="desktop">
              <RelationsButton v-if="!desktop" />
            </RecordBody>
          </div>

          <DiaryBacklinks v-if="desktop && RECORDS.loaded" :refresh="backlinkRefresh" :project-id="RECORDS.loaded.projectId" :note-id="RECORDS.loaded.noteId" :revision="RECORDS.loaded.revision" />
          <RecordSheet v-if="!desktop && detailsOpen" title="记录详情" close-label="关闭记录详情" @close="closeDetails" @keydown="onEditorKeydown">
            <div class="space-y-3">
              <label class="flex items-center gap-3 text-row text-ink-2">
                <span class="shrink-0">标题</span>
                <Input :model-value="RECORDS.title" :readonly="RECORDS.readonly" placeholder="添加标题"
                  class="border-transparent bg-chip/65 text-ink" @update:model-value="editRecordDraft({ title: String($event) })" />
              </label>
              <RecordProperties />
            </div>
            <div v-if="RECORDS.loaded" class="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
              <Button variant="ghost" class="min-h-11" @click="copyPrompt">
                <Copy aria-hidden="true" />{{ copied ? '已复制指令' : '交给 AI' }}
              </Button>
              <DocumentExport :target="exportTarget" :dirty="dirty" />
              <p v-if="copyFallback" class="w-full select-all text-ui break-words whitespace-pre-wrap text-ink-2">{{ copyFallback }}</p>
            </div>
            <div v-if="RECORDS.loaded" class="mt-4 flex flex-wrap items-center justify-between gap-2 text-meta text-ink-2">
              <LastEditor kind="diary" :id="RECORDS.loaded.noteId" :revision="RECORDS.loaded.revision" compact />
              <span>修订 {{ RECORDS.loaded.revision }}</span>
            </div>
            <DiaryBacklinks class="mt-4" v-if="RECORDS.loaded" :refresh="backlinkRefresh" :project-id="RECORDS.loaded.projectId" :note-id="RECORDS.loaded.noteId" :revision="RECORDS.loaded.revision" />
          </RecordSheet>
        </template>
      </div>
    </main>

    <RecordRelationsDrawer
      v-if="RECORDS.loaded"
      :open="relationsOpen"
      :note="RECORDS.loaded"
      @close="relationsOpen = false"
      @open-create-cluster="openClusterCreate(RECORDS.loaded?.noteId)"
      @select-cluster="selectCluster($event)"
    />

    <BatchDialog :controller="controller" />
    <RecordClusterDialog
      v-model:open="clusterDialogOpen"
      :cluster="editingCluster"
      :initial-note-id="clusterInitialNoteId"
      :default-project-id="defaultClusterProjectId"
      @saved="onClusterSaved"
    />
  </div>
</template>

<style scoped>
@media (max-width: 63.999rem) {
  .mobile-record-detail {
    scroll-padding-bottom: calc(var(--spacing) * 20);
  }

  .mobile-record-detail > .mobile-header {
    position: sticky;
    top: 0;
  }

  .mobile-record-detail :deep([data-annotation-toolbar]) {
    margin-right: calc(var(--spacing) * -4);
    margin-left: calc(var(--spacing) * -4);
    padding: calc(var(--spacing) * 2) var(--spacing) 0;
    background-color: var(--paper);
  }

  .mobile-record-detail :deep([data-annotation-toolbar] > div) {
    margin-bottom: calc(var(--spacing) * 3);
  }

  .mobile-record-detail :deep([data-annotation-detail]) {
    padding-bottom: calc(var(--spacing) * 3);
  }
}
</style>
