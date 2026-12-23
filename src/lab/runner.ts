import { readModelJson } from '../generation/provider.ts';
import { freeRouter } from '../annotations/models.ts';
import { render, messagesForPrompt } from './prompts.ts';
import type { DatabaseSync } from 'node:sqlite';
import {
  claimJob,
  consumeCall,
  consumeRound,
  finishJob,
  insertSuggestedCase,
  modelBinding,
  modelConnection,
  requeueJob,
  savePromptVersion,
  saveSkillVersion,
  updateJobProgress,
  type ClaimedJob,
} from './store.ts';
import {
  SkillStepSchema,
  toolKinds,
  type CaseSnapshot,
  type PromptSnapshot,
  type SkillSnapshot,
  type SkillStep,
  type TargetSnapshot,
  type ToolKind,
} from './schema.ts';
import { Value } from '@sinclair/typebox/value';

const MODEL_TIMEOUT_MS = 180_000;
const LEASE_MS = 10 * 60_000;

function usesVariable(template: string, name: string) {
  return new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`).test(template);
}

class BudgetExhausted extends Error {
  constructor() {
    super('模型调用预算已用尽');
    this.name = 'BudgetExhausted';
  }
}

interface AnnotatedError extends Error {
  labTrace?: StepTrace[];
  labCalls?: number;
  labReportedModels?: string[];
}

function annotateError(
  error: unknown,
  trace: StepTrace[],
  calls: number,
  reportedModels: string[],
): AnnotatedError {
  const annotated = (error instanceof Error ? error : new Error('模型调用失败')) as AnnotatedError;
  annotated.labTrace = trace;
  annotated.labCalls = calls;
  annotated.labReportedModels = reportedModels;
  return annotated;
}

function errorMeta(error: unknown) {
  const annotated = error as AnnotatedError;
  return {
    trace: Array.isArray(annotated.labTrace) ? annotated.labTrace : [],
    calls: typeof annotated.labCalls === 'number' ? annotated.labCalls : 0,
    reportedModels: Array.isArray(annotated.labReportedModels) ? annotated.labReportedModels : [],
  };
}

function errorCalls(error: unknown, fallback: number) {
  const annotated = error as AnnotatedError;
  return typeof annotated.labCalls === 'number' ? annotated.labCalls : fallback;
}

interface ModelBinding {
  modelId: string;
  version: number;
}

interface StepTrace {
  step: number;
  title: string;
  kind: 'model' | 'tool';
  status: 'succeeded' | 'failed';
  output: string;
  modelId?: string;
  reportedModel?: string;
  usage?: unknown;
  error?: string;
}

interface RunResult {
  output: string;
  calls: number;
  reportedModels: string[];
  trace: StepTrace[];
}

interface TrialAttempt {
  caseId: string;
  side: 'base' | 'candidate';
  repeat: number;
  status: 'succeeded' | 'failed' | 'budget_exhausted';
  output: string;
  error: string | null;
  durationMs: number;
  calls: number;
  reportedModels: string[];
  checks: { expected: boolean | null; forbidden: boolean | null };
  trace: StepTrace[];
}

interface TrialSpec {
  purpose: 'trial' | 'review';
  base: TargetSnapshot;
  candidate: TargetSnapshot | null;
  cases: CaseSnapshot[];
  repeats: number;
}

interface OptimizeSpec {
  targetKind: 'prompt' | 'skill';
  targetId: string;
  base: TargetSnapshot;
  cases: CaseSnapshot[];
  rounds: number;
  optimizer: ModelBinding;
  defaultBinding?: ModelBinding;
}

interface ExpandSpec {
  topic: string;
  count: number;
  split: 'tuning' | 'review';
  optimizer: ModelBinding;
}

interface Budget {
  jobId: string;
  token: string;
  exhausted: boolean;
}

function messagesForSkillStep(
  target: SkillSnapshot,
  step: Extract<SkillStep, { kind: 'model' }>,
  index: number,
  input: string,
  previous: string,
) {
  const variables = { input, previous };
  let user = render(step.template, variables);
  if (!usesVariable(step.template, 'previous') && previous) {
    user += `${user.trim() ? '\n\n' : ''}上一步结果：\n${previous}`;
  }
  if (index === 0 && !usesVariable(step.template, 'input')) {
    user += `${user.trim() ? '\n\n' : ''}输入：\n${input}`;
  }
  const system = `你正在执行 Skill「${target.title}」的第 ${index + 1} 步「${step.title}」。只完成这一步，并返回可交给下一步的文本结果。`;
  return [
    { role: 'system' as const, content: system },
    { role: 'user' as const, content: user },
  ];
}

function runTool(kind: ToolKind, previous: string, input: string) {
  switch (kind) {
    case 'normalize_text':
      return previous.split(/\r?\n/).map(line => line.replace(/[ \t]+/g, ' ').trim()).join('\n').trim();
    case 'extract_constraints': {
      const source = previous || input;
      const lines = source.split(/\r?\n|。/).map(line => line.trim()).filter(Boolean);
      const selected = lines.filter(line => /(?:不要|不得|必须|保留|避免|禁止|只能|至少|最多|不能|需要|应当)/.test(line));
      return (selected.length ? selected : lines.slice(0, 5)).join('\n');
    }
    case 'count_characters': {
      const characters = [...previous].length;
      const nonWhitespace = [...previous.replace(/\s/g, '')].length;
      return JSON.stringify({ characters, nonWhitespace });
    }
    case 'validate_json':
      try {
        return JSON.stringify(JSON.parse(previous), null, 2);
      } catch (error) {
        return `JSON 无效：${error instanceof Error ? error.message : '无法解析'}`;
      }
  }
}

async function callModel(
  db: DatabaseSync,
  budget: Budget,
  binding: ModelBinding,
  messages: { role: 'system' | 'user'; content: string }[],
  signal: AbortSignal,
  request: typeof fetch,
) {
  let connection: ReturnType<typeof modelConnection>;
  try {
    connection = modelConnection(db, binding);
  } catch (error) {
    throw annotateError(error, [], 0, []);
  }
  if (!consumeCall(db, budget.jobId, budget.token)) {
    budget.exhausted = true;
    throw new BudgetExhausted();
  }
  const timeout = AbortSignal.timeout(MODEL_TIMEOUT_MS);
  const combined = AbortSignal.any([signal, timeout]);
  let response: Response;
  try {
    response = await request(`${connection.baseUrl}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(connection.key ? { Authorization: `Bearer ${connection.key}` } : {}),
      },
      body: JSON.stringify({
        model: connection.model, messages, stream: false,
        ...(connection.baseUrl === freeRouter ? { provider: { max_price: { prompt: 0, completion: 0, request: 0 } } } : {}),
      }),
      signal: combined,
    });
  } catch (error) {
    if (signal.aborted) throw annotateError(signal.reason ?? error ?? new Error('任务已停止'), [], 1, []);
    if (timeout.aborted) throw annotateError(new Error('模型调用超时'), [], 1, []);
    throw annotateError(new Error('无法连接模型服务'), [], 1, []);
  }
  if (!response.ok) {
    throw annotateError(new Error(`模型服务返回 ${response.status}`), [], 1, []);
  }
  let value: unknown;
  try {
    value = await readModelJson(response);
  } catch {
    if (signal.aborted) throw annotateError(signal.reason ?? new Error('任务已停止'), [], 1, []);
    throw annotateError(new Error('模型服务返回了无法解析的响应'), [], 1, []);
  }
  const root = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const choices = Array.isArray(root.choices) ? root.choices : [];
  const first = choices[0] && typeof choices[0] === 'object' ? choices[0] as Record<string, unknown> : {};
  const message = first.message && typeof first.message === 'object' ? first.message as Record<string, unknown> : {};
  if (typeof message.content !== 'string' || !message.content.trim() || first.finish_reason === 'length') {
    throw annotateError(new Error('模型服务没有返回文字结果'), [], 1, []);
  }
  return {
    content: message.content,
    reportedModel: typeof root.model === 'string' ? root.model : null,
    usage: root.usage ?? null,
  };
}

