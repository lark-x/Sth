// 故事正文与章节树持久化 Store：脱离组件卸载生命周期按 project / scene / buffer 持有读写状态。
import { reactive } from 'vue'
import type { Scene } from '../../src/story/contracts.ts'
import { ApiError, UncertainError, describe, invoke, loggedPending, onceLogged, pendingWritesSet, type PendingOp } from '../api/invoke'
import { all, readChapterAll } from '../api/paginate'
import { getProjectInventory } from '../api/query-cache'
import type { Chapter, ChapterSummary, Draft, DraftSummary } from '../api/types'
import { createVersionedWriter, createWriteState, type VersionedWriter, type VersionedWriteState } from '../lib/versioned-draft'
import { newUuid } from '../lib/uuid'
import { readCheckpoint, writeCheckpoint } from '../lib/local-draft'
import { LIBRARY } from '../library/library'
import { registerLeaveGuard } from '../navigation/guards'

export interface StoryBuffer {
  historical?: boolean
  key: string
  server?: Draft
  body: string
  composing: boolean
  write: VersionedWriteState<Draft>
}

export interface StoryScene {
  projectId: string
  sceneId: string
  scene?: Scene
  title: string
  titleBaseline: string
  titleRevision: number
  titleComposing: boolean
  titleWrite: VersionedWriteState<Scene>
  buffers: StoryBuffer[]
  selected: string
  loaded: boolean
  loading: boolean
  error: string
  loadTicket: number
  versions: DraftSummary[]
  versionsLoading: boolean
  versionsError: string
}

