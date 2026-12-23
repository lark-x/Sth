import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { modelOperations } from '../src/annotations/models.ts';
import { annotationDDL } from '../src/annotations/schema.ts';
import { Operations, operationsDDL } from '../src/core/index.ts';
import { labDDL, labOperations, processNextLabJob, startLabWorker } from '../src/lab/index.ts';

const owner = 'web:owner';

type Prompt = {
  promptId: string; version: number; activeVersion: number; previousVersion: number | null;
  revision: number; title: string; system: string; template: string;
  versions: Array<{ version: number; isActive: boolean; origin: string }>;
};
type Skill = {
  skillId: string; version: number; activeVersion: number; previousVersion: number | null;
  revision: number; steps: Array<{ kind: string; title: string; modelId?: string | null; template?: string; tool?: string }>;
  versions: Array<{ version: number; isActive: boolean }>;
};
type LabCase = {
  caseId: string; title: string; sourceKind: string; sourceSnapshot: string | null;
  status: string; split: string; revision: number;
};
type Job = {
  jobId: string; status: string; callsUsed: number; roundsUsed: number; budgetCalls: number;
  error: string | null; result: Record<string, unknown> | null;
};
type BlindReview = {
  purpose: 'review' | 'trial';
  reviewId: string; jobId: string; decided: number; total: number; finishedAt: string | null;
  items: Array<{
    itemIndex: number; caseId: string; caseTitle: string; caseInput: string; repeat: number;
    revision: number; decision: string | null; revealed: boolean;
    left: { status: string; output: string; error: string | null };
    right: { status: string; output: string; error: string | null };
    reveal: null | {
      leftSide: string; rightSide: string; leftVersion: number; rightVersion: number;
      left: {
        version: number; output: string; checks: { expected: boolean | null; forbidden: boolean | null };
        reportedModels: string[];
      };
      right: {
        version: number; output: string; checks: { expected: boolean | null; forbidden: boolean | null };
        reportedModels: string[];
      };
    };
  }>;
};

function setup(t: TestContext) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(operationsDDL + annotationDDL + labDDL);
  const core = new Operations(db, [...modelOperations, ...labOperations]);
  function call<T>(operationId: string, input: object, namespace = owner) {
    return core.invoke(namespace, { operationId, input, stepId: randomUUID() }).result as T;
  }
  call('generation.models.change', {
    expectedRevision: 0,
    change: {
      action: 'save',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'lab-test-model',
      selfHosted: true,
    },
  });
  return { db, call };
}

function promptInput(title: string, template: string, extra: object = {}) {
  return { title, system: '', template, variables: ['input'], ...extra };
}

function fakeModel() {
  const calls: Array<{ system: string; user: string }> = [];
  const request: typeof fetch = async (_input, init) => {
    const payload = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> };
    const system = payload.messages.find(item => item.role === 'system')?.content ?? '';
    const user = payload.messages.find(item => item.role === 'user')?.content ?? '';
    calls.push({ system, user });
    let content = '未分类输出';
    if (system.includes('测试案例设计师')) {
      content = JSON.stringify([
        { title: '黎明空站台', input: '黎明，无人的站台', expected: '无人', forbidden: '行人', allowedActions: '只输出文字' },
      ]);
    } else if (system.includes('提示词与 Skill 优化器')) {
      if (user.includes('"steps"')) {
        content = JSON.stringify({
          steps: [{ kind: 'model', title: '整理', template: '只输出：无人', modelId: null }],
          note: '保留无人约束',
        });
      } else {
        content = JSON.stringify({ system: '', template: '只输出：无人', note: '保留无人约束' });
      }
    } else if (system.includes('Skill')) {
      content = user.includes('上一步结果') ? '最终：保留暖灯' : '  保留暖灯  ';
    } else if (user.includes('只输出：有人')) {
      content = 'FORBIDDEN_TOKEN';
    } else if (user.includes('只输出：无人')) {
      content = 'EXPECTED_TOKEN';
    }
    return Response.json({
      model: 'reported-lab-model',
      choices: [{ message: { content } }],
      usage: { total_tokens: 10 },
    });
  };
  return { request, calls };
}

