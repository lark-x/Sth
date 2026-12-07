import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { setImmediate as nextTick, setTimeout as delay } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import type { Static } from '@sinclair/typebox';
import { readAssetBinary, readAssetMetadata } from '../src/assets/index.ts';
import { Operations } from '../src/core/operations.ts';
import { openDatabase } from '../src/database.ts';
import type { character } from '../src/library/character-contracts.ts';
import type { ProjectProfile } from '../src/library/project-profile.ts';
import { createApp, type ServerSettings } from '../src/server.ts';
import { createStudioImageGenerator } from '../src/studio/image.ts';
import { createStudioConfigFromEnv, listStudioModels, MAX_TOOL_ROUNDS,
  type StudioConfig, type StudioModelsState, type StudioTurnToolEvent } from '../src/studio/llm.ts';
import { appendMessage, createThread, readThread, type StudioMessage, type StudioThread } from '../src/studio/storage.ts';
import type { StudioCanvasUpdate } from '../src/studio/tools.ts';
import { workspaceOperations } from '../src/workspace.ts';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=', 'base64');
type Character = Static<typeof character>;
type Gateway = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
type CompletionRequest = { model: string; stream: boolean; tool_choice: string; tools: unknown[];
  messages: Array<{ role: string; content: string; tool_call_id?: string; tool_calls?: unknown[] }> };