export interface StoryProject {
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

export const storyProjects = reactive<Record<string, StoryProject>>({})

const bodyWriters = new WeakMap<StoryBuffer, VersionedWriter>()
const titleWriters = new WeakMap<StoryScene, VersionedWriter>()

export const bodyKey = (s: StoryScene, b: StoryBuffer) => `story-workbench:body:${s.projectId}:${s.sceneId}:${b.key}`
export const titleKey = (s: StoryScene) => `story-workbench:title:${s.projectId}:${s.sceneId}`
const localKey = (s: StoryScene) => `sth.story-workbench.local:${s.projectId}:${s.sceneId}`

export const bodyDirty = (b: StoryBuffer) => b.body !== (b.server?.body ?? '')
export const titleDirty = (s: StoryScene) => s.title !== s.titleBaseline
export const bufferPending = (s: StoryScene, b: StoryBuffer) => !!loggedPending(bodyKey(s, b))

export function newBuffer(body = '', server?: Draft, key: string = newUuid()): StoryBuffer {
  return reactive({
    key,
    server,
    body,
    composing: false,
    write: createWriteState<Draft>(),
  })
}

export function projectFor(projectId: string): StoryProject {
  return (storyProjects[projectId] ??= {
    projectId,
    chapters: [],
    hasDraft: {},
    scenes: {},
    loading: false,
    loaded: false,
    error: '',
    ticket: 0,
    changed: 0,
    creating: '',
    creationError: '',
  })
}

export function preserveLocal(s: StoryScene): void {
  // Keep the edit baseline, not a later background revision, so reload still detects real conflicts.
  const buffers = s.buffers.filter(
    b => bodyDirty(b) || b.write.saving || b.write.uncertain || b.write.conflict || bufferPending(s, b),
  )
  try {
    if (!buffers.length && !titleDirty(s) && !s.titleWrite.saving && !s.titleWrite.uncertain && !s.titleWrite.conflict) {
      writeCheckpoint(localKey(s), null)
      return
    }
    writeCheckpoint(
      localKey(s),
      JSON.stringify({
        title: s.title,
        titleBaseline: s.titleBaseline,
        titleRevision: s.titleRevision,
        titleConflict: s.titleWrite.conflict,
        pendingTitle: loggedPending(titleKey(s)),
        buffers: buffers.map(b => ({
          key: b.key,
          server: b.server,
          body: b.body,
          conflict: b.write.conflict,
          pending: loggedPending(bodyKey(s, b)),
          historical: b.historical,
        })),
        selected: s.selected,
      }),
    )
  } catch {
    /* In-memory store and unload guard keep edits protected. */
  }
}

// A browser restart loses the tab's write log. Restore only writes belonging
// to this scene and buffer so recovery checks the original receipt first.
function restoreWrite(s: StoryScene, pending?: PendingOp, b?: StoryBuffer) {
  if (!pending?.stepId || !pending.input) return
  const key = b ? bodyKey(s, b) : titleKey(s)
  if (loggedPending(key)) return
  const input = pending.input as { sceneId?: string; draftId?: string }
  if (!b) {
    if (pending.operationId !== 'scene.revise' || input.sceneId !== s.sceneId) return
  } else if (pending.operationId === 'draft.revise') {
    if (!b.server || b.server.draftId !== input.draftId) return
  } else if (pending.operationId !== 'draft.create' || input.sceneId !== s.sceneId) return
  pendingWritesSet(key, { ...pending, input: JSON.stringify(pending.input) })
}

export function sceneFor(p: StoryProject, sceneId: string): StoryScene {
  if (p.scenes[sceneId]) return p.scenes[sceneId]!
  const s: StoryScene = reactive({
    projectId: p.projectId,
    sceneId,
    title: '',
    titleBaseline: '',
    titleRevision: 0,
    titleComposing: false,
    titleWrite: createWriteState<Scene>(),
    buffers: [],
    selected: '',
    loaded: false,
    loading: false,
    error: '',
    loadTicket: 0,
    versions: [],
    versionsLoading: false,
    versionsError: '',
  })
  try {
    const raw = readCheckpoint(localKey(s))
    if (raw) {
      const saved = JSON.parse(raw) as Partial<{
        title: string
        titleBaseline: string
        titleRevision: number
        titleConflict: boolean
        pendingTitle?: PendingOp
        buffers: Array<{ key?: string; server?: Draft; body?: string; conflict?: boolean; historical?: boolean; pending?: PendingOp }>
        selected: string
      }>
      if (typeof saved.title === 'string' && typeof saved.titleBaseline === 'string' && typeof saved.titleRevision === 'number') {
        s.title = saved.title
        s.titleBaseline = saved.titleBaseline
        s.titleRevision = saved.titleRevision
        s.titleWrite.conflict = saved.titleConflict === true
        restoreWrite(s, saved.pendingTitle)
      }
      if (Array.isArray(saved.buffers)) {
        s.buffers = saved.buffers
          .filter((b): b is { key: string; body: string; server?: Draft; conflict?: boolean; historical?: boolean; pending?: PendingOp } =>
            typeof b.key === 'string' && typeof b.body === 'string' && (!b.server || b.server.sceneId === sceneId),
          )
          .map(b => {
            const buffer = newBuffer(b.body, b.server, b.key)
            buffer.write.conflict = b.conflict === true
            buffer.historical = b.historical === true
            restoreWrite(s, b.pending, buffer)
            return buffer
          })
      }
      s.selected = typeof saved.selected === 'string' ? saved.selected : ''
    }
  } catch {
    /* Malformed snapshot never blocks opening the scene. */
  }
  p.scenes[sceneId] = s
  return s
}

export function matchesPin(s: StoryScene, draft?: DraftSummary): boolean {
  const pin = s.scene?.adopted
  return !!pin && pin.draftId === draft?.draftId && pin.revision === draft.revision
}

export function retainAdopted(s: StoryScene, draft?: Draft): void {
  if (!draft || !matchesPin(s, draft) || s.buffers.some(b => matchesPin(s, b.server))) return
  const snapshot = newBuffer(draft.body, draft)
  snapshot.historical = true
  s.buffers.push(snapshot)
}

export function pruneSnapshots(s: StoryScene): void {
  s.buffers = s.buffers.filter(
    b =>
      !b.historical ||
      matchesPin(s, b.server) ||
      bodyDirty(b) ||
      b.write.saving ||
      b.write.conflict ||
      b.write.uncertain ||
      bufferPending(s, b),
  )
}

export function acceptScene(s: StoryScene, scene: Scene): void {
  if (scene.sceneId !== s.sceneId || scene.placement?.projectId !== s.projectId) return
  if (s.scene && s.scene.revision > scene.revision) return
  if (!titleDirty(s) && !s.titleWrite.saving && !s.titleWrite.conflict && !loggedPending(titleKey(s))) {
    s.title = scene.title
    s.titleBaseline = scene.title
    s.titleRevision = scene.revision
  }
  s.scene = scene
  const p = projectFor(s.projectId)
  for (const chapter of p.chapters) {
    const index = chapter.scenes.findIndex(row => row.sceneId === scene.sceneId)
    if (index >= 0) chapter.scenes[index] = scene
  }
}

function getBodyWriter(s: StoryScene, b: StoryBuffer): VersionedWriter {
  const existing = bodyWriters.get(b)
  if (existing) return existing
  const writer = createVersionedWriter<{ result: Draft; previous?: Draft }, Draft>({
    state: b.write,
    delayMs: 1000,
    uncertainRetryMs: 5000,
    isDirty: () => bodyDirty(b),
    hasPending: () => bufferPending(s, b),
    isComposing: () => b.composing,
    validate: () => {
      if (!b.body.trim()) return '正文不能为空。你的改动已保留，请写下内容后再保存。'
      if (b.body.length > 100_000) return '正文最多 100,000 个字符，请缩短后再保存。'
    },
    commit: async () => {
      const key = bodyKey(s, b)
      const pending = loggedPending(key)
      const previous = b.server
      const records = b.historical
        ? previous?.records?.map(({ noteId, revision, excerpt }) => ({ noteId, revision, excerpt }))
        : undefined
      const input =
        pending?.input ??
        (b.server && !b.historical
          ? { draftId: b.server.draftId, expectedRevision: b.server.revision, body: b.body }
          : {
              sceneId: s.sceneId,
              sceneRevision: s.scene!.revision,
              title: previous?.title || s.title.trim() || s.scene!.title,
              body: b.body,
              records,
            })
      const operationId = pending?.operationId ?? (b.server && !b.historical ? 'draft.revise' : 'draft.create')
      const write = onceLogged<Draft>(key, pending, operationId, input)
      preserveLocal(s)
      const { result } = await write
      return { result, previous }
    },
    onCommitted: ({ result, previous }) => {
      b.server = result
      b.historical = false
      if (s.buffers.some(other => other !== b && !other.historical && other.key === s.selected && other.server?.draftId === result.draftId)) {
        s.selected = b.key
      }
      s.buffers = s.buffers.filter(other => other === b || other.historical || other.server?.draftId !== result.draftId)
      retainAdopted(s, previous)
      const p = projectFor(s.projectId)
      p.hasDraft[s.sceneId] = true
      p.changed++
    },
    isConflict: error => error instanceof ApiError && error.code === 'draft_revision_conflict',
    conflictMessage: '正文已在别处更新。你的改动仍在下方，请对照最新版本后选择。',
    uncertainMessage: '保存结果未确认，正在保留正文；稍后会先核对回执。',
    readLatestErrorPrefix: '最新版本未能读取：',
    readLatest: () => {
      if (!b.server) throw new Error('Draft has not landed yet')
      return invoke<Draft>('draft.read', { draftId: b.server.draftId })
    },
    applyResolution: (latest, keepMine) => {
      const previous = b.server
      b.server = latest
      retainAdopted(s, previous)
      if (!keepMine) b.body = latest.body
    },
    onStateChange: () => preserveLocal(s),
  })
  bodyWriters.set(b, writer)
  return writer
}

function getTitleWriter(s: StoryScene): VersionedWriter {
  const existing = titleWriters.get(s)
  if (existing) return existing
  const writer = createVersionedWriter<{ result: Scene; sentTitle: string }, Scene>({
    state: s.titleWrite,
    delayMs: 1000,
    uncertainRetryMs: 5000,
    isDirty: () => titleDirty(s),
    hasPending: () => !!loggedPending(titleKey(s)),
    isComposing: () => s.titleComposing,
    validate: () => {
      if (!s.title.trim() || s.title.length > 300) return '请填写标题，最多 300 个字符。'
    },
    commit: async () => {
      const key = titleKey(s)
      const pending = loggedPending(key)
      const sentTitle = (pending?.input as { title?: string } | undefined)?.title ?? s.title
      const input = pending?.input ?? { sceneId: s.sceneId, expectedRevision: s.titleRevision, title: sentTitle.trim() }
      const write = onceLogged<Scene>(key, pending, 'scene.revise', input)
      preserveLocal(s)
      const { result } = await write
      return { result, sentTitle }
    },
    onCommitted: ({ result, sentTitle }) => {
      s.titleBaseline = result.title
      s.titleRevision = result.revision
      if (s.title === sentTitle && sentTitle.trim() === result.title) s.title = result.title
      acceptScene(s, result)
      projectFor(s.projectId).changed++
    },
    isConflict: error => error instanceof ApiError && error.code === 'scene_revision_conflict',
    conflictMessage: '本幕设定已在别处更新。标题改动仍保留，请核对后选择。',
    uncertainMessage: '标题保存结果未确认，稍后会先核对回执。',
    readLatestErrorPrefix: '最新标题未能读取：',
    readLatest: () => invoke<Scene>('scene.read', { sceneId: s.sceneId }),
    applyResolution: (latest, keepMine) => {
      s.titleBaseline = latest.title
      s.titleRevision = latest.revision
      if (!keepMine) s.title = latest.title
      acceptScene(s, latest)
    },
    onStateChange: () => preserveLocal(s),
  })
  titleWriters.set(s, writer)
  return writer
}

export function scheduleBody(s: StoryScene, b: StoryBuffer, delay = 1000): void {
  getBodyWriter(s, b).schedule(delay)
}

export function scheduleTitle(s: StoryScene, delay = 1000): void {
  getTitleWriter(s).schedule(delay)
}

export function saveStoryBody(s: StoryScene, b: StoryBuffer): Promise<boolean> {
  if (!s.scene) return Promise.resolve(false)
  return getBodyWriter(s, b).flush()
}

export function saveStoryTitle(s: StoryScene): Promise<boolean> {
  if (!s.scene) return Promise.resolve(false)
  return getTitleWriter(s).flush()
}

export function editBody(s: StoryScene, b: StoryBuffer, value: string | number): void {
  b.body = String(value)
  b.write.error = ''
  preserveLocal(s)
  if (!b.composing && !b.write.conflict) scheduleBody(s, b)
}

export function editTitle(s: StoryScene, value: string | number): void {
  s.title = String(value)
  s.titleWrite.error = ''
  preserveLocal(s)
  if (!s.titleComposing && !s.titleWrite.conflict) scheduleTitle(s)
}

export function readLatestBody(s: StoryScene, b: StoryBuffer): Promise<void> {
  if (!b.server) return Promise.resolve()
  return getBodyWriter(s, b).reloadLatest()
}

export function readLatestTitle(s: StoryScene): Promise<void> {
  return getTitleWriter(s).reloadLatest()
}

export function resolveBody(s: StoryScene, b: StoryBuffer, keep: boolean): void {
  void getBodyWriter(s, b).resolve(keep)
}

export function resolveTitle(s: StoryScene, keep: boolean): void {
  void getTitleWriter(s).resolve(keep)
}

export async function flushScene(s: StoryScene): Promise<boolean> {
  const results = await Promise.all([saveStoryTitle(s), ...s.buffers.map(b => saveStoryBody(s, b))])
  return results.every(Boolean)
}

export async function loadStoryTree(p: StoryProject): Promise<void> {
  const ticket = ++p.ticket
  p.loading = true
  p.error = ''
  try {
    const chapters = await all<ChapterSummary>('chapter.list', { projectId: p.projectId })
    const full = await Promise.all(chapters.map(c => readChapterAll(c.chapterId)))
    if (ticket !== p.ticket) return
    for (const chapter of full) {
      chapter.scenes = chapter.scenes.map(row => {
        const current = p.scenes[row.sceneId]?.scene
        return current && current.revision > row.revision ? current : row
      })
    }
    p.chapters = full
    LIBRARY.chapters[p.projectId] = chapters
    p.loaded = true

    try {
      const inventory = await getProjectInventory(p.projectId)
      if (ticket !== p.ticket) return
      for (const chapter of inventory.chapters) {
        for (const scene of chapter.scenes) {
          p.hasDraft[scene.sceneId] = scene.candidateCount > 0
        }
      }
    } catch {
      /* Unknown draft status remains indeterminate until opened. */
    }
  } catch (error) {
    if (ticket === p.ticket) p.error = describe(error)
  } finally {
    if (ticket === p.ticket) p.loading = false
  }
}

function hasLocalChanges(s: StoryScene, b: StoryBuffer) {
  return bodyDirty(b) || b.composing || b.write.saving || b.write.conflict || b.write.uncertain || bufferPending(s, b)
}

function mergeDraft(s: StoryScene, draft: Draft) {
  const b = s.buffers.find(entry => !entry.historical && entry.server?.draftId === draft.draftId)
  if (!b) s.buffers.push(newBuffer(draft.body, draft))
  else if (!hasLocalChanges(s, b) && draft.revision >= b.server!.revision) {
    b.server = draft
    b.body = draft.body
  }
}

function orderVersions(s: StoryScene) {
  const order = new Map(s.versions.map((draft, index) => [draft.draftId, index]))
  const rank = (b: StoryBuffer) => b.historical ? order.size + 1 : order.get(b.server?.draftId ?? '') ?? order.size
  s.buffers.sort((a, b) => rank(a) - rank(b))
}

// Mobile reading only needs the requested version, the pinned revision, or
// the first candidate. Fetch other bodies when the reader opens version tools.
export async function loadOtherVersions(s: StoryScene) {
  if (s.loading || s.versionsLoading || !s.loaded) return
  const ticket = s.loadTicket
  const missing = s.versions.filter(draft => !s.buffers.some(b =>
    !b.historical && b.server?.draftId === draft.draftId && (b.server.revision >= draft.revision || hasLocalChanges(s, b)),
  ))
  const pin = s.scene?.adopted
  const needPin = pin && !s.buffers.some(b => matchesPin(s, b.server)) && !s.versions.some(d => matchesPin(s, d))
  if (!missing.length && !needPin) return
  s.versionsError = ''
  s.versionsLoading = true
  try {
    const requests = missing.map(d => invoke<Draft>('draft.read', { draftId: d.draftId }))
    if (needPin) requests.push(invoke<Draft>('draft.read', { draftId: pin.draftId, revision: pin.revision }))
    const results = await Promise.allSettled(requests)
    if (ticket !== s.loadTicket) return
    for (const [index, result] of results.entries()) {
      if (result.status === 'rejected') s.versionsError = describe(result.reason)
      else if (index === missing.length) retainAdopted(s, result.value)
      else mergeDraft(s, result.value)
    }
    orderVersions(s)
  } finally {
    if (ticket === s.loadTicket) s.versionsLoading = false
  }
}

export async function loadStoryScene(s: StoryScene, opening = false, requestedDraft?: string, deferOthers = false): Promise<void> {
  const ticket = ++s.loadTicket
  s.versionsLoading = false
  s.versionsError = ''
  s.loading = true
  s.error = ''
  try {
    const scene = await invoke<Scene>('scene.read', { sceneId: s.sceneId })
    if (ticket !== s.loadTicket) return
    if (scene.placement?.projectId !== s.projectId) {
      s.scene = undefined
      s.loaded = false
      s.error = '这一幕不属于当前作品，请从本作品的章节目录选择。'
      return
    }
    acceptScene(s, scene)
    if (loggedPending(titleKey(s))) await saveStoryTitle(s)
    for (const b of [...s.buffers]) if (bufferPending(s, b)) await saveStoryBody(s, b)
    const summaries = await all<DraftSummary>('draft.list', { sceneId: s.sceneId })
    if (ticket !== s.loadTicket) return
    const pin = s.scene?.adopted
    const requested = summaries.find(d => d.draftId === requestedDraft)
    const pinned = summaries.find(d => matchesPin(s, d))
    const primary = requested ?? (pin ? pinned : summaries[0])
    const targets = deferOthers ? summaries.filter(d => d === primary) : summaries
    const drafts = await Promise.all(targets.map(d => invoke<Draft>('draft.read', { draftId: d.draftId })))
    if (ticket !== s.loadTicket) return
    const historical = pin && (!deferOthers || !requested) && !drafts.some(d => matchesPin(s, d))
      ? await invoke<Draft>('draft.read', { draftId: pin.draftId, revision: pin.revision })
      : undefined
    if (ticket !== s.loadTicket) return
    s.versions = summaries
    for (const draft of drafts) mergeDraft(s, draft)
    if (summaries.length || historical) {
      s.buffers = s.buffers.filter(b => b.server || hasLocalChanges(s, b))
    }
    pruneSnapshots(s)
    retainAdopted(s, historical)
    if (!s.buffers.length) s.buffers.push(newBuffer())
    orderVersions(s)
    const current = s.buffers.find(b => b.key === s.selected)
    if (!current || (opening && !hasLocalChanges(s, current))) {
      const preferred = requested && s.buffers.find(b => !b.historical && b.server?.draftId === requested.draftId)
      s.selected = preferred?.key ?? s.buffers.find(b => matchesPin(s, b.server))?.key ?? s.buffers[0]!.key
    }
    projectFor(s.projectId).hasDraft[s.sceneId] = summaries.length > 0
    s.loaded = true
  } catch (error) {
    if (ticket === s.loadTicket) s.error = describe(error)
  } finally {
    if (ticket === s.loadTicket) s.loading = false
  }
}

export async function createChapter(p: StoryProject, title: string): Promise<ChapterSummary | null> {
  if (p.creating || !title.trim()) return null
  p.creating = 'chapter'
  p.creationError = ''
  try {
    const key = `story-workbench:chapter:${p.projectId}`
    const pending = loggedPending(key)
    const { result } = await onceLogged<ChapterSummary>(key, pending, 'chapter.create', pending?.input ?? { projectId: p.projectId, title: title.trim() })
    p.ticket++
    p.loading = false
    p.loaded = true
    if (!p.chapters.some(c => c.chapterId === result.chapterId)) p.chapters.push({ ...result, scenes: [] })
    LIBRARY.chapters[p.projectId] = p.chapters
    p.changed++
    return result
  } catch (error) {
    p.creationError = error instanceof UncertainError ? '创建结果未确认。重试会先核对记录，不会重复新建。' : describe(error)
    return null
  } finally {
    p.creating = ''
  }
}

export async function createScene(p: StoryProject, chapter: Chapter): Promise<Scene | null> {
  if (p.creating) return null
  p.creating = chapter.chapterId
  p.creationError = ''
  try {
    const key = `story-workbench:scene:${chapter.chapterId}`
    const pending = loggedPending(key)
    const { result } = await onceLogged<Scene>(key, pending, 'chapter.scene.create', pending?.input ?? { chapterId: chapter.chapterId, title: '新的一幕' })
    p.ticket++
    p.loading = false
    const currentChapter = p.chapters.find(c => c.chapterId === chapter.chapterId) ?? chapter
    if (!currentChapter.scenes.some(s => s.sceneId === result.sceneId)) currentChapter.scenes.push(result)
    currentChapter.sceneCount = currentChapter.scenes.length
    p.hasDraft[result.sceneId] = false
    p.changed++
    return result
  } catch (error) {
    p.creationError = error instanceof UncertainError ? '新建幕的结果未确认。重试会先核对记录。' : describe(error)
    return null
  } finally {
    p.creating = ''
  }
}

registerLeaveGuard({
  id: 'story-workbench',
  isDirty: () =>
    Object.values(storyProjects).some(p =>
      Object.values(p.scenes).some(
        s =>
          titleDirty(s) ||
          s.titleWrite.saving ||
          s.titleWrite.uncertain ||
          s.buffers.some(b => bodyDirty(b) || b.write.saving || b.write.uncertain),
      ),
    ),
  discard: () => {},
  allowTransition: () => true,
})
