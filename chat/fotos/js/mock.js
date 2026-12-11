// API falsa (em memória) para testar Fotos e Linha sem o backend: ?mock=1
// Segue o CONTRATO-API-V2 (fotos permanentes, linha do tempo, lugares) + /chat/me e /chat/messages.
// Latência 500 ms (?lat=NNN). Banco sobrevive a recarregar (sessionStorage).
// ?mockn=400 → 400 fotos no álbum (testar virtualização) · ?as=luana · ?mocklinha=1 → momentos de exemplo
// Ganchos em window.__mock: log, falharProxima ('POST /nos/timeline'…), falharPut (n), guardarBlob, reset().
import { ApiError } from './nucleo.js';

const params = new URLSearchParams(location.search);
const LAT = Number(params.get('lat') ?? 500);
export const EU = params.get('as') === 'luana' ? 'luana' : 'bruno';
const KEY = 'nosFotosMockDb';
const N_FOTOS = Number(params.get('mockn') ?? 70);

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const copia = (x) => JSON.parse(JSON.stringify(x));

const IMGS = [
  ...Array.from({ length: 12 }, (_, i) => `timeline-${String(i + 1).padStart(2, '0')}.jpg`),
  ...Array.from({ length: 30 }, (_, i) => `game-${String(i + 1).padStart(2, '0')}.jpg`),
  'card-bruno.jpg', 'card-luana.jpg', 'card-dog1.jpg', 'card-dog2.jpg', 'card-gata.jpg', 'card-gato.jpg', 'começo-3.jpg', 'puzzle.jpg',
].map((n) => '/assets/img/' + n);

function semear() {
  const agora = Date.now();
  const inicio = new Date(2025, 5, 17).getTime();
  const photos = [];
  for (let i = 0; i < N_FOTOS; i++) {
    const t = agora - ((agora - inicio) * i) / Math.max(1, N_FOTOS) - 3600e3;
    const src = IMGS[i % IMGS.length];
    photos.push({
      id: 'f' + (1000 + i), key: 'nos/mock/' + i, createdBy: i % 3 === 0 ? 'luana' : 'bruno', width: 1200, height: 900, size: 300000,
      thumb: null, takenAt: null, createdAt: new Date(t).toISOString(), _src: src,
    });
  }
  const msgs = [];
  for (let i = 0; i < 90; i++) {
    const t = new Date(agora - i * 3 * 3600e3).toISOString();
    const base = { id: 'm' + i, clientId: 'c' + i, author: i % 2 ? 'luana' : 'bruno', createdAt: t, deletedAt: null };
    if (i % 4 === 1) {
      const dias = 1 + (i % 7);
      msgs.push({ ...base, type: 'image', text: null, mediaWidth: 900, mediaHeight: 1200, mediaThumb: null, mediaExpiresAt: new Date(agora + dias * 864e5 - (i * 3600e3) % 864e5).toISOString(), _src: IMGS[(i * 5) % IMGS.length] });
    } else if (i === 42) {
      msgs.push({ ...base, type: 'image', text: null, mediaExpiresAt: new Date(agora - 864e5).toISOString(), mediaExpired: true, _src: IMGS[3] });
    } else msgs.push({ ...base, type: 'text', text: 'mensagem ' + i });
  }
  const moments = [];
  if (params.get('mocklinha') === '1') {
    moments.push(
      { id: 'mo1', clientId: 'x1', month: '2025-06', day: 17, title: 'O primeiro dia', text: 'onde tudo começou 💫', photos: [photos[photos.length - 1]].filter(Boolean), placeId: 'pl1', createdBy: 'bruno', createdAt: new Date(inicio).toISOString(), updatedAt: new Date(inicio).toISOString() },
      { id: 'mo2', clientId: 'x2', month: '2025-12', day: 25, title: 'Noivado 💍', text: null, photos: photos.slice(10, 13), placeId: null, createdBy: 'luana', createdAt: new Date(2025, 11, 25).toISOString(), updatedAt: new Date(2025, 11, 25).toISOString() },
    );
  }
  return {
    photos,
    msgs,
    moments,
    places: [
      { id: 'pl1', country: 'BR', countryName: 'Brasil', admin1: 'RS', admin1Name: 'Rio Grande do Sul', city: 'Porto Alegre', lat: -30.03, lng: -51.23, title: null, photoCount: 0, cover: null },
      { id: 'pl2', country: 'BR', countryName: 'Brasil', admin1: 'RS', admin1Name: 'Rio Grande do Sul', city: 'Gramado', lat: -29.37, lng: -50.87, title: 'Serra', photoCount: 0, cover: null },
    ],
  };
}

