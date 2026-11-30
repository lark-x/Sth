// 资料领域状态与动作。不放进 writing/docs 的 DOCS，避免污染稿件保存与采用。
import { reactive } from 'vue'
import { toast } from 'vue-sonner'
import { ApiError, describe, invoke, newStep } from '../api/invoke'
import type { ImpactList, List, Source, SourceBacklink, SourceHistoryItem, SourceImpact, SourceKind, SourceSearchItem, SourceSummary } from './types'

export const SOURCES = reactive({
  list: [] as SourceSummary[],
  state: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  error: '' as string,
  kind: undefined as SourceKind | undefined,
  projectId: undefined as string | undefined,
  query: '' as string,
  current: null as Source | null,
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
  excerpt: {} as Record<string, string>,
})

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
  SOURCES.state = 'loading'
  SOURCES.error = ''
  SOURCES.kind = options.kind
  SOURCES.projectId = options.projectId
  SOURCES.query = options.q ?? ''
  try {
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
      SOURCES.list = out.map(({ matches: _matches, ...s }) => s)
    } else {
      SOURCES.list = await readAll({ kind: SOURCES.kind, projectId: SOURCES.projectId })
    }
    SOURCES.state = 'ready'
  } catch (error) {
    SOURCES.state = 'error'
    SOURCES.error = describe(error)
    throw error
  }
}

export async function loadSource(sourceId: string, revision?: number) {
  SOURCES.detailState = 'loading'
  SOURCES.detailError = ''
  // 打开另一份资料或历史快照时复位编辑状态，避免上一次的编辑残留挡住按钮
  if (SOURCES.editing !== null && SOURCES.editing !== sourceId) SOURCES.editing = null
  try {
    const input: Record<string, unknown> = { sourceId }
    if (revision !== undefined) input.revision = revision
    SOURCES.current = await invoke<Source>('source.read', input)
    SOURCES.detailState = 'ready'
    return SOURCES.current
  } catch (error) {
    SOURCES.detailState = 'error'
    SOURCES.detailError = describe(error)
    throw error
  }
}

/** 按需读取可见条目的摘要。失败时静默，列表仍显示标题。 */
export async function loadExcerpt(sourceId: string) {
  if (SOURCES.excerpt[sourceId]) return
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

export function cancelEdit() {
  SOURCES.editing = null
}

export function markDirty(key: string) {
  SOURCES.dirty[key] = true
  if (SOURCES.save[key] === 'error' || SOURCES.save[key] === 'uncertain') SOURCES.save[key] = undefined
}

export async function saveSource(
  key: string,
  input: { kind?: SourceKind, title?: string, body?: string, origin?: string | null, projectIds?: string[] },
  expectedRevision?: number,
): Promise<Source | null> {
  if (SOURCES.save[key] === 'conflict') return null
  const stepId = newStep()
  SOURCES.save[key] = 'saving'
  try {
    let result: Source
    if (key === 'new') {
      result = await invoke<Source>('source.create', input, { stepId, write: true })
    } else {
      result = await invoke<Source>('source.revise', { sourceId: key, expectedRevision, ...input }, { stepId, write: true })
    }
    applySaved(key, result)
    SOURCES.dirty[key] = false
    SOURCES.save[key] = undefined
    // 保存成功后回到只读视图；新建与已有资料一致
    SOURCES.editing = null
    if (SOURCES.current?.sourceId === result.sourceId) SOURCES.current = result
    return result
  } catch (error) {
    await onSaveError(key, error)
    return null
  }
}

function applySaved(key: string, result: Source) {
  if (!result || typeof result.revision !== 'number') throw new ApiError('network', 0, 'truncated', '网络没有响应')
  const summary: SourceSummary = { sourceId: result.sourceId, revision: result.revision, kind: result.kind, title: result.title, href: result.href, projectIds: result.projectIds, origin: result.origin }
  if (key === 'new') {
    SOURCES.list = [summary, ...SOURCES.list]
  } else {
    const i = SOURCES.list.findIndex(s => s.sourceId === key)
    if (i >= 0) SOURCES.list.splice(i, 1, summary)
  }
}

async function onSaveError(key: string, error: unknown): Promise<boolean> {
  if (error instanceof ApiError && error.kind === 'conflict' && error.code !== 'operation_step_conflict') {
    SOURCES.save[key] = 'conflict'
    await loadConflict(key)
    return false
  }
  if (error instanceof ApiError && error.kind === 'network') {
    SOURCES.save[key] = 'uncertain'
    setTimeout(() => { if (SOURCES.save[key] === 'uncertain') SOURCES.save[key] = undefined }, 5000)
    return false
  }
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
  SOURCES.save[sourceId] = undefined
  SOURCES.dirty[sourceId] = false
}

export const KIND_LABEL: Record<SourceKind, string> = { setting: '设定', inspiration: '灵感', excerpt: '摘录' }
