<script setup lang="ts">
// 首页「今天」（PRODUCT.md）：速记 → 待我过目 → 还没编入的记录 → 我的作品。不属于任何作品。
import { computed, inject, onMounted, onUnmounted, reactive, ref } from 'vue'
import BookCover from '../workbench/BookCover.vue'
import { resumeHref } from '../workbench/reading'
import { loadProfile, PROJECTS } from '../settings/projects'
import QuietHarbor from '../components/QuietHarbor.vue'
import { ArrowRight, Copy, Plus, PenLine } from '@lucide/vue'
import { Button } from '../components/ui/button'
import { Textarea } from '../components/ui/textarea'
import { ApiError, describe, invoke, newStep, receipt } from '../api/invoke'
import type { Diary } from '../api/types'
import { LIBRARY, loadLibrary } from '../library/library'
import { formatRelativeTime } from '../vault/store'
import { workbenchHref, type WorkbenchStep } from '../router'
import type { ProvenanceState, ResourceKind } from '../vault/types'

const props = withDefaults(defineProps<{ activeConnections?: number }>(), { activeConnections: 0 })
const emit = defineEmits<{ openAiConnect: []; createProject: [] }>()
const navigate = inject<(path: string) => void>('navigate')!

type LoadState = 'loading' | 'ready' | 'error'
type Progress = { scenes: number; adoptedScenes: number; pendingDecisions: number; openQuestions: number }

const kindLabels: Record<ResourceKind, string> = {
  project: '作品', character: '人物', entity: '地点与设定', chapter: '章节', scene: '场景', draft: '正文',
  decision: '拍板', question: '待决问题', fact: '世界事实', asset: '素材', source: '参考资料', diary: '记录',
}
const paths: Partial<Record<ResourceKind, string>> = {
  diary: 'diaries', character: 'characters', entity: 'entities', source: 'sources', scene: 'scenes', draft: 'drafts',
}
const todayLabel = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date())

let disposed = false
const tickets = { review: 0, records: 0 }

// ---- 速记 ----
const draft = ref('')
const saving = ref(false)
const saveError = ref('')
const savedNotice = ref('')
// 结果未确认的那次请求：同样的正文再次提交时先查回执，避免重复记两条。
let pending: { stepId: string; body: string } | undefined

async function saveNote() {
  const body = draft.value
  if (saving.value || !body.trim()) return
  saving.value = true; saveError.value = ''; savedNotice.value = ''
  const retrying = pending?.body === body
  const step = retrying ? pending! : { stepId: newStep(), body }
  pending = step
  try {
    const landed = retrying ? await receipt<Diary>('diary.create', step.stepId) : null
    const saved = landed ?? await invoke<Diary>('diary.create', { body }, { write: true, stepId: step.stepId })
    pending = undefined
    if (disposed) return
    if (draft.value === body) draft.value = ''
    savedNotice.value = `已记下：${saved.title}`
    void loadRecords()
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
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void saveNote() }
}

// ---- 待我过目 ----
const review = reactive({ state: 'loading' as LoadState, items: [] as ProvenanceState[], error: '' })
async function loadReview() {
  const ticket = ++tickets.review
  if (review.state === 'error') review.state = 'loading'
  try {
    const lists = await Promise.all((['unseen_ai', 'discuss'] as const).map(reviewStatus =>
      invoke<{ states: ProvenanceState[] }>('provenance.activity.list', { reviewStatus, limit: 12 })))
    if (disposed || ticket !== tickets.review) return
    review.items = lists.flatMap(list => list.states)
      .sort((a, b) => b.lastEditedAt.localeCompare(a.lastEditedAt)).slice(0, 12)
    review.state = 'ready'
  } catch (error) {
    if (disposed || ticket !== tickets.review) return
    review.error = describe(error); review.state = 'error'
  }
}
const projectSteps: Partial<Record<ResourceKind, WorkbenchStep>> = {
  project: 'world', chapter: 'story', decision: 'canon', question: 'canon', fact: 'canon', asset: 'gallery',
}
function reviewHref(item: ProvenanceState) {
  if (item.resourceKind === 'draft' && item.projectId) return workbenchHref(item.projectId, 'story', item)
  const path = paths[item.resourceKind]
  if (path) return `/${path}/${encodeURIComponent(item.resourceId)}`
  const projectId = item.resourceKind === 'project' ? item.resourceId : item.projectId
  if (!projectId) return '/'
  // 没有独立页面的内容落到作品页对应标签；章节还会定位到它的第一幕。
  const step = projectSteps[item.resourceKind] ?? 'world'
  return workbenchHref(projectId, step, item.resourceKind === 'chapter' ? { resourceKind: 'chapter', resourceId: item.resourceId } : undefined)
}
const statusLabel = (item: ProvenanceState) => item.reviewStatus === 'discuss' ? '待讨论' : 'AI 新写'
const editorLabel = (item: ProvenanceState) => item.lastEditedByKind === 'human' ? '我' : item.lastEditedByLabel

