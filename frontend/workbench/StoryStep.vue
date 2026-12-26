<script setup lang="ts">
// 桌面端将目录挂到作品侧栏，移动端在目录和单幕正文之间切换。
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { createReusableTemplate, useMediaQuery } from '@vueuse/core'

import { ArrowUturnLeftIcon as UndoIcon, ArrowUturnRightIcon as RedoIcon, ViewfinderCircleIcon as Focus, PhotoIcon as ImagePlus, Square3Stack3DIcon as Layers, PencilIcon, BookOpenIcon, PlusIcon as Plus, AdjustmentsHorizontalIcon as SlidersHorizontal } from '@/components/icons'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Scene } from '../../src/story/contracts.ts'
import { ApiError, UncertainError, describe, invoke, loggedPending, onceLogged } from '../api/invoke'
import type { Chapter, Draft, PlanSummary } from '../api/types'
import DocumentExport from '../export/DocumentExport.vue'
import { projectTitle } from '../library/library'
import MobileBackButton from '../layouts/MobileBackButton.vue'
import { useMobilePanel, useRouter, type BackOptions } from '../navigation/context'
import { workbenchHref } from '../router'
import { STUDIO_SHELL } from '../layouts/studio-state'
import { useVisit } from '../layouts/visits'
import { haptic } from '../lib/haptics'
import { diffTexts } from '../lib/text-diff'
import { P, loadEvidence, loadPlans, restorePendingWrites, submitDraft } from '../panel/panel'
import { composeFromText } from '../navigation/art-source'
import CopyBodyButton from '../writing/CopyBodyButton.vue'
import MobileDocumentTitle from '../writing/MobileDocumentTitle.vue'
import LastEditor from '../writing/LastEditor.vue'
import ActivityDialog from './ActivityDialog.vue'
import ReadingOptions from './ReadingOptions.vue'
import StoryAdoptDialog from './StoryAdoptDialog.vue'
import StoryChapterTree from './StoryChapterTree.vue'
import StoryComparePane from './StoryComparePane.vue'
import StoryConflictBanner from './StoryConflictBanner.vue'
import StoryDesktopHeader from './StoryDesktopHeader.vue'
import StoryMobileVersionsSheet from './StoryMobileVersionsSheet.vue'
import StoryProse from './StoryProse.vue'
import StorySettingsDrawer from './StorySettingsDrawer.vue'
import WorkbenchMobileHeader from './WorkbenchMobileHeader.vue'
import { rememberScene } from './reading'
import {
  acceptScene, bodyDirty, createChapter, createScene, editBody, editTitle, flushScene,
  loadOtherVersions, loadStoryScene, loadStoryTree, matchesPin, newBuffer, preserveLocal, projectFor,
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
const { navigate, back, navDirection, skipNextTransition } = useRouter()
const mobileTransition = computed(() => {
  if (skipNextTransition.value) return ''
  return navDirection.value === 'pop' ? 'nav-pop' : 'nav-push'
})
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
const [DefineStoryWorkspace, StoryWorkspacePane] = createReusableTemplate()
const compare = ref(false)
const highlightDiff = ref(true)
const comparisonKey = ref('')
const editorPaper = ref<HTMLElement>()
const paperHeader = ref<HTMLElement>()
const proseRef = ref<InstanceType<typeof StoryProse>>()
const mobileEditing = ref(false)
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
const currentChapter = computed(() => {
  const chapterId = active.value?.scene?.placement?.chapterId
  return project.value.chapters.find(chapter => chapterId
    ? chapter.chapterId === chapterId
    : chapter.scenes.some(scene => scene.sceneId === activeSceneId.value))
})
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
      draftId: buffer.value?.historical ? undefined : buffer.value?.server?.draftId,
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
function versionLabel(s: StoryScene, b: StoryBuffer) {
  const index = b.historical ? -1 : s.versions.findIndex(d => d.draftId === b.server?.draftId)
  if (index >= 0) return '版本 ' + (index + 1)
  const available = new Set(s.versions.map(d => d.draftId))
  const extras = s.buffers.filter(entry => entry.historical || !available.has(entry.server?.draftId ?? ''))
  return '版本 ' + (s.versions.length + extras.indexOf(b) + 1)
}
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
async function enterMobileEdit(point?: { left: number; top: number }) {
  if (desktop.value || locked.value || buffer.value?.write.conflict) return
  mobileEditing.value = true
  await nextTick()
  if (!disposed) proseRef.value?.focus(point)
}
function finishMobileEdit() {
  void saveActive()
  const focused = document.activeElement
  if (focused instanceof HTMLElement && focused.matches('input, textarea, [contenteditable]')) {
    focused.blur()
  }
  mobileEditing.value = false
}
function onProseContainerClick(event: MouseEvent) {
  if (desktop.value || mobileEditing.value || locked.value || buffer.value?.write.conflict) return
  const selection = typeof window !== 'undefined' ? window.getSelection() : null
  if (selection && !selection.isCollapsed) return
  void enterMobileEdit({ left: event.clientX, top: event.clientY })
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
  await loadStoryScene(s, true, requestedDraft, !desktop.value)
  if (ticket !== navigation || p !== project.value || disposed) return
  if (s.loaded && !s.error) rememberScene(s.projectId, sceneId)
  if (!desktop.value && s.loaded) {
    mobileEditing.value = !buffer.value?.body.trim()
  }
  if (focusEditor && desktop.value && s.loaded) await focus(`${uid}-body`)
}
async function refreshActiveScene(updated?: Scene) {
  const s = updated ? project.value.scenes[updated.sceneId] : active.value
  if (!s) return
  if (updated) { acceptScene(s, updated); project.value.changed++; return }
  await loadStoryScene(s, !s.loaded, props.focusDraftId)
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
    mobileEditing.value = false
    comparisonKey.value = s.buffers.find(b => b.key !== s.selected)?.key ?? ''
    drawerOpen.value = false
    void focus(`${uid}-compare`)
  } else if (desktop.value) {
    void focus(`${uid}-body`)
  }
}
async function toggleDrawer() {
  mobileSheetOpen.value = false
  drawerOpen.value = !drawerOpen.value
  if (drawerOpen.value) { compare.value = false; await focus(`${uid}-context-tab`) }
  else await focus(`${uid}-settings`)
}
function returnToTree(opts?: BackOptions) {
  if (opts?.instant) back(treePath.value, opts)
  else navigate(treePath.value, { transition: 'pop', popTo: true })
}

