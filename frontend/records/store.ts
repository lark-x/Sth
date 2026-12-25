// 记录工作室状态与写入引擎：支持碎片记录筛选（未入篇/已入篇/归属范围/故事团/标签）、自动关联与建议、防重复保存与冲突保护。
import { reactive } from 'vue'
import { ApiError, callOperation, describe, newStep, receipt, type OperationOutput } from '../api/invoke'
import { all } from '../api/paginate'
import type { Diary } from '../api/types'
import { clearLocalDraft, readLocalDraft, writeLocalDraft } from '../lib/local-draft'
import { readSnapshot, writeSnapshot } from '../lib/local-cache'
import { createVersionedWriter, createWriteState } from '../lib/versioned-draft'
import { registerLeaveGuard } from '../navigation/guards'

export type RecordFilter = 'all' | 'unused' | 'used'
export type DiaryRelatedResult = OperationOutput<'diary.related'>
export type LinkedDiaryItem = DiaryRelatedResult['confirmed'][number]
export type AutoRelatedItem = DiaryRelatedResult['autoRelated'][number]
export type ClusterSummary = OperationOutput<'diary.cluster.list'>['items'][number]
export type ClusterDetail = OperationOutput<'diary.cluster.read'>
export type TagCountItem = OperationOutput<'diary.tags.list'>['items'][number]

interface RecordDraft {
  title: string
  diaryDate: string
  body: string
}

export const RECORDS = reactive({
  items: [] as Diary[],
  listState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  listError: '',
  filter: 'all' as RecordFilter,
  scope: 'all' as string,
  activeTag: '',
  activeClusterId: '',
  activeClusterDetail: null as ClusterDetail | null,
  query: '',

  metaError: '',
  clusters: [] as ClusterSummary[],
  tags: [] as TagCountItem[],

  currentKey: '',
  detailState: 'idle' as 'idle' | 'loading' | 'ready' | 'error' | 'missing',
  detailError: '',
  loaded: null as Diary | null,
  readonly: false,

  title: '',
  diaryDate: '',
  body: '',
  baselineTitle: '',
  baselineDate: '',
  baselineBody: '',
  baselineRevision: 0,

  newProjectId: '',
  newTags: [] as string[],
  organizing: false,
  organizeError: '',

  related: null as DiaryRelatedResult | null,
  relatedState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  relatedError: '',
  studioActionError: '',

  savedAt: 0,
  write: createWriteState<Diary>(),
})

let listTicket = 0
let metaTicket = 0
let detailTicket = 0
let relatedTicket = 0
let sessionTicket = 0
let pendingWrite: { key: string; stepId: string; operationId: 'diary.create' | 'diary.revise'; snapshot: string } | undefined
let pendingCreatedCallback: ((noteId: string) => void) | undefined
let autoCreatedHandler: ((noteId: string) => void) | undefined

export function registerRecordAutoCreated(cb: ((noteId: string) => void) | undefined): void {
  autoCreatedHandler = cb
}

const isNewKey = (key: string) => key === 'new'

function upsertList(note: Diary) {
  const index = RECORDS.items.findIndex(item => item.noteId === note.noteId)
  // Single-note responses omit edit times. Keep the list timestamp for the same revision.
  const previous = RECORDS.items[index]
  const updatedAt = previous?.revision === note.revision ? previous.updatedAt : Date.now()
  const row = { ...note, updatedAt: note.updatedAt ?? updatedAt }
  if (index >= 0) RECORDS.items[index] = row
  // 只有服务器知道记录是否已编入场景或属于某个故事团。
  if (RECORDS.scope !== 'all' || RECORDS.activeTag || RECORDS.activeClusterId || RECORDS.filter !== 'all') {
    void loadRecordList()
  } else if (index < 0) RECORDS.items.unshift(row)
}