function recordingModel(
  reply: (body: { model: string; messages: Array<{ role: string; content: string }> }) => string | Response | Promise<string | Response>,
) {
  const requests: Array<{
    url: string; model: string; messages: Array<{ role: string; content: string }>;
    authorization: string | null;
  }> = [];
  const request: typeof fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body)) as {
      model: string; messages: Array<{ role: string; content: string }>;
    };
    requests.push({
      url: String(input),
      model: body.model,
      messages: body.messages,
      authorization: new Headers(init?.headers).get('authorization'),
    });
    const result = await reply(body);
    if (result instanceof Response) return result;
    return Response.json({
      model: 'reported-lab-model',
      choices: [{ message: { content: result } }],
      usage: { total_tokens: 10 },
    });
  };
  return { request, requests };
}

function addModel(call: <T>(operationId: string, input: object) => T, name: string, baseUrl = 'http://127.0.0.1:11434/v1') {
  const settings = call<{ revision: number }>('generation.models.read', {});
  const saved = call<{ items: Array<{ modelId: string; model: string }> }>('generation.models.change', {
    expectedRevision: settings.revision,
    change: { action: 'save', baseUrl, model: name, selfHosted: true },
  });
  return saved.items.find(item => item.model === name)!;
}

async function drain(db: DatabaseSync, request: typeof fetch) {
  const signal = new AbortController().signal;
  while (await processNextLabJob(db, signal, request)) {
    // Process each queued job in creation order.
  }
}

test('prompt versions, real A/B trial, independent review, activation and rollback', async t => {
  const { db, call } = setup(t);
  assert.throws(() => call('lab.bootstrap', {}, 'connection:other'), { code: 'lab_owner_only' });

  const v1 = call<Prompt>('lab.prompts.save', promptInput('画面构思', '只输出：有人'));
  assert.equal(v1.activeVersion, 1);
  const v2 = call<Prompt>('lab.prompts.save', promptInput('画面构思', '只输出：无人', {
    promptId: v1.promptId, expectedRevision: v1.revision, note: '保留无人限制',
  }));
  assert.equal(v2.version, 2);
  assert.equal(v2.activeVersion, 1, 'saving a candidate must not activate it');

  const tuning = call<LabCase>('lab.cases.save', {
    title: '空渡口', input: '雨停后的渡口', expected: 'EXPECTED_TOKEN', forbidden: 'FORBIDDEN_TOKEN',
    allowedActions: '只输出文字', split: 'tuning',
  });
  const review = call<LabCase>('lab.cases.save', {
    title: '空站台', input: '黎明站台', expected: 'EXPECTED_TOKEN', forbidden: 'FORBIDDEN_TOKEN',
    allowedActions: '只输出文字', split: 'review',
  });
  assert.throws(() => call('lab.jobs.create_trial', {
    targetKind: 'prompt', targetId: v1.promptId, baseVersion: 1, candidateVersion: 2,
    caseIds: [tuning.caseId], purpose: 'review',
  }), (error: { code?: string }) => error.code === 'lab_case_split_mismatch');

  const trial = call<Job>('lab.jobs.create_trial', {
    targetKind: 'prompt', targetId: v1.promptId, baseVersion: 1, candidateVersion: 2,
    caseIds: [tuning.caseId], repeats: 1, purpose: 'trial', budgetCalls: 2,
  });
  const { request, calls } = fakeModel();
  await drain(db, request);
  const report = call<Job>('lab.jobs.get', { jobId: trial.jobId });
  assert.equal(report.status, 'succeeded');
  assert.equal(report.callsUsed, 2);
  assert.equal(calls.length, 2);
  for (const sent of calls) assert.doesNotMatch(sent.user, /EXPECTED_TOKEN|FORBIDDEN_TOKEN/);
  const attempts = report.result!.attempts as Array<{
    side: string; output: string; checks: { expected: boolean; forbidden: boolean };
    reportedModels: string[];
  }>;
  assert.equal(attempts.find(item => item.side === 'base')?.checks.forbidden, false);
  assert.equal(attempts.find(item => item.side === 'candidate')?.output, 'EXPECTED_TOKEN');
  assert.equal(attempts.find(item => item.side === 'candidate')?.checks.expected, true);
  assert.equal(attempts.find(item => item.side === 'candidate')?.checks.forbidden, true);
  assert.deepEqual(attempts.find(item => item.side === 'candidate')?.reportedModels, ['reported-lab-model']);
  assert.equal(call<Prompt>('lab.prompts.get', { promptId: v1.promptId }).activeVersion, 1);

  const reviewJob = call<Job>('lab.jobs.create_trial', {
    targetKind: 'prompt', targetId: v1.promptId, baseVersion: 1, candidateVersion: 2,
    caseIds: [review.caseId], purpose: 'review',
  });
  await drain(db, request);
  assert.equal(call<Job>('lab.jobs.get', { jobId: reviewJob.jobId }).status, 'succeeded');

  const activated = call<Prompt>('lab.prompts.activate', {
    promptId: v1.promptId, version: 2, expectedRevision: v2.revision,
  });
  assert.equal(activated.activeVersion, 2);
  assert.equal(activated.previousVersion, 1);
  const rolledBack = call<Prompt>('lab.prompts.rollback', {
    promptId: v1.promptId, expectedRevision: activated.revision,
  });
  assert.equal(rolledBack.activeVersion, 1);
  assert.equal(rolledBack.previousVersion, 2);
});

