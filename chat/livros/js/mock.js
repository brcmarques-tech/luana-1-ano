// API de livros falsa (em memória) para testar a interface sem o backend: ?mock=1
// Segue o CONTRATO-API-LIVROS.md. Latência artificial (padrão 600 ms, ?lat=NNN) para provar
// que skeleton/otimista funcionam. O banco sobrevive a recarregar (sessionStorage).
// Ganchos de teste em window.__mock: log (requisições), failNext (próxima escrita falha), emit(payload).
import { ApiError } from '../../js/api.js';

const params = new URLSearchParams(location.search);
const LAT = Number(params.get('lat') ?? 600);
const ME = params.get('as') === 'luana' ? 'luana' : 'bruno';
const KEY = 'livrosMockDb';

const OL = (isbn) => `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`;
const CATALOG = [
  ['Torto Arado', ['Itamar Vieira Junior'], 264, '9786580309313', 2019, 'Todavia', 'Nas profundezas do sertão baiano, as irmãs Bibiana e Belonísia encontram uma velha faca na mala guardada sob a cama da avó. Ocorre então um acidente. E para sempre suas vidas estarão ligadas.'],
  ['A Hora da Estrela', ['Clarice Lispector'], 88, '9788532508126', 1977, 'Rocco', 'A história de Macabéa, uma alagoana que vive no Rio de Janeiro, contada por um narrador que hesita a cada página.'],
  ['Dom Casmurro', ['Machado de Assis'], 256, '9788594318602', 1899, 'Principis', 'Bentinho e Capitu: ciúme, memória e a dúvida mais famosa da literatura brasileira.'],
  ['O Pequeno Príncipe', ['Antoine de Saint-Exupéry'], 96, '9788595081512', 1943, 'HarperCollins', 'Um piloto perdido no deserto conhece um pequeno príncipe vindo de outro planeta.'],
  ['Tudo é Rio', ['Carla Madeira'], 210, '9786555602210', 2014, 'Record', 'Dalva, Venâncio e Lucy: amor, culpa e perdão num triângulo inesquecível.'],
  ['É Assim que Acaba', ['Colleen Hoover'], 368, '9788501112514', 2016, 'Galera', 'Lily conhece Ryle e se apaixona. Mas o passado volta quando Atlas reaparece.'],
  ['Verity', ['Colleen Hoover'], 320, '9788501117847', 2018, 'Galera', 'Uma escritora contratada para terminar a série de outra autora encontra um manuscrito perturbador.'],
  ['Mulheres que Correm com os Lobos', ['Clarissa Pinkola Estés'], 576, '9788532505743', 1992, 'Rocco', 'Mitos e histórias sobre o arquétipo da mulher selvagem.'],
  ['1984', ['George Orwell'], 416, '9788535914849', 1949, 'Companhia das Letras', 'O Grande Irmão está de olho em você.'],
  ['A Revolução dos Bichos', ['George Orwell'], 152, '9788535909555', 1945, 'Companhia das Letras', 'Uma fábula sobre poder e corrupção numa granja inglesa.'],
  ['Sapiens', ['Yuval Noah Harari'], 472, '9788525432186', 2011, 'L&PM', 'Uma breve história da humanidade.'],
  ['O Hobbit', ['J. R. R. Tolkien'], 336, '9788595084742', 1937, 'HarperCollins', 'Bilbo Bolseiro sai de casa para uma aventura inesperada.'],
  ['Harry Potter e a Pedra Filosofal', ['J. K. Rowling'], 208, '9788532530783', 1997, 'Rocco', 'O menino que sobreviveu descobre que é bruxo.'],
  ['Cem Anos de Solidão', ['Gabriel García Márquez'], 448, '9788501012074', 1967, 'Record', 'A saga dos Buendía em Macondo.'],
  ['O Alquimista', ['Paulo Coelho'], 208, '9788584390670', 1988, 'Paralela', 'Santiago atravessa o deserto atrás de um tesouro.'],
  ['Capitães da Areia', ['Jorge Amado'], 280, '9788535914061', 1937, 'Companhia das Letras', 'Meninos de rua em Salvador.'],
  ['Vidas Secas', ['Graciliano Ramos'], 176, '9788501115584', 1938, 'Record', 'Fabiano e sua família fogem da seca.'],
  ['O Avesso da Pele', ['Jeferson Tenório'], 192, '9788535933284', 2020, 'Companhia das Letras', 'Um filho reconstrói a vida do pai morto numa abordagem policial.'],
  ['Pequeno Manual Antirracista', ['Djamila Ribeiro'], 136, '9788535932874', 2019, 'Companhia das Letras', 'Onze lições para combater o racismo.'],
  ['Hábitos Atômicos', ['James Clear'], 320, '9788550807560', 2018, 'Alta Life', 'Pequenas mudanças, resultados notáveis.'],
  ['Orgulho e Preconceito', ['Jane Austen'], 424, '9788544001820', 1813, 'Martin Claret', 'Elizabeth Bennet e o senhor Darcy.'],
  ['A Biblioteca da Meia-Noite', ['Matt Haig'], 308, '9786558380542', 2020, 'Bertrand', 'Entre a vida e a morte há uma biblioteca.'],
  ['Para Todos os Garotos que Já Amei', ['Jenny Han'], 320, '9788580575613', 2014, 'Intrínseca', 'Cartas secretas que nunca deveriam ser enviadas.'],
  ['Livro sem capa nem páginas', ['Autor Desconhecido'], null, null, null, null, null],
];

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function toBook([title, authors, pages, isbn13, year, publisher, description], i) {
  return {
    title, subtitle: null, authors, coverUrl: isbn13 ? OL(isbn13) : null, pages, isbn13, publisher, year, description,
    language: 'pt', openLibraryKey: isbn13 ? `/works/OL${1000 + i}W` : null, googleId: null,
  };
}
const SEARCH = CATALOG.map(toBook);

