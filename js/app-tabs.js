// Casca do app: barra de abas embaixo — Início · Conversa · Mapa · Linha do tempo · Mais.
//
// Só é baixado a partir do lançamento (js/abas.js + js/lancamento.js): antes
// disso o site fica exatamente como era. iniciar() monta a barra e liga tudo.
// Não depende do main.js nem da sessão do site, então funciona também na trava
// do domingo e na tela trancada até 2027.
//
// Início = o próprio site. As outras abas são iframes da mesma origem,
// montados depois do load (ociosidade), escondidos por CSS: trocar de aba só
// troca a classe — nada recarrega e cada aba guarda o seu estado.
//   Conversa       → /chat/?embed=1
//   Mapa           → /chat/mapa/?embed=1
//   Linha do tempo → /chat/linha/?embed=1
//   Mais           → /chat/mais/?embed=1 (grade: Fotos, Livros, Jogos, Datas,
//                    Sonhos, Cartas e o botão de som — o mudo do app mora lá)
// Livros e Fotos não são mais abas: ?aba=livros|fotos|videos|jogos|datas|sonhos|cartas (ou {type:'nos:tab',
// tab:'livros'}) abre o Mais já no atalho ({type:'nos:abrir', item} pro Mais).
// Página que ainda não existe no servidor (404) vira um "chegando…" (srcdoc)
// e é conferida de novo a cada vez que a aba aparece.
//
// postMessage (mesma origem):
//   aba → site: {type:'nos:unread', count}   não lidas (badge da Conversa)
//               {type:'nos:depth', depth}     camadas abertas dentro da aba
//               {type:'nos:keyboard', open}   campo de texto focado (teclado)
//               {type:'nos:home'}             Esc dentro da aba
//               {type:'nos:tab', tab}         pedir outra aba (ex.: livros → conversa)
//   site → aba: {type:'nos:visible', visible} aba à vista ou não
//               {type:'nos:pop', depth}       o voltar fechou camadas até depth
//               {type:'nos:abrir', item}      (só o Mais) abrir um atalho
//
// Histórico: o site é o dono de TODAS as entradas (as abas não empilham nada
// sozinhas). Numa aba X com N camadas abertas o histórico é
//   [site] [X,0] [X,1] … [X,N]
// e no Início é [site] [inicio,0] — uma "guarda" que segura o voltar do Android:
// o voltar fecha as camadas da aba e depois volta pro Início, sem sair do site;
// no Início ele volta uma tela do site (evento 'nos:voltar', que o js/nav.js
// atende) e, na raiz, pede "toque de novo pra sair" (2º voltar em 2 s sai).
// Trocar de aba desfaz as entradas da aba anterior (sem mexer na tela dela).

import { pausarTudo, retomar } from './som.js';

const ORIGIN = location.origin;
const TABS = ['inicio', 'conversa', 'mapa', 'linha', 'mais'];
const URLS = {
  conversa: 'chat/?embed=1',
  mapa: 'chat/mapa/?embed=1',
  linha: 'chat/linha/?embed=1',
  mais: 'chat/mais/?embed=1',
};
// atalhos do Mais que também podem ser pedidos como "aba" (?aba=livros, nos:tab)
const ITENS_MAIS = ['livros', 'jogar', 'jogos', 'datas', 'sonhos', 'cartas', 'videos', 'lembrancas', 'listas', 'jogamos', 'adois'];
// páginas feitas em paralelo: se ainda derem 404, a aba mostra "chegando…"
const CONFERIR = new Set(['mapa', 'linha']);
const TITLES = { conversa: 'Nós 💛', mapa: 'Nosso mapa', linha: 'Linha do tempo', mais: 'Mais' };
const coarse = matchMedia('(pointer: coarse)').matches;
const root = document.documentElement;


const ICONS = {
  inicio: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 10.2 12 3.5l8.5 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4.2v-6.2H9.2v6.2H5A1.5 1.5 0 0 1 3.5 19z"/></svg>',
  conversa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 11.6a8.4 8.4 0 0 1-12.3 7.5L3.5 20.5l1.4-4.5a8.4 8.4 0 1 1 15.6-4.4z"/></svg>',
  mapa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.2s-6.6-5.6-6.6-11a6.6 6.6 0 0 1 13.2 0c0 5.4-6.6 11-6.6 11z"/><circle cx="12" cy="10.1" r="2.4"/></svg>',
  linha: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.5v17"/><circle cx="6.5" cy="7" r="2.3"/><circle cx="6.5" cy="17" r="2.3"/><path d="M11 6h8.5M11 8.5h5.5M11 16h8.5M11 18.5h5.5"/></svg>',
  mais: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>',
};
const LABELS = { inicio: 'Início', conversa: 'Conversa', mapa: 'Mapa', linha: 'Linha do tempo', mais: 'Mais' };

