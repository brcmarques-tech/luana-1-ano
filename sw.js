// Service Worker - PWA offline real.
// Estratégia:
//  - cache-first pros estáticos (HTML/CSS/JS/icons/fonts)
//  - API (luana-api, local ou Render): NUNCA passa pelo SW nem vai pro cache
//    (tem resposta autenticada: chat, anotações, resenhas…)
//  - fontes do Google: network-first com fallback do cache
//  - assets de mídia (audio/img) não cacheados aqui (servidos pela luana-api)

const VERSION = 'v13';
const STATIC_CACHE = `luana-static-${VERSION}`;
const RUNTIME_CACHE = `luana-runtime-${VERSION}`;

// Pre-cache só do shell mínimo. Outros JS vêm via runtime cache.
const SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/css/styles.css',
  '/js/main.js',
  '/assets/icons/icon.svg',
];

// ===== install: pre-cache do shell =====

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

// ===== activate: limpa caches velhos =====

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // só os caches do site (luana-static-*, luana-runtime-* antigos, com respostas da API): os do chat (nos-chat-*) são do SW de /chat/
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith('nos-chat-') && k !== STATIC_CACHE && k !== RUNTIME_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// ===== fetch: roteia por tipo =====

// só as fontes do Google são de outra origem e podem ir pro cache
const ehFonte = (url) => url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // o chat (/chat/, também dentro do iframe do site) tem o próprio SW;
  // antes dele instalar, vai direto pra rede (e nunca vira o "/index.html" do cache)
  if (url.origin === self.location.origin && url.pathname.startsWith('/chat/')) return;
  // outra origem: só as fontes passam pelo SW. A API (e qualquer outra coisa)
  // vai direto pra rede, sem cache — nada autenticado no Cache Storage
  if (url.origin !== self.location.origin) {
    if (ehFonte(url)) event.respondWith(networkFirst(req));
    return;
  }

  // Navegação (index.html) - sempre tenta network, fallback cache.
  // Só a raiz vira o "/index.html" do cache: /virada/ e outras páginas vão direto pra rede
  if (req.mode === 'navigate') {
    if (url.pathname !== '/' && url.pathname !== '/index.html') return;
    event.respondWith(networkFirstNavigation(req));
    return;
  }

  // JS e CSS: nunca cacheados pelo SW — sempre direto da rede
  if (url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) {
    event.respondWith(fetch(req));
    return;
  }

  // imagens, fontes e outros estáticos: cache-first
  event.respondWith(cacheFirst(req));
});

// ===== estratégias =====

const cacheFirst = async (req) => {
  const cached = await caches.match(req);
  if (cached) return cached;
  try {
    const fresh = await fetch(req);
    if (fresh && fresh.status === 200) {
      const cache = await caches.open(RUNTIME_CACHE);
      cache.put(req, fresh.clone());
    }
    return fresh;
  } catch {
    return new Response('', { status: 504 });
  }
};

const networkFirst = async (req) => {
  try {
    const fresh = await fetch(req);
    if (fresh && fresh.ok) {
      const cache = await caches.open(RUNTIME_CACHE);
      cache.put(req, fresh.clone()).catch(() => {});
    }
    return fresh;
  } catch {
    const cached = await caches.match(req);
    return cached || new Response('', { status: 504 });
  }
};

const networkFirstNavigation = async (req) => {
  try {
    const fresh = await fetch(req);
    if (fresh && fresh.ok) {
      const cache = await caches.open(STATIC_CACHE);
      cache.put('/index.html', fresh.clone()).catch(() => {});
    }
    return fresh;
  } catch {
    const cached = await caches.match('/index.html');
    return cached || new Response('Offline', { status: 504 });
  }
};

// ===== mensagens (skipWaiting on demand) =====

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
