<script setup lang="ts">
// 作品内部画布容器：承接六类作品能力区并同步深链接、专注写作状态与提案自动刷新。
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { Button } from '@/components/ui/button'
import { invoke } from '../api/invoke'
import { subscribeLiveEvents } from '../api/live-events'
import { LIBRARY, loadLibrary } from '../library/library'
import { useRouter } from '../navigation/context'
import { lazyView } from '../navigation/lazy'
import { routeLoaders } from '../navigation/prefetch'
import { loadCanon } from '../projects/decisions'
import { workbenchHref, workbenchStep, type WorkbenchStep } from '../router'
import ProjectMobileHub from './ProjectMobileHub.vue'
import WorkbenchMobileHeader from './WorkbenchMobileHeader.vue'

const WorldStep = lazyView(routeLoaders.world)
const CastStep = lazyView(routeLoaders.cast)
const StoryStep = lazyView(routeLoaders.story)
const CanonTab = lazyView(routeLoaders.canon)
const GalleryStep = lazyView(routeLoaders.gallery)
const ExportStep = lazyView(routeLoaders.export)

const props = defineProps<{ projectId: string; initialStep?: string }>()
const immersive = defineModel<boolean>('immersive', { default: false })
const { navigate, routePath, navDirection, skipNextTransition } = useRouter()
const desktop = useMediaQuery('(min-width: 64rem)')
const step = computed(() => workbenchStep(props.initialStep))
const effectiveStep = computed<WorkbenchStep>(() => (desktop.value && step.value === 'hub' ? 'story' : step.value))
const stepTransition = computed(() => {
  if (skipNextTransition.value) return ''
  if (desktop.value) return 'view-crossfade'
  if (navDirection.value === 'push') return 'nav-push'
  if (navDirection.value === 'pop') return 'nav-pop'
  return 'view-crossfade'
})
const storyPositionKey = computed(() => 'sth.workbench.story-position.' + encodeURIComponent(props.projectId))

function readStoryPosition() {
  try {
    return sessionStorage.getItem(storyPositionKey.value) ?? ''
  } catch {
    return ''
  }
}

function rememberStoryPosition(path: string) {
  if (!path.startsWith('/projects/' + encodeURIComponent(props.projectId))) return
  try {
    sessionStorage.setItem(storyPositionKey.value, path)
  } catch {
    // Keep the current session usable when storage is unavailable.
  }
}

const body = ref<HTMLElement>()
const project = computed(() => LIBRARY.projects.find(item => item.projectId === props.projectId))
const focus = ref<{ kind?: 'character' | 'entity'; id?: string; sceneId?: string; draftId?: string }>({})
const focusPending = ref(false)

let timer: ReturnType<typeof setInterval> | undefined
let liveCanonTimer: ReturnType<typeof setTimeout> | undefined
let unsubscribeLiveEvents: (() => void) | undefined
let focusTicket = 0
let disposed = false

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

function selectStep(value: WorkbenchStep) {
  if (value === 'story') {
    navigate(readStoryPosition() || workbenchHref(props.projectId, value))
    return
  }
  navigate(workbenchHref(props.projectId, value))
}

function handleExportGoStep(value: WorkbenchStep, target?: { resourceKind?: string; resourceId?: string }) {
  navigate(workbenchHref(props.projectId, value, target))
}

async function syncFocus() {
  const ticket = ++focusTicket
  const projectId = props.projectId
  const params = new URL(routePath.value, location.origin).searchParams
  const kind = params.get('focusKind')
  const id = params.get('focusId') ?? undefined
  const directSceneId = params.get('sceneId') ?? undefined

  if (kind === 'character' || kind === 'entity') {
    focus.value = { kind, id }
    focusPending.value = false
    return
  }
  if (kind === 'scene') {
    focus.value = { sceneId: directSceneId || id }
    focusPending.value = false
    return
  }
  if (kind === 'draft' && id && directSceneId) {
    focus.value = { sceneId: directSceneId, draftId: id }
    focusPending.value = false
    return
  }
  if (kind === 'chapter' && directSceneId) {
    focus.value = { sceneId: directSceneId }
    focusPending.value = false
    return
  }
  if (!kind && directSceneId) {
    focus.value = { sceneId: directSceneId }
    focusPending.value = false
    return
  }

  focus.value = {}
  // Diagnostic targets may be chapters or drafts without an explicit sceneId query param.
  // Hold StoryStep auto-selection until the target scene resolves to prevent a first-scene flash.
  if (!id || step.value !== 'story' || !['chapter', 'draft'].includes(kind ?? '')) {
    focusPending.value = false
    return
  }
  focusPending.value = true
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
  } finally {
    if (!disposed && ticket === focusTicket && props.projectId === projectId) {
      focusPending.value = false
    }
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
  async ([, , currentPath], previous) => {
    const previousPath = previous?.[2]
    if (previousPath && workbenchStep(new URL(previousPath, location.origin).searchParams.get('step')) === 'story') {
      rememberStoryPosition(previousPath)
    }
    if (step.value === 'story' && currentPath) rememberStoryPosition(currentPath)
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
})
</script>

<template>
  <section class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-paper text-ink" data-workbench>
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
      <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-paper">
        <Transition :name="stepTransition" @before-leave="onBeforeLeave" @enter="onEnter">
          <ProjectMobileHub
            v-if="!desktop && effectiveStep === 'hub'"
            :key="`${projectId}-hub`"
            :project-id="projectId"
          />
          <StoryStep
            v-else-if="effectiveStep === 'story'"
            :key="`${projectId}-story`"
            v-model:immersive="immersive"
            :project-id="projectId"
            :focus-scene-id="focus.sceneId"
            :focus-draft-id="focus.draftId"
            :focus-pending="focusPending"
            @next-step="selectStep('canon')"
          />
          <CastStep
            v-else-if="effectiveStep === 'cast'"
            :key="`${projectId}-cast`"
            :project-id="projectId"
            :focus-kind="focus.kind"
            :focus-id="focus.id"
            @next-step="selectStep('story')"
          />
          <div v-else :key="`${projectId}-${effectiveStep}`" class="flex min-h-0 flex-1 flex-col overflow-hidden bg-paper">
            <WorkbenchMobileHeader v-if="!desktop" :project-id="projectId" :step="effectiveStep" />
            <main ref="body" class="min-h-0 flex-1 overflow-y-auto bg-paper" data-workbench-body>
              <div class="mx-auto max-w-4xl px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] sm:px-8 md:px-10 md:pt-8 md:pb-14">
                <WorldStep v-if="effectiveStep === 'world'" :key="projectId" :project-id="projectId" @next-step="selectStep('cast')" />
                <CanonTab v-else-if="effectiveStep === 'canon'" :key="projectId" :project-id="projectId" />
                <GalleryStep v-else-if="effectiveStep === 'gallery'" :key="projectId" :project-id="projectId" />
                <ExportStep v-else :project-id="projectId" @go-step="handleExportGoStep" />
              </div>
            </main>
          </div>
        </Transition>
      </div>
    </template>
  </section>
</template>

