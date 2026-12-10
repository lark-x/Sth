// 资料领域状态与动作。不放进 writing/docs 的 DOCS，避免污染稿件保存与采用。
import { reactive } from 'vue'
import { toast } from 'vue-sonner'
import { ApiError, describe, invoke } from '../api/invoke'
import { editorWrites } from '../api/editor-writes'
import { onEditableRoute, replaceCreatedRoute } from '../router'
import type { ImpactList, List, Source, SourceBacklink, SourceHistoryItem, SourceImpact, SourceKind, SourceSearchItem, SourceSummary } from './types'
import { clearLocalDraft, readLocalDraft, writeLocalDraft } from '../lib/local-draft'

const localDraftScope = 'source-detail'
type SourceDraftData = { kind: SourceKind, title: string, body: string, origin: string, projectIds: string[] }
function localDraftKey(key: string) {
  return key === 'new' ? 'new' : key
}

export const SOURCES = reactive({
  list: [] as SourceSummary[],
  state: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  error: '' as string,
  kind: undefined as SourceKind | undefined,
  projectId: undefined as string | undefined,
  query: '' as string,
  current: null as Source | null,
  selectedId: null as string | null,
  detailState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  detailError: '' as string,
  editing: null as string | null,
  dirty: {} as Record<string, boolean>,
  save: {} as Record<string, 'saving' | 'conflict' | 'uncertain' | 'error' | undefined>,
  conflict: {} as Record<string, { revision: number, title: string, body: string, kind: SourceKind, origin?: string, projectIds: string[] } | undefined>,
  history: {} as Record<string, SourceHistoryItem[]>,
  backlinks: {} as Record<string, SourceBacklink[]>,
  impact: {} as Record<string, SourceImpact[]>,
  /** 列表摘要缓存：只对可见条目按需读取 body */
  /** 列表摘要缓存：只对可见条目按需读取 body */
  excerpt: {} as Record<string, string>,
  /** 草稿按资料 key 存这里：切换条目、离页后再回来（含 beforeunload 判断）都不丢 */
  drafts: {} as Record<string, { kind: SourceKind, title: string, body: string, origin: string, projectIds: string[] }>,
})

let listSeq = 0
let detailSeq = 0

export const hasUnsaved = () => Object.values(SOURCES.dirty).some(Boolean)
  || Object.values(SOURCES.save).some(state => state === 'uncertain' || state === 'saving')

async function readAll(input: Record<string, unknown> = {}): Promise<SourceSummary[]> {
  const out: SourceSummary[] = []
  for (let offset = 0; ; offset += 50) {
    const page = await invoke<List<SourceSummary>>('source.list', { limit: 50, offset, ...input })
    out.push(...page.items)
    if (page.items.length < 50) return out
  }
}

export async function loadSources(options: { kind?: SourceKind, projectId?: string, q?: string } = {}, force = false) {
  if (!force && SOURCES.state === 'loading') return
  const mine = ++listSeq
  SOURCES.state = 'loading'
  SOURCES.error = ''
  SOURCES.kind = options.kind
  SOURCES.projectId = options.projectId
  SOURCES.query = options.q ?? ''
  try {
    let list: SourceSummary[]
    if (SOURCES.query) {
      const out: SourceSearchItem[] = []
      for (let offset = 0; ; offset += 50) {
        const page = await invoke<List<SourceSearchItem>>('source.search', {
          query: SOURCES.query,
          kind: SOURCES.kind,
          projectId: SOURCES.projectId,
          limit: 50,
          offset,
        })
        out.push(...page.items)
        if (page.items.length < 50) break
      }
      list = out.map(({ matches: _matches, ...s }) => s)
    } else {
      list = await readAll({ kind: SOURCES.kind, projectId: SOURCES.projectId })
    }
    if (mine !== listSeq) return
    SOURCES.list = list
    SOURCES.state = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    SOURCES.state = 'error'
    SOURCES.error = describe(error)
    throw error
  }
}