function applyLoaded(note: Diary, readonly: boolean) {
  RECORDS.loaded = note
  RECORDS.readonly = readonly
  const initialTitle = note.untitled ? '' : note.title
  const initialDate = note.diaryDate ?? ''
  RECORDS.baselineTitle = initialTitle
  RECORDS.baselineDate = initialDate
  RECORDS.baselineBody = note.body
  RECORDS.baselineRevision = note.revision

  if (!readonly) {
    const recovered = readLocalDraft<RecordDraft>('diary', note.noteId, note.revision)
    if (recovered) {
      RECORDS.title = recovered.title
      RECORDS.diaryDate = recovered.diaryDate
      RECORDS.body = recovered.body
      return
    }
  }
  RECORDS.title = initialTitle
  RECORDS.diaryDate = initialDate
  RECORDS.body = note.body
}

const writer = createVersionedWriter<
  { saved: Diary; created: boolean; session: number; targetKey: string; sent: { titleVal: string; dateVal: string; bodyVal: string } },
  Diary
>({
  state: RECORDS.write,
  delayMs: 1100,
  isDirty: () => isRecordDirty(),
  hasPending: () => !!pendingWrite && pendingWrite.key === RECORDS.currentKey,
  validate: () => (!RECORDS.body.trim() ? '记录正文不能为空。' : undefined),
  commit: async () => {
    const attemptSession = sessionTicket
    const targetKey = RECORDS.currentKey
    const creating = isNewKey(targetKey)
    const opId = creating ? 'diary.create' : 'diary.revise'
    const titleVal = RECORDS.title.trim()
    const dateVal = RECORDS.diaryDate.trim()
    const bodyVal = RECORDS.body
    const payloadObj = creating
      ? {
          ...(titleVal ? { title: titleVal } : {}),
          ...(dateVal ? { diaryDate: dateVal } : {}),
          ...(RECORDS.newProjectId ? { projectId: RECORDS.newProjectId } : {}),
          ...(RECORDS.newTags.length ? { tags: [...RECORDS.newTags] } : {}),
          body: bodyVal,
        }
      : {
          noteId: RECORDS.loaded!.noteId,
          expectedRevision: RECORDS.baselineRevision,
          title: titleVal,
          diaryDate: dateVal,
          body: bodyVal,
        }
    const snapshot = JSON.stringify(payloadObj)
    const retryingSame = pendingWrite?.key === targetKey && pendingWrite.operationId === opId && pendingWrite.snapshot === snapshot
    const stepId = retryingSame ? pendingWrite!.stepId : newStep()
    pendingWrite = { key: targetKey, stepId, operationId: opId, snapshot }

    let saved: Diary | null = null
    if (retryingSame) {
      saved = await receipt<Diary>(opId, stepId)
    }
    if (!saved) {
      saved = creating
        ? await callOperation('diary.create', payloadObj as Parameters<typeof callOperation<'diary.create'>>[1], { write: true, stepId })
        : await callOperation('diary.revise', payloadObj as Parameters<typeof callOperation<'diary.revise'>>[1], { write: true, stepId })
    }
    if (pendingWrite?.stepId === stepId) pendingWrite = undefined
    return { saved, created: creating, session: attemptSession, targetKey, sent: { titleVal, dateVal, bodyVal } }
  },
  onCommitted: ({ saved, created, session, targetKey, sent }) => {
    clearLocalDraft('diary', created ? 'new' : saved.noteId)
    upsertList(saved)
    if (session !== sessionTicket || RECORDS.currentKey !== targetKey) {
      pendingCreatedCallback = undefined
      return
    }
    RECORDS.currentKey = saved.noteId
    RECORDS.loaded = saved
    RECORDS.baselineTitle = saved.untitled ? '' : saved.title
    RECORDS.baselineDate = saved.diaryDate ?? ''
    RECORDS.baselineBody = saved.body
    RECORDS.baselineRevision = saved.revision
    if (created) {
      RECORDS.newProjectId = ''
      RECORDS.newTags = []
    }
    // Preserve any extra edits typed while save was in flight; only sync baseline fields if untouched.
    if (RECORDS.body === sent.bodyVal) RECORDS.body = saved.body
    if (RECORDS.title.trim() === sent.titleVal) RECORDS.title = saved.untitled ? '' : saved.title
    if (RECORDS.diaryDate.trim() === sent.dateVal) RECORDS.diaryDate = saved.diaryDate ?? ''
    RECORDS.savedAt = Date.now()
    void loadRecordMeta()
    void loadRelated(saved.noteId)
    if (created) {
      const cb = pendingCreatedCallback ?? autoCreatedHandler
      pendingCreatedCallback = undefined
      cb?.(saved.noteId)
    }
  },
  isConflict: error => error instanceof ApiError && error.kind === 'conflict' && !isNewKey(RECORDS.currentKey) && !!RECORDS.loaded,
  conflictMessage: '记录已在别处更新，你的草稿已保留。',
  uncertainMessage: '保存结果未确认。内容已保留，再点一次「保存」会先核对是否已落地。',
  readLatest: async () => {
    if (!RECORDS.loaded) throw new Error('No loaded record')
    return callOperation('diary.read', { noteId: RECORDS.loaded.noteId })
  },
  applyResolution: (latest, keepMine) => {
    if (!keepMine) {
      clearLocalDraft('diary', latest.noteId)
      applyLoaded(latest, false)
      upsertList(latest)
      void loadRelated(latest.noteId)
      return
    }
    RECORDS.loaded = latest
    RECORDS.baselineTitle = latest.untitled ? '' : latest.title
    RECORDS.baselineDate = latest.diaryDate ?? ''
    RECORDS.baselineBody = latest.body
    RECORDS.baselineRevision = latest.revision
  },
  onError: error => {
    const isNetwork = error instanceof ApiError && error.kind === 'network'
    if (!isNetwork) pendingWrite = undefined
  },
})

