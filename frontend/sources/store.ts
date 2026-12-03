// 资料领域状态与动作。不放进 writing/docs 的 DOCS，避免污染稿件保存与采用。
import { reactive } from 'vue'
import { toast } from 'vue-sonner'
import { ApiError, describe, invoke, newStep, pendingWritesLoad, pendingWritesSave, receipt, reconcileDomain } from '../api/invoke'
import { replaceCreatedRoute } from '../router'
import type { ImpactList, List, Source, SourceBacklink, SourceHistoryItem, SourceImpact, SourceKind, SourceSearchItem, SourceSummary } from './types'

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
  if (key) discardDraft(key)
}

/** 草稿写 store：切换条目、换页、刷新前都还能找到 */
export function saveDraft(key: string, draft: { kind: SourceKind, title: string, body: string, origin: string, projectIds: string[] }) {
  SOURCES.drafts[key] = draft
}
export function draftOf(key: string) {
  return SOURCES.drafts[key]
}
/** 明确放弃草稿（取消、改用最新版本）：真实草稿与未保存标记一起清 */
export function discardDraft(key: string) {
  delete SOURCES.drafts[key]
  SOURCES.dirty[key] = false
}

export function markDirty(key: string) {
  SOURCES.dirty[key] = true
  if (SOURCES.save[key] === 'error' || SOURCES.save[key] === 'uncertain') SOURCES.save[key] = undefined
}

/** 结果不明的写请求：同输入沿用 stepId；输入变化先查回执，再基于真实结果提交。 */
const unresolved = new Map<string, { operationId: string, stepId: string, input: string }>()

/** 启动恢复（P1-6）：上次会话没确认的写请求装回运行态；落地的补进列表，没落地的下次保存沿用原 stepId 安全重发。 */
let restoringWrites: Promise<void> | undefined

export function restorePendingWrites() {
  restoringWrites = (async () => {
    const retained = await reconcileDomain('source', (key, result) => {
      if (!result || typeof result !== 'object' || typeof (result as Source).revision !== 'number') return
      const saved = result as Source
      applySaved(key, saved)
      if (key === 'new') moveCreatedDraft(saved.sourceId)
    })
    for (const [key, entry] of retained) unresolved.set(key, entry)
  })()
  return restoringWrites
}

function moveCreatedDraft(id: string) {
  const draft = SOURCES.drafts.new
  if (draft) {
    SOURCES.drafts[id] = draft
    SOURCES.dirty[id] = SOURCES.dirty.new ?? false
    if (SOURCES.editing === 'new' || SOURCES.dirty[id]) SOURCES.editing = id
  }
  delete SOURCES.drafts.new
  delete SOURCES.dirty.new
  delete SOURCES.save.new
  delete SOURCES.conflict.new
  replaceCreatedRoute('sources', id)
}

/** 离页弹窗选「丢弃草稿」：明确丢弃这个领域的全部草稿与未保存标记，不动未确认写请求（结果仍需对账） */
export function discardAllDrafts() {
  for (const key of Object.keys(SOURCES.drafts)) delete SOURCES.drafts[key]
  for (const key of Object.keys(SOURCES.dirty)) SOURCES.dirty[key] = false
  for (const key of Object.keys(SOURCES.save)) SOURCES.save[key] = undefined
  for (const key of Object.keys(SOURCES.conflict)) SOURCES.conflict[key] = undefined
  SOURCES.editing = null
}

/** 每次 unresolved 变化都写共享日志：刷新后启动恢复才能找回这笔未确认写请求 */
function persistUnresolved() {
  const log = new Map(Object.entries(pendingWritesLoad()))
  for (const key of [...log.keys()]) if (key.startsWith('source:')) log.delete(key)
  for (const [key, entry] of unresolved) log.set(`source:${key}`, entry)
  pendingWritesSave(log)
}

