<script lang="ts">
import { newUuid } from '../lib/uuid'
import { reactive } from 'vue'
import { ApiError, UncertainError, describe, invoke, loggedPending, onceLogged } from '../api/invoke'
import type { Chapter, ChapterSummary, Draft, DraftSummary, PlanSummary, SceneSummary } from '../api/types'
import type { Scene } from '../../src/story/contracts.ts'
import { all, putScene, readChapterAll } from '../writing/docs'
import { LIBRARY } from '../library/library'

// Wave B's single-file boundary: the store survives component unmounts and owns
// every write by project / scene / buffer, never by the currently selected row.
interface StoryBuffer {
  historical?: boolean
  key: string
  server?: Draft
  body: string
  saving: boolean
  composing: boolean
  conflict: boolean
  latest?: Draft
  readingLatest: boolean
  error: string
  uncertain: boolean
}
interface StoryScene {
  projectId: string
  sceneId: string
  scene?: Scene
  title: string
  titleBaseline: string
  titleRevision: number
  titleSaving: boolean
  titleComposing: boolean
  titleConflict: boolean
  titleLatest?: Scene
  titleReading: boolean
  titleError: string
  titleUncertain: boolean
  buffers: StoryBuffer[]
  selected: string
  loaded: boolean
  loading: boolean
  error: string
  loadTicket: number
}
interface StoryProject {
  projectId: string
  chapters: Chapter[]
  hasDraft: Record<string, boolean>
  scenes: Record<string, StoryScene>
  loading: boolean
  loaded: boolean
  error: string
  ticket: number
  changed: number
  creating: string
  creationError: string
}
const storyProjects = reactive<Record<string, StoryProject>>({})
const bodyTimers = new Map<StoryBuffer, ReturnType<typeof setTimeout>>()
const titleTimers = new Map<StoryScene, ReturnType<typeof setTimeout>>()
const bodySaves = new Map<StoryBuffer, Promise<boolean>>()
const titleSaves = new Map<StoryScene, Promise<boolean>>()
const bodyKey = (s: StoryScene, b: StoryBuffer) => `story-workbench:body:${s.projectId}:${s.sceneId}:${b.key}`
const titleKey = (s: StoryScene) => `story-workbench:title:${s.projectId}:${s.sceneId}`
const localKey = (s: StoryScene) => `sth.story-workbench.local:${s.projectId}:${s.sceneId}`
const bodyDirty = (b: StoryBuffer) => b.body !== (b.server?.body ?? '')
const titleDirty = (s: StoryScene) => s.title !== s.titleBaseline
const bufferPending = (s: StoryScene, b: StoryBuffer) => !!loggedPending(bodyKey(s, b))
function newBuffer(body = '', server?: Draft, key: string = newUuid()): StoryBuffer {
  return reactive({ key, server, body, saving: false, composing: false, conflict: false, readingLatest: false, error: '', uncertain: false })
}
function projectFor(projectId: string): StoryProject {
  return storyProjects[projectId] ??= {
    projectId, chapters: [], hasDraft: {}, scenes: {}, loading: false, loaded: false,
    error: '', ticket: 0, changed: 0, creating: '', creationError: '',
  }
}
function preserveLocal(s: StoryScene) {
  // Keep the edit baseline, not a later background revision. A reload must still
  // receive a real 409 if another client changed the text the author edited.
  const buffers = s.buffers.filter(b => bodyDirty(b) || b.saving || b.uncertain || b.conflict || bufferPending(s, b))
  try {
    if (!buffers.length && !titleDirty(s) && !s.titleSaving && !s.titleUncertain && !s.titleConflict) {
      sessionStorage.removeItem(localKey(s)); return
    }
    sessionStorage.setItem(localKey(s), JSON.stringify({
      title: s.title, titleBaseline: s.titleBaseline, titleRevision: s.titleRevision,
      titleConflict: s.titleConflict,
      buffers: buffers.map(b => ({ key: b.key, server: b.server, body: b.body, conflict: b.conflict, historical: b.historical })),
      selected: s.selected,
    }))
  } catch { /* The in-memory store and beforeunload guard still retain the edit. */ }
}
function sceneFor(p: StoryProject, sceneId: string): StoryScene {
  if (p.scenes[sceneId]) return p.scenes[sceneId]!
  const s: StoryScene = reactive({
    projectId: p.projectId, sceneId, title: '', titleBaseline: '', titleRevision: 0,
    titleSaving: false, titleComposing: false, titleConflict: false, titleReading: false,
    titleError: '', titleUncertain: false, buffers: [], selected: '',
    loaded: false, loading: false, error: '', loadTicket: 0,
  })
  try {
    const raw = sessionStorage.getItem(localKey(s))
    if (raw) {
      const saved = JSON.parse(raw) as Partial<StoryScene>
      if (typeof saved.title === 'string' && typeof saved.titleBaseline === 'string' && typeof saved.titleRevision === 'number') {
        s.title = saved.title; s.titleBaseline = saved.titleBaseline; s.titleRevision = saved.titleRevision
        s.titleConflict = saved.titleConflict === true
      }
      if (Array.isArray(saved.buffers)) {
        s.buffers = saved.buffers.filter(b => typeof b.key === 'string' && typeof b.body === 'string'
          && (!b.server || b.server.sceneId === sceneId)).map(b => ({ ...newBuffer(b.body, b.server, b.key), conflict: b.conflict === true, historical: b.historical === true }))
      }
      s.selected = typeof saved.selected === 'string' ? saved.selected : ''
    }
  } catch { /* A malformed local snapshot never blocks reading the real scene. */ }
  p.scenes[sceneId] = s
  return p.scenes[sceneId]!
}
function acceptScene(s: StoryScene, scene: Scene) {
  if (scene.sceneId !== s.sceneId || scene.placement?.projectId !== s.projectId) return
  if (s.scene && s.scene.revision > scene.revision) return
  if (!titleDirty(s) && !s.titleSaving && !s.titleConflict && !loggedPending(titleKey(s))) {
    s.title = scene.title; s.titleBaseline = scene.title; s.titleRevision = scene.revision
  }
  s.scene = scene
  putScene(scene)
  const p = projectFor(s.projectId)
  for (const chapter of p.chapters) {
    const index = chapter.scenes.findIndex(row => row.sceneId === scene.sceneId)
    if (index >= 0) chapter.scenes[index] = scene
  }
}
async function loadStoryTree(p: StoryProject) {
  const ticket = ++p.ticket
  p.loading = true; p.error = ''
  try {
    const chapters = await all<ChapterSummary>('chapter.list', { projectId: p.projectId })
    const full = await Promise.all(chapters.map(c => readChapterAll(c.chapterId)))
    if (ticket !== p.ticket) return
    for (const chapter of full) chapter.scenes = chapter.scenes.map(row => {
      const current = p.scenes[row.sceneId]?.scene
      return current && current.revision > row.revision ? current : row
    })
    p.chapters = full
    LIBRARY.chapters[p.projectId] = chapters
    p.loaded = true
    // Summaries do not contain draft counts; probe presence without fetching bodies.
    const rows = full.flatMap(c => c.scenes).filter(s => !s.adopted)
    for (let start = 0; start < rows.length; start += 6) {
      await Promise.all(rows.slice(start, start + 6).map(async row => {
        try {
          const page = await invoke<{ items: DraftSummary[] }>('draft.list', { sceneId: row.sceneId, limit: 1 })
          if (ticket === p.ticket) p.hasDraft[row.sceneId] = page.items.length > 0
        } catch { /* Unknown is shown as unknown, never mislabeled as empty. */ }
      }))
      if (ticket !== p.ticket) return
    }
  } catch (error) { if (ticket === p.ticket) p.error = describe(error) }
  finally { if (ticket === p.ticket) p.loading = false }
}
function matchesPin(s: StoryScene, draft?: Draft) {
  const pin = s.scene?.adopted
  return !!pin && pin.draftId === draft?.draftId && pin.revision === draft.revision
}
function retainAdopted(s: StoryScene, draft?: Draft) {
  if (!draft || !matchesPin(s, draft) || s.buffers.some(b => matchesPin(s, b.server))) return
  const snapshot = newBuffer(draft.body, draft)
  snapshot.historical = true
  s.buffers.push(snapshot)
}
function pruneSnapshots(s: StoryScene) {
  s.buffers = s.buffers.filter(b => !b.historical || matchesPin(s, b.server)
    || bodyDirty(b) || b.saving || b.conflict || b.uncertain || bufferPending(s, b))
}
async function loadStoryScene(s: StoryScene, opening = false) {
  const ticket = ++s.loadTicket
  s.loading = true; s.error = ''
  try {
    const scene = await invoke<Scene>('scene.read', { sceneId: s.sceneId })
    if (ticket !== s.loadTicket) return
    if (scene.placement?.projectId !== s.projectId) {
      s.scene = undefined; s.loaded = false
      s.error = '这一幕不属于当前作品，请从本作品的章节目录选择。'; return
    }
    acceptScene(s, scene)
    // Reconcile an earlier create before merging the list, so its landed server
    // row cannot appear next to a second, still-local copy of the same first draft.
    if (loggedPending(titleKey(s))) await saveStoryTitle(s)
    for (const b of [...s.buffers]) if (bufferPending(s, b)) await saveStoryBody(s, b)
    const summaries = await all<DraftSummary>('draft.list', { sceneId: s.sceneId })
    const drafts = await Promise.all(summaries.map(d => invoke<Draft>('draft.read', { draftId: d.draftId })))
    if (ticket !== s.loadTicket) return
    const pin = s.scene?.adopted
    const historical = pin && !drafts.some(d => matchesPin(s, d))
      ? await invoke<Draft>('draft.read', { draftId: pin.draftId, revision: pin.revision }) : undefined
    if (ticket !== s.loadTicket) return
    for (const draft of drafts) {
      const b = s.buffers.find(b => !b.historical && b.server?.draftId === draft.draftId)
      if (!b) s.buffers.push(newBuffer(draft.body, draft))
      else if (!bodyDirty(b) && !b.saving && !b.conflict && !bufferPending(s, b) && (!b.server || draft.revision >= b.server.revision)) {
        b.server = draft; b.body = draft.body
      }
    }
    if (drafts.length) s.buffers = s.buffers.filter(b => b.server || b.body || b.saving || b.conflict || bufferPending(s, b))
    if (!s.buffers.length) s.buffers.push(newBuffer())
    pruneSnapshots(s)
    retainAdopted(s, historical)
    const current = s.buffers.find(b => b.key === s.selected)
    if (!current || (opening && !bodyDirty(current) && !current.saving && !current.conflict && !current.uncertain && !bufferPending(s, current))) {
      s.selected = s.buffers.find(b => matchesPin(s, b.server))?.key ?? s.buffers[0]!.key
    }
    projectFor(s.projectId).hasDraft[s.sceneId] = drafts.length > 0
    s.loaded = true
  } catch (error) { if (ticket === s.loadTicket) s.error = describe(error) }
  finally { if (ticket === s.loadTicket) s.loading = false }
}
function scheduleBody(s: StoryScene, b: StoryBuffer, delay = 1000) {
  clearTimeout(bodyTimers.get(b))
  bodyTimers.set(b, setTimeout(() => { bodyTimers.delete(b); void saveStoryBody(s, b) }, delay))
}
function scheduleTitle(s: StoryScene, delay = 1000) {
  clearTimeout(titleTimers.get(s))
  titleTimers.set(s, setTimeout(() => { titleTimers.delete(s); void saveStoryTitle(s) }, delay))
}
function editBody(s: StoryScene, b: StoryBuffer, value: string | number) {
  b.body = String(value); b.error = ''
  preserveLocal(s)
  if (!b.composing && !b.conflict) scheduleBody(s, b)
}
function editTitle(s: StoryScene, value: string | number) {
  s.title = String(value); s.titleError = ''
  preserveLocal(s)
  if (!s.titleComposing && !s.titleConflict) scheduleTitle(s)
}
async function readLatestBody(s: StoryScene, b: StoryBuffer) {
  if (!b.server || b.readingLatest) return
  b.readingLatest = true
  try { b.latest = await invoke<Draft>('draft.read', { draftId: b.server.draftId }) }
  catch (error) { b.error = `最新版本未能读取：${describe(error)}。本地正文仍然保留。` }
  finally { b.readingLatest = false }
}
async function readLatestTitle(s: StoryScene) {
  if (s.titleReading) return
  s.titleReading = true
  try { s.titleLatest = await invoke<Scene>('scene.read', { sceneId: s.sceneId }) }
  catch (error) { s.titleError = `最新标题未能读取：${describe(error)}` }
  finally { s.titleReading = false }
}
function resolveBody(s: StoryScene, b: StoryBuffer, keep: boolean) {
  if (!b.latest || b.saving) return
  const previous = b.server
  b.server = b.latest
  retainAdopted(s, previous)
  if (!keep) b.body = b.latest.body
  b.latest = undefined; b.conflict = false; b.error = ''; b.uncertain = false
  preserveLocal(s)
  if (keep) void saveStoryBody(s, b)
}
function resolveTitle(s: StoryScene, keep: boolean) {
  if (!s.titleLatest || s.titleSaving) return
  const latest = s.titleLatest
  s.titleBaseline = latest.title; s.titleRevision = latest.revision
  if (!keep) s.title = latest.title
  s.titleConflict = false; s.titleLatest = undefined; s.titleError = ''; s.titleUncertain = false
  acceptScene(s, latest); preserveLocal(s)
  if (keep) void saveStoryTitle(s)
}
function saveStoryBody(s: StoryScene, b: StoryBuffer): Promise<boolean> {
  const running = bodySaves.get(b)
  if (running) return running
  clearTimeout(bodyTimers.get(b)); bodyTimers.delete(b)
  const work = (async () => {
    if (b.conflict || b.composing || !s.scene) return false
    b.saving = true; b.error = ''; preserveLocal(s)
    try {
      // Always settle the old request with its exact input before newer typing.
      while (bodyDirty(b) || bufferPending(s, b)) {
        const key = bodyKey(s, b)
        const pending = loggedPending(key)
        if (!pending && !b.body.trim()) { b.error = '正文不能为空。你的改动已保留，请写下内容后再保存。'; return false }
        if (!pending && b.body.length > 100_000) { b.error = '正文最多 100,000 个字符，请缩短后再保存。'; return false }
        // A pinned older revision has a newer candidate. Fork on first edit
        // instead of replacing that candidate or moving the adoption pointer.
        const previous = b.server
        const records = b.historical ? previous?.records?.map(({ noteId, revision, excerpt }) => ({ noteId, revision, excerpt })) : undefined
        const input = pending?.input ?? (b.server && !b.historical
          ? { draftId: b.server.draftId, expectedRevision: b.server.revision, body: b.body }
          : { sceneId: s.sceneId, sceneRevision: s.scene!.revision, title: previous?.title || s.title.trim() || s.scene!.title, body: b.body, records })
        const operationId = pending?.operationId ?? (b.server && !b.historical ? 'draft.revise' : 'draft.create')
        const { result } = await onceLogged<Draft>(key, pending, operationId, input)
        b.server = result; b.uncertain = false; b.historical = false
        // A background list might already contain the result of a recovered create.
        if (s.buffers.some(other => other !== b && !other.historical && other.key === s.selected && other.server?.draftId === result.draftId)) s.selected = b.key
        s.buffers = s.buffers.filter(other => other === b || other.historical || other.server?.draftId !== result.draftId)
        retainAdopted(s, previous)
        const p = projectFor(s.projectId)
        p.hasDraft[s.sceneId] = true; p.changed++
        preserveLocal(s)
        if (b.composing) return false
      }
      return true
    } catch (error) {
      b.uncertain = error instanceof UncertainError
      if (error instanceof ApiError && error.code === 'draft_revision_conflict') {
        b.conflict = true; b.error = '正文已在别处更新。你的改动仍在下方，请对照最新版本后选择。'
        await readLatestBody(s, b)
      } else b.error = b.uncertain ? '保存结果未确认，正在保留正文；稍后会先核对回执。' : describe(error)
      if (b.uncertain) scheduleBody(s, b, 5000)
      return false
    } finally { b.saving = false; bodySaves.delete(b); preserveLocal(s) }
  })()
  bodySaves.set(b, work)
  // A no-op async body can finish synchronously before Map.set.
  void work.finally(() => { if (bodySaves.get(b) === work) bodySaves.delete(b) })
  return work
}
function saveStoryTitle(s: StoryScene): Promise<boolean> {
  const running = titleSaves.get(s)
  if (running) return running
  clearTimeout(titleTimers.get(s)); titleTimers.delete(s)
  const work = (async () => {
    if (s.titleConflict || s.titleComposing || !s.scene) return false
    s.titleSaving = true; s.titleError = ''; preserveLocal(s)
    try {
      while (titleDirty(s) || loggedPending(titleKey(s))) {
        const key = titleKey(s), pending = loggedPending(key)
        if (!pending && (!s.title.trim() || s.title.length > 300)) { s.titleError = '请填写标题，最多 300 个字符。'; return false }
        const sentTitle = s.title
        const input = pending?.input ?? { sceneId: s.sceneId, expectedRevision: s.titleRevision, title: sentTitle.trim() }
        const { result } = await onceLogged<Scene>(key, pending, 'scene.revise', input)
        s.titleBaseline = result.title; s.titleRevision = result.revision; s.titleUncertain = false
        if (s.title === sentTitle && sentTitle.trim() === result.title) s.title = result.title
        acceptScene(s, result); projectFor(s.projectId).changed++; preserveLocal(s)
        if (s.titleComposing) return false
      }
      return true
    } catch (error) {
      s.titleUncertain = error instanceof UncertainError
      if (error instanceof ApiError && error.code === 'scene_revision_conflict') {
        s.titleConflict = true; s.titleError = '本幕设定已在别处更新。标题改动仍保留，请核对后选择。'
        await readLatestTitle(s)
      } else s.titleError = s.titleUncertain ? '标题保存结果未确认，稍后会先核对回执。' : describe(error)
      if (s.titleUncertain) scheduleTitle(s, 5000)
      return false
    } finally { s.titleSaving = false; titleSaves.delete(s); preserveLocal(s) }
  })()
  titleSaves.set(s, work)
  void work.finally(() => { if (titleSaves.get(s) === work) titleSaves.delete(s) })
  return work
}
async function flushScene(s: StoryScene) {
  const results = await Promise.all([saveStoryTitle(s), ...s.buffers.map(b => saveStoryBody(s, b))])
  return results.every(Boolean)
}
// The store can outlive this pane; keep unload protection active after navigation.
if (typeof window !== 'undefined') window.addEventListener('beforeunload', event => {
  const dirty = Object.values(storyProjects).some(p => Object.values(p.scenes).some(s =>
    titleDirty(s) || s.titleSaving || s.titleUncertain || s.buffers.some(b => bodyDirty(b) || b.saving || b.uncertain)))
  if (dirty) { event.preventDefault(); event.returnValue = '' }
})
</script>