function isoDaysAgo(d, h = 21) {
  const x = new Date();
  x.setDate(x.getDate() - d);
  x.setHours(h, 0, 0, 0);
  return x.toISOString();
}
function isoMonth(m, day = 12) {
  const y = new Date().getFullYear();
  return new Date(y, m, day, 20).toISOString();
}

function seed() {
  const db = { books: {}, entries: { bruno: {}, luana: {} }, sessions: [], notes: [], goals: {} };
  const add = (idx) => {
    const b = { ...SEARCH[idx], id: uid(), createdAt: new Date().toISOString() };
    db.books[b.id] = b;
    return b;
  };
  const entry = (u, b, e) => {
    db.entries[u][b.id] = {
      bookId: b.id, user: u, status: 'quero', currentPage: 0, startedAt: null, finishedAt: null,
      rating: null, review: null, favorite: false, updatedAt: new Date().toISOString(), ...e,
    };
  };
  const torto = add(0), estrela = add(1), dom = add(2), principe = add(3), rio = add(4), acaba = add(5),
    verity = add(6), lobos = add(7), orwell = add(8), bichos = add(9), sapiens = add(10), hobbit = add(11),
    hp = add(12), cem = add(13), capitaes = add(15), vidas = add(16), avesso = add(17), habitos = add(19), biblio = add(21);
  // lendo
  entry('bruno', torto, { status: 'lendo', currentPage: 142, startedAt: isoDaysAgo(9) });
  entry('luana', torto, { status: 'lendo', currentPage: 188, startedAt: isoDaysAgo(12) });
  entry('bruno', sapiens, { status: 'lendo', currentPage: 61, startedAt: isoDaysAgo(20) });
  entry('luana', lobos, { status: 'lendo', currentPage: 233, startedAt: isoDaysAgo(30) });
  // quero
  for (const b of [cem, hobbit, avesso]) entry('bruno', b, { status: 'quero' });
  for (const b of [biblio, dom, habitos]) entry('luana', b, { status: 'quero' });
  // lidos (espalhados pelo ano para o gráfico)
  const lido = (u, b, m, rating, extra = {}) => entry(u, b, { status: 'lido', currentPage: b.pages || 0, startedAt: isoMonth(m, 1), finishedAt: isoMonth(m, 20), rating, ...extra });
  lido('bruno', principe, 0, 5, { favorite: true, review: 'Releitura. Chorei de novo no final da raposa.' });
  lido('luana', principe, 1, 4.5);
  lido('bruno', bichos, 2, 4);
  lido('bruno', orwell, 3, 4.5);
  lido('luana', estrela, 2, 5, { favorite: true, review: 'Macabéa mora em mim agora.' });
  lido('luana', rio, 4, 5, { favorite: true });
  lido('luana', acaba, 5, 3.5);
  lido('luana', verity, 6, 4);
  lido('bruno', capitaes, 6, 4);
  lido('luana', capitaes, 7, 4.5);
  lido('bruno', vidas, 8, 3.5);
  lido('luana', hp, 9, 5);
  lido('bruno', hp, 10, 4.5);
  entry('bruno', dom, { status: 'abandonei', currentPage: 40, startedAt: isoMonth(5, 3) });
  // sessões recentes (sequência de dias)
  for (let d = 0; d < 6; d++) {
    db.sessions.push({ id: uid(), bookId: torto.id, user: 'bruno', startedAt: isoDaysAgo(d + 1, 21), endedAt: isoDaysAgo(d + 1, 22), minutes: 25 + d * 3, fromPage: 142 - (d + 1) * 12, toPage: 142 - d * 12 });
    db.sessions.push({ id: uid(), bookId: torto.id, user: 'luana', startedAt: isoDaysAgo(d, 22), endedAt: isoDaysAgo(d, 23), minutes: 30 + d * 2, fromPage: 188 - (d + 1) * 15, toPage: 188 - d * 15 });
  }
  const y = new Date().getFullYear();
  db.goals[y] = { bruno: 12, luana: 20 };
  return db;
}