export async function loadSource(sourceId: string, revision?: number) {
  const mine = ++detailSeq
  SOURCES.detailState = 'loading'
  SOURCES.detailError = ''
  // 打开另一份资料或历史快照时复位编辑状态，避免上一次的编辑残留挡住按钮
  if (SOURCES.editing !== null && SOURCES.editing !== sourceId) SOURCES.editing = null
  try {
    const input: Record<string, unknown> = { sourceId }
    if (revision !== undefined) input.revision = revision
    const fresh = await invoke<Source>('source.read', input)
    if (mine !== detailSeq) return SOURCES.current
    // 旧读取不得覆盖作者正在编辑的当前版本；只更新列表元数据
    if (SOURCES.editing === sourceId && SOURCES.current?.sourceId === sourceId && revision === undefined) {
      const i = SOURCES.list.findIndex(s => s.sourceId === sourceId)
      if (i >= 0) {
        const { sourceId: id, revision: rev, kind, title, href, projectIds, origin } = fresh
        Object.assign(SOURCES.list[i]!, { sourceId: id, revision: rev, kind, title, href, projectIds, origin })
      }
      SOURCES.detailState = 'ready'
      return SOURCES.current
    }
    SOURCES.current = fresh
    SOURCES.detailState = 'ready'
    return fresh
  } catch (error) {
    if (mine !== detailSeq) return SOURCES.current
    SOURCES.detailState = 'error'
    SOURCES.detailError = describe(error)
    throw error
  }
}

/** 按需读取可见条目的摘要。失败时静默，列表仍显示标题。 */
export async function loadExcerpt(sourceId: string, force = false) {
  if (!force && SOURCES.excerpt[sourceId]) return
  try {
    const s = await invoke<Source>('source.read', { sourceId })
    SOURCES.excerpt[sourceId] = s.body.slice(0, 120)
  } catch { /* 摘要缺失不阻塞列表 */ }
}

export async function loadHistory(sourceId: string) {
  const out: SourceHistoryItem[] = []
  for (let offset = 0; ; offset += 50) {
    const page = await invoke<List<SourceHistoryItem>>('source.history', { sourceId, limit: 50, offset })
    out.push(...page.items)
    if (page.items.length < 50) break
  }
  SOURCES.history[sourceId] = out
}

export async function loadBacklinks(sourceId: string) {
  const out: SourceBacklink[] = []
  for (let offset = 0; ; offset += 50) {
    const page = await invoke<List<SourceBacklink>>('source.backlinks', { sourceId, limit: 50, offset })
    out.push(...page.items)
    if (page.items.length < 50) break
  }
  SOURCES.backlinks[sourceId] = out
}

export async function loadImpact(sourceId: string) {
  const out: SourceImpact[] = []
  let offset: number | undefined = 0
  while (offset !== undefined) {
    const page: ImpactList<SourceImpact> = await invoke<ImpactList<SourceImpact>>('source.impact', { sourceId, limit: 50, offset })
    out.push(...page.items)
    offset = page.nextOffset
  }
  SOURCES.impact[sourceId] = out
}

export function beginEdit(sourceId: string | 'new') {
  SOURCES.editing = sourceId
}

export function cancelEdit(key?: string) {
  SOURCES.editing = null
  // 只有明确的取消动作才传 key：取消表示作者丢弃当前草稿；切换条目不传 key，不能静默清掉旧草稿的未保存保护
  if (key) {
    writes.discardDraft(key)
    SOURCES.save[key] = undefined
    SOURCES.conflict[key] = undefined
    discardDraft(key)
  }
}

/** 草稿写 store：切换条目、换页、刷新前都还能找到 */
export function saveDraft(key: string, draft: { kind: SourceKind, title: string, body: string, origin: string, projectIds: string[] }) {
  if (key === 'new') sessionStorage.removeItem('sth:source-new-discarded')
  SOURCES.drafts[key] = draft
  writes.edit(key, draft)
  const base = key === 'new' ? 0 : SOURCES.current?.sourceId === key ? SOURCES.current.revision : 0
  writeLocalDraft<SourceDraftData>(localDraftScope, localDraftKey(key), base, draft)
}
export function draftOf(key: string) {
  return SOURCES.drafts[key]
}
/** 明确放弃草稿（取消、改用最新版本）：真实草稿与未保存标记一起清 */
export function discardDraft(key: string) {
  delete SOURCES.drafts[key]
  SOURCES.dirty[key] = false
  clearLocalDraft(localDraftScope, localDraftKey(key))
  if (key === 'new') sessionStorage.setItem('sth:source-new-discarded', '1')
}

/** 页面加载时恢复 sessionStorage 里未保存的草稿（手机被杀进程后的保护）。 */
export function restoreLocalDraft(key: string, baseRevision: number): SourceDraftData | null {
  if (key === 'new' && sessionStorage.getItem('sth:source-new-discarded')) return null
  const draft = readLocalDraft<SourceDraftData>(localDraftScope, localDraftKey(key), baseRevision)
  if (!draft) return null
  SOURCES.drafts[key] = draft
  SOURCES.dirty[key] = true
  return draft
}

