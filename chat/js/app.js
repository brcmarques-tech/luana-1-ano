// Nós 💛 — chat privado do Bruno e da Luana
import { API_URL, readToken, saveToken, clearToken, store, BG_DEFAULT, BG_COUNT, REACTIONS, PAGE } from './config.js';
import { api, setAuth, mediaUrl } from './api.js';
import {
  $, esc, linkify, isBigEmoji, fmtTime, dayKey, dayLabel, lastSeen, fmtBytes, fmtDur, expiryInfo,
  uuid, sleep, toast, modal, loadScript, makeLimiter,
} from './util.js';
import { classify, rejectReason, prepareImage, prepareVideo, uploadXHR, pickAudioMime } from './media.js';
import { mountStaticMap, createLiveMap } from './map.js';
import * as Push from './push.js';
import { liberado } from '../../js/lancamento.js';

// ================= estado =================
const S = {
  token: null,
  me: null, // 'bruno' | 'luana'
  other: { id: null, name: '', online: false, lastSeenAt: null },
  byCid: new Map(), // clientId -> mensagem
  idToCid: new Map(), // id do servidor -> clientId
  rows: new Map(), // clientId -> elemento .row
  order: [], // clientIds na ordem do DOM
  local: new Map(), // clientId -> { state, error, blobUrl, file, ... } (só neste aparelho)
  expired: new Set(), // ids que responderam 410
  oldestAt: null,
  hasMore: true,
  loadingOlder: false,
  socket: null,
  connected: false,
  everConnected: false,
  inflight: new Set(),
  typingOn: false,
  typingSentAt: 0,
  typingTimer: null,
  otherTyping: false,
  otherTypingTimer: null,
  replyTo: null,
  atBottom: true,
  suppressUntil: 0,
  ctxOpenedAt: 0,
  playing: null, // clientId do áudio tocando
  calls: null, // módulo de chamadas (call.js), depois do /me
};

const list = () => $('msg-list');
const scroller = () => $('messages');
const isMine = (m) => m.author === S.me;
// foto de perfil: a que a pessoa escolheu (versão muda a URL) ou a carta padrão
const avatars = { bruno: null, luana: null };
const avatarOf = (id) =>
  avatars[id] && S.token
    ? `${API_URL}/chat/avatar/${id}?k=${encodeURIComponent(S.token)}&v=${encodeURIComponent(avatars[id])}`
    : `../assets/img/avatar-${id === 'luana' ? 'luana' : 'bruno'}.jpg`;
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const nameOf = (id) => (id === S.me ? 'Você' : S.other.name || cap(id));
const limitUpload = makeLimiter(2);
const audioEl = new Audio();
let liveMap = null;

// ================= modo embutido (aba dentro do app do site) =================
// ?embed=1 dentro de um iframe da mesma origem: a barra de abas do site
// (js/app-tabs.js) mostra/esconde a aba e avisa por postMessage se ela está à
// vista. Escondido, o chat continua conectado (mensagens chegam, badge
// atualiza), mas não marca nada como lido. A navegação é pela barra: sem ← e
// sem 📚; o histórico (camadas abertas) é do site — ver pushLayer().
// &view=fotos: a aba Fotos — só a galeria, lida da API, sem socket.
const EMBED = new URLSearchParams(location.search).get('embed') === '1' && window.parent !== window;
const FOTOS = EMBED && new URLSearchParams(location.search).get('view') === 'fotos';
const view = { visible: !EMBED };
const toParent = (msg) => {
  if (EMBED) try { window.parent.postMessage(msg, location.origin); } catch { /* nada */ }
};
// "a pessoa está olhando a conversa agora"
const onScreen = () => document.visibilityState === 'visible' && view.visible;
let lastUnreadSent = -1;
function postUnread(n) {
  if (n === lastUnreadSent) return;
  lastUnreadSent = n;
  toParent({ type: 'nos:unread', count: n });
}
function tellSwVisible() {
  try { navigator.serviceWorker?.controller?.postMessage({ type: 'nos:visible', visible: onScreen() }); } catch { /* nada */ }
}
function setVisible(v) {
  view.visible = !!v;
  if (FOTOS) { if (view.visible) fotosRefresh(); else pauseAllMedia(); return; }
  tellSwVisible();
  if (view.visible) {
    maybeMarkRead();
    return;
  }
  // aba escondida: nada de som/vídeo do chat tocando por baixo do site
  stopTypingLocal();
  pauseAllMedia();
}
function pauseAllMedia() {
  if (!audioEl.paused) audioEl.pause();
  // a chamada em andamento (call.js) segue tocando mesmo com a aba escondida
  document.querySelectorAll('video').forEach((v) => { if (!v.paused && !v.nosSemMudo) v.pause(); });
  // campo focado numa aba escondida deixaria o teclado aberto
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
}
if (EMBED) {
  document.documentElement.classList.add('embed');
  if (FOTOS) document.documentElement.classList.add('fotos-view');
  // Livros virou aba da barra (Nossas fotos continua no menu ⋮)
  $('btn-books').hidden = true;
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    if (e.data?.type === 'nos:visible') setVisible(e.data.visible);
    else if (e.data?.type === 'nos:pop') popLayersTo(e.data.depth | 0);
  });
  // Esc (PC) volta ao Início quando não há nada aberto por cima
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (layers.length) { closeTop(); return; }
    if (document.querySelector('.sheet:not([hidden]), .modal:not([hidden])')) return;
    toParent({ type: 'nos:home' });
  });
  // teclado do celular: a barra de abas some enquanto um campo está focado
  const isField = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['file', 'button', 'submit', 'checkbox', 'radio', 'range'].includes(el.type)));
  addEventListener('focusin', (e) => { if (isField(e.target)) toParent({ type: 'nos:keyboard', open: true }); });
  addEventListener('focusout', (e) => { if (isField(e.target)) toParent({ type: 'nos:keyboard', open: false }); });
}

// ================= início =================
// (boot() é chamado no fim do arquivo, depois de todas as constantes existirem)

async function boot() {
  setupViewport();
  Push.registerSW();
  Push.listenInstall(onInstallChange);

  const token = readToken();
  if (!token) return showGate();
  S.token = token;
  setAuth(token, onUnauthorized);

  $('gate').hidden = true;
  $('chat').hidden = false;
  applyBg();
  wireUi();

  const cachedMe = store.get('me');
  if (cachedMe) {
    applyMe(cachedMe);
    const cached = store.get('cache', []);
    if (cached.length) renderInitial(cached, true);
    renderOutbox();
  }
  if (!S.order.length) showSkeleton(true);

  connectSocket();
  // a página mais recente já vem junto com o /me (uma ida e volta a menos)
  latestReq = api(`/chat/messages?limit=${PAGE}`);
  latestReq.catch(() => {});

  try {
    const me = await api('/chat/me');
    applyMe(me);
    store.set('me', me);
  } catch (e) {
    if (e.status === 401) return;
    if (!cachedMe) {
      // sem rede e sem cache: tenta de novo daqui a pouco
      setConnBanner(true);
      setTimeout(boot2Retry, 4000);
      return;
    }
  }
  await afterMe();
}

let retryN = 0;
async function boot2Retry() {
  try {
    const me = await api('/chat/me');
    applyMe(me);
    store.set('me', me);
    await afterMe();
  } catch (e) {
    if (e.status === 401) return;
    setTimeout(boot2Retry, Math.min(30000, 4000 * ++retryN));
  }
}

async function afterMe() {
  renderOutbox();
  await syncLatest();
  showSkeleton(false);
  maybeFirstNotice();
  maybeInfoBanner();
  Push.resyncPush();
  startCalls();
}

// ================= chamadas de voz/vídeo (call.js) =================
// Só chega aqui com o chat liberado (boot roda depois do lançamento ou dentro do site,
// que só monta a aba depois dele): o call.js é baixado sob demanda, nunca antes.
let callsLoading = false;
async function startCalls() {
  if (S.calls || callsLoading || !S.token || !S.me || !S.other.id) return;
  callsLoading = true;
  try {
    const { initCalls } = await import('./call.js');
    if (S.calls || !S.token) return;
    S.calls = initCalls({
      apiUrl: API_URL,
      token: S.token,
      me: S.me,
      other: { id: S.other.id, name: S.other.name || cap(S.other.id) },
      avatarUrl: (user) => new URL(avatarOf(user), location.href).href,
    });
    S.calls.onIncoming(() => {
      // dentro do site: a tela de chamada é deste iframe — traz a aba Conversa para a frente
      toParent({ type: 'nos:tab', tab: 'conversa' });
    });
    $('btn-call-voz').onclick = () => S.calls?.startCall('voz');
    $('btn-call-video').onclick = () => S.calls?.startCall('video');
    $('btn-call-voz').hidden = $('btn-call-video').hidden = false;
    // veio do toque na notificação da chamada (?chamada=<id>): o convite volta sozinho ao conectar
    const params = new URLSearchParams(location.search);
    if (params.has('chamada')) {
      params.delete('chamada');
      const q = params.toString();
      history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash);
    }
  } catch (e) {
    console.warn('[chat] chamadas indisponíveis', e);
  } finally {
    callsLoading = false;
  }
}

function stopCalls() {
  try { S.calls?.destroy(); } catch { /* nada */ }
  S.calls = null;
  const v = document.getElementById('btn-call-voz');
  if (v) v.hidden = $('btn-call-video').hidden = true;
}

function showGate() {
  postUnread(0);
  $('chat').hidden = true;
  $('gate').hidden = false;
  document.title = 'Nós 💛';
  wireGate();
}

// "quem é você?": escolhe Bruno/Luana e, se o servidor pedir, o código do casal
let gateWired = false;
function wireGate() {
  if (gateWired) return;
  gateWired = true;
  let picked = null;
  const msg = $('gate-msg');
  const form = $('gate-pin');
  const input = $('gate-pin-input');

  const login = async (pin) => {
    msg.textContent = 'entrando…';
    try {
      const res = await fetch(API_URL + '/chat/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: picked, pin: pin || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.token) {
        saveToken(data.token);
        location.reload();
        return;
      }
      if (data.needPin) {
        form.hidden = false;
        input.value = '';
        input.focus();
      }
      msg.textContent = data.error || data.message || 'não deu pra entrar, tenta de novo';
    } catch {
      msg.textContent = 'sem conexão com o servidor, tenta de novo';
    }
  };

  document.querySelectorAll('.gate-pick').forEach((btn) => {
    btn.addEventListener('click', () => {
      picked = btn.dataset.user;
      document.querySelectorAll('.gate-pick').forEach((b) => b.classList.toggle('picked', b === btn));
      login(form.hidden ? null : input.value.trim());
    });
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (picked && input.value.trim()) login(input.value.trim());
  });
}

function onUnauthorized() {
  stopCalls();
  try { S.socket?.disconnect(); } catch { /* nada */ }
  clearToken();
  showGate();
}

function applyMe(me) {
  S.me = me.me;
  S.other = { ...S.other, ...me.other };
  $('other-name').textContent = S.other.name || cap(S.other.id);
  if (me.myAvatarVersion !== undefined) avatars[S.me] = me.myAvatarVersion;
  if (me.other?.avatarVersion !== undefined) avatars[S.other.id] = me.other.avatarVersion;
  $('other-avatar').src = avatarOf(S.other.id);
  renderStatus();
}

