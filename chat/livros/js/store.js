// Estado + cache local + chamadas à API + socket do módulo de livros.
// Regra da casa: tudo PARECE instantâneo — a tela lê do cache, a rede revalida por baixo,
// e toda ação muda o estado na hora (otimista) e desfaz se o servidor recusar.
import { API_URL, store } from '../../js/config.js';
import { ApiError } from '../../js/api.js';
import { uuid, loadScript } from '../../js/util.js';

export const USERS = ['bruno', 'luana'];
export const STATUS = [
  { id: 'lendo', label: 'Lendo', icon: '📖' },
  { id: 'quero', label: 'Quero ler', icon: '🔖' },
  { id: 'lido', label: 'Lido', icon: '✅' },
  { id: 'abandonei', label: 'Abandonei', icon: '💤' },
];
export const statusLabel = (s) => STATUS.find((x) => x.id === s)?.label || '';

// ===================== cache (localStorage nos.livros.*) =====================
const K = 'livros.';
export const cache = {
  get: (k, def = null) => store.get(K + k, def),
  set: (k, v) => store.set(K + k, v),
  del: (k) => store.del(K + k),
};

// o cache pertence a um token: trocou de pessoa, limpa tudo
function ownCache(token) {
  const tag = String(token).slice(-12);
  if (cache.get('owner') === tag) return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith('nos.' + K) && k !== 'nos.livros.timer') localStorage.removeItem(k);
    }
  } catch { /* sem storage */ }
  cache.set('owner', tag);
}

// ===================== estado =====================
export const S = {
  token: null,
  mock: false,
  me: null, // 'bruno' | 'luana'
  other: null,
  names: { bruno: 'Bruno', luana: 'Luana' },
  avatars: { bruno: null, luana: null }, // versão da foto custom (null = carta padrão)
  lib: null, // { books: {id: Book}, entries: { bruno: {bookId: Entry}, luana: {...} } }
  libFresh: false,
  details: {}, // id -> { sessions, notesCount }
  goals: {}, // ano -> { bruno: {target, done}, luana: {...} }
  stats: {}, // ano -> { bruno: Stats, luana: Stats }
  online: navigator.onLine,
};

// ===================== eventos =====================
const subs = new Set();
export function on(fn) { subs.add(fn); return () => subs.delete(fn); }
export function emit(ev) { for (const fn of [...subs]) { try { fn(ev); } catch (e) { console.error(e); } } }

// callbacks do ctx.onChange (books:update que chegam do socket)
const remoteSubs = new Set();
export function onRemote(fn) { remoteSubs.add(fn); return () => remoteSubs.delete(fn); }

// ===================== requisições =====================
let onUnauthorized = () => {};
let mockRequest = null;

async function realRequest(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(API_URL + path, {
      method,
      signal,
      headers: {
        Authorization: 'Bearer ' + S.token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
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
      msg = Array.isArray(j.message) ? j.message.join(', ') : (typeof j.error === 'string' && !j.message ? j.error : j.message) || '';
    } catch { /* corpo vazio */ }
    throw new ApiError(res.status, msg || 'erro ' + res.status);
  }
  if (res.status === 204) return null;
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

// mesma assinatura do api() do chat: request(path, { method, body, signal })
export function request(path, opts) {
  return mockRequest ? mockRequest(path, opts) : realRequest(path, opts);
}

export function init({ token, mock, unauthorized }) {
  S.token = token;
  S.mock = !!mock;
  if (mock) mockRequest = mock.request;
  if (unauthorized) onUnauthorized = unauthorized;
  ownCache(token);
  const me = cache.get('me') || store.get('me'); // nos.me é o cache do chat (só leitura)
  if (me?.me) applyMe(me);
  const lib = cache.get('library');
  if (lib) S.lib = fromApiLibrary(lib);
  S.details = cache.get('details', {}) || {};
  S.goals = cache.get('goals', {}) || {};
  S.stats = cache.get('stats', {}) || {};
}

export function applyMe(m) {
  S.me = m.me;
  S.other = m.other?.id || (m.me === 'bruno' ? 'luana' : 'bruno');
  if (m.other?.name) S.names[S.other] = m.other.name;
  if (m.myAvatarVersion !== undefined) S.avatars[S.me] = m.myAvatarVersion;
  if (m.other?.avatarVersion !== undefined) S.avatars[S.other] = m.other.avatarVersion;
}

export async function loadMe() {
  const m = await request('/chat/me');
  applyMe(m);
  cache.set('me', { me: m.me, myAvatarVersion: m.myAvatarVersion ?? null, other: m.other });
  emit({ kind: 'me' });
  return m;
}

export function avatarUrl(user) {
  const v = S.avatars[user];
  if (v && S.token && !S.mock) return `${API_URL}/chat/avatar/${user}?k=${encodeURIComponent(S.token)}&v=${v}`;
  return `../../assets/img/avatar-${user === 'luana' ? 'luana' : 'bruno'}.jpg`;
}
export const nameOf = (u) => S.names[u] || (u ? u[0].toUpperCase() + u.slice(1) : '');
export const pronounOf = (u) => (u === 'luana' ? 'Dela' : 'Dele');

// ===================== biblioteca =====================
function fromApiLibrary(r) {
  const lib = { books: {}, entries: { bruno: {}, luana: {} } };
  for (const b of r.books || []) lib.books[b.id] = b;
  for (const u of USERS) for (const e of r.entries?.[u] || []) lib.entries[u][e.bookId] = e;
  return lib;
}
function toApiLibrary(lib) {
  return {
    books: Object.values(lib.books),
    entries: { bruno: Object.values(lib.entries.bruno), luana: Object.values(lib.entries.luana) },
  };
}
let saveTimer = null;
function persistLib() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => S.lib && cache.set('library', toApiLibrary(S.lib)), 150);
}
function ensureLib() {
  if (!S.lib) S.lib = { books: {}, entries: { bruno: {}, luana: {} } };
  return S.lib;
}

