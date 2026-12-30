// Livros — app de leitura do casal (boot, login, roteador por hash).
// Rotas: #/estante  #/buscar  #/livro/<id>  #/notas  #/stats
import { API_URL, readToken } from '../../js/config.js';
import { $, toast } from '../../js/util.js';
import * as St from './store.js';
import { avatarHtml } from './ui.js';
import * as estante from './estante.js';
import { initTimer } from './timer.js';
import { liberado } from '../../../js/lancamento.js';

const T0 = performance.now();
const params = new URLSearchParams(location.search);
const MOCK = params.get('mock') === '1' && ['localhost', '127.0.0.1'].includes(location.hostname); // API falsa só em teste local: fora dele ?mock=1 não abre nada (nem antes do lançamento)
// aba Livros do app do site: o histórico é do site (ver js/app-tabs.js). As
// telas não empilham entradas no navegador; a pilha fica aqui e o site só sabe
// a profundidade (nos:depth) e manda voltar (nos:pop).
const EMBED = params.get('embed') === '1' && window.parent !== window;
const stack = [location.hash || '#/estante'];
const toParent = (msg) => { try { window.parent.postMessage(msg, location.origin); } catch { /* nada */ } };
// as folhas ("Já li", páginas, nota…) são o #modal: contam como mais uma camada pro voltar do Android
const modalAberto = () => { const m = document.getElementById('modal'); return !!m && !m.hidden; };
const tellDepth = () => toParent({ type: 'nos:depth', depth: stack.length - 1 + (modalAberto() ? 1 : 0) });

const TITLES = { estante: 'Nossa estante', buscar: 'Buscar livros', livro: 'Livro', notas: 'Anotações', stats: 'Nosso ano' };
const LOADERS = {
  estante: () => Promise.resolve(estante),
  buscar: () => import('./buscar.js'),
  livro: () => import('./livro.js'),
  stats: () => import('./stats.js'),
  notas: () => Promise.resolve({ mount: mountNotasTab }),
};

const scrollPos = new Map();
let cur = null; // { hash, inst, cleanup }
let navSeq = 0;

export function navigate(hash) {
  if (location.hash === hash) { route(); return; }
  if (!EMBED) { location.hash = hash; return; }
  stack.push(hash);
  location.replace(hash);
  tellDepth();
}

// troca de seção (Estante·Buscar·Notas·Stats): começa uma pilha nova
function switchSection(hash) {
  if (location.hash === hash && stack.length === 1) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const was = stack.length;
  stack.length = 0;
  stack.push(hash);
  if (location.hash === hash) route(); else location.replace(hash);
  if (was !== 1) tellDepth();
}

function popTo(depth) {
  const n = Math.max(0, depth);
  // a folha aberta é a camada de cima: fecha como um toque fora dela
  if (modalAberto() && n < stack.length) document.getElementById('modal').click();
  if (n >= stack.length - 1) return;
  stack.length = n + 1;
  location.replace(stack[n]);
}

function wireEmbed() {
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const href = a.getAttribute('href');
    if (href.startsWith('#/')) {
      e.preventDefault();
      if (a.closest('#tabbar')) switchSection(href); else navigate(href);
    } else if (href === '../' || href.startsWith('../?')) {
      // "Ir para o chat": é a aba Conversa
      e.preventDefault();
      toParent({ type: 'nos:tab', tab: 'conversa' });
    }
  });
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    if (e.data?.type === 'nos:pop') popTo(e.data.depth | 0);
  });
  const m = document.getElementById('modal');
  if (m) new MutationObserver(tellDepth).observe(m, { attributes: true, attributeFilter: ['hidden'] });
  // Esc (PC): volta uma tela; na raiz, volta ao Início do site
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !$('modal').hidden) return;
    if (stack.length > 1) { popTo(stack.length - 2); tellDepth(); } else toParent({ type: 'nos:home' });
  });
  // teclado do celular: a barra de abas do site some enquanto um campo está focado
  const isField = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['file', 'button', 'submit', 'checkbox', 'radio', 'range'].includes(el.type)));
  addEventListener('focusin', (e) => { if (isField(e.target)) toParent({ type: 'nos:keyboard', open: true }); });
  addEventListener('focusout', (e) => { if (isField(e.target)) toParent({ type: 'nos:keyboard', open: false }); });
}

