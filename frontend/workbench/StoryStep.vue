<script setup lang="ts">
// Apple Atelier v4「章节与正文」工作区：章节目录 Teleport 进左侧统一栏 + 悬浮玻璃胶囊工具栏 + 纸面正文 + 移动端底部 Sheet。
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { createReusableTemplate, useMediaQuery } from '@vueuse/core'
import { CheckIcon as Check, ChevronDownIcon as ChevronDown, ViewColumnsIcon as Columns2, ViewfinderCircleIcon as Focus, PhotoIcon as ImagePlus, Square3Stack3DIcon as Layers, PlusIcon as Plus, AdjustmentsHorizontalIcon as SlidersHorizontal, XMarkIcon as X } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { AtelierSegmented } from '../components/atelier'
import type { Scene } from '../../src/story/contracts.ts'
import { ApiError, UncertainError, describe, invoke, loggedPending, onceLogged } from '../api/invoke'
import type { Chapter, Draft, PlanSummary } from '../api/types'
import TextDiffView from '../components/TextDiffView.vue'
import DocumentExport from '../export/DocumentExport.vue'
import { projectTitle } from '../library/library'
import MobileBackButton from '../layouts/MobileBackButton.vue'
import { useMobilePanel, useRouter } from '../navigation/context'
import { workbenchHref } from '../router'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { useVisit } from '../layouts/visits'
import { diffTexts } from '../lib/text-diff'
import { P, loadEvidence, loadPlans, restorePendingWrites, submitDraft } from '../panel/panel'
import { composeFromText } from '../navigation/art-source'
import CopyBodyButton from '../writing/CopyBodyButton.vue'
import LastEditor from '../writing/LastEditor.vue'
import ActivityDialog from './ActivityDialog.vue'
import ReadingOptions from './ReadingOptions.vue'
import StoryAdoptDialog from './StoryAdoptDialog.vue'
import StoryChapterTree from './StoryChapterTree.vue'
import StoryProse from './StoryProse.vue'
import StorySettingsDrawer from './StorySettingsDrawer.vue'
import { rememberScene } from './reading'
import {
  acceptScene, bodyDirty, createChapter, createScene, editBody, editTitle, flushScene,
  loadStoryScene, loadStoryTree, matchesPin, newBuffer, preserveLocal, projectFor,
  pruneSnapshots, readLatestBody, readLatestTitle, resolveBody, resolveTitle,
  saveStoryBody, saveStoryTitle, sceneFor, scheduleBody, scheduleTitle, titleDirty,
  type StoryBuffer, type StoryScene,
} from './story-store'

const props = defineProps<{ projectId: string; focusSceneId?: string; focusDraftId?: string; focusPending?: boolean }>()
const emit = defineEmits<{ nextStep: []; changed: [] }>()
const uid = useId()
const project = computed(() => projectFor(props.projectId))
const activeSceneId = ref('')
const active = computed(() => (activeSceneId.value ? project.value.scenes[activeSceneId.value] : undefined))
const buffer = computed(() => active.value?.buffers.find(b => b.key === active.value?.selected))
const immersive = defineModel<boolean>('immersive', { default: false })
const desktop = computed(() => STUDIO_SHELL.desktop)
const wide = useMediaQuery('(min-width: 80rem)')
const { navigate } = useRouter()
const selectionText = ref('')
watch(() => buffer.value?.key, () => { selectionText.value = '' })

function composeSelection() {
  const draft = buffer.value?.server
  if (!draft || !clean.value || !selectionText.value.trim() || selectionText.value.length > 12000) return
  navigate(composeFromText({ kind: 'draft', id: draft.draftId, revision: draft.revision, text: selectionText.value }))
}
const treePath = computed(() => workbenchHref(props.projectId, 'story'))
const mobilePane = ref<'tree' | 'editor'>('tree')
const desktopDrawerOpen = ref(false)
const mobileDrawerOpen = useMobilePanel('scene-settings')
const drawerOpen = computed({
  get: () => desktop.value ? desktopDrawerOpen.value : mobileDrawerOpen.value,
  set: (open: boolean) => {
    if (desktop.value) desktopDrawerOpen.value = open
    else mobileDrawerOpen.value = open
  },
})
const drawerTab = ref('context')
const mobileSheetOpen = useMobilePanel('versions')
const [DefineStoryActions, StoryActions] = createReusableTemplate()
const mobileSheetEl = ref<HTMLElement>()
let sheetTouchStart: { x: number; y: number; atTop: boolean } | null = null
function onSheetTouchStart(event: TouchEvent) {
  const touch = event.touches[0]
  sheetTouchStart = touch
    ? { x: touch.clientX, y: touch.clientY, atTop: (mobileSheetEl.value?.scrollTop ?? 0) <= 0 }
    : null
}
function onSheetTouchEnd(event: TouchEvent) {
  const start = sheetTouchStart
  sheetTouchStart = null
  const touch = event.changedTouches[0]
  if (!start || !start.atTop || !touch) return
  const deltaY = touch.clientY - start.y
  const deltaX = touch.clientX - start.x
  if (deltaY >= 56 && deltaY > Math.abs(deltaX) * 1.4) {
    mobileSheetOpen.value = false
  }
}
const compare = ref(false)
const highlightDiff = ref(true)
const comparisonKey = ref('')
const editorPaper = ref<HTMLElement>()
const comparison = computed(() => active.value?.buffers.find(b => b.key === comparisonKey.value))
const compareDiff = computed(() =>
  compare.value && comparison.value && buffer.value ? diffTexts(buffer.value.body, comparison.value.body) : null,
)
const compareDiffSummary = computed(() => {
  const diff = compareDiff.value
  if (!diff) return ''
  if (!diff.changed) return '两版正文完全一致'
  if (!diff.addedChars && !diff.removedChars) return '两版仅段落或空白不同'
  return `差异：+${diff.addedChars} / -${diff.removedChars} 字`
})
const teleportTree = computed(
  () => desktop.value && STUDIO_SHELL.contextReady && !immersive.value,
)
const teleportHeader = computed(
  () => desktop.value && STUDIO_SHELL.headerSlotReady && !immersive.value,
)
const showingTree = computed(() =>
  teleportTree.value ? true : (!immersive.value && !desktop.value && mobilePane.value === 'tree'),
)
const showingWorkspace = computed(() => desktop.value || mobilePane.value === 'editor')
const showingEditor = computed(() => (!desktop.value ? true : !drawerOpen.value || wide.value))
const projectName = computed(() => projectTitle(props.projectId) || '作品')