// "chegando…" para uma aba cuja página ainda não existe
const placeholder = (tab) => `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#1a0a2e;color:#fff;font-family:Quicksand,system-ui,sans-serif}
body{display:grid;place-items:center;text-align:center;background:radial-gradient(circle at 50% 35%,#2a1448,#1a0a2e 70%)}
.b{font-size:64px;animation:f 2.6s ease-in-out infinite}h1{font:700 34px/1.1 Caveat,cursive;color:#ffd93d;margin:14px 0 6px}
p{margin:0 28px;color:#e0d5f0;font-size:15px;line-height:1.5}.d span{display:inline-block;animation:p 1.2s infinite}.d span:nth-child(2){animation-delay:.2s}.d span:nth-child(3){animation-delay:.4s}
@keyframes f{50%{transform:translateY(-10px) rotate(-4deg)}}@keyframes p{50%{opacity:.2}}</style></head>
<body><div><div class="b">${tab === 'mapa' ? '🗺️' : '🕰️'}</div><h1>${tab === 'mapa' ? 'Nosso mapa' : 'Nossa linha do tempo'}</h1>
<p>chegando<span class="d"><span>.</span><span>.</span><span>.</span></span> 💛<br>${tab === 'mapa' ? 'os lugares de vocês dois, com fotos e música' : 'cada momento de vocês, mês a mês'}</p></div></body></html>`;
const existe = (url) => fetch(url, { method: 'HEAD', cache: 'no-store' }).then((r) => r.ok, () => true);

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
// o botão de som (mudo do app todo) mora no Mais: chat/mais/ usa js/som.js

const layer = document.createElement('div');
layer.id = 'app-frames';
layer.className = 'app-frames';
layer.setAttribute('aria-hidden', 'true');
const links = {};
bar.querySelectorAll('[data-tab]').forEach((a) => { links[a.dataset.tab] = a; });
const badge = links.conversa.querySelector('.app-tab-badge');

const frames = {}; // aba -> iframe
const depth = { inicio: 0, conversa: 0, mapa: 0, linha: 0, mais: 0 };
let itemPendente = null; // atalho do Mais pedido antes do iframe carregar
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

