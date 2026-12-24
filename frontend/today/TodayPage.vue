<script setup lang="ts">
// 首页「今天」（PRODUCT.md）：极简排版阅读流 —— 速记 → 待我过目 → 还没编入的记录 → 我的作品。
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useSessionStorage } from '@vueuse/core'
import {
  ArrowRightIcon as ArrowRight,
  CheckCircleIcon as CircleCheck,
  DocumentDuplicateIcon as Copy,
  ArrowUpIcon as IconArrowUp,
  BookOpenIcon as IconBooks,
  CheckIcon as IconCheck,
  ChevronRightIcon as IconChevronRight,
  PlusIcon as IconPlus,
  DocumentTextIcon as IconRecords,
  MagnifyingGlassIcon as IconSearch,
  EllipsisHorizontalIcon as MoreHorizontal,
} from '@heroicons/vue/24/outline'
import { ApiError, callOperation, describe, newStep, receipt, type PendingOp } from '../api/invoke'
import { mobileSync } from '../api/mobile-sync'
import { subscribeLiveEvents } from '../api/live-events'
import { getWorkspaceToday } from '../api/query-cache'
import type { ProvenanceState } from '../api/provenance-types'
import type { Diary } from '../api/types'
import { Button } from '../components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { Textarea } from '../components/ui/textarea'
import MobileMenuButton from '../layouts/MobileMenuButton.vue'
import { rememberVisit, visits, visitHref } from '../layouts/visits'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { LIBRARY, loadLibrary } from '../library/library'
import { noteListPreview } from '../lib/text-preview'
import { registerLeaveGuard } from '../navigation/guards'
import { useMobilePanel, useRouter } from '../navigation/context'
import { recordPrompt } from '../records/prompt'
import { workbenchHref } from '../router'
import { resumeHref } from '../workbench/reading'
import TodayProjectsShelf, { formatMobileProgress, type ProjectProgressCounts } from './TodayProjectsShelf.vue'
import TodayQuickNoteSheet from './TodayQuickNoteSheet.vue'
import TodayReviewSection from './TodayReviewSection.vue'

const props = withDefaults(defineProps<{ activeConnections?: number }>(), { activeConnections: 0 })
const emit = defineEmits<{ openAiConnect: []; createProject: [] }>()
const { navigate, openSearch } = useRouter()

type LoadState = 'loading' | 'ready' | 'error'
type ReviewFilter = 'all' | 'unseen_ai' | 'discuss'
type Progress = ProjectProgressCounts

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
const metaOpen = useMobilePanel('quick-note')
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

function resetMeta() {
  meta.title = ''
  meta.diaryDate = ''
  meta.tags = ''
  meta.projectId = ''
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
  if (noteInputKey(noteInput(draft.value)) === inputKey) {
    draft.value = ''
    resetMeta()
    savedNotice.value = '已记下：' + note.title
  } else {
    savedNotice.value = '已记下：' + note.title + ' · 当前改动仍保留'
  }
  void loadToday(true)
}

