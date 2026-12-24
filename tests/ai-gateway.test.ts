import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  AiChatError,
  classifyDiscoveredModel,
  FREE_ROUTER_BASE_URL,
  isContextLengthError,
  isValidApiKey,
  normalizeBaseUrl,
  openModelSecret,
  parseHttpBaseUrl,
  readBounded,
  readModelJson,
  requestChatCompletion,
  sealModelSecret,
  stripMarkdownCodeFence,
} from '../src/ai/index.ts';

test('parseHttpBaseUrl and normalizeBaseUrl validate HTTP(S) endpoints strictly', () => {
  assert.equal(normalizeBaseUrl(' https://example.com/v1/// '), 'https://example.com/v1');
  assert.equal(parseHttpBaseUrl('http://127.0.0.1:8080/v1')?.hostname, '127.0.0.1');
  assert.equal(parseHttpBaseUrl('ftp://example.com/v1'), undefined);
  assert.equal(parseHttpBaseUrl('https://user:pass@example.com/v1'), undefined);
  assert.equal(parseHttpBaseUrl('https://example.com/v1?foo=1'), undefined);
  assert.equal(parseHttpBaseUrl('https://example.com/v1#hash'), undefined);
  assert.equal(parseHttpBaseUrl('https://example.com/v1?'), undefined);
  assert.equal(isValidApiKey('sk-abc_123!'), true);
  assert.equal(isValidApiKey('sk-bad key'), false);
  assert.equal(isValidApiKey('sk-bad\nkey'), false);
});

test('readBounded and readModelJson enforce byte limits and SyntaxError semantics', async () => {
  const ok = new Response(JSON.stringify({ ok: true }), { status: 200 });
  assert.deepEqual(await readModelJson(ok, 1024), { ok: true });

  const tooLargeHeader = new Response('abcdef', { headers: { 'content-length': '10' } });
  await assert.rejects(() => readBounded(tooLargeHeader, 5), /Response exceeds size limit/);

  const streamOversize = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3, 4]));
      controller.enqueue(new Uint8Array([5, 6]));
      controller.close();
    },
  }));
  await assert.rejects(() => readModelJson(streamOversize, 5), error => {
    assert.ok(error instanceof SyntaxError);
    assert.match(error.message, /exceeded 5 bytes/);
    return true;
  });

  const empty = new Response(null, { status: 200 });
  await assert.rejects(() => readModelJson(empty), SyntaxError);
});

test('sealModelSecret and openModelSecret round-trip and enforce AAD binding', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const sealed = sealModelSecret(db, 'id1http://127.0.0.1/v1', 'secret-token');
    assert.equal(openModelSecret(db, 'id1http://127.0.0.1/v1', sealed), 'secret-token');
    assert.throws(
      () => openModelSecret(db, 'id2http://127.0.0.1/v1', sealed),
      (err: unknown) => (err as { code?: string }).code === 'model_key_unavailable',
    );
  } finally {
    db.close();
  }
});

test('requestChatCompletion applies freeRouter price cap and maps responses', async () => {
  let capturedUrl = '';
  let capturedBody: Record<string, unknown> = {};
  let capturedAuth = '';
  const result = await requestChatCompletion({
    baseUrl: FREE_ROUTER_BASE_URL,
    model: 'openrouter/free',
    apiKey: 'sk-test',
    messages: [{ role: 'user', content: 'hi' }],
    request: async (input, init) => {
      capturedUrl = String(input);
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      capturedAuth = String((init?.headers as Record<string, string>).Authorization);
      return new Response(JSON.stringify({
        id: 'resp-1',
        model: 'vendor/model',
        usage: { total_tokens: 9 },
        choices: [{ finish_reason: 'stop', message: { content: 'hello' } }],
      }), { status: 200 });
    },
  });
  assert.equal(capturedUrl, `${FREE_ROUTER_BASE_URL}/chat/completions`);
  assert.equal(capturedAuth, 'Bearer sk-test');
  assert.deepEqual(capturedBody.provider, { max_price: { prompt: 0, completion: 0, request: 0 } });
  assert.equal(result.content, 'hello');
  assert.equal(result.finishReason, 'stop');
  assert.equal(result.reportedModel, 'vendor/model');
  assert.equal(result.responseId, 'resp-1');
  assert.deepEqual(result.usage, { total_tokens: 9 });
});

