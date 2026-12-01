// 生成定义与生成链路状态。不放进 writing/docs 的 DOCS，避免污染稿件保存与采用。
import { reactive } from 'vue'
import { ApiError, describe, invoke, newStep, receipt } from '../api/invoke'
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
  dirty: {} as Record<string, boolean>,
  save: {} as Record<string, 'saving' | 'conflict' | 'uncertain' | 'error' | undefined>,
  conflict: {} as Record<string, { revision: number } | undefined>,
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
      fresh = await invoke<GenerationResult>('generations.result.get', { resultId: id })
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

const unresolved = new Map<string, { operationId: string, stepId: string, input: string }>()

function defKey(kind: 'template' | 'requirement' | 'plan', id: string) { return `${kind}:${id}` }
function defIdField(kind: 'template' | 'requirement' | 'plan') { return kind === 'template' ? 'templateId' : kind === 'requirement' ? 'requirementId' : 'planId' }
export function markDefinitionDirty(kind: 'template' | 'requirement' | 'plan', id: string) { GENERATION.dirty[defKey(kind, id)] = true }

export async function saveDefinition(kind: 'template' | 'requirement' | 'plan', id: string, input: Record<string, unknown>, expectedRevision?: number) {
  const key = defKey(kind, id)
  const operationId = kind === 'template' ? 'templates.update' : kind === 'requirement' ? 'writing.requirements.set' : 'generation.plans.update'
  const reqInput = { [defIdField(kind)]: id, expectedRevision, ...input }
  GENERATION.save[key] = 'saving'
  let stepId = newStep()
  const pending = unresolved.get(key)
  if (pending && pending.operationId === operationId && pending.input === JSON.stringify(reqInput)) {
    // 同内容重试沿用 stepId，让后端识别为同一请求
    stepId = pending.stepId
  } else if (pending) {
    // 内容变了：先查上一笔回执，已落地就以真实结果为准，不再重发旧输入
    const landed = await receipt(pending.operationId, pending.stepId)
    unresolved.delete(key)
    if (landed) {
      GENERATION.save[key] = undefined
      GENERATION.dirty[key] = false
      return landed
    }
  }
  unresolved.set(key, { operationId, stepId, input: JSON.stringify(reqInput) })
  try {
    const result = await invoke(operationId, reqInput, { stepId, write: true })
    unresolved.delete(key)
    GENERATION.save[key] = undefined
    GENERATION.dirty[key] = false
    GENERATION.conflict[key] = undefined
    return result
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'network') {
      // 结果未确认：保留 unresolved，下一次保存先查回执
      GENERATION.save[key] = 'uncertain'
      throw error
    }
    unresolved.delete(key)
    if (error instanceof ApiError && error.status === 409) {
      GENERATION.save[key] = 'conflict'
      // 409 后用该类型的 get 读回真实最新修订号，不能拿被拒绝的 expectedRevision 当最新
      let latest = expectedRevision ?? 0
      try {
        const detail = await invoke<{ revision: number }>(
          kind === 'template' ? 'templates.get' : kind === 'requirement' ? 'writing.requirements.get' : 'generation.plans.get',
          { [defIdField(kind)]: id })
        latest = detail.revision
      } catch { /* 读不回时沿用旧值，保留我的改动仍会 409 并再提示 */ }
      GENERATION.conflict[key] = { revision: latest }
    } else {
      GENERATION.save[key] = 'error'
    }
    throw error
  }
}

export async function createDefinition(kind: 'template' | 'requirement' | 'plan', input: Record<string, unknown>) {
  const key = defKey(kind, 'new')
  const operationId = kind === 'template' ? 'templates.create' : kind === 'requirement' ? 'writing.requirements.set' : 'generation.plans.create'
  GENERATION.save[key] = 'saving'
  let stepId = newStep()
  const pending = unresolved.get(key)
  if (pending && pending.operationId === operationId && pending.input === JSON.stringify(input)) {
    stepId = pending.stepId
  } else if (pending) {
    const landed = await receipt(pending.operationId, pending.stepId)
    unresolved.delete(key)
    if (landed) {
      GENERATION.save[key] = undefined
      GENERATION.dirty[key] = false
      return landed
    }
  }
  unresolved.set(key, { operationId, stepId, input: JSON.stringify(input) })
  try {
    const result = await invoke(operationId, input, { stepId, write: true })
    unresolved.delete(key)
    GENERATION.save[key] = undefined
    GENERATION.dirty[key] = false
    return result
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'network') {
      GENERATION.save[key] = 'uncertain'
      throw error
    }
    unresolved.delete(key)
    GENERATION.save[key] = 'error'
    throw error
  }
}
