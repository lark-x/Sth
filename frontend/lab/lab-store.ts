import { computed, reactive, ref } from 'vue'
import { ApiError, describe, invoke } from '../api/invoke'
import type {
  BlindReview,
  BlindReviewSummary,
  Bootstrap,
  CaseSource,
  CaseSplit,
  LabCase,
  LabJob,
  Prompt,
  ReviewDecision,
  Skill,
  SkillStep,
  ToolKind,
} from './types'

export type LabSection = 'prompt' | 'skill' | 'cases' | 'trial' | 'optimize' | 'reviews' | 'reports'

const emptyBootstrap = (): Bootstrap => ({ prompts: [], skills: [], cases: [], jobs: [], models: [] })
const bootstrap = ref<Bootstrap>(emptyBootstrap())
const prompt = ref<Prompt | null>(null)
const skill = ref<Skill | null>(null)
const job = ref<LabJob | null>(null)
const review = ref<BlindReview | null>(null)

const state = reactive({
  section: 'prompt' as LabSection,
  loading: false,
  refreshing: false,
  saving: false,
  error: '',
  notice: '',
  selectedPromptId: '',
  selectedSkillId: '',
  selectedCaseId: '',
  selectedJobId: '',
  selectedReviewId: '',
  promptVersion: null as number | null,
  skillVersion: null as number | null,
  jobLoading: false,
  reviewLoading: false,
  reviewDeciding: false,
  reviews: [] as BlindReviewSummary[],
  trial: {
    targetKind: 'prompt' as 'prompt' | 'skill',
    baseVersion: 1,
    candidateVersion: '' as string,
    repeats: 1,
    budgetCalls: '' as string,
  },
  optimize: {
    targetKind: 'prompt' as 'prompt' | 'skill',
    rounds: 2,
    maxCalls: 12,
    modelId: '',
  },
  expand: {
    topic: '',
    count: 3,
    split: 'tuning' as CaseSplit,
  },
})

const promptDraft = reactive({
  id: '',
  expectedRevision: 0,
  title: '',
  system: '',
  template: '{{input}}',
  variables: 'input',
  note: '',
})

const skillDraft = reactive({
  id: '',
  expectedRevision: 0,
  title: '',
  description: '',
  steps: [] as SkillStep[],
  note: '',
})

const caseDraft = reactive({
  id: '',
  expectedRevision: 0,
  title: '',
  input: '',
  expected: '',
  forbidden: '',
  allowedActions: '',
  split: 'tuning' as CaseSplit,
  sourceKind: 'manual' as CaseSource,
  sourceSnapshot: '',
})

const activeJobs = computed(() => bootstrap.value.jobs.filter(item => item.status === 'queued' || item.status === 'running'))
const tuningCases = computed(() => bootstrap.value.cases.filter(item => item.status === 'active' && item.split === 'tuning'))
const reviewCases = computed(() => bootstrap.value.cases.filter(item => item.status === 'active' && item.split === 'review'))
const suggestedCases = computed(() => bootstrap.value.cases.filter(item => item.status === 'suggested'))
const currentTargetKind = computed<'prompt' | 'skill'>(() => state.trial.targetKind)

export function versionChoices(versions: Prompt['versions']) {
  return versions.map(item => ({
    value: String(item.version),
    label: `第 ${item.version} 版${item.isActive ? ' · 当前启用' : ''}${item.origin === 'optimize' ? ' · 优化候选' : ''}`,
  }))
}

function messageFor(error: unknown) {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error && error.message) return error.message
  return describe(error)
}

async function read<T>(operationId: string, input: object) {
  return invoke<T>(operationId, input, { write: false })
}

async function write<T>(operationId: string, input: object) {
  return invoke<T>(operationId, input, { write: true })
}

function syncPromptDraft(detail: Prompt) {
  promptDraft.id = detail.promptId
  promptDraft.expectedRevision = detail.revision
  promptDraft.title = detail.title
  promptDraft.system = detail.system
  promptDraft.template = detail.template
  promptDraft.variables = detail.variables.join(', ')
  promptDraft.note = detail.note ?? ''
  state.promptVersion = detail.version
  state.trial.baseVersion = detail.activeVersion
  state.trial.candidateVersion = detail.version !== detail.activeVersion ? String(detail.version) : ''
  state.trial.targetKind = 'prompt'
  state.optimize.targetKind = 'prompt'
}