test('failure import keeps evidence and AI expansion remains suggestions until accepted', async t => {
  const { db, call } = setup(t);
  const imported = call<LabCase>('lab.cases.import_failure', {
    title: '暖灯版出现行人', input: '空渡口，暖灯，无人', expected: '无人', forbidden: '行人',
    allowedActions: '只输出文字', split: 'tuning', sourceSnapshot: '结果图中出现撑伞行人；原提示词保留「画面无人」。',
  });
  assert.equal(imported.sourceKind, 'failure');
  assert.match(imported.sourceSnapshot ?? '', /画面无人/);
  const prompt = call<Prompt>('lab.prompts.save', promptInput('扩写检查', '只输出：无人'));

  const job = call<Job>('lab.cases.expand', { topic: '空站台与人物约束', count: 3, split: 'tuning' });
  const { request } = fakeModel();
  await drain(db, request);
  const done = call<Job>('lab.jobs.get', { jobId: job.jobId });
  assert.equal(done.status, 'succeeded');
  const ids = done.result!.suggestedCaseIds as string[];
  assert.equal(ids.length, 1);
  const suggestion = call<{ cases: LabCase[] }>('lab.bootstrap', {}).cases.find(item => item.caseId === ids[0])!;
  assert.equal(suggestion.status, 'suggested');
  assert.equal(suggestion.sourceKind, 'ai');
  assert.throws(() => call('lab.jobs.create_trial', {
    targetKind: 'prompt', targetId: prompt.promptId, baseVersion: 1, caseIds: [ids[0]],
  }), { code: 'lab_case_inactive' });
  const accepted = call<LabCase>('lab.cases.review', {
    caseId: suggestion.caseId, expectedRevision: suggestion.revision, action: 'accept',
  });
  assert.equal(accepted.status, 'active');
});

test('skill runs ordered model and safe tool steps with real per-step tracing', async t => {
  const { db, call } = setup(t);
  const skill = call<Skill>('lab.skills.save', {
    title: '约束整理', description: '模型提取后整理文本，再输出',
    steps: [
      { kind: 'model', title: '提取', template: '{{input}}', modelId: null },
      { kind: 'tool', title: '整理空白', tool: 'normalize_text' },
      { kind: 'model', title: '复述', template: '保留约束', modelId: null },
    ],
  });
  const testCase = call<LabCase>('lab.cases.save', {
    title: '保留暖灯', input: '空渡口，保留暖灯', expected: '保留暖灯', forbidden: '浓雾',
    allowedActions: '整理文本', split: 'tuning',
  });
  const job = call<Job>('lab.jobs.create_trial', {
    targetKind: 'skill', targetId: skill.skillId, baseVersion: 1, caseIds: [testCase.caseId],
  });
  const { request, calls } = fakeModel();
  await drain(db, request);
  const done = call<Job>('lab.jobs.get', { jobId: job.jobId });
  assert.equal(done.status, 'succeeded');
  assert.equal(done.callsUsed, 2);
  assert.equal(calls.length, 2);
  const attempt = (done.result!.attempts as Array<{ output: string; trace: Array<{ kind: string; output: string }> }>)[0]!;
  assert.equal(attempt.output, '最终：保留暖灯');
  assert.deepEqual(attempt.trace.map(step => step.kind), ['model', 'tool', 'model']);
  assert.equal(attempt.trace[1]!.output, '保留暖灯');
});