<script setup lang="ts">
import DocumentExport from '../export/DocumentExport.vue'
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { ArrowLeft, ArrowRight, Check, Columns2, Plus } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import SceneContextEditor from '../writing/SceneContextEditor.vue'
import { rememberScene } from './reading'
import ActivityDialog from './ActivityDialog.vue'
import ReadingOptions from './ReadingOptions.vue'
import StoryProse from './StoryProse.vue'
import LastEditor from '../writing/LastEditor.vue'
import { countOf, paragraphs } from '../writing/text'
import { P, STATUS, loadEvidence, loadPlans, loadPrompt, restorePendingWrites, submitDraft } from '../panel/panel'

const props = defineProps<{ projectId: string, focusSceneId?: string, focusDraftId?: string }>()
const emit = defineEmits<{ nextStep: [], changed: [] }>()
const uid = useId()
const project = computed(() => projectFor(props.projectId))
const activeSceneId = ref('')
const active = computed(() => activeSceneId.value ? project.value.scenes[activeSceneId.value] : undefined)
const buffer = computed(() => active.value?.buffers.find(b => b.key === active.value?.selected))
const immersive = ref(false)
async function toggleImmersive() {
  immersive.value = !immersive.value
  await nextTick()
  document.querySelector('[data-workbench-body]')?.scrollTo({ top: 0 })
  await restoreEditorFocus()
}
const desktop = useMediaQuery('(min-width: 64rem)')
const wide = useMediaQuery('(min-width: 80rem)')
const mobilePane = ref<'tree' | 'editor'>('tree')
const drawerOpen = ref(false)
const drawerTab = ref('context')
const compare = ref(false)
const comparisonKey = ref('')
const comparison = computed(() => active.value?.buffers.find(b => b.key === comparisonKey.value))
const showingTree = computed(() => desktop.value || mobilePane.value === 'tree')
const showingWorkspace = computed(() => desktop.value || mobilePane.value === 'editor')
const showingEditor = computed(() => !drawerOpen.value || wide.value)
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
const adoption = ref<{ owner: StoryScene, scene: Scene, draft: Draft, label: string }>()
let navigation = 0
let disposed = false
const locked = computed(() => preparing.value || confirmOpen.value)
const clean = computed(() => !!active.value && !!buffer.value?.server && !bodyDirty(buffer.value)
  && !buffer.value.saving && !buffer.value.conflict && !buffer.value.uncertain
  && !titleDirty(active.value) && !active.value.titleSaving && !active.value.titleConflict && !active.value.titleUncertain)
