import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, request, type IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { openDatabase } from '../src/database.ts';
import { createApp } from '../src/server.ts';
import { registerCleanup } from './cleanup.ts';

async function startTestApp(
  t: TestContext,
  options: { remote?: boolean; password?: string; directory?: string; cleanupDir?: boolean } = {},
) {
  const directory = options.directory ?? (await mkdtemp(join(tmpdir(), 'sth-web-events-')));
  const db = openDatabase(directory);
  const password = options.password ?? 'events-test-password';
  const settings = options.remote
    ? { publicOrigin: 'https://sth.example.test', webPassword: password }
    : {};
  const server = createApp(db, settings);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as { port: number }).port;
  const host = options.remote ? 'sth.example.test' : `127.0.0.1:${port}`;
  const origin = options.remote ? 'https://sth.example.test' : `http://127.0.0.1:${port}`;

  registerCleanup(t, async () => {
    await new Promise<void>(resolve => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
    if (db.isOpen) db.close();
    if (options.cleanupDir ?? !options.directory) {
      await rm(directory, { recursive: true, force: true });
    }
  });

  function call(
    path: string,
    opts: {
      method?: string;
      origin?: string;
      headers?: Record<string, string>;
      data?: unknown;
    } = {},
  ) {
    const data = opts.data === undefined ? undefined : JSON.stringify(opts.data);
    return new Promise<{ status: number; headers: IncomingHttpHeaders; text: string; value: any }>((resolve, reject) => {
      const req = request(
        `http://127.0.0.1:${port}${path}`,
        {
          method: opts.method ?? (data ? 'POST' : 'GET'),
          headers: {
            host,
            ...(opts.origin === '' ? {} : { origin: opts.origin ?? origin }),
            ...(data ? { 'content-type': 'application/json' } : {}),
            ...opts.headers,
          },
        },
        res => {
          const chunks: Buffer[] = [];
          res.on('data', chunk => chunks.push(Buffer.from(chunk)));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            resolve({
              status: res.statusCode!,
              headers: res.headers,
              text,
              value: text ? JSON.parse(text) : undefined,
            });
          });
        },
      );
      req.on('error', reject);
      req.end(data);
    });
  }

  return { db, server, port, host, origin, directory, password, call };
}

function openSseClient(port: number, headers: Record<string, string>) {
  const received: { event: string; data: unknown }[] = [];
  let buffer = '';
  let status = 0;
  let resHeaders: IncomingHttpHeaders = {};

  const ready = new Promise<void>((resolve, reject) => {
    const req = request(
      `http://127.0.0.1:${port}/api/web/events`,
      { method: 'GET', headers: { accept: 'text/event-stream', ...headers } },
      res => {
        status = res.statusCode ?? 0;
        resHeaders = res.headers;
        res.setEncoding('utf8');
        res.on('data', chunk => {
          buffer += chunk;
          const parts = buffer.split('\n\n');
          buffer = parts.pop() ?? '';
          for (const frame of parts) {
            if (frame.startsWith(':')) {
              resolve();
              continue;
            }
            let event = 'message';
            const dataLines: string[] = [];
            for (const line of frame.split('\n')) {
              if (line.startsWith('event:')) event = line.slice(6).trim();
              else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
            }
            if (dataLines.length) {
              received.push({ event, data: JSON.parse(dataLines.join('\n')) });
            }
          }
        });
        res.on('end', () => resolve());
      },
    );
    req.on('error', reject);
    req.end();
  });

  async function waitForCount(count: number, timeoutMs = 3000) {
    const start = Date.now();
    while (received.length < count) {
      if (Date.now() - start > timeoutMs) {
        throw new Error(`Timed out waiting for ${count} SSE events (got ${received.length})`);
      }
      await new Promise(r => setTimeout(r, 20));
    }
    return received.slice(0, count);
  }

  return {
    ready,
    received,
    waitForCount,
    status: () => status,
    headers: () => resHeaders,
  };
}

