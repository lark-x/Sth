import { markRaw, reactive, watch } from 'vue'
import { listAssets, uploadAssetFile } from '../api/assets'
import { ApiError, describe, invoke, REQUEST_TIMEOUT_MS } from '../api/invoke'
import type { ChapterSummary, Draft, DraftSummary, ProjectSummary, Scene } from '../api/types'
import type { Character } from '../characters/types'
import type { Entity, Relation } from '../entities/types'
import { createProject, LIBRARY, loadLibrary } from '../library/library'
import type { OpenQuestion, ProposedDecision } from '../projects/decisions'
import type { StoryFact } from '../projects/facts'
import type { ProjectProfile } from '../settings/project-types'
import { all, readChapterAll } from '../writing/docs'
import { isStudioAbort, streamStudioChat, studioResponseError } from './sse'
import type {
  StudioAttachment, StudioCanvasChapter, StudioCanvasScene, StudioCanvasSection, StudioCanvasSnapshot,
  StudioCanvasUpdate, StudioFocus, StudioMessage, StudioModelsState, StudioThread, StudioThreadsResponse, StudioThreadSummary, StudioToolEvent,
} from './types'

const modelKey = 'sth.studio.model'
const SECTIONS: StudioCanvasSection[] = ['world', 'cast', 'story', 'canon', 'assets']
const HIGHLIGHT_MS = 6000
function rememberedModel(): string { try { return localStorage.getItem(modelKey) ?? '' } catch { return '' } }
function emptyCanvas(projectId: string): StudioCanvasSnapshot {
  return { projectId, profile: null, characters: [], entities: [], relations: [], chapters: [], scenes: [], drafts: [], pendingDecisions: [], openQuestions: [], facts: [], assets: [] }
}

export const STUDIO = reactive({
  modelsState: { configured: false, defaultModel: '', imageModel: '', models: [], error: null } as StudioModelsState,
  selectedModel: rememberedModel(), loadingModels: false,
  activeProjectId: '', threads: [] as StudioThreadSummary[], activeThread: null as StudioThread | null,
  loadingThread: false, threadError: '',
  streaming: false, streamingText: '', streamingTools: [] as StudioToolEvent[], chatError: '',
  abortController: null as AbortController | null,
  focus: null as StudioFocus | null,
  /** Update timestamps; keys are section, resourceKind:resourceId and section:resourceId. */
  recentHighlights: Object.create(null) as Record<string, number>,
  canvas: emptyCanvas(''), canvasLoading: false, canvasError: '',
  canvasSectionLoading: {} as Partial<Record<StudioCanvasSection, boolean>>,
  canvasSectionErrors: {} as Partial<Record<StudioCanvasSection, string>>,
})

watch(() => STUDIO.selectedModel, model => {
  try { if (model) localStorage.setItem(modelKey, model); else localStorage.removeItem(modelKey) } catch { /* Memory still works in private mode. */ }
}, { flush: 'sync' })
export function setStudioModel(model: string) { STUDIO.selectedModel = model }
export function setStudioFocus(focus: StudioFocus | null) { STUDIO.focus = focus ? { ...focus } : null }
export function clearStudioFocus() { STUDIO.focus = null }
export async function uploadStudioAttachment(file: File): Promise<StudioAttachment> { return uploadAssetFile(file, 'image') }