useVisit(
  () => {
    const s = active.value
    if (desktop.value || mobilePane.value !== 'editor' || !s?.loaded || !s.scene) return undefined
    return {
      kind: 'scene' as const,
      id: s.sceneId,
      title: s.scene.title || '无标题场景',
      projectId: s.projectId,
      draftId: buffer.value?.server?.draftId,
    }
  },
  editorPaper,
)
useVisit(() => {
  if (desktop.value || !showingTree.value || !project.value.loaded) return undefined
  return { kind: 'project' as const, id: props.projectId, title: projectName.value }
})

function wakeChrome() {
  if (STUDIO_SHELL.headerQuiet) STUDIO_SHELL.headerQuiet = false
}
function onStoryEditBody(s: StoryScene, b: StoryBuffer, value: string) {
  if (desktop.value && !immersive.value) STUDIO_SHELL.headerQuiet = true
  editBody(s, b, value)
}
function onStoryEditTitle(s: StoryScene, value: string) {
  if (desktop.value && !immersive.value) STUDIO_SHELL.headerQuiet = true
  editTitle(s, value)
}

const preparing = ref(false)
const notice = ref('')
const actionError = ref('')
const chapterForm = ref(false)
const chapterTitle = ref('')
const selectedPlan = ref('')
const delegating = ref(false)
const confirmOpen = ref(false)
const confirming = ref(false)
const confirmError = ref('')
const confirmReady = ref(true)
const adoption = ref<{ owner: StoryScene; scene: Scene; draft: Draft; label: string }>()
let navigation = 0
let disposed = false

const locked = computed(() => preparing.value || confirmOpen.value)
const clean = computed(() =>
  !!active.value &&
  !!buffer.value?.server &&
  !bodyDirty(buffer.value) &&
  !buffer.value.write.saving &&
  !buffer.value.write.conflict &&
  !buffer.value.write.uncertain &&
  !titleDirty(active.value) &&
  !active.value.titleWrite.saving &&
  !active.value.titleWrite.conflict &&
  !active.value.titleWrite.uncertain,
)
const isAdopted = (s: StoryScene, b: StoryBuffer) => matchesPin(s, b.server)
const adopted = computed(() => !!active.value && !!buffer.value && isAdopted(active.value, buffer.value) && !bodyDirty(buffer.value))
const saveStatus = computed(() => {
  const s = active.value, b = buffer.value
  if (!s || !b) return ''
  if (s.titleWrite.uncertain || b.write.uncertain) return '保存结果未确认'
  if (s.titleWrite.conflict || b.write.conflict) return '有冲突，改动已保留'
  if (s.titleWrite.saving || b.write.saving) return '正在保存…'
  if (titleDirty(s) || bodyDirty(b)) return '有未保存改动'
  return b.server ? '已自动保存' : '输入后自动保存'
})
const evidenceRevision = computed(() => buffer.value?.server?.sceneRevision ?? active.value?.scene?.revision)
const versionLabel = (s: StoryScene, b: StoryBuffer) => `版本 ${s.buffers.indexOf(b) + 1}`
const versionOptions = computed(() => {
  const s = active.value
  if (!s) return []
  return s.buffers.map(entry => ({
    value: entry.key,
    label: versionLabel(s, entry),
    badge: isAdopted(s, entry) && !bodyDirty(entry) ? '定稿' : bodyDirty(entry) ? '未存' : undefined,
  }))
})
function adoptedLabel(s: StoryScene, scene: Scene) {
  if (!scene.adopted) return '尚未采用任何版本'
  const b = s.buffers.find(entry => entry.server?.draftId === scene.adopted!.draftId && entry.server.revision === scene.adopted!.revision)
  return `${b ? versionLabel(s, b) : scene.adopted.title} · 修订 ${scene.adopted.revision}`
}

async function focus(id: string) {
  await nextTick()
  if (!disposed) document.getElementById(id)?.focus({ preventScroll: true })
}
async function restoreEditorFocus() {
  await nextTick()
  if (!disposed) (document.getElementById(`${uid}-body`) ?? document.getElementById(`${uid}-settings`))?.focus({ preventScroll: true })
}
async function toggleImmersive() {
  mobileSheetOpen.value = false
  const paper = editorPaper.value
  const body = document.getElementById(`${uid}-body`)
  const previousTop = paper?.scrollTop && body ? body.getBoundingClientRect().top : undefined
  immersive.value = !immersive.value
  await nextTick()
  if (disposed) return
  if (paper && body?.isConnected && previousTop !== undefined) {
    paper.scrollTop += body.getBoundingClientRect().top - previousTop
  }
  // Focusing the editor on a phone scrolls to its caret, which can be many pages away.
  if (desktop.value) await restoreEditorFocus()
  else await focus(`${uid}-focus-toggle`)
}
function openScene(sceneId: string) {
  if (locked.value) return
  if (desktop.value) return selectScene(sceneId)
  navigate(workbenchHref(props.projectId, 'story', { resourceKind: 'scene', resourceId: sceneId }), { transition: 'push' })
}

