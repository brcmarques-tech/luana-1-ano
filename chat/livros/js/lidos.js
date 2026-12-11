// Livros que JÁ FORAM LIDOS: folha "✅ Já li" (quando, com quem, nota, o que achou, lembrança),
// "li de novo" (releitura sem duplicar o livro), editar uma leitura e "＋ adicionar manualmente"
// (livro que a busca não acha, com foto da capa comprimida no celular).
import { esc, modal, toast, uuid, fmtBytes, $ } from '../../js/util.js';
import { uploadXHR } from '../../js/media.js';
import * as St from './store.js';
import { coverHtml, authorsOf, mountStars, fmtReadAt } from './ui.js';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const pad = (n) => String(n).padStart(2, '0');
const artigo = (u) => (u === 'luana' ? 'a' : 'o');

// ---------- "quando terminou?" (mês/ano, ou "faz tempo") + "com quem / onde" ----------
function whenHtml(at, withTxt) {
  const now = new Date().getFullYear();
  const [y0, m0] = at ? String(at).split('-').map(Number) : [null, null];
  const years = [];
  for (let y = now; y >= 1950; y--) years.push(`<option value="${y}" ${y === y0 ? 'selected' : ''}>${y}</option>`);
  const o = St.S.other;
  return `<div class="when" data-when>
    <p class="sheet-q">Quando terminou?</p>
    <div class="when-quick">
      <button type="button" class="chip" data-wq="${now}">este ano</button>
      <button type="button" class="chip" data-wq="${now - 1}">ano passado</button>
      <button type="button" class="chip" data-wq="idk" aria-pressed="false">🤷 faz tempo / não lembro</button>
    </div>
    <div class="when-row">
      <select id="w-m" aria-label="Mês (opcional)"><option value="">mês?</option>${MESES.map((m, i) => `<option value="${i + 1}" ${i + 1 === m0 ? 'selected' : ''}>${m}</option>`).join('')}</select>
      <select id="w-y" aria-label="Ano"><option value="">ano?</option>${years.join('')}</select>
    </div>
    <small class="muted when-hint" id="w-hint"></small>
    <label class="field col"><span>Li junto com… / onde <small>(opcional)</small></span>
      <input id="w-with" type="text" maxlength="120" autocomplete="off" placeholder="com ${artigo(o)} ${esc(St.nameOf(o))}, nas férias…" value="${esc(withTxt || '')}" /></label>
    <div class="when-quick"><button type="button" class="chip" data-ww="com ${artigo(o)} ${esc(St.nameOf(o))} 💛">com ${artigo(o)} ${esc(St.nameOf(o))} 💛</button></div>
  </div>`;
}

function wireWhen(root) {
  const m = root.querySelector('#w-m');
  const y = root.querySelector('#w-y');
  const hint = root.querySelector('#w-hint');
  const idk = root.querySelector('[data-wq="idk"]');
  const paint = () => {
    const none = !y.value;
    idk.classList.toggle('on', none);
    idk.setAttribute('aria-pressed', String(none));
    for (const b of root.querySelectorAll('[data-wq]:not([data-wq="idk"])')) b.classList.toggle('on', b.dataset.wq === y.value);
    hint.textContent = none ? 'Sem data: fica no fim da estante, em “há mais tempo”.' : `Lido em ${fmtReadAt(value())}.`;
  };
  const value = () => (y.value ? (m.value ? `${y.value}-${pad(m.value)}` : y.value) : null);
  root.querySelector('[data-when]').addEventListener('click', (e) => {
    const q = e.target.closest('[data-wq]');
    if (q) {
      if (q.dataset.wq === 'idk') { y.value = ''; m.value = ''; } else y.value = q.dataset.wq;
      paint();
      return;
    }
    const w = e.target.closest('[data-ww]');
    if (w) root.querySelector('#w-with').value = w.dataset.ww;
  });
  m.addEventListener('change', () => { if (m.value && !y.value) y.value = String(new Date().getFullYear()); paint(); });
  y.addEventListener('change', paint);
  paint();
  return { value, with: () => root.querySelector('#w-with').value.trim() || null };
}

const bookHead = (b) => `<div class="sheet-book">${coverHtml(b, { w: 46 })}<div><b class="clamp2">${esc(b.title)}</b><small class="muted clamp1">${esc(authorsOf(b)) || 'autor desconhecido'}</small></div></div>`;

