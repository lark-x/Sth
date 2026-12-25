<script setup lang="ts">
// 首页「今天」：桌面双栏工作台；手机端直出「继续写作 → 待我过目 → 未编入记录」并由底部触发栏打开上半区速记弹层。
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useSessionStorage } from '@vueuse/core'
import {
  ArrowRightIcon as ArrowRight,
  DocumentDuplicateIcon as Copy,
  CheckIcon as IconCheck,
  ChevronRightIcon as IconChevronRight,
  PlusIcon as IconPlus,
  MagnifyingGlassIcon as IconSearch,
} from '@/components/icons/solar'
import { ApiError, callOperation, describe, newStep, receipt, type OperationOutput, type PendingOp } from '../api/invoke'
import { mobileSync } from '../api/mobile-sync'
import { subscribeLiveEvents } from '../api/live-events'
import { getWorkspaceToday } from '../api/query-cache'
import type { ProvenanceState } from '../api/provenance-types'
import type { Diary } from '../api/types'
import { Button } from '../components/ui/button'
import { Textarea } from '../components/ui/textarea'
import MobileSettingsButton from '../layouts/MobileSettingsButton.vue'
import { rememberVisit, visits, visitHref } from '../layouts/visits'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { LIBRARY, loadLibrary } from '../library/library'
import { haptic } from '../lib/haptics'
import { readSnapshot, writeSnapshot } from '../lib/local-cache'
import { OFFLINE_NOTES, enqueueOfflineNote, flushOfflineNotes, removeOfflineNote } from '../lib/offline-notes'
import { noteListPreview } from '../lib/text-preview'
import { registerLeaveGuard } from '../navigation/guards'
import { useMobilePanel, useRouter } from '../navigation/context'
import { recordPrompt } from '../records/prompt'
import { workbenchHref } from '../router'
import BookCover from '../workbench/BookCover.vue'
import { resumeHref } from '../workbench/reading'
import TodayComposerSheet from './TodayComposerSheet.vue'
import TodayProjectsShelf, { formatMobileProgress, type ProjectProgressCounts } from './TodayProjectsShelf.vue'
import TodayReviewSection from './TodayReviewSection.vue'

const props = withDefaults(defineProps<{ activeConnections?: number }>(), { activeConnections: 0 })
const emit = defineEmits<{ openAiConnect: []; createProject: [] }>()
const { navigate, openSearch } = useRouter()

type LoadState = 'loading' | 'ready' | 'error'
type ReviewFilter = 'all' | 'unseen_ai' | 'discuss'
type Progress = ProjectProgressCounts
type TodayPayload = OperationOutput<'workspace.today'>

const nowDate = new Date()
const todayLabel = `${new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' }).format(nowDate)} · ${new Intl.DateTimeFormat('zh-CN', { weekday: 'long' }).format(nowDate)}`

let disposed = false
const tickets = { today: 0 }
let liveRefreshTimer: ReturnType<typeof setTimeout> | undefined
let unsubscribeLiveEvents: (() => void) | undefined

// ---- 速记 ----
const draft = useSessionStorage('sth.today.quick-note.v1', '')
const saving = ref(false)
const saveError = ref('')
const savedNotice = ref('')
const savedHref = ref('')
const composerOpen = useMobilePanel('quick-note')
const meta = reactive({ title: '', diaryDate: '', tags: '', projectId: '' })
let pending: PendingOp | undefined

function noteTags(value: string) {
  return [...new Set(value.split(/[,，\n]+/).map(tag => tag.trim()).filter(Boolean))]
}

const tagError = computed(() => {
  const tags = noteTags(meta.tags)
  if (tags.length > 20) return '标签最多可填 20 个'
  if (tags.some(tag => Array.from(tag).length > 40)) return '每个标签最多可填 40 字'
  return ''
})

function noteInput(body: string) {
  const input: {
    body: string
    title?: string
    diaryDate?: string
    projectId?: string
    tags?: string[]
  } = { body }
  const title = meta.title.trim()
  const diaryDate = meta.diaryDate.trim()
  const tags = noteTags(meta.tags)
  if (title) input.title = title
  if (diaryDate) input.diaryDate = diaryDate
  if (meta.projectId) input.projectId = meta.projectId
  if (tags.length) input.tags = tags
  return input
}