let db;
try { db = JSON.parse(sessionStorage.getItem(KEY)); } catch { db = null; }
if (!db || params.get('reset') === '1') db = seed();
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(db)); } catch { /* nada */ } };
save();

const T = (window.__mock = { log: [], failNext: false, db, me: ME, emit: null, lat: LAT });

function libraryOf() {
  return {
    books: Object.values(db.books),
    entries: { bruno: Object.values(db.entries.bruno), luana: Object.values(db.entries.luana) },
  };
}

function applyShelf(u, id, body) {
  const book = db.books[id];
  if (!book) throw new ApiError(404, 'livro não encontrado');
  const now = new Date().toISOString();
  const e = { ...(db.entries[u][id] || { bookId: id, user: u, status: 'quero', currentPage: 0, startedAt: null, finishedAt: null, rating: null, review: null, favorite: false }) };
  for (const k of ['status', 'currentPage', 'rating', 'review', 'favorite', 'startedAt', 'finishedAt']) if (k in body) e[k] = body[k];
  if (body.status === 'lendo' && !e.startedAt) e.startedAt = now;
  if (body.status === 'lido') { if (!e.finishedAt) e.finishedAt = now; if (book.pages) e.currentPage = book.pages; }
  if (book.pages && e.currentPage > book.pages) e.currentPage = book.pages;
  if (e.rating != null && (e.rating < 0.5 || e.rating > 5 || (e.rating * 2) % 1)) throw new ApiError(400, 'nota inválida');
  e.updatedAt = now;
  db.entries[u][id] = e;
  return e;
}

