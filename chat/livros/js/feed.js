// Aba "Notas": linha do tempo das anotações dos dois em todos os livros
import { store } from '../../js/config.js';
import { esc, dayLabel } from '../../js/util.js';
import { NoteList, keyOf, coalesce, skeletonHTML, limpa, Pron } from './notas.js';

const FEED_KEY = 'livros.feed';
const LIMIT = 30;

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function mountFeed(container, ctx) {
  const { me, other } = ctx;
  const view = { f: 'todos', q: '' };
  let hasMore = true;
  let loading = false;
  let cursor = null; // createdAt da nota mais antiga carregada
  let loadedOnce = false;
  let entries = null; // Map bookId -> minha Entry (para decidir spoiler)

  container.classList.add('nt-root', 'nt-feed');
  container.innerHTML = `
    <div class="nt-feed-top">
      <label class="nt-search"><span aria-hidden="true">🔎</span><input type="search" data-c="q" placeholder="Buscar nas anotações…" enterkeyhint="search" aria-label="Buscar nas anotações"></label>
      <div class="nt-chips" data-c="f" role="tablist">
        <button type="button" data-v="todos">Todos</button>
        <button type="button" data-v="eu">Eu</button>
        <button type="button" data-v="outro">${Pron(other)}</button>
        <button type="button" data-v="citacao">❝ Citações</button>
        <button type="button" data-v="pergunta">❓ Perguntas</button>
      </div>
      <button type="button" class="nt-asks" data-c="asks" hidden></button>
      <div class="nt-qinfo" data-c="qinfo" hidden></div>
    </div>
    <div class="nt-list" data-c="list" aria-live="polite"></div>
    <div class="nt-empty" data-c="empty" hidden></div>
    <div class="nt-more" data-c="more"></div>`;
  const q = (s) => container.querySelector(`[data-c="${s}"]`);
  const listEl = q('list');
  const moreEl = q('more');
  const emptyEl = q('empty');

  // pergunta do outro sem resposta minha
  const isAsk = (n) => n.kind === 'pergunta' && n.user === other && !(n.comments || []).some((c) => c.user === me);

  const list = new NoteList({
    ctx,
    listEl,
    mode: 'feed',
    myEntryFor: (bookId) => (entries ? entries.get(bookId) || { status: 'quero', currentPage: 0 } : null),
    persist: () => {
      const arr = list.serverNotes().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, LIMIT).map(limpa);
      store.set(FEED_KEY, { notes: arr, at: Date.now() });
    },
    onRender,
    items(notes) {
      const qq = norm(view.q.trim());
      let arr = notes;
      if (view.f === 'eu') arr = arr.filter((n) => n.user === me);
      else if (view.f === 'outro') arr = arr.filter((n) => n.user === other);
      else if (view.f === 'citacao' || view.f === 'pergunta') arr = arr.filter((n) => n.kind === view.f);
      if (qq) arr = arr.filter((n) => norm(n.text).includes(qq) || norm(n.book && n.book.title).includes(qq) || (n.comments || []).some((c) => norm(c.text).includes(qq)));
      arr.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      const rows = [];
      let g;
      for (const n of arr) {
        const h = dayLabel(new Date(n.createdAt));
        if (h !== g) { rows.push({ header: h }); g = h; }
        rows.push({ note: n, ask: isAsk(n) });
      }
      return rows;
    },
  });

  function onRender() {
    const all = list.all().filter((n) => !list.pendingDel.has(keyOf(n)));
    const asks = all.filter(isAsk).length;
    const a = q('asks');
    a.hidden = !asks || view.f === 'pergunta';
    a.innerHTML = `💭 ${Pron(other)} te fez <b>${asks}</b> pergunta${asks > 1 ? 's' : ''} sem resposta <span>ver ›</span>`;
    const shown = listEl.querySelector('.nt-card');
    const qi = q('qinfo');
    if (view.q.trim()) {
      qi.hidden = false;
      qi.textContent = `${listEl.querySelectorAll('.nt-card').length} resultado(s) em ${all.length} anotações carregadas${hasMore ? ' · role para buscar em mais' : ''}`;
    } else qi.hidden = true;
    emptyEl.hidden = !!shown || !loadedOnce || (hasMore && loading);
    if (!shown && loadedOnce) {
      emptyEl.innerHTML = all.length
        ? 'Nada por aqui com esse filtro.'
        : `<div class="nt-empty-ic">📚</div><b>Nenhuma anotação ainda</b><span>As notas, citações e perguntas de vocês dois aparecem aqui.</span>`;
    }
    moreEl.innerHTML = loading && loadedOnce ? skeletonHTML(1) : !hasMore && loadedOnce && shown ? '<div class="nt-end">Isso é tudo ✨</div>' : '';
  }

  // ---------- filtros e busca ----------
  const syncChips = () => q('f').querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.v === view.f); b.setAttribute('aria-selected', b.dataset.v === view.f); });
  q('f').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    view.f = b.dataset.v;
    syncChips();
    list.render();
    keepFilling();
  };
  q('asks').onclick = () => { view.f = 'pergunta'; syncChips(); list.render(); };
  let qt = null;
  q('q').addEventListener('input', (e) => {
    clearTimeout(qt);
    qt = setTimeout(() => { view.q = e.target.value; list.render(); keepFilling(); }, 180);
  });

  // ---------- carga ----------
  const cached = store.get(FEED_KEY, null);
  if (cached && cached.notes && cached.notes.length) {
    list.merge(cached.notes);
    cursor = cached.notes[cached.notes.length - 1].createdAt;
    loadedOnce = true;
    list.render();
  } else {
    listEl.innerHTML = skeletonHTML(4);
  }
  syncChips();

  // minha estante (para spoiler): em paralelo com o feed
  Promise.resolve(ctx.api('/books/library')).then((r) => {
    if (!list.alive) return;
    entries = new Map(((r && r.entries && r.entries[me]) || []).map((e) => [e.bookId, e]));
    list.render();
  }).catch(() => { /* fica tudo borrado por segurança */ });

  async function loadFirst() {
    loading = true;
    onRender();
    try {
      const r = await ctx.api(`/books/notes/feed?limit=${LIMIT}`);
      if (!list.alive) return;
      const notes = (r && r.notes) || [];
      if (!loadedOnce) listEl.innerHTML = '';
      const oldest = notes.length ? Date.parse(notes[notes.length - 1].createdAt) : null;
      list.merge(notes, { removeMissing: true, since: oldest });
      if (!loadedOnce || !cursor || (notes.length && Date.parse(notes[notes.length - 1].createdAt) < Date.parse(cursor))) {
        cursor = notes.length ? notes[notes.length - 1].createdAt : null;
        hasMore = !!(r && r.hasMore);
      }
      loadedOnce = true;
      list.persist();
    } catch (e) {
      if (!loadedOnce) {
        listEl.innerHTML = '';
        loadedOnce = true;
        emptyEl.hidden = false;
        emptyEl.innerHTML = `Não deu pra carregar o feed (${esc(e.message || 'erro')}). <button type="button" class="nt-link" data-c="again">Tentar de novo</button>`;
        emptyEl.querySelector('[data-c="again"]').onclick = () => { loadedOnce = false; listEl.innerHTML = skeletonHTML(4); loadFirst(); };
        loading = false;
        return;
      }
      ctx.toast?.('Sem conexão — mostrando o que estava salvo');
    }
    loading = false;
    list.render();
    keepFilling();
  }

  async function loadMore() {
    if (loading || !hasMore || !cursor || !loadedOnce) return;
    loading = true;
    onRender();
    try {
      const r = await ctx.api(`/books/notes/feed?before=${encodeURIComponent(cursor)}&limit=${LIMIT}`);
      if (!list.alive) return;
      const notes = (r && r.notes) || [];
      list.merge(notes);
      if (notes.length) cursor = notes[notes.length - 1].createdAt;
      hasMore = !!(r && r.hasMore) && notes.length > 0;
    } catch (e) {
      ctx.toast?.(`Não deu pra carregar mais (${e.message || 'erro'})`);
      loading = false;
      onRender();
      return;
    }
    loading = false;
    list.render();
    keepFilling();
  }

  // filtro/busca deixou a lista curta: continua puxando enquanto o fim estiver à vista
  let chain = 0;
  function keepFilling() {
    requestAnimationFrame(() => {
      if (!list.alive || loading || !hasMore) { chain = 0; return; }
      const r = moreEl.getBoundingClientRect();
      if (r.top < innerHeight + 600 && chain < 6) { chain++; loadMore(); } else chain = 0;
    });
  }

  const io = 'IntersectionObserver' in window ? new IntersectionObserver((ents) => {
    if (ents.some((e) => e.isIntersecting)) loadMore();
  }, { rootMargin: '700px 0px' }) : null;
  io?.observe(moreEl);

  loadFirst();

  const refresh = coalesce(loadFirst, 350);
  const off = ctx.onChange?.((ev) => {
    if (ev && ev.kind && !['note', 'comment', 'reaction', 'shelf'].includes(ev.kind)) return;
    if (ev && ev.kind === 'shelf') {
      Promise.resolve(ctx.api('/books/library')).then((r) => {
        entries = new Map(((r && r.entries && r.entries[me]) || []).map((e) => [e.bookId, e]));
        list.render();
      }).catch(() => {});
      return;
    }
    refresh();
  });

  return {
    refresh: () => refresh(),
    list,
    destroy() {
      refresh.cancel();
      clearTimeout(qt);
      io?.disconnect();
      if (typeof off === 'function') off();
      list.destroy();
      container.classList.remove('nt-root', 'nt-feed');
      container.innerHTML = '';
    },
  };
}