// ================= viewport / teclado =================
function setupViewport() {
  const vv = window.visualViewport;
  const apply = () => {
    const wasBottom = S.atBottom;
    const h = vv ? vv.height : window.innerHeight;
    document.documentElement.style.setProperty('--vvh', `${Math.round(h)}px`);
    if (vv && vv.offsetTop) window.scrollTo(0, 0);
    if (wasBottom) requestAnimationFrame(() => scrollToBottom());
  };
  apply();
  (vv || window).addEventListener('resize', apply);
  vv?.addEventListener('scroll', () => { if (vv.offsetTop) window.scrollTo(0, 0); });
}

// ================= fundo =================
function bgUrl(n) {
  return `../assets/img/balloons/balloon-${String(n).padStart(2, '0')}.jpg`;
}
function applyBg(n = store.get('bg', BG_DEFAULT)) {
  $('chat-bg').style.backgroundImage = `url("${bgUrl(n)}")`;
}
async function chooseBg() {
  let n = store.get('bg', BG_DEFAULT);
  const show = () => {
    const img = $('bg-prev');
    if (img) img.src = bgUrl(n);
    $('bg-num') && ($('bg-num').textContent = `${n} de ${BG_COUNT}`);
    applyBg(n);
  };
  const step = (d) => () => { n = ((n - 1 + d + BG_COUNT) % BG_COUNT) + 1; show(); return false; };
  const p = modal(
    `<h2>Fundo da conversa</h2>
     <img id="bg-prev" alt="" style="width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:12px;background:#000">
     <p id="bg-num" style="text-align:center;margin:6px 0 0"></p>`,
    [
      { label: '‹', onClick: step(-1) },
      { label: '›', onClick: step(1) },
      { label: '🎲', onClick: () => { n = 1 + Math.floor(Math.random() * BG_COUNT); show(); return false; } },
      { label: 'Usar esta', value: 'ok', primary: true },
    ],
  );
  show();
  const r = await p;
  if (r === 'ok') {
    store.set('bg', n);
    toast('Fundo trocado 🎈');
  } else applyBg();
}

// ================= socket =================
async function connectSocket() {
  if (!window.io) {
    try {
      await loadScript(`${API_URL}/socket.io/socket.io.js`);
    } catch {
      setConnBanner(true);
      setTimeout(connectSocket, 5000);
      return;
    }
  }
  const s = window.io(API_URL + '/chat', { auth: { token: S.token }, transports: ['websocket', 'polling'] });
  S.socket = s;

  s.on('connect', onConnect);
  s.on('disconnect', () => { S.connected = false; setConnBanner(true); stopTypingLocal(); });
  s.on('connect_error', () => { S.connected = false; setConnBanner(true); });
  s.on('auth:error', onUnauthorized);

  s.on('message:new', (m) => upsert(m));
  s.on('message:status', onStatus);
  s.on('message:failed', onFailed);
  s.on('profile', (p) => {
    avatars[p.user] = p.avatarVersion;
    if (p.user === S.other.id) {
      $('other-avatar').src = avatarOf(p.user);
      S.calls?.setAvatar(new URL(avatarOf(p.user), location.href).href);
    }
    const cached = store.get('me');
    if (cached) {
      if (p.user === cached.me) cached.myAvatarVersion = p.avatarVersion;
      else if (cached.other) cached.other.avatarVersion = p.avatarVersion;
      store.set('me', cached);
    }
  });
  s.on('presence', (p) => {
    if (p.user !== S.other.id) return;
    S.other.online = !!p.online;
    if (p.lastSeenAt) S.other.lastSeenAt = p.lastSeenAt;
    if (!p.online) S.otherTyping = false;
    renderStatus();
  });
  s.on('typing', (t) => {
    if (t.user === S.me) return;
    S.otherTyping = !!t.on;
    clearTimeout(S.otherTypingTimer);
    if (t.on) S.otherTypingTimer = setTimeout(() => { S.otherTyping = false; renderStatus(); }, 6000);
    renderStatus();
  });
  s.on('location:update', (d) => liveMap?.onRemote(d));
}

async function onConnect() {
  S.connected = true;
  setConnBanner(false);
  const first = !S.everConnected;
  S.everConnected = true;
  flushOutbox();
  if (!first) {
    // pega o que chegou enquanto estava fora
    try {
      await syncLatest();
      const me = await api('/chat/me');
      applyMe(me);
      store.set('me', me);
    } catch { /* tenta de novo na próxima */ }
  }
  maybeMarkRead();
}

let connTimer = null;
function setConnBanner(show) {
  clearTimeout(connTimer);
  const el = $('conn-banner');
  if (!show) { el.hidden = true; return; }
  // só mostra se demorar (evita piscar ao abrir)
  connTimer = setTimeout(() => {
    if (S.connected) return;
    el.textContent = navigator.onLine === false ? 'sem internet — as mensagens vão quando voltar' : 'conectando…';
    el.hidden = false;
  }, 1500);
}

function onStatus({ ids, deliveredAt, readAt }) {
  for (const id of ids || []) {
    const cid = S.idToCid.get(id);
    const m = cid && S.byCid.get(cid);
    if (!m) continue;
    if (deliveredAt && !m.deliveredAt) m.deliveredAt = deliveredAt;
    if (readAt) m.readAt = readAt;
    updateTicks(cid);
  }
  saveCacheSoon();
}

// ================= header =================
function renderStatus() {
  const el = $('other-status');
  let txt = '';
  let cls = '';
  if (S.otherTyping) { txt = 'digitando…'; cls = 'typing'; }
  else if (S.other.online) { txt = 'online'; cls = 'online'; }
  else if (S.other.lastSeenAt) txt = lastSeen(S.other.lastSeenAt);
  el.textContent = txt || ' ';
  el.className = 'who-status ' + cls;
}

// ================= mensagens: dados =================
function addMsg(m) {
  S.byCid.set(m.clientId, m);
  if (m.id) {
    S.idToCid.set(m.id, m.clientId);
    if (!S.oldestAt || Date.parse(m.createdAt) < Date.parse(S.oldestAt)) S.oldestAt = m.createdAt;
  }
}

// mensagem nova ou atualização (casa por clientId, que vale pra otimista e servidor)
function upsert(sm, { live = true } = {}) {
  if (!sm || !sm.clientId) return;
  const cur = S.byCid.get(sm.clientId);
  if (cur) {
    const L0 = S.local.get(sm.clientId);
    const changed = L0?.state || Object.keys(sm).some((k) => JSON.stringify(cur[k]) !== JSON.stringify(sm[k]));
    if (!changed) return;
    Object.assign(cur, sm);
    if (sm.id) S.idToCid.set(sm.id, sm.clientId);
    const L = S.local.get(sm.clientId);
    if (L && sm.id) { L.state = null; L.error = null; }
    removeFromOutbox(sm.clientId);
    repaint(sm.clientId);
  } else {
    addMsg(sm);
    if (live) appendRow(sm.clientId);
    else insertSorted(sm.clientId);
    if (!isMine(sm) && !S.atBottom) updateToBottom();
  }
  maybeMarkRead();
  updateTitle();
  saveCacheSoon();
}

// mescla a página mais recente (abertura e reconexão)
let latestReq = null;
async function syncLatest() {
  let r;
  try {
    const pending = latestReq;
    latestReq = null;
    r = await (pending || api(`/chat/messages?limit=${PAGE}`));
  } catch {
    return;
  }
  const msgs = r.messages || [];
  const knownServer = S.order.map((c) => S.byCid.get(c)).filter((m) => m.id);
  const newestKnown = knownServer.length ? Date.parse(knownServer[knownServer.length - 1].createdAt) : 0;
  const overlap = msgs.some((m) => S.byCid.has(m.clientId));
  const gap = knownServer.length && !overlap && r.hasMore && msgs.length && Date.parse(msgs[0].createdAt) > newestKnown;
  if (!knownServer.length || gap) {
    renderInitial(msgs, false);
    S.hasMore = r.hasMore;
    renderOutbox();
  } else {
    for (const m of msgs) {
      if (S.byCid.has(m.clientId)) upsert(m);
      else upsert(m, { live: false });
    }
    if (!r.hasMore) S.hasMore = false;
  }
  $('history-end').hidden = S.hasMore;
  updateTitle();
  saveCacheSoon();
  fillIfShort();
}

async function loadOlder() {
  if (S.loadingOlder || !S.hasMore || !S.oldestAt) return false;
  S.loadingOlder = true;
  try {
    const r = await api(`/chat/messages?before=${encodeURIComponent(S.oldestAt)}&limit=${PAGE}`);
    const fresh = (r.messages || []).filter((m) => !S.byCid.has(m.clientId));
    prependMsgs(fresh);
    S.hasMore = !!r.hasMore;
    $('history-end').hidden = S.hasMore;
    return fresh.length > 0;
  } catch {
    return false;
  } finally {
    S.loadingOlder = false;
  }
}

function fillIfShort() {
  const sc = scroller();
  if (S.hasMore && sc.scrollHeight <= sc.clientHeight + 50) loadOlder().then((ok) => ok && fillIfShort());
}

// ================= mensagens: DOM =================
function showSkeleton(on) {
  const l = list();
  l.querySelectorAll('.skel').forEach((e) => e.remove());
  if (!on) return;
  const widths = [55, 40, 70, 35, 60, 45, 52];
  l.insertAdjacentHTML('afterbegin', widths.map((w, i) => `<div class="skel${i % 3 === 1 ? ' r' : ''}" style="width:${w}%"></div>`).join(''));
}

function clearList() {
  for (const L of S.local.values()) {
    if (L.blobUrl && !L.state) { URL.revokeObjectURL(L.blobUrl); L.blobUrl = null; }
  }
  S.byCid.clear();
  S.idToCid.clear();
  S.rows.clear();
  S.order = [];
  S.oldestAt = null;
  list().innerHTML = '';
}

function renderInitial(msgs, fromCache) {
  // mantém otimistas que ainda estão subindo
  const keep = S.order.filter((c) => S.local.get(c)?.state).map((c) => S.byCid.get(c));
  clearList();
  const frag = document.createDocumentFragment();
  for (const m of [...msgs, ...keep]) {
    if (S.byCid.has(m.clientId)) continue;
    addMsg(m);
    S.order.push(m.clientId);
    frag.append(createRow(m));
  }
  showSkeleton(false);
  list().append(frag);
  const imgs = list().querySelectorAll('img[loading="lazy"]');
  const newest = imgs[imgs.length - 1];
  if (newest) { newest.loading = 'eager'; newest.fetchPriority = 'high'; }
  rebuildDecor();
  hydrate(list());
  if (fromCache) S.hasMore = true;
  scrollToBottom();
  updateTitle();
}

function prependMsgs(msgs) {
  if (!msgs.length) return;
  const sc = scroller();
  const fromBottom = sc.scrollHeight - sc.scrollTop;
  const frag = document.createDocumentFragment();
  const cids = [];
  for (const m of msgs) {
    addMsg(m);
    cids.push(m.clientId);
    frag.append(createRow(m));
  }
  S.order = cids.concat(S.order);
  list().prepend(frag);
  rebuildDecor();
  hydrate(list());
  sc.scrollTop = sc.scrollHeight - fromBottom; // não pula
}

function appendRow(cid) {
  const m = S.byCid.get(cid);
  const lastCid = S.order[S.order.length - 1];
  const prev = lastCid && S.byCid.get(lastCid);
  const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
  if (newDay) list().append(sepEl(m.createdAt));
  const row = createRow(m);
  row.classList.toggle('first', newDay || prev.author !== m.author);
  list().append(row);
  S.order.push(cid);
  hydrate(row);
  showSkeleton(false);
  if (isMine(m) || S.atBottom) { scrollToBottom(); trimOld(); }
}

