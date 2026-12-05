// Service worker da Central (app/).
//
// O orçamento é feito na rua, muitas vezes sem sinal. Estratégia: REDE
// PRIMEIRO (para sempre pegar a versão nova do app e da tabela de valores)
// e, se não houver internet, o que estiver guardado no aparelho.
//
// A tabela de valores (../tabelachaveirotimoteo/data.json) também é guardada
// aqui, para a busca de itens no orçamento funcionar offline.

const CACHE = 'central-v3';
const ASSETS = [
  './',
  './index.html',
  './assets/style.css',
  './assets/app.js',
  './assets/pdf.js',
  './assets/empresa.js',
  './assets/logo.svg',
  './assets/logo-pdf.png?v=2',
  './manifest.json',
  './icons/icon-192.png?v=1',
  '../tabelachaveirotimoteo/data.json',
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

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: url.pathname.endsWith('data.json') }))
  );
});