const urlOf = (tab) => new URL(URLS[tab], document.baseURI).href;
// carrega a página de verdade, ou o "chegando…" se ela ainda não existe
const carregar = (f, tab) => {
  const url = urlOf(tab) + (tab === 'mais' && itemPendente ? '&ir=' + itemPendente : '');
  if (tab === 'mais') itemPendente = null;
  if (!CONFERIR.has(tab)) { f.src = url; return; }
  f.dataset.conferindo = '1';
  existe(url).then((ok) => {
    delete f.dataset.conferindo;
    if (ok) { f.removeAttribute('srcdoc'); delete f.dataset.chegando; f.src = url; } else if (!f.dataset.chegando) { f.dataset.chegando = '1'; f.srcdoc = placeholder(tab); }
  });
};
const mount = (tab) => {
  if (frames[tab] || !URLS[tab]) return frames[tab];
  const f = document.createElement('iframe');
  f.title = TITLES[tab];
  f.dataset.tab = tab;
  f.setAttribute('allow', 'camera; microphone; geolocation; clipboard-write; fullscreen; autoplay');
  carregar(f, tab);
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
  if (tab !== 'inicio') {
    const f = mount(tab);
    // era "chegando…": a página pode ter ficado pronta
    if (f?.dataset.chegando && !f.dataset.conferindo) carregar(f, tab);
  }
  const prev = cur;
  if (prev === tab) return;
  cur = tab;
  desarmarSaida();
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
// desejado: [site] + (aba ≠ Início ? [aba,0]…[aba,depth] : [inicio,0])
// (sem a guarda do Início só no "toque de novo pra sair": aí o próximo voltar sai)

let syncing = false;
let syncAgain = false;
let traverseDone = null;
let sairArmado = false;
let sairT = null;
let sairAviso = null;

const stateOf = (s) => (s && TABS.includes(s.nosTab) ? { tab: s.nosTab, d: s.nosTab === 'inicio' ? 0 : s.d | 0 } : null);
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
      const want = cur === 'inicio' && sairArmado ? null : { tab: cur, d: depth[cur] };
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

function desarmarSaida() {
  sairArmado = false;
  clearTimeout(sairT);
  sairAviso?.remove();
  sairAviso = null;
}

// o voltar caiu na base com o Início na tela (a guarda saiu)
function voltarNoInicio() {
  // apresentação do 2.0 na tela: o voltar encerra ela (como o Esc)
  if (root.classList.contains('ap-on')) {
    dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    syncHistory();
    return;
  }
  // no meio do fluxo do site: volta uma tela (js/nav.js cancela o evento se voltou)
  if (!dispatchEvent(new CustomEvent('nos:voltar', { cancelable: true }))) { syncHistory(); return; }
  // raiz do Início: o próximo voltar em 2 s sai do app
  sairArmado = true;
  sairAviso = document.createElement('div');
  sairAviso.className = 'app-tabs-sair';
  sairAviso.setAttribute('role', 'status');
  sairAviso.textContent = 'toque em voltar de novo pra sair 💛';
  document.body.appendChild(sairAviso);
  sairT = setTimeout(() => {
    desarmarSaida();
    syncHistory(); // ficou: põe a guarda de volta
  }, 2000);
}

addEventListener('popstate', () => {
  if (traverseDone) { traverseDone(); return; } // fomos nós (troca de aba)
  // o voltar/avançar do navegador
  const st = stateOf(history.state);
  if (!st) {
    if (cur === 'inicio') voltarNoInicio();
    else { show('inicio'); syncHistory(); } // voltou de uma aba: guarda do Início de novo
    return;
  }
  if (st.tab === 'inicio') { // avançar de volta para a guarda
    desarmarSaida();
    if (cur !== 'inicio') show('inicio');
    return;
  }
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

function go(tab, item = null) {
  if (ITENS_MAIS.includes(tab)) { item = tab; tab = 'mais'; }
  if (!TABS.includes(tab)) return;
  if (tab === 'mais' && item) abrirNoMais(item);
  else if (tab === cur) {
    // tocar de novo na aba aberta: volta para a raiz dela
    if (tab !== 'inicio' && depth[tab]) history.go(-depth[tab]);
    return;
  }
  if (tab === cur) return;
  show(tab);
  syncHistory();
}

// abre um atalho do Mais (Livros, Fotos…): manda pro iframe, ou guarda para o src
function abrirNoMais(item) {
  const f = frames.mais;
  if (f?.dataset.loaded) post('mais', { type: 'nos:abrir', item });
  else if (f) f.addEventListener('load', () => post('mais', { type: 'nos:abrir', item }), { once: true });
  else itemPendente = item;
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
let startTab = TABS.includes(asked) ? asked : stateOf(history.state)?.tab || 'inicio';
// o atalho também fica uns segundos na sessão: na 1ª visita o SW do site recarrega a
// página logo depois de instalar, e aí o ?aba= já saiu da URL
let item = ITENS_MAIS.includes(asked) ? asked : null;
try {
  if (item) sessionStorage.setItem('nos.abaItem', JSON.stringify({ item, t: Date.now() }));
  else if (!asked) {
    const s = JSON.parse(sessionStorage.getItem('nos.abaItem') || 'null');
    if (s && Date.now() - s.t < 15000 && startTab === 'mais') item = s.item;
  }
} catch { /* sem storage */ }
if (item) { itemPendente = item; startTab = 'mais'; }
if (startTab !== 'inicio') show(startTab);
syncHistory();

// pré-carrega depois da primeira pintura, sem disputar com o site:
// Conversa primeiro; Mapa, Linha e Mais um por vez nas ociosidades seguintes
const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 300));
const preload = () => {
  const fila = ['mapa', 'linha', 'mais'];
  const proximo = () => {
    const t = fila.shift();
    if (!t) return;
    idle(() => {
      const f = mount(t);
      if (f.dataset.loaded) proximo(); else f.addEventListener('load', proximo, { once: true });
    }, { timeout: 4000 });
  };
  idle(() => {
    const c = mount('conversa');
    if (c.dataset.loaded) proximo();
    else c.addEventListener('load', proximo, { once: true });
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

// apresentação do 2.0, uma vez por aparelho (js/apresenta-2-0.js decide quando)
import('./apresenta-2-0.js?v=1').then((m) => m.apresentar({ go, pedida: asked, viaVirada: params.get('site') === '1' })).catch(() => {});
}
