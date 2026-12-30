// Núcleo das abas Fotos e Linha do tempo (Nós 2.0): login, API (ou mock), camadas
// (voltar do celular / do site), toast, folha (sheet), datas e tempo real.
// Usado por chat/fotos/js/app.js e chat/linha/js/app.js.
import { API_URL, readToken, store } from '../../js/config.js';
import { liberado } from '../../../js/lancamento.js';

export { API_URL };
export const params = new URLSearchParams(location.search);
export const MOCK = params.get('mock') === '1' && ['localhost', '127.0.0.1'].includes(location.hostname); // API falsa só em teste local: fora dele ?mock=1 não abre nada (nem antes do lançamento)
// dentro do iframe do site (aba do app): sem "← chat", o voltar é do site
export const EMBED = params.get('embed') === '1' && window.parent !== window;

export const S = {
  token: null,
  me: null, // 'bruno' | 'luana'
  other: null,
  names: { bruno: 'Bruno', luana: 'Luana' },
};

export const $ = (id) => document.getElementById(id);
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
export const nomeDe = (u) => S.names[u] || (u ? u[0].toUpperCase() + u.slice(1) : '');
export const avatarSrc = (u) => `../../assets/img/avatar-${u === 'luana' ? 'luana' : 'bruno'}.jpg`;
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// ===================== API =====================
export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
let mockApi = null;
let aoDeslogar = () => {};

async function pedidoReal(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(API_URL + path, {
      method,
      signal,
      headers: { Authorization: 'Bearer ' + S.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError(0, 'sem conexão');
  }
  if (res.status === 401) { aoDeslogar(); throw new ApiError(401, 'não autorizado'); }
  if (!res.ok) {
    let msg = '';
    try {
      const j = await res.json();
      msg = Array.isArray(j.message) ? j.message.join(', ') : (typeof j.error === 'string' && !j.message ? j.error : j.message) || '';
    } catch { /* corpo vazio */ }
    throw new ApiError(res.status, msg || 'erro ' + res.status);
  }
  if (res.status === 204) return null;
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

/** request(path, { method, body, signal }) — mesma assinatura do chat. */
export function api(path, opts) {
  return mockApi ? mockApi(path, opts) : pedidoReal(path, opts);
}

/** endereço da foto permanente (img não manda header: vai ?k=).
 *  opc.w = 400 → versão média feita no celular (o servidor cai na original se não houver);
 *  opc.baixar → attachment. */
export function fotoSrc(p, opc = {}) {
  if (!p) return '';
  if (p._src) return p._src; // mock / prévia local
  return `${API_URL}/nos/photos/${encodeURIComponent(p.id)}?k=${encodeURIComponent(S.token)}${opc.w ? '&w=' + opc.w : ''}${opc.baixar ? '&download=1' : ''}`;
}
/** baixa uma foto: na API, ?download=1 já vem como attachment; no mock, blob. */
export async function baixarFoto(p, nome) {
  const a = document.createElement('a');
  a.download = nome;
  if (!p._src) {
    a.href = fotoSrc(p, { baixar: true });
    document.body.append(a); a.click(); a.remove();
    return;
  }
  try {
    const b = await (await fetch(p._src)).blob();
    a.href = URL.createObjectURL(b);
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch { window.open(p._src, '_blank', 'noopener'); }
}
/** mídia do chat (expira). */
export function midiaChatSrc(m, baixar = false) {
  if (m._src) return m._src;
  return `${API_URL}/chat/media/${encodeURIComponent(m.id)}?k=${encodeURIComponent(S.token)}${baixar ? '&download=1' : ''}`;
}

// ===================== cache local (por pessoa) =====================
export const cache = {
  get: (k, def = null) => store.get(k, def),
  set: (k, v) => store.set(k, v),
  del: (k) => store.del(k),
};
function cacheDoDono(token, prefixo) {
  const tag = String(token).slice(-12);
  if (store.get(prefixo + 'dono') === tag) return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith('nos.' + prefixo)) localStorage.removeItem(k);
    }
  } catch { /* sem storage */ }
  store.set(prefixo + 'dono', tag);
}

// ===================== toast =====================
let toastT;
export function toast(msg, ms = 2800) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (el.hidden = true), ms);
}

