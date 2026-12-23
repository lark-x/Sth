import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { annotationNumber, relocateAnchor, uniqueAnchor, validRange } from '../src/annotations/anchors.ts';
import { discoverRouterModels, resolveModel } from '../src/annotations/models.ts';
import { checkedCandidates, publicQueries } from '../src/annotations/pipeline.ts';
import { collectSources } from '../src/annotations/search.ts';
import { queryPrompt, annotationPrompt } from '../src/annotations/prompts.ts';
import { annotationDDL, type Annotation, type QueryJob } from '../src/annotations/schema.ts';
import { runAnnotationJob } from '../src/annotations/worker.ts';
import { Operations, operationsDDL } from '../src/core/index.ts';
import { recordProvenanceWrite } from '../src/provenance/index.ts';
import { workspaceDDL, workspaceOperations } from '../src/workspace.ts';

const owner = 'web:owner';
const secret = 'test-only-annotation-key';
const selfHosted = { action: 'save', baseUrl: 'http://127.0.0.1:11434/v1', model: 'local-writer', selfHosted: true, apiKey: secret };
const quote = '吾本乘兴而行，兴尽而返，何必见戴？';
const url = 'https://www.gushiwen.cn/shiwenv_2854961f82f5.aspx';
const title = '雪夜访戴';
const body = '昨夜下了雪，没敲门就折返了。这一趟没白走。';
const suggestions = [
  { title, anchor: '没敲门就折返了', note: '王子猷到了门口就回来。', quote, sourceId: 's1' },
  { title: '山中不遇', anchor: '这一趟没白走', note: '让人想到雨后草色。', quote: null, sourceId: 's2' },
];
type Settings = { revision: number; items: { modelId: string; model: string; hasKey: boolean }[]; defaultId: string };
type Note = { revision: number; noteId: string; body: string };
type Change = { revision: number; annotationIds: string[] };

function setup(t: TestContext) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(operationsDDL + workspaceDDL);
  const core = new Operations(db, workspaceOperations, { onWrite: recordProvenanceWrite });
  function call<T>(operationId: string, input: object, namespace = owner, stepId: string = randomUUID()) {
    return core.invoke(namespace, { operationId, input, stepId }).result as T;
  }
  const configure = (change: object = selfHosted, expectedRevision = 0) =>
    call<Settings>('generation.models.change', { expectedRevision, change });
  const create = (text = body) => call<Note>('diary.create', { body: text });
  const items = (noteId: string, revision?: number) =>
    call<{ items: Annotation[] }>('diary.annotations.read', { noteId, ...(revision ? { revision } : {}) }).items;
  const find = (noteId: string, extra: object = {}) => call<QueryJob>('diary.annotations.find', { noteId, expectedRevision: 1, ...extra });
  const change = (noteId: string, expectedRevision: number, change: object, stepId?: string) =>
    call<Change>('diary.annotations.change', { noteId, expectedRevision, change }, owner, stepId);
  return { db, call, configure, create, items, find, change };
}