async function runTarget(
  db: DatabaseSync,
  target: TargetSnapshot,
  input: string,
  budget: Budget,
  signal: AbortSignal,
  request: typeof fetch,
): Promise<RunResult> {
  let previous = '';
  let calls = 0;
  const reportedModels: string[] = [];
  const trace: StepTrace[] = [];
  if (target.targetKind === 'prompt') {
    try {
      const reply = await callModel(db, budget, target.modelBinding, messagesForPrompt(target, input), signal, request);
      calls += 1;
      if (reply.reportedModel) reportedModels.push(reply.reportedModel);
      trace.push({
        step: 0, title: '提示词', kind: 'model', status: 'succeeded', output: reply.content,
        ...(reply.reportedModel ? { reportedModel: reply.reportedModel } : {}),
        ...(reply.usage ? { usage: reply.usage } : {}),
      });
      return { output: reply.content, calls, reportedModels, trace };
    } catch (error) {
      trace.push({
        step: 0, title: '提示词', kind: 'model', status: 'failed', output: '',
        error: error instanceof Error ? error.message : '模型调用失败',
      });
      const used = error instanceof BudgetExhausted ? 0 : errorCalls(error, 1);
      throw annotateError(error, trace, calls + used, reportedModels);
    }
  }
  for (let index = 0; index < target.steps.length; index += 1) {
    const step = target.steps[index]!;
    if (step.kind === 'tool') {
      previous = runTool(step.tool, previous, input);
      trace.push({ step: index, title: step.title, kind: 'tool', status: 'succeeded', output: previous });
      continue;
    }
    const binding = target.modelBindings[String(index)];
    if (!binding) throw new Error('Skill 步骤缺少模型配置');
    try {
      const reply = await callModel(db, budget, binding, messagesForSkillStep(target, step, index, input, previous), signal, request);
      calls += 1;
      previous = reply.content;
      if (reply.reportedModel) reportedModels.push(reply.reportedModel);
      trace.push({
        step: index, title: step.title, kind: 'model', status: 'succeeded', output: previous,
        modelId: binding.modelId,
        ...(reply.reportedModel ? { reportedModel: reply.reportedModel } : {}),
        ...(reply.usage ? { usage: reply.usage } : {}),
      });
    } catch (error) {
      trace.push({
        step: index, title: step.title, kind: 'model', status: 'failed', output: '',
        modelId: binding.modelId, error: error instanceof Error ? error.message : '模型调用失败',
      });
      const used = error instanceof BudgetExhausted ? 0 : errorCalls(error, 1);
      throw annotateError(error, trace, calls + used, reportedModels);
    }
  }
  return { output: previous, calls, reportedModels, trace };
}

