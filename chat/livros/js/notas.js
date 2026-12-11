// Anotações de UM livro (compositor + lista) e as peças que o feed também usa:
// cartão da nota, lista com UI otimista, comentários, reações, spoiler, foto e visualizador.
import { store } from '../../js/config.js';
import { esc, uuid, fmtBytes, dayLabel, fmtTime } from '../../js/util.js';
import { uploadXHR } from '../../js/media.js';

// ===================== constantes e textos =====================

export const KINDS = {
  nota: { icon: '📝', label: 'Nota', plural: 'Notas', ph: 'O que você pensou neste trecho?' },
  citacao: { icon: '❝', label: 'Citação', plural: 'Citações', ph: 'Copie a frase do jeitinho que está no livro…' },
  destaque: { icon: '🖍️', label: 'Destaque', plural: 'Destaques', ph: 'O trecho que você passaria marca-texto…' },
  pergunta: { icon: '❓', label: 'Pergunta', plural: 'Perguntas', ph: 'Uma pergunta sobre o livro…' },
  // anotações de memória (livro já lido)
  ficou: { icon: '💭', label: 'O que ficou', plural: 'O que ficou', ph: 'O que ficou com você desse livro, mesmo depois de tanto tempo?' },
  personagem: { icon: '🎭', label: 'Personagem favorito', plural: 'Personagens', ph: 'Quem é o seu personagem favorito? E por quê?' },
  conversa: { icon: '💬', label: 'Conversa nossa', plural: 'Conversas', ph: 'O que vocês conversaram sobre ele…' },
};
// compositor: lendo agora (trecho, página) x já lido (memória, página opcional)
const READ_KINDS = ['nota', 'citacao', 'destaque', 'pergunta'];
const MEMO_KINDS = ['ficou', 'citacao', 'personagem', 'conversa', 'nota'];
const MEMO_LABEL = {
  ficou: KINDS.ficou,
  citacao: { icon: '📌', label: 'Citação favorita', ph: 'A frase que nunca saiu da cabeça (a página, se lembrar)…' },
  personagem: KINDS.personagem,
  conversa: KINDS.conversa,
  nota: { icon: '📝', label: 'Livre', ph: 'Qualquer lembrança: onde estava, quem indicou, o que sentiu…' },
};
export const REACTS = ['❤️', '😂', '😮', '😢', '🔥', '👏'];
const NOMES = { bruno: 'Bruno', luana: 'Luana' };
export const nome = (u) => NOMES[u] || String(u || '');
export const pron = (u) => (u === 'luana' ? 'ela' : 'ele');
export const Pron = (u) => (u === 'luana' ? 'Ela' : 'Ele');

const FOTO_MAX_LADO = 1600;
const FOTO_QUALIDADE = 0.82;
const FOTO_MAX_BYTES = 5 * 1024 * 1024;

export const quando = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  return `${dayLabel(d)} · ${fmtTime(d)}`;
};

export const keyOf = (n) => n.clientId || n.id;
const isNet = (e) => !!e && (e.network || e.status === 0);
const errMsg = (e) => (isNet(e) ? 'sem conexão' : (e && e.message) || 'erro');

// ===================== cache local e dedupe =====================

export const cacheKey = (bookId) => `livros.notas.${bookId}`;
export const readCache = (bookId) => store.get(cacheKey(bookId), null);

// tira os campos locais (começam com _) antes de guardar
export const limpa = (n) => {
  const o = {};
  for (const k in n) if (k[0] !== '_') o[k] = n[k];
  return o;
};
export function saveCache(bookId, notes) {
  store.set(cacheKey(bookId), notes.filter((n) => n.id && !n._local).slice(0, 400).map(limpa));
}

// uma requisição só para quem pedir as notas do mesmo livro ao mesmo tempo (lista, juntos, exportar)
const inflight = new Map();
export function fetchBookNotes(ctx, bookId, { fresh = false } = {}) {
  const hit = inflight.get(bookId);
  if (hit && !fresh && Date.now() - hit.t < 1500) return hit.p;
  const p = Promise.resolve(ctx.api(`/books/${bookId}/notes`)).then((r) => {
    const notes = (r && r.notes) || [];
    saveCache(bookId, notes);
    return notes;
  });
  p.catch(() => inflight.delete(bookId));
  inflight.set(bookId, { p, t: Date.now() });
  return p;
}

// ===================== "nova" (vista ou não, controle local) =====================

export function makeSeen(me) {
  const key = `livros.vistas.${me}`;
  let st = store.get(key, null);
  if (!st || !st.since) {
    // primeira vez: o que já existia não é "novo"
    st = { since: new Date().toISOString(), ids: [] };
    store.set(key, st);
  }
  const since = Date.parse(st.since);
  const ids = new Set(st.ids);
  let t = null;
  const save = () => {
    const cur = store.get(key, st);
    const all = new Set([...(cur.ids || []), ...ids]);
    store.set(key, { since: cur.since || st.since, ids: [...all].slice(-3000) });
  };
  return {
    isNew: (n) => !!n.id && n.user !== me && Date.parse(n.createdAt) > since && !ids.has(n.id),
    mark(id) {
      if (!id || ids.has(id)) return;
      ids.add(id);
      clearTimeout(t);
      t = setTimeout(save, 400);
    },
    flush() { clearTimeout(t); save(); },
  };
}

// ===================== spoiler =====================

// borrado só para quem não escreveu, e só se essa pessoa ainda não chegou na página
export function spoilerHidden(n, me, myEntry) {
  if (!n.spoiler || n.user === me) return false;
  if (!myEntry) return true; // não sei onde você está: melhor esconder
  if (myEntry.status === 'lido') return false;
  if (n.page == null) return true;
  return (Number(myEntry.currentPage) || 0) < n.page;
}

// ===================== foto: url, compressão, visualizador =====================

export function photoSrc(ctx, n) {
  if (n._preview) return n._preview;
  if (n._local && n._local.photo) return n._local.photo.url;
  if (n.photoUrl) return n.photoUrl; // (mock / servidor que já devolve a URL)
  return `${ctx.apiUrl}/books/notes/${n.id}/photo?k=${encodeURIComponent(ctx.token || '')}`;
}

const toBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));

// comprime no aparelho: no máx. 1600 px no lado maior, JPEG 0,82
export async function prepararFoto(file) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('isso não é uma foto');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { throw new Error('o navegador não abriu esta foto (HEIC?) — tente JPG ou um print'); }
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    const s = Math.min(1, FOTO_MAX_LADO / Math.max(w0, h0));
    const w = Math.round(w0 * s);
    const h = Math.round(h0 * s);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; // PNG transparente não fica preto no JPEG
    g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    const blob = await toBlob(c, 'image/jpeg', FOTO_QUALIDADE);
    if (!blob) throw new Error('não deu para preparar a foto');
    if (blob.size > FOTO_MAX_BYTES) throw new Error(`a foto ficou com ${fmtBytes(blob.size)} — o limite é 5 MB`);
    return { blob, url: URL.createObjectURL(blob), width: w, height: h, origSize: file.size, origType: file.type, name: file.name };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// tela cheia com pinça, duplo toque e arrastar