export const getBook = (id) => S.lib?.books[id] || null;
export const getEntry = (user, id) => S.lib?.entries[user]?.[id] || null;

// patches ainda não confirmados (reaplicados por cima de dados que chegam do servidor)
const pending = {}; // bookId -> { patch, base, timer, seq }

let libInflight = null;
export function loadLibrary() {
  if (libInflight) return libInflight; // dedupe
  libInflight = request('/books/library')
    .then((r) => {
      const lib = fromApiLibrary(r);
      // livros adicionados agora (id temporário) ainda não existem no servidor
      if (S.lib) {
        for (const [id, b] of Object.entries(S.lib.books)) {
          if (id.startsWith('tmp-')) {
            lib.books[id] = b;
            if (S.lib.entries[S.me]?.[id]) lib.entries[S.me][id] = S.lib.entries[S.me][id];
          }
        }
      }
      for (const [id, p] of Object.entries(pending)) {
        const e = lib.entries[S.me][id];
        if (e) lib.entries[S.me][id] = { ...e, ...p.patch };
      }
      S.lib = lib;
      S.libFresh = true;
      persistLib();
      emit({ kind: 'library' });
      return lib;
    })
    .finally(() => { libInflight = null; });
  return libInflight;
}

// mesmas regras do servidor, para o otimista bater com o que vai voltar
function applyRules(entry, patch, book) {
  const e = { ...entry, ...patch };
  const today = new Date().toISOString();
  if (patch.status === 'lendo' && !e.startedAt) e.startedAt = today;
  if (patch.status === 'lido' && entry.status !== 'lido') {
    // terminou agora: hoje. finishedAt: null de propósito = "já li faz tempo, não lembro quando"
    if (!e.finishedAt && !('finishedAt' in patch)) e.finishedAt = today;
    if (book?.pages) e.currentPage = book.pages;
  }
  if (patch.currentPage != null) {
    let p = Math.max(0, Math.round(Number(patch.currentPage) || 0));
    if (book?.pages) p = Math.min(p, book.pages);
    e.currentPage = p;
  }
  if ('rating' in patch && patch.rating != null) {
    e.rating = Math.min(5, Math.max(0.5, Math.round(patch.rating * 2) / 2));
  }
  e.updatedAt = today;
  return e;
}

function blankEntry(bookId) {
  return { bookId, user: S.me, status: 'quero', currentPage: 0, startedAt: null, finishedAt: null, rating: null, review: null, favorite: false, readDates: [], updatedAt: new Date().toISOString() };
}

let errorHandler = (msg) => console.warn(msg);
export function onError(fn) { errorHandler = fn; }
const fail = (e, what) => {
  if (e?.status === 401) return;
  errorHandler(`${what} ${e?.status === 0 ? '(sem conexão)' : e?.message ? '— ' + e.message : ''}`.trim());
};

/**
 * Muda a MINHA entrada do livro na hora e manda ao servidor.
 * opts.debounce (ms): junta toques seguidos (+1 +1 +1, arrastar o slider) num PUT só.
 */
