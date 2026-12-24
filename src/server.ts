import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { OperationError, Operations } from './core/index.ts';
import { discoverOperations } from './core/discovery.ts';
import {
  enforceOwnerAuth,
  handlePersonalRoute,
  handleWebApiRoute,
  handleWebSessionRoute,
  PERSONAL_API_PREFIX,
  type HttpAppContext,
} from './http/routes.ts';
import { serveAssetLinks, servePage, tryPageRedirect } from './http/static.ts';
import { fail, json, resolveRequestOrigin } from './http/utils.ts';
import type { MediaProvider } from './jobs/index.ts';
import { seedPrompts } from './lab/index.ts';
import { networkOrigins, type NetworkSettings } from './network.ts';
import { recordProvenanceWrite } from './provenance/recorder.ts';
import { createWebEvents } from './web-events.ts';
import { createWebSessionHandlers } from './web-session.ts';
import { workspaceOperations, workspaceResourcePaths, workspaceSchemaVersion } from './workspace.ts';

let appVersion = '0.0.0';
try {
  appVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version ?? appVersion;
} catch {
  // Minimal portable installs may copy src/ without package.json.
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
  const passwordDigest = createHash('sha256').update(settings.webPassword ?? '').digest();
  const ownerDigest = createHash('sha256').update('sth:' + (settings.webPassword ?? '')).digest();
  const sessions = createWebSessionHandlers(db, passwordDigest, settings.publicOrigin);

  const ctx: HttpAppContext = {
    db,
    settings,
    appVersion,
    operations,
    catalog,
    events,
    sessions,
    remoteOrigins,
    publicHost,
    lanHost,
    passwordDigest,
    ownerDigest,
  };

  const server = createServer({ requestTimeout: 30_000, headersTimeout: 15_000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    // WebKit needs the same-origin referrer policy to send Origin on owner API posts.
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const origin = resolveRequestOrigin(req, remoteOrigins);
      const rawPath = req.url || '/';
      if (!rawPath.startsWith('/') || rawPath.startsWith('//')) fail(400, 'invalid_path', '路径无效。');
      const url = new URL(rawPath, origin);
      const path = url.pathname;
      if (req.method === 'GET' && path === '/api/health') {
        return json(res, { name: 'Sth', version: appVersion, status: 'ok', schemaVersion: workspaceSchemaVersion });
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && path === '/.well-known/assetlinks.json' && settings.androidAssetLinksJson) {
        return serveAssetLinks(res, req.method, settings.androidAssetLinksJson);
      }
      if (path.startsWith(PERSONAL_API_PREFIX)) {
        return await handlePersonalRoute(req, res, path, ctx);
      }
      if (await handleWebSessionRoute(req, res, path, req.headers.host, ctx)) return;
      // Protect every owner route once remote access is configured, even if a proxy rewrites Host.
      if (remoteOrigins.length && path.startsWith('/api/web/')) {
        enforceOwnerAuth(req, res, ctx);
      }
      if (path.startsWith('/api/')) {
        return await handleWebApiRoute(req, res, url, path, ctx);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'method', '不支持此请求方法。');
      if (tryPageRedirect(db, req, res, rawPath, path, remoteOrigins.length > 0, passwordDigest, ownerDigest)) return;
      await servePage(path, res, req.method === 'HEAD');
    } catch (error) {
      if (res.headersSent) { res.destroy(); return; }
      if (error instanceof OperationError) {
        json(res, { error: error.code, code: error.code, message: error.message }, error.statusCode);
      } else {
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
