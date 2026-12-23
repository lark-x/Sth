import { jsonObject } from '../generation/composition.ts';
import { responseJson, sseReply } from '../sources/external-providers.ts';

export interface Source {
  id: string; title: string; url: string; text: string; canQuote: boolean;
  passages?: string[];
}

export class LookupError extends Error {}

const defaultEndpoint = 'https://mcp.exa.ai/mcp';
const objective = '优先中文古籍原典、诗文正文、权威辞书、图书馆、博物馆与学术机构的资料。避免广告、自媒体及重复转载。';
const rateLimit = '免费搜索额度暂时用完，请稍后重试。';
const unreadable = '未能读取资料正文，请稍后重试。';
const passageGap = '\n\n[…]\n\n';
const clip = (text: string, limit: number) => text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '');

function endpoint() {
  const value = process.env.STH_ANNOTATION_SEARCH_URL;
  if (!value) return defaultEndpoint;
  // A local MCP mock or self-hosted bridge is useful in isolated installations and tests.
  const url = URL.parse(value);
  if (!url || !['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.search || url.hash || url.username || url.password) throw new LookupError('本机搜索服务地址无效。');
  return url.href;
}

// The hosted stateless endpoint accepts both SSE and plain JSON. No user tokens or model headers.
async function tool(name: 'web_search_exa' | 'web_fetch_exa', args: object, signal: AbortSignal, request: typeof fetch) {
  try {
    const response = await request(endpoint(), {
      method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      if (response.status === 429) throw new LookupError(rateLimit);
      throw new LookupError(response.status === 403 ? '当前网络无法使用免密钥搜索，请检查网络。' : '免费搜索服务暂不可用。');
    }
    const message = response.headers.get('content-type')?.includes('text/event-stream')
      ? await sseReply(response, 1) : await responseJson(response);
    const result = jsonObject(message.result);
    if (message.id !== 1 || message.jsonrpc !== '2.0' || !result || result.isError || !Array.isArray(result.content)) {
      if (/rate.?limit|too many requests|429/i.test(JSON.stringify(message))) throw new LookupError(rateLimit);
      throw new LookupError('免费搜索服务返回异常，请稍后重试。');
    }
    const text = result.content.map(jsonObject).filter(part => part?.type === 'text' && typeof part.text === 'string')
      .map(part => String(part!.text)).join('\n\n---\n\n').replace(/\r\n/g, '\n');
    if (!text.trim() || /[\0\p{Surrogate}]/u.test(text)) throw new LookupError('搜索服务未返回有效内容。');
    return text;
  } catch (error) {
    if (error instanceof LookupError) throw error;
    throw new LookupError(name === 'web_fetch_exa' ? unreadable : '无法连接免费搜索服务，请检查网络后重试。');
  }
}

type Hit = { title: string; url: string; priority: number; primary: boolean; query: string; highlights: string };

function rank(url: URL) {
  const host = url.hostname.toLowerCase();
  const has = (...suffixes: string[]) => suffixes.some(s => host === s || host.endsWith('.' + s));
  if (has('ctext.org', 'wikisource.org', 'kanripo.org') ||
      (has('gushiwen.cn', 'guwendao.net', 'gushiwen.org') && /^\/shiwenv_/.test(url.pathname))) {
    return { priority: 0, primary: true };
  }
  if (has('gov.cn', 'edu.cn', 'ac.cn', 'edu.tw', 'gov.tw', 'gov.hk', 'edu.hk', 'edu', 'ac.jp', 'ac.uk',
    'dpm.org.cn', 'chnmuseum.cn', 'nlc.cn', 'nmh.gov.tw', 'academia.edu.tw', 'cass.cn', 'cssn.cn',
    'shanghaimuseum.net', 'nbmuseum.cn', 'historymuseum.com.cn', 'zhonghuashuju.com.cn')) return { priority: 1, primary: false };
  if (has('gushiwen.cn', 'guwendao.net', 'gushiwen.org', 'zdic.net', 'cihai.com.cn', 'zgbk.com', 'chinaknowledge.de',
    'chinese.cn', 'people.com.cn', 'xinhuanet.com', 'news.cn', 'guoxuedashi.com', 'britannica.com')) return { priority: 2, primary: false };
  if (has('wikipedia.org', 'baike.baidu.com')) return { priority: 3, primary: false };
  return null;
}

function parseHits(text: string, query: string): Hit[] {
  const hits: Hit[] = [];
  let parsed = 0;
  for (const part of text.split(/\n---\n/)) {
    const match = /^Title:\s*([^\n]+)\nURL:\s*(\S+)/m.exec(part);
    if (!match) continue;
    parsed++;
    const url = URL.parse(match[2]);
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port || url.href.length > 2048) continue;
    const priority = rank(url);
    if (!priority) continue;
    url.hash = '';
    const title = clip(match[1].trim(), 500);
    const highlights = part.split(/\nHighlights:\s*/i, 2)[1]?.slice(0, 8000) ?? '';
    if (title) hits.push({ title, url: url.href, query, highlights, ...priority });
  }
  if (!parsed && !/no (?:search )?results|nothing found|未找到/i.test(text)) {
    throw new LookupError('搜索结果格式发生变化，无法识别来源。');
  }
  return hits.sort((a, b) => a.priority - b.priority);
}

// On long pages the relevant paragraph can be far below the first screen. Use
// search snippets only as locators. Every returned character comes from the fetched page.
function readPassages(text: string, hit: Hit) {
  const budget = 3000;
  if (text.length <= budget) return [text];
  const centers: number[] = [];
  function around(center: number, length: number) {
    const from = Math.max(0, Math.min(center - Math.floor(length / 2), text.length - length));
    return clip(text.slice(from, from + length + 1).replace(/^[\uDC00-\uDFFF]/, ''), length);
  }
  function locate(sample: string) {
    const start = text.indexOf(sample);
    if (start < 0) return false;
    const at = start + Math.floor(sample.length / 2);
    if (centers.every(point => Math.abs(point - at) >= 1000)) centers.push(at);
    return true;
  }
  const terms = hit.query.match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  for (const term of terms) {
    if (!/^(?:原文|译文|翻译|全文|典故|出处|史料|历史|故事)$/.test(term) && locate(term)) break;
  }
  for (const fragment of hit.highlights.split(/\n\s*\.{3,}\s*\n|…{2,}/u).slice(0, 10)) {
    if (centers.length >= 3) break;
    const chunk = fragment.trim();
    if (chunk.length < 20) continue;
    if (chunk.length >= 1500 && chunk.length <= budget) {
      const start = text.indexOf(chunk);
      if (start >= 0) return [around(start + Math.floor(chunk.length / 2), budget)];
    }
    // Ignore shortened, paraphrased or otherwise nonmatching snippets.
    for (const ratio of [0.5, 0.25, 0.75]) {
      const at = Math.floor((chunk.length - 20) * ratio);
      if (locate(chunk.slice(at, at + 20))) break;
    }
  }
  if (!centers.length) return [clip(text, budget)];
  centers.sort((a, b) => a - b);
  if (centers.at(-1)! - centers[0] < 2500) return [around(Math.floor((centers[0] + centers.at(-1)!) / 2), budget)];
  const length = Math.floor((budget - (centers.length - 1) * passageGap.length) / centers.length);
  return centers.map(center => around(center, length));
}

function passage(hit: Hit, raw: string) {
  const match = /^URL:\s*(\S+)[^\n]*\n/m.exec(raw);
  if (!match || URL.parse(match[1])?.href !== hit.url) return;
  let text = raw.slice(match.index + match[0].length).trim();
  if (!text || /^(?:error|failed to|crawl_http_|access denied|网页访问受限|请求失败)/i.test(text)) return;
  if (hit.primary) {
    // A translation or an explanatory paragraph on a primary text page is not an original quotation.
    text = text.split(/\n\s*(?:#{1,6}\s*)?(?:译文|譯文|翻译|赏析|賞析|注释|註釋|鉴赏|创作背景|参考资料)/u)[0];
  }
  text = text.replace(/^Author:[^\n]*\n/i, '').trim();
  const readable = text.replace(/^[ \t]*#{1,6}[ \t]+.*$/gm, '').trim();
  if (readable.length < 8 || readable === hit.title) return;
  const passages = readPassages(text, hit);
  return { title: hit.title, url: hit.url, text: passages.join(passageGap), passages, canQuote: hit.primary };
}

// Use at least one top result per distinct query before filling spare slots. Never cite highlights.
export async function collectSources(queries: string[], count: number, signal: AbortSignal, request: typeof fetch = fetch) {
  const errors: string[] = [];
  const groups: Hit[][] = [];
  for (const query of queries) {
    signal.throwIfAborted();
    try {
      groups.push(parseHits(await tool('web_search_exa', { query, numResults: 6, objective }, signal, request), query));
    } catch (error) {
      errors.push(error instanceof LookupError ? error.message : '部分检索未完成。');
      if (errors.includes(rateLimit)) break;
    }
  }
  const ranked = new Map<string, Hit>();
  for (let i = 0; i < 6; i++) {
    for (const group of groups) if (group[i]) ranked.set(group[i].url, group[i]);
  }
  const sources: Source[] = [];
  const budget = Math.min(6, Math.max(queries.length, count, 2));
  const hits = [...ranked.values()].slice(0, budget + 2);
  for (const hit of hits) {
    if (sources.length >= budget || errors.includes(rateLimit)) break;
    signal.throwIfAborted();
    try {
      const source = passage(hit, await tool('web_fetch_exa', { urls: [hit.url] }, signal, request));
      if (!source) { errors.push(unreadable); continue; }
      if (!sources.some(item => item.text === source.text)) sources.push({ id: 's' + (sources.length + 1), ...source });
    } catch (error) {
      errors.push(error instanceof LookupError ? error.message : unreadable);
    }
  }
  if (!sources.length && errors.length) throw new LookupError(errors.includes(rateLimit) ? rateLimit : errors[0]);
  return { sources, warning: errors.includes(rateLimit) ? rateLimit : errors.length ? '部分资料未能读回，已使用可用来源。' : undefined };
}