export function updateShelf(bookId, patch, { debounce = 0 } = {}) {
  const lib = ensureLib();
  const book = lib.books[bookId];
  const cur = lib.entries[S.me][bookId] || blankEntry(bookId);
  let p = pending[bookId];
  if (!p) p = pending[bookId] = { patch: {}, base: lib.entries[S.me][bookId] || null, timer: null, seq: 0 };
  const next = applyRules(cur, patch, book);
  // guarda os campos efetivos (inclui os que as regras preencheram)
  for (const k of Object.keys(patch)) p.patch[k] = next[k];
  if (patch.status === 'lendo') p.patch.startedAt = next.startedAt;
  if (patch.status === 'lido') { p.patch.finishedAt = next.finishedAt; p.patch.currentPage = next.currentPage; }
  lib.entries[S.me][bookId] = next;
  persistLib();
  emit({ kind: 'shelf', bookId, local: true });

  clearTimeout(p.timer);
  return new Promise((resolve) => {
    p.timer = setTimeout(() => flush(bookId).then(resolve), debounce);
  });
}

async function flush(bookId) {
  const p = pending[bookId];
  if (!p) return;
  if (bookId.startsWith('tmp-')) { // ainda criando o livro: tenta de novo daqui a pouco
    p.timer = setTimeout(() => flush(bookId), 300);
    return;
  }
  const body = p.patch;
  const seq = ++p.seq;
  p.patch = {};
  try {
    const r = await request(`/books/${bookId}/shelf`, { method: 'PUT', body });
    const still = pending[bookId];
    if (still && still.seq === seq && !Object.keys(still.patch).length) {
      delete pending[bookId];
      if (r?.entry) {
        S.lib.entries[S.me][bookId] = r.entry;
        persistLib();
        emit({ kind: 'shelf', bookId });
      }
    } else if (still) {
      still.base = r?.entry || still.base;
    }
  } catch (e) {
    const still = pending[bookId];
    delete pending[bookId];
    if (still) clearTimeout(still.timer);
    // desfaz: volta ao último estado confirmado
    if (still?.base) S.lib.entries[S.me][bookId] = still.base;
    else delete S.lib.entries[S.me][bookId];
    persistLib();
    emit({ kind: 'shelf', bookId, rollback: true });
    fail(e, 'Não deu para salvar, desfiz');
  }
}

export const hasPending = (bookId) => !!pending[bookId];

// ===================== leituras (livro já lido, releituras) =====================
// at: 'AAAA' | 'AAAA-MM' | 'AAAA-MM-DD' | null ("faz tempo, não lembro")
const pad = (n) => String(n).padStart(2, '0');
export const isoToAt = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(+d) ? null : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export function atToIso(at) {
  if (!at) return null;
  const [y, m = 1, d = 1] = String(at).split('-').map(Number);
  return new Date(y, m - 1, d, 12).toISOString(); // meio-dia: não muda de mês com o fuso
}
/** Todas as vezes que li (a mais recente primeiro; sem data no fim). */
export function readingsOf(e) {
  if (!e) return [];
  let list = e.readDates?.length ? e.readDates : e.status === 'lido' ? [{ at: isoToAt(e.finishedAt), with: null }] : [];
  list = list.map((r, i) => ({ ...r, i }));
  return list.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
}
/** finishedAt que bate com as leituras: a mais recente com data (ou nenhuma). */
export function finishedOf(list) {
  const at = list.map((r) => r.at).filter(Boolean).sort().pop();
  return at ? atToIso(at) : null;
}
const clean = (list) => list.map(({ at, with: w }) => ({ at: at || null, with: w || null }));
/** Grava a lista de leituras (e o finishedAt que vem dela). */
export function setReadings(bookId, list) {
  const l = clean(list);
  return updateShelf(bookId, { status: 'lido', readDates: l, finishedAt: finishedOf(l) });
}
/** "Li de novo": mais uma leitura, sem duplicar o livro. */
export function addReading(bookId, r) {
  return setReadings(bookId, [...readingsOf(getEntry(S.me, bookId)), r]);
}

/**
 * Adiciona um resultado da busca à minha estante (otimista, com id temporário).
 * extra: campos que já vão junto ("Já li": finishedAt, readDates, rating, review, favorite).
 */