export function isRecordDirty(): boolean {
  if (!RECORDS.currentKey || RECORDS.readonly) return false
  if (isNewKey(RECORDS.currentKey)) {
    return RECORDS.title.trim() !== '' || RECORDS.diaryDate.trim() !== '' || RECORDS.body.trim() !== ''
  }
  if (!RECORDS.loaded) return false
  return (
    RECORDS.title !== RECORDS.baselineTitle ||
    RECORDS.diaryDate !== RECORDS.baselineDate ||
    RECORDS.body !== RECORDS.baselineBody
  )
}

// Annotation-only revisions share the diary revision counter, without rewriting the editor.
export function advanceAnnotationRevision(noteId: string, base: number, revision: number) {
  if (RECORDS.readonly || RECORDS.loaded?.noteId !== noteId || RECORDS.baselineRevision !== base) return
  RECORDS.loaded = { ...RECORDS.loaded, revision }
  RECORDS.baselineRevision = revision
  RECORDS.savedAt = Date.now()
  upsertList(RECORDS.loaded)
  if (isRecordDirty()) writeLocalDraft<RecordDraft>('diary', noteId, revision, {
    title: RECORDS.title, diaryDate: RECORDS.diaryDate, body: RECORDS.body,
  })
}

export function acceptRecordRefresh(note: Diary) {
  if (RECORDS.readonly || RECORDS.loaded?.noteId !== note.noteId || note.revision < RECORDS.baselineRevision || hasUnsavedRecords()) return false
  applyLoaded(note, false)
  upsertList(note)
  return true
}

export function hasUnsavedRecords(): boolean {
  return isRecordDirty() || RECORDS.write.saving || RECORDS.write.uncertain || RECORDS.write.conflict
}

