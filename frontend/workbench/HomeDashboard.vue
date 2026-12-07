<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import { ArrowRight, Check, Link2, Plus } from '@lucide/vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { describe } from '../api/invoke'
import { LIBRARY, loadLibrary } from '../library/library'
import { CANON, loadCanon } from '../projects/decisions'
import { PROJECTS, checkPack, loadProfile } from '../settings/projects'
import type { ProjectProfile } from '../settings/project-types'

const props = withDefaults(defineProps<{ activeConnections?: number }>(), { activeConnections: 0 })
type Step = 'world' | 'cast' | 'story' | 'canon' | 'export'
const emit = defineEmits<{
  openProject: [projectId: string, step?: Step]
  openAiConnect: []
  createProject: []
  openDiary: []
}>()

const kindNames: Record<ProjectProfile['kind'], string> = { standalone: '独立作品', universe: '母宇宙', world: '子世界' }
const connectionLabel = computed(() => props.activeConnections > 0 ? `AI 已连接 (${props.activeConnections})` : '配对 AI 助手')
const loading = reactive<Record<string, boolean>>({})
const libraryError = ref('')
const refreshing = ref(false)
const queue = new Set<string>()
const seen = new Set<string>()
let running = 0
let disposed = false

// Render the catalog immediately. At most two projects enrich concurrently;
// one slow or failed request never gates the rest of the wall.
function enqueue(projectId: string) {
  if (disposed || loading[projectId] || queue.has(projectId)) return
  queue.add(projectId)
  drain()
}
function drain() {
  while (!disposed && running < 2 && queue.size) {
    const projectId = queue.values().next().value!
    queue.delete(projectId)
    if (!LIBRARY.projects.some(project => project.projectId === projectId)) continue
    running++
    loading[projectId] = true
    void Promise.allSettled([
      loadProfile(projectId), checkPack(projectId), loadCanon(projectId),
    ]).then(() => {
      running--
      if (disposed) return
      loading[projectId] = false
      drain()
    })
  }
}
watch(() => LIBRARY.projects.map(project => project.projectId), ids => {
  const current = new Set(ids)
  for (const id of seen) if (!current.has(id)) { seen.delete(id); queue.delete(id) }
  for (const id of ids) {
    if (seen.has(id)) continue
    seen.add(id)
    enqueue(id)
  }
}, { immediate: true })
onUnmounted(() => { disposed = true; queue.clear() })

async function refreshProjects() {
  if (refreshing.value) return
  refreshing.value = true
  libraryError.value = ''
  try {
    await loadLibrary()
    if (!disposed) for (const project of LIBRARY.projects) enqueue(project.projectId)
  } catch (error) {
    if (!disposed) libraryError.value = describe(error)
  } finally {
    if (!disposed) refreshing.value = false
  }
}