function checks(output: string, item: CaseSnapshot) {
  return {
    expected: item.expected ? output.includes(item.expected) : null,
    forbidden: item.forbidden ? !output.includes(item.forbidden) : null,
  };
}

function passed(attempt: TrialAttempt) {
  const values = [attempt.checks.expected, attempt.checks.forbidden].filter((value): value is boolean => value !== null);
  return values.length ? values.every(Boolean) : null;
}

function summarizeAttempts(attempts: TrialAttempt[]) {
  const sides = (['base', 'candidate'] as const).map(side => {
    const mine = attempts.filter(attempt => attempt.side === side);
    const caseIds = [...new Set(mine.map(attempt => attempt.caseId))];
    const passedCases = caseIds.filter(caseId => {
      const group = mine.filter(attempt => attempt.caseId === caseId);
      return group.length > 0 && group.every(attempt => attempt.status === 'succeeded' && passed(attempt) === true);
    });
    return { side, caseIds, passedCases };
  });
  const basePassed = sides[0]!.passedCases;
  const candidatePassed = sides[1]!.passedCases;
  const completed = attempts.filter(attempt => attempt.status === 'succeeded').length;
  return {
    total: attempts.length,
    completed,
    failed: attempts.filter(attempt => attempt.status !== 'succeeded').length,
    basePassed,
    candidatePassed,
    regressions: candidatePassed.length || sides[1]!.caseIds.length
      ? basePassed.filter(caseId => !candidatePassed.includes(caseId))
      : [],
    improvements: basePassed.length || sides[0]!.caseIds.length
      ? candidatePassed.filter(caseId => !basePassed.includes(caseId))
      : [],
  };
}