test('optimization stops at the real call budget and only creates candidate versions', async t => {
  const { db, call } = setup(t);
  const prompt = call<Prompt>('lab.prompts.save', promptInput('优化目标', '只输出：有人'));
  const testCase = call<LabCase>('lab.cases.save', {
    title: '无人渡口', input: '雨停后的渡口', expected: '无人', forbidden: '有人',
    allowedActions: '只输出文字', split: 'tuning',
  });
  const holdout = call<LabCase>('lab.cases.save', {
    title: '独立复查站台', input: '清晨站台', expected: '无人', forbidden: '有人',
    allowedActions: '只输出文字', split: 'review',
  });
  assert.throws(() => call('lab.jobs.optimize', {
    targetKind: 'prompt', targetId: prompt.promptId, baseVersion: 1,
    caseIds: [holdout.caseId], rounds: 1, maxCalls: 2,
  }), { code: 'lab_case_split_mismatch' });
  const job = call<Job>('lab.jobs.optimize', {
    targetKind: 'prompt', targetId: prompt.promptId, baseVersion: 1,
    caseIds: [testCase.caseId], rounds: 2, maxCalls: 3,
  });
  const { request, calls } = fakeModel();
  await drain(db, request);
  const done = call<Job>('lab.jobs.get', { jobId: job.jobId });
  assert.equal(done.status, 'budget_exhausted');
  assert.equal(done.callsUsed, 3);
  assert.equal(done.roundsUsed, 2);
  assert.equal(calls.length, 3);
  assert.equal(done.result!.activeChanged, false);
  assert.equal(done.result!.bestVersion, 2);
  const current = call<Prompt>('lab.prompts.get', { promptId: prompt.promptId });
  assert.equal(current.activeVersion, 1, 'optimization must never activate its candidate');
  assert.equal(current.versions.some(item => item.version === 2 && item.origin === 'optimize'), true);
});

test('worker starter returns an asynchronous stop function', async t => {
  const { db } = setup(t);
  const stop = startLabWorker(db, fakeModel().request);
  assert.equal(typeof stop, 'function');
  await stop();
});