// ---------- ✅ Já li ----------
/** Folha "Já li" para um resultado da busca / livro do catálogo. Devolve o id do livro (ou null). */
export async function openJaLi(result) {
  const existingId = result.inLibrary || St.findInLibrary(result)?.id || null;
  const mine = existingId ? St.getEntry(St.S.me, existingId) : null;
  if (mine?.status === 'lido') return openReread(existingId);
  let rating = mine?.rating ?? null;
  let fav = !!mine?.favorite;
  const pr = modal(`<div class="sheet">
      <h2>✅ Já li!</h2>
      ${bookHead(result)}
      ${whenHtml(null, null)}
      <p class="sheet-q">Que nota você dá?</p>
      <div class="rate-row"><div id="jl-stars"></div><button type="button" class="fav ${fav ? 'on' : ''}" id="jl-fav" aria-pressed="${fav}" aria-label="Favorito">${fav ? '❤️' : '🤍'}</button></div>
      <label class="field col"><span>O que achou?</span>
        <textarea id="jl-review" rows="3" maxlength="20000" placeholder="Do jeito que vier, curtinho mesmo">${esc(mine?.review || '')}</textarea></label>
      <label class="field col"><span>💭 Lembranças / anotações</span>
        <textarea id="jl-memo" rows="2" maxlength="10000" placeholder="Uma cena, uma frase, onde você estava quando leu…"></textarea>
        <small class="muted">vira a primeira anotação do livro (dá pra escrever mais depois)</small></label>
    </div>`,
  [{ label: 'Cancelar', value: false }, { label: 'Guardar nos lidos ✅', value: true, primary: true }]);
  const body = $('modal-body');
  const when = wireWhen(body);
  mountStars(body.querySelector('#jl-stars'), rating, (v) => { rating = v; });
  const favBtn = body.querySelector('#jl-fav');
  favBtn.onclick = () => {
    fav = !fav;
    favBtn.textContent = fav ? '❤️' : '🤍';
    favBtn.classList.toggle('on', fav);
    favBtn.setAttribute('aria-pressed', String(fav));
  };
  const ok = await pr;
  if (!ok) return null;
  const at = when.value();
  const review = body.querySelector('#jl-review').value.trim();
  const memo = body.querySelector('#jl-memo').value.trim();
  const extra = { finishedAt: St.atToIso(at), readDates: [{ at, with: when.with() }], favorite: fav, rating };
  if (review) extra.review = review;
  toast(at ? `Nos lidos ✅ (${fmtReadAt(at)})` : 'Nos lidos ✅ — em “há mais tempo”');
  const id = await St.addBook(existingId ? { ...result, inLibrary: existingId } : result, 'lido', extra);
  if (id && memo) saveMemo(id, memo);
  return id;
}

// primeira lembrança vira anotação "💭 o que ficou" (se falhar, fica no rascunho do livro)
async function saveMemo(bookId, text) {
  try {
    const r = await St.request(`/books/${bookId}/notes`, { method: 'POST', body: { clientId: uuid(), kind: 'ficou', text } });
    if (r?.note) {
      const cached = St.cache.get('notas.' + bookId) || [];
      St.cache.set('notas.' + bookId, [r.note, ...cached.filter((n) => n.id !== r.note.id)]);
      St.emit({ kind: 'note', bookId });
    }
  } catch (e) {
    St.cache.set('rascunho.' + bookId, { kind: 'ficou', page: '', text, spoiler: false });
    toast('A lembrança não salvou agora — ficou no rascunho das anotações do livro');
  }
}

// ---------- 🔁 li de novo / editar uma leitura ----------
export async function openReread(bookId) {
  const b = St.getBook(bookId);
  if (!b) return null;
  const n = St.readingsOf(St.getEntry(St.S.me, bookId)).length;
  const pr = modal(`<div class="sheet"><h2>🔁 Li de novo!</h2>${bookHead(b)}${whenHtml(String(new Date().getFullYear()), null)}
    <p class="small muted">Vai ser a ${n + 1}ª leitura — o livro continua um só na estante.</p></div>`,
  [{ label: 'Cancelar', value: false }, { label: 'Guardar leitura', value: true, primary: true }]);
  const when = wireWhen($('modal-body'));
  if (!(await pr)) return null;
  St.addReading(bookId, { at: when.value(), with: when.with() });
  toast(`Mais uma leitura 💛 (${n + 1}ª vez)`);
  return bookId;
}

export async function openReadingEdit(bookId, idx) {
  const b = St.getBook(bookId);
  const list = St.readingsOf(St.getEntry(St.S.me, bookId));
  const r = list.find((x) => x.i === idx);
  if (!b || !r) return;
  const acts = [{ label: 'Cancelar', value: false }, { label: 'Salvar', value: 'save', primary: true }];
  if (list.length > 1) acts.unshift({ label: 'Apagar esta leitura', value: 'rm' });
  const pr = modal(`<div class="sheet"><h2>Quando li</h2>${bookHead(b)}${whenHtml(r.at, r.with)}</div>`, acts);
  const when = wireWhen($('modal-body'));
  const v = await pr;
  if (v === 'rm') St.setReadings(bookId, list.filter((x) => x.i !== idx));
  else if (v === 'save') St.setReadings(bookId, list.map((x) => (x.i === idx ? { at: when.value(), with: when.with() } : x)));
}

