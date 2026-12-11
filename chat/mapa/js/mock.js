// API falsa do mapa (em memória) para testar sem o backend: ?mock=1 (latência 500 ms, ?lat=NNN).
// Segue o CONTRATO-API-V2 (lugares + fotos). Ganchos em window.__mock: db, log, failNext, emit.
import { ApiError } from './api.js';

const params = new URLSearchParams(location.search);
const LAT = Number(params.get('lat') ?? 500);
const ME = params.get('as') === 'luana' ? 'luana' : 'bruno';
const OUTRO = ME === 'luana' ? 'bruno' : 'luana';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));

const db = { places: [], photos: new Map(), blobs: new Map() };
const log = [];
const mock = { me: ME, db, log, failNext: 0, emit: null, sock: null, enviados: [] };
// posição do outro (Canoas, há 5 min) e o que eu mandei pelo socket
const locs = { [ME]: null, [OUTRO]: { lat: -29.9178, lng: -51.1839, accuracy: 25, at: new Date(Date.now() - 5 * 60e3).toISOString() } };
mock.emitir = (ev, d) => { mock.enviados.push({ ev, d, t: Date.now() }); if (ev === 'location:update') locs[ME] = { ...d, at: new Date().toISOString() }; };
// simula o outro andando: __mock.mover(lat, lng)
mock.mover = (lat, lng, accuracy = 20) => { const at = new Date().toISOString(); locs[OUTRO] = { lat, lng, accuracy, at }; mock.sock?.('location:update', { user: OUTRO, lat, lng, accuracy, at }); };
window.__mock = mock;

const resumo = (p) => {
  const photos = p.photoIds.map((id) => db.photos.get(id)).filter(Boolean);
  const cover = photos.find((f) => f.id === p.coverPhotoId) || photos[0] || null;
  const { photoIds, ...r } = p;
  return { ...r, photoCount: photos.length, cover };
};
const completo = (p) => {
  const { photoIds, ...r } = p;
  return { ...r, photos: photoIds.map((id) => db.photos.get(id)).filter(Boolean) };
};
const achar = (id) => {
  const p = db.places.find((x) => x.id === id);
  if (!p) throw new ApiError(404, 'lugar não encontrado');
  return p;
};
const tocar = (p) => { p.updatedAt = new Date().toISOString(); };

async function request(path, { method = 'GET', body } = {}) {
  log.push({ method, path, body });
  await esperar(LAT);
  if (method !== 'GET' && mock.failNext > 0) { mock.failNext--; throw new ApiError(500, 'falha simulada'); }
  const [rota] = path.split('?');
  const seg = rota.split('/').filter(Boolean).map(decodeURIComponent); // nos, places, :id, photos, :pid
  if (seg[0] === 'chat' && seg[1] === 'me') return { me: ME, myAvatarVersion: null, other: { id: OUTRO, name: OUTRO === 'luana' ? 'Luana' : 'Bruno', avatarVersion: null } };
  if (seg[0] === 'chat' && seg[1] === 'locations') return { ...locs };

  if (seg[1] === 'photos' && seg[2] === 'upload-url' && method === 'POST') {
    const key = `nos/${ME}/${uid()}.jpg`;
    return { uploadUrl: 'mock://' + key, method: 'PUT', headers: { 'Content-Type': body.mime }, key };
  }
  if (seg[1] === 'music' && seg[2] === 'upload-url' && method === 'POST') {
    const key = `nos/${ME}/${uid()}.mp3`;
    return { uploadUrl: 'mock://' + key, method: 'PUT', headers: { 'Content-Type': body.mime }, key };
  }
  if (seg[1] === 'photos' && seg.length === 2 && method === 'POST') {
    const blob = db.blobs.get(body.key);
    if (!blob) throw new ApiError(400, 'arquivo não enviado');
    const photo = {
      id: uid(), key: body.key, createdBy: ME, width: body.width, height: body.height, size: blob.size,
      thumb: body.thumb || null, takenAt: body.takenAt || null, createdAt: new Date().toISOString(), url: URL.createObjectURL(blob),
    };
    db.photos.set(photo.id, photo);
    return { photo };
  }
  if (seg[1] === 'places') {
    if (seg.length === 2 && method === 'GET') return { places: db.places.map(resumo) };
    if (seg.length === 2 && method === 'POST') {
      if (!/^[A-Z]{2}$/.test(body?.country || '')) throw new ApiError(400, 'country precisa ser o código ISO de 2 letras');
      const admin1 = body.admin1 || '';
      const city = body.city || '';
      let p = db.places.find((x) => x.country === body.country && x.admin1 === admin1 && x.city === city);
      if (!p) {
        const level = city ? 'cidade' : admin1 ? 'estado' : 'pais';
        p = { id: uid(), ...body, admin1, admin1Name: body.admin1Name || admin1, city, level, title: null, text: null, music: null, coverPhotoId: null, photoIds: [], createdBy: ME, updatedAt: new Date().toISOString() };
        db.places.push(p);
      }
      return { place: completo(p) };
    }
    const p = achar(seg[2]);
    if (seg.length === 3 && method === 'GET') return { place: completo(p) };
    if (seg.length === 3 && method === 'PUT') {
      for (const k of ['title', 'text', 'music', 'coverPhotoId']) if (k in body) p[k] = body[k];
      if (Array.isArray(body.photoIds)) {
        // como o servidor: photoIds só REORDENA (as que faltarem vão pro fim); photoIdsExact troca a lista
        const nova = body.photoIds.filter((id) => p.photoIds.includes(id));
        p.photoIds = body.photoIdsExact ? nova : [...nova, ...p.photoIds.filter((id) => !nova.includes(id))];
      }
      tocar(p);
      return { place: completo(p) };
    }
    if (seg.length === 3 && method === 'DELETE') { db.places = db.places.filter((x) => x !== p); return { ok: true }; }
    if (seg[3] === 'photos' && method === 'POST') {
      if (!db.photos.has(body.photoId)) throw new ApiError(404, 'foto não encontrada');
      if (!p.photoIds.includes(body.photoId)) p.photoIds.push(body.photoId);
      tocar(p);
      return { place: completo(p) };
    }
    if (seg[3] === 'photos' && method === 'DELETE') {
      p.photoIds = p.photoIds.filter((id) => id !== seg[4]);
      if (p.coverPhotoId === seg[4]) p.coverPhotoId = null;
      tocar(p);
      return { place: completo(p) };
    }
  }
  throw new ApiError(404, 'rota falsa não existe: ' + method + ' ' + path);
}

// PUT falso com progresso (≈ 1,5 MB/s) — e falha simulada se failNext
async function put(up, blob, onProgress) {
  const total = blob.size || 1;
  const passos = 8;
  for (let i = 1; i <= passos; i++) {
    await esperar(60);
    if (mock.failNext > 0 && i === 6) {
      mock.failNext--;
      const e = new ApiError(0, 'conexão perdida');
      e.network = true;
      throw e;
    }
    onProgress?.(Math.round((total * i) / passos), total, 1.5e6);
  }
  db.blobs.set(up.key, blob);
}

const musicUrl = (key) => (db.blobs.has(key) ? URL.createObjectURL(db.blobs.get(key)) : null);

export default { request, put, musicUrl, me: ME, emitir: (ev, d) => mock.emitir(ev, d) };
