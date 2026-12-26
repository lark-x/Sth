<script setup lang="ts">
// 首页「今天」：手机端按速记、待过目、未编入记录和作品组织；桌面端保留双栏工作台。
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useQuickNoteDraft } from './quick-note'
import {
  DocumentDuplicateIcon as Copy,
  CheckIcon as IconCheck,
  ChevronRightIcon as IconChevronRight,
  PlusIcon as IconPlus,
  CalendarIcon,
  FeatherIcon,
  ArrowUpIcon,
  MagnifyingGlassIcon as IconSearch,
} from '@/components/icons'
import { ApiError, callOperation, describe, newStep, receipt, type OperationOutput } from '../api/invoke'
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
import TodayProjectsShelf, { formatProjectProgress, type ProjectProgressCounts } from './TodayProjectsShelf.vue'
import TodayReviewSection from './TodayReviewSection.vue'

const props = withDefaults(defineProps<{ activeConnections?: number }>(), { activeConnections: 0 })
const emit = defineEmits<{ openAiConnect: []; createProject: [] }>()
const { navigate, openSearch, routePath, replace } = useRouter()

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
const { draft, meta, pending, warning } = useQuickNoteDraft()
const saving = ref(false)
const saveError = ref('')
const savedNotice = ref('')
const savedHref = ref('')
const composerOpen = useMobilePanel('quick-note')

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
  pending.value = undefined
}