test('blind review hides randomized versions, saves decisions and replays without activation', async t => {
  const { db, call } = setup(t);
  const v1 = call<Prompt>('lab.prompts.save', promptInput('盲评目标', '只输出：有人'));
  const v2 = call<Prompt>('lab.prompts.save', promptInput('盲评目标', '只输出：无人', {
    promptId: v1.promptId, expectedRevision: v1.revision,
  }));
  const cases = [
    call<LabCase>('lab.cases.save', {
      title: '案例一', input: '输入一', expected: 'EXPECTED_TOKEN', forbidden: 'FORBIDDEN_TOKEN',
      allowedActions: '只输出文字', split: 'tuning',
    }),
    call<LabCase>('lab.cases.save', {
      title: '案例二', input: '输入二', expected: 'EXPECTED_TOKEN', forbidden: 'FORBIDDEN_TOKEN',
      allowedActions: '只输出文字', split: 'tuning',
    }),
  ];
  const trial = call<Job>('lab.jobs.create_trial', {
    targetKind: 'prompt', targetId: v1.promptId, baseVersion: 1, candidateVersion: 2,
    caseIds: cases.map(item => item.caseId), repeats: 2, budgetCalls: 8,
  });
  const { request, requests } = recordingModel(({ messages }) => {
    const user = messages.find(item => item.role === 'user')?.content ?? '';
    return user.includes('只输出：有人') ? 'FORBIDDEN_TOKEN' : 'EXPECTED_TOKEN';
  });
  await drain(db, request);
  assert.equal(requests.length, 8);

  const created = call<BlindReview>('lab.reviews.create', { jobId: trial.jobId });
  assert.equal(created.items.length, 4);
  assert.equal(created.decided, 0);
  assert.equal(created.finishedAt, null);
  assert.equal(new Set(created.items.map(item => `${item.caseId}:${item.repeat}`)).size, 4);
  for (const item of created.items) {
    assert.equal(item.revision, 0);
    assert.equal(item.decision, null);
    assert.equal(item.revealed, false);
    assert.equal(item.reveal, null);
    assert.equal(Object.hasOwn(item, 'leftSide'), false);
    assert.equal(Object.hasOwn(item, 'leftVersion'), false);
    assert.doesNotMatch(JSON.stringify(item), /leftSide|leftVersion|rightVersion/);
    assert.deepEqual(Object.keys(item.left).sort(), ['error', 'output', 'status']);
    assert.deepEqual(Object.keys(item.right).sort(), ['error', 'output', 'status']);
    assert.deepEqual(new Set([item.left.output, item.right.output]), new Set(['EXPECTED_TOKEN', 'FORBIDDEN_TOKEN']));
    assert.match(item.caseTitle, /案例/);
    assert.match(item.caseInput, /输入/);
  }

  let current = created;
  const decisions = ['left', 'right', 'tie', 'unqualified'] as const;
  for (const [index, decision] of decisions.entries()) {
    const item = current.items.find(entry => entry.itemIndex === index)!;
    current = call<BlindReview>('lab.reviews.decide', {
      reviewId: current.reviewId, itemIndex: item.itemIndex, decision, expectedRevision: item.revision,
    });
    const decided = current.items.find(entry => entry.itemIndex === index)!;
    assert.equal(decided.decision, decision);
    assert.equal(decided.revealed, true);
    assert.ok(decided.reveal);
    assert.equal(decided.reveal!.left.output, decided.left.output);
    assert.equal(decided.reveal!.right.output, decided.right.output);
    assert.notEqual(decided.reveal!.leftSide, decided.reveal!.rightSide);
    assert.equal(new Set([decided.reveal!.leftVersion, decided.reveal!.rightVersion]).size, 2);
    assert.equal(new Set([decided.reveal!.leftVersion, decided.reveal!.rightVersion]).has(1), true);
    assert.equal(new Set([decided.reveal!.leftVersion, decided.reveal!.rightVersion]).has(2), true);
    assert.equal(decided.reveal!.left.checks.expected, decided.reveal!.left.output === 'EXPECTED_TOKEN');
    assert.equal(decided.reveal!.left.checks.forbidden, decided.reveal!.left.output !== 'FORBIDDEN_TOKEN');
  }
  assert.equal(current.decided, 4);
  assert.ok(current.finishedAt);
  assert.equal(call<Prompt>('lab.prompts.get', { promptId: v1.promptId }).activeVersion, 1);

  const decidedItem = current.items[0]!;
  assert.throws(() => call('lab.reviews.decide', {
    reviewId: current.reviewId, itemIndex: decidedItem.itemIndex, decision: 'left', expectedRevision: decidedItem.revision,
  }), { code: 'lab_review_already_decided' });
  const listed = call<{ items: Array<{ reviewId: string; decided: number; total: number }> }>('lab.reviews.list', {});
  assert.equal(listed.items.find(item => item.reviewId === current.reviewId)?.decided, 4);
  assert.equal(listed.items.find(item => item.reviewId === current.reviewId)?.total, 4);
  const loaded = call<BlindReview>('lab.reviews.get', { reviewId: current.reviewId });
  assert.equal(loaded.items[0]?.decision, 'left');
  assert.equal(loaded.items[3]?.decision, 'unqualified');
  const reopened = call<BlindReview>('lab.reviews.create', { jobId: trial.jobId });
  assert.equal(reopened.reviewId, current.reviewId);
  assert.equal(reopened.decided, 4);

  const reviewCase = call<LabCase>('lab.cases.save', {
    title: '独立复查盲评', input: '复查输入', expected: 'EXPECTED_TOKEN', forbidden: 'FORBIDDEN_TOKEN',
    allowedActions: '只输出文字', split: 'review',
  });
  const reviewTrial = call<Job>('lab.jobs.create_trial', {
    targetKind: 'prompt', targetId: v1.promptId, baseVersion: 1, candidateVersion: 2,
    caseIds: [reviewCase.caseId], purpose: 'review', budgetCalls: 2,
  });
  await drain(db, request);
  const reviewBlind = call<BlindReview>('lab.reviews.create', { jobId: reviewTrial.jobId });
  assert.equal(reviewBlind.purpose, 'review');
  assert.equal(reviewBlind.total, 1);

  const single = call<Job>('lab.jobs.create_trial', {
    targetKind: 'prompt', targetId: v1.promptId, baseVersion: 1, caseIds: [cases[0]!.caseId], budgetCalls: 1,
  });
  await drain(db, request);
  assert.throws(() => call('lab.reviews.create', { jobId: single.jobId }), {
    code: 'lab_review_two_versions_required',
  });
  const optimization = call<Job>('lab.jobs.optimize', {
    targetKind: 'prompt', targetId: v1.promptId, baseVersion: 1,
    caseIds: [cases[0]!.caseId], rounds: 1, maxCalls: 1,
  });
  assert.throws(() => call('lab.reviews.create', { jobId: optimization.jobId }), {
    code: 'lab_review_job_kind',
  });
});