async function executeTrial(
  db: DatabaseSync,
  job: ClaimedJob,
  spec: TrialSpec,
  budget: Budget,
  signal: AbortSignal,
  request: typeof fetch,
) {
  const attempts: TrialAttempt[] = [];
  const sides: { side: 'base' | 'candidate'; target: TargetSnapshot }[] = [
    { side: 'base', target: spec.base },
    ...(spec.candidate ? [{ side: 'candidate' as const, target: spec.candidate }] : []),
  ];
  const total = spec.cases.length * spec.repeats * sides.length;
  let sequence = 0;
  outer: for (let repeat = 1; repeat <= spec.repeats; repeat += 1) {
    for (const item of spec.cases) {
      for (const { side, target } of sides) {
        sequence += 1;
        const started = Date.now();
        try {
          const run = await runTarget(db, target, item.input, budget, signal, request);
          attempts.push({
            caseId: item.caseId,
            side,
            repeat,
            status: 'succeeded',
            output: run.output,
            error: null,
            durationMs: Date.now() - started,
            calls: run.calls,
            reportedModels: run.reportedModels,
            checks: checks(run.output, item),
            trace: run.trace,
          });
        } catch (error) {
          if (signal.aborted) throw error;
          if (error instanceof BudgetExhausted) {
            const meta = errorMeta(error);
            attempts.push({
              caseId: item.caseId, side, repeat, status: 'budget_exhausted', output: '', error: error.message,
              durationMs: Date.now() - started, calls: meta.calls, reportedModels: meta.reportedModels,
              checks: { expected: null, forbidden: null }, trace: meta.trace,
            });
            break outer;
          }
          const meta = errorMeta(error);
          attempts.push({
            caseId: item.caseId, side, repeat, status: 'failed', output: '',
            error: error instanceof Error ? error.message : '模型调用失败',
            durationMs: Date.now() - started, calls: meta.calls, reportedModels: meta.reportedModels,
            checks: { expected: null, forbidden: null }, trace: meta.trace,
          });
        }
        updateJobProgress(db, job.jobId, job.leaseToken, sequence / total * 95);
      }
    }
  }
  return {
    report: {
      purpose: spec.purpose,
      baseVersion: spec.base.version,
      candidateVersion: spec.candidate?.version ?? null,
      attempts,
      summary: summarizeAttempts(attempts),
    },
    exhausted: budget.exhausted,
  };
}

function extractJson(value: string) {
  const fenced = value.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const source = (fenced ?? value).trim();
  const start = source.indexOf('{');
  const end = source.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(source.slice(start, end + 1)) as unknown;
    } catch {
      return null;
    }
  }
  return null;
}

