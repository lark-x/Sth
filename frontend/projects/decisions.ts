import { reactive } from 'vue'
import { ApiError, UncertainError, describe, invoke, loggedPending, onceLogged } from '../api/invoke'
import type { Decision, DecisionSummary, Question, QuestionSummary, StoryContext } from '../../src/story/decision-contracts.ts'

// Type-only imports share the backend's discriminated unions without shipping server code.
export type { Decision, DecisionSummary, Question, QuestionSummary, StoryContext } from '../../src/story/decision-contracts.ts'
export type ProposedDecision = Extract<DecisionSummary, { status: 'proposed' }>
export type ConfirmedDecision = Extract<DecisionSummary, { status: 'confirmed' }>
export type OpenQuestion = Extract<QuestionSummary, { status: 'open' }>
export type ResolvedQuestion = Extract<QuestionSummary, { status: 'resolved' }>
export interface CanonDraft { title: string; body: string }
export type CanonDraftKind = 'decisionDraft' | 'questionDraft'

interface WriteInputs {
  'decision.propose': { projectId: string; title: string; body: string }
  'decision.confirm': { decisionId: string; expectedRevision: number; proposalRevision: number; authorConfirmed: true; confirmedBy: string }
  'question.save': { projectId: string; title: string; body: string }
  'question.resolve': { questionId: string; expectedRevision: number; decision: { decisionId: string; revision: number } }
  'question.reopen': { questionId: string; expectedRevision: number }
}
type WriteOperation = keyof WriteInputs
type WriteResult<K extends WriteOperation> = K extends `decision.${string}` ? Decision : Question

export interface ProjectCanon {
  context?: StoryContext
  pendingDecisions: ProposedDecision[]
  confirmedDecisions: ConfirmedDecision[]
  openQuestions: OpenQuestion[]
  resolvedQuestions: ResolvedQuestion[]
  state: 'idle' | 'loading' | 'ready' | 'error'
  loaded: boolean
  error: string
  busy: boolean
  uncertain: boolean
  action: string
  message: string
  notice: string
  decisionDraft?: CanonDraft
  questionDraft?: CanonDraft
  /** Includes the revision: a refresh must never silently change the author's chosen answer. */
  resolutions: Record<string, string>
}

export const CANON = reactive<Record<string, ProjectCanon>>(Object.create(null))
const loads = new Map<string, number>()
const pageSize = 50
const logKey = (projectId: string) => `project-canon:${projectId}`

export function canonFor(projectId: string): ProjectCanon {
  CANON[projectId] ??= {
    pendingDecisions: [], confirmedDecisions: [], openQuestions: [], resolvedQuestions: [],
    state: 'idle', loaded: false, error: '', busy: false, uncertain: !!loggedPending(logKey(projectId)),
    action: '', message: '', notice: '', resolutions: Object.create(null),
  }
  return CANON[projectId]!
}

export function pendingDecisionCount(projectId: string): number {
  return canonFor(projectId).pendingDecisions.length
}

async function completePage<T>(operationId: 'decision.list' | 'question.list', input: object, first: { items: T[]; hasMore: boolean }): Promise<T[]> {
  const items = [...first.items]
  if (!first.hasMore) return items
  for (;;) {
    // invoke supplies transient:true and a fresh stepId for every read, including every page.
    const page = await invoke<{ items: T[] }>(operationId, { ...input, limit: pageSize, offset: items.length })
    items.push(...page.items)
    if (page.items.length < pageSize) return items
  }
}

