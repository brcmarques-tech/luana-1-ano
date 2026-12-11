// Capas dos cartões do Mais (configuração do CASAL: o que um troca, o outro vê).
// GET /nos/config/menu → { capas: { [item]: { photoId, foco: {x,y} } } }
// Pinta na hora pelo cache local (nos.mais.capas) — sem piscar a capa original —,
// revalida por baixo e ouve o nos:update { kind: 'menu' } pelo socket do chat.
// Se a foto escolhida não carregar, o cartão volta para a capa original.
// O modo edição (trocar / enquadrar / voltar à original) mora em capas-editar.js (só carrega ao tocar).
import { API_URL } from '../../js/config.js';
import { S, MOCK, api, cache } from './api.js';

let capas = cache.get('capas') || {};
let originais = {}; // item -> url da capa do app
const quebradas = new Set(); // photoId que falhou ao carregar (nesta sessão)
const ouvintes = new Set();

export const capaUrl = (photoId) => `${API_URL}/nos/photos/${photoId}?k=${encodeURIComponent(S.token)}&w=400`;
export const capaDe = (item) => capas[item] || null;
export const todasCapas = () => capas;
export const aoMudarCapas = (f) => { ouvintes.add(f); return () => ouvintes.delete(f); };

/** estilo inicial do cartão (usado no HTML da grade, antes de existir o nó) */
export function estiloCapa(item, original) {
  originais[item] = original;
  const c = capas[item];
  if (c && !quebradas.has(c.photoId) && S.token) {
    // foto que não carrega (apagada, sem rede) → volta para a original
    const img = new Image();
    img.onerror = () => {
      if (capas[item]?.photoId !== c.photoId) return;
      quebradas.add(c.photoId);
      const el = document.querySelector(`.atalho[data-item="${item}"]`);
      if (el) pintarCartao(el);
    };
    img.src = capaUrl(c.photoId);
    return `--capa:url('${capaUrl(c.photoId)}');--foco:${c.foco.x}% ${c.foco.y}%`;
  }
  return `--capa:url('${original}')`;
}

function pintarCartao(el) {
  const item = el.dataset.item;
  const c = capas[item];
  const original = originais[item];
  if (!c || quebradas.has(c.photoId) || !S.token) {
    el.style.setProperty('--capa', `url('${original}')`);
    el.style.removeProperty('--foco');
    el.classList.remove('capa-nossa');
    return;
  }
  const url = capaUrl(c.photoId);
  el.style.setProperty('--capa', `url('${url}')`);
  el.style.setProperty('--foco', `${c.foco.x}% ${c.foco.y}%`);
  el.classList.add('capa-nossa');
  // confere se carrega (o navegador reaproveita a mesma requisição do fundo)
  const img = new Image();
  img.onerror = () => {
    if (capas[item]?.photoId !== c.photoId) return;
    quebradas.add(c.photoId);
    pintarCartao(el);
  };
  img.src = url;
}

/** repinta todos os cartões da grade com as capas atuais */
export function pintarCapas() {
  document.querySelectorAll('.atalho[data-item]').forEach(pintarCartao);
}

/** troca a config local (otimista ou vinda do servidor) e repinta */
export function definirCapas(novas, { salvar = true } = {}) {
  capas = novas && typeof novas === 'object' ? novas : {};
  if (salvar) cache.set('capas', capas);
  pintarCapas();
  for (const f of [...ouvintes]) { try { f(capas); } catch (e) { console.error(e); } }
}

export const tirarQuebrada = (photoId) => quebradas.delete(photoId);

let pedindo = null;
/** busca a config no servidor (uma por vez) */
export function revalidarCapas() {
  if (MOCK || !S.token) return Promise.resolve();
  if (pedindo) return pedindo;
  pedindo = api('/nos/config/menu')
    .then((r) => {
      const novas = r?.capas || {};
      if (JSON.stringify(novas) !== JSON.stringify(capas)) definirCapas(novas);
    })
    .catch(() => {})
    .finally(() => { pedindo = null; });
  return pedindo;
}

// ===== tempo real: socket do chat (carregado depois da 1ª pintura) =====
let socket = null;
export async function ligarTempoReal() {
  if (MOCK || socket || !S.token) return;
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
    socket.on('nos:update', (p) => { if (p?.kind === 'menu') revalidarCapas(); });
    socket.on('connect', () => revalidarCapas());
  } catch { /* sem socket: revalida ao voltar a ficar visível */ }
}
