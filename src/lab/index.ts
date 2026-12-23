import { Type } from '@sinclair/typebox';
import { defineOperation, OperationError } from '../core/index.ts';
import {
  BlindReviewSummarySchema,
  BlindReviewSchema,
  BootstrapSchema,
  CaseSaveInputSchema,
  CaseSplitSchema,
  JobKindSchema,
  JobSchema,
  JobSummarySchema,
  LabCaseSchema,
  PromptSaveInputSchema,
  PromptSchema,
  ReviewDecisionSchema,
  SkillSaveInputSchema,
  SkillSchema,
  TargetKindSchema,
  type CaseSnapshot,
  type TargetSnapshot,
} from './schema.ts';
import {
  activatePrompt,
  activateSkill,
  createBlindReview,
  createJob,
  decideBlindReview,
  importFailureCase,
  listBlindReviews,
  listJobs,
  makeCaseSnapshots,
  makeTargetSnapshot,
  modelBinding,
  readBlindReview,
  readBootstrap,
  readJob,
  readPrompt,
  readSkill,
  requireLabOwner,
  reviewCase,
  rollbackPrompt,
  rollbackSkill,
  saveCase,
  savePromptVersion,
  saveSkillVersion,
} from './store.ts';

export { labDDL } from './schema.ts';
export { startLabWorker } from './worker.ts';
export { processNextLabJob } from './runner.ts';
export { seedPrompts } from './prompts.ts';

const strict = { additionalProperties: false } as const;
const id = Type.String({ minLength: 1, maxLength: 100, pattern: '^[A-Za-z0-9][A-Za-z0-9_-]*$' });
const version = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const revision = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const budget = Type.Integer({ minimum: 1, maximum: 200 });
const rounds = Type.Integer({ minimum: 1, maximum: 12 });

function modelCallCount(target: TargetSnapshot) {
  if (target.targetKind === 'prompt') return 1;
  return target.steps.filter(step => step.kind === 'model').length;
}

function estimateTrialCalls(base: TargetSnapshot, candidate: TargetSnapshot | null, cases: number, repeats: number) {
  const perCase = modelCallCount(base) + (candidate ? modelCallCount(candidate) : 0);
  return Math.min(200, Math.max(1, perCase * cases * repeats));
}

const ImportFailureSchema = Type.Object({
  title: Type.String({ minLength: 1, maxLength: 200 }),
  input: Type.String({ minLength: 1, maxLength: 20_000 }),
  expected: Type.String({ maxLength: 4000 }),
  forbidden: Type.String({ maxLength: 4000 }),
  allowedActions: Type.String({ maxLength: 4000 }),
  split: CaseSplitSchema,
  sourceSnapshot: Type.String({ minLength: 1, maxLength: 20_000 }),
}, strict);

const ExpandSchema = Type.Object({
  topic: Type.String({ minLength: 1, maxLength: 2000 }),
  count: Type.Integer({ minimum: 1, maximum: 8 }),
  split: CaseSplitSchema,
  modelId: Type.Optional(id),
}, strict);

const TrialSchema = Type.Object({
  targetKind: TargetKindSchema,
  targetId: id,
  baseVersion: version,
  candidateVersion: Type.Optional(version),
  caseIds: Type.Array(id, { minItems: 1, maxItems: 50 }),
  repeats: Type.Optional(Type.Integer({ minimum: 1, maximum: 3 })),
  purpose: Type.Optional(Type.Union([Type.Literal('trial'), Type.Literal('review')])),
  budgetCalls: Type.Optional(budget),
}, strict);

const OptimizeSchema = Type.Object({
  targetKind: TargetKindSchema,
  targetId: id,
  baseVersion: version,
  caseIds: Type.Array(id, { minItems: 1, maxItems: 50 }),
  rounds,
  maxCalls: budget,
  modelId: Type.Optional(id),
}, strict);

const ReviewListSchema = Type.Object({
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
}, strict);

