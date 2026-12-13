<script setup lang="ts">
// 首页「今天」（PRODUCT.md）：极简排版阅读流 —— 速记 → 待我过目 → 还没编入的记录 → 我的作品。
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { ArrowRight, Check, Copy, Plus } from '@lucide/vue'
import { ApiError, callOperation, describe, newStep, receipt } from '../api/invoke'
import { mobileSync } from '../api/mobile-sync'
import { subscribeLiveEvents } from '../api/live-events'
import { getWorkspaceToday } from '../api/query-cache'
import type { ProvenanceState, ResourceKind } from '../api/provenance-types'
import type { Diary } from '../api/types'
import ProvenanceBadge from '../components/ProvenanceBadge.vue'
import { Button } from '../components/ui/button'
import { Textarea } from '../components/ui/textarea'
import { LIBRARY, loadLibrary } from '../library/library'
import { formatRelativeTime } from '../lib/time'
import { registerLeaveGuard } from '../navigation/guards'
import { useRouter } from '../navigation/context'
import { workbenchHref, type WorkbenchStep } from '../router'
import BookCover from '../workbench/BookCover.vue'
import { recordPrompt } from '../records/prompt'
import { resumeHref } from '../workbench/reading'

const props = withDefaults(defineProps<{ activeConnections?: number }>(), { activeConnections: 0 })
const emit = defineEmits<{ openAiConnect: []; createProject: [] }>()
const { navigate } = useRouter()

type LoadState = 'loading' | 'ready' | 'error'
type ReviewFilter = 'all' | 'unseen_ai' | 'discuss'
type Progress = { scenes: number; adoptedScenes: number; pendingDecisions: number; openQuestions: number }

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
const todayLabel = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date())

let disposed = false
const tickets = { today: 0 }
let liveRefreshTimer: ReturnType<typeof setTimeout> | undefined
let unsubscribeLiveEvents: (() => void) | undefined

// ---- 速记 ----
const draft = ref('')
const saving = ref(false)
const saveError = ref('')
const savedNotice = ref('')
let pending: { stepId: string; body: string } | undefined

const unregisterDraft = registerLeaveGuard({
  id: 'today-note',
  isDirty: () => !!draft.value.trim() || saving.value || !!pending,
  discard: () => { draft.value = '' },
})
onUnmounted(unregisterDraft)