export async function addBook(result, status, extra = {}) {
  const lib = ensureLib();
  let id = result.inLibrary || findInLibrary(result)?.id || null;
  const isNew = !id;
  if (isNew) {
    id = 'tmp-' + uuid();
    lib.books[id] = { ...result, id, createdAt: new Date().toISOString() };
  }
  const prev = lib.entries[S.me][id] || null;
  lib.entries[S.me][id] = applyRules(prev || blankEntry(id), { status, ...extra }, lib.books[id]);
  persistLib();
  emit({ kind: 'shelf', bookId: id, local: true });
  try {
    let realId = id;
    if (isNew) {
      const { inLibrary, ...clean } = result;
      const r = await request('/books', { method: 'POST', body: clean });
      realId = r.book.id;
      swapId(id, realId, r.book);
    }
    const r2 = await request(`/books/${realId}/shelf`, { method: 'PUT', body: { status, ...extra } });
    if (r2?.entry && !pending[realId]) {
      S.lib.entries[S.me][realId] = r2.entry;
      persistLib();
      emit({ kind: 'shelf', bookId: realId });
    }
    return realId;
  } catch (e) {
    const key = idMap[id] || id;
    if (prev) S.lib.entries[S.me][key] = prev;
    else delete S.lib.entries[S.me][key];
    if (isNew && key.startsWith('tmp-')) delete S.lib.books[key];
    persistLib();
    emit({ kind: 'shelf', bookId: key, rollback: true });
    fail(e, 'Não deu para adicionar, desfiz');
    return null;
  }
}

// id temporário -> id real (quem estiver olhando #/livro/tmp-... é redirecionado)
const idMap = {};
export const realIdOf = (id) => idMap[id] || id;
function swapId(tmp, real, book) {
  idMap[tmp] = real;
  const lib = S.lib;
  lib.books[real] = { ...book };
  delete lib.books[tmp];
  const e = lib.entries[S.me][tmp];
  if (e) { lib.entries[S.me][real] = { ...e, bookId: real }; delete lib.entries[S.me][tmp]; }
  if (pending[tmp]) { pending[real] = pending[tmp]; delete pending[tmp]; }
  if (S.details[tmp]) { S.details[real] = S.details[tmp]; delete S.details[tmp]; }
  persistLib();
  emit({ kind: 'swap', from: tmp, to: real, bookId: real });
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
export function findInLibrary(r) {
  if (!S.lib) return null;
  for (const b of Object.values(S.lib.books)) {
    if (r.isbn13 && b.isbn13 === r.isbn13) return b;
    if (r.openLibraryKey && b.openLibraryKey === r.openLibraryKey) return b;
    if (r.googleId && b.googleId === r.googleId) return b;
    if (norm(b.title) === norm(r.title) && norm(b.authors?.[0]) === norm(r.authors?.[0])) return b;
  }
  return null;
}

export async function removeFromShelf(bookId) {
  const prev = S.lib?.entries[S.me][bookId];
  if (!prev) return;
  delete S.lib.entries[S.me][bookId];
  persistLib();
  emit({ kind: 'shelf', bookId, local: true });
  try {
    await request(`/books/${bookId}/shelf`, { method: 'DELETE' });
  } catch (e) {
    S.lib.entries[S.me][bookId] = prev;
    persistLib();
    emit({ kind: 'shelf', bookId, rollback: true });
    fail(e, 'Não deu para remover, desfiz');
  }
}

// ===================== detalhe do livro =====================
const detailInflight = {};
export function loadBook(id) {
  if (id.startsWith('tmp-')) return Promise.resolve(null);
  if (detailInflight[id]) return detailInflight[id];
  detailInflight[id] = request(`/books/${id}`)
    .then((r) => {
      const lib = ensureLib();
      lib.books[id] = r.book;
      for (const u of USERS) {
        const e = r.entries?.[u];
        if (u === S.me && pending[id]) {
          if (e) lib.entries[u][id] = { ...e, ...pending[id].patch };
          continue;
        }
        if (e) lib.entries[u][id] = e;
        else delete lib.entries[u][id];
      }
      const localTmp = (S.details[id]?.sessions || []).filter((s) => String(s.id).startsWith('tmp-'));
      S.details[id] = { sessions: [...localTmp, ...(r.sessions || [])], notesCount: r.notesCount || 0 };
      persistLib();
      persistDetails();
      emit({ kind: 'book', bookId: id });
      return r;
    })
    .finally(() => { delete detailInflight[id]; });
  return detailInflight[id];
}
function persistDetails() {
  // guarda só os 30 livros mais recentes para não encher o storage
  const keys = Object.keys(S.details);
  const keep = {};
  for (const k of keys.slice(-30)) keep[k] = S.details[k];
  cache.set('details', keep);
}

/** Sessão do cronômetro (otimista). */
export async function addSession(bookId, { startedAt, endedAt, fromPage, toPage }) {
  bookId = realIdOf(bookId);
  const tmpId = 'tmp-' + uuid();
  const minutes = Math.max(1, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60000));
  const sess = { id: tmpId, bookId, user: S.me, startedAt, endedAt, minutes, fromPage: fromPage ?? null, toPage: toPage ?? null };
  const det = (S.details[bookId] ||= { sessions: [], notesCount: 0 });
  det.sessions = [sess, ...det.sessions];
  const prevEntry = getEntry(S.me, bookId);
  if (toPage != null && prevEntry) {
    S.lib.entries[S.me][bookId] = applyRules(prevEntry, { currentPage: toPage }, getBook(bookId));
    persistLib();
  }
  persistDetails();
  emit({ kind: 'session', bookId, local: true });
  try {
    const body = { startedAt, endedAt };
    if (fromPage != null) body.fromPage = fromPage;
    if (toPage != null) body.toPage = toPage;
    const r = await request(`/books/${bookId}/sessions`, { method: 'POST', body });
    det.sessions = det.sessions.map((s) => (s.id === tmpId ? r.session : s));
    if (r.entry && !pending[bookId]) S.lib.entries[S.me][bookId] = r.entry;
    persistLib();
    persistDetails();
    emit({ kind: 'session', bookId });
    return r.session;
  } catch (e) {
    det.sessions = det.sessions.filter((s) => s.id !== tmpId);
    if (prevEntry) S.lib.entries[S.me][bookId] = prevEntry;
    persistLib();
    persistDetails();
    emit({ kind: 'session', bookId, rollback: true });
    fail(e, 'Não deu para salvar a sessão');
    return null;
  }
}