// ---- 还没编入的记录 ----
const records = reactive({ state: 'loading' as LoadState, items: [] as Diary[], error: '' })
const copiedId = ref('')
const copyFallback = reactive({ noteId: '', text: '' })
async function loadRecords() {
  const ticket = ++tickets.records
  if (records.state === 'error') records.state = 'loading'
  try {
    const { items } = await invoke<{ items: Diary[] }>('diary.list', { unusedOnly: true, limit: 10 })
    if (disposed || ticket !== tickets.records) return
    records.items = items; records.state = 'ready'
  } catch (error) {
    if (disposed || ticket !== tickets.records) return
    records.error = describe(error); records.state = 'error'
  }
}
function weavePrompt(note: Diary) {
  return [
    '请把 Sth 里的这条记录编入故事。',
    `记录：${note.title}（noteId ${note.noteId}，修订 ${note.revision}）`,
    '先用 diary.read 读原文，再决定编入哪部作品、哪个场景。',
    '写场景或候选稿时，在 records 里引用这条记录的 noteId 和修订号，这样 Sth 会把它算作已编入。',
  ].join('\n')
}
async function copyPrompt(note: Diary) {
  const text = weavePrompt(note)
  copyFallback.noteId = ''; copiedId.value = ''
  try {
    await navigator.clipboard.writeText(text)
    if (!disposed) copiedId.value = note.noteId
  } catch {
    if (!disposed) { copyFallback.noteId = note.noteId; copyFallback.text = text }
  }
}

// ---- 我的作品 ----
const projectsState = ref<LoadState>('loading')
const projectsError = ref('')
const progress = reactive<Record<string, Progress | 'error'>>({})
const projects = computed(() => LIBRARY.projects)
async function loadProgress(ids: string[]) {
  const queue = [...ids]
  const worker = async () => {
    while (!disposed && queue.length) {
      const projectId = queue.shift()!
      try {
        const [{ counts }] = await Promise.all([
          invoke<{ counts: Progress }>('project.inventory', { projectId }),
          loadProfile(projectId),
        ])
        if (!disposed) progress[projectId] = counts
      } catch {
        if (!disposed) progress[projectId] = 'error'
      }
    }
  }
  await Promise.all([worker(), worker()])
}
async function loadProjects() {
  if (projectsState.value === 'error') projectsState.value = 'loading'
  try {
    await loadLibrary()
    if (disposed) return
    projectsState.value = 'ready'
    void loadProgress(LIBRARY.projects.slice(0, 12).map(project => project.projectId))
  } catch (error) {
    if (disposed) return
    projectsError.value = describe(error); projectsState.value = 'error'
  }
}
function progressLine(projectId: string) {
  if (!(projectId in progress) && projects.value.findIndex(p => p.projectId === projectId) >= 12) return '打开作品查看详情'
  const value = progress[projectId]
  if (value === undefined) return '正在读取进度…'
  if (value === 'error') return '进度暂时读不到'
  return `已采用 ${value.adoptedScenes}/${value.scenes} 幕 · 待拍板 ${value.pendingDecisions} · 待决问题 ${value.openQuestions}`
}