export function discardRecordDrafts(): void {
  sessionTicket++
  pendingWrite = undefined
  pendingCreatedCallback = undefined
  writer.reset()
  if (isNewKey(RECORDS.currentKey)) {
    RECORDS.title = ''
    RECORDS.diaryDate = ''
    RECORDS.body = ''
    RECORDS.newProjectId = ''
    RECORDS.newTags = []
    clearLocalDraft('diary', 'new')
  } else if (RECORDS.loaded) {
    RECORDS.title = RECORDS.baselineTitle
    RECORDS.diaryDate = RECORDS.baselineDate
    RECORDS.body = RECORDS.baselineBody
    clearLocalDraft('diary', RECORDS.loaded.noteId)
  }
}

export function flushRecord(): Promise<boolean> {
  if (RECORDS.readonly || !RECORDS.currentKey || RECORDS.write.conflict) return Promise.resolve(true)
  if (!isRecordDirty() || !RECORDS.body.trim()) return Promise.resolve(true)
  return writer.flush()
}

registerLeaveGuard({
  id: 'records',
  isDirty: hasUnsavedRecords,
  discard: discardRecordDrafts,
  allowTransition: () => {
    if (RECORDS.write.conflict || RECORDS.write.uncertain) return false
    if (isRecordDirty() && RECORDS.body.trim()) {
      void flushRecord()
      return true
    }
    return !isRecordDirty()
  },
})

export async function loadRecordMeta(): Promise<void> {
  const mine = ++metaTicket
  RECORDS.metaError = ''
  if (RECORDS.activeClusterDetail?.clusterId !== RECORDS.activeClusterId) RECORDS.activeClusterDetail = null
  try {
    const [clustersRes, tagsRes] = await Promise.all([
      all<ClusterSummary>('diary.cluster.list', {}, () => mine === metaTicket),
      callOperation('diary.tags.list', { limit: 50 }),
    ])
    if (mine !== metaTicket) return
    RECORDS.clusters = clustersRes
    RECORDS.tags = tagsRes.items
    const clusterId = RECORDS.activeClusterId
    if (clusterId) {
      try {
        const detail = await callOperation('diary.cluster.read', { clusterId })
        if (mine === metaTicket && RECORDS.activeClusterId === clusterId) RECORDS.activeClusterDetail = detail
      } catch (err) {
        if (mine !== metaTicket || RECORDS.activeClusterId !== clusterId) return
        if (err instanceof ApiError && err.kind === 'missing') {
          RECORDS.activeClusterId = ''
          RECORDS.activeClusterDetail = null
          void loadRecordList()
        } else throw err
      }
    } else {
      RECORDS.activeClusterDetail = null
    }
  } catch (error) {
    if (mine === metaTicket) RECORDS.metaError = describe(error)
  }
}

let listScope = ''
export async function loadRecordList(): Promise<void> {
  const mine = ++listTicket
  const scope = JSON.stringify([RECORDS.scope, RECORDS.filter, RECORDS.activeTag, RECORDS.activeClusterId])
  if (listScope !== scope) RECORDS.items = []
  listScope = scope
  RECORDS.listState = 'loading'
  RECORDS.listError = ''
  const isDefaultView = RECORDS.scope === 'all' && RECORDS.filter === 'all' && !RECORDS.activeTag && !RECORDS.activeClusterId
  if (isDefaultView && RECORDS.items.length === 0) {
    void readSnapshot<Diary[]>('diary:list:default').then(snapshot => {
      if (mine !== listTicket || !snapshot?.length || RECORDS.items.length > 0) return
      RECORDS.items = snapshot
      RECORDS.listState = 'ready'
    })
  }
  try {
    const items = await all<Diary>('diary.list', {
      includeUpdatedAt: true,
      ...(RECORDS.filter === 'unused' ? { unusedOnly: true } : RECORDS.filter === 'used' ? { usedOnly: true } : {}),
      ...(RECORDS.scope === 'unassigned'
        ? { unassignedOnly: true }
        : RECORDS.scope !== 'all'
          ? { projectId: RECORDS.scope }
          : {}),
      ...(RECORDS.activeTag ? { tag: RECORDS.activeTag } : {}),
      ...(RECORDS.activeClusterId ? { clusterId: RECORDS.activeClusterId } : {}),
    }, () => mine === listTicket)
    if (mine !== listTicket) return
    RECORDS.items = items
    RECORDS.listState = 'ready'
    if (isDefaultView) void writeSnapshot('diary:list:default', items)
  } catch (error) {
    if (mine !== listTicket) return
    if (error instanceof ApiError && error.kind === 'missing' && RECORDS.activeClusterId) {
      RECORDS.activeClusterId = ''
      RECORDS.activeClusterDetail = null
      void loadRecordList()
      return
    }
    RECORDS.listError = describe(error)
    RECORDS.listState = 'error'
  }
}