function insertSorted(cid) {
  const m = S.byCid.get(cid);
  const t = Date.parse(m.createdAt);
  let i = S.order.length - 1;
  // pula as pendentes do fim e as mais novas que ela
  while (i >= 0) {
    const o = S.byCid.get(S.order[i]);
    if (o.id && Date.parse(o.createdAt) <= t) break;
    i--;
  }
  if (i === S.order.length - 1) return appendRow(cid);
  const row = createRow(m);
  const before = S.rows.get(S.order[i + 1]);
  list().insertBefore(row, before);
  S.order.splice(i + 1, 0, cid);
  rebuildDecor();
  hydrate(row);
  if (S.atBottom) scrollToBottom();
}

function sepEl(date) {
  const d = document.createElement('div');
  d.className = 'day-sep';
  d.dataset.day = dayKey(date);
  d.textContent = dayLabel(date);
  return d;
}

// recalcula separadores de dia e o "primeiro da sequência"
function rebuildDecor() {
  const l = list();
  l.querySelectorAll('.day-sep').forEach((e) => e.remove());
  let prev = null;
  for (const cid of S.order) {
    const m = S.byCid.get(cid);
    const row = S.rows.get(cid);
    if (!row) continue;
    const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
    if (newDay) l.insertBefore(sepEl(m.createdAt), row);
    row.classList.toggle('first', newDay || prev.author !== m.author);
    prev = m;
  }
  markStuckSeps();
}

function createRow(m) {
  const row = document.createElement('div');
  row.dataset.cid = m.clientId;
  paintRow(row, m);
  S.rows.set(m.clientId, row);
  return row;
}

function paintRow(row, m) {
  const first = row.classList.contains('first');
  const hasReact = m.reactions && Object.values(m.reactions).some(Boolean) && !m.deletedAt;
  row.className = 'row' + (isMine(m) ? ' mine' : '') + (first ? ' first' : '') + (hasReact ? ' has-react' : '') + (isCallLog(m) ? ' call-row' : '');
  row.innerHTML = `<span class="swipe-icon">↩️</span>${bubbleHtml(m)}`;
  // miniatura borrada de fundo: pelo style do elemento, nunca montando CSS em string
  const ph = row.querySelector('.media.has-ph');
  if (ph) ph.style.backgroundImage = 'url(' + JSON.stringify(m.mediaThumb) + ')';
}

function repaint(cid) {
  const row = S.rows.get(cid);
  const m = S.byCid.get(cid);
  if (!row || !m) return;
  const stick = S.atBottom;
  paintRow(row, m);
  hydrate(row);
  if (stick) scrollToBottom(); // a bolha pode ter mudado de altura
}

function updateTicks(cid) {
  const row = S.rows.get(cid);
  const m = S.byCid.get(cid);
  const t = row?.querySelector('.ticks');
  if (t && m) t.outerHTML = ticksHtml(m);
}

// ================= HTML das bolhas =================
function ticksHtml(m) {
  const L = S.local.get(m.clientId);
  if (L?.state === 'failed') return '<span class="ticks pending">⚠</span>';
  if (!m.id || L?.state) return '<span class="ticks pending">🕓</span>';
  if (m.readAt) return '<span class="ticks read">✓✓</span>';
  if (m.deliveredAt) return '<span class="ticks delivered">✓✓</span>';
  return '<span class="ticks">✓</span>';
}

function metaHtml(m, extra = '') {
  return `<span class="meta${extra}">${fmtTime(m.createdAt)}${isMine(m) ? ticksHtml(m) : ''}</span>`;
}
const spacer = (m) => `<span class="meta-space${isMine(m) ? ' mine' : ''}"></span>`;

function snippet(m) {
  if (!m) return 'mensagem';
  if (m.deletedAt) return '🚫 mensagem apagada';
  switch (m.type) {
    case 'image': return '📷 Foto' + (m.text ? ` · ${m.text}` : '');
    case 'video': return '🎥 Vídeo' + (m.text ? ` · ${m.text}` : '');
    case 'audio': return `🎤 Áudio${m.mediaDuration ? ` (${fmtDur(m.mediaDuration)})` : ''}`;
    case 'location': return '📍 Localização';
    default: return m.text || '';
  }
}

function quoteHtml(m) {
  if (!m.replyToId) return '';
  const cid = S.idToCid.get(m.replyToId);
  const o = cid && S.byCid.get(cid);
  return `<div class="quote" data-act="quote" data-id="${esc(m.replyToId)}">
    <div class="quote-name">${o ? esc(nameOf(o.author)) : '↩︎'}</div>
    <div class="quote-text">${esc(o ? snippet(o) : 'mensagem anterior')}</div></div>`;
}

function isExpired(m) {
  if (!['image', 'video', 'audio'].includes(m.type)) return false;
  if (S.local.get(m.clientId)?.blobUrl && !m.id) return false;
  return !!(m.mediaExpired || (m.id && S.expired.has(m.id)) || (m.mediaExpiresAt && Date.parse(m.mediaExpiresAt) <= Date.now()));
}

function failLine(m) {
  const L = S.local.get(m.clientId);
  if (L?.state !== 'failed') return '';
  const why = L.error ? ` (${esc(L.error)})` : '';
  return `<span class="fail-line" data-act="retry">⚠ Falha no envio${why} · tocar para tentar de novo</span>`;
}

// histórico de chamada gravado pelo servidor (clientId call-<id>): vira um aviso centralizado
const isCallLog = (m) => m.type === 'text' && !m.deletedAt && /^call-/.test(m.clientId || '') && /^(📞|🎥)/u.test(m.text || '');
function callLogHtml(m) {
  const video = m.text.startsWith('🎥');
  const missed = /perdida|recusada|não atendida/.test(m.text);
  const who = isMine(m) ? 'você ligou' : `${esc(nameOf(m.author))} ligou`;
  return `<button type="button" class="call-log${missed ? ' missed' : ''}" data-act="callback" data-kind="${video ? 'video' : 'voz'}" aria-label="${esc(m.text)} — tocar para ligar de volta">`
    + `<span class="call-log-text">${esc(m.text)}</span><span class="call-log-sub">${who} · ${fmtTime(m.createdAt)} · ligar de volta</span></button>`;
}

function bubbleHtml(m) {
  if (isCallLog(m)) return callLogHtml(m);
  if (m.deletedAt) {
    return `<div class="bubble deleted"><div class="text">🚫 mensagem apagada${spacer(m)}</div>${metaHtml(m)}</div>`;
  }
  const react = m.reactions ? Object.values(m.reactions).filter(Boolean) : [];
  const reactHtml = react.length ? `<div class="reactions" data-act="react-info">${react.map((r) => esc(r)).join('')}</div>` : '';
  const quote = quoteHtml(m);
  let body;
  let cls = '';
  switch (m.type) {
    case 'image':
    case 'video': {
      const caption = m.text ? `<div class="text caption">${linkify(esc(m.text))}${spacer(m)}</div>` : '';
      if (!caption) cls = ' media-only';
      body = mediaHtml(m, !caption) + expBadgeHtml(m) + caption + (caption ? metaHtml(m) : '');
      break;
    }
    case 'audio':
      body = audioHtml(m) + expBadgeHtml(m) + metaHtml(m);
      cls = ' audio-b';
      break;
    case 'location':
      body = locHtml(m) + metaHtml(m);
      break;
    default: {
      const big = isBigEmoji(m.text);
      body = `<div class="text${big ? ' big-emoji' : ''}">${linkify(esc(m.text))}${spacer(m)}</div>${metaHtml(m)}`;
    }
  }
  return `<div class="bubble${cls}">${quote}${body}${failLine(m)}${reactHtml}</div>`;
}

function ratioOf(m) {
  let r = m.mediaWidth && m.mediaHeight ? m.mediaWidth / m.mediaHeight : 4 / 3;
  return Math.min(1.8, Math.max(0.75, r)); // retrato no máx. 3:4, como no WhatsApp
}

function mediaHtml(m, metaInside) {
  const L = S.local.get(m.clientId);
  const ar = ratioOf(m);
  const meta = metaInside ? metaHtml(m, ' on-media') : '';
  if (isExpired(m)) {
    return `<div class="media expired" style="aspect-ratio:${ar}">
      ${m.mediaThumb ? `<img class="thumb-blur" src="${esc(m.mediaThumb)}" alt="">` : ''}
      <div class="expired-label">${m.type === 'video' ? '🎥 vídeo expirou' : '📷 foto expirou'}</div>${meta}</div>`;
  }
  const src = L?.blobUrl || (m.id ? mediaUrl(m.id) : m.mediaThumb || '');
  let inner;
  if (m.type === 'image') {
    inner = src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : '';
  } else {
    inner = `<video src="${esc(src)}${L?.blobUrl ? '' : '#t=0.1'}" preload="${m.mediaThumb && !L?.blobUrl ? 'none' : 'metadata'}" muted playsinline ${m.mediaThumb ? `poster="${esc(m.mediaThumb)}"` : ''}></video>
      <div class="play">▶</div>${m.mediaDuration ? `<div class="dur">🎥 ${fmtDur(m.mediaDuration)}</div>` : ''}`;
  }
  // a miniatura de fundo entra pelo paintRow() (el.style), não aqui
  const ph = typeof m.mediaThumb === 'string' && m.mediaThumb.startsWith('data:image/');
  return `<div class="media${ph ? ' has-ph' : ''}" data-act="open" style="aspect-ratio:${ar}">${inner}${uploadOverlay(m)}${meta}</div>`;
}

function uploadOverlay(m) {
  const L = S.local.get(m.clientId);
  if (!L?.state || !L.file) return '';
  if (L.state === 'failed') {
    return `<div class="up-overlay" data-act="retry"><div class="up-pct">⟳</div><div class="up-fail">Falha no envio · tocar para tentar de novo</div></div>`;
  }
  return `<div class="up-overlay"><div class="up-pct">${L.pct != null ? L.pct + '%' : '…'}</div>
    <div class="up-bar"><i style="width:${L.pct || 0}%"></i></div><div class="up-info">${esc(L.info || 'preparando…')}</div></div>`;
}

function expBadgeHtml(m) {
  if (!m.id || !m.mediaExpiresAt || isExpired(m) || S.local.get(m.clientId)?.state) return '';
  const info = expiryInfo(m.mediaExpiresAt);
  if (!info || info.expired) return '';
  return `<div class="exp-badge${info.urgent ? ' urgent' : ''}" data-exp="${esc(m.mediaExpiresAt)}">
    <span class="when">${info.text}</span> · <a class="dl" data-act="dl" href="${esc(mediaUrl(m.id, true))}" download>⬇ baixar</a></div>`;
}

function audioHtml(m) {
  if (isExpired(m)) return `<div class="audio-expired">🎤 áudio expirou</div>`;
  const L = S.local.get(m.clientId);
  const up = L?.state === 'uploading' ? ` · enviando ${L.pct || 0}%` : L?.state === 'failed' ? '' : '';
  const playing = S.playing === m.clientId && !audioEl.paused;
  return `<div class="audio">
    <button class="audio-play" type="button" data-act="audio" aria-label="Tocar">${playing ? '❚❚' : '▶'}</button>
    <div class="audio-track"><div class="audio-bar" data-act="seek"><i></i></div>
    <div class="audio-time">🎤 ${fmtDur(m.mediaDuration || 0)}${up}</div></div></div>`;
}

