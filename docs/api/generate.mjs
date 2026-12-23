import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Render the registered contracts; never open an author's workspace database.
const root = fileURLToPath(new URL('../../', import.meta.url));
const check = process.argv.includes('--check');
if (process.argv.slice(2).some(arg => arg !== '--check')) throw new Error('Usage: node docs/api/generate.mjs [--check]');
const catalog = JSON.parse(execFileSync(process.execPath, ['scripts/contract.ts', '--full'], {
  cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
}));
const groups = [
  ['资产文件', ['asset']], ['作品与世界设定', ['project']], ['角色与日记', ['character', 'diary']],
  ['资料与研究', ['source', 'judgment', 'external', 'research']], ['实体与关系', ['entity']],
  ['章节场景与稿件', ['chapter', 'scene', 'draft']], ['事件叙事与分支', ['event', 'narrative', 'branch']],
  ['拍板决定与待决问题', ['decision', 'question', 'story']], ['故事包导出', ['export']],
  ['模板与文字生成', ['templates', 'writing', 'generation', 'generations']],
  ['构图出图与任务', ['composition', 'jobs', 'media', 'tasks']],
  ['图库与场景构思', ['gallery', 'art']], ['AI 实验室', ['lab']],
  ['最近写作与资产审阅', ['manuscript', 'provenance', 'workspace', 'navigation']],
];
const groupFor = id => groups.find(([, prefixes]) => prefixes.includes(id.split('.')[0]));
for (const operation of catalog.operations) if (!groupFor(operation.id)) throw new Error(`Ungrouped operation: ${operation.id}`);
const cell = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/\|/g, '&#124;').replace(/\r?\n/g, '<br>');
function typeOf(schema) {
  if ('const' in schema) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map(value => JSON.stringify(value)).join(' / ');
  if (schema.anyOf || schema.oneOf) return (schema.anyOf ?? schema.oneOf).map(typeOf).join(' / ');
  if (schema.allOf) return schema.allOf.map(typeOf).join(' & ');
  if (schema.type === 'array') return `array<${typeOf(schema.items ?? {})}>`;
  if (schema.type === 'object') return schema.properties
    ? `object { ${Object.keys(schema.properties).join(', ')} }` : 'object（键值映射）';
  return schema.type ?? (schema.$ref ? `ref ${schema.$ref}` : '任意 JSON');
}
function constraints(schema) {
  const labels = { minLength: '最短长度', maxLength: '最长长度', minimum: '最小值', maximum: '最大值',
    exclusiveMinimum: '大于', exclusiveMaximum: '小于', minItems: '最少项', maxItems: '最多项',
    maxProperties: '最多属性', pattern: '正则', format: '格式', default: '声明默认值', multipleOf: '倍数' };
  const notes = Object.entries(labels).filter(([key]) => Object.hasOwn(schema, key))
    .map(([key, label]) => `${label} ${JSON.stringify(schema[key])}`);
  if (schema.uniqueItems) notes.push('数组元素唯一');
  if (schema.additionalProperties === false) notes.push('不接受额外属性');
  if (schema.description) notes.push(schema.description);
  if (schema.items) {
    const item = constraints(schema.items);
    if (item) notes.push(`元素约束：${item}`);
  }
  return notes.join('；');
}
function fieldTable(schema) {
  if (!schema.properties) return [`结果根类型：\`${typeOf(schema)}\`。条件字段见完整 JSON Schema。`, ''];
  if (!Object.keys(schema.properties).length) return ['空对象 `{}`，没有业务字段。', ''];
  return ['| 字段 | 必填 | 类型或枚举 | 约束 |', '| --- | --- | --- | --- |',
    ...Object.entries(schema.properties).map(([name, value]) => `| \`${name}\` | ${schema.required?.includes(name) ? '是' : '否'} | ${cell(typeOf(value))} | ${cell(constraints(value)) || '—'} |`), ''];
}
const reads = catalog.operations.filter(operation => operation.effect === 'read').length;
const lines = ['# Sth 业务操作字段参考', '',
  '由 `node docs/api/generate.mjs` 根据当前工作目录的操作注册表生成。更新业务契约后重新生成；用 `--check` 检查是否过期。', '',
  `共 ${catalog.operations.length} 个操作：${reads} 个读取、${catalog.operations.length - reads} 个写入。数据库格式标识为 ${catalog.schemaVersion}，不是 HTTP API 版本。`, '',
  '第一次调用从 [接口文档](../API.md) 的资料例子开始；认证、完整路由和复杂示例见 [接口详细参考](../API_REFERENCE.md)。业务含义与验收标准见 [需求文档](../REQUIREMENTS.md)。', '',
  '每个操作的表格列出输入和 result 的顶层字段。嵌套对象、联合类型的条件必填和数组成员约束，以 [完整契约 JSON](operations.json) 中对应操作的 inputSchema/outputSchema 为准。原始英文说明来自服务注册表，保留其业务语义。JSON Schema 的 default 是声明信息，不能代替实现中的默认处理。', '',
  '“必填”只说明该字段是否必须出现；可选字段省略、传 null、传空数组可能具有不同语义。条件成对字段还受运行时业务校验。完整 JSON 可以用于程序校验，不能仅凭顶层表格构造复杂请求。', '',
  '## 操作目录', '', '| 领域 | 数量 | 操作 |', '| --- | --- | --- |'];
for (const [label, prefixes] of groups) {
  const operations = catalog.operations.filter(operation => prefixes.includes(operation.id.split('.')[0]));
  lines.push(`| ${label} | ${operations.length} | ${operations.map(operation => `[${operation.id}](#${operation.id.replaceAll('.', '-')})`).join('、')} |`);
}
lines.push('');
for (const [label, prefixes] of groups) {
  lines.push(`## ${label}`, '');
  for (const operation of catalog.operations.filter(operation => prefixes.includes(operation.id.split('.')[0]))) {
    const index = catalog.operations.indexOf(operation);
    lines.push(`<a id="${operation.id.replaceAll('.', '-')}"></a>`, '', `### ${operation.id}`, '',
      `类型：**${operation.effect === 'read' ? '读取' : '写入'}**。契约位置：\`operations[${index}]\`。`, '', operation.description, '',
      '**输入 input**', '', ...fieldTable(operation.inputSchema), '**输出 result**', '', ...fieldTable(operation.outputSchema));
    if (operation.interaction) lines.push('客户端提示：', '', '```json', JSON.stringify(operation.interaction, null, 2), '```', '');
  }
}
const outputs = new Map([
  ['docs/api/operations.json', JSON.stringify(catalog, null, 2) + '\n'],
  ['docs/api/OPERATIONS.md', lines.join('\n').trimEnd() + '\n'],
]);
for (const [relative, content] of outputs) {
  const path = resolve(root, relative);
  if (check) {
    if (readFileSync(path, 'utf8') !== content) throw new Error(`Outdated API reference: ${relative}`);
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, 'utf8');
  }
}
console.log(`${check ? 'Verified' : 'Generated'} ${catalog.operations.length} operation contracts (${reads} read, ${catalog.operations.length - reads} write).`);