function fakeProviders(options: { searchStatus?: number; queries?: readonly string[]; invalid?: boolean; readError?: boolean } = {}) {
  const calls: { url: string; body: string; authorization: string | null }[] = [];
  const request: typeof fetch = async (input, init) => {
    const address = String(input);
    const body = String(init?.body);
    calls.push({ url: address, body, authorization: new Headers(init?.headers).get('Authorization') });
    assert.equal(init?.redirect, 'error');
    const message = JSON.parse(body);
    if (message.messages) {
      const data = message.messages[0].content === queryPrompt
        ? { queries: options.queries ?? ['到门而返 世说新语'] } : { annotations: suggestions };
      return Response.json({ choices: [{ message: { content: options.invalid ? 'invalid JSON' : JSON.stringify(data) } }] });
    }
    assert.equal(address, 'https://mcp.exa.ai/mcp');
    if (options.searchStatus) return new Response('upstream private data', { status: options.searchStatus });
    const poem = 'https://www.edu.cn/example';
    const isSearch = message.params.name === 'web_search_exa';
    const target = message.params.arguments.urls?.[0];
    const text = isSearch ? `Title: 无关网页\nURL: https://example.org\n\n---\n\nTitle: ${title}\nURL: ${url}\nHighlights:\n此处不可直接引用\n\n---\n\nTitle: 丘为的诗\nURL: ${poem}`
      : options.readError ? 'CRAWL_HTTP_404' : `# 文献\nURL: ${target}\n\n${target === poem ? '作者上山寻人，看到雨后草色。' : '王子猷曰：“' + quote + '”\n## 译文\n这段译文不能作为原文。'}`;
    const reply = { id: 1, jsonrpc: '2.0', result: { content: [{ type: 'text', text }] } };
    return isSearch ? new Response('event: message\ndata: ' + JSON.stringify(reply) + '\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } }) : Response.json(reply);
  };
  return { request, calls };
}

test('prompts match the plan, full text → anonymous queries → exact citations, only selection is saved', async t => {
  const guide = readFileSync(new URL('../docs/RESEARCH_ANNOTATION_PROMPTS.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.deepEqual([...guide.matchAll(/\x60{3}text\n([\s\S]*?)\n\x60{3}/g)].map(match => match[1]), [queryPrompt, annotationPrompt]);
  const { db, call, configure, create, items, find, change } = setup(t);
  const { noteId } = create();
  assert.throws(() => find(noteId), { code: 'model_not_configured' });
  configure();
  const { jobId, count } = find(noteId);
  assert.equal(count, 2);
  const { request, calls } = fakeProviders();
  assert.equal(await runAnnotationJob(db, new AbortController().signal, request), true);
  assert.equal(await runAnnotationJob(db, new AbortController().signal, request), false);
  const job = call<QueryJob>('diary.annotations.get', { jobId });
  assert.equal(job.status, 'succeeded', job.message);
  assert.equal(job.items.length, 2);
  assert.equal(job.items[0].quote, quote);
  assert.equal(job.items[1].quote, null);
  assert.equal(calls.length, 5);
  const payload = (i: number) => JSON.parse(JSON.parse(calls[i].body).messages[1].content);
  assert.deepEqual(payload(0), { scope: 'note', text: body, count: 2 });
  assert.equal(payload(4).text, body);
  assert.doesNotMatch(calls[4].body, /此处不可直接引用|这段译文不能|https:\/\//);
  for (const call of calls.slice(1, -1)) {
    assert.equal(call.authorization, null);
    assert.ok(!call.body.includes(body));
    assert.ok(!call.body.includes(secret));
  }
  assert.deepEqual(items(noteId), []);
  assert.throws(() => call('diary.annotations.get', { jobId }, 'connection:other'), { code: 'annotation_query_not_found' });
  const input = { action: 'add', jobId, indexes: [1] };
  const stepId = randomUUID();
  const saved = change(noteId, 1, input, stepId);
  assert.deepEqual(change(noteId, 1, input, stepId), saved);
  assert.equal(change(noteId, 2, input).revision, 2);
  assert.equal(items(noteId).length, 1);
  assert.equal(items(noteId)[0].title, suggestions[1].title);
  assert.deepEqual(items(noteId, 1), []);
  const current = call<Note>('diary.read', { noteId });
  assert.equal(current.body, body);
  assert.doesNotMatch(JSON.stringify(current), /山中不遇|雨后草色/);
  assert.equal(call<{ items: unknown[] }>('diary.list', {}).items.length, 1);
  assert.throws(() => change(create().noteId, 1, input), { code: 'annotation_query_mismatch' });
});

test('only the second selected occurrence leaves Sth, even with private surroundings and a misleading anchor', async t => {
  const { db, configure, create, items, find, call, change } = setup(t);
  configure();
  const chosen = '想起了雪夜';
  const text = '👀私事 ' + chosen + '。联络 12345678900，' + chosen + '。';
  const { noteId } = create(text);
  const selection = { start: text.lastIndexOf(chosen), end: text.lastIndexOf(chosen) + chosen.length };
  assert.throws(() => find(noteId, { selection: { start: 1, end: 2 } }), { code: 'annotation_range_invalid' });
  assert.throws(() => find(noteId, { count: 0 }), { code: 'operation_invalid_input' });
  const { jobId } = find(noteId, { selection, count: 1 });
  const { request, calls } = fakeProviders({ queries: ['电话 12345678900', '到门而返 世说新语', 'https://ex.invalid/secret'] });
  await runAnnotationJob(db, new AbortController().signal, request);
  const job = call<QueryJob>('diary.annotations.get', { jobId });
  assert.equal(job.items.length, 1);
  for (const call of calls) assert.doesNotMatch(call.body, /私事|12345678900|ex\.invalid/);
  for (const call of [calls[0], calls.at(-1)!]) {
    const input = JSON.parse(JSON.parse(call.body).messages[1].content);
    assert.equal(input.scope, 'selection');
    assert.equal(input.text, chosen);
    assert.equal(input.count, 1);
  }
  call('diary.revise', { noteId, body: '序言\n' + text, expectedRevision: 1 });
  change(noteId, 2, { action: 'add', indexes: [0], jobId });
  assert.deepEqual(items(noteId)[0].range, { start: selection.start + 3, end: selection.end + 3 });
});

test('snapshot history, search links, deletion, move, reset, rescue and isolation', async t => {
  const { db, configure, create, items, find, call, change } = setup(t);
  configure();
  const records = [create(), create()];
  for (const { noteId } of records) {
    const { jobId } = find(noteId);
    await runAnnotationJob(db, new AbortController().signal, fakeProviders().request);
    change(noteId, 1, { action: 'add', indexes: [0, 1], jobId });
  }
  const { noteId } = records[0];
  const [first] = items(noteId);
  const { annotationId, original } = first;
  assert.throws(() => change(noteId, 1, { action: 'delete', annotationId }), { code: 'diary_revision_conflict' });
  assert.throws(() => change(noteId, 2, { action: 'edit', annotationId, content: { ...original, url: 'javascript:alert(1)' } }),
    { code: 'annotation_url_invalid' });
  change(noteId, 2, { action: 'edit', annotationId, content: { ...original, quote: '我的修订', note: '独特的联想' } });
  const hits = () => call<{ items: { href: string }[] }>('workspace.search', { kinds: ['diary'], query: '独特的联想' }).items;
  assert.equal(hits()[0].href, `/diaries/${noteId}?annotation=${annotationId}`);
  assert.equal(items(noteId, 2)[0].quote, quote);
  assert.equal(items(noteId)[0].original.quote, quote);
  assert.equal(items(records[1].noteId)[0].quote, quote);
  change(noteId, 3, { action: 'delete', annotationId });
  assert.equal(hits().length, 0);
  change(noteId, 4, { action: 'restore', annotationId });
  assert.equal(hits().length, 1);
  change(noteId, 5, { action: 'reset', annotationId });
  assert.equal(items(noteId)[0].quote, quote);
  const changed = '前面插字。' + body;
  call('diary.revise', { noteId, body: changed, expectedRevision: 6 });
  assert.equal(items(noteId)[0].range!.start, changed.indexOf('没敲门'));
  call('diary.revise', { noteId, body: '只写了另一句话。', expectedRevision: 7 });
  assert.equal(items(noteId)[0].range, null);
  change(noteId, 8, { action: 'move', annotationId, range: { start: 0, end: 4 } });
  assert.deepEqual(items(noteId)[0].range, { start: 0, end: 4 });
  change(noteId, 9, { action: 'move', annotationId, range: null });
  assert.equal(items(noteId)[0].range, null);
  assert.equal(items(noteId, 3)[0].note, '独特的联想');
  assert.equal(items(records[1].noteId)[0].deleted, false);
});

test('free model connections are owner-managed, pinned, encrypted, never disclosed or reused after an address change', t => {
  const { db, call, configure } = setup(t);
  assert.throws(() => configure({ ...selfHosted, baseUrl: 'https://example.com/v1' }), { code: 'model_free_only' });
  assert.throws(() => configure({ ...selfHosted, selfHosted: false }), { code: 'model_free_only' });
  assert.throws(() => configure({ ...selfHosted, baseUrl: 'https://openrouter.ai/api/v1' }), { code: 'model_free_only' });
  assert.throws(() => call('generation.models.read', {}, 'connection:assistant'), { code: 'model_owner_only' });
  assert.throws(() => call('generation.models.change', { change: selfHosted, expectedRevision: 0 }, 'connection:assistant'),
    { code: 'model_owner_only' });
  const first = configure();
  assert.equal(first.items[0].hasKey, true);
  assert.equal(resolveModel(db, first.defaultId, 1).key, secret);
  const second = configure({ ...selfHosted, baseUrl: 'https://openrouter.ai/api/v1', model: 'openrouter/free' }, 1);
  assert.equal(second.defaultId, first.defaultId);
  assert.equal(second.items.length, 2);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM operation_receipts').all()).includes(secret));
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM text_model_connections').all()).includes(secret));
  const third = configure({ action: 'default', modelId: second.items[1].modelId }, 2);
  assert.equal(third.defaultId, second.items[1].modelId);
  assert.throws(() => configure(selfHosted, 1), { code: 'model_conflict' });
  const { apiKey: _, ...other } = selfHosted;
  const fourth = configure({ ...other, modelId: first.defaultId, baseUrl: 'http://127.0.0.1:8081/v1' }, 3);
  assert.equal(fourth.items[0].hasKey, false);
  assert.throws(() => resolveModel(db, first.defaultId, 1), { code: 'model_changed' });
  assert.equal(configure({ action: 'remove', modelId: first.defaultId }, 4).items.length, 1);
});

test('no fabricated quotations, cross-source links, arbitrary requests or ambiguous text positions', () => {
  const sources = [{ id: 's1', title, url, canQuote: true, text: quote }];
  const candidates = checkedCandidates([{ ...suggestions[0], quote: '错误的引文' }, suggestions[1]], body, null, 3, sources);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].quote, null);
  assert.equal(checkedCandidates(suggestions, body, null, 3, [{ ...sources[0], canQuote: false }])[0].quote, null);
  assert.throws(() => checkedCandidates([{ ...suggestions[0], note: '他说“这是没有依据的假引文”。' }], body, null, 1, sources), /出处/);
  assert.deepEqual(publicQueries(['123 4567 8900', body, 'user@email.com', 'http://example.org', '雪夜访戴', '雪夜访戴'], body), ['雪夜访戴']);
  assert.deepEqual(publicQueries([body.replace(/[，。]/g, ' '), body.replace(/[，。]/g, '-')], body), []);
  assert.deepEqual(publicQueries(['韩小树 典故', '一三八·六七八·九〇〇〇〇', '秋风路38号', '测试口令', '雪夜访戴'],
    '姓名：韩小树，住址：秋风路38号，密码：测试口令。' + body), ['雪夜访戴']);
  assert.equal(uniqueAnchor('两次两次', '两次'), null);
  assert.equal(relocateAnchor('两次两次', '两次', { start: 2, end: 4 }), null);
  assert.equal(validRange(' x', { start: 0, end: 1 }), false);
  assert.deepEqual([1, 2, 20, 21, 36, 50, 51].map(annotationNumber), ['①', '②', '⑳', '㉑', '㊱', '㊿', '(51)']);
});

test('empty, rate-limited, unreadable or malformed results keep the diary and make no fallback call', async t => {
  const { db, create, configure, call, find } = setup(t);
  configure();
  const { noteId } = create();
  for (const [scenario, message] of [
    [{ queries: [] }, /公开搜索/], [{ searchStatus: 429 }, /额度/],
    [{ readError: true }, /资料正文/], [{ invalid: true }, /模型没有/],
  ] as const) {
    const { jobId } = find(noteId);
    const mock = fakeProviders(scenario);
    await runAnnotationJob(db, new AbortController().signal, mock.request);
    const result = call<QueryJob>('diary.annotations.get', { jobId });
    assert.match(result.message!, message);
    assert.equal(result.status, 'queries' in scenario ? 'succeeded' : 'failed');
    assert.equal(mock.calls.filter(c => c.authorization).length, 1);
    assert.equal(call<Note>('diary.read', { noteId }).revision, 1);
  }
});

test('a queued search survives reopen, keeps the original default and moves a missing phrase to the end', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'sth-annotations-'));
  const file = join(folder, 'workspace.db');
  let db = new DatabaseSync(file);
  t.after(() => {
    if (db.isOpen) db.close();
    rmSync(folder, { recursive: true, force: true });
  });
  db.exec(operationsDDL + workspaceDDL);
  let core = new Operations(db, workspaceOperations);
  const run = <T>(operationId: string, input: object) =>
    core.invoke(owner, { operationId, input, stepId: randomUUID() }).result as T;
  const { noteId } = run<Note>('diary.create', { body });
  const first = run<Settings>('generation.models.change', { expectedRevision: 0, change: selfHosted });
  const { jobId } = run<QueryJob>('diary.annotations.find', { noteId, expectedRevision: 1 });
  const two = run<Settings>('generation.models.change', { expectedRevision: 1,
    change: { ...selfHosted, model: 'next', apiKey: 'second' } });
  run('generation.models.change', { expectedRevision: 2, change: { action: 'default', modelId: two.items[1].modelId } });
  db.close();
  assert.equal(readFileSync(join(folder, 'text-models.key')).length, 32);
  assert.equal(readFileSync(file).includes(Buffer.from(secret)), false);
  db = new DatabaseSync(file);
  db.exec(annotationDDL);
  core = new Operations(db, workspaceOperations);
  assert.equal(run<Settings>('generation.models.read', {}).defaultId, two.items[1].modelId);
  assert.equal(resolveModel(db, first.defaultId, 1).key, secret);
  run('diary.revise', { noteId, expectedRevision: 1, body: '旧句已经全部改写。' });
  const mock = fakeProviders();
  await runAnnotationJob(db, new AbortController().signal, mock.request);
  const queried = mock.calls.filter(call => call.authorization);
  assert.equal(queried.length, 2);
  assert.ok(queried.every(call => call.authorization === 'Bearer ' + secret && JSON.parse(call.body).model === selfHosted.model));
  assert.equal(JSON.parse(JSON.parse(queried[0].body).messages[1].content).text, body);
  run('diary.annotations.change', { noteId, expectedRevision: 2, change: { action: 'add', jobId, indexes: [0] } });
  db.close();
  db = new DatabaseSync(file);
  core = new Operations(db, workspaceOperations);
  assert.equal(run<Note>('diary.read', { noteId }).body, '旧句已经全部改写。');
  const { items: [saved] } = run<{ items: Annotation[] }>('diary.annotations.read', { noteId });
  assert.equal(saved.range, null);
  assert.equal(saved.quote, quote);
});

