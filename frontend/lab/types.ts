export type ToolKind = 'normalize_text' | 'extract_constraints' | 'count_characters' | 'validate_json'
export type ModelStep = { kind: 'model'; title: string; template: string; modelId: string | null }
export type ToolStep = { kind: 'tool'; title: string; tool: ToolKind }
export type SkillStep = ModelStep | ToolStep
export type CaseSplit = 'tuning' | 'review'
export type CaseStatus = 'active' | 'suggested' | 'dismissed'
export type CaseSource = 'manual' | 'failure' | 'ai'

export interface PromptSummary {
  promptId: string
  title: string
  revision: number
  activeVersion: number
  previousVersion: number | null
  updatedAt: string
}

export interface Prompt extends PromptSummary {
  version: number
  system: string
  template: string
  variables: string[]
  note: string | null
  origin: 'manual' | 'optimize'
  createdAt: string
  versions: Array<{
    version: number
    title: string
    note: string | null
    origin: 'manual' | 'optimize'
    createdAt: string
    isActive: boolean
  }>
}

export interface SkillSummary {
  skillId: string
  title: string
  revision: number
  activeVersion: number
  previousVersion: number | null
  stepCount: number
  updatedAt: string
}

export interface Skill extends SkillSummary {
  version: number
  description: string
  steps: SkillStep[]
  note: string | null
  origin: 'manual' | 'optimize'
  createdAt: string
  versions: Prompt['versions']
}

export interface LabCase {
  caseId: string
  title: string
  input: string
  expected: string
  forbidden: string
  allowedActions: string
  split: CaseSplit
  status: CaseStatus
  sourceKind: CaseSource
  sourceSnapshot: string | null
  revision: number
  createdAt: string
  updatedAt: string
}

export interface JobSummary {
  jobId: string
  kind: 'expand_cases' | 'trial' | 'optimize'
  targetKind: 'prompt' | 'skill' | 'cases' | null
  targetId: string | null
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'budget_exhausted' | 'cancelled'
  progress: number
  roundsUsed: number
  budgetRounds: number
  callsUsed: number
  budgetCalls: number
  createdAt: string
  finishedAt: string | null
  error: string | null
}

export interface LabJob extends JobSummary {
  spec: unknown
  result: JobResult | null
}

export interface LabModel {
  modelId: string
  model: string
  isDefault: boolean
}

export interface Bootstrap {
  prompts: PromptSummary[]
  skills: SkillSummary[]
  cases: LabCase[]
  jobs: JobSummary[]
  models: LabModel[]
}

export interface TraceStep {
  step: number
  title: string
  kind: 'model' | 'tool'
  status: 'succeeded' | 'failed'
  output: string
  modelId?: string
  reportedModel?: string
  usage?: unknown
  error?: string
}

export interface TrialAttempt {
  caseId: string
  side: 'base' | 'candidate'
  repeat: number
  status: 'succeeded' | 'failed' | 'budget_exhausted'
  output: string
  error: string | null
  durationMs: number
  calls: number
  reportedModels: string[]
  checks: { expected: boolean | null; forbidden: boolean | null }
  trace: TraceStep[]
}

export interface TrialReport {
  purpose: 'trial' | 'review'
  baseVersion: number
  candidateVersion: number | null
  attempts: TrialAttempt[]
  summary: {
    total: number
    completed: number
    failed: number
    basePassed: string[]
    candidatePassed: string[]
    regressions: string[]
    improvements: string[]
  }
}

export type ReviewDecision = 'left' | 'right' | 'tie' | 'unqualified'

export interface ReviewCandidate {
  status: TrialAttempt['status']
  output: string
  error: string | null
}

export interface ReviewRevealedAttempt extends TrialAttempt {
  version: number
}

export interface ReviewReveal {
  leftSide: 'base' | 'candidate'
  rightSide: 'base' | 'candidate'
  leftVersion: number
  rightVersion: number
  left: ReviewRevealedAttempt
  right: ReviewRevealedAttempt
}

export interface BlindReviewItem {
  itemIndex: number
  caseId: string
  caseTitle: string
  caseInput: string
  repeat: number
  revision: number
  left: ReviewCandidate
  right: ReviewCandidate
  decision: ReviewDecision | null
  revealed: boolean
  reveal: ReviewReveal | null
}

export interface BlindReviewSummary {
  reviewId: string
  jobId: string
  targetKind: 'prompt' | 'skill'
  targetId: string
  purpose: 'trial' | 'review'
  baseVersion: number
  candidateVersion: number
  total: number
  decided: number
  createdAt: string
  finishedAt: string | null
}

export interface BlindReview extends BlindReviewSummary {
  items: BlindReviewItem[]
}

export interface OptimizeRound {
  round: number
  status: string
  candidateVersion: number | null
  attempts: TrialAttempt[]
  score: number | null
  error?: string
}

export interface OptimizeReport {
  targetKind: 'prompt' | 'skill'
  targetId: string
  baseVersion: number
  bestVersion: number | null
  rounds: OptimizeRound[]
  baseline: TrialAttempt[]
  activeChanged: false
}

export interface ExpandReport {
  suggestedCaseIds: string[]
  split: CaseSplit
}

export type JobResult = TrialReport | OptimizeReport | ExpandReport | { error: boolean }

export function isTrialReport(result: JobResult | null): result is TrialReport {
  return !!result && 'attempts' in result && 'summary' in result
}

export function isOptimizeReport(result: JobResult | null): result is OptimizeReport {
  return !!result && 'rounds' in result && 'bestVersion' in result
}
