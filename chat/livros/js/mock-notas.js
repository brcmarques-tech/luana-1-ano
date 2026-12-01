// Mock em memória da API de livros (só notas + o que os módulos de notas usam), segue o
// CONTRATO-API-LIVROS. Latência artificial padrão: 600 ms. Só para teste-notas.html.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));

const svgUri = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
const avatar = (letra, c1, c2) => svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><text x="32" y="42" font-family="Arial" font-weight="700" font-size="28" fill="#fff" text-anchor="middle">${letra}</text></svg>`);
const capa = (t, c) => svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 180"><rect width="120" height="180" fill="${c}"/><rect x="8" y="8" width="104" height="164" fill="none" stroke="#fff" stroke-opacity=".4"/><text x="60" y="96" font-family="Georgia" font-size="15" fill="#fff" text-anchor="middle">${t}</text></svg>`);
const fotoTrecho = (n) => svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#f4ecd8"/>${Array.from({ length: 14 }, (_, i) => `<rect x="70" y="${70 + i * 34}" width="${560 + ((i * 37) % 90)}" height="12" rx="6" fill="#5b4a3a" fill-opacity="${i === 5 || i === 6 ? 1 : 0.35}"/>`).join('')}<rect x="60" y="232" width="680" height="64" fill="#ffd93d" fill-opacity=".45"/><text x="400" y="575" font-family="Georgia" font-size="22" fill="#8a7560" text-anchor="middle">trecho ${n}</text></svg>`);

export const AVATARES = { bruno: avatar('B', '#4c6fff', '#7a3cff'), luana: avatar('L', '#ff5e8a', '#ff9a5e') };

const FRASES = [
  'A gente só conhece bem aquilo que cativou.',
  'Foi o tempo que você perdeu com a sua rosa que a fez tão importante.',
  'Os homens esqueceram essa verdade, mas você não deve esquecê-la.',
  'Esse capítulo me lembrou da nossa viagem pra serra 💛',
  'Não entendi por que ele foi embora sem falar nada. Você entendeu?',
  'O essencial é invisível aos olhos.',
  'Que reviravolta! Não esperava isso da personagem.',
  'Anotei pra gente conversar no jantar.',
  'Tu te tornas eternamente responsável por aquilo que cativas.',
  'Esse trecho tem cheiro de chuva.',
  'Por que será que o autor escolheu contar isso de trás pra frente?',
  'Marquei porque é a nossa cara.',
];

