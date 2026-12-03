// 生成定义与生成链路状态。不放进 writing/docs 的 DOCS，避免污染稿件保存与采用。
import { reactive } from 'vue'
import { toast } from 'vue-sonner'
import { ApiError, describe, invoke, newStep, pendingWritesDelete, pendingWritesSet, receipt, reconcileDomain } from '../api/invoke'
import { parsePath, replaceCreatedRoute } from '../router'
import type { GenerationDetail, GenerationListItem, GenerationPrompt, GenerationResult, List, PlanDetail, PlanSummary, RequirementDetail, RequirementSummary, TemplateDetail, TemplateSummary } from './types'

export const GENERATION = reactive({
  templates: [] as TemplateSummary[],
  templatesState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  templatesError: '' as string,
  requirements: [] as RequirementSummary[],
  requirementsState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  requirementsError: '' as string,
  plans: [] as PlanSummary[],
  plansState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  plansError: '' as string,
  generations: [] as GenerationListItem[],
  generationsState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  generationsError: '' as string,
  detail: null as unknown | null,
  detailState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  detailError: '' as string,
  /** 编辑状态：dirty 有未保存改动；save 记录最近一次保存结果；conflict 保留 409 时读到的最新修订 */
  /** 编辑状态：dirty 有未保存改动；save 记录最近一次保存结果；conflict 保留 409 时读到的最新修订 */
  dirty: reactive({} as Record<string, boolean>),
  save: reactive({} as Record<string, 'saving' | 'conflict' | 'uncertain' | 'error' | undefined>),
  conflict: reactive({} as Record<string, { revision: number } | undefined>),
  /** 各定义的服务端修订基线：保存成功只推进这里的修订号，不覆盖作者草稿 */
  revisions: reactive({} as Record<string, number>),
  /** 草稿按定义 key 存这里，离开页面后再回来（含浏览器重开前的离页提示判断）不丢 */
  drafts: reactive({} as Record<string, Record<string, unknown>>),
  /** 各集合的键盘选中行：任务/生成记录用 href，三类定义用 '${kind}:${id}'，统一放在这里 */
  selected: null as string | null,
})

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

export async function loadTemplates(force = false) {
  if (!force && GENERATION.templatesState === 'loading') return
  const mine = ++listSeq
  GENERATION.templatesState = 'loading'
  GENERATION.templatesError = ''
  try {
    GENERATION.templates = await readAll<TemplateSummary>('templates.list')
    GENERATION.templatesState = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    GENERATION.templatesState = 'error'
    GENERATION.templatesError = describe(error)
    throw error
  }
}

export async function loadRequirements(force = false) {
  if (!force && GENERATION.requirementsState === 'loading') return
  const mine = ++listSeq
  GENERATION.requirementsState = 'loading'
  GENERATION.requirementsError = ''
  try {
    GENERATION.requirements = await readAll<RequirementSummary>('writing.requirements.list')
    GENERATION.requirementsState = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    GENERATION.requirementsState = 'error'
    GENERATION.requirementsError = describe(error)
    throw error
  }
}

export async function loadPlans(force = false) {
  if (!force && GENERATION.plansState === 'loading') return
  const mine = ++listSeq
  GENERATION.plansState = 'loading'
  GENERATION.plansError = ''
  try {
    GENERATION.plans = await readAll<PlanSummary>('generation.plans.list')
    GENERATION.plansState = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    GENERATION.plansState = 'error'
    GENERATION.plansError = describe(error)
    throw error
  }
}

export async function loadGenerations(force = false) {
  if (!force && GENERATION.generationsState === 'loading') return
  const mine = ++listSeq
  GENERATION.generationsState = 'loading'
  GENERATION.generationsError = ''
  try {
    GENERATION.generations = await readAll<GenerationListItem>('generations.list')
    GENERATION.generationsState = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    GENERATION.generationsState = 'error'
    GENERATION.generationsError = describe(error)
    throw error
  }
}