export function openViewer(src, legenda = '') {
  const ov = document.createElement('div');
  ov.className = 'nt-viewer';
  ov.innerHTML = `<button class="nt-viewer-x" type="button" aria-label="Fechar">✕</button>
    <div class="nt-viewer-stage"><img alt="${esc(legenda || 'foto do trecho')}" src="${esc(src)}" draggable="false"></div>
    ${legenda ? `<div class="nt-viewer-cap">${esc(legenda)}</div>` : ''}`;
  document.body.append(ov);
  const img = ov.querySelector('img');
  let sc = 1, tx = 0, ty = 0;
  const apply = () => { img.style.transform = `translate(${tx}px, ${ty}px) scale(${sc})`; };
  const pts = new Map();
  let base = null;
  let lastTap = 0;
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  ov.querySelector('.nt-viewer-x').onclick = close;
  // toque simples fora da foto (sem zoom) fecha — esperando para ver se não é um toque duplo
  let closeT = null;
  ov.addEventListener('click', (e) => {
    if (e.target === img || e.target.closest('.nt-viewer-x')) return;
    if (sc !== 1) return;
    clearTimeout(closeT);
    closeT = setTimeout(close, 300);
  });
  const stage = ov.querySelector('.nt-viewer-stage');
  stage.addEventListener('pointerdown', (e) => {
    stage.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = Date.now();
    if (pts.size === 1 && now - lastTap < 280) {
      clearTimeout(closeT);
      if (sc > 1) { sc = 1; tx = 0; ty = 0; } else { sc = 2.5; tx = (innerWidth / 2 - e.clientX) * 1.5; ty = (innerHeight / 2 - e.clientY) * 1.5; }
      img.style.transition = 'transform .2s';
      apply();
      setTimeout(() => (img.style.transition = ''), 220);
    }
    lastTap = now;
    base = snapshot();
  });
  const snapshot = () => {
    const a = [...pts.values()];
    if (a.length >= 2) {
      const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      return { d, sc, tx, ty, cx: (a[0].x + a[1].x) / 2, cy: (a[0].y + a[1].y) / 2 };
    }
    return a.length ? { x: a[0].x, y: a[0].y, tx, ty, sc } : null;
  };
  stage.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const a = [...pts.values()];
    if (a.length >= 2 && base && base.d) {
      const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      sc = Math.min(5, Math.max(1, base.sc * (d / base.d)));
      const cx = (a[0].x + a[1].x) / 2;
      const cy = (a[0].y + a[1].y) / 2;
      tx = base.tx + (cx - base.cx);
      ty = base.ty + (cy - base.cy);
      apply();
    } else if (a.length === 1 && base && base.x != null && sc > 1) {
      tx = base.tx + (a[0].x - base.x);
      ty = base.ty + (a[0].y - base.y);
      apply();
    }
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (sc <= 1.02) { sc = 1; tx = 0; ty = 0; apply(); }
    base = snapshot();
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    sc = Math.min(5, Math.max(1, sc * (e.deltaY < 0 ? 1.15 : 0.87)));
    if (sc === 1) { tx = 0; ty = 0; }
    apply();
  }, { passive: false });
  return close;
}

// ===================== avisos com "desfazer" =====================

export function snack(msg, { action, onAction, ms = 4500 } = {}) {
  document.querySelectorAll('.nt-snack').forEach((el) => el.remove());
  const el = document.createElement('div');
  el.className = 'nt-snack';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  document.body.append(el);
  let done = false;
  const close = () => { if (!done) { done = true; el.classList.add('out'); setTimeout(() => el.remove(), 250); } };
  if (action) el.querySelector('button').onclick = () => { close(); onAction?.(); };
  setTimeout(close, ms);
  return close;
}

export function autoGrow(ta) {
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight + 2, 320) + 'px';
}

// ===================== reconciliação: só mexe no que mudou =====================

// items: [{ key, sig, html: () => string }]
export function reconcile(listEl, items) {
  const existing = new Map();
  for (const el of [...listEl.children]) if (el.dataset.key) existing.set(el.dataset.key, el);
  let prev = null;
  const tpl = document.createElement('template');
  for (const it of items) {
    let el = existing.get(it.key);
    if (el) existing.delete(it.key);
    if (!el || el.dataset.sig !== it.sig) {
      // guarda foco/seleção de um campo que esteja sendo digitado
      let keep = null;
      if (el && el.contains(document.activeElement) && document.activeElement.dataset.keep) {
        const a = document.activeElement;
        keep = { k: a.dataset.keep, s: a.selectionStart, e: a.selectionEnd };
      }
      tpl.innerHTML = it.html().trim();
      const fresh = tpl.content.firstElementChild;
      fresh.dataset.key = it.key;
      fresh.dataset.sig = it.sig;
      if (el) el.replaceWith(fresh);
      el = fresh;
      if (keep) {
        const a = el.querySelector(`[data-keep="${keep.k}"]`);
        if (a) { a.focus({ preventScroll: true }); try { a.setSelectionRange(keep.s, keep.e); } catch { /* */ } }
      }
      el.querySelectorAll('textarea').forEach((ta) => requestAnimationFrame(() => autoGrow(ta)));
    }
    const want = prev ? prev.nextSibling : listEl.firstChild;
    if (el !== want) listEl.insertBefore(el, want);
    prev = el;
  }
  existing.forEach((el) => el.remove());
}

// ===================== NoteList: estado + cartões + ações otimistas =====================

