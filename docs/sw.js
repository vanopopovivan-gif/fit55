/* Service worker: полностью офлайн-оболочка «Зарядка 55+».
   Отметки и прогресс хранятся только в localStorage и никуда не отправляются. */
const CACHE = 'fit55-v1';

const SHELL = [
  './',
  './index.html',
  './style.css',
  './data.js',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './img/abs-brace.jpg',
  './img/arm-circle.jpg',
  './img/arm-raise.jpg',
  './img/back-ext.jpg',
  './img/balance-stand.jpg',
  './img/breathing.jpg',
  './img/calf-stretch.jpg',
  './img/cat-cow.jpg',
  './img/chest-stretch.jpg',
  './img/elbow-flex.jpg',
  './img/full-stretch.jpg',
  './img/glute-squeeze.jpg',
  './img/hand-squeeze.jpg',
  './img/heel-raise.jpg',
  './img/leg-front.jpg',
  './img/neck-side.jpg',
  './img/neck-tilt.jpg',
  './img/neck-turn.jpg',
  './img/pelvic-tilt.jpg',
  './img/shoulder-blade.jpg',
  './img/shoulder-circle.jpg',
  './img/side-leg.jpg',
  './img/side-lie-leg.jpg',
  './img/sit-ankle.jpg',
  './img/sit-arm-circle.jpg',
  './img/sit-hand.jpg',
  './img/sit-leg-ext.jpg',
  './img/sit-march.jpg',
  './img/sit-to-stand.jpg',
  './img/sit-twist.jpg',
  './img/spine-twist.jpg',
  './img/step-march.jpg',
  './img/wall-push.jpg',
  './img/wrist-circle.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached || caches.match('./index.html'));
      return cached || network;
    })
  );
});