function locHtml(m) {
  const lat = Number(m.lat);
  const lng = Number(m.lng);
  const q = `${lat},${lng}`;
  return `<div class="loc"><div class="loc-map" data-act="maps" data-lat="${lat}" data-lng="${lng}"></div>
    <a class="loc-open" href="https://www.google.com/maps?q=${q}" target="_blank" rel="noopener">📍 Abrir no Maps</a></div>`;
}

// mapinhas só montam quando aparecem na tela
const mapObserver = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    mapObserver.unobserve(e.target);
    mountStaticMap(e.target, Number(e.target.dataset.lat), Number(e.target.dataset.lng));
  }
}, { rootMargin: '200px' });

function hydrate(root) {
  root.querySelectorAll('.loc-map:not([data-mounted])').forEach((el) => mapObserver.observe(el));
}

// no máximo ~MAX_ROWS bolhas no DOM: quando está no fim e a lista passou do
// limite (de tanto rolar pra cima), solta as mais antigas; rolar pra cima de
// novo busca da API como sempre.
const MAX_ROWS = 200;
function trimOld() {
  if (S.order.length <= MAX_ROWS + PAGE || !S.atBottom) return;
  const gone = S.order.slice(0, S.order.length - MAX_ROWS).filter((c) => !S.local.get(c)?.state);
  if (!gone.length) return;
  const goneSet = new Set(gone);
  for (const c of gone) {
    const m = S.byCid.get(c);
    S.rows.get(c)?.remove();
    S.rows.delete(c);
    S.byCid.delete(c);
    if (m?.id) S.idToCid.delete(m.id);
  }
  S.order = S.order.filter((c) => !goneSet.has(c));
  S.oldestAt = null;
  for (const c of S.order) {
    const m = S.byCid.get(c);
    if (m?.id && (!S.oldestAt || Date.parse(m.createdAt) < Date.parse(S.oldestAt))) S.oldestAt = m.createdAt;
  }
  S.hasMore = true;
  $('history-end').hidden = true;
  rebuildDecor();
  scrollToBottom();
}

// ================= rolagem =================
function scrollToBottom(smooth = false) {
  const sc = scroller();
  sc.scrollTo({ top: sc.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  S.atBottom = true;
  updateToBottom();
}

function onScroll() {
  const sc = scroller();
  const was = S.atBottom;
  S.atBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
  if (S.atBottom !== was) updateToBottom();
  if (S.atBottom) { maybeMarkRead(); trimOld(); }
  if (sc.scrollTop < 500) loadOlder();
  markStuckSeps();
}

// separadores de dia grudados no topo: só o do dia à vista aparece (os de
// dias anteriores ficavam empilhados por baixo, aparecendo pelas bordas)
let sepRaf = 0;
function markStuckSeps() {
  if (sepRaf) return;
  sepRaf = requestAnimationFrame(() => {
    sepRaf = 0;
    const seps = [...list().querySelectorAll('.day-sep')];
    const r = seps.map((e) => e.getBoundingClientRect());
    // um separador coberto pelo do dia seguinte (os dois grudados no topo) some
    seps.forEach((e, i) => e.classList.toggle('under', i < seps.length - 1 && r[i].bottom > r[i + 1].top + 1));
  });
}

function unreadCount() {
  let n = 0;
  for (const m of S.byCid.values()) if (m.id && m.author !== S.me && !m.readAt && !m.deletedAt) n++;
  return n;
}

function updateToBottom() {
  $('to-bottom').hidden = S.atBottom;
  const n = unreadCount();
  const c = $('to-bottom-count');
  c.hidden = !n;
  c.textContent = n;
}

function updateTitle() {
  const n = unreadCount();
  document.title = n ? `(${n}) Nós 💛` : 'Nós 💛';
  postUnread(n);
  try { n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.(); } catch { /* sem suporte */ }
  if (!S.atBottom) updateToBottom();
}

// marca como lido: aba visível + rolado até o fim
function maybeMarkRead() {
  if (!onScreen() || !S.atBottom || !S.socket?.connected) return;
  if (!$('viewer').hidden || !$('gallery').hidden || !$('live-map').hidden) return;
  let target = null;
  for (let i = S.order.length - 1; i >= 0; i--) {
    const m = S.byCid.get(S.order[i]);
    if (m.author !== S.me && m.id) {
      if (!m.readAt) target = m;
      break;
    }
  }
  if (!target) return;
  // +1 ms: o Postgres guarda microssegundos e o JSON só traz milissegundos
  S.socket.emit('message:read', { upTo: new Date(Date.parse(target.createdAt) + 1).toISOString() });
  const now = new Date().toISOString();
  const t = Date.parse(target.createdAt);
  for (const m of S.byCid.values()) {
    if (m.author !== S.me && m.id && !m.readAt && Date.parse(m.createdAt) <= t) m.readAt = now;
  }
  updateTitle();
  updateToBottom();
}

async function scrollToMsg(id) {
  for (let tries = 0; tries < 8; tries++) {
    const cid = S.idToCid.get(id);
    const row = cid && S.rows.get(cid);
    if (row) {
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      row.classList.remove('flash');
      void row.offsetWidth;
      row.classList.add('flash');
      return;
    }
    if (!S.hasMore || !(await loadOlder())) break;
  }
  toast('Não achei essa mensagem 😕');
}

// ================= cache local =================
let cacheTimer = null;
function saveCacheSoon() {
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => {
    const msgs = S.order.map((c) => S.byCid.get(c)).filter((m) => m.id).slice(-60);
    store.set('cache', msgs);
  }, 800);
}

// ================= envio: outbox =================
const outbox = () => store.get('outbox', []);
function saveOutbox(items) { store.set('outbox', items); }
function addToOutbox(p) {
  const items = outbox().filter((x) => x.clientId !== p.clientId);
  items.push(p);
  saveOutbox(items);
}
function removeFromOutbox(cid) {
  const items = outbox();
  const next = items.filter((x) => x.clientId !== cid);
  if (next.length !== items.length) saveOutbox(next);
}

function msgFromPayload(p) {
  return {
    id: null, clientId: p.clientId, author: S.me, type: p.type || 'text', text: p.text || null,
    replyToId: p.replyToId || null, lat: p.lat ?? null, lng: p.lng ?? null,
    mediaMime: p.media?.mime, mediaSize: p.media?.size, mediaWidth: p.media?.width, mediaHeight: p.media?.height,
    mediaDuration: p.media?.duration, mediaThumb: p.media?.thumb, reactions: {},
    createdAt: p.createdAt || new Date().toISOString(), deliveredAt: null, readAt: null, deletedAt: null,
  };
}

// o que ficou na fila de outra sessão aparece como pendente
function renderOutbox() {
  if (!S.me) return;
  for (const p of outbox()) {
    if (S.byCid.has(p.clientId)) continue;
    const m = msgFromPayload(p);
    S.local.set(p.clientId, { state: 'pending', payload: p });
    addMsg(m);
    appendRow(p.clientId);
  }
}

function queueSend(p) {
  p.createdAt = p.createdAt || new Date().toISOString();
  addToOutbox(p);
  const L = S.local.get(p.clientId) || {};
  L.state = 'pending';
  L.payload = p;
  L.error = null;
  S.local.set(p.clientId, L);
  if (!S.byCid.has(p.clientId)) {
    addMsg(msgFromPayload(p));
    appendRow(p.clientId);
  } else repaint(p.clientId);
  flushOutbox();
}

function flushOutbox() {
  if (!S.socket?.connected) return;
  for (const p of outbox()) emitSend(p);
}

function emitSend(p) {
  if (S.inflight.has(p.clientId)) return;
  S.inflight.add(p.clientId);
  const { createdAt, ...payload } = p;
  S.socket.timeout(15000).emit('message:send', payload, (err, res) => {
    S.inflight.delete(p.clientId);
    if (err) return; // sem resposta: fica na fila e tenta de novo
    if (res?.ok && res.message) {
      removeFromOutbox(p.clientId);
      upsert(res.message);
    } else {
      removeFromOutbox(p.clientId);
      const L = S.local.get(p.clientId) || {};
      L.state = 'failed';
      L.error = res?.error || 'erro';
      S.local.set(p.clientId, L);
      repaint(p.clientId);
    }
  });
}
setInterval(flushOutbox, 10000);

function sendText() {
  const input = $('input');
  const text = input.value.trim();
  if (!text) return;
  queueSend({ clientId: uuid(), type: 'text', text, replyToId: S.replyTo?.id || null });
  input.value = '';
  autosize();
  updateSendBtn();
  clearReply();
  stopTypingLocal();
}

// ================= digitando =================
function onTypingInput() {
  if (!S.socket?.connected) return;
  const now = Date.now();
  if (!S.typingOn || now - S.typingSentAt > 2500) {
    S.socket.emit('typing', { on: true });
    S.typingOn = true;
    S.typingSentAt = now;
  }
  clearTimeout(S.typingTimer);
  S.typingTimer = setTimeout(stopTypingLocal, 3000);
}
function stopTypingLocal() {
  clearTimeout(S.typingTimer);
  if (S.typingOn && S.socket?.connected) S.socket.emit('typing', { on: false });
  S.typingOn = false;
}

// ================= responder =================
function startReply(m) {
  if (!m.id) return toast('Espera a mensagem ser enviada 🕓');
  if (m.deletedAt) return;
  S.replyTo = m;
  $('reply-bar-name').textContent = nameOf(m.author);
  $('reply-bar-text').textContent = snippet(m);
  $('reply-bar').hidden = false;
  $('input').focus();
}
function clearReply() {
  S.replyTo = null;
  $('reply-bar').hidden = true;
}

// ================= mídia: envio =================
function handleFiles(fileList) {
  const files = [...fileList];
  const ok = [];
  const bad = [];
  for (const f of files) {
    const why = rejectReason(f);
    if (why) bad.push(why);
    else ok.push(f);
  }
  if (bad.length) toast(bad.join(' · '), 4500);
  if (ok.length) openPreview(ok);
}

const P = { items: [], idx: 0 };
function openPreview(files) {
  P.items = files.map((f) => ({ file: f, type: classify(f), url: URL.createObjectURL(f) }));
  P.idx = 0;
  $('preview-caption').value = '';
  $('preview').hidden = false;
  renderPreview();
  pushLayer('preview', closePreviewNow);
}
function renderPreview() {
  const it = P.items[P.idx];
  if (!it) return;
  $('preview-title').textContent = P.items.length > 1 ? `${P.items.length} arquivos` : it.type === 'video' ? 'Vídeo' : 'Foto';
  $('preview-main').innerHTML = it.type === 'video'
    ? `<video src="${it.url}" controls playsinline></video>`
    : `<img src="${it.url}" alt="">`;
  $('preview-strip').innerHTML = P.items.length > 1
    ? P.items.map((x, i) => `<div class="pv${i === P.idx ? ' on' : ''}" data-i="${i}">
        ${x.type === 'video' ? `<video src="${x.url}#t=0.1" muted preload="metadata"></video>` : `<img src="${x.url}" alt="">`}
        <button type="button" data-rm="${i}" aria-label="Remover">✕</button></div>`).join('')
    : '';
}
function closePreviewNow(keepUrls = false) {
  $('preview').hidden = true;
  $('preview-main').innerHTML = '';
  $('preview-strip').innerHTML = '';
  if (!keepUrls) P.items.forEach((x) => URL.revokeObjectURL(x.url));
  P.items = [];
}
function sendPreview() {
  const items = P.items.slice();
  const caption = $('preview-caption').value.trim();
  P.items = []; // as URLs passam a ser das bolhas
  closeTop();
  sendFiles(items, caption);
}

function sendFiles(items, caption) {
  const replyToId = S.replyTo?.id || null;
  clearReply();
  const tasks = items.map((it, i) => {
    const cid = uuid();
    const m = {
      id: null, clientId: cid, author: S.me, type: it.type, text: i === 0 && caption ? caption : null,
      replyToId: i === 0 ? replyToId : null, mediaMime: it.file.type, mediaSize: it.file.size,
      mediaWidth: null, mediaHeight: null, mediaDuration: null, mediaThumb: null, reactions: {},
      createdAt: new Date().toISOString(), deliveredAt: null, readAt: null, deletedAt: null,
    };
    S.local.set(cid, { state: 'uploading', file: it.file, blobUrl: it.url, pct: null, info: 'preparando…', attempts: 0 });
    addMsg(m);
    appendRow(cid);
    return () => limitUpload(() => processUpload(cid));
  });
  return Promise.allSettled(tasks.map((t) => t()));
}

function setUpState(cid, patch, full = false) {
  const L = S.local.get(cid);
  if (!L) return;
  Object.assign(L, patch);
  if (full) return repaint(cid);
  const row = S.rows.get(cid);
  if (!row) return;
  const ov = row.querySelector('.up-overlay');
  if (ov && L.state === 'uploading') {
    ov.querySelector('.up-pct').textContent = L.pct != null ? `${L.pct}%` : '…';
    ov.querySelector('.up-bar i').style.width = `${L.pct || 0}%`;
    ov.querySelector('.up-info').textContent = L.info || '';
  } else {
    const t = row.querySelector('.audio-time');
    if (t) t.textContent = `🎤 ${fmtDur(S.byCid.get(cid).mediaDuration || 0)} · enviando ${L.pct || 0}%`;
    else repaint(cid);
  }
}

async function processUpload(cid) {
  const L = S.local.get(cid);
  const m = S.byCid.get(cid);
  if (!L || !m) return;
  try {
    // 1) preparar (só uma vez)
    if (!L.prepared) {
      if (m.type === 'image') L.prepared = await prepareImage(L.file);
      else if (m.type === 'video') L.prepared = await prepareVideo(L.file);
      else L.prepared = { blob: L.file, mime: L.mime || L.file.type, duration: L.duration };
      const pr = L.prepared;
      Object.assign(m, {
        mediaMime: pr.mime, mediaSize: pr.blob.size, mediaWidth: pr.width ?? null, mediaHeight: pr.height ?? null,
        mediaDuration: pr.duration ?? m.mediaDuration ?? null, mediaThumb: pr.thumb ?? null,
      });
      setUpState(cid, { pct: 0, info: 'enviando…' }, true);
    }
    const pr = L.prepared;
    // 2) subir com retry automático pra erro de rede
    while (!L.key) {
      try {
        const up = await api('/chat/media/upload-url', {
          method: 'POST', body: { clientId: cid, mime: pr.mime, size: pr.blob.size, type: m.type },
        });
        await uploadXHR({
          url: up.uploadUrl, method: up.method, headers: up.headers, body: pr.blob, token: S.token,
          onProgress: (loaded, total, speed) => {
            const pct = Math.min(99, Math.floor((loaded / total) * 100));
            const now = performance.now();
            if (now - (L.lastPaint || 0) < 200 && pct < 99) return;
            L.lastPaint = now;
            const rest = speed > 0 ? (total - loaded) / speed : null;
            const info = [rest != null ? `${fmtDur(rest)} restante` : null, speed ? `${fmtBytes(speed)}/s` : null].filter(Boolean).join(' · ');
            setUpState(cid, { pct, info });
          },
        });
        L.key = up.key;
      } catch (e) {
        const retryable = e.network || e.status === 0 || e.status >= 500 || e.status === 408 || e.status === 429;
        if (retryable && L.attempts < 4) {
          L.attempts++;
          const wait = 1500 * 2 ** (L.attempts - 1);
          setUpState(cid, { info: `sem conexão · tentando de novo em ${Math.round(wait / 1000)} s` });
          await sleep(wait);
          if (!navigator.onLine) await waitOnline();
          continue;
        }
        throw e;
      }
    }
    // 3) mensagem via socket (vai pra outbox: se cair a conexão, reenvia sozinho)
    setUpState(cid, { pct: 100, info: 'quase…' });
    const payload = {
      clientId: cid, type: m.type, text: m.text || undefined, replyToId: m.replyToId || undefined,
      media: {
        key: L.key, mime: pr.mime, size: pr.blob.size, width: m.mediaWidth || undefined,
        height: m.mediaHeight || undefined, duration: m.mediaDuration || undefined, thumb: m.mediaThumb || undefined,
      },
      createdAt: m.createdAt,
    };
    queueSend(payload);
  } catch (e) {
    const reason = e.status === 404 ? 'servidor ainda não aceita mídia' : e.message || 'erro';
    setUpState(cid, { state: 'failed', error: reason }, true);
    throw e;
  }
}

function waitOnline() {
  return new Promise((r) => addEventListener('online', r, { once: true }));
}

// o servidor confirmou mas não conseguiu gravar: a bolha vira "falha no envio"
// e o "tocar para tentar de novo" reenvia como mensagem NOVA (clientId novo)
function onFailed({ clientId, id } = {}) {
  const cid = clientId && S.byCid.has(clientId) ? clientId : id ? S.idToCid.get(id) : null;
  if (!cid) return;
  const m = S.byCid.get(cid);
  const L = S.local.get(cid) || {};
  L.state = 'failed';
  L.error = L.error || 'não foi gravada';
  L.resendNew = true;
  if (!L.payload && m && (m.type === 'text' || m.type === 'location')) {
    L.payload = { clientId: cid, type: m.type, text: m.text || undefined, replyToId: m.replyToId || null, lat: m.lat ?? undefined, lng: m.lng ?? undefined };
  }
  S.local.set(cid, L);
  removeFromOutbox(cid);
  repaint(cid);
}

function retry(cid) {
  const L = S.local.get(cid);
  const m = S.byCid.get(cid);
  if (!L || !m) return;
  if (L.resendNew) {
    if (!L.payload) { toast('Não dá pra reenviar esta — mande de novo 😕'); return; }
    const { createdAt, ...p } = L.payload;
    // a bolha antiga sai e a nova entra no fim, como mensagem nova
    S.local.delete(cid);
    S.byCid.delete(cid);
    if (m.id) S.idToCid.delete(m.id);
    S.rows.get(cid)?.remove();
    S.rows.delete(cid);
    S.order = S.order.filter((c) => c !== cid);
    rebuildDecor();
    saveCacheSoon();
    queueSend({ ...p, clientId: uuid() });
    return;
  }
  if (L.payload && (L.key || !L.file)) {
    queueSend(L.payload);
    return;
  }
  if (L.file) {
    L.attempts = 0;
    setUpState(cid, { state: 'uploading', error: null, info: 'tentando de novo…' }, true);
    limitUpload(() => processUpload(cid)).catch(() => {});
  }
}

// ================= áudio: gravar =================
const R = { active: false };
async function startRecording(e) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    toast('Este navegador não grava áudio 😕');
    return;
  }
  R.active = true;
  R.up = false;
  R.canceled = false;
  R.startX = e.clientX;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    R.active = false;
    toast('Permita o microfone para gravar 🎤');
    return;
  }
  if (R.up) {
    // soltou antes da permissão: não grava
    stream.getTracks().forEach((t) => t.stop());
    R.active = false;
    toast('Segure o 🎤 para gravar');
    return;
  }
  const mime = pickAudioMime();
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  R.rec = rec;
  R.stream = stream;
  R.chunks = [];
  rec.ondataavailable = (ev) => ev.data.size && R.chunks.push(ev.data);
  rec.start(250);
  R.t0 = performance.now();
  $('rec-bar').hidden = false;
  $('rec-hint').textContent = '◀ deslize para cancelar';
  $('rec-hint').classList.remove('cancel');
  $('btn-send').classList.add('recording');
  $('rec-time').textContent = '0:00';
  R.timer = setInterval(() => { $('rec-time').textContent = fmtDur((performance.now() - R.t0) / 1000); }, 250);
  navigator.vibrate?.(30);
}

