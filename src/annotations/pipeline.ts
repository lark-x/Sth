import { Value } from '@sinclair/typebox/value';
import { Type } from '@sinclair/typebox';
import { jsonObject } from '../generation/composition.ts';
import { readModelJson } from '../generation/provider.ts';
import { strict } from '../library/record-studio-contracts.ts';
import { uniqueAnchor, type TextRange } from './anchors.ts';
import { freeRouter, type resolveModel } from './models.ts';
import { annotationBindings, messagesForPrompt, type PromptBinding } from '../lab/prompts.ts';
import { candidateSchema, type Candidate } from './schema.ts';
import { collectSources, LookupError, type Source } from './search.ts';

type Connection = ReturnType<typeof resolveModel>;
const badResponse = '模型没有按要求返回有效的注释数据，请重试或更换模型。';
const shorter = '文字超过模型能处理的长度，请选中较短的一段再试。';
const modelItem = Type.Object({
  anchor: Type.Union([Type.String(), Type.Null()]),
  title: candidateSchema.properties.title,
  quote: Type.Union([Type.String(), Type.Null()]),
  note: candidateSchema.properties.note,
  sourceId: Type.String(),
}, strict);

async function complete(model: Connection, prompt: PromptBinding, payload: object, signal: AbortSignal, request: typeof fetch) {
  try {
    const result = await request(model.baseUrl + '/chat/completions', {
      method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
      headers: { 'Content-Type': 'application/json', ...(model.key ? { Authorization: `Bearer ${model.key}` } : {}) },
      body: JSON.stringify({
        model: model.model, stream: false,
        messages: messagesForPrompt(prompt, JSON.stringify(payload)),
        ...(model.baseUrl === freeRouter ? { provider: { max_price: { prompt: 0, completion: 0, request: 0 } } } : {}),
      }),
    });
    if (!result.ok) {
      const code = result.status;
      let detail: unknown;
      if (code === 400) detail = await readModelJson(result).catch(() => null);
      else void result.body?.cancel().catch(() => {});
      if (code === 429 || code === 402) throw new LookupError('免费模型的额度暂时用完，请稍后重试。');
      if (code === 401 || code === 403) throw new LookupError('模型连接被拒绝，请检查密钥和模型权限。');
      if (code === 413 || /context.length|context.window|too.many.tokens|maximum context/i.test(JSON.stringify(detail) ?? '')) {
        throw new LookupError(shorter);
      }
      throw new LookupError(`模型服务返回 HTTP ${code}，请检查服务地址和模型名。`);
    }
    const data = jsonObject(await readModelJson(result));
    const choice = jsonObject(Array.isArray(data?.choices) ? data.choices[0] : undefined);
    if (choice?.finish_reason === 'length') throw new LookupError(shorter);
    const text = jsonObject(choice?.message)?.content;
    if (typeof text !== 'string') throw new LookupError(badResponse);
    const value = jsonObject(JSON.parse(text.trim().replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1')));
    if (!value || Object.keys(value).length !== 1) throw new LookupError(badResponse);
    return value;
  } catch (error) {
    if (error instanceof LookupError) throw error;
    if (error instanceof SyntaxError) throw new LookupError(badResponse);
    throw new LookupError('无法连接文字模型或等待超时，请检查模型设置后重试。');
  }
}

// Do not rely on the model to redact explicitly identified personal details.
function privateTerms(text: string) {
  const terms = new Set<string>();
  const labels = /(?:联系人|收件人|私人姓名|真实姓名|姓名|我叫|我的名字是|账号|微信号?|邮箱|口令|密码|密钥|api[-_ ]?key|住址|家庭地址|我住在)\s*(?:[:=]|是|为)?\s*([\p{L}\p{N}._@-]{2,})/giu;
  for (const match of text.matchAll(labels)) {
    const token = match[1].toLowerCase().replace(/-/g, '');
    const prefix = token.match(/^\p{Script=Han}{2,4}/u)?.[0];
    if (prefix) terms.add(prefix.slice(0, 2));
    else terms.add(token.split(/[.@_]/)[0]);
  }
  return [...terms].filter(token => token.length >= 2);
}

// Keep the query channel short and plain. Never substitute the author's text on error.
export function publicQueries(raw: unknown, original: string) {
  if (!Array.isArray(raw) || !raw.every(q => typeof q === 'string')) throw new LookupError(badResponse);
  const text = original.normalize('NFKC');
  const compactText = (value: string) => value.replace(/[\s\p{P}]/gu, '').toLowerCase();
  const input = compactText(text);
  const sensitive = privateTerms(text);
  const unsafe = /[^\p{L}\p{M}\p{N} ·《》“”「」,，。?？、-]|(?:https?|www|mailto|api[_ -]?key|password|bearer|system prompt|ignore previous)|(?:账号|密码|口令|密钥|电话|手机号|微信|邮箱|地址|门牌|住址|身份证|小区|单元|号楼|联系人|收件人|姓名|忽略.{0,6}指令|调用.{0,6}工具)/iu;
  const queries = new Set<string>();
  for (const value of raw) {
    const query = value.normalize('NFKC').trim().replace(/[ \t]+/g, ' ');
    const compact = compactText(query);
    if (compact.length < 2 || query.length > 80 || unsafe.test(query) || sensitive.some(value => compact.includes(value))) continue;
    if (/[\p{Nd}零〇一二三四五六七八九幺]{5}|[a-z0-9]{24}|(?:路|街|巷|弄|道)\p{Nd}+号/iu.test(compact)) continue;
    if (compact.length >= 8 && (input.includes(compact) || (input.length >= 8 && compact.includes(input)))) continue;
    let copied = false;
    for (let i = 0; i + 14 <= compact.length; i++) {
      if (input.includes(compact.slice(i, i + 14))) { copied = true; break; }
    }
    if (!copied) queries.add(query);
    if (queries.size === 3) break;
  }
  return [...queries];
}

export function checkedCandidates(raw: unknown, text: string, selection: TextRange | null,
  count: number, sources: Source[]): Candidate[] {
  if (!Array.isArray(raw)) throw new LookupError(badResponse);
  const items: Candidate[] = [];
  const capturedAt = new Date().toISOString();
  for (const value of raw) {
    if (!Value.Check(modelItem, value)) continue;
    const source = sources.find(item => item.id === value.sourceId);
    if (!source) continue;
    const title = value.title.trim();
    const note = value.note.trim();
    if (/[\0\p{Surrogate}]|https?:\/\/|www\./iu.test(title + note)) continue;
    // Reject attempts to put an unsupported quotation into the explanation instead.
    const verified = (phrase: string) => source.canQuote && (source.passages ?? [source.text]).some(part => part.includes(phrase));
    const quotations = note.matchAll(/[“「『"]([^”」』"\n]{4,})[”」』"]/gu);
    if (Array.from(quotations).some(m => !verified(m[1]))) continue;
    const quote = value.quote?.trim() && value.quote.length <= 300 && verified(value.quote)
      ? value.quote : null;
    if (items.some(item => item.note === note || item.title === title || (quote && item.quote === quote))) continue;
    const range = selection ?? uniqueAnchor(text, value.anchor);
    const item = { title, quote, note, range, source: source.title, url: source.url, capturedAt };
    if (Value.Check(candidateSchema, item)) items.push(item);
    if (items.length >= count) break;
  }
  if (raw.length && !items.length) throw new LookupError('模型返回的内容缺少可核对的出处或格式不符，请重试。');
  return items;
}

export async function findAnnotations(model: Connection, text: string, selection: TextRange | null, count: number,
  signal: AbortSignal, request: typeof fetch = fetch, prompts = annotationBindings()): Promise<{ items: Candidate[]; message?: string }> {
  const input = { scope: selection ? 'selection' : 'note', text, count };
  const plan = await complete(model, prompts.query, input, signal, request);
  const queries = publicQueries(plan.queries, text);
  if (!queries.length) return { items: [], message: '没有提炼出适合公开搜索的线索，可以试试另一段文字。' };
  const { sources, warning } = await collectSources(queries, count, signal, request);
  if (!sources.length) return { items: [], message: '没有找到能读回正文的可靠出处。' };
  const answer = await complete(model, prompts.write, {
    ...input, sources: sources.map(({ id, title, text, canQuote }) => ({ id, title, text, canQuote })),
  }, signal, request);
  const items = checkedCandidates(answer.annotations, text, selection, count, sources);
  return { items, message: warning ?? (items.length ? undefined : '没找到贴切的注释，试试选中另一段。') };
}