const noteInputKey = (input: object) => JSON.stringify(input)
const metaSummary = computed(() => {
  const parts: string[] = []
  if (meta.title.trim()) parts.push(meta.title.trim())
  if (meta.diaryDate) parts.push(meta.diaryDate)
  if (meta.projectId) parts.push(LIBRARY.projects.find(project => project.projectId === meta.projectId)?.title ?? '已关联作品')
  const tags = noteTags(meta.tags)
  if (tags.length) parts.push(tags.map(tag => `#${tag}`).join(' '))
  return parts.join(' · ')
})

const draftPreview = computed(() => draft.value.trim().replace(/\s+/g, ' '))
const offlineErrorEntry = computed(() => OFFLINE_NOTES.items.find(item => item.lastError))

function resetMeta() {
  meta.title = ''
  meta.diaryDate = ''
  meta.tags = ''
  meta.projectId = ''
}

function clearComposerDraft() {
  draft.value = ''
  resetMeta()
  saveError.value = ''
  pending = undefined
}

const unregisterDraft = registerLeaveGuard({
  id: 'today-note',
  isDirty: () => !!metaSummary.value || !!draft.value.trim() || saving.value || !!pending,
  discard: () => { draft.value = ''; resetMeta() },
})
onUnmounted(unregisterDraft)

function acceptNote(note: Diary, inputKey: string) {
  savedHref.value = note.href
  if (!STUDIO_SHELL.desktop) {
    rememberVisit({ kind: 'diary', id: note.noteId, title: note.title, projectId: note.projectId })
  }
  haptic('success')
  if (noteInputKey(noteInput(draft.value)) === inputKey) {
    draft.value = ''
    resetMeta()
    savedNotice.value = '已记下：' + note.title
    if (!STUDIO_SHELL.desktop && composerOpen.value) composerOpen.value = false
  } else {
    savedNotice.value = '已记下：' + note.title + ' · 当前改动仍保留'
  }
  void loadToday(true)
}

async function queueOffline(stepId: string, input: ReturnType<typeof noteInput>, inputKey: string) {
  await enqueueOfflineNote(stepId, input)
  pending = undefined
  if (disposed) return
  haptic('success')
  savedHref.value = ''
  saveError.value = ''
  if (noteInputKey(noteInput(draft.value)) === inputKey) {
    draft.value = ''
    resetMeta()
    savedNotice.value = '已暂存到本机离线队列，联网后自动提交。'
    if (!STUDIO_SHELL.desktop && composerOpen.value) composerOpen.value = false
  } else {
    savedNotice.value = '已暂存离线速记 · 当前改动仍保留'
  }
}

async function saveNote() {
  const input = noteInput(draft.value)
  if (saving.value || !input.body.trim()) return
  if (tagError.value) {
    if (!STUDIO_SHELL.desktop) composerOpen.value = true
    return
  }
  const inputKey = noteInputKey(input)
  saving.value = true
  saveError.value = ''
  const prior = pending
  const same = prior ? noteInputKey(prior.input) === inputKey : false
  const step: PendingOp = same && prior
    ? prior
    : { operationId: 'diary.create', stepId: newStep(), input }
  pending = step

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    try {
      await queueOffline(step.stepId, input, inputKey)
    } finally {
      if (!disposed) saving.value = false
    }
    return
  }

  try {
    if (prior) {
      const landed = await receipt<Diary>('diary.create', prior.stepId)
      if (landed) {
        pending = undefined
        if (disposed) return
        acceptNote(landed, noteInputKey(prior.input))
        return
      }
      if (!same) pending = { operationId: 'diary.create', stepId: step.stepId, input }
    }
    const saved = await callOperation('diary.create', input, { write: true, stepId: step.stepId })
    pending = undefined
    if (disposed) return
    acceptNote(saved, inputKey)
  } catch (error) {
    if (disposed) return
    const uncertain = error instanceof ApiError && error.kind === 'network'
    if (uncertain) {
      // Persist to the receipt-first offline queue so the note survives navigation/reloads.
      await queueOffline(step.stepId, input, inputKey)
      return
    }
    pending = undefined
    saveError.value = describe(error)
  } finally {
    if (!disposed) saving.value = false
  }
}

