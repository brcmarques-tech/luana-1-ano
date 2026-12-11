// Buscar: título/autor/ISBN, debounce 300 ms + AbortController, adicionar com 1 toque (otimista),
// leitor de código de barras (só aparece se o navegador tem BarcodeDetector).
// "✅ Já li" abre a folha curta (lidos.js); #/buscar/varios marca vários lidos com um toque cada;
// "＋ adicionar manualmente" para o livro que a busca não acha.
import { esc, toast } from '../../js/util.js';
import * as St from './store.js';
import { coverHtml, authorsOf } from './ui.js';

const DEBOUNCE = 300;
const memo = new Map(); // q -> results (evita buscar de novo o mesmo texto)
let last = { q: '', results: null }; // volta para a aba com a busca anterior
const SUGEST = ['Clarice Lispector', 'Torto Arado', 'Colleen Hoover', 'Machado de Assis'];
const ADD = [['quero', '🔖 Quero ler'], ['lendo', '📖 Lendo'], ['jali', '✅ Já li']];
const lidos = () => import('./lidos.js');

export function mount(box, ctx, arg) {
  const canScan = 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
  const varios = arg === 'varios';
  const marked = new Map(); // modo vários: id marcado como lido aqui -> como estava antes (desfazer)
  if (varios) document.getElementById('top-title').textContent = 'Vários que já li';
  box.innerHTML = `
    ${varios ? `<div class="varios-bar"><p><b>Vários de uma vez:</b> busque e toque <b>✅ já li</b> em cada um. Sem data — dá pra completar depois na página do livro.</p>
      <p class="varios-count"><span id="vc">nenhum marcado ainda</span> <a class="chip pink" href="#/estante" data-done>Pronto</a></p></div>` : ''}
    <form class="search" role="search">
      <span class="search-ico" aria-hidden="true">🔎</span>
      <input id="q" type="search" placeholder="Título, autor ou ISBN" autocomplete="off" enterkeyhint="search" aria-label="Buscar livros" value="${esc(last.q)}" />
      ${canScan ? '<button type="button" class="icon-btn" id="scan" aria-label="Ler código de barras">📷</button>' : ''}
    </form>
    <p class="search-status small muted" id="st" aria-live="polite"></p>
    <div id="res" class="results"></div>`;
  const q = box.querySelector('#q');
  const res = box.querySelector('#res');
  const st = box.querySelector('#st');
  let timer = null;
  let ctrl = null;
  let results = last.results;
  let dead = false;
  let scanner = null;

  const where = (r) => {
    const b = r.inLibrary ? St.getBook(r.inLibrary) || { id: r.inLibrary } : St.findInLibrary(r);
    if (!b) return null;
    const mine = St.getEntry(St.S.me, b.id);
    const theirs = St.getEntry(St.S.other, b.id);
    return { id: b.id, mine, theirs };
  };

  function card(r, i) {
    const w = where(r);
    const meta = [r.year, r.pages ? `${r.pages} pág.` : null, r.publisher].filter(Boolean).map(esc).join(' · ');
    let foot;
    if (varios) {
      const on = w?.mine?.status === 'lido';
      foot = on
        ? `<p class="in-lib">✅ <b>Já li</b>${marked.has(w.id) ? ` · <button type="button" class="link" data-undo="${esc(w.id)}">desfazer</button>` : ''}</p>`
        : `<div class="add-row"><button type="button" class="chip big-ok" data-quick="${i}">✅ já li</button></div>`;
    } else if (w?.mine) {
      const again = w.mine.status === 'lido'
        ? `<button type="button" class="chip" data-reread="${esc(w.id)}">🔁 li de novo</button>`
        : `<button type="button" class="chip" data-add="${i}" data-st="jali">✅ Já li</button>`;
      foot = `<p class="in-lib">✓ Na sua estante · <b>${esc(St.statusLabel(w.mine.status))}</b> <a href="#/livro/${esc(w.id)}">abrir</a></p><div class="add-row">${again}</div>`;
    } else {
      foot = `${w?.theirs ? `<p class="in-lib other">💛 Na estante ${St.S.other === 'luana' ? 'dela' : 'dele'} (${esc(St.statusLabel(w.theirs.status).toLowerCase())})</p>` : ''}
        <div class="add-row" role="group" aria-label="Adicionar à estante">${ADD.map(([s, l]) => `<button type="button" class="chip" data-add="${i}" data-st="${s}">${l}</button>`).join('')}</div>`;
    }
    return `<article class="result">
      ${coverHtml(r, { w: 64 })}
      <div class="row-body">
        <h3 class="clamp2">${esc(r.title)}${r.subtitle ? ` <span class="muted">— ${esc(r.subtitle)}</span>` : ''}</h3>
        <p class="muted clamp1">${esc(authorsOf(r)) || 'autor desconhecido'}</p>
        ${meta ? `<p class="small muted">${meta}</p>` : ''}
        ${foot}
      </div>
    </article>`;
  }

  const manualHtml = '<p class="manual-row">Não achou o livro? <button type="button" class="chip" data-manual>＋ adicionar manualmente</button></p>';
  const paintCount = () => {
    const el = box.querySelector('#vc');
    if (el) el.textContent = marked.size ? `${marked.size} marcado${marked.size > 1 ? 's' : ''} como lido${marked.size > 1 ? 's' : ''} ✅` : 'nenhum marcado ainda';
  };

  function paint(state) {
    if (state === 'loading' && !results) {
      res.innerHTML = Array.from({ length: 5 }, () => `<div class="result sk"><span class="cover sk-box" style="width:64px"></span><span class="row-body"><span class="sk-line w70"></span><span class="sk-line w40"></span><span class="sk-line w90 thin"></span></span></div>`).join('');
      return;
    }
    res.classList.toggle('stale', state === 'loading');
    if (!q.value.trim()) {
      st.textContent = '';
      res.innerHTML = `<div class="empty-state soft"><div class="big">📚</div><h3>O que vamos ler?</h3><p>Busque por título, autor ou ISBN${canScan ? ' — ou leia o código de barras com o 📷' : ''}.</p>
        <div class="sugest">${SUGEST.map((s) => `<button type="button" class="chip" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>${manualHtml}`;
      return;
    }
    if (!results) return;
    if (!results.length) {
      res.innerHTML = `<div class="empty-state soft"><div class="big">🤔</div><h3>Nada encontrado</h3><p>Tente outro jeito de escrever ou só o sobrenome do autor.</p>
        <button type="button" class="btn primary" data-manual>＋ adicionar manualmente</button></div>`;
      return;
    }
    res.innerHTML = results.map(card).join('') + manualHtml;
  }

  async function run(text) {
    const qq = text.trim();
    ctrl?.abort();
    if (qq.length < 2) { results = null; last = { q: text, results: null }; st.textContent = ''; paint(); return; }
    if (memo.has(qq)) { results = memo.get(qq); last = { q: text, results }; st.textContent = `${results.length} resultado${results.length === 1 ? '' : 's'}`; paint(); return; }
    ctrl = new AbortController();
    const my = ctrl;
    st.textContent = 'buscando…';
    paint('loading');
    try {
      const isbn = qq.replace(/[-\s]/g, '');
      const term = /^\d{10}(\d{3})?$/.test(isbn) ? isbn : qq;
      const r = await St.request(`/books/search?q=${encodeURIComponent(term)}&limit=20`, { signal: my.signal });
      if (dead || my !== ctrl) return;
      results = r.results || [];
      memo.set(qq, results);
      last = { q: text, results };
      st.textContent = `${results.length} resultado${results.length === 1 ? '' : 's'}`;
      paint();
    } catch (e) {
      if (e?.name === 'AbortError' || dead) return;
      st.textContent = e.status === 0 ? 'Sem conexão — tente de novo' : 'A busca falhou — tente de novo';
      res.classList.remove('stale');
      if (!results) res.innerHTML = manualHtml; // sem esqueleto eterno; e o livro ainda pode entrar à mão
    }
  }

  q.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => run(q.value), DEBOUNCE);
  });
  box.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); run(q.value); q.blur(); });

  res.addEventListener('click', async (ev) => {
    const s = ev.target.closest('[data-sug]');
    if (s) { q.value = s.dataset.sug; run(q.value); return; }
    if (ev.target.closest('[data-manual]')) {
      const m = await lidos();
      const id = await m.openManual(/^\d[\d\s-]+$/.test(q.value.trim()) ? '' : q.value.trim(), { status: 'lido' });
      if (id && varios) { marked.set(id, null); paintCount(); }
      return;
    }
    const rr = ev.target.closest('[data-reread]');
    if (rr) { (await lidos()).openReread(rr.dataset.reread); return; }
    const u = ev.target.closest('[data-undo]');
    if (u) {
      const id = u.dataset.undo;
      const prev = marked.get(id);
      marked.delete(id);
      if (prev) St.updateShelf(id, { status: prev.status, finishedAt: prev.finishedAt, currentPage: prev.currentPage, readDates: prev.readDates || [] });
      else St.removeFromShelf(id);
      paintCount();
      return;
    }
    const qk = ev.target.closest('[data-quick]');
    if (qk && results) {
      // modo vários: lido sem data, sem folha
      const r = results[+qk.dataset.quick];
      const prev = where(r)?.mine || null;
      const p = St.addBook(r, 'lido', { finishedAt: null });
      navigator.vibrate?.(20);
      const id = await p;
      if (id && !dead) { r.inLibrary = id; marked.set(id, prev ? { ...prev } : null); paintCount(); paint(); }
      return;
    }
    const b = ev.target.closest('[data-add]');
    if (!b || !results) return;
    const r = results[+b.dataset.add];
    const status = b.dataset.st;
    if (status === 'jali') {
      const id = await (await lidos()).openJaLi(r);
      if (id && !dead) r.inLibrary = id;
      return;
    }
    const p = St.addBook(r, status); // a estante muda na hora; o card repinta pelo evento
    toast(`Adicionado em “${St.statusLabel(status)}” 💛`);
    const id = await p;
    if (id && !dead) r.inLibrary = id;
  });

  // "Pronto" do modo vários: a estante abre direto em Lidos
  box.querySelector('[data-done]')?.addEventListener('click', () => St.cache.set('ui', { ...(St.cache.get('ui') || {}), tab: 'lido', who: 'me' }));

  if (canScan) box.querySelector('#scan').addEventListener('click', () => { scanner = openScanner((code) => { q.value = code; run(code); }); });

  const off = St.on((ev) => { if (['shelf', 'library', 'swap'].includes(ev.kind) && results) paint(); });
  paint();
  if (last.q && !results) run(last.q);
  // foca o campo (abre o teclado) só se não houver busca anterior
  if (!last.q) setTimeout(() => q.focus({ preventScroll: true }), 50);
  return { destroy() { dead = true; ctrl?.abort(); clearTimeout(timer); off(); scanner?.close(); } };
}

// ---------- código de barras ----------
function openScanner(onCode) {
  const el = document.createElement('div');
  el.className = 'scanner';
  el.innerHTML = `<video playsinline muted></video><div class="scan-frame" aria-hidden="true"></div>
    <p class="scan-tip">Aponte para o código de barras do livro (ISBN)</p>
    <button type="button" class="btn" data-close>Fechar</button>`;
  document.body.append(el);
  const video = el.querySelector('video');
  let stream = null;
  let alive = true;
  let iv = null;
  const close = () => {
    alive = false;
    clearInterval(iv);
    stream?.getTracks().forEach((t) => t.stop());
    el.remove();
  };
  el.querySelector('[data-close]').onclick = close;
  (async () => {
    try {
      const det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (!alive) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.srcObject = stream;
      await video.play();
      iv = setInterval(async () => {
        try {
          const codes = await det.detect(video);
          const isbn = codes.map((c) => c.rawValue).find((v) => /^97[89]\d{10}$/.test(v)) || codes[0]?.rawValue;
          if (isbn) { navigator.vibrate?.(60); close(); onCode(isbn); }
        } catch { /* quadro ruim */ }
      }, 250);
    } catch {
      close();
      toast('Não consegui abrir a câmera');
    }
  })();
  return { close };
}