function syncSkillDraft(detail: Skill) {
  skillDraft.id = detail.skillId
  skillDraft.expectedRevision = detail.revision
  skillDraft.title = detail.title
  skillDraft.description = detail.description
  skillDraft.steps = detail.steps.map(step => ({ ...step }))
  skillDraft.note = detail.note ?? ''
  state.skillVersion = detail.version
  state.trial.baseVersion = detail.activeVersion
  state.trial.candidateVersion = detail.version !== detail.activeVersion ? String(detail.version) : ''
  state.trial.targetKind = 'skill'
  state.optimize.targetKind = 'skill'
}

function resetPromptDraft() {
  promptDraft.id = ''
  promptDraft.expectedRevision = 0
  promptDraft.title = ''
  promptDraft.system = ''
  promptDraft.template = '{{input}}'
  promptDraft.variables = 'input'
  promptDraft.note = ''
}

function resetSkillDraft() {
  skillDraft.id = ''
  skillDraft.expectedRevision = 0
  skillDraft.title = ''
  skillDraft.description = ''
  skillDraft.steps = [{ kind: 'model', title: '生成', template: '{{input}}', modelId: null }]
  skillDraft.note = ''
}

function resetCaseDraft(split: CaseSplit = 'tuning', sourceKind: CaseSource = 'manual') {
  caseDraft.id = ''
  caseDraft.expectedRevision = 0
  caseDraft.title = ''
  caseDraft.input = ''
  caseDraft.expected = ''
  caseDraft.forbidden = ''
  caseDraft.allowedActions = ''
  caseDraft.split = split
  caseDraft.sourceKind = sourceKind
  caseDraft.sourceSnapshot = ''
  state.selectedCaseId = ''
}

async function refreshLists() {
  bootstrap.value = await read<Bootstrap>('lab.bootstrap', {})
}

async function refreshReviews() {
  const result = await read<{ items: BlindReviewSummary[] }>('lab.reviews.list', { limit: 50 })
  state.reviews = result.items
}

async function selectPrompt(promptId: string, version?: number) {
  state.selectedPromptId = promptId
  const detail = await read<Prompt>('lab.prompts.get', { promptId, ...(version ? { version } : {}) })
  prompt.value = detail
  syncPromptDraft(detail)
}

async function selectSkill(skillId: string, version?: number) {
  state.selectedSkillId = skillId
  const detail = await read<Skill>('lab.skills.get', { skillId, ...(version ? { version } : {}) })
  skill.value = detail
  syncSkillDraft(detail)
}

async function load() {
  state.loading = true
  state.error = ''
  try {
    await refreshLists()
    await refreshReviews()
    if (!bootstrap.value.prompts.some(item => item.promptId === state.selectedPromptId)) {
      state.selectedPromptId = bootstrap.value.prompts[0]?.promptId ?? ''
    }
    if (!bootstrap.value.skills.some(item => item.skillId === state.selectedSkillId)) {
      state.selectedSkillId = bootstrap.value.skills[0]?.skillId ?? ''
    }
    if (state.selectedPromptId) await selectPrompt(state.selectedPromptId)
    else resetPromptDraft()
    if (state.selectedSkillId) await selectSkill(state.selectedSkillId)
    else resetSkillDraft()
    if (state.section === 'skill' && skill.value) {
      state.trial.targetKind = 'skill'
      state.optimize.targetKind = 'skill'
      state.trial.baseVersion = skill.value.activeVersion
      state.trial.candidateVersion = skill.value.version !== skill.value.activeVersion ? String(skill.value.version) : ''
    } else if (prompt.value) {
      state.trial.targetKind = 'prompt'
      state.optimize.targetKind = 'prompt'
      state.trial.baseVersion = prompt.value.activeVersion
      state.trial.candidateVersion = prompt.value.version !== prompt.value.activeVersion ? String(prompt.value.version) : ''
    }
    if (bootstrap.value.jobs[0]) await loadJob(bootstrap.value.jobs[0].jobId, false)
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.loading = false
  }
}

