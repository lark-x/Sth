import { randomInt, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { OperationError, type OperationContext } from '../core/index.ts';
import { defaultModel, resolveModel } from '../annotations/models.ts';
import {
  type BlindReview,
  type BlindReviewItem,
  type BlindReviewSummary,
  type CaseSaveInput,
  type CaseSnapshot,
  type CaseSplit,
  type CaseStatus,
  type JobKind,
  type JobStatus,
  type JobSummary,
  type LabBootstrap,
  type LabCase,
  type LabJob,
  type LabModel,
  type Prompt,
  type PromptSaveInput,
  type PromptSnapshot,
  type PromptSummary,
  type PromptVersion,
  type ReviewAttempt,
  type ReviewCandidate,
  type ReviewDecision,
  type ReviewReveal,
  type ReviewTraceStep,
  type Skill,
  type SkillSaveInput,
  type SkillSnapshot,
  type SkillStep,
  type SkillSummary,
  type SkillVersion,
  type TargetKind,
  type TargetSnapshot,
} from './schema.ts';

export const LAB_OWNER = 'web:owner';
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function requireLabOwner(ctx: OperationContext) {
  if (ctx.namespace !== LAB_OWNER) {
    throw new OperationError(403, 'lab_owner_only', 'AI 实验室只允许在 Sth 网页设置中使用。');
  }
}

export function labNow() {
  return new Date().toISOString();
}

function cleanText(value: string, label: string, required = true) {
  const cleaned = value.trim();
  if (required && !cleaned) throw new OperationError(400, 'lab_text_required', `请填写${label}。`);
  if (/[\0\p{Surrogate}]/u.test(cleaned)) throw new OperationError(400, 'lab_text_invalid', `${label}包含无效字符。`);
  return cleaned;
}

function cleanNote(note?: string) {
  if (note === undefined) return null;
  return cleanText(note, '版本说明', false);
}

function cleanVariables(values: string[]) {
  const result: string[] = [];
  for (const raw of values) {
    const name = raw.trim();
    if (!VARIABLE.test(name)) {
      throw new OperationError(400, 'lab_variable_invalid', '变量名只能包含字母、数字和下划线，且不能以数字开头。');
    }
    if (!result.includes(name)) result.push(name);
  }
  return result;
}

function cleanSteps(steps: SkillStep[]) {
  if (!steps.length) throw new OperationError(400, 'lab_steps_required', 'Skill 至少需要一个步骤。');
  return steps.map((step, index) => {
    const title = cleanText(step.title, `第 ${index + 1} 步标题`);
    if (step.kind === 'model') {
      if (step.modelId !== null && !MODEL_ID.test(step.modelId)) {
        throw new OperationError(400, 'lab_model_invalid', '所选模型无效。');
      }
      return { ...step, title, template: cleanText(step.template, `第 ${index + 1} 步提示词`) };
    }
    return { ...step, title };
  });
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  try {
    return JSON.parse(String(value)) as T;
  } catch {
    return fallback;
  }
}

function promptSummary(row: Record<string, unknown>): PromptSummary {
  return {
    promptId: String(row.prompt_id),
    title: String(row.title),
    revision: Number(row.revision),
    activeVersion: Number(row.active_version),
    previousVersion: row.previous_version === null ? null : Number(row.previous_version),
    updatedAt: String(row.updated_at),
  };
}

function skillSummary(row: Record<string, unknown>, stepCount: number): SkillSummary {
  return {
    skillId: String(row.skill_id),
    title: String(row.title),
    revision: Number(row.revision),
    activeVersion: Number(row.active_version),
    previousVersion: row.previous_version === null ? null : Number(row.previous_version),
    stepCount,
    updatedAt: String(row.updated_at),
  };
}

function caseFromRow(row: Record<string, unknown>): LabCase {
  return {
    caseId: String(row.case_id),
    title: String(row.title),
    input: String(row.input),
    expected: String(row.expected),
    forbidden: String(row.forbidden),
    allowedActions: String(row.allowed_actions),
    split: row.split as CaseSplit,
    status: row.status as CaseStatus,
    sourceKind: row.source_kind as LabCase['sourceKind'],
    sourceSnapshot: row.source_snapshot === null ? null : String(row.source_snapshot),
    revision: Number(row.revision),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listPrompts(db: DatabaseSync): PromptSummary[] {
  return db.prepare('SELECT * FROM lab_prompts ORDER BY updated_at DESC, rowid DESC').all().map(row => promptSummary(row));
}

function readPromptVersion(db: DatabaseSync, promptId: string, version?: number): PromptVersion {
  const row = db.prepare(`SELECT * FROM lab_prompt_versions WHERE prompt_id = ?
    ORDER BY version DESC LIMIT 1`).get(promptId);
  if (!row) throw new OperationError(404, 'lab_prompt_not_found', '未找到这个提示词。');
  const wanted = version ?? Number(row.version);
  const exact = db.prepare('SELECT * FROM lab_prompt_versions WHERE prompt_id = ? AND version = ?').get(promptId, wanted);
  if (!exact) throw new OperationError(404, 'lab_prompt_version_not_found', '未找到这个提示词版本。');
  return {
    version: Number(exact.version),
    title: String(exact.title),
    system: String(exact.system),
    template: String(exact.template),
    variables: parseJson<string[]>(exact.variables_json, []),
    note: exact.note === null ? null : String(exact.note),
    origin: exact.origin as PromptVersion['origin'],
    createdAt: String(exact.created_at),
  };
}

export function readPrompt(db: DatabaseSync, promptId: string, version?: number): Prompt {
  const row = db.prepare('SELECT * FROM lab_prompts WHERE prompt_id = ?').get(promptId);
  if (!row) throw new OperationError(404, 'lab_prompt_not_found', '未找到这个提示词。');
  const summary = promptSummary(row);
  const current = readPromptVersion(db, promptId, version);
  const versions = db.prepare(`SELECT version, title, note, origin, created_at FROM lab_prompt_versions
    WHERE prompt_id = ? ORDER BY version DESC`).all(promptId).map(item => ({
    version: Number(item.version),
    title: String(item.title),
    note: item.note === null ? null : String(item.note),
    origin: item.origin as PromptVersion['origin'],
    createdAt: String(item.created_at),
    isActive: Number(item.version) === summary.activeVersion,
  }));
  return { ...summary, ...current, versions };
}

export function savePromptVersion(
  db: DatabaseSync,
  input: PromptSaveInput,
  options: { origin?: 'manual' | 'optimize'; note?: string | null } = {},
): Prompt {
  const title = cleanText(input.title, '标题');
  const system = cleanText(input.system, '系统指令', false);
  const template = cleanText(input.template, '任务模板');
  const variables = cleanVariables(input.variables);
  const note = options.note === undefined ? cleanNote(input.note) : options.note;
  const now = labNow();
  if (input.promptId) {
    if (input.expectedRevision === undefined) {
      throw new OperationError(400, 'lab_revision_required', '修改提示词需要提供当前版本号。');
    }
    const current = db.prepare('SELECT * FROM lab_prompts WHERE prompt_id = ?').get(input.promptId);
    if (!current) throw new OperationError(404, 'lab_prompt_not_found', '未找到这个提示词。');
    if (Number(current.revision) !== input.expectedRevision) {
      throw new OperationError(409, 'lab_revision_conflict', '提示词已在别处更新，请先读取最新版本。');
    }
    const nextVersion = Number(db.prepare('SELECT MAX(version) AS version FROM lab_prompt_versions WHERE prompt_id = ?')
      .get(input.promptId)!.version) + 1;
    db.prepare(`INSERT INTO lab_prompt_versions
      (prompt_id, version, title, system, template, variables_json, note, origin, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(input.promptId, nextVersion, title, system, template, JSON.stringify(variables), note,
        options.origin ?? 'manual', now);
    db.prepare(`UPDATE lab_prompts SET title = ?, revision = revision + 1, updated_at = ? WHERE prompt_id = ?`)
      .run(title, now, input.promptId);
    return readPrompt(db, input.promptId, nextVersion);
  }
  const promptId = randomUUID();
  db.prepare(`INSERT INTO lab_prompts
    (prompt_id, title, revision, active_version, previous_version, created_at, updated_at)
    VALUES (?, ?, 1, 1, NULL, ?, ?)`).run(promptId, title, now, now);
  db.prepare(`INSERT INTO lab_prompt_versions
    (prompt_id, version, title, system, template, variables_json, note, origin, created_at)
    VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)`)
    .run(promptId, title, system, template, JSON.stringify(variables), note, options.origin ?? 'manual', now);
  return readPrompt(db, promptId);
}

export function activatePrompt(db: DatabaseSync, promptId: string, version: number, expectedRevision: number) {
  const row = db.prepare('SELECT * FROM lab_prompts WHERE prompt_id = ?').get(promptId);
  if (!row) throw new OperationError(404, 'lab_prompt_not_found', '未找到这个提示词。');
  if (Number(row.revision) !== expectedRevision) {
    throw new OperationError(409, 'lab_revision_conflict', '提示词已在别处更新，请先读取最新版本。');
  }
  if (!db.prepare('SELECT 1 FROM lab_prompt_versions WHERE prompt_id = ? AND version = ?').get(promptId, version)) {
    throw new OperationError(404, 'lab_prompt_version_not_found', '未找到这个提示词版本。');
  }
  if (promptId === 'writing_draft') {
    const candidate = readPromptVersion(db, promptId, version);
    const marker = /\{\{\s*input\s*\}\}/g;
    if (candidate.template.match(marker)?.length !== 1 || candidate.system.match(marker) || !candidate.system.trim()) {
      throw new OperationError(400, 'lab_writing_template', '正文生成需要系统指令，并在任务模板中放置一次 {{input}}，以保留正文来源位置。');
    }
  }
  if (Number(row.active_version) !== version) {
    db.prepare(`UPDATE lab_prompts SET previous_version = active_version, active_version = ?,
      revision = revision + 1, updated_at = ? WHERE prompt_id = ?`).run(version, labNow(), promptId);
  }
  return readPrompt(db, promptId, version);
}

export function rollbackPrompt(db: DatabaseSync, promptId: string, expectedRevision: number) {
  const row = db.prepare('SELECT * FROM lab_prompts WHERE prompt_id = ?').get(promptId);
  if (!row) throw new OperationError(404, 'lab_prompt_not_found', '未找到这个提示词。');
  if (Number(row.revision) !== expectedRevision) {
    throw new OperationError(409, 'lab_revision_conflict', '提示词已在别处更新，请先读取最新版本。');
  }
  if (row.previous_version === null) {
    throw new OperationError(409, 'lab_no_previous_version', '没有可回退的上一版。');
  }
  const previous = Number(row.previous_version);
  db.prepare(`UPDATE lab_prompts SET previous_version = active_version, active_version = ?,
    revision = revision + 1, updated_at = ? WHERE prompt_id = ?`).run(previous, labNow(), promptId);
  return readPrompt(db, promptId, previous);
}

export function listSkills(db: DatabaseSync): SkillSummary[] {
  return db.prepare('SELECT * FROM lab_skills ORDER BY updated_at DESC, rowid DESC').all().map(row => {
    const steps = parseJson<SkillStep[]>(db.prepare(
      'SELECT steps_json FROM lab_skill_versions WHERE skill_id = ? ORDER BY version DESC LIMIT 1',
    ).get(row.skill_id)?.steps_json, []);
    return skillSummary(row, Math.max(1, steps.length));
  });
}

function readSkillVersion(db: DatabaseSync, skillId: string, version?: number): SkillVersion {
  const row = db.prepare('SELECT * FROM lab_skill_versions WHERE skill_id = ? ORDER BY version DESC LIMIT 1').get(skillId);
  if (!row) throw new OperationError(404, 'lab_skill_not_found', '未找到这个 Skill。');
  const wanted = version ?? Number(row.version);
  const exact = db.prepare('SELECT * FROM lab_skill_versions WHERE skill_id = ? AND version = ?').get(skillId, wanted);
  if (!exact) throw new OperationError(404, 'lab_skill_version_not_found', '未找到这个 Skill 版本。');
  return {
    version: Number(exact.version),
    title: String(exact.title),
    description: String(exact.description),
    steps: parseJson<SkillStep[]>(exact.steps_json, []),
    note: exact.note === null ? null : String(exact.note),
    origin: exact.origin as SkillVersion['origin'],
    createdAt: String(exact.created_at),
  };
}

export function readSkill(db: DatabaseSync, skillId: string, version?: number): Skill {
  const row = db.prepare('SELECT * FROM lab_skills WHERE skill_id = ?').get(skillId);
  if (!row) throw new OperationError(404, 'lab_skill_not_found', '未找到这个 Skill。');
  const latestSteps = parseJson<SkillStep[]>(db.prepare(
    'SELECT steps_json FROM lab_skill_versions WHERE skill_id = ? ORDER BY version DESC LIMIT 1',
  ).get(skillId)!.steps_json, []);
  const summary = skillSummary(row, Math.max(1, latestSteps.length));
  const current = readSkillVersion(db, skillId, version);
  const versions = db.prepare(`SELECT version, title, note, origin, created_at FROM lab_skill_versions
    WHERE skill_id = ? ORDER BY version DESC`).all(skillId).map(item => ({
    version: Number(item.version),
    title: String(item.title),
    note: item.note === null ? null : String(item.note),
    origin: item.origin as SkillVersion['origin'],
    createdAt: String(item.created_at),
    isActive: Number(item.version) === summary.activeVersion,
  }));
  return { ...summary, ...current, versions };
}

export function saveSkillVersion(
  db: DatabaseSync,
  input: SkillSaveInput,
  options: { origin?: 'manual' | 'optimize'; note?: string | null } = {},
): Skill {
  const title = cleanText(input.title, '标题');
  const description = cleanText(input.description, '说明', false);
  const steps = cleanSteps(input.steps);
  const note = options.note === undefined ? cleanNote(input.note) : options.note;
  const now = labNow();
  if (input.skillId) {
    if (input.expectedRevision === undefined) {
      throw new OperationError(400, 'lab_revision_required', '修改 Skill 需要提供当前版本号。');
    }
    const current = db.prepare('SELECT * FROM lab_skills WHERE skill_id = ?').get(input.skillId);
    if (!current) throw new OperationError(404, 'lab_skill_not_found', '未找到这个 Skill。');
    if (Number(current.revision) !== input.expectedRevision) {
      throw new OperationError(409, 'lab_revision_conflict', 'Skill 已在别处更新，请先读取最新版本。');
    }
    const nextVersion = Number(db.prepare('SELECT MAX(version) AS version FROM lab_skill_versions WHERE skill_id = ?')
      .get(input.skillId)!.version) + 1;
    db.prepare(`INSERT INTO lab_skill_versions
      (skill_id, version, title, description, steps_json, note, origin, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(input.skillId, nextVersion, title, description, JSON.stringify(steps), note,
        options.origin ?? 'manual', now);
    db.prepare(`UPDATE lab_skills SET title = ?, description = ?, revision = revision + 1, updated_at = ?
      WHERE skill_id = ?`).run(title, description, now, input.skillId);
    return readSkill(db, input.skillId, nextVersion);
  }
  const skillId = randomUUID();
  db.prepare(`INSERT INTO lab_skills
    (skill_id, title, description, revision, active_version, previous_version, created_at, updated_at)
    VALUES (?, ?, ?, 1, 1, NULL, ?, ?)`).run(skillId, title, description, now, now);
  db.prepare(`INSERT INTO lab_skill_versions
    (skill_id, version, title, description, steps_json, note, origin, created_at)
    VALUES (?, 1, ?, ?, ?, ?, ?, ?)`)
    .run(skillId, title, description, JSON.stringify(steps), note, options.origin ?? 'manual', now);
  return readSkill(db, skillId);
}

export function activateSkill(db: DatabaseSync, skillId: string, version: number, expectedRevision: number) {
  const row = db.prepare('SELECT * FROM lab_skills WHERE skill_id = ?').get(skillId);
  if (!row) throw new OperationError(404, 'lab_skill_not_found', '未找到这个 Skill。');
  if (Number(row.revision) !== expectedRevision) {
    throw new OperationError(409, 'lab_revision_conflict', 'Skill 已在别处更新，请先读取最新版本。');
  }
  if (!db.prepare('SELECT 1 FROM lab_skill_versions WHERE skill_id = ? AND version = ?').get(skillId, version)) {
    throw new OperationError(404, 'lab_skill_version_not_found', '未找到这个 Skill 版本。');
  }
  if (Number(row.active_version) !== version) {
    db.prepare(`UPDATE lab_skills SET previous_version = active_version, active_version = ?,
      revision = revision + 1, updated_at = ? WHERE skill_id = ?`).run(version, labNow(), skillId);
  }
  return readSkill(db, skillId, version);
}

export function rollbackSkill(db: DatabaseSync, skillId: string, expectedRevision: number) {
  const row = db.prepare('SELECT * FROM lab_skills WHERE skill_id = ?').get(skillId);
  if (!row) throw new OperationError(404, 'lab_skill_not_found', '未找到这个 Skill。');
  if (Number(row.revision) !== expectedRevision) {
    throw new OperationError(409, 'lab_revision_conflict', 'Skill 已在别处更新，请先读取最新版本。');
  }
  if (row.previous_version === null) {
    throw new OperationError(409, 'lab_no_previous_version', '没有可回退的上一版。');
  }
  const previous = Number(row.previous_version);
  db.prepare(`UPDATE lab_skills SET previous_version = active_version, active_version = ?,
    revision = revision + 1, updated_at = ? WHERE skill_id = ?`).run(previous, labNow(), skillId);
  return readSkill(db, skillId, previous);
}

export function listCases(db: DatabaseSync): LabCase[] {
  return db.prepare(`SELECT * FROM lab_cases WHERE status IN ('active', 'suggested')
    ORDER BY CASE status WHEN 'suggested' THEN 0 ELSE 1 END, updated_at DESC`).all().map(row => caseFromRow(row));
}

export function readCase(db: DatabaseSync, caseId: string): LabCase {
  const row = db.prepare('SELECT * FROM lab_cases WHERE case_id = ?').get(caseId);
  if (!row) throw new OperationError(404, 'lab_case_not_found', '未找到这个测试案例。');
  return caseFromRow(row);
}

export function saveCase(db: DatabaseSync, input: CaseSaveInput): LabCase {
  const title = cleanText(input.title, '案例标题');
  const exampleInput = cleanText(input.input, '固定输入');
  const expected = cleanText(input.expected, '期望', false);
  const forbidden = cleanText(input.forbidden, '禁止事项', false);
  const allowedActions = cleanText(input.allowedActions, '允许动作', false);
  const now = labNow();
  if (input.caseId) {
    if (input.expectedRevision === undefined) {
      throw new OperationError(400, 'lab_revision_required', '修改案例需要提供当前版本号。');
    }
    const current = readCase(db, input.caseId);
    if (current.revision !== input.expectedRevision) {
      throw new OperationError(409, 'lab_revision_conflict', '案例已在别处更新，请先读取最新版本。');
    }
    db.prepare(`UPDATE lab_cases SET title = ?, input = ?, expected = ?, forbidden = ?,
      allowed_actions = ?, split = ?, revision = revision + 1, updated_at = ? WHERE case_id = ?`)
      .run(title, exampleInput, expected, forbidden, allowedActions, input.split, now, input.caseId);
    return readCase(db, input.caseId);
  }
  const caseId = randomUUID();
  db.prepare(`INSERT INTO lab_cases
    (case_id, title, input, expected, forbidden, allowed_actions, split, status, source_kind,
     source_snapshot, revision, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 'manual', NULL, 1, ?, ?)`)
    .run(caseId, title, exampleInput, expected, forbidden, allowedActions, input.split, now, now);
  return readCase(db, caseId);
}

export function importFailureCase(
  db: DatabaseSync,
  input: Omit<CaseSaveInput, 'caseId' | 'expectedRevision'> & { sourceSnapshot: string },
): LabCase {
  const title = cleanText(input.title, '案例标题');
  const exampleInput = cleanText(input.input, '固定输入');
  const sourceSnapshot = cleanText(input.sourceSnapshot, '失败结果快照');
  const expected = cleanText(input.expected, '期望', false);
  const forbidden = cleanText(input.forbidden, '禁止事项', false);
  const allowedActions = cleanText(input.allowedActions, '允许动作', false);
  const caseId = randomUUID();
  const now = labNow();
  db.prepare(`INSERT INTO lab_cases
    (case_id, title, input, expected, forbidden, allowed_actions, split, status, source_kind,
     source_snapshot, revision, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 'failure', ?, 1, ?, ?)`)
    .run(caseId, title, exampleInput, expected, forbidden, allowedActions, input.split, sourceSnapshot, now, now);
  return readCase(db, caseId);
}

export function insertSuggestedCase(
  db: DatabaseSync,
  input: { title: string; input: string; expected: string; forbidden: string; allowedActions: string; split: CaseSplit },
): LabCase {
  const caseId = randomUUID();
  const now = labNow();
  db.prepare(`INSERT INTO lab_cases
    (case_id, title, input, expected, forbidden, allowed_actions, split, status, source_kind,
     source_snapshot, revision, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'suggested', 'ai', NULL, 1, ?, ?)`)
    .run(caseId, input.title.trim().slice(0, 200), input.input.trim().slice(0, 20_000),
      input.expected.trim().slice(0, 4000), input.forbidden.trim().slice(0, 4000),
      input.allowedActions.trim().slice(0, 4000), input.split, now, now);
  return readCase(db, caseId);
}

export function reviewCase(
  db: DatabaseSync,
  caseId: string,
  expectedRevision: number,
  action: 'accept' | 'dismiss',
): LabCase {
  const current = readCase(db, caseId);
  if (current.status !== 'suggested') {
    throw new OperationError(409, 'lab_case_not_suggested', '这个案例已经处理过。');
  }
  if (current.revision !== expectedRevision) {
    throw new OperationError(409, 'lab_revision_conflict', '案例已在别处更新，请先读取最新版本。');
  }
  db.prepare('UPDATE lab_cases SET status = ?, revision = revision + 1, updated_at = ? WHERE case_id = ?')
    .run(action === 'accept' ? 'active' : 'dismissed', labNow(), caseId);
  return readCase(db, caseId);
}

export function listModels(db: DatabaseSync): LabModel[] {
  const settings = db.prepare('SELECT default_id FROM text_model_settings WHERE singleton = 1').get();
  const defaultId = settings?.default_id ? String(settings.default_id) : null;
  return db.prepare('SELECT model_id, model FROM text_model_connections ORDER BY rowid').all().map(row => ({
    modelId: String(row.model_id),
    model: String(row.model),
    isDefault: String(row.model_id) === defaultId,
  }));
}

export function modelBinding(db: DatabaseSync, modelId: string | null): { modelId: string; version: number } {
  if (modelId === null) {
    const { id, version } = defaultModel(db);
    return { modelId: id, version };
  }
  if (!MODEL_ID.test(modelId)) throw new OperationError(400, 'lab_model_invalid', '所选模型无效。');
  const row = db.prepare('SELECT model_id, version FROM text_model_connections WHERE model_id = ?').get(modelId);
  if (!row) throw new OperationError(400, 'lab_model_missing', '所选文字模型已从设置中移除，请重新选择。');
  return { modelId: String(row.model_id), version: Number(row.version) };
}

export function modelConnection(db: DatabaseSync, binding: { modelId: string; version: number }) {
  return resolveModel(db, binding.modelId, binding.version);
}

export function makeTargetSnapshot(
  db: DatabaseSync,
  targetKind: TargetKind,
  targetId: string,
  version?: number,
): TargetSnapshot {
  if (targetKind === 'prompt') {
    const prompt = readPrompt(db, targetId, version);
    return {
      targetKind: 'prompt',
      targetId,
      version: prompt.version,
      title: prompt.title,
      system: prompt.system,
      template: prompt.template,
      variables: prompt.variables,
      modelBinding: modelBinding(db, null),
    };
  }
  const skill = readSkill(db, targetId, version);
  const bindings: SkillSnapshot['modelBindings'] = {};
  skill.steps.forEach((step, index) => {
    if (step.kind === 'model') bindings[String(index)] = modelBinding(db, step.modelId);
  });
  return {
    targetKind: 'skill',
    targetId,
    version: skill.version,
    title: skill.title,
    description: skill.description,
    steps: skill.steps,
    modelBindings: bindings,
  };
}

export function makeCaseSnapshots(
  db: DatabaseSync,
  caseIds: string[],
  purpose: 'tuning' | 'review',
): CaseSnapshot[] {
  if (!caseIds.length) throw new OperationError(400, 'lab_cases_required', '请至少选择一个测试案例。');
  if (new Set(caseIds).size !== caseIds.length) {
    throw new OperationError(400, 'lab_cases_duplicate', '测试案例不能重复选择。');
  }
  return caseIds.map(caseId => {
    const item = readCase(db, caseId);
    if (item.status !== 'active') {
      throw new OperationError(400, 'lab_case_inactive', '请只选择已启用的测试案例。');
    }
    const expectedSplit = purpose === 'review' ? 'review' : 'tuning';
    if (item.split !== expectedSplit) {
      throw new OperationError(400, 'lab_case_split_mismatch',
        purpose === 'review' ? '独立复查只能使用复查集案例。' : '试跑与优化只能使用调优集案例，复查集需保持独立。');
    }
    return {
      caseId: item.caseId,
      title: item.title,
      input: item.input,
      expected: item.expected,
      forbidden: item.forbidden,
      allowedActions: item.allowedActions,
      split: item.split,
      revision: item.revision,
    };
  });
}

export function createJob(
  db: DatabaseSync,
  namespace: string,
  kind: JobKind,
  targetKind: 'prompt' | 'skill' | 'cases',
  targetId: string | null,
  spec: unknown,
  budgetRounds: number,
  budgetCalls: number,
): LabJob {
  if (!Number.isInteger(budgetCalls) || budgetCalls < 1 || budgetCalls > 200) {
    throw new OperationError(400, 'lab_budget_invalid', '模型调用预算必须在 1 到 200 次之间。');
  }
  if (!Number.isInteger(budgetRounds) || budgetRounds < 0 || budgetRounds > 12) {
    throw new OperationError(400, 'lab_budget_invalid', '优化轮数必须在 0 到 12 轮之间。');
  }
  const jobId = randomUUID();
  db.prepare(`INSERT INTO lab_jobs
    (job_id, namespace, kind, target_kind, target_id, spec_json, status, progress,
     rounds_used, budget_rounds, calls_used, budget_calls, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'queued', 0, 0, ?, 0, ?, ?)`)
    .run(jobId, namespace, kind, targetKind, targetId, JSON.stringify(spec), budgetRounds, budgetCalls, labNow());
  return readJob(db, jobId);
}

function jobSummary(row: Record<string, unknown>): JobSummary {
  return {
    jobId: String(row.job_id),
    kind: row.kind as JobSummary['kind'],
    targetKind: row.target_kind === null ? null : row.target_kind as JobSummary['targetKind'],
    targetId: row.target_id === null ? null : String(row.target_id),
    status: row.status as JobStatus,
    progress: Number(row.progress),
    roundsUsed: Number(row.rounds_used),
    budgetRounds: Number(row.budget_rounds),
    callsUsed: Number(row.calls_used),
    budgetCalls: Number(row.budget_calls),
    createdAt: String(row.created_at),
    finishedAt: row.finished_at === null ? null : String(row.finished_at),
    error: row.error === null ? null : String(row.error),
  };
}

export function readJob(db: DatabaseSync, jobId: string, namespace = LAB_OWNER): LabJob {
  const row = db.prepare('SELECT * FROM lab_jobs WHERE job_id = ? AND namespace = ?').get(jobId, namespace);
  if (!row) throw new OperationError(404, 'lab_job_not_found', '未找到这次实验室任务。');
  return {
    ...jobSummary(row),
    spec: parseJson<unknown>(row.spec_json, {}),
    result: parseJson<unknown>(row.result_json, null),
  };
}

export function listJobs(db: DatabaseSync, limit = 30, kind?: JobKind): JobSummary[] {
  const rows = kind
    ? db.prepare('SELECT * FROM lab_jobs WHERE namespace = ? AND kind = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(LAB_OWNER, kind, limit)
    : db.prepare('SELECT * FROM lab_jobs WHERE namespace = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(LAB_OWNER, limit);
  return rows.map(row => jobSummary(row));
}

const reviewDecisions: readonly ReviewDecision[] = ['left', 'right', 'tie', 'unqualified'];

function isReviewDecision(value: unknown): value is ReviewDecision {
  return typeof value === 'string' && (reviewDecisions as readonly string[]).includes(value);
}

function oppositeSide(side: 'base' | 'candidate'): 'base' | 'candidate' {
  return side === 'base' ? 'candidate' : 'base';
}

function normalizeReviewTraceStep(value: unknown): ReviewTraceStep | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (!Number.isInteger(raw.step) || typeof raw.title !== 'string' ||
      (raw.kind !== 'model' && raw.kind !== 'tool') ||
      (raw.status !== 'succeeded' && raw.status !== 'failed')) return null;
  const step: ReviewTraceStep = {
    step: Number(raw.step),
    title: raw.title,
    kind: raw.kind,
    status: raw.status,
    output: typeof raw.output === 'string' ? raw.output : '',
  };
  if (typeof raw.modelId === 'string') step.modelId = raw.modelId;
  if (typeof raw.reportedModel === 'string') step.reportedModel = raw.reportedModel;
  if (raw.usage !== undefined) step.usage = raw.usage;
  if (typeof raw.error === 'string') step.error = raw.error;
  return step;
}

function normalizeReviewAttempt(value: unknown): ReviewAttempt | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.caseId !== 'string' || !raw.caseId ||
      (raw.side !== 'base' && raw.side !== 'candidate') ||
      (raw.status !== 'succeeded' && raw.status !== 'failed' && raw.status !== 'budget_exhausted')) {
    return null;
  }
  const checks = raw.checks && typeof raw.checks === 'object' ? raw.checks as Record<string, unknown> : {};
  const trace = Array.isArray(raw.trace)
    ? raw.trace.map(normalizeReviewTraceStep).filter((item): item is ReviewTraceStep => item !== null)
    : [];
  return {
    caseId: raw.caseId,
    side: raw.side,
    repeat: Number.isInteger(raw.repeat) && Number(raw.repeat) > 0 ? Number(raw.repeat) : 1,
    status: raw.status,
    output: typeof raw.output === 'string' ? raw.output : '',
    error: typeof raw.error === 'string' ? raw.error : null,
    durationMs: Number.isFinite(Number(raw.durationMs)) ? Math.max(0, Math.round(Number(raw.durationMs))) : 0,
    calls: Number.isFinite(Number(raw.calls)) ? Math.max(0, Math.round(Number(raw.calls))) : 0,
    reportedModels: Array.isArray(raw.reportedModels)
      ? raw.reportedModels.filter((item): item is string => typeof item === 'string')
      : [],
    checks: {
      expected: typeof checks.expected === 'boolean' ? checks.expected : null,
      forbidden: typeof checks.forbidden === 'boolean' ? checks.forbidden : null,
    },
    trace,
  };
}

function reviewCandidate(attempt: ReviewAttempt): ReviewCandidate {
  return { status: attempt.status, output: attempt.output, error: attempt.error };
}

function reviewReveal(
  row: Record<string, unknown>,
  left: ReviewAttempt,
  right: ReviewAttempt,
  baseVersion: number,
  candidateVersion: number,
): ReviewReveal {
  const leftSide = row.left_side === 'base' ? 'base' : 'candidate';
  const rightSide = oppositeSide(leftSide);
  const leftVersion = leftSide === 'base' ? baseVersion : candidateVersion;
  const rightVersion = rightSide === 'base' ? baseVersion : candidateVersion;
  return {
    leftSide,
    rightSide,
    leftVersion,
    rightVersion,
    left: { ...left, version: leftVersion },
    right: { ...right, version: rightVersion },
  };
}

function reviewItemFromRow(
  row: Record<string, unknown>,
  baseVersion: number,
  candidateVersion: number,
): BlindReviewItem {
  const left = normalizeReviewAttempt(parseJson<unknown>(row.left_attempt_json, null));
  const right = normalizeReviewAttempt(parseJson<unknown>(row.right_attempt_json, null));
  if (!left || !right) {
    throw new OperationError(500, 'lab_review_corrupt', '盲评记录已损坏，无法读取。');
  }
  const decision = isReviewDecision(row.decision) ? row.decision : null;
  return {
    itemIndex: Number(row.item_index),
    caseId: String(row.case_id),
    caseTitle: String(row.case_title),
    caseInput: String(row.case_input),
    repeat: Number(row.repeat),
    revision: Number(row.revision),
    left: reviewCandidate(left),
    right: reviewCandidate(right),
    decision,
    revealed: decision !== null,
    reveal: decision === null ? null : reviewReveal(row, left, right, baseVersion, candidateVersion),
  };
}

function reviewSummaryFromRow(db: DatabaseSync, row: Record<string, unknown>): BlindReviewSummary {
  const counts = db.prepare(`SELECT COUNT(*) AS total,
    COALESCE(SUM(CASE WHEN decision IS NOT NULL THEN 1 ELSE 0 END), 0) AS decided,
    MAX(CASE WHEN decision IS NOT NULL THEN decided_at END) AS finished_at
    FROM lab_review_items WHERE review_id = ?`).get(String(row.review_id)) as Record<string, unknown>;
  const total = Number(counts.total);
  const decided = Number(counts.decided);
  return {
    reviewId: String(row.review_id),
    jobId: String(row.job_id),
    targetKind: row.target_kind as BlindReviewSummary['targetKind'],
    targetId: String(row.target_id),
    purpose: row.purpose as BlindReviewSummary['purpose'],
    baseVersion: Number(row.base_version),
    candidateVersion: Number(row.candidate_version),
    total,
    decided,
    createdAt: String(row.created_at),
    finishedAt: total > 0 && decided === total && counts.finished_at !== null
      ? String(counts.finished_at)
      : null,
  };
}

export function readBlindReview(db: DatabaseSync, reviewId: string, namespace = LAB_OWNER): BlindReview {
  const row = db.prepare('SELECT * FROM lab_reviews WHERE review_id = ? AND namespace = ?')
    .get(reviewId, namespace);
  if (!row) throw new OperationError(404, 'lab_review_not_found', '未找到这次盲评记录。');
  const summary = reviewSummaryFromRow(db, row);
  const items = db.prepare('SELECT * FROM lab_review_items WHERE review_id = ? ORDER BY item_index')
    .all(reviewId)
    .map(item => reviewItemFromRow(item, summary.baseVersion, summary.candidateVersion));
  return { ...summary, items };
}

export function listBlindReviews(db: DatabaseSync, limit = 30): BlindReviewSummary[] {
  return db.prepare('SELECT * FROM lab_reviews WHERE namespace = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
    .all(LAB_OWNER, limit)
    .map(row => reviewSummaryFromRow(db, row));
}

export function createBlindReview(db: DatabaseSync, jobId: string, namespace = LAB_OWNER): BlindReview {
  const existing = db.prepare('SELECT review_id FROM lab_reviews WHERE job_id = ? AND namespace = ?')
    .get(jobId, namespace);
  if (existing) return readBlindReview(db, String(existing.review_id), namespace);

  const job = readJob(db, jobId, namespace);
  if (job.kind !== 'trial') {
    throw new OperationError(400, 'lab_review_job_kind', '只有双版本试跑或独立复查报告可以进入盲评。');
  }
  if ((job.targetKind !== 'prompt' && job.targetKind !== 'skill') || !job.targetId) {
    throw new OperationError(400, 'lab_review_job_kind', '只有双版本试跑或独立复查报告可以进入盲评。');
  }
  if (job.status !== 'succeeded' && job.status !== 'budget_exhausted') {
    throw new OperationError(409, 'lab_review_not_ready', '试跑完成后才能开始盲评。');
  }
  const result = job.result && typeof job.result === 'object' ? job.result as Record<string, unknown> : null;
  const spec = job.spec && typeof job.spec === 'object' ? job.spec as Record<string, unknown> : null;
  if (!result || !spec) throw new OperationError(400, 'lab_review_not_ready', '这次试跑没有可配对的结果。');
  const candidateVersion = Number(result.candidateVersion ?? (spec.candidate as Record<string, unknown> | undefined)?.version);
  const baseVersion = Number(result.baseVersion ?? (spec.base as Record<string, unknown> | undefined)?.version);
  if (!Number.isInteger(candidateVersion) || candidateVersion < 1 || !Number.isInteger(baseVersion) || baseVersion < 1) {
    throw new OperationError(400, 'lab_review_two_versions_required', '盲评需要同一案例的当前版和候选版两份结果。');
  }
  const attemptsRaw = Array.isArray(result.attempts) ? result.attempts : [];
  const attempts = attemptsRaw.map(normalizeReviewAttempt)
    .filter((item): item is ReviewAttempt => item !== null);
  const byKey = new Map<string, ReviewAttempt>();
  for (const attempt of attempts) {
    byKey.set(`${attempt.caseId}:${attempt.repeat}:${attempt.side}`, attempt);
  }
  const caseRows = Array.isArray(spec.cases) ? spec.cases : [];
  const cases = caseRows.map(raw => {
    if (!raw || typeof raw !== 'object') return null;
    const item = raw as Record<string, unknown>;
    const caseId = typeof item.caseId === 'string' ? item.caseId : '';
    if (!caseId) return null;
    let fallback: LabCase | null = null;
    try { fallback = readCase(db, caseId); } catch { /* The trial snapshot is authoritative. */ }
    const title = typeof item.title === 'string' && item.title ? item.title : fallback?.title ?? caseId;
    const input = typeof item.input === 'string' && item.input ? item.input : fallback?.input ?? '';
    return { caseId, title, input };
  }).filter((item): item is { caseId: string; title: string; input: string } => item !== null);
  const repeats = Number.isInteger(spec.repeats) && Number(spec.repeats) > 0
    ? Number(spec.repeats)
    : Math.max(1, ...attempts.map(attempt => attempt.repeat));
  const pairs: Array<{
    caseId: string; title: string; input: string; repeat: number;
    base: ReviewAttempt; candidate: ReviewAttempt;
  }> = [];
  for (const item of cases) {
    for (let repeat = 1; repeat <= repeats; repeat += 1) {
      const base = byKey.get(`${item.caseId}:${repeat}:base`);
      const candidate = byKey.get(`${item.caseId}:${repeat}:candidate`);
      if (base && candidate) pairs.push({ ...item, repeat, base, candidate });
    }
  }
  if (!pairs.length) {
    throw new OperationError(400, 'lab_review_no_pairs', '没有找到同一案例下可配对的两版结果。');
  }
  const purpose = result.purpose === 'review' ? 'review' : 'trial';
  const reviewId = randomUUID();
  const now = labNow();
  db.prepare(`INSERT INTO lab_reviews
    (review_id, namespace, job_id, target_kind, target_id, purpose, base_version, candidate_version, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(reviewId, namespace, jobId, job.targetKind, job.targetId, purpose, baseVersion, candidateVersion, now);
  const insertItem = db.prepare(`INSERT INTO lab_review_items
    (review_id, item_index, case_id, case_title, case_input, repeat, left_side,
     left_attempt_json, right_attempt_json, decision, revision, decided_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, NULL)`);
  pairs.forEach((pair, itemIndex) => {
    const baseOnLeft = randomInt(2) === 0;
    const left = baseOnLeft ? pair.base : pair.candidate;
    const right = baseOnLeft ? pair.candidate : pair.base;
    insertItem.run(
      reviewId, itemIndex, pair.caseId, pair.title, pair.input, pair.repeat,
      baseOnLeft ? 'base' : 'candidate', JSON.stringify(left), JSON.stringify(right),
    );
  });
  return readBlindReview(db, reviewId, namespace);
}

export function decideBlindReview(
  db: DatabaseSync,
  reviewId: string,
  itemIndex: number,
  expectedRevision: number,
  decision: ReviewDecision,
  namespace = LAB_OWNER,
): BlindReview {
  if (!isReviewDecision(decision)) {
    throw new OperationError(400, 'lab_review_decision_invalid', '请选择左、右、相当或都不合格。');
  }
  const session = db.prepare('SELECT review_id FROM lab_reviews WHERE review_id = ? AND namespace = ?')
    .get(reviewId, namespace);
  if (!session) throw new OperationError(404, 'lab_review_not_found', '未找到这次盲评记录。');
  const item = db.prepare('SELECT decision, revision FROM lab_review_items WHERE review_id = ? AND item_index = ?')
    .get(reviewId, itemIndex);
  if (!item) throw new OperationError(404, 'lab_review_item_not_found', '未找到这条盲评结果。');
  if (item.decision !== null) {
    throw new OperationError(409, 'lab_review_already_decided', '这条结果已经揭晓，不能再次改判。');
  }
  if (Number(item.revision) !== expectedRevision) {
    throw new OperationError(409, 'lab_revision_conflict', '盲评已在别处更新，请重新读取后再判断。');
  }
  const changed = db.prepare(`UPDATE lab_review_items SET decision = ?, revision = revision + 1, decided_at = ?
    WHERE review_id = ? AND item_index = ? AND revision = ? AND decision IS NULL`)
    .run(decision, labNow(), reviewId, itemIndex, expectedRevision);
  if (Number(changed.changes) !== 1) {
    throw new OperationError(409, 'lab_revision_conflict', '盲评已在别处更新，请重新读取后再判断。');
  }
  return readBlindReview(db, reviewId, namespace);
}

export function readBootstrap(db: DatabaseSync): LabBootstrap {
  return {
    prompts: listPrompts(db),
    skills: listSkills(db),
    cases: listCases(db),
    jobs: listJobs(db),
    models: listModels(db),
  };
}

export interface ClaimedJob {
  jobId: string;
  kind: JobKind;
  targetKind: JobSummary['targetKind'];
  targetId: string | null;
  spec: unknown;
  leaseToken: string;
  budgetRounds: number;
  budgetCalls: number;
}

export function claimJob(db: DatabaseSync, leaseMs: number): ClaimedJob | null {
  const now = Date.now();
  const token = randomUUID();
  const row = db.prepare(`UPDATE lab_jobs SET status = 'running', lease_token = ?, lease_until = ?,
    started_at = COALESCE(started_at, ?), error = NULL
    WHERE job_id = (
      SELECT job_id FROM lab_jobs
      WHERE cancel_requested = 0 AND (status = 'queued' OR (status = 'running' AND lease_until <= ?))
      ORDER BY created_at, rowid LIMIT 1
    )
    RETURNING job_id, kind, target_kind, target_id, spec_json, lease_token, budget_rounds, budget_calls`)
    .get(token, now + leaseMs, labNow(), now);
  if (!row) return null;
  return {
    jobId: String(row.job_id),
    kind: row.kind as JobKind,
    targetKind: row.target_kind === null ? null : row.target_kind as JobSummary['targetKind'],
    targetId: row.target_id === null ? null : String(row.target_id),
    spec: parseJson<unknown>(row.spec_json, {}),
    leaseToken: String(row.lease_token),
    budgetRounds: Number(row.budget_rounds),
    budgetCalls: Number(row.budget_calls),
  };
}

export function consumeCall(db: DatabaseSync, jobId: string, token: string): boolean {
  const row = db.prepare(`UPDATE lab_jobs SET calls_used = calls_used + 1
    WHERE job_id = ? AND lease_token = ? AND cancel_requested = 0 AND calls_used < budget_calls
    RETURNING calls_used`).get(jobId, token);
  return Boolean(row);
}

export function consumeRound(db: DatabaseSync, jobId: string, token: string): boolean {
  const row = db.prepare(`UPDATE lab_jobs SET rounds_used = rounds_used + 1
    WHERE job_id = ? AND lease_token = ? AND cancel_requested = 0 AND rounds_used < budget_rounds
    RETURNING rounds_used`).get(jobId, token);
  return Boolean(row);
}

export function updateJobProgress(db: DatabaseSync, jobId: string, token: string, progress: number) {
  db.prepare('UPDATE lab_jobs SET progress = ? WHERE job_id = ? AND lease_token = ?')
    .run(Math.max(0, Math.min(100, Math.round(progress))), jobId, token);
}

export function finishJob(
  db: DatabaseSync,
  jobId: string,
  token: string,
  status: Exclude<JobStatus, 'queued' | 'running'>,
  result: unknown,
  error: string | null = null,
) {
  db.prepare(`UPDATE lab_jobs SET status = ?, progress = ?, result_json = ?, error = ?,
    finished_at = ?, lease_token = NULL, lease_until = NULL
    WHERE job_id = ? AND lease_token = ?`)
    .run(status, status === 'succeeded' ? 100 : Number(db.prepare('SELECT progress FROM lab_jobs WHERE job_id = ?')
      .get(jobId)?.progress ?? 0), JSON.stringify(result), error, labNow(), jobId, token);
}

export function requeueJob(db: DatabaseSync, jobId: string, token: string, result: unknown) {
  db.prepare(`UPDATE lab_jobs SET status = 'queued', result_json = ?, lease_token = NULL,
    lease_until = NULL WHERE job_id = ? AND lease_token = ?`)
    .run(result === null ? null : JSON.stringify(result), jobId, token);
}