function statsFor(u, year) {
  const byMonth = Array.from({ length: 12 }, () => ({ books: 0, pages: 0, minutes: 0 }));
  let booksFinished = 0, pagesRead = 0, minutesRead = 0, rSum = 0, rN = 0, reading = 0;
  const authors = {};
  for (const e of Object.values(db.entries[u])) {
    const b = db.books[e.bookId];
    if (e.status === 'lendo') reading++;
    if (e.status === 'lido' && e.finishedAt && new Date(e.finishedAt).getFullYear() === year) {
      const m = new Date(e.finishedAt).getMonth();
      booksFinished++;
      byMonth[m].books++;
      byMonth[m].pages += b?.pages || 0;
      pagesRead += b?.pages || 0;
      for (const a of b?.authors || []) authors[a] = (authors[a] || 0) + 1;
    }
    if (e.rating != null) { rSum += e.rating; rN++; }
  }
  const days = new Set();
  for (const s of db.sessions) {
    if (s.user !== u) continue;
    const d = new Date(s.startedAt);
    if (d.getFullYear() === year) { byMonth[d.getMonth()].minutes += s.minutes; minutesRead += s.minutes; }
    days.add(d.toDateString());
  }
  let streak = 0;
  const c = new Date();
  if (!days.has(c.toDateString())) c.setDate(c.getDate() - 1);
  while (days.has(c.toDateString())) { streak++; c.setDate(c.getDate() - 1); }
  return {
    booksFinished, pagesRead, minutesRead, avgRating: rN ? Math.round((rSum / rN) * 10) / 10 : null, byMonth,
    currentlyReading: reading, streakDays: streak,
    topAuthors: Object.entries(authors).map(([name, books]) => ({ name, books })).sort((a, b) => b.books - a.books).slice(0, 5),
  };
}

function route(method, path, body) {
  const u = ME;
  const url = new URL(path, 'http://x');
  const p = url.pathname;
  const q = url.searchParams;
  let m;
  if (p === '/chat/me') return { me: u, myAvatarVersion: null, other: { id: u === 'bruno' ? 'luana' : 'bruno', name: u === 'bruno' ? 'Luana' : 'Bruno', avatarVersion: null } };
  if (p === '/books/search') {
    const raw = (q.get('q') || '').trim();
    const nq = norm(raw), digits = raw.replace(/\D/g, '');
    const results = SEARCH.filter((b) => (digits.length >= 10 && b.isbn13 === digits) || norm(b.title).includes(nq) || b.authors.some((a) => norm(a).includes(nq)))
      .slice(0, Number(q.get('limit') || 20))
      .map((b) => {
        const inLib = Object.values(db.books).find((x) => (b.isbn13 && x.isbn13 === b.isbn13) || x.title === b.title);
        return { ...b, inLibrary: inLib?.id || null };
      });
    return { results };
  }
  if (p === '/books' && method === 'POST') {
    const dup = Object.values(db.books).find((x) => (body.isbn13 && x.isbn13 === body.isbn13) || (body.openLibraryKey && x.openLibraryKey === body.openLibraryKey));
    if (dup) return { book: dup };
    const book = { ...body, id: uid(), createdAt: new Date().toISOString() };
    db.books[book.id] = book;
    return { book };
  }
  if (p === '/books/library') return libraryOf();
  if (p === '/books/goals' && method === 'GET') {
    const y = Number(q.get('year'));
    const g = db.goals[y] || {};
    const out = {};
    for (const x of ['bruno', 'luana']) out[x] = { target: g[x] ?? null, done: statsFor(x, y).booksFinished };
    return out;
  }
  if (p === '/books/goals' && method === 'PUT') {
    (db.goals[body.year] ||= {})[u] = body.target;
    return { goal: { user: u, year: body.year, target: body.target } };
  }
  if (p === '/books/stats') {
    const y = Number(q.get('year'));
    return { bruno: statsFor('bruno', y), luana: statsFor('luana', y) };
  }
  if (p === '/books/notes/feed') {
    const notes = [...db.notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30)
      .map((n) => ({ ...n, book: { id: n.bookId, title: db.books[n.bookId]?.title, coverUrl: db.books[n.bookId]?.coverUrl } }));
    return { notes, hasMore: false };
  }
  if ((m = p.match(/^\/books\/notes\/([^/]+)$/))) {
    const n = db.notes.find((x) => x.id === m[1]);
    if (!n) throw new ApiError(404, 'nota não encontrada');
    if (method === 'DELETE') { db.notes = db.notes.filter((x) => x !== n); return { ok: true }; }
    Object.assign(n, body, { updatedAt: new Date().toISOString() });
    return { note: n };
  }
  if ((m = p.match(/^\/books\/notes\/([^/]+)\/(comments|react)$/))) {
    const n = db.notes.find((x) => x.id === m[1]);
    if (!n) throw new ApiError(404, 'nota não encontrada');
    if (m[2] === 'comments') n.comments.push({ id: uid(), user: u, text: body.text, createdAt: new Date().toISOString() });
    else if (body.emoji) n.reactions[u] = body.emoji; else delete n.reactions[u];
    return { note: n };
  }
  if ((m = p.match(/^\/books\/([^/]+)\/shelf$/))) {
    if (method === 'DELETE') { delete db.entries[u][m[1]]; return { ok: true }; }
    return { entry: applyShelf(u, m[1], body || {}) };
  }
  if ((m = p.match(/^\/books\/([^/]+)\/sessions$/))) {
    if (method === 'GET') return { sessions: db.sessions.filter((s) => s.bookId === m[1]).slice(0, 50) };
    const minutes = Math.max(1, Math.round((Date.parse(body.endedAt) - Date.parse(body.startedAt)) / 60000));
    const session = { id: uid(), bookId: m[1], user: u, startedAt: body.startedAt, endedAt: body.endedAt, minutes, fromPage: body.fromPage ?? null, toPage: body.toPage ?? null };
    db.sessions.unshift(session);
    let entry = db.entries[u][m[1]] || null;
    if (body.toPage != null) entry = applyShelf(u, m[1], { currentPage: body.toPage });
    return { session, entry };
  }
  if ((m = p.match(/^\/books\/([^/]+)\/notes$/))) {
    if (method === 'GET') return { notes: db.notes.filter((n) => n.bookId === m[1]).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
    const dup = db.notes.find((n) => n.clientId === body.clientId);
    if (dup) return { note: dup };
    const now = new Date().toISOString();
    const note = { id: uid(), clientId: body.clientId, bookId: m[1], user: u, page: body.page ?? null, kind: body.kind || 'nota', text: body.text, spoiler: !!body.spoiler, photoKey: null, hasPhoto: false, createdAt: now, updatedAt: now, comments: [], reactions: {} };
    db.notes.push(note);
    return { note };
  }
  if ((m = p.match(/^\/books\/([^/]+)$/)) && method === 'GET') {
    const book = db.books[m[1]];
    if (!book) throw new ApiError(404, 'livro não encontrado');
    return {
      book,
      entries: { bruno: db.entries.bruno[m[1]] || null, luana: db.entries.luana[m[1]] || null },
      sessions: db.sessions.filter((s) => s.bookId === m[1]).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 50),
      notesCount: db.notes.filter((n) => n.bookId === m[1]).length,
    };
  }
  throw new ApiError(404, 'rota falsa não existe: ' + method + ' ' + p);
}

