import { lstatSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';

/** Literal RFC1918 / IPv6 ULA addresses only; names require HTTPS. */
export function isLanAddress(host: string): boolean {
  const address = host.replace(/^\[|\]$/g, '');
  if (isIP(address) === 6) return (Number.parseInt(address.split(':')[0]!, 16) & 0xfe00) === 0xfc00;
  if (isIP(address) !== 4) return false;
  const [a, b] = address.split('.').map(Number);
  return a === 10 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168;
}

export interface NetworkSettings {
  publicOrigin?: string;
  lanOrigin?: string;
  webPassword?: string;
  androidAssetLinksJson?: string;
}

const MAX_ASSETLINKS_BYTES = 16 * 1024;
const ASSETLINKS_ERROR = 'STH_ANDROID_ASSETLINKS_FILE must point to a readable regular JSON array file (<= 16 KiB).';

/** Read and validate a small static Android App Links JSON array file (no symlinks). */
export function readAndroidAssetLinksFile(filePath: string | undefined): string | undefined {
  const trimmed = filePath?.trim();
  if (!trimmed) return undefined;
  let stat;
  try {
    stat = lstatSync(trimmed);
  } catch {
    throw new Error(ASSETLINKS_ERROR);
  }
  if (stat.isSymbolicLink() || !stat.isFile() || stat.size === 0 || stat.size > MAX_ASSETLINKS_BYTES) {
    throw new Error(ASSETLINKS_ERROR);
  }
  let parsed: unknown;
  try {
    const raw = readFileSync(trimmed);
    if (raw.byteLength === 0 || raw.byteLength > MAX_ASSETLINKS_BYTES) throw new Error(ASSETLINKS_ERROR);
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new Error(ASSETLINKS_ERROR);
  }
  if (!Array.isArray(parsed) || !parsed.every(item => Boolean(item) && typeof item === 'object' && !Array.isArray(item))) {
    throw new Error(ASSETLINKS_ERROR);
  }
  return JSON.stringify(parsed, null, 2) + '\n';
}

export function loopbackOrigin(host: string | undefined, port: number | undefined): string | undefined {
  if (!host || port === undefined) return;
  const names = ['127.0.0.1', 'localhost', '[::1]'];
  const hosts = names.map(name => `${name}:${port}`);
  if (port === 80) hosts.push(...names);
  return hosts.includes(host) ? new URL(`http://${host}`).origin : undefined;
}

export function networkOrigins(settings: NetworkSettings): URL[] {
  return (['publicOrigin', 'lanOrigin'] as const).flatMap(key => {
    const value = settings[key];
    if (!value) return [];
    const message = key === 'lanOrigin'
      ? 'STH_LAN_ORIGIN requires an HTTP origin with a private IP address and STH_WEB_PASSWORD.'
      : 'STH_PUBLIC_ORIGIN requires an HTTPS origin and STH_WEB_PASSWORD.';
    let url: URL;
    try { url = new URL(value); } catch { throw new Error(message); }
    if (url.origin !== value || url.port === '0' || !settings.webPassword?.trim()
      || (key === 'lanOrigin' ? url.protocol !== 'http:' || !isLanAddress(url.hostname) : url.protocol !== 'https:')) {
      throw new Error(message);
    }
    return [url];
  });
}

export function networkFromEnv(env: NodeJS.ProcessEnv = process.env): NetworkSettings {
  const settings = { publicOrigin: env.STH_PUBLIC_ORIGIN, lanOrigin: env.STH_LAN_ORIGIN, webPassword: env.STH_WEB_PASSWORD };
  const origins = networkOrigins(settings);
  if (env.STH_BIND_ADDRESS && !['127.0.0.1', '::1', '[::1]', 'localhost'].includes(env.STH_BIND_ADDRESS) && !origins.length) {
    throw new Error('STH_BIND_ADDRESS requires STH_LAN_ORIGIN or STH_PUBLIC_ORIGIN and STH_WEB_PASSWORD for non-loopback publishing.');
  }
  const androidAssetLinksJson = readAndroidAssetLinksFile(env.STH_ANDROID_ASSETLINKS_FILE);
  return { ...settings, ...(androidAssetLinksJson ? { androidAssetLinksJson } : {}) };
}

export function listenHost(settings: NetworkSettings, container = false): string {
  if (settings.lanOrigin && new URL(settings.lanOrigin).hostname.startsWith('[')) return '::';
  return container || settings.lanOrigin ? '0.0.0.0' : '127.0.0.1';
}
