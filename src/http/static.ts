import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseLegacyResourcePath, resolveCanonicalResourceTarget, resolveSyncRedirectPath } from '../navigation/resolve.ts';
import { sessionMode } from '../web-session.ts';
import { fail } from './utils.ts';

const webRoot = fileURLToPath(new URL('../../web/', import.meta.url));
const frontendRoot = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));

const contentTypes: Record<string, string> = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.html': 'text/html',
  '.webmanifest': 'application/manifest+json',
};

export function serveAssetLinks(res: ServerResponse, method: string | undefined, assetLinksJson: string) {
  const payload = Buffer.from(assetLinksJson, 'utf8');
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': payload.byteLength });
  return res.end(method === 'GET' ? payload : undefined);
}

export async function servePage(path: string, res: ServerResponse, head: boolean) {
  const extension = extname(path);
  const isFile = Boolean(extension);
  if (isFile && !Object.hasOwn(contentTypes, extension)) fail(404, 'missing_asset', '资源不存在。');
  const root = !isFile || path === '/index.html' || path.startsWith('/vue/') ? frontendRoot : webRoot;
  const file = resolve(root, isFile ? '.' + path : 'index.html');
  if (!file.startsWith(resolve(root) + sep)) fail(404, 'missing_asset', '资源不存在。');
  const data = await readFile(file).catch((error: NodeJS.ErrnoException) => {
    if (root === frontendRoot && !isFile && error.code === 'ENOENT') {
      fail(503, 'frontend_not_built', '前端尚未构建，请运行 npm run build 后重试。');
    }
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') fail(404, 'missing_asset', '资源不存在。');
    throw error;
  });
  const contentType = contentTypes[extension] || 'text/html';
  if (root === frontendRoot && isFile && path.startsWith('/vue/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (path === '/sw.js') {
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Service-Worker-Allowed', '/');
  } else if (path === '/manifest.webmanifest') {
    res.setHeader('Cache-Control', 'no-cache');
  }
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  res.setHeader('Content-Type', contentType + (/^(text\/|image\/svg|application\/manifest\+json)/.test(contentType) ? '; charset=utf-8' : ''));
  res.end(head ? undefined : data);
}

export function tryPageRedirect(
  db: DatabaseSync,
  req: IncomingMessage,
  res: ServerResponse,
  rawPath: string,
  path: string,
  hasRemoteOrigins: boolean,
  passwordDigest: Buffer,
  ownerDigest: Buffer,
): boolean {
  if (extname(path)) return false;
  const syncTarget = resolveSyncRedirectPath(rawPath);
  if (syncTarget && syncTarget !== rawPath) {
    res.writeHead(302, { Location: syncTarget });
    res.end();
    return true;
  }
  const legacy = parseLegacyResourcePath(rawPath);
  if (legacy && !legacy.hasRevision) {
    const auth = sessionMode(db, req, hasRemoteOrigins, passwordDigest, ownerDigest);
    if (auth.authenticated) {
      const target = resolveCanonicalResourceTarget(db, legacy.kind, legacy.id);
      if (target && target.targetUrl !== rawPath) {
        res.writeHead(302, { Location: target.targetUrl });
        res.end();
        return true;
      }
    }
  }
  return false;
}