export async function loadGenerationDetail(kind: 'generation' | 'prompt' | 'result' | 'template' | 'requirement' | 'plan', id: string, revision?: number) {
  const mine = ++detailSeq
  GENERATION.detailState = 'loading'
  GENERATION.detailError = ''
  GENERATION.detail = null
  // 结果先放局部变量，序号与目标核对通过后才写当前详情：迟到的响应不能替换作者正在看的对象
  try {
    let fresh: unknown
    if (kind === 'generation') {
      fresh = await invoke<GenerationDetail>('generations.get', { generationId: id })
    } else if (kind === 'prompt') {
      fresh = await invoke<GenerationPrompt>('generations.prompt', { generationId: id })
    } else if (kind === 'result') {
      // 结果地址 /generations/:id/result 的段是 generationId（与后端 result.href 一致）；
      // 先读生成记录拿真实 resultId，再读结果，绝不能把 generationId 直接当 resultId 用
      const generation = await invoke<GenerationDetail>('generations.get', { generationId: id })
      const resultId = generation.result?.resultId
      if (!resultId) throw new ApiError('missing', 404, 'generation_result_not_found', '这次生成还没有结果。')
      fresh = await invoke<GenerationResult>('generations.result.get', { resultId })
    } else if (kind === 'template') {
      fresh = await invoke<TemplateDetail>('templates.get', { templateId: id, ...(revision !== undefined ? { revision } : {}) })
    } else if (kind === 'requirement') {
      fresh = await invoke<RequirementDetail>('writing.requirements.get', { requirementId: id, ...(revision !== undefined ? { revision } : {}) })
    } else {
      fresh = await invoke<PlanDetail>('generation.plans.get', { planId: id, ...(revision !== undefined ? { revision } : {}) })
    }
    if (mine !== detailSeq) return
    GENERATION.detail = fresh
    GENERATION.detailState = 'ready'
  } catch (error) {
    if (mine !== detailSeq) return
    GENERATION.detailState = 'error'
    GENERATION.detailError = describe(error)
    throw error
  }
}

type DefKind = 'template' | 'requirement' | 'plan'
type DefDetail = TemplateDetail | RequirementDetail | PlanDetail

export function defKey(kind: DefKind, id: string) { return `${kind}:${id}` }
function defIdField(kind: DefKind) { return kind === 'template' ? 'templateId' : kind === 'requirement' ? 'requirementId' : 'planId' }
function defGetOperation(kind: DefKind) { return kind === 'template' ? 'templates.get' : kind === 'requirement' ? 'writing.requirements.get' : 'generation.plans.get' }
function defUpdateOperation(kind: DefKind) { return kind === 'template' ? 'templates.update' : kind === 'requirement' ? 'writing.requirements.set' : 'generation.plans.update' }
function defCreateOperation(kind: DefKind) { return kind === 'template' ? 'templates.create' : kind === 'requirement' ? 'writing.requirements.set' : 'generation.plans.create' }

/** 结果不明的写请求：同输入沿用 stepId；输入变化先查上一笔回执，落地就以真实结果推进基线，再提交当前草稿 */
const unresolved = new Map<string, { operationId: string, stepId: string, input: string }>()

/** 增删持久化：只动 `generation:${key}` 这一条，绝不整表重建（其他领域可能同时持有未确认请求） */
function persistUnresolvedKey(key: string) {
  const entry = unresolved.get(key)
  if (entry) pendingWritesSet(`generation:${key}`, entry)
  else pendingWritesDelete(`generation:${key}`)
}

/** 启动恢复（P1-2）：上次会话没确认的定义写请求装回运行态；落地的推进基线，没落地的下次保存沿用原 stepId。 */
const collections = { template: 'templates', requirement: 'writing-requirements', plan: 'generation-plans' }
let restoringWrites: Promise<void> | undefined