// ===================== camadas (visor, folhas): voltar fecha =====================
// Fora do site: cada camada empilha um estado no histórico (o voltar do Android fecha).
// No site (iframe): o site guarda a profundidade (nos:depth) e manda voltar (nos:pop).
const camadas = [];
const paraPai = (msg) => { try { window.parent.postMessage(msg, location.origin); } catch { /* nada */ } };
const contarProfundidade = () => { if (EMBED) paraPai({ type: 'nos:depth', depth: camadas.length }); };

export function abrirCamada(fechar) {
  const c = { fechar, viva: true };
  camadas.push(c);
  if (EMBED) contarProfundidade();
  else history.pushState({ nosCamada: camadas.length }, '');
  return () => fecharCamada(c);
}
function fecharCamada(c) {
  const i = camadas.indexOf(c);
  if (i < 0) return;
  if (EMBED) {
    for (const x of camadas.splice(i).reverse()) x.fechar();
    contarProfundidade();
  } else {
    history.go(-(camadas.length - i)); // o popstate fecha
  }
}
export const camadasAbertas = () => camadas.length;

function ligarCamadas() {
  addEventListener('popstate', () => {
    const alvo = history.state?.nosCamada || 0;
    while (camadas.length > alvo) camadas.pop().fechar();
  });
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (camadas.length) fecharCamada(camadas[camadas.length - 1]);
    else if (EMBED) paraPai({ type: 'nos:home' });
  });
  if (!EMBED) return;
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    if (e.data?.type === 'nos:pop') {
      const d = Math.max(0, e.data.depth | 0);
      while (camadas.length > d) camadas.pop().fechar();
    }
  });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a) return;
    const href = a.getAttribute('href');
    if (href === '../' || href.startsWith('../?')) { e.preventDefault(); paraPai({ type: 'nos:tab', tab: 'conversa' }); }
  });
  // teclado do celular aberto: o site esconde a barra de abas
  const campo = (el) => el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && !['file', 'button', 'submit', 'checkbox', 'radio', 'range'].includes(el.type)));
  addEventListener('focusin', (e) => { if (campo(e.target)) paraPai({ type: 'nos:keyboard', open: true }); });
  addEventListener('focusout', (e) => { if (campo(e.target)) paraPai({ type: 'nos:keyboard', open: false }); });
}

// ===================== folha (bottom sheet) =====================
/**
 * Abre uma folha por baixo. html = conteúdo; montar(el, fechar) liga os eventos.
 * Devolve uma Promise que resolve com o valor passado a fechar(v).
 */
export function folha(html, montar, { classe = '' } = {}) {
  return new Promise((resolve) => {
    const fundo = document.createElement('div');
    fundo.className = 'folha-fundo';
    fundo.innerHTML = `<div class="folha ${classe}" role="dialog" aria-modal="true"><div class="folha-pegador" aria-hidden="true"></div>${html}</div>`;
    document.body.append(fundo);
    document.documentElement.classList.add('travado');
    let valor = null;
    let fechada = false;
    const fecharDom = () => {
      if (fechada) return;
      fechada = true;
      fundo.classList.add('saindo');
      setTimeout(() => fundo.remove(), 160);
      if (!document.querySelector('.folha-fundo:not(.saindo)') && !document.querySelector('.visor')) document.documentElement.classList.remove('travado');
      resolve(valor);
    };
    const tirar = abrirCamada(fecharDom);
    const fechar = (v = null) => { valor = v; tirar(); };
    fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(null); });
    montar?.(fundo.querySelector('.folha'), fechar);
  });
}

export function confirmar(titulo, texto, sim = 'Sim', perigo = false) {
  return folha(
    `<h2 class="folha-titulo">${esc(titulo)}</h2>${texto ? `<p class="folha-texto">${esc(texto)}</p>` : ''}
     <div class="folha-acoes"><button class="btn ghost" data-v="0">Cancelar</button><button class="btn ${perigo ? 'perigo' : 'primary'}" data-v="1">${esc(sim)}</button></div>`,
    (el, fechar) => el.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) fechar(b.dataset.v === '1'); }),
    { classe: 'curta' },
  );
}

