// 本稿面板的数据：按当前稿读取依据、判断、角色、生成记录与提示词。只读，提交生成任务除外。
import { reactive } from 'vue'
import { toast } from 'vue-sonner'
import { ApiError, UncertainError, describe, invoke, onceLogged, pendingWritesLoad, pendingWritesSet, reconcileLogged } from '../api/invoke'
import type { PendingOp } from '../api/invoke'
import type { Batch, Composition, GenerationSummary, Job, Judgment, JudgmentSummary, List, PlanSummary, Prompt } from '../api/types'
import { SCENES } from '../writing/docs'

type Load<T> = { state: 'loading' | 'ready' | 'error', value?: T }
export const P = reactive({
  judgments: {} as Record<string, Load<Judgment[]>>,
  evidence: {} as Record<string, Load<{ generation: GenerationSummary, relation: string }[]>>,
  prompt: {} as Record<string, Load<Prompt | null>>,
  compositions: {} as Record<string, Load<Composition[]>>,
  plans: undefined as Load<PlanSummary[]> | undefined,
  /** 本次会话里从面板提交的出图任务，按场景分组。完整的任务列表与轮询在任务页 */
  submitted: {} as Record<string, { id: string, title: string, href: string, status: string }[]>,
  busy: false,
})

async function load<T>(bag: Record<string, Load<T>>, key: string, fn: () => Promise<T>, force = false) {
  if (!force && bag[key] && bag[key]!.state !== 'error') return
  bag[key] = { state: 'loading' }
  try { bag[key] = { state: 'ready', value: await fn() } } catch { bag[key] = { state: 'error' } }
}

export function loadJudgments(projectId: string | undefined) {
  const key = projectId ?? '-'
  return load(P.judgments, key, async () => {
    const { items } = await invoke<List<JudgmentSummary>>('judgment.list', projectId ? { projectId, limit: 50 } : { limit: 50 })
    return Promise.all(items.map(j => invoke<Judgment>('judgment.read', { judgmentId: j.judgmentId })))
  })
}

/** 这一幕某个修订关联的生成记录（准备时指向这一幕，或作者确认过来自某次生成） */
export function loadEvidence(sceneId: string, sceneRevision: number, force = false) {
  return load(P.evidence, `${sceneId}@${sceneRevision}`, async () => {
    const r = await invoke<{ items: { generation: GenerationSummary, relation: string }[] }>('generations.evidence.list', { sceneId, sceneRevision, limit: 20 })
    return r.items
  }, force)
}

export function loadPrompt(generationId: string) {
  return load(P.prompt, generationId, () => invoke<Prompt>('generations.prompt', { generationId }))
}

export function loadCompositions(projectId: string, sceneId: string, force = false) {
  return load(P.compositions, sceneId, async () => {
    const { items } = await invoke<List<{ compositionId: string }>>('composition.list', { projectId, sceneId, limit: 20 })
    return Promise.all(items.map(c => invoke<Composition>('composition.read', { compositionId: c.compositionId })))
  }, force)
}

export function loadPlans() {
  if (P.plans && P.plans.state !== 'error') return
  P.plans = { state: 'loading' }
  invoke<List<PlanSummary>>('generation.plans.list', { limit: 50 })
    .then(r => { P.plans = { state: 'ready', value: r.items } })
    .catch(() => { P.plans = { state: 'error' } })
}

/** 选中一张构图。selectionRevision 防止与其他窗口的选择互相覆盖 */
export async function selectComposition(sceneId: string, c: Composition, candidateId: string) {
  try {
    const next = await invoke<Composition>('composition.select', { compositionId: c.compositionId, candidateId, expectedSelectionRevision: c.selectionRevision }, { write: true })
    const list = P.compositions[sceneId]?.value
    if (list) list.splice(list.findIndex(x => x.compositionId === c.compositionId), 1, next)
  } catch (error) {
    toast.error('没有选上', { description: describe(error) })
    // 409（选择已被别处改过）必须强制重读：ready 缓存会短路，不 force 就一直拿旧 selectionRevision 再撞 409
    const conflict = error instanceof ApiError && error.kind === 'conflict'
    await loadCompositions(c.projectId, sceneId, conflict).then(() => {})
  }
}

