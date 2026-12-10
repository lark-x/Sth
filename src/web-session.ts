import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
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
  revoked_at TEXT
) STRICT;
`;

export function migrateWebSessions(db: DatabaseSync) {
  if (!db.isTransaction) throw new Error('Web session migration requires the database startup transaction.');
  db.exec(webSessionsDDL);
  db.prepare('DELETE FROM web_sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL').run(new Date().toISOString());
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

function cookieToken(req: IncomingMessage): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === 'sth_session') return value.join('=') || undefined;
  }
}

export function validWebSession(db: DatabaseSync, req: IncomingMessage, now = new Date()): boolean {
  const token = cookieToken(req);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  return Boolean(db.prepare(`SELECT 1 FROM web_sessions
    WHERE token_digest = ? AND revoked_at IS NULL AND expires_at > ?`).get(digest(token), now.toISOString()));
}

export function validBasicAuth(header: string | undefined, passwordDigest: Buffer): boolean {
  const credential = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(header ?? '')?.[1];
  const actual = createHash('sha256').update(Buffer.from(credential ?? '', 'base64')).digest();
  return Boolean(credential) && timingSafeEqual(actual, passwordDigest);
}

export function sessionMode(db: DatabaseSync, req: IncomingMessage, authRequired: boolean, passwordDigest: Buffer) {
  if (!authRequired) return { authRequired: false, authenticated: true, mode: 'local' as const };
  if (validWebSession(db, req)) return { authRequired: true, authenticated: true, mode: 'session' as const };
  if (validBasicAuth(req.headers.authorization, passwordDigest)) return { authRequired: true, authenticated: true, mode: 'basic' as const };
  return { authRequired: true, authenticated: false, mode: 'none' as const };
}

type Attempt = { count: number; startedAt: number; blockedUntil: number };

export function createWebSessionHandlers(db: DatabaseSync, passwordDigest: Buffer) {
  const attempts = new Map<string, Attempt>();

  function clientKey(req: IncomingMessage) { return req.socket.remoteAddress ?? 'unknown'; }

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

  function succeeded(req: IncomingMessage) { attempts.delete(clientKey(req)); }

  function issue(req: IncomingMessage, res: ServerResponse, secure: boolean) {
    const now = new Date(), token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO web_sessions (session_id, token_digest, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .run(randomUUID(), digest(token), now.toISOString(), new Date(now.getTime() + lifetimeMs).toISOString());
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

  return { canAttempt, failed, issue, logout, checkPassword };
}

export function shouldChallengeBasic(req: IncomingMessage): boolean {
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