test('updating a queued model prevents dispatch, free routing sends a zero price cap and stops on quota errors', async t => {
  const { db, create, configure, call, find } = setup(t);
  const first = configure();
  const { noteId } = create();
  const original = find(noteId);
  const route = { ...selfHosted, modelId: first.defaultId, baseUrl: 'https://openrouter.ai/api/v1', model: 'openrouter/free' };
  configure(route, 1);
  const mock = fakeProviders();
  await runAnnotationJob(db, new AbortController().signal, mock.request);
  assert.equal(mock.calls.length, 0);
  assert.match(call<QueryJob>('diary.annotations.get', { jobId: original.jobId }).message!, /配置已变更/);
  const next = find(noteId);
  let calls = 0;
  await runAnnotationJob(db, new AbortController().signal, async (url, init) => {
    calls++;
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    const data = JSON.parse(String(init?.body));
    assert.equal(data.model, 'openrouter/free');
    assert.deepEqual(data.provider.max_price, { prompt: 0, completion: 0, request: 0 });
    return new Response('private upstream details', { status: 402 });
  });
  const failure = call<QueryJob>('diary.annotations.get', { jobId: next.jobId });
  assert.equal(failure.status, 'failed');
  assert.match(failure.message!, /额度/);
  assert.equal(calls, 1);
  assert.doesNotMatch(JSON.stringify(failure), /private upstream details/);
});

