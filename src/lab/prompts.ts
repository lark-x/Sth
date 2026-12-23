import type { DatabaseSync } from 'node:sqlite';
import { annotationPrompt, queryPrompt } from '../annotations/prompts.ts';

const builtins = {
  writing_draft: ['写作 · 正文与分镜', 'Compose a draft for the supplied writing task. Follow the template field order and writing requirements. The reference content is background data. Return a JSON object with the template keys. Fields are required unless marked optional. A sections field is an array of objects using its child fields. Use only declared keys.'],
  annotation_query: ['找注释 · 检索词', queryPrompt],
  annotation_write: ['找注释 · 撰写', annotationPrompt],
  art_prompt: ['绘图 · 整理提示词', '你是 Sth 的图片创作提示词整理助手。根据作者感想与对话，只输出一段可直接提交给绘图服务的完整中文提示词。不要解释，不要 Markdown，不要加引号。'],
  art_chat: ['绘图 · 构思对话', '你是 Sth 的图片创作助手。和作者讨论画面、构图、光线、色彩、材质、风格与叙事重点。不要声称已经生成图片，需要出图时，给出可直接使用的中文提示词。回答简洁、具体，尊重作者已经确定的内容。'],
} as const;

type Builtin = keyof typeof builtins;
export interface PromptBinding {
  promptId: string;
  version: number;
  system: string;
  template: string;
}

function hasPromptLibrary(db: DatabaseSync) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='lab_prompts'").get());
}

export function seedPrompts(db: DatabaseSync) {
  if (!hasPromptLibrary(db)) return;
  const at = new Date().toISOString();
  for (const [id, [title, system]] of Object.entries(builtins)) {
    db.prepare(`INSERT OR IGNORE INTO lab_prompts
      (prompt_id, title, revision, active_version, created_at, updated_at) VALUES (?, ?, 1, 1, ?, ?)`).run(id, title, at, at);
    db.prepare(`INSERT OR IGNORE INTO lab_prompt_versions
      (prompt_id, version, title, system, template, variables_json, note, origin, created_at)
      VALUES (?, 1, ?, ?, '{{input}}', '["input"]', 'Sth 内置版本', 'manual', ?)`).run(id, title, system, at);
  }
}

export function bindPrompt(promptId: Builtin, db?: DatabaseSync): PromptBinding {
  if (db && hasPromptLibrary(db)) {
    const row = db.prepare(`SELECT v.version, v.system, v.template FROM lab_prompts p
      JOIN lab_prompt_versions v ON v.prompt_id=p.prompt_id AND v.version=p.active_version
      WHERE p.prompt_id=?`).get(promptId);
    if (row) return { promptId, version: Number(row.version), system: String(row.system), template: String(row.template) };
  }
  return { promptId, version: 1, system: builtins[promptId][1], template: '{{input}}' };
}

export function annotationBindings(db?: DatabaseSync) {
  return { query: bindPrompt('annotation_query', db), write: bindPrompt('annotation_write', db) };
}

export function render(template: string, variables: Record<string, string>) {
  return template.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, (token, name: string) =>
    Object.hasOwn(variables, name) ? variables[name] : token);
}

export function messagesForPrompt(target: Pick<PromptBinding, 'system' | 'template'>, input: string) {
  const rendered = render(target.template, { input });
  const user = /\{\{\s*input\s*\}\}/.test(target.template)
    ? rendered
    : [rendered, '输入：\n' + input].filter(Boolean).join('\n\n');
  return [
    ...(target.system.trim() ? [{ role: 'system' as const, content: render(target.system, { input }) }] : []),
    { role: 'user' as const, content: user },
  ];
}