/** Read the mainline only; all four sections share one immutable context revision. */
export async function loadCanon(projectId: string): Promise<void> {
  const state = canonFor(projectId)
  const ticket = (loads.get(projectId) ?? 0) + 1
  loads.set(projectId, ticket)
  state.state = 'loading'; state.error = ''
  try {
    const context = await invoke<StoryContext>('story.context', { projectId, limit: pageSize, offset: 0 })
    const scope = { projectId, contextRevision: context.revision }
    const [pending, confirmed, open, resolved] = await Promise.all([
      completePage('decision.list', { ...scope, status: 'proposed' }, context.pendingDecisions),
      completePage('decision.list', { ...scope, status: 'confirmed' }, context.confirmedDecisions),
      completePage('question.list', { ...scope, status: 'open' }, context.openQuestions),
      completePage('question.list', { ...scope, status: 'resolved' }, context.resolvedQuestions),
    ])
    if (loads.get(projectId) !== ticket) return
    state.context = context
    state.pendingDecisions = pending.filter((item): item is ProposedDecision => item.status === 'proposed')
    state.confirmedDecisions = confirmed.filter((item): item is ConfirmedDecision => item.status === 'confirmed')
    state.openQuestions = open.filter((item): item is OpenQuestion => item.status === 'open')
    state.resolvedQuestions = resolved.filter((item): item is ResolvedQuestion => item.status === 'resolved')
    state.loaded = true; state.state = 'ready'
  } catch (error) {
    if (loads.get(projectId) === ticket) { state.state = 'error'; state.error = describe(error) }
    throw error
  }
}

export function beginCanonDraft(projectId: string, kind: CanonDraftKind) {
  const state = canonFor(projectId)
  if (state.busy || state.uncertain) return
  state[kind] ??= { title: '', body: '' }
  state.message = ''; state.notice = ''
}

export function cancelCanonDraft(projectId: string, kind: CanonDraftKind) {
  const state = canonFor(projectId)
  if (state.busy || state.uncertain) return
  state[kind] = undefined
  state.message = ''
}

function invalid(projectId: string, message: string): never {
  canonFor(projectId).message = message
  throw new ApiError('input', 400, 'canon_invalid_input', message)
}

function content(projectId: string, title: string, body: string) {
  if (!title.trim() || !body.trim()) invalid(projectId, '请填写标题和正文，不能只填空格。你的输入仍保留。')
  if (title.length > 300 || body.length > 4000) invalid(projectId, '标题最多 300 字，正文最多 4000 字。请缩短后再提交。')
  return { projectId, title: title.trim(), body: body.trim() }
}

function applyResult(state: ProjectCanon, operationId: WriteOperation, input: object, result: Decision | Question) {
  // Keep the committed result visible even if the following refresh fails.
  state.context = undefined
  if ('decisionId' in result) {
    state.pendingDecisions = state.pendingDecisions.filter(item => item.decisionId !== result.decisionId)
    if (result.status === 'proposed') state.pendingDecisions.unshift(result)
    else state.confirmedDecisions = [result, ...state.confirmedDecisions.filter(item => item.decisionId !== result.decisionId)]
  } else {
    state.openQuestions = state.openQuestions.filter(item => item.questionId !== result.questionId)
    state.resolvedQuestions = state.resolvedQuestions.filter(item => item.questionId !== result.questionId)
    if (result.status === 'open') state.openQuestions.unshift(result)
    else state.resolvedQuestions.unshift(result)
    delete state.resolutions[result.questionId]
  }
  const kind = operationId === 'decision.propose' ? 'decisionDraft' : operationId === 'question.save' ? 'questionDraft' : undefined
  if (kind && 'title' in input && 'body' in input) {
    const draft = state[kind]
    // A recovered receipt belongs to its original form content, never to a newer draft.
    if (draft && draft.title.trim() === input.title && draft.body.trim() === input.body) state[kind] = undefined
  }
}

const notices: Record<WriteOperation, string> = {
  'decision.propose': '提案已提交，确认后才会正式生效。',
  'decision.confirm': '决定已确认生效，已写入正史。',
  'question.save': '待决问题已保存。',
  'question.resolve': '问题已标记为已解决，并关联了所选决定的确认版本。',
  'question.reopen': '问题已重新打开。',
}

