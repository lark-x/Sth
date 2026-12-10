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

async function serverFor(t: TestContext, lan = false) {
  const directory = await mkdtemp(join(tmpdir(), 'sth-web-session-'));
  const db = openDatabase(directory);
  let app: ReturnType<typeof createApp>;
  const server = createServer((req, res) => app.emit('request', req, res));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as { port: number }).port;
  const publicOrigin = 'https://sth.example.test';
  const lanOrigin = `http://192.168.1.20:${port}`;
  app = createApp(db, { publicOrigin, ...(lan ? { lanOrigin } : {}), webPassword: password });
  t.after(async () => {
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
    db.close();
    await rm(directory, { recursive: true, force: true });
  });
  const call = (path: string, options: { method?: string; host?: string; origin?: string; cookie?: string; authorization?: string; data?: unknown } = {}) => {
    const host = options.host ?? 'sth.example.test';
    const origin = options.origin ?? 'https://sth.example.test';
    const data = options.data === undefined ? undefined : JSON.stringify(options.data);
    return new Promise<{ status: number; headers: import('node:http').IncomingHttpHeaders; text: string; value: any }>((resolve, reject) => {
      const req = request(`http://127.0.0.1:${port}${path}`, { method: options.method ?? (data ? 'POST' : 'GET'), headers: {
        host, ...(origin ? { origin } : {}), ...(data ? { 'content-type': 'application/json' } : {}),
        ...(options.cookie ? { cookie: options.cookie } : {}), ...(options.authorization ? { authorization: options.authorization } : {}),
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
