// Sth App Shell Service Worker: 仅缓存静态外壳与构建资源，绝不拦截或缓存 /api/、/mcp、/.well-known/。
const CACHE_NAME = 'sth-shell-v1';
const PRECACHE_URLS = [
  '/manifest.webmanifest',
  '/assets/boot-theme.js',
  '/assets/app-icon.svg',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(
      PRECACHE_URLS.map(async url => {
        const res = await fetch(url, { cache: 'no-cache' });
        if (res.ok) await cache.put(url, res);
      }),
    );
    await self.skipWaiting();
  })());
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
  if (response.ok) {
    try { await cache.put(request, response.clone()); } catch { /* Ignore quota errors */ }
  }
  return response;
}

async function networkFirstNavigate(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.ok && (response.headers.get('content-type') || '').includes('text/html')) {
      try { await cache.put('/index.html', response.clone()); } catch { /* Ignore quota errors */ }
    }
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
  if (isStaticAssetPath(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigate(request));
  }
});
