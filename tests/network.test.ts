import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/database.ts';
import { createApp } from '../src/server.ts';
import { registerCleanup } from './cleanup.ts';
import { isLanAddress, listenHost, loopbackOrigin, networkFromEnv, networkOrigins } from '../src/network.ts';

test('LAN opt-in requires a canonical private IP origin and password, preserves HTTPS', () => {
  for (const host of ['10.0.0.1', '172.16.0.1', '172.31.255.254', '192.168.1.20', '[fd00::1]', '[fc00::1]', '[fdff::1]']) assert(isLanAddress(host), host);
  for (const host of ['127.0.0.1', '0.0.0.0', '172.32.0.1', '169.254.1.1', '198.18.0.1', '[::1]', '[fe80::1]', '[fc::1]', '[fd::1]', '[fc0::1]', '[::ffff:192.168.1.1]', 'sth.local', 'example.com']) assert(!isLanAddress(host), host);
  for (const lanOrigin of ['https://192.168.1.20', 'http://example.com', 'http://192.168.1.20/', 'http://user@192.168.1.20', 'http://192.168.1.20?x=1', 'http://192.168.1.20:0', 'http://localhost', 'nonsense']) {
    assert.throws(() => networkOrigins({ lanOrigin, webPassword: 'fixture' }), /STH_LAN_ORIGIN/);
  }
  assert.throws(() => networkOrigins({ lanOrigin: 'http://192.168.1.20:9321' }), /STH_WEB_PASSWORD/);
  assert.throws(() => networkOrigins({ publicOrigin: 'http://example.com', webPassword: 'fixture' }), /HTTPS/);
  assert.equal(networkOrigins({ publicOrigin: 'https://sth.example', lanOrigin: 'http://192.168.1.20:9321', webPassword: 'fixture' }).length, 2);
  assert.equal(listenHost({}), '127.0.0.1');
  assert.equal(listenHost({}, true), '0.0.0.0');
  assert.equal(listenHost({ lanOrigin: 'http://192.168.1.20:9321' }), '0.0.0.0');
  assert.throws(() => networkFromEnv({ STH_BIND_ADDRESS: '0.0.0.0' }), /STH_BIND_ADDRESS/);
  assert.throws(() => networkFromEnv({ STH_BIND_ADDRESS: '192.168.1.20', STH_WEB_PASSWORD: 'fixture' }), /STH_BIND_ADDRESS/);
  assert.doesNotThrow(() => networkFromEnv({ STH_BIND_ADDRESS: '127.0.0.1' }));
  assert.doesNotThrow(() => networkFromEnv({ STH_BIND_ADDRESS: '0.0.0.0', STH_LAN_ORIGIN: 'http://192.168.1.20:9321', STH_WEB_PASSWORD: 'fixture' }));
  for (const name of ['127.0.0.1', 'localhost', '[::1]']) {
    assert.equal(loopbackOrigin(name, 80), `http://${name}`);
    assert.equal(loopbackOrigin(`${name}:80`, 80), `http://${name}`);
    assert.equal(loopbackOrigin(name, 9321), undefined);
    assert.equal(loopbackOrigin(`${name}:9321`, 9321), `http://${name}:9321`);
  }
  assert.equal(loopbackOrigin('evil.test:80', 80), undefined);
  assert.equal(loopbackOrigin('127.0.0.1:9322', 9321), undefined);
});

