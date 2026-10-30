// Offline: the whole app is cached on install and served from the cache.
// Bump VERSION on every deploy so the phone picks up the new files.
// Apps on one github.io address share one origin (and one CacheStorage),
// so this worker only ever touches caches whose name starts with PREFIX.
const PREFIX = 'gf-organizer-';
const VERSION = `${PREFIX}0.20.2`;
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js', 'js/data.js', 'js/lock.js', 'js/pdf.js', 'js/store.js', 'js/seed.js', 'js/sync.js',
  'js/core/calc.js', 'js/core/fatura.js', 'js/core/extrato.js', 'js/core/nfce.js', 'js/core/money.js', 'js/core/dates.js',
  'js/ui/bloqueio.js', 'js/ui/importar.js', 'js/ui/extrato.js', 'js/ui/nota.js', 'js/ui/cartoes.js', 'js/ui/chart.js', 'js/ui/dom.js', 'js/ui/forms.js', 'js/ui/icons.js', 'js/ui/overlay.js', 'js/ui/screens.js', 'js/ui/views.js',
  'assets/fonts/cormorant-garamond-latin-wght-normal.woff2',
  'assets/fonts/inter-latin-wght-normal.woff2',
  'assets/fonts/caveat-latin-wght-normal.woff2',
  'assets/art/sketch/casa.png', 'assets/art/sketch/aviao.png', 'assets/art/sketch/mapa.png', 'assets/art/sketch/cartao.png',
  'assets/art/sketch/lampada.png', 'assets/art/sketch/hamburguer.png', 'assets/art/sketch/grafico.png',
  'assets/art/cat/alert.png', 'assets/art/cat/bag.png', 'assets/art/cat/bolt.png', 'assets/art/cat/book.png', 'assets/art/cat/bus.png', 'assets/art/cat/cap.png', 'assets/art/cat/car.png', 'assets/art/cat/card.png', 'assets/art/cat/cart.png', 'assets/art/cat/coffee.png', 'assets/art/cat/dots.png', 'assets/art/cat/dumbbell.png', 'assets/art/cat/eye.png', 'assets/art/cat/fork.png', 'assets/art/cat/fuel.png', 'assets/art/cat/gift.png', 'assets/art/cat/heart.png', 'assets/art/cat/home.png', 'assets/art/cat/lock.png', 'assets/art/cat/parking.png', 'assets/art/cat/paw.png', 'assets/art/cat/phone.png', 'assets/art/cat/pill.png', 'assets/art/cat/plane.png', 'assets/art/cat/play.png', 'assets/art/cat/pulse.png', 'assets/art/cat/receipt.png', 'assets/art/cat/shirt.png', 'assets/art/cat/sofa.png', 'assets/art/cat/sparkle.png', 'assets/art/cat/star.png', 'assets/art/cat/ticket.png', 'assets/art/cat/wifi.png', 'assets/art/cat/wrench.png',
  'assets/icons/apple-touch-icon.png', 'assets/icons/favicon.png',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/icon-maskable-512.png',
  'apps-script/Codigo.gs',
  'vendor/pdfjs/pdf.min.js', 'vendor/pdfjs/pdf.worker.min.js', 'vendor/jsqr/jsQR.js',
];

self.addEventListener('install', (e) => {
  // take over as soon as the new files are cached: an update never waits for a tap
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // the Google Sheet sync (later) goes straight to the network
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(VERSION);
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3000);
        const res = await fetch(req, { signal: ctrl.signal, cache: 'no-store' });
        clearTimeout(timer);
        if (res.ok) cache.put('index.html', res.clone());
        return res;
      } catch (err) {
        return (await cache.match('index.html')) || Response.error();
      }
    })());
    return;
  }
  e.respondWith(caches.open(VERSION).then(c => c.match(req, { ignoreSearch: true })).then(r => r || fetch(req)));
});
