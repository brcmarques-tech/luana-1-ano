// Estante: abas por status, Minha / Dela(e) / Nossa, destaque "Lendo agora".
import { esc, modal } from '../../js/util.js';
import * as St from './store.js';
import { coverHtml, starsHtml, progressOf, barHtml, avatarHtml, authorsOf, skeletonRows, nf } from './ui.js';
import { startTimer, timerState, onTimer } from './timer.js';

const TABS = [
  { id: 'lendo', label: 'Lendo' },
  { id: 'quero', label: 'Quero ler' },
  { id: 'lido', label: 'Lidos' },
  { id: 'abandonei', label: 'Abandonados' },
];

export function mount(box, ctx) {
  const ui = { tab: 'lendo', who: 'me', ...(St.cache.get('ui') || {}) };
  const saveUi = () => St.cache.set('ui', { tab: ui.tab, who: ui.who });
  let raf = 0;

  function itemsFor(who, tab) {
    const lib = St.S.lib;
    if (!lib) return [];
    const users = who === 'me' ? [St.S.me] : who === 'other' ? [St.S.other] : St.USERS;
    const map = new Map();
    for (const u of users) {
      for (const e of Object.values(lib.entries[u] || {})) {
        if (e.status !== tab || !lib.books[e.bookId]) continue;
        const it = map.get(e.bookId) || { book: lib.books[e.bookId], who: [], entries: {} };
        it.who.push(u);
        it.entries[u] = e;
        map.set(e.bookId, it);
      }
    }
    const key = (it) => {
      const e = it.entries[St.S.me] || Object.values(it.entries)[0];
      return (tab === 'lido' ? e.finishedAt : e.updatedAt) || '';
    };
    return [...map.values()].sort((a, b) => key(b).localeCompare(key(a)));
  }

  function heroHtml() {
    const reading = itemsFor('me', 'lendo');
    if (!reading.length || ui.who === 'other') return '';
    const t = timerState();
    return `<section class="now" aria-label="Lendo agora">
      <h2 class="sec-title">Lendo agora</h2>
      <div class="now-track">${reading.map((it) => {
        const e = it.entries[St.S.me];
        const p = progressOf(e, it.book);
        const timing = t && St.realIdOf(t.bookId) === it.book.id;
        return `<article class="now-card" data-open="${esc(it.book.id)}">
          ${coverHtml(it.book, { w: 78 })}
          <div class="now-body">
            <h3 class="clamp2">${esc(it.book.title)}</h3>
            <p class="muted clamp1">${esc(authorsOf(it.book))}</p>
            ${barHtml(p.pct)}
            <p class="small">${p.pages ? `pág. <b>${nf(p.page)}</b> de ${nf(p.pages)} · ${p.pct}%` : `pág. <b>${nf(p.page)}</b>`}</p>
            <div class="now-actions">
              <button type="button" class="chip" data-pages="${esc(it.book.id)}">+ páginas</button>
              <button type="button" class="chip pink" data-read="${esc(it.book.id)}">${timing ? '⏱ lendo…' : '▶ ler'}</button>
            </div>
          </div>
        </article>`;
      }).join('')}</div>
    </section>`;
  }

  function rowHtml(it) {
    const mine = it.entries[St.S.me];
    const e = (ui.who !== 'other' && mine) || it.entries[it.who[0]];
    const p = progressOf(e, it.book);
    const avs = ui.who === 'nos' ? `<span class="who-avs">${it.who.map((u) => avatarHtml(u, 20)).join('')}</span>` : '';
    return `<article class="row" data-open="${esc(it.book.id)}">
      ${coverHtml(it.book, { w: 56 })}
      <div class="row-body">
        <h3 class="clamp2">${esc(it.book.title)}</h3>
        <p class="muted clamp1">${esc(authorsOf(it.book))}</p>
        ${barHtml(p.pct)}
        <p class="small row-meta"><span>${p.pages ? `pág. ${nf(p.page)} de ${nf(p.pages)} · <b>${p.pct}%</b>` : `pág. ${nf(p.page)}`}</span>${avs}</p>
        ${e.rating != null ? starsHtml(e.rating, 13) : ''}
      </div>
    </article>`;
  }

  function tileHtml(it) {
    const mine = it.entries[St.S.me];
    const e = (ui.who !== 'other' && mine) || it.entries[it.who[0]];
    const avs = ui.who === 'nos' ? `<span class="tile-avs">${it.who.map((u) => avatarHtml(u, 20)).join('')}</span>` : '';
    const times = e.status === 'lido' ? St.readingsOf(e).length : 0;
    return `<article class="tile" data-open="${esc(it.book.id)}">
      <span class="tile-cover">${coverHtml(it.book, { w: 110 })}${avs}${e.favorite ? '<span class="tile-fav" aria-label="favorito">❤️</span>' : ''}${times > 1 ? `<span class="tile-times" aria-label="lido ${times} vezes">🔁 ${times}×</span>` : ''}</span>
      <h3 class="clamp2">${esc(it.book.title)}</h3>
      ${e.rating != null ? starsHtml(e.rating, 12) : `<p class="muted small clamp1">${esc(authorsOf(it.book))}</p>`}
    </article>`;
  }

  function emptyHtml() {
    const other = St.nameOf(St.S.other);
    const msgs = {
      lendo: ['📖', 'Nenhum livro aberto', 'Escolha um livro e comece a contar as páginas.'],
      quero: ['🔖', 'A lista de desejos está vazia', 'Guarde aqui os livros que vocês querem ler.'],
      lido: ['🏁', 'Nenhum livro terminado ainda', 'Os livros lidos aparecem aqui com a nota de vocês.'],
      abandonei: ['💤', 'Nada abandonado', 'Que bom! Nenhum livro ficou pelo caminho.'],
    }[ui.tab];
    const sub = ui.who === 'other' ? `${other} ainda não tem livros aqui.` : msgs[2];
    const cta = ui.who === 'other' || ui.tab === 'abandonei' ? ''
      : ui.tab === 'lido' ? '<a class="btn primary" href="#/buscar">✅ Um livro que já li</a><a class="btn ghost" href="#/buscar/varios">＋ Vários de uma vez</a>'
        : '<a class="btn primary" href="#/buscar">🔎 Buscar um livro</a>';
    return `<div class="empty-state"><div class="big">${msgs[0]}</div><h3>${msgs[1]}</h3><p>${esc(sub)}</p>${cta}</div>`;
  }

  // Lidos: por ano em que terminou (o mais recente primeiro); sem data vai para o fim, "há mais tempo"
  function lidosHtml(items) {
    const groups = [];
    for (const it of items) {
      const e = (ui.who !== 'other' && it.entries[St.S.me]) || it.entries[it.who[0]];
      const label = e.finishedAt ? String(new Date(e.finishedAt).getFullYear()) : 'Há mais tempo';
      const g = groups[groups.length - 1];
      if (g && g.label === label) g.items.push(it); else groups.push({ label, items: [it] });
    }
    const add = ui.who !== 'other' ? `<div class="lidos-add"><a class="chip" href="#/buscar">✅ Um que já li</a><a class="chip" href="#/buscar/varios">＋ Vários de uma vez</a></div>` : '';
    return add + groups.map((g) => `<h3 class="year-h">${esc(g.label)} <span class="count">${g.items.length}</span></h3>
      <div class="grid">${g.items.map(tileHtml).join('')}</div>`).join('');
  }

  function render() {
    raf = 0;
    const lib = St.S.lib;
    const other = St.S.other;
    const whoBtns = [['me', 'Minha'], ['other', St.pronounOf(other)], ['nos', 'Nossa']];
    const head = `<div class="seg" role="tablist" aria-label="De quem">${whoBtns.map(([id, l]) =>
      `<button type="button" role="tab" aria-selected="${ui.who === id}" class="${ui.who === id ? 'on' : ''}" data-who="${id}">${id === 'other' ? avatarHtml(other, 18) : id === 'nos' ? '💛' : avatarHtml(St.S.me, 18)} ${l}</button>`).join('')}</div>`;
    if (!lib) {
      box.innerHTML = `${head}<div class="tabs sk-tabs">${TABS.map((t) => `<span class="tab">${t.label}</span>`).join('')}</div><div class="list">${skeletonRows(5)}</div>`;
      return;
    }
    const tabs = `<div class="tabs" role="tablist" aria-label="Estantes">${TABS.map((t) => {
      const n = itemsFor(ui.who, t.id).length;
      return `<button type="button" role="tab" aria-selected="${ui.tab === t.id}" class="tab ${ui.tab === t.id ? 'on' : ''}" data-tab="${t.id}">${t.label}${n ? ` <span class="count">${n}</span>` : ''}</button>`;
    }).join('')}</div>`;
    const items = itemsFor(ui.who, ui.tab);
    const body = !items.length ? emptyHtml()
      : ui.tab === 'lendo' ? `<div class="list">${items.map(rowHtml).join('')}</div>`
        : ui.tab === 'lido' ? lidosHtml(items)
          : `<div class="grid">${items.map(tileHtml).join('')}</div>`;
    box.innerHTML = heroHtml() + head + tabs + body;
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(render); };

  async function addPages(id) {
    const book = St.getBook(id);
    const e = St.getEntry(St.S.me, id);
    if (!book || !e) return;
    const pages = book.pages;
    const pr = modal(
      `<h2>Em que página você está?</h2>
       <p class="clamp1">${esc(book.title)}</p>
       <label class="field"><span>Página</span><input id="ap-page" type="number" inputmode="numeric" min="0" ${pages ? `max="${pages}"` : ''} value="${e.currentPage || 0}" />${pages ? `<small>de ${pages}</small>` : ''}</label>
       <div class="quick">${[1, 5, 10, 25, 50].map((n) => `<button type="button" class="chip" data-plus="${n}">+${n}</button>`).join('')}</div>`,
      [{ label: 'Cancelar', value: false }, { label: 'Salvar', value: true, primary: true }],
    );
    const inp = document.getElementById('ap-page');
    document.getElementById('modal-body').onclick = (ev) => {
      const b = ev.target.closest('[data-plus]');
      if (!b) return;
      let v = (+inp.value || 0) + +b.dataset.plus;
      if (pages) v = Math.min(pages, v);
      inp.value = v;
    };
    const ok = await pr;
    document.getElementById('modal-body').onclick = null;
    if (!ok) return;
    const page = Math.max(0, Math.round(+inp.value || 0));
    St.updateShelf(id, { currentPage: page });
    if (pages && page >= pages && e.status !== 'lido') {
      const done = await modal('<h2>Terminou! 🎉</h2><p>Quer marcar como lido?</p>', [{ label: 'Ainda não', value: false }, { label: 'Marcar como lido', value: true, primary: true }]);
      if (done) St.updateShelf(id, { status: 'lido' });
    }
  }

  box.addEventListener('click', (ev) => {
    const t = ev.target;
    let b;
    if ((b = t.closest('[data-who]'))) { ui.who = b.dataset.who; saveUi(); render(); return; }
    if ((b = t.closest('[data-tab]'))) { ui.tab = b.dataset.tab; saveUi(); render(); return; }
    if ((b = t.closest('[data-pages]'))) { addPages(b.dataset.pages); return; }
    if ((b = t.closest('[data-read]'))) { const bk = St.getBook(b.dataset.read); if (bk) startTimer(bk).then(schedule); return; }
    if ((b = t.closest('[data-open]'))) ctx.navigate('#/livro/' + encodeURIComponent(b.dataset.open));
  });

  const offs = [St.on((ev) => { if (['library', 'shelf', 'book', 'swap', 'me', 'session'].includes(ev.kind)) schedule(); }), onTimer(schedule)];
  render();
  return { destroy() { offs.forEach((f) => f()); cancelAnimationFrame(raf); } };
}