const unregisterDraft = registerLeaveGuard({
  id: 'today-note',
  isDirty: () => !!metaSummary.value || !!draft.value.trim() || saving.value || !!pending.value,
  discard: clearComposerDraft,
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
  try {
    await enqueueOfflineNote(stepId, input)
  } catch (error) {
    saveError.value = error instanceof Error ? error.message : '暂存失败，请保留输入后重试。'
    return
  }
  pending.value = undefined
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
  const prior = pending.value
  const same = prior && noteInputKey(prior.input) === inputKey
  const stepId = same ? prior.stepId : newStep()
  try {
    if (prior && navigator.onLine) {
      const landed = await receipt<Diary>('diary.create', prior.stepId)
      if (disposed) return
      if (landed) {
        pending.value = undefined
        acceptNote(landed, noteInputKey(prior.input))
        return
      }
    }
    pending.value = { operationId: 'diary.create', stepId, input }
    if (!navigator.onLine) {
      await queueOffline(stepId, input, inputKey)
      return
    }
    const saved = await callOperation('diary.create', input, { write: true, stepId })
    if (disposed) return
    pending.value = undefined
    acceptNote(saved, inputKey)
  } catch (error) {
    if (disposed) return
    if (error instanceof ApiError && error.kind === 'network') {
      if (pending.value?.stepId === stepId) await queueOffline(stepId, input, inputKey)
      else saveError.value = '上次保存结果未确认，请联网后重试。'
      return
    }
    pending.value = undefined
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
  void flushOfflineNotes({ force: true })
}

async function recoverNote() {
  const entry = offlineErrorEntry.value
  if (!entry || saving.value || pending.value || draft.value || metaSummary.value) return
  const { body, title, diaryDate, tags, projectId } = entry.input
  draft.value = body
  Object.assign(meta, { title: title ?? '', diaryDate: diaryDate ?? '', tags: tags?.join('，') ?? '', projectId: projectId ?? '' })
  if (!warning.value) {
    try { await removeOfflineNote(entry.stepId) }
    catch { saveError.value = '本机队列更新失败，原文仍在队列中。' }
  }
  if (!STUDIO_SHELL.desktop) composerOpen.value = true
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
    ?? projects.value.find(project => progress[project.projectId]?.scenes)
    ?? projects.value[0],
)
const shelfProjects = computed(() => {
  const featured = firstProject.value
  if (!featured || projects.value[0] === featured) return projects.value
  return [featured, ...projects.value.filter(project => project.projectId !== featured.projectId)]
})
const mobileOtherProjects = computed(() => shelfProjects.value.slice(1, 3))

const continueTarget = computed(() => {
  const project = firstProject.value
  if (!project) return ''
  return (resumeScene.value && visitHref(resumeScene.value)) || resumeHref(project.projectId)
})

function mobileProgress(projectId: string) {
  return formatProjectProgress(progress[projectId])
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
  const url = new URL(routePath.value, location.origin)
  if (url.searchParams.get('quick') === '1') {
    url.searchParams.delete('quick')
    replace(url.pathname + url.search)
    if (STUDIO_SHELL.desktop) document.getElementById('today-note-input')?.focus()
    else composerOpen.value = true
  }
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
    class="scroll-sth flex min-h-0 flex-1 flex-col bg-canvas md:block md:overflow-y-auto md:bg-canvas"
    :aria-labelledby="STUDIO_SHELL.desktop ? 'today-title' : 'today-title-mobile'"
  >
    <div v-if="!STUDIO_SHELL.desktop" class="shrink-0">
      <header class="mobile-header">
        <div class="flex min-w-0 items-baseline gap-2.5">
          <h1 id="today-title-mobile" class="mobile-root-title shrink-0">今天</h1>
          <p class="truncate text-meta tabular-nums text-ink-3">{{ todayLabel }}</p>
        </div>
        <div class="mobile-pill">
          <Button type="button" variant="ghost" size="icon" class="size-11 sm:size-11" data-global-search-trigger aria-label="全站搜索" @click="openSearch()">
            <IconSearch class="size-5" />
          </Button>
          <MobileSettingsButton />
        </div>
      </header>
    </div>

    <div class="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col md:block md:space-y-[var(--section-gap)] md:px-10 md:py-9">
      <header v-if="STUDIO_SHELL.desktop" class="flex flex-wrap items-center justify-between gap-4">
        <div class="flex items-baseline gap-3">
          <h1 id="today-title" class="page-title text-ink">今天</h1>
          <p class="text-ui tabular-nums text-ink-2">{{ todayLabel }}</p>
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
          <span v-if="offlineErrorEntry || OFFLINE_NOTES.lastError" class="ml-1 text-brand">{{ offlineErrorEntry?.lastError || OFFLINE_NOTES.lastError }}</span>
        </span>
        <Button
          v-if="offlineErrorEntry"
          type="button"
          variant="ghost"
          size="sm"
          class="min-h-11 shrink-0 rounded-full px-2.5 text-brand"
          :disabled="!!draft || !!metaSummary || !!pending || saving || OFFLINE_NOTES.syncing"
          @click="recoverNote"
        >
          修改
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
        <div class="scroll-sth flex min-h-0 min-w-0 flex-1 flex-col gap-[var(--section-gap)] overflow-y-auto px-4 pt-1 pb-5 sm:px-8 md:overflow-visible md:p-0">
          <section
            v-if="STUDIO_SHELL.desktop"
            data-today-section="note"
            class="ios-group p-4 transition-shadow focus-within:ring-2 focus-within:ring-accent-brand/40"
          >
            <p v-if="mobileSync.pending" role="status" class="mb-2 text-meta text-ink-2">本机速记尚未确认提交，联网后自动重试。</p>
            <div class="rounded-none border-0 bg-transparent p-0 shadow-none">
              <label for="today-note-input" class="sr-only">随手记一笔</label>
              <Textarea
                id="today-note-input"
                v-model="draft"
                rows="1"
                enterkeyhint="enter"
                class="max-h-56 min-h-20 w-full resize-none rounded-none border-0 bg-transparent p-0 text-body leading-relaxed shadow-none focus-visible:ring-0"
                placeholder="随手记一笔…"
                @keydown="onNoteKey"
              />
              <div class="mt-1 flex items-center justify-between gap-3 border-t border-line pt-3">
                <div class="flex min-w-0 flex-1 items-center gap-1.5">
                  <p v-if="saveError || warning" role="alert" class="text-ui text-brand">{{ saveError || warning }}</p>
                  <p v-else-if="savedNotice" role="status" class="break-words text-meta text-ink-2">{{ savedNotice }}</p>
                  <span v-else class="inline-flex items-center gap-2 text-meta text-ink-3"><FeatherIcon class="size-4" />Ctrl / ⌘ + Enter 保存</span>
                </div>
                <Button
                  type="button"
                  variant="default"
                  class="min-h-9 px-4 disabled:bg-chip disabled:text-ink-2 disabled:opacity-100"
                  :aria-label="saving ? '正在保存…' : '记下'"
                  :disabled="saving || !draft.trim()"
                  @click="saveNote"
                >
                  <span>{{ saving ? '正在保存…' : '记下' }}</span><ArrowUpIcon class="size-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </section>

          <p v-if="!STUDIO_SHELL.desktop && mobileSync.pending" role="status" class="text-meta text-ink-2">本机速记尚未确认提交，联网后自动重试。</p>

          <section v-if="!STUDIO_SHELL.desktop" data-today-section="quick-note" aria-label="随手记"
            class="shrink-0 rounded-[var(--card-radius)] border border-line bg-paper px-3 pb-2 focus-within:ring-1 focus-within:ring-accent-brand">
            <label for="today-note-input-mobile" class="sr-only">随手记一笔</label>
            <Textarea
              id="today-note-input-mobile"
              v-model="draft"
              rows="2"
              enterkeyhint="enter"
              class="max-h-40 min-h-17 w-full rounded-none border-0 px-1 pt-3.5 pb-2 text-body leading-relaxed caret-accent-brand placeholder:text-ink-3 focus:min-h-24 focus-visible:ring-0 motion-safe:transition-[min-height]"
              placeholder="随手记下此刻的想法…"
              @keydown="onNoteKey"
            />
            <p v-if="saveError || warning" role="alert" class="px-1 pb-2 text-meta text-brand">{{ saveError || warning }}</p>
            <div class="flex items-center justify-between gap-2 border-t border-line pt-1.5">
              <Button type="button" variant="ghost" size="sm" class="min-h-11 min-w-0 flex-1 justify-start gap-1.5 rounded-xl text-ui text-ink-2 has-[>svg]:px-1"
                data-today-composer-trigger aria-label="补充速记信息" @click="composerOpen = true">
                <CalendarIcon class="size-5" aria-hidden="true" />
                <span class="truncate">{{ metaSummary || '日期、标签、作品' }}</span>
              </Button>
              <Button type="button" variant="default" class="min-h-11 px-4 text-row font-medium disabled:bg-chip disabled:text-ink-2 disabled:opacity-100" :disabled="saving || !draft.trim()" @click="saveNote">
                {{ saving ? '保存中…' : '记下' }} <ArrowUpIcon class="size-4.5" aria-hidden="true" />
              </Button>
            </div>
          </section>

          <div
            v-if="!STUDIO_SHELL.desktop && savedNotice"
            role="status"
            class="flex items-center gap-2.5 rounded-2xl bg-accent-brand-soft/70 px-3.5 py-2.5 text-row"
          >
            <span class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink" aria-hidden="true">
              <IconCheck class="size-3.5 stroke-[2.5]" />
            </span>
            <span class="min-w-0 flex-1 break-words font-medium text-ink">{{ savedNotice }}</span>
            <Button v-if="savedHref" type="button" variant="ghost" size="sm" class="min-h-11 shrink-0 px-3 text-ui font-medium text-accent-brand" @click="navigate(savedHref)">打开</Button>
          </div>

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

          <section data-today-section="records" aria-labelledby="today-records" class="shrink-0 space-y-1 md:space-y-2" :aria-busy="records.state === 'loading'">
            <div class="flex items-center justify-between gap-2">
              <h2 id="today-records" class="text-head font-semibold text-ink md:tracking-tight">未编入的记录</h2>
              <Button as="a" href="/diaries" variant="ghost" size="sm" class="min-h-11 rounded-full px-2 text-ui font-medium text-accent-brand max-md:-mr-2 md:min-h-9" @click.prevent="navigate('/diaries')">全部记录</Button>
            </div>
            <div v-if="records.state === 'loading'" role="status" class="space-y-2.5 rounded-[var(--card-radius)] border border-line bg-grouped-card p-4">
              <span class="sr-only">正在读取…</span>
              <div class="atelier-skeleton h-10 w-full animate-pulse" aria-hidden="true" />
              <div class="atelier-skeleton h-10 w-3/4 animate-pulse" aria-hidden="true" />
            </div>
            <div v-else-if="records.state === 'error'" role="alert" class="flex flex-wrap items-center gap-2 rounded-[var(--card-radius)] border border-line bg-grouped-card px-4 py-3">
              <p class="text-ui text-brand">{{ records.error }}</p>
              <Button type="button" variant="ghost" size="sm" class="min-h-11" @click="loadToday(true)">重新读取</Button>
            </div>
            <p v-else-if="!records.items.length" class="text-ui leading-relaxed text-ink-2">随手记下的想法会出现在这里。</p>
            <div v-else class="ios-group overflow-hidden rounded-[var(--card-radius)]">
              <ul role="list" :class="STUDIO_SHELL.desktop ? 'divide-y divide-line' : 'ios-list'">
                <li v-for="{ note, preview } in previewRecords" :key="note.noteId" class="group py-[var(--row-py)] pr-1.5 pl-4 transition-colors active:bg-sel-paper max-md:[&:nth-child(n+4)]:hidden md:px-4 md:py-2.5 md:hover:bg-sel-side/60">
                  <div class="flex items-center gap-1 md:gap-2">
                    <a :href="note.href" class="flex min-h-12 min-w-0 flex-1 flex-col justify-center gap-1" @click.prevent="navigate(note.href)">
                      <span class="mobile-list-title text-ink md:line-clamp-1 md:text-row md:font-semibold md:[overflow-wrap:anywhere]">{{ preview.headline }}</span>
                      <span v-if="note.diaryDate || preview.excerpt" class="mobile-excerpt line-clamp-2 text-ink-2 md:text-excerpt md:leading-relaxed md:[overflow-wrap:anywhere]">
                        {{ [note.diaryDate, preview.excerpt].filter(Boolean).join(' · ') }}
                      </span>
                    </a>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      class="size-11 shrink-0 rounded-xl text-ink-2 hover:bg-chip active:text-accent-brand sm:size-11 md:hidden"
                      title="复制给 AI 的指令"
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
                      class="hidden min-h-11 shrink-0 rounded-lg border-0 bg-transparent px-3 text-ink-2 md:inline-flex md:min-h-8"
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

          <section v-if="!STUDIO_SHELL.desktop" data-today-section="projects" aria-labelledby="today-mobile-projects" class="shrink-0 space-y-1">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-baseline gap-2">
                <h2 id="today-mobile-projects" class="text-head font-semibold text-ink">我的作品</h2>
                <span v-if="projects.length" class="text-meta tabular-nums text-ink-3">{{ projects.length }}</span>
              </div>
              <div class="-mr-2 flex items-center gap-1">
                <Button type="button" variant="ghost" size="sm" class="min-h-11 rounded-full px-2.5 text-ui text-ink-2" @click="emit('createProject')">
                  <IconPlus class="size-4" aria-hidden="true" />新建
                </Button>
                <Button as="a" href="/books" variant="ghost" size="sm" class="min-h-11 rounded-full px-2 text-ui text-accent-brand" @click.prevent="navigate('/books')">全部作品</Button>
              </div>
            </div>
            <div v-if="projectsState === 'loading' && !projects.length" role="status" class="space-y-2 rounded-[var(--card-radius)] bg-paper p-4">
              <span class="sr-only">正在读取作品…</span>
              <div class="atelier-skeleton h-12 w-full animate-pulse" aria-hidden="true" />
              <div class="atelier-skeleton h-12 w-4/5 animate-pulse" aria-hidden="true" />
            </div>
            <div v-else-if="projectsState === 'error'" role="alert" class="flex flex-wrap items-center justify-between gap-2 rounded-[var(--card-radius)] bg-paper px-4 py-3">
              <p class="min-w-0 flex-1 text-meta text-brand">{{ projectsError }}</p>
              <Button type="button" variant="ghost" size="sm" class="min-h-11" @click="loadToday(true)">重新读取</Button>
            </div>
            <p v-else-if="!projects.length" class="text-ui leading-relaxed text-ink-2">新建作品，把记录写成故事。</p>
            <div v-else class="ios-group ios-list [--ios-divider-inset:4.5rem]">
              <div v-if="firstProject" class="px-4 py-[var(--row-py)]">
                <button type="button" :aria-label="'打开作品：' + firstProject.title" class="flex min-h-14 w-full items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" @click="navigate(workbenchHref(firstProject.projectId, 'hub'), { transition: 'push' })">
                  <BookCover :id="firstProject.projectId" :title="firstProject.title" compact class="w-11 shrink-0 rounded-md" />
                  <span class="min-w-0 flex-1">
                    <span class="mobile-list-title text-ink">{{ firstProject.title }}</span>
                    <span class="mt-1 block line-clamp-2 text-meta text-ink-2">{{ mobileProgress(firstProject.projectId) || projectSummary[firstProject.projectId] || '尚未写正文' }}</span>
                  </span>
                  <IconChevronRight class="size-5 shrink-0 text-ink-3" aria-hidden="true" />
                </button>
                <Button v-if="continueTarget" type="button" variant="default" data-today-continue-card class="mt-3 min-h-11 w-full justify-center gap-2 px-4 text-row font-semibold" @click="navigate(continueTarget, { transition: 'push' })">
                  <span class="truncate">{{ resumeScene?.title ? '继续：' + resumeScene.title : '继续写作' }}</span><IconChevronRight class="size-4" aria-hidden="true" />
                </Button>
              </div>
              <button v-for="project in mobileOtherProjects" :key="project.projectId" type="button" :aria-label="'打开作品：' + project.title" class="flex min-h-16 w-full items-center gap-3 px-4 py-[var(--row-py)] text-left transition-colors active:bg-sel-paper focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-ring" @click="navigate(workbenchHref(project.projectId, 'hub'), { transition: 'push' })">
                <BookCover :id="project.projectId" :title="project.title" compact class="w-11 shrink-0 rounded-md" />
                <span class="min-w-0 flex-1">
                  <span class="mobile-list-title text-ink">{{ project.title }}</span>
                  <span class="mt-0.5 block truncate text-meta text-ink-3">{{ mobileProgress(project.projectId) || '尚未写正文' }}</span>
                </span>
                <IconChevronRight class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>

        <TodayProjectsShelf
          v-if="STUDIO_SHELL.desktop"
          :projects-state="projectsState"
          :projects-error="projectsError"
          :projects="shelfProjects"
          :project-summary="projectSummary"
          :progress="progress"
          @create-project="emit('createProject')"
          @retry="loadToday(true)"
          @navigate="path => navigate(path, { transition: 'push' })"
        />
      </div>
    </div>

    <TodayComposerSheet
      v-if="!STUDIO_SHELL.desktop"
      v-model:open="composerOpen"
      v-model:draft="draft"
      :meta="meta"
      :meta-summary="metaSummary"
      :tag-error="tagError"
      :saving="saving"
      :save-error="saveError || warning"
      :projects="projects"
      @save="saveNote"
      @clear="clearComposerDraft"
    />
  </main>
</template>