test('optimization pins target and optimizer models and never sends review cases', async t => {
  const { db, call } = setup(t);
  const models = call<{ items: Array<{ modelId: string; model: string }> }>('generation.models.read', {});
  const targetModel = models.items[0]!;
  const optimizerModel = addModel(call, 'lab-optimizer-model');
  const skill = call<Skill>('lab.skills.save', {
    title: '固定模型 Skill', description: '比较时固定模型',
    steps: [{ kind: 'model', title: '生成', template: '只输出：无人', modelId: targetModel.modelId }],
  });
  const tuning = call<LabCase>('lab.cases.save', {
    title: '调优案例', input: 'TUNING_ONLY_INPUT', expected: 'EXPECTED_TOKEN', forbidden: 'FORBIDDEN_TOKEN',
    allowedActions: '只输出文字', split: 'tuning',
  });
  const holdout = call<LabCase>('lab.cases.save', {
    title: '复查隔离', input: 'REVIEW_ONLY_INPUT', expected: 'REVIEW_ONLY_EXPECTED',
    forbidden: 'REVIEW_ONLY_FORBIDDEN', allowedActions: '只输出文字', split: 'review',
  });
  const job = call<Job>('lab.jobs.optimize', {
    targetKind: 'skill', targetId: skill.skillId, baseVersion: 1,
    caseIds: [tuning.caseId], rounds: 1, maxCalls: 3, modelId: optimizerModel.modelId,
  });
  const { request, requests } = recordingModel(({ messages }) => {
    const system = messages.find(item => item.role === 'system')?.content ?? '';
    if (system.includes('提示词与 Skill 优化器')) {
      return JSON.stringify({
        steps: [{ kind: 'model', title: '生成', template: '只输出：无人', modelId: optimizerModel.modelId }],
        note: '尝试切换模型',
      });
    }
    return 'EXPECTED_TOKEN';
  });
  await drain(db, request);
  const done = call<Job>('lab.jobs.get', { jobId: job.jobId });
  assert.equal(done.status, 'succeeded');
  assert.equal(requests.length, 3);
  assert.equal(requests[0]!.model, targetModel.model);
  assert.equal(requests[1]!.model, optimizerModel.model);
  assert.equal(requests[2]!.model, targetModel.model);
  for (const sent of requests) {
    const combined = sent.messages.map(item => item.content).join('\n');
    assert.doesNotMatch(combined, /REVIEW_ONLY_INPUT|REVIEW_ONLY_EXPECTED|REVIEW_ONLY_FORBIDDEN/);
  }
  const saved = call<Skill>('lab.skills.get', { skillId: skill.skillId, version: 2 });
  assert.equal(saved.steps[0]?.kind, 'model');
  if (saved.steps[0]?.kind === 'model') assert.equal(saved.steps[0].modelId, targetModel.modelId);
  assert.equal(call<Skill>('lab.skills.get', { skillId: skill.skillId }).activeVersion, 1);
  assert.equal(call<{ cases: LabCase[] }>('lab.bootstrap', {}).cases.find(item => item.caseId === holdout.caseId)?.split, 'review');
});

test('queued trial uses its pinned model binding and never calls a replacement endpoint', async t => {
  const { db, call } = setup(t);
  const settings = call<{ revision: number; items: Array<{ modelId: string; model: string }> }>('generation.models.read', {});
  const model = settings.items[0]!;
  const v1 = call<Prompt>('lab.prompts.save', promptInput('绑定检查', '只输出：有人'));
  const v2 = call<Prompt>('lab.prompts.save', promptInput('绑定检查', '只输出：无人', {
    promptId: v1.promptId, expectedRevision: v1.revision,
  }));
  const testCase = call<LabCase>('lab.cases.save', {
    title: '绑定案例', input: '固定输入', expected: 'EXPECTED_TOKEN', forbidden: 'FORBIDDEN_TOKEN',
    allowedActions: '只输出文字', split: 'tuning',
  });
  const job = call<Job>('lab.jobs.create_trial', {
    targetKind: 'prompt', targetId: v1.promptId, baseVersion: 1, candidateVersion: 2,
    caseIds: [testCase.caseId], budgetCalls: 2,
  });
  call('generation.models.change', {
    expectedRevision: settings.revision,
    change: {
      action: 'save', modelId: model.modelId, baseUrl: 'http://127.0.0.1:11435/v1',
      model: 'replacement-lab-model', selfHosted: true,
    },
  });
  const { request, requests } = recordingModel(() => 'EXPECTED_TOKEN');
  await drain(db, request);
  const done = call<Job>('lab.jobs.get', { jobId: job.jobId });
  assert.equal(requests.length, 0);
  assert.equal(done.callsUsed, 0);
  const attempts = done.result!.attempts as Array<{ status: string; error: string | null; calls: number }>;
  assert.equal(attempts.length, 2);
  assert.equal(attempts.every(item => item.status === 'failed'), true);
  assert.equal(attempts.every(item => /模型配置已变更/.test(item.error ?? '')), true);
  assert.equal(attempts.every(item => item.calls === 0), true);
  assert.equal(call<Prompt>('lab.prompts.get', { promptId: v1.promptId }).activeVersion, 1);
});