async function saveNote() {
  const input = noteInput(draft.value)
  if (saving.value || !input.body.trim()) return
  if (tagError.value) { metaOpen.value = true; return }
  const inputKey = noteInputKey(input)
  saving.value = true
  saveError.value = ''
  try {
    const prior = pending
    const same = prior ? noteInputKey(prior.input) === inputKey : false
    if (prior) {
      const landed = await receipt<Diary>('diary.create', prior.stepId)
      if (landed) {
        pending = undefined
        if (disposed) return
        acceptNote(landed, noteInputKey(prior.input))
        return
      }
      if (!same) pending = undefined
    }
    const step: PendingOp = same && prior
      ? prior
      : { operationId: 'diary.create', stepId: newStep(), input }
    pending = step
    const saved = await callOperation('diary.create', input, { write: true, stepId: step.stepId })
    pending = undefined
    if (disposed) return
    acceptNote(saved, inputKey)
  } catch (error) {
    if (disposed) return
    const uncertain = error instanceof ApiError && error.kind === 'network'
    if (!uncertain) pending = undefined
    saveError.value = uncertain ? '保存结果未确认。内容还在，再点一次保存会先核对是否已经保存。' : describe(error)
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

function dismissMobileKeyboard(event: Event) {
  if (STUDIO_SHELL.desktop || !STUDIO_SHELL.mobileKeyboard) return
  const target = event.target as HTMLElement | null
  if (target?.closest('button, a, input, textarea, [role="button"], [contenteditable]')) return
  const active = document.activeElement
  if (active instanceof HTMLElement && active.matches('input, textarea, [contenteditable]')) {
    active.blur()
  }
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
    if (!disposed) copiedId.value = note.noteId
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
    ?? projects.value.find(project => resumeHref(project.projectId)),
)
const expandedSection = ref<'review' | 'records'>()
function toggleSection(section: 'review' | 'records') {
  expandedSection.value = expandedSection.value === section ? undefined : section
}

function continueFirstProject() {
  const project = firstProject.value
  if (!project) return
  const recent = resumeScene.value && visitHref(resumeScene.value)
  navigate(recent || resumeHref(project.projectId) || workbenchHref(project.projectId, 'story'), { transition: 'push' })
}

function mobileProgress(projectId: string) {
  return formatMobileProgress(progress[projectId])
}

async function loadToday(force = false) {
  const ticket = ++tickets.today
  if (review.state === 'error') review.state = 'loading'
  if (records.state === 'error') records.state = 'loading'
  if (projectsState.value === 'error') projectsState.value = 'loading'
  try {
    const res = await getWorkspaceToday(force)
    if (disposed || ticket !== tickets.today) return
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
    } else {
      await loadLibrary()
      if (disposed || ticket !== tickets.today) return
      projectsError.value = ''
      projectsState.value = 'ready'
    }
  } catch (error) {
    if (disposed || ticket !== tickets.today) return
    const message = describe(error)
    review.error = message
    review.state = 'error'
    records.error = message
    records.state = 'error'
    projectsError.value = message
    projectsState.value = 'error'
  }
}

function onVisible() {
  if (document.visibilityState === 'visible') void loadToday(true)
}

onMounted(() => {
  void loadToday()
  document.addEventListener('visibilitychange', onVisible)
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
})
</script>

<template>
  <main
    data-today-page
    class="scroll-sth flex min-h-0 flex-1 flex-col bg-paper md:block md:overflow-y-auto"
    :aria-labelledby="STUDIO_SHELL.desktop ? 'today-title' : 'today-title-mobile'"
  >
    <div v-if="!STUDIO_SHELL.desktop" class="shrink-0">
      <header class="mobile-header">
        <MobileMenuButton />
        <h1 id="today-title-mobile" class="sr-only">今天</h1>
        <div class="mobile-pill">
          <Button type="button" variant="ghost" size="icon" class="size-11 sm:size-11" data-global-search-trigger aria-label="全站搜索" @click="openSearch()">
            <IconSearch class="size-5" />
          </Button>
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

      <div class="flex min-h-0 flex-1 flex-col md:grid md:gap-8 md:grid-cols-[minmax(0,1fr)_20rem] md:items-start lg:gap-10">
        <!-- 手机速记独占底部空间，内容列表单独滚动。 -->
        <section
          data-today-section="note"
          class="order-last shrink-0 px-0 pt-0 pb-0 md:order-none md:col-start-1 md:rounded-3xl md:border md:border-input md:bg-paper md:px-5 md:py-4 md:transition-colors"
        >
          <p v-if="mobileSync.pending" role="status" class="mx-4 mb-2 text-meta text-ink-2 md:mx-0">本机速记尚未确认提交，联网后自动重试。</p>
          <div v-if="!STUDIO_SHELL.desktop && saveError" role="alert" class="mx-4 mb-2 flex items-center gap-3">
            <p class="min-w-0 flex-1 text-meta text-brand">{{ saveError }}</p>
            <Button type="button" variant="ghost" size="sm" class="min-h-11 shrink-0 rounded-full px-3 text-accent-brand" :disabled="saving" @click="saveNote">重试</Button>
          </div>
          <div class="mx-4 mt-1.5 mb-2 rounded-[22px] border border-line bg-grouped-card px-3.5 pt-2.5 pb-2 shadow-(--mobile-composer-shadow) transition-[border-color,box-shadow] focus-within:border-input md:mx-0 md:mt-0 md:mb-0 md:rounded-none md:border-0 md:bg-transparent md:p-0 md:shadow-none">
            <label for="today-note-input" class="sr-only">随手记一笔</label>
            <Textarea
              id="today-note-input"
              v-model="draft"
              rows="1"
              enterkeyhint="enter"
              class="max-h-44 min-h-9 w-full resize-none rounded-none border-0 bg-transparent px-0.5 py-1 text-field leading-6 shadow-none focus-visible:ring-0 md:max-h-none md:min-h-18 md:px-0 md:py-0 md:text-body"
              placeholder="随手记一笔…"
              @keydown="onNoteKey"
            />
            <div class="mt-1.5 flex items-center justify-between gap-2 md:mt-4 md:gap-3">
              <div class="flex min-w-0 flex-1 items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  class="relative -ml-1 size-9 shrink-0 rounded-full text-ink-2 hover:bg-chip after:absolute after:-inset-1 after:content-[''] sm:size-9 coarse:size-9 md:hidden"
                  aria-label="速记选项"
                  @click="metaOpen = true"
                >
                  <IconPlus class="size-5" />
                </Button>
                <button
                  v-if="metaSummary"
                  type="button"
                  class="min-w-0 truncate rounded-full bg-chip px-2.5 py-1 text-meta text-ink-2 transition active:opacity-75 md:hidden"
                  @click="metaOpen = true"
                >
                  {{ metaSummary }}
                </button>
                <template v-if="STUDIO_SHELL.desktop">
                  <p v-if="saveError" role="alert" class="text-ui text-brand">{{ saveError }}</p>
                  <p v-else-if="savedNotice" role="status" class="break-words text-meta text-ink-2">{{ savedNotice }}</p>
                  <p v-else class="hidden text-meta text-ink-3 sm:block">Ctrl / ⌘ + Enter 保存</p>
                </template>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="relative size-9 shrink-0 rounded-full px-0 after:absolute after:-inset-1 after:content-[''] disabled:opacity-100 sm:size-9 coarse:size-9 md:h-9 md:min-h-9 md:w-auto md:bg-transparent md:px-4 md:after:hidden md:disabled:opacity-70"
                :class="draft.trim() ? 'bg-accent-brand text-accent-brand-ink hover:bg-accent-brand/92 md:bg-transparent md:text-ink md:hover:bg-sel-side' : 'bg-chip text-ink-3 md:bg-transparent md:text-ink-2'"
                :aria-label="saving ? '正在保存…' : '记下'"
                :disabled="saving || !draft.trim()"
                @click="saveNote"
              >
                <IconArrowUp class="size-4.5 md:hidden" />
                <span class="hidden md:inline">{{ saving ? '正在保存…' : '记下' }}</span><ArrowRight class="hidden size-3.5 md:block" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </section>

        <div class="scroll-sth flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 pt-0 pb-2 sm:px-8 md:contents md:gap-6 md:pt-2" @click="dismissMobileKeyboard">
          <section
            v-if="!STUDIO_SHELL.mobileKeyboard"
            :class="expandedSection
              ? 'flex shrink-0 items-center justify-center gap-2.5 py-2 md:hidden'
              : 'flex min-h-24 flex-1 flex-col items-center justify-center py-4 text-center md:hidden'"
            aria-label="今天"
          >
            <img src="../../web/assets/app-icon.svg" :class="expandedSection ? 'size-7' : 'mb-4 size-11'" alt="" />
            <h2 :class="expandedSection ? 'text-head font-semibold text-ink' : 'mobile-greeting'">今天想写点什么？</h2>
          </section>
          <div v-else class="min-h-2 flex-1 md:hidden" aria-hidden="true" />

          <div
            v-if="savedNotice && savedHref"
            role="status"
            class="flex items-center gap-2.5 rounded-2xl bg-accent-brand-soft/70 px-3.5 py-2 text-row md:hidden"
          >
            <span class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink" aria-hidden="true">
              <IconCheck class="size-3.5 stroke-[2.5]" />
            </span>
            <span class="min-w-0 flex-1 truncate font-medium text-ink">{{ savedNotice }}</span>
            <Button type="button" variant="ghost" size="sm" class="min-h-9 shrink-0 rounded-full bg-grouped-card px-3 text-meta font-medium text-accent-brand shadow-xs hover:bg-grouped-card/90" @click="navigate(savedHref)">打开</Button>
          </div>

          <section
            v-if="firstProject || review.state !== 'ready' || review.items.length || records.state !== 'ready' || records.items.length"
            class="shrink-0 md:hidden"
            aria-label="快捷入口"
          >
            <div class="overflow-hidden rounded-2xl bg-side/70 ios-list [--ios-divider-inset:3rem]">
              <button
                v-if="firstProject"
                type="button"
                class="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:bg-chip"
                @click="continueFirstProject"
              >
                <IconBooks class="size-5 shrink-0 text-ink-3" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-row font-medium text-ink">继续写《{{ resumeScene?.title || firstProject.title }}》</span>
                  <span class="block truncate text-meta text-ink-3">
                    {{ resumeScene ? firstProject.title : mobileProgress(firstProject.projectId) }}
                  </span>
                </span>
                <IconChevronRight class="size-4 shrink-0 text-ink-3/70" />
              </button>
              <button
                v-if="review.state !== 'ready' || review.items.length"
                type="button"
                class="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:bg-chip"
                :aria-expanded="expandedSection === 'review'" @click="toggleSection('review')"
              >
                <CircleCheck class="size-5 shrink-0 text-ink-3" aria-hidden="true" />
                <span class="min-w-0 flex-1 truncate text-row font-medium text-ink">待我过目</span>
                <span
                  class="shrink-0 rounded-full px-2 py-0.5 text-cap font-medium tabular-nums"
                  :class="expandedSection === 'review' ? 'bg-accent-brand-soft text-accent-brand' : 'bg-chip text-ink-2'"
                >
                  {{ review.state === 'ready' ? `${review.items.length} 项` : review.state === 'error' ? '重新读取' : '读取中' }}
                </span>
                <IconChevronRight
                  class="size-4 shrink-0 transition-transform duration-200"
                  :class="expandedSection === 'review' ? 'rotate-90 text-accent-brand' : 'text-ink-3/70'"
                />
              </button>
              <button
                v-if="records.state !== 'ready' || records.items.length"
                type="button"
                class="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:bg-chip"
                :aria-expanded="expandedSection === 'records'" @click="toggleSection('records')"
              >
                <IconRecords class="size-5 shrink-0 text-ink-3" />
                <span class="min-w-0 flex-1 truncate text-row font-medium text-ink">还没编入的记录</span>
                <span
                  class="shrink-0 rounded-full px-2 py-0.5 text-cap font-medium tabular-nums"
                  :class="expandedSection === 'records' ? 'bg-accent-brand-soft text-accent-brand' : 'bg-chip text-ink-2'"
                >
                  {{ records.state === 'ready' ? `${records.items.length} 条` : records.state === 'error' ? '重新读取' : '读取中' }}
                </span>
                <IconChevronRight
                  class="size-4 shrink-0 transition-transform duration-200"
                  :class="expandedSection === 'records' ? 'rotate-90 text-accent-brand' : 'text-ink-3/70'"
                />
              </button>
            </div>
          </section>

          <TodayReviewSection
            v-model:filter="review.filter"
            :expanded="expandedSection === 'review'"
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

          <!-- 还没编入的记录（极简发丝列表 + 悬停显示指令按钮） -->
          <section :class="expandedSection !== 'records' && 'max-md:hidden'" data-today-section="records" aria-labelledby="today-records" class="shrink-0 space-y-3 max-md:space-y-0 md:col-start-1" :aria-busy="records.state === 'loading'">
            <div class="flex flex-wrap items-center justify-between gap-2 max-md:h-0 max-md:overflow-hidden">
              <h2
                id="today-records"
                class="text-head font-semibold tracking-tight text-ink max-md:sr-only"
              ><span class="md:hidden">还没编入的记录</span><span class="hidden md:inline">未编入的记录</span></h2>
              <Button as="a" href="/diaries" variant="ghost" size="sm" class="hidden min-h-11 rounded-lg text-ui text-accent-brand md:inline-flex" @click.prevent="navigate('/diaries')">全部记录</Button>
            </div>
            <div v-if="records.state === 'loading'" role="status" class="space-y-2.5 border-t border-line pt-3">
              <span class="sr-only">正在读取…</span>
              <div class="atelier-skeleton h-10 w-full animate-pulse" aria-hidden="true" />
              <div class="atelier-skeleton h-10 w-3/4 animate-pulse" aria-hidden="true" />
            </div>
            <div v-else-if="records.state === 'error'" role="alert" class="flex flex-wrap items-center gap-2 rounded-2xl bg-side/55 px-3.5 py-2.5 md:rounded-none md:border-t md:border-line md:bg-transparent md:px-0 md:pt-3">
              <p class="text-ui text-brand">{{ records.error }}</p>
              <Button type="button" variant="ghost" size="sm" class="min-h-11" @click="loadToday(true)">重新读取</Button>
            </div>
            <div v-else-if="!records.items.length" class="max-md:overflow-hidden max-md:rounded-2xl max-md:bg-side/55">
              <p class="px-3.5 py-3 text-ui text-ink-3 md:border-t md:border-line md:px-0">记录都已经编进故事了。</p>
              <a
                href="/diaries"
                class="flex min-h-11 items-center justify-between border-t border-line/70 px-3.5 py-2 text-row font-medium text-accent-brand transition active:bg-chip md:hidden"
                @click.prevent="navigate('/diaries')"
              >
                <span>全部记录</span>
                <IconChevronRight class="size-4" aria-hidden="true" />
              </a>
            </div>
            <div v-else class="max-md:overflow-hidden max-md:rounded-2xl max-md:bg-side/55">
              <ul role="list" class="max-md:ios-list max-md:[--ios-divider-inset:1rem] md:divide-y md:divide-line md:border-t md:border-line">
                <li v-for="{ note, preview } in previewRecords" :key="note.noteId" class="group space-y-2 px-3.5 py-2.5 transition hover:bg-side/60 max-md:[&:nth-child(n+5)]:hidden md:px-1.5 md:py-3">
                  <div class="flex items-center gap-3">
                    <a :href="note.href" class="flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-0.5 sm:min-h-0" @click.prevent="navigate(note.href)">
                      <span class="truncate text-row font-medium text-ink">{{ preview.headline }}</span>
                      <span v-if="note.diaryDate || preview.excerpt" class="truncate text-meta tabular-nums text-ink-3">
                        {{ [note.diaryDate, preview.excerpt].filter(Boolean).join(' · ') }}
                      </span>
                    </a>
                    <DropdownMenu :modal="false">
                      <DropdownMenuTrigger as-child>
                        <Button variant="ghost" size="icon" class="size-11 shrink-0 rounded-full text-ink-2 sm:size-11 md:hidden" :aria-label="'记录操作：' + note.title">
                          <IconCheck v-if="copiedId === note.noteId" class="size-5" />
                          <MoreHorizontal v-else class="size-5" aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" class="rounded-xl bg-paper p-1.5">
                        <DropdownMenuItem class="min-h-11 text-row" @select="copyPrompt(note)"><Copy />复制给 AI 的指令</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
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
              <a
                href="/diaries"
                class="flex min-h-11 items-center justify-between border-t border-line/70 px-3.5 py-2 text-row font-medium text-accent-brand transition active:bg-chip md:hidden"
                @click.prevent="navigate('/diaries')"
              >
                <span>全部记录</span>
                <IconChevronRight class="size-4" aria-hidden="true" />
              </a>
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

    <TodayQuickNoteSheet
      v-model:open="metaOpen"
      :meta="meta"
      :tag-error="tagError"
      :projects="projects"
    />
  </main>
</template>
