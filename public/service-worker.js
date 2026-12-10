const CACHE_NAME = 'hse10k-v3';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './assets/hero-refinery.jpg',
  './assets/trophy-3d.jpg',
  './assets/shield-3d.jpg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './data/questions.json',
  './data/master_series.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  // Pages and question data: try the network first so updates arrive, fall back to cache offline
  const networkFirst = event.request.mode === 'navigate' || url.pathname.includes('/data/');
  if (networkFirst) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }
  // Everything else: cache first, then network
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request).then((res) => {
      if (res && res.status === 200 && res.type === 'basic') {
        const clone = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
      }
      return res;
    }))
  );
});