function extractJsonArray(value: string) {
  const fenced = value.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const source = (fenced ?? value).trim();
  const start = source.indexOf('[');
  const end = source.lastIndexOf(']');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(source.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

function targetForOptimizer(target: TargetSnapshot) {
  if (target.targetKind === 'prompt') {
    return { system: target.system, template: target.template, variables: target.variables };
  }
  return { steps: target.steps };
}

function optimizerMessages(
  target: TargetSnapshot,
  cases: CaseSnapshot[],
  previous?: { score: number; attempts: TrialAttempt[] },
) {
  const schema = target.targetKind === 'prompt'
    ? '{"system":"完整系统指令","template":"完整任务模板，必须保留 {{input}}","note":"本轮改动说明"}'
    : '{"steps":[{"kind":"model","title":"步骤名","template":"完整提示词","modelId":null}],"note":"本轮改动说明"}';
  const examples = cases.map(item => ({
    title: item.title,
    input: item.input,
    expected: item.expected,
    forbidden: item.forbidden,
    allowedActions: item.allowedActions,
  }));
  const feedback = previous ? {
    previousScore: previous.score,
    results: previous.attempts.map(attempt => ({
      caseId: attempt.caseId,
      output: attempt.output.slice(0, 12_000),
      checks: attempt.checks,
      error: attempt.error,
    })),
  } : null;
  return [
    {
      role: 'system' as const,
      content: '你是 Sth 的提示词与 Skill 优化器。只返回一个 JSON 对象，不要返回解释。不得改变工具白名单；模型步骤的 modelId 保持 null 或使用原有已配置模型 ID。',
    },
    {
      role: 'user' as const,
      content: `当前版本：\n${JSON.stringify(targetForOptimizer(target), null, 2)}\n\n调优案例（禁止把这些期望或禁止事项写进待测提示词本身，它们只用于判断结果）：\n${JSON.stringify(examples, null, 2)}\n\n上一轮真实结果：\n${JSON.stringify(feedback, null, 2)}\n\n请针对失败项修改，返回：\n${schema}`,
    },
  ];
}

function parseOptimizedSkill(value: unknown, base: SkillSnapshot, current: SkillSnapshot): SkillStep[] | null {
  if (!value || typeof value !== 'object') return null;
  const steps = (value as Record<string, unknown>).steps;
  if (!Array.isArray(steps) || !steps.length || steps.length > 24) return null;
  const allowedModelIds = new Set<string>();
  for (const step of base.steps) {
    if (step.kind === 'model' && step.modelId !== null) allowedModelIds.add(step.modelId);
  }
  const normalized: SkillStep[] = [];
  for (let index = 0; index < steps.length; index += 1) {
    const raw = steps[index] && typeof steps[index] === 'object' ? steps[index] as Record<string, unknown> : null;
    if (!raw) return null;
    const fallback = current.steps[Math.min(index, current.steps.length - 1)]
      ?? base.steps[Math.min(index, base.steps.length - 1)]!;
    const kind = raw.kind === 'tool' || raw.kind === 'model' ? raw.kind : fallback.kind;
    const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : fallback.title;
    if (kind === 'tool') {
      const tool = typeof raw.tool === 'string' && (toolKinds as readonly string[]).includes(raw.tool)
        ? raw.tool as ToolKind
        : fallback.kind === 'tool' ? fallback.tool : 'normalize_text';
      normalized.push({ kind: 'tool', title, tool });
    } else {
      const template = typeof raw.template === 'string' && raw.template.trim()
        ? raw.template.trim()
        : fallback.kind === 'model' ? fallback.template : '';
      if (!template) return null;
      let modelId: string | null = null;
      if (raw.modelId === null) modelId = null;
      else if (typeof raw.modelId === 'string' && allowedModelIds.has(raw.modelId)) modelId = raw.modelId;
      else if (fallback.kind === 'model') modelId = fallback.modelId;
      normalized.push({ kind: 'model', title, template, modelId });
    }
  }
  return normalized.map(step => ({ ...step }));
}

function pinSkillSteps(
  db: DatabaseSync,
  base: SkillSnapshot,
  current: SkillSnapshot,
  steps: SkillStep[],
  defaultBinding?: ModelBinding,
): { steps: SkillStep[]; bindings: SkillSnapshot['modelBindings'] } {
  const baseModels = base.steps
    .map((step, index) => ({ step, binding: base.modelBindings[String(index)] }))
    .filter((item): item is { step: Extract<SkillStep, { kind: 'model' }>; binding: ModelBinding } =>
      item.step.kind === 'model' && item.binding !== undefined);
  const fallbackBinding = defaultBinding
    ?? baseModels[0]?.binding
    ?? Object.values(current.modelBindings)[0]
    ?? modelBinding(db, null);
  const bindings: SkillSnapshot['modelBindings'] = {};
  const pinned = steps.map((step, index) => {
    if (step.kind !== 'model') return { ...step };
    const sameIndex = base.steps[index];
    let binding: ModelBinding | undefined;
    let modelId = step.modelId;
    if (sameIndex?.kind === 'model') {
      binding = base.modelBindings[String(index)];
      modelId = sameIndex.modelId;
    } else {
      const matched = baseModels.find(item => item.step.modelId === step.modelId);
      if (matched) {
        binding = matched.binding;
        modelId = matched.step.modelId;
      } else {
        binding = defaultBinding ?? fallbackBinding;
        modelId = null;
      }
    }
    bindings[String(index)] = binding ?? fallbackBinding;
    return { ...step, modelId };
  });
  return { steps: pinned, bindings };
}

async function executeOptimize(
  db: DatabaseSync,
  job: ClaimedJob,
  spec: OptimizeSpec,
  budget: Budget,
  signal: AbortSignal,
  request: typeof fetch,
) {
  let best = spec.base;
  let bestScore = -1;
  let currentRevision = Number(spec.targetKind === 'prompt'
    ? db.prepare('SELECT revision FROM lab_prompts WHERE prompt_id = ?').get(spec.targetId)?.revision
    : db.prepare('SELECT revision FROM lab_skills WHERE skill_id = ?').get(spec.targetId)?.revision);
  const rounds: unknown[] = [];
  let baselineAttempts: TrialAttempt[] = [];
  for (const item of spec.cases) {
    try {
      const run = await runTarget(db, spec.base, item.input, budget, signal, request);
      baselineAttempts.push({
        caseId: item.caseId, side: 'base', repeat: 1, status: 'succeeded', output: run.output,
        error: null, durationMs: 0, calls: run.calls, reportedModels: run.reportedModels,
        checks: checks(run.output, item), trace: run.trace,
      });
    } catch (error) {
      if (signal.aborted) throw error;
      const meta = errorMeta(error);
      if (error instanceof BudgetExhausted) {
        baselineAttempts.push({
          caseId: item.caseId, side: 'base', repeat: 1, status: 'budget_exhausted', output: '',
          error: error.message, durationMs: 0, calls: meta.calls, reportedModels: meta.reportedModels,
          checks: { expected: null, forbidden: null }, trace: meta.trace,
        });
        return {
          report: { targetKind: spec.targetKind, targetId: spec.targetId, baseVersion: spec.base.version,
            bestVersion: null, rounds, baseline: baselineAttempts, activeChanged: false },
          exhausted: true,
        };
      }
      baselineAttempts.push({
        caseId: item.caseId, side: 'base', repeat: 1, status: 'failed', output: '',
        error: error instanceof Error ? error.message : '模型调用失败',
        durationMs: 0, calls: meta.calls, reportedModels: meta.reportedModels,
        checks: { expected: null, forbidden: null }, trace: meta.trace,
      });
    }
  }
  bestScore = baselineAttempts.filter(attempt => passed(attempt) === true).length;
  let previousFeedback = { score: bestScore, attempts: baselineAttempts };
  for (let round = 1; round <= spec.rounds; round += 1) {
    if (!consumeRound(db, job.jobId, job.leaseToken)) break;
    let proposal: unknown;
    try {
      const reply = await callModel(db, budget, spec.optimizer,
        optimizerMessages(best, spec.cases, previousFeedback), signal, request);
      proposal = extractJson(reply.content);
    } catch (error) {
      if (signal.aborted) throw error;
      if (error instanceof BudgetExhausted) {
        rounds.push({
          round, status: 'budget_exhausted', candidateVersion: null, attempts: [], score: null,
          error: error.message,
        });
        break;
      }
      rounds.push({ round, status: 'failed', error: error instanceof Error ? error.message : '优化模型调用失败',
        candidateVersion: null, attempts: [], score: null });
      continue;
    }
    if (!proposal || typeof proposal !== 'object') {
      rounds.push({ round, status: 'invalid_proposal', error: '优化模型没有返回有效 JSON 提案',
        candidateVersion: null, attempts: [], score: null });
      continue;
    }
    let candidate: TargetSnapshot;
    let candidateVersion: number;
    try {
      if (spec.targetKind === 'prompt') {
        const currentBest = best as PromptSnapshot;
        const basePrompt = spec.base as PromptSnapshot;
        const raw = proposal as Record<string, unknown>;
        if (typeof raw.template !== 'string' || !raw.template.trim()) throw new Error('提案缺少任务模板');
        const saved = savePromptVersion(db, {
          promptId: spec.targetId, expectedRevision: currentRevision, title: currentBest.title,
          system: typeof raw.system === 'string' ? raw.system : currentBest.system,
          template: raw.template, variables: currentBest.variables,
          note: typeof raw.note === 'string' ? raw.note.slice(0, 2000) : `自动优化第 ${round} 轮`,
        }, { origin: 'optimize' });
        currentRevision = saved.revision;
        candidateVersion = saved.version;
        candidate = {
          targetKind: 'prompt', targetId: spec.targetId, version: saved.version,
          title: saved.title, system: saved.system, template: saved.template, variables: saved.variables,
          modelBinding: basePrompt.modelBinding,
        };
      } else {
        const currentBest = best as SkillSnapshot;
        const baseSkill = spec.base as SkillSnapshot;
        const steps = parseOptimizedSkill(proposal, baseSkill, currentBest);
        if (!steps || !steps.every(step => Value.Check(SkillStepSchema, step))) {
          throw new Error('Skill 提案结构无效');
        }
        const pinned = pinSkillSteps(db, baseSkill, currentBest, steps, spec.defaultBinding);
        const saved = saveSkillVersion(db, {
          skillId: spec.targetId, expectedRevision: currentRevision, title: currentBest.title,
          description: currentBest.description, steps: pinned.steps,
          note: typeof (proposal as Record<string, unknown>).note === 'string'
            ? String((proposal as Record<string, unknown>).note).slice(0, 2000)
            : `自动优化第 ${round} 轮`,
        }, { origin: 'optimize' });
        currentRevision = saved.revision;
        candidateVersion = saved.version;
        candidate = {
          targetKind: 'skill', targetId: spec.targetId, version: saved.version,
          title: saved.title, description: saved.description, steps: saved.steps, modelBindings: pinned.bindings,
        };
      }
    } catch (error) {
      rounds.push({ round, status: 'failed', candidateVersion: null, attempts: [], score: null,
        error: error instanceof Error ? error.message : '候选版本保存失败' });
      continue;
    }
    const attempts: TrialAttempt[] = [];
    let exhausted = false;
    for (const item of spec.cases) {
      try {
        const run = await runTarget(db, candidate, item.input, budget, signal, request);
        attempts.push({
          caseId: item.caseId, side: 'candidate', repeat: 1, status: 'succeeded', output: run.output,
          error: null, durationMs: 0, calls: run.calls, reportedModels: run.reportedModels,
          checks: checks(run.output, item), trace: run.trace,
        });
      } catch (error) {
        if (signal.aborted) throw error;
        const meta = errorMeta(error);
        if (error instanceof BudgetExhausted) {
          attempts.push({
            caseId: item.caseId, side: 'candidate', repeat: 1, status: 'budget_exhausted', output: '',
            error: error.message, durationMs: 0, calls: meta.calls, reportedModels: meta.reportedModels,
            checks: { expected: null, forbidden: null }, trace: meta.trace,
          });
          exhausted = true;
          break;
        }
        attempts.push({
          caseId: item.caseId, side: 'candidate', repeat: 1, status: 'failed', output: '',
          error: error instanceof Error ? error.message : '模型调用失败', durationMs: 0,
          calls: meta.calls, reportedModels: meta.reportedModels,
          checks: { expected: null, forbidden: null }, trace: meta.trace,
        });
      }
    }
    const score = attempts.filter(attempt => passed(attempt) === true).length;
    const complete = attempts.length === spec.cases.length && attempts.every(attempt => attempt.status === 'succeeded');
    if (complete && score >= bestScore) {
      best = candidate;
      bestScore = score;
    }
    previousFeedback = { score, attempts };
    rounds.push({
      round, status: exhausted ? 'budget_exhausted' : complete ? 'evaluated' : 'partial',
      candidateVersion, attempts, score,
    });
    updateJobProgress(db, job.jobId, job.leaseToken, 15 + round / spec.rounds * 80);
    if (exhausted) {
      return {
        report: {
          targetKind: spec.targetKind, targetId: spec.targetId, baseVersion: spec.base.version,
          bestVersion: best.version, rounds, baseline: baselineAttempts, activeChanged: false,
        },
        exhausted: true,
      };
    }
  }
  return {
    report: {
      targetKind: spec.targetKind, targetId: spec.targetId, baseVersion: spec.base.version,
      bestVersion: best.version, rounds, baseline: baselineAttempts, activeChanged: false,
    },
    exhausted: budget.exhausted,
  };
}

async function executeExpand(
  db: DatabaseSync,
  spec: ExpandSpec,
  budget: Budget,
  signal: AbortSignal,
  request: typeof fetch,
) {
  const reply = await callModel(db, budget, spec.optimizer, [
    {
      role: 'system',
      content: '你是 Sth 的测试案例设计师。只返回 JSON 数组，每项包含 title、input、expected、forbidden、allowedActions 五个字符串字段。',
    },
    {
      role: 'user',
      content: `围绕“${spec.topic}”生成 ${spec.count} 个彼此不同、可手工核对的测试案例。expected 写必须出现的事实或约束，forbidden 写绝不能出现的内容，allowedActions 写允许执行的工具或动作。`,
    },
  ], signal, request);
  const parsed = extractJsonArray(reply.content);
  if (!Array.isArray(parsed) || !parsed.length) throw new Error('模型没有返回有效的案例数组');
  const created: string[] = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const raw of parsed.slice(0, spec.count)) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const title = typeof item.title === 'string' ? item.title.trim() : '';
      const input = typeof item.input === 'string' ? item.input.trim() : '';
      if (!title || !input) continue;
      const createdCase = insertSuggestedCase(db, {
        title,
        input,
        expected: typeof item.expected === 'string' ? item.expected : '',
        forbidden: typeof item.forbidden === 'string' ? item.forbidden : '',
        allowedActions: typeof item.allowedActions === 'string' ? item.allowedActions : '',
        split: spec.split,
      });
      created.push(createdCase.caseId);
    }
    db.exec('COMMIT');
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
  if (!created.length) throw new Error('模型返回的案例缺少标题或输入');
  return { report: { suggestedCaseIds: created, split: spec.split }, exhausted: false };
}

