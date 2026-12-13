import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { loopbackOrigin } from './network.ts';
import type { DatabaseSync } from 'node:sqlite';
import type { IncomingMessage, ServerResponse } from 'node:http';

const lifetimeSeconds = 30 * 24 * 60 * 60;
const lifetimeMs = lifetimeSeconds * 1000;
const failureLimit = 5;
const failureWindowMs = 15 * 60 * 1000;

export const webSessionsDDL = `
CREATE TABLE IF NOT EXISTS web_sessions (
  session_id TEXT PRIMARY KEY,
  token_digest TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  credential_fingerprint TEXT
) STRICT;
`;

export function migrateWebSessions(db: DatabaseSync) {
  if (!db.isTransaction) throw new Error('Web session migration requires the database startup transaction.');
  db.exec(webSessionsDDL);
  if (!db.prepare("SELECT 1 FROM pragma_table_info('web_sessions') WHERE name = 'credential_fingerprint'").get()) {
    db.exec('ALTER TABLE web_sessions ADD COLUMN credential_fingerprint TEXT');
  }
  db.prepare('DELETE FROM web_sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL').run(new Date().toISOString());
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

function cookieToken(req: IncomingMessage): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === 'sth_session') return value.join('=') || undefined;
  }
}

export function cleanupWebSessions(db: DatabaseSync, now = new Date()): void {
  db.prepare('DELETE FROM web_sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL').run(now.toISOString());
}

export function validWebSession(db: DatabaseSync, req: IncomingMessage, credentialDigest: Buffer, now = new Date()): boolean {
  const token = cookieToken(req);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const fingerprint = createHmac('sha256', credentialDigest).update('sth:web-session:v1').digest('hex');
  const row = db.prepare('SELECT credential_fingerprint FROM web_sessions WHERE token_digest = ? AND revoked_at IS NULL AND expires_at > ?')
    .get(digest(token), now.toISOString()) as { credential_fingerprint: string | null } | undefined;
  return !!row?.credential_fingerprint && timingSafeEqual(Buffer.from(row.credential_fingerprint), Buffer.from(fingerprint));
}

export function validBasicAuth(header: string | undefined, passwordDigest: Buffer): boolean {
  const credential = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(header ?? '')?.[1];
  const actual = createHash('sha256').update(Buffer.from(credential ?? '', 'base64')).digest();
  return Boolean(credential) && timingSafeEqual(actual, passwordDigest);
}

export function sessionMode(db: DatabaseSync, req: IncomingMessage, authRequired: boolean, sessionDigest: Buffer, basicDigest: Buffer) {
  if (!authRequired) return { authRequired: false, authenticated: true, mode: 'local' as const };
  if (validWebSession(db, req, sessionDigest)) return { authRequired: true, authenticated: true, mode: 'session' as const };
  if (validBasicAuth(req.headers.authorization, basicDigest)) return { authRequired: true, authenticated: true, mode: 'basic' as const };
  return { authRequired: true, authenticated: false, mode: 'none' as const };
}

type Attempt = { count: number; startedAt: number; blockedUntil: number };
const credentialFingerprint = (passwordDigest: Buffer) => createHmac('sha256', passwordDigest).update('sth:web-session:v1').digest('hex');

