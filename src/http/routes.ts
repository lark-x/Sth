import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { discoverRouterModels } from '../ai/index.ts';
import { authenticate, claim, issueCode, listConnections, revoke } from '../connections.ts';
import type { Operations } from '../core/index.ts';
import { serveReadable } from '../export/readable-http.ts';
import { getMediaProviderStatus, type MediaProvider } from '../jobs/index.ts';
import type { NetworkSettings } from '../network.ts';
import type { createWebEvents } from '../web-events.ts';
import { readWebPreferences, writePreferredOrigin, writeWebPreferences } from '../web-preferences.ts';
import { type createWebSessionHandlers, sessionMode, shouldChallengeBasic, validBasicAuth } from '../web-session.ts';
import { serveAsset, serveMedia } from './media.ts';
import { fail, isSecureRequest, json, readJsonBody, webOriginsPayload } from './utils.ts';

export const PERSONAL_API_PREFIX = '/api/v1/personal-operations/';

export interface HttpAppContext {
  db: DatabaseSync;
  settings: NetworkSettings & {
    mediaProvider?: MediaProvider;
    invalidMediaConfig?: boolean;
  };
  appVersion: string;
  operations: Operations;
  catalog: (query: unknown) => unknown;
  events: ReturnType<typeof createWebEvents>;
  sessions: ReturnType<typeof createWebSessionHandlers>;
  remoteOrigins: URL[];
  publicHost?: string;
  lanHost?: string;
  passwordDigest: Buffer;
  ownerDigest: Buffer;
}

export async function handlePersonalRoute(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  ctx: HttpAppContext,
) {
  if (req.method !== 'POST') fail(405, 'method', '此操作需要 POST 请求。');
  const action = path.slice(PERSONAL_API_PREFIX.length);
  if (action === 'claim') return json(res, claim(ctx.db, await readJsonBody(req)));
  const namespace = authenticate(ctx.db, req.headers.authorization);
  const input = await readJsonBody(req, action === 'invoke');
  if (action === 'providers/media') {
    return json(res, await getMediaProviderStatus(ctx.settings.mediaProvider, ctx.settings.invalidMediaConfig));
  }
  if (action === 'catalog') return json(res, ctx.catalog(input));
  if (action === 'invoke') return json(res, ctx.operations.invoke(namespace, input));
  if (action === 'receipt') return json(res, ctx.operations.receipt(namespace, input));
  fail(404, 'missing_endpoint', '接口不存在。');
}

export async function handleWebSessionRoute(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  host: string | undefined,
  ctx: HttpAppContext,
): Promise<boolean> {
  if (req.method === 'GET' && path === '/api/web/session') {
    json(res, sessionMode(ctx.db, req, ctx.remoteOrigins.length > 0, ctx.passwordDigest, ctx.ownerDigest));
    return true;
  }
  if (req.method === 'POST' && path === '/api/web/session/login') {
    if (!ctx.remoteOrigins.length) fail(400, 'authentication_not_required', '此工作区不需要登录。');
    const input = await readJsonBody(req);
    if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'password')) fail(400, 'invalid_login', '请输入工作区密码。');
    const now = Date.now();
    if (!ctx.sessions.canAttempt(req, now)) fail(429, 'login_rate_limited', '尝试次数过多，请稍后再试。');
    if (!ctx.sessions.checkPassword(input.password)) {
      ctx.sessions.failed(req, now);
      fail(401, 'login_failed', '密码不正确，请重试。');
    }
    const secure = isSecureRequest(req, host, ctx.settings, ctx.publicHost, ctx.lanHost);
    await ctx.sessions.issue(req, res, secure);
    return true;
  }
  if (req.method === 'POST' && path === '/api/web/session/logout') {
    const secure = isSecureRequest(req, host, ctx.settings, ctx.publicHost, ctx.lanHost);
    await ctx.sessions.logout(req, res, secure);
    return true;
  }
  return false;
}