/** 结果未确认的外部动作：记住 operationId/stepId/input，下次先核回执再决定重发，避免重复执行 */
let imagePending: PendingOp | undefined
/** 对照稿两段 pending 绑定完整业务意图（场景+修订+方案）：换场景/修订/方案后不复用旧 generationId，也不覆盖未确认的旧动作（P1-7） */
let draftPending: { sceneId: string, sceneRevision: number, planId: string, prepare?: PendingOp, batch?: PendingOp, generationId?: string, batchId?: string } | undefined

/** 持久化日志形状：PendingLogEntry.input 是 JSON 字符串，面板动作的完整业务意图存在 payload 里（P1-2） */
type PanelIntent =
  | { action: 'image', sceneId: string, compositionId: string, input: object }
  | { action: 'draft-prepare', sceneId: string, sceneRevision: number, planId: string, input: object }
  | { action: 'draft-batch', sceneId: string, sceneRevision: number, planId: string, generationId: string, input: object }
function intentLogKey(intent: PanelIntent): string {
  if (intent.action === 'image') return `panel:image:${intent.compositionId}`
  if (intent.action === 'draft-prepare') return `panel:draft:prepare:${intent.sceneId}`
  return `panel:draft:batch:${intent.generationId}`
}
/** 发送前持久化完整业务意图（P1-2）：在途刷新后启动恢复能找回「准备成功、批次未确认」的中间态 */
function persistIntent(intent: PanelIntent, op: PendingOp) {
  pendingWritesSet(intentLogKey(intent), { operationId: op.operationId, stepId: op.stepId, input: JSON.stringify(op.input), payload: JSON.stringify(intent) })
}

/** 启动恢复（P1-2）：把 panel 命名空间里已发出的动作装回运行态。
 *  已落地的清出日志并补记运行态（出图任务补进 P.submitted；对照稿补 generationId/batchId，绝不重发）；
 *  没回执的保留日志并装回 pending，下次点击以同一 stepId 先核回执；
 *  回执查询本身失败按 retained 处理：宁可下次再核，绝不重复提交。 */
export async function restorePendingWrites() {
  // 先取出各日志键的业务意图（只读快照）：落地条目对账后会从日志删除，意图要在那之前留住
  const intents = new Map<string, PanelIntent>()
  for (const [key, entry] of Object.entries(pendingWritesLoad())) {
    if (!key.startsWith('panel:')) continue
    const intent = parseIntent(entry.payload)
    if (intent) intents.set(key, intent)
  }
  const { landed, retained } = await reconcileLogged('panel')
  // 日志项的 input 是字符串，恢复成 PendingOp 时还原成对象（与 once 的比较/重发语义一致）
  const asPending = (key: string): PendingOp | undefined => {
    const entry = retained.get(key)
    if (!entry) return undefined
    let input: object = {}
    try { input = JSON.parse(entry.input) as object } catch { /* 损坏的输入按空对象重发不了，仍保留日志 */ }
    return { operationId: entry.operationId, stepId: entry.stepId, input }
  }
  const restore = (key: string) => {
    const intent = intents.get(key)
    if (!intent) return
    if (intent.action === 'image') { imagePending = asPending(key) }
    else if (intent.action === 'draft-prepare') {
      draftPending = { sceneId: intent.sceneId, sceneRevision: intent.sceneRevision, planId: intent.planId, prepare: asPending(key) }
    } else {
      draftPending = { sceneId: intent.sceneId, sceneRevision: intent.sceneRevision, planId: intent.planId, generationId: intent.generationId, batch: asPending(key) }
    }
  }
  for (const key of retained.keys()) restore(key)
  for (const [key, result] of landed) {
    if (draftPending && (key === `panel:draft:prepare:${draftPending.sceneId}` || key === `panel:draft:batch:${draftPending.generationId ?? '-'}`)) continue
    const intent = intents.get(key)
    if (!intent) continue
    if (intent.action === 'image') {
      const job = result as Job
      ;(P.submitted[intent.sceneId] ??= []).push({ id: job.jobId, title: job.title, href: job.href, status: job.items[0]?.status ?? 'queued' })
    } else if (intent.action === 'draft-prepare') {
      // 准备成功、批次未确认：下一次提交复用这个 generationId，绝不重复准备
      draftPending = { sceneId: intent.sceneId, sceneRevision: intent.sceneRevision, planId: intent.planId, generationId: (result as GenerationSummary).generationId }
    } else {
      // 准备与批次都已确认落地：记住 batchId，本次会话同一场景再点不再建批
      draftPending = { sceneId: intent.sceneId, sceneRevision: intent.sceneRevision, planId: intent.planId, generationId: intent.generationId, batchId: (result as Batch).batchId }
    }
  }
}
function parseIntent(raw: string | undefined): PanelIntent | undefined {
  if (!raw) return undefined
  try {
    const v = JSON.parse(raw) as PanelIntent
    if (v && typeof v === 'object' && typeof (v as { action?: unknown }).action === 'string') return v
  } catch { /* 损坏的意图按不可恢复处理 */ }
  return undefined
}

