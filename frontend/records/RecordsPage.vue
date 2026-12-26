<script setup lang="ts">
// 碎片工作室与全部记录页（/diaries、/diaries/new、/diaries/:id、/diaries/:id?revision=N）。
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createReusableTemplate, useMediaQuery } from '@vueuse/core'
import {
  CheckIcon as Check,
  NotebookIcon,
  ArrowRightIcon,
  DocumentDuplicateIcon as Copy,
  LinkIcon as Link2,
  EllipsisHorizontalIcon as MoreHorizontal,
  PlusIcon as Plus,
  ArrowDownOnSquareIcon as Save,
  SparklesIcon as Sparkles,
} from '@/components/icons'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { callOperation } from '../api/invoke'
import { subscribeLiveEvents } from '../api/live-events'
import type { Diary } from '../api/types'
import DocumentExport from '../export/DocumentExport.vue'
import { LIBRARY, loadLibrary } from '../library/library'
import { dayLabel } from '../lib/time'
import { useMobilePanel, useRouter } from '../navigation/context'
import DiaryBacklinks from '../writing/DiaryBacklinks.vue'
import LastEditor from '../writing/LastEditor.vue'
import MobileDocumentTitle from '../writing/MobileDocumentTitle.vue'
import MobileBackButton from '../layouts/MobileBackButton.vue'
import { useVisit } from '../layouts/visits'
import { useRecordBatch } from './batch'
import BatchDialog from './BatchDialog.vue'
import { recordPrompt } from './prompt'
import RecordBody from './RecordBody.vue'
import RecordClusterDialog from './RecordClusterDialog.vue'
import RecordPropertiesBar from './RecordPropertiesBar.vue'
import RecordRelationsDrawer from './RecordRelationsDrawer.vue'
import RecordSheet from './RecordSheet.vue'
import RecordsListMobile from './RecordsListMobile.vue'
import RecordsSidebarDesktop from './RecordsSidebarDesktop.vue'
import {
  RECORDS,
  acceptRecordRefresh,
  editRecordDraft,
  flushRecord,
  isRecordDirty,
  loadRecordList,
  loadRecordMeta,
  loadRelated,
  openRecord,
  organizeCurrentRecord,
  registerRecordAutoCreated,
  reloadConflictRecord,
  resolveConflictKeepMine,
  resolveConflictUseServer,
  saveCurrentRecord,
  type ClusterDetail,
} from './store'

const props = defineProps<{ id?: string; revision?: number; annotation?: string }>()
const { navigate, openSearch, replace: replaceRoute, navDirection, skipNextTransition } = useRouter()
const desktop = useMediaQuery('(min-width: 64rem)')
const [DefineRelations, RelationsButton] = createReusableTemplate()
const [DefineRecordEditor, RecordEditorPane] = createReusableTemplate()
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
const copied = ref(false)
const copyFallback = ref('')
const relationsOpen = ref(false)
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

const previewRecord = computed(() => filteredItems.value[0])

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

const emptyListText = computed(() =>
  RECORDS.query.trim() || RECORDS.activeTag || RECORDS.activeClusterId || RECORDS.scope !== 'all'
    ? '没有符合条件的记录。'
    : RECORDS.filter === 'unused'
      ? '记录都已经编进故事了。'
      : RECORDS.filter === 'used'
        ? '还没有编入故事的记录。'
        : '还没有记录，写下一句话就能保存。',
)

const dirty = computed(() => isRecordDirty())
const mobileCanSave = computed(() =>
  !RECORDS.readonly && !RECORDS.write.conflict && (dirty.value || RECORDS.write.uncertain),
)
const propertyResetKey = computed(() => `${props.id ?? ''}:${props.revision ?? ''}`)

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
const mobileTransition = computed(() => {
  if (skipNextTransition.value) return ''
  return navDirection.value === 'pop' ? 'nav-pop' : 'nav-push'
})
function onBeforeLeave(el: Element) {
  if (el instanceof HTMLElement) {
    el.inert = true
    el.setAttribute('aria-hidden', 'true')
  }
}
function onEnter(el: Element) {
  if (el instanceof HTMLElement) {
    el.inert = false
    el.removeAttribute('aria-hidden')
  }
}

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

async function addTag(next: string) {
  const existing = activeRecordTags.value
  const merged = existing.some(t => t.toLocaleLowerCase() === next.toLocaleLowerCase()) ? existing : [...existing, next]
  await organizeCurrentRecord({ tags: merged })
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
    if (!desktop.value && !id && previous?.[0]) {
      relationsOpen.value = false
      return
    }
    titleFocused.value = false
    bodySession.value++
    copied.value = false
    copyFallback.value = ''
    if (!id || id === 'new') relationsOpen.value = false
    void openRecord(id, rev)
  },
  { immediate: true },
)

