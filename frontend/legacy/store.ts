// 旧页面承接状态。不放进 writing/docs 的 DOCS，避免污染稿件保存与采用。
import { reactive } from 'vue'
import { describe, invoke } from '../api/invoke'
import type { BranchDetail, BranchSummary, CompositionDetail, CompositionSummary, EventDetail, EventSummary, JudgmentDetail, JudgmentSummary, List, MediaDetail, MediaSummary, NarrativeDetail, NarrativeSummary } from './types'

export const LEGACY = reactive({
  judgments: [] as JudgmentSummary[],
  judgmentsState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  judgmentsError: '' as string,
  events: [] as EventSummary[],
  eventsState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  eventsError: '' as string,
  narratives: [] as NarrativeSummary[],
  narrativesState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  narrativesError: '' as string,
  branches: [] as BranchSummary[],
  branchesState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  branchesError: '' as string,
  media: [] as MediaSummary[],
  mediaState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  mediaError: '' as string,
  compositions: [] as CompositionSummary[],
  compositionsState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  compositionsError: '' as string,
  detail: null as unknown | null,
  detailState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  detailError: '' as string,
  /** 旧页面列表的键盘选中行：'${kind}:${id}'，六类共存不冲突 */
  selected: null as string | null,
})

export type LegacyKind = 'judgment' | 'event' | 'narrative' | 'branch' | 'media' | 'composition'
/** 六类旧页面的集合基址：鼠标与键盘共用这一个映射，不各自维护（P2-2） */
export const LEGACY_BASE: Record<LegacyKind, string> = { judgment: '/judgments', event: '/events', narrative: '/narratives', branch: '/branches', media: '/media', composition: '/compositions' }
/** 唯一的旧页面 URL 构造函数：scope（讲述 sceneId、构图 projectId）与搜索词 q 由它统一贯通，
 *  鼠标点击、Enter 进详情、Esc 回集合走同一出处，键盘路径不再丢参（P2-2）。 */
export function legacyHref(kind: LegacyKind, id?: string, scope?: { sceneId?: string, projectId?: string, q?: string }): string {
  const params = new URLSearchParams()
  if (scope?.sceneId) params.set('sceneId', scope.sceneId)
  if (scope?.projectId) params.set('projectId', scope.projectId)
  if (scope?.q) params.set('q', scope.q)
  const base = LEGACY_BASE[kind]
  return id === undefined
    ? `${base}${params.size ? `?${params}` : ''}`
    : `${base}/${encodeURIComponent(id)}${params.size ? `?${params}` : ''}`
}

let listSeq = 0
let detailSeq = 0

async function readAll<T>(operationId: string, input: Record<string, unknown> = {}): Promise<T[]> {
  const out: T[] = []
  for (let offset = 0; ; offset += 50) {
    const page = await invoke<List<T>>(operationId, { limit: 50, offset, ...input })
    out.push(...page.items)
    if (page.items.length < 50) return out
  }
}

export async function loadJudgments(force = false) {
  if (!force && LEGACY.judgmentsState === 'loading') return
  const mine = ++listSeq
  LEGACY.judgmentsState = 'loading'
  LEGACY.judgmentsError = ''
  try {
    LEGACY.judgments = await readAll<JudgmentSummary>('judgment.list')
    LEGACY.judgmentsState = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    LEGACY.judgmentsState = 'error'
    LEGACY.judgmentsError = describe(error)
    throw error
  }
}

export async function loadEvents(force = false) {
  if (!force && LEGACY.eventsState === 'loading') return
  const mine = ++listSeq
  LEGACY.eventsState = 'loading'
  LEGACY.eventsError = ''
  try {
    LEGACY.events = await readAll<EventSummary>('event.list')
    LEGACY.eventsState = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    LEGACY.eventsState = 'error'
    LEGACY.eventsError = describe(error)
    throw error
  }
}

export async function loadNarratives(force = false, sceneId?: string) {
  if (!force && LEGACY.narrativesState === 'loading') return
  const mine = ++listSeq
  LEGACY.narrativesState = 'loading'
  LEGACY.narrativesError = ''
  try {
    if (!sceneId) {
      LEGACY.narratives = []
      LEGACY.narrativesState = 'ready'
      return
    }
    LEGACY.narratives = await readAll<NarrativeSummary>('narrative.list', { sceneId })
    LEGACY.narrativesState = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    LEGACY.narrativesState = 'error'
    LEGACY.narrativesError = describe(error)
    throw error
  }
}

export async function loadBranches(force = false) {
  if (!force && LEGACY.branchesState === 'loading') return
  const mine = ++listSeq
  LEGACY.branchesState = 'loading'
  LEGACY.branchesError = ''
  try {
    LEGACY.branches = await readAll<BranchSummary>('branch.list')
    LEGACY.branchesState = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    LEGACY.branchesState = 'error'
    LEGACY.branchesError = describe(error)
    throw error
  }
}

export async function loadMedia(force = false) {
  if (!force && LEGACY.mediaState === 'loading') return
  const mine = ++listSeq
  LEGACY.mediaState = 'loading'
  LEGACY.mediaError = ''
  try {
    LEGACY.media = await readAll<MediaSummary>('media.list')
    LEGACY.mediaState = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    LEGACY.mediaState = 'error'
    LEGACY.mediaError = describe(error)
    throw error
  }
}

export async function loadCompositions(force = false, projectId?: string) {
  if (!force && LEGACY.compositionsState === 'loading') return
  const mine = ++listSeq
  LEGACY.compositionsState = 'loading'
  LEGACY.compositionsError = ''
  try {
    if (!projectId) {
      LEGACY.compositions = []
      LEGACY.compositionsState = 'ready'
      return
    }
    LEGACY.compositions = await readAll<CompositionSummary>('composition.list', { projectId })
    LEGACY.compositionsState = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    LEGACY.compositionsState = 'error'
    LEGACY.compositionsError = describe(error)
    throw error
  }
}

export async function loadLegacyDetail(kind: 'judgment' | 'event' | 'narrative' | 'branch' | 'media' | 'composition', id: string, revision?: number) {
  const mine = ++detailSeq
  LEGACY.detailState = 'loading'
  LEGACY.detailError = ''
  LEGACY.detail = null
  // 结果先放局部变量，序号通过后才写当前详情：迟到的响应不能替换作者正在看的对象
  try {
    let fresh: unknown
    if (kind === 'judgment') {
      fresh = await invoke<JudgmentDetail>('judgment.read', { judgmentId: id, ...(revision !== undefined ? { revision } : {}) })
    } else if (kind === 'event') {
      fresh = await invoke<EventDetail>('event.read', { eventId: id, ...(revision !== undefined ? { revision } : {}) })
    } else if (kind === 'narrative') {
      fresh = await invoke<NarrativeDetail>('narrative.read', { narrativeId: id, ...(revision !== undefined ? { revision } : {}) })
    } else if (kind === 'branch') {
      fresh = await invoke<BranchDetail>('branch.read', { branchId: id, ...(revision !== undefined ? { revision } : {}) })
    } else if (kind === 'media') {
      fresh = await invoke<MediaDetail>('media.read', { mediaId: id })
    } else {
      fresh = await invoke<CompositionDetail>('composition.read', { compositionId: id })
    }
    if (mine !== detailSeq) return
    LEGACY.detail = fresh
    LEGACY.detailState = 'ready'
  } catch (error) {
    if (mine !== detailSeq) return
    LEGACY.detailState = 'error'
    LEGACY.detailError = describe(error)
    throw error
  }
}