export function createMock({ me = 'bruno', latency = 600, fakeUpload = true } = {}) {
  const other = me === 'bruno' ? 'luana' : 'bruno';
  const t0 = Date.now();
  const ago = (min) => new Date(t0 - min * 60000).toISOString();

  const books = [
    { id: 'b1', title: 'O Pequeno Príncipe', subtitle: 'Edição comentada', authors: ['Antoine de Saint-Exupéry'], coverUrl: capa('Pequeno Príncipe', '#2c5aa0'), pages: 96, publisher: 'Agir', year: 2015, isbn13: null, description: null, language: 'pt', openLibraryKey: null, googleId: null, createdAt: ago(90000) },
    { id: 'b2', title: 'Torto Arado', subtitle: null, authors: ['Itamar Vieira Junior'], coverUrl: capa('Torto Arado', '#a0522d'), pages: 264, publisher: 'Todavia', year: 2019, createdAt: ago(80000) },
    { id: 'b3', title: 'A Hora da Estrela', subtitle: null, authors: ['Clarice Lispector'], coverUrl: capa('Hora da Estrela', '#6b2c91'), pages: 88, publisher: 'Rocco', year: 1977, createdAt: ago(70000) },
    { id: 'b4', title: 'Tudo é Rio', subtitle: null, authors: ['Carla Madeira'], coverUrl: null, pages: 210, publisher: 'Record', year: 2014, createdAt: ago(60000) },
  ];
  const entry = (bookId, user, status, currentPage, extra = {}) => ({ bookId, user, status, currentPage, startedAt: ago(50000), finishedAt: status === 'lido' ? ago(3000) : null, rating: null, review: null, favorite: false, updatedAt: ago(100), ...extra });
  const entries = {
    b1: { [me]: entry('b1', me, 'lendo', 40), [other]: entry('b1', other, 'lendo', 62) },
    b2: { [me]: entry('b2', me, 'lendo', 120), [other]: null },
    b3: { [me]: entry('b3', me, 'lido', 88, { finishedAt: ago(2000) }), [other]: entry('b3', other, 'lido', 88, { finishedAt: ago(1500) }) },
    b4: { [me]: null, [other]: entry('b4', other, 'lendo', 87) },
  };

  const kinds = ['nota', 'citacao', 'destaque', 'pergunta'];
  const notes = [];
  // notas fixas do livro b1 (para os testes visuais)
  const add = (o) => {
    const n = { id: rid(), clientId: rid(), bookId: 'b1', user: me, page: null, kind: 'nota', text: '', spoiler: false, photoKey: null, hasPhoto: false, createdAt: ago(10), updatedAt: ago(10), comments: [], reactions: {}, ...o };
    n.updatedAt = n.createdAt;
    notes.push(n);
    return n;
  };
  add({ user: other, page: 70, kind: 'nota', text: 'Gente, a raposa aparece e muda TUDO. Não acredito no que ela fala pra ele no fim do capítulo.', spoiler: true, createdAt: ago(30) });
  add({ user: other, page: 21, kind: 'citacao', text: 'Foi o tempo que perdeste com a tua rosa que fez a tua rosa tão importante.', createdAt: ago(55), reactions: { [me]: '❤️' } });
  add({ user: other, page: 33, kind: 'pergunta', text: 'Você acha que o principezinho tinha medo de crescer?', createdAt: ago(120) });
  add({ user: me, page: 12, kind: 'destaque', text: 'Os adultos nunca entendem nada sozinhos, e é cansativo para as crianças estar sempre explicando.', createdAt: ago(400), comments: [{ id: rid(), user: other, text: 'Isso é muito você 😂', createdAt: ago(380) }], reactions: { [other]: '😂' } });
  add({ user: me, page: 21, kind: 'nota', text: 'Desenhei a jiboia engolindo o elefante no caderno. Vou te mostrar.', createdAt: ago(700), hasPhoto: true, photoUrl: fotoTrecho(1) });
  add({ user: other, page: 8, kind: 'destaque', text: 'Desenho número 1.', createdAt: ago(2000), hasPhoto: true, photoUrl: fotoTrecho(2) });
  add({ user: me, page: null, kind: 'pergunta', text: 'Vamos ler o próximo juntos também?', createdAt: ago(2600), comments: [{ id: rid(), user: other, text: 'Claro que sim 💛', createdAt: ago(2500) }] });
  // muitas notas nos outros livros (feed com 3+ páginas)
  for (let i = 0; i < 74; i++) {
    const book = ['b2', 'b3', 'b4', 'b1'][i % 4];
    const user = i % 3 === 0 ? me : other;
    if (book === 'b4' && user === me) continue;
    add({
      bookId: book, user, page: 5 + ((i * 13) % 80), kind: kinds[i % 4], text: `${FRASES[i % FRASES.length]} (#${i + 1})`,
      spoiler: i % 11 === 0, createdAt: ago(3000 + i * 290),
      reactions: i % 5 === 0 ? { [user === me ? other : me]: ['❤️', '🔥', '👏'][i % 3] } : {},
      comments: i % 7 === 0 ? [{ id: rid(), user: user === me ? other : me, text: 'Concordo demais!', createdAt: ago(2990 + i * 290) }] : [],
    });
  }

  const listeners = new Set();
  const fails = [];
  const log = [];
  const blobs = new Map();
  const st = { latency };

  const withBook = (n) => {
    const b = books.find((x) => x.id === n.bookId);
    return { ...n, book: b ? { id: b.id, title: b.title, coverUrl: b.coverUrl } : null };
  };
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const err = (status, message) => Object.assign(new Error(message), { status });

  async function api(path, { method = 'GET', body } = {}) {
    const started = performance.now();
    log.push({ method, path, body, t: started });
    await sleep(st.latency);
    const fi = fails.findIndex((f) => (!f.method || f.method === method) && f.re.test(path));
    if (fi >= 0) {
      const f = fails[fi];
      if (--f.times <= 0) fails.splice(fi, 1);
      if (f.network) throw Object.assign(new Error('sem conexão'), { status: 0, network: true });
      throw err(f.status || 500, f.message || 'erro no servidor (simulado)');
    }
    const url = new URL(path, 'http://x');
    const p = url.pathname;
    let m;
    if (method === 'GET' && p === '/books/library') {
      return clone({ books, entries: { [me]: books.map((b) => entries[b.id][me]).filter(Boolean), [other]: books.map((b) => entries[b.id][other]).filter(Boolean) } });
    }
    if (method === 'GET' && p === '/books/notes/feed') {
      const before = url.searchParams.get('before');
      const limit = Number(url.searchParams.get('limit') || 30);
      let arr = [...notes].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      if (before) arr = arr.filter((n) => Date.parse(n.createdAt) < Date.parse(before));
      return clone({ notes: arr.slice(0, limit).map(withBook), hasMore: arr.length > limit });
    }
    if (method === 'POST' && p === '/books/notes/photo-url') {
      if (!['image/jpeg', 'image/webp'].includes(body.mime)) throw err(400, 'formato não aceito');
      if (body.size > 5 * 1024 * 1024) throw err(413, 'foto maior que 5 MB');
      const key = 'notes/' + rid() + '.jpg';
      return { uploadUrl: `${location.origin}/__mock-upload/${encodeURIComponent(key)}`, method: 'PUT', headers: { 'Content-Type': body.mime }, key };
    }
    if ((m = p.match(/^\/books\/notes\/([^/]+)\/comments$/)) && method === 'POST') {
      const n = notes.find((x) => x.id === m[1]);
      if (!n) throw err(404, 'nota não encontrada');
      n.comments.push({ id: rid(), user: me, text: body.text, createdAt: new Date().toISOString() });
      n.updatedAt = new Date().toISOString();
      emit({ kind: 'comment', bookId: n.bookId, user: me });
      return clone({ note: n });
    }
    if ((m = p.match(/^\/books\/notes\/([^/]+)\/react$/)) && method === 'POST') {
      const n = notes.find((x) => x.id === m[1]);
      if (!n) throw err(404, 'nota não encontrada');
      if (body.emoji) n.reactions[me] = body.emoji; else delete n.reactions[me];
      emit({ kind: 'reaction', bookId: n.bookId, user: me });
      return clone({ note: n });
    }
    if ((m = p.match(/^\/books\/notes\/([^/]+)$/)) && (method === 'PUT' || method === 'DELETE')) {
      const i = notes.findIndex((x) => x.id === m[1]);
      if (i < 0) throw err(404, 'nota não encontrada');
      if (notes[i].user !== me) throw err(403, 'só quem escreveu pode mexer');
      if (method === 'DELETE') { const [n] = notes.splice(i, 1); emit({ kind: 'note', bookId: n.bookId, user: me }); return { ok: true }; }
      for (const k of ['page', 'kind', 'text', 'spoiler']) if (k in body) notes[i][k] = body[k];
      notes[i].updatedAt = new Date().toISOString();
      emit({ kind: 'note', bookId: notes[i].bookId, user: me });
      return clone({ note: notes[i] });
    }
    if ((m = p.match(/^\/books\/([^/]+)\/notes$/))) {
      const bookId = m[1];
      if (method === 'GET') return clone({ notes: notes.filter((n) => n.bookId === bookId).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)) });
      if (method === 'POST') {
        const dup = notes.find((n) => n.clientId === body.clientId);
        if (dup) return clone({ note: dup });
        if (!body.text || !String(body.text).trim()) throw err(400, 'texto vazio');
        const now = new Date().toISOString();
        const blob = body.photoKey && blobs.get(body.photoKey);
        const n = { id: rid(), clientId: body.clientId, bookId, user: me, page: body.page ?? null, kind: body.kind, text: body.text, spoiler: !!body.spoiler, photoKey: body.photoKey || null, hasPhoto: !!body.photoKey, createdAt: now, updatedAt: now, comments: [], reactions: {} };
        if (n.hasPhoto) n.photoUrl = blob ? URL.createObjectURL(blob) : fotoTrecho('enviado');
        notes.push(n);
        emit({ kind: 'note', bookId, user: me });
        return clone({ note: n });
      }
    }
    if ((m = p.match(/^\/books\/([^/]+)$/)) && method === 'GET') {
      const b = books.find((x) => x.id === m[1]);
      if (!b) throw err(404, 'livro não encontrado');
      return clone({ book: b, entries: entries[b.id], sessions: [], notesCount: notes.filter((n) => n.bookId === b.id).length });
    }
    throw err(404, `mock: rota não implementada ${method} ${p}`);
  }

  // o socket do servidor manda books:update para os dois (aqui, com um pequeno atraso)
  function emit(ev) { setTimeout(() => listeners.forEach((cb) => cb(ev)), 50); }

  // upload simulado (progresso em ~2 s) para URLs /__mock-upload/ — desligue com fakeUpload:false
  if (fakeUpload && !window.__ntFakeXHR) {
    window.__ntFakeXHR = true;
    const Real = window.XMLHttpRequest;
    window.XMLHttpRequest = class extends Real {
      open(method, url, ...r) {
        this._fake = String(url).includes('/__mock-upload/');
        this._url = url;
        if (!this._fake) return super.open(method, url, ...r);
      }
      setRequestHeader(k, v) { if (!this._fake) super.setRequestHeader(k, v); }
      send(body) {
        if (!this._fake) return super.send(body);
        const total = (body && body.size) || 1;
        let loaded = 0;
        const steps = 12;
        const tick = () => {
          if (this._aborted) return;
          loaded = Math.min(total, loaded + Math.ceil(total / steps));
          this.upload.onprogress?.({ lengthComputable: true, loaded, total });
          if (loaded < total) { setTimeout(tick, 180); return; }
          const key = decodeURIComponent(String(this._url).split('/__mock-upload/')[1] || '');
          blobs.set(key, body);
          Object.defineProperty(this, 'status', { get: () => 200 });
          Object.defineProperty(this, 'responseText', { get: () => '' });
          this.onload?.();
        };
        setTimeout(tick, 120);
      }
      abort() { if (this._fake) { this._aborted = true; return; } super.abort(); }
    };
  }

  const ctx = {
    api,
    me,
    other,
    token: 'mock-token',
    apiUrl: 'http://localhost:3003',
    avatarUrl: (u) => AVATARES[u],
    navigate: (h) => { location.hash = h; },
    toast: (msg) => console.log('[toast]', msg),
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
  };

  const mock = {
    ctx, books, entries, notes, log, blobs,
    setLatency(ms) { st.latency = ms; },
    // falha as próximas `times` chamadas que casarem (ex.: failNext('POST', /\/notes$/, { network: true }))
    failNext(method, re, opts = {}) { fails.push({ method, re, times: opts.times || 1, ...opts }); },
    emit,
    // o outro escreve algo (como se viesse do socket)
    otherWrites(o = {}) {
      const now = new Date().toISOString();
      const n = { id: rid(), clientId: rid(), bookId: 'b1', user: other, page: 50, kind: 'pergunta', text: 'E aí, chegou na parte da raposa?', spoiler: false, photoKey: null, hasPhoto: false, createdAt: now, updatedAt: now, comments: [], reactions: {}, ...o };
      notes.push(n);
      emit({ kind: 'note', bookId: n.bookId, user: other });
      return n;
    },
  };
  return mock;
}