const fmtFalta = (s) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`);

export class NoteList {
  // opts: { ctx, listEl, mode: 'book'|'feed', myEntryFor(bookId), items(notes) -> [{note}|{header}], onChange(), persist() }
  constructor(opts) {
    Object.assign(this, opts);
    this.me = this.ctx.me;
    this.other = this.ctx.other;
    this.notes = new Map();
    this.ui = new Map(); // key -> { revealed, reply, cm, editing, ed }
    this.busy = new Map(); // key -> nº de operações em voo
    this.pendingDel = new Map(); // key -> { note, timer }
    this.seen = makeSeen(this.me);
    this.alive = true;
    this._bind();
  }

  u(key) {
    let s = this.ui.get(key);
    if (!s) { s = {}; this.ui.set(key, s); }
    return s;
  }
  get(key) { return this.notes.get(key); }
  all() { return [...this.notes.values()]; }
  upsert(n) { this.notes.set(keyOf(n), n); }
  serverNotes() { return this.all().filter((n) => n.id && !n._local); }
  hold(key, d) {
    const v = (this.busy.get(key) || 0) + d;
    if (v <= 0) this.busy.delete(key); else this.busy.set(key, v);
  }

  // junta a versão do servidor sem atropelar o que está pendente aqui
  merge(list, { removeMissing = false, since = null } = {}) {
    const seenKeys = new Set();
    for (const s of list) {
      const k = keyOf(s);
      seenKeys.add(k);
      if (this.pendingDel.has(k) || this.busy.has(k)) continue;
      const cur = this.notes.get(k);
      if (cur && cur._local) continue;
      if (cur && cur._preview) s._preview = cur._preview;
      this.notes.set(k, s);
    }
    if (removeMissing) {
      for (const [k, n] of this.notes) {
        if (seenKeys.has(k) || n._local || this.busy.has(k) || !n.id) continue;
        if (since && Date.parse(n.createdAt) < since) continue;
        this.notes.delete(k);
      }
    }
  }

  // --------- desenho ---------

  sigOf(n, st, extra) {
    if (st.editing) return 'edit:' + keyOf(n);
    return JSON.stringify([n.id, n.updatedAt, n.text, n.kind, n.page, n.spoiler, n.hasPhoto, n.reactions, n.comments,
      n._local && [n._local.status, n._local.error], !!n._preview, st.revealed, st.reply, extra]);
  }

  render() {
    if (!this.alive) return;
    const rows = this.items(this.all().filter((n) => !this.pendingDel.has(keyOf(n))));
    const out = rows.map((r) => {
      if (r.header) return { key: 'h:' + r.header, sig: r.header + '|' + (r.sub || ''), html: () => `<h3 class="nt-group">${esc(r.header)}${r.sub ? ` <small>${esc(r.sub)}</small>` : ''}</h3>` };
      if (r.raw) return r.raw;
      const n = r.note;
      const k = keyOf(n);
      const st = this.u(k);
      if (st.isNew == null) st.isNew = this.seen.isNew(n);
      const hidden = spoilerHidden(n, this.me, this.myEntryFor?.(n.bookId)) && !st.revealed;
      const extra = [hidden, st.isNew, this.myEntryFor?.(n.bookId) ? 1 : 0, r.ask ? 1 : 0];
      return { key: k, sig: this.sigOf(n, st, extra), html: () => this.cardHTML(n, st, hidden, r) };
    });
    reconcile(this.listEl, out);
    this._observeSeen();
    this.onRender?.();
  }

  avatar(u, cls = 'nt-av') {
    const src = this.ctx.avatarUrl ? this.ctx.avatarUrl(u) : '';
    return `<img class="${cls}" src="${esc(src)}" alt="${esc(nome(u))}" loading="lazy" decoding="async">`;
  }

  bodyHTML(n) {
    const t = esc(n.text);
    if (n.kind === 'citacao') return `<blockquote class="nt-quote"><span class="nt-q-open" aria-hidden="true">“</span>${t}<span class="nt-q-close" aria-hidden="true">”</span></blockquote>`;
    if (n.kind === 'destaque') return `<p class="nt-text"><mark class="nt-mark">${t}</mark></p>`;
    return `<p class="nt-text">${t}</p>`;
  }

  cardHTML(n, st, hidden, r) {
    const k = keyOf(n);
    if (st.editing) return this.editorHTML(n, st);
    const K = KINDS[n.kind] || KINDS.nota;
    const mine = n.user === this.me;
    const L = n._local;
    const pending = !n.id;
    const book = this.mode === 'feed' && n.book ? `<button type="button" class="nt-book" data-act="book" data-book="${esc(n.book.id)}">
        ${n.book.coverUrl ? `<img src="${esc(n.book.coverUrl.startsWith('/') ? `${this.ctx.apiUrl}${n.book.coverUrl}?k=${encodeURIComponent(this.ctx.token || '')}` : n.book.coverUrl)}" alt="" loading="lazy" decoding="async">` : '<span class="nt-book-ph">📖</span>'}
        <span class="nt-book-t">${esc(n.book.title || 'Livro')}</span><span class="nt-book-go" aria-hidden="true">›</span></button>` : '';
    const ask = r.ask ? `<div class="nt-ask-banner">💭 ${Pron(n.user)} te perguntou…</div>` : '';
    const page = n.page != null ? `<span class="nt-page">pág. ${esc(n.page)}</span>` : '';
    const novo = st.isNew ? '<span class="nt-new">nova</span>' : '';
    const sp = n.spoiler ? '<span class="nt-sp-tag" title="spoiler">spoiler</span>' : '';
    const tools = mine ? `<span class="nt-tools">
        <button type="button" class="nt-ic" data-act="edit" aria-label="Editar" ${pending ? 'disabled' : ''}>✏️</button>
        <button type="button" class="nt-ic" data-act="del" aria-label="Apagar">🗑️</button></span>` : '';
    const body = `<div class="nt-body${hidden ? ' nt-hidden' : ''}" ${hidden ? 'data-act="reveal" role="button" tabindex="0"' : ''}>
        ${this.bodyHTML(n)}
        ${hidden ? `<div class="nt-sp-veil"><b>🙈 Spoiler${n.page != null ? ` da pág. ${esc(n.page)}` : ''}</b><span>toque para ver mesmo assim</span></div>` : ''}
      </div>`;
    const photo = n.hasPhoto || (L && L.photo) ? `<button type="button" class="nt-photo${hidden ? ' nt-hidden' : ''}" data-act="photo" aria-label="Ver foto do trecho">
        <img src="${esc(photoSrc(this.ctx, n))}" alt="foto do trecho" loading="lazy" decoding="async"></button>` : '';
    const up = L ? this.upHTML(n) : '';
    // reações
    const rx = n.reactions || {};
    const rxUsers = Object.keys(rx).filter((u) => rx[u]);
    const chips = rxUsers.map((u) => `<button type="button" class="nt-rx${u === this.me ? ' mine' : ''}" data-act="${u === this.me ? 'unreact' : 'react-open'}" aria-label="${esc(nome(u))} reagiu ${esc(rx[u])}">${esc(rx[u])}${this.avatar(u, 'nt-rx-av')}</button>`).join('');
    const cms = (n.comments || []).map((c) => `<div class="nt-cm${c.user === this.me ? ' mine' : ''}${c._pending ? ' pending' : ''}">
        ${this.avatar(c.user, 'nt-cm-av')}<div class="nt-cm-b"><b>${esc(c.user === this.me ? 'Você' : nome(c.user))}</b><span class="nt-cm-t">${esc(c.text)}</span>
        <small>${c._pending ? 'enviando…' : esc(quando(c.createdAt))}</small></div></div>`).join('');
    const form = st.reply ? `<form class="nt-cm-form" data-form="comment">
        <textarea rows="1" data-keep="cm" data-input="cm" placeholder="${mine ? 'Escreva um comentário…' : `Responder ${pron(n.user) === 'ela' ? 'à' : 'ao'} ${esc(nome(n.user))}…`}" enterkeyhint="send">${esc(st.cm || '')}</textarea>
        <button type="submit" class="nt-send" aria-label="Enviar">➤</button></form>` : '';
    const nCm = (n.comments || []).length;
    return `<article class="nt-card nt-k-${esc(n.kind)}${mine ? ' nt-mine' : ' nt-theirs'}${pending ? ' nt-pending' : ''}${L && L.status === 'failed' ? ' nt-failed' : ''}${r.ask ? ' nt-ask' : ''}${st.isNew ? ' nt-is-new' : ''}">
      ${book}${ask}
      <header class="nt-head">${this.avatar(n.user)}
        <div class="nt-meta"><div class="nt-line1"><b class="nt-who">${esc(mine ? 'Você' : nome(n.user))}</b>
          <span class="nt-kind">${K.icon} ${K.label}</span>${novo}</div>
          <div class="nt-line2">${page}${sp}<span class="nt-time">${pending ? (L && L.status === 'failed' ? 'não enviada' : 'salvando…') : esc(quando(n.createdAt))}</span></div></div>
        ${tools}</header>
      ${body}${photo}${up}
      ${cms ? `<div class="nt-thread">${cms}</div>` : ''}
      ${form}
      <footer class="nt-foot">${chips}
        <button type="button" class="nt-ghost" data-act="react-open" aria-label="Reagir" ${pending ? 'disabled' : ''}>☺<small>+</small></button>
        <button type="button" class="nt-ghost nt-reply-btn" data-act="reply" ${pending ? 'disabled' : ''}>💬 ${nCm ? `${nCm}` : (r.ask ? 'Responder' : 'Comentar')}</button>
      </footer>
    </article>`;
  }

  upHTML(n) {
    const L = n._local;
    if (L.status === 'failed') {
      const pct = Math.round((L.progress || 0) * 100);
      return `<div class="nt-up nt-up-err" role="alert"><div class="nt-up-row"><b>Falha no envio · ${esc(L.error || 'conexão perdida')}</b></div>
        <div class="nt-up-sub">${L.photo && !L.photoKey ? `Pausado em ${pct}% — a foto continua guardada aqui.` : 'Nada se perdeu — o texto e a foto continuam aqui.'}</div>
        <div class="nt-up-acts"><button type="button" class="nt-btn" data-act="retry">↻ Tentar de novo</button>
        <button type="button" class="nt-link" data-act="del">descartar</button></div></div>`;
    }
    if (L.status === 'uploading' || L.status === 'retrying') {
      const pct = Math.round((L.progress || 0) * 100);
      return `<div class="nt-up"><div class="nt-up-bar"><i style="width:${pct}%"></i></div>
        <div class="nt-up-sub" data-up="txt">${L.status === 'retrying' ? `Conexão caiu em ${pct}% — tentando de novo…` : `Enviando foto · ${pct}%`}</div></div>`;
    }
    return '';
  }

  // atualiza só a barra (sem redesenhar o cartão)
  patchUpload(key) {
    const n = this.get(key);
    const el = this.listEl.querySelector(`[data-key="${CSS.escape(key)}"] .nt-up`);
    if (!n || !n._local || !el) return;
    const L = n._local;
    const pct = Math.round((L.progress || 0) * 100);
    const bar = el.querySelector('i');
    if (bar) bar.style.width = pct + '%';
    const txt = el.querySelector('[data-up="txt"]');
    if (txt) {
      let s = `Enviando foto · ${pct}%`;
      if (L.eta != null && pct < 100) s += ` · faltam ${fmtFalta(L.eta)}`;
      if (L.speed) s += ` · ${fmtBytes(L.speed)}/s`;
      if (pct >= 100) s = 'Foto enviada ✓ · salvando a nota…';
      txt.textContent = s;
    }
  }

  editorHTML(n, st) {
    const ed = st.ed;
    const kinds = Object.entries(KINDS).map(([k, K]) => `<button type="button" class="nt-kind-btn nt-k-${k}${ed.kind === k ? ' on' : ''}" data-act="ed-kind" data-kind="${k}" aria-pressed="${ed.kind === k}">${K.icon} ${K.label}</button>`).join('');
    return `<article class="nt-card nt-editing nt-k-${esc(ed.kind)}"><form class="nt-editor" data-form="edit">
      <div class="nt-kinds">${kinds}</div>
      <div class="nt-row"><label class="nt-pg">pág. <input type="number" inputmode="numeric" min="0" data-input="ed-page" value="${esc(ed.page ?? '')}"></label>
      <label class="nt-spoil"><input type="checkbox" data-input="ed-spoiler" ${ed.spoiler ? 'checked' : ''}> 🙈 spoiler</label></div>
      <textarea class="nt-ta" data-keep="ed" data-input="ed-text" rows="3">${esc(ed.text)}</textarea>
      <div class="nt-row nt-end"><button type="button" class="nt-link" data-act="ed-cancel">Cancelar</button>
      <button type="submit" class="nt-btn">Salvar</button></div></form></article>`;
  }

  // --------- eventos (delegação no container) ---------

  _bind() {
    const L = this.listEl;
    this._onClick = (e) => {
      const a = e.target.closest('[data-act]');
      if (!a || !L.contains(a)) return;
      const card = a.closest('[data-key]');
      const key = card && card.dataset.key;
      const act = a.dataset.act;
      if (this._lpFired) { this._lpFired = false; return; }
      this.act(act, key, a, e);
    };
    this._onSubmit = (e) => {
      const f = e.target.closest('[data-form]');
      if (!f) return;
      e.preventDefault();
      const key = f.closest('[data-key]').dataset.key;
      if (f.dataset.form === 'comment') this.comment(key);
      if (f.dataset.form === 'edit') this.saveEdit(key);
    };
    this._onInput = (e) => {
      const t = e.target;
      const card = t.closest('[data-key]');
      if (!card) return;
      const st = this.u(card.dataset.key);
      const w = t.dataset.input;
      if (w === 'cm') { st.cm = t.value; autoGrow(t); }
      if (w === 'ed-text') { st.ed.text = t.value; autoGrow(t); }
      if (w === 'ed-page') st.ed.page = t.value === '' ? null : Number(t.value);
      if (w === 'ed-spoiler') st.ed.spoiler = t.checked;
    };
    this._onKey = (e) => {
      if (e.target.dataset && e.target.dataset.input === 'cm' && e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer: fine)').matches) {
        e.preventDefault();
        this.comment(e.target.closest('[data-key]').dataset.key);
      }
      if (e.key === 'Enter' && e.target.dataset && e.target.dataset.act === 'reveal') this.act('reveal', e.target.closest('[data-key]').dataset.key);
    };
    // toque longo = reações
    let lp = null;
    this._onDown = (e) => {
      if (e.button > 0) return;
      const card = e.target.closest('.nt-card');
      if (!card || card.classList.contains('nt-editing') || e.target.closest('button,a,textarea,input,form,.nt-photo')) return;
      const key = card.parentElement === L ? card.dataset.key : card.closest('[data-key]')?.dataset.key;
      const x = e.clientX, y = e.clientY;
      clearTimeout(lp && lp.t);
      lp = { x, y, t: setTimeout(() => {
        lp = null;
        const n = this.get(key);
        if (!n || !n.id) return;
        this._lpFired = true;
        setTimeout(() => (this._lpFired = false), 600);
        navigator.vibrate?.(12);
        this.openPicker(key, card);
      }, 450) };
    };
    const cancel = (e) => {
      if (!lp) return;
      if (e.type === 'pointermove' && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) < 10) return;
      clearTimeout(lp.t);
      lp = null;
    };
    this._onCancel = cancel;
    this._onCtx = (e) => { if (e.target.closest('.nt-card') && !e.target.closest('textarea,input,img')) e.preventDefault(); };
    L.addEventListener('click', this._onClick);
    L.addEventListener('submit', this._onSubmit);
    L.addEventListener('input', this._onInput);
    L.addEventListener('change', this._onInput);
    L.addEventListener('keydown', this._onKey);
    L.addEventListener('pointerdown', this._onDown);
    L.addEventListener('pointermove', cancel);
    L.addEventListener('pointerup', cancel);
    L.addEventListener('pointercancel', cancel);
    L.addEventListener('scroll', cancel, true);
    L.addEventListener('contextmenu', this._onCtx);
  }

  act(act, key, el) {
    const n = key && this.get(key);
    const st = key && this.u(key);
    switch (act) {
      case 'reveal': st.revealed = true; this.render(); break;
      case 'photo': {
        const hidden = spoilerHidden(n, this.me, this.myEntryFor?.(n.bookId)) && !st.revealed;
        if (hidden) { st.revealed = true; this.render(); break; }
        openViewer(photoSrc(this.ctx, n), n.page != null ? `pág. ${n.page}` : '');
        break;
      }
      case 'book': this.ctx.navigate?.(`#/livro/${el.dataset.book}`); break;
      case 'reply': {
        st.reply = !st.reply;
        this.render();
        if (st.reply) {
          const ta = this.listEl.querySelector(`[data-key="${CSS.escape(key)}"] textarea[data-input="cm"]`);
          ta?.focus();
        }
        break;
      }
      case 'react-open': this.openPicker(key, el.closest('.nt-card')); break;
      case 'unreact': this.react(key, null); break;
      case 'edit':
        st.editing = true;
        st.ed = { kind: n.kind, page: n.page, text: n.text, spoiler: !!n.spoiler };
        this.render();
        requestAnimationFrame(() => this.listEl.querySelector(`[data-key="${CSS.escape(key)}"] textarea`)?.focus());
        break;
      case 'ed-kind':
        st.ed.kind = el.dataset.kind;
        el.closest('.nt-kinds').querySelectorAll('.nt-kind-btn').forEach((b) => { b.classList.toggle('on', b === el); b.setAttribute('aria-pressed', b === el); });
        el.closest('.nt-card').className = `nt-card nt-editing nt-k-${st.ed.kind}`;
        break;
      case 'ed-cancel': st.editing = false; st.ed = null; this.render(); break;
      case 'del': this.remove(key); break;
      case 'retry': this.onRetry?.(key); break;
      default: break;
    }
  }

  openPicker(key, card) {
    document.querySelectorAll('.nt-rxpick').forEach((p) => p.remove());
    const n = this.get(key);
    if (!n || !n.id || !card) return;
    const mineNow = (n.reactions || {})[this.me];
    const p = document.createElement('div');
    p.className = 'nt-rxpick';
    p.setAttribute('role', 'menu');
    p.innerHTML = REACTS.map((e) => `<button type="button" role="menuitem" class="${mineNow === e ? 'on' : ''}" data-e="${e}">${e}</button>`).join('');
    document.body.append(p);
    const r = card.getBoundingClientRect();
    const pw = p.offsetWidth;
    const top = Math.max(8, r.top - p.offsetHeight - 6);
    p.style.top = (top < 60 ? r.top + 8 : top) + 'px';
    p.style.left = Math.max(8, Math.min(innerWidth - pw - 8, r.left + r.width / 2 - pw / 2)) + 'px';
    const close = () => { p.remove(); document.removeEventListener('pointerdown', outside, true); };
    const outside = (e) => { if (!p.contains(e.target)) close(); };
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    p.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      close();
      this.react(key, b.dataset.e === mineNow ? null : b.dataset.e);
    };
  }

  // --------- ações otimistas ---------

  async react(key, emoji) {
    const n = this.get(key);
    if (!n || !n.id) return;
    const prev = (n.reactions || {})[this.me] || null;
    const rx = { ...(n.reactions || {}) };
    if (emoji) rx[this.me] = emoji; else delete rx[this.me];
    this.upsert({ ...n, reactions: rx });
    this.render();
    this.hold(key, 1);
    try {
      const r = await this.ctx.api(`/books/notes/${n.id}/react`, { method: 'POST', body: { emoji: emoji || null } });
      this.hold(key, -1);
      if (r && r.note && !this.busy.has(key)) this.accept(r.note);
    } catch (e) {
      this.hold(key, -1);
      const cur = this.get(key);
      if (cur) {
        const back = { ...(cur.reactions || {}) };
        if (prev) back[this.me] = prev; else delete back[this.me];
        this.upsert({ ...cur, reactions: back });
        this.render();
      }
      this.ctx.toast?.(`Não deu pra reagir (${errMsg(e)}) — desfeito`);
    }
  }

  async comment(key) {
    const n = this.get(key);
    const st = this.u(key);
    const text = (st.cm || '').trim();
    if (!n || !n.id || !text) return;
    const tmp = { id: 'tmp-' + uuid(), user: this.me, text, createdAt: new Date().toISOString(), _pending: true };
    st.cm = '';
    this.upsert({ ...n, comments: [...(n.comments || []), tmp] });
    this.render();
    this.hold(key, 1);
    try {
      const r = await this.ctx.api(`/books/notes/${n.id}/comments`, { method: 'POST', body: { text } });
      this.hold(key, -1);
      if (r && r.note) this.accept(r.note, { force: true });
    } catch (e) {
      this.hold(key, -1);
      const cur = this.get(key);
      if (cur) this.upsert({ ...cur, comments: (cur.comments || []).filter((c) => c.id !== tmp.id) });
      st.cm = text + (st.cm ? ' ' + st.cm : '');
      st.reply = true;
      this.render();
      this.ctx.toast?.(`Comentário não enviado (${errMsg(e)}) — o texto voltou pro campo`);
    }
  }

  async saveEdit(key) {
    const n = this.get(key);
    const st = this.u(key);
    if (!n || !st.ed) return;
    const ed = st.ed;
    const text = (ed.text || '').trim();
    if (!text) { this.ctx.toast?.('A nota não pode ficar vazia'); return; }
    const body = { kind: ed.kind, page: ed.page == null || Number.isNaN(ed.page) ? null : ed.page, text, spoiler: !!ed.spoiler };
    st.editing = false;
    st.ed = null;
    const before = n;
    this.upsert({ ...n, ...body, updatedAt: new Date().toISOString() });
    this.render();
    this.hold(key, 1);
    try {
      const r = await this.ctx.api(`/books/notes/${n.id}`, { method: 'PUT', body });
      this.hold(key, -1);
      if (r && r.note) this.accept(r.note, { force: true });
    } catch (e) {
      this.hold(key, -1);
      this.upsert(before);
      st.editing = true;
      st.ed = { ...body, text };
      this.render();
      this.ctx.toast?.(`Edição não salva (${errMsg(e)}) — sua versão continua no editor`);
    }
  }

  // apagar: some na hora, dá 4,5 s para desfazer, depois manda o DELETE
  remove(key) {
    const n = this.get(key);
    if (!n) return;
    if (!n.id) { // ainda não chegou ao servidor: só descarta
      n._local && (n._local.cancelled = true);
      this.notes.delete(key);
      this.render();
      this.onLocalDiscard?.(n);
      return;
    }
    const entry = { note: n, timer: null };
    this.pendingDel.set(key, entry);
    this.render();
    const go = () => this._sendDelete(key);
    entry.timer = setTimeout(go, 4500);
    entry.go = go;
    snack('Nota apagada', { action: 'Desfazer', onAction: () => {
      clearTimeout(entry.timer);
      this.pendingDel.delete(key);
      this.render();
    } });
  }

  async _sendDelete(key) {
    const entry = this.pendingDel.get(key);
    if (!entry || entry.sent) return;
    entry.sent = true;
    clearTimeout(entry.timer);
    try {
      await this.ctx.api(`/books/notes/${entry.note.id}`, { method: 'DELETE' });
      this.pendingDel.delete(key);
      this.notes.delete(key);
      this.persist?.();
      this.onChange?.();
    } catch (e) {
      this.pendingDel.delete(key);
      if (this.alive) this.render();
      this.ctx.toast?.(`Não deu pra apagar (${errMsg(e)}) — a nota voltou`);
    }
  }

  // versão confirmada do servidor
  accept(s, { force = false } = {}) {
    const k = keyOf(s);
    const cur = this.get(k);
    if (cur && this.busy.has(k) && !force) return;
    if (cur && cur._preview) s._preview = cur._preview;
    this.upsert(s);
    this.render();
    this.persist?.();
    this.onChange?.();
  }

  // marca como vista a nota do outro que ficou na tela
  _observeSeen() {
    if (!('IntersectionObserver' in window)) return;
    if (!this._io) {
      this._io = new IntersectionObserver((ents) => {
        for (const en of ents) {
          if (!en.isIntersecting) continue;
          const k = en.target.dataset.key;
          const n = this.get(k);
          if (n && n.id) this.seen.mark(n.id);
          this._io.unobserve(en.target);
        }
      }, { threshold: 0.6 });
    }
    this.listEl.querySelectorAll('.nt-is-new:not([data-obs])').forEach((el) => { el.dataset.obs = '1'; this._io.observe(el); });
  }

  destroy() {
    this.alive = false;
    for (const [k] of this.pendingDel) this._sendDelete(k); // não perde o "apagar" ao sair da tela
    this.seen.flush();
    this._io?.disconnect();
    const L = this.listEl;
    L.removeEventListener('click', this._onClick);
    L.removeEventListener('submit', this._onSubmit);
    L.removeEventListener('input', this._onInput);
    L.removeEventListener('change', this._onInput);
    L.removeEventListener('keydown', this._onKey);
    L.removeEventListener('pointerdown', this._onDown);
    L.removeEventListener('pointermove', this._onCancel);
    L.removeEventListener('pointerup', this._onCancel);
    L.removeEventListener('pointercancel', this._onCancel);
    L.removeEventListener('scroll', this._onCancel, true);
    L.removeEventListener('contextmenu', this._onCtx);
    document.querySelectorAll('.nt-rxpick').forEach((p) => p.remove());
  }
}

