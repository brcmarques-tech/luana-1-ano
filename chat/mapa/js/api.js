// API do mapa (lugares + fotos permanentes), cache local e tempo real.
// Contrato: CONTRATO-API-V2 (Fotos permanentes, Mapa — lugares, Tempo real).
import { API_URL, store } from '../../js/config.js';
import { uploadXHR } from '../../js/media.js';

export class ApiError extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}

export const S = { token: null, mock: null, me: null, places: [], carregado: false };

let aoDesautorizar = () => {};
const ouvintes = new Set();
export const onPlaces = (fn) => { ouvintes.add(fn); return () => ouvintes.delete(fn); };
const avisar = () => { for (const fn of [...ouvintes]) { try { fn(S.places); } catch (e) { console.error(e); } } };
const remotos = new Set();
export const onRemote = (fn) => { remotos.add(fn); return () => remotos.delete(fn); };

export function init({ token, mock, unauthorized }) {
  S.token = token;
  S.mock = mock || null;
  if (unauthorized) aoDesautorizar = unauthorized;
  S.me = mock ? mock.me : store.get('me')?.me || null; // cache do chat (só leitura)
  const c = store.get('mapa.lugares');
  if (c && c.t === token.slice(-10) && Array.isArray(c.places)) S.places = c.places;
}

async function real(path, { method = 'GET', body, signal } = {}) {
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
    const err = new ApiError(0, 'sem conexão');
    err.network = true;
    throw err;
  }
  if (res.status === 401) { aoDesautorizar(); throw new ApiError(401, 'não autorizado'); }
  if (!res.ok) {
    let msg = '';
    try {
      const j = await res.json();
      msg = Array.isArray(j.message) ? j.message.join(', ') : j.message || j.error || '';
    } catch { /* sem corpo */ }
    throw new ApiError(res.status, msg || 'erro ' + res.status);
  }
  if (res.status === 204) return null;
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

export const request = (path, opts) => (S.mock ? S.mock.request(path, opts) : real(path, opts));

// ---------- URLs de mídia
const k = () => encodeURIComponent(S.token || '');
export const photoUrl = (p) => (!p ? '' : S.mock ? p.url : `${API_URL}/nos/photos/${encodeURIComponent(p.id)}?k=${k()}`);
const NOSSAS = new URL('../../../assets/audio/', import.meta.url).href;
export function musicUrl(m) {
  if (!m) return null;
  if (m.kind === 'nossa') return NOSSAS + m.id + '.mp3';
  if (m.kind === 'arquivo') return S.mock ? S.mock.musicUrl(m.key) : `${API_URL}/nos/music?key=${encodeURIComponent(m.key)}&k=${k()}`;
  return null;
}

// ---------- lugares (nível país, estado ou cidade)
/** 'pais' | 'estado' | 'cidade' — vem do servidor; lugares antigos: deduz pelos campos */
export const nivelDe = (p) => p?.level || (p?.city ? 'cidade' : p?.admin1 ? 'estado' : 'pais');
export const acharLugar = (cid) => S.places.find((p) => nivelDe(p) === 'cidade' && p.country === cid.country && (p.city || '').toLowerCase() === (cid.city || '').toLowerCase() && Math.abs(p.lat - cid.lat) < 0.05 && Math.abs(p.lng - cid.lng) < 0.05) || null;
export const acharPais = (iso2) => S.places.find((p) => nivelDe(p) === 'pais' && p.country === iso2) || null;
export const acharEstado = (iso2, admin1) => (admin1 ? S.places.find((p) => nivelDe(p) === 'estado' && p.country === iso2 && p.admin1 === admin1) : null) || null;

function guardar() {
  store.set('mapa.lugares', { t: (S.token || '').slice(-10), places: S.places });
}

let listaP = null;
export function carregarLugares() {
  if (listaP) return listaP;
  listaP = request('/nos/places')
    .then((r) => {
      S.places = r?.places || [];
      S.carregado = true;
      guardar();
      avisar();
      return S.places;
    })
    .finally(() => { listaP = null; });
  return listaP;
}

/** resumo (pino do mapa) a partir do lugar completo */
export function resumo(place) {
  const photos = place.photos || [];
  const cover = photos.find((f) => f.id === place.coverPhotoId) || photos[0] || place.cover || null;
  const { photos: _x, ...resto } = place;
  return { ...resto, photoCount: place.photos ? photos.length : place.photoCount || 0, cover };
}