function moveRecording(e) {
  if (!R.active || !R.rec) return;
  const dx = e.clientX - R.startX;
  const hint = $('rec-hint');
  if (dx < -110) {
    R.canceled = true;
    stopRecording();
  } else if (dx < -50) {
    hint.textContent = 'solte para cancelar';
    hint.classList.add('cancel');
  } else {
    hint.textContent = '◀ deslize para cancelar';
    hint.classList.remove('cancel');
  }
}

function stopRecording() {
  R.up = true;
  if (!R.active || !R.rec) return;
  R.active = false;
  const rec = R.rec;
  R.rec = null;
  clearInterval(R.timer);
  $('rec-bar').hidden = true;
  $('btn-send').classList.remove('recording');
  const dur = (performance.now() - R.t0) / 1000;
  const canceled = R.canceled;
  rec.onstop = () => {
    R.stream.getTracks().forEach((t) => t.stop());
    if (canceled) { toast('Áudio cancelado'); return; }
    if (dur < 0.8) { toast('Segure o 🎤 para gravar'); return; }
    const type = (rec.mimeType || 'audio/webm').split(';')[0];
    const blob = new Blob(R.chunks, { type });
    const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
    const file = new File([blob], `audio.${ext}`, { type });
    sendAudio(file, dur);
  };
  rec.stop();
}

function sendAudio(file, duration) {
  const cid = uuid();
  const m = {
    id: null, clientId: cid, author: S.me, type: 'audio', text: null, replyToId: S.replyTo?.id || null,
    mediaMime: file.type, mediaSize: file.size, mediaDuration: duration, reactions: {},
    createdAt: new Date().toISOString(), deliveredAt: null, readAt: null, deletedAt: null,
  };
  clearReply();
  S.local.set(cid, { state: 'uploading', file, blobUrl: URL.createObjectURL(file), pct: 0, attempts: 0, mime: file.type, duration });
  addMsg(m);
  appendRow(cid);
  limitUpload(() => processUpload(cid)).catch(() => {});
}