function onNoteKey(event: KeyboardEvent) {
  if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault()
    void saveNote()
  }
}

function retryOfflineNotes() {
  void flushOfflineNotes({ force: true, onSynced: () => { void loadToday(true) } })
}

// ---- 待我过目 / 记录 / 我的作品 ----
const review = reactive({
  state: 'loading' as LoadState,
  items: [] as ProvenanceState[],
  error: '',
  filter: 'all' as ReviewFilter,
  actionError: '',
})
const reviewingKeys = ref(new Set<string>())
const reviewKey = (item: ProvenanceState) => `${item.resourceKind}:${item.resourceId}`
const visibleReviewItems = computed(() =>
  review.filter === 'all' ? review.items : review.items.filter(item => item.reviewStatus === review.filter),
)

async function markReviewed(item: ProvenanceState) {
  const key = reviewKey(item)
  if (reviewingKeys.value.has(key)) return
  reviewingKeys.value.add(key)
  review.actionError = ''
  try {
    await callOperation(
      'provenance.review.set',
      {
        resourceKind: item.resourceKind,
        resourceId: item.resourceId,
        ...(item.projectId ? { projectId: item.projectId } : {}),
        status: 'reviewed',
      },
      { write: true },
    )
    if (disposed) return
    haptic('light')
    review.items = review.items.filter(entry => reviewKey(entry) !== key)
  } catch (error) {
    if (!disposed) review.actionError = describe(error)
  } finally {
    if (!disposed) reviewingKeys.value.delete(key)
  }
}

type TodayRecord = Omit<Diary, 'character' | 'sourcePins'>
const records = reactive({ state: 'loading' as LoadState, items: [] as TodayRecord[], error: '' })
const previewRecords = computed(() => records.items.map(note => ({ note, preview: noteListPreview(note) })))
const copiedId = ref('')
const copyFallback = reactive({ noteId: '', text: '' })
async function copyPrompt(note: TodayRecord) {
  const text = recordPrompt([note], location.origin)
  copyFallback.noteId = ''
  copiedId.value = ''
  try {
    await navigator.clipboard.writeText(text)
    if (!disposed) {
      copiedId.value = note.noteId
      haptic('light')
    }
  } catch {
    if (!disposed) {
      copyFallback.noteId = note.noteId
      copyFallback.text = text
    }
  }
}

const projectsState = ref<LoadState>('loading')
const projectsError = ref('')
const projectSummary = reactive<Record<string, string>>({})
const progress = reactive<Record<string, Progress>>({})
const projects = computed(() => LIBRARY.projects)
const resumeScene = computed(() => visits.value.find(item =>
  item.kind === 'scene' && projects.value.some(project => project.projectId === item.projectId),
))
const firstProject = computed(() =>
  projects.value.find(project => project.projectId === resumeScene.value?.projectId)
    ?? projects.value.find(project => resumeHref(project.projectId))
    ?? projects.value[0],
)

function continueFirstProject() {
  const project = firstProject.value
  if (!project) return
  const recent = resumeScene.value && visitHref(resumeScene.value)
  navigate(
    recent || resumeHref(project.projectId) || workbenchHref(project.projectId, STUDIO_SHELL.desktop ? 'story' : 'hub'),
    { transition: 'push' },
  )
}

function mobileProgress(projectId: string) {
  return formatMobileProgress(progress[projectId])
}

function applyTodayPayload(res: TodayPayload) {
  review.items = res.reviewItems
  review.error = ''
  review.state = 'ready'
  records.items = res.unusedRecords
  records.error = ''
  records.state = 'ready'
  for (const item of res.projects) {
    projectSummary[item.projectId] = item.summary
    progress[item.projectId] = item.counts
  }
  if (res.totalProjects <= res.projects.length) {
    LIBRARY.projects = res.projects.map(({ projectId, title }) => ({ projectId, title }))
    LIBRARY.state = 'ready'
    projectsError.value = ''
    projectsState.value = 'ready'
  }
}