function parse(hash) {
  const [, name = 'estante', arg = null] = (hash || '').replace(/^#\/?/, '#/').split('/');
  return { name: LOADERS[name] ? name : 'estante', arg: arg ? decodeURIComponent(arg) : null };
}

/** ctx que os módulos (meus e do outro agente) recebem. */
export function makeCtx(extra = {}) {
  const offs = [];
  const ctx = {
    api: St.request,
    me: St.S.me,
    other: St.S.other,
    names: { ...St.S.names },
    token: St.S.token,
    apiUrl: API_URL,
    mock: St.S.mock,
    avatarUrl: St.avatarUrl,
    navigate,
    toast,
    onChange(cb) { const off = St.onRemote(cb); offs.push(off); return off; },
    ...extra,
  };
  return { ctx, cleanup: () => offs.splice(0).forEach((f) => f()) };
}

async function route() {
  const hash = location.hash || '#/estante';
  const { name, arg } = parse(hash);
  const seq = ++navSeq;
  if (cur) {
    scrollPos.set(cur.hash, window.scrollY);
    try { cur.inst?.destroy?.(); } catch (e) { console.error(e); }
    cur.cleanup?.();
  }
  cur = null;
  const mod = await LOADERS[name]();
  if (seq !== navSeq) return; // trocou de tela enquanto carregava
  document.body.dataset.route = name;
  $('top-title').textContent = TITLES[name];
  for (const a of document.querySelectorAll('#tabbar a')) {
    const on = a.dataset.tab === name || (name === 'livro' && a.dataset.tab === 'estante');
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const box = document.createElement('div');
  box.className = 'screen';
  $('view').replaceChildren(box);
  const { ctx, cleanup } = makeCtx(arg ? { bookId: arg } : {});
  let inst = null;
  try {
    inst = mod.mount(box, ctx, arg);
  } catch (e) {
    console.error(e);
    box.innerHTML = '<p class="empty">Algo deu errado nesta tela. 😕</p>';
  }
  cur = { hash, inst, cleanup };
  // volta para onde estava (ou topo numa tela nova)
  const y = scrollPos.get(hash) || 0;
  window.scrollTo(0, y);
  if (y) requestAnimationFrame(() => window.scrollTo(0, y));
}

// aba Notas = feed do outro agente (feed.js); se ainda não existir, placeholder
function mountNotasTab(box) {
  box.innerHTML = '<div class="sec"><div class="sk-line w70"></div><div class="sk-line w90"></div><div class="sk-line w40"></div></div>';
  const { ctx, cleanup } = makeCtx();
  let inst = null;
  let dead = false;
  import('./feed.js')
    .then((m) => {
      if (dead) return;
      box.innerHTML = '';
      inst = m.mountFeed(box, ctx);
    })
    .catch(() => {
      if (!dead) box.innerHTML = '<div class="empty-state"><div class="big">📝</div><h3>Anotações em breve</h3><p>Aqui vão aparecer as notas, citações e destaques de vocês dois.</p></div>';
    });
  return { destroy() { dead = true; try { inst?.destroy?.(); } catch { /* nada */ } cleanup(); } };
}

function showGate() {
  document.body.classList.add('no-auth');
  $('gate').hidden = false;
  $('view').innerHTML = '';
  $('tabbar').hidden = true;
  $('timer-pill').hidden = true;
}

function paintMe() {
  if (St.S.me) $('top-me').innerHTML = avatarHtml(St.S.me, 32);
}

async function boot() {
  // antes do lançamento quem abre direto volta pro site (embutido, o site já conferiu)
  if (!EMBED && !MOCK) {
    if (!(await liberado())) { location.replace('/'); return; }
  }
  document.documentElement.style.visibility = '';
  if (EMBED) wireEmbed();
  let token = readToken();
  let mock = null;
  if (MOCK) {
    mock = await import('./mock.js');
    token = 'mock-token-' + window.__mock.me;
  }
  if (!token) return showGate();

  St.init({ token, mock, unauthorized: showGate });
  St.onError((msg) => toast(msg));
  if (mock) window.__mock.emit = St.handleRemote;

  // sem "me" em cache (primeira vez): espera o /chat/me antes de montar
  const meP = St.loadMe();
  const libP = St.loadLibrary(); // em paralelo
  libP.catch(() => {});
  if (!St.S.me) {
    $('view').innerHTML = '<div class="screen"><div class="list">' + '<div class="row sk"><span class="cover sk-box" style="width:64px"></span><span class="row-body"><span class="sk-line w70"></span><span class="sk-line w40"></span></span></div>'.repeat(4) + '</div></div>';
    try { await meP; } catch (e) {
      if (e.status === 401) return;
      $('view').innerHTML = '<div class="empty-state"><div class="big">📡</div><h3>Sem conexão</h3><p>Não consegui falar com o servidor. Tente de novo daqui a pouco.</p><button class="btn primary" onclick="location.reload()">Tentar de novo</button></div>';
      return;
    }
  } else {
    meP.catch(() => {});
  }
  paintMe();
  St.on((ev) => { if (ev.kind === 'me') paintMe(); });
  // id temporário virou real: corrige a URL de quem está na página do livro
  St.on((ev) => {
    if (ev.kind === 'swap' && location.hash === '#/livro/' + ev.from) {
      history.replaceState(null, '', '#/livro/' + ev.to);
      stack[stack.length - 1] = '#/livro/' + ev.to;
    }
  });

  initTimer({ navigate });
  window.addEventListener('hashchange', route);
  await route();
  window.__livrosFirstPaint = Math.round(performance.now() - T0);
  document.documentElement.dataset.ready = '1';

  // depois da primeira pintura: socket, pré-carregar as outras telas
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
  idle(() => {
    St.connectSocket();
    import('./buscar.js'); import('./livro.js'); import('./stats.js');
  });

  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (Date.now() - hiddenAt > 30000) St.loadLibrary().catch(() => {});
  });
}

history.scrollRestoration = 'manual';
boot();