export async function submitImage(sceneId: string, c: Composition) {
  if (!c.selectedCandidateId || P.busy) return
  P.busy = true
  const input = { projectId: c.projectId, title: `${c.scene.title} · 插图`, items: [{ compositionId: c.compositionId, candidateId: c.selectedCandidateId }] }
  const intent: PanelIntent = { action: 'image', sceneId, compositionId: c.compositionId, input }
  try {
    // 持久化到共享日志（panel: 命名空间）：在途刷新后启动恢复能找回这笔出图任务（P1-2/P1-3）
    const { result: job, pending } = await onceLogged<Job>(intentLogKey(intent), imagePending, 'jobs.create', input)
    imagePending = pending
    ;(P.submitted[sceneId] ??= []).push({ id: job.jobId, title: job.title, href: job.href, status: job.items[0]?.status ?? 'queued' })
    toast('已提交出图任务', { description: '进度可在任务里查看' })
  } catch (error) {
    if (error instanceof UncertainError) {
      imagePending = error.pending
      // 未确认的请求已在日志里：把完整业务意图写进日志项，刷新后启动恢复能补记已提交的出图任务（P1-2）
      persistIntent(intent, error.pending)
      toast('出图任务结果未确认', { description: '已发出的请求还在核对，再点一次会先查记录，不会重复提交' })
    } else {
      toast.error('出图任务没有提交', { description: describe(error) })
    }
  } finally { P.busy = false }
}

/**
 * 按命名方案写一份对照稿：先为这一幕准备生成上下文，再交给方案批量执行。
 * 结果写回成候选稿要等任务完成，完整轮询放在后续阶段。
 */
