// Botão flutuante do chat "Nós 💛" — aparece em TODAS as telas do site
// (inclusive a tela trancada até 2027 e a espera do domingo).
//
// Carregado como <script type="module"> próprio no index.html: não depende do
// main.js nem da sessão do site, então funciona mesmo se o site estiver trancado.
//
// Para abrir na hora: o chat (/chat/?embed=1) fica pré-carregado num iframe
// escondido, montado depois da primeira pintura. Tocar no botão só mostra o
// painel. Conversa por postMessage (mesma origem):
//   chat → site: {type:'nos:unread', count} · {type:'nos:close'}
//   site → chat: {type:'nos:visible', visible}

const CHAT_URL = new URL('chat/?embed=1', document.baseURI).href;
const ORIGIN = location.origin;
const API_URL = ['localhost', '127.0.0.1'].includes(location.hostname)
  ? 'http://localhost:3003'
  : 'https://luana-api-88aw.onrender.com';

// lê o que o chat já guardou neste aparelho (mesma origem → mesmo localStorage)
const readNos = (key) => {
  try { return JSON.parse(localStorage.getItem('nos.' + key)); } catch { return null; }
};

const CSS = `
.nos-fab {
  position: fixed;
  right: 14px;
  bottom: calc(max(env(safe-area-inset-bottom, 14px), 14px) + 62px);
  width: 54px; height: 54px;
  border-radius: 50%;
  border: 2px solid var(--pink, #ff5e8a);
  padding: 0;
  background: linear-gradient(135deg, var(--pink, #ff5e8a), var(--pink-dark, #e0436e));
  box-shadow: 0 6px 22px rgba(224, 67, 110, .45), 0 0 0 4px rgba(255, 94, 138, .12);
  color: #fff;
  font-size: 25px;
  line-height: 1;
  display: grid;
  place-items: center;
  cursor: pointer;
  z-index: 6990; /* abaixo do teclado do site (6999), acima do HUD/deck */
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  transition: transform .14s ease, box-shadow .2s ease, opacity .2s ease;
  animation: nos-fab-in .35s cubic-bezier(.2, .9, .3, 1.3) both;
}
.nos-fab:active { transform: scale(.9); }
.nos-fab img {
  width: 100%; height: 100%;
  border-radius: 50%;
  object-fit: cover;
  display: block;
}
.nos-fab .nos-fab-ico {
  position: absolute;
  left: -4px; bottom: -4px;
  width: 24px; height: 24px;
  border-radius: 50%;
  background: var(--bg, #1a0a2e);
  border: 2px solid var(--pink, #ff5e8a);
  font-size: 12px;
  display: grid; place-items: center;
}
.nos-fab .nos-fab-badge {
  position: absolute;
  top: -5px; right: -5px;
  min-width: 22px; height: 22px;
  padding: 0 6px;
  border-radius: 11px;
  background: var(--yellow, #ffd93d);
  color: #1a0a2e;
  font: 700 12.5px/22px 'Quicksand', system-ui, sans-serif;
  text-align: center;
  box-shadow: 0 2px 8px rgba(0, 0, 0, .35);
}
.nos-fab.nos-ping { animation: nos-fab-ping .6s ease; }
.nos-fab.nos-hidden { opacity: 0; pointer-events: none; transform: scale(.6); }
@keyframes nos-fab-in { from { transform: scale(0); opacity: 0; } to { transform: scale(1); opacity: 1; } }
@keyframes nos-fab-ping { 0%, 100% { transform: scale(1); } 35% { transform: scale(1.18); } 65% { transform: scale(.95); } }

.nos-panel {
  position: fixed;
  left: 0; top: 0;
  width: 100%;
  height: 100%;
  z-index: 10050; /* por cima de tudo do site, inclusive o aviso de paisagem */
  background: var(--bg, #1a0a2e);
  visibility: hidden;
  pointer-events: none;
  contain: strict;
}
.nos-panel.open {
  visibility: visible;
  pointer-events: auto;
}
.nos-panel.anim { transition: transform .22s cubic-bezier(.2, .8, .2, 1); }
.nos-panel.off { transform: translateY(100%); }
.nos-panel iframe {
  width: 100%; height: 100%;
  border: 0;
  display: block;
  background: var(--bg, #1a0a2e);
}
@media (prefers-reduced-motion: reduce) { .nos-panel.anim { transition: none; } }
`;

let fab, badge, panel, frame = null;
let isOpen = false;
let unread = 0;
let pausedSunday = null;

// ===== botão =====

const otherAvatar = () => {
  const me = readNos('me');
  const token = readNos('token');
  const id = me?.other?.id;
  if (!id) return null;
  const v = me.other.avatarVersion;
  if (v != null && token) return `${API_URL}/chat/avatar/${id}?k=${encodeURIComponent(token)}&v=${v}`;
  return `assets/img/avatar-${id === 'luana' ? 'luana' : 'bruno'}.jpg`;
};

// não lidas a partir do cache do chat — o badge aparece antes do iframe carregar
const cachedUnread = () => {
  const me = readNos('me');
  const cache = readNos('cache');
  if (!me?.me || !Array.isArray(cache)) return 0;
  return cache.filter((m) => m.id && m.author !== me.me && !m.readAt && !m.deletedAt).length;
};

const setBadge = (n) => {
  const was = unread;
  unread = Math.max(0, n | 0);
  badge.hidden = !unread;
  badge.textContent = unread > 99 ? '99+' : String(unread);
  fab.setAttribute('aria-label', unread ? `abrir nosso chat — ${unread} não lida${unread > 1 ? 's' : ''}` : 'abrir nosso chat');
  if (unread > was && !isOpen) {
    fab.classList.remove('nos-ping');
    void fab.offsetWidth;
    fab.classList.add('nos-ping');
  }
};