export function createWebSessionHandlers(db: DatabaseSync, passwordDigest: Buffer, publicOrigin?: string, sessionDigest = passwordDigest) {
  const attempts = new Map<string, Attempt>();
  const fingerprint = credentialFingerprint(sessionDigest);
  let lastCleanup = 0;

  function clientKey(req: IncomingMessage) {
    const address = req.socket.remoteAddress ?? '';
    const loopback = isIP(address.replace(/^\[|\]$/g, '')) === 4
      ? address === '127.0.0.1' : address === '::1';
    const host = req.headers.host;
    const publicHost = publicOrigin ? new URL(publicOrigin).host : undefined;
    // A public Host is already accepted by the server only for a configured origin.
    // Trust Cloudflare's visitor header only at the local tunnel boundary.
    if (publicHost && loopback && host === publicHost && !loopbackOrigin(host, req.socket.localPort)) {
      const forwarded = req.headers['cf-connecting-ip'];
      const value = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.trim();
      if (value && isIP(value)) return `cloudflare:${value}`;
    }
    return address || 'unknown';
  }

  function cleanExpired(now: number, force = false) {
    if (!force && now - lastCleanup < 60_000) return;
    lastCleanup = now;
    cleanupWebSessions(db, new Date(now));
  }

  function canAttempt(req: IncomingMessage, now: number) {
    const key = clientKey(req), attempt = attempts.get(key);
    if (!attempt) {
      if (attempts.size > 4096) {
        for (const [entryKey, value] of attempts) if (now - value.startedAt >= failureWindowMs) attempts.delete(entryKey);
      }
      return true;
    }
    if (attempt.blockedUntil > now) return false;
    if (now - attempt.startedAt >= failureWindowMs) attempts.delete(key);
    return true;
  }

  function failed(req: IncomingMessage, now: number) {
    const key = clientKey(req), attempt = attempts.get(key);
    const current = !attempt || now - attempt.startedAt >= failureWindowMs ? { count: 0, startedAt: now, blockedUntil: 0 } : attempt;
    current.count++;
    if (current.count >= failureLimit) current.blockedUntil = now + failureWindowMs;
    attempts.set(key, current);
  }

  function succeeded(req: IncomingMessage, now = Date.now()) {
    const key = clientKey(req), attempt = attempts.get(key);
    if (attempt?.blockedUntil && attempt.blockedUntil > now) return;
    attempts.delete(key);
  }

  function issue(req: IncomingMessage, res: ServerResponse, secure: boolean) {
    const now = new Date(), token = randomBytes(32).toString('base64url');
    cleanExpired(now.getTime(), true);
    db.prepare('INSERT INTO web_sessions (session_id, token_digest, created_at, expires_at, credential_fingerprint) VALUES (?, ?, ?, ?, ?)')
      .run(randomUUID(), digest(token), now.toISOString(), new Date(now.getTime() + lifetimeMs).toISOString(), fingerprint);
    const flags = `sth_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${lifetimeSeconds}${secure ? '; Secure' : ''}`;
    res.setHeader('Set-Cookie', flags);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ authenticated: true, mode: 'session' }));
    succeeded(req);
  }

  function logout(req: IncomingMessage, res: ServerResponse, secure: boolean) {
    const token = cookieToken(req);
    if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) {
      db.prepare('UPDATE web_sessions SET revoked_at = ? WHERE token_digest = ? AND revoked_at IS NULL')
        .run(new Date().toISOString(), digest(token));
    }
    res.setHeader('Set-Cookie', `sth_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ authenticated: false }));
  }

  function checkPassword(supplied: unknown) {
    const candidate = typeof supplied === 'string' && supplied.length <= 1024 ? supplied : '';
    const actual = createHash('sha256').update(candidate).digest();
    return typeof supplied === 'string' && supplied.length <= 1024 && timingSafeEqual(actual, passwordDigest);
  }

  return { canAttempt, failed, succeeded, issue, logout, checkPassword, cleanup: cleanExpired };
}

export function shouldChallengeBasic(req: IncomingMessage): boolean {
  if ((req.headers.accept ?? '').includes('text/event-stream')) return false;
  const mode = req.headers['sec-fetch-mode'];
  const destination = req.headers['sec-fetch-dest'];
  const clientHeader = req.headers['x-sth-web-client'];
  const client = Array.isArray(clientHeader) ? clientHeader[0]?.toLowerCase() : clientHeader?.toLowerCase();
  if (client === 'browser') return false;
  const browserRequest = mode === 'navigate' || mode === 'cors' && destination === 'empty'
    || mode === 'no-cors' && destination !== undefined;
  return /^Basic\s/i.test(req.headers.authorization ?? '')
    || client !== undefined
    || !browserRequest;
}