let db;
try { db = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { db = null; }
if (!db || db.n !== N_FOTOS) { db = semear(); db.n = N_FOTOS; }
const blobs = new Map(); // key -> blob URL (some ao recarregar)
const gravar = () => { try { sessionStorage.setItem(KEY, JSON.stringify(db)); } catch { /* cheio */ } };
gravar();

const ganchos = (window.__mock = {
  me: EU,
  log: [],
  falharProxima: null,
  falharPut: 0,
  guardarBlob(key, blob) { blobs.set(key, URL.createObjectURL(blob)); },
  reset() { sessionStorage.removeItem(KEY); },
  db: () => db,
});

const foto = (p) => ({ ...p, _src: p._src || blobs.get(p.key) || p.thumb || null });
const ligar = (ids) => (ids || []).map((id) => db.photos.find((p) => p.id === id)).filter(Boolean).map(foto);

export async function pedido(path, { method = 'GET', body } = {}) {
  const url = new URL(path, location.origin);
  const p = url.pathname;
  const q = url.searchParams;
  ganchos.log.push({ method, path, body });
  await dorme(LAT * (0.8 + Math.random() * 0.4));
  if (ganchos.falharProxima && `${method} ${p}`.startsWith(ganchos.falharProxima)) {
    ganchos.falharProxima = null;
    throw new ApiError(0, 'sem conexão');
  }
  const r = rota(method, p, q, body || {});
  gravar();
  return copia(r);
}

function rota(method, p, q, b) {
  let m;
  if (method === 'GET' && p === '/chat/me') return { me: EU, other: { id: EU === 'bruno' ? 'luana' : 'bruno', name: EU === 'bruno' ? 'Luana' : 'Bruno' } };

  // ---------- fotos ----------
  if (method === 'GET' && p === '/nos/photos') {
    const lim = Math.min(100, Number(q.get('limit') || 60));
    const antes = q.get('before');
    const todas = [...db.photos].sort((a, c) => (a.createdAt < c.createdAt ? 1 : -1)).filter((x) => !antes || x.createdAt < antes);
    return { photos: todas.slice(0, lim).map(foto), hasMore: todas.length > lim, total: db.photos.length };
  }
  if (method === 'POST' && p === '/nos/photos/upload-url') {
    if (!['image/jpeg', 'image/webp'].includes(b.mime)) throw new ApiError(400, 'tipo não aceito');
    if (b.size > 8 * 1024 * 1024) throw new ApiError(413, 'passa de 8 MB');
    const key = `nos/${EU}/${uid()}.jpg`;
    return { uploadUrl: 'https://r2-mock.local/put/' + encodeURIComponent(key), method: 'PUT', headers: { 'Content-Type': b.mime }, key };
  }
  if (method === 'POST' && p === '/nos/photos') {
    if (!b.key) throw new ApiError(400, 'key obrigatória');
    if (b.thumb && b.thumb.length > 12 * 1024) throw new ApiError(400, 'thumb passa de 12 KB');
    const ph = { id: 'f' + uid().slice(0, 8), key: b.key, createdBy: EU, width: b.width, height: b.height, size: 0, thumb: b.thumb || null, takenAt: b.takenAt || null, createdAt: new Date().toISOString() };
    db.photos.push(ph);
    return { photo: foto(ph) };
  }
  if (method === 'DELETE' && (m = p.match(/^\/nos\/photos\/([^/]+)$/))) {
    const ph = db.photos.find((x) => x.id === m[1]);
    if (!ph) throw new ApiError(404, 'foto não existe');
    if (ph.createdBy !== EU) throw new ApiError(403, 'só quem enviou pode apagar');
    db.photos = db.photos.filter((x) => x !== ph);
    for (const mo of db.moments) mo.photoIds = (mo.photoIds || []).filter((id) => id !== ph.id);
    return { ok: true };
  }

  // ---------- linha do tempo ----------
  const momento = (mo) => ({ ...mo, photos: ligar(mo.photoIds || (mo.photos || []).map((x) => x.id)) });
  for (const mo of db.moments) if (!mo.photoIds) { mo.photoIds = (mo.photos || []).map((x) => x.id); delete mo.photos; }
  if (method === 'GET' && p === '/nos/timeline') {
    const ms = [...db.moments].sort((a, c) => (`${a.month}-${String(a.day || 0).padStart(2, '0')}` < `${c.month}-${String(c.day || 0).padStart(2, '0')}` ? -1 : 1));
    return { moments: ms.map(momento) };
  }
  if (method === 'POST' && p === '/nos/timeline') {
    if (!b.title || !/^\d{4}-\d\d$/.test(b.month || '')) throw new ApiError(400, 'mês e título são obrigatórios');
    const ja = db.moments.find((x) => x.clientId === b.clientId);
    if (ja) return { moment: momento(ja) };
    const agora = new Date().toISOString();
    const mo = { id: 'mo' + uid().slice(0, 8), clientId: b.clientId, month: b.month, day: b.day || null, title: b.title, text: b.text || null, photoIds: b.photoIds || [], placeId: b.placeId || null, createdBy: EU, createdAt: agora, updatedAt: agora };
    db.moments.push(mo);
    return { moment: momento(mo) };
  }
  if ((m = p.match(/^\/nos\/timeline\/([^/]+)$/))) {
    const mo = db.moments.find((x) => x.id === m[1]);
    if (!mo) throw new ApiError(404, 'momento não existe');
    if (method === 'PUT') {
      for (const k of ['month', 'day', 'title', 'text', 'placeId', 'photoIds']) if (k in b) mo[k] = b[k];
      mo.updatedAt = new Date().toISOString();
      return { moment: momento(mo) };
    }
    if (method === 'DELETE') { db.moments = db.moments.filter((x) => x !== mo); return { ok: true }; }
  }

  // ---------- lugares ----------
  if (method === 'GET' && p === '/nos/places') return { places: db.places };

  // ---------- chat ----------
  if (method === 'GET' && p === '/chat/messages') {
    const lim = Number(q.get('limit') || 40);
    const antes = q.get('before');
    const lista = db.msgs.filter((x) => !antes || x.createdAt < antes).sort((a, c) => (a.createdAt < c.createdAt ? 1 : -1));
    const pag = lista.slice(0, lim).reverse();
    return { messages: pag, hasMore: lista.length > lim };
  }
  throw new ApiError(404, `mock: ${method} ${p} não existe`);
}