const cards = computed(() => LIBRARY.projects.map(project => {
  const id = project.projectId
  const profile = PROJECTS.profiles[id]
  const check = PROJECTS.checks[id]
  const canon = CANON[id]
  const profileReady = PROJECTS.state[id] === 'ready'
  const checkReady = !!check && !PROJECTS.checking[id] && !PROJECTS.checkError[id]
  const canonReady = canon?.loaded && canon.state === 'ready'
  const pending = canonReady ? canon.pendingDecisions.length : undefined
  const chapters = LIBRARY.chapters[id]
  const sceneCount = chapters?.reduce((total, chapter) => total + chapter.sceneCount, 0)
  const bible = profile?.resolvedStyleBible ?? profile?.styleBible
  const hasBible = !!bible && Object.values(bible).some(value => Array.isArray(value) ? value.length > 0 : !!value?.trim())
  const world = profileReady ? !!profile?.summary.trim() && hasBible : undefined
  const cast = checkReady ? check.counts.characters + check.counts.entities > 0 : undefined
  const story = checkReady && sceneCount !== undefined ? sceneCount > 0 && check.counts.adoptedScenes >= sceneCount : undefined
  const canonDone = canonReady && checkReady
    ? (canon.confirmedDecisions.length > 0 || check.counts.facts > 0) && pending === 0 && canon.openQuestions.length === 0
    : undefined
  const exportReady = [world, cast, story, canonDone].some(value => value === undefined) || !checkReady
    ? undefined : !!(world && cast && story && canonDone && check.validation.errors.length === 0)
  const steps = [
    { id: 'world', label: '世界与画风', ready: world },
    { id: 'cast', label: '角色与地点', ready: cast },
    { id: 'story', label: '章节与故事', ready: story },
    { id: 'canon', label: '拍板与事实', ready: canonDone },
    { id: 'export', label: '检查与导出', ready: exportReady },
  ]
  const errors = [PROJECTS.state[id] === 'error' ? PROJECTS.error[id] : '', PROJECTS.checkError[id], canon?.state === 'error' ? canon.error : ''].filter(Boolean)
  return {
    ...project, kind: profile ? kindNames[profile.kind] : '类型待读取',
    summary: profile ? profile.summary.trim() || '还没有简介' : PROJECTS.state[id] === 'error' ? '简介暂不可用' : '正在读取简介…',
    chapters: chapters?.length ?? (checkReady ? check.counts.chapters : undefined),
    characters: checkReady ? check.counts.characters : undefined,
    entities: checkReady ? check.counts.entities : undefined,
    pending, steps, complete: steps.filter(step => step.ready).length,
    progressKnown: steps.every(step => step.ready !== undefined),
    busy: !!loading[id] || queue.has(id) || PROJECTS.state[id] === 'loading' || !!PROJECTS.checking[id] || canon?.state === 'loading',
    error: [...new Set(errors)].join('；'),
  }
}))
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-paper text-ink">
    <ScrollArea class="min-h-0 flex-1">
      <div class="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-10">
        <header class="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div class="min-w-0 flex-1">
            <h1 class="page-title text-balance tracking-tight">Sth 创作审阅工作台</h1>
            <p class="mt-3 text-ui leading-7 text-ink-2">日常对话让 AI 写设定与草稿，在这里集中审阅、传参考图、拍板定稿与导出。</p>
          </div>
          <div class="flex flex-wrap items-center gap-2 lg:justify-end">
            <Button variant="outline" class="text-ui" :aria-label="`AI 助手状态：${connectionLabel}`" @click="emit('openAiConnect')"><Link2 class="size-4" aria-hidden="true" />{{ connectionLabel }}</Button>
            <Button variant="default" class="text-ui" @click="emit('createProject')"><Plus class="size-4" aria-hidden="true" />新建作品</Button>
          </div>
        </header>

        <div v-if="LIBRARY.state === 'error'" role="status" class="mt-8 rounded-lg border border-line bg-paper p-5">
          <p class="text-ui text-brand">{{ libraryError || '作品列表暂时没有读出来。请重试。' }}</p>
          <Button variant="outline" class="mt-3 text-ui" :disabled="refreshing" @click="refreshProjects">{{ refreshing ? '正在重试…' : '重新读取作品' }}</Button>
        </div>
        <p v-if="!LIBRARY.projects.length && LIBRARY.state === 'loading'" role="status" class="mt-10 text-ui text-ink-2">正在读取你的作品…</p>

        <section v-else-if="!LIBRARY.projects.length && LIBRARY.state === 'ready'" class="mt-10">
          <h2 class="text-head font-semibold">从一个想法，走到一部作品</h2>
          <p class="mt-2 text-ui leading-7 text-ink-2">先建作品，或先连接熟悉的 AI 助手。你的每次讨论与审阅，都有一个固定的归处。</p>
          <ol role="list" class="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            <li class="flex flex-col rounded-lg border border-line bg-paper p-5">
              <h3 class="text-row font-semibold">① 建作品或连 AI</h3>
              <p class="mt-3 text-ui leading-7 text-ink-2">给想法起一个名字，把世界设定、人物和故事放进同一部作品。</p>
              <div class="mt-5 flex flex-col items-start gap-2">
                <Button variant="default" class="text-ui" @click="emit('createProject')">新建第一个作品</Button>
                <Button variant="outline" class="text-ui" @click="emit('openAiConnect')">配对 AI 助手</Button>
                <Button variant="ghost" class="text-ui text-ink-2" @click="emit('openDiary')">先记一篇随手日记</Button>
              </div>
            </li>
            <li class="rounded-lg border border-line bg-paper p-5">
              <h3 class="text-row font-semibold">② 对话生成，网页传图微调</h3>
              <p class="mt-3 text-ui leading-7 text-ink-2">让 AI 整理世界与画风、角色与地点、章节与故事。在工作台上传参考图，直接微调设定卡片和正文。</p>
              <p class="mt-5 text-meta leading-relaxed text-ink-2">对话里的成果，会出现在这部作品的五步工作台中。</p>
            </li>
            <li class="rounded-lg border border-line bg-paper p-5">
              <h3 class="text-row font-semibold">③ 拍板定稿，一键导出</h3>
              <p class="mt-3 text-ui leading-7 text-ink-2">逐条审阅 AI 提案，确认后成为正式决定。选好候选稿并定稿采用，再检查与导出 Story Pack。</p>
              <p class="mt-5 text-meta leading-relaxed text-ink-2">默认导出只收录已确认的决定与已采用的场景稿，待拍板的想法仍留在工作区。</p>
            </li>
          </ol>
        </section>

        <section v-else-if="LIBRARY.projects.length" class="mt-10">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 class="text-head font-semibold">你的作品 <span class="ml-2 text-ui font-normal text-ink-2">{{ LIBRARY.projects.length }} 部</span></h2>
            <Button variant="ghost" class="text-ui text-ink-2" :disabled="refreshing || LIBRARY.state === 'loading'" @click="refreshProjects">{{ refreshing || LIBRARY.state === 'loading' ? '正在刷新…' : '刷新作品' }}</Button>
          </div>
          <ul role="list" class="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <li v-for="project in cards" :key="project.projectId" class="flex min-w-0 flex-col rounded-lg border border-line bg-paper p-5">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <h3 class="min-w-0 flex-1 break-words text-head font-semibold">{{ project.title }}</h3>
                <Badge variant="secondary" class="bg-chip text-meta font-normal text-ink-2">{{ project.kind }}</Badge>
              </div>
              <p class="mt-3 line-clamp-3 break-words text-ui leading-7 text-ink-2">{{ project.summary }}</p>
              <dl class="mt-5 grid grid-cols-2 gap-3 rounded-md bg-side p-3">
                <div>
                  <dt class="text-meta text-ink-2">章节</dt>
                  <dd class="mt-1 text-row font-medium tabular-nums">{{ project.chapters ?? '—' }} 章</dd>
                </div>
                <div>
                  <dt class="text-meta text-ink-2">角色 / 实体</dt>
                  <dd class="mt-1 text-row font-medium tabular-nums">{{ project.characters ?? '—' }} / {{ project.entities ?? '—' }}</dd>
                </div>
              </dl>
              <p class="mt-3 text-ui" :class="project.pending ? 'font-semibold text-ink' : 'text-ink-2'">
                {{ project.pending === undefined ? 'AI 提案数待核对' : project.pending > 0 ? `${project.pending} 条 AI 提案待拍板` : '暂无待拍板的 AI 提案' }}
              </p>
              <div class="mt-4 border-t border-line pt-4">
                <p class="text-ui font-medium">{{ project.progressKnown ? `已就绪 ${project.complete} / 5 步` : '五步进度待核对' }}</p>
                <ol role="list" class="mt-2 flex flex-wrap gap-x-3 gap-y-2">
                  <li v-for="step in project.steps" :key="step.id" class="flex items-center gap-1 text-meta text-ink-2">
                    <Check v-if="step.ready" class="size-3" aria-hidden="true" />
                    <span v-else aria-hidden="true">{{ step.ready === undefined ? '—' : '·' }}</span>
                    {{ step.label }}<span class="sr-only">：{{ step.ready === undefined ? '待核对' : step.ready ? '已就绪' : '待完善' }}</span>
                  </li>
                </ol>
              </div>
              <div v-if="project.error" role="status" class="mt-3 text-meta text-brand">
                <p class="break-words">部分概览暂不可用：{{ project.error }}</p>
                <Button variant="ghost" class="mt-1 text-ui text-ink" :disabled="project.busy" @click="enqueue(project.projectId)">重新读取概览</Button>
              </div>
              <p v-else-if="project.busy" class="mt-3 text-meta text-ink-2">正在补齐概览，可直接进入作品。</p>
              <div class="mt-auto flex flex-wrap gap-2 pt-5">
                <Button variant="default" class="text-ui" :aria-label="`进入工作台：${project.title}`" @click="emit('openProject', project.projectId, 'world')">进入工作台<ArrowRight class="size-4" aria-hidden="true" /></Button>
                <Button v-if="project.pending && project.pending > 0" variant="outline" class="text-ui" :aria-label="`去拍板：${project.title}`" @click="emit('openProject', project.projectId, 'canon')">去拍板</Button>
                <Button variant="outline" class="text-ui" :aria-label="`写故事：${project.title}`" @click="emit('openProject', project.projectId, 'story')">写故事</Button>
              </div>
            </li>
          </ul>
          <p class="mt-5 text-meta leading-relaxed text-ink-2">角色与实体按当前默认 Story Pack 范围统计。五步就绪概览检查简介与画风、角色资料、场景采用、主线拍板和导出错误，不代表已经导出。</p>
        </section>
      </div>
    </ScrollArea>
  </section>
</template>