export async function saveSource(
  key: string,
  input: { kind?: SourceKind, title?: string, body?: string, origin?: string | null, projectIds?: string[] },
  expectedRevision?: number,
): Promise<Source | null> {
  await restoringWrites
  if (key === 'new' && location.pathname !== '/sources/new') return null
  if (SOURCES.save[key] === 'conflict' || SOURCES.save[key] === 'saving') return null
  SOURCES.save[key] = 'saving'
  let recoveredId: string | undefined
  try {
    let operationId = key === 'new' ? 'source.create' : 'source.revise'
    let reqInput: Record<string, unknown> = key === 'new' ? { ...input } : { sourceId: key, expectedRevision, ...input }
    let stepId = newStep()
    const pending = unresolved.get(key)
    if (pending && pending.operationId === operationId && pending.input === JSON.stringify(reqInput)) {
      stepId = pending.stepId
    } else if (pending) {
      let landed = await receipt<Source>(pending.operationId, pending.stepId)
      if (!landed && key === 'new' && pending.operationId === 'source.create') {
        landed = await invoke<Source>(pending.operationId, JSON.parse(pending.input), { stepId: pending.stepId, write: true })
      }
      unresolved.delete(key)
      persistUnresolved()
      if (landed) {
        if (key === 'new') recoveredId = landed.sourceId
        applySaved(key, landed)
        if (key === 'new' || SOURCES.current?.sourceId === landed.sourceId) SOURCES.current = landed
        reqInput = key === 'new'
          ? { sourceId: landed.sourceId, expectedRevision: landed.revision, ...input }
          : { ...reqInput, expectedRevision: landed.revision }
        if (key === 'new') operationId = 'source.revise'
      }
    }
    unresolved.set(key, { operationId, stepId, input: JSON.stringify(reqInput) })
    persistUnresolved()
    const result = await invoke<Source>(operationId, reqInput, { stepId, write: true })
    applySaved(key, result)
    delete SOURCES.excerpt[result.sourceId]
    void loadExcerpt(result.sourceId).catch(() => { /* 摘要重读失败不阻塞保存 */ })
    unresolved.delete(key)
    persistUnresolved()
    SOURCES.dirty[key] = false
    // 已发出的内容进了服务器：对应的本地草稿快照清掉（保存期间的新输入由组件重新存成新草稿）
    delete SOURCES.drafts[key]
    SOURCES.save[key] = undefined
    // 若作者在请求途中继续输入，组件会立即恢复编辑并保留新草稿
    SOURCES.editing = null
    if (key === 'new' || SOURCES.current?.sourceId === result.sourceId) SOURCES.current = result
    return result
  } catch (error) {
    if (recoveredId) {
      const pending = unresolved.get(key)
      unresolved.delete(key)
      if (pending) unresolved.set(recoveredId, pending)
      persistUnresolved()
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
  if (key === 'new') {
    SOURCES.list = [summary, ...SOURCES.list.filter(s => s.sourceId !== result.sourceId)]
  } else {
    const i = SOURCES.list.findIndex(s => s.sourceId === key)
    if (i >= 0) SOURCES.list.splice(i, 1, summary)
  }
}

async function onSaveError(key: string, error: unknown): Promise<boolean> {
  if (error instanceof ApiError && error.kind === 'conflict' && error.code !== 'operation_step_conflict') {
    unresolved.delete(key)
    persistUnresolved()
    SOURCES.save[key] = 'conflict'
    await loadConflict(key)
    return false
  }
  if (error instanceof ApiError && error.kind === 'network') {
    // 保留 unresolved 和草稿；下一次保存按输入是否变化决定原样重发或先查回执
    SOURCES.save[key] = 'uncertain'
    return false
  }
  unresolved.delete(key)
  persistUnresolved()
  SOURCES.save[key] = 'error'
  toast.error('没有保存', { description: describe(error) })
  return false
}

export async function loadConflict(sourceId: string) {
  try {
    const latest = await invoke<Source>('source.read', { sourceId })
    SOURCES.conflict[sourceId] = { revision: latest.revision, title: latest.title, body: latest.body, kind: latest.kind, origin: latest.origin, projectIds: latest.projectIds }
  } catch {
    SOURCES.conflict[sourceId] = undefined
    setTimeout(() => { if (SOURCES.save[sourceId] === 'conflict' && !SOURCES.conflict[sourceId]) void loadConflict(sourceId) }, 5000)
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