async function selectScene(sceneId: string, focusEditor = true, requestedDraft?: string) {
  if (locked.value) return
  const ticket = ++navigation, p = project.value
  immersive.value = false
  mobileSheetOpen.value = false
  if (active.value) void flushScene(active.value)
  const s = sceneFor(p, sceneId)
  activeSceneId.value = sceneId; mobilePane.value = 'editor'; drawerOpen.value = false; compare.value = false
  actionError.value = ''; notice.value = ''
  await loadStoryScene(s, true)
  if (ticket !== navigation || p !== project.value || disposed) return
  if (requestedDraft && s.loaded && !s.error) {
    const requested = s.buffers.find(b => !b.historical && b.server?.draftId === requestedDraft)
    const current = s.buffers.find(b => b.key === s.selected)
    if (requested && (!current || (!bodyDirty(current) && !current.write.saving && !current.write.conflict && !current.write.uncertain))) {
      s.selected = requested.key
    }
  }
  if (s.loaded && !s.error) rememberScene(s.projectId, sceneId)
  if (focusEditor && s.loaded) await focus(`${uid}-body`)
}
async function refreshActiveScene(updated?: Scene) {
  const s = updated ? project.value.scenes[updated.sceneId] : active.value
  if (!s) return
  if (updated) { acceptScene(s, updated); project.value.changed++; return }
  await loadStoryScene(s)
}
async function switchVersion(key: string) {
  const s = active.value
  if (!s || locked.value || s.selected === key) return
  if (buffer.value) void saveStoryBody(s, buffer.value)
  s.selected = key; compare.value = false; mobileSheetOpen.value = false; preserveLocal(s)
  await focus(`${uid}-body`)
}
async function alternateVersion() {
  const s = active.value, b = buffer.value
  if (!s || !b || locked.value) return
  mobileSheetOpen.value = false
  preparing.value = true
  try {
    if (!await flushScene(s)) return
    const alternate = newBuffer(b.body)
    s.buffers.push(alternate); s.selected = alternate.key; compare.value = false
    preserveLocal(s)
    if (alternate.body.trim()) await saveStoryBody(s, alternate)
  } finally { preparing.value = false; if (active.value === s) await focus(`${uid}-body`) }
}
function toggleCompare() {
  const s = active.value
  if (!s) return
  mobileSheetOpen.value = false
  compare.value = !compare.value
  if (compare.value) {
    comparisonKey.value = s.buffers.find(b => b.key !== s.selected)?.key ?? ''
    drawerOpen.value = false
    void focus(`${uid}-compare`)
  } else {
    void focus(`${uid}-body`)
  }
}
async function toggleDrawer() {
  mobileSheetOpen.value = false
  drawerOpen.value = !drawerOpen.value
  if (drawerOpen.value) { compare.value = false; await focus(`${uid}-context-tab`) }
  else await focus(`${uid}-settings`)
}
function returnToTree() {
  navigate(treePath.value, { transition: 'pop', popTo: true })
}

