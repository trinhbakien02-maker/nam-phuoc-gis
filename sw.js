/* NAM PHUOC GIS — offline application shell.
 * Caches the core app entry point and pinned UI dependencies only.
 * Basemap tiles, GIS data, survey records and media are never cached.
 */
const CACHE_PREFIX = 'nam-phuoc-gis-shell-';
const CACHE_VERSION = 'v1';
const SHELL_CACHE = CACHE_PREFIX + CACHE_VERSION;
const RUNTIME_CACHE = CACHE_PREFIX + 'runtime-' + CACHE_VERSION;
const INDEX_URL = new URL('./index.html', self.registration.scope).href;
const OPTIONAL_SHELL_URLS = [
  new URL('./manifest.webmanifest', self.registration.scope).href,
  new URL('./icons/nam-phuoc-gis.svg', self.registration.scope).href
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // The HTML entry point is the only install-critical resource. Optional
    // metadata/icons must not abort installation of the offline app shell.
    const response = await fetch(INDEX_URL, { cache: 'no-store' });
    if (!response.ok) throw new Error('App shell entry point unavailable');
    await cache.put(INDEX_URL, response);
    await Promise.all(OPTIONAL_SHELL_URLS.map(async url => {
      try {
        const optionalResponse = await fetch(url, { cache: 'no-store' });
        if (optionalResponse.ok) await cache.put(url, optionalResponse);
      } catch { /* optional shell asset; keep core app installable */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key =>
      key.startsWith(CACHE_PREFIX) && key !== SHELL_CACHE && key !== RUNTIME_CACHE
    ).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  const sameOriginInScope = url.origin === scope.origin && url.pathname.startsWith(scope.pathname);

  if (request.mode === 'navigate' && sameOriginInScope) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(SHELL_CACHE);
          await cache.put(INDEX_URL, response.clone());
        }
        return response;
      } catch {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(request) || await cache.match(INDEX_URL);
        return cached || new Response(
          'Ứng dụng chưa được lưu vào bộ nhớ ngoại tuyến. Hãy mở ứng dụng khi có mạng ít nhất một lần.',
          { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
        );
      }
    })());
    return;
  }

  if (sameOriginInScope) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch {
        return new Response('', { status: 504, statusText: 'Offline asset unavailable' });
      }
    })());
    return;
  }

  // Only successful external scripts/styles are eligible for runtime caching.
  // Remote map tiles, APIs, GIS data and media are deliberately excluded.
  if (url.origin !== self.location.origin &&
      (request.destination === 'script' || request.destination === 'style')) {
    event.respondWith((async () => {
      const cache = await caches.open(RUNTIME_CACHE);
      try {
        const response = await fetch(request);
        if (response.ok || response.type === 'opaque') await cache.put(request, response.clone());
        return response;
      } catch {
        return await cache.match(request) ||
          new Response('', { status: 504, statusText: 'Offline dependency unavailable' });
      }
    })());
  }
});
