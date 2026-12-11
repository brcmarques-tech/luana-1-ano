// REST da luana-api (/chat/*)
import { API_URL } from './config.js';
import { vigiar } from './acordando.js';

let token = null;
let onUnauthorized = () => {};

export function setAuth(t, cb) {
  token = t;
  if (cb) onUnauthorized = cb;
}
export const getToken = () => token;

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await vigiar(fetch(API_URL + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }));
  } catch {
    throw new ApiError(0, 'sem conexão');
  }
  if (res.status === 401) {
    onUnauthorized();
    throw new ApiError(401, 'não autorizado');
  }
  if (!res.ok) {
    let msg = '';
    try {
      const j = await res.json();
      msg = Array.isArray(j.message) ? j.message.join(', ') : j.error && typeof j.error === 'string' && !j.message ? j.error : j.message || '';
    } catch { /* corpo vazio */ }
    throw new ApiError(res.status, msg || 'erro ' + res.status);
  }
  if (res.status === 204) return null;
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

// URL da mídia (img/video/audio usam ?k= porque não mandam header)
export function mediaUrl(id, download = false) {
  return `${API_URL}/chat/media/${id}?k=${encodeURIComponent(token)}${download ? '&download=1' : ''}`;
}