// ===================== metas e estatísticas =====================
export async function loadYear(year) {
  const [g, s] = await Promise.all([
    request(`/books/goals?year=${year}`),
    request(`/books/stats?year=${year}`),
  ]);
  // meta otimista ainda pendente não pode ser sobrescrita
  if (goalPending[year] != null && g?.[S.me]) g[S.me].target = goalPending[year];
  S.goals[year] = g;
  S.stats[year] = s;
  cache.set('goals', S.goals);
  cache.set('stats', S.stats);
  emit({ kind: 'year', year });
}

const goalPending = {};
export async function setGoal(year, target) {
  const prev = S.goals[year]?.[S.me]?.target ?? null;
  S.goals[year] ||= { bruno: { target: null, done: 0 }, luana: { target: null, done: 0 } };
  S.goals[year][S.me] = { ...(S.goals[year][S.me] || { done: 0 }), target };
  goalPending[year] = target;
  cache.set('goals', S.goals);
  emit({ kind: 'goal', year, local: true });
  try {
    await request('/books/goals', { method: 'PUT', body: { year, target } });
  } catch (e) {
    S.goals[year][S.me].target = prev;
    cache.set('goals', S.goals);
    emit({ kind: 'goal', year, rollback: true });
    fail(e, 'Não deu para salvar a meta, desfiz');
  } finally {
    delete goalPending[year];
  }
}

// ===================== tempo real =====================
let socket = null;
let refetchTimer = null;
const touched = new Set();

export function handleRemote(p) {
  if (!p) return;
  if (p.bookId) touched.add(p.bookId);
  clearTimeout(refetchTimer);
  // vários eventos seguidos = uma revalidação só
  refetchTimer = setTimeout(() => {
    const ids = [...touched];
    touched.clear();
    loadLibrary().catch(() => {});
    for (const id of ids) if (S.details[id] || currentBookId === id) loadBook(id).catch(() => {});
    if (['goal', 'shelf', 'session'].includes(p.kind)) {
      for (const y of Object.keys(S.stats)) if (yearWatched(+y)) loadYear(+y).catch(() => {});
    }
  }, 300);
  for (const fn of [...remoteSubs]) { try { fn(p); } catch (e) { console.error(e); } }
  emit({ kind: 'remote', payload: p });
}

let currentBookId = null;
export function setCurrentBook(id) { currentBookId = id; }
let watchedYear = null;
export function setWatchedYear(y) { watchedYear = y; }
const yearWatched = (y) => y === watchedYear;

export async function connectSocket() {
  if (S.mock || socket) return;
  try {
    if (!window.io) await loadScript(`${API_URL}/socket.io/socket.io.js`);
    socket = window.io(API_URL + '/chat', { auth: { token: S.token }, transports: ['websocket', 'polling'] });
    socket.on('books:update', handleRemote);
    socket.on('connect', () => {
      // voltou a conexão: pode ter perdido eventos, revalida
      if (S.libFresh) loadLibrary().catch(() => {});
    });
  } catch { /* sem socket: só perde o tempo real */ }
}