test('LAN host allowlist, owner auth, pairing and revision conflicts share one workspace', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sth-lan-contract-'));
  const db = openDatabase(directory);
  const server = createServer((req, res) => app.emit('request', req, res));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as { port: number }).port;
  const lanOrigin = `http://192.168.1.20:${port}`;
  const publicOrigin = lanOrigin.replace('http:', 'https:');
  const app = createApp(db, { lanOrigin, webPassword: 'fixture', publicOrigin });
  t.after(async () => { await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }); db.close(); });
  const owner = 'Basic ' + Buffer.from('sth:fixture').toString('base64');
  const landing = await fetch(`http://127.0.0.1:${port}/`);
  assert.notEqual(landing.status, 401, 'browser navigation does not receive a Basic challenge');
  assert.equal(landing.headers.get('www-authenticate'), null);
  assert.deepEqual(await (await fetch(`http://127.0.0.1:${port}/api/web/session`)).json(),
    { authRequired: true, authenticated: false, mode: 'none' });
  const browserDenied = await fetch(`http://127.0.0.1:${port}/api/web/catalog`, { headers: { 'X-Sth-Web-Client': 'browser' } });
  assert.equal(browserDenied.status, 401);
  assert.equal(browserDenied.headers.get('www-authenticate'), null);
  async function call(path: string, payload?: object, authorization?: string, host = new URL(lanOrigin).host, origin?: string) {
    return new Promise<{ status: number; value: any; contentType: string; disposition?: string }>((resolve, reject) => {
      const req = request(`http://127.0.0.1:${port}${path}`, { method: payload ? 'POST' : 'GET', headers: {
        host, ...(payload ? { 'content-type': 'application/json' } : {}), ...(authorization ? { authorization } : {}), ...(origin ? { origin } : {}),
      } }, res => {
        let body = ''; res.setEncoding('utf8').on('data', chunk => { body += chunk; });
        const contentType = res.headers['content-type'] ?? '';
        res.on('end', () => resolve({ status: res.statusCode!, contentType, disposition: res.headers['content-disposition'],
          value: contentType.startsWith('application/json') ? JSON.parse(body) : body }));
      }).on('error', reject);
      req.end(payload ? JSON.stringify(payload) : undefined);
    });
  }
  assert.equal((await call('/api/health')).status, 200);
  assert.equal((await call('/api/web/catalog')).status, 401);
  assert.equal((await call('/api/web/catalog', undefined, 'Basic d3Jvbmc=')).status, 401);
  assert.equal((await call('/api/web/catalog', undefined, owner, '192.168.1.21:' + port)).status, 403);
  assert.equal((await call('/api/web/catalog', undefined, undefined, '127.0.0.1:' + port)).status, 401);
  assert.equal((await call('/api/web/catalog', undefined, owner, undefined, publicOrigin)).status, 200);
  assert.equal((await call('/api/web/connections/code', {}, owner, undefined, 'http://evil.test')).status, 403);
  const code = await call('/api/web/connections/code', {}, owner, undefined, lanOrigin);
  assert.equal(code.status, 200);
  const claim = await call('/api/v1/personal-operations/claim', { code: code.value.code, clientName: 'Other PC' });
  assert.equal(claim.status, 200);
  const bearer = 'Bearer ' + claim.value.token;
  assert.equal((await call('/api/v1/personal-operations/catalog', {}, bearer)).status, 200);
  const input = { operationId: 'diary.create', stepId: 'lan-create', input: { title: '跨电脑', diaryDate: '2026-12-08', body: '另一台电脑写入' } };
  const created = await call('/api/v1/personal-operations/invoke', input, bearer);
  assert.equal(created.status, 200);
  const diary = created.value.result;
  const revision = { noteId: diary.noteId, title: diary.title, diaryDate: diary.diaryDate, expectedRevision: 1 };
  const changed = await call('/api/web/invoke', { operationId: 'diary.revise', stepId: 'web-edit', input: { ...revision, body: '网页修订' } }, owner, undefined, lanOrigin);
  assert.equal(changed.status, 200);
  const exportPath = `/api/web/exports/document/diary/${diary.noteId}?revision=2&format=md`;
  assert.equal((await call(exportPath)).status, 401);
  assert.equal((await call(exportPath, undefined, bearer)).status, 401);
  const download = await call(exportPath, undefined, owner, undefined, lanOrigin);
  assert.equal(download.status, 200);
  assert.match(download.contentType, /^text\/markdown/);
  assert.match(download.disposition ?? '', /^attachment;/);
  assert.match(download.value, /网页修订/);
  const stale = await call('/api/v1/personal-operations/invoke', { operationId: 'diary.revise', stepId: 'stale-edit', input: { ...revision, body: '过期修订' } }, bearer);
  assert.equal(stale.status, 409);
  assert.equal((await call('/api/v1/personal-operations/invoke', input, bearer)).value.replayed, true);
  assert.equal((await call(`/api/web/connections/${claim.value.connectionId}/revoke`, {}, owner)).status, 200);
  assert.equal((await call('/api/v1/personal-operations/catalog', {}, bearer)).status, 401);
});

