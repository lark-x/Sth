// 本稿面板的数据：按当前稿读取依据、判断、角色、生成记录与提示词。只读，提交生成任务除外。
import { reactive } from 'vue'
import { toast } from 'vue-sonner'
import { describe, invoke, newStep } from '../api/invoke'
import type { Batch, Composition, GenerationSummary, Job, Judgment, JudgmentSummary, List, PlanSummary, Prompt } from '../api/types'
import { SCENES } from '../writing/docs'

type Load<T> = { state: 'loading' | 'ready' | 'error', value?: T }
export const P = reactive({
  judgments: {} as Record<string, Load<Judgment[]>>,
  evidence: {} as Record<string, Load<{ generation: GenerationSummary, relation: string }[]>>,
  prompt: {} as Record<string, Load<Prompt | null>>,
  compositions: {} as Record<string, Load<Composition[]>>,
  plans: undefined as Load<PlanSummary[]> | undefined,
  /** 本次会话里从面板提交的任务，按场景分组 */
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

export function loadCompositions(projectId: string, sceneId: string) {
  return load(P.compositions, sceneId, async () => {
    const { items } = await invoke<List<{ compositionId: string }>>('composition.list', { projectId, sceneId, limit: 20 })
    return Promise.all(items.map(c => invoke<Composition>('composition.read', { compositionId: c.compositionId })))
  })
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
    void loadCompositions(c.projectId, sceneId).then(() => {})
  }
}

export async function submitImage(sceneId: string, c: Composition) {
  if (!c.selectedCandidateId || P.busy) return
  P.busy = true
  try {
    const job = await invoke<Job>('jobs.create', { projectId: c.projectId, title: `${c.scene.title} · 插图`, items: [{ compositionId: c.compositionId, candidateId: c.selectedCandidateId }] }, { stepId: newStep(), write: true })
    ;(P.submitted[sceneId] ??= []).push({ id: job.jobId, title: job.title, href: job.href, status: job.items[0]?.status ?? 'queued' })
    toast('已提交出图任务', { description: '进度可在任务里查看' })
  } catch (error) {
    toast.error('出图任务没有提交', { description: describe(error) })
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
  try {
    const prepared = await invoke<GenerationSummary>('generations.prepare', {
      title: `${scene.title} · 对照稿`, brief: `为场景「${scene.title}」写一份对照稿。`, templateId: 'short-story',
      ...(scene.projectId ? { projectId: scene.projectId } : {}),
      manuscript: { sceneId, sceneRevision: scene.revision },
      references: [{ kind: 'scene', id: sceneId, revision: scene.revision }],
    }, { stepId: newStep(), write: true })
    const batch = await invoke<Batch>('generation.batches.create', { title: `${scene.title} · 对照稿`, planId: plan.planId, planRevision: plan.revision, generationIds: [prepared.generationId] }, { stepId: newStep(), write: true })
    ;(P.submitted[sceneId] ??= []).push({ id: batch.batchId, title: batch.title, href: batch.href, status: batch.status })
    void loadEvidence(sceneId, scene.revision, true)
    toast('已提交对照稿任务', { description: '完成后会出现在任务里，不会覆盖本稿' })
  } catch (error) {
    toast.error('对照稿任务没有提交', { description: describe(error) })
  } finally { P.busy = false }
}

export const STATUS: Record<string, string> = {
  prepared: '已准备', queued: '排队中', running: '生成中', submitting: '提交中', submitted: '已提交',
  succeeded: '已完成', failed: '失败', uncertain: '结果未确认', unknown: '结果未确认', canceled: '已取消', partial: '部分完成',
}
export const BAD = new Set(['failed', 'uncertain', 'unknown'])