// ===================== datas =====================
export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const INICIO = new Date(2025, 5, 17); // 17/06/2025, começo do namoro
export const mesAtual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const mesDe = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export function nomeMes(ym, comAno = true) {
  const [y, m] = ym.split('-').map(Number);
  return MESES[m - 1] + (comAno ? ' ' + y : '');
}
export function diasJuntos(hoje = new Date()) {
  const a = Date.UTC(INICIO.getFullYear(), INICIO.getMonth(), INICIO.getDate());
  const b = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.max(0, Math.round((b - a) / 864e5));
}
export function proxMes(ym, passo = 1) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + passo, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
export function fmtBytes(n) {
  if (!n) return '0 KB';
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
  return (n / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB';
}

// ===================== tempo real (nos:update) =====================
const ouvintes = new Set();
export function aoAtualizar(cb) { ouvintes.add(cb); return () => ouvintes.delete(cb); }
function avisar(p) { for (const f of [...ouvintes]) { try { f(p || {}); } catch (e) { console.error(e); } } }

let socket = null;
async function ligarSocket() {
  if (MOCK || socket) return;
  try {
    if (!window.io) {
      await new Promise((ok, falha) => {
        const s = document.createElement('script');
        s.src = `${API_URL}/socket.io/socket.io.js`;
        s.async = true;
        s.onload = ok;
        s.onerror = () => { s.remove(); falha(new Error('sem socket')); };
        document.head.append(s);
      });
    }
    socket = window.io(API_URL + '/chat', { auth: { token: S.token }, transports: ['websocket', 'polling'] });
    socket.on('nos:update', avisar);
    socket.on('connect', () => avisar({ kind: 'reconnect' }));
  } catch { /* sem socket: só perde o tempo real */ }
}

// ===================== partida =====================
function mostrarPortao() {
  document.body.classList.add('sem-login');
  $('portao').hidden = false;
  $('view').innerHTML = '';
}

/**
 * Sobe a página: lançamento, login (token do chat), mock, /chat/me.
 * prefixoCache: 'fotos.' | 'linha.' — dados locais desta aba.
 * Resolve true se pode montar a tela.
 */
export async function partir({ prefixoCache }) {
  // antes do lançamento quem abre direto volta pro site (embutido, o site já conferiu)
  if (!EMBED && !MOCK) {
    if (!(await liberado())) { location.replace('/'); return false; }
  }
  document.documentElement.style.visibility = '';
  if (EMBED) document.documentElement.classList.add('embed');
  ligarCamadas();
  history.scrollRestoration = 'manual';

  let token = readToken();
  if (MOCK) {
    const m = await import('./mock.js');
    mockApi = m.pedido;
    token = 'mock-token-' + m.EU;
  }
  if (!token) { mostrarPortao(); return false; }
  S.token = token;
  aoDeslogar = mostrarPortao;
  cacheDoDono(token, prefixoCache);

  const eu = cache.get(prefixoCache + 'me') || store.get('me');
  if (eu?.me) aplicarEu(eu);
  const pEu = api('/chat/me').then((m) => {
    aplicarEu(m);
    cache.set(prefixoCache + 'me', { me: m.me, other: m.other });
    pintarEu();
  });
  if (!S.me) {
    try { await pEu; } catch (e) {
      if (e.status !== 401) $('view').innerHTML = '<div class="vazio"><div class="grande">📡</div><h3>Sem conexão</h3><p>Não consegui falar com o servidor. Tente de novo daqui a pouco.</p><button class="btn primary" onclick="location.reload()">Tentar de novo</button></div>';
      return false;
    }
  } else pEu.catch(() => {});
  pintarEu();
  const ocioso = window.requestIdleCallback || ((f) => setTimeout(f, 300));
  ocioso(ligarSocket);
  let escondidaEm = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { escondidaEm = Date.now(); return; }
    if (Date.now() - escondidaEm > 30000) avisar({ kind: 'reconnect' });
  });
  return true;
}

function aplicarEu(m) {
  S.me = m.me;
  S.other = m.other?.id || (m.me === 'bruno' ? 'luana' : 'bruno');
  if (m.other?.name) S.names[S.other] = m.other.name;
}
function pintarEu() {
  const el = $('top-eu');
  if (el && S.me) el.innerHTML = `<img class="av" src="${avatarSrc(S.me)}" alt="${esc(nomeDe(S.me))}" width="32" height="32">`;
}