async function reloadAfterJob() {
  state.refreshing = true
  try {
    await refreshLists()
    if (state.selectedPromptId && bootstrap.value.prompts.some(item => item.promptId === state.selectedPromptId)) {
      const detail = await read<Prompt>('lab.prompts.get', {
        promptId: state.selectedPromptId,
        ...(prompt.value ? { version: prompt.value.version } : {}),
      })
      prompt.value = detail
      promptDraft.expectedRevision = detail.revision
    }
    if (state.selectedSkillId && bootstrap.value.skills.some(item => item.skillId === state.selectedSkillId)) {
      const detail = await read<Skill>('lab.skills.get', {
        skillId: state.selectedSkillId,
        ...(skill.value ? { version: skill.value.version } : {}),
      })
      skill.value = detail
      skillDraft.expectedRevision = detail.revision
    }
    if (state.selectedJobId) await loadJob(state.selectedJobId, false)
  } catch {
    // Polling recovery will try again; the current draft stays intact.
  } finally {
    state.refreshing = false
  }
}

let pollTimer: ReturnType<typeof setInterval> | null = null
let previousActive = false

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = null
}

function startPolling() {
  stopPolling()
  previousActive = activeJobs.value.length > 0
  pollTimer = setInterval(async () => {
    if (state.loading || state.saving) return
    try {
      const list = await read<{ items: Bootstrap['jobs'] }>('lab.jobs.list', { limit: 30 })
      bootstrap.value.jobs = list.items
      if (state.selectedJobId && list.items.some(item => item.jobId === state.selectedJobId)) {
        await loadJob(state.selectedJobId, false)
      }
      const nowActive = list.items.some(item => item.status === 'queued' || item.status === 'running')
      if (previousActive && !nowActive) await reloadAfterJob()
      previousActive = nowActive
    } catch {
      // Transient polling errors must not erase the author's draft.
    }
  }, 1600)
}

async function newPrompt() {
  state.section = 'prompt'
  state.selectedPromptId = ''
  prompt.value = null
  resetPromptDraft()
  state.error = ''
  state.notice = ''
}

async function savePrompt() {
  state.saving = true
  state.error = ''
  state.notice = ''
  try {
    const variables = promptDraft.variables.split(/[,\s，]+/).map(item => item.trim()).filter(Boolean)
    const saved = await write<Prompt>('lab.prompts.save', {
      ...(promptDraft.id ? { promptId: promptDraft.id, expectedRevision: promptDraft.expectedRevision } : {}),
      title: promptDraft.title,
      system: promptDraft.system,
      template: promptDraft.template,
      variables,
      note: promptDraft.note,
    })
    await refreshLists()
    state.selectedPromptId = saved.promptId
    prompt.value = saved
    syncPromptDraft(saved)
    state.notice = `已保存第 ${saved.version} 版；当前启用仍是第 ${saved.activeVersion} 版。`
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.saving = false
  }
}

async function loadPromptVersion(version: number) {
  if (!prompt.value) return
  state.error = ''
  try {
    await selectPrompt(prompt.value.promptId, version)
  } catch (error) {
    state.error = messageFor(error)
  }
}

async function activatePromptVersion(version: number) {
  if (!prompt.value) return
  state.saving = true
  state.error = ''
  try {
    const saved = await write<Prompt>('lab.prompts.activate', {
      promptId: prompt.value.promptId, version, expectedRevision: prompt.value.revision,
    })
    await refreshLists()
    prompt.value = saved
    syncPromptDraft(saved)
    state.notice = `已人工启用第 ${version} 版。`
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.saving = false
  }
}

async function rollbackPromptVersion() {
  if (!prompt.value) return
  state.saving = true
  state.error = ''
  try {
    const saved = await write<Prompt>('lab.prompts.rollback', {
      promptId: prompt.value.promptId, expectedRevision: prompt.value.revision,
    })
    await refreshLists()
    prompt.value = saved
    syncPromptDraft(saved)
    state.notice = `已回退并启用第 ${saved.activeVersion} 版。`
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.saving = false
  }
}