type Threads = { threads: StudioThread[]; activeThread: StudioThread & { messages: StudioMessage[] } };
type EventPayloads = {
  message_saved: { userMessage: StudioMessage }; text_delta: { delta: string };
  tool_start: { id: string; name: string; label: string }; tool_done: StudioTurnToolEvent;
  canvas_updated: { updates: StudioCanvasUpdate[] }; done: { assistantMessage: StudioMessage };
  error: { code: string; message: string };
};
type StreamEvent = { [K in keyof EventPayloads]: { event: K; data: EventPayloads[K] } }[keyof EventPayloads];
function eventsOf<K extends keyof EventPayloads>(events: StreamEvent[], name: K): EventPayloads[K][] {
  return events.filter(event => event.event === name).map(event => event.data as EventPayloads[K]);
}
async function requestBytes(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}
async function requestJson<T>(req: IncomingMessage): Promise<T> { return JSON.parse((await requestBytes(req)).toString('utf8')); }
function json(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value));
}
async function listen(server: Server) {
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  assert(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}
async function stop(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve()); server.closeAllConnections();
  });
}
async function setup(t: TestContext, handler?: Gateway, overrides: Partial<StudioConfig> = {}, settings: ServerSettings = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sth-studio-http-'));
  const db = openDatabase(root);
  const errors: unknown[] = [];
  const gateway = createServer((req, res) => {
    Promise.resolve().then(async () => {
      if (handler) return handler(req, res);
      if (req.url === '/v1/models') return json(res, { data: [{ id: 'other-model' }, { id: 'chat-model' }] });
      json(res, { error: 'Unexpected route' }, 404);
    }).catch(error => { errors.push(error); res.destroy(); });
  });
  const gatewayUrl = await listen(gateway);
  const config = { baseUrl: `${gatewayUrl}/v1`, apiKey: 'test-secret', defaultModel: 'chat-model', imageModel: 'group/image', ...overrides };
  const app = createApp(db, { ...settings, studio: config });
  const url = await listen(app);
  t.after(async () => {
    await stop(app); await stop(gateway); db.close();
    const target = resolve(root);
    assert(target.startsWith(resolve(tmpdir()) + sep) && target.split(sep).at(-1)?.startsWith('sth-studio-http-'));
    rmSync(target, { recursive: true, force: true });
    assert.deepEqual(errors, []);
  });
  const operations = new Operations(db, workspaceOperations);
  const run = <T>(operationId: string, input: object) => operations.invoke('studio-http-test', { operationId, input, stepId: randomUUID() }).result as T;
  const projectId = run<{ projectId: string }>('project.create', { title: '晨雾港' }).projectId;
  const get = (path: string) => fetch(`${url}/api/web/studio/${path}`);
  const post = (path: string, body: unknown, signal?: AbortSignal) => fetch(`${url}/api/web/studio/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  });
  const thread = () => createThread(db, { projectId, model: config.defaultModel });
  return { db, app, gateway, gatewayUrl, url, config, projectId, run, get, post, thread };
}
const deltaFrame = (delta: object) => ({ choices: [{ index: 0, delta }] });
const toolDelta = (index: number, id: string, name: string, args: object) => ({ index, id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
async function sse(res: ServerResponse, deltas: object[], fragmented = false) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
  // Multi-line data, comments between data lines, CRLF, and byte-level chunk splits.
  const content = ': keepalive\r\n\r\n' + deltas.map(delta => {
    const payload = JSON.stringify(deltaFrame(delta), null, 2).split('\n').map(line => `data: ${line}`).join('\r\n: keepalive\r\n');
    return `${payload}\r\n\r\n`;
  }).join('') + 'data: [DONE]\r\n\r\n';
  const bytes = Buffer.from(content);
  if (fragmented) {
    for (let i = 0; i < bytes.length; i++) { res.write(bytes.subarray(i, i + 1)); await nextTick(); }
  } else res.write(bytes);
  res.end();
}
async function stream(response: Response): Promise<StreamEvent[]> {
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^text\/event-stream/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-accel-buffering'), 'no');
  return (await response.text()).split('\n\n').filter(frame => frame.startsWith('event: ')).map(frame => {
    const [name, data] = frame.split('\n');
    return { event: name.slice(7), data: JSON.parse(data.slice(6)) } as StreamEvent;
  });
}

test('Studio environment config has defaults and trims gateway slashes', () => {
  assert.deepEqual(createStudioConfigFromEnv({}), { baseUrl: 'http://127.0.0.1:3425/v1', apiKey: 'magpie', defaultModel: 'codex/gpt-6.2-astra', imageModel: 'group/image' });
  assert.deepEqual(createStudioConfigFromEnv({ STH_STUDIO_BASE_URL: ' http://localhost:9000/v1/// ', STH_STUDIO_API_KEY: 'key',
    STH_STUDIO_DEFAULT_MODEL: 'chat', STH_STUDIO_IMAGE_MODEL: 'paint' }), { baseUrl: 'http://localhost:9000/v1', apiKey: 'key', defaultModel: 'chat', imageModel: 'paint' });
});

test('models prefer and deduplicate the default; offline discovery stays HTTP 200 with Chinese guidance', async t => {
  const env = await setup(t, (req, res) => {
    assert.equal(req.url, '/v1/models'); assert.equal(req.headers.authorization, 'Bearer test-secret');
    json(res, { data: [{ id: 'other-model' }, { id: 'other-model' }] });
  });
  const response = await env.get('models');
  assert.equal(response.status, 200);
  const result = await response.json() as StudioModelsState;
  assert.deepEqual(result, { configured: true, defaultModel: 'chat-model', imageModel: 'group/image', error: null,
    models: [{ id: 'chat-model', label: 'chat-model' }, { id: 'other-model', label: 'other-model' }] });
  const offline = await setup(t, undefined, { baseUrl: 'http://127.0.0.1:0/v1' });
  const failed = await offline.get('models');
  assert.equal(failed.status, 200);
  const body = await failed.json() as StudioModelsState;
  assert.equal(body.configured, false); assert.deepEqual(body.models, []);
  assert.match(body.error!, /无法连接模型网关.*STH_STUDIO_BASE_URL/);
});

test('model discovery handles invalid JSON, invalid catalogs, HTTP failures and a five-second timeout', { timeout: 12_000 }, async t => {
  let mode = 'json';
  const env = await setup(t, (_req, res) => {
    if (mode === 'timeout') return;
    if (mode === 'json') { res.end('{'); return; }
    if (mode === 'shape') { json(res, { data: [{ label: 'missing id' }] }); return; }
    json(res, {}, 503);
  });
  for (mode of ['json', 'shape', 'http', 'timeout']) {
    const result = await listStudioModels(env.config);
    assert.equal(result.configured, false, mode); assert.deepEqual(result.models, []); assert.match(result.error!, /无法连接/);
  }
});

test('thread HTTP endpoints create a default, create named threads, and switch with full message readback', async t => {
  const env = await setup(t);
  const first = await (await env.get(`threads?projectId=${env.projectId}`)).json() as Threads;
  assert.equal(first.threads.length, 1); assert.equal(first.activeThread.title, '创作对话');
  assert.equal(first.activeThread.model, 'chat-model'); assert.deepEqual(first.activeThread.messages, []);
  const again = await (await env.get(`threads?projectId=${env.projectId}`)).json() as Threads;
  assert.equal(again.activeThread.threadId, first.activeThread.threadId);
  const response = await env.post('threads', { projectId: env.projectId, title: '人物讨论', model: 'alternate-model' });
  assert.equal(response.status, 200);
  const second = (await response.json() as { thread: Threads['activeThread'] }).thread;
  assert.notEqual(second.threadId, first.activeThread.threadId); assert.equal(second.title, '人物讨论');
  assert.equal(second.model, 'alternate-model'); assert.deepEqual(second.messages, []);
  const message = appendMessage(env.db, first.activeThread.threadId, { role: 'user', text: '旧对话内容' });
  const switched = await (await env.get(`threads?threadId=${first.activeThread.threadId}`)).json() as Threads;
  assert.equal(switched.threads.length, 2); assert.deepEqual(switched.activeThread.messages, [message]);
  assert.equal((await env.get('threads')).status, 400);
});

test('multi-round SSE ignores keepalives, decodes split UTF-8 and tool args, and persists real world/character mutations', { timeout: 15_000 }, async t => {
  const requests: CompletionRequest[] = [];
  const env = await setup(t, async (req, res) => {
    assert.equal(req.url, '/v1/chat/completions'); assert.equal(req.headers.authorization, 'Bearer test-secret');
    const body = await requestJson<CompletionRequest>(req); requests.push(body);
    if (requests.length === 1) {
      await delay(100); // The downstream app has a shorter socket timeout; chat must disable it.
      await sse(res, [
        { tool_calls: [toolDelta(1, 'cast-1', 'upsert_character', { name: '琳娜', persona: '守灯人' }),
          { index: 0, id: 'world-1', type: 'function', function: { name: 'update_world_', arguments: '{"summary":"雾中的港口",' } }] },
        { tool_calls: [{ index: 0, function: { name: 'bible', arguments: '"styleBible":{"aesthetic":"水彩"}}' } }] },
      ], true);
    } else await sse(res, [{ content: '世界已更新，' }, { content: '琳娜正在右侧等你。' }], true);
  });
  env.app.setTimeout(40);
  const thread = env.thread();
  const text = '把世界设为雾中的港口，并创建守灯人琳娜。';
  const events = await stream(await env.post('chat', { projectId: env.projectId, threadId: thread.threadId, text,
    model: 'selected-model', focus: { kind: 'world', label: '世界' } }));
  assert.deepEqual(events.map(event => event.event), ['message_saved', 'tool_start', 'tool_done', 'canvas_updated',
    'tool_start', 'tool_done', 'canvas_updated', 'text_delta', 'text_delta', 'done']);
  assert.deepEqual(eventsOf(events, 'tool_start').map(event => [event.id, event.name, event.label]), [
    ['world-1', 'update_world_bible', '更新世界与画风'], ['cast-1', 'upsert_character', '整理人物卡片'],
  ]);
  assert.equal(eventsOf(events, 'text_delta').map(event => event.delta).join(''), '世界已更新，琳娜正在右侧等你。');
  const saved = readThread(env.db, thread.threadId);
  assert.equal(saved.thread.title, [...text].slice(0, 24).join('')); assert.equal(saved.thread.model, 'selected-model');
  assert.equal(saved.messages.length, 2); assert.equal(saved.messages[0].text, text);
  const assistant = saved.messages[1];
  assert.deepEqual(eventsOf(events, 'message_saved')[0].userMessage, saved.messages[0]);
  assert.deepEqual(eventsOf(events, 'done')[0].assistantMessage, assistant);
  assert.equal(assistant.model, 'selected-model'); assert.equal(assistant.toolEvents.length, 2);
  for (const event of assistant.toolEvents as StudioTurnToolEvent[]) {
    assert.equal(event.status, 'done'); assert.equal(event.id, event.toolCallId); assert(event.label); assert(event.summary); assert(event.canvasUpdates.length);
  }
  assert.equal(env.run<ProjectProfile>('project.profile.read', { projectId: env.projectId }).summary, '雾中的港口');
  assert.equal(env.run<ProjectProfile>('project.profile.read', { projectId: env.projectId }).styleBible?.aesthetic, '水彩');
  const people = env.run<{ items: Character[] }>('character.list', { projectId: env.projectId }).items;
  assert.equal(people.length, 1); assert.equal(people[0].name, '琳娜'); assert.equal(people[0].persona, '守灯人');
  assert.equal(requests.length, 2);
  assert(requests.every(body => body.model === 'selected-model' && body.stream && body.tool_choice === 'auto' && body.tools.length === 8));
  assert.match(requests[0].messages[0].content, /focusContext.*世界/);
  assert.deepEqual(requests[1].messages.slice(-3).map(message => message.role), ['assistant', 'tool', 'tool']);
  assert.deepEqual(requests[1].messages.slice(-2).map(message => message.tool_call_id), ['world-1', 'cast-1']);
});

test('image tool imports gateway PNG into assets, attaches it to the character and updates both canvas sections', async t => {
  let rounds = 0, images = 0;
  const env = await setup(t, async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer test-secret');
    if (req.url === '/v1/images/generations') {
      images++;
      const body = await requestJson<{ model: string; prompt: string; n: number; response_format: string }>(req);
      assert.equal(body.model, 'group/image'); assert.equal(body.n, 1); assert.equal(body.response_format, 'b64_json');
      assert.match(body.prompt, /琳娜/); json(res, { data: [{ b64_json: png.toString('base64'), revised_prompt: '晨雾肖像' }] }); return;
    }
    const body = await requestJson<CompletionRequest>(req);
    if (++rounds === 1) await sse(res, [{ tool_calls: [toolDelta(0, 'image-1', 'generate_reference_image', {
      prompt: '画一张人物参考图', targetKind: 'character', targetIdOrName: '琳娜',
    })] }]);
    else { assert.match(body.messages.at(-1)!.content, /assetId/); await sse(res, [{ content: '参考图已经挂到人物卡片。' }]); }
  });
  const character = env.run<Character>('character.create', { projectId: env.projectId, name: '琳娜' });
  const thread = env.thread();
  const events = await stream(await env.post('chat', { projectId: env.projectId, threadId: thread.threadId, text: '为琳娜画一张参考图' }));
  assert.equal(images, 1); assert.equal(rounds, 2);
  const updates = eventsOf(events, 'canvas_updated')[0].updates;
  assert.deepEqual(updates.map(update => update.section), ['cast', 'assets']);
  const assetId = updates[1].resourceId!;
  assert.deepEqual(readAssetBinary(env.db, assetId).bytes, png);
  const current = env.run<Character>('character.read', { characterId: character.characterId });
  assert(current.entries.some(entry => entry.role === 'visual_ref' && entry.blocks.some(block => block.type === 'image' && block.assetId === assetId)));
  assert.equal(eventsOf(events, 'done')[0].assistantMessage.toolEvents[0].status, 'done');
  assert.equal(readThread(env.db, thread.threadId).messages.length, 2);
});

test('image gateway 502 becomes a Chinese tool error and the next LLM round finishes normally', async t => {
  let rounds = 0;
  const env = await setup(t, async (req, res) => {
    if (req.url === '/v1/images/generations') { json(res, { error: 'unavailable' }, 502); return; }
    const body = await requestJson<CompletionRequest>(req);
    if (++rounds === 1) await sse(res, [{ tool_calls: [toolDelta(0, 'failed-image', 'generate_reference_image', { prompt: '画港口', targetKind: 'world' })] }]);
    else { assert.match(body.messages.at(-1)!.content, /studio_image_failed.*group\/image/); await sse(res, [{ content: '生图服务暂不可用，可以拖入参考图。' }]); }
  });
  const thread = env.thread();
  const events = await stream(await env.post('chat', { projectId: env.projectId, threadId: thread.threadId, text: '画港口' }));
  const failed = eventsOf(events, 'tool_done')[0];
  assert.equal(failed.status, 'error'); assert.match(failed.summary, /生图模型暂未返回有效图片.*group\/image.*本地参考图/);
  assert.equal(eventsOf(events, 'canvas_updated').length, 0); assert.equal(eventsOf(events, 'error').length, 0);
  assert.equal(eventsOf(events, 'done').length, 1); assert.equal(rounds, 2);
  const saved = readThread(env.db, thread.threadId).messages;
  assert.equal(saved.length, 2); assert.match(saved[1].toolEvents[0].error!, /group\/image/);
  assert.equal(env.run<{ items: unknown[] }>('asset.list', {}).items.length, 0);
  assert.equal((await fetch(`${env.url}/api/health`)).status, 200);
});

test('client cancellation aborts the open upstream response and never persists a partial assistant', { timeout: 8_000 }, async t => {
  let markStarted!: () => void, markAborted!: () => void;
  const started = new Promise<void>(resolve => { markStarted = resolve; });
  const aborted = new Promise<void>(resolve => { markAborted = resolve; });
  const env = await setup(t, async (req, res) => {
    await requestBytes(req);
    res.on('close', () => { if (!res.writableEnded) markAborted(); });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify(deltaFrame({ content: '正在构思' }))}\n\n`);
    markStarted();
  });
  const thread = env.thread(), controller = new AbortController();
  const response = await env.post('chat', { projectId: env.projectId, threadId: thread.threadId, text: '继续' }, controller.signal);
  const reader = response.body!.getReader();
  await started;
  const decoder = new TextDecoder();
  let received = '';
  while (!received.includes('text_delta')) received += decoder.decode((await reader.read()).value, { stream: true });
  controller.abort();
  await aborted;
  try { await reader.cancel(); } catch { /* fetch abort has already rejected the body. */ }
  reader.releaseLock();
  assert.match(received, /message_saved/);
  assert.deepEqual(readThread(env.db, thread.threadId).messages.map(message => message.role), ['user']);
  assert.equal((await fetch(`${env.url}/api/health`)).status, 200);
});