async function loadToday(force = false) {
  const ticket = ++tickets.today
  if (review.state === 'error') review.state = 'loading'
  if (records.state === 'error') records.state = 'loading'
  if (projectsState.value === 'error') projectsState.value = 'loading'
  try {
    const res = await getWorkspaceToday(force)
    if (disposed || ticket !== tickets.today) return
    applyTodayPayload(res)
    void writeSnapshot('workspace:today', res)
    if (res.totalProjects > res.projects.length) {
      await loadLibrary()
      if (disposed || ticket !== tickets.today) return
      projectsError.value = ''
      projectsState.value = 'ready'
    }
  } catch (error) {
    if (disposed || ticket !== tickets.today) return
    const message = describe(error)
    if (review.state === 'loading') { review.error = message; review.state = 'error' }
    if (records.state === 'loading') { records.error = message; records.state = 'error' }
    if (projectsState.value === 'loading') { projectsError.value = message; projectsState.value = 'error' }
  }
}

function onVisible() {
  if (document.visibilityState === 'visible') void loadToday(true)
}

function onOfflineNotesSynced() {
  if (!disposed) void loadToday(true)
}

onMounted(() => {
  void readSnapshot<TodayPayload>('workspace:today').then(snapshot => {
    if (disposed || !snapshot) return
    if (review.state === 'loading' && records.state === 'loading') {
      applyTodayPayload(snapshot)
    }
  })
  void loadToday()
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('sth:offline-notes-synced', onOfflineNotesSynced)
  unsubscribeLiveEvents = subscribeLiveEvents(event => {
    if (event.type !== 'write' || disposed || saving.value || document.visibilityState !== 'visible') return
    clearTimeout(liveRefreshTimer)
    liveRefreshTimer = setTimeout(() => {
      if (!disposed && !saving.value && document.visibilityState === 'visible') void loadToday(true)
    }, 250)
  })
})

onUnmounted(() => {
  disposed = true
  clearTimeout(liveRefreshTimer)
  unsubscribeLiveEvents?.()
  document.removeEventListener('visibilitychange', onVisible)
  window.removeEventListener('sth:offline-notes-synced', onOfflineNotesSynced)
})
</script>

