// Estado, cache local e chamadas à API do Mais (datas, sonhos, cartas, fotos).
// Regra da casa (igual aos livros): a tela lê do cache na hora, a rede revalida
// por baixo, e as ações mudam o estado antes da resposta (otimista).
import { API_URL, readToken, store } from '../../js/config.js';
import { prepareImage, uploadXHR } from '../../js/media.js';

export const params = new URLSearchParams(location.search);
export const MOCK = params.get('mock') === '1' && ['localhost', '127.0.0.1'].includes(location.hostname); // API falsa só em teste local: fora dele ?mock=1 não abre nada (nem antes do lançamento)

export const S = {
  token: null,
  me: null, // 'bruno' | 'luana'
  other: null,
  names: { bruno: 'Bruno', luana: 'Luana' },
  mock: MOCK,
};

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ===== cache (localStorage nos.mais.*), dono = token =====
const K = 'mais.';
export const cache = {
  get: (k, def = null) => store.get(K + k, def),
  set: (k, v) => store.set(K + k, v),
};
function ownCache(token) {
  const tag = String(token).slice(-12);
  if (cache.get('owner') === tag) return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith('nos.' + K) && k !== 'nos.mais.mockdb') localStorage.removeItem(k);
    }
  } catch { /* sem storage */ }
  cache.set('owner', tag);
}

// ===== requisições =====
let mockMod = null;
let onUnauthorized = () => {};

async function realRequest(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: { Authorization: 'Bearer ' + S.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'sem conexão');
  }
  if (res.status === 401) { onUnauthorized(); throw new ApiError(401, 'não autorizado'); }
  if (!res.ok) {
    let msg = '';
    try {
      const j = await res.json();
      msg = Array.isArray(j.message) ? j.message.join(', ') : (j.message || (typeof j.error === 'string' ? j.error : '')) || '';
    } catch { /* corpo vazio */ }
    throw new ApiError(res.status, msg || 'erro ' + res.status);
  }
  if (res.status === 204) return null;
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

export function api(path, opts) {
  return mockMod ? mockMod.request(path, opts) : realRequest(path, opts);
}

/** prepara o login (token do chat). Devolve false se não tem token. */
export async function iniciar({ unauthorized } = {}) {
  if (unauthorized) onUnauthorized = unauthorized;
  if (MOCK) {
    mockMod = await import('./mock.js');
    S.token = 'mock-token-' + mockMod.eu;
  } else {
    S.token = readToken();
  }
  if (!S.token) return false;
  ownCache(S.token);
  const me = cache.get('me') || store.get('me'); // nos.me = cache do chat (só leitura)
  if (me?.me) aplicarMe(me);
  return true;
}

function aplicarMe(m) {
  S.me = m.me;
  S.other = m.other?.id || (m.me === 'bruno' ? 'luana' : 'bruno');
  if (m.other?.name) S.names[S.other] = m.other.name;
}

export async function carregarMe() {
  const m = await api('/chat/me');
  aplicarMe(m);
  cache.set('me', { me: m.me, other: m.other });
  return m;
}

export const nomeDe = (u) => S.names[u] || (u ? u[0].toUpperCase() + u.slice(1) : '');
export const avatarDe = (u) => `../../assets/img/avatar-${u === 'luana' ? 'luana' : 'bruno'}.jpg`;

// ===== fotos =====
export function fotoUrl(p) {
  if (!p) return '';
  if (p.localUrl) return p.localUrl;
  if (p.mockUrl) return p.mockUrl;
  return p.url && !p.url.includes('?k=') ? p.url : `${API_URL}/nos/photos/${p.id}?k=${encodeURIComponent(S.token)}`;
}

export const MAX_FOTO = 8 * 1024 * 1024;

/**
 * Comprime (≤ 1920 px, JPEG), pede a URL, envia com progresso e confirma.
 * etapa preparada fica em `prep` para o "tentar de novo" não recomprimir.
 * onProgress(loaded, total, bytesPorSegundo)
 */
export async function prepararFoto(file) {
  const prep = await prepareImage(file);
  if (!/^image\/(jpeg|webp)$/.test(prep.mime)) {
    // PNG pequeno sem recompressão: a API só aceita jpeg/webp
    const img = await createImageBitmap(prep.blob).catch(() => null);
    if (img) {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      const out = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
      if (out) { prep.blob = out; prep.mime = 'image/jpeg'; prep.width = img.width; prep.height = img.height; }
    }
  }
  return prep;
}

export async function enviarFoto(prep, { onProgress, takenAt } = {}) {
  if (prep.blob.size > MAX_FOTO) throw new ApiError(413, 'foto grande demais mesmo depois de comprimir (máx. 8 MB)');
  if (mockMod) return mockMod.enviarFoto(prep, { onProgress });
  const up = await api('/nos/photos/upload-url', { method: 'POST', body: { mime: prep.mime, size: prep.blob.size } });
  const headers = { ...(up.headers || {}) };
  if (up.uploadUrl.startsWith('/') || up.uploadUrl.startsWith(API_URL)) headers.Authorization = 'Bearer ' + S.token;
  try {
    await uploadXHR({ url: up.uploadUrl, method: up.method || 'PUT', headers, body: prep.blob, onProgress });
  } catch (e) {
    throw new ApiError(e.network ? 0 : e.status || 0, e.network ? 'conexão perdida' : e.message);
  }
  const r = await api('/nos/photos', {
    method: 'POST',
    body: { key: up.key, width: prep.width || undefined, height: prep.height || undefined, thumb: prep.thumb || undefined, takenAt: takenAt || undefined },
  });
  return r.photo || r;
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2));
