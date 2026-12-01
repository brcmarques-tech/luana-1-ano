// utilitários de formatação e interface

export const $ = (id) => document.getElementById(id);

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function linkify(escaped) {
  return escaped.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}

const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|‍|️|\s)+$/u;
export function isBigEmoji(text) {
  if (!text || text.length > 24 || !EMOJI_ONLY.test(text)) return false;
  const n = (text.match(/\p{Extended_Pictographic}|\p{Regional_Indicator}{2}/gu) || []).length;
  return n > 0 && n <= 3;
}

const pad = (n) => String(n).padStart(2, '0');
const toDate = (d) => (d instanceof Date ? d : new Date(d));

export function fmtTime(d) {
  d = toDate(d);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function dayKey(d) {
  d = toDate(d);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function startOfDay(d) {
  const x = toDate(d);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate());
}

function daysAgo(d) {
  return Math.round((startOfDay(new Date()) - startOfDay(d)) / 864e5);
}

export function dayLabel(d) {
  d = toDate(d);
  const diff = daysAgo(d);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  if (diff > 1 && diff < 7) {
    const w = d.toLocaleDateString('pt-BR', { weekday: 'long' });
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
}

export function lastSeen(iso) {
  if (!iso) return '';
  const d = toDate(iso);
  const diff = daysAgo(d);
  if (diff <= 0) return `visto por último hoje às ${fmtTime(d)}`;
  if (diff === 1) return `visto por último ontem às ${fmtTime(d)}`;
  return `visto por último em ${d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })} às ${fmtTime(d)}`;
}

export function fmtBytes(n) {
  if (!n) return '0 MB';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toLocaleString('pt-BR', { maximumFractionDigits: n < 10 && i > 0 ? 1 : 0 })} ${units[i]}`;
}

export function fmtDur(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

// selo de expiração da mídia
export function expiryInfo(iso) {
  if (!iso) return null;
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return { expired: true };
  if (ms < 3600e3) return { text: `some em ${Math.max(1, Math.ceil(ms / 60000))} min`, urgent: true };
  const days = Math.ceil(ms / 864e5);
  if (days <= 1) return { text: 'some hoje', urgent: true };
  return { text: `some em ${days} dias`, urgent: false };
}

export function haversine(a, b) {
  const R = 6371e3;
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function fmtDistance(m) {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toLocaleString('pt-BR', { maximumFractionDigits: m < 10000 ? 1 : 0 })} km`;
}

export function ago(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `há ${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  return `há ${Math.round(m / 60)} h`;
}

export const uuid = () =>
  crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ===== toast e modal =====

let toastTimer;
export function toast(msg, ms = 2800) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

// actions: [{ label, value, primary, onClick }] — onClick devolvendo false mantém aberto
export function modal(html, actions = [{ label: 'Ok', value: true, primary: true }]) {
  return new Promise((resolve) => {
    const m = $('modal');
    $('modal-body').innerHTML = html;
    const box = $('modal-actions');
    box.innerHTML = '';
    const close = (v) => { m.hidden = true; resolve(v); };
    for (const a of actions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = a.label;
      if (a.primary) b.className = 'primary';
      b.onclick = () => {
        if (a.onClick && a.onClick() === false) return;
        close(a.value);
      };
      box.append(b);
    }
    m.onclick = (e) => { if (e.target === m) close(null); };
    m.hidden = false;
  });
}

export function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { s.remove(); reject(new Error('falha ao carregar ' + src)); };
    document.head.append(s);
  });
}

// limita quantas tarefas rodam ao mesmo tempo
export function makeLimiter(max) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= max || !queue.length) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    Promise.resolve().then(fn).then(resolve, reject).finally(() => { active--; next(); });
  };
  return (fn) => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); next(); });
}