async function showTree() {
  immersive.value = false
  compare.value = false
  if (active.value) void flushScene(active.value)
  mobileSheetOpen.value = false
  mobilePane.value = 'tree'; drawerOpen.value = false
  await focus(`${uid}-scene-${activeSceneId.value}`)
}
async function showChapterForm() {
  chapterForm.value = true
  const pending = loggedPending(`story-workbench:chapter:${props.projectId}`)
  chapterTitle.value = String((pending?.input as { title?: string } | undefined)?.title ?? '')
  await focus(`${uid}-chapter-title`)
}
async function createChapterHere() {
  const p = project.value
  const created = await createChapter(p, chapterTitle.value)
  if (created && p === project.value && !disposed) {
    chapterTitle.value = ''; chapterForm.value = false
    await focus(`${uid}-add-${created.chapterId}`)
  }
}
async function addSceneHere(chapter: Chapter) {
  const p = project.value, ticket = ++navigation
  if (locked.value) return
  const created = await createScene(p, chapter)
  if (created && p === project.value && ticket === navigation && !disposed) await openScene(created.sceneId)
}
async function saveActive() {
  if (active.value) await flushScene(active.value)
}
async function openAdoption(target = buffer.value) {
  const s = active.value, ticket = navigation
  if (!s || !target || locked.value) return
  mobileSheetOpen.value = false
  preparing.value = true; actionError.value = ''; confirmError.value = ''; confirmReady.value = true
  try {
    if (!await flushScene(s) || !target.server) return
    const scene = await invoke<Scene>('scene.read', { sceneId: s.sceneId })
    if (ticket !== navigation || active.value !== s || disposed) return
    if (scene.placement?.projectId !== props.projectId) { actionError.value = '这一幕已移出当前作品，请从章节目录重新选择。'; return }
    acceptScene(s, scene)
    const pending = loggedPending(`story-workbench:adopt:${s.sceneId}`)
    let draft = { ...target.server }
    if (pending) {
      const input = pending.input as { draftId: string; draftRevision: number }
      draft = await invoke<Draft>('draft.read', { draftId: input.draftId, revision: input.draftRevision })
      confirmError.value = '上次采用结果尚未确认。确认后会先核对那次记录。'
    }
    if (ticket !== navigation || disposed) return
    const selected = s.buffers.find(b => b.server?.draftId === draft.draftId && b.server.revision === draft.revision)
    adoption.value = { owner: s, scene, draft, label: selected ? versionLabel(s, selected) : draft.title }
    confirmOpen.value = true
  } catch (error) { actionError.value = `无法准备采用确认：${describe(error)}` }
  finally { preparing.value = false }
}
async function refreshAdoption() {
  const target = adoption.value
  if (!target) return
  confirmReady.value = false
  try {
    const scene = await invoke<Scene>('scene.read', { sceneId: target.scene.sceneId })
    if (scene.placement?.projectId !== target.owner.projectId) { confirmError.value = '这一幕已移出当前作品，请取消后重新打开。'; return }
    target.scene = scene; acceptScene(target.owner, scene); confirmReady.value = true
  } catch (error) { confirmError.value = `当前采用记录未能读取：${describe(error)}。请重新读取后确认。` }
}
async function confirmAdoption() {
  const target = adoption.value
  if (!target || confirming.value || !confirmReady.value) return
  confirming.value = true; confirmError.value = ''
  try {
    const key = `story-workbench:adopt:${target.scene.sceneId}`, pending = loggedPending(key)
    const input = pending?.input ?? { sceneId: target.scene.sceneId, expectedRevision: target.scene.revision, draftId: target.draft.draftId, draftRevision: target.draft.revision }
    const { result } = await onceLogged<Scene>(key, pending, 'scene.adopt', input)
    acceptScene(target.owner, result); projectFor(target.owner.projectId).changed++
    pruneSnapshots(target.owner)
    const chosen = target.owner.buffers.find(b => matchesPin(target.owner, b.server))
    if (chosen) target.owner.selected = chosen.key
    compare.value = false; confirmOpen.value = false; notice.value = '已定稿采用，其他版本仍保留。'
  } catch (error) {
    if (error instanceof ApiError && error.code === 'scene_revision_conflict') {
      confirmError.value = '采用记录或本幕设定已在别处更新，请核对下方最新记录，再确认一次。'
      await refreshAdoption()
    } else confirmError.value = error instanceof UncertainError ? '采用结果未确认。再次确认会先核对上次记录。' : describe(error)
  } finally { confirming.value = false }
}
async function delegate() {
  const s = active.value, plan = P.plans?.value?.find(p => p.planId === selectedPlan.value)
  if (!s || !plan || delegating.value || P.busy) return
  delegating.value = true; actionError.value = ''
  try {
    if (!await flushScene(s)) return
    const scene = await invoke<Scene>('scene.read', { sceneId: s.sceneId })
    if (scene.placement?.projectId !== s.projectId) return
    acceptScene(s, scene)
    await restorePendingWrites()
    await submitDraft({ sceneId: s.sceneId, revision: scene.revision, title: s.title, projectId: s.projectId }, plan as PlanSummary)
  } catch (error) { actionError.value = describe(error) }
  finally { delegating.value = false }
}
function handleKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || confirmOpen.value || event.key !== 'Escape') return
  if (mobileSheetOpen.value) { mobileSheetOpen.value = false; event.preventDefault(); event.stopPropagation(); void restoreEditorFocus() }
  else if (immersive.value) { event.preventDefault(); event.stopPropagation(); void toggleImmersive() }
  else if (drawerOpen.value) { event.preventDefault(); event.stopPropagation(); void toggleDrawer() }
  else if (compare.value) { compare.value = false; event.preventDefault(); event.stopPropagation(); void focus(`${uid}-body`) }
  else if (!desktop.value && mobilePane.value === 'editor') { event.preventDefault(); event.stopPropagation(); void returnToTree() }
}
watch(() => project.value.changed, (value, previous) => { if (value !== previous) emit('changed') })
watch(() => [props.projectId, props.focusSceneId, props.focusDraftId, props.focusPending] as const, async ([projectId, sceneId, draftId, pending], previous) => {
  const ticket = ++navigation, p = projectFor(projectId)
  if (previous?.[0] !== projectId) {
    immersive.value = false
    mobileSheetOpen.value = false
    const previousProject = previous?.[0] ? projectFor(previous[0]) : undefined
    if (previousProject) for (const s of Object.values(previousProject.scenes)) void flushScene(s)
    activeSceneId.value = ''; mobilePane.value = 'tree'; drawerOpen.value = false; compare.value = false
    chapterForm.value = false; actionError.value = ''; notice.value = ''; confirmOpen.value = false
  }
  if (sceneId) { void loadStoryTree(p); await selectScene(sceneId, desktop.value, draftId); return }
  if (!desktop.value && previous?.[1] && !pending) await showTree()
  if (pending) {
    if (!p.loaded && !p.loading) void loadStoryTree(p)
    return
  }
  await loadStoryTree(p)
  if (ticket !== navigation || p !== project.value || disposed) return
  if (!activeSceneId.value && desktop.value) {
    const first = p.chapters.flatMap(c => c.scenes)[0]
    if (first) await selectScene(first.sceneId, false)
  }
}, { immediate: true })
watch([drawerOpen, drawerTab, activeSceneId, evidenceRevision], () => {
  if (drawerOpen.value && drawerTab.value === 'ai' && active.value && evidenceRevision.value) {
    void loadEvidence(active.value.sceneId, evidenceRevision.value)
    loadPlans()
  }
})
watch(() => P.plans?.value, plans => { if (!plans?.some(p => p.planId === selectedPlan.value)) selectedPlan.value = plans?.[0]?.planId ?? '' })
watch(
  [desktop, mobilePane, immersive],
  ([isDesktop, pane, isImmersive]) => {
    STUDIO_SHELL.mobileChromeMode = !isDesktop && (pane === 'editor' || isImmersive) ? 'contextual' : 'tabs'
  },
  { immediate: true, flush: 'sync' },
)
if (typeof window !== 'undefined') window.addEventListener('pointermove', wakeChrome, { passive: true })
onBeforeUnmount(() => {
  disposed = true; navigation++; immersive.value = false; mobileSheetOpen.value = false
  STUDIO_SHELL.headerQuiet = false
  STUDIO_SHELL.mobileChromeMode = 'tabs'
  if (typeof window !== 'undefined') window.removeEventListener('pointermove', wakeChrome)
  for (const s of Object.values(project.value.scenes)) void flushScene(s)
})
</script>