export async function submitDraft(sceneId: string, plan: PlanSummary) {
  const scene = SCENES[sceneId]
  if (!scene || P.busy) return
  P.busy = true
  const prepareInput = {
    title: `${scene.title} · 对照稿`, brief: `为场景「${scene.title}」写一份对照稿。`, templateId: 'short-story',
    ...(scene.projectId ? { projectId: scene.projectId } : {}),
    manuscript: { sceneId, sceneRevision: scene.revision },
    references: [{ kind: 'scene', id: sceneId, revision: scene.revision }],
  }
  // 绑定这次的完整意图：场景、修订、方案任一不同都不复用旧 pending（旧 generationId 只属于旧场景那次提交）
  const sameIntent = draftPending?.sceneId === sceneId && draftPending.sceneRevision === scene.revision && draftPending.planId === plan.planId
  let pending = sameIntent ? draftPending : undefined
  const prepareIntent: PanelIntent = { action: 'draft-prepare', sceneId, sceneRevision: scene.revision, planId: plan.planId, input: prepareInput }
  // 已确认落地的批次绝不重复建：上一次提交经回执核实成功（含响应丢失后静默恢复）后记下了 batchId（P1-4）
  if (pending?.batchId) {
    void loadEvidence(sceneId, scene.revision, true)
    toast('已提交对照稿任务', { description: '完成后会出现在任务里，不会覆盖本稿' })
    P.busy = false
    return
  }
  try {
    // 第一步准备：未确认后重进先核回执，已落地就直接用已准备的 generationId，不重复准备。
    // 保留旧 pending 里的 batch/generationId；只有准备阶段真产生新 generation 才初始化下一阶段（P1-4）。
    const prepared = pending?.generationId
      ? { generationId: pending.generationId } as GenerationSummary
      : (await onceLogged<GenerationSummary>(intentLogKey(prepareIntent), pending?.prepare, 'generations.prepare', prepareInput)).result
    // 换新 generation 时清空旧 batch；沿用旧 generation 时保留旧 batch pending 与已确认 batchId
    const keepBatch = pending?.generationId === prepared.generationId ? pending?.batch : undefined
    const keepBatchId = pending?.generationId === prepared.generationId ? pending?.batchId : undefined
    pending = { sceneId, sceneRevision: scene.revision, planId: plan.planId, generationId: prepared.generationId, batch: keepBatch, batchId: keepBatchId }
    draftPending = pending
    // 第二步批次：只在没有批次 pending 时新建；批次未确认也按 stepId 核回执，不重复提交（P1-4）
    const batchInput = { title: `${scene.title} · 对照稿`, planId: plan.planId, planRevision: plan.revision, generationIds: [prepared.generationId] }
    const batchIntent: PanelIntent = { action: 'draft-batch', sceneId, sceneRevision: scene.revision, planId: plan.planId, generationId: prepared.generationId, input: batchInput }
    const { result: batch } = await onceLogged<Batch>(intentLogKey(batchIntent), pending.batch, 'generation.batches.create', batchInput)
    // 批次落地（含响应丢失后回执恢复）：记住 batchId，本次会话内同一场景再点不再建批
    draftPending = { sceneId, sceneRevision: scene.revision, planId: plan.planId, generationId: prepared.generationId, batchId: batch.batchId }
    void loadEvidence(sceneId, scene.revision, true)
    toast('已提交对照稿任务', { description: '完成后会出现在任务里，不会覆盖本稿' })
  } catch (error) {
    if (error instanceof UncertainError) {
      // 记录是哪一步未确认：准备记住 prepare，批次记住 batch（保留已有 generationId），下一步据此继续
      draftPending = pending?.generationId
        ? { ...pending, batch: error.pending }
        : { sceneId, sceneRevision: scene.revision, planId: plan.planId, prepare: error.pending }
      // 未确认的请求已在日志里：把完整业务意图写进日志项，刷新后启动恢复能找回这次提交（P1-2）
      persistIntent(pending?.generationId
        ? { action: 'draft-batch', sceneId, sceneRevision: scene.revision, planId: plan.planId, generationId: pending.generationId, input: error.pending.input }
        : prepareIntent, error.pending)
      toast('对照稿任务结果未确认', { description: '已发出的请求还在核对，再点一次会先查记录，不会重复提交' })
    } else {
      draftPending = undefined
      toast.error('对照稿任务没有提交', { description: describe(error) })
    }
  } finally { P.busy = false }
}

export const STATUS: Record<string, string> = {
  prepared: '已准备', queued: '排队中', running: '生成中', submitting: '提交中', submitted: '已提交',
  succeeded: '已完成', failed: '失败', uncertain: '结果未确认', unknown: '结果未确认', canceled: '已取消', partial: '部分完成',
}
export const BAD = new Set(['failed', 'uncertain', 'unknown'])