// coalescência: várias notificações seguidas = 1 refresh
export function coalesce(fn, ms = 350) {
  let t = null, running = false, again = false;
  const run = async () => {
    if (running) { again = true; return; }
    running = true;
    try { await fn(); } catch { /* o próprio fn avisa */ }
    running = false;
    if (again) { again = false; t = setTimeout(run, ms); }
  };
  const call = () => { clearTimeout(t); t = setTimeout(run, ms); };
  call.cancel = () => clearTimeout(t);
  return call;
}

export function skeletonHTML(n = 3) {
  return Array.from({ length: n }, (_, i) => `<div class="nt-skel" aria-hidden="true"><div class="nt-skel-h"><i></i><span></span></div>
    <div class="nt-skel-l" style="width:${92 - i * 9}%"></div><div class="nt-skel-l" style="width:${70 - i * 6}%"></div></div>`).join('');
}

// ===================== mountNotas: compositor + lista de UM livro =====================

const FILTRO_KEY = 'livros.notas.filtro';

export function mountNotas(container, ctx) {
  const { me, other } = ctx;
  const bookId = ctx.bookId;
  const draftKey = `livros.rascunho.${bookId}`;
  // livro que eu já li: anotações de memória (página opcional, sem puxar a página atual)
  const memo = !!(ctx.entries && ctx.entries[me] && ctx.entries[me].status === 'lido');
  const CK = memo ? MEMO_KINDS : READ_KINDS;
  const KL = (k) => (memo && MEMO_LABEL[k]) || KINDS[k];
  const myPage = () => (memo ? '' : (ctx.entries && ctx.entries[me] && ctx.entries[me].currentPage) || '');
  const pref = store.get(FILTRO_KEY, null) || {};
  const view = { who: pref.who || 'nos', kind: 'todos', sort: (memo ? pref.sortMemo || 'date' : pref.sort) || 'page' };
  const draft = store.get(draftKey, null);
  const comp = {
    kind: draft && CK.includes(draft.kind) ? draft.kind : CK[0],
    page: draft && draft.page != null && draft.page !== '' ? draft.page : myPage(),
    text: (draft && draft.text) || '',
    spoiler: !!(draft && draft.spoiler),
    photo: null,
  };

  container.classList.add('nt-root');
  container.innerHTML = `
    <section class="nt-compose" aria-label="Nova anotação">
      <div class="nt-kinds" role="radiogroup" aria-label="Tipo">${CK.map((k) => `<button type="button" role="radio" class="nt-kind-btn nt-k-${k}" data-kind="${k}">${KL(k).icon} ${KL(k).label}</button>`).join('')}</div>
      <div class="nt-comp-box">
        <textarea class="nt-ta" rows="2" data-c="text" aria-label="Texto da anotação"></textarea>
        <div class="nt-comp-photo" data-c="photo" hidden></div>
        <div class="nt-row nt-comp-bar">
          <label class="nt-pg">pág. <input type="number" inputmode="numeric" min="0" data-c="page" aria-label="Página (opcional)" placeholder="${memo ? 'opc.' : ''}"></label>
          <label class="nt-spoil" title="Fica borrado para quem ainda não chegou nessa página"><input type="checkbox" data-c="spoiler"> 🙈 spoiler</label>
          <span class="nt-grow"></span>
          <button type="button" class="nt-ic nt-ic-lg" data-c="cam" aria-label="Tirar foto do trecho">📷</button>
          <button type="button" class="nt-ic nt-ic-lg" data-c="gal" aria-label="Escolher foto da galeria">🖼️</button>
          <button type="button" class="nt-btn" data-c="save" disabled>Salvar</button>
        </div>
        <div class="nt-hint" data-c="hint">Foto do trecho: JPG, PNG ou WEBP · comprimida no celular · até 5 MB</div>
      </div>
      <input type="file" accept="image/*" capture="environment" data-c="fcam" hidden>
      <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/*" data-c="fgal" hidden>
    </section>
    <div class="nt-bar">
      <div class="nt-chips" data-c="who" role="tablist">
        <button type="button" data-v="nos">Nós</button><button type="button" data-v="eu">Eu</button><button type="button" data-v="outro">${Pron(other)}</button>
      </div>
      <button type="button" class="nt-sort" data-c="sort"></button>
    </div>
    <div class="nt-chips nt-chips-kind" data-c="kinds"></div>
    <div class="nt-list" data-c="list" aria-live="polite"></div>
    <div class="nt-empty" data-c="empty" hidden></div>`;

  const q = (s) => container.querySelector(`[data-c="${s}"]`);
  const ta = q('text');
  const pageIn = q('page');
  const spoilIn = q('spoiler');
  const saveBtn = q('save');
  const listEl = q('list');
  const emptyEl = q('empty');
  let loaded = false;
  let loadErr = null;

  const list = new NoteList({
    ctx,
    listEl,
    mode: 'book',
    myEntryFor: () => (ctx.entries ? ctx.entries[me] : null),
    persist: () => saveCache(bookId, list.serverNotes()),
    onRender: () => {
      updCounts();
      const shown = listEl.querySelector('.nt-card');
      emptyEl.hidden = !!shown || !loaded;
      if (!shown && loaded) {
        emptyEl.innerHTML = list.all().length
          ? 'Nada com esse filtro. <button type="button" class="nt-link" data-c="clear">limpar filtros</button>'
          : memo
            ? `<div class="nt-empty-ic">💭</div><b>Nenhuma lembrança ainda</b><span>O que ficou desse livro? Uma citação, um personagem, uma conversa de vocês — ${pron(other)} vai ver aqui.</span>`
            : `<div class="nt-empty-ic">✍️</div><b>Nenhuma anotação ainda</b><span>Guarde a primeira frase que te pegou — ${pron(other)} vai ver aqui.</span>`;
      }
    },
    items(notes) {
      let arr = notes.filter((n) => (view.who === 'eu' ? n.user === me : view.who === 'outro' ? n.user === other : true));
      if (view.kind !== 'todos') arr = arr.filter((n) => n.kind === view.kind);
      const rows = [];
      if (view.sort === 'page') {
        arr.sort((a, b) => (a.page ?? 1e9) - (b.page ?? 1e9) || Date.parse(a.createdAt) - Date.parse(b.createdAt));
        let g = undefined;
        for (const n of arr) {
          const h = n.page == null ? 'Sem página' : `pág. ${n.page}`;
          if (h !== g) { rows.push({ header: h }); g = h; }
          rows.push({ note: n });
        }
      } else {
        arr.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
        let g = undefined;
        for (const n of arr) {
          const h = dayLabel(new Date(n.createdAt));
          if (h !== g) { rows.push({ header: h }); g = h; }
          rows.push({ note: n });
        }
      }
      return rows;
    },
  });
  list.onRetry = (key) => send(key);
  list.onLocalDiscard = (n) => { if (n._local && n._local.xhr) try { n._local.xhr.abort(); } catch { /* */ } };

  // ---------- filtros ----------
  function updCounts() {
    const base = list.all().filter((n) => !list.pendingDel.has(keyOf(n)) && (view.who === 'eu' ? n.user === me : view.who === 'outro' ? n.user === other : true));
    const c = { todos: base.length };
    for (const k of Object.keys(KINDS)) c[k] = base.filter((n) => n.kind === k).length;
    const html = `<button type="button" data-v="todos" class="${view.kind === 'todos' ? 'on' : ''}">Tudo <small>${c.todos}</small></button>` +
      Object.entries(KINDS).filter(([k]) => c[k] || view.kind === k || CK.includes(k)).map(([k, K]) => `<button type="button" data-v="${k}" class="nt-k-${k}${view.kind === k ? ' on' : ''}" ${c[k] || view.kind === k ? '' : 'disabled'}>${K.icon} ${K.plural} <small>${c[k]}</small></button>`).join('');
    const kEl = q('kinds');
    if (kEl.dataset.h !== html) { kEl.innerHTML = html; kEl.dataset.h = html; }
  }
  function syncBar() {
    q('who').querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.v === view.who); b.setAttribute('aria-selected', b.dataset.v === view.who); });
    q('sort').textContent = view.sort === 'page' ? '↕ por página' : '🕒 recentes';
    store.set(FILTRO_KEY, memo ? { ...pref, who: view.who, sortMemo: view.sort } : { ...pref, who: view.who, sort: view.sort });
  }
  q('who').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; view.who = b.dataset.v; syncBar(); list.render(); };
  q('kinds').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; view.kind = b.dataset.v; list.render(); };
  q('sort').onclick = () => { view.sort = view.sort === 'page' ? 'date' : 'page'; syncBar(); list.render(); };
  emptyEl.onclick = (e) => { if (e.target.closest('[data-c="clear"]')) { view.who = 'nos'; view.kind = 'todos'; syncBar(); list.render(); } };

  // ---------- compositor ----------
  function syncComp() {
    container.querySelectorAll('.nt-compose .nt-kind-btn').forEach((b) => { const on = b.dataset.kind === comp.kind; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    container.querySelector('.nt-comp-box').className = `nt-comp-box nt-k-${comp.kind}`;
    ta.placeholder = comp.kind === 'pergunta' ? `Uma pergunta pra ${pron(other) === 'ela' ? 'ela' : 'ele'} sobre o livro…` : KL(comp.kind).ph;
    saveBtn.disabled = !comp.text.trim() && !comp.photo;
  }
  ta.value = comp.text;
  pageIn.value = comp.page ?? '';
  spoilIn.checked = comp.spoiler;
  let draftT = null;
  const saveDraft = () => {
    clearTimeout(draftT);
    draftT = setTimeout(() => {
      if (comp.text.trim() || comp.spoiler || comp.kind !== CK[0]) store.set(draftKey, { kind: comp.kind, page: comp.page, text: comp.text, spoiler: comp.spoiler });
      else store.del(draftKey);
    }, 250);
  };
  container.querySelector('.nt-compose .nt-kinds').onclick = (e) => {
    const b = e.target.closest('[data-kind]');
    if (!b) return;
    comp.kind = b.dataset.kind;
    syncComp();
    saveDraft();
    ta.focus();
  };
  ta.addEventListener('input', () => { comp.text = ta.value; autoGrow(ta); syncComp(); saveDraft(); });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); salvar(); } });
  pageIn.addEventListener('input', () => { comp.page = pageIn.value === '' ? '' : Number(pageIn.value); saveDraft(); });
  spoilIn.addEventListener('change', () => { comp.spoiler = spoilIn.checked; saveDraft(); });
  const flushDraft = () => { clearTimeout(draftT); if (comp.text.trim()) store.set(draftKey, { kind: comp.kind, page: comp.page, text: comp.text, spoiler: comp.spoiler }); };
  window.addEventListener('pagehide', flushDraft);
  const onVis = () => { if (document.visibilityState === 'hidden') flushDraft(); };
  document.addEventListener('visibilitychange', onVis);

  // foto do trecho
  const photoBox = q('photo');
  const hint = q('hint');
  q('cam').onclick = () => q('fcam').click();
  q('gal').onclick = () => q('fgal').click();
  async function pick(input) {
    const f = input.files && input.files[0];
    input.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type || '') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) {
      hint.textContent = `“${f.name}” não é foto — use JPG, PNG ou WEBP`;
      hint.classList.add('nt-hint-err');
      return;
    }
    hint.classList.remove('nt-hint-err');
    // prévia na hora com o arquivo original enquanto comprime
    const raw = URL.createObjectURL(f);
    photoBox.hidden = false;
    photoBox.innerHTML = `<img src="${raw}" alt="prévia"><div class="nt-cp-info"><b>Preparando…</b><span>${esc(fmtBytes(f.size))}</span></div>`;
    try {
      const p = await prepararFoto(f);
      URL.revokeObjectURL(raw);
      if (comp.photo) URL.revokeObjectURL(comp.photo.url);
      comp.photo = p;
      showPhoto();
    } catch (e) {
      URL.revokeObjectURL(raw);
      photoBox.hidden = true;
      photoBox.innerHTML = '';
      hint.textContent = `Foto recusada: ${e.message}`;
      hint.classList.add('nt-hint-err');
    }
    syncComp();
  }
  function showPhoto() {
    const p = comp.photo;
    if (!p) { photoBox.hidden = true; photoBox.innerHTML = ''; return; }
    const tipo = (p.origType || 'image/jpeg').split('/')[1].toUpperCase().replace('JPEG', 'JPG');
    photoBox.hidden = false;
    photoBox.innerHTML = `<img src="${p.url}" alt="prévia da foto do trecho">
      <div class="nt-cp-info"><b>Foto do trecho ✓</b><span>${esc(tipo)} · ${esc(fmtBytes(p.origSize))} → <b>${esc(fmtBytes(p.blob.size))}</b> · ${p.width}×${p.height}</span>
      <span class="nt-cp-acts"><button type="button" class="nt-link" data-c="swap">Trocar</button><button type="button" class="nt-link" data-c="rm">Remover</button></span></div>`;
    photoBox.querySelector('[data-c="swap"]').onclick = () => q('fgal').click();
    photoBox.querySelector('[data-c="rm"]').onclick = () => { URL.revokeObjectURL(p.url); comp.photo = null; showPhoto(); syncComp(); };
  }
  q('fcam').onchange = (e) => pick(e.target);
  q('fgal').onchange = (e) => pick(e.target);

  saveBtn.onclick = () => salvar();

  function salvar() {
    const text = comp.text.trim();
    if (!text && !comp.photo) return;
    const page = comp.page === '' || comp.page == null || Number.isNaN(comp.page) ? null : Number(comp.page);
    const now = new Date().toISOString();
    const clientId = uuid();
    const n = {
      id: null, clientId, bookId, user: me, page, kind: comp.kind, text: text || (comp.photo ? '(foto do trecho)' : ''),
      spoiler: comp.spoiler, photoKey: null, hasPhoto: !!comp.photo, createdAt: now, updatedAt: now, comments: [], reactions: {},
      _local: { status: comp.photo ? 'uploading' : 'saving', photo: comp.photo, progress: 0, tries: 0, draft: { ...comp } },
    };
    list.upsert(n);
    // limpa o compositor (mantém tipo e página, como no Readwise)
    comp.text = '';
    comp.spoiler = false;
    comp.photo = null;
    ta.value = '';
    spoilIn.checked = false;
    autoGrow(ta);
    showPhoto();
    syncComp();
    store.del(draftKey);
    // garante que a nota nova apareça mesmo com filtro
    if (view.kind !== 'todos' && view.kind !== n.kind) view.kind = 'todos';
    if (view.who === 'outro') { view.who = 'nos'; syncBar(); }
    list.render();
    const el = listEl.querySelector(`[data-key="${CSS.escape(clientId)}"]`);
    if (el) { el.classList.add('nt-flash'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    send(clientId);
  }

  async function send(key) {
    const n = list.get(key);
    if (!n || !n._local) return;
    const L = n._local;
    L.status = L.photo && !L.photoKey ? 'uploading' : 'saving';
    L.error = null;
    list.render();
    try {
      if (L.photo && !L.photoKey) {
        const r = await ctx.api('/books/notes/photo-url', { method: 'POST', body: { mime: 'image/jpeg', size: L.photo.blob.size } });
        if (L.cancelled) return;
        const t0 = performance.now();
        await uploadXHR({
          url: r.uploadUrl, method: r.method || 'PUT', headers: r.headers || {}, body: L.photo.blob,
          onProgress: (loaded, total, speed) => {
            L.progress = total ? loaded / total : 0;
            const sp = speed || loaded / Math.max(0.2, (performance.now() - t0) / 1000);
            L.speed = sp;
            L.eta = sp > 0 ? (total - loaded) / sp : null;
            if (L.status === 'uploading') list.patchUpload(key);
          },
        });
        if (L.cancelled) return;
        L.progress = 1;
        list.patchUpload(key);
        L.photoKey = r.key;
      }
      L.status = 'saving';
      const res = await ctx.api(`/books/${bookId}/notes`, {
        method: 'POST',
        body: { clientId: n.clientId, page: n.page, kind: n.kind, text: n.text, spoiler: !!n.spoiler, ...(L.photoKey ? { photoKey: L.photoKey } : {}) },
      });
      if (L.cancelled || !res || !res.note) return;
      const s = res.note;
      if (L.photo) s._preview = L.photo.url; // sem piscar: segue com a foto local
      list.notes.set(key, s);
      list.render();
      list.persist();
    } catch (e) {
      if (L.cancelled) return;
      if (L.photo) {
        // upload-ux: retry automático em queda de rede, depois retry na própria nota
        if (isNet(e) && L.tries < 2) {
          L.tries++;
          L.status = 'retrying';
          list.render();
          setTimeout(() => { if (list.alive && !L.cancelled) send(key); }, 900 * 2 ** L.tries);
          return;
        }
        L.status = 'failed';
        L.error = isNet(e) ? 'conexão perdida' : e.message || 'erro';
        L.tries = 0;
        list.render();
        return;
      }
      // texto: desfaz e devolve ao compositor
      list.notes.delete(key);
      list.render();
      if (!comp.text.trim()) {
        comp.text = n.text;
        comp.kind = n.kind;
        comp.page = n.page ?? '';
        comp.spoiler = !!n.spoiler;
        ta.value = comp.text;
        pageIn.value = comp.page;
        spoilIn.checked = comp.spoiler;
        autoGrow(ta);
        syncComp();
        saveDraft();
      }
      ctx.toast?.(`Não deu pra salvar a nota (${errMsg(e)}) — o texto voltou pro campo`);
    }
  }

  // ---------- carga: cache primeiro, rede por baixo ----------
  const cached = readCache(bookId);
  if (cached && cached.length) {
    list.merge(cached);
    loaded = true;
  } else {
    listEl.innerHTML = skeletonHTML(3);
  }
  syncComp();
  syncBar();
  if (loaded) list.render();
  requestAnimationFrame(() => autoGrow(ta));

  async function load(fresh) {
    try {
      const notes = await fetchBookNotes(ctx, bookId, { fresh });
      if (!list.alive) return;
      if (!loaded) listEl.innerHTML = '';
      loaded = true;
      loadErr = null;
      list.merge(notes, { removeMissing: true });
      list.render();
    } catch (e) {
      loadErr = e;
      if (!list.alive) return;
      if (!loaded) {
        listEl.innerHTML = '';
        emptyEl.hidden = false;
        emptyEl.innerHTML = `Não deu pra carregar as notas (${esc(errMsg(e))}). <button type="button" class="nt-link" data-c="again">Tentar de novo</button>`;
        emptyEl.querySelector('[data-c="again"]').onclick = () => { emptyEl.hidden = true; listEl.innerHTML = skeletonHTML(3); load(true); };
      }
    }
  }
  load(false);

  const refresh = coalesce(() => load(true), 300);
  const off = ctx.onChange?.((ev) => {
    if (ev && ev.bookId && ev.bookId !== bookId) return;
    if (ev && ev.kind && !['note', 'comment', 'reaction', 'shelf', 'session'].includes(ev.kind)) return;
    if (ev && (ev.kind === 'shelf' || ev.kind === 'session')) { list.render(); return; } // muda spoiler
    refresh();
  });

  return {
    refresh: () => refresh(),
    list,
    destroy() {
      refresh.cancel();
      flushDraft();
      window.removeEventListener('pagehide', flushDraft);
      document.removeEventListener('visibilitychange', onVis);
      if (typeof off === 'function') off();
      list.destroy();
      container.classList.remove('nt-root');
      container.innerHTML = '';
    },
  };
}