<template>
  <DefineStoryActions>
    <div v-if="active && buffer" class="flex flex-wrap items-center gap-1.5 text-ink-2 md:contents">
      <Button v-if="buffer.server" variant="ghost" size="sm" class="min-h-11 rounded-lg px-2.5 text-meta text-ink-2 hover:text-ink sm:min-h-8" :disabled="locked || !clean" @click="alternateVersion"><Plus class="size-3.5" aria-hidden="true" />新建对照版本</Button>
      <DocumentExport v-if="buffer.server" :target="{ target: 'document', kind: 'draft', id: buffer.server.draftId, revision: buffer.server.revision }" :dirty="bodyDirty(buffer) || buffer.write.saving" />
      <Button variant="ghost" size="sm" class="ml-auto min-h-11 rounded-lg px-2.5 text-meta text-ink-2 hover:text-ink sm:min-h-8" :disabled="active.loading || locked" @click="refreshActiveScene()">{{ active.loading ? '读取中…' : '刷新版本' }}</Button>
    </div>
  </DefineStoryActions>
  <div class="mobile-stack-host flex min-h-0 flex-1 overflow-hidden bg-paper text-ink" data-workbench-step="story" :data-immersive="immersive" @keydown="handleKey">
    <Teleport to="#studio-context-slot" :disabled="!teleportTree">
      <StoryChapterTree
        v-model:chapter-form="chapterForm"
        v-model:chapter-title="chapterTitle"
        :uid="uid"
        :project="project"
        :active-scene-id="activeSceneId"
        :showing="showingTree"
        :locked="locked"
        :embedded="teleportTree"
        @show-chapter-form="showChapterForm"
        @create-chapter="createChapterHere"
        @add-scene="addSceneHere"
        @select-scene="openScene"
        @refresh-tree="loadStoryTree(project)"
      />
    </Teleport>

    <!-- 桌面端单顶栏统一收口：将版本、设定抽屉、专注写作与定稿操作融入 48px StudioShell 顶栏 -->
    <Teleport v-if="teleportHeader" to="#studio-header-slot">
      <div
        v-if="active?.loaded && active.scene && buffer"
        class="flex min-w-0 items-center gap-1 lg:gap-1.5"
        data-story-revision
      >
        <span
          class="hidden shrink-0 rounded-md px-2 py-0.5 text-cap font-semibold xl:inline-flex"
          :class="adopted ? 'bg-prov-ai-soft text-prov-ai' : 'bg-chip text-ink-2'"
        >
          {{ adopted ? '采用稿' : '候选稿' }} · R{{ buffer.server?.revision ?? '0' }}
        </span>
        <span
          v-if="!clean || active.titleWrite.saving || buffer.write.saving"
          :id="`${uid}-save-status`"
          role="status"
          class="shrink-0 text-cap text-brand"
        >
          {{ saveStatus }}
        </span>
        <span v-else :id="`${uid}-save-status`" role="status" class="sr-only">{{ saveStatus }}</span>

        <template v-if="active.buffers.length >= 2">
          <div class="scroll-sth max-w-56 overflow-x-auto">
            <AtelierSegmented
              :model-value="active.selected"
              :options="versionOptions"
              aria-label="正文版本"
              size="xs"
              :disabled="locked"
              @update:model-value="switchVersion"
            />
          </div>
          <Button
            variant="ghost"
            size="sm"
            class="shrink-0 rounded-lg px-2 text-meta"
            :class="compare ? 'bg-accent-brand-soft font-semibold text-accent-brand' : 'text-ink-2'"
            :aria-pressed="compare"
            :title="compare ? '结束对比' : '并排对比'"
            :disabled="locked"
            @click="toggleCompare"
          >
            <Columns2 class="size-4" aria-hidden="true" />
            <span class="max-lg:sr-only">{{ compare ? '结束对比' : '并排对比' }}</span>
          </Button>
        </template>

        <Button
          v-if="!clean || active.titleWrite.saving || buffer.write.saving || active.titleWrite.conflict || buffer.write.conflict"
          variant="outline"
          size="sm"
          class="shrink-0 rounded-lg border-accent-brand/40 bg-paper px-2.5 text-meta font-medium text-accent-brand shadow-xs"
          :disabled="locked || active.titleWrite.saving || buffer.write.saving || active.titleWrite.conflict || buffer.write.conflict"
          @click="saveActive"
        >
          {{ active.titleWrite.saving || buffer.write.saving ? '保存中…' : '保存' }}
        </Button>

        <Button
          :id="`${uid}-settings`"
          variant="ghost"
          size="sm"
          class="shrink-0 rounded-lg px-2 text-meta"
          :class="drawerOpen ? 'bg-accent-brand-soft font-semibold text-accent-brand' : 'text-ink-2'"
          :disabled="locked"
          :aria-expanded="drawerOpen"
          title="本幕设定"
          :aria-controls="`${uid}-drawer`"
          @click="toggleDrawer"
        >
          <SlidersHorizontal class="size-4 lg:hidden" aria-hidden="true" />
          <span class="max-lg:sr-only">本幕设定</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="shrink-0 rounded-lg px-2 text-meta text-ink-2"
          :disabled="locked || compare || drawerOpen"
          title="专注写作"
          @click="toggleImmersive"
        >
          <Focus class="size-4 lg:hidden" aria-hidden="true" />
          <span class="max-lg:sr-only">专注写作</span>
        </Button>
        <span
          v-if="adopted"
          class="inline-flex shrink-0 items-center gap-1 rounded-lg bg-prov-ai-soft px-2 py-1 text-cap font-semibold text-prov-ai"
        >
          <Check class="size-3.5" aria-hidden="true" />已定稿
        </span>
        <Button
          v-else
          variant="default"
          size="sm"
          class="shrink-0 rounded-lg px-2.5 font-medium"
          :disabled="!clean || locked"
          @click="openAdoption()"
        >
          {{ preparing ? '正在核对…' : '定稿采用' }}
        </Button>
      </div>
    </Teleport>

    <div
      class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:flex-row"
      :class="!desktop ? 'mobile-stack-detail' : ''"
      :data-stack-inactive="(!desktop && !showingWorkspace) || undefined"
      :inert="(!desktop && !showingWorkspace) || undefined"
    >
      <section
        ref="editorPaper"
        data-scene-paper
        class="scroll-sth relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-paper"
        :class="!showingEditor ? 'hidden' : ''"
        :inert="!showingEditor"
        aria-label="章节与正文编辑器"
        :aria-busy="active?.loading"
      >
        <!-- 专注模式顶栏 -->
        <div v-if="immersive" class="atelier-glass sticky top-0 z-10 flex shrink-0 items-center gap-3 border-b border-line px-4 py-2 pt-safe safe-top-base-3 sm:px-8 md:pt-2">
          <strong class="min-w-0 flex-1 truncate text-ui font-semibold text-ink">{{ active?.title }}</strong>
          <span v-if="active && buffer" :id="`${uid}-save-status`" role="status" class="max-w-24 truncate text-meta text-ink-3 max-[359px]:hidden">{{ saveStatus }}</span>
          <ReadingOptions />
          <Button :id="`${uid}-focus-toggle`" variant="outline" size="sm" class="rounded-lg" @click="toggleImmersive">退出专注</Button>
        </div>

        <div v-else-if="!desktop" class="sticky top-0 z-10 shrink-0 bg-paper">
          <header class="mobile-header">
            <MobileBackButton :fallback="treePath" :disabled="locked" />
            <button
              type="button"
              class="mobile-title flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg border-0 bg-transparent p-0 text-ink focus-visible:outline-2 focus-visible:outline-ring"
              :disabled="locked"
              aria-label="目录"
              :title="`返回章节目录：${projectName}`"
              @click="returnToTree"
            >
              <span class="min-w-0 truncate">{{ projectName }}</span>
              <ChevronDown class="size-4 shrink-0 text-ink-3" aria-hidden="true" />
            </button>
            <div class="mobile-pill">
              <Button :id="`${uid}-focus-toggle`" type="button" variant="ghost" size="icon" aria-label="专注写作"
                :disabled="locked || compare || drawerOpen || !buffer" @click="toggleImmersive">
                <Focus aria-hidden="true" />
              </Button>
              <ReadingOptions />
            </div>
          </header>
        </div>

        <!-- 无框连续纸面画布 -->
        <div
          class="flex flex-1 flex-col px-5 sm:px-8 md:px-10 md:pt-10 md:pb-10 lg:px-14 lg:pt-12 lg:pb-12"
          :class="immersive ? 'pt-6 pb-safe' : 'pt-3 pb-8'"
        >
          <div
            class="mx-auto flex w-full flex-1 flex-col"
            :class="compare ? 'max-w-7xl' : 'atelier-paper-frame'"
          >
            <div class="flex w-full flex-1 flex-col space-y-5" :class="compare ? '' : 'reader-measure'">
              <div v-if="actionError" role="alert" class="rounded-xl border border-line bg-side p-4 text-ui text-brand">{{ actionError }}</div>
              <p v-if="notice" role="status" class="text-ui text-ink-2">{{ notice }}</p>

              <div v-if="!active" class="space-y-3 py-12">
                <h2 class="text-head font-semibold tracking-tight">选择一幕，开始写作</h2>
                <p class="text-ui text-ink-2">从左侧章节大纲打开正文，或在章末添加新的一幕。</p>
              </div>
              <template v-else>
                <p v-if="active.loading && !active.loaded" role="status" class="py-8 text-ui text-ink-2">正在读取本幕…</p>
                <div v-if="active.error" class="space-y-2 py-4">
                  <p role="alert" class="text-ui text-brand">{{ active.error }}</p>
                  <Button variant="outline" size="sm" class="rounded-lg" :disabled="active.loading" @click="refreshActiveScene()">重新读取本幕</Button>
                </div>
                <template v-if="active.loaded && active.scene && buffer">
                  <div v-if="!immersive" class="space-y-2 md:border-b md:border-line md:pb-5">
                    <label :for="`${uid}-title`" class="sr-only">本幕标题</label>
                    <Input
                      :id="`${uid}-title`"
                      :model-value="active.title"
                      :maxlength="300"
                      :readonly="locked || active.titleWrite.conflict"
                      placeholder="无标题场景"
                      class="h-auto rounded-none border-0 bg-transparent px-0 py-0.5 text-title font-semibold shadow-none focus-visible:ring-0"
                      :aria-invalid="!!active.titleWrite.error"
                      :aria-describedby="active.titleWrite.error ? `${uid}-title-error` : undefined"
                      @update:model-value="onStoryEditTitle(active, String($event))"
                      @blur="wakeChrome(); saveStoryTitle(active)"
                      @compositionstart="active.titleComposing = true"
                      @compositionend="active.titleComposing = false; scheduleTitle(active)"
                    />
                    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-ink-3 empty:hidden">
                      <p v-if="!desktop" :id="uid + '-save-status'" role="status" :class="clean ? 'text-ink-3' : 'text-ink-2'">
                        {{ saveStatus }}
                      </p>
                      <p v-if="active.scene.adopted && (desktop || buffer.historical || bodyDirty(buffer))">
                        {{
                          adopted
                            ? buffer.historical
                              ? '已有更新的候选稿，修改此稿将另存为新版本。'
                              : '修改会自动保存为新修订，确认采用后才会更换定稿。'
                            : `当前定稿：${adoptedLabel(active, active.scene)}。确认采用后才会更换定稿。`
                        }}
                      </p>
                      <LastEditor
                        v-if="desktop && buffer?.server"
                        compact
                        kind="draft"
                        :id="buffer.server.draftId"
                        :revision="buffer.server.revision"
                      />
                      <ActivityDialog
                        v-if="desktop && buffer?.server"
                        :key="buffer.key"
                        :project-id="projectId"
                        :draft="buffer.server"
                        :can-review="clean && !adopted && !buffer.historical"
                        compact
                      />
                    </div>
                  </div>

                  <div v-if="active.titleWrite.error || active.titleWrite.conflict" class="space-y-3 rounded-xl border border-line bg-side p-4">
                    <p :id="`${uid}-title-error`" role="alert" class="text-ui text-brand">{{ active.titleWrite.error || '标题有冲突，你的改动已保留。' }}</p>
                    <template v-if="active.titleWrite.conflict">
                      <p v-if="active.titleWrite.latest" class="break-words text-ui text-ink-2">最新标题：{{ active.titleWrite.latest.title }}（场景修订 {{ active.titleWrite.latest.revision }}）</p>
                      <div class="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" :disabled="!active.titleWrite.latest || active.titleWrite.readingLatest" @click="resolveTitle(active, true)">保留我的标题</Button>
                        <Button variant="outline" size="sm" :disabled="!active.titleWrite.latest || active.titleWrite.readingLatest" @click="resolveTitle(active, false)">改用最新标题</Button>
                        <Button v-if="!active.titleWrite.latest" variant="ghost" size="sm" :disabled="active.titleWrite.readingLatest" @click="readLatestTitle(active)">{{ active.titleWrite.readingLatest ? '读取中…' : '重新读取最新标题' }}</Button>
                      </div>
                    </template>
                  </div>

                  <div v-if="buffer.write.conflict" class="space-y-3 rounded-xl border border-line bg-side p-4">
                    <p :id="`${uid}-body-conflict`" role="alert" class="text-ui text-brand">{{ buffer.write.error || '正文有冲突，你的改动仍保留在编辑区。' }}</p>
                    <template v-if="buffer.write.latest">
                      <p class="text-meta text-ink-2">最新版本 · 修订 {{ buffer.write.latest.revision }}</p>
                      <div tabindex="0" aria-label="最新正文，只读" class="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-paper p-3 text-body focus-visible:outline-2 focus-visible:outline-ring">{{ buffer.write.latest.body }}</div>
                    </template>
                    <div class="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" :disabled="!buffer.write.latest || buffer.write.readingLatest" @click="resolveBody(active, buffer, true)">保留我的改动</Button>
                      <Button variant="outline" size="sm" :disabled="!buffer.write.latest || buffer.write.readingLatest" @click="resolveBody(active, buffer, false)">改用最新版本</Button>
                      <Button v-if="!buffer.write.latest" variant="ghost" size="sm" :disabled="buffer.write.readingLatest" @click="readLatestBody(active, buffer)">{{ buffer.write.readingLatest ? '读取中…' : '重新读取最新版本' }}</Button>
                    </div>
                  </div>
                  <div v-else-if="buffer.write.error" class="space-y-2 rounded-xl border border-line bg-side p-4">
                    <p :id="`${uid}-body-error`" role="alert" class="text-ui text-brand">{{ buffer.write.error }}</p>
                    <Button variant="outline" size="sm" :disabled="buffer.write.saving" @click="saveStoryBody(active, buffer)">{{ buffer.write.uncertain ? '核对保存结果' : '重试保存' }}</Button>
                  </div>

                  <div v-if="compare && comparison && compareDiff" :id="`${uid}-compare`" tabindex="-1" class="space-y-4 outline-none">
                    <div class="flex flex-wrap items-center gap-2" role="group" aria-label="选择对照版本">
                      <span class="text-ui text-ink-2">对照</span>
                      <Button v-for="entry in active.buffers.filter(b => b.key !== active?.selected)" :key="entry.key" variant="outline" size="sm" class="rounded-lg" :aria-pressed="comparisonKey === entry.key" @click="comparisonKey = entry.key">{{ versionLabel(active, entry) }}</Button>
                      <span class="ml-auto text-meta text-ink-2" data-diff-summary>{{ compareDiffSummary }}</span>
                      <Button type="button" variant="outline" size="sm" class="rounded-lg" :aria-pressed="highlightDiff" @click="highlightDiff = !highlightDiff">{{ highlightDiff ? '高亮差异' : '纯净对比' }}</Button>
                    </div>
                    <div class="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-2">
                      <article v-for="(entry, index) in [buffer, comparison]" :key="entry.key" class="min-w-0 space-y-3">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                          <h3 class="text-row font-semibold">{{ versionLabel(active, entry) }}</h3>
                          <Button variant="outline" size="sm" class="rounded-lg" :disabled="!entry.server || bodyDirty(entry) || entry.write.saving || entry.write.conflict || entry.write.uncertain || locked || isAdopted(active, entry)" @click="openAdoption(entry)">{{ isAdopted(active, entry) && !bodyDirty(entry) ? '已采用此版' : '采用此版' }}</Button>
                        </div>
                        <p class="text-meta text-ink-2">{{ bodyDirty(entry) ? '含未保存改动 · 只读对比' : `修订 ${entry.server?.revision ?? '尚未保存'} · 只读对比` }}</p>
                        <div tabindex="0" :aria-label="`${versionLabel(active, entry)}正文，只读`" class="min-h-64 rounded-xl border border-line bg-side/40 p-4 text-body focus-visible:outline-2 focus-visible:outline-ring">
                          <TextDiffView
                            :paragraphs="index === 0 ? compareDiff.leftParagraphs : compareDiff.rightParagraphs"
                            :highlight="highlightDiff"
                            empty-text="尚未填写正文"
                          />
                        </div>
                      </article>
                    </div>
                  </div>

                  <div v-else class="flex flex-1 flex-col space-y-2 pt-2">
                    <label :for="`${uid}-body`" class="sr-only">本幕正文</label>
                    <StoryProse
                      :id="`${uid}-body`"
                      :key="buffer.key"
                      :model-value="buffer.body"
                      :readonly="locked || buffer.write.conflict"
                      :immersive="immersive"
                      :aria-invalid="!!buffer.write.error"
                      :aria-describedby="buffer.write.conflict ? `${uid}-body-conflict` : buffer.write.error ? `${uid}-body-error` : `${uid}-save-status`"
                      @selection="selectionText = $event"
                      @update:model-value="onStoryEditBody(active, buffer, $event)"
                      @blur="wakeChrome(); saveStoryBody(active, buffer)"
                      @compositionstart="buffer.composing = true"
                      @compositionend="buffer.composing = false; scheduleBody(active, buffer)"
                    />
                    <p v-if="!buffer.body" class="text-meta text-ink-3">开始写下这一幕…</p>
                  </div>

                  <!-- 安静文档底栏（手机端流式置于独立 Tab Bar 上方，绝不遮挡） -->
                  <div v-if="!immersive" data-story-footer class="mt-auto flex flex-wrap items-center gap-1.5 text-ink-3 md:pt-6">
                    <Button v-if="desktop && selectionText.trim() && selectionText.length <= 12000 && clean" variant="ghost" @pointerdown.prevent @click="composeSelection">
                      <ImagePlus aria-hidden="true" />选段构思画面
                    </Button>
                    <StoryActions v-if="desktop" />
                  </div>
                </template>
              </template>
            </div>
          </div>
        </div>
      </section>

      <div
        v-if="!desktop && showingEditor && !immersive && mobilePane === 'editor' && active?.loaded && active.scene && buffer"
        data-mobile-toolbar
        class="flex shrink-0 items-center bg-paper px-3 py-1 text-ink-3"
      >
        <Button v-if="selectionText.trim() && selectionText.length <= 12000 && clean" variant="ghost" size="icon" aria-label="选段构思画面"
          class="size-11 rounded-full" @pointerdown.prevent @click="composeSelection">
          <ImagePlus class="size-4.5" aria-hidden="true" />
        </Button>
        <CopyBodyButton v-else :text="buffer.body" />
        <Button type="button" variant="ghost" class="min-h-11 rounded-full text-ui text-ink-2"
          aria-label="版本与操作" :aria-expanded="mobileSheetOpen" @click="mobileSheetOpen = !mobileSheetOpen">
          <Layers class="size-4.5" aria-hidden="true" />版本
        </Button>
        <Button :id="uid + '-settings'" type="button" variant="ghost" class="ml-auto min-h-11 rounded-full text-ui text-ink-2"
          aria-label="本幕设定" :disabled="locked" :aria-expanded="drawerOpen" :aria-controls="uid + '-drawer'" @click="toggleDrawer">
          <SlidersHorizontal class="size-4.5" aria-hidden="true" />本幕设定
        </Button>
      </div>

      <!-- 手机端版本切换与操作 Bottom Sheet -->
      <Transition name="view-fade">
        <button
          v-if="!desktop && mobileSheetOpen && active?.loaded && active.scene && buffer"
          type="button"
          aria-label="关闭版本与操作"
          class="absolute inset-0 z-30 bg-ink/30 backdrop-blur-xs"
          @click="mobileSheetOpen = false"
        />
      </Transition>
      <Transition name="sheet-up">
        <div
          v-if="!desktop && mobileSheetOpen && active?.loaded && active.scene && buffer"
          ref="mobileSheetEl"
          role="dialog"
          aria-modal="true"
          aria-label="版本与操作"
          class="atelier-drawer absolute inset-x-0 bottom-0 z-40 max-h-[90%] overflow-y-auto rounded-t-3xl border-t border-line p-5"
          @touchstart.passive="onSheetTouchStart"
          @touchend.passive="onSheetTouchEnd"
        >
          <div class="mx-auto mb-3 h-1 w-10 rounded-full bg-input" aria-hidden="true" />
          <div class="mb-4 flex items-center justify-between gap-2">
            <h2 class="text-row font-semibold text-ink">版本与操作</h2>
            <Button type="button" variant="ghost" size="icon" aria-label="关闭" @click="mobileSheetOpen = false">
              <X class="size-4" aria-hidden="true" />
            </Button>
          </div>

          <div class="space-y-3">
            <div v-if="buffer.server" data-story-revision class="space-y-2 text-row text-ink-2">
              <div class="flex items-center justify-between gap-2">
                <span>{{ adopted ? '采用稿' : '候选稿' }} · 修订 {{ buffer.server.revision }}</span>
                <ActivityDialog :key="buffer.key" :project-id="projectId" :draft="buffer.server" :can-review="clean && !adopted && !buffer.historical" />
              </div>
              <LastEditor compact kind="draft" :id="buffer.server.draftId" :revision="buffer.server.revision" />
              <p v-if="active.scene.adopted && !adopted">当前定稿为{{ adoptedLabel(active, active.scene) }}。确认采用后才会更换定稿。</p>
            </div>
            <AtelierSegmented
              v-if="active.buffers.length >= 2"
              :model-value="active.selected"
              :options="versionOptions"
              aria-label="正文版本"
              full-width
              :disabled="locked"
              @update:model-value="switchVersion"
            />

            <div class="flex flex-col gap-2">
              <span v-if="adopted" class="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-prov-ai-soft text-ui font-semibold text-prov-ai">
                <Check class="size-4" aria-hidden="true" />已定稿
              </span>
              <Button v-else type="button" variant="default" class="min-h-11 w-full rounded-xl font-semibold" :disabled="!clean || locked" @click="openAdoption()">
                {{ preparing ? '正在核对…' : '定稿采用' }}
              </Button>

              <div class="grid gap-2" :class="active.buffers.length >= 2 ? 'grid-cols-2' : 'grid-cols-1'">
                <Button v-if="active.buffers.length >= 2" type="button" variant="outline" class="min-h-11 rounded-xl" :aria-pressed="compare" :disabled="locked" @click="toggleCompare">
                  <Columns2 class="size-4" aria-hidden="true" />{{ compare ? '结束对比' : '并排对比' }}
                </Button>
                <Button type="button" variant="outline" class="min-h-11 rounded-xl" :disabled="locked || active.titleWrite.saving || buffer.write.saving || active.titleWrite.conflict || buffer.write.conflict" @click="saveActive(); mobileSheetOpen = false">
                  保存
                </Button>
              </div>
            </div>
            <StoryActions />
          </div>
        </div>
      </Transition>

      <StorySettingsDrawer
        v-if="active?.scene"
        :open="drawerOpen"
        v-model:tab="drawerTab"
        v-model:selected-plan="selectedPlan"
        :uid="uid"
        :project-id="projectId"
        :scene="active"
        :buffer="buffer"
        :adopted="adopted"
        :adopted-label="adoptedLabel(active, active.scene)"
        :evidence-revision="evidenceRevision"
        :delegating="delegating"
        :locked="locked"
        @close="toggleDrawer"
        @refresh-scene="refreshActiveScene($event)"
        @delegate="delegate"
      />
    </div>

    <StoryAdoptDialog
      :uid="uid"
      :open="confirmOpen"
      :confirming="confirming"
      :confirm-ready="confirmReady"
      :confirm-error="confirmError"
      :adopted-summary="adoption ? adoptedLabel(adoption.owner, adoption.scene) : ''"
      :adoption="adoption"
      @update:open="confirming ? undefined : (confirmOpen = $event)"
      @focus-confirm="focus(`${uid}-confirm-adopt`)"
      @restore-focus="restoreEditorFocus"
      @refresh="refreshAdoption"
      @confirm="confirmAdoption"
    />
  </div>
</template>