/** atualiza (ou insere) o pino no mapa — UI otimista */
export function atualizarResumo(place) {
  if (!place?.id) return;
  const r = resumo(place);
  const i = S.places.findIndex((p) => p.id === r.id);
  if (i >= 0) S.places[i] = { ...S.places[i], ...r }; else S.places.push(r);
  guardar();
  avisar();
}

export function tirarResumo(id) {
  S.places = S.places.filter((p) => p.id !== id);
  guardar();
  avisar();
}

export const pegarLugar = (id) => request(`/nos/places/${encodeURIComponent(id)}`).then((r) => r.place);
export function criarLugar(c) {
  // país: só country (+ nome e centro); estado: + admin1; cidade: + city
  const body = { country: c.country, countryName: c.countryName, lat: c.lat, lng: c.lng };
  if (c.admin1) { body.admin1 = c.admin1; body.admin1Name = c.admin1Name || c.admin1; }
  if (c.city) body.city = c.city;
  return request('/nos/places', { method: 'POST', body }).then((r) => r.place);
}
export const salvarLugar = (id, patch) => request(`/nos/places/${encodeURIComponent(id)}`, { method: 'PUT', body: patch }).then((r) => r.place);
export const ligarFoto = (id, photoId) => request(`/nos/places/${encodeURIComponent(id)}/photos`, { method: 'POST', body: { photoId } }).then((r) => r.place);
export const soltarFoto = (id, photoId) => request(`/nos/places/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}`, { method: 'DELETE' }).then((r) => r.place);

// ---------- upload (foto ou mp3): pede URL, manda com progresso
export async function enviarArquivo({ blob, mime, tipo = 'foto', onProgress }) {
  const rota = tipo === 'musica' ? '/nos/music/upload-url' : '/nos/photos/upload-url';
  const up = await request(rota, { method: 'POST', body: { mime, size: blob.size } });
  if (S.mock) await S.mock.put(up, blob, onProgress);
  else {
    try {
      await uploadXHR({ url: up.uploadUrl, method: up.method || 'PUT', headers: up.headers || {}, body: blob, token: S.token, onProgress });
    } catch (e) {
      const err = new ApiError(e.status || 0, e.message);
      err.network = !!e.network;
      throw err;
    }
  }
  return up.key;
}

export const criarFoto = (dados) => request('/nos/photos', { method: 'POST', body: dados }).then((r) => r.photo);

// ---------- tempo real (socket.io /chat → nos:update, location:update)
let socket = null;
const ouvSocket = new Set(); // fn(evento, dados) — ex.: 'location:update', 'connect'
export const onSocket = (fn) => { ouvSocket.add(fn); return () => ouvSocket.delete(fn); };
export function tratarSocket(ev, d) { for (const fn of [...ouvSocket]) { try { fn(ev, d); } catch (e) { console.error(e); } } }
/** manda um evento pelo socket; false se ainda não conectou */
export function emitir(ev, dados) {
  if (S.mock) { S.mock.emitir?.(ev, dados); return true; }
  if (!socket?.connected) return false;
  socket.emit(ev, dados);
  return true;
}
let tRecarga = null;
export function tratarRemoto(p) {
  if (!p || (p.kind !== 'place' && p.kind !== 'photo')) return;
  if (p.user && p.user === S.me) return; // eco do que eu mesmo fiz: a tela já está atualizada (otimista)
  clearTimeout(tRecarga);
  tRecarga = setTimeout(() => carregarLugares().catch(() => {}), 300);
  for (const fn of [...remotos]) { try { fn(p); } catch (e) { console.error(e); } }
}

export async function conectar() {
  if (S.mock || socket) return;
  if (!S.me) request('/chat/me').then((m) => { S.me = m?.me || S.me; }).catch(() => {});
  try {
    if (!window.io) {
      await new Promise((ok, erro) => {
        const s = document.createElement('script');
        s.src = `${API_URL}/socket.io/socket.io.js`;
        s.onload = ok;
        s.onerror = erro;
        document.head.appendChild(s);
      });
    }
    socket = window.io(API_URL + '/chat', { auth: { token: S.token }, transports: ['websocket', 'polling'] });
    socket.on('nos:update', tratarRemoto);
    socket.on('location:update', (d) => tratarSocket('location:update', d));
    let primeira = true;
    // reconectou: pode ter perdido eventos, revalida (a primeira conexão não precisa)
    socket.on('connect', () => { if (!primeira) carregarLugares().catch(() => {}); primeira = false; tratarSocket('connect'); });
  } catch { /* sem socket: só perde o tempo real */ }
}
