import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { openDatabase } from '../src/database.ts';
import { createApp } from '../src/server.ts';

const password = ['session', 'test', 'password'].join('-');
const basic = 'Basic ' + Buffer.from('sth:' + password).toString('base64');

async function serverFor(t: TestContext, options: boolean | { lan?: boolean; password?: string; directory?: string } = false) {
  const lan = typeof options === 'boolean' ? options : options.lan ?? false;
  const webPassword = typeof options === 'object' && options.password ? options.password : password;
  const directory = typeof options === 'object' && options.directory ? options.directory : await mkdtemp(join(tmpdir(), 'sth-web-session-'));
  const db = openDatabase(directory);
  let app: ReturnType<typeof createApp>;
  const server = createServer((req, res) => app.emit('request', req, res));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as { port: number }).port;
  const publicOrigin = 'https://sth.example.test';
  const lanOrigin = `http://192.168.1.20:${port}`;
  app = createApp(db, { publicOrigin, ...(lan ? { lanOrigin } : {}), webPassword });
  t.after(async () => {
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
    if (db.isOpen) db.close();
    if (!(typeof options === 'object' && options.directory)) await rm(directory, { recursive: true, force: true });
  });
  const call = (path: string, options: { method?: string; host?: string; origin?: string; cookie?: string; authorization?: string; cfIp?: string; data?: unknown } = {}) => {
    const host = options.host ?? 'sth.example.test';
    const origin = options.origin ?? 'https://sth.example.test';
    const data = options.data === undefined ? undefined : JSON.stringify(options.data);
    return new Promise<{ status: number; headers: import('node:http').IncomingHttpHeaders; text: string; value: any }>((resolve, reject) => {
      const req = request(`http://127.0.0.1:${port}${path}`, { method: options.method ?? (data ? 'POST' : 'GET'), headers: {
        host, ...(origin ? { origin } : {}), ...(data ? { 'content-type': 'application/json' } : {}),
        ...(options.cookie ? { cookie: options.cookie } : {}), ...(options.authorization ? { authorization: options.authorization } : {}),
        ...(options.cfIp ? { 'cf-connecting-ip': options.cfIp } : {}),
      } }, res => {
        const chunks: Buffer[] = [];
        res.on('data', chunk => chunks.push(Buffer.from(chunk)));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode!, headers: res.headers, text, value: text ? JSON.parse(text) : undefined });
        });
      });
      req.on('error', reject);
      req.end(data);
    });
  };
  return { db, port, call, publicOrigin, lanOrigin };
}

test('HTTPS login issues an HttpOnly Secure session, logout revokes it, and Basic remains compatible', async t => {
  const f = await serverFor(t);
  assert.equal(f.db.prepare('PRAGMA user_version').get()?.user_version, 4);
  assert.equal(f.db.prepare("SELECT strict FROM pragma_table_list WHERE name = 'web_sessions'").get()?.strict, 1);
  const anonymous = await f.call('/api/web/session');
  assert.deepEqual(anonymous.value, { authRequired: true, authenticated: false, mode: 'none' });
  const login = await f.call('/api/web/session/login', { method: 'POST', data: { password } });
  assert.equal(login.status, 200);
  const setCookie = String(login.headers['set-cookie']?.[0]);
  assert.match(setCookie, /^sth_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$/);
  const cookie = setCookie.split(';', 1)[0]!;
  const token = cookie.slice('sth_session='.length);
  assert.notEqual(f.db.prepare('SELECT token_digest FROM web_sessions').get()?.token_digest, token);
  assert.equal((await f.call('/api/web/session', { cookie })).value.mode, 'session');
  assert.equal((await f.call('/api/web/catalog', { cookie })).status, 200);

  const logout = await f.call('/api/web/session/logout', { method: 'POST', cookie });
  assert.equal(logout.status, 200);
  assert.match(String(logout.headers['set-cookie']?.[0]), /Max-Age=0; Secure$/);
  assert.equal((await f.call('/api/web/session', { cookie })).value.mode, 'none');
  assert.equal((await f.call('/api/web/catalog', { cookie })).status, 401);

  const legacy = await f.call('/api/web/catalog', { authorization: basic });
  assert.equal(legacy.status, 200);
  assert.equal((await f.call('/api/web/session', { authorization: basic })).value.mode, 'basic');
  const denied = await f.call('/api/web/catalog');
  assert.equal(denied.status, 401);
  assert.match(String(denied.headers['www-authenticate']), /^Basic/);
});

test('Cloudflare visitors have separate buckets and forged headers on direct requests are ignored', async t => {
  const f = await serverFor(t);
  for (const cfIp of ['203.0.113.10', '203.0.113.11']) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const denied = await f.call('/api/web/session/login', { method: 'POST', data: { password: 'wrong' }, cfIp });
      assert.equal(denied.status, 401);
    }
  }
  assert.equal((await f.call('/api/web/session/login', { method: 'POST', data: { password }, cfIp: '203.0.113.10' })).status, 429);
  assert.equal((await f.call('/api/web/session/login', { method: 'POST', data: { password }, cfIp: '203.0.113.11' })).status, 429);
  const direct = await serverFor(t, true);
  const lan = { host: new URL(direct.lanOrigin).host, origin: direct.lanOrigin };
  for (let attempt = 0; attempt < 5; attempt++) {
    await direct.call('/api/web/session/login', { ...lan, method: 'POST', data: { password: 'wrong' }, cfIp: `198.51.100.${attempt}` });
  }
  assert.equal((await direct.call('/api/web/session/login', { ...lan, method: 'POST', data: { password: 'wrong' }, cfIp: '198.51.100.99' })).status, 429);
});