export function markDirty(key: string) {
  SOURCES.dirty[key] = true
  if (SOURCES.save[key] === 'error' || SOURCES.save[key] === 'uncertain') SOURCES.save[key] = undefined
}

/** 结果不明的写请求：同输入沿用 stepId；输入变化先查回执，再基于真实结果提交。 */
const writes = editorWrites('source')

/** 启动恢复（P1-6）：上次会话没确认的写请求装回运行态；落地的补进列表，没落地的下次保存沿用原 stepId 安全重发。 */
let restoringWrites: Promise<void> | undefined

export function restorePendingWrites() {
  restoringWrites ??= writes.restore((owner, entry, result) => {
    const key = owner.key
    const saved = result as Source | undefined
    const input = JSON.parse(entry.input)
    const id = saved?.sourceId ?? input.sourceId ?? key
    if (saved) applySaved(key, saved)
    if ((!saved || entry.edited) && !(key === 'new' && sessionStorage.getItem('sth:source-new-discarded'))) {
      const draft = entry.payload ? JSON.parse(entry.payload) : { ...input, origin: input.origin ?? '', projectIds: input.projectIds ?? [] }
      SOURCES.drafts[id] ??= SOURCES.drafts[key] ?? draft
      SOURCES.dirty[id] = true
      if (onEditableRoute('sources', key) || onEditableRoute('sources', id)) SOURCES.editing = id
      if (!saved && entry.confirmedRevision === undefined) SOURCES.save[id] = 'uncertain'
    }
    if (key === 'new' && id !== key && !sessionStorage.getItem('sth:source-new-discarded')) replaceCreatedRoute('sources', id)
    return id
  })
  return restoringWrites
}

function moveCreatedDraft(id: string) {
  const draft = SOURCES.drafts.new
  if (draft) {
    SOURCES.drafts[id] = draft
    clearLocalDraft(localDraftScope, 'new')
    SOURCES.dirty[id] = SOURCES.dirty.new ?? false
    if (onEditableRoute('sources', 'new')) SOURCES.editing = id
  }
  delete SOURCES.drafts.new
  delete SOURCES.dirty.new
  delete SOURCES.save.new
  delete SOURCES.conflict.new
  clearLocalDraft(localDraftScope, 'new')
  replaceCreatedRoute('sources', id)
}

/** 离页弹窗选「丢弃草稿」：明确丢弃这个领域的全部草稿与未保存标记，不动未确认写请求（结果仍需对账） */
export function discardAllDrafts() {
  writes.discardAllDrafts()
  for (const key of Object.keys(SOURCES.drafts)) discardDraft(key)
  for (const key of Object.keys(SOURCES.dirty)) SOURCES.dirty[key] = false
  for (const key of Object.keys(SOURCES.save)) SOURCES.save[key] = undefined
  for (const key of Object.keys(SOURCES.conflict)) SOURCES.conflict[key] = undefined
  SOURCES.editing = null
}

export async function saveSource(
  key: string,
  input: { kind?: SourceKind, title?: string, body?: string, origin?: string | null, projectIds?: string[] },
  expectedRevision?: number,
): Promise<Source | null> {
  const onRoute = () => onEditableRoute('sources', key)
  if (!onRoute()) return null
  if (SOURCES.save[key] === 'conflict' || SOURCES.save[key] === 'saving') return null
  const owner = writes.ownerOf(key)
  SOURCES.save[key] = 'saving'
  try {
    const result = await writes.save<Source>(owner, key, 'sourceId', 'source.create', 'source.revise', input,
      { ...input, origin: input.origin || null }, expectedRevision, () => SOURCES.drafts[key], onRoute)
    if (!result || !writes.owns(owner)) return null
    if (!onRoute()) { SOURCES.save[key] = 'uncertain'; return null }
    applySaved(key, result)
    delete SOURCES.excerpt[result.sourceId]
    void loadExcerpt(result.sourceId).catch(() => { /* 摘要重读失败不阻塞保存 */ })
    writes.clear(owner)
    SOURCES.dirty[key] = false
    // 已发出的内容进了服务器：对应的本地草稿快照清掉（保存期间的新输入由组件重新存成新草稿）
    delete SOURCES.drafts[key]
    clearLocalDraft(localDraftScope, localDraftKey(key))
    SOURCES.save[key] = undefined
    // 若作者在请求途中继续输入，组件会立即恢复编辑并保留新草稿
    SOURCES.editing = null
    if (SOURCES.current?.sourceId !== result.sourceId || SOURCES.current.revision <= result.revision) SOURCES.current = result
    return result
  } catch (error) {
    if (!writes.owns(owner)) return null
    if (!onRoute()) { SOURCES.save[key] = 'uncertain'; return null }
    const pending = owner.entry
    const recoveredId = key === 'new' && pending && JSON.parse(pending.input).sourceId
    if (recoveredId) {
      writes.move(owner, recoveredId)
      const handling = onSaveError(recoveredId, error)
      moveCreatedDraft(recoveredId)
      await handling
    } else await onSaveError(key, error)
    return null
  }
}