test('validation and owner authentication reject requests before SSE headers or writes', async t => {
  let calls = 0;
  const env = await setup(t, (_req, res) => { calls++; json(res, {}); });
  const thread = env.thread();
  const other = env.run<{ projectId: string }>('project.create', { title: '其他作品' }).projectId;
  for (const [payload, status, code] of [
    [{ projectId: other, threadId: thread.threadId, text: '跨作品' }, 409, 'studio_project_mismatch'],
    [{ projectId: env.projectId, threadId: thread.threadId, text: '图片', attachments: [{ assetId: randomUUID() }] }, 404, 'asset_not_found'],
    [{ projectId: env.projectId, threadId: thread.threadId, text: ' ' }, 400, 'studio_invalid_request'],
    [{ projectId: env.projectId, threadId: thread.threadId, text: '图片', attachments: 'wrong' }, 400, 'studio_invalid_request'],
    [{ projectId: env.projectId, threadId: thread.threadId, text: {}, focus: null }, 400, 'studio_invalid_request'],
    [{ projectId: env.projectId, threadId: thread.threadId, text: 'hi', focus: { kind: 'invalid' } }, 400, 'studio_invalid_request'],
  ] as const) {
    const response = await env.post('chat', payload);
    assert.equal(response.status, status); assert.match(response.headers.get('content-type')!, /application\/json/);
    assert.equal((await response.json() as { code: string }).code, code);
  }
  assert.equal(readThread(env.db, thread.threadId).messages.length, 0); assert.equal(calls, 0);
  const wrongType = await fetch(`${env.url}/api/web/studio/chat`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' });
  assert.equal(wrongType.status, 415);
  assert.equal((await env.post('chat', { text: 'a'.repeat(1024 * 1024) })).status, 413);
  const secured = await setup(t, undefined, {}, { publicOrigin: 'https://studio.example', webPassword: 'owner-password' });
  assert.equal((await secured.get('models')).status, 401);
  const authorized = await fetch(`${secured.url}/api/web/studio/models`, { headers: { Authorization: `Basic ${Buffer.from('sth:owner-password').toString('base64')}` } });
  assert.equal(authorized.status, 200);
});

test('attachment-only turns resolve authoritative asset metadata and pass a concise asset note with recent history', async t => {
  let request: CompletionRequest | undefined;
  const env = await setup(t, async (req, res) => { request = await requestJson<CompletionRequest>(req); await sse(res, [{ content: '已收到参考图。' }]); });
  const asset = env.run<{ assetId: string }>('asset.import', { contentType: 'image/png', data: png.toString('base64'), name: '晨雾.png' });
  const thread = env.thread();
  for (let i = 0; i < 30; i++) appendMessage(env.db, thread.threadId, { role: i % 2 ? 'assistant' : 'user', text: `历史 ${i}` });
  const events = await stream(await env.post('chat', { projectId: env.projectId, threadId: thread.threadId, text: '',
    attachments: [{ assetId: asset.assetId, name: '伪造', href: 'https://untrusted.example' }] }));
  const saved = eventsOf(events, 'message_saved')[0].userMessage;
  assert.deepEqual(saved.attachments, [{ assetId: asset.assetId, name: '晨雾.png', kind: 'image', contentType: 'image/png', href: readAssetMetadata(env.db, asset.assetId).href }]);
  assert.equal(request!.messages.length, 25); assert.match(request!.messages.at(-1)!.content, new RegExp(`assetId=${asset.assetId}`));
  assert(!request!.messages.some(message => message.content === '历史 0'));
  assert.equal(eventsOf(events, 'done').length, 1);
});

test('image edits send multipart references and only 404/405/501 fall back to generations', async t => {
  let status = 200, edits = 0, generations = 0;
  const env = await setup(t, async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer test-secret');
    if (req.url === '/v1/images/edits') {
      edits++;
      const bytes = await requestBytes(req);
      const form = await new Response(bytes, { headers: { 'Content-Type': req.headers['content-type']! } }).formData();
      assert.equal(form.get('model'), 'group/image'); assert.equal(form.get('prompt'), '根据参考图绘制');
      assert.equal(form.get('n'), '1'); assert.equal(form.get('response_format'), 'b64_json'); assert.equal(form.get('size'), '1024x1024');
      const references = form.getAll('image'); assert.equal(references.length, 2);
      for (const reference of references) { assert(reference instanceof Blob); assert.equal(reference.type, 'image/png'); assert.deepEqual(Buffer.from(await reference.arrayBuffer()), png); }
      json(res, { data: [{ b64_json: png.toString('base64'), revised_prompt: '已参考两张图片' }] }, status); return;
    }
    assert.equal(req.url, '/v1/images/generations'); generations++;
    const body = await requestJson<{ size: string }>(req); assert.equal(body.size, '1024x1024');
    json(res, { data: [{ b64_json: png.toString('base64') }] });
  });
  const generate = createStudioImageGenerator(env.config);
  for (status of [200, 404, 405, 501, 500]) {
    const result = generate({ prompt: '根据参考图绘制', size: '1024x1024', referenceAssets: [
      { assetId: 'first', contentType: 'image/png', bytes: png }, { assetId: 'second', contentType: 'image/png', bytes: png },
    ] }, new AbortController().signal);
    if (status === 500) await assert.rejects(result, { code: 'studio_image_failed', statusCode: 502 });
    else {
      const image = await result; assert.deepEqual(image.bytes, png); assert.equal(image.contentType, 'image/png');
      if (status === 200) assert.equal(image.revisedPrompt, '已参考两张图片');
    }
  }
  assert.equal(edits, 5); assert.equal(generations, 3);
});