export async function loadRelated(noteId?: string): Promise<void> {
  const target = noteId ?? RECORDS.loaded?.noteId
  if (!target) {
    RECORDS.related = null
    RECORDS.relatedState = 'idle'
    RECORDS.relatedError = ''
    return
  }
  const mine = ++relatedTicket
  RECORDS.relatedState = 'loading'
  RECORDS.relatedError = ''
  try {
    const data = await callOperation('diary.related', { noteId: target, limit: 15 })
    if (mine !== relatedTicket || RECORDS.loaded?.noteId !== target) return
    RECORDS.related = data
    RECORDS.relatedState = 'ready'
  } catch (error) {
    if (mine !== relatedTicket || RECORDS.loaded?.noteId !== target) return
    RECORDS.relatedError = describe(error)
    RECORDS.relatedState = 'error'
  }
}

export async function openRecord(id?: string, revision?: number): Promise<void> {
  sessionTicket++
  relatedTicket++
  writer.reset()
  pendingWrite = undefined
  pendingCreatedCallback = undefined
  const mine = ++detailTicket
  RECORDS.savedAt = 0
  RECORDS.organizeError = ''
  RECORDS.studioActionError = ''

  if (revision === -1) {
    RECORDS.currentKey = id ?? ''
    RECORDS.loaded = null
    RECORDS.related = null
    RECORDS.relatedState = 'idle'
    RECORDS.readonly = true
    RECORDS.detailState = 'missing'
    RECORDS.detailError = '版本号必须是大于 0 的整数。'
    return
  }

  if (!id) {
    RECORDS.currentKey = ''
    RECORDS.loaded = null
    RECORDS.related = null
    RECORDS.relatedState = 'idle'
    RECORDS.readonly = false
    RECORDS.detailState = 'idle'
    RECORDS.detailError = ''
    return
  }

  if (id === 'new') {
    RECORDS.currentKey = 'new'
    RECORDS.loaded = null
    RECORDS.related = null
    RECORDS.relatedState = 'idle'
    RECORDS.readonly = false
    RECORDS.detailState = 'ready'
    RECORDS.detailError = ''
    RECORDS.newProjectId = RECORDS.scope !== 'all' && RECORDS.scope !== 'unassigned' ? RECORDS.scope : ''
    RECORDS.newTags = []
    const recovered = readLocalDraft<RecordDraft>('diary', 'new', 0)
    RECORDS.title = recovered?.title ?? ''
    RECORDS.diaryDate = recovered?.diaryDate ?? ''
    RECORDS.body = recovered?.body ?? ''
    RECORDS.baselineTitle = ''
    RECORDS.baselineDate = ''
    RECORDS.baselineBody = ''
    RECORDS.baselineRevision = 0
    return
  }

  RECORDS.currentKey = id
  RECORDS.detailState = 'loading'
  RECORDS.detailError = ''
  RECORDS.related = null
  RECORDS.relatedState = 'idle'
  try {
    const note = await callOperation('diary.read', {
      noteId: id,
      ...(revision !== undefined ? { revision } : {}),
    })
    if (mine !== detailTicket) return
    applyLoaded(note, revision !== undefined)
    RECORDS.detailState = 'ready'
    void loadRelated(note.noteId)
  } catch (error) {
    if (mine !== detailTicket) return
    RECORDS.loaded = null
    if (error instanceof ApiError && error.kind === 'missing') {
      RECORDS.detailState = 'missing'
      RECORDS.detailError = '找不到这条记录或指定修订。'
    } else {
      RECORDS.detailState = 'error'
      RECORDS.detailError = describe(error)
    }
  }
}