function isAdopted(s: StoryScene, b: StoryBuffer) {
  return matchesPin(s, b.server)
}
const adopted = computed(() => !!active.value && !!buffer.value && isAdopted(active.value, buffer.value) && !bodyDirty(buffer.value))
const saveStatus = computed(() => {
  const s = active.value, b = buffer.value
  if (!s || !b) return ''
  if (s.titleUncertain || b.uncertain) return '保存结果未确认'
  if (s.titleConflict || b.conflict) return '有冲突，改动已保留'
  if (s.titleSaving || b.saving) return '正在保存…'
  if (titleDirty(s) || bodyDirty(b)) return '有未保存改动'
  return b.server ? '已自动保存' : '输入后自动保存'
})
const evidenceRevision = computed(() => buffer.value?.server?.sceneRevision ?? active.value?.scene?.revision)
const evidence = computed(() => active.value && evidenceRevision.value ? P.evidence[`${active.value.sceneId}@${evidenceRevision.value}`] : undefined)
const versionLabel = (s: StoryScene, b: StoryBuffer) => `版本 ${s.buffers.indexOf(b) + 1}`
function adoptedLabel(s: StoryScene, scene: Scene) {
  if (!scene.adopted) return '尚未采用任何版本'
  const b = s.buffers.find(b => b.server?.draftId === scene.adopted!.draftId && b.server.revision === scene.adopted!.revision)
  return `${b ? versionLabel(s, b) : scene.adopted.title} · 修订 ${scene.adopted.revision}`
}
function sceneStatus(row: SceneSummary) {
  if (row.adopted) return '已定稿'
  const s = project.value.scenes[row.sceneId]
  if (s?.buffers.some(b => b.server || b.body.trim()) || project.value.hasDraft[row.sceneId]) return '待定稿'
  return project.value.hasDraft[row.sceneId] === false ? '空白' : '待核对'
}
async function focus(id: string) {
  await nextTick()
  if (!disposed) document.getElementById(id)?.focus({ preventScroll: true })
}
async function restoreEditorFocus() {
  await nextTick()
  if (!disposed) (document.getElementById(`${uid}-body`) ?? document.getElementById(`${uid}-settings`))?.focus({ preventScroll: true })
}
async function selectScene(sceneId: string, focusEditor = true, requestedDraft?: string) {
  if (locked.value) return
  const ticket = ++navigation, p = project.value
  immersive.value = false
  if (active.value) void flushScene(active.value)
  const s = sceneFor(p, sceneId)
  activeSceneId.value = sceneId; mobilePane.value = 'editor'; drawerOpen.value = false; compare.value = false
  actionError.value = ''; notice.value = ''
  await loadStoryScene(s, true)
  if (ticket !== navigation || p !== project.value || disposed) return
  if (requestedDraft && s.loaded && !s.error) {
    const requested = s.buffers.find(b => !b.historical && b.server?.draftId === requestedDraft)
    const current = s.buffers.find(b => b.key === s.selected)
    if (requested && (!current || (!bodyDirty(current) && !current.saving && !current.conflict && !current.uncertain))) s.selected = requested.key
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
  s.selected = key; compare.value = false; preserveLocal(s)
  await focus(`${uid}-body`)
}
async function alternateVersion() {
  const s = active.value, b = buffer.value
  if (!s || !b || locked.value) return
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
  compare.value = !compare.value
  if (compare.value) {
    comparisonKey.value = s.buffers.find(b => b.key !== s.selected)?.key ?? ''
    drawerOpen.value = false
  }
}
async function toggleDrawer() {
  drawerOpen.value = !drawerOpen.value
  if (drawerOpen.value) { compare.value = false; await focus(`${uid}-context-tab`) }
  else await focus(`${uid}-settings`)
}
async function returnToTree() {
  if (active.value) void flushScene(active.value)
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
  if (p.creating || !chapterTitle.value.trim()) return
  p.creating = 'chapter'; p.creationError = ''
  try {
    const key = `story-workbench:chapter:${p.projectId}`, pending = loggedPending(key)
    const { result } = await onceLogged<ChapterSummary>(key, pending, 'chapter.create', pending?.input ?? { projectId: p.projectId, title: chapterTitle.value.trim() })
    p.ticket++; p.loading = false; p.loaded = true
    if (!p.chapters.some(c => c.chapterId === result.chapterId)) p.chapters.push({ ...result, scenes: [] })
    LIBRARY.chapters[p.projectId] = p.chapters; p.changed++
    if (p === project.value && !disposed) {
      chapterTitle.value = ''; chapterForm.value = false
      await focus(`${uid}-add-${result.chapterId}`)
    }
  } catch (error) { p.creationError = error instanceof UncertainError ? '创建结果未确认。重试会先核对记录，不会重复新建。' : describe(error) }
  finally { p.creating = '' }
}
async function addScene(chapter: Chapter) {
  const p = project.value, ticket = ++navigation
  if (p.creating || locked.value) return
  p.creating = chapter.chapterId; p.creationError = ''
  try {
    const key = `story-workbench:scene:${chapter.chapterId}`, pending = loggedPending(key)
    const { result } = await onceLogged<Scene>(key, pending, 'chapter.scene.create', pending?.input ?? { chapterId: chapter.chapterId, title: '新的一幕' })
    p.ticket++; p.loading = false
    const currentChapter = p.chapters.find(c => c.chapterId === chapter.chapterId) ?? chapter
    if (!currentChapter.scenes.some(s => s.sceneId === result.sceneId)) currentChapter.scenes.push(result)
    currentChapter.sceneCount = currentChapter.scenes.length; p.hasDraft[result.sceneId] = false; p.changed++
    if (p === project.value && ticket === navigation && !disposed) await selectScene(result.sceneId)
  } catch (error) { p.creationError = error instanceof UncertainError ? '新建幕的结果未确认。重试会先核对记录。' : describe(error) }
  finally { p.creating = '' }
}
async function saveActive() {
  if (active.value) await flushScene(active.value)
}
async function advance() {
  if (locked.value) return
  const p = project.value, ticket = navigation
  preparing.value = true
  try {
    const results = await Promise.all(Object.values(p.scenes).map(flushScene))
    if (p !== project.value || ticket !== navigation || disposed) return
    if (results.every(Boolean)) emit('nextStep')
    else actionError.value = '还有改动没有保存。请先处理保存提示，再进入拍板与事实。'
  } finally { preparing.value = false }
}
async function openAdoption(target = buffer.value) {
  const s = active.value, ticket = navigation
  if (!s || !target || locked.value) return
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
      const input = pending.input as { draftId: string, draftRevision: number }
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
    compare.value = false
    confirmOpen.value = false; notice.value = '已定稿采用，其他版本仍保留。'
  } catch (error) {
    if (error instanceof ApiError && error.code === 'scene_revision_conflict') {
      confirmError.value = '采用记录或本幕设定已在别处更新，请核对下方最新记录，再确认一次。'
      await refreshAdoption()
    } else confirmError.value = error instanceof UncertainError ? '采用结果未确认。再次确认会先核对上次记录。' : describe(error)
  } finally { confirming.value = false }
}
function setConfirmOpen(open: boolean) { if (!confirming.value) confirmOpen.value = open }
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
    await submitDraft(s.sceneId, plan as PlanSummary)
  } catch (error) { actionError.value = describe(error) }
  finally { delegating.value = false }
}
function handleKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || confirmOpen.value || event.key !== 'Escape') return
  if (immersive.value) { event.preventDefault(); event.stopPropagation(); void toggleImmersive() }
  else if (drawerOpen.value) { event.preventDefault(); event.stopPropagation(); void toggleDrawer() }
  else if (compare.value) { compare.value = false; event.preventDefault(); event.stopPropagation(); void focus(`${uid}-body`) }
  else if (!desktop.value && mobilePane.value === 'editor') { event.preventDefault(); event.stopPropagation(); void returnToTree() }
}
watch(() => project.value.changed, (value, previous) => { if (value !== previous) emit('changed') })
watch(() => [props.projectId, props.focusSceneId, props.focusDraftId] as const, async ([projectId, sceneId, draftId], previous) => {
  const ticket = ++navigation, p = projectFor(projectId)
  if (previous?.[0] !== projectId) {
    immersive.value = false
    const previousProject = previous?.[0] ? storyProjects[previous[0]] : undefined
    if (previousProject) for (const s of Object.values(previousProject.scenes)) void flushScene(s)
    activeSceneId.value = ''; mobilePane.value = 'tree'; drawerOpen.value = false; compare.value = false
    chapterForm.value = false; actionError.value = ''; notice.value = ''; confirmOpen.value = false
  }
  if (sceneId) { void loadStoryTree(p); await selectScene(sceneId, true, draftId); return }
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
onBeforeUnmount(() => {
  disposed = true; navigation++
  for (const s of Object.values(project.value.scenes)) void flushScene(s)
})
</script>

<template>
  <div class="min-w-0 space-y-4 text-ink" data-workbench-step="story" :data-immersive="immersive" @keydown="handleKey">
    <div v-if="actionError" role="alert" class="rounded-lg border border-line bg-paper p-4 text-ui text-brand">{{ actionError }}</div>
    <p v-if="notice" role="status" class="text-ui text-ink-2">{{ notice }}</p>
    <div class="grid min-w-0 grid-cols-1 items-start gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
      <nav class="min-w-0 py-4 md:pr-4" :class="{ hidden: !showingTree }" :inert="!showingTree" aria-label="章节目录">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="text-head font-semibold">章节目录</h2>
          <Button variant="outline" size="sm" :disabled="!!project.creating || locked" @click="showChapterForm"><Plus aria-hidden="true" />新建章节</Button>
        </div>
        <form v-if="chapterForm" class="mt-4 space-y-3" @submit.prevent="createChapterHere" @keydown.enter="($event.isComposing && $event.preventDefault())">
          <label :for="`${uid}-chapter-title`" class="text-ui text-ink-2">章节标题</label>
          <Input :id="`${uid}-chapter-title`" v-model="chapterTitle" required :maxlength="300" :disabled="!!project.creating" class="bg-paper text-body sm:text-ui" placeholder="例如：第一章 · 抵达" />
          <div class="flex flex-wrap gap-2">
            <Button type="submit" variant="default" :disabled="!!project.creating || !chapterTitle.trim()">{{ project.creating === 'chapter' ? '正在创建…' : '创建章节' }}</Button>
            <Button type="button" variant="ghost" :disabled="!!project.creating" @click="chapterForm = false">取消</Button>
          </div>
        </form>
        <p v-if="project.creationError" role="alert" class="mt-3 text-ui text-brand">{{ project.creationError }}</p>
        <p v-if="project.loading && !project.loaded" role="status" class="mt-6 text-ui text-ink-2">正在读取章节目录…</p>
        <div v-if="project.error" class="mt-4 space-y-2">
          <p role="alert" class="text-ui text-brand">{{ project.error }}</p>
          <Button variant="outline" :disabled="project.loading" @click="loadStoryTree(project)">重新读取目录</Button>
        </div>
        <div v-if="project.loaded && !project.chapters.length" class="space-y-4 py-8">
          <p class="text-ui text-ink-2">从第一章开始，把故事写成一幕一幕。</p>
          <Button variant="default" :disabled="!!project.creating" @click="showChapterForm">新建第一章</Button>
        </div>
        <ol v-else class="mt-5 space-y-6">
          <li v-for="chapter in project.chapters" :key="chapter.chapterId" class="min-w-0">
            <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 class="min-w-0 break-words text-row font-semibold">{{ chapter.title }}</h3>
              <Button :id="`${uid}-add-${chapter.chapterId}`" variant="outline" size="sm" :disabled="!!project.creating || locked" :aria-label="`在${chapter.title}加一幕`" @click="addScene(chapter)"><Plus aria-hidden="true" />{{ project.creating === chapter.chapterId ? '创建中…' : '加一幕' }}</Button>
            </div>
            <p v-if="!chapter.scenes.length" class="py-2 text-meta text-ink-2">还没有幕，添加后就能开始写。</p>
            <ol class="space-y-1">
              <li v-for="row in chapter.scenes" :key="row.sceneId">
                <Button :id="`${uid}-scene-${row.sceneId}`" variant="ghost" class="h-auto min-h-11 w-full justify-start gap-2 whitespace-normal px-2 py-3 text-left" :class="{ 'bg-sel-side-strong': activeSceneId === row.sceneId }" :aria-current="activeSceneId === row.sceneId ? 'true' : undefined" :disabled="locked" @click="selectScene(row.sceneId)">
                  <span class="min-w-0 flex-1 break-words text-row">{{ row.title }}</span>
                  <span class="shrink-0 rounded bg-chip px-1.5 py-0.5 text-meta text-ink-2">{{ sceneStatus(row) }}</span>
                </Button>
              </li>
            </ol>
          </li>
        </ol>
        <Button v-if="project.loaded" variant="ghost" size="sm" class="mt-4" :disabled="project.loading || locked" @click="loadStoryTree(project)">{{ project.loading ? '刷新中…' : '刷新目录' }}</Button>
      </nav>

      <div class="grid min-w-0 grid-cols-1 items-start gap-4" :class="[{ hidden: !showingWorkspace }, drawerOpen ? 'xl:grid-cols-[minmax(0,1fr)_320px]' : '']" :inert="!showingWorkspace">
        <section data-scene-paper class="min-w-0 rounded-xl border border-line bg-paper p-4 shadow-paper sm:p-8" :class="{ hidden: !showingEditor }" :inert="!showingEditor" aria-label="章节与正文编辑器" :aria-busy="active?.loading">
          <Button variant="ghost" v-if="!immersive" class="mb-3 md:hidden" :disabled="locked" @click="returnToTree"><ArrowLeft aria-hidden="true" />返回目录</Button>
          <div v-if="!active" class="space-y-4 py-10">
            <h2 class="text-head font-semibold">选择一幕，继续故事</h2>
            <p class="text-ui text-ink-2">从章节目录打开正文，或先为章节加一幕。</p>
            <Button variant="outline" :disabled="locked" @click="advance">下一步：拍板与事实<ArrowRight aria-hidden="true" /></Button>
          </div>
          <template v-else>
            <p v-if="active.loading && !active.loaded" role="status" class="py-6 text-ui text-ink-2">正在读取本幕…</p>
            <div v-if="active.error" class="mb-4 space-y-2">
              <p role="alert" class="text-ui text-brand">{{ active.error }}</p>
              <Button variant="outline" :disabled="active.loading" @click="refreshActiveScene()">重新读取本幕</Button>
            </div>
            <template v-if="active.loaded && active.scene && buffer">
              <div v-if="immersive" class="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-paper py-2">
                <strong class="min-w-0 flex-1 truncate text-ui">{{ active.title }}</strong>
                <span :id="`${uid}-save-status`" role="status" class="text-meta text-ink-2">{{ saveStatus }}</span>
                <ReadingOptions />
                <Button variant="outline" size="sm" @click="toggleImmersive">退出专注</Button>
              </div>
              <header v-else class="space-y-4">
                <div class="space-y-1.5">
                  <label :for="`${uid}-title`" class="text-ui text-ink-2">本幕标题</label>
                  <Input :id="`${uid}-title`" :model-value="active.title" :maxlength="300" :readonly="locked || active.titleConflict" class="h-auto rounded-none border-0 border-b bg-paper px-0 py-2 text-head font-semibold shadow-none focus-visible:border-ring focus-visible:ring-0 sm:text-title" :aria-invalid="!!active.titleError" :aria-describedby="active.titleError ? `${uid}-title-error` : undefined" @update:model-value="editTitle(active, $event)" @blur="saveStoryTitle(active)" @compositionstart="active.titleComposing = true" @compositionend="active.titleComposing = false; scheduleTitle(active)" />
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <span :id="`${uid}-save-status`" role="status" class="mr-auto text-meta text-ink-2">{{ saveStatus }}</span>
                  <Button variant="outline" size="sm" :disabled="locked || active.titleSaving || buffer.saving || active.titleConflict || buffer.conflict" @click="saveActive">保存</Button>
                  <Button variant="ghost" size="sm" :disabled="locked || compare || drawerOpen" @click="toggleImmersive">专注写作</Button>
                  <Button :id="`${uid}-settings`" variant="outline" size="sm" :disabled="locked" :aria-expanded="drawerOpen" :aria-controls="`${uid}-drawer`" @click="toggleDrawer">本幕设定</Button>
                  <span v-if="adopted" class="inline-flex items-center gap-1 rounded bg-chip px-2 py-1 text-ui text-ink-2"><Check class="size-4" aria-hidden="true" />已定稿</span>
                  <Button v-else variant="default" :disabled="!clean || locked" @click="openAdoption()">{{ preparing ? '正在核对…' : '定稿采用' }}</Button>
                </div>
              </header>

              <div v-if="active.titleError || active.titleConflict" class="mt-4 space-y-3 rounded-lg border border-line p-4">
                <p :id="`${uid}-title-error`" role="alert" class="text-ui text-brand">{{ active.titleError || '标题有冲突，你的改动已保留。' }}</p>
                <template v-if="active.titleConflict">
                  <p v-if="active.titleLatest" class="break-words text-ui text-ink-2">最新标题：{{ active.titleLatest.title }}（场景修订 {{ active.titleLatest.revision }}）</p>
                  <div class="flex flex-wrap gap-2">
                    <Button variant="outline" :disabled="!active.titleLatest || active.titleReading" @click="resolveTitle(active, true)">保留我的标题</Button>
                    <Button variant="outline" :disabled="!active.titleLatest || active.titleReading" @click="resolveTitle(active, false)">改用最新标题</Button>
                    <Button v-if="!active.titleLatest" variant="ghost" :disabled="active.titleReading" @click="readLatestTitle(active)">{{ active.titleReading ? '读取中…' : '重新读取最新标题' }}</Button>
                  </div>
                </template>
              </div>

              <div v-if="!immersive && buffer.server" class="mt-4 space-y-1" data-story-revision>
                <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span class="text-ui font-semibold">{{ adopted ? '采用稿' : '候选稿' }} · 修订 {{ buffer.server.revision }}</span>
                  <ActivityDialog :key="buffer.key" :project-id="projectId" :draft="buffer.server" :can-review="clean && !adopted && !buffer.historical" />
                  <LastEditor compact kind="draft" :id="buffer.server.draftId" :revision="buffer.server.revision" />
                </div>
                <p v-if="active.scene?.adopted" class="text-meta text-ink-2">{{ adopted
                  ? (buffer.historical ? '已有更新的候选稿，修改此稿将另存为新版本。' : '修改会自动保存为新修订，确认采用后才会更换定稿。')
                  : `当前定稿：${adoptedLabel(active, active.scene)}。确认采用后才会更换定稿。` }}</p>
              </div>
              <div v-if="!immersive && active.buffers.length >= 2" class="my-4 flex flex-wrap items-center gap-2 border-y border-line py-2">
                <div v-if="active.buffers.length >= 2" class="flex max-w-full flex-wrap gap-1 rounded-md bg-side p-1" role="group" aria-label="正文版本">
                  <Button v-for="entry in active.buffers" :key="entry.key" variant="ghost" size="sm" :class="{ 'bg-sel-paper-strong': entry.key === active.selected }" :aria-pressed="entry.key === active.selected" :disabled="locked" @click="switchVersion(entry.key)"><Check v-if="isAdopted(active, entry) && !bodyDirty(entry)" aria-hidden="true" class="size-4" />{{ versionLabel(active, entry) }}<span v-if="bodyDirty(entry)" class="sr-only">，有未保存改动</span></Button>
                </div>
                <Button v-if="active.buffers.length >= 2" variant="outline" size="sm" :aria-pressed="compare" :disabled="locked" @click="toggleCompare"><Columns2 aria-hidden="true" />{{ compare ? '结束对比' : '并排对比' }}</Button>
              </div>

              <div v-if="buffer.conflict" class="mb-4 space-y-3 rounded-lg border border-line bg-paper p-4">
                <p :id="`${uid}-body-conflict`" role="alert" class="text-ui text-brand">{{ buffer.error || '正文有冲突，你的改动仍保留在编辑区。' }}</p>
                <template v-if="buffer.latest">
                  <p class="text-meta text-ink-2">最新版本 · 修订 {{ buffer.latest.revision }}</p>
                  <div tabindex="0" aria-label="最新正文，只读" class="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded border border-line p-3 text-body focus-visible:outline-2 focus-visible:outline-ring">{{ buffer.latest.body }}</div>
                </template>
                <div class="flex flex-wrap gap-2">
                  <Button variant="outline" :disabled="!buffer.latest || buffer.readingLatest" @click="resolveBody(active, buffer, true)">保留我的改动</Button>
                  <Button variant="outline" :disabled="!buffer.latest || buffer.readingLatest" @click="resolveBody(active, buffer, false)">改用最新版本</Button>
                  <Button v-if="!buffer.latest" variant="ghost" :disabled="buffer.readingLatest" @click="readLatestBody(active, buffer)">{{ buffer.readingLatest ? '读取中…' : '重新读取最新版本' }}</Button>
                </div>
              </div>
              <div v-else-if="buffer.error" class="mb-4 space-y-2 rounded-lg border border-line p-4">
                <p :id="`${uid}-body-error`" role="alert" class="text-ui text-brand">{{ buffer.error }}</p>
                <Button variant="outline" :disabled="buffer.saving" @click="saveStoryBody(active, buffer)">{{ buffer.uncertain ? '核对保存结果' : '重试保存' }}</Button>
              </div>

              <div v-if="compare && comparison" class="space-y-4">
                <div class="flex flex-wrap items-center gap-2" role="group" aria-label="选择对照版本">
                  <span class="text-ui text-ink-2">对照</span>
                  <Button v-for="entry in active.buffers.filter(b => b.key !== active?.selected)" :key="entry.key" variant="outline" size="sm" :aria-pressed="comparisonKey === entry.key" @click="comparisonKey = entry.key">{{ versionLabel(active, entry) }}</Button>
                </div>
                <div class="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-2">
                  <article v-for="entry in [buffer, comparison]" :key="entry.key" class="min-w-0 space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <h3 class="text-row font-semibold">{{ versionLabel(active, entry) }}</h3>
                      <Button variant="outline" size="sm" :disabled="!entry.server || bodyDirty(entry) || entry.saving || entry.conflict || entry.uncertain || locked || isAdopted(active, entry)" @click="openAdoption(entry)">{{ isAdopted(active, entry) && !bodyDirty(entry) ? '已采用此版' : '采用此版' }}</Button>
                    </div>
                    <p class="text-meta text-ink-2">{{ bodyDirty(entry) ? '含未保存改动 · 只读对比' : `修订 ${entry.server?.revision ?? '尚未保存'} · 只读对比` }}</p>
                    <div tabindex="0" :aria-label="`${versionLabel(active, entry)}正文，只读`" class="min-h-64 whitespace-pre-wrap break-words rounded-md border border-line p-4 text-body focus-visible:outline-2 focus-visible:outline-ring">{{ entry.body || '尚未填写正文' }}</div>
                  </article>
                </div>
              </div>
              <div v-else class="mt-4 space-y-2">
                <label :for="`${uid}-body`" class="text-ui text-ink-2" :class="{ 'sr-only': immersive }">本幕正文</label>
                <StoryProse :id="`${uid}-body`" :key="buffer.key" :model-value="buffer.body" :readonly="locked || buffer.conflict" :aria-invalid="!!buffer.error" :aria-describedby="buffer.conflict ? `${uid}-body-conflict` : buffer.error ? `${uid}-body-error` : `${uid}-save-status`" @update:model-value="editBody(active, buffer, $event)" @blur="saveStoryBody(active, buffer)" @compositionstart="buffer.composing = true" @compositionend="buffer.composing = false; scheduleBody(active, buffer)" />
                <p v-if="!buffer.body" class="text-meta text-ink-2">直接在上方写下本幕正文，输入后自动保存。</p>
              </div>
              <div v-if="!immersive" class="mt-4 flex flex-wrap items-center gap-2">
                <Button v-if="buffer.server" variant="outline" size="sm" :disabled="locked || !clean" @click="alternateVersion"><Plus aria-hidden="true" />新建对照版本</Button>
                <DocumentExport v-if="buffer.server" :target="{ target: 'document', kind: 'draft', id: buffer.server.draftId, revision: buffer.server.revision }" :dirty="bodyDirty(buffer) || buffer.saving" />
                <Button variant="ghost" size="sm" class="ml-auto" :disabled="active.loading || locked" @click="refreshActiveScene()">{{ active.loading ? '读取中…' : '刷新版本' }}</Button>
                <Button variant="outline" class="h-auto min-h-11 whitespace-normal py-2 sm:min-h-9" :disabled="locked" @click="advance">下一步：拍板与事实<ArrowRight aria-hidden="true" /></Button>
              </div>
            </template>
          </template>
        </section>

        <aside v-if="drawerOpen && active?.scene" :id="`${uid}-drawer`" class="min-w-0 rounded-lg border border-line bg-paper p-5" aria-label="本幕设定">
          <header class="mb-4 flex items-center justify-between gap-2">
            <h2 class="text-head font-semibold">本幕设定</h2>
            <Button variant="ghost" size="sm" @click="toggleDrawer">返回正文</Button>
          </header>
          <Tabs v-model="drawerTab" class="min-w-0" orientation="horizontal">
            <TabsList class="grid h-auto w-full grid-cols-3 gap-1 bg-side" aria-label="本幕设定分类">
              <TabsTrigger :id="`${uid}-context-tab`" value="context" class="min-h-11 whitespace-normal px-1 text-ui">人物与地点</TabsTrigger>
              <TabsTrigger value="ai" class="min-h-11 whitespace-normal px-1 text-ui">AI 与依据</TabsTrigger>
              <TabsTrigger value="stats" class="min-h-11 whitespace-normal px-1 text-ui">字数与修订</TabsTrigger>
            </TabsList>
            <TabsContent value="context" class="min-w-0 space-y-4">
              <SceneContextEditor :scene-id="activeSceneId" :project-id="projectId" @updated="refreshActiveScene" />
              <section class="space-y-3 border-t border-line pt-4">
                <h3 class="text-row font-semibold">当前固定的设定</h3>
                <ul class="space-y-2 text-ui">
                  <li v-for="character in active.scene.characters" :key="character.characterId" class="break-words">{{ character.name }}<span class="ml-2 text-meta text-ink-2">角色 · 修订 {{ character.revision }}</span></li>
                  <li v-for="entity in active.scene.entities ?? []" :key="entity.entityId" class="break-words">{{ entity.name }}<span class="ml-2 text-meta text-ink-2">{{ entity.kind === 'location' ? '地点' : '实体' }} · 修订 {{ entity.revision }}</span></li>
                </ul>
                <p v-if="!active.scene.characters.length && !active.scene.entities?.length" class="text-ui text-ink-2">还没有固定人物或地点。</p>
              </section>
            </TabsContent>
            <TabsContent value="ai" class="min-w-0 space-y-6 pt-3">
              <section class="space-y-3">
                <h3 class="text-row font-semibold">当前本幕引用</h3>
                <p v-if="!active.scene.sources.length" class="text-ui text-ink-2">本幕尚未固定资料摘录。</p>
                <blockquote v-for="(source, index) in active.scene.sources" :key="`${source.sourceId}-${source.revision}-${index}`" class="space-y-2 border-b border-line pb-3">
                  <p class="whitespace-pre-wrap break-words text-ui">{{ source.excerpt }}</p>
                  <a :href="source.href" target="_blank" rel="noopener noreferrer" class="text-meta text-ink-2 underline underline-offset-4">资料 {{ index + 1 }} · 修订 {{ source.revision }}（新标签页）</a>
                </blockquote>
              </section>
              <section class="space-y-3">
                <h3 class="text-row font-semibold">本版的 AI 记录</h3>
                <p class="text-meta text-ink-2">依据场景修订 {{ evidenceRevision }}。当前设定的后续修改不会改写这份记录。</p>
                <p v-if="evidence?.state === 'loading'" role="status" class="text-ui text-ink-2">正在读取生成依据…</p>
                <div v-else-if="evidence?.state === 'error'" class="space-y-2">
                  <p role="alert" class="text-ui text-brand">生成依据未能读取。</p>
                  <Button variant="outline" size="sm" @click="loadEvidence(active.sceneId, evidenceRevision!, true)">重新读取依据</Button>
                </div>
                <p v-else-if="!evidence?.value?.length" class="text-ui text-ink-2">这份正文还没有关联的生成记录。</p>
                <div v-for="record in evidence?.value ?? []" :key="record.generation.generationId" class="min-w-0 space-y-2 border-b border-line pb-4">
                  <a :href="record.generation.href" target="_blank" rel="noopener noreferrer" class="break-words text-ui underline underline-offset-4">{{ record.generation.title }}</a>
                  <p class="text-meta text-ink-2">{{ STATUS[record.generation.status] ?? record.generation.status }}</p>
                  <Button variant="outline" size="sm" @click="loadPrompt(record.generation.generationId)">查看保存的提示词</Button>
                  <p v-if="P.prompt[record.generation.generationId]?.state === 'loading'" role="status" class="text-meta text-ink-2">读取中…</p>
                  <p v-if="P.prompt[record.generation.generationId]?.state === 'error'" role="alert" class="text-meta text-brand">提示词未能读取，请重试。</p>
                  <div v-if="P.prompt[record.generation.generationId]?.value" class="space-y-3">
                    <p class="text-meta text-ink-2">{{ P.prompt[record.generation.generationId]?.value?.parameters.plan?.title || '保存的生成提示词' }}</p>
                    <div v-for="(message, index) in P.prompt[record.generation.generationId]?.value?.messages ?? []" :key="index" class="space-y-1">
                      <p class="text-meta text-ink-2">{{ message.role === 'system' ? '写作规则' : '写作要求' }}</p>
                      <template v-for="(part, partIndex) in message.parts" :key="partIndex">
                        <p v-if="part.type === 'text'" class="whitespace-pre-wrap break-words text-ui">{{ part.text }}</p>
                        <a v-else :href="part.asset.href" target="_blank" rel="noopener noreferrer" class="text-ui underline underline-offset-4">查看{{ part.type === 'image' ? '参考图' : '参考音频' }}</a>
                      </template>
                    </div>
                  </div>
                  <p v-else-if="P.prompt[record.generation.generationId]?.state === 'ready'" class="text-meta text-ink-2">这次生成没有保存可查看的提示词。</p>
                </div>
              </section>
              <section class="space-y-3">
                <h3 class="text-row font-semibold">委托 AI 写对照稿</h3>
                <p class="text-ui text-ink-2">选择已保存的生成方案，新稿完成后可刷新版本查看。</p>
                <p v-if="P.plans?.state === 'loading'" role="status" class="text-meta text-ink-2">正在读取方案…</p>
                <Button v-else-if="P.plans?.state === 'error'" variant="outline" @click="loadPlans">重新读取生成方案</Button>
                <p v-else-if="!P.plans?.value?.length" class="text-ui text-ink-2">尚无可用生成方案。</p>
                <template v-else>
                  <div class="flex flex-wrap gap-2" role="group" aria-label="生成方案">
                    <Button v-for="plan in P.plans.value" :key="plan.planId" variant="outline" class="h-auto min-h-11 max-w-full whitespace-normal py-2 text-left" :class="{ 'bg-sel-paper-strong': selectedPlan === plan.planId }" :aria-pressed="selectedPlan === plan.planId" :disabled="delegating || P.busy" @click="selectedPlan = plan.planId">{{ plan.title }}</Button>
                  </div>
                  <Button variant="outline" :disabled="!selectedPlan || P.busy || delegating || locked" @click="delegate">{{ delegating || P.busy ? '正在提交…' : '委托生成对照稿' }}</Button>
                </template>
              </section>
            </TabsContent>
            <TabsContent value="stats" class="space-y-4 pt-3">
              <h3 class="text-row font-semibold">当前正文</h3>
              <dl class="space-y-3 text-ui">
                <div class="flex justify-between gap-3"><dt class="text-ink-2">字数</dt><dd class="tabular-nums">{{ countOf(buffer?.body ?? '') }}</dd></div>
                <div class="flex justify-between gap-3"><dt class="text-ink-2">段落数</dt><dd class="tabular-nums">{{ paragraphs(buffer?.body ?? '').length }}</dd></div>
                <div class="flex justify-between gap-3"><dt class="text-ink-2">正文修订</dt><dd>{{ buffer?.server ? `修订 ${buffer.server.revision}` : '尚未保存' }}</dd></div>
                <div class="flex justify-between gap-3"><dt class="text-ink-2">场景修订</dt><dd>修订 {{ active.scene.revision }}</dd></div>
                <div class="space-y-1"><dt class="text-ink-2">当前定稿</dt><dd class="break-words">{{ adoptedLabel(active, active.scene) }}</dd></div>
                <div class="space-y-1"><dt class="text-ink-2">本版状态</dt><dd>{{ adopted ? '当前修订已定稿' : '当前修订尚未采用' }}</dd></div>
              </dl>
            </TabsContent>
          </Tabs>
        </aside>
      </div>
    </div>

    <AlertDialog :open="confirmOpen" @update:open="setConfirmOpen">
      <AlertDialogContent class="max-h-[85dvh] overflow-y-auto bg-paper" @open-auto-focus.prevent="focus(`${uid}-confirm-adopt`)" @close-auto-focus.prevent="restoreEditorFocus">
        <AlertDialogHeader>
          <AlertDialogTitle class="text-head">确认定稿采用</AlertDialogTitle>
          <AlertDialogDescription class="text-ui text-ink-2">采用后，本幕的定稿会指向下方目标修订，其他版本和历史修订仍会保留。</AlertDialogDescription>
        </AlertDialogHeader>
        <dl v-if="adoption" class="space-y-4 rounded-lg border border-line bg-paper p-5 text-ui">
          <div class="space-y-1"><dt class="text-ink-2">当前采用</dt><dd class="break-words">{{ adoptedLabel(adoption.owner, adoption.scene) }}</dd></div>
          <div class="space-y-1"><dt class="text-ink-2">将采用</dt><dd class="break-words font-semibold">{{ adoption.label }} · 修订 {{ adoption.draft.revision }}</dd></div>
        </dl>
        <p v-if="confirmError" role="alert" class="text-ui text-brand">{{ confirmError }}</p>
        <Button v-if="!confirmReady" variant="outline" :disabled="confirming" @click="refreshAdoption">重新读取当前采用</Button>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="confirming">取消</AlertDialogCancel>
          <Button :id="`${uid}-confirm-adopt`" variant="default" :disabled="confirming || !confirmReady" @click="confirmAdoption">{{ confirming ? '正在采用…' : '确认采用' }}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