test('image URLs omit gateway credentials; real raster signatures are required even when MIME claims image/png', async t => {
  let imageUrl = '', payload: object, file = png;
  const env = await setup(t, async (req, res) => {
    if (req.url === '/file') {
      assert.equal(req.headers.authorization, undefined);
      res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(file); return;
    }
    await requestBytes(req); json(res, payload);
  });
  imageUrl = `${env.gatewayUrl}/file`;
  const generate = createStudioImageGenerator(env.config);
  const generateOne = () => generate({ prompt: '港口' }, new AbortController().signal);
  payload = { data: [{ url: imageUrl }] };
  assert.deepEqual((await generateOne()).bytes, png);
  file = Buffer.from('<html>gateway error</html>');
  await assert.rejects(generateOne(), { code: 'studio_image_failed', statusCode: 502 });
  for (const [bytes, mime] of [
    [png, 'image/png'], [Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg'],
    [Buffer.from('GIF87a'), 'image/gif'], [Buffer.from('GIF89a'), 'image/gif'], [Buffer.from('RIFF0000WEBP'), 'image/webp'],
  ] as const) {
    payload = { data: [{ b64_json: bytes.toString('base64') }] };
    assert.equal((await generateOne()).contentType, mime);
  }
  for (payload of [{ data: [{ url: 'file:///tmp/image.png' }] }, { data: [{ b64_json: 'not base64' }] },
    { data: [{ b64_json: Buffer.from('<svg/>').toString('base64') }] }, { data: [] }]) {
    await assert.rejects(generateOne(), { code: 'studio_image_failed', statusCode: 502 });
  }
});

test('image timeout produces a recoverable error and closes the pending gateway response', { timeout: 8_000 }, async t => {
  let markClosed!: () => void;
  const closed = new Promise<void>(resolve => { markClosed = resolve; });
  const env = await setup(t, async (req, res) => {
    await requestBytes(req);
    res.on('close', () => { if (!res.writableEnded) markClosed(); });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write('{"data":['); // Also bound time spent reading a body, not just waiting for headers.
  });
  const originalTimeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, 'timeout', (milliseconds: number) => {
    assert.equal(milliseconds, 180_000);
    return originalTimeout(100);
  });
  await assert.rejects(createStudioImageGenerator(env.config)({ prompt: '港口' }, new AbortController().signal),
    { code: 'studio_image_failed', statusCode: 502 });
  await closed;
});

