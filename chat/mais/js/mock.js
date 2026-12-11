// Mock da API do Mais (?mock=1): latência de 500 ms, banco no localStorage
// (nos.mais.mockdb) compartilhado entre "bruno" e "luana" — dá para testar a
// carta escrita por um e aberta pelo outro. Quem sou: ?eu=luana (fica na sessão).
// ?falha=1 faz o 1º envio de cada foto cair a 60% (para testar o "tentar de novo").

const qs = new URLSearchParams(location.search);
export const eu = (() => {
  let v = qs.get('eu');
  try {
    if (v === 'bruno' || v === 'luana') sessionStorage.setItem('mais.mock.eu', v);
    else v = sessionStorage.getItem('mais.mock.eu');
  } catch { /* nada */ }
  return v === 'luana' ? 'luana' : 'bruno';
})();
const outro = eu === 'bruno' ? 'luana' : 'bruno';
const FALHA = qs.get('falha') === '1';
const LAT = 500;
const KEY = 'nos.mais.mockdb';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const id = () => Math.random().toString(36).slice(2, 10);
const now = () => new Date().toISOString();

function ler() {
  try { const j = JSON.parse(localStorage.getItem(KEY)); if (j) return j; } catch { /* nada */ }
  return { dates: null, dreams: [], letters: [], photos: [], moments: [] };
}
function gravar(db) { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* cheio */ } }

function erro(status, message) { const e = new Error(message); e.status = status; throw e; }

const semTexto = (l) => (l.to === eu && !l.openedAt ? { ...l, text: null } : l);

export async function request(path, { method = 'GET', body } = {}) {
  await sleep(LAT);
  const db = ler();
  const [p] = path.split('?');
  const seg = p.split('/').filter(Boolean); // ['nos','dates',':id']
  const out = (v) => { gravar(db); return JSON.parse(JSON.stringify(v)); };

  if (p === '/chat/me') return { me: eu, other: { id: outro, name: outro === 'luana' ? 'Luana' : 'Bruno' } };

  // ===== datas =====
  if (seg[1] === 'dates') {
    if (!db.dates) {
      db.dates = [
        { id: id(), title: 'Começamos a namorar', date: '2025-06-17', kind: 'namoro', yearly: true, emoji: '💛', createdBy: 'bruno' },
        { id: id(), title: 'Noivado', date: '2025-12-25', kind: 'noivado', yearly: true, emoji: '💍', createdBy: 'bruno' },
      ];
    }
    if (method === 'GET') return out({ dates: db.dates });
    if (method === 'POST') { const d = { id: id(), createdBy: eu, emoji: null, yearly: false, kind: 'outro', ...body }; db.dates.push(d); return out({ date: d }); }
    const d = db.dates.find((x) => x.id === seg[2]);
    if (!d) erro(404, 'data não encontrada');
    if (method === 'PUT') { Object.assign(d, body); return out({ date: d }); }
    if (method === 'DELETE') { db.dates = db.dates.filter((x) => x !== d); return out({ ok: true }); }
  }

  // ===== sonhos =====
  if (seg[1] === 'dreams') {
    if (method === 'GET' && seg.length === 2) return out({ dreams: db.dreams });
    if (method === 'POST' && seg.length === 2) {
      const ja = db.dreams.find((x) => x.clientId === body.clientId);
      if (ja) return out({ dream: ja });
      const d = { id: id(), clientId: body.clientId, title: body.title, text: body.text || null, emoji: body.emoji || null, done: false, doneAt: null, photos: [], placeId: null, createdBy: eu, createdAt: now() };
      db.dreams.push(d);
      return out({ dream: d });
    }
    const d = db.dreams.find((x) => x.id === seg[2]);
    if (!d) erro(404, 'sonho não encontrado');
    if (seg[3] === 'done' && method === 'POST') {
      d.done = true;
      d.doneAt = body.doneAt || now();
      d.photos = (body.photoIds || []).map((pid) => db.photos.find((f) => f.id === pid)).filter(Boolean);
      const m = { id: id(), month: d.doneAt.slice(0, 7), day: Number(d.doneAt.slice(8, 10)), title: d.title, text: d.text, photos: d.photos, placeId: null, createdBy: eu, createdAt: now(), updatedAt: now() };
      db.moments.push(m);
      return out({ dream: d, moment: m });
    }
    if (method === 'PUT') { Object.assign(d, body); return out({ dream: d }); }
    if (method === 'DELETE') { db.dreams = db.dreams.filter((x) => x !== d); return out({ ok: true }); }
  }

  // ===== cartas =====
  if (seg[1] === 'letters') {
    if (method === 'GET') {
      return out({
        para_mim: db.letters.filter((l) => l.to === eu).map(semTexto),
        minhas: db.letters.filter((l) => l.from === eu),
      });
    }
    if (method === 'POST' && seg.length === 2) {
      const ja = db.letters.find((x) => x.clientId === body.clientId);
      if (ja) return out({ letter: ja });
      const l = { id: id(), clientId: body.clientId, from: eu, to: outro, when: body.when, whenText: body.whenText || null, title: body.title, text: body.text, openedAt: null, createdAt: now() };
      db.letters.push(l);
      return out({ letter: l });
    }
    const l = db.letters.find((x) => x.id === seg[2]);
    if (!l) erro(404, 'carta não encontrada');
    if (seg[3] === 'open') {
      if (l.to !== eu) erro(403, 'só quem recebe pode abrir');
      if (!l.openedAt) l.openedAt = now();
      return out({ letter: l });
    }
    if (l.from !== eu) erro(403, 'só quem escreveu');
    if (l.openedAt) erro(409, 'essa carta já foi aberta');
    if (method === 'PUT') { Object.assign(l, body); return out({ letter: l }); }
    if (method === 'DELETE') { db.letters = db.letters.filter((x) => x !== l); return out({ ok: true }); }
  }

  if (p === '/nos/photos' && method === 'POST') {
    const pend = pendentes.get(body.key);
    const f = { id: id(), key: body.key, createdBy: eu, width: body.width || null, height: body.height || null, size: pend?.size || 0, thumb: body.thumb || null, takenAt: null, createdAt: now(), mockUrl: pend?.url || body.thumb };
    db.photos.push(f);
    return out({ photo: f });
  }
  erro(404, 'mock: rota desconhecida ' + method + ' ' + p);
}

// upload simulado: progresso em ~1,6 s; a foto vira um data URL pequeno (cabe no localStorage)
const pendentes = new Map();
const tentativas = new Map();
export async function enviarFoto(prep, { onProgress }) {
  const total = prep.blob.size;
  const n = (tentativas.get(prep) || 0) + 1;
  tentativas.set(prep, n);
  const speed = total / 1.6;
  for (let i = 1; i <= 10; i++) {
    await sleep(160);
    if (FALHA && n === 1 && i === 6) { const e = new Error('conexão perdida'); e.status = 0; throw e; }
    onProgress?.(Math.round((total * i) / 10), total, speed);
  }
  const key = 'nos/' + eu + '/' + id() + '.jpg';
  pendentes.set(key, { size: total, url: await miniatura(prep.blob) });
  return request('/nos/photos', { method: 'POST', body: { key, width: prep.width, height: prep.height, thumb: prep.thumb } }).then((r) => r.photo);
}

async function miniatura(blob) {
  try {
    const img = await createImageBitmap(blob);
    const s = Math.min(1, 360 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  } catch { return null; }
}