test('Basic failures join the same limiter while valid Basic and rotated sessions retain their respective semantics', async t => {
  const f = await serverFor(t);
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await f.call('/api/web/catalog', { authorization: 'Basic ' + Buffer.from('sth:wrong').toString('base64') })).status, 401);
  }
  assert.equal((await f.call('/api/web/catalog', { authorization: basic })).status, 200);

  const directory = await mkdtemp(join(tmpdir(), 'sth-web-session-restart-'));
  const first = await serverFor(t, { directory });
  const login = await first.call('/api/web/session/login', { method: 'POST', data: { password } });
  const cookie = String(login.headers['set-cookie']?.[0]).split(';', 1)[0];
  const sameApp = createApp(first.db, { publicOrigin: first.publicOrigin, webPassword: password });
  // GET /api/web/session always answers 200 with an authenticated flag, so assert the flag.
  const requestWith = (app: ReturnType<typeof createApp>) => new Promise<boolean>(resolve => {
    const server = createServer((req, res) => app.emit('request', req, res));
    server.listen(0, '127.0.0.1', async () => {
      const port = (server.address() as { port: number }).port;
      const req = request(`http://127.0.0.1:${port}/api/web/session`, { headers: { host: 'sth.example.test', origin: 'https://sth.example.test', cookie } }, res => {
        const chunks: Buffer[] = [];
        res.on('data', chunk => chunks.push(Buffer.from(chunk)));
        res.on('end', () => {
          const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          server.close(); server.closeAllConnections(); resolve(value.authenticated === true);
        });
      });
      req.end();
    });
  });
  assert.equal(await requestWith(sameApp), true);
  first.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  if (first.db.isOpen) first.db.close();
  const rotatedDb = openDatabase(directory);
  const rotated = createApp(rotatedDb, { publicOrigin: first.publicOrigin, webPassword: password + '-rotated' });
  assert.equal(await requestWith(rotated), false);
  assert.equal(rotatedDb.prepare('PRAGMA user_version').get()?.user_version, 4);
  rotatedDb.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  if (rotatedDb.isOpen) rotatedDb.close();
});

test('runtime cleanup removes expired and revoked rows without touching valid sessions', async t => {
  const f = await serverFor(t);
  const login = await f.call('/api/web/session/login', { method: 'POST', data: { password } });
  const cookie = String(login.headers['set-cookie']?.[0]).split(';', 1)[0];
  f.db.prepare("UPDATE web_sessions SET expires_at = ?").run('2000-01-01T00:00:00.000Z');
  const cleanup = (await import('../src/web-session.ts')).cleanupWebSessions;
  cleanup(f.db);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM web_sessions').get()?.n, 0);
  const valid = await f.call('/api/web/session/login', { method: 'POST', data: { password } });
  assert.equal(valid.status, 200);
  cleanup(f.db);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM web_sessions').get()?.n, 1);
  assert.equal((await f.call('/api/web/session', { cookie: String(valid.headers['set-cookie']?.[0]).split(';', 1)[0] })).status, 200);
});

test('LAN HTTP sessions omit Secure and password failures are rate limited', async t => {
  const f = await serverFor(t, true);
  const lan = { host: new URL(f.lanOrigin).host, origin: f.lanOrigin };
  for (let attempt = 0; attempt < 5; attempt++) {
    const failed = await f.call('/api/web/session/login', { ...lan, method: 'POST', data: { password: 'wrong' } });
    assert.equal(failed.status, 401);
    assert.equal(failed.value.code, 'login_failed');
  }
  const limited = await f.call('/api/web/session/login', { ...lan, method: 'POST', data: { password } });
  assert.equal(limited.status, 429);
  assert.equal(limited.value.code, 'login_rate_limited');
});

test('LAN login cookie works over private HTTP without Secure and foreign hosts/origins stay blocked', async t => {
  const f = await serverFor(t, true);
  const lan = { host: new URL(f.lanOrigin).host, origin: f.lanOrigin };
  const login = await f.call('/api/web/session/login', { ...lan, method: 'POST', data: { password } });
  assert.equal(login.status, 200);
  const setCookie = String(login.headers['set-cookie']?.[0]);
  assert.match(setCookie, /^sth_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000$/);
  const cookie = setCookie.split(';', 1)[0]!;
  assert.equal((await f.call('/api/web/catalog', { ...lan, cookie })).status, 200);
  assert.equal((await f.call('/api/web/session', { ...lan, host: '192.168.1.21:' + f.port, cookie })).status, 403);
  assert.equal((await f.call('/api/web/session', { ...lan, origin: 'http://192.168.1.21:' + f.port, cookie })).status, 403);
  assert.equal((await f.call('/api/web/session/login', { ...lan, origin: 'http://evil.test', method: 'POST', data: { password } })).status, 403);
});

test('web sessions do not alter the independent personal-operations Bearer flow', async t => {
  const f = await serverFor(t);
  const pairing = await f.call('/api/web/connections/code', { method: 'POST', authorization: basic, data: {} });
  assert.equal(pairing.status, 200);
  const claim = await f.call('/api/v1/personal-operations/claim', { origin: '', method: 'POST', data: { code: pairing.value.code, clientName: 'session isolation test' } });
  assert.equal(claim.status, 200);
  const personal = await f.call('/api/v1/personal-operations/catalog', { origin: '', method: 'POST', authorization: 'Bearer ' + claim.value.token, data: {} });
  assert.equal(personal.status, 200);
  assert.ok(Array.isArray(personal.value.operations));
});
