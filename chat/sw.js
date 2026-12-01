// Service worker do chat "Nós 💛" (escopo /chat/)
// - stale-while-revalidate só para os arquivos do chat e assets do site (mesma origem)
// - NUNCA cacheia a API (outra origem) nem socket.io
// - push: notificação só se não houver janela do chat visível

const VERSION = 'nos-chat-v1';
const SCOPE = new URL(self.registration.scope);
const SCOPE_PATH = SCOPE.pathname; // ex.: /chat/
const INDEX = new URL('./', SCOPE).href;

const SHELL = [
  './',
  './css/chat.css',
  './js/app.js',
  './js/config.js',
  './js/api.js',
  './js/util.js',
  './js/media.js',
  './js/map.js',
  './js/push.js',
  './manifest.webmanifest',
  '../assets/img/card-bruno.jpg',
  '../assets/img/card-luana.jpg',
  '../assets/icons/icon-192.png',
].map((p) => new URL(p, SCOPE).href);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // só limpa caches antigos DO CHAT (os do site têm outro prefixo)
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('nos-chat-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // API, tiles, fontes: rede direta
  if (url.pathname.includes('/socket.io/')) return;

  if (req.mode === 'navigate') {
    if (!url.pathname.startsWith(SCOPE_PATH)) return;
    event.respondWith(swr(event, req, INDEX));
    return;
  }
  if (url.pathname.startsWith(SCOPE_PATH) || url.pathname.startsWith('/assets/')) {
    event.respondWith(swr(event, req));
  }
});

async function swr(event, req, key) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(key || req, { ignoreSearch: !!key });
  const network = fetch(req)
    .then((res) => {
      if (res && res.ok && res.type === 'basic') cache.put(key || req, res.clone());
      return res;
    })
    .catch(() => null);
  event.waitUntil(network);
  if (cached) return cached;
  const res = await network;
  return res || new Response('offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

// ===== push =====

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const visible = wins.some((c) => c.visibilityState === 'visible' && new URL(c.url).pathname.startsWith(SCOPE_PATH));
    if (visible) return; // a pessoa já está olhando a conversa
    await self.registration.showNotification(data.title || 'Nós 💛', {
      body: data.body || 'Nova mensagem 💛',
      icon: new URL('../assets/icons/icon-192.png', SCOPE).href,
      badge: new URL('../assets/icons/icon-192.png', SCOPE).href,
      tag: 'chat',
      renotify: true,
      data: { url: data.url || INDEX },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const chat = wins.find((c) => new URL(c.url).pathname.startsWith(SCOPE_PATH));
    if (chat) return chat.focus();
    return self.clients.openWindow(INDEX);
  })());
});
