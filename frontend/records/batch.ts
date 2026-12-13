import { computed, reactive, watch } from 'vue'
import { ApiError, callOperation, describe, loggedPending, onceLogged, UncertainError, type OperationInput } from '../api/invoke'
import { readChapterAll } from '../api/paginate'
import type { Diary, SceneSummary } from '../api/types'
import { loadLibrary } from '../library/library'
import { hasUnsavedRecords, loadRecordList, loadRecordMeta, loadRelated, RECORDS } from './store'
import { recordPrompt } from './prompt'

type Note = Pick<Diary, 'noteId' | 'revision' | 'title' | 'projectId'>
const key = 'records:batch'
const actions = ['diary.organize-batch', 'diary.cluster.revise', 'scene.revise'] as const

export function useRecordBatch(onPinned: () => void) {
  const batch = reactive({
    selecting: false, open: false, notes: [] as Note[], action: '整理',
    project: '', tag: '', cluster: '', chapter: '', scene: '', scenes: [] as SceneSummary[],
    loading: false, busy: false, pending: !!loggedPending(key), message: '', error: '', fallback: '',
  })
  const ids = computed(() => new Set(batch.notes.map(note => note.noteId)))
  function toggle({ noteId, revision, title, projectId }: Note) {
    if (ids.value.has(noteId)) batch.notes = batch.notes.filter(n => n.noteId !== noteId)
    else if (batch.notes.length < 50) batch.notes.push({ noteId, revision, title, projectId })
    batch.fallback = batch.error = batch.message = ''
  }
  function start() {
    batch.selecting = !batch.selecting
    batch.notes = []
    batch.fallback = batch.error = batch.message = ''
  }
  watch(() => batch.project, () => { batch.chapter = '' })
  let ticket = 0
  watch(() => batch.chapter, async id => {
    const mine = ++ticket
    batch.scene = ''
    batch.scenes = []
    batch.loading = !!id
    if (!id) return
    try {
      const chapter = await readChapterAll(id)
      if (ticket === mine && chapter.projectId === batch.project) batch.scenes = chapter.scenes
    } catch (err) {
      if (ticket === mine) batch.error = describe(err)
    } finally {
      if (ticket === mine) batch.loading = false
    }
  })
  watch(() => batch.action, () => {
    batch.project = batch.cluster = batch.tag = batch.fallback = batch.error = batch.message = ''
  })
  function show() {
    batch.project = batch.cluster = batch.tag = batch.fallback = batch.error = batch.message = ''
    batch.action = '整理'
    batch.pending = !!loggedPending(key)
    batch.open = true
    void loadLibrary().catch(err => { batch.error = describe(err) })
    void loadRecordMeta()
  }
  async function pin() {
    const chosen = batch.scenes.find(s => s.sceneId === batch.scene)
    if (!chosen) throw new Error('请先选择场景。')
    const scene = await callOperation('scene.read', { sceneId: chosen.sceneId })
    if (scene.revision !== chosen.revision || scene.placement?.chapterId !== batch.chapter ||
        scene.placement?.projectId !== batch.project) throw new Error('场景已变更，请重新选择章节。')
    const records = (scene.records ?? []).map(({ noteId, revision, excerpt }) => ({ noteId, revision, excerpt }))
    for (const { noteId, revision } of batch.notes) {
      const existing = records.find(n => n.noteId === noteId)
      if (existing && existing.revision !== revision) throw new Error('本幕已引用其中一条记录的其他版本，请先在章节中核对。')
      if (!existing) records.push({ noteId, revision, excerpt: undefined })
    }
    if (records.length > 20) throw new Error('每幕最多引用 20 条记录，请减少选择。')
    return {
      sceneId: chosen.sceneId, expectedRevision: chosen.revision, expectedChapterId: batch.chapter, records,
    } satisfies OperationInput<'scene.revise'>
  }
  async function request() {
    if (batch.action === '编入场景') return { op: actions[2], input: await pin() }
    if (batch.action === '故事团') {
      const cluster = RECORDS.clusters.find(c => c.clusterId === batch.cluster)
      if (!cluster) throw new Error('请选择故事团。')
      return { op: actions[1], input: {
        clusterId: cluster.clusterId, expectedRevision: cluster.revision, addNoteIds: [...ids.value],
      } satisfies OperationInput<'diary.cluster.revise'> }
    }
    if (!batch.project && !batch.tag.trim()) throw new Error('请选择归属或填写一个标签。')
    return { op: actions[0], input: {
      notes: batch.notes.map(({ noteId, revision, projectId }) => ({ noteId, expectedRevision: revision, expectedProjectId: projectId ?? null })),
      ...(batch.project ? { projectId: batch.project === 'pool' ? null : batch.project } : {}),
      ...(batch.tag.trim() ? { addTags: [batch.tag.trim()] } : {}),
    } satisfies OperationInput<'diary.organize-batch'> }
  }
  async function submit() {
    if (batch.busy) return
    batch.error = batch.message = ''
    batch.busy = true
    try {
      const pending = loggedPending(key)
      if (!!pending !== batch.pending) throw new Error('操作状态已变化，请重新打开。')
      if (!pending && hasUnsavedRecords()) throw new Error('请先保存正在编辑的记录。')
      const { op, input } = pending ? { op: pending.operationId, input: pending.input } : await request()
      if (!actions.some(id => id === op)) throw new Error('无法识别的操作。')
      await onceLogged(key, pending, op, input)
      batch.pending = false
      batch.notes = []
      batch.open = batch.selecting = false
      if (op === actions[2]) onPinned()
      batch.message = op === actions[0] ? '已更新归属或标签' : op === actions[1] ? '已加入故事团' : '已编入场景'
      void loadRecordList()
      void loadRecordMeta()
      void loadRelated()
      const loaded = RECORDS.loaded
      if (loaded && op === actions[0]) {
        const latest = await callOperation('diary.read', { noteId: loaded.noteId }).catch(() => null)
        if (latest && RECORDS.loaded === loaded) {
          loaded.tags = latest.tags
          loaded.projectId = latest.projectId
        }
      }
    } catch (err) {
      batch.pending = !!loggedPending(key)
      batch.error = err instanceof UncertainError ? '结果未确认，请核对上次操作。' :
        err instanceof ApiError ? (err.kind === 'conflict' ? '记录归属受限或内容已变更，整批未写入。请重新核对选择。' : describe(err)) :
        err instanceof Error ? err.message : describe(err)
      if (err instanceof ApiError && err.kind === 'conflict') {
        void loadRecordList()
        void loadRecordMeta()
      }
    } finally {
      batch.busy = false
    }
  }
  async function copy() {
    const text = recordPrompt(batch.notes, location.origin)
    try {
      await navigator.clipboard.writeText(text)
      batch.message = '已复制助手指令'
    } catch { batch.fallback = text }
  }
  return { batch, ids, start, toggle, show, submit, copy }
}
