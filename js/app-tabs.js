// Casca do app: barra de abas embaixo — Início · Conversa · Livros.
//
// Só é baixado a partir do lançamento (js/abas.js + js/lancamento.js): antes
// disso o site fica exatamente como era. iniciar() monta a barra e liga tudo.
// Não depende do main.js nem da sessão do site, então funciona também na trava
// do domingo e na tela trancada até 2027.
//
// Início = o próprio site. As outras abas são iframes da mesma origem,
// montados depois do load (ociosidade), escondidos por CSS: trocar de aba só
// troca a classe — nada recarrega e cada aba guarda o seu estado.
//   Conversa → /chat/?embed=1
//   Livros   → /chat/livros/?embed=1
//   Fotos    → /chat/?embed=1&view=fotos (só a galeria: lê a API, sem socket)
//
// postMessage (mesma origem):
//   aba → site: {type:'nos:unread', count}   não lidas (badge da Conversa)
//               {type:'nos:depth', depth}     camadas abertas dentro da aba
//               {type:'nos:keyboard', open}   campo de texto focado (teclado)
//               {type:'nos:home'}             Esc dentro da aba
//               {type:'nos:tab', tab}         pedir outra aba (ex.: livros → conversa)
//   site → aba: {type:'nos:visible', visible} aba à vista ou não
//               {type:'nos:pop', depth}       o voltar fechou camadas até depth
//
// Histórico: o site é o dono de TODAS as entradas (as abas não empilham nada
// sozinhas). Numa aba X com N camadas abertas o histórico é
//   [site] [X,0] [X,1] … [X,N]
// então o voltar fecha as camadas da aba e depois volta pro Início, sem sair do
// site; trocar de aba desfaz as entradas da aba anterior (sem mexer na tela dela).

import { mudo, setMudo, aoMudar, pausarTudo, retomar } from './som.js';

const ORIGIN = location.origin;
// a galeria (Nossas fotos) fica no menu ⋮ da conversa, não é aba
const TABS = ['inicio', 'conversa', 'livros'];
const URLS = {
  conversa: 'chat/?embed=1',
  livros: 'chat/livros/?embed=1',
  fotos: 'chat/?embed=1&view=fotos',
};
const TITLES = { conversa: 'Nós 💛', livros: 'Livros', fotos: 'Nossas fotos' };
const coarse = matchMedia('(pointer: coarse)').matches;
const root = document.documentElement;


const ICONS = {
  inicio: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 10.2 12 3.5l8.5 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4.2v-6.2H9.2v6.2H5A1.5 1.5 0 0 1 3.5 19z"/></svg>',
  conversa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 11.6a8.4 8.4 0 0 1-12.3 7.5L3.5 20.5l1.4-4.5a8.4 8.4 0 1 1 15.6-4.4z"/></svg>',
  livros: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5A1.8 1.8 0 0 1 6.3 3.2H19.5v14.6H6.3a1.8 1.8 0 0 0-1.8 1.8z"/><path d="M4.5 19.6a1.8 1.8 0 0 0 1.8 1.8h13.2v-3.6"/></svg>',
  fotos: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><circle cx="9" cy="9" r="1.7"/><path d="m20.5 15.5-4.8-4.8L5.5 20.5"/></svg>',
};
const LABELS = { inicio: 'Início', conversa: 'Conversa', livros: 'Livros', fotos: 'Fotos' };

let started = false;