export async function organizeCurrentRecord(patch: { projectId?: string | null; tags?: string[] }): Promise<boolean> {
  if (RECORDS.readonly || !RECORDS.currentKey) return false
  RECORDS.organizeError = ''

  if (isNewKey(RECORDS.currentKey)) {
    if (patch.projectId !== undefined) RECORDS.newProjectId = patch.projectId ?? ''
    if (patch.tags !== undefined) {
      const seen = new Set<string>()
      const next: string[] = []
      for (const raw of patch.tags) {
        const trimmed = raw.trim()
        const key = trimmed.toLowerCase()
        if (!trimmed || seen.has(key) || next.length >= 20) continue
        seen.add(key)
        next.push(trimmed)
      }
      RECORDS.newTags = next
    }
    return true
  }

  if (!RECORDS.loaded || RECORDS.organizing) return false
  const noteId = RECORDS.loaded.noteId
  RECORDS.organizing = true
  try {
    const updated = await callOperation(
      'diary.organize',
      {
        noteId,
        ...(patch.projectId !== undefined ? { projectId: patch.projectId } : {}),
        ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
      },
      { write: true },
    )
    if (RECORDS.loaded?.noteId === noteId) {
      RECORDS.loaded = {
        ...RECORDS.loaded,
        projectId: updated.projectId,
        tags: updated.tags,
      }
    }
    const idx = RECORDS.items.findIndex(item => item.noteId === noteId)
    if (idx >= 0) {
      RECORDS.items[idx] = {
        ...RECORDS.items[idx]!,
        projectId: updated.projectId,
        tags: updated.tags,
      }
    }
    await Promise.all([loadRecordMeta(), loadRecordList(), loadRelated(noteId)])
    return true
  } catch (error) {
    RECORDS.organizeError = describe(error)
    return false
  } finally {
    RECORDS.organizing = false
  }
}

export async function saveRecordLink(noteId: string, targetNoteId: string, reason?: string): Promise<boolean> {
  RECORDS.studioActionError = ''
  try {
    await callOperation(
      'diary.link.save',
      { noteId, targetNoteId, ...(reason !== undefined ? { reason } : {}) },
      { write: true },
    )
    await loadRelated(noteId)
    return true
  } catch (error) {
    RECORDS.studioActionError = describe(error)
    return false
  }
}

export async function respondRecordLink(linkId: string, status: 'confirmed' | 'dismissed'): Promise<boolean> {
  RECORDS.studioActionError = ''
  try {
    await callOperation('diary.link.respond', { linkId, status }, { write: true })
    if (RECORDS.loaded) await loadRelated(RECORDS.loaded.noteId)
    return true
  } catch (error) {
    RECORDS.studioActionError = describe(error)
    return false
  }
}

export async function removeRecordLink(linkId: string): Promise<boolean> {
  RECORDS.studioActionError = ''
  try {
    await callOperation('diary.link.remove', { linkId }, { write: true })
    if (RECORDS.loaded) await loadRelated(RECORDS.loaded.noteId)
    return true
  } catch (error) {
    RECORDS.studioActionError = describe(error)
    return false
  }
}

export async function createCluster(input: {
  title: string
  summary?: string
  projectId?: string
  noteIds?: string[]
}): Promise<ClusterDetail> {
  const created = await callOperation('diary.cluster.create', input, { write: true })
  await loadRecordMeta()
  if (RECORDS.loaded) void loadRelated(RECORDS.loaded.noteId)
  return created
}

