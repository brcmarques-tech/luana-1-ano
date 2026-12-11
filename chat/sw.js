// Service worker do chat "Nós 💛" (escopo /chat/)
// - stale-while-revalidate só para os arquivos do chat e assets do site (mesma origem)
// - NUNCA cacheia a API (outra origem) nem socket.io
// - push: notificação só se não houver janela do chat visível (mensagem); chamada sempre toca
//   (o servidor só manda o push de chamada quando nenhuma aba do outro está visível)

const VERSION = 'nos-chat-v11';
const SCOPE = new URL(self.registration.scope);
const SCOPE_PATH = SCOPE.pathname; // ex.: /chat/
const INDEX = new URL('./', SCOPE).href;
// cada subpasta (/chat/livros/, /chat/mapa/, /chat/linha/, /chat/fotos/, /chat/mais/,
// /chat/jogos/, /chat/videos/…) é um app com o próprio index.html. subApp('/chat/mapa/x') → 'mapa';
// arquivo solto na raiz (/chat/teste-chamada.html) ou a raiz → null
const subApp = (pathname) => {
  if (!pathname.startsWith(SCOPE_PATH)) return null;
  const rest = pathname.slice(SCOPE_PATH.length);
  const i = rest.indexOf('/');
  return i > 0 ? rest.slice(0, i) : null;
};
// chave de cache da navegação: o index.html da subpasta, o próprio .html, ou o index do chat
const navKey = (url) => {
  const app = subApp(url.pathname);
  if (app) return new URL(app + '/', SCOPE).href;
  if (url.pathname.endsWith('.html') && url.pathname !== SCOPE_PATH + 'index.html') return null;
  return INDEX;
};
// janela "do chat" = dentro de /chat/ mas fora das subpastas
const isChatUrl = (u) => { const p = new URL(u).pathname; return p.startsWith(SCOPE_PATH) && !subApp(p); };

const SHELL = [
  './',
  './css/chat.css',
  './js/app.js',
  './js/config.js',
  './js/api.js',
  './js/acordando.js',
  './js/util.js',
  './js/media.js',
  './js/map.js',
  './js/push.js',
  './js/call.js', // chamadas de voz/vídeo (import sob demanda depois do /me)
  './css/call.css',
  '../js/som.js', // mudo global (o call.js importa)
  '../js/lancamento.js', // hora do lançamento (compartilhado com o site)
  './manifest.webmanifest',
  '../assets/img/avatar-bruno.jpg',
  '../assets/img/avatar-luana.jpg',
  '../assets/img/balloons/balloon-12.jpg',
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
    // cada app com o seu shell; os arquivos das subpastas entram no cache em tempo de uso (SWR)
    event.respondWith(swr(event, req, navKey(url) || undefined));
    return;
  }
  if (url.pathname.startsWith(SCOPE_PATH) || url.pathname.startsWith('/assets/') || url.pathname === '/js/lancamento.js' || url.pathname === '/js/previa.js' || url.pathname === '/js/som.js') {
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

// ===== chat embutido no site (iframe) =====
// O iframe fica montado escondido no site; o painel avisa aqui se está à vista.
// Sem aviso (ou SW reiniciado) = escondido → a notificação aparece.
const embedVisible = new Map(); // clientId -> boolean
self.addEventListener('message', (event) => {
  if (event.data?.type === 'nos:visible' && event.source?.id) {
    embedVisible.set(event.source.id, !!event.data.visible);
  }
});

// ===== push =====

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil((async () => {
    const call = data.tag === 'call';
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const visible = !call && wins.some((c) => {
      if (c.visibilityState !== 'visible' || !isChatUrl(c.url)) return false;
      // dentro do site (iframe): só conta se o painel do chat estiver aberto
      return c.frameType === 'nested' ? embedVisible.get(c.id) === true : true;
    });
    if (visible) return; // a pessoa já está olhando a conversa
    await self.registration.showNotification(data.title || 'Nós 💛', {
      body: data.body || 'Nova mensagem 💛',
      icon: new URL('../assets/icons/icon-192.png', SCOPE).href,
      badge: new URL('../assets/icons/icon-192.png', SCOPE).href,
      tag: data.tag || 'chat',
      renotify: true,
      // chamada: fica na tela até a pessoa tocar, vibrando como telefone
      requireInteraction: call,
      ...(call ? { vibrate: [600, 300, 600, 300, 600] } : {}),
      data: { url: data.url || INDEX, tag: data.tag || 'chat', callId: data.callId || null },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  // chamada: o payload traz '/?aba=conversa&chamada=<id>'; mensagem: abre o site na aba Conversa (como antes)
  // chamada ou outro aviso com url própria ('/?aba=adois', '/?aba=lembrancas'…): abre lá; mensagem: aba Conversa
  const temUrl = data.tag !== 'chat' && typeof data.url === 'string' && data.url.startsWith('/') && data.url !== '/';
  const target = temUrl ? new URL(data.url, self.location.origin).href : new URL('/?aba=conversa', self.location.origin).href;
  const abaPedida = new URL(target).searchParams.get('aba') || 'conversa';
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // site aberto (app com a barra de abas): foca e pede a aba Conversa
    const site = wins.find((c) => c.frameType !== 'nested' && !new URL(c.url).pathname.startsWith(SCOPE_PATH));
    if (site) {
      site.postMessage({ type: 'nos:tab', tab: abaPedida });
      return site.focus();
    }
    // chat aberto sozinho (/chat/ instalado como app)
    const chat = wins.find((c) => c.frameType !== 'nested' && isChatUrl(c.url));
    if (chat) return chat.focus();
    // (o convite da chamada que ainda toca é reenviado pelo servidor quando o call.js conecta)
    return self.clients.openWindow(target);
  })());
});
