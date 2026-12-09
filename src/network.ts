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
  return settings;
}

export function listenHost(settings: NetworkSettings, container = false): string {
  if (settings.lanOrigin && new URL(settings.lanOrigin).hostname.startsWith('[')) return '::';
  return container || settings.lanOrigin ? '0.0.0.0' : '127.0.0.1';
}