export function iniciar({ aoVivo = false } = {}) {
if (started) return;
started = true;

// ===== DOM da barra (só existe a partir do lançamento) =====
const bar = document.createElement('nav');
bar.id = 'app-tabbar';
bar.className = 'app-tabbar';
bar.setAttribute('aria-label', 'Seções');
bar.innerHTML = TABS.map((t, i) => `<a href="${t === 'inicio' ? './' : '?aba=' + t}" class="app-tab" data-tab="${t}" style="--i:${i}">` +
  `<span class="app-tab-ico">${ICONS[t]}${t === 'conversa' ? '<span class="app-tab-badge" hidden></span>' : ''}</span>` +
  `<span class="app-tab-label">${LABELS[t]}</span></a>`).join('');
// botão de som: sempre na barra, deixa o app todo mudo (site e abas)
const SOM_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const SOM_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5m0-5-5 5"/></svg>';
const somBtn = document.createElement('button');
somBtn.type = 'button';
somBtn.className = 'app-tab app-som';
somBtn.style.setProperty('--i', TABS.length);
const pintaSom = () => {
  const m = mudo();
  somBtn.innerHTML = `<span class="app-tab-ico">${m ? SOM_OFF : SOM_ON}</span><span class="app-tab-label">${m ? 'Mudo' : 'Som'}</span>`;
  somBtn.setAttribute('aria-pressed', String(m));
  somBtn.setAttribute('aria-label', m ? 'Ligar o som do app' : 'Deixar o app sem som');
  somBtn.classList.toggle('mudo', m);
};
pintaSom();
somBtn.addEventListener('click', () => setMudo(!mudo()));
aoMudar(pintaSom);
bar.appendChild(somBtn);

const layer = document.createElement('div');
layer.id = 'app-frames';
layer.className = 'app-frames';
layer.setAttribute('aria-hidden', 'true');
const links = {};
bar.querySelectorAll('[data-tab]').forEach((a) => { links[a.dataset.tab] = a; });
const badge = links.conversa.querySelector('.app-tab-badge');

const frames = {}; // aba -> iframe
const depth = { conversa: 0, livros: 0, fotos: 0 };
let cur = 'inicio';
let pausadosNoInicio = [];
let kbMsg = false; // teclado avisado pelo iframe
let kbOffT = null;
let pausedSunday = null;

// ===== badge (antes do iframe carregar, sai do cache que o chat guardou) =====

const readNos = (key) => {
  try { return JSON.parse(localStorage.getItem('nos.' + key)); } catch { return null; }
};
const cachedUnread = () => {
  const me = readNos('me');
  const cache = readNos('cache');
  if (!me?.me || !Array.isArray(cache)) return 0;
  return cache.filter((m) => m.id && m.author !== me.me && !m.readAt && !m.deletedAt).length;
};
const setBadge = (n) => {
  const count = Math.max(0, n | 0);
  const was = badge.hidden ? 0 : parseInt(badge.textContent, 10) || 0;
  if (count > was && cur !== 'conversa') {
    badge.classList.remove('ping');
    void badge.offsetWidth;
    badge.classList.add('ping');
  }
  badge.hidden = !count;
  badge.textContent = count > 99 ? '99+' : String(count);
  links.conversa.setAttribute('aria-label', count ? `Conversa — ${count} não lida${count > 1 ? 's' : ''}` : 'Conversa');
};

// ===== iframes =====

const mount = (tab) => {
  if (frames[tab] || !URLS[tab]) return frames[tab];
  const f = document.createElement('iframe');
  f.title = TITLES[tab];
  f.dataset.tab = tab;
  f.src = new URL(URLS[tab], document.baseURI).href;
  if (tab !== 'livros') f.setAttribute('allow', 'camera; microphone; geolocation; clipboard-write; fullscreen; autoplay');
  f.addEventListener('load', () => {
    f.dataset.loaded = '1';
    // recarregou (login, erro): começa sem camadas
    if (depth[tab]) { depth[tab] = 0; if (cur === tab) syncHistory(); }
    tell(tab);
  });
  if (tab === cur) f.classList.add('on');
  layer.appendChild(f);
  frames[tab] = f;
  return f;
};
const post = (tab, msg) => {
  try { frames[tab]?.contentWindow?.postMessage(msg, ORIGIN); } catch { /* nada */ }
};
const tell = (tab) => post(tab, { type: 'nos:visible', visible: cur === tab && !document.hidden });
const tabOf = (win) => TABS.find((t) => frames[t] && frames[t].contentWindow === win);

// ===== vídeo do domingo: nunca junto com o chat; em tela cheia, sem barra =====

const sundayWrap = document.getElementById('sunday-video-wrap');
const sundayVideo = document.getElementById('sunday-video');
const pauseSunday = () => {
  if (sundayVideo && !sundayVideo.paused) { sundayVideo.pause(); pausedSunday = sundayVideo; }
};
const resumeSunday = () => {
  const v = pausedSunday;
  pausedSunday = null;
  if (v && v.isConnected && !sundayWrap?.hidden) v.play().catch(() => {});
};

// ===== barra some com o teclado e com o vídeo do domingo =====

const kbByViewport = () => {
  const vv = window.visualViewport;
  return !!vv && coarse && innerHeight - vv.height > 140;
};
// com o teclado aberto a aba acompanha a área visível (o site não usa
// interactive-widget, então quem encolhe é o visualViewport)
const fitToViewport = () => {
  const vv = window.visualViewport;
  if (!vv || cur === 'inicio' || !kbByViewport()) { layer.style.height = ''; layer.style.top = ''; return; }
  layer.style.height = vv.height + 'px';
  layer.style.top = vv.offsetTop + 'px';
};
const updateBar = () => {
  const off = (coarse && kbMsg) || kbByViewport() || (cur === 'inicio' && sundayWrap && !sundayWrap.hidden);
  root.classList.toggle('tabbar-off', !!off);
  fitToViewport();
};
window.visualViewport?.addEventListener('resize', updateBar);
window.visualViewport?.addEventListener('scroll', fitToViewport);
if (sundayWrap) new MutationObserver(updateBar).observe(sundayWrap, { attributes: true, attributeFilter: ['hidden'] });

// ===== mostrar uma aba (só visual — instantâneo) =====

function show(tab) {
  if (!TABS.includes(tab)) tab = 'inicio';
  if (tab !== 'inicio') mount(tab);
  const prev = cur;
  if (prev === tab) return;
  cur = tab;
  root.classList.toggle('tab-on', tab !== 'inicio');
  for (const t of TABS) {
    const on = t === tab;
    links[t].classList.toggle('on', on);
    if (on) links[t].setAttribute('aria-current', 'page'); else links[t].removeAttribute('aria-current');
    frames[t]?.classList.toggle('on', on);
  }
  layer.setAttribute('aria-hidden', tab === 'inicio' ? 'true' : 'false');
  // o teclado era do campo da aba anterior
  clearTimeout(kbOffT);
  kbMsg = false;
  if (tab === 'inicio') resumeSunday(); else pauseSunday();
  // música do site só no Início: pausa ao sair, continua ao voltar
  if (prev === 'inicio') pausadosNoInicio = pausarTudo();
  else if (tab === 'inicio') { retomar(pausadosNoInicio); pausadosNoInicio = []; }
  updateBar();
  if (prev !== 'inicio') tell(prev);
  if (tab !== 'inicio') {
    tell(tab);
    try { frames[tab].focus({ preventScroll: true }); } catch { /* nada */ }
  }
}

// ===== histórico =====
// desejado: [site] + (aba ≠ Início ? [aba,0]…[aba,depth] : nada)

let syncing = false;
let syncAgain = false;
let traverseDone = null;

const stateOf = (s) => (s && TABS.includes(s.nosTab) && s.nosTab !== 'inicio' ? { tab: s.nosTab, d: s.d | 0 } : null);
const traverse = (delta) => new Promise((resolve) => {
  const t = setTimeout(() => { traverseDone = null; resolve(); }, 700);
  traverseDone = () => { clearTimeout(t); traverseDone = null; resolve(); };
  history.go(delta);
});
const push = (tab, from, to) => {
  for (let i = from; i <= to; i++) history.pushState({ nosTab: tab, d: i }, '');
};

async function syncHistory() {
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    for (let guard = 0; guard < 6; guard++) {
      syncAgain = false;
      const have = stateOf(history.state);
      const want = cur === 'inicio' ? null : { tab: cur, d: depth[cur] };
      if (!have && !want) break;
      if (!have) { push(want.tab, 0, want.d); break; }
      if (!want) { await traverse(-(have.d + 1)); continue; }
      if (have.tab === want.tab) {
        if (have.d === want.d) break;
        if (have.d < want.d) { push(want.tab, have.d + 1, want.d); break; }
        await traverse(want.d - have.d);
        continue;
      }
      if (have.d > 0) { await traverse(-have.d); continue; }
      history.replaceState({ nosTab: want.tab, d: 0 }, '');
      push(want.tab, 1, want.d);
      break;
    }
  } finally {
    syncing = false;
    if (syncAgain) syncHistory();
  }
}

