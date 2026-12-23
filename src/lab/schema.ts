import { Type, type Static } from '@sinclair/typebox';

const strict = { additionalProperties: false } as const;
const id = Type.String({ minLength: 1, maxLength: 100, pattern: '^[A-Za-z0-9][A-Za-z0-9_-]*$' });
const stamp = Type.String({ minLength: 1, maxLength: 64 });
const text = (max = 20_000) => Type.String({ maxLength: max });
const requiredText = (max = 20_000) => Type.String({ minLength: 1, maxLength: max });
const version = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const revision = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const nullableVersion = Type.Union([version, Type.Null()]);
const nullableText = Type.Union([text(), Type.Null()]);

export const toolKinds = [
  'normalize_text',
  'extract_constraints',
  'count_characters',
  'validate_json',
] as const;
export const ToolKindSchema = Type.Union(toolKinds.map(kind => Type.Literal(kind)));
export type ToolKind = Static<typeof ToolKindSchema>;

export const ModelStepSchema = Type.Object({
  kind: Type.Literal('model'),
  title: requiredText(160),
  template: requiredText(20_000),
  modelId: Type.Union([id, Type.Null()]),
}, strict);

export const ToolStepSchema = Type.Object({
  kind: Type.Literal('tool'),
  title: requiredText(160),
  tool: ToolKindSchema,
}, strict);

export const SkillStepSchema = Type.Union([ModelStepSchema, ToolStepSchema]);
export type SkillStep = Static<typeof SkillStepSchema>;

export const PromptVersionSchema = Type.Object({
  version,
  title: requiredText(200),
  system: text(40_000),
  template: requiredText(40_000),
  variables: Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { maxItems: 32 }),
  note: nullableText,
  origin: Type.Union([Type.Literal('manual'), Type.Literal('optimize')]),
  createdAt: stamp,
}, strict);
export type PromptVersion = Static<typeof PromptVersionSchema>;

export const PromptSummarySchema = Type.Object({
  promptId: id,
  title: requiredText(200),
  revision,
  activeVersion: version,
  previousVersion: nullableVersion,
  updatedAt: stamp,
}, strict);
export type PromptSummary = Static<typeof PromptSummarySchema>;

export const PromptSchema = Type.Object({
  ...PromptSummarySchema.properties,
  version,
  system: text(40_000),
  template: requiredText(40_000),
  variables: Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { maxItems: 32 }),
  note: nullableText,
  origin: Type.Union([Type.Literal('manual'), Type.Literal('optimize')]),
  createdAt: stamp,
  versions: Type.Array(Type.Object({
    version,
    title: requiredText(200),
    note: nullableText,
    origin: Type.Union([Type.Literal('manual'), Type.Literal('optimize')]),
    createdAt: stamp,
    isActive: Type.Boolean(),
  }, strict)),
}, strict);
export type Prompt = Static<typeof PromptSchema>;

export const SkillVersionSchema = Type.Object({
  version,
  title: requiredText(200),
  description: text(4000),
  steps: Type.Array(SkillStepSchema, { minItems: 1, maxItems: 24 }),
  note: nullableText,
  origin: Type.Union([Type.Literal('manual'), Type.Literal('optimize')]),
  createdAt: stamp,
}, strict);
export type SkillVersion = Static<typeof SkillVersionSchema>;

export const SkillSummarySchema = Type.Object({
  skillId: id,
  title: requiredText(200),
  revision,
  activeVersion: version,
  previousVersion: nullableVersion,
  stepCount: Type.Integer({ minimum: 1, maximum: 24 }),
  updatedAt: stamp,
}, strict);
export type SkillSummary = Static<typeof SkillSummarySchema>;

export const SkillSchema = Type.Object({
  ...SkillSummarySchema.properties,
  version,
  description: text(4000),
  steps: Type.Array(SkillStepSchema, { minItems: 1, maxItems: 24 }),
  note: nullableText,
  origin: Type.Union([Type.Literal('manual'), Type.Literal('optimize')]),
  createdAt: stamp,
  versions: Type.Array(Type.Object({
    version,
    title: requiredText(200),
    note: nullableText,
    origin: Type.Union([Type.Literal('manual'), Type.Literal('optimize')]),
    createdAt: stamp,
    isActive: Type.Boolean(),
  }, strict)),
}, strict);
export type Skill = Static<typeof SkillSchema>;