// ---------- ＋ adicionar manualmente (com capa) ----------
const CAPA_LADO = 800;
const CAPA_MAX = 2 * 1024 * 1024;

async function prepararCapa(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { throw new Error('o navegador não abriu esta foto (HEIC?) — tente JPG ou um print'); }
    const s = Math.min(1, CAPA_LADO / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * s);
    const h = Math.round(img.naturalHeight * s);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
    if (!blob) throw new Error('não deu para preparar a foto');
    if (blob.size > CAPA_MAX) throw new Error(`a capa ficou com ${fmtBytes(blob.size)} — o limite é 2 MB`);
    return { blob, url: URL.createObjectURL(blob), w, h, origSize: file.size, origType: file.type };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Livro que a busca não acha. Devolve o id (ou null). */
export async function openManual(prefill = '', { status = 'lido' } = {}) {
  let st = status;
  // capa: { p (foto preparada), state: 'prep'|'up'|'ok'|'fail', pct, eta, err, coverUrl, tries }
  let capa = null;
  let waiting = false;
  const pr = modal(`<div class="sheet">
      <h2>＋ Livro novo</h2>
      <p class="small muted">Para o livro que a busca não acha.</p>
      <label class="field col"><span>Título *</span><input id="mn-title" type="text" maxlength="300" autocomplete="off" value="${esc(prefill)}" /></label>
      <label class="field col"><span>Autor(a)</span><input id="mn-author" type="text" maxlength="120" autocomplete="off" /></label>
      <label class="field col"><span>Páginas <small>(opcional)</small></span><input id="mn-pages" type="number" inputmode="numeric" min="1" max="20000" /></label>
      <p class="sheet-q">Capa <small class="muted">(opcional)</small></p>
      <div class="capa" id="mn-capa"></div>
      <input type="file" accept="image/*" capture="environment" id="mn-fcam" hidden>
      <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/*" id="mn-fgal" hidden>
      <p class="sheet-q">Na estante como</p>
      <div class="seg" role="radiogroup" aria-label="Status" id="mn-st">
        ${[['lido', '✅ Já li'], ['lendo', '📖 Lendo'], ['quero', '🔖 Quero ler']].map(([s, l]) => `<button type="button" role="radio" data-mst="${s}">${l}</button>`).join('')}
      </div>
      <p class="small err" id="mn-err" aria-live="polite"></p>
    </div>`,
  [{ label: 'Cancelar', value: false }, {
    label: 'Salvar', value: true, primary: true,
    onClick: () => {
      const err = $('mn-err');
      if (!$('mn-title').value.trim()) { err.textContent = 'Falta o título'; $('mn-title').focus(); return false; }
      if (capa?.state === 'fail') { err.textContent = 'A capa não subiu: toque em “tentar de novo” ou remova a capa'; return false; }
      if (capa && capa.state !== 'ok') {
        // a capa ainda está subindo: salva sozinho quando terminar
        waiting = true;
        paintCapa();
        return false;
      }
      return true;
    },
  }]);
  const body = $('modal-body');
  const box = body.querySelector('#mn-capa');
  const saveBtn = $('modal-actions').querySelector('button.primary');

  const paintSt = () => {
    for (const b of body.querySelectorAll('[data-mst]')) {
      b.classList.toggle('on', b.dataset.mst === st);
      b.setAttribute('aria-checked', String(b.dataset.mst === st));
    }
  };
  body.querySelector('#mn-st').onclick = (e) => { const b = e.target.closest('[data-mst]'); if (b) { st = b.dataset.mst; paintSt(); } };
  paintSt();

  function paintCapa() {
    if (!capa) {
      box.className = 'capa empty';
      box.innerHTML = `<button type="button" class="chip" data-cp="cam">📷 Tirar foto</button><button type="button" class="chip" data-cp="gal">🖼️ Da galeria</button>
        <small class="muted">JPG, PNG ou WEBP · diminuída no celular para até 800 px</small>`;
      saveBtn.textContent = 'Salvar';
      return;
    }
    const p = capa.p;
    const tipo = (p?.origType || 'image/jpeg').split('/')[1]?.toUpperCase().replace('JPEG', 'JPG') || 'JPG';
    let line;
    if (capa.state === 'prep') line = '<b>Preparando…</b>';
    else if (capa.state === 'up') line = `<b>Enviando ${Math.round(capa.pct * 100)}%</b>${capa.eta != null && capa.eta > 0.5 ? ` · faltam ${Math.ceil(capa.eta)} s` : ''}`;
    else if (capa.state === 'ok') line = '<b class="ok">Capa enviada ✓</b>';
    else line = `<b class="err">Falhou · ${esc(capa.err || 'erro')}</b> <button type="button" class="link" data-cp="retry">tentar de novo</button>`;
    box.className = `capa ${capa.state}`;
    box.innerHTML = `${p ? `<img src="${p.url}" alt="prévia da capa">` : '<span class="capa-ph">📕</span>'}
      <div class="capa-info">${line}
        ${p ? `<small class="muted">${esc(tipo)} · ${esc(fmtBytes(p.origSize))} → ${esc(fmtBytes(p.blob.size))} · ${p.w}×${p.h}</small>` : ''}
        ${capa.state === 'up' ? `<span class="bar"><span style="width:${Math.round(capa.pct * 100)}%"></span></span>` : ''}
        <span class="capa-acts"><button type="button" class="link" data-cp="gal">Trocar</button><button type="button" class="link" data-cp="rm">Remover</button></span>
      </div>`;
    saveBtn.textContent = waiting && capa.state !== 'ok' ? `esperando a capa… ${capa.state === 'up' ? Math.round(capa.pct * 100) + '%' : ''}` : 'Salvar';
  }

  async function upload(c) {
    c.state = 'up';
    c.pct = 0;
    c.eta = null;
    paintCapa();
    try {
      const r = await St.request('/books/cover-url', { method: 'POST', body: { mime: 'image/jpeg', size: c.p.blob.size } });
      if (capa !== c) return;
      await uploadXHR({
        url: r.uploadUrl, method: r.method || 'PUT', headers: r.headers || {}, body: c.p.blob,
        onProgress: (loaded, total, speed) => {
          if (capa !== c) return;
          c.pct = total ? loaded / total : 0;
          c.eta = speed > 0 ? (total - loaded) / speed : null;
          paintCapa();
        },
      });
      if (capa !== c) return;
      c.coverUrl = r.coverUrl;
      c.state = 'ok';
      paintCapa();
      if (waiting && !$('modal').hidden) saveBtn.click();
    } catch (e) {
      if (capa !== c) return;
      const net = e?.network || e?.status === 0;
      // queda de rede: tenta sozinho mais 2 vezes (a foto fica na memória)
      if (net && (c.tries || 0) < 2) {
        c.tries = (c.tries || 0) + 1;
        c.err = 'conexão perdida, tentando de novo…';
        setTimeout(() => { if (capa === c) upload(c); }, 900 * 2 ** c.tries);
        return;
      }
      c.state = 'fail';
      c.err = net ? 'conexão perdida' : e?.message || 'erro';
      c.tries = 0;
      waiting = false;
      paintCapa();
    }
  }

  async function pick(input) {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type || '') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) {
      $('mn-err').textContent = `“${f.name}” não é foto — use JPG, PNG ou WEBP`;
      return;
    }
    $('mn-err').textContent = '';
    if (capa?.p) URL.revokeObjectURL(capa.p.url);
    const c = { state: 'prep', p: null, tries: 0 };
    capa = c;
    paintCapa();
    try {
      c.p = await prepararCapa(f);
      if (capa !== c) return;
      upload(c);
    } catch (e) {
      if (capa !== c) return;
      capa = null;
      paintCapa();
      $('mn-err').textContent = `Foto recusada: ${e.message}`;
    }
  }
  body.querySelector('#mn-fcam').onchange = (e) => pick(e.target);
  body.querySelector('#mn-fgal').onchange = (e) => pick(e.target);
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cp]');
    if (!b) return;
    const a = b.dataset.cp;
    if (a === 'cam') body.querySelector('#mn-fcam').click();
    else if (a === 'gal') body.querySelector('#mn-fgal').click();
    else if (a === 'rm') { if (capa?.p) URL.revokeObjectURL(capa.p.url); capa = null; waiting = false; paintCapa(); }
    else if (a === 'retry' && capa) { capa.tries = 0; upload(capa); }
  });
  paintCapa();
  setTimeout(() => { if (!prefill) body.querySelector('#mn-title')?.focus(); }, 60);

  const ok = await pr;
  const c = capa;
  capa = null; // uploads pendentes param de pintar
  if (!ok) { if (c?.p) URL.revokeObjectURL(c.p.url); return null; }
  const author = body.querySelector('#mn-author').value.trim();
  const pages = Math.round(+body.querySelector('#mn-pages').value || 0);
  const result = {
    title: body.querySelector('#mn-title').value.trim(),
    authors: author ? [author] : [],
    pages: pages > 0 ? Math.min(pages, 20000) : null,
    coverUrl: c?.coverUrl || null,
  };
  if (st === 'lido') return openJaLi(result);
  toast(`Adicionado em “${St.statusLabel(st)}” 💛`);
  return St.addBook(result, st);
}