async function newSkill() {
  state.section = 'skill'
  state.selectedSkillId = ''
  skill.value = null
  resetSkillDraft()
  state.error = ''
  state.notice = ''
}

function addModelStep() {
  skillDraft.steps.push({ kind: 'model', title: `模型步骤 ${skillDraft.steps.length + 1}`, template: '{{input}}', modelId: null })
}

function addToolStep() {
  skillDraft.steps.push({ kind: 'tool', title: '整理上一步文本', tool: 'normalize_text' })
}

function moveStep(index: number, delta: number) {
  const target = index + delta
  if (target < 0 || target >= skillDraft.steps.length) return
  const [item] = skillDraft.steps.splice(index, 1)
  if (item) skillDraft.steps.splice(target, 0, item)
}

function removeStep(index: number) {
  if (skillDraft.steps.length <= 1) return
  skillDraft.steps.splice(index, 1)
}

function stepModelId(step: SkillStep) {
  return step.kind === 'model' ? step.modelId ?? '__default__' : ''
}

function setStepModelId(step: SkillStep, value: string) {
  if (step.kind === 'model') step.modelId = value === '__default__' ? null : value
}

function setStepTool(step: SkillStep, value: string) {
  if (step.kind === 'tool') step.tool = value as ToolKind
}

async function saveSkill() {
  state.saving = true
  state.error = ''
  state.notice = ''
  try {
    const saved = await write<Skill>('lab.skills.save', {
      ...(skillDraft.id ? { skillId: skillDraft.id, expectedRevision: skillDraft.expectedRevision } : {}),
      title: skillDraft.title,
      description: skillDraft.description,
      steps: skillDraft.steps,
      note: skillDraft.note,
    })
    await refreshLists()
    state.selectedSkillId = saved.skillId
    skill.value = saved
    syncSkillDraft(saved)
    state.notice = `已保存第 ${saved.version} 版；当前启用仍是第 ${saved.activeVersion} 版。`
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.saving = false
  }
}

async function loadSkillVersion(version: number) {
  if (!skill.value) return
  state.error = ''
  try {
    await selectSkill(skill.value.skillId, version)
  } catch (error) {
    state.error = messageFor(error)
  }
}

async function activateSkillVersion(version: number) {
  if (!skill.value) return
  state.saving = true
  state.error = ''
  try {
    const saved = await write<Skill>('lab.skills.activate', {
      skillId: skill.value.skillId, version, expectedRevision: skill.value.revision,
    })
    await refreshLists()
    skill.value = saved
    syncSkillDraft(saved)
    state.notice = `已人工启用 Skill 第 ${version} 版。`
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.saving = false
  }
}

async function rollbackSkillVersion() {
  if (!skill.value) return
  state.saving = true
  state.error = ''
  try {
    const saved = await write<Skill>('lab.skills.rollback', {
      skillId: skill.value.skillId, expectedRevision: skill.value.revision,
    })
    await refreshLists()
    skill.value = saved
    syncSkillDraft(saved)
    state.notice = `已回退并启用 Skill 第 ${saved.activeVersion} 版。`
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.saving = false
  }
}

function newCase(split: CaseSplit = 'tuning', sourceKind: CaseSource = 'manual') {
  state.section = 'cases'
  resetCaseDraft(split, sourceKind)
  state.error = ''
  state.notice = ''
}

function editCase(item: LabCase) {
  state.section = 'cases'
  state.selectedCaseId = item.caseId
  caseDraft.id = item.caseId
  caseDraft.expectedRevision = item.revision
  caseDraft.title = item.title
  caseDraft.input = item.input
  caseDraft.expected = item.expected
  caseDraft.forbidden = item.forbidden
  caseDraft.allowedActions = item.allowedActions
  caseDraft.split = item.split
  caseDraft.sourceKind = item.sourceKind
  caseDraft.sourceSnapshot = item.sourceSnapshot ?? ''
  state.error = ''
  state.notice = ''
}

