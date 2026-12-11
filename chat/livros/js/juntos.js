// Bloco "lendo juntos" na página do livro
import { esc } from '../../js/util.js';
import { fetchBookNotes, readCache, coalesce, nome, pron, Pron } from './notas.js';

const STATUS = { quero: 'quer ler', lendo: 'lendo', lido: 'leu', abandonei: 'abandonou' };

export function mountJuntos(container, ctx) {
  const { me, other } = ctx;
  const bookId = ctx.bookId;
  // ctx.book/ctx.entries podem ser getters vivos (casca do módulo): lidos a cada desenho
  let bookF = null;
  let entriesF = null;
  const getBook = () => ctx.book || bookF || {};
  const getEntries = () => ctx.entries || entriesF || {};
  let book = getBook();
  let notes = readCache(bookId) || null;
  let alive = true;

  container.classList.add('nt-root');
  const el = document.createElement('section');
  el.className = 'nt-juntos';
  el.setAttribute('aria-label', 'Lendo juntos');
  container.innerHTML = '';
  container.append(el);

  const ativo = (e) => !!e && e.status && e.status !== 'quero';
  const pct = (e) => (book.pages ? Math.min(100, Math.round(((e.status === 'lido' ? book.pages : e.currentPage || 0) / book.pages) * 100)) : null);
  const pagina = (e) => (e.status === 'lido' && book.pages ? book.pages : e.currentPage || 0);
  const dataCurta = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }) : '');

  function linha(u, e) {
    const eu = u === me;
    const p = pct(e);
    const label = eu ? 'Você' : nome(u);
    let det;
    if (e.status === 'lido') det = `terminou${e.finishedAt ? ' em ' + dataCurta(e.finishedAt) : ''} ✓`;
    else if (e.status === 'abandonei') det = `parou na pág. ${pagina(e)}`;
    else if (e.status === 'quero') det = 'quer ler';
    else det = `pág. ${pagina(e)}${book.pages ? ` de ${book.pages}` : ''}`;
    const nn = notes ? notes.filter((n) => n.user === u).length : null;
    return `<div class="nt-j-row${eu ? ' me' : ''}">
      <img class="nt-av" src="${esc(ctx.avatarUrl ? ctx.avatarUrl(u) : '')}" alt="${esc(nome(u))}" loading="lazy">
      <div class="nt-j-info"><div class="nt-j-top"><b>${esc(label)}</b><span>${esc(det)}</span>${p != null ? `<em>${p}%</em>` : ''}</div>
        <div class="nt-j-bar${p == null ? ' indet' : ''}"><i style="width:${p ?? 0}%"></i></div>
        ${nn != null ? `<div class="nt-j-notes">${nn ? `${nn} anotaç${nn > 1 ? 'ões' : 'ão'}` : 'nenhuma anotação ainda'}</div>` : ''}</div></div>`;
  }

  function frase(a, b) {
    // a = minha entry, b = do outro (os dois ativos)
    if (a.status === 'lido' && b.status === 'lido') {
      const d = a.finishedAt && b.finishedAt ? Math.abs(Date.parse(a.finishedAt) - Date.parse(b.finishedAt)) / 864e5 : null;
      return `<div class="nt-j-done">Terminaram juntos 🎉${d != null && d < 1 ? ' — no mesmo dia!' : ''}</div>`;
    }
    if (a.status === 'lido') return `Você terminou! ${Pron(other)} está na pág. ${pagina(b)} — sem spoiler, hein 🤐`;
    if (b.status === 'lido') return `${Pron(other)} já terminou — você está na pág. ${pagina(a)}. Cuidado com os spoilers ${other === 'luana' ? 'dela' : 'dele'} 🙈`;
    const pa = pagina(a);
    const pb = pagina(b);
    let s = `Você está na pág. ${pa}, ${pron(other)} na ${pb}.`;
    if (pa === pb) s += ' Na mesma página 🥰';
    else if (pa > pb) s += ` Você está <b>${pa - pb} pág.</b> na frente.`;
    else s += ` ${Pron(other)} está <b>${pb - pa} pág.</b> na frente.`;
    return s;
  }

  function render() {
    if (!alive) return;
    book = getBook();
    const entries = getEntries();
    const a = entries[me] || null;
    const b = entries[other] || null;
    let html = '<h3 class="nt-j-title">Lendo juntos 💛</h3>';
    if (ativo(a) && ativo(b)) {
      html += `<p class="nt-j-frase">${frase(a, b)}</p>${linha(me, a)}${linha(other, b)}`;
    } else if (a && !ativo(b)) {
      html += `${linha(me, a)}<p class="nt-j-solo">${b && b.status === 'quero' ? `${Pron(other)} quer ler, mas ainda não começou este livro.` : `${Pron(other)} ainda não começou este livro.`} 📖</p>`;
    } else if (b && !ativo(a)) {
      html += `${linha(other, b)}<p class="nt-j-solo">Você ainda não começou este livro${b.status === 'lido' ? ` — ${pron(other)} já leu!` : ''}.</p>`;
    } else if (a || b) {
      html += `<p class="nt-j-solo">Nenhum dos dois começou ainda.</p>`;
    } else {
      html += `<p class="nt-j-solo">Este livro ainda não está na estante de vocês.</p>`;
    }
    if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  }

  render();
  // mudança local de página/status (sem socket): confere a cada 1 s, sem rede; render só mexe no DOM se mudou
  const tick = setInterval(() => { if (document.visibilityState === 'visible') render(); }, 1000);
  // contagem de notas: mesma requisição da lista (dedupe em fetchBookNotes)
  const loadNotes = () => fetchBookNotes(ctx, bookId).then((ns) => { notes = ns; render(); }).catch(() => {});
  loadNotes();

  const refresh = coalesce(async () => {
    try {
      const r = await ctx.api(`/books/${bookId}`);
      if (r && r.entries) entriesF = r.entries;
      if (r && r.book) bookF = r.book;
    } catch { /* mantém o que tem */ }
    await fetchBookNotes(ctx, bookId).then((ns) => (notes = ns)).catch(() => {});
    render();
  }, 400);
  const off = ctx.onChange?.((ev) => {
    if (ev && ev.bookId && ev.bookId !== bookId) return;
    if (ev && ev.kind && !['shelf', 'session', 'note', 'book'].includes(ev.kind)) return;
    refresh();
  });

  return {
    refresh: () => refresh(),
    // o outro agente pode empurrar entries novas sem nova requisição
    update(next) { if (next && next.entries) entriesF = next.entries; if (next && next.book) bookF = next.book; render(); },
    destroy() {
      alive = false;
      clearInterval(tick);
      refresh.cancel();
      if (typeof off === 'function') off();
      container.classList.remove('nt-root');
      container.innerHTML = '';
    },
  };
}