test('cancelling a chat during image generation cancels the image request and leaves no imported image', { timeout: 8_000 }, async t => {
  let markStarted!: () => void, markClosed!: () => void;
  const started = new Promise<void>(resolve => { markStarted = resolve; });
  const closed = new Promise<void>(resolve => { markClosed = resolve; });
  const env = await setup(t, async (req, res) => {
    await requestBytes(req);
    if (req.url === '/v1/images/generations') {
      res.on('close', () => { if (!res.writableEnded) markClosed(); });
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.write('{"data":[');
      markStarted(); return;
    }
    await sse(res, [{ tool_calls: [toolDelta(0, 'cancel-image', 'generate_reference_image', { prompt: '画港口', targetKind: 'world' })] }]);
  });
  const thread = env.thread(), controller = new AbortController();
  const response = await env.post('chat', { projectId: env.projectId, threadId: thread.threadId, text: '画港口' }, controller.signal);
  await started;
  controller.abort();
  await closed;
  try { await response.body!.cancel(); } catch { /* Already cancelled by fetch. */ }
  assert.equal(env.run<{ items: unknown[] }>('asset.list', {}).items.length, 0);
  assert.deepEqual(readThread(env.db, thread.threadId).messages.map(message => message.role), ['user']);
  assert.equal((await fetch(`${env.url}/api/health`)).status, 200);
});

