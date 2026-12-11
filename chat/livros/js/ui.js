// Pecinhas de interface compartilhadas pelas telas de livros.
import { esc } from '../../js/util.js';
import { API_URL } from '../../js/config.js';
import { S, avatarUrl, nameOf } from './store.js';

// ---------- capa ----------
/** URL da capa: link da busca (https) ou foto enviada do celular (/books/cover/..., precisa do token). */
export function coverSrc(book) {
  const u = book?.coverUrl;
  if (!u) return '';
  if (u.startsWith('/books/cover/')) return S.mock ? '' : `${API_URL}${u}?k=${encodeURIComponent(S.token || '')}`;
  return u;
}
const HUES = [[330, 280], [280, 230], [10, 330], [200, 260], [160, 220], [40, 340]];
function hashStr(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }

/** Capa com espaço reservado (aspect-ratio 2:3) e capa gerada por baixo, para nunca pular nem ficar vazia. */
export function coverHtml(book, { w = 64, eager = false, cls = '' } = {}) {
  const [a, b] = HUES[hashStr(book?.title) % HUES.length];
  const h = Math.round(w * 1.5);
  const ph = `<span class="cover-ph" style="background:linear-gradient(150deg,hsl(${a} 70% 45%),hsl(${b} 60% 22%))"><span>${esc(book?.title || '')}</span></span>`;
  const src = coverSrc(book);
  const img = src
    ? `<img src="${esc(src)}" alt="" width="${w}" height="${h}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" onerror="this.remove()">`
    : '';
  return `<span class="cover ${cls}" style="width:${w}px">${ph}${img}</span>`;
}

// ---------- estrelas ----------
const STAR = 'M12 2.6l2.9 6 6.5.9-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.1 1.1-6.5L2.6 9.5l6.5-.9z';
const row = (cls) => `<svg class="${cls}" viewBox="0 0 120 24" aria-hidden="true">${[0, 1, 2, 3, 4].map((i) => `<path transform="translate(${i * 24} 0)" d="${STAR}"/>`).join('')}</svg>`;

export function starsHtml(rating, size = 14) {
  if (rating == null) return '';
  const pct = (rating / 5) * 100;
  return `<span class="stars" style="--s:${size}px" role="img" aria-label="${fmtRating(rating)} de 5 estrelas">${row('st-empty')}<span class="st-fill" style="width:${pct}%">${row('st-full')}</span></span>`;
}
export const fmtRating = (r) => String(r).replace('.', ',');

/** Estrelas que aceitam toque e arraste em meias-estrelas. Retorna { set(v) }. */
export function mountStars(el, value, onChange) {
  el.classList.add('stars-input');
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', 'Sua nota');
  el.setAttribute('aria-valuemin', '0');
  el.setAttribute('aria-valuemax', '5');
  el.tabIndex = 0;
  el.innerHTML = `<span class="stars big">${row('st-empty')}<span class="st-fill">${row('st-full')}</span></span><span class="stars-val"></span>`;
  const box = el.querySelector('.stars');
  const fill = el.querySelector('.st-fill');
  const lbl = el.querySelector('.stars-val');
  let v = value;
  let dragging = false;
  let startV = null;
  const paint = (x) => {
    fill.style.width = `${((x || 0) / 5) * 100}%`;
    lbl.textContent = x ? fmtRating(x) : 'sem nota';
    el.setAttribute('aria-valuenow', String(x || 0));
    el.setAttribute('aria-valuetext', x ? `${fmtRating(x)} estrelas` : 'sem nota');
  };
  const at = (clientX) => {
    const r = box.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    return Math.max(0.5, Math.ceil(f * 10) / 2);
  };
  box.addEventListener('pointerdown', (e) => {
    dragging = true;
    startV = v;
    box.setPointerCapture(e.pointerId);
    v = at(e.clientX);
    paint(v);
  });
  box.addEventListener('pointermove', (e) => { if (dragging) { v = at(e.clientX); paint(v); } });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    // tocar de novo na mesma nota tira a nota
    if (v === startV && v != null) { v = null; paint(v); }
    onChange(v);
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', () => { dragging = false; v = startV; paint(v); });
  el.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.5 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.5 : 0;
    if (!d) return;
    e.preventDefault();
    v = Math.min(5, Math.max(0, (v || 0) + d)) || null;
    paint(v);
    onChange(v);
  });
  paint(v);
  return { set(x) { if (!dragging) { v = x; paint(v); } } };
}

// ---------- progresso ----------
export function progressOf(entry, book) {
  const page = entry?.currentPage || 0;
  const pages = book?.pages || null;
  const pct = pages ? Math.min(100, Math.round((page / pages) * 100)) : entry?.status === 'lido' ? 100 : null;
  return { page, pages, pct, left: pages ? Math.max(0, pages - page) : null };
}
export function barHtml(pct, cls = '') {
  return `<span class="bar ${cls}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct ?? 0}"><span style="width:${pct ?? 0}%"></span></span>`;
}

// ---------- avatar ----------
export function avatarHtml(user, size = 22, cls = '') {
  return `<img class="av ${cls}" src="${esc(avatarUrl(user))}" alt="${esc(nameOf(user))}" title="${esc(nameOf(user))}" width="${size}" height="${size}" style="width:${size}px;height:${size}px" onerror="this.onerror=null;this.src='../../assets/img/avatar-${user === 'luana' ? 'luana' : 'bruno'}.jpg'">`;
}

// ---------- datas / números ----------
export function fmtDate(iso, opts = { day: 'numeric', month: 'short' }) {
  if (!iso) return '';
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('pt-BR', { ...opts, ...(sameYear ? {} : { year: 'numeric' }) }).replace('.', '');
}
export function fmtMinutes(min) {
  min = Math.round(min || 0);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** Quando li: '2023-03' → 'mar de 2023'; '2023' → '2023'; '2023-03-10' → '10 mar 2023'; null → 'faz tempo'. */
export function fmtReadAt(at) {
  if (!at) return 'faz tempo';
  const [y, m, d] = String(at).split('-').map(Number);
  if (!m) return String(y);
  if (!d) return `${MES[m - 1]} de ${y}`;
  return `${d} ${MES[m - 1]} ${y}`;
}
export const nf = (n) => Number(n || 0).toLocaleString('pt-BR');
// sem repetir o mesmo autor com/sem acento ("Itamar Vieira Junior, Itamar Vieira Júnior")
const chaveAutor = (a) => String(a).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const authorsOf = (b) => {
  const vistos = new Set();
  return (b?.authors || []).filter((a) => { const k = chaveAutor(a); if (!k || vistos.has(k)) return false; vistos.add(k); return true; }).join(', ');
};
export const isMe = (u) => u === S.me;

// ---------- skeleton ----------
export function skeletonRows(n = 4) {
  return Array.from({ length: n }, () => `<div class="row sk"><span class="cover sk-box" style="width:64px"></span><span class="row-body"><span class="sk-line w70"></span><span class="sk-line w40"></span><span class="sk-line w90 thin"></span></span></div>`).join('');
}
