import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { assetsDDL } from '../src/assets/index.ts';
import { Operations, operationsDDL } from '../src/core/index.ts';
import { artDDL, artMetadata, artOperations, type ArtImageMetadata } from '../src/art/index.ts';
import { artRuntime, generateArtImage } from '../src/art/providers.ts';
import { runArtJob, startArtWorker } from '../src/art/worker.ts';
import type { readArtBranchState, readArtGroup } from '../src/art/index.ts';
type ArtBranchState = ReturnType<typeof readArtBranchState>;
type ArtGroup = ReturnType<typeof readArtGroup>;

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const gptEnv = {
  STH_GPT_IMAGE_API_KEY: 'test-image-key',
  STH_GPT_IMAGE_BASE_URL: 'https://image.test/v1',
  STH_GPT_IMAGE_MODEL: 'gpt-image-1',
  STH_GPT_IMAGE_SIZE: '1024x1024',
  STH_GPT_IMAGE_QUALITY: 'auto',
};

function pngVariant(index: number) {
  return Buffer.concat([png, Buffer.from([index])]).toString('base64');
}

function setup(t: TestContext) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(operationsDDL);
  db.exec(assetsDDL);
  db.exec(`
    CREATE TABLE IF NOT EXISTS media_images (
      media_id TEXT PRIMARY KEY, bytes BLOB NOT NULL, content_type TEXT NOT NULL, sha256 TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS text_model_connections (
      model_id TEXT PRIMARY KEY, base_url TEXT NOT NULL, model TEXT NOT NULL, version INTEGER NOT NULL, secret TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS text_model_settings (
      singleton INTEGER PRIMARY KEY, revision INTEGER NOT NULL, default_id TEXT
    ) STRICT;
  `);
  db.exec(artDDL);
  db.prepare(`INSERT INTO text_model_connections(model_id, base_url, model, version, secret)
    VALUES ('local-model', 'http://127.0.0.1:11434/v1', 'local-writer', 1, NULL)`).run();
  db.prepare(`INSERT INTO text_model_settings(singleton, revision, default_id) VALUES (1, 0, 'local-model')`).run();
  const core = new Operations(db, artOperations);
  function call<T>(operationId: string, input: object) {
    return core.invoke('web:owner', { operationId, input, stepId: randomUUID() }).result as T;
  }
  return { db, call };
}

