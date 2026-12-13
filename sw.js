/* Elles service worker: makes the app work offline.
   Strategy: serve from cache instantly, refresh the cache in the background
   (so a bad connection never blocks the app, and updates arrive on the next open).
   Bump VERSION when you want to force a clean cache. */
const VERSION = 'elles-v29';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon.svg', './decode.js', './lexicon.js', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(VERSION).then(async cache => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const refresh = fetch(req).then(res => {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => null);
      if (cached) { e.waitUntil(refresh); return cached; }
      const res = await refresh;
      return res || (await cache.match('./index.html')) || Response.error();
    })
  );
});