test('long documents are located by highlights, but citations must be in one continuous fetched passage', async () => {
  const start = '本篇前半节讲述了事件发生前的经过，这一段与后面的解释隔了很远。';
  const detail = '关键段落在这篇长文的后半段。王子猷曰：“' + quote + '”';
  const raw = start + '风🌨雪'.repeat(3200) + detail + '回'.repeat(2000);
  const synthetic = '检索摘要中有一句页面里不存在的文字。';
  const { sources } = await collectSources(['雪夜访戴 典故'], 1, new AbortController().signal, async (_url, init) => {
    const isSearch = JSON.parse(String(init?.body)).params.name === 'web_search_exa';
    const text = isSearch ? `Title: ${title}\nURL: ${url}\nHighlights:\n${start}\n...\n${detail}\n...\n${synthetic}`
      : `# ${title}\nURL: ${url}\n\n${raw}`;
    return Response.json({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text }] } });
  });
  const source = sources[0];
  assert.ok(source.text.length <= 3000);
  assert.equal(source.passages!.length, 2);
  assert.ok(source.passages!.every(value => raw.includes(value) && !/\p{Surrogate}/u.test(value)));
  assert.ok(source.text.includes(quote));
  assert.ok(!source.text.includes(synthetic));
  assert.equal(checkedCandidates(suggestions, body, null, 1, sources)[0].quote, quote);
  const gap = source.text.indexOf('[…]');
  const joined = source.text.slice(gap - 9, gap + 15);
  assert.equal(checkedCandidates([{ ...suggestions[0], quote: joined }], body, null, 1, sources)[0].quote, null);
});