async function saveCase() {
  state.saving = true
  state.error = ''
  state.notice = ''
  try {
    const base = {
      title: caseDraft.title,
      input: caseDraft.input,
      expected: caseDraft.expected,
      forbidden: caseDraft.forbidden,
      allowedActions: caseDraft.allowedActions,
      split: caseDraft.split,
    }
    let saved: LabCase
    if (!caseDraft.id && caseDraft.sourceKind === 'failure') {
      saved = await write<LabCase>('lab.cases.import_failure', { ...base, sourceSnapshot: caseDraft.sourceSnapshot })
    } else {
      saved = await write<LabCase>('lab.cases.save', {
        ...base,
        ...(caseDraft.id ? { caseId: caseDraft.id, expectedRevision: caseDraft.expectedRevision } : {}),
      })
    }
    const importedFailure = !caseDraft.id && caseDraft.sourceKind === 'failure'
    await refreshLists()
    editCase(saved)
    state.notice = importedFailure ? '失败结果已标记并导入为案例。' : '案例已保存。'
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.saving = false
  }
}

async function reviewSuggestedCase(caseId: string, expectedRevision: number, action: 'accept' | 'dismiss') {
  state.saving = true
  state.error = ''
  try {
    await write<LabCase>('lab.cases.review', { caseId, expectedRevision, action })
    await refreshLists()
    if (action === 'accept' && state.selectedCaseId === caseId) state.notice = 'AI 建议已加入案例集。'
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.saving = false
  }
}

async function expandCases() {
  state.saving = true
  state.error = ''
  state.notice = ''
  try {
    const created = await write<LabJob>('lab.cases.expand', {
      topic: state.expand.topic,
      count: state.expand.count,
      split: state.expand.split,
    })
    bootstrap.value.jobs = [created, ...bootstrap.value.jobs.filter(item => item.jobId !== created.jobId)]
    job.value = created
    state.selectedJobId = created.jobId
    previousActive = true
    state.notice = 'AI 扩写已排队；新案例会先进入待确认区。'
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.saving = false
  }
}

async function loadJob(jobId: string, select = true) {
  state.jobLoading = true
  if (select) state.selectedJobId = jobId
  try {
    job.value = await read<LabJob>('lab.jobs.get', { jobId })
  } catch (error) {
    if (select) state.error = messageFor(error)
  } finally {
    state.jobLoading = false
  }
}

async function openBlindReview(jobId: string) {
  state.reviewLoading = true
  state.error = ''
  state.notice = ''
  try {
    const saved = await write<BlindReview>('lab.reviews.create', { jobId })
    review.value = saved
    state.selectedReviewId = saved.reviewId
    await refreshReviews()
    state.section = 'reviews'
    state.notice = saved.decided
      ? '已打开保存的盲评记录，可回看判定和差异。'
      : '左右版本顺序已随机隐藏；请逐条人工判定，保存后才会揭晓。'
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.reviewLoading = false
  }
}

async function selectBlindReview(reviewId: string) {
  state.reviewLoading = true
  state.error = ''
  try {
    const loaded = await read<BlindReview>('lab.reviews.get', { reviewId })
    review.value = loaded
    state.selectedReviewId = loaded.reviewId
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.reviewLoading = false
  }
}

async function decideBlindReview(itemIndex: number, decision: ReviewDecision, expectedRevision: number) {
  if (!review.value) return
  const reviewId = review.value.reviewId
  state.reviewDeciding = true
  state.error = ''
  try {
    const saved = await write<BlindReview>('lab.reviews.decide', {
      reviewId,
      itemIndex,
      decision,
      expectedRevision,
    })
    if (review.value?.reviewId === reviewId) review.value = saved
    await refreshReviews()
    state.notice = '判定已保存到隔离评测区；版本和差异已揭晓，启用版本没有改变。'
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.reviewDeciding = false
  }
}

async function prepareTarget(kind: 'prompt' | 'skill') {
  state.error = ''
  try {
    if (kind === 'prompt') {
      if (!state.selectedPromptId) state.selectedPromptId = bootstrap.value.prompts[0]?.promptId ?? ''
      if (!state.selectedPromptId) throw new Error('请先创建一个提示词。')
      await selectPrompt(state.selectedPromptId)
    } else {
      if (!state.selectedSkillId) state.selectedSkillId = bootstrap.value.skills[0]?.skillId ?? ''
      if (!state.selectedSkillId) throw new Error('请先创建一个 Skill。')
      await selectSkill(state.selectedSkillId)
    }
  } catch (error) {
    state.error = messageFor(error)
  }
}

