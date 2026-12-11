<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { LIBRARY, loadLibrary } from '../library/library'
import { loadCanon, pendingDecisionCount } from '../projects/decisions'
import { workbenchHref, workbenchStep, type WorkbenchStep } from '../router'
import { invoke } from '../api/invoke'
import CanonTab from '../projects/CanonTab.vue'
import ProjectIdentity from './ProjectIdentity.vue'
import WorkbenchHeader from './WorkbenchHeader.vue'
import WorldStep from './WorldStep.vue'
import CastStep from './CastStep.vue'
import StoryStep from './StoryStep.vue'
import ExportStep from './ExportStep.vue'
import GalleryStep from './GalleryStep.vue'

const props = defineProps<{ projectId: string, initialStep?: string }>()
const navigate = inject<(path: string) => void>('navigate')!
const routePath = inject<Ref<string>>('routePath')!
const step = computed(() => workbenchStep(props.initialStep))
// 作品页标签按创作顺序排列（PRODUCT.md 网页结构）。
const steps = [
  { id: 'world', label: '① 世界与画风' }, { id: 'cast', label: '② 人物与地点' },
  { id: 'story', label: '③ 章节与正文' }, { id: 'canon', label: '④ 拍板与事实' },
  { id: 'gallery', label: '⑤ 素材画廊' }, { id: 'export', label: '⑥ 导出' },
] as const
const shortNames = { world: '世界', cast: '人物', story: '正文', canon: '拍板', gallery: '画廊', export: '导出' }
const pipeline = ref<HTMLElement>()
const body = ref<InstanceType<typeof ScrollArea>>()
const project = computed(() => LIBRARY.projects.find(item => item.projectId === props.projectId))
const focus = ref<{ kind?: 'character' | 'entity', id?: string, sceneId?: string, draftId?: string }>({})
let timer: ReturnType<typeof setInterval> | undefined
let focusTicket = 0
let disposed = false
function selectStep(value: WorkbenchStep) { navigate(workbenchHref(props.projectId, value)) }
function handleExportGoStep(value: WorkbenchStep, target?: { resourceKind?: string, resourceId?: string }) {
  navigate(workbenchHref(props.projectId, value, target))
}
async function syncFocus() {
  const ticket = ++focusTicket, projectId = props.projectId
  const params = new URLSearchParams(location.search)
  const kind = params.get('focusKind'), id = params.get('focusId') ?? undefined
  focus.value = kind === 'character' || kind === 'entity' ? { kind, id } : kind === 'scene' ? { sceneId: id } : {}
  // Diagnostic targets may be chapters or drafts. Resolve their scene within this project;
  // StoryStep independently verifies ownership before presenting any content.
  if (!id || step.value !== 'story' || !['chapter', 'draft'].includes(kind ?? '')) return
  try {
    const result = kind === 'draft'
      ? await invoke<{ sceneId: string }>('draft.read', { draftId: id })
      : await invoke<{ scenes: { sceneId: string }[] }>('chapter.read', { chapterId: id })
    if (!disposed && ticket === focusTicket && props.projectId === projectId) focus.value = { sceneId: 'sceneId' in result ? result.sceneId : result.scenes[0]?.sceneId, draftId: kind === 'draft' ? id : undefined }
  } catch { /* The chapter list remains usable if the diagnostic target was removed. */ }
}
function refreshCanon() { if (!document.hidden) void loadCanon(props.projectId).catch(() => {}) }
watch(() => [props.projectId, props.initialStep, routePath.value], async () => {
  void syncFocus()
  refreshCanon()
  await nextTick()
  pipeline.value?.querySelector<HTMLElement>('[aria-current="step"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  body.value?.$el.scrollTo({ top: 0 })
}, { immediate: true })
onMounted(() => {
  timer = setInterval(refreshCanon, 30000)
  window.addEventListener('focus', refreshCanon)
  document.addEventListener('visibilitychange', refreshCanon)
  window.addEventListener('sth:navigate', syncFocus)
  window.addEventListener('popstate', syncFocus)
})
onBeforeUnmount(() => {
  disposed = true; focusTicket++
  clearInterval(timer)
  window.removeEventListener('focus', refreshCanon)
  document.removeEventListener('visibilitychange', refreshCanon)
  window.removeEventListener('sth:navigate', syncFocus)
  window.removeEventListener('popstate', syncFocus)
})
</script>

<template>
  <section class="flex h-dvh min-w-0 flex-col overflow-hidden bg-side text-ink" data-workbench>
    <WorkbenchHeader :project-id="projectId" />
    <nav ref="pipeline" aria-label="作品审阅流程" class="scroll-sth flex flex-none gap-4 overflow-x-auto border-b border-line bg-paper px-4 sm:gap-7 sm:px-8">
      <Button v-for="item in steps" :key="item.id" variant="ghost" :aria-label="item.label" :data-short="shortNames[item.id]" :aria-current="step === item.id ? 'step' : undefined" class="h-12 shrink-0 rounded-none border-b-2 border-transparent px-1 text-ui text-ink-2 hover:bg-transparent aria-[current=step]:font-semibold aria-[current=step]:text-ink aria-[current=step]:border-ink" @click="selectStep(item.id)">
        <span class="sr-only sm:not-sr-only">{{ item.label }}</span><Badge v-if="item.id === 'canon' && pendingDecisionCount(projectId) > 0" variant="secondary" class="bg-chip text-meta text-ink-2" :aria-label="`${pendingDecisionCount(projectId)} 条待确认提案`">{{ pendingDecisionCount(projectId) }}</Badge>
      </Button>
    </nav>
    <ScrollArea ref="body" class="min-h-0 flex-1" data-workbench-body>
      <main class="mx-auto max-w-6xl px-4 py-6 sm:px-8">
        <div v-if="!project && LIBRARY.state === 'loading'" role="status" class="text-ui text-ink-2">正在读取作品…</div>
        <div v-else-if="!project" class="space-y-4 rounded-lg border border-line bg-paper p-5">
          <h1 class="text-head font-semibold">{{ LIBRARY.state === 'error' ? '作品列表没有读出来' : '没有找到这个作品' }}</h1>
          <Button v-if="LIBRARY.state === 'error'" variant="outline" @click="loadLibrary().catch(() => {})">重新读取作品</Button>
          <Button v-else variant="outline" @click="navigate('/')">返回工作台首页</Button>
        </div>
        <template v-else>
          <ProjectIdentity :key="projectId" :id="projectId" :title="project.title" :compact="step !== 'world'" />
          <WorldStep v-if="step === 'world'" :key="projectId" :project-id="projectId" @next-step="selectStep('cast')" />
          <CastStep v-else-if="step === 'cast'" :key="projectId" :project-id="projectId" :focus-kind="focus.kind" :focus-id="focus.id" @next-step="selectStep('story')" />
          <StoryStep v-else-if="step === 'story'" :key="projectId" :project-id="projectId" :focus-scene-id="focus.sceneId" :focus-draft-id="focus.draftId" @next-step="selectStep('canon')" />
          <CanonTab v-else-if="step === 'canon'" :key="projectId" :project-id="projectId" />
          <GalleryStep v-else-if="step === 'gallery'" :key="projectId" :project-id="projectId" />
          <ExportStep v-else :project-id="projectId" @go-step="handleExportGoStep" />
        </template>
      </main>
    </ScrollArea>
  </section>
</template>