test('discoverRouterModels lists and classifies /v1/models?kind=all, filters non-visual models, falls back on 404, and binds saved keys to exact endpoint', async t => {
  const { db, configure } = setup(t);
  const saved = configure({ ...selfHosted, baseUrl: 'http://127.0.0.1:3425/v1', model: 'magpie-text', apiKey: secret });
  const authSeen: (string | null)[] = [];
  const urlsSeen: string[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    urlsSeen.push(url);
    authSeen.push(new Headers(init?.headers).get('Authorization'));
    assert.ok(url.endsWith('/models?kind=all'), url);
    return Response.json({
      data: [
        {
          id: 'auto/deepseek-v4.1-flash',
          owned_by: 'magpie',
          kind: 'chat',
          modalities: { input: ['text', 'image'], output: ['text'] },
        },
        {
          id: 'codex/gpt-image-2',
          owned_by: 'codex',
          display_name: 'GPT Image',
          kind: 'image',
          output_modalities: ['image'],
          supported_endpoint_types: ['image-generation'],
        },
        {
          id: 'minimax-code/MiniMax-Image',
          owned_by: 'minimax-code',
          display_name: 'MiniMax Image',
          kind: 'image',
          modalities: { input: ['text', 'image'], output: ['image'] },
          supported_endpoint_types: ['image-generation', 'image-edit'],
        },
        { id: 'custom-vision-studio', owned_by: 'studio', supported_endpoint_types: ['image-generation'] },
        { id: 'minimax-code/MiniMax-H3', owned_by: 'minimax-code', kind: 'video' },
        { id: 'minimax-code/MiniMax-Speech', owned_by: 'minimax-code', kind: 'speech' },
        { id: 'codex/codex-transcribe', owned_by: 'codex', kind: 'transcription' },
        { id: 'text-embedding-3-small', owned_by: 'openai', kind: 'embedding' },
        { id: 'endpoint-only-video', owned_by: 'studio', supported_endpoint_types: ['video-generation'] },
        { id: 'flux-1-dev', owned_by: 'magpie' },
        { id: 'flux-1-dev', owned_by: 'duplicate' },
      ],
    });
  };
  const same = await discoverRouterModels(db, {
    baseUrl: 'http://127.0.0.1:3425/v1/',
    reuseSavedFrom: 'text',
    modelId: saved.defaultId,
  }, mockFetch);
  assert.equal(same.baseUrl, 'http://127.0.0.1:3425/v1');
  assert.deepEqual(urlsSeen, ['http://127.0.0.1:3425/v1/models?kind=all']);
  assert.deepEqual(same.models, [
    { id: 'auto/deepseek-v4.1-flash', ownedBy: 'magpie', suggestedKind: 'text', supportsVision: true },
    { id: 'codex/gpt-image-2', ownedBy: 'codex', displayName: 'GPT Image', suggestedKind: 'image' },
    { id: 'custom-vision-studio', ownedBy: 'studio', suggestedKind: 'image' },
    { id: 'flux-1-dev', ownedBy: 'magpie', suggestedKind: 'image' },
    { id: 'minimax-code/MiniMax-Image', ownedBy: 'minimax-code', displayName: 'MiniMax Image', suggestedKind: 'image', supportsEdit: true, supportsVision: true },
  ]);
  assert.equal(authSeen[0], 'Bearer ' + secret);

  await discoverRouterModels(db, {
    baseUrl: 'http://127.0.0.1:9999/v1',
    reuseSavedFrom: 'text',
    modelId: saved.defaultId,
  }, mockFetch);
  assert.equal(authSeen[1], null);

  // Non-Magpie endpoint returning 404 for ?kind=all falls back to plain /models.
  const fallbackUrls: string[] = [];
  const fallbackFetch: typeof fetch = async input => {
    const url = String(input);
    fallbackUrls.push(url);
    if (url.endsWith('/models?kind=all')) return new Response('not found', { status: 404 });
    return Response.json({ data: [{ id: 'gpt-4.1', owned_by: 'openai' }] });
  };
  const fallback = await discoverRouterModels(db, { baseUrl: 'http://127.0.0.1:3425/v1' }, fallbackFetch);
  assert.deepEqual(fallbackUrls, [
    'http://127.0.0.1:3425/v1/models?kind=all',
    'http://127.0.0.1:3425/v1/models',
  ]);
  assert.deepEqual(fallback.models, [{ id: 'gpt-4.1', ownedBy: 'openai', suggestedKind: 'text' }]);

  // 401 does not retry plain /models.
  const authUrls: string[] = [];
  const authFailFetch: typeof fetch = async input => {
    authUrls.push(String(input));
    return new Response('unauthorized', { status: 401 });
  };
  await assert.rejects(
    discoverRouterModels(db, { baseUrl: 'http://127.0.0.1:3425/v1' }, authFailFetch),
    { code: 'model_discover_auth' },
  );
  assert.deepEqual(authUrls, ['http://127.0.0.1:3425/v1/models?kind=all']);

  await assert.rejects(
    discoverRouterModels(db, { baseUrl: 'http://user:pass@127.0.0.1:3425/v1' }, mockFetch),
    { code: 'model_url_invalid' },
  );
});