export function restorePendingWrites() {
  restoringWrites = (async () => {
    const retained = await reconcileDomain('generation', (key, result) => {
      const kind = key.split(':')[0] as DefKind
      if (!result || typeof result !== 'object' || typeof (result as DefDetail).revision !== 'number') return
      const detail = result as DefDetail
      advanceBaseline(kind, detail)
      if (key !== defKey(kind, 'new')) return
      const id = String((detail as unknown as Record<string, unknown>)[defIdField(kind)] ?? '')
      if (!id) return
      const draft = definitionDraft(kind, 'new')
      if (draft) {
        saveDefinitionDraft(kind, id, { ...draft, baseline: detail.revision })
        markDefinitionDirty(kind, id)
      }
      discardDefinitionDraft(kind, 'new')
      replaceCreatedRoute(collections[kind], id)
    })
    for (const [key, entry] of retained) unresolved.set(key, entry)
  })()
  return restoringWrites
}

/** 离页弹窗选「丢弃草稿」：明确丢弃这个领域的全部草稿与未保存标记，不动未确认写请求（结果仍需对账） */
export function discardAllDrafts() {
  for (const key of Object.keys(GENERATION.drafts)) delete GENERATION.drafts[key]
  for (const key of Object.keys(GENERATION.dirty)) GENERATION.dirty[key] = false
  for (const key of Object.keys(GENERATION.save)) GENERATION.save[key] = undefined
  for (const key of Object.keys(GENERATION.conflict)) GENERATION.conflict[key] = undefined
}

export const hasUnsaved = () => Object.values(GENERATION.dirty).some(Boolean)
  || Object.values(GENERATION.save).some(state => state === 'uncertain' || state === 'saving')

/** 草稿写 store：切换条目、换页、刷新前都还能找到；离页保护只看 dirty/save，不用扫草稿 */
export function saveDefinitionDraft(kind: DefKind, id: string, draft: Record<string, unknown>) {
  GENERATION.drafts[defKey(kind, id)] = draft
}
export function definitionDraft<T>(kind: DefKind, id: string): T | undefined {
  return GENERATION.drafts[defKey(kind, id)] as T | undefined
}
/** 明确放弃草稿（取消、改用最新版本）：真实草稿与未保存标记一起清 */
export function discardDefinitionDraft(kind: DefKind, id: string) {
  const key = defKey(kind, id)
  delete GENERATION.drafts[key]
  GENERATION.dirty[key] = false
  if (GENERATION.save[key] !== 'saving') GENERATION.save[key] = undefined
  GENERATION.conflict[key] = undefined
}

export function markDefinitionDirty(kind: DefKind, id: string) {
  const key = defKey(kind, id)
  GENERATION.dirty[key] = true
  if (GENERATION.save[key] === 'error' || GENERATION.save[key] === 'uncertain') GENERATION.save[key] = undefined
}

/** 保存成功（或直接拿到回执）后推进服务端基线：列表与详情只更新修订号，不覆盖草稿 */
function advanceBaseline(kind: DefKind, detail: DefDetail) {
  const id = String((detail as unknown as Record<string, unknown>)[defIdField(kind)] ?? '')
  if (!id || typeof detail.revision !== 'number') return
  GENERATION.revisions[defKey(kind, id)] = detail.revision
  const list = kind === 'template' ? GENERATION.templates : kind === 'requirement' ? GENERATION.requirements : GENERATION.plans
  const i = list.findIndex(x => String((x as unknown as Record<string, unknown>)[defIdField(kind)]) === id)
  if (i >= 0) Object.assign(list[i]!, { title: detail.title, revision: detail.revision })
  else list.unshift({ ...({ templateId: id, requirementId: id, planId: id } as object), title: detail.title, revision: detail.revision, href: (detail as { href?: string }).href ?? '' } as never)
  const cur = GENERATION.detail as Record<string, unknown> | null
  if (cur && cur[defIdField(kind)] === id) {
    Object.assign(cur, { title: detail.title, revision: detail.revision })
  }
}

