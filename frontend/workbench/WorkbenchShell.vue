<script setup lang="ts">
// 作品内部画布容器：承接六类作品能力区并同步深链接、专注写作状态与提案自动刷新。
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { invoke } from '../api/invoke'
import { subscribeLiveEvents } from '../api/live-events'
import { LIBRARY, loadLibrary } from '../library/library'
import { useRouter } from '../navigation/context'
import { lazyView } from '../navigation/lazy'
import { loadCanon } from '../projects/decisions'
import { workbenchHref, workbenchStep, type WorkbenchStep } from '../router'

const WorldStep = lazyView(() => import('./WorldStep.vue'))
const CastStep = lazyView(() => import('./CastStep.vue'))
const StoryStep = lazyView(() => import('./StoryStep.vue'))
const CanonTab = lazyView(() => import('../projects/CanonTab.vue'))
const GalleryStep = lazyView(() => import('./GalleryStep.vue'))
const ExportStep = lazyView(() => import('./ExportStep.vue'))

const props = defineProps<{ projectId: string; initialStep?: string }>()
const immersive = defineModel<boolean>('immersive', { default: false })
const { navigate, routePath } = useRouter()
const step = computed(() => workbenchStep(props.initialStep))

const body = ref<HTMLElement>()
const project = computed(() => LIBRARY.projects.find(item => item.projectId === props.projectId))
const focus = ref<{ kind?: 'character' | 'entity'; id?: string; sceneId?: string; draftId?: string }>({})

let timer: ReturnType<typeof setInterval> | undefined
let liveCanonTimer: ReturnType<typeof setTimeout> | undefined
let unsubscribeLiveEvents: (() => void) | undefined
let focusTicket = 0
let disposed = false

function selectStep(value: WorkbenchStep) {
  navigate(workbenchHref(props.projectId, value))
}

function handleExportGoStep(value: WorkbenchStep, target?: { resourceKind?: string; resourceId?: string }) {
  navigate(workbenchHref(props.projectId, value, target))
}

async function syncFocus() {
  const ticket = ++focusTicket
  const projectId = props.projectId
  const params = new URLSearchParams(location.search)
  const kind = params.get('focusKind')
  const id = params.get('focusId') ?? undefined
  focus.value = kind === 'character' || kind === 'entity' ? { kind, id } : kind === 'scene' ? { sceneId: id } : {}
  // Diagnostic targets may be chapters or drafts. Resolve their scene within this project;
  // StoryStep independently verifies ownership before presenting any content.
  if (!id || step.value !== 'story' || !['chapter', 'draft'].includes(kind ?? '')) return
  try {
    const result = kind === 'draft'
      ? await invoke<{ sceneId: string }>('draft.read', { draftId: id })
      : await invoke<{ scenes: { sceneId: string }[] }>('chapter.read', { chapterId: id })
    if (!disposed && ticket === focusTicket && props.projectId === projectId) {
      focus.value = {
        sceneId: 'sceneId' in result ? result.sceneId : result.scenes[0]?.sceneId,
        draftId: kind === 'draft' ? id : undefined,
      }
    }
  } catch {
    /* The chapter list remains usable if the diagnostic target was removed. */
  }
}

function refreshCanon() {
  if (!document.hidden) void loadCanon(props.projectId).catch(() => {})
}

watch(
  () => [props.projectId, step.value],
  () => {
    immersive.value = false
  },
)

watch(
  () => [props.projectId, props.initialStep, routePath.value],
  async () => {
    void syncFocus()
    refreshCanon()
    body.value?.scrollTo({ top: 0 })
  },
  { immediate: true },
)

onMounted(() => {
  timer = setInterval(refreshCanon, 30000)
  window.addEventListener('focus', refreshCanon)
  document.addEventListener('visibilitychange', refreshCanon)
  window.addEventListener('sth:navigate', syncFocus)
  window.addEventListener('popstate', syncFocus)
  unsubscribeLiveEvents = subscribeLiveEvents(event => {
    if (event.type !== 'write') return
    if (!event.operationId.startsWith('decision.') && !event.operationId.startsWith('question.') && !event.operationId.startsWith('story.fact.')) return
    if (event.projectId && event.projectId !== props.projectId) return
    clearTimeout(liveCanonTimer)
    liveCanonTimer = setTimeout(() => {
      if (!disposed) refreshCanon()
    }, 250)
  })
})

onBeforeUnmount(() => {
  disposed = true
  focusTicket++
  clearInterval(timer)
  clearTimeout(liveCanonTimer)
  unsubscribeLiveEvents?.()
  window.removeEventListener('focus', refreshCanon)
  document.removeEventListener('visibilitychange', refreshCanon)
  window.removeEventListener('sth:navigate', syncFocus)
  window.removeEventListener('popstate', syncFocus)
})
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas text-ink" data-workbench>
    <div v-if="!project" class="mx-auto my-10 w-full max-w-md space-y-4 px-5">
      <template v-if="LIBRARY.state === 'loading'">
        <p role="status" class="text-ui text-ink-2">正在读取作品…</p>
      </template>
      <template v-else>
        <h1 class="text-head font-semibold">{{ LIBRARY.state === 'error' ? '作品列表没有读出来' : '没有找到这个作品' }}</h1>
        <Button v-if="LIBRARY.state === 'error'" variant="outline" @click="loadLibrary().catch(() => {})">重新读取作品</Button>
        <Button v-else variant="outline" @click="navigate('/')">返回工作台首页</Button>
      </template>
    </div>

    <template v-else>
      <Transition name="view-fade" mode="out-in">
        <StoryStep
          v-if="step === 'story'"
          :key="`${projectId}-story`"
          v-model:immersive="immersive"
          :project-id="projectId"
          :focus-scene-id="focus.sceneId"
          :focus-draft-id="focus.draftId"
          @next-step="selectStep('canon')"
        />
        <CastStep
          v-else-if="step === 'cast'"
          :key="`${projectId}-cast`"
          :project-id="projectId"
          :focus-kind="focus.kind"
          :focus-id="focus.id"
          @next-step="selectStep('story')"
        />
        <main v-else ref="body" :key="`${projectId}-${step}`" class="min-h-0 flex-1 overflow-y-auto" data-workbench-body>
          <div class="mx-auto max-w-5xl px-5 py-8 pb-32 sm:px-10 md:pb-24">
            <WorldStep v-if="step === 'world'" :key="projectId" :project-id="projectId" @next-step="selectStep('cast')" />
            <CanonTab v-else-if="step === 'canon'" :key="projectId" :project-id="projectId" />
            <GalleryStep v-else-if="step === 'gallery'" :key="projectId" :project-id="projectId" />
            <ExportStep v-else :project-id="projectId" @go-step="handleExportGoStep" />
          </div>
        </main>
      </Transition>
    </template>
  </section>
</template>