export const CaseSplitSchema = Type.Union([Type.Literal('tuning'), Type.Literal('review')]);
export type CaseSplit = Static<typeof CaseSplitSchema>;
export const CaseStatusSchema = Type.Union([
  Type.Literal('active'), Type.Literal('suggested'), Type.Literal('dismissed'),
]);
export type CaseStatus = Static<typeof CaseStatusSchema>;
export const CaseSourceSchema = Type.Union([
  Type.Literal('manual'), Type.Literal('failure'), Type.Literal('ai'),
]);
export type CaseSource = Static<typeof CaseSourceSchema>;

export const LabCaseSchema = Type.Object({
  caseId: id,
  title: requiredText(200),
  input: requiredText(20_000),
  expected: text(4000),
  forbidden: text(4000),
  allowedActions: text(4000),
  split: CaseSplitSchema,
  status: CaseStatusSchema,
  sourceKind: CaseSourceSchema,
  sourceSnapshot: nullableText,
  revision,
  createdAt: stamp,
  updatedAt: stamp,
}, strict);
export type LabCase = Static<typeof LabCaseSchema>;

export const JobKindSchema = Type.Union([
  Type.Literal('expand_cases'), Type.Literal('trial'), Type.Literal('optimize'),
]);
export type JobKind = Static<typeof JobKindSchema>;
export const JobStatusSchema = Type.Union([
  Type.Literal('queued'), Type.Literal('running'), Type.Literal('succeeded'),
  Type.Literal('failed'), Type.Literal('budget_exhausted'), Type.Literal('cancelled'),
]);
export type JobStatus = Static<typeof JobStatusSchema>;

export const JobSummarySchema = Type.Object({
  jobId: id,
  kind: JobKindSchema,
  targetKind: Type.Union([Type.Literal('prompt'), Type.Literal('skill'), Type.Literal('cases'), Type.Null()]),
  targetId: Type.Union([id, Type.Null()]),
  status: JobStatusSchema,
  progress: Type.Integer({ minimum: 0, maximum: 100 }),
  roundsUsed: Type.Integer({ minimum: 0 }),
  budgetRounds: Type.Integer({ minimum: 0 }),
  callsUsed: Type.Integer({ minimum: 0 }),
  budgetCalls: Type.Integer({ minimum: 0 }),
  createdAt: stamp,
  finishedAt: Type.Union([stamp, Type.Null()]),
  error: nullableText,
}, strict);
export type JobSummary = Static<typeof JobSummarySchema>;

export const JobSchema = Type.Object({
  ...JobSummarySchema.properties,
  spec: Type.Unknown(),
  result: Type.Unknown(),
}, strict);
export type LabJob = Static<typeof JobSchema>;

export const LabModelSchema = Type.Object({
  modelId: id,
  model: requiredText(200),
  isDefault: Type.Boolean(),
}, strict);
export type LabModel = Static<typeof LabModelSchema>;

export const BootstrapSchema = Type.Object({
  prompts: Type.Array(PromptSummarySchema),
  skills: Type.Array(SkillSummarySchema),
  cases: Type.Array(LabCaseSchema),
  jobs: Type.Array(JobSummarySchema),
  models: Type.Array(LabModelSchema),
}, strict);
export type LabBootstrap = Static<typeof BootstrapSchema>;

export const PromptSaveInputSchema = Type.Object({
  promptId: Type.Optional(id),
  expectedRevision: Type.Optional(revision),
  title: requiredText(200),
  system: text(40_000),
  template: requiredText(40_000),
  variables: Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { maxItems: 32 }),
  note: Type.Optional(text(2000)),
}, strict);
export type PromptSaveInput = Static<typeof PromptSaveInputSchema>;

export const SkillSaveInputSchema = Type.Object({
  skillId: Type.Optional(id),
  expectedRevision: Type.Optional(revision),
  title: requiredText(200),
  description: text(4000),
  steps: Type.Array(SkillStepSchema, { minItems: 1, maxItems: 24 }),
  note: Type.Optional(text(2000)),
}, strict);
export type SkillSaveInput = Static<typeof SkillSaveInputSchema>;

