const CACHE = 'precos-v6';
const ASSETS = [
  './',
  './index.html',
  './admin.html',
  './assets/style.css',
  './assets/app.js',
  './assets/admin.js',
  './assets/logo.svg',
  './manifest.json',
  '../shared/logo.png?v=1',
  '../shared/futuro.css?v=2',
  '../shared/fonts/exo-2-latin-500-normal.woff2',
  '../shared/fonts/exo-2-latin-600-normal.woff2',
  '../shared/fonts/exo-2-latin-700-normal.woff2',
  '../shared/fonts/exo-2-latin-800-normal.woff2',
  '../shared/fonts/orbitron-latin-800-normal.woff2',
  '../shared/tabela-fonte.js?v=2',
  '../shared/reportar.js?v=1',
  './assets/app.js?v=2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

// Rede primeiro, cache só como reserva (offline ou falha de rede). Assim,
// toda vez que o site é atualizado, quem já instalou o atalho recebe a
// versão nova automaticamente na próxima abertura, sem precisar refazer nada.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;

  const url = new URL(e.request.url);

  // data.json é buscado com "?ts=..." pra nunca pegar cache do navegador.
  // Isso muda a URL a cada chamada, então guardamos/buscamos no cache do
  // service worker usando só o caminho (sem o "?ts="), senão a versão salva
  // pra uso offline nunca seria encontrada.
  if (url.pathname.endsWith('/data.json')) {
    const cacheKey = url.pathname;
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          caches.open(CACHE).then((c) => c.put(cacheKey, res.clone()));
          return res;
        })
        .catch(() => caches.match(cacheKey))
    );
    return;
  }

  e.respondWith(
    fetch(e.request)
      .then((res) => {
        caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