export async function saveDefinition(kind: DefKind, id: string, input: Record<string, unknown>, expectedRevision?: number): Promise<DefDetail | null> {
  await restoringWrites
  const key = defKey(kind, id)
  if (GENERATION.save[key] === 'saving') return null
  GENERATION.save[key] = 'saving'
  // 回执核对、请求组装、发送都纳入同一个 try：任何失败路径都必须离开 saving
  try {
    const operationId = defUpdateOperation(kind)
    let reqInput: Record<string, unknown> = { [defIdField(kind)]: id, expectedRevision, ...input }
    let stepId = newStep()
    const pending = unresolved.get(key)
    if (pending && pending.operationId === operationId && pending.input === JSON.stringify(reqInput)) {
      // 同内容重试沿用 stepId，让后端识别为同一请求
      stepId = pending.stepId
    } else if (pending) {
      // 内容变了：上一笔回执只确认上一笔。落地就推进基线，再以真实修订提交当前草稿；
      // 绝不能用旧回执宣布当前草稿已保存。查询本身失败（网络/5xx）抛出去按「结果未确认」处理，绝不能盲发。
      const landed = await receipt<DefDetail>(pending.operationId, pending.stepId)
      if (landed) {
        advanceBaseline(kind, landed)
        unresolved.delete(key)
        persistUnresolvedKey(key)
        reqInput = { ...reqInput, expectedRevision: landed.revision }
      }
      // 没有回执（null）：上一笔没落地，可安全丢弃；当前输入全新发送
    }
    unresolved.set(key, { operationId, stepId, input: JSON.stringify(reqInput) })
    persistUnresolvedKey(key)
    const result = await invoke<DefDetail>(operationId, reqInput, { stepId, write: true })
    unresolved.delete(key)
    persistUnresolvedKey(key)
    advanceBaseline(kind, result)
    GENERATION.save[key] = undefined
    GENERATION.dirty[key] = false
    GENERATION.conflict[key] = undefined
    return result
  } catch (error) {
    await onDefSaveError(kind, id, key, expectedRevision, error)
    return null
  }
}
export async function createDefinition(kind: DefKind, input: Record<string, unknown>): Promise<{ detail: DefDetail, revised: boolean } | null> {
  await restoringWrites
  const route = parsePath(location.pathname)
  if (route.head !== collections[kind] || route.id !== 'new') return null
  const key = defKey(kind, 'new')
  if (GENERATION.save[key] === 'saving') return null
  GENERATION.dirty[key] = true
  GENERATION.save[key] = 'saving'
  // 本次调用恢复出的真实 ID 只放局部变量：成功/失败分支都只用 landedId，
  // 绝不从全局 revisions 反推（可能拿到同类型的另一条定义，把草稿迁过去，P1-1）
  let landedId = ''
  let landedRevision: number | undefined
  try {
    const createOp = defCreateOperation(kind)
    let operationId = createOp
    let reqInput: Record<string, unknown> = { ...input }
    let stepId = newStep()
    const pending = unresolved.get(key)
    if (pending && pending.operationId === createOp && pending.input === JSON.stringify(reqInput)) {
      stepId = pending.stepId
    } else if (pending) {
      // 上一笔是创建：旧回执只确认旧请求，不能直接当当前输入的创建结果（P1-3）；
      // 恢复真实 ID 后一律改用修订提交。查询本身失败（网络/5xx）抛出去按「结果未确认」处理，绝不能退回盲创建（P1-9）。
      let landed = await receipt<DefDetail>(pending.operationId, pending.stepId)
      const pendingInput = JSON.parse(pending.input) as Record<string, unknown>
      if (!landed && pending.operationId === createOp && !pendingInput[defIdField(kind)]) {
        landed = await invoke<DefDetail>(pending.operationId, pendingInput, { stepId: pending.stepId, write: true })
      }
      if (landed) {
        advanceBaseline(kind, landed)
        unresolved.delete(key)
        persistUnresolvedKey(key)
        landedId = String((landed as unknown as Record<string, unknown>)[defIdField(kind)] ?? '')
        landedRevision = landed.revision
        operationId = defUpdateOperation(kind)
        reqInput = { [defIdField(kind)]: landedId, expectedRevision: landed.revision, ...input }
      }
      // 没有回执（null）：创建没落地，可安全以当前输入重新创建
    }
    unresolved.set(key, { operationId, stepId, input: JSON.stringify(reqInput) })
    persistUnresolvedKey(key)
    const result = await invoke<DefDetail>(operationId, reqInput, { stepId, write: true })
    unresolved.delete(key)
    persistUnresolvedKey(key)
    advanceBaseline(kind, result)
    GENERATION.save[key] = undefined
    GENERATION.dirty[key] = false
    return { detail: result, revised: !!landedId }
  } catch (error) {
    // 一旦确认创建成功，创建身份就永久结束（P1-5）：无论后续修订是未确认还是确定失败，
    // 真实 ID 都交给调用方迁移页面身份与草稿；在真实 ID 下继续修订、展示冲突或报错，绝不退回重新创建。
    if (landedId) {
      // 身份迁移必须整体进行（P2-10）：unresolved、持久化日志键、save/dirty/draft 一起从 kind:new 迁到真实 ID，
      // 不能只扔给调用方搬草稿——否则未确认修订留在旧键下（无人重发）且新条目连「结果未确认」状态都没有。
      const newKey = defKey(kind, landedId)
      const entry = unresolved.get(key)
      unresolved.delete(key)
      persistUnresolvedKey(key)
      GENERATION.save[key] = undefined
      GENERATION.dirty[key] = false
      const migrated: Record<string, unknown> = { landedId, revised: true, baseline: landedRevision }
      if (error instanceof ApiError && error.kind === 'conflict') {
        // 确定被拒的修订不回发：真实 ID 槽置冲突态，unresolved 不迁
        GENERATION.save[newKey] = 'conflict'
        let latest = landedRevision ?? 0
        try {
          const detail = await invoke<DefDetail>(defGetOperation(kind), { [defIdField(kind)]: landedId })
          latest = detail.revision
        } catch { /* 读不回时沿用旧值，保留我的改动仍会 409 并再提示 */ }
        GENERATION.conflict[newKey] = { revision: latest }
      } else if (error instanceof ApiError && error.kind === 'network') {
        // 修订结果未确认：unresolved 迁到真实 ID（下次在新条目保存沿用原 stepId 先核回执），
        // 真实 ID 槽保留 uncertain——离页守卫据此拦截，新条目继续提示「结果未确认」
        if (entry) { unresolved.set(newKey, entry); persistUnresolvedKey(newKey) }
        GENERATION.save[newKey] = 'uncertain'
      } else {
        GENERATION.save[newKey] = 'error'
      }
      throw Object.assign(error as Error, migrated)
    }
    if (error instanceof ApiError && error.kind === 'network') {
      // 结果未确认（还没确认创建成功）：保留创建 pending，下一次保存先查回执，绝不退回盲创建（P1-9）
      GENERATION.save[key] = 'uncertain'
      return null
    }
    unresolved.delete(key)
    persistUnresolvedKey(key)
    GENERATION.save[key] = 'error'
    toast.error('没有保存', { description: describe(error) })
    return null
  }
}

async function onDefSaveError(kind: DefKind, id: string, key: string, expectedRevision: number | undefined, error: unknown) {
  if (error instanceof ApiError && error.kind === 'network') {
    // 结果未确认：保留 unresolved，下一次保存先查回执
    GENERATION.save[key] = 'uncertain'
    return
  }
  unresolved.delete(key)
  persistUnresolvedKey(key)
  if (error instanceof ApiError && error.kind === 'conflict' && error.code !== 'operation_step_conflict') {
    GENERATION.save[key] = 'conflict'
    // 409 后用该类型的 get 读回真实最新修订号，不能拿被拒绝的 expectedRevision 当最新
    let latest = expectedRevision ?? 0
    try {
      const detail = await invoke<DefDetail>(defGetOperation(kind), { [defIdField(kind)]: id })
      latest = detail.revision
    } catch { /* 读不回时沿用旧值，保留我的改动仍会 409 并再提示 */ }
    GENERATION.conflict[key] = { revision: latest }
    return
  }
  GENERATION.save[key] = 'error'
  toast.error('没有保存', { description: describe(error) })
}