function parseSpec<T>(spec: unknown): T {
  if (!spec || typeof spec !== 'object') throw new Error('实验室任务参数无效');
  return spec as T;
}

async function executeClaimed(
  db: DatabaseSync,
  job: ClaimedJob,
  signal: AbortSignal,
  request: typeof fetch,
) {
  const budget: Budget = { jobId: job.jobId, token: job.leaseToken, exhausted: false };
  if (job.kind === 'trial') {
    return executeTrial(db, job, parseSpec<TrialSpec>(job.spec), budget, signal, request);
  }
  if (job.kind === 'optimize') {
    return executeOptimize(db, job, parseSpec<OptimizeSpec>(job.spec), budget, signal, request);
  }
  return executeExpand(db, parseSpec<ExpandSpec>(job.spec), budget, signal, request);
}

export async function processNextLabJob(
  db: DatabaseSync,
  shutdown: AbortSignal,
  request: typeof fetch = fetch,
) {
  if (shutdown.aborted) return false;
  const job = claimJob(db, LEASE_MS);
  if (!job) return false;
  try {
    const outcome = await executeClaimed(db, job, shutdown, request);
    finishJob(
      db,
      job.jobId,
      job.leaseToken,
      outcome.exhausted ? 'budget_exhausted' : 'succeeded',
      outcome.report,
      outcome.exhausted ? '模型调用预算已用尽，已完成的部分已保存。' : null,
    );
  } catch (error) {
    if (shutdown.aborted) {
      requeueJob(db, job.jobId, job.leaseToken, null);
      return true;
    }
    finishJob(db, job.jobId, job.leaseToken, 'failed', { error: true },
      error instanceof Error ? error.message : '实验室任务失败');
  }
  return true;
}