test('SSE broadcasts web and harness commits, skips reads/replays, and closes cleanly with active clients', async t => {
  const app = await startTestApp(t);
  const sse = openSseClient(app.port, { host: app.host });
  await sse.ready;
  assert.equal(sse.status(), 200);
  assert.match(String(sse.headers()['content-type']), /^text\/event-stream/);

  const projectStep = randomUUID();
  const created = await app.call('/api/web/invoke', {
    data: { operationId: 'project.create', stepId: projectStep, input: { title: 'SSE 作品' } },
  });
  assert.equal(created.status, 200);
  const projectId = created.value.result.projectId as string;

  // Replayed receipt must NOT emit a second SSE event.
  const replay = await app.call('/api/web/invoke', {
    data: { operationId: 'project.create', stepId: projectStep, input: { title: 'SSE 作品' } },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.value.replayed, true);

  // Read operations must NOT emit SSE events.
  await app.call('/api/web/invoke', {
    data: { operationId: 'project.list', stepId: randomUUID(), input: {} },
  });

  // Pair a harness client and perform a harness write.
  const codeRes = await app.call('/api/web/connections/code', { data: {} });
  const claimRes = await app.call('/api/v1/personal-operations/claim', {
    origin: '',
    data: { code: codeRes.value.code, clientName: 'SSE Test Harness' },
  });
  assert.equal(claimRes.status, 200);

  const chapterRes = await app.call('/api/v1/personal-operations/invoke', {
    origin: '',
    headers: { authorization: `Bearer ${claimRes.value.token}` },
    data: { operationId: 'chapter.create', stepId: randomUUID(), input: { projectId, title: '第一章' } },
  });
  assert.equal(chapterRes.status, 200);

  const events = await sse.waitForCount(2);
  // Give loop a tick to catch any accidental third event from replay/read.
  await new Promise(r => setTimeout(r, 40));
  assert.equal(sse.received.length, 2);

  assert.equal(events[0]!.event, 'write');
  assert.deepEqual(
    {
      type: (events[0]!.data as any).type,
      operationId: (events[0]!.data as any).operationId,
      source: (events[0]!.data as any).source,
      projectId: (events[0]!.data as any).projectId,
    },
    { type: 'write', operationId: 'project.create', source: 'web', projectId },
  );

  assert.equal(events[1]!.event, 'write');
  assert.deepEqual(
    {
      type: (events[1]!.data as any).type,
      operationId: (events[1]!.data as any).operationId,
      source: (events[1]!.data as any).source,
      projectId: (events[1]!.data as any).projectId,
    },
    { type: 'write', operationId: 'chapter.create', source: 'harness', projectId },
  );

  // Verify server.close() finishes promptly even with open SSE stream.
  await Promise.race([
    new Promise<void>(resolve => app.server.close(() => resolve())),
    new Promise((_, reject) => setTimeout(() => reject(new Error('server.close timed out')), 1500)),
  ]);
});

test('Remote auth protects /api/web/events and /api/web/preferences without Basic popup on SSE', async t => {
  const app = await startTestApp(t, { remote: true });
  const unauthEvents = await app.call('/api/web/events', {
    headers: { accept: 'text/event-stream' },
  });
  assert.equal(unauthEvents.status, 401);
  assert.equal(unauthEvents.headers['www-authenticate'], undefined);

  const unauthPrefs = await app.call('/api/web/preferences');
  assert.equal(unauthPrefs.status, 401);

  const putUnauthPrefs = await app.call('/api/web/preferences', {
    method: 'PUT',
    data: { reader: { theme: 'night' } },
  });
  assert.equal(putUnauthPrefs.status, 401);

  const login = await app.call('/api/web/session/login', {
    method: 'POST',
    data: { password: app.password },
  });
  assert.equal(login.status, 200);
  const cookie = String(login.headers['set-cookie']?.[0]).split(';', 1)[0]!;

  const authedSse = openSseClient(app.port, { host: app.host, origin: app.origin, cookie });
  await authedSse.ready;
  assert.equal(authedSse.status(), 200);
});

test('Web preferences keep schema v4, merge partial updates, validate inputs, persist reopen, and notify SSE', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sth-web-prefs-persist-'));
  registerCleanup(t, async () => rm(directory, { recursive: true, force: true }));

  const first = await startTestApp(t, { directory, cleanupDir: false });
  assert.equal(first.db.prepare('PRAGMA user_version').get()?.user_version, 4);
  assert.equal(first.db.prepare("SELECT strict FROM pragma_table_list WHERE name = 'web_preferences'").get()?.strict, 1);

  const sse = openSseClient(first.port, { host: first.host });
  await sse.ready;

  const initial = await first.call('/api/web/preferences');
  assert.equal(initial.status, 200);
  assert.deepEqual(initial.value, { reader: {}, resumeScenes: {}, covers: {} });

  const invalidField = await first.call('/api/web/preferences', {
    method: 'PUT',
    data: { unknownField: true },
  });
  assert.equal(invalidField.status, 400);

  const invalidTheme = await first.call('/api/web/preferences', {
    method: 'PUT',
    data: { reader: { theme: 'neon' } },
  });
  assert.equal(invalidTheme.status, 400);

  const invalidDensity = await first.call('/api/web/preferences', {
    method: 'PUT',
    data: { reader: { density: 'huge' } },
  });
  assert.equal(invalidDensity.status, 400);

  const invalidId = await first.call('/api/web/preferences', {
    method: 'PUT',
    data: { resumeScenes: { 'bad id/1': 'scene-1' } },
  });
  assert.equal(invalidId.status, 400);

  const deviceA = await first.call('/api/web/preferences', {
    method: 'PUT',
    data: {
      reader: { theme: 'night', size: 'large' },
      resumeScenes: { projA: 'sceneA1' },
      covers: { projA: 'assetA1' },
    },
  });
  assert.equal(deviceA.status, 200);

  const deviceB = await first.call('/api/web/preferences', {
    method: 'PUT',
    data: {
      reader: { spacing: 'relaxed', density: 'comfortable' },
      resumeScenes: { projB: 'sceneB1' },
    },
  });
  assert.equal(deviceB.status, 200);
  assert.deepEqual(deviceB.value, {
    reader: { theme: 'night', size: 'large', spacing: 'relaxed', density: 'comfortable' },
    resumeScenes: { projA: 'sceneA1', projB: 'sceneB1' },
    covers: { projA: 'assetA1' },
  });

  // Deleting an entry via empty string works cleanly.
  const deletedCover = await first.call('/api/web/preferences', {
    method: 'PUT',
    data: { covers: { projA: '' } },
  });
  assert.equal(deletedCover.status, 200);
  assert.deepEqual(deletedCover.value.covers, {});

  const events = await sse.waitForCount(3);
  assert.ok(events.every(e => e.event === 'preferences'));

  // Close first app and DB, reopen against same directory to verify SQLite persistence.
  await new Promise<void>(resolve => {
    first.server.close(() => resolve());
    first.server.closeAllConnections();
  });
  first.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  first.db.close();

  const second = await startTestApp(t, { directory, cleanupDir: false });
  const reloaded = await second.call('/api/web/preferences');
  assert.equal(reloaded.status, 200);
  assert.deepEqual(reloaded.value, {
    reader: { theme: 'night', size: 'large', spacing: 'relaxed', density: 'comfortable' },
    resumeScenes: { projA: 'sceneA1', projB: 'sceneB1' },
    covers: {},
  });
});