export async function reviseCluster(input: {
  clusterId: string
  expectedRevision: number
  title?: string
  summary?: string
  projectId?: string | null
  noteIds?: string[]
  addNoteIds?: string[]
  removeNoteIds?: string[]
}): Promise<ClusterDetail> {
  const revised = await callOperation('diary.cluster.revise', input, { write: true })
  await Promise.all([
    loadRecordMeta(),
    ...(RECORDS.activeClusterId ? [loadRecordList()] : []),
    ...(RECORDS.loaded ? [loadRelated(RECORDS.loaded.noteId)] : []),
  ])
  return revised
}

export async function deleteCluster(clusterId: string, expectedRevision: number): Promise<void> {
  await callOperation('diary.cluster.delete', { clusterId, expectedRevision }, { write: true })
  if (RECORDS.activeClusterId === clusterId) {
    RECORDS.activeClusterId = ''
    RECORDS.activeClusterDetail = null
  }
  await Promise.all([
    loadRecordMeta(),
    loadRecordList(),
    ...(RECORDS.loaded ? [loadRelated(RECORDS.loaded.noteId)] : []),
  ])
}

export async function addNoteToCluster(clusterId: string, noteId: string): Promise<boolean> {
  RECORDS.studioActionError = ''
  try {
    const existing = RECORDS.clusters.find(c => c.clusterId === clusterId) ?? (await callOperation('diary.cluster.read', { clusterId }))
    await reviseCluster({
      clusterId,
      expectedRevision: existing.revision,
      addNoteIds: [noteId],
    })
    return true
  } catch (error) {
    RECORDS.studioActionError = describe(error)
    return false
  }
}

export async function removeNoteFromCluster(clusterId: string, noteId: string): Promise<boolean> {
  RECORDS.studioActionError = ''
  try {
    const existing = RECORDS.clusters.find(c => c.clusterId === clusterId) ?? (await callOperation('diary.cluster.read', { clusterId }))
    await reviseCluster({
      clusterId,
      expectedRevision: existing.revision,
      removeNoteIds: [noteId],
    })
    return true
  } catch (error) {
    RECORDS.studioActionError = describe(error)
    return false
  }
}

export function editRecordDraft(patch: Partial<RecordDraft>): void {
  if (RECORDS.readonly || !RECORDS.currentKey) return
  if (patch.title !== undefined) RECORDS.title = patch.title
  if (patch.diaryDate !== undefined) RECORDS.diaryDate = patch.diaryDate
  if (patch.body !== undefined) RECORDS.body = patch.body
  if (RECORDS.write.error && !RECORDS.write.conflict) RECORDS.write.error = ''
  RECORDS.write.uncertain = false

  const id = isNewKey(RECORDS.currentKey) ? 'new' : RECORDS.loaded?.noteId
  const rev = isNewKey(RECORDS.currentKey) ? 0 : RECORDS.baselineRevision
  if (id) {
    writeLocalDraft<RecordDraft>('diary', id, rev, {
      title: RECORDS.title,
      diaryDate: RECORDS.diaryDate,
      body: RECORDS.body,
    })
  }

  if (!RECORDS.write.conflict && (RECORDS.loaded || (isNewKey(RECORDS.currentKey) && RECORDS.body.trim().length > 0))) {
    writer.schedule(1100)
  }
}

export async function saveCurrentRecord(onCreated?: (noteId: string) => void): Promise<boolean> {
  if (RECORDS.readonly || !RECORDS.currentKey || RECORDS.write.conflict) return false
  if (onCreated) pendingCreatedCallback = onCreated
  if (!isNewKey(RECORDS.currentKey) && !isRecordDirty() && !RECORDS.write.uncertain) return true
  const ok = await writer.flush()
  return ok
}

export function reloadConflictRecord(): Promise<void> {
  return writer.reloadLatest()
}

export function resolveConflictUseServer(): void {
  void writer.resolve(false)
}

export function resolveConflictKeepMine(): Promise<boolean> {
  return writer.resolve(true)
}