function withGptEnv(t: TestContext) {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(gptEnv)) {
    previous.set(key, process.env[key]);
    process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

function fakeFetch() {
  const calls: { url: string; body: string | FormData | null }[] = [];
  let imageIndex = 0;
  const request: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? init.body : init?.body instanceof FormData ? init.body : null;
    calls.push({ url, body });
    if (url.endsWith('/chat/completions')) {
      const payload = JSON.parse(String(body)) as { messages: { content: string }[] };
      const prompt = payload.messages[0]?.content.includes('提示词整理助手');
      return Response.json({
        choices: [{ message: { content: prompt
          ? '```text\n雨后旧车站，暖黄灯，人物背对镜头，远处薄雾，电影感构图\n```'
          : '可以试试冷色站台和暖黄灯形成对比。' } }],
      });
    }
    if (url.endsWith('/images/generations') || url.endsWith('/images/edits')) {
      imageIndex += 1;
      return Response.json({ data: [{ b64_json: pngVariant(imageIndex) }] });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  return { request, calls };
}

test('art settings, branches, local draft contract and chat prompt refinement', async t => {
  withGptEnv(t);
  const { db, call } = setup(t);
  const settings = call<{ revision: number; promptPreview: boolean; services: { id: string; available: boolean }[] }>(
    'art.settings.read', {});
  assert.equal(settings.promptPreview, false);
  assert.equal(settings.services.find(item => item.id === 'gpt-image')?.available, true);
  const changed = call<{ revision: number; promptPreview: boolean }>('art.settings.change', {
    expectedRevision: settings.revision, promptPreview: true,
  });
  assert.equal(changed.promptPreview, true);

  const branch = call<ArtBranchState>('art.branch.open', { initialText: '雨后的旧车站，暖黄灯。' });
  assert.equal(branch.draft.text, '雨后的旧车站，暖黄灯。');
  assert.equal(branch.messages.length, 1);
  const saved = call<{ revision: number; text: string }>('art.draft.save', {
    branchId: branch.branch.branchId, expectedRevision: branch.draft.revision, text: '本地修改后的草稿',
  });
  assert.equal(saved.text, '本地修改后的草稿');
  assert.throws(() => call('art.draft.save', {
    branchId: branch.branch.branchId, expectedRevision: branch.draft.revision, text: '旧版本覆盖',
  }), { code: 'art_draft_conflict' });

  const sent = call<{ jobId: string; assistantMessage: { messageId: string } }>('art.chat.send', {
    branchId: branch.branch.branchId, text: '请帮我整理成提示词。', purpose: 'prompt',
  });
  const fake = fakeFetch();
  assert.equal(await runArtJob(db, new AbortController().signal, fake.request, gptEnv), true);
  assert.equal(fake.calls.length, 1);
  assert.ok(fake.calls[0]!.url.endsWith('/chat/completions'));
  assert.equal(await runArtJob(db, new AbortController().signal, fake.request, gptEnv), false);
  const after = call<ArtBranchState>('art.branch.read', { branchId: branch.branch.branchId });
  const assistant = after.messages.find(message => message.messageId === sent.assistantMessage.messageId);
  assert.equal(assistant?.status, 'complete');
  assert.match(assistant?.content ?? '', /雨后旧车站/);
  assert.doesNotMatch(assistant?.content ?? '', /```/);
});

test('real GPT Image generation and edit store assets with branch metadata and candidate groups', async t => {
  withGptEnv(t);
  const { db, call } = setup(t);
  const branch = call<ArtBranchState>('art.branch.open', { initialText: '旧车站的雨夜。' });
  const group = call<ArtGroup>('art.generate', {
    branchId: branch.branch.branchId, prompt: '雨后旧车站，暖黄灯', mode: 'generate', service: 'gpt-image', count: 2,
  });
  assert.equal(group.items.length, 2);
  assert.equal(group.status, 'queued');
  const fake = fakeFetch();
  assert.equal(await runArtJob(db, new AbortController().signal, fake.request, gptEnv), true);
  assert.equal(await runArtJob(db, new AbortController().signal, fake.request, gptEnv), true);
  assert.equal(fake.calls.length, 2);
  assert.ok(fake.calls.every(call => call.url.endsWith('/images/generations')));
  const complete = call<ArtGroup>('art.group.get', { groupId: group.groupId });
  assert.equal(complete.status, 'succeeded');
  assert.equal(complete.items.filter(item => item.status === 'succeeded').length, 2);
  const keys = complete.items.flatMap(item => item.imageKey ? [item.imageKey] : []);
  assert.equal(keys.length, 2);
  assert.equal(new Set(keys).size, 2);
  for (const key of keys) {
    const metadata = artMetadata(db, key);
    assert.equal(metadata.prompt, '雨后旧车站，暖黄灯');
    assert.equal(metadata.service, 'gpt-image');
    assert.equal(metadata.method, 'generate');
    assert.equal(metadata.groupId, group.groupId);
    assert.equal(metadata.parentKey, undefined);
  }
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM workspace_assets').get() as { count: number }).count, 2);

  const reference = keys[0]!;
  const edit = call<ArtGroup>('art.generate', {
    branchId: branch.branch.branchId, prompt: '把灯光改暖一些', mode: 'edit',
    referenceKey: reference, service: 'gpt-image', count: 1,
  });
  const editFake = fakeFetch();
  assert.equal(await runArtJob(db, new AbortController().signal, editFake.request, gptEnv), true);
  assert.ok(editFake.calls[0]!.url.endsWith('/images/edits'));
  assert.ok(editFake.calls[0]!.body instanceof FormData);
  const edited = call<ArtGroup>('art.group.get', { groupId: edit.groupId });
  const editedKey = edited.items[0]!.imageKey!;
  const metadata: ArtImageMetadata = artMetadata(db, editedKey);
  assert.equal(metadata.parentKey, reference);
  assert.equal(metadata.method, 'edit');
  assert.equal(metadata.prompt, '把灯光改暖一些');
});

test('expired leases are marked unconfirmed without redispatch; manual retry dispatches once', async t => {
  withGptEnv(t);
  const { db, call } = setup(t);
  const branch = call<ArtBranchState>('art.branch.open', { initialText: '雪夜的路灯。' });
  const group = call<ArtGroup>('art.generate', {
    branchId: branch.branch.branchId, prompt: '雪夜路灯', mode: 'generate', service: 'gpt-image', count: 1,
  });
  const itemId = group.items[0]!.itemId;
  db.prepare(`UPDATE art_generation_items SET status = 'running', lease_token = 'dead-worker', lease_until = ?, updated_at = ?
    WHERE item_id = ?`).run(Date.now() - 1_000, Date.now() - 1_000, itemId);
  const fake = fakeFetch();
  assert.equal(await runArtJob(db, new AbortController().signal, fake.request, gptEnv), false);
  assert.equal(fake.calls.length, 0);
  const recovered = call<ArtGroup>('art.group.get', { groupId: group.groupId });
  assert.equal(recovered.items[0]!.status, 'unknown');
  assert.match(recovered.items[0]!.error ?? '', /没有自动重复派发/);

  const retried = call<ArtGroup>('art.group.retry', { groupId: group.groupId });
  assert.equal(retried.items[0]!.status, 'queued');
  assert.equal(await runArtJob(db, new AbortController().signal, fake.request, gptEnv), true);
  assert.equal(fake.calls.length, 1);
  assert.equal(call<ArtGroup>('art.group.get', { groupId: group.groupId }).status, 'succeeded');
});

test('image keys can branch independently and metadata is empty for unrelated keys', async t => {
  withGptEnv(t);
  const { db, call } = setup(t);
  const assetId = randomUUID();
  db.prepare(`INSERT INTO workspace_assets(asset_id, kind, name, content_type, sha256, byte_length, bytes)
    VALUES (?, 'image', 'seed.png', 'image/png', ?, ?, ?)`).run(assetId, 'seed-sha', png.length, png);
  const key = `asset:${assetId}`;
  const first = call<ArtBranchState>('art.branch.open', { imageKey: key, initialText: '从这张图继续' });
  const second = call<ArtBranchState>('art.branch.open', { imageKey: key, conceptId: first.concept.conceptId });
  assert.equal(second.branch.branchId, first.branch.branchId);
  assert.equal(second.branch.imageKey, key);
  assert.deepEqual(artMetadata(db, 'asset:not-an-art-asset'), {});
});

test('ComfyUI generation and edit use the configured API workflows and upload the reference', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'sth-art-comfy-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const workflow = join(directory, 'workflow.json');
  const editWorkflow = join(directory, 'edit-workflow.json');
  writeFileSync(workflow, JSON.stringify({
    1: { class_type: 'CLIPTextEncode', inputs: { text: 'placeholder' } },
    2: { class_type: 'SaveImage', inputs: {} },
  }));
  writeFileSync(editWorkflow, JSON.stringify({
    1: { class_type: 'CLIPTextEncode', inputs: { text: 'placeholder' } },
    2: { class_type: 'SaveImage', inputs: {} },
    3: { class_type: 'LoadImage', inputs: { image: 'placeholder.png' } },
  }));
  const env = {
    STH_COMFY_URL: 'http://127.0.0.1:8188',
    STH_COMFY_WORKFLOW: workflow,
    STH_COMFY_PROMPT_NODE: '1',
    STH_COMFY_OUTPUT_NODE: '2',
    STH_COMFY_EDIT_WORKFLOW: editWorkflow,
    STH_COMFY_IMAGE_NODE: '3',
    STH_ART_POLL_MS: '100',
    STH_ART_IMAGE_TIMEOUT_MS: '5000',
  };
  const calls: { path: string; body: string | null; form?: FormData }[] = [];
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const body = typeof init?.body === 'string' ? init.body : null;
    calls.push({ path: url.pathname, body, ...(init?.body instanceof FormData ? { form: init.body } : {}) });
    if (url.pathname.endsWith('/upload/image')) return Response.json({ name: 'uploaded.png', subfolder: '' });
    if (url.pathname.endsWith('/prompt')) {
      const payload = JSON.parse(String(body)) as { prompt_id: string };
      return Response.json({ prompt_id: payload.prompt_id });
    }
    if (url.pathname.includes('/history/')) {
      const id = decodeURIComponent(url.pathname.split('/').at(-1) ?? '');
      return Response.json({
        [id]: {
          status: { status_str: 'success', completed: true },
          outputs: { 2: { images: [{ filename: 'out.png', subfolder: '', type: 'output' }] } },
        },
      });
    }
    if (url.pathname.endsWith('/view')) return new Response(png, { headers: { 'Content-Type': 'image/png' } });
    throw new Error(`Unexpected ComfyUI request: ${url.pathname}`);
  };
  const runtime = artRuntime(env);
  assert.equal(runtime.services.find(item => item.id === 'comfyui')?.capabilities.generate, true);
  assert.equal(runtime.services.find(item => item.id === 'comfyui')?.capabilities.edit, true);
  const generated = await generateArtImage('comfyui', {
    requestId: 'comfy-generate-1', method: 'generate', prompt: '雨后站台',
    signal: new AbortController().signal, request,
  }, env);
  assert.equal(generated.contentType, 'image/png');
  const firstPrompt = calls.find(call => call.path.endsWith('/prompt'))!;
  const firstGraph = JSON.parse(firstPrompt.body!).prompt as Record<string, { inputs: Record<string, unknown> }>;
  assert.equal(firstGraph['1']!.inputs.text, '雨后站台');
  assert.equal(firstGraph['3'], undefined);

  const edited = await generateArtImage('comfyui', {
    requestId: 'comfy-edit-1', method: 'edit', prompt: '把灯光改暖',
    reference: { bytes: png, contentType: 'image/png' }, signal: new AbortController().signal, request,
  }, env);
  assert.equal(edited.contentType, 'image/png');
  assert.ok(calls.some(call => call.path.endsWith('/upload/image') && call.form?.get('image')));
  const prompts = calls.filter(call => call.path.endsWith('/prompt'));
  const editGraph = JSON.parse(prompts[1]!.body!).prompt as Record<string, { inputs: Record<string, unknown> }>;
  assert.equal(editGraph['1']!.inputs.text, '把灯光改暖');
  assert.equal(editGraph['3']!.inputs.image, 'uploaded.png');

  const noEdit = { ...env } as Record<string, string | undefined>;
  delete noEdit.STH_COMFY_EDIT_WORKFLOW;
  delete noEdit.STH_COMFY_IMAGE_NODE;
  assert.equal(artRuntime(noEdit).services.find(item => item.id === 'comfyui')?.capabilities.edit, false);
  await assert.rejects(generateArtImage('comfyui', {
    requestId: 'comfy-edit-unsupported', method: 'edit', prompt: '修改',
    reference: { bytes: png, contentType: 'image/png' }, signal: new AbortController().signal, request,
  }, noEdit), /改图工作流/);
});

test('startArtWorker returns a stop function that shuts down cleanly', async t => {
  const { db } = setup(t);
  const stop = startArtWorker(db, { request: fakeFetch().request, env: gptEnv });
  assert.equal(typeof stop, 'function');
  await stop();
  await stop();
});

test('DB-stored model router supports optional empty key, encrypted secret, auto fallback to chat, and clear', async t => {
  const { db, call } = setup(t);
  const initial = call<{
    revision: number;
    router: { baseUrl: string; model: string; protocol: string; size: string; hasKey: boolean; activeSource: string };
    services: { id: string; label: string; available: boolean }[];
  }>('art.settings.read', {});
  assert.equal(initial.router.activeSource, 'none');

  const secret = 'magpie-secret-test-key';
  const saved = call<typeof initial>('art.settings.change', {
    expectedRevision: initial.revision,
    router: {
      baseUrl: 'http://127.0.0.1:3425/v1/',
      model: 'auto/gemini-image',
      protocol: 'auto',
      size: '1024x1536',
      apiKey: secret,
    },
  });
  assert.equal(saved.router.baseUrl, 'http://127.0.0.1:3425/v1');
  assert.equal(saved.router.model, 'auto/gemini-image');
  assert.equal(saved.router.protocol, 'auto');
  assert.equal(saved.router.size, '1024x1536');
  assert.equal(saved.router.hasKey, true);
  assert.equal(saved.router.activeSource, 'router');
  assert.equal(saved.services.find(item => item.id === 'gpt-image')?.label, '模型路由');
  assert.equal(saved.services.find(item => item.id === 'gpt-image')?.available, true);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM art_router_config').all()).includes(secret));
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM operation_receipts').all()).includes(secret));

  // Changing URL without apiKey clears saved secret instead of leaking it to another endpoint.
  const moved = call<typeof initial>('art.settings.change', {
    expectedRevision: saved.revision,
    router: { baseUrl: 'http://127.0.0.1:3426/v1', model: 'flux-dev', protocol: 'auto' },
  });
  assert.equal(moved.router.hasKey, false);

  // Auto protocol falls back from 404 /images/generations to /chat/completions and omits Authorization when key is empty.
  const seen: { url: string; auth: string | null }[] = [];
  const fallbackFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    seen.push({ url, auth: new Headers(init?.headers).get('Authorization') });
    if (url.endsWith('/images/generations')) return new Response('not found', { status: 404 });
    if (url.endsWith('/chat/completions')) {
      return Response.json({
        choices: [{ message: { content: `![img](data:image/png;base64,${pngVariant(3)})` } }],
      });
    }
    throw new Error(`Unexpected url: ${url}`);
  };
  const router = { baseUrl: 'http://127.0.0.1:3426/v1', model: 'flux-dev', protocol: 'auto' as const, size: '1024x1024', quality: 'auto' };
  const gen = await generateArtImage('gpt-image', {
    requestId: 'router-auto-1', method: 'generate', prompt: '雪夜灯塔',
    signal: new AbortController().signal, request: fallbackFetch,
  }, {}, router);
  assert.equal(gen.contentType, 'image/png');
  assert.equal(gen.parameters.protocol, 'chat');
  assert.deepEqual(seen.map(s => s.url), [
    'http://127.0.0.1:3426/v1/images/generations',
    'http://127.0.0.1:3426/v1/chat/completions',
  ]);
  assert.ok(seen.every(s => s.auth === null));

  // Explicit chat edit sends multimodal reference image.
  let editBody = '';
  const editFetch: typeof fetch = async (_input, init) => {
    editBody = String(init?.body ?? '');
    return Response.json({
      choices: [{ message: { images: [{ image_url: { url: `data:image/png;base64,${pngVariant(4)}` } }] } }],
    });
  };
  const edited = await generateArtImage('gpt-image', {
    requestId: 'router-chat-edit-1', method: 'edit', prompt: '把天色改暗',
    reference: { bytes: png, contentType: 'image/png' },
    signal: new AbortController().signal, request: editFetch,
  }, {}, { ...router, protocol: 'chat' });
  assert.equal(edited.contentType, 'image/png');
  assert.match(editBody, /"type":"image_url"/);

  const cleared = call<typeof initial>('art.settings.change', {
    expectedRevision: moved.revision,
    router: { baseUrl: '', model: '' },
  });
  assert.equal(cleared.router.activeSource, 'none');
  assert.equal(cleared.router.hasKey, false);
});

test('auto service prefers web-configured model router over ComfyUI for generation', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'sth-art-priority-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const workflow = join(directory, 'workflow.json');
  writeFileSync(workflow, JSON.stringify({
    1: { class_type: 'CLIPTextEncode', inputs: { text: 'placeholder' } },
    2: { class_type: 'SaveImage', inputs: {} },
  }));
  const envPatch = {
    STH_COMFY_URL: 'http://127.0.0.1:8188',
    STH_COMFY_WORKFLOW: workflow,
    STH_COMFY_PROMPT_NODE: '1',
    STH_COMFY_OUTPUT_NODE: '2',
  };
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(envPatch)) {
    previous.set(key, process.env[key]);
    process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const { call } = setup(t);
  const initial = call<{ revision: number; defaultService: string }>('art.settings.read', {});
  assert.equal(initial.defaultService, 'auto');
  call('art.settings.change', {
    expectedRevision: initial.revision,
    router: { baseUrl: 'http://127.0.0.1:3425/v1', model: 'codex/gpt-image-2', protocol: 'auto' },
  });
  const branch = call<ArtBranchState>('art.branch.open', { initialText: '海边晨雾' });
  const group = call<ArtGroup>('art.generate', {
    branchId: branch.branch.branchId, prompt: '海边晨雾', mode: 'generate', service: 'auto', count: 1,
  });
  assert.equal(group.service, 'gpt-image');
});
