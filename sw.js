const CACHE = 'cellqr-team-v20';
const ASSETS = [
  './', './index.html', './qr-engine.js', './team.js?v=13', './printer.js?v=13',
  './config.js?v=7', './walk.js?v=9', './walk.css?v=9', './pallet.js?v=23',
  './scan-label-worker.js?v=2', './scan-qr-worker.js?v=1', './scan-label-reader.mjs?v=2'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(ASSETS);
    await Promise.allSettled([
      './manifest.webmanifest','./icon-180.png','./icon-192.png','./icon-512.png'
    ].map(url => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('cellqr-team-') && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (/\/scan-(?:[^/]+\.(?:onnx|wasm|json)|opencv\.js|zxing\.js|ort[^/]+\.mjs)$/.test(url.pathname)) {
      const saved = await cache.match(request);
      if (saved) return saved;
    }
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    } catch {
      return await cache.match(request) ||
        (request.mode === 'navigate' && await cache.match('./index.html')) ||
        Response.error();
    }
  })());
});