// ================= áudio: tocar =================
function toggleAudio(cid) {
  const m = S.byCid.get(cid);
  const L = S.local.get(cid);
  if (!m) return;
  if (S.playing === cid) {
    if (audioEl.paused) audioEl.play().catch(() => {});
    else audioEl.pause();
    return;
  }
  const prev = S.playing;
  S.playing = cid;
  audioEl.src = L?.blobUrl || mediaUrl(m.id);
  audioEl.play().catch(() => {});
  if (prev) paintAudio(prev, 0, true);
}
function paintAudio(cid, ratio, stopped = false) {
  const row = S.rows.get(cid);
  const m = S.byCid.get(cid);
  if (!row || !m) return;
  const btn = row.querySelector('.audio-play');
  const bar = row.querySelector('.audio-bar i');
  const time = row.querySelector('.audio-time');
  if (btn) btn.textContent = !stopped && !audioEl.paused ? '❚❚' : '▶';
  if (bar) bar.style.width = `${Math.round(ratio * 100)}%`;
  const dur = m.mediaDuration || (Number.isFinite(audioEl.duration) ? audioEl.duration : 0);
  if (time) time.textContent = `🎤 ${stopped ? fmtDur(dur) : `${fmtDur(audioEl.currentTime)} / ${fmtDur(dur)}`}`;
}
function audioDur() {
  const m = S.byCid.get(S.playing);
  return m?.mediaDuration || (Number.isFinite(audioEl.duration) ? audioEl.duration : 0);
}
audioEl.addEventListener('timeupdate', () => {
  if (!S.playing) return;
  const d = audioDur();
  paintAudio(S.playing, d ? Math.min(1, audioEl.currentTime / d) : 0);
});
audioEl.addEventListener('play', () => S.playing && paintAudio(S.playing, audioDur() ? audioEl.currentTime / audioDur() : 0));
audioEl.addEventListener('pause', () => S.playing && paintAudio(S.playing, audioDur() ? audioEl.currentTime / audioDur() : 0));
audioEl.addEventListener('ended', () => {
  const cid = S.playing;
  S.playing = null;
  if (cid) paintAudio(cid, 0, true);
});
audioEl.addEventListener('error', () => {
  const cid = S.playing;
  const m = cid && S.byCid.get(cid);
  S.playing = null;
  if (m?.id) checkExpired(m);
});

// 410 = expirou no servidor
const checking = new Set();
async function checkExpired(m) {
  if (!m.id || S.expired.has(m.id) || checking.has(m.id)) return;
  checking.add(m.id);
  try {
    const r = await fetch(mediaUrl(m.id), { method: 'GET', headers: { Range: 'bytes=0-0' } });
    if (r.status === 410 || r.status === 404) {
      S.expired.add(m.id);
      repaint(m.clientId);
    }
  } catch { /* sem rede */ } finally {
    checking.delete(m.id);
  }
}

// ================= localização =================
function sendLocation() {
  if (!('geolocation' in navigator)) return toast('Este aparelho não tem localização 😕');
  toast('Pegando sua localização… 📍', 6000);
  navigator.geolocation.getCurrentPosition(
    (p) => {
      $('toast').hidden = true;
      queueSend({ clientId: uuid(), type: 'location', lat: p.coords.latitude, lng: p.coords.longitude, replyToId: S.replyTo?.id || null });
      clearReply();
    },
    (e) => toast(e.code === 1 ? 'Permita a localização para enviar 📍' : 'Não consegui pegar a localização 😕'),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 },
  );
}

// ================= camadas (botão voltar do Android fecha) =================
// Embutido (aba do app): quem guarda o histórico é o site — a aba só conta
// quantas camadas tem abertas (nos:depth) e fecha quando ele manda (nos:pop).
const layers = [];
function pushLayer(name, close) {
  if (EMBED) {
    layers.push({ name, close });
    toParent({ type: 'nos:depth', depth: layers.length });
    return;
  }
  // a camada de cima fechou pelo próprio botão e ainda tem a entrada no histórico: reaproveita
  const top = layers[layers.length - 1];
  if (top?.dead) { layers[layers.length - 1] = { name, close }; history.replaceState({ layer: name }, ''); return; }
  layers.push({ name, close });
  // voltando o histórico agora (trimDead): empilha quando o popstate chegar
  if (skipPops) pendingPushes.push(name);
  else history.pushState({ layer: name }, '');
}
function closeTop() {
  if (!layers.length) return;
  if (!EMBED) { history.back(); return; }
  popLayersTo(layers.length - 1);
  toParent({ type: 'nos:depth', depth: layers.length });
}
function popLayersTo(n) {
  while (layers.length > Math.max(0, n)) layers.pop().close();
  maybeMarkRead();
}
// fora do iframe: camada que fechou pelo próprio botão fica "morta" na pilha (a entrada
// do histórico continua lá) e sai num history.go depois — sem isso o history.back
// assíncrono fechava a camada que abriu logo em seguida (o aviso do menu ⋮)
let skipPops = 0;
const pendingPushes = [];
function trimDead() {
  let n = 0;
  while (layers.length && layers[layers.length - 1].dead) { layers.pop(); n++; }
  if (n) { skipPops++; history.go(-n); }
}
if (!EMBED) {
  addEventListener('popstate', () => {
    if (skipPops) {
      skipPops--;
      if (!skipPops) for (const n of pendingPushes.splice(0)) history.pushState({ layer: n }, '');
      return;
    }
    const l = layers.pop();
    l?.close();
    maybeMarkRead();
    trimDead();
  });
}
// folhas (anexar, menu ⋮, toque longo) e avisos (modal) também são camadas:
// sem isso o voltar do Android saía da aba e a folha ficava aberta lá atrás
function watchLayer(el, dismiss) {
  let entry = null;
  new MutationObserver(() => {
    if (!el.hidden && !entry) {
      pushLayer(el.id, () => { entry = null; if (!el.hidden) dismiss(); });
      entry = layers[layers.length - 1];
    } else if (el.hidden && entry) {
      // fechou pelo próprio botão: tira a camada sem fechar de novo
      const e = entry;
      entry = null;
      e.close = () => {};
      const i = layers.indexOf(e);
      if (i < 0) return;
      if (!EMBED) { e.dead = true; setTimeout(trimDead, 400); return; }
      if (i === layers.length - 1) closeTop();
      else {
        layers.splice(i, 1);
        toParent({ type: 'nos:depth', depth: layers.length });
      }
    }
  }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
}

// ================= visualizador =================
function openViewer(m) {
  if (!m || isExpired(m)) return;
  const L = S.local.get(m.clientId);
  const src = L?.blobUrl || mediaUrl(m.id);
  const stage = $('viewer-stage');
  $('viewer-title').textContent = `${nameOf(m.author)} · ${dayLabel(m.createdAt).toLowerCase()} ${fmtTime(m.createdAt)}`;
  $('viewer-caption').textContent = m.text || '';
  const dl = $('viewer-download');
  dl.href = m.id ? mediaUrl(m.id, true) : src;
  dl.setAttribute('download', '');
  stage.onpointerdown = stage.onpointermove = stage.onpointerup = stage.onpointercancel = null;
  if (m.type === 'video') {
    stage.innerHTML = `<video src="${esc(src)}" controls autoplay playsinline></video>`;
  } else {
    stage.innerHTML = `<img src="${esc(src)}" alt="">`;
    setupZoom(stage, stage.querySelector('img'));
  }
  $('viewer').hidden = false;
  pushLayer('viewer', () => {
    $('viewer').hidden = true;
    stage.innerHTML = '';
  });
}

// pinça / duplo toque / arrastar com zoom
function setupZoom(stage, img) {
  let scale = 1, tx = 0, ty = 0, startDist = 0, startScale = 1, last = null, lastTap = 0;
  const pts = new Map();
  const apply = () => { img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`; };
  stage.onpointerdown = (e) => {
    stage.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      startDist = Math.hypot(a.x - b.x, a.y - b.y);
      startScale = scale;
    } else {
      last = { x: e.clientX, y: e.clientY };
      const now = Date.now();
      if (now - lastTap < 280) {
        scale = scale > 1 ? 1 : 2.5;
        tx = ty = 0;
        apply();
      }
      lastTap = now;
    }
  };
  stage.onpointermove = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      scale = Math.min(5, Math.max(1, (startScale * Math.hypot(a.x - b.x, a.y - b.y)) / (startDist || 1)));
      apply();
    } else if (scale > 1 && last) {
      tx += e.clientX - last.x;
      ty += e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      apply();
    }
  };
  stage.onpointerup = stage.onpointercancel = (e) => {
    pts.delete(e.pointerId);
    if (scale <= 1.02) { scale = 1; tx = ty = 0; apply(); }
    const rest = [...pts.values()][0];
    last = rest ? { ...rest } : null;
  };
}

// ================= galeria =================
function openGallery() {
  $('gallery').hidden = false;
  renderGallery();
  pushLayer('gallery', () => { $('gallery').hidden = true; $('gallery-grid').innerHTML = ''; });
}
function renderGallery() {
  const items = S.order.map((c) => S.byCid.get(c))
    .filter((m) => m.id && (m.type === 'image' || m.type === 'video') && !m.deletedAt && !isExpired(m))
    .reverse();
  $('gallery-grid').innerHTML = items.length
    ? items.map((m) => `<button class="gi" type="button" data-cid="${esc(m.clientId)}">
        ${m.type === 'image'
          ? `<img src="${esc(mediaUrl(m.id))}" alt="" loading="lazy" decoding="async">`
          : `<img src="${esc(m.mediaThumb || '')}" alt="" style="filter:blur(4px)"><span>🎥 ${fmtDur(m.mediaDuration || 0)}</span>`}
      </button>`).join('')
    : '<div class="gallery-empty">Nenhuma foto ou vídeo disponível agora 📷</div>';
  $('gallery-more').hidden = !S.hasMore;
}

// ================= menu de toque longo =================
function openCtx(cid) {
  const m = S.byCid.get(cid);
  const row = S.rows.get(cid);
  if (!m || !row) return;
  navigator.vibrate?.(20);
  const mine = isMine(m);
  const canReact = !!m.id && !m.deletedAt;
  const bar = $('react-bar');
  const myReact = m.reactions?.[S.me];
  bar.hidden = !canReact;
  bar.innerHTML = REACTIONS.map((e) => `<button type="button" data-emoji="${e}" class="${myReact === e ? 'on' : ''}">${e}</button>`).join('');
  const acts = [];
  if (!m.deletedAt && m.id) acts.push(['reply', '↩️ Responder']);
  if (!m.deletedAt && m.text) acts.push(['copy', '📋 Copiar']);
  if (!m.deletedAt && m.id && ['image', 'video', 'audio'].includes(m.type) && !isExpired(m)) acts.push(['download', '⬇ Baixar']);
  if (m.type === 'location' && !m.deletedAt) acts.push(['maps', '📍 Abrir no Maps']);
  if (mine && !m.deletedAt && m.id) acts.push(['delete', '🗑️ Apagar pra todos', 'danger']);
  if (mine && !m.id) acts.push(['cancel', '✕ Cancelar envio', 'danger']);
  $('ctx-actions').innerHTML = acts.map(([a, l, c]) => `<button type="button" data-ctx="${a}" class="${c || ''}">${l}</button>`).join('');
  const sheet = $('ctx-sheet');
  sheet.dataset.cid = cid;
  sheet.hidden = false;
  S.ctxOpenedAt = Date.now();
  // posiciona perto da bolha
  const box = $('ctx-box');
  const r = row.querySelector('.bubble').getBoundingClientRect();
  const H = window.innerHeight;
  box.style.top = box.style.bottom = '';
  const bh = box.offsetHeight;
  if (r.bottom + 8 + bh < H - 10) box.style.top = `${Math.max(10, r.bottom + 8)}px`;
  else if (r.top - 8 - bh > 10) box.style.top = `${r.top - 8 - bh}px`;
  else box.style.top = `${Math.max(10, (H - bh) / 2)}px`;
}
function closeCtx() { $('ctx-sheet').hidden = true; }

async function ctxAction(act, m) {
  closeCtx();
  switch (act) {
    case 'reply': startReply(m); break;
    case 'copy':
      try { await navigator.clipboard.writeText(m.text); toast('Copiado 📋'); } catch { toast('Não deu pra copiar'); }
      break;
    case 'download': downloadMedia(m); break;
    case 'maps': window.open(`https://www.google.com/maps?q=${Number(m.lat)},${Number(m.lng)}`, '_blank', 'noopener'); break;
    case 'delete': {
      const ok = await modal('<h2>Apagar pra todos?</h2><p>A mensagem vira “🚫 mensagem apagada” nos dois celulares.</p>', [
        { label: 'Cancelar', value: false },
        { label: 'Apagar', value: true, primary: true },
      ]);
      if (!ok) return;
      if (!S.socket?.connected) return toast('Sem conexão agora — tenta de novo daqui a pouco');
      const before = m.deletedAt;
      m.deletedAt = new Date().toISOString();
      repaint(m.clientId);
      S.socket.timeout(10000).emit('message:delete', { id: m.id }, (err, res) => {
        if (err || !res?.ok) {
          m.deletedAt = before;
          repaint(m.clientId);
          toast('Não deu pra apagar 😕');
        }
      });
      break;
    }
    case 'cancel': {
      removeFromOutbox(m.clientId);
      const L = S.local.get(m.clientId);
      if (L?.blobUrl) URL.revokeObjectURL(L.blobUrl);
      L && (L.file = null);
      S.local.delete(m.clientId);
      S.byCid.delete(m.clientId);
      S.rows.get(m.clientId)?.remove();
      S.rows.delete(m.clientId);
      S.order = S.order.filter((c) => c !== m.clientId);
      rebuildDecor();
      break;
    }
  }
}

function react(m, emoji) {
  closeCtx();
  if (!S.socket?.connected) return toast('Sem conexão agora');
  const prev = m.reactions?.[S.me] || null;
  const next = prev === emoji ? null : emoji;
  m.reactions = { ...(m.reactions || {}), [S.me]: next };
  repaint(m.clientId);
  S.socket.timeout(8000).emit('message:react', { id: m.id, emoji: next }, (err, res) => {
    if (err || res?.ok === false) {
      m.reactions = { ...(m.reactions || {}), [S.me]: prev };
      repaint(m.clientId);
      toast('Não deu pra reagir agora 😕');
    }
  });
}

function downloadMedia(m) {
  const a = document.createElement('a');
  a.href = mediaUrl(m.id, true);
  a.setAttribute('download', '');
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
}

// ================= banners, avisos, menu =================
function maybeFirstNotice() {
  if (store.get('ttlSeen')) return;
  store.set('ttlSeen', true);
  modal(`<h2>Um aviso rapidinho 💛</h2>
    <p>Fotos, vídeos e áudios ficam <b>7 dias</b> no servidor — baixe o que quiser guardar.</p>
    <p>Depois disso fica só uma miniatura borradinha. As mensagens de texto ficam pra sempre.</p>`,
  [{ label: 'Entendi 💛', value: true, primary: true }]);
}

async function maybeInfoBanner() {
  const el = $('info-banner');
  if (Push.pushSupported() && Notification.permission === 'default' && !store.get('pushDismiss')) {
    el.innerHTML = `<span>🔔 Quer saber quando chegar mensagem?</span>
      <button type="button" id="ib-yes">Ativar</button><button type="button" class="ghost" id="ib-no">agora não</button>`;
    el.hidden = false;
    $('ib-yes').onclick = async () => { el.hidden = true; await turnOnPush(); };
    $('ib-no').onclick = () => { el.hidden = true; store.set('pushDismiss', true); };
    return;
  }
  showInstallBanner();
}

function showInstallBanner() {
  const el = $('info-banner');
  if (!Push.canInstall() || store.get('installDismiss') || !el.hidden) return;
  el.innerHTML = `<span>📲 Instalar o Nós 💛 como app?</span>
    <button type="button" id="ib-inst">Instalar</button><button type="button" class="ghost" id="ib-no2">agora não</button>`;
  el.hidden = false;
  $('ib-inst').onclick = async () => { el.hidden = true; await Push.promptInstall(); };
  $('ib-no2').onclick = () => { el.hidden = true; store.set('installDismiss', true); };
}

function onInstallChange(can) {
  $('menu-install').hidden = !can;
  if (can && S.me) showInstallBanner();
}

async function turnOnPush() {
  try {
    await Push.enablePush();
    toast('Notificações ativadas 🔔');
  } catch (e) {
    toast(e.status === 404 ? 'O servidor ainda não tem notificações 😕' : e.message || 'Não deu pra ativar');
  }
}

async function openMenu() {
  const st = await Push.pushState();
  const btn = $('menu-push');
  btn.dataset.state = st;
  btn.textContent = st === 'on' ? '🔕 Desativar notificações' : st === 'denied' ? '🔔 Notificações bloqueadas' : '🔔 Ativar notificações';
  btn.hidden = st === 'unsupported';
  $('menu-install').hidden = !Push.canInstall();
  $('menu-ios').hidden = !Push.iosSemInstalar();
  $('menu-sheet').hidden = false;
}

async function menuAction(act) {
  $('menu-sheet').hidden = true;
  switch (act) {
    case 'photos': openGallery(); break;
    case 'avatar': $('avatar-file').click(); break;
    case 'bg': chooseBg(); break;
    case 'install': Push.promptInstall(); break;
    case 'ios':
      modal(`<h2>Avisos no iPhone 🔔</h2>
        <p>O iPhone só manda aviso de mensagem com o app na Tela de Início:</p>
        <p>1. No Safari, toque em <b>Compartilhar</b> (o quadrado com a setinha ↑).<br>
        2. Escolha <b>Adicionar à Tela de Início</b> e toque em Adicionar.<br>
        3. Abra pelo ícone novo, entre na Conversa e ative no menu ⋮.</p>
        <p>(precisa do iOS 16.4 ou mais novo)</p>`, [{ label: 'Entendi 💛', value: true, primary: true }]);
      break;
    case 'push': {
      const st = $('menu-push').dataset.state;
      if (st === 'on') { await Push.disablePush(); toast('Notificações desativadas'); }
      else if (st === 'denied') modal('<h2>Notificações bloqueadas</h2><p>No Android: toque no cadeado ao lado do endereço → Notificações → Permitir.<br>No iPhone: Ajustes → Notificações → escolha o app → Permitir Notificações.<br>Depois tente de novo.</p>');
      else turnOnPush();
      break;
    }
    case 'storage': {
      try {
        const r = await api('/chat/storage');
        modal(`<h2>Espaço usado 💾</h2><p><b>${esc(fmtBytes(Number(r.usedBytes) || 0))}</b> em ${Number(r.activeFiles) || 0} ${Number(r.activeFiles) === 1 ? 'mídia que ainda não expirou' : 'mídias que ainda não expiraram'}.</p>
          <p>Cada foto, vídeo ou áudio some do servidor 7 dias depois de enviado.</p>`);
      } catch (e) {
        toast(e.status === 404 ? 'O servidor ainda não informa o espaço' : 'Não consegui ver o espaço agora');
      }
      break;
    }
    case 'logout': {
      const ok = await modal('<h2>Sair deste aparelho?</h2><p>Para entrar de novo, é só escolher quem você é.</p>', [
        { label: 'Cancelar', value: false },
        { label: 'Sair', value: true, primary: true },
      ]);
      if (!ok) return;
      try { await Push.disablePush(); } catch { /* segue */ }
      // revoga o token deste aparelho no servidor (sem esperar muito; erro não impede sair)
      try {
        const ac = new AbortController();
        const t = setTimeout(() => ac.abort(), 5000);
        await fetch(API_URL + '/chat/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + S.token }, signal: ac.signal });
        clearTimeout(t);
      } catch { /* segue */ }
      onUnauthorized();
      break;
    }
  }
}

// ================= foto de perfil =================
// recorta quadrado no centro, 512 px, JPEG — leve pra subir e pra mostrar
async function squareAvatar(file) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 512, 512);
  bmp.close?.();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('falha ao gerar a foto'))), 'image/jpeg', 0.86));
}