async function saveNote() {
  const body = draft.value
  if (saving.value || !body.trim()) return
  saving.value = true
  saveError.value = ''
  savedNotice.value = ''
  const retrying = pending?.body === body
  const step = retrying ? pending! : { stepId: newStep(), body }
  pending = step
  try {
    const landed = retrying ? await receipt<Diary>('diary.create', step.stepId) : null
    const saved = landed ?? (await callOperation('diary.create', { body }, { write: true, stepId: step.stepId }))
    pending = undefined
    if (disposed) return
    if (draft.value === body) draft.value = ''
    savedNotice.value = `已记下：${saved.title}`
    void loadToday(true)
  } catch (error) {
    if (disposed) return
    const uncertain = error instanceof ApiError && error.kind === 'network'
    if (!uncertain) pending = undefined
    saveError.value = uncertain ? '保存结果未确认。内容还在，再点一次「记下」会先核对是否已经保存。' : describe(error)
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
function reviewHref(item: ProvenanceState) {
  if (item.resourceKind === 'draft' && item.projectId) return workbenchHref(item.projectId, 'story', item)
  if ((item.resourceKind === 'character' || item.resourceKind === 'entity') && item.projectId) {
    return workbenchHref(item.projectId, 'cast', item)
  }
  const projectId = item.resourceKind === 'project' ? item.resourceId : item.projectId
  if (projectId && projectSteps[item.resourceKind]) {
    const step = projectSteps[item.resourceKind]!
    const target = ['chapter', 'character', 'entity'].includes(item.resourceKind)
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
const statusLabel = (item: ProvenanceState) => (item.reviewStatus === 'discuss' ? '待讨论' : 'AI 新写')
const editorLabel = (item: ProvenanceState) => (item.lastEditedByKind === 'human' ? '我' : item.lastEditedByLabel)

// ---- 还没编入的记录 ----
type TodayRecord = Omit<Diary, 'character' | 'sourcePins'>
const records = reactive({ state: 'loading' as LoadState, items: [] as TodayRecord[], error: '' })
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

// ---- 我的作品 ----
const projectsState = ref<LoadState>('loading')
const projectsError = ref('')
const projectSummary = reactive<Record<string, string>>({})
const progress = reactive<Record<string, Progress>>({})
const projects = computed(() => LIBRARY.projects)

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

function progressLine(projectId: string) {
  const value = progress[projectId]
  if (!value) return '打开作品查看详情'
  return `已采用 ${value.adoptedScenes}/${value.scenes} 幕 · 待拍板 ${value.pendingDecisions} · 待决问题 ${value.openQuestions}`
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
  <main data-today-page class="min-h-0 flex-1 overflow-y-auto bg-canvas" aria-labelledby="today-title">
    <div class="mx-auto w-full max-w-5xl space-y-8 px-4 pt-6 pb-28 sm:px-8 sm:pt-10 md:pb-16">
      <header class="flex flex-wrap items-end justify-between gap-4">
        <div class="space-y-0.5">
          <p class="text-meta font-medium tracking-wide text-ink-3">{{ todayLabel }}</p>
          <h1 id="today-title" class="text-title font-bold tracking-tight text-ink">今天</h1>
        </div>
        <Button v-if="!props.activeConnections" type="button" variant="ghost" size="sm" class="atelier-pill rounded-full px-3.5 text-ink-2" @click="emit('openAiConnect')">
          配对 AI 助手
        </Button>
        <div v-else class="atelier-pill inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-meta font-medium text-ink-2">
          <span class="size-2 rounded-full bg-prov-ai" aria-hidden="true" />
          <span>AI 已就绪</span>
        </div>
      </header>

      <!-- 随手记一笔（苹果手记悬浮纸卡） -->
      <section
        data-today-section="note"
        class="atelier-card rounded-3xl p-4 transition focus-within:ring-2 focus-within:ring-ring/20 sm:p-6"
      >
        <p v-if="mobileSync.pending" role="status" class="mb-2 text-meta text-ink-2">本机速记尚未确认提交，联网后自动重试。</p>
        <label for="today-note-input" class="sr-only">随手记一笔</label>
        <Textarea
          id="today-note-input"
          v-model="draft"
          rows="4"
          class="min-h-28 resize-none rounded-none border-0 bg-transparent px-0 py-0 text-body shadow-none focus-visible:ring-0 sm:text-body"
          placeholder="随手记一笔，一句话也行，标题和日期都可以不填…"
          @keydown="onNoteKey"
        />
        <div class="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <div class="min-w-0 flex-1">
            <p v-if="saveError" role="alert" class="text-ui text-brand">{{ saveError }}</p>
            <p v-else-if="savedNotice" role="status" class="break-words text-ui text-ink-2">{{ savedNotice }}</p>
            <p v-else class="hidden text-meta text-ink-3 sm:block">随记归档 · ⌘ / Ctrl + Enter 保存</p>
          </div>
          <Button type="button" size="sm" class="min-h-11 rounded-full px-4 font-semibold sm:min-h-8" :disabled="saving || !draft.trim()" @click="saveNote">
            {{ saving ? '正在保存…' : '记下' }}<ArrowRight class="size-4" aria-hidden="true" />
          </Button>
        </div>
      </section>

      <!-- 待我过目 & 未编入记录（iOS Grouped Inset 卡） -->
      <section data-today-section="review" aria-labelledby="today-review" class="space-y-3" :aria-busy="review.state === 'loading'">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 id="today-review" class="text-head font-semibold tracking-tight text-ink">待我过目</h2>
          <div v-if="review.items.length" role="group" aria-label="筛选待过目内容" class="atelier-seg flex flex-wrap gap-0.5">
            <Button
              v-for="[value, label] in ([['all', '全部'], ['unseen_ai', 'AI 新写'], ['discuss', '待讨论']] as const)"
              :key="value"
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-11 rounded-lg px-2.5 text-meta font-medium sm:min-h-7"
              :class="review.filter === value ? 'bg-paper text-ink shadow-xs' : 'text-ink-2 hover:bg-transparent'"
              :aria-pressed="review.filter === value"
              @click="review.filter = value"
            >
              {{ label }}
            </Button>
          </div>
        </div>
        <p v-if="review.actionError" role="alert" class="text-ui text-brand">{{ review.actionError }}</p>
        <div v-if="review.state === 'loading'" role="status" class="atelier-card space-y-2.5 rounded-2xl p-4">
          <span class="sr-only">正在读取…</span>
          <div class="atelier-skeleton h-10 w-full animate-pulse" aria-hidden="true" />
          <div class="atelier-skeleton h-10 w-4/5 animate-pulse" aria-hidden="true" />
        </div>
        <div v-else-if="review.state === 'error'" role="alert" class="flex flex-wrap items-center gap-2">
          <p class="text-ui text-brand">{{ review.error }}</p>
          <Button type="button" variant="ghost" size="sm" @click="loadToday(true)">重新读取</Button>
        </div>
        <p v-else-if="!visibleReviewItems.length" class="atelier-inset rounded-2xl px-4 py-3.5 text-ui text-ink-2">
          {{ review.items.length ? '当前筛选下没有内容。' : '没有新的改动。助手写入或改过的内容会出现在这里。' }}
        </p>
        <ul v-else role="list" class="atelier-card divide-y divide-line overflow-hidden rounded-2xl">
          <li v-for="item in visibleReviewItems" :key="reviewKey(item)" class="flex flex-wrap items-center gap-2 px-4 py-3 transition hover:bg-sel-paper/70">
            <a :href="reviewHref(item)" class="flex min-h-11 min-w-0 flex-1 items-start gap-3 py-0.5" @click.prevent="navigate(reviewHref(item))">
              <span class="min-w-0 flex-1 space-y-1">
                <span class="block break-words text-ui font-medium text-ink">{{ item.title }}</span>
                <span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-ink-3">
                  <ProvenanceBadge :state="item" compact class="shrink-0 whitespace-nowrap" />
                  <span>{{ kindLabels[item.resourceKind] }} · {{ statusLabel(item) }} · 最后编辑：{{ editorLabel(item) }} · {{ formatRelativeTime(item.lastEditedAt) }}</span>
                </span>
              </span>
              <ArrowRight class="mt-1 size-4 shrink-0 text-ink-3" aria-hidden="true" />
            </a>
            <Button
              type="button"
              variant="outline"
              size="sm"
              class="min-h-11 shrink-0 rounded-full px-3 sm:min-h-8"
              :aria-label="`标记已阅：${item.title}`"
              :disabled="reviewingKeys.has(reviewKey(item))"
              @click="markReviewed(item)"
            >
              <Check class="size-4" aria-hidden="true" />已阅
            </Button>
          </li>
        </ul>
      </section>

      <!-- 还没编入的记录 -->
      <section data-today-section="records" aria-labelledby="today-records" class="space-y-3" :aria-busy="records.state === 'loading'">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 id="today-records" class="text-head font-semibold tracking-tight text-ink">还没编入的记录</h2>
          <Button as="a" href="/diaries" variant="ghost" size="sm" class="rounded-full text-ui text-primary" @click.prevent="navigate('/diaries')">全部记录</Button>
        </div>
        <div v-if="records.state === 'loading'" role="status" class="atelier-card space-y-2.5 rounded-2xl p-4">
          <span class="sr-only">正在读取…</span>
          <div class="atelier-skeleton h-10 w-full animate-pulse" aria-hidden="true" />
          <div class="atelier-skeleton h-10 w-3/4 animate-pulse" aria-hidden="true" />
        </div>
        <div v-else-if="records.state === 'error'" role="alert" class="flex flex-wrap items-center gap-2">
          <p class="text-ui text-brand">{{ records.error }}</p>
          <Button type="button" variant="ghost" size="sm" @click="loadToday(true)">重新读取</Button>
        </div>
        <p v-else-if="!records.items.length" class="atelier-inset rounded-2xl px-4 py-3.5 text-ui text-ink-2">记录都已经编进故事了。</p>
        <ul v-else role="list" class="atelier-card divide-y divide-line overflow-hidden rounded-2xl">
          <li v-for="note in records.items" :key="note.noteId" class="space-y-2 px-4 py-3 transition hover:bg-sel-paper/70">
            <div class="flex flex-wrap items-start gap-3">
              <a :href="note.href" class="min-h-11 min-w-0 flex-1 hover:underline sm:min-h-0" @click.prevent="navigate(note.href)">
                <span :class="['block break-words text-ui', note.untitled ? 'text-ink-2' : 'font-medium text-ink']">{{ note.title }}</span>
                <span v-if="note.diaryDate" class="block text-meta text-ink-3">{{ note.diaryDate }}</span>
              </a>
              <Button type="button" variant="outline" size="sm" class="min-h-11 shrink-0 rounded-full px-3 sm:min-h-8" @click="copyPrompt(note)">
                <Copy class="size-4" aria-hidden="true" />{{ copiedId === note.noteId ? '已复制' : '复制给 AI 的指令' }}
              </Button>
            </div>
            <div v-if="copyFallback.noteId === note.noteId" role="alert" class="space-y-1">
              <p class="text-meta text-brand">无法写入剪贴板，请手动复制下面的指令：</p>
              <p class="select-all whitespace-pre-wrap break-words rounded-xl bg-side px-3 py-2 text-meta text-ink-2">{{ copyFallback.text }}</p>
            </div>
          </li>
        </ul>
      </section>

      <!-- 我的作品书架 -->
      <section data-today-section="projects" aria-labelledby="today-projects" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 id="today-projects" class="text-head font-semibold tracking-tight text-ink">我的作品</h2>
          <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full px-3.5 sm:min-h-8" @click="emit('createProject')">
            <Plus class="size-4" aria-hidden="true" />新建作品
          </Button>
        </div>
        <div v-if="projectsState === 'loading'" role="status" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <span class="sr-only">正在读取…</span>
          <div class="atelier-card space-y-3 rounded-3xl p-4 sm:p-5">
            <div class="flex gap-4">
              <div class="atelier-skeleton h-20 w-16 shrink-0 animate-pulse" aria-hidden="true" />
              <div class="flex-1 space-y-2">
                <div class="atelier-skeleton h-5 w-2/3 animate-pulse" aria-hidden="true" />
                <div class="atelier-skeleton h-4 w-full animate-pulse" aria-hidden="true" />
                <div class="atelier-skeleton h-4 w-4/5 animate-pulse" aria-hidden="true" />
              </div>
            </div>
          </div>
          <div class="atelier-card hidden space-y-3 rounded-3xl p-4 sm:block sm:p-5">
            <div class="flex gap-4">
              <div class="atelier-skeleton h-20 w-16 shrink-0 animate-pulse" aria-hidden="true" />
              <div class="flex-1 space-y-2">
                <div class="atelier-skeleton h-5 w-1/2 animate-pulse" aria-hidden="true" />
                <div class="atelier-skeleton h-4 w-full animate-pulse" aria-hidden="true" />
                <div class="atelier-skeleton h-4 w-3/4 animate-pulse" aria-hidden="true" />
              </div>
            </div>
          </div>
        </div>
        <div v-else-if="projectsState === 'error'" role="alert" class="flex flex-wrap items-center gap-2">
          <p class="text-ui text-brand">{{ projectsError }}</p>
          <Button type="button" variant="ghost" size="sm" @click="loadToday(true)">重新读取</Button>
        </div>
        <p v-else-if="!projects.length" class="atelier-card rounded-2xl p-5 text-ui text-ink-2">还没有作品。记录可以先放着，随时建一部新作品再让助手编进去。</p>
        <ul v-else role="list" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <li
            v-for="project in projects"
            :key="project.projectId"
            class="atelier-card flex min-w-0 flex-col justify-between gap-4 rounded-3xl p-4 transition hover:-translate-y-0.5 sm:p-5"
          >
            <div class="flex min-w-0 items-start gap-4">
              <BookCover :id="project.projectId" :title="project.title" class="w-16 shrink-0 rounded-xl" />
              <div class="min-w-0 flex-1 space-y-1.5">
                <h3 class="break-words text-row font-semibold tracking-tight text-ink">{{ project.title }}</h3>
                <p v-if="projectSummary[project.projectId]" class="line-clamp-2 break-words text-meta text-ink-2">{{ projectSummary[project.projectId] }}</p>
                <p class="text-meta text-ink-3">{{ progressLine(project.projectId) }}</p>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <Button
                v-if="resumeHref(project.projectId)"
                variant="outline"
                size="sm"
                class="min-h-11 flex-1 rounded-full sm:min-h-8"
                :aria-label="`继续阅读：${project.title}`"
                @click="navigate(resumeHref(project.projectId))"
              >
                继续阅读
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                class="min-h-11 flex-1 rounded-full sm:min-h-8"
                :aria-label="`打开作品：${project.title}`"
                @click="navigate(workbenchHref(project.projectId))"
              >
                打开作品
              </Button>
            </div>
          </li>
        </ul>
      </section>
    </div>
  </main>
</template>
