import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { Operations, OperationError } from './core/index.ts';
import { discoverOperations } from './core/discovery.ts';
import { seedPrompts } from './lab/index.ts';
import { workspaceOperations, workspaceResourcePaths, workspaceSchemaVersion } from './workspace.ts';
import { discoverRouterModels } from './annotations/models.ts';
import { getMediaProviderStatus, readMediaBinary, type MediaProvider } from './jobs/index.ts';
import { authenticate, claim, issueCode, listConnections, revoke } from './connections.ts';
import { maxAssetBytes, readAssetRange, readAssetMetadata } from './assets/index.ts';
import { recordProvenanceWrite } from './provenance/recorder.ts';
import { serveReadable } from './export/readable-http.ts';
import { loopbackOrigin, networkOrigins, type NetworkSettings } from './network.ts';
import { createWebEvents } from './web-events.ts';
import { readPreferredOrigin, readWebPreferences, writePreferredOrigin, writeWebPreferences } from './web-preferences.ts';
import { createWebSessionHandlers, sessionMode, shouldChallengeBasic, validBasicAuth } from './web-session.ts';
import { parseLegacyResourcePath, resolveCanonicalResourceTarget, resolveSyncRedirectPath } from './navigation/resolve.ts';

const webRoot = fileURLToPath(new URL('../web/', import.meta.url));
const frontendRoot = fileURLToPath(new URL('../frontend/dist/', import.meta.url));
let appVersion = '0.0.0';
try {
  appVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version ?? appVersion;
} catch {
  // Minimal portable installs may copy src/ without package.json.
}
const personal = '/api/v1/personal-operations/';
const contentTypes: Record<string, string> = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.html': 'text/html', '.webmanifest': 'application/manifest+json' };

function fail(status: number, code: string, message: string): never {
  throw new OperationError(status, code, message);
}

async function body(req: IncomingMessage, invocation = false) {
  if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    fail(415, 'json_required', '请求需要 JSON 格式。');
  }
  const parts: Buffer[] = [];
  const normalLimit = 1024 * 1024;
  const limit = invocation ? 4 * Math.ceil(maxAssetBytes / 3) + 8192 : normalLimit;
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > limit) fail(413, 'request_too_large', '内容超过大小限制。');
    parts.push(part);
  }
  let value;
  try { value = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { fail(400, 'invalid_json', '请求必须是 JSON 对象。'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'invalid_json', '请求必须是 JSON 对象。');
  if (size > normalLimit && value.operationId !== 'asset.import') fail(413, 'request_too_large', '内容超过大小限制。');
  return value as Record<string, unknown>;
}

function serveAsset(db: DatabaseSync, assetId: string, req: IncomingMessage, res: ServerResponse) {
  const { contentType, byteLength, sha256 } = readAssetMetadata(db, assetId);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('ETag', `"${sha256}"`);
  res.setHeader('Content-Type', contentType);
  let start = 0;
  let end = byteLength - 1;
  const requestedRange = req.headers.range;
  if (requestedRange) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(requestedRange);
    if (match && (match[1] || match[2])) {
      if (match[1]) {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      } else start = Math.max(0, byteLength - Number(match[2]));
    } else start = byteLength;
    if (start > end || start >= byteLength) {
      res.writeHead(416, { 'Content-Range': `bytes */${byteLength}` });
      return res.end();
    }
    res.setHeader('Content-Range', `bytes ${start}-${end}/${byteLength}`);
  }
  const length = end - start + 1;
  const bytes = req.method === 'HEAD' ? undefined : readAssetRange(db, assetId, start, length);
  res.writeHead(requestedRange ? 206 : 200, { 'Content-Length': length });
  res.end(bytes);
}