function applySaved(key: string, result: Source) {
  if (!result || typeof result.revision !== 'number') throw new ApiError('network', 0, 'truncated', '网络没有响应')
  const summary: SourceSummary = { sourceId: result.sourceId, revision: result.revision, kind: result.kind, title: result.title, href: result.href, projectIds: result.projectIds, origin: result.origin }
  if (SOURCES.list.some(item => item.sourceId === result.sourceId && item.revision > result.revision)) return
  if (key === 'new') {
    SOURCES.list = [summary, ...SOURCES.list.filter(s => s.sourceId !== result.sourceId)]
  } else {
    const i = SOURCES.list.findIndex(s => s.sourceId === key)
    if (i >= 0) SOURCES.list.splice(i, 1, summary)
  }
}

async function onSaveError(key: string, error: unknown): Promise<boolean> {
  const owner = writes.ownerOf(key)
  if (error instanceof ApiError && error.kind === 'conflict' && error.code !== 'operation_step_conflict') {
    writes.clear(owner)
    SOURCES.save[key] = 'conflict'
    await loadConflict(key)
    return false
  }
  if (error instanceof ApiError && error.kind === 'network') {
    // 保留 unresolved 和草稿；下一次保存按输入是否变化决定原样重发或先查回执
    SOURCES.save[key] = 'uncertain'
    return false
  }
  writes.clear(owner)
  SOURCES.save[key] = 'error'
  toast.error('没有保存', { description: describe(error) })
  return false
}

export async function loadConflict(sourceId: string) {
  const owner = writes.ownerOf(sourceId)
  const current = () => writes.owns(owner) && SOURCES.save[sourceId] === 'conflict'
  try {
    const latest = await invoke<Source>('source.read', { sourceId })
    if (!current()) return
    SOURCES.conflict[sourceId] = { revision: latest.revision, title: latest.title, body: latest.body, kind: latest.kind, origin: latest.origin, projectIds: latest.projectIds }
  } catch {
    if (!current()) return
    SOURCES.conflict[sourceId] = undefined
    setTimeout(() => { if (current() && !SOURCES.conflict[sourceId]) void loadConflict(sourceId) }, 5000)
  }
}

export function keepMine(sourceId: string) {
  const c = SOURCES.conflict[sourceId]
  if (!c) return
  // 本地草稿不动，只把下一次提交的 expectedRevision 推到已读到的最新版本
  const listed = SOURCES.list.find(x => x.sourceId === sourceId)
  if (listed) listed.revision = c.revision
  if (SOURCES.current?.sourceId === sourceId) SOURCES.current.revision = c.revision
  SOURCES.conflict[sourceId] = undefined
  SOURCES.save[sourceId] = undefined
}

export function takeTheirs(sourceId: string) {
  const c = SOURCES.conflict[sourceId]
  if (!c) return
  const cur = SOURCES.list.find(x => x.sourceId === sourceId)
  if (cur) Object.assign(cur, { revision: c.revision, title: c.title, kind: c.kind, origin: c.origin, projectIds: c.projectIds })
  if (SOURCES.current?.sourceId === sourceId) Object.assign(SOURCES.current, { revision: c.revision, title: c.title, body: c.body, kind: c.kind, origin: c.origin, projectIds: c.projectIds })
  SOURCES.conflict[sourceId] = undefined
  SOURCES.conflict[sourceId] = undefined
  SOURCES.save[sourceId] = undefined
  // 明确改用最新版本：连真实草稿一起丢弃
  discardDraft(sourceId)
}

export const KIND_LABEL: Record<SourceKind, string> = { setting: '设定', inspiration: '灵感', excerpt: '摘录' }
