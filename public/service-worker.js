const CACHE_NAME = 'fluid-void-diary-v3';

const scopeUrl = new URL(self.registration.scope);
const BASE = scopeUrl.pathname.endsWith('/') ? scopeUrl.pathname : `${scopeUrl.pathname}/`;
const APP_SHELL = [BASE, `${BASE}index.html`, `${BASE}manifest.webmanifest`, `${BASE}icon.svg`];

async function discoverBuildAssets() {
  try {
    const response = await fetch(`${BASE}index.html`, { cache: 'no-store' });
    if (!response.ok) return [];
    const html = await response.text();
    const urls = new Set();
    for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      const value = match[1];
      if (!value || value.startsWith('http') || value.startsWith('data:')) continue;
      const url = new URL(value, scopeUrl.origin);
      if (url.origin === scopeUrl.origin && url.pathname.startsWith(BASE)) {
        urls.add(url.pathname);
      }
    }
    return [...urls];
  } catch {
    return [];
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      const assets = await discoverBuildAssets();
      await Promise.all([...new Set([...APP_SHELL, ...assets])].map((asset) => cache.add(asset).catch(() => undefined)));
      await self.skipWaiting();
    }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(`${BASE}index.html`, copy));
          }
          return response;
        })
        .catch(() => caches.match(`${BASE}index.html`) || caches.match(BASE)),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const fetched = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached || caches.match(`${BASE}index.html`));

      return cached || fetched;
    }),
  );
});