export function enforceOwnerAuth(req: IncomingMessage, res: ServerResponse, ctx: HttpAppContext) {
  const now = Date.now();
  const authenticated = sessionMode(ctx.db, req, true, ctx.passwordDigest, ctx.ownerDigest).authenticated;
  if (!authenticated && req.headers.authorization && !ctx.sessions.canAttempt(req, now)) {
    fail(429, 'login_rate_limited', '尝试次数过多，请稍后再试。');
  }
  if (!authenticated) {
    // A request without credentials is an ordinary unauthenticated browser visit,
    // not a failed password attempt. Only an explicitly supplied bad credential counts.
    if (req.headers.authorization && !validBasicAuth(req.headers.authorization, ctx.ownerDigest)) {
      ctx.sessions.failed(req, now);
    }
    ctx.sessions.cleanup(now);
    if (shouldChallengeBasic(req)) res.setHeader('WWW-Authenticate', 'Basic realm="Sth", charset="UTF-8"');
    fail(401, 'owner_required', '请登录个人工作区。');
  }
  if (req.headers.authorization && validBasicAuth(req.headers.authorization, ctx.ownerDigest)) {
    ctx.sessions.succeeded(req, now);
  }
  ctx.sessions.cleanup(now);
}

export async function handleWebApiRoute(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  path: string,
  ctx: HttpAppContext,
) {
  if (req.method === 'GET' && path.startsWith('/api/web/exports/')) return serveReadable(ctx.db, url, res);
  if (req.method === 'GET' && path === '/api/web/providers/media') {
    return json(res, await getMediaProviderStatus(ctx.settings.mediaProvider, ctx.settings.invalidMediaConfig));
  }
  const asset = /^\/api\/web\/assets\/([a-f0-9-]{36})\/content$/.exec(path);
  if (asset && (req.method === 'GET' || req.method === 'HEAD')) return serveAsset(ctx.db, asset[1], req, res);
  const media = /^\/api\/web\/media\/([a-f0-9-]{36})\/content$/.exec(path);
  if (media && (req.method === 'GET' || req.method === 'HEAD')) return serveMedia(ctx.db, media[1], req, res);
  if (req.method === 'GET' && path === '/api/web/events') return ctx.events.subscribe(req, res);
  if (req.method === 'GET' && path === '/api/web/preferences') return json(res, readWebPreferences(ctx.db));
  if (req.method === 'PUT' && path === '/api/web/preferences') {
    const saved = writeWebPreferences(ctx.db, await readJsonBody(req));
    ctx.events.broadcastPreferences();
    return json(res, saved);
  }
  if (req.method === 'GET' && path === '/api/web/origins') {
    return json(res, webOriginsPayload(ctx.db, req, ctx.settings, ctx.publicHost, ctx.lanHost));
  }
  if (req.method === 'PUT' && path === '/api/web/origins') {
    const input = await readJsonBody(req);
    if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'preferred')) {
      fail(400, 'invalid_origin_preference', '请指定有效的默认入口。');
    }
    writePreferredOrigin(ctx.db, input.preferred);
    ctx.events.broadcastPreferences();
    return json(res, webOriginsPayload(ctx.db, req, ctx.settings, ctx.publicHost, ctx.lanHost));
  }
  if (req.method === 'GET' && path === '/api/web/catalog') return json(res, ctx.catalog(Object.fromEntries(url.searchParams)));
  if (req.method === 'GET' && path === '/api/web/connections') return json(res, listConnections(ctx.db));
  if (req.method === 'POST') {
    const input = await readJsonBody(req, path === '/api/web/invoke');
    if (path === '/api/web/invoke') return json(res, ctx.operations.invoke('web:owner', input));
    if (path === '/api/web/receipt') return json(res, ctx.operations.receipt('web:owner', input));
    if (path === '/api/web/models/discover') return json(res, await discoverRouterModels(ctx.db, input));
    if (path === '/api/web/connections/code') return json(res, issueCode(ctx.db));
    const match = /^\/api\/web\/connections\/([a-f0-9-]{36})\/revoke$/.exec(path);
    if (match) return json(res, revoke(ctx.db, match[1]));
  }
  fail(404, 'missing_endpoint', '接口不存在。');
}