function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function page(path: string, res: ServerResponse, head: boolean) {
  const extension = extname(path);
  const isFile = Boolean(extension);
  if (isFile && !Object.hasOwn(contentTypes, extension)) fail(404, 'missing_asset', '资源不存在。');
  const root = !isFile || path === '/index.html' || path.startsWith('/vue/') ? frontendRoot : webRoot;
  const file = resolve(root, isFile ? '.' + path : 'index.html');
  if (!file.startsWith(resolve(root) + sep)) fail(404, 'missing_asset', '资源不存在。');
  const data = await readFile(file).catch((error: NodeJS.ErrnoException) => {
    if (root === frontendRoot && !isFile && error.code === 'ENOENT') fail(503, 'frontend_not_built', '前端尚未构建，请运行 npm run build 后重试。');
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') fail(404, 'missing_asset', '资源不存在。');
    throw error;
  });
  const contentType = contentTypes[extension] || 'text/html';
  if (root === frontendRoot && isFile && path.startsWith('/vue/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  }
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  res.setHeader('Content-Type', contentType + (/^(text\/|image\/svg|application\/manifest\+json)/.test(contentType) ? '; charset=utf-8' : ''));
  res.end(head ? undefined : data);
}

export interface ServerSettings extends NetworkSettings {
  mediaProvider?: MediaProvider;
  invalidMediaConfig?: boolean;
}

export function createApp(db: DatabaseSync, settings: ServerSettings = {}) {
  const events = createWebEvents();
  seedPrompts(db);
  const operations = new Operations(db, workspaceOperations, {
    onWrite: recordProvenanceWrite,
    onCommit: event => events.broadcastWrite(event),
  });
  const descriptors = operations.catalog().operations;
  const catalog = (query: unknown) => ({ ...discoverOperations(descriptors, query), resourcePaths: workspaceResourcePaths });
  const remoteOrigins = networkOrigins(settings);
  const publicHost = settings.publicOrigin ? new URL(settings.publicOrigin).host : undefined;
  const lanHost = settings.lanOrigin ? new URL(settings.lanOrigin).host : undefined;
  function currentOriginKind(req: IncomingMessage): 'lan' | 'public' | 'local' {
    const reqHost = req.headers.host;
    const reqOrigin = req.headers.origin;
    const encrypted = Boolean((req.socket as typeof req.socket & { encrypted?: boolean }).encrypted);
    if (settings.publicOrigin && (
      reqOrigin === settings.publicOrigin
      || (encrypted && reqHost === publicHost)
      || (reqHost === publicHost && reqHost !== lanHost)
    )) return 'public';
    if (settings.lanOrigin && (reqOrigin === settings.lanOrigin || reqHost === lanHost)) return 'lan';
    return 'local';
  }
  function webOriginsPayload(req: IncomingMessage) {
    return {
      current: currentOriginKind(req),
      preferred: readPreferredOrigin(db),
      ...(settings.lanOrigin ? { lanOrigin: settings.lanOrigin } : {}),
      ...(settings.publicOrigin ? { publicOrigin: settings.publicOrigin } : {}),
    };
  }
  const passwordDigest = createHash('sha256').update(settings.webPassword ?? '').digest();
  const ownerDigest = createHash('sha256').update('sth:' + (settings.webPassword ?? '')).digest();
  const sessions = createWebSessionHandlers(db, passwordDigest, settings.publicOrigin);
  const server = createServer({ requestTimeout: 30_000, headersTimeout: 15_000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    // WebKit needs the same-origin referrer policy to send Origin on owner API posts.
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const host = req.headers.host;
      const port = req.socket.localPort;
      const local = loopbackOrigin(host, port);
      const origins = remoteOrigins.filter(url => host === url.host).map(url => url.origin);
      if (local) origins.unshift(local);
      if (!origins.length) fail(403, 'untrusted_host', '无法识别此服务地址。');
      if (req.headers.origin && !origins.includes(req.headers.origin)) fail(403, 'cross_origin', '请求来源不匹配。');
      const origin = req.headers.origin ?? origins[0]!;
      const rawPath = req.url || '/';
      if (!rawPath.startsWith('/') || rawPath.startsWith('//')) fail(400, 'invalid_path', '路径无效。');
      const url = new URL(rawPath, origin);
      const path = url.pathname;
      if (req.method === 'GET' && path === '/api/health') return json(res, { name: 'Sth', version: appVersion, status: 'ok', schemaVersion: workspaceSchemaVersion });
      if ((req.method === 'GET' || req.method === 'HEAD') && path === '/.well-known/assetlinks.json' && settings.androidAssetLinksJson) {
        const payload = Buffer.from(settings.androidAssetLinksJson, 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': payload.byteLength });
        return res.end(req.method === 'GET' ? payload : undefined);
      }
      if (path.startsWith(personal)) {
        if (req.method !== 'POST') fail(405, 'method', '此操作需要 POST 请求。');
        const action = path.slice(personal.length);
        if (action === 'claim') return json(res, claim(db, await body(req)));
        const namespace = authenticate(db, req.headers.authorization);
        const input = await body(req, action === 'invoke');
        if (action === 'providers/media') return json(res, await getMediaProviderStatus(settings.mediaProvider, settings.invalidMediaConfig));
        if (action === 'catalog') return json(res, catalog(input));
        if (action === 'invoke') return json(res, operations.invoke(namespace, input));
        if (action === 'receipt') return json(res, operations.receipt(namespace, input));
        fail(404, 'missing_endpoint', '接口不存在。');
      }
      if (req.method === 'GET' && path === '/api/web/session') {
        return json(res, sessionMode(db, req, remoteOrigins.length > 0, passwordDigest, ownerDigest));
      }
      if (req.method === 'POST' && path === '/api/web/session/login') {
        if (!remoteOrigins.length) fail(400, 'authentication_not_required', '此工作区不需要登录。');
        const input = await body(req);
        if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'password')) fail(400, 'invalid_login', '请输入工作区密码。');
        const now = Date.now();
        if (!sessions.canAttempt(req, now)) fail(429, 'login_rate_limited', '尝试次数过多，请稍后再试。');
        if (!sessions.checkPassword(input.password)) {
          sessions.failed(req, now);
          fail(401, 'login_failed', '密码不正确，请重试。');
        }
        const secure = Boolean((req.socket as typeof req.socket & { encrypted?: boolean }).encrypted)
          || (req.headers.origin ? req.headers.origin === settings.publicOrigin : host === publicHost && host !== lanHost);
        return sessions.issue(req, res, secure);
      }
      if (req.method === 'POST' && path === '/api/web/session/logout') {
        const secure = Boolean((req.socket as typeof req.socket & { encrypted?: boolean }).encrypted)
          || (req.headers.origin ? req.headers.origin === settings.publicOrigin : host === publicHost && host !== lanHost);
        return sessions.logout(req, res, secure);
      }
      // Protect every owner route once remote access is configured, even if a proxy rewrites Host.
      if (remoteOrigins.length && path.startsWith('/api/web/')) {
        const now = Date.now();
        const authenticated = sessionMode(db, req, true, passwordDigest, ownerDigest).authenticated;
        if (!authenticated && req.headers.authorization && !sessions.canAttempt(req, now)) fail(429, 'login_rate_limited', '尝试次数过多，请稍后再试。');
        if (!authenticated) {
          // A request without credentials is an ordinary unauthenticated browser visit,
          // not a failed password attempt. Only an explicitly supplied bad credential counts.
          if (req.headers.authorization && !validBasicAuth(req.headers.authorization, ownerDigest)) sessions.failed(req, now);
          sessions.cleanup(now);
          if (shouldChallengeBasic(req)) res.setHeader('WWW-Authenticate', 'Basic realm="Sth", charset="UTF-8"');
          fail(401, 'owner_required', '请登录个人工作区。');
        }
        if (req.headers.authorization && validBasicAuth(req.headers.authorization, ownerDigest)) sessions.succeeded(req, now);
        sessions.cleanup(now);
      }
      if (path.startsWith('/api/')) {
        if (req.method === 'GET' && path.startsWith('/api/web/exports/')) return serveReadable(db, url, res);
        if (req.method === 'GET' && path === '/api/web/providers/media') {
          return json(res, await getMediaProviderStatus(settings.mediaProvider, settings.invalidMediaConfig));
        }
        const asset = /^\/api\/web\/assets\/([a-f0-9-]{36})\/content$/.exec(path);
        if (asset && (req.method === 'GET' || req.method === 'HEAD')) return serveAsset(db, asset[1], req, res);
        const media = /^\/api\/web\/media\/([a-f0-9-]{36})\/content$/.exec(path);
        if (media && (req.method === 'GET' || req.method === 'HEAD')) {
          const image = readMediaBinary(db, media[1]);
          res.writeHead(200, { 'Content-Type': image.contentType, 'Content-Length': image.byteLength, ETag: `"${image.sha256}"` });
          return res.end(req.method === 'GET' ? image.bytes : undefined);
        }
        if (req.method === 'GET' && path === '/api/web/events') return events.subscribe(req, res);
        if (req.method === 'GET' && path === '/api/web/preferences') return json(res, readWebPreferences(db));
        if (req.method === 'PUT' && path === '/api/web/preferences') {
          const saved = writeWebPreferences(db, await body(req));
          events.broadcastPreferences();
          return json(res, saved);
        }
        if (req.method === 'GET' && path === '/api/web/origins') return json(res, webOriginsPayload(req));
        if (req.method === 'PUT' && path === '/api/web/origins') {
          const input = await body(req);
          if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'preferred')) {
            fail(400, 'invalid_origin_preference', '请指定有效的默认入口。');
          }
          writePreferredOrigin(db, input.preferred);
          events.broadcastPreferences();
          return json(res, webOriginsPayload(req));
        }
        if (req.method === 'GET' && path === '/api/web/catalog') return json(res, catalog(Object.fromEntries(url.searchParams)));
        if (req.method === 'GET' && path === '/api/web/connections') return json(res, listConnections(db));
        if (req.method === 'POST') {
          const input = await body(req, path === '/api/web/invoke');
          if (path === '/api/web/invoke') return json(res, operations.invoke('web:owner', input));
          if (path === '/api/web/receipt') return json(res, operations.receipt('web:owner', input));
          if (path === '/api/web/models/discover') return json(res, await discoverRouterModels(db, input));
          if (path === '/api/web/connections/code') return json(res, issueCode(db));
          const match = /^\/api\/web\/connections\/([a-f0-9-]{36})\/revoke$/.exec(path);
          if (match) return json(res, revoke(db, match[1]));
        }
        fail(404, 'missing_endpoint', '接口不存在。');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'method', '不支持此请求方法。');
      if (!extname(path)) {
        const syncTarget = resolveSyncRedirectPath(rawPath);
        if (syncTarget && syncTarget !== rawPath) {
          res.writeHead(302, { Location: syncTarget });
          return res.end();
        }
        const legacy = parseLegacyResourcePath(rawPath);
        if (legacy && !legacy.hasRevision) {
          const auth = sessionMode(db, req, remoteOrigins.length > 0, passwordDigest, ownerDigest);
          if (auth.authenticated) {
            const target = resolveCanonicalResourceTarget(db, legacy.kind, legacy.id);
            if (target && target.targetUrl !== rawPath) {
              res.writeHead(302, { Location: target.targetUrl });
              return res.end();
            }
          }
        }
      }
      await page(path, res, req.method === 'HEAD');
    } catch (error) {
      if (res.headersSent) { res.destroy(); return; }
      if (error instanceof OperationError) json(res, { error: error.code, code: error.code, message: error.message }, error.statusCode);
      else {
        console.error(error instanceof Error ? error.name : 'Request failed');
        json(res, { error: 'internal_error', message: '服务暂时无法处理请求。' }, 500);
      }
    }
  });
  const originalClose = server.close.bind(server);
  server.close = ((cb?: (err?: Error) => void) => {
    events.closeAll();
    server.closeIdleConnections();
    return originalClose(cb);
  }) as typeof server.close;
  server.on('close', () => events.closeAll());
  return server;
}
