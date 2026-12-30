// Service worker da Central (app/).
//
// O orçamento é feito na rua, muitas vezes sem sinal. Estratégia: REDE
// PRIMEIRO (para sempre pegar a versão nova do app e da tabela de valores)
// e, se não houver internet, o que estiver guardado no aparelho.
//
// A tabela de valores (../tabelachaveirotimoteo/data.json) também é guardada
// aqui, para a busca de itens no orçamento funcionar offline.

const CACHE = 'central-v34';
const ASSETS = [
  './',
  './index.html',
  './assets/style.css',
  './assets/central.css?v=26',
  './assets/app.js?v=10',
  './assets/caderno.js?v=2',
  './assets/tabelas-dados.js?v=2',
  './assets/tabelas.js?v=3',
  './img/tecnico/kd.webp?v=1',
  './img/tecnico/vvdi.webp?v=1',
  './img/tecnico/km100.webp?v=1',
  './img/tecnico/tank.webp?v=1',
  './assets/pdf.js',
  './assets/empresa.js',
  './assets/logo.svg',
  '../shared/logo.png?v=1',
  '../shared/futuro.css?v=2',
  '../shared/fonts/exo-2-latin-500-normal.woff2',
  '../shared/fonts/exo-2-latin-600-normal.woff2',
  '../shared/fonts/exo-2-latin-700-normal.woff2',
  '../shared/fonts/exo-2-latin-800-normal.woff2',
  '../shared/fonts/orbitron-latin-800-normal.woff2',
  '../shared/veiculo.js?v=2',
  '../shared/tabela-fonte.js?v=2',
  '../shared/reportar.js?v=2',
  '../shared/chave/frente-p.webp?v=5',
  '../shared/chave/verso-p.webp?v=5',
  '../shared/chave/corpo.webp?v=6',
  './manifest.json',
  './icons/icon-192.png?v=6',
  './icons/apple-touch-icon.png?v=5',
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

  // cache: 'no-cache' faz o navegador conferir com o servidor a cada vez.
  // Sem isso, o cache HTTP (GitHub Pages guarda por até 10 min) podia
  // misturar a página nova com arquivos da versão anterior logo após uma
  // atualização.
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          // data.json vem com "?ts=..." (anti-cache): guarda sempre na mesma
          // chave, senão cada abertura somaria uma cópia nova da tabela.
          const chave = url.pathname.endsWith('data.json') ? url.origin + url.pathname : e.request;
          caches.open(CACHE).then((c) => c.put(chave, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: url.pathname.endsWith('data.json') }))
  );
});