export async function request(path, { method = 'GET', body, signal } = {}) {
  T.log.push({ t: Math.round(performance.now()), method, path });
  const write = method !== 'GET';
  await new Promise((resolve, reject) => {
    const id = setTimeout(resolve, LAT);
    signal?.addEventListener('abort', () => { clearTimeout(id); reject(new DOMException('cancelada', 'AbortError')); });
  });
  if (write && T.failNext) { T.failNext = false; throw new ApiError(500, 'falha simulada'); }
  const out = route(method, path, body && JSON.parse(JSON.stringify(body)));
  if (write) {
    save();
    const bookId = (path.match(/^\/books\/([0-9a-f-]{8,})/) || [])[1] || out?.book?.id || null;
    const kind = path.includes('/sessions') ? 'session' : path.includes('/goals') ? 'goal' : path.includes('notes') ? 'note' : path === '/books' ? 'book' : 'shelf';
    // o servidor de verdade emite books:update para os dois — inclusive para quem fez
    setTimeout(() => T.emit?.({ kind, bookId, user: ME }), 10);
  }
  return JSON.parse(JSON.stringify(out));
}

// simula a outra pessoa mexendo (para testar tempo real): __mock.otherReads(bookId, page)
T.otherReads = (bookId, page) => {
  const other = ME === 'bruno' ? 'luana' : 'bruno';
  const e = db.entries[other][bookId];
  if (e) { e.currentPage = page; e.updatedAt = new Date().toISOString(); save(); }
  T.emit?.({ kind: 'shelf', bookId, user: other });
};

export async function sleepMock(ms) { await sleep(ms); }