async function writeCanon<K extends WriteOperation>(projectId: string, operationId: K, input: WriteInputs[K]): Promise<WriteResult<K>> {
  const state = canonFor(projectId)
  if (state.busy) throw new Error('A canon write is already in progress')
  const pending = loggedPending(logKey(projectId))
  if (pending && (pending.operationId !== operationId || JSON.stringify(pending.input) !== JSON.stringify(input))) {
    state.uncertain = true
    state.message = '上次操作的结果尚未确认，请先核对结果。你的输入仍保留。'
    throw new UncertainError(pending)
  }
  const target = 'decisionId' in input ? input.decisionId : 'questionId' in input ? input.questionId : ''
  state.busy = true; state.action = `${operationId}:${target}`; state.message = ''; state.notice = ''
  try {
    // onceLogged creates a fresh stepId per new intent and preserves it across uncertain retries.
    const { result } = await onceLogged<WriteResult<K>>(logKey(projectId), pending, operationId, input)
    state.uncertain = false
    loads.set(projectId, (loads.get(projectId) ?? 0) + 1)
    applyResult(state, operationId, input, result)
    state.notice = notices[operationId]
    // A refresh failure must not report an already committed mutation as a failed save.
    await loadCanon(projectId).catch(() => {})
    return result
  } catch (error) {
    state.uncertain = error instanceof UncertainError
    if (error instanceof ApiError && error.status === 409) {
      await loadCanon(projectId).catch(() => {})
      state.message = '这条内容已在别处更新，操作未完成。请核对最新列表后重新操作。你的输入仍保留。'
    } else {
      state.message = state.uncertain ? '操作结果尚未确认，请先核对上次操作结果。你的输入仍保留。' : describe(error)
    }
    throw error
  } finally { state.busy = false; state.action = '' }
}

export function confirmDecision(projectId: string, decision: DecisionSummary, confirmedBy = '作者'): Promise<Decision> {
  if (decision.projectId !== projectId || decision.branchId !== null || decision.status !== 'proposed') {
    invalid(projectId, '请选择当前作品主线中待确认的提案。')
  }
  if (!confirmedBy.trim() || confirmedBy.length > 300) invalid(projectId, '请填写确认人，最多 300 字。')
  return writeCanon(projectId, 'decision.confirm', {
    decisionId: decision.decisionId, expectedRevision: decision.revision, proposalRevision: decision.revision,
    authorConfirmed: true, confirmedBy: confirmedBy.trim(),
  })
}

export function proposeDecision(projectId: string, title: string, body: string): Promise<Decision> {
  return writeCanon(projectId, 'decision.propose', content(projectId, title, body))
}

export function saveQuestion(projectId: string, title: string, body: string): Promise<Question> {
  return writeCanon(projectId, 'question.save', content(projectId, title, body))
}

export function resolveQuestion(projectId: string, questionId: string, expectedRevision: number, decisionId: string, decisionRevision: number): Promise<Question> {
  return writeCanon(projectId, 'question.resolve', {
    questionId, expectedRevision, decision: { decisionId, revision: decisionRevision },
  })
}

export function reopenQuestion(projectId: string, questionId: string, expectedRevision: number): Promise<Question> {
  return writeCanon(projectId, 'question.reopen', { questionId, expectedRevision })
}

export function resolutionKey(decision: DecisionSummary): string { return `${decision.decisionId}:${decision.revision}` }

export function selectedResolution(projectId: string, questionId: string): ConfirmedDecision | undefined {
  const state = canonFor(projectId)
  return state.confirmedDecisions.find(item => resolutionKey(item) === state.resolutions[questionId])
}

/** The only way to unlock a write whose response/receipt was lost; never invent a new intent. */
export async function retryCanonWrite(projectId: string): Promise<boolean> {
  const state = canonFor(projectId), pending = loggedPending(logKey(projectId))
  if (!pending || state.busy) return false
  if (!Object.hasOwn(notices, pending.operationId)) return false
  await writeCanon(projectId, pending.operationId as WriteOperation, pending.input as WriteInputs[WriteOperation])
  return true
}