addEventListener('popstate', () => {
  if (traverseDone) { traverseDone(); return; } // fomos nós (troca de aba)
  // o voltar/avançar do navegador
  const st = stateOf(history.state);
  if (!st) { show('inicio'); return; }
  if (st.tab !== cur) show(st.tab);
  if (st.d < depth[st.tab]) {
    depth[st.tab] = st.d;
    post(st.tab, { type: 'nos:pop', depth: st.d });
  } else if (st.d > depth[st.tab]) {
    // avançar para uma camada que já foi fechada: não dá pra reabrir
    history.replaceState({ nosTab: st.tab, d: depth[st.tab] }, '');
  }
});

// ===== ação do usuário: ir para uma aba =====

function go(tab) {
  if (!TABS.includes(tab)) return;
  if (tab === cur) {
    // tocar de novo na aba aberta: volta para a raiz dela
    if (tab !== 'inicio' && depth[tab]) history.go(-depth[tab]);
    return;
  }
  show(tab);
  syncHistory();
}

bar.addEventListener('click', (e) => {
  const a = e.target.closest('[data-tab]');
  if (!a) return;
  e.preventDefault();
  go(a.dataset.tab);
});

addEventListener('message', (e) => {
  if (e.origin !== ORIGIN) return;
  const tab = tabOf(e.source);
  if (!tab) return;
  const d = e.data || {};
  switch (d.type) {
    case 'nos:unread':
      if (tab === 'conversa') setBadge(d.count);
      break;
    case 'nos:depth': {
      const n = Math.max(0, d.depth | 0);
      if (n === depth[tab]) break;
      depth[tab] = n;
      if (tab === cur) syncHistory();
      break;
    }
    case 'nos:keyboard':
      if (tab !== cur) break;
      clearTimeout(kbOffT);
      if (d.open) { kbMsg = true; updateBar(); }
      // fecha com atraso: pular de um campo pro outro não pisca a barra
      else kbOffT = setTimeout(() => { kbMsg = false; updateBar(); }, 120);
      break;
    case 'nos:home':
    case 'nos:close':
      if (tab === cur) go('inicio');
      break;
    case 'nos:tab':
      go(d.tab);
      break;
  }
});