test('requestChatCompletion classifies HTTP, abort, timeout, network, and invalid JSON errors', async () => {
  // HTTP 400 with readErrorJsonOn400
  await assert.rejects(() => requestChatCompletion({
    baseUrl: 'http://127.0.0.1:9000/v1',
    model: 'm',
    messages: [],
    readErrorJsonOn400: true,
    request: async () => new Response(JSON.stringify({ error: 'maximum context length exceeded' }), { status: 400 }),
  }), error => {
    assert.ok(error instanceof AiChatError);
    assert.equal(error.kind, 'http');
    assert.equal(error.status, 400);
    assert.equal(isContextLengthError(error.body), true);
    return true;
  });

  // Non-400 cancels body cleanly
  let canceled = false;
  await assert.rejects(() => requestChatCompletion({
    baseUrl: 'http://127.0.0.1:9000/v1',
    model: 'm',
    messages: [],
    readErrorJsonOn400: true,
    request: async () => new Response(new ReadableStream({
      cancel() { canceled = true; },
    }), { status: 500 }),
  }), error => error instanceof AiChatError && error.kind === 'http' && error.status === 500);
  await Promise.resolve();
  assert.equal(canceled, true);

  // Network error
  await assert.rejects(() => requestChatCompletion({
    baseUrl: 'http://127.0.0.1:9000/v1',
    model: 'm',
    messages: [],
    request: async () => { throw new TypeError('offline'); },
  }), error => error instanceof AiChatError && error.kind === 'network');

  // Caller abort
  const controller = new AbortController();
  controller.abort(new Error('stopped'));
  await assert.rejects(() => requestChatCompletion({
    baseUrl: 'http://127.0.0.1:9000/v1',
    model: 'm',
    messages: [],
    signal: controller.signal,
    request: async () => { throw new Error('aborted'); },
  }), error => error instanceof AiChatError && error.kind === 'aborted');

  // Timeout
  await assert.rejects(() => requestChatCompletion({
    baseUrl: 'http://127.0.0.1:9000/v1',
    model: 'm',
    messages: [],
    timeoutMs: 15,
    request: async (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new Error('timeout')));
    }),
  }), error => error instanceof AiChatError && error.kind === 'timeout');

  // Invalid JSON
  await assert.rejects(() => requestChatCompletion({
    baseUrl: 'http://127.0.0.1:9000/v1',
    model: 'm',
    messages: [],
    request: async () => new Response('not-json', { status: 200 }),
  }), error => error instanceof AiChatError && error.kind === 'invalid_response');
});

test('stripMarkdownCodeFence, isContextLengthError, and classifyDiscoveredModel behave consistently', () => {
  assert.equal(stripMarkdownCodeFence('```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(stripMarkdownCodeFence('plain text'), 'plain text');
  assert.equal(isContextLengthError({ error: 'too many tokens' }), true);
  assert.equal(isContextLengthError({ error: 'bad key' }), false);

  assert.equal(classifyDiscoveredModel({ kind: 'video' }, 'sora-1'), null);
  assert.deepEqual(
    classifyDiscoveredModel({ supported_endpoint_types: ['image-edit'], display_name: 'Flux Pro', owned_by: 'bfl' }, 'flux-pro'),
    { id: 'flux-pro', ownedBy: 'bfl', displayName: 'Flux Pro', suggestedKind: 'image', supportsEdit: true },
  );
  assert.deepEqual(
    classifyDiscoveredModel({ modalities: { input: ['text', 'image'], output: ['text'] } }, 'custom-vlm'),
    { id: 'custom-vlm', suggestedKind: 'text', supportsVision: true },
  );
});