test('optimization records baseline and partial-round budget exhaustion without activation', async t => {
  const { db, call } = setup(t);
  const prompt = call<Prompt>('lab.prompts.save', promptInput('预算目标', '只输出：有人'));
  const cases = [
    call<LabCase>('lab.cases.save', {
      title: '预算案例一', input: '输入一', expected: 'EXPECTED_TOKEN', forbidden: 'FORBIDDEN_TOKEN',
      allowedActions: '只输出文字', split: 'tuning',
    }),
    call<LabCase>('lab.cases.save', {
      title: '预算案例二', input: '输入二', expected: 'EXPECTED_TOKEN', forbidden: 'FORBIDDEN_TOKEN',
      allowedActions: '只输出文字', split: 'tuning',
    }),
  ];

  const baselineJob = call<Job>('lab.jobs.optimize', {
    targetKind: 'prompt', targetId: prompt.promptId, baseVersion: 1,
    caseIds: cases.map(item => item.caseId), rounds: 2, maxCalls: 1,
  });
  const baselineModel = recordingModel(() => 'FORBIDDEN_TOKEN');
  await drain(db, baselineModel.request);
  const baselineDone = call<Job>('lab.jobs.get', { jobId: baselineJob.jobId });
  assert.equal(baselineDone.status, 'budget_exhausted');
  assert.equal(baselineDone.callsUsed, 1);
  assert.equal(baselineDone.roundsUsed, 0);
  assert.equal(baselineModel.requests.length, 1);
  assert.equal(baselineDone.result!.bestVersion, null);
  assert.equal(baselineDone.result!.activeChanged, false);
  const baseline = baselineDone.result!.baseline as Array<{ status: string }>;
  assert.deepEqual(baseline.map(item => item.status), ['succeeded', 'budget_exhausted']);

  const partialJob = call<Job>('lab.jobs.optimize', {
    targetKind: 'prompt', targetId: prompt.promptId, baseVersion: 1,
    caseIds: cases.map(item => item.caseId), rounds: 2, maxCalls: 4,
  });
  const partialModel = recordingModel(({ messages }) => {
    const system = messages.find(item => item.role === 'system')?.content ?? '';
    if (system.includes('提示词与 Skill 优化器')) {
      return JSON.stringify({ system: '', template: '只输出：无人', note: '第 1 轮' });
    }
    return 'EXPECTED_TOKEN';
  });
  await drain(db, partialModel.request);
  const partialDone = call<Job>('lab.jobs.get', { jobId: partialJob.jobId });
  assert.equal(partialDone.status, 'budget_exhausted');
  assert.equal(partialDone.callsUsed, 4);
  assert.equal(partialDone.roundsUsed, 1);
  assert.equal(partialModel.requests.length, 4);
  const rounds = partialDone.result!.rounds as Array<{
    status: string; candidateVersion: number; attempts: Array<{ status: string }>;
  }>;
  assert.equal(rounds.length, 1);
  assert.equal(rounds[0]!.status, 'budget_exhausted');
  assert.equal(rounds[0]!.candidateVersion, 2);
  assert.deepEqual(rounds[0]!.attempts.map(item => item.status), ['succeeded', 'budget_exhausted']);
  assert.equal(partialDone.result!.bestVersion, 1);
  const current = call<Prompt>('lab.prompts.get', { promptId: prompt.promptId });
  assert.equal(current.activeVersion, 1);
  assert.equal(current.versions.some(item => item.version === 2 && item.origin === 'optimize'), true);

  const optimizerJob = call<Job>('lab.jobs.optimize', {
    targetKind: 'prompt', targetId: prompt.promptId, baseVersion: 1,
    caseIds: [cases[0]!.caseId], rounds: 2, maxCalls: 3,
  });
  const optimizerModel = recordingModel(({ messages }) => {
    const system = messages.find(item => item.role === 'system')?.content ?? '';
    if (system.includes('提示词与 Skill 优化器')) {
      return JSON.stringify({ system: '', template: '只输出：无人', note: '第 1 轮' });
    }
    return 'EXPECTED_TOKEN';
  });
  await drain(db, optimizerModel.request);
  const optimizerDone = call<Job>('lab.jobs.get', { jobId: optimizerJob.jobId });
  assert.equal(optimizerDone.status, 'budget_exhausted');
  assert.equal(optimizerDone.callsUsed, 3);
  assert.equal(optimizerDone.roundsUsed, 2);
  const optimizerRounds = optimizerDone.result!.rounds as Array<{ status: string }>;
  assert.deepEqual(optimizerRounds.map(item => item.status), ['evaluated', 'budget_exhausted']);
});

