// Sth App Shell Service Worker: 仅缓存静态外壳与构建资源，绝不拦截或缓存 /api/、/mcp、/.well-known/。
const version = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE_NAME = 'sth-shell-' + version;

// The installing worker does not see the initial page's requests. Save a matching
// HTML + Vite entry graph before activation, including on the very first visit.
async function installShell() {
  const response = await fetch('/index.html', { cache: 'no-cache' });
  if (!response.ok || response.redirected) throw new Error('Workspace shell unavailable');
  const html = await response.clone().text();
  const urls = new Set(['/assets/boot-theme.js', '/manifest.webmanifest']);
  for (const match of html.matchAll(/(?:src|href)=["'](\/vue\/[^"']+)["']/g)) urls.add(match[1]);
  if (![...urls].some(url => url.endsWith('.js') && url.startsWith('/vue/'))) {
    throw new Error('Missing app entry');
  }
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll([...urls]);
  await cache.put('/index.html', response);
  await self.skipWaiting();
}

self.addEventListener('install', event => {
  event.waitUntil(installShell());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter(name => name.startsWith('sth-shell-') && name !== CACHE_NAME)
        .map(name => caches.delete(name)),
    );
    await self.clients.claim();
  })());
});

function isExcludedPath(pathname) {
  return pathname === '/sw.js'
    || pathname.startsWith('/api/')
    || pathname.startsWith('/mcp')
    || pathname.startsWith('/.well-known/');
}

function isStaticAssetPath(pathname) {
  return pathname.startsWith('/vue/')
    || pathname.startsWith('/assets/')
    || pathname === '/manifest.webmanifest';
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && !response.redirected && response.type === 'basic') {
    try { await cache.put(request, response.clone()); } catch { /* Ignore quota errors */ }
  }
  return response;
}

async function networkFirstNavigate(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.status >= 500) return (await cache.match('/index.html')) || response;
    return response;
  } catch (error) {
    const fallback = await cache.match('/index.html');
    if (fallback) return fallback;
    throw error;
  }
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isExcludedPath(url.pathname)) return;
  if (isStaticAssetPath(url.pathname) && !url.search) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigate(request));
  }
});