// 助手可能随时写入：回到页面时刷新待过目和未编入的记录。
function onVisible() {
  if (document.visibilityState === 'visible') { void loadReview(); void loadRecords() }
}
onMounted(() => {
  void loadReview(); void loadRecords(); void loadProjects()
  document.addEventListener('visibilitychange', onVisible)
})
onUnmounted(() => {
  disposed = true
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<template>
  <main data-today-page class="overflow-y-auto" aria-labelledby="today-title">
    <div class="mx-auto grid w-full max-w-6xl grid-cols-1 items-start gap-y-8 px-5 pt-4 pb-16 sm:px-8 md:grid-cols-[minmax(0,1fr)_21rem] md:gap-x-14 md:gap-y-10">
      <header class="relative flex min-h-24 items-center justify-between gap-2 md:col-span-2">
        <div class="shrink-0 space-y-1">
          <h1 id="today-title" class="text-title font-semibold tracking-tight text-ink">今天</h1>
          <p class="text-ui text-ink-2">{{ todayLabel }}</p>
        </div>
        <QuietHarbor class="min-w-0 max-w-lg flex-1" />
      </header>

      <div class="min-w-0 space-y-8 md:space-y-10">
        <section data-today-section="note" class="space-y-3 rounded-xl border border-input bg-paper p-5 shadow-paper focus-within:border-ring sm:p-6">
          <h2 class="text-head font-semibold text-ink"><label for="today-note-input" class="flex items-center gap-2"><PenLine class="size-5" aria-hidden="true" />随手记一笔</label></h2>
          <Textarea id="today-note-input" v-model="draft" rows="3" class="min-h-24 rounded-none border-0 px-0 text-body shadow-none focus-visible:ring-0 sm:text-body"
            placeholder="一句话也行，标题和日期都可以不填" @keydown="onNoteKey" />
          <div class="flex flex-row-reverse flex-wrap items-center gap-3 border-t border-line pt-3">
            <Button type="button" class="min-h-11 sm:min-h-9" :disabled="saving || !draft.trim()" @click="saveNote">
              {{ saving ? '正在保存…' : '记下' }}<ArrowRight class="size-4" aria-hidden="true" />
            </Button>
            <p v-if="saveError" role="alert" class="text-ui text-brand">{{ saveError }}</p>
            <p v-else-if="savedNotice" role="status" class="break-words text-ui text-ink-2">{{ savedNotice }}</p>
          </div>
        </section>

        <section data-today-section="review" aria-labelledby="today-review" class="min-w-0 space-y-3" :aria-busy="review.state === 'loading'">
          <h2 id="today-review" class="text-head font-semibold text-ink">待我过目</h2>
          <p v-if="review.state === 'loading'" class="text-ui text-ink-3">正在读取…</p>
          <div v-else-if="review.state === 'error'" role="alert" class="flex flex-wrap items-center gap-2">
            <p class="text-ui text-brand">{{ review.error }}</p>
            <Button type="button" variant="ghost" class="min-h-11 sm:min-h-9" @click="loadReview">重新读取</Button>
          </div>
          <p v-else-if="!review.items.length" class="text-ui text-ink-2">没有新的改动。助手写入或改过的内容会出现在这里。</p>
          <ul v-else role="list" class="divide-y divide-line border-y border-line">
            <li v-for="item in review.items" :key="`${item.resourceKind}:${item.resourceId}`">
              <a :href="reviewHref(item)" class="flex min-h-11 items-start gap-3 px-4 py-3 hover:bg-sel-paper" @click.prevent="navigate(reviewHref(item))">
                <span class="min-w-0 flex-1">
                  <span class="block break-words text-ui text-ink">{{ item.title }}</span>
                  <span class="block text-meta text-ink-3">
                    {{ kindLabels[item.resourceKind] }} · {{ statusLabel(item) }} · 最后编辑：{{ editorLabel(item) }} · {{ formatRelativeTime(item.lastEditedAt) }}
                  </span>
                </span>
                <ArrowRight class="mt-1 size-4 shrink-0 text-ink-3" aria-hidden="true" />
              </a>
            </li>
          </ul>
        </section>

        <section data-today-section="records" aria-labelledby="today-records" class="min-w-0 space-y-3" :aria-busy="records.state === 'loading'">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 id="today-records" class="text-head font-semibold text-ink">还没编入的记录</h2>
            <Button v-if="!props.activeConnections" type="button" variant="ghost" class="min-h-11 sm:min-h-9" @click="emit('openAiConnect')">先配对 AI 助手</Button>
          </div>
          <p v-if="records.state === 'loading'" class="text-ui text-ink-3">正在读取…</p>
          <div v-else-if="records.state === 'error'" role="alert" class="flex flex-wrap items-center gap-2">
            <p class="text-ui text-brand">{{ records.error }}</p>
            <Button type="button" variant="ghost" class="min-h-11 sm:min-h-9" @click="loadRecords">重新读取</Button>
          </div>
          <p v-else-if="!records.items.length" class="text-ui text-ink-2">记录都已经编进故事了。</p>
          <ul v-else role="list" class="divide-y divide-line border-y border-line">
            <li v-for="note in records.items" :key="note.noteId" class="space-y-2 px-4 py-3">
              <div class="flex flex-wrap items-start gap-3">
                <a :href="note.href" class="min-h-11 min-w-0 flex-1 hover:underline sm:min-h-0" @click.prevent="navigate(note.href)">
                  <span :class="['block break-words text-ui', note.untitled ? 'text-ink-2' : 'text-ink']">{{ note.title }}</span>
                  <span v-if="note.diaryDate" class="block text-meta text-ink-3">{{ note.diaryDate }}</span>
                </a>
                <Button type="button" variant="outline" size="sm" class="min-h-11 sm:min-h-8" @click="copyPrompt(note)">
                  <Copy class="size-4" aria-hidden="true" />{{ copiedId === note.noteId ? '已复制' : '复制给 AI 的指令' }}
                </Button>
              </div>
              <div v-if="copyFallback.noteId === note.noteId" role="alert" class="space-y-1">
                <p class="text-meta text-brand">无法写入剪贴板，请手动复制下面的指令：</p>
                <p class="select-all whitespace-pre-wrap break-words rounded-md bg-side px-3 py-2 text-meta text-ink-2">{{ copyFallback.text }}</p>
              </div>
            </li>
          </ul>
        </section>

      </div>
      <section data-today-section="projects" aria-labelledby="today-projects" class="min-w-0 space-y-4 md:border-l md:border-line md:pl-8">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 id="today-projects" class="text-head font-semibold text-ink">我的作品</h2>
          <Button type="button" variant="outline" class="min-h-11 sm:min-h-9" @click="emit('createProject')">
            <Plus class="size-4" aria-hidden="true" />新建作品
          </Button>
        </div>
        <p v-if="projectsState === 'loading'" class="text-ui text-ink-3">正在读取…</p>
        <div v-else-if="projectsState === 'error'" role="alert" class="flex flex-wrap items-center gap-2">
          <p class="text-ui text-brand">{{ projectsError }}</p>
          <Button type="button" variant="ghost" class="min-h-11 sm:min-h-9" @click="loadProjects">重新读取</Button>
        </div>
        <p v-else-if="!projects.length" class="text-ui text-ink-2">还没有作品。记录可以先放着，有了作品再让助手编进去。</p>
        <ul v-else role="list" class="divide-y divide-line border-t border-line">
          <li v-for="project in projects" :key="project.projectId" class="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-3 py-5">
            <BookCover :id="project.projectId" :title="project.title" class="w-16" />
            <div class="min-w-0 space-y-1">
              <h3 class="flex items-start gap-2 break-words text-row font-semibold text-ink"><span class="min-w-0">{{ project.title }}</span></h3>
              <p v-if="PROJECTS.profiles[project.projectId]?.summary" class="line-clamp-2 break-words text-ui text-ink-2">{{ PROJECTS.profiles[project.projectId]?.summary }}</p>
              <p class="text-meta text-ink-3">{{ progressLine(project.projectId) }}</p>
            </div>
            <div class="col-span-2 flex flex-wrap gap-1">
              <Button v-if="resumeHref(project.projectId)" variant="outline" size="sm" :aria-label="`继续阅读：${project.title}`" @click="navigate(resumeHref(project.projectId))">继续阅读</Button>
              <Button type="button" class="min-h-11 sm:min-h-9" :aria-label="`打开作品：${project.title}`"
                @click="navigate(workbenchHref(project.projectId))">打开作品</Button>
              <Button type="button" variant="ghost" class="min-h-11 sm:min-h-9" :aria-label="`打开资产馆：${project.title}`"
                @click="navigate(`/?projectId=${encodeURIComponent(project.projectId)}`)">资产馆</Button>
            </div>
          </li>
        </ul>
      </section>
    </div>
  </main>
</template>