async function changeAvatar(file) {
  if (!file || !file.type.startsWith('image/')) return toast('Escolha uma foto');
  toast('Trocando sua foto…');
  try {
    const blob = await squareAvatar(file);
    const up = await api('/chat/avatar/upload-url', { method: 'POST', body: { mime: 'image/jpeg', size: blob.size } });
    await uploadXHR({ url: up.uploadUrl, method: up.method, headers: up.headers, body: blob, token: S.token });
    await api('/chat/avatar', { method: 'POST', body: { key: up.key } });
    toast('Foto de perfil atualizada 💛');
  } catch (e) {
    toast(e?.message ? 'Não deu: ' + e.message : 'Não consegui trocar a foto agora');
  }
}

// ================= composer =================
function autosize() {
  const t = $('input');
  t.style.height = 'auto';
  t.style.height = Math.min(140, t.scrollHeight) + 'px';
}
function hasText() { return $('input').value.trim().length > 0; }
function updateSendBtn() {
  const b = $('btn-send');
  const t = hasText();
  b.textContent = t ? '➤' : '🎤';
  b.setAttribute('aria-label', t ? 'Enviar' : 'Segure para gravar áudio');
}

// ================= eventos =================
function wireUi() {
  $('avatar-file').addEventListener('change', (e) => {
    changeAvatar(e.target.files[0]);
    e.target.value = '';
  });
  const input = $('input');
  input.addEventListener('input', () => { autosize(); updateSendBtn(); if (hasText()) onTypingInput(); else stopTypingLocal(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendText();
    }
  });
  input.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) { e.preventDefault(); handleFiles(files); }
  });

  // botão enviar / segurar pra gravar
  const send = $('btn-send');
  send.addEventListener('pointerdown', (e) => {
    e.preventDefault(); // não tira o foco do campo (teclado continua aberto)
    if (hasText()) return;
    send.setPointerCapture?.(e.pointerId);
    startRecording(e);
  });
  send.addEventListener('pointermove', moveRecording);
  send.addEventListener('pointerup', () => { if (R.active || R.rec) stopRecording(); else R.up = true; });
  send.addEventListener('pointercancel', () => { if (R.rec) { R.canceled = true; stopRecording(); } R.up = true; });
  send.addEventListener('click', () => { if (hasText()) sendText(); });
  send.addEventListener('contextmenu', (e) => e.preventDefault());

  $('reply-cancel').onclick = clearReply;

  // voltar do Android fecha folhas e avisos
  for (const id of ['attach-sheet', 'menu-sheet']) watchLayer($(id), () => { $(id).hidden = true; });
  watchLayer($('ctx-sheet'), closeCtx);
  watchLayer($('modal'), () => $('modal').click()); // = tocar fora: fecha sem escolher

  // anexos
  $('btn-attach').onclick = () => { $('attach-sheet').hidden = false; };
  $('attach-sheet').addEventListener('click', (e) => {
    const b = e.target.closest('[data-attach]');
    $('attach-sheet').hidden = true;
    if (!b) return;
    const a = b.dataset.attach;
    if (a === 'location') return sendLocation();
    $(`file-${a}`).click();
  });
  for (const id of ['file-gallery', 'file-camera', 'file-video']) {
    $(id).addEventListener('change', (e) => {
      if (e.target.files?.length) handleFiles(e.target.files);
      e.target.value = '';
    });
  }

  // menu ⋮
  $('btn-menu').onclick = openMenu;
  $('menu-sheet').addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu]');
    if (!b) { $('menu-sheet').hidden = true; return; }
    menuAction(b.dataset.menu);
  });

  // mapa ao vivo
  liveMap = createLiveMap({
    me: () => S.me, other: () => S.other, avatar: avatarOf, api, socket: () => S.socket,
  });
  $('btn-map').onclick = () => { liveMap.open(); pushLayer('map', () => liveMap.close()); };
  $('map-close').onclick = closeTop;

  // prévia
  $('preview-close').onclick = closeTop;
  $('preview-send').onclick = sendPreview;
  $('preview-caption').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendPreview(); } });
  $('preview-strip').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) {
      const i = Number(rm.dataset.rm);
      URL.revokeObjectURL(P.items[i].url);
      P.items.splice(i, 1);
      if (!P.items.length) return closeTop();
      P.idx = Math.min(P.idx, P.items.length - 1);
      return renderPreview();
    }
    const pv = e.target.closest('[data-i]');
    if (pv) { P.idx = Number(pv.dataset.i); renderPreview(); }
  });

  $('viewer-close').onclick = closeTop;
  $('gallery-close').onclick = closeTop;
  $('gallery-grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cid]');
    if (b) openViewer(S.byCid.get(b.dataset.cid));
  });
  $('gallery-more').onclick = async () => {
    $('gallery-more').disabled = true;
    await loadOlder();
    $('gallery-more').disabled = false;
    renderGallery();
  };

  // rolagem
  scroller().addEventListener('scroll', onScroll, { passive: true });
  $('to-bottom').onclick = () => { scrollToBottom(true); maybeMarkRead(); };

  // lista: delegação de eventos
  const l = list();
  l.addEventListener('click', onListClick);
  l.addEventListener('pointerdown', onPointerDown);
  l.addEventListener('pointermove', onPointerMove);
  l.addEventListener('pointerup', onPointerUp);
  l.addEventListener('pointercancel', resetGesture);
  l.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.row');
    if (!row) return;
    e.preventDefault();
    if (row.classList.contains('call-row')) return;
    if (!G || !G.lpFired) openCtx(row.dataset.cid);
    resetGesture();
    S.suppressUntil = Date.now() + 500;
  });
  // imagem que falhou: pode ter expirado (410)
  l.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName !== 'IMG' && img.tagName !== 'VIDEO') return;
    if (img.classList.contains('thumb-blur')) { img.remove(); return; } // miniatura quebrada: só some
    const row = img.closest('.row');
    const m = row && S.byCid.get(row.dataset.cid);
    if (m?.id && !isExpired(m) && !S.local.get(m.clientId)?.blobUrl) checkExpired(m);
  }, true);

  // menu de toque longo
  $('ctx-sheet').addEventListener('click', (e) => {
    if (Date.now() - S.ctxOpenedAt < 400) return; // o mesmo toque que abriu
    const m = S.byCid.get($('ctx-sheet').dataset.cid);
    const em = e.target.closest('[data-emoji]');
    const ac = e.target.closest('[data-ctx]');
    if (em && m) return react(m, em.dataset.emoji);
    if (ac && m) return ctxAction(ac.dataset.ctx, m);
    closeCtx();
  });

  // arrastar e soltar (PC)
  const chat = $('chat');
  let dragDepth = 0;
  const isFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  chat.addEventListener('dragenter', (e) => { if (!isFiles(e)) return; e.preventDefault(); dragDepth++; $('drop-zone').hidden = false; });
  chat.addEventListener('dragover', (e) => { if (isFiles(e)) e.preventDefault(); });
  chat.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('drop-zone').hidden = true; });
  chat.addEventListener('drop', (e) => {
    if (!isFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    $('drop-zone').hidden = true;
    handleFiles(e.dataTransfer.files);
  });

  document.addEventListener('visibilitychange', () => {
    tellSwVisible();
    if (document.visibilityState === 'visible') {
      maybeMarkRead();
      if (S.socket && !S.socket.connected && navigator.onLine !== false) S.socket.connect();
    } else stopTypingLocal();
  });
  // troca de rede no celular: derruba e reconecta na hora em vez de esperar o timeout
  addEventListener('online', () => { if (S.socket && !S.socket.connected) S.socket.connect(); flushOutbox(); });
  addEventListener('offline', () => {
    if (S.socket?.connected) S.socket.disconnect();
    S.connected = false;
    setConnBanner(true);
  });

  // selos de expiração e "Hoje/Ontem" se atualizam sozinhos
  let today = dayKey(new Date());
  setInterval(() => {
    document.querySelectorAll('.exp-badge[data-exp]').forEach((el) => {
      const info = expiryInfo(el.dataset.exp);
      if (!info || info.expired) {
        const row = el.closest('.row');
        if (row) repaint(row.dataset.cid);
        return;
      }
      el.querySelector('.when').textContent = info.text;
      el.classList.toggle('urgent', info.urgent);
    });
    if (dayKey(new Date()) !== today) { today = dayKey(new Date()); rebuildDecor(); }
    renderStatus();
  }, 60000);

  updateSendBtn();
}