async function showTree() {
  immersive.value = false
  compare.value = false
  mobileEditing.value = false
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
    haptic('success')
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
watch([desktop, mobileSheetOpen, () => active.value?.loading], ([isDesktop, sheet, loading]) => {
  if ((isDesktop || sheet) && !loading && active.value) void loadOtherVersions(active.value)
})
watch(() => project.value.changed, (value, previous) => { if (value !== previous) emit('changed') })
watch(() => [props.projectId, props.focusSceneId, props.focusDraftId, props.focusPending] as const, async ([projectId, sceneId, draftId, pending], previous) => {
  const ticket = ++navigation, p = projectFor(projectId)
  if (previous?.[0] !== projectId) {
    immersive.value = false
    mobileSheetOpen.value = false
    const previousProject = previous?.[0] ? projectFor(previous[0]) : undefined
    if (previousProject) for (const s of Object.values(previousProject.scenes)) void flushScene(s)
    activeSceneId.value = ''; mobilePane.value = 'tree'; mobileEditing.value = false; drawerOpen.value = false; compare.value = false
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
  <div class="flex min-h-0 flex-1 overflow-hidden bg-paper text-ink" data-workbench-step="story" :data-immersive="immersive" @keydown="handleKey">
    <Teleport v-if="teleportTree" to="#studio-context-slot">
      <StoryChapterTree
        v-model:chapter-form="chapterForm"
        v-model:chapter-title="chapterTitle"
        :uid="uid"
        :project="project"
        :active-scene-id="activeSceneId"
        :showing="showingTree"
        :locked="locked"
        :embedded="true"
        @show-chapter-form="showChapterForm"
        @create-chapter="createChapterHere"
        @add-scene="addSceneHere"
        @select-scene="openScene"
        @refresh-tree="loadStoryTree(project)"
      />
    </Teleport>

    <!-- 桌面端单顶栏统一收口：将版本、设定抽屉、专注写作与定稿操作融入 48px StudioShell 顶栏 -->
    <Teleport v-if="teleportHeader" to="#studio-header-slot">
      <StoryDesktopHeader
        v-if="active?.loaded && active.scene && buffer"
        :uid="uid"
        :active="active"
        :buffer="buffer"
        :adopted="adopted"
        :clean="clean"
        :save-status="saveStatus"
        :version-options="versionOptions"
        :compare="compare"
        :drawer-open="drawerOpen"
        :locked="locked"
        :preparing="preparing"
        @switch-version="switchVersion"
        @toggle-compare="toggleCompare"
        @save="saveActive"
        @toggle-drawer="toggleDrawer"
        @toggle-immersive="toggleImmersive"
        @open-adoption="openAdoption()"
      />
    </Teleport>

    <DefineStoryWorkspace>
    <div
      class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:flex-row"
    >
      <section
        ref="editorPaper"
        data-scene-paper
        class="scroll-sth relative min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-reading-paper md:bg-paper"
        :class="!showingEditor ? 'hidden' : 'flex'"
        :inert="!showingEditor"
        aria-label="章节与正文编辑器"
        :aria-busy="active?.loading"
      >
        <!-- 专注模式顶栏 -->
        <div v-if="immersive" ref="paperHeader" class="atelier-glass sticky top-0 z-10 flex shrink-0 items-center gap-3 border-b border-line px-4 py-2 pt-safe safe-top-base-3 sm:px-8 md:pt-2">
          <strong class="min-w-0 flex-1 truncate text-ui font-semibold text-ink">{{ active?.title }}</strong>
          <span v-if="active && buffer" :id="`${uid}-save-status`" role="status" class="max-w-24 truncate text-meta text-ink-3 max-[359px]:hidden">{{ saveStatus }}</span>
          <ReadingOptions />
          <Button :id="`${uid}-focus-toggle`" variant="outline" size="sm" class="rounded-lg" @click="toggleImmersive">退出专注</Button>
        </div>

        <div v-else-if="!desktop" ref="paperHeader" class="sticky top-0 z-10 shrink-0 bg-reading-paper/92 backdrop-blur-lg">
          <header class="mobile-header">
            <MobileBackButton :fallback="treePath" label="章节" :disabled="locked" />
            <span class="mobile-title text-ink">{{ projectName }}</span>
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
          class="flex flex-1 flex-col px-4 sm:px-8 md:px-10 md:pt-10 md:pb-10 lg:px-14 lg:pt-12 lg:pb-12"
          :class="immersive ? 'pt-6 pb-safe' : 'max-md:pt-3 pb-10'"
        >
          <div
            class="mx-auto flex w-full flex-1 flex-col"
            :class="compare ? 'max-w-7xl' : 'atelier-paper-frame'"
          >
            <div class="flex w-full flex-1 flex-col space-y-3.5" :class="compare ? '' : 'reader-measure'">
              <div v-if="actionError" role="alert" class="rounded-xl border border-line bg-side p-4 text-ui text-brand">{{ actionError }}</div>
              <p v-if="notice" role="status" class="text-ui text-ink-2">{{ notice }}</p>

              <div v-if="!active" class="workspace-empty my-auto">
                <BookOpenIcon aria-hidden="true" />
                <p v-if="project.loading && !project.loaded" role="status" class="text-ui text-ink-2">正在读取章节目录…</p>
                <template v-else-if="!project.chapters.length">
                  <h2 class="text-head font-semibold">从第一章开始</h2>
                  <p class="text-ui text-ink-2">在章节目录中新建第一章，再添加一幕写正文。</p>
                </template>
                <template v-else>
                  <h2 class="text-head font-semibold">选择一幕，开始写作</h2>
                  <p class="text-ui text-ink-2">从章节目录打开正文，或在章末添加新的一幕。</p>
                </template>
              </div>
              <template v-else>
                <p v-if="active.loading && !active.loaded" role="status" class="py-8 text-ui text-ink-2">正在读取本幕…</p>
                <div v-if="active.error" class="space-y-2 py-4">
                  <p role="alert" class="text-ui text-brand">{{ active.error }}</p>
                  <Button variant="outline" size="sm" class="rounded-lg" :disabled="active.loading" @click="refreshActiveScene()">重新读取本幕</Button>
                </div>
                <template v-if="active.loaded && active.scene && buffer">
                  <div v-if="!immersive" class="space-y-1 md:space-y-2 md:border-b md:border-line md:pb-4">
                    <label :for="`${uid}-title`" class="sr-only">本幕标题</label>
                    <component
                      :is="desktop ? Input : MobileDocumentTitle"
                      :id="`${uid}-title`"
                      :model-value="active.title"
                      :maxlength="300"
                      :readonly="locked || active.titleWrite.conflict || (!desktop && !mobileEditing)"
                      placeholder="无标题场景"
                      :class="desktop ? 'h-auto rounded-none border-0 bg-transparent px-0 py-0.5 text-title font-bold tracking-tight shadow-none focus-visible:ring-0' : undefined"
                      :aria-invalid="!!active.titleWrite.error"
                      :aria-describedby="active.titleWrite.error ? `${uid}-title-error` : undefined"
                      @update:model-value="onStoryEditTitle(active, String($event))"
                      @next="proseRef?.focusStart()"
                      @blur="wakeChrome(); saveStoryTitle(active)"
                      @compositionstart="active.titleComposing = true"
                      @compositionend="active.titleComposing = false; scheduleTitle(active)"
                    />
                    <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-meta text-ink-3 empty:hidden">
                      <span v-if="!desktop && currentChapter" class="min-w-0 max-w-[60%] truncate">{{ currentChapter.title }}</span>
                      <p v-if="!desktop" :id="uid + '-save-status'" role="status" class="shrink-0 text-meta" :class="clean ? 'text-ink-3' : 'text-accent-brand'">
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

                  <StoryConflictBanner
                    :uid="uid"
                    :scene="active"
                    :buffer="buffer"
                    @resolve-title="resolveTitle(active, $event)"
                    @read-latest-title="readLatestTitle(active)"
                    @resolve-body="resolveBody(active, buffer, $event)"
                    @read-latest-body="readLatestBody(active, buffer)"
                    @retry-body="saveStoryBody(active, buffer)"
                  />

                  <StoryComparePane
                    v-if="compare && comparison && compareDiff"
                    v-model:comparison-key="comparisonKey"
                    v-model:highlight-diff="highlightDiff"
                    :uid="uid"
                    :scene="active"
                    :buffer="buffer"
                    :comparison="comparison"
                    :compare-diff="compareDiff"
                    :compare-diff-summary="compareDiffSummary"
                    :locked="locked"
                    :version-label="versionLabel"
                    :is-adopted="isAdopted"
                    @adopt="openAdoption($event)"
                  />

                  <div
                    v-else
                    data-story-prose-wrap
                    class="flex flex-1 flex-col space-y-2 md:pt-1.5"
                    @click="onProseContainerClick"
                  >
                    <label :for="`${uid}-body`" class="sr-only">本幕正文</label>
                    <StoryProse
                      :id="`${uid}-body`"
                      ref="proseRef"
                      :key="buffer.key"
                      :model-value="buffer.body"
                      :mobile-paper="desktop ? undefined : editorPaper"
                      :mobile-header="paperHeader"
                      :readonly="locked || buffer.write.conflict || (!desktop && !mobileEditing)"
                      :immersive="immersive"
                      :aria-invalid="!!buffer.write.error"
                      :aria-describedby="buffer.write.conflict ? `${uid}-body-conflict` : buffer.write.error ? `${uid}-body-error` : `${uid}-save-status`"
                      @selection="selectionText = $event"
                      @update:model-value="onStoryEditBody(active, buffer, $event)"
                      @blur="wakeChrome(); saveStoryBody(active, buffer)"
                      @compositionstart="buffer.composing = true"
                      @compositionend="buffer.composing = false; scheduleBody(active, buffer)"
                    />
                    <p v-if="!buffer.body" class="text-meta text-ink-3">{{ !desktop && !mobileEditing ? '轻点此处或下方「编辑」开始写作…' : '开始写下这一幕…' }}</p>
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
        class="flex shrink-0 items-center gap-1.5 border-t border-line bg-reading-paper px-3 pt-2 text-ink-2 max-[359px]:gap-0.5 max-[359px]:px-2 sm:px-8"
        :class="STUDIO_SHELL.mobileKeyboard ? 'pb-2' : 'pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]'"
      >
        <template v-if="mobileEditing && !compare">
          <Button type="button" variant="ghost" size="icon" class="min-h-11 min-w-11 rounded-full text-ink-2" aria-label="撤销"
            @pointerdown.prevent @click="proseRef?.undo()">
            <UndoIcon class="size-4.5" aria-hidden="true" />
          </Button>
          <Button type="button" variant="ghost" size="icon" class="min-h-11 min-w-11 rounded-full text-ink-2" aria-label="重做"
            @pointerdown.prevent @click="proseRef?.redo()">
            <RedoIcon class="size-4.5" aria-hidden="true" />
          </Button>
          <Button type="button" variant="ghost" size="icon" class="min-h-11 min-w-11 rounded-full text-ink-2"
            aria-label="版本与操作" :aria-expanded="mobileSheetOpen" @click="mobileSheetOpen = !mobileSheetOpen">
            <Layers class="size-4.5" aria-hidden="true" />
          </Button>
          <Button :id="uid + '-settings'" type="button" variant="ghost" size="icon" class="min-h-11 min-w-11 rounded-full text-ink-2"
            aria-label="本幕设定" :disabled="locked" :aria-expanded="drawerOpen" :aria-controls="uid + '-drawer'" @click="toggleDrawer">
            <SlidersHorizontal class="size-4.5" aria-hidden="true" />
          </Button>
          <Button
            variant="default" class="ml-auto min-h-11 min-w-20 shrink-0 px-4 text-ui font-medium"
            aria-label="完成编辑"
            @click="finishMobileEdit"
          >
            完成
          </Button>
        </template>
        <template v-else>
          <Button v-if="selectionText.trim() && selectionText.length <= 12000 && clean" variant="ghost" size="icon" aria-label="选段构思画面"
            class="min-h-11 min-w-11 rounded-full text-ink-2" @pointerdown.prevent @click="composeSelection">
            <ImagePlus class="size-4.5" aria-hidden="true" />
          </Button>
          <CopyBodyButton v-else :text="buffer.body" />
          <Button type="button" variant="ghost" class="min-h-11 min-w-11 rounded-xl text-ui text-ink-2 has-[>svg]:px-2"
            aria-label="版本与操作" :aria-expanded="mobileSheetOpen" @click="mobileSheetOpen = !mobileSheetOpen">
            <Layers class="size-4.5" aria-hidden="true" /><span class="max-[359px]:sr-only">版本</span>
          </Button>
          <Button :id="uid + '-settings'" type="button" variant="ghost" class="min-h-11 min-w-11 rounded-xl text-ui text-ink-2 has-[>svg]:px-2"
            aria-label="本幕设定" :disabled="locked" :aria-expanded="drawerOpen" :aria-controls="uid + '-drawer'" @click="toggleDrawer">
            <SlidersHorizontal class="size-4.5" aria-hidden="true" /><span class="max-[359px]:sr-only">设定</span>
          </Button>
          <Button
            v-if="!compare"
            variant="default" class="ml-auto min-h-11 min-w-20 shrink-0 gap-1.5 px-4 text-ui font-medium"
            aria-label="进入编辑"
            :disabled="locked || buffer.write.conflict"
            @click="enterMobileEdit()"
          >
            <PencilIcon class="size-4" aria-hidden="true" />编辑
          </Button>
        </template>
      </div>

      <!-- 手机端版本切换与操作 Bottom Sheet -->
      <StoryMobileVersionsSheet
        v-if="!desktop && active?.loaded && active.scene && buffer"
        :open="mobileSheetOpen"
        :project-id="projectId"
        :scene="active"
        :buffer="buffer"
        :adopted="adopted"
        :adopted-label="adoptedLabel(active, active.scene)"
        :clean="clean"
        :version-options="versionOptions"
        :compare="compare"
        :locked="locked"
        :preparing="preparing"
        @close="mobileSheetOpen = false"
        @switch-version="switchVersion"
        @retry-versions="loadOtherVersions(active)"
        @open-adoption="openAdoption()"
        @toggle-compare="toggleCompare"
        @save="saveActive(); mobileSheetOpen = false"
      >
        <template #actions>
          <StoryActions />
        </template>
      </StoryMobileVersionsSheet>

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
    </DefineStoryWorkspace>

    <StoryWorkspacePane v-if="desktop" />
    <div v-else class="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas">
      <Transition :name="mobileTransition" @before-leave="onBeforeLeave" @enter="onEnter">
        <div v-if="!showingWorkspace" key="story-tree" class="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas">
          <WorkbenchMobileHeader :project-id="projectId" step="story" />
          <StoryChapterTree
            v-model:chapter-form="chapterForm"
            v-model:chapter-title="chapterTitle"
            :uid="uid"
            :project="project"
            :active-scene-id="activeSceneId"
            :showing="true"
            :locked="locked"
            :embedded="false"
            @show-chapter-form="showChapterForm"
            @create-chapter="createChapterHere"
            @add-scene="addSceneHere"
            @select-scene="openScene"
            @refresh-tree="loadStoryTree(project)"
          />
        </div>
        <StoryWorkspacePane v-else key="story-editor" />
      </Transition>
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