const ReviewDecideSchema = Type.Object({
  reviewId: id,
  itemIndex: Type.Integer({ minimum: 0, maximum: 10_000 }),
  decision: ReviewDecisionSchema,
  expectedRevision: revision,
}, strict);

const ReviewListOutputSchema = Type.Object({
  items: Type.Array(BlindReviewSummarySchema),
}, strict);

export const labOperations = [
  defineOperation({
    id: 'lab.bootstrap', effect: 'read',
    description: 'Web owner only. Read the AI lab workspace: prompts, custom skills, test cases, recent reports, and configured text models without secrets.',
    inputSchema: Type.Object({}, strict), outputSchema: BootstrapSchema,
    run(_, ctx) { requireLabOwner(ctx); return readBootstrap(ctx.db); },
  }),
  defineOperation({
    id: 'lab.prompts.get', effect: 'read',
    description: 'Web owner only. Read a prompt, its immutable version history, and the selected version. Omit version for the latest saved version.',
    inputSchema: Type.Object({ promptId: id, version: Type.Optional(version) }, strict), outputSchema: PromptSchema,
    run({ promptId, version }, ctx) { requireLabOwner(ctx); return readPrompt(ctx.db, promptId, version); },
  }),
  defineOperation({
    id: 'lab.prompts.save', effect: 'write',
    description: 'Web owner only. Create a prompt or save a new immutable version with system instructions, task template, and variables. A candidate never replaces the active version.',
    inputSchema: PromptSaveInputSchema, outputSchema: PromptSchema,
    run(input, ctx) { requireLabOwner(ctx); return savePromptVersion(ctx.db, input); },
  }),
  defineOperation({
    id: 'lab.prompts.activate', effect: 'write',
    description: 'Web owner only. Manually activate an existing prompt version after an explicit author decision. The previous active version is retained for rollback.',
    inputSchema: Type.Object({ promptId: id, version, expectedRevision: revision }, strict), outputSchema: PromptSchema,
    run({ promptId, version, expectedRevision }, ctx) {
      requireLabOwner(ctx); return activatePrompt(ctx.db, promptId, version, expectedRevision);
    },
  }),
  defineOperation({
    id: 'lab.prompts.rollback', effect: 'write',
    description: 'Web owner only. Manually roll back a prompt to its previous active version and retain the replaced version as the next rollback target.',
    inputSchema: Type.Object({ promptId: id, expectedRevision: revision }, strict), outputSchema: PromptSchema,
    run({ promptId, expectedRevision }, ctx) {
      requireLabOwner(ctx); return rollbackPrompt(ctx.db, promptId, expectedRevision);
    },
  }),
  defineOperation({
    id: 'lab.skills.get', effect: 'read',
    description: 'Web owner only. Read a custom multi-step skill, its ordered model and safe tool steps, and its version history.',
    inputSchema: Type.Object({ skillId: id, version: Type.Optional(version) }, strict), outputSchema: SkillSchema,
    run({ skillId, version }, ctx) { requireLabOwner(ctx); return readSkill(ctx.db, skillId, version); },
  }),
  defineOperation({
    id: 'lab.skills.save', effect: 'write',
    description: 'Web owner only. Create a skill or save a new immutable candidate version with ordered text-model steps and safe deterministic tools. Candidates never auto-activate.',
    inputSchema: SkillSaveInputSchema, outputSchema: SkillSchema,
    run(input, ctx) { requireLabOwner(ctx); return saveSkillVersion(ctx.db, input); },
  }),
  defineOperation({
    id: 'lab.skills.activate', effect: 'write',
    description: 'Web owner only. Manually activate a skill version and retain the previously active version for rollback.',
    inputSchema: Type.Object({ skillId: id, version, expectedRevision: revision }, strict), outputSchema: SkillSchema,
    run({ skillId, version, expectedRevision }, ctx) {
      requireLabOwner(ctx); return activateSkill(ctx.db, skillId, version, expectedRevision);
    },
  }),
  defineOperation({
    id: 'lab.skills.rollback', effect: 'write',
    description: 'Web owner only. Manually roll back a skill to its previous active version.',
    inputSchema: Type.Object({ skillId: id, expectedRevision: revision }, strict), outputSchema: SkillSchema,
    run({ skillId, expectedRevision }, ctx) {
      requireLabOwner(ctx); return rollbackSkill(ctx.db, skillId, expectedRevision);
    },
  }),
  defineOperation({
    id: 'lab.cases.save', effect: 'write',
    description: 'Web owner only. Create or edit a manual test case with fixed input, expected facts, forbidden content, allowed actions, and tuning or review split.',
    inputSchema: CaseSaveInputSchema, outputSchema: LabCaseSchema,
    run(input, ctx) { requireLabOwner(ctx); return saveCase(ctx.db, input); },
  }),
  defineOperation({
    id: 'lab.cases.import_failure', effect: 'write',
    description: 'Web owner only. Save a clearly marked failure-import case with the original failure snapshot preserved as evidence. It does not modify the source task or gallery.',
    inputSchema: ImportFailureSchema, outputSchema: LabCaseSchema,
    run(input, ctx) { requireLabOwner(ctx); return importFailureCase(ctx.db, input); },
  }),
  defineOperation({
    id: 'lab.cases.review', effect: 'write',
    description: 'Web owner only. Accept or dismiss an AI-suggested case. Suggested cases are never used in trials until explicitly accepted.',
    inputSchema: Type.Object({
      caseId: id, expectedRevision: revision,
      action: Type.Union([Type.Literal('accept'), Type.Literal('dismiss')]),
    }, strict), outputSchema: LabCaseSchema,
    run({ caseId, expectedRevision, action }, ctx) {
      requireLabOwner(ctx); return reviewCase(ctx.db, caseId, expectedRevision, action);
    },
  }),
  defineOperation({
    id: 'lab.cases.expand', effect: 'write',
    description: 'Web owner only. Queue one real model call to propose additional test cases. Proposals are saved as suggestions for author review, not accepted automatically.',
    inputSchema: ExpandSchema, outputSchema: JobSchema,
    run({ topic, count, split, modelId }, ctx) {
      requireLabOwner(ctx);
      const optimizer = modelBinding(ctx.db, modelId ?? null);
      return createJob(ctx.db, ctx.namespace!, 'expand_cases', 'cases', null,
        { topic: topic.trim(), count, split, optimizer }, 0, 1);
    },
  }),
  defineOperation({
    id: 'lab.jobs.create_trial', effect: 'write',
    description: 'Web owner only. Queue an A/B or independent review run using fixed case snapshots and pinned model connections. Normal trials use tuning cases only; review runs use the independent review split only. No active version is changed.',
    inputSchema: TrialSchema, outputSchema: JobSchema,
    run(input, ctx) {
      requireLabOwner(ctx);
      const purpose = input.purpose ?? 'trial';
      const base = makeTargetSnapshot(ctx.db, input.targetKind, input.targetId, input.baseVersion);
      const candidate = input.candidateVersion === undefined
        ? null
        : makeTargetSnapshot(ctx.db, input.targetKind, input.targetId, input.candidateVersion);
      if (candidate && candidate.version === base.version) {
        throw new OperationError(400, 'lab_same_version', '当前版和候选版不能是同一个版本。');
      }
      const repeats = input.repeats ?? 1;
      const cases: CaseSnapshot[] = makeCaseSnapshots(ctx.db, input.caseIds, purpose === 'review' ? 'review' : 'tuning');
      const budgetCalls = input.budgetCalls ?? estimateTrialCalls(base, candidate, cases.length, repeats);
      return createJob(ctx.db, ctx.namespace!, 'trial', input.targetKind, input.targetId,
        { purpose, base, candidate, cases, repeats }, 0, budgetCalls);
    },
  }),
  defineOperation({
    id: 'lab.jobs.optimize', effect: 'write',
    description: 'Web owner only. Queue a real multi-round optimization within explicit round and model-call budgets. Only tuning cases are used; each round saves a candidate version and never activates it. The review split remains untouched.',
    inputSchema: OptimizeSchema, outputSchema: JobSchema,
    run(input, ctx) {
      requireLabOwner(ctx);
      const base = makeTargetSnapshot(ctx.db, input.targetKind, input.targetId, input.baseVersion);
      const cases = makeCaseSnapshots(ctx.db, input.caseIds, 'tuning');
      const optimizer = modelBinding(ctx.db, input.modelId ?? null);
      const defaultBinding = modelBinding(ctx.db, null);
      return createJob(ctx.db, ctx.namespace!, 'optimize', input.targetKind, input.targetId,
        { targetKind: input.targetKind, targetId: input.targetId, base, cases, rounds: input.rounds, optimizer, defaultBinding },
        input.rounds, input.maxCalls);
    },
  }),
  defineOperation({
    id: 'lab.jobs.get', effect: 'read',
    description: 'Web owner only. Read one lab job with budget use, round count, attempt outputs, rule checks, model-reported identities, and report. Use a fresh step while polling.',
    inputSchema: Type.Object({ jobId: id }, strict), outputSchema: JobSchema,
    run({ jobId }, ctx) { requireLabOwner(ctx); return readJob(ctx.db, jobId, ctx.namespace!); },
  }),
  defineOperation({
    id: 'lab.jobs.list', effect: 'read',
    description: 'Web owner only. List recent lab reports and queued or running jobs, optionally filtered by job kind.',
    inputSchema: Type.Object({
      kind: Type.Optional(JobKindSchema),
      limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
    }, strict), outputSchema: Type.Object({ items: Type.Array(JobSummarySchema) }, strict),
    run({ kind, limit = 30 }, ctx) {
      requireLabOwner(ctx); return { items: listJobs(ctx.db, limit, kind) };
    },
  }),
  defineOperation({
    id: 'lab.reviews.create', effect: 'write',
    description: 'Web owner only. Create or reopen an isolated blind review for a completed two-version trial. Each case and repeat is paired by case id, with the left and right version order randomized and hidden until the author decides. This never activates a version.',
    inputSchema: Type.Object({ jobId: id }, strict), outputSchema: BlindReviewSchema,
    run({ jobId }, ctx) {
      requireLabOwner(ctx); return createBlindReview(ctx.db, jobId, ctx.namespace!);
    },
  }),
  defineOperation({
    id: 'lab.reviews.get', effect: 'read',
    description: 'Web owner only. Read a saved blind review for replay. Version identities and attempt details remain hidden for undecided items and are revealed only after a decision.',
    inputSchema: Type.Object({ reviewId: id }, strict), outputSchema: BlindReviewSchema,
    run({ reviewId }, ctx) {
      requireLabOwner(ctx); return readBlindReview(ctx.db, reviewId, ctx.namespace!);
    },
  }),
  defineOperation({
    id: 'lab.reviews.list', effect: 'read',
    description: 'Web owner only. List saved blind reviews in the isolated lab evaluation area for replay.',
    inputSchema: ReviewListSchema, outputSchema: ReviewListOutputSchema,
    run({ limit = 30 }, ctx) {
      requireLabOwner(ctx); return { items: listBlindReviews(ctx.db, limit) };
    },
  }),
  defineOperation({
    id: 'lab.reviews.decide', effect: 'write',
    description: 'Web owner only. Save the author\'s blind choice (left, right, tie, or neither acceptable) for one matched result and reveal the version mapping and attempt details. It never changes the active prompt or skill version.',
    inputSchema: ReviewDecideSchema, outputSchema: BlindReviewSchema,
    run({ reviewId, itemIndex, decision, expectedRevision }, ctx) {
      requireLabOwner(ctx);
      return decideBlindReview(ctx.db, reviewId, itemIndex, expectedRevision, decision, ctx.namespace!);
    },
  }),
];