function onListClick(e) {
  if (Date.now() < S.suppressUntil) { e.preventDefault(); return; }
  const actEl = e.target.closest('[data-act]');
  const row = e.target.closest('.row');
  if (!row) return;
  const cid = row.dataset.cid;
  const m = S.byCid.get(cid);
  if (!m) return;
  const act = actEl?.dataset.act;
  switch (act) {
    case 'quote': return scrollToMsg(actEl.dataset.id);
    case 'open': return openViewer(m);
    case 'audio': return toggleAudio(cid);
    case 'seek': {
      if (S.playing !== cid) return toggleAudio(cid);
      const r = actEl.getBoundingClientRect();
      const d = audioDur();
      if (d) audioEl.currentTime = ((e.clientX - r.left) / r.width) * d;
      return;
    }
    case 'retry': return retry(cid);
    case 'callback': return S.calls?.startCall(actEl.dataset.kind === 'video' ? 'video' : 'voz');
    case 'maps': return window.open(`https://www.google.com/maps?q=${Number(m.lat)},${Number(m.lng)}`, '_blank', 'noopener');
    case 'dl': return; // o link baixa sozinho (Content-Disposition)
    default:
      if (S.local.get(cid)?.state === 'failed') retry(cid);
  }
}

// gestos: deslizar pra direita = responder; segurar = menu
let G = null;
function onPointerDown(e) {
  const row = e.target.closest('.row');
  if (!row || (e.pointerType === 'mouse' && e.button !== 0)) return;
  if (row.classList.contains('call-row')) return; // aviso de chamada: sem responder/menu
  G = { row, x: e.clientX, y: e.clientY, dx: 0, swiping: false, lpFired: false, type: e.pointerType };
  G.lp = setTimeout(() => {
    if (!G || G.swiping) return;
    G.lpFired = true;
    S.suppressUntil = Date.now() + 800;
    openCtx(row.dataset.cid);
  }, 480);
}
function onPointerMove(e) {
  if (!G) return;
  const dx = e.clientX - G.x;
  const dy = e.clientY - G.y;
  if (!G.swiping && Math.abs(dy) > 12) return resetGesture();
  if (Math.abs(dx) > 8) clearTimeout(G.lp);
  if (G.type !== 'mouse' && dx > 14 && Math.abs(dy) < 24) {
    G.swiping = true;
    G.dx = Math.min(dx, 90);
    const b = G.row.querySelector('.bubble');
    const icon = G.row.querySelector('.swipe-icon');
    b.style.transition = 'none';
    b.style.transform = `translateX(${G.dx}px)`;
    if (icon) {
      icon.style.opacity = Math.min(1, G.dx / 60);
      icon.style.transform = `translateY(-50%) scale(${0.5 + Math.min(0.5, G.dx / 120)})`;
    }
  }
}
function onPointerUp() {
  if (!G) return;
  if (G.swiping) {
    S.suppressUntil = Date.now() + 400;
    if (G.dx > 60) {
      const m = S.byCid.get(G.row.dataset.cid);
      if (m) startReply(m);
      navigator.vibrate?.(15);
    }
  }
  resetGesture();
}
function resetGesture() {
  if (!G) return;
  clearTimeout(G.lp);
  const b = G.row.querySelector('.bubble');
  const icon = G.row.querySelector('.swipe-icon');
  if (b) { b.style.transition = ''; b.style.transform = ''; }
  if (icon) { icon.style.opacity = ''; icon.style.transform = ''; }
  G = null;
}

// ================= aba Fotos (embed &view=fotos) =================
// Só a galeria, como página: lê o cache do chat (aparece na hora) e a API
// (atualiza quando a aba é mostrada). Sem socket, não marca nada como lido,
// não conta como "olhando a conversa" pras notificações.
const F = { key: '', lastFetch: 0, busy: false };

function bootFotos() {
  setupViewport();
  const token = readToken();
  if (!token) return showGate();
  S.token = token;
  setAuth(token, () => { clearToken(); showGate(); });
  const me = store.get('me');
  if (me) applyMe(me);
  $('gate').hidden = true;
  $('chat').hidden = true;
  $('gallery').hidden = false;
  $('gallery-close').hidden = true;
  document.title = 'Nossas fotos · Nós 💛';

  fotosMerge(store.get('cache', []));
  fotosRender();

  $('gallery-grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cid]');
    if (b) openViewer(S.byCid.get(b.dataset.cid));
  });
  $('gallery-more').onclick = fotosOlder;
  $('viewer-close').onclick = closeTop;
  fotosRefresh(true);
}

// junta mensagens (sem duplicar) mantendo S.order em ordem de envio
function fotosMerge(msgs) {
  let added = false;
  for (const m of msgs || []) {
    if (!m?.clientId || !m.id) continue;
    const cur = S.byCid.get(m.clientId);
    if (cur) { Object.assign(cur, m); continue; }
    addMsg(m);
    S.order.push(m.clientId);
    added = true;
  }
  if (added) S.order.sort((a, b) => Date.parse(S.byCid.get(a).createdAt) - Date.parse(S.byCid.get(b).createdAt));
}

// redesenha só se mudou alguma coisa (trocar de aba não pisca as fotos)
function fotosRender() {
  const key = S.order.filter((c) => {
    const m = S.byCid.get(c);
    return (m.type === 'image' || m.type === 'video') && !m.deletedAt && !isExpired(m);
  }).join(',') + '|' + S.hasMore;
  if (key === F.key) return;
  F.key = key;
  renderGallery();
}

async function fotosRefresh(force = false) {
  if (!S.token || F.busy || (!force && Date.now() - F.lastFetch < 15000)) return fotosRender();
  F.busy = true;
  try {
    const r = await api(`/chat/messages?limit=${PAGE}`);
    F.lastFetch = Date.now();
    fotosMerge(r.messages);
    if (S.order.length <= PAGE) S.hasMore = !!r.hasMore;
  } catch { /* sem rede: fica o que já tem */ }
  F.busy = false;
  fotosRender();
}

async function fotosOlder() {
  if (!S.oldestAt || F.busy) return;
  F.busy = true;
  $('gallery-more').disabled = true;
  try {
    const r = await api(`/chat/messages?before=${encodeURIComponent(S.oldestAt)}&limit=${PAGE}`);
    fotosMerge(r.messages);
    S.hasMore = !!r.hasMore;
  } catch { toast('Sem conexão agora 😕'); }
  F.busy = false;
  $('gallery-more').disabled = false;
  fotosRender();
}

// ================= partida =================
// Antes do lançamento (01/01/2027) o chat não existe pra quem abrir direto:
// volta pro site. Embutido, quem decide é o site (só monta a aba depois).
if (EMBED) {
  if (FOTOS) bootFotos(); else boot();
} else {
  liberado().then((ok) => { if (ok) boot(); else location.replace('/'); });
}