const buildFab = () => {
  const style = document.createElement('style');
  style.id = 'nos-chat-style';
  style.textContent = CSS;
  document.head.appendChild(style);

  fab = document.createElement('button');
  fab.type = 'button';
  fab.id = 'nos-chat-btn';
  fab.className = 'nos-fab';
  const src = otherAvatar();
  fab.innerHTML = src
    ? `<img alt="" decoding="async"><span class="nos-fab-ico" aria-hidden="true">💬</span><span class="nos-fab-badge" hidden></span>`
    : `<span aria-hidden="true">💬</span><span class="nos-fab-badge" hidden></span>`;
  if (src) {
    const img = fab.querySelector('img');
    img.src = src;
    // foto falhou (sem rede / expirou): volta pro balãozinho
    img.onerror = () => { img.remove(); fab.querySelector('.nos-fab-ico').style.cssText = 'position:static;width:auto;height:auto;border:0;background:none;font-size:25px'; };
  }
  badge = fab.querySelector('.nos-fab-badge');
  fab.addEventListener('click', open);
  document.body.appendChild(fab);
  setBadge(cachedUnread());
};

// ===== painel + iframe =====

const mountFrame = () => {
  if (frame) return;
  panel = document.createElement('div');
  panel.className = 'nos-panel';
  panel.id = 'nos-chat-panel';
  panel.setAttribute('aria-hidden', 'true');
  frame = document.createElement('iframe');
  frame.title = 'Nós 💛';
  frame.src = CHAT_URL;
  frame.setAttribute('allow', 'camera; microphone; geolocation; clipboard-write; fullscreen; autoplay');
  frame.addEventListener('load', () => tellVisible());
  panel.appendChild(frame);
  document.body.appendChild(panel);
  fitToViewport();
};

const tellVisible = () => {
  try { frame?.contentWindow?.postMessage({ type: 'nos:visible', visible: isOpen }, ORIGIN); } catch { /* nada */ }
};

// teclado do celular: o painel acompanha a área visível (o site não usa
// interactive-widget, então quem encolhe é o visualViewport)
const fitToViewport = () => {
  if (!panel) return;
  const vv = window.visualViewport;
  if (!vv || !isOpen) { panel.style.height = ''; panel.style.top = ''; return; }
  panel.style.height = vv.height + 'px';
  panel.style.top = vv.offsetTop + 'px';
};
window.visualViewport?.addEventListener('resize', fitToViewport);
window.visualViewport?.addEventListener('scroll', fitToViewport);

// vídeo do domingo e chat não tocam juntos
const pauseSiteVideo = () => {
  const v = document.getElementById('sunday-video');
  if (v && !v.paused) { v.pause(); pausedSunday = v; }
};
const resumeSiteVideo = () => {
  const v = pausedSunday;
  pausedSunday = null;
  if (v && v.isConnected) v.play().catch(() => {});
};

function open() {
  if (isOpen) return;
  mountFrame();
  isOpen = true;
  pauseSiteVideo();
  panel.classList.remove('anim');
  panel.classList.add('off', 'open');
  panel.setAttribute('aria-hidden', 'false');
  fab.classList.add('nos-hidden');
  fitToViewport();
  tellVisible();
  // botão voltar (Android / navegador) fecha o painel em vez de sair do site
  try { history.pushState({ nosChat: true }, ''); } catch { /* nada */ }
  // desliza de baixo (próximo frame, pra transição pegar)
  void panel.offsetHeight;
  panel.classList.add('anim');
  panel.classList.remove('off');
  try { frame.focus({ preventScroll: true }); } catch { /* nada */ }
}

function hide() {
  if (!isOpen) return;
  isOpen = false;
  tellVisible();
  panel.classList.add('anim', 'off');
  panel.setAttribute('aria-hidden', 'true');
  fab.classList.remove('nos-hidden');
  const done = () => {
    panel.removeEventListener('transitionend', done);
    clearTimeout(t);
    if (isOpen) return;
    // fica no lugar (escondido, mas "na tela") pra fotos lazy já estarem carregadas
    panel.classList.remove('open', 'anim', 'off');
    fitToViewport();
  };
  const t = setTimeout(done, 400);
  panel.addEventListener('transitionend', done);
  try { fab.focus({ preventScroll: true }); } catch { /* nada */ }
  resumeSiteVideo();
}

// fechar pelo ← do chat: volta a entrada que o open() empilhou
const close = () => {
  if (!isOpen) return;
  if (history.state?.nosChat) history.back(); // o popstate chama hide()
  else hide();
};

addEventListener('popstate', () => {
  if (isOpen && !history.state?.nosChat) hide();
});

addEventListener('message', (e) => {
  if (e.origin !== ORIGIN || !frame || e.source !== frame.contentWindow) return;
  const d = e.data || {};
  if (d.type === 'nos:unread') setBadge(d.count);
  else if (d.type === 'nos:close') close();
});

// toque na notificação com o site aberto: o SW do chat pede pra abrir o painel
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type === 'nos:open') open();
});

// ===== boot =====

buildFab();

// pré-carrega o chat depois da primeira pintura, sem disputar com o site
const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 300));
requestAnimationFrame(() => requestAnimationFrame(() => idle(mountFrame, { timeout: 2000 })));

// Esc (PC) com o foco ainda no site também fecha
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && isOpen) close();
});
