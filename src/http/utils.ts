import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { maxAssetBytes } from '../assets/index.ts';
import { OperationError } from '../core/index.ts';
import { loopbackOrigin, type NetworkSettings } from '../network.ts';
import { readPreferredOrigin } from '../web-preferences.ts';

export function fail(status: number, code: string, message: string): never {
  throw new OperationError(status, code, message);
}

export function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

export async function readJsonBody(req: IncomingMessage, invocation = false): Promise<Record<string, unknown>> {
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
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { fail(400, 'invalid_json', '请求必须是 JSON 对象。'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'invalid_json', '请求必须是 JSON 对象。');
  const record = value as Record<string, unknown>;
  if (size > normalLimit && record.operationId !== 'asset.import') fail(413, 'request_too_large', '内容超过大小限制。');
  return record;
}

function normalizeOpaqueTag(tag: string): string {
  const trimmed = tag.trim();
  return trimmed.startsWith('W/') ? trimmed.slice(2).trim() : trimmed;
}

export function matchesIfNoneMatch(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  const trimmed = header.trim();
  if (!trimmed) return false;
  if (trimmed === '*') return true;
  const expected = normalizeOpaqueTag(etag);
  return trimmed.split(',').some(part => {
    const candidate = part.trim();
    if (!candidate) return false;
    if (candidate === '*') return true;
    return normalizeOpaqueTag(candidate) === expected;
  });
}

export function resolveRequestOrigin(req: IncomingMessage, remoteOrigins: readonly URL[]): string {
  const host = req.headers.host;
  const port = req.socket.localPort;
  const local = loopbackOrigin(host, port);
  const origins = remoteOrigins.filter(url => host === url.host).map(url => url.origin);
  if (local) origins.unshift(local);
  if (!origins.length) fail(403, 'untrusted_host', '无法识别此服务地址。');
  if (req.headers.origin && !origins.includes(req.headers.origin)) fail(403, 'cross_origin', '请求来源不匹配。');
  return req.headers.origin ?? origins[0]!;
}

export function currentOriginKind(
  req: IncomingMessage,
  settings: NetworkSettings,
  publicHost?: string,
  lanHost?: string,
): 'lan' | 'public' | 'local' {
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

export function isSecureRequest(
  req: IncomingMessage,
  host: string | undefined,
  settings: NetworkSettings,
  publicHost?: string,
  lanHost?: string,
): boolean {
  return Boolean((req.socket as typeof req.socket & { encrypted?: boolean }).encrypted)
    || (req.headers.origin ? req.headers.origin === settings.publicOrigin : host === publicHost && host !== lanHost);
}

export function webOriginsPayload(
  db: DatabaseSync,
  req: IncomingMessage,
  settings: NetworkSettings,
  publicHost?: string,
  lanHost?: string,
) {
  return {
    current: currentOriginKind(req, settings, publicHost, lanHost),
    preferred: readPreferredOrigin(db),
    ...(settings.lanOrigin ? { lanOrigin: settings.lanOrigin } : {}),
    ...(settings.publicOrigin ? { publicOrigin: settings.publicOrigin } : {}),
  };
}