test('Web origins default to lan, enforce owner auth, validate inputs, persist across reopen, and notify SSE', async t => {
  const localApp = await startTestApp(t);
  const localOrigins = await localApp.call('/api/web/origins');
  assert.equal(localOrigins.status, 200);
  assert.deepEqual(localOrigins.value, { current: 'local', preferred: 'lan' });

  const directory = await mkdtemp(join(tmpdir(), 'sth-web-origins-'));
  registerCleanup(t, async () => rm(directory, { recursive: true, force: true }));
  const password = 'origins-test-password';

  async function openDualApp(dir: string) {
    const db = openDatabase(dir);
    let app!: ReturnType<typeof createApp>;
    const server = createServer((req, res) => app.emit('request', req, res));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = (server.address() as { port: number }).port;
    const lanOrigin = `http://192.168.1.20:${port}`;
    const publicOrigin = 'https://sth.example.test';
    app = createApp(db, { lanOrigin, publicOrigin, webPassword: password });
    registerCleanup(t, async () => {
      app.close();
      await new Promise<void>(resolve => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      if (db.isOpen) db.close();
    });
    function call(
      path: string,
      opts: { method?: string; host?: string; origin?: string; headers?: Record<string, string>; data?: unknown } = {},
    ) {
      const data = opts.data === undefined ? undefined : JSON.stringify(opts.data);
      return new Promise<{ status: number; headers: IncomingHttpHeaders; value: any }>((resolve, reject) => {
        const req = request(
          `http://127.0.0.1:${port}${path}`,
          {
            method: opts.method ?? (data ? 'POST' : 'GET'),
            headers: {
              host: opts.host ?? 'sth.example.test',
              ...(opts.origin === '' ? {} : { origin: opts.origin ?? publicOrigin }),
              ...(data ? { 'content-type': 'application/json' } : {}),
              ...opts.headers,
            },
          },
          res => {
            const chunks: Buffer[] = [];
            res.on('data', chunk => chunks.push(Buffer.from(chunk)));
            res.on('end', () => {
              const text = Buffer.concat(chunks).toString('utf8');
              resolve({ status: res.statusCode!, headers: res.headers, value: text ? JSON.parse(text) : undefined });
            });
          },
        );
        req.on('error', reject);
        req.end(data);
      });
    }
    return { db, server, app, port, lanOrigin, publicOrigin, call };
  }

  const first = await openDualApp(directory);
  assert.equal((await first.call('/api/web/origins')).status, 401);
  assert.equal((await first.call('/api/web/origins', { method: 'PUT', data: { preferred: 'public' } })).status, 401);

  const login = await first.call('/api/web/session/login', { data: { password } });
  assert.equal(login.status, 200);
  const cookie = String(login.headers['set-cookie']?.[0]).split(';', 1)[0]!;

  const sse = openSseClient(first.port, { host: 'sth.example.test', origin: first.publicOrigin, cookie });
  await sse.ready;

  const fromPublic = await first.call('/api/web/origins', { headers: { cookie } });
  assert.equal(fromPublic.status, 200);
  assert.deepEqual(fromPublic.value, {
    current: 'public',
    preferred: 'lan',
    lanOrigin: first.lanOrigin,
    publicOrigin: first.publicOrigin,
  });

  const fromLan = await first.call('/api/web/origins', {
    host: `192.168.1.20:${first.port}`,
    origin: first.lanOrigin,
    headers: { cookie },
  });
  assert.equal(fromLan.status, 200);
  assert.equal(fromLan.value.current, 'lan');
  assert.equal(fromLan.value.preferred, 'lan');

  const fromLoopback = await first.call('/api/web/origins', {
    host: `127.0.0.1:${first.port}`,
    origin: `http://127.0.0.1:${first.port}`,
    headers: { cookie },
  });
  assert.equal(fromLoopback.status, 200);
  assert.equal(fromLoopback.value.current, 'local');

  assert.equal((await first.call('/api/web/origins', { method: 'PUT', headers: { cookie }, data: { preferred: 'vpn' } })).status, 400);
  assert.equal((await first.call('/api/web/origins', { method: 'PUT', headers: { cookie }, data: { preferred: 'lan', extra: true } })).status, 400);

  const updated = await first.call('/api/web/origins', {
    method: 'PUT',
    headers: { cookie },
    data: { preferred: 'public' },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.value.preferred, 'public');

  const events = await sse.waitForCount(1);
  assert.equal(events[0]?.event, 'preferences');

  // Ensure /api/web/preferences keeps its exact shape without leaking preferredOrigin.
  const prefs = await first.call('/api/web/preferences', { headers: { cookie } });
  assert.equal(prefs.status, 200);
  assert.deepEqual(prefs.value, { reader: {}, resumeScenes: {}, covers: {} });

  first.app.close();
  await new Promise<void>(resolve => {
    first.server.close(() => resolve());
    first.server.closeAllConnections();
  });
  first.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  first.db.close();

  const second = await openDualApp(directory);
  assert.equal(second.db.prepare('PRAGMA user_version').get()?.user_version, 4);
  const login2 = await second.call('/api/web/session/login', { data: { password } });
  const cookie2 = String(login2.headers['set-cookie']?.[0]).split(';', 1)[0]!;
  const reloaded = await second.call('/api/web/origins', { headers: { cookie: cookie2 } });
  assert.equal(reloaded.status, 200);
  assert.equal(reloaded.value.preferred, 'public');
});