test('failed model responses are counted as calls and never reported as passed', async t => {
  const { db, call } = setup(t);
  const v1 = call<Prompt>('lab.prompts.save', promptInput('失败路径', '只输出：有人'));
  const v2 = call<Prompt>('lab.prompts.save', promptInput('失败路径', '只输出：无人', {
    promptId: v1.promptId, expectedRevision: v1.revision,
  }));
  const testCase = call<LabCase>('lab.cases.save', {
    title: '失败案例', input: '固定输入', expected: 'EXPECTED_TOKEN', forbidden: 'FORBIDDEN_TOKEN',
    allowedActions: '只输出文字', split: 'tuning',
  });
  const job = call<Job>('lab.jobs.create_trial', {
    targetKind: 'prompt', targetId: v1.promptId, baseVersion: 1, candidateVersion: 2,
    caseIds: [testCase.caseId], budgetCalls: 2,
  });
  const { request, requests } = recordingModel(() => new Response('upstream unavailable', { status: 503 }));
  await drain(db, request);
  const done = call<Job>('lab.jobs.get', { jobId: job.jobId });
  assert.equal(requests.length, 2);
  assert.equal(done.callsUsed, 2);
  const attempts = done.result!.attempts as Array<{ status: string; error: string | null; calls: number }>;
  assert.equal(attempts.length, 2);
  assert.equal(attempts.every(item => item.status === 'failed'), true);
  assert.equal(attempts.every(item => /503/.test(item.error ?? '')), true);
  assert.equal(attempts.every(item => item.calls === 1), true);
});

test('case expansion uses the selected model and records invalid model replies as failed', async t => {
  const { db, call } = setup(t);
  const expandModel = addModel(call, 'lab-expand-model');
  const job = call<Job>('lab.cases.expand', {
    topic: '空渡口', count: 1, split: 'tuning', modelId: expandModel.modelId,
  });
  const { request, requests } = recordingModel(() => JSON.stringify([
    { title: '新案例', input: '输入', expected: '期望', forbidden: '禁止', allowedActions: '只输出文字' },
  ]));
  await drain(db, request);
  const done = call<Job>('lab.jobs.get', { jobId: job.jobId });
  assert.equal(done.status, 'succeeded');
  assert.equal(done.callsUsed, 1);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.model, expandModel.model);

  const invalidJob = call<Job>('lab.cases.expand', {
    topic: '无效返回', count: 1, split: 'tuning',
  });
  const invalidModel = recordingModel(() => 'not json');
  await drain(db, invalidModel.request);
  const invalidDone = call<Job>('lab.jobs.get', { jobId: invalidJob.jobId });
  assert.equal(invalidDone.status, 'failed');
  assert.equal(invalidDone.callsUsed, 1);
  assert.match(invalidDone.error ?? '', /案例数组/);
});

test('a multi-step skill stops at the call budget and preserves completed step traces', async t => {
  const { db, call } = setup(t);
  const skill = call<Skill>('lab.skills.save', {
    title: '两步预算', description: '第一步完成后再停',
    steps: [
      { kind: 'model', title: '提取', template: '{{input}}', modelId: null },
      { kind: 'model', title: '复述', template: '保留约束', modelId: null },
    ],
  });
  const testCase = call<LabCase>('lab.cases.save', {
    title: '两步案例', input: '固定输入', expected: '保留暖灯', forbidden: '浓雾',
    allowedActions: '只输出文字', split: 'tuning',
  });
  const job = call<Job>('lab.jobs.create_trial', {
    targetKind: 'skill', targetId: skill.skillId, baseVersion: 1,
    caseIds: [testCase.caseId], budgetCalls: 1,
  });
  const { request, calls } = fakeModel();
  await drain(db, request);
  const done = call<Job>('lab.jobs.get', { jobId: job.jobId });
  assert.equal(done.status, 'budget_exhausted');
  assert.equal(done.callsUsed, 1);
  assert.equal(calls.length, 1);
  const attempt = (done.result!.attempts as Array<{
    status: string; calls: number; trace: Array<{ status: string }>;
  }>)[0]!;
  assert.equal(attempt.status, 'budget_exhausted');
  assert.equal(attempt.calls, 1);
  assert.deepEqual(attempt.trace.map(item => item.status), ['succeeded', 'failed']);
});