export const CaseSaveInputSchema = Type.Object({
  caseId: Type.Optional(id),
  expectedRevision: Type.Optional(revision),
  title: requiredText(200),
  input: requiredText(20_000),
  expected: text(4000),
  forbidden: text(4000),
  allowedActions: text(4000),
  split: CaseSplitSchema,
}, strict);
export type CaseSaveInput = Static<typeof CaseSaveInputSchema>;

export const TargetKindSchema = Type.Union([Type.Literal('prompt'), Type.Literal('skill')]);
export type TargetKind = Static<typeof TargetKindSchema>;

export const ReviewDecisionSchema = Type.Union([
  Type.Literal('left'),
  Type.Literal('right'),
  Type.Literal('tie'),
  Type.Literal('unqualified'),
]);
export type ReviewDecision = Static<typeof ReviewDecisionSchema>;

export const ReviewTraceStepSchema = Type.Object({
  step: Type.Integer({ minimum: 0 }),
  title: Type.String(),
  kind: Type.Union([Type.Literal('model'), Type.Literal('tool')]),
  status: Type.Union([Type.Literal('succeeded'), Type.Literal('failed')]),
  output: Type.String(),
  modelId: Type.Optional(Type.String()),
  reportedModel: Type.Optional(Type.String()),
  usage: Type.Optional(Type.Unknown()),
  error: Type.Optional(Type.String()),
}, strict);
export type ReviewTraceStep = Static<typeof ReviewTraceStepSchema>;

export const ReviewAttemptSchema = Type.Object({
  caseId: id,
  side: Type.Union([Type.Literal('base'), Type.Literal('candidate')]),
  repeat: Type.Integer({ minimum: 1 }),
  status: Type.Union([
    Type.Literal('succeeded'),
    Type.Literal('failed'),
    Type.Literal('budget_exhausted'),
  ]),
  output: Type.String(),
  error: Type.Union([Type.String(), Type.Null()]),
  durationMs: Type.Integer({ minimum: 0 }),
  calls: Type.Integer({ minimum: 0 }),
  reportedModels: Type.Array(Type.String()),
  checks: Type.Object({
    expected: Type.Union([Type.Boolean(), Type.Null()]),
    forbidden: Type.Union([Type.Boolean(), Type.Null()]),
  }, strict),
  trace: Type.Array(ReviewTraceStepSchema),
}, strict);
export type ReviewAttempt = Static<typeof ReviewAttemptSchema>;

export const ReviewCandidateSchema = Type.Object({
  status: Type.Union([
    Type.Literal('succeeded'),
    Type.Literal('failed'),
    Type.Literal('budget_exhausted'),
  ]),
  output: Type.String(),
  error: Type.Union([Type.String(), Type.Null()]),
}, strict);
export type ReviewCandidate = Static<typeof ReviewCandidateSchema>;

export const ReviewRevealedAttemptSchema = Type.Object({
  ...ReviewAttemptSchema.properties,
  version,
}, strict);
export type ReviewRevealedAttempt = Static<typeof ReviewRevealedAttemptSchema>;

export const ReviewRevealSchema = Type.Object({
  leftSide: Type.Union([Type.Literal('base'), Type.Literal('candidate')]),
  rightSide: Type.Union([Type.Literal('base'), Type.Literal('candidate')]),
  leftVersion: version,
  rightVersion: version,
  left: ReviewRevealedAttemptSchema,
  right: ReviewRevealedAttemptSchema,
}, strict);
export type ReviewReveal = Static<typeof ReviewRevealSchema>;

export const BlindReviewItemSchema = Type.Object({
  itemIndex: Type.Integer({ minimum: 0 }),
  caseId: id,
  caseTitle: requiredText(200),
  caseInput: requiredText(20_000),
  repeat: Type.Integer({ minimum: 1 }),
  revision,
  left: ReviewCandidateSchema,
  right: ReviewCandidateSchema,
  decision: Type.Union([ReviewDecisionSchema, Type.Null()]),
  revealed: Type.Boolean(),
  reveal: Type.Union([ReviewRevealSchema, Type.Null()]),
}, strict);
export type BlindReviewItem = Static<typeof BlindReviewItemSchema>;

