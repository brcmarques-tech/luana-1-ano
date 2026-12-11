// Página do livro: capa com fundo desfocado, meu status/progresso/nota/resenha/datas,
// bloco do outro, "Lendo juntos" + "Anotações" + "Exportar" (módulos do outro agente), sessões.
import { esc, modal, toast } from '../../js/util.js';
import * as St from './store.js';
import { coverHtml, coverSrc, starsHtml, mountStars, progressOf, barHtml, avatarHtml, authorsOf, fmtDate, fmtMinutes, nf, fmtRating, fmtReadAt } from './ui.js';
import { startTimer, timerState, onTimer, finishTimer, pauseTimer, resumeTimer, elapsedMs, paint as paintPill } from './timer.js';
import { fmtDur } from '../../js/util.js';

const toDateInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fromDateInput = (v) => (v ? new Date(v + 'T12:00:00').toISOString() : null);

export function mount(box, ctx, rawId) {
  let id = St.realIdOf(rawId);
  St.setCurrentBook(id);
  document.body.dataset.timerBook = id;
  paintPill();
  let dead = false;
  let built = false;
  let mineMode = null; // 'entry' | 'lido' | 'add'
  let builtLido = false; // livro já lido: leituras + anotações de memória sobem, sem cronômetro/páginas
  let stars = null;
  let reviewTimer = null;
  let tickIv = null;
  let finT = null;
  const mods = {};
  const offs = [];

  // ctx dos módulos do outro agente: book/entries sempre atuais
  const mctx = Object.create(ctx);
  Object.defineProperties(mctx, {
    bookId: { get: () => id, enumerable: true },
    book: { get: () => St.getBook(id), enumerable: true },
    entries: { get: () => ({ bruno: St.getEntry('bruno', id), luana: St.getEntry('luana', id) }), enumerable: true },
  });

  function skeleton() {
    box.innerHTML = `<section class="hero"><div class="hero-inner"><span class="cover sk-box" style="width:130px"></span>
      <div class="sk-line w70 c"></div><div class="sk-line w40 c"></div></div></section>
      <section class="sec"><div class="sk-line w90"></div><div class="sk-line w90"></div><div class="sk-line w70"></div></section>`;
  }

  function build() {
    const b = St.getBook(id);
    if (!b) return skeleton();
    built = true;
    mineMode = null;
    builtLido = St.getEntry(St.S.me, id)?.status === 'lido';
    const chips = [b.pages ? `${nf(b.pages)} páginas` : null, b.year, b.publisher, b.isbn13 ? `ISBN ${b.isbn13}` : null].filter(Boolean);
    const longDesc = (b.description || '').length > 240;
    box.innerHTML = `
      <section class="hero">
        ${coverSrc(b) ? `<div class="hero-bg" style="background-image:url('${esc(coverSrc(b))}')"></div>` : '<div class="hero-bg plain"></div>'}
        <div class="hero-inner">
          ${coverHtml(b, { w: 130, eager: true, cls: 'big' })}
          <h1 class="book-title">${esc(b.title)}</h1>
          ${b.subtitle ? `<p class="book-sub">${esc(b.subtitle)}</p>` : ''}
          <p class="book-authors">${esc(authorsOf(b)) || 'autor desconhecido'}</p>
          <div class="meta-chips">${chips.map((c) => `<span>${esc(c)}</span>`).join('')}</div>
        </div>
      </section>
      ${b.description ? `<section class="sec desc ${longDesc ? 'clamped' : ''}" id="desc">
        <h2 class="sec-title">Sinopse</h2><p class="desc-txt">${esc(b.description)}</p>
        ${longDesc ? '<button type="button" class="link" data-desc aria-expanded="false">ler mais</button>' : ''}</section>` : ''}
      <section class="sec mine" id="mine" aria-label="Minha leitura"></section>
      ${builtLido ? notasSec(true) : ''}
      <section class="sec other-sec" id="other"></section>
      <section class="sec" id="juntos-sec" aria-label="Lendo juntos"><div id="juntos" class="slot"></div></section>
      ${builtLido ? '' : notasSec(false)}
      <section class="sec" id="sess"></section>
      <section class="sec danger-zone" id="rm"></section>`;
    paintMine();
    paintOther();
    paintSessions();
    mountModules();
  }

  // já lido: as anotações vêm logo depois da minha leitura, como "lembranças"
  const notasSec = (lido) => `<section class="sec" id="notas-sec">
        <div class="sec-head"><h2 class="sec-title">${lido ? '💭 Lembranças e anotações' : 'Anotações'}</h2><button type="button" class="chip" data-export>⬇ Exportar notas</button></div>
        <div id="notas" class="slot"></div></section>`;

  // ---------- minha leitura ----------
  function paintMine() {
    const el = box.querySelector('#mine');
    if (!el) return;
    const b = St.getBook(id);
    const e = St.getEntry(St.S.me, id);
    const mode = !e ? 'add' : e.status === 'lido' ? 'lido' : 'entry';
    if (mode !== mineMode) {
      mineMode = mode;
      if (mode === 'lido') {
        el.innerHTML = `
          <div class="sec-head"><h2 class="sec-title">Minha leitura</h2>${avatarHtml(St.S.me, 26)}</div>
          <div class="status-seg" role="radiogroup" aria-label="Meu status">${St.STATUS.map((s) => `<button type="button" role="radio" data-status="${s.id}"><span aria-hidden="true">${s.icon}</span>${s.label}</button>`).join('')}</div>
          <div class="readings-box">
            <div class="sec-head"><h3 class="mini-title">Quando li</h3><button type="button" class="chip" data-reread>🔁 li de novo</button></div>
            <ul class="readings" id="m-reads"></ul>
          </div>
          <div class="rate-row">
            <div id="m-stars"></div>
            <button type="button" class="fav" id="m-fav" aria-pressed="false" aria-label="Favorito">🤍</button>
          </div>
          <label class="field col"><span>O que achei</span>
            <textarea id="m-review" rows="4" placeholder="O que você achou? (salva sozinho)"></textarea>
            <small class="muted" id="m-rv-state" aria-live="polite"></small></label>`;
        stars = mountStars(el.querySelector('#m-stars'), e.rating, (v) => St.updateShelf(id, { rating: v }));
        wireReview(el);
        box.querySelector('#rm').innerHTML = '<button type="button" class="btn ghost danger" data-remove>Remover da minha estante</button>';
      } else if (mode === 'add') {
        el.innerHTML = `<h2 class="sec-title">Minha leitura</h2><p class="muted">Este livro ainda não está na sua estante.</p>
          <div class="add-row">${[['quero', '🔖 Quero ler'], ['lendo', '📖 Lendo'], ['lido', '✅ Já li']].map(([s, l]) => `<button type="button" class="chip" data-addst="${s}">${l}</button>`).join('')}</div>`;
        box.querySelector('#rm').innerHTML = '';
        stars = null;
      } else {
        el.innerHTML = `
          <div class="sec-head"><h2 class="sec-title">Minha leitura</h2>${avatarHtml(St.S.me, 26)}</div>
          <div class="status-seg" role="radiogroup" aria-label="Meu status">${St.STATUS.map((s) => `<button type="button" role="radio" data-status="${s.id}"><span aria-hidden="true">${s.icon}</span>${s.label}</button>`).join('')}</div>
          <div class="timer-box" id="tbox"></div>
          <div class="prog">
            <div class="prog-head"><b class="pct" id="m-pct"></b><span id="m-pg"></span></div>
            <div id="m-bar"></div>
            <p class="small muted" id="m-left"></p>
            ${b?.pages ? `<input type="range" id="m-range" min="0" max="${b.pages}" step="1" aria-label="Página atual" />` : ''}
            <div class="stepper">
              <button type="button" class="step" data-step="-1" aria-label="Menos uma página">−1</button>
              <label class="pg-field"><span class="sr">Página atual</span><input type="number" id="m-page" inputmode="numeric" min="0" ${b?.pages ? `max="${b.pages}"` : ''} /></label>
              <button type="button" class="step" data-step="1">+1</button>
              <button type="button" class="step" data-step="10">+10</button>
            </div>
          </div>
          <div class="rate-row">
            <div id="m-stars"></div>
            <button type="button" class="fav" id="m-fav" aria-pressed="false" aria-label="Favorito">🤍</button>
          </div>
          <label class="field col"><span>Minha resenha</span>
            <textarea id="m-review" rows="4" placeholder="O que você achou? (salva sozinho)"></textarea>
            <small class="muted" id="m-rv-state" aria-live="polite"></small></label>
          <div class="dates">
            <label class="field col"><span>Comecei</span><input type="date" id="m-start" /></label>
            <label class="field col"><span>Terminei</span><input type="date" id="m-end" /></label>
          </div>`;
        stars = mountStars(el.querySelector('#m-stars'), e.rating, (v) => St.updateShelf(id, { rating: v }));
        const range = el.querySelector('#m-range');
        if (range) {
          range.addEventListener('input', () => {
            paintProgress(+range.value);
            St.updateShelf(id, { currentPage: +range.value }, { debounce: 500 });
          });
        }
        el.querySelector('#m-page').addEventListener('change', (ev) => {
          St.updateShelf(id, { currentPage: +ev.target.value || 0 });
          maybeFinished();
        });
        wireReview(el);
        el.querySelector('#m-start').addEventListener('change', (ev) => St.updateShelf(id, { startedAt: fromDateInput(ev.target.value) }));
        el.querySelector('#m-end').addEventListener('change', (ev) => St.updateShelf(id, { finishedAt: fromDateInput(ev.target.value) }));
        box.querySelector('#rm').innerHTML = '<button type="button" class="btn ghost danger" data-remove>Remover da minha estante</button>';
      }
    }
    if (mode === 'entry') syncMine(e, b);
    if (mode === 'lido') syncLido(e);
    paintTimerBox();
  }

  function wireReview(el) {
    el.querySelector('#m-review').addEventListener('input', (ev) => {
      const st = el.querySelector('#m-rv-state');
      st.textContent = 'digitando…';
      clearTimeout(reviewTimer);
      reviewTimer = setTimeout(async () => {
        reviewTimer = null;
        st.textContent = 'salvando…';
        await St.updateShelf(id, { review: ev.target.value.trim() || null });
        if (!dead) st.textContent = 'salvo ✓';
      }, 800);
    });
  }

  function syncLido(e) {
    for (const btn of box.querySelectorAll('[data-status]')) {
      const on = btn.dataset.status === e.status;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-checked', String(on));
    }
    const list = St.readingsOf(e);
    const reads = box.querySelector('#m-reads');
    const html = list.map((r, k) => `<li><button type="button" class="reading" data-rd="${r.i}" aria-label="Editar leitura">
        <span class="rd-ic" aria-hidden="true">${list.length > 1 ? `${list.length - k}ª` : '✅'}</span>
        <span class="rd-body"><b>${r.at ? esc(fmtReadAt(r.at)) : 'faz tempo · sem data'}</b>${r.with ? `<small class="muted">${esc(r.with)}</small>` : ''}</span>
        <span class="rd-ed" aria-hidden="true">✏️</span></button></li>`).join('');
    if (reads.dataset.h !== html) { reads.innerHTML = html; reads.dataset.h = html; }
    stars?.set(e.rating);
    const fav = box.querySelector('#m-fav');
    fav.textContent = e.favorite ? '❤️' : '🤍';
    fav.setAttribute('aria-pressed', String(!!e.favorite));
    fav.classList.toggle('on', !!e.favorite);
    const rv = box.querySelector('#m-review');
    if (document.activeElement !== rv && !reviewTimer) rv.value = e.review || '';
  }

  function paintProgress(page) {
    const b = St.getBook(id);
    const e = St.getEntry(St.S.me, id);
    const p = progressOf({ ...e, currentPage: page }, b);
    box.querySelector('#m-pct').textContent = p.pct != null ? `${p.pct}%` : '';
    box.querySelector('#m-pg').textContent = p.pages ? `página ${nf(p.page)} de ${nf(p.pages)}` : `página ${nf(p.page)}`;
    box.querySelector('#m-bar').innerHTML = p.pct != null ? barHtml(p.pct, 'thick') : '';
    box.querySelector('#m-left').textContent = p.left == null ? 'sem número de páginas no catálogo' : p.left === 0 ? 'terminou! 🎉' : `faltam ${nf(p.left)} página${p.left === 1 ? '' : 's'}`;
  }

  function syncMine(e, b) {
    for (const btn of box.querySelectorAll('[data-status]')) {
      const on = btn.dataset.status === e.status;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-checked', String(on));
    }
    paintProgress(e.currentPage || 0);
    const range = box.querySelector('#m-range');
    if (range && document.activeElement !== range) range.value = e.currentPage || 0;
    const pg = box.querySelector('#m-page');
    if (document.activeElement !== pg) pg.value = e.currentPage || 0;
    stars?.set(e.rating);
    const fav = box.querySelector('#m-fav');
    fav.textContent = e.favorite ? '❤️' : '🤍';
    fav.setAttribute('aria-pressed', String(!!e.favorite));
    fav.classList.toggle('on', !!e.favorite);
    const rv = box.querySelector('#m-review');
    if (document.activeElement !== rv && !reviewTimer) rv.value = e.review || '';
    const ds = box.querySelector('#m-start');
    const de = box.querySelector('#m-end');
    if (document.activeElement !== ds) ds.value = toDateInput(e.startedAt);
    if (document.activeElement !== de) de.value = toDateInput(e.finishedAt);
  }

  function paintTimerBox() {
    const el = box.querySelector('#tbox');
    if (!el) return;
    const t = timerState();
    clearInterval(tickIv);
    if (t && St.realIdOf(t.bookId) === id) {
      const running = !!t.runSince;
      el.innerHTML = `<div class="timer-live ${running ? '' : 'paused'}"><span class="tl-time" id="tl">${fmtDur(elapsedMs(t) / 1000)}</span>
        <span class="tl-btns"><button type="button" class="chip" data-t="${running ? 'pause' : 'resume'}">${running ? '⏸ pausar' : '▶ continuar'}</button>
        <button type="button" class="chip pink" data-t="stop">■ terminar</button></span></div>`;
      if (running) tickIv = setInterval(() => { const x = box.querySelector('#tl'); if (x) x.textContent = fmtDur(elapsedMs() / 1000); }, 1000);
    } else {
      el.innerHTML = '<button type="button" class="btn primary wide" data-t="start">▶ Começar a ler <small>(cronômetro)</small></button>';
    }
  }

  async function maybeFinished() {
    const b = St.getBook(id);
    const e = St.getEntry(St.S.me, id);
    if (b?.pages && e && e.currentPage >= b.pages && e.status !== 'lido') {
      const done = await modal('<h2>Terminou! 🎉</h2><p>Quer marcar como lido?</p>', [{ label: 'Ainda não', value: false }, { label: 'Marcar como lido', value: true, primary: true }]);
      if (done) St.updateShelf(id, { status: 'lido' });
    }
  }

  // ---------- do outro ----------
  function paintOther() {
    const el = box.querySelector('#other');
    if (!el) return;
    const o = St.S.other;
    const e = St.getEntry(o, id);
    const b = St.getBook(id);
    const name = St.nameOf(o);
    if (!e) {
      el.innerHTML = `<div class="other-card empty">${avatarHtml(o, 36)}<p class="muted">Ainda não está na estante ${o === 'luana' ? 'dela' : 'dele'}.</p></div>`;
      return;
    }
    const p = progressOf(e, b);
    el.innerHTML = `<div class="other-card">
      <div class="oc-head">${avatarHtml(o, 36)}<div><b>${esc(name)}</b><p class="small muted">${esc(St.statusLabel(e.status))}${e.favorite ? ' · ❤️ favorito' : ''}</p></div>
      ${e.rating != null ? `<span class="oc-rate">${starsHtml(e.rating, 14)}<small>${fmtRating(e.rating)}</small></span>` : ''}</div>
      ${e.status !== 'quero' ? `${barHtml(p.pct)}<p class="small">${p.pages ? `página ${nf(p.page)} de ${nf(p.pages)} · <b>${p.pct}%</b>` : `página ${nf(p.page)}`}</p>` : ''}
      ${e.review ? `<blockquote class="oc-review">${esc(e.review)}</blockquote>` : ''}
    </div>`;
  }

  // ---------- sessões ----------
  function paintSessions() {
    const el = box.querySelector('#sess');
    if (!el) return;
    const det = St.S.details[id];
    // já lido sem cronômetro: nada de "nenhuma sessão ainda"
    const quiet = St.getEntry(St.S.me, id)?.status === 'lido' && !det?.sessions?.length;
    el.hidden = quiet;
    if (quiet) { el.innerHTML = ''; return; }
    if (!det) { el.innerHTML = '<h2 class="sec-title">Sessões de leitura</h2><div class="sk-line w90"></div><div class="sk-line w70"></div>'; return; }
    const list = det.sessions || [];
    const tot = {};
    for (const s of list) { tot[s.user] ||= { m: 0, n: 0 }; tot[s.user].m += s.minutes || 0; tot[s.user].n++; }
    el.innerHTML = `<h2 class="sec-title">Sessões de leitura</h2>
      ${list.length ? `<p class="small muted">${St.USERS.filter((u) => tot[u]).map((u) => `${u === St.S.me ? 'Você' : esc(St.nameOf(u))}: <b>${fmtMinutes(tot[u].m)}</b> em ${tot[u].n} sess${tot[u].n === 1 ? 'ão' : 'ões'}`).join(' · ')}</p>
      <ul class="sessions">${list.slice(0, 30).map((s) => `<li class="${String(s.id).startsWith('tmp-') ? 'pending' : ''}">
        ${avatarHtml(s.user, 24)}<span class="s-date">${esc(fmtDate(s.startedAt, { day: 'numeric', month: 'short' }))}</span>
        <span class="s-min">${fmtMinutes(s.minutes)}</span>
        <span class="s-pg muted">${s.fromPage != null && s.toPage != null ? `p. ${s.fromPage} → ${s.toPage}${s.toPage - s.fromPage > 0 ? ` <b>(+${s.toPage - s.fromPage})</b>` : ''}` : ''}</span></li>`).join('')}</ul>`
        : '<p class="muted small">Nenhuma sessão ainda. Use o ▶ cronômetro para registrar o tempo de leitura.</p>'}`;
  }

  // ---------- módulos do outro agente ----------
  function slot(sel, file, fn, soon) {
    const el = box.querySelector(sel);
    if (!el || id.startsWith('tmp-')) { if (el) el.innerHTML = '<p class="soon">salvando o livro…</p>'; return; }
    el.innerHTML = '<div class="sk-line w90"></div><div class="sk-line w70"></div>';
    import(file)
      .then((m) => {
        if (dead) return;
        el.innerHTML = '';
        mods[fn] = m[fn](el, mctx);
      })
      .catch((err) => {
        if (dead) return;
        console.warn(file, err);
        el.innerHTML = `<p class="soon">${soon}</p>`;
      });
  }
  function mountModules() {
    for (const k of Object.keys(mods)) { try { mods[k]?.destroy?.(); } catch { /* nada */ } delete mods[k]; }
    slot('#juntos', './juntos.js', 'mountJuntos', 'lendo juntos em breve 💛');
    slot('#notas', './notas.js', 'mountNotas', 'anotações em breve ✍️');
  }

  // ---------- eventos ----------
  box.addEventListener('click', async (ev) => {
    const t = ev.target;
    let b;
    if ((b = t.closest('[data-desc]'))) {
      const d = box.querySelector('#desc');
      const open = d.classList.toggle('open');
      b.textContent = open ? 'mostrar menos' : 'ler mais';
      b.setAttribute('aria-expanded', String(open));
      return;
    }
    if ((b = t.closest('[data-status]'))) {
      const s = b.dataset.status;
      if (St.getEntry(St.S.me, id)?.status === s) return;
      St.updateShelf(id, { status: s });
      if (s === 'lido') toast('Lido! 🎉 Que tal dar uma nota?');
      return;
    }
    if ((b = t.closest('[data-step]'))) {
      const e = St.getEntry(St.S.me, id);
      St.updateShelf(id, { currentPage: (e?.currentPage || 0) + +b.dataset.step }, { debounce: 500 });
      clearTimeout(finT); finT = setTimeout(maybeFinished, 700);
      return;
    }
    if (t.closest('#m-fav')) { const e = St.getEntry(St.S.me, id); St.updateShelf(id, { favorite: !e?.favorite }); return; }
    if ((b = t.closest('[data-t]'))) {
      const a = b.dataset.t;
      if (a === 'start') { const bk = St.getBook(id); if (bk) startTimer(bk); }
      else if (a === 'pause') pauseTimer();
      else if (a === 'resume') resumeTimer();
      else if (a === 'stop') finishTimer();
      return;
    }
    if ((b = t.closest('[data-addst]'))) {
      const bk = St.getBook(id);
      if (b.dataset.addst === 'lido') import('./lidos.js').then((m) => m.openJaLi({ ...bk, inLibrary: id }));
      else St.addBook({ ...bk, inLibrary: id }, b.dataset.addst);
      return;
    }
    if (t.closest('[data-reread]')) { import('./lidos.js').then((m) => m.openReread(id)); return; }
    if ((b = t.closest('[data-rd]'))) { const i = +b.dataset.rd; import('./lidos.js').then((m) => m.openReadingEdit(id, i)); return; }
    if (t.closest('[data-remove]')) {
      const ok = await modal(`<h2>Remover da estante?</h2><p>“${esc(St.getBook(id)?.title)}” sai da sua estante (com progresso, nota e resenha). As anotações continuam.</p>`,
        [{ label: 'Cancelar', value: false }, { label: 'Remover', value: true, primary: true }]);
      if (ok) { St.removeFromShelf(id); toast('Removido da sua estante'); }
      return;
    }
    if (t.closest('[data-export]')) {
      import('./exportar.js').then((m) => m.exportarNotas(mctx)).catch(() => toast('Exportar notas chega em breve'));
    }
  });

  let raf = 0;
  const repaint = () => {
    raf = 0;
    if (dead) return;
    if (!built) { if (St.getBook(id)) build(); return; }
    if ((St.getEntry(St.S.me, id)?.status === 'lido') !== builtLido) { build(); return; }
    paintMine();
    paintOther();
    paintSessions();
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(repaint); };
  offs.push(St.on((ev) => {
    if (ev.kind === 'swap' && ev.from === id) { id = ev.to; St.setCurrentBook(id); document.body.dataset.timerBook = id; mountModules(); load(); return; }
    if (ev.bookId && ev.bookId !== id && ev.kind !== 'library') return;
    if (['shelf', 'book', 'library', 'session', 'me'].includes(ev.kind)) {
      schedule();
      if (ev.kind === 'shelf' || ev.kind === 'book') { try { mods.mountJuntos?.refresh?.(); } catch { /* nada */ } }
    }
  }));
  offs.push(onTimer(() => paintTimerBox()));

  function load() {
    St.loadBook(id).catch((e) => {
      if (dead) return;
      if (e.status === 404 && !St.getBook(id)) {
        box.innerHTML = '<div class="empty-state"><div class="big">📕</div><h3>Livro não encontrado</h3><a class="btn primary" href="#/estante">Voltar para a estante</a></div>';
      } else if (!St.getBook(id)) {
        box.innerHTML = '<div class="empty-state"><div class="big">📡</div><h3>Sem conexão</h3><p>Não deu para abrir este livro agora.</p></div>';
      }
    });
  }

  if (St.getBook(id)) build(); else skeleton();
  load();

  return {
    destroy() {
      dead = true;
      offs.forEach((f) => f());
      cancelAnimationFrame(raf);
      clearInterval(tickIv);
      // resenha digitada e ainda não enviada: manda agora
      if (reviewTimer) {
        clearTimeout(reviewTimer);
        const rv = box.querySelector('#m-review');
        if (rv) St.updateShelf(id, { review: rv.value.trim() || null });
      }
      for (const m of Object.values(mods)) { try { m?.destroy?.(); } catch { /* nada */ } }
      St.setCurrentBook(null);
      delete document.body.dataset.timerBook;
      paintPill();
    },
  };
}