test('upstream HTTP errors and truncated tool streams finish with an SSE error without executing partial tools', async t => {
  let mode = 'http';
  const env = await setup(t, async (req, res) => {
    await requestBytes(req);
    if (mode === 'http') { json(res, { error: 'gateway unavailable' }, 503); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (mode === 'invalid') res.end('data: not-json\n\n');
    else res.end(`data: ${JSON.stringify(deltaFrame({ tool_calls: [toolDelta(0, 'partial', 'upsert_character', { name: '不应创建' })] }))}\n\n`);
  });
  for (mode of ['http', 'invalid', 'truncated']) {
    const thread = env.thread();
    const events = await stream(await env.post('chat', { projectId: env.projectId, threadId: thread.threadId, text: '添加人物' }));
    assert.deepEqual(events.map(event => event.event), ['message_saved', 'error']);
    assert.equal(eventsOf(events, 'error')[0].code, 'studio_chat_failed');
    assert.equal(readThread(env.db, thread.threadId).messages.length, 1);
  }
  assert.equal(env.run<{ items: Character[] }>('character.list', { projectId: env.projectId }).items.length, 0);
});

test('repeated tool rounds are capped at eight and persist completed work with a continuation notice', async t => {
  let rounds = 0;
  const env = await setup(t, async (req, res) => {
    await requestBytes(req); rounds++;
    await sse(res, [{ tool_calls: [toolDelta(0, `read-${rounds}`, 'list_project_assets', {})] }]);
  });
  const thread = env.thread();
  const events = await stream(await env.post('chat', { projectId: env.projectId, threadId: thread.threadId, text: '查看素材' }));
  assert.equal(rounds, MAX_TOOL_ROUNDS); assert.equal(rounds, 8);
  const assistant = eventsOf(events, 'done')[0].assistantMessage;
  assert.equal(assistant.toolEvents.length, 8); assert.match(assistant.text, /工具调用上限/);
  assert.equal(readThread(env.db, thread.threadId).messages.length, 2);
});
