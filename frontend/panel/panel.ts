// 本稿面板的数据：按当前稿读取依据、判断、角色、生成记录与提示词。只读，提交生成任务除外。
import { reactive } from 'vue'
import { toast } from 'vue-sonner'
import { ApiError, UncertainError, describe, invoke, loggedPending, onceLogged, pendingWritesLoad, reconcileLogged } from '../api/invoke'
import type { PendingOp } from '../api/invoke'
import type { Batch, Composition, GenerationSummary, Job, Judgment, JudgmentSummary, List, PlanSummary, Prompt } from '../api/types'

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

type DraftIntent = { sceneId: string, sceneRevision: number, planId: string, planRevision?: number }
type PanelIntent =
  | { action: 'image', sceneId: string, compositionId: string }
  | ({ action: 'draft-prepare' } & DraftIntent)
  | ({ action: 'draft-batch', generationId: string } & DraftIntent)

type DraftProgress = { prepare?: PendingOp, batch?: PendingOp, generationId?: string, batchId?: string }
const draftProgress = new Map<string, DraftProgress>()
const imagePending = new Map<string, PendingOp>()
const recoveredImages = new Set<string>()
let restoringWrites: Promise<void> | undefined

const draftIntentKey = (intent: DraftIntent) =>
  JSON.stringify([intent.sceneId, intent.sceneRevision, intent.planId, intent.planRevision])
const imageIntentKey = (compositionId: string, input: object) =>
  'panel:image:' + compositionId + ':' + JSON.stringify(input)

function parseIntent(raw: string | undefined): PanelIntent | undefined {
  if (!raw) return
  try {
    const value = JSON.parse(raw) as PanelIntent
    if (value?.sceneId && ['image', 'draft-prepare', 'draft-batch'].includes(value.action)) return value
  } catch { /* Invalid session storage entry. */ }
}

function showImageJob(sceneId: string, job: Job) {
  const jobs = P.submitted[sceneId] ??= []
  if (!jobs.some(item => item.id === job.jobId)) {
    jobs.push({ id: job.jobId, title: job.title, href: job.href, status: job.items[0]?.status ?? 'queued' })
  }
}

export function restorePendingWrites() {
  restoringWrites = (async () => {
    const entries = pendingWritesLoad()
    const { landed, retained } = await reconcileLogged('panel', true)
    for (const [key, entry] of Object.entries(entries)) {
      if (!key.startsWith('panel:')) continue
      const intent = parseIntent(entry.payload)
      if (!intent) continue
      const logged = loggedPending(key)
      if (logged?.stepId !== entry.stepId) continue
      const pending = retained.has(key) ? logged : undefined
      const result = landed.get(key)
      if (!pending && !result) continue
      if (intent.action === 'image') {
        const scope = imageIntentKey(intent.compositionId, logged.input)
        if (pending) imagePending.set(scope, pending)
        else {
          showImageJob(intent.sceneId, result as Job)
          recoveredImages.add(scope)
        }
        continue
      }
      const scope = draftIntentKey(intent)
      const progress = draftProgress.get(scope) ?? {}
      if (intent.action === 'draft-batch') {
        progress.generationId = intent.generationId
        progress.batch = pending
        progress.batchId = (result as Batch | undefined)?.batchId
      } else if (!progress.generationId) {
        progress.prepare = pending
        progress.generationId = (result as GenerationSummary | undefined)?.generationId
      }
      draftProgress.set(scope, progress)
    }
  })()
  return restoringWrites
}

export async function submitImage(sceneId: string, c: Composition) {
  if (!c.selectedCandidateId || P.busy) return
  P.busy = true
  const input = { projectId: c.projectId, title: c.scene.title + ' · 插图', items: [{ compositionId: c.compositionId, candidateId: c.selectedCandidateId }] }
  const intent: PanelIntent = { action: 'image', sceneId, compositionId: c.compositionId }
  const key = imageIntentKey(c.compositionId, input)
  try {
    await restoringWrites
    if (!recoveredImages.delete(key)) {
      const { result } = await onceLogged<Job>(key, imagePending.get(key) ?? loggedPending(key), 'jobs.create', input, JSON.stringify(intent))
      imagePending.delete(key)
      showImageJob(sceneId, result)
    }
    toast('已提交出图任务', { description: '进度可在任务里查看' })
  } catch (error) {
    if (error instanceof UncertainError) {
      imagePending.set(key, error.pending)
      toast('出图任务结果未确认', { description: '再点一次会先查记录' })
    } else {
      imagePending.delete(key)
      toast.error('出图任务没有提交', { description: describe(error) })
    }
  } finally { P.busy = false }
}

export async function submitDraft(
  scene: { sceneId: string; revision: number; title: string; projectId?: string },
  plan: PlanSummary,
) {
  if (P.busy) return
  const sceneId = scene.sceneId
  P.busy = true
  const scope: DraftIntent = { sceneId, sceneRevision: scene.revision, planId: plan.planId, planRevision: plan.revision }
  const key = draftIntentKey(scope)
  const title = scene.title + ' · 对照稿'
  const prepareInput = {
    title, brief: '为场景「' + scene.title + '」写一份对照稿。', templateId: 'short-story',
    ...(scene.projectId ? { projectId: scene.projectId } : {}),
    manuscript: { sceneId, sceneRevision: scope.sceneRevision },
    references: [{ kind: 'scene', id: sceneId, revision: scope.sceneRevision }],
  }
  let progress: DraftProgress = {}
  try {
    await restoringWrites
    progress = draftProgress.get(key) ?? draftProgress.get(draftIntentKey({ ...scope, planRevision: undefined })) ?? {}
    draftProgress.set(key, progress)
    if (!progress.batchId) {
      if (!progress.generationId) {
        const prepareKey = 'panel:draft:prepare:' + key
        const { result } = await onceLogged<GenerationSummary>(prepareKey, progress.prepare ?? loggedPending(prepareKey),
          'generations.prepare', prepareInput, JSON.stringify({ ...scope, action: 'draft-prepare' }))
        progress.generationId = result.generationId
        progress.prepare = undefined
      }
      const batchKey = 'panel:draft:batch:' + progress.generationId
      const input = { title, planId: plan.planId, planRevision: scope.planRevision, generationIds: [progress.generationId] }
      const { result } = await onceLogged<Batch>(batchKey, progress.batch ?? loggedPending(batchKey),
        'generation.batches.create', input, JSON.stringify({ ...scope, action: 'draft-batch', generationId: progress.generationId }))
      progress.batchId = result.batchId
      progress.batch = undefined
    }
    void loadEvidence(sceneId, scope.sceneRevision, true)
    toast('已提交对照稿任务', { description: '完成后会出现在任务里，不会覆盖本稿' })
  } catch (error) {
    if (error instanceof UncertainError) {
      if (progress.generationId) progress.batch = error.pending
      else progress.prepare = error.pending
      toast('对照稿任务结果未确认', { description: '再点一次会先查记录' })
    } else {
      progress.prepare = undefined
      progress.batch = undefined
      toast.error('对照稿任务没有提交', { description: describe(error) })
    }
  } finally { P.busy = false }
}

export const STATUS: Record<string, string> = {
  prepared: '已准备', queued: '排队中', running: '生成中', submitting: '提交中', submitted: '已提交',
  succeeded: '已完成', failed: '失败', uncertain: '结果未确认', unknown: '结果未确认', canceled: '已取消', partial: '部分完成',
}
export const BAD = new Set(['failed', 'uncertain', 'unknown'])