<template>
  <main
    data-today-page
    class="scroll-sth flex min-h-0 flex-1 flex-col bg-canvas md:block md:overflow-y-auto md:bg-paper"
    :aria-labelledby="STUDIO_SHELL.desktop ? 'today-title' : 'today-title-mobile'"
  >
    <div v-if="!STUDIO_SHELL.desktop" class="shrink-0">
      <header class="mobile-header items-center pt-[calc(env(safe-area-inset-top,0px)+10px)] pb-1.5">
        <div class="min-w-0">
          <h1 id="today-title-mobile" class="mobile-root-title">今天</h1>
          <p class="mt-0.5 truncate text-cap font-normal text-ink-3">{{ todayLabel }}</p>
        </div>
        <div class="mobile-pill">
          <Button type="button" variant="ghost" size="icon" class="size-11 sm:size-11" data-global-search-trigger aria-label="全站搜索" @click="openSearch()">
            <IconSearch class="size-5" />
          </Button>
          <MobileSettingsButton />
        </div>
      </header>
    </div>

    <div class="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col md:block md:space-y-8 md:px-10 md:py-10">
      <header v-if="STUDIO_SHELL.desktop" class="flex flex-wrap items-end justify-between gap-4">
        <div class="space-y-1.5">
          <p class="text-meta font-medium tracking-wide text-ink-3">{{ todayLabel }}</p>
          <h1 id="today-title" class="page-title text-ink">今天</h1>
        </div>
        <Button v-if="!props.activeConnections" type="button" variant="outline" size="sm" class="rounded-lg px-3 text-ink-2" @click="emit('openAiConnect')">
          配对 AI 助手
        </Button>
      </header>

      <div
        v-if="OFFLINE_NOTES.items.length"
        role="status"
        data-offline-notes-banner
        class="mx-4 mt-1 flex flex-wrap items-center gap-2 rounded-2xl bg-accent-brand-soft/75 px-3.5 py-2.5 text-meta text-ink md:mx-0 md:mt-0"
      >
        <span class="min-w-0 flex-1">
          本机有 {{ OFFLINE_NOTES.items.length }} 条离线速记，联网后自动提交。
          <span v-if="offlineErrorEntry" class="ml-1 text-brand">{{ offlineErrorEntry.lastError }}</span>
        </span>
        <Button
          v-if="offlineErrorEntry"
          type="button"
          variant="ghost"
          size="sm"
          class="min-h-9 shrink-0 rounded-full px-2.5 text-brand"
          @click="removeOfflineNote(offlineErrorEntry.stepId)"
        >
          移除
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          class="min-h-9 shrink-0 rounded-full bg-paper px-3 text-meta"
          :disabled="OFFLINE_NOTES.syncing"
          @click="retryOfflineNotes"
        >
          {{ OFFLINE_NOTES.syncing ? '提交中…' : '立即重试' }}
        </Button>
      </div>

      <div class="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[minmax(0,1fr)_20rem] md:items-start md:gap-8 lg:gap-10">
        <!-- 桌面端内联速记框；手机端改为底部触发条打开上半区弹层 -->
        <section
          v-if="STUDIO_SHELL.desktop"
          data-today-section="note"
          class="md:col-start-1 md:rounded-3xl md:border md:border-input md:bg-paper md:px-5 md:py-4 md:transition-colors"
        >
          <p v-if="mobileSync.pending" role="status" class="mb-2 text-meta text-ink-2">本机速记尚未确认提交，联网后自动重试。</p>
          <div class="rounded-none border-0 bg-transparent p-0 shadow-none">
            <label for="today-note-input" class="sr-only">随手记一笔</label>
            <Textarea
              id="today-note-input"
              v-model="draft"
              rows="1"
              enterkeyhint="enter"
              class="min-h-18 w-full resize-none rounded-none border-0 bg-transparent px-0 py-0 text-body leading-6 shadow-none focus-visible:ring-0"
              placeholder="随手记一笔…"
              @keydown="onNoteKey"
            />
            <div class="mt-4 flex items-center justify-between gap-3">
              <div class="flex min-w-0 flex-1 items-center gap-1.5">
                <p v-if="saveError" role="alert" class="text-ui text-brand">{{ saveError }}</p>
                <p v-else-if="savedNotice" role="status" class="break-words text-meta text-ink-2">{{ savedNotice }}</p>
                <p v-else class="hidden text-meta text-ink-3 sm:block">Ctrl / ⌘ + Enter 保存</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="h-9 min-h-9 w-auto rounded-full bg-transparent px-4 text-ink-2 disabled:opacity-70"
                :class="draft.trim() ? 'text-ink hover:bg-sel-side' : 'text-ink-2'"
                :aria-label="saving ? '正在保存…' : '记下'"
                :disabled="saving || !draft.trim()"
                @click="saveNote"
              >
                <span>{{ saving ? '正在保存…' : '记下' }}</span><ArrowRight class="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </section>

        <div class="scroll-sth flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pt-2 pb-4 sm:px-6 md:contents md:gap-6 md:pt-2">
          <p v-if="!STUDIO_SHELL.desktop && mobileSync.pending" role="status" class="text-meta text-ink-2">本机速记尚未确认提交，联网后自动重试。</p>

          <div
            v-if="!STUDIO_SHELL.desktop && savedNotice"
            role="status"
            class="flex items-center gap-2.5 rounded-2xl bg-accent-brand-soft/70 px-3.5 py-2.5 text-row"
          >
            <span class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink" aria-hidden="true">
              <IconCheck class="size-3.5 stroke-[2.5]" />
            </span>
            <span class="min-w-0 flex-1 break-words font-medium text-ink">{{ savedNotice }}</span>
            <Button v-if="savedHref" type="button" variant="ghost" size="sm" class="min-h-9 shrink-0 rounded-full bg-grouped-card px-3 text-meta font-medium text-accent-brand shadow-xs hover:bg-grouped-card/90" @click="navigate(savedHref)">打开</Button>
          </div>

          <section v-if="!STUDIO_SHELL.desktop && firstProject" aria-label="继续写作" class="shrink-0">
            <button
              type="button"
              data-today-continue-card
              class="ios-group flex min-h-22 w-full items-center gap-4 rounded-[22px] p-4 text-left transition-[transform,background-color] duration-150 active:scale-[0.985] active:bg-sel-paper/60 focus-visible:outline-2 focus-visible:outline-ring"
              @click="continueFirstProject"
            >
              <BookCover :id="firstProject.projectId" :title="firstProject.title" class="w-13 shrink-0 rounded-lg shadow-book" />
              <span class="min-w-0 flex-1">
                <span class="block text-cap font-medium tracking-wide text-accent-brand">继续写作</span>
                <span class="mt-0.5 -ml-1.5 block truncate text-head font-semibold tracking-tight text-ink">《{{ resumeScene?.title || firstProject.title }}》</span>
                <span class="mt-0.5 block truncate text-meta text-ink-3">
                  {{ resumeScene ? firstProject.title : mobileProgress(firstProject.projectId) }}
                </span>
              </span>
              <span class="flex size-8 shrink-0 items-center justify-center rounded-full bg-canvas text-ink-3" aria-hidden="true">
                <IconChevronRight class="size-4.5" />
              </span>
            </button>
          </section>

          <TodayReviewSection
            v-model:filter="review.filter"
            :expanded="true"
            :state="review.state"
            :items="review.items"
            :visible-items="visibleReviewItems"
            :error="review.error"
            :action-error="review.actionError"
            :reviewing-keys="reviewingKeys"
            @retry="loadToday(true)"
            @navigate="path => navigate(path, { transition: 'push' })"
            @mark-reviewed="markReviewed"
          />

          <section data-today-section="records" aria-labelledby="today-records" class="shrink-0 space-y-2 md:col-start-1 md:space-y-3" :aria-busy="records.state === 'loading'">
            <div class="flex items-center justify-between gap-2 px-1 md:px-0">
              <h2 id="today-records" class="text-meta font-medium text-ink-3 md:text-head md:font-semibold md:tracking-tight md:text-ink">未编入的记录</h2>
              <Button as="a" href="/diaries" variant="ghost" size="sm" class="min-h-8 rounded-full px-2 text-meta font-medium text-accent-brand md:min-h-11 md:rounded-lg md:text-ui" @click.prevent="navigate('/diaries')">全部记录</Button>
            </div>
            <div v-if="records.state === 'loading'" role="status" class="space-y-2.5 border-t border-line pt-3">
              <span class="sr-only">正在读取…</span>
              <div class="atelier-skeleton h-10 w-full animate-pulse" aria-hidden="true" />
              <div class="atelier-skeleton h-10 w-3/4 animate-pulse" aria-hidden="true" />
            </div>
            <div v-else-if="records.state === 'error'" role="alert" class="flex flex-wrap items-center gap-2 max-md:rounded-[20px] max-md:bg-grouped-card max-md:px-4 max-md:py-3 max-md:shadow-[var(--grouped-shadow)] md:border-t md:border-line md:pt-3">
              <p class="text-ui text-brand">{{ records.error }}</p>
              <Button type="button" variant="ghost" size="sm" class="min-h-11" @click="loadToday(true)">重新读取</Button>
            </div>
            <p v-else-if="!records.items.length" class="max-md:rounded-[20px] max-md:bg-grouped-card max-md:px-4 max-md:py-3.5 max-md:shadow-[var(--grouped-shadow)] text-ui text-ink-3 md:border-t md:border-line md:px-0 md:py-3">记录都已经编进故事了。</p>
            <div v-else class="max-md:overflow-hidden max-md:rounded-[20px] max-md:bg-grouped-card max-md:shadow-[var(--grouped-shadow)]">
              <ul role="list" class="divide-y divide-line md:border-t md:border-line">
                <li v-for="{ note, preview } in previewRecords" :key="note.noteId" class="group space-y-2 px-4 py-3.5 transition-colors max-md:active:bg-sel-paper max-md:[&:nth-child(n+5)]:hidden md:px-1.5 md:py-3 md:hover:bg-side/60">
                  <div class="flex items-center gap-2.5">
                    <a :href="note.href" class="flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-0.5 sm:min-h-0" @click.prevent="navigate(note.href)">
                      <span class="truncate text-row font-medium text-ink">{{ preview.headline }}</span>
                      <span v-if="note.diaryDate || preview.excerpt" class="truncate text-meta tabular-nums text-ink-3">
                        {{ [note.diaryDate, preview.excerpt].filter(Boolean).join(' · ') }}
                      </span>
                    </a>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      class="size-10 shrink-0 rounded-full text-ink-3 hover:bg-chip active:text-accent-brand md:hidden"
                      :aria-label="copiedId === note.noteId ? `已复制指令：${note.title}` : `复制给 AI 的指令：${note.title}`"
                      @click="copyPrompt(note)"
                    >
                      <IconCheck v-if="copiedId === note.noteId" class="size-4.5 text-accent-brand" aria-hidden="true" />
                      <Copy v-else class="size-4.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label="复制给 AI 的指令"
                      class="row-actions-reveal hidden min-h-11 shrink-0 rounded-lg px-3 md:inline-flex md:min-h-8"
                      :class="{ '!opacity-100': copiedId === note.noteId }"
                      @click="copyPrompt(note)"
                    >
                      <Transition name="icon-pop" mode="out-in">
                        <IconCheck v-if="copiedId === note.noteId" key="copied" class="size-3.5 text-accent-brand" />
                        <Copy v-else key="copy" class="size-3.5" aria-hidden="true" />
                      </Transition>
                      <span>{{ copiedId === note.noteId ? '已复制' : '交给 AI' }}</span>
                    </Button>
                  </div>
                  <div v-if="copyFallback.noteId === note.noteId" role="alert" class="space-y-1">
                    <p class="text-meta text-brand">无法写入剪贴板，请手动复制下面的指令：</p>
                    <p class="select-all whitespace-pre-wrap break-words rounded-lg bg-side px-3 py-2 text-meta text-ink-2">{{ copyFallback.text }}</p>
                  </div>
                </li>
              </ul>
            </div>
          </section>

          <TodayProjectsShelf
            :projects-state="projectsState"
            :projects-error="projectsError"
            :projects="projects"
            :project-summary="projectSummary"
            :progress="progress"
            @create-project="emit('createProject')"
            @retry="loadToday(true)"
            @navigate="path => navigate(path, { transition: 'push' })"
          />
        </div>
      </div>
    </div>

    <!-- 手机端底部速记触发 bar，单层悬浮白岛停靠在扁平底栏上方 -->
    <div v-if="!STUDIO_SHELL.desktop" class="shrink-0 bg-canvas px-4 pt-2 pb-3">
      <button
        type="button"
        data-today-composer-trigger
        aria-label="随手记一笔"
        class="flex min-h-13 w-full items-center gap-3 rounded-[26px] bg-paper py-1.5 pr-1.5 pl-4.5 text-left shadow-(--mobile-composer-shadow) transition-transform duration-150 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-ring"
        @click="composerOpen = true"
      >
        <span class="min-w-0 flex-1 truncate text-field" :class="draftPreview ? 'text-ink' : 'text-ink-3'">
          {{ draftPreview ? `草稿：${draftPreview}` : '随手记一笔…' }}
        </span>
        <span class="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink" aria-hidden="true">
          <IconPlus class="size-5" />
        </span>
      </button>
    </div>

    <TodayComposerSheet
      v-if="!STUDIO_SHELL.desktop"
      v-model:open="composerOpen"
      v-model:draft="draft"
      :meta="meta"
      :meta-summary="metaSummary"
      :tag-error="tagError"
      :saving="saving"
      :save-error="saveError"
      :projects="projects"
      @save="saveNote"
      @clear="clearComposerDraft"
    />
  </main>
</template>