export const BlindReviewSummarySchema = Type.Object({
  reviewId: id,
  jobId: id,
  targetKind: TargetKindSchema,
  targetId: id,
  purpose: Type.Union([Type.Literal('trial'), Type.Literal('review')]),
  baseVersion: version,
  candidateVersion: version,
  total: Type.Integer({ minimum: 0 }),
  decided: Type.Integer({ minimum: 0 }),
  createdAt: stamp,
  finishedAt: Type.Union([stamp, Type.Null()]),
}, strict);
export type BlindReviewSummary = Static<typeof BlindReviewSummarySchema>;

export const BlindReviewSchema = Type.Object({
  ...BlindReviewSummarySchema.properties,
  items: Type.Array(BlindReviewItemSchema),
}, strict);
export type BlindReview = Static<typeof BlindReviewSchema>;

export const labDDL = `
CREATE TABLE IF NOT EXISTS lab_prompts (
  prompt_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  revision INTEGER NOT NULL,
  active_version INTEGER NOT NULL,
  previous_version INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS lab_prompt_versions (
  prompt_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  system TEXT NOT NULL,
  template TEXT NOT NULL,
  variables_json TEXT NOT NULL,
  note TEXT,
  origin TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (prompt_id, version)
) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS lab_skills (
  skill_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  revision INTEGER NOT NULL,
  active_version INTEGER NOT NULL,
  previous_version INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS lab_skill_versions (
  skill_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  steps_json TEXT NOT NULL,
  note TEXT,
  origin TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (skill_id, version)
) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS lab_cases (
  case_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  input TEXT NOT NULL,
  expected TEXT NOT NULL,
  forbidden TEXT NOT NULL,
  allowed_actions TEXT NOT NULL,
  split TEXT NOT NULL,
  status TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  source_snapshot TEXT,
  revision INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS lab_cases_status ON lab_cases(status, updated_at DESC);
CREATE TABLE IF NOT EXISTS lab_jobs (
  job_id TEXT PRIMARY KEY,
  namespace TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_kind TEXT,
  target_id TEXT,
  spec_json TEXT NOT NULL,
  status TEXT NOT NULL,
  progress INTEGER NOT NULL,
  rounds_used INTEGER NOT NULL,
  budget_rounds INTEGER NOT NULL,
  calls_used INTEGER NOT NULL,
  budget_calls INTEGER NOT NULL,
  result_json TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  lease_token TEXT,
  lease_until INTEGER,
  cancel_requested INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX IF NOT EXISTS lab_jobs_queue ON lab_jobs(status, created_at);
CREATE TABLE IF NOT EXISTS lab_reviews (
  review_id TEXT PRIMARY KEY,
  namespace TEXT NOT NULL,
  job_id TEXT NOT NULL UNIQUE,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  base_version INTEGER NOT NULL,
  candidate_version INTEGER NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS lab_reviews_namespace ON lab_reviews(namespace, created_at DESC);
CREATE TABLE IF NOT EXISTS lab_review_items (
  review_id TEXT NOT NULL,
  item_index INTEGER NOT NULL,
  case_id TEXT NOT NULL,
  case_title TEXT NOT NULL,
  case_input TEXT NOT NULL,
  repeat INTEGER NOT NULL,
  left_side TEXT NOT NULL,
  left_attempt_json TEXT NOT NULL,
  right_attempt_json TEXT NOT NULL,
  decision TEXT,
  revision INTEGER NOT NULL,
  decided_at TEXT,
  PRIMARY KEY (review_id, item_index)
) STRICT, WITHOUT ROWID;
`;

export type JobTargetKind = TargetKind | 'cases' | null;

export interface PromptSnapshot {
  targetKind: 'prompt';
  targetId: string;
  version: number;
  title: string;
  system: string;
  template: string;
  variables: string[];
  modelBinding: { modelId: string; version: number };
}

export interface SkillSnapshot {
  targetKind: 'skill';
  targetId: string;
  version: number;
  title: string;
  description: string;
  steps: SkillStep[];
  modelBindings: Record<string, { modelId: string; version: number }>;
}

export type TargetSnapshot = PromptSnapshot | SkillSnapshot;

export interface CaseSnapshot {
  caseId: string;
  title: string;
  input: string;
  expected: string;
  forbidden: string;
  allowedActions: string;
  split: CaseSplit;
  revision: number;
}