test('STH_ANDROID_ASSETLINKS_FILE validates file constraints and serves /.well-known/assetlinks.json anonymously', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sth-assetlinks-test-'));
  registerCleanup(t, async () => rm(dir, { recursive: true, force: true }));

  const validPath = join(dir, 'assetlinks.json');
  const validPayload = [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: 'io.github.larkx.sth', sha256_cert_fingerprints: ['AA:BB'] },
  }];
  await writeFile(validPath, JSON.stringify(validPayload));

  const parsed = networkFromEnv({ STH_ANDROID_ASSETLINKS_FILE: validPath });
  assert.equal(parsed.androidAssetLinksJson, JSON.stringify(validPayload, null, 2) + '\n');

  const missingPath = join(dir, 'missing.json');
  assert.throws(() => networkFromEnv({ STH_ANDROID_ASSETLINKS_FILE: missingPath }), /STH_ANDROID_ASSETLINKS_FILE/);

  const nonArrayPath = join(dir, 'obj.json');
  await writeFile(nonArrayPath, JSON.stringify({ notAnArray: true }));
  assert.throws(() => networkFromEnv({ STH_ANDROID_ASSETLINKS_FILE: nonArrayPath }), /STH_ANDROID_ASSETLINKS_FILE/);

  const oversizedPath = join(dir, 'big.json');
  await writeFile(oversizedPath, JSON.stringify([{ pad: 'x'.repeat(20_000) }]));
  assert.throws(() => networkFromEnv({ STH_ANDROID_ASSETLINKS_FILE: oversizedPath }), /STH_ANDROID_ASSETLINKS_FILE/);

  const symlinkPath = join(dir, 'link.json');
  let symlinkSupported = true;
  try {
    await symlink(validPath, symlinkPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EPERM' && code !== 'EACCES' && code !== 'ENOTSUP') throw error;
    symlinkSupported = false;
    t.diagnostic(`Skipped symlink rejection check on this host (${code})`);
  }
  if (symlinkSupported) {
    assert.throws(() => networkFromEnv({ STH_ANDROID_ASSETLINKS_FILE: symlinkPath }), /STH_ANDROID_ASSETLINKS_FILE/);
  }

  const httpCall = (targetPort: number, path: string, method = 'GET', host = 'sth.example.test') =>
    new Promise<{ status: number; contentType: string | undefined; setCookie: string[] | undefined; body: string }>((resolve, reject) => {
      const req = request(`http://127.0.0.1:${targetPort}${path}`, { method, headers: { host } }, res => {
        const chunks: Buffer[] = [];
        res.on('data', chunk => chunks.push(Buffer.from(chunk)));
        res.on('end', () => resolve({
          status: res.statusCode!,
          contentType: res.headers['content-type'],
          setCookie: res.headers['set-cookie'],
          body: Buffer.concat(chunks).toString('utf8'),
        }));
      });
      req.on('error', reject);
      req.end();
    });

  // Without androidAssetLinksJson, /.well-known/assetlinks.json returns 404.
  const db = openDatabase(dir);
  registerCleanup(t, () => db.close());
  const plainServer = createApp(db, { publicOrigin: 'https://sth.example.test', webPassword: 'fixture' });
  plainServer.listen(0, '127.0.0.1');
  await once(plainServer, 'listening');
  registerCleanup(t, () => new Promise<void>(resolve => { plainServer.close(() => resolve()); plainServer.closeAllConnections(); }));
  const plainPort = (plainServer.address() as { port: number }).port;
  assert.equal((await httpCall(plainPort, '/.well-known/assetlinks.json')).status, 404);

  // With androidAssetLinksJson configured, anonymous GET/HEAD return 200 JSON without auth while /api/web/* stays 401.
  const app = createApp(db, {
    publicOrigin: 'https://sth.example.test',
    webPassword: 'fixture',
    androidAssetLinksJson: parsed.androidAssetLinksJson,
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  registerCleanup(t, () => new Promise<void>(resolve => { app.close(() => resolve()); app.closeAllConnections(); }));
  const port = (app.address() as { port: number }).port;

  const getRes = await httpCall(port, '/.well-known/assetlinks.json');
  assert.equal(getRes.status, 200);
  assert.equal(getRes.contentType, 'application/json; charset=utf-8');
  assert.equal(getRes.setCookie, undefined);
  assert.deepEqual(JSON.parse(getRes.body), validPayload);

  const headRes = await httpCall(port, '/.well-known/assetlinks.json', 'HEAD');
  assert.equal(headRes.status, 200);
  assert.equal(headRes.contentType, 'application/json; charset=utf-8');
  assert.equal(headRes.body, '');

  const manifestRes = await httpCall(port, '/manifest.webmanifest');
  assert.equal(manifestRes.status, 200);
  assert.equal(manifestRes.contentType, 'application/manifest+json; charset=utf-8');
  const manifest = JSON.parse(manifestRes.body);
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');

  const iconRes = await httpCall(port, '/assets/icon-192.png');
  assert.equal(iconRes.status, 200);
  assert.equal(iconRes.contentType, 'image/png');

  const catalogRes = await httpCall(port, '/api/web/catalog');
  assert.equal(catalogRes.status, 401);

  const untrustedRes = await httpCall(port, '/.well-known/assetlinks.json', 'GET', 'evil.test');
  assert.equal(untrustedRes.status, 403);
});