async function runTrial(purpose: 'trial' | 'review', targetKind: 'prompt' | 'skill' = currentTargetKind.value) {
  state.saving = true
  state.error = ''
  state.notice = ''
  try {
    const targetId = targetKind === 'skill' ? state.selectedSkillId : state.selectedPromptId
    if (!targetId) throw new Error('请先选择一个提示词或 Skill。')
    const cases = purpose === 'review' ? reviewCases.value : tuningCases.value
    if (!cases.length) throw new Error(purpose === 'review' ? '请先在案例页建立复查集。' : '请先在案例页建立调优集。')
    const created = await write<LabJob>('lab.jobs.create_trial', {
      targetKind,
      targetId,
      baseVersion: Number(state.trial.baseVersion),
      ...(state.trial.candidateVersion ? { candidateVersion: Number(state.trial.candidateVersion) } : {}),
      caseIds: cases.map(item => item.caseId),
      repeats: Number(state.trial.repeats) || 1,
      purpose,
      ...(state.trial.budgetCalls ? { budgetCalls: Number(state.trial.budgetCalls) } : {}),
    })
    bootstrap.value.jobs = [created, ...bootstrap.value.jobs.filter(item => item.jobId !== created.jobId)]
    job.value = created
    state.selectedJobId = created.jobId
    previousActive = true
    state.notice = purpose === 'review' ? '独立复查已排队，只使用复查集。' : 'A/B 试跑已排队，只使用调优集。'
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.saving = false
  }
}

async function runOptimize(targetKind: 'prompt' | 'skill' = currentTargetKind.value) {
  state.saving = true
  state.error = ''
  state.notice = ''
  try {
    const targetId = targetKind === 'skill' ? state.selectedSkillId : state.selectedPromptId
    if (!targetId) throw new Error('请先选择一个提示词或 Skill。')
    if (!tuningCases.value.length) throw new Error('请先在案例页建立调优集。')
    const created = await write<LabJob>('lab.jobs.optimize', {
      targetKind,
      targetId,
      baseVersion: Number(state.trial.baseVersion),
      caseIds: tuningCases.value.map(item => item.caseId),
      rounds: Number(state.optimize.rounds),
      maxCalls: Number(state.optimize.maxCalls),
      ...(state.optimize.modelId ? { modelId: state.optimize.modelId } : {}),
    })
    bootstrap.value.jobs = [created, ...bootstrap.value.jobs.filter(item => item.jobId !== created.jobId)]
    job.value = created
    state.selectedJobId = created.jobId
    previousActive = true
    state.notice = '优化已排队；它只会创建候选版本，不会自动启用。'
  } catch (error) {
    state.error = messageFor(error)
  } finally {
    state.saving = false
  }
}

function openSection(section: LabSection) {
  state.section = section
  state.error = ''
  state.notice = ''
}

export function useLabStore() {
  return {
    bootstrap,
    prompt,
    skill,
    job,
    review,
    state,
    promptDraft,
    skillDraft,
    caseDraft,
    activeJobs,
    tuningCases,
    reviewCases,
    suggestedCases,
    currentTargetKind,
    load,
    reloadAfterJob,
    startPolling,
    stopPolling,
    openSection,
    selectPrompt,
    newPrompt,
    savePrompt,
    loadPromptVersion,
    activatePromptVersion,
    rollbackPromptVersion,
    selectSkill,
    newSkill,
    addModelStep,
    addToolStep,
    moveStep,
    removeStep,
    stepModelId,
    setStepModelId,
    setStepTool,
    saveSkill,
    loadSkillVersion,
    activateSkillVersion,
    rollbackSkillVersion,
    newCase,
    editCase,
    saveCase,
    reviewSuggestedCase,
    expandCases,
    loadJob,
    openBlindReview,
    selectBlindReview,
    decideBlindReview,
    runTrial,
    runOptimize,
    prepareTarget,
  }
}