// toque na notificação com o site aberto: o SW do chat pede a aba Conversa
navigator.serviceWorker?.addEventListener('message', (e) => {
  const t = e.data?.type;
  if (t === 'nos:tab') go(e.data.tab || 'conversa');
  else if (t === 'nos:open') go('conversa');
});

// Esc (PC) com o foco no site: volta ao Início
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && cur !== 'inicio') go('inicio');
});

document.addEventListener('visibilitychange', () => { if (cur !== 'inicio') tell(cur); });

// login/logout numa aba: as outras recarregam com o token novo
addEventListener('storage', (e) => {
  if (e.key !== 'nos.token') return;
  for (const t of Object.keys(frames)) {
    try { frames[t].contentWindow.location.reload(); } catch { /* nada */ }
  }
  if (!e.newValue) setBadge(0);
});

// ===== boot =====

setBadge(cachedUnread());

// aba pedida na URL (?aba=conversa — clique da notificação) ou a de antes de recarregar.
// &chamada=<id> (notificação de chamada) só limpa: o call.js da Conversa recebe o convite de novo ao conectar
const params = new URLSearchParams(location.search);
const asked = params.get('aba');
if (asked || params.has('chamada')) {
  params.delete('aba');
  params.delete('chamada');
  const q = params.toString();
  history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash);
}
const startTab = TABS.includes(asked) ? asked : stateOf(history.state)?.tab || 'inicio';
if (startTab !== 'inicio') show(startTab);
syncHistory();

// pré-carrega depois da primeira pintura, sem disputar com o site:
// Conversa primeiro; Livros e Fotos na ociosidade seguinte
const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 300));
const preload = () => {
  idle(() => {
    const c = mount('conversa');
    const rest = () => idle(() => mount('livros'), { timeout: 3000 });
    if (c.dataset.loaded) rest();
    else c.addEventListener('load', rest, { once: true });
  }, { timeout: 2000 });
};
if (document.readyState === 'complete') preload();
else addEventListener('load', preload, { once: true });

// ===== na tela =====
if (cur === 'inicio') {
  links.inicio.classList.add('on');
  links.inicio.setAttribute('aria-current', 'page');
}
let intro = aoVivo;
try { intro = intro || !localStorage.getItem('nos.tabsIntro'); localStorage.setItem('nos.tabsIntro', '1'); } catch { /* nada */ }
if (intro) {
  bar.classList.add('intro');
  root.classList.add('tabbar-intro');
  setTimeout(() => { bar.classList.remove('intro'); root.classList.remove('tabbar-intro'); }, 2400);
  if (aoVivo) {
    const hello = document.createElement('div');
    hello.className = 'app-tabs-hello';
    hello.setAttribute('role', 'status');
    hello.textContent = '✨ novidade: agora é um app nosso 💛';
    document.body.appendChild(hello);
    setTimeout(() => hello.remove(), 5500);
  }
}
document.body.append(layer, bar);
root.classList.add('has-tabbar');

// medição: quando a barra ficou viva
window.__tabsReady = Math.round(performance.now());
window.__appTabs = { go, get cur() { return cur; }, depth };
}
