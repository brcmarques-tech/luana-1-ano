// Service Worker - PWA offline real.
// Estratégia:
//  - cache-first pros estáticos (HTML/CSS/JS/icons/fonts)
//  - API (luana-api, local ou Render): NUNCA passa pelo SW nem vai pro cache
//    (tem resposta autenticada: chat, anotações, resenhas…)
//  - fontes do Google: network-first com fallback do cache
//  - assets de mídia (audio/img) não cacheados aqui (servidos pela luana-api)
//  - noite da virada (/virada/): a própria página baixa, durante a espera das
//    23h, tudo que a meia-noite usa (fotos, sons, músicas, vídeo) para o cache
//    VIRADA_CACHE. Aqui: a página e o JS/CSS dela são network-first com o cache
//    de reserva (abre sem rede), e mídia cacheada responde Range (206), que é
//    como <video>/<audio> pedem os bytes.

const VERSION = 'v15';
const STATIC_CACHE = `luana-static-${VERSION}`;
const RUNTIME_CACHE = `luana-runtime-${VERSION}`;
// fora do versionamento: o que a virada baixou não pode sumir numa atualização do SW
const VIRADA_CACHE = 'nos-virada-v1';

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
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith('nos-chat-') && k !== VIRADA_CACHE && k !== STATIC_CACHE && k !== RUNTIME_CACHE).map((k) => caches.delete(k))))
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

  // a página da virada pedindo um arquivo para guardar ela mesma: direto pra rede
  if (req.headers.get('x-virada-guardar')) return;

  const daVirada = url.pathname.startsWith('/virada/') || url.pathname === '/js/som.js';

  // a virada (página, JS, CSS): rede primeiro, cache de reserva (abre sem rede à meia-noite)
  if (daVirada && (req.mode === 'navigate' || url.pathname.endsWith('.js') || url.pathname.endsWith('.css'))) {
    event.respondWith(networkFirstComReserva(req, VIRADA_CACHE));
    return;
  }

  // Navegação (index.html) - sempre tenta network, fallback cache.
  // Só a raiz vira o "/index.html" do cache: outras páginas vão direto pra rede
  if (req.mode === 'navigate') {
    if (url.pathname !== '/' && url.pathname !== '/index.html') return;
    event.respondWith(networkFirstNavigation(req));
    return;
  }

  // JS e CSS do site: rede primeiro (código sempre o mais novo) com cópia de
  // reserva — sem rede o site abre com estilo, barra e abas funcionando
  if (url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) {
    event.respondWith(networkFirstComReserva(req, RUNTIME_CACHE));
    return;
  }

  // imagens, fontes e outros estáticos: cache-first
  event.respondWith(cacheFirst(req));
});

// ===== estratégias =====

// ignoreVary: o <video> pede com outro Accept-Encoding que o fetch que guardou
const cacheFirst = async (req) => {
  const cached = await caches.match(req, { ignoreVary: true });
  if (cached) return comRange(req, cached);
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
    const cached = await caches.match(req, { ignoreVary: true });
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

// rede primeiro com prazo; sem resposta a tempo (ou sem rede), a cópia guardada
const networkFirstComReserva = async (req, nomeCache) => {
  const cache = await caches.open(nomeCache);
  const chave = req.mode === 'navigate' ? new URL(req.url).pathname.replace(/index\.html$/, '') : req;
  const rede = fetch(req).then((fresh) => {
    if (fresh && fresh.status === 200) cache.put(chave, fresh.clone()).catch(() => {});
    return fresh;
  });
  rede.catch(() => {}); // perdeu a corrida pro cache: o erro da rede não interessa mais
  // procura no cache dele e, se não tiver, em qualquer outro (ex.: o que a virada guardou)
  const guardado = async () => (await cache.match(chave, { ignoreVary: true, ignoreSearch: req.mode === 'navigate' }))
    || caches.match(chave, { ignoreVary: true, ignoreSearch: req.mode === 'navigate' });
  try {
    // rede lenta: depois de 6 s, se tiver cópia guardada, usa ela
    const corrida = await Promise.race([rede, new Promise((r) => setTimeout(r, 6000))]);
    if (corrida) return corrida;
    return (await guardado()) || (await rede);
  } catch {
    return (await guardado()) || new Response('', { status: 504 });
  }
};

// Range (bytes=a-b) respondido em cima de uma resposta inteira guardada
const comRange = async (req, resp) => {
  const range = req.headers.get('range');
  if (!range || resp.status !== 200) return resp;
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === '' && m[2] === '')) return resp;
  const blob = await resp.blob();
  const total = blob.size;
  let ini, fim;
  if (m[1] === '') { ini = Math.max(0, total - Number(m[2])); fim = total - 1; } else {
    ini = Number(m[1]);
    fim = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1);
  }
  if (ini >= total || ini > fim) {
    return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
  }
  const parte = blob.slice(ini, fim + 1);
  return new Response(parte, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': resp.headers.get('Content-Type') || blob.type || 'application/octet-stream',
      'Content-Range': `bytes ${ini}-${fim}/${total}`,
      'Content-Length': String(parte.size),
      'Accept-Ranges': 'bytes',
    },
  });
};

// ===== mensagens (skipWaiting on demand) =====

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