function onMobileAfterLeave() {
  if (!desktop.value && !props.id && RECORDS.currentKey) {
    void openRecord(undefined, undefined)
  }
}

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
  registerRecordAutoCreated(createdId => {
    if (!disposed && props.id === 'new') replaceRoute(`/diaries/${encodeURIComponent(createdId)}`)
  })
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
  registerRecordAutoCreated(undefined)
  void flushRecord()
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

  <DefineRecordEditor>
    <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-reading-paper md:bg-paper" @keydown="onEditorKeydown">
      <header
        v-if="!desktop"
        ref="header"
        data-record-header
        class="mobile-header flex-none bg-reading-paper"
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
          <span v-else-if="props.id !== 'new' || RECORDS.write.conflict || RECORDS.readonly" role="status" data-record-status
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
      <main
        ref="recordScroll"
        aria-label="记录内容"
        class="mobile-record-detail scroll-sth flex min-h-0 min-w-0 flex-1 scroll-py-16 flex-col overflow-y-auto bg-reading-paper max-md:overscroll-y-contain md:scroll-py-0 md:bg-paper"
      >

      <div
        class="mx-auto flex w-full flex-col"
        :class="desktop ? 'min-h-full max-w-[calc(var(--reader-width)+6rem)] flex-auto px-6 md:py-7 lg:px-12' : 'min-h-0 flex-1 px-[var(--record-inset)] pt-3'"
      >
        <div
          v-if="desktop && props.id"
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

        <template v-if="!props.id && desktop">
          <article v-if="previewRecord" aria-label="记录预览" class="space-y-5">
            <div class="flex min-w-0 items-center gap-3 border-b border-line pb-3 text-ui text-ink-2">
              <span class="shrink-0">记录预览</span>
              <span v-if="previewRecord.projectId" class="truncate">{{ projectNameById.get(previewRecord.projectId) }}</span>
              <Button type="button" variant="default" class="ml-auto" @click="openItem(previewRecord.noteId)">
                打开记录 <ArrowRightIcon aria-hidden="true" />
              </Button>
            </div>
            <h2 v-if="previewRecord.title && !previewRecord.untitled" class="text-title font-semibold text-balance [overflow-wrap:anywhere]">
              {{ previewRecord.title }}
            </h2>
            <p class="line-clamp-[12] text-[length:var(--reader-size)] leading-[var(--reader-leading)] whitespace-pre-wrap [overflow-wrap:anywhere]">{{ previewRecord.body }}</p>
          </article>
          <p v-else-if="RECORDS.listState === 'loading'" role="status" class="my-auto text-center text-ui text-ink-2">正在读取记录…</p>
          <div v-else class="workspace-empty my-auto">
            <NotebookIcon aria-hidden="true" />
            <h2 class="text-head font-semibold text-ink">{{ RECORDS.listState === 'error' ? '无法读取记录' : emptyListText }}</h2>
            <Button v-if="RECORDS.query" type="button" variant="outline" @click="RECORDS.query = ''">清除搜索</Button>
            <Button v-else-if="filterSummary || RECORDS.filter !== 'all'" type="button" variant="outline" @click="clearFilters">查看全部记录</Button>
            <Button v-else type="button" variant="default" @click="navigate('/diaries/new')">
              <Plus aria-hidden="true" />新建记录
            </Button>
          </div>
        </template>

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
              <component
                :is="desktop ? Input : MobileDocumentTitle"
                id="record-title"
                @focus="titleFocused = true" @blur="titleFocused = false"
                :model-value="RECORDS.title"
                :readonly="RECORDS.readonly"
                placeholder="标题（可选）"
                :class="desktop ? 'h-auto min-h-11 border-0 bg-transparent px-0 text-title font-semibold shadow-none focus-visible:ring-0' : undefined"
                @next="bodyRef?.focusStart()"
                @update:model-value="editRecordDraft({ title: String($event) })"
              />
            </div>

            <RecordPropertiesBar
              v-if="desktop"
              desktop
              :active-record-project-id="activeRecordProjectId"
              :active-record-tags="activeRecordTags"
              :current-record-scope-label="currentRecordScopeLabel"
              :reset-key="propertyResetKey"
              @change-project="onChangeRecordProject"
              @add-tag="addTag"
              @remove-tag="removeTag"
              @open-relations="detailsOpen = false; relationsOpen = true"
            />

            <RecordBody :key="bodySession" ref="bodyRef" :annotation="props.annotation" :desktop="desktop">
              <RelationsButton v-if="!desktop" />
            </RecordBody>
          </div>

          <DiaryBacklinks v-if="desktop && RECORDS.loaded" :refresh="backlinkRefresh" :project-id="RECORDS.loaded.projectId" :note-id="RECORDS.loaded.noteId" :revision="RECORDS.loaded.revision" />
          <RecordSheet v-if="!desktop && detailsOpen" title="记录详情" close-label="关闭记录详情" @close="closeDetails" @keydown="onEditorKeydown">
            <div class="space-y-3">
              <label class="flex items-start gap-3 text-row text-ink-2">
                <span class="flex min-h-11 shrink-0 items-center">标题</span>
                <span class="min-w-0 flex-1 rounded-lg bg-chip/65 px-2.5 focus-within:ring-2 focus-within:ring-ring/35">
                  <MobileDocumentTitle compact :model-value="RECORDS.title" :readonly="RECORDS.readonly" placeholder="添加标题"
                    @update:model-value="editRecordDraft({ title: $event })" />
                </span>
              </label>
              <RecordPropertiesBar
                :desktop="false"
                :active-record-project-id="activeRecordProjectId"
                :active-record-tags="activeRecordTags"
                :current-record-scope-label="currentRecordScopeLabel"
                :reset-key="propertyResetKey"
                @change-project="onChangeRecordProject"
                @add-tag="addTag"
                @remove-tag="removeTag"
                @open-relations="detailsOpen = false; relationsOpen = true"
              />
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
    </div>
  </DefineRecordEditor>

  <div data-records-page class="flex min-h-0 flex-1 overflow-hidden bg-paper text-ink">
    <template v-if="desktop">
      <RecordsSidebarDesktop
        :active-id="props.id"
        :project-name-by-id="projectNameById"
        :scope-label="scopeLabel"
        :filtered-items="filteredItems"
        :empty-list-text="emptyListText"
        :controller="controller"
        :cluster-copied="clusterCopied"
        :cluster-copy="clusterCopy"
        @navigate="navigate"
        @open-item="openItem"
        @set-filter="setFilter"
        @set-scope="setScope"
        @select-cluster="selectCluster"
        @open-cluster-create="openClusterCreate"
        @open-cluster-edit="openClusterEdit"
        @clear-cluster-filter="clearClusterFilter"
        @copy-cluster="copyCluster"
        @toggle-tag-filter="toggleTagFilter"
        @reload-meta="loadRecordMeta"
        @reload-list="loadRecordList"
      />
      <RecordEditorPane />
    </template>
    <div v-else class="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <Transition :name="mobileTransition" @before-leave="onBeforeLeave" @enter="onEnter" @after-leave="onMobileAfterLeave">
        <RecordsListMobile
          v-if="!showEditorOnMobile"
          key="records-list"
          v-model:filters-open="filtersOpen"
          :active-id="props.id"
          :show-editor-on-mobile="showEditorOnMobile"
          :project-name-by-id="projectNameById"
          :scope-label="scopeLabel"
          :filter-summary="filterSummary"
          :filtered-items="filteredItems"
          :mobile-groups="mobileGroups"
          :empty-list-text="emptyListText"
          :controller="controller"
          :cluster-copied="clusterCopied"
          :cluster-copy="clusterCopy"
          @navigate="navigate"
          @open-search="openSearch"
          @open-item="openItem"
          @set-filter="setFilter"
          @set-scope="setScope"
          @clear-filters="clearFilters"
          @select-cluster="selectCluster"
          @open-cluster-create="openClusterCreate"
          @open-cluster-edit="openClusterEdit"
          @clear-cluster-filter="clearClusterFilter"
          @copy-cluster="copyCluster"
          @toggle-tag-filter="toggleTagFilter"
          @reload-meta="loadRecordMeta"
          @reload-list="loadRecordList"
        />
        <RecordEditorPane v-else key="records-editor" />
      </Transition>
    </div>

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
    --record-inset: max(1rem, (100vw - var(--reader-width)) / 2);
    scroll-padding-bottom: calc(var(--spacing) * 20);
  }

  .mobile-record-detail :deep([data-annotation-toolbar]) {
    margin-inline: calc(-1 * var(--record-inset));
    padding: 0.5rem calc(var(--record-inset) - 0.25rem) max(0.5rem, env(safe-area-inset-bottom, 0px));
    background-color: var(--reading-paper);
    border-top: 1px solid var(--line);
  }

  :root[data-mobile-keyboard="open"] .mobile-record-detail :deep([data-annotation-toolbar]) {
    padding-bottom: calc(var(--spacing) * 1.5);
  }

  .mobile-record-detail :deep([data-annotation-detail]) {
    padding-bottom: max(0.75rem, env(safe-area-inset-bottom, 0px));
  }
}
</style>