function errorText(error: unknown): string {
  return error instanceof ApiError ? describe(error) : error instanceof Error ? error.message : '出了点问题，请重试。'
}
async function studioJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/web/studio/${path}`, {
    ...init, headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) : AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) throw await studioResponseError(response)
  return response.json() as Promise<T>
}

let modelSeq = 0
export async function loadStudioModels(): Promise<void> {
  const ticket = ++modelSeq
  STUDIO.loadingModels = true
  try {
    const state = await studioJson<StudioModelsState>('models')
    if (ticket !== modelSeq) return
    STUDIO.modelsState = state
    if (!STUDIO.selectedModel) STUDIO.selectedModel = state.defaultModel
  } catch (error) {
    if (ticket === modelSeq) STUDIO.modelsState = { ...STUDIO.modelsState, error: errorText(error) }
  } finally { if (ticket === modelSeq) STUDIO.loadingModels = false }
}

let threadSeq = 0, canvasEpoch = 0
let threadController: AbortController | undefined
const sectionSeq = new Map<StudioCanvasSection, number>()
let highlightTimer: ReturnType<typeof setTimeout> | undefined
let refreshTimer: ReturnType<typeof setTimeout> | undefined
const refreshSections = new Set<StudioCanvasSection>()

export function stopStreaming() {
  if (STUDIO.abortController) {
    STUDIO.loadingThread = false
    STUDIO.streamingTools = STUDIO.streamingTools.map(tool => tool.status === 'running'
      ? { ...tool, status: 'error', summary: tool.summary ?? '执行结果尚未确认' } : tool)
  }
  STUDIO.abortController?.abort()
  STUDIO.abortController = null
  STUDIO.streaming = false
  // Keep partial text and tool results visible; only done adds a persisted assistant message.
}
function cancelThreadLoad() {
  threadSeq++
  threadController?.abort(); threadController = undefined
  STUDIO.loadingThread = false
}
function resetProject(projectId: string) {
  if (STUDIO.activeProjectId === projectId && STUDIO.canvas.projectId === projectId) return
  canvasEpoch++
  sectionSeq.clear()
  clearTimeout(highlightTimer); clearTimeout(refreshTimer)
  highlightTimer = undefined; refreshTimer = undefined; refreshSections.clear()
  STUDIO.activeProjectId = projectId
  STUDIO.threads = []; STUDIO.activeThread = null; STUDIO.threadError = ''
  STUDIO.streamingText = ''; STUDIO.streamingTools = []; STUDIO.chatError = ''
  STUDIO.focus = null; STUDIO.recentHighlights = Object.create(null)
  STUDIO.canvas = emptyCanvas(projectId)
  STUDIO.canvasLoading = false; STUDIO.canvasError = ''; STUDIO.canvasSectionLoading = {}; STUDIO.canvasSectionErrors = {}
}
function activateProject(projectId: string) {
  if (STUDIO.activeProjectId !== projectId || STUDIO.canvas.projectId !== projectId) {
    stopStreaming(); cancelThreadLoad(); resetProject(projectId)
  }
}
function rememberThread(thread: StudioThreadSummary) {
  const { threadId, projectId, title, model, createdAt, updatedAt } = thread
  const summary = { threadId, projectId, title, model, createdAt, updatedAt }
  STUDIO.threads = [summary, ...STUDIO.threads.filter(item => item.threadId !== threadId)]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.threadId.localeCompare(b.threadId))
}
function acceptThreads(result: StudioThreadsResponse) {
  STUDIO.threads = result.threads
  STUDIO.activeThread = result.activeThread
  rememberThread(result.activeThread)
}

/** Opening a project loads its default thread; ?threadId= is reserved for explicit selection. */
export async function loadStudioThreads(projectId: string): Promise<void> {
  activateProject(projectId)
  stopStreaming(); cancelThreadLoad()
  if (!projectId) { STUDIO.threads = []; STUDIO.activeThread = null; return }
  const ticket = threadSeq, controller = new AbortController()
  threadController = controller
  STUDIO.loadingThread = true; STUDIO.threadError = ''; STUDIO.activeThread = null
  STUDIO.streamingText = ''; STUDIO.streamingTools = []; STUDIO.chatError = ''; clearStudioFocus()
  try {
    const result = await studioJson<StudioThreadsResponse>(`threads?${new URLSearchParams({ projectId })}`, { signal: controller.signal })
    if (ticket === threadSeq && STUDIO.activeProjectId === projectId) acceptThreads(result)
  } catch (error) {
    if (ticket === threadSeq && !isStudioAbort(error, controller.signal)) STUDIO.threadError = errorText(error)
  } finally { if (ticket === threadSeq) { STUDIO.loadingThread = false; threadController = undefined } }
}

export async function selectStudioProject(projectId: string): Promise<void> {
  activateProject(projectId)
  await Promise.all([loadStudioThreads(projectId), loadCanvas(projectId)])
}

export async function startNewThread(projectId: string): Promise<void> {
  activateProject(projectId)
  stopStreaming(); cancelThreadLoad()
  if (!projectId) return
  const ticket = threadSeq, controller = new AbortController()
  threadController = controller
  STUDIO.loadingThread = true; STUDIO.threadError = ''
  STUDIO.activeThread = null; STUDIO.streamingText = ''; STUDIO.streamingTools = []; STUDIO.chatError = ''
  try {
    const result = await studioJson<{ thread: StudioThread }>('threads', {
      method: 'POST', body: JSON.stringify({ projectId, model: STUDIO.selectedModel || undefined }), signal: controller.signal,
    })
    if (ticket !== threadSeq || STUDIO.activeProjectId !== projectId) return
    STUDIO.activeThread = result.thread; rememberThread(result.thread)
    void loadCanvas(projectId)
  } catch (error) {
    if (ticket === threadSeq && !isStudioAbort(error, controller.signal)) STUDIO.threadError = errorText(error)
  } finally { if (ticket === threadSeq) { STUDIO.loadingThread = false; threadController = undefined } }
}

export async function selectThread(threadId: string): Promise<void> {
  if (!threadId) return
  stopStreaming(); cancelThreadLoad()
  const ticket = threadSeq, controller = new AbortController()
  threadController = controller
  STUDIO.loadingThread = true; STUDIO.threadError = ''; STUDIO.activeThread = null
  STUDIO.streamingText = ''; STUDIO.streamingTools = []; STUDIO.chatError = ''; clearStudioFocus()
  try {
    const result = await studioJson<StudioThreadsResponse>(`threads?${new URLSearchParams({ threadId })}`, { signal: controller.signal })
    if (ticket !== threadSeq) return
    resetProject(result.activeThread.projectId)
    acceptThreads(result)
    void loadCanvas(result.activeThread.projectId)
  } catch (error) {
    if (ticket === threadSeq && !isStudioAbort(error, controller.signal)) STUDIO.threadError = errorText(error)
  } finally { if (ticket === threadSeq) { STUDIO.loadingThread = false; threadController = undefined } }
}

/** Bound fan-out when a project contains many chapters, scenes or entity relations. */
async function mapLimited<T, R>(items: T[], read: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
    for (;;) {
      const index = next++
      if (index >= items.length) return
      results[index] = await read(items[index])
    }
  }))
  return results
}
async function readCanvasScene(sceneId: string): Promise<StudioCanvasScene> {
  const [scene, candidates] = await Promise.all([
    invoke<Scene & { adopted?: Draft; time?: string; place?: string }>('scene.read', { sceneId }),
    all<DraftSummary>('draft.list', { sceneId }),
  ])
  const drafts = await mapLimited(candidates, draft => scene.adopted?.draftId === draft.draftId && scene.adopted.revision === draft.revision
    ? Promise.resolve(scene.adopted) : invoke<Draft>('draft.read', { draftId: draft.draftId, revision: draft.revision }))
  return { ...scene, drafts, latestDraft: drafts.at(-1) ?? null }
}
async function readSection(projectId: string, section: StudioCanvasSection): Promise<Partial<StudioCanvasSnapshot>> {
  switch (section) {
    case 'world': return { profile: await invoke<ProjectProfile>('project.profile.read', { projectId, resolveInheritance: true }) }
    case 'cast': {
      const [characters, entities] = await Promise.all([
        all<Character>('character.list', { projectId }), all<Entity>('entity.list', { projectId }),
      ])
      const edges = await mapLimited(entities, entity => all<Relation>('entity.relation.list', { entityId: entity.entityId, direction: 'both' }))
      const relations = [...new Map(edges.flat().map(edge => [edge.relationId, edge])).values()]
      return { characters, entities, relations }
    }
    case 'story': {
      const summaries = await all<ChapterSummary>('chapter.list', { projectId })
      const details = await mapLimited(summaries, chapter => readChapterAll(chapter.chapterId))
      const ids = [...new Set(details.flatMap(chapter => chapter.scenes.map(scene => scene.sceneId)))]
      const scenes = await mapLimited(ids, readCanvasScene)
      const byId = new Map(scenes.map(scene => [scene.sceneId, scene]))
      const chapters: StudioCanvasChapter[] = details.map(chapter => ({ ...chapter, scenes: chapter.scenes.map(scene => byId.get(scene.sceneId)!) }))
      return { chapters, scenes, drafts: scenes.flatMap(scene => scene.drafts) }
    }
    case 'canon': {
      const [pendingDecisions, openQuestions, facts] = await Promise.all([
        all<ProposedDecision>('decision.list', { projectId, status: 'proposed' }),
        all<OpenQuestion>('question.list', { projectId, status: 'open' }),
        all<StoryFact>('story.fact.list', { projectId }),
      ])
      return { pendingDecisions, openQuestions, facts }
    }
    case 'assets': return { assets: await listAssets('image') }
  }
}

/** All operation reads (including helper pagination) use invoke's transient:true default. */
export async function loadCanvas(projectId: string, sections: StudioCanvasSection[] = SECTIONS): Promise<void> {
  activateProject(projectId)
  if (!projectId) return
  const epoch = canvasEpoch
  await Promise.all([...new Set(sections)].map(async section => {
    const ticket = (sectionSeq.get(section) ?? 0) + 1
    sectionSeq.set(section, ticket)
    const current = () => canvasEpoch === epoch && STUDIO.activeProjectId === projectId && sectionSeq.get(section) === ticket
    STUDIO.canvasSectionLoading[section] = true
    delete STUDIO.canvasSectionErrors[section]
    STUDIO.canvasLoading = true
    try {
      const patch = await readSection(projectId, section)
      if (current()) Object.assign(STUDIO.canvas, patch)
    } catch (error) {
      if (current()) STUDIO.canvasSectionErrors[section] = errorText(error)
    } finally {
      if (current()) {
        STUDIO.canvasSectionLoading[section] = false
        STUDIO.canvasLoading = Object.values(STUDIO.canvasSectionLoading).some(Boolean)
        STUDIO.canvasError = Object.values(STUDIO.canvasSectionErrors).join('；')
      }
    }
  }))
}

function expireHighlights() {
  clearTimeout(highlightTimer)
  const now = Date.now()
  let next = Infinity
  for (const [key, time] of Object.entries(STUDIO.recentHighlights)) {
    const remaining = time + HIGHLIGHT_MS - now
    if (remaining <= 0) delete STUDIO.recentHighlights[key]
    else next = Math.min(next, remaining)
  }
  highlightTimer = Number.isFinite(next) ? setTimeout(expireHighlights, next) : undefined
}
function highlight(updates: StudioCanvasUpdate[]) {
  const now = Date.now()
  for (const update of updates) {
    STUDIO.recentHighlights[update.section] = now
    if (update.resourceId) {
      STUDIO.recentHighlights[`${update.section}:${update.resourceId}`] = now
      if (update.resourceKind) STUDIO.recentHighlights[`${update.resourceKind}:${update.resourceId}`] = now
    }
  }
  expireHighlights()
}
function refreshCanvasUpdates(projectId: string, updates: StudioCanvasUpdate[]) {
  highlight(updates)
  for (const update of updates) refreshSections.add(update.section)
  if (refreshTimer !== undefined) return
  const epoch = canvasEpoch
  refreshTimer = setTimeout(() => {
    refreshTimer = undefined
    const sections = [...refreshSections]; refreshSections.clear()
    if (canvasEpoch !== epoch || STUDIO.activeProjectId !== projectId) return
    void loadCanvas(projectId, sections)
  }, 80)
}

function appendMessage(message: StudioMessage) {
  const thread = STUDIO.activeThread
  if (!thread || message.threadId !== thread.threadId) return
  const index = thread.messages.findIndex(item => item.messageId === message.messageId)
  if (index < 0) thread.messages.push(message)
  else thread.messages[index] = message
  thread.messages.sort((a, b) => a.position - b.position)
  if (message.createdAt > thread.updatedAt) thread.updatedAt = message.createdAt
  rememberThread(thread)
}
function updateTool(tool: StudioToolEvent) {
  const id = tool.id ?? tool.toolCallId
  const index = STUDIO.streamingTools.findIndex(item => (item.id ?? item.toolCallId) === id)
  if (index < 0) STUDIO.streamingTools.push(tool)
  else STUDIO.streamingTools[index] = { ...STUDIO.streamingTools[index], ...tool }
}

let firstProject: Promise<ProjectSummary> | undefined
function ensureFirstProject(text: string): Promise<ProjectSummary> {
  if (!firstProject) {
    const title = Array.from(text.replace(/[\p{Cc}\p{Cs}]/gu, ' ').replace(/\s+/g, ' ').trim()).slice(0, 28).join('') || '我的第一个世界'
    firstProject = (async () => {
      // A stopped first send may already have created a project; reuse its confirmed ID.
      if (LIBRARY.state !== 'ready') await loadLibrary()
      if (LIBRARY.projects.length) return LIBRARY.projects[0]
      // createProject uses a durable stepId/receipt and refreshes LIBRARY after success.
      return createProject(title)
    })().finally(() => { firstProject = undefined })
  }
  return firstProject
}

/** Returns whether message_saved confirmed receipt, including when generation was later stopped. */
export async function sendChatMessage(text: string, attachments: StudioAttachment[] = []): Promise<boolean> {
  if (STUDIO.streaming || STUDIO.loadingThread || (!text.trim() && !attachments.length)) return false
  const controller = markRaw(new AbortController())
  STUDIO.abortController = controller; STUDIO.streaming = true
  STUDIO.streamingText = ''; STUDIO.streamingTools = []; STUDIO.chatError = ''; STUDIO.threadError = ''
  let projectId = STUDIO.activeProjectId
  const current = () => STUDIO.abortController === controller && !controller.signal.aborted && STUDIO.activeProjectId === projectId
  const sentFocus = STUDIO.focus ? { ...STUDIO.focus } : null
  const sentModel = STUDIO.selectedModel || undefined
  const sentAttachments = attachments.map(({ assetId }) => ({ assetId }))
  let saved = false, finished = false
  try {
    if (!projectId) {
      const project = await ensureFirstProject(text)
      if (!current()) return false
      projectId = project.projectId
      resetProject(projectId)
      void loadCanvas(projectId)
    }
    if (STUDIO.activeThread?.projectId !== projectId) {
      STUDIO.loadingThread = true
      const result = await studioJson<StudioThreadsResponse>(`threads?${new URLSearchParams({ projectId })}`, { signal: controller.signal })
      if (!current()) return false
      acceptThreads(result)
      STUDIO.loadingThread = false
    }
    const threadId = STUDIO.activeThread!.threadId
    const ownsThread = () => current() && STUDIO.activeThread?.threadId === threadId
    await streamStudioChat({ projectId, threadId, text, model: sentModel, attachments: sentAttachments, focus: sentFocus }, {
      onMessageSaved: ({ userMessage }) => { if (ownsThread()) { saved = true; appendMessage(userMessage) } },
      onTextDelta: ({ delta }) => { if (ownsThread()) STUDIO.streamingText += delta },
      onToolStart: tool => { if (ownsThread()) updateTool({ ...tool, status: 'running' }) },
      onToolDone: tool => { if (ownsThread()) updateTool(tool) },
      onCanvasUpdated: ({ updates }) => { if (ownsThread()) refreshCanvasUpdates(projectId, updates) },
      onDone: ({ assistantMessage }) => {
        if (!ownsThread()) return
        appendMessage(assistantMessage); finished = true
        STUDIO.streamingText = ''; STUDIO.streamingTools = []
      },
      onError: ({ message }) => { if (ownsThread()) STUDIO.chatError = message },
    }, controller.signal)
  } catch (error) {
    if (current() && !isStudioAbort(error, controller.signal)) STUDIO.chatError = errorText(error)
  } finally {
    if (STUDIO.abortController === controller) {
      STUDIO.abortController = null; STUDIO.streaming = false; STUDIO.loadingThread = false
      // Interrupted output is deliberately kept separate from persisted messages.
      if (!finished) STUDIO.streamingTools = STUDIO.streamingTools.map(tool => tool.status === 'running'
        ? { ...tool, status: 'error', summary: tool.summary ?? '执行结果尚未确认' } : tool)
    }
  }
  return saved
}
