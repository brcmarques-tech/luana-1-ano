// Exportar as anotações de um livro em Markdown (baixa .md e copia)
import { esc } from '../../js/util.js';
import { fetchBookNotes, readCache, KINDS, nome } from './notas.js';

const dataLonga = (d) => d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });

const slug = (s) => String(s || 'livro').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'livro';

// cada linha do texto vira citação/continuação sem quebrar o Markdown
const quoteLines = (t) => String(t).split(/\r?\n/).map((l) => `> ${l}`.trimEnd()).join('\n');
const indent = (t, pre = '  ') => String(t).split(/\r?\n/).join('\n' + pre);

function blocoNota(n, me) {
  const tags = [];
  if (n.spoiler) tags.push('spoiler');
  if (n.hasPhoto) tags.push('com foto do trecho');
  const extra = tags.length ? ` *(${tags.join(' · ')})*` : '';
  let s;
  if (n.kind === 'citacao') {
    s = `${quoteLines(`“${n.text}”`)}\n>\n> — ${n.page != null ? `pág. ${n.page}` : 'sem página'}${extra}`;
  } else if (n.kind === 'destaque') {
    s = `- 🖍️ **${indent(n.text)}**${extra}`;
  } else if (n.kind === 'pergunta') {
    s = `- ❓ **Pergunta:** ${indent(n.text)}${extra}`;
  } else {
    s = `- 📝 ${indent(n.text)}${extra}`;
  }
  const cms = (n.comments || []).filter((c) => !c._pending);
  if (cms.length) {
    const pre = n.kind === 'citacao' ? '' : '  ';
    s += '\n' + cms.map((c) => `${pre}- 💬 **${c.user === me ? 'Eu' : nome(c.user)}:** ${indent(c.text, pre + '  ')}`).join('\n');
  }
  return s;
}

function secao(titulo, notas, me) {
  if (!notas.length) return '';
  const porPag = new Map();
  for (const n of [...notas].sort((a, b) => (a.page ?? 1e9) - (b.page ?? 1e9) || Date.parse(a.createdAt) - Date.parse(b.createdAt))) {
    const k = n.page == null ? 'Sem página' : `pág. ${n.page}`;
    if (!porPag.has(k)) porPag.set(k, []);
    porPag.get(k).push(n);
  }
  const resumo = Object.entries(KINDS).map(([k, K]) => [K, notas.filter((n) => n.kind === k).length]).filter(([, c]) => c)
    .map(([K, c]) => `${c} ${c > 1 ? K.plural.toLowerCase() : K.label.toLowerCase()}`).join(' · ');
  let out = `## ${titulo}\n\n_${resumo}_\n`;
  for (const [pag, ns] of porPag) {
    out += `\n### ${pag}\n\n` + ns.map((n) => blocoNota(n, me)).join('\n\n') + '\n';
  }
  return out;
}

// pura: fácil de testar
export function gerarMarkdown({ book, notes, me, other, soMinhas = false, agora = new Date() }) {
  const b = book || {};
  const minhas = notes.filter((n) => n.user === me && n.id);
  const dele = soMinhas ? [] : notes.filter((n) => n.user === other && n.id);
  let md = `# ${b.title || 'Livro'}\n`;
  if (b.subtitle) md += `\n*${b.subtitle}*\n`;
  const ficha = [];
  if (b.authors && b.authors.length) ficha.push(`**${b.authors.length > 1 ? 'Autores' : 'Autor(a)'}:** ${b.authors.join(', ')}`);
  const ed = [b.publisher, b.year].filter(Boolean).join(', ');
  if (ed) ficha.push(ed);
  if (b.pages) ficha.push(`${b.pages} páginas`);
  if (ficha.length) md += `\n${ficha.join(' · ')}\n`;
  md += `\n> Anotações exportadas do Nós 💛 em ${dataLonga(agora)} — ${minhas.length + dele.length} no total${soMinhas ? ' (só as minhas)' : ''}.\n\n`;
  const s1 = secao(`Minhas notas (${nome(me)})`, minhas, me);
  const s2 = secao(`Notas ${other === 'luana' ? 'da' : 'do'} ${nome(other)}`, dele, me);
  md += s1 || `## Minhas notas (${nome(me)})\n\n_Nenhuma anotação ainda._\n`;
  if (!soMinhas) md += '\n' + (s2 || `## Notas ${other === 'luana' ? 'da' : 'do'} ${nome(other)}\n\n_Nenhuma anotação ainda._\n`);
  return md.replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

async function copiar(txt) {
  try {
    await navigator.clipboard.writeText(txt);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = txt;
      ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch { return false; }
  }
}

function baixar(nomeArq, txt) {
  const url = URL.createObjectURL(new Blob([txt], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArq;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// abre a folha com a prévia; resolve com { markdown, soMinhas } ou null se fechar
export async function exportarNotas(ctx) {
  const { me, other } = ctx;
  const bookId = ctx.bookId || (ctx.book && ctx.book.id);
  if (!bookId) { ctx.toast?.('Abra um livro para exportar as notas'); return null; }
  let book = ctx.book;
  let notes = readCache(bookId) || [];
  let soMinhas = false;

  const ov = document.createElement('div');
  ov.className = 'nt-sheet-bg nt-root';
  ov.innerHTML = `<div class="nt-sheet" role="dialog" aria-label="Exportar notas">
    <div class="nt-sheet-grab"></div>
    <h3 class="nt-sheet-title">Exportar notas 📝</h3>
    <p class="nt-sheet-sub">Markdown com as citações, por página — bom de roteiro pros vídeos.</p>
    <label class="nt-toggle"><input type="checkbox" data-c="so"> Só as minhas</label>
    <pre class="nt-md" data-c="pre">Carregando…</pre>
    <div class="nt-row nt-end"><button type="button" class="nt-link" data-c="x">Fechar</button>
      <button type="button" class="nt-btn" data-c="go">⇩ Baixar .md e copiar</button></div></div>`;
  document.body.append(ov);
  const q = (s) => ov.querySelector(`[data-c="${s}"]`);
  const md = () => gerarMarkdown({ book, notes, me, other, soMinhas });
  const show = () => { q('pre').innerHTML = esc(md()); };
  if (notes.length || book) show();

  return new Promise((resolve) => {
    const close = (v) => { ov.remove(); resolve(v); };
    ov.addEventListener('click', (e) => { if (e.target === ov) close(null); });
    q('x').onclick = () => close(null);
    q('so').onchange = (e) => { soMinhas = e.target.checked; show(); };
    q('go').onclick = async () => {
      const txt = md();
      baixar(`${slug(book && book.title)}-notas${soMinhas ? '-minhas' : ''}.md`, txt);
      const ok = await copiar(txt);
      ctx.toast?.(ok ? 'Markdown baixado e copiado ✓' : 'Markdown baixado ✓ (não deu pra copiar)');
      close({ markdown: txt, soMinhas });
    };
    // dados frescos por baixo
    Promise.all([
      fetchBookNotes(ctx, bookId).then((ns) => { notes = ns; }).catch(() => {}),
      book ? null : Promise.resolve(ctx.api(`/books/${bookId}`)).then((r) => { book = r && r.book; }).catch(() => {}),
    ]).then(() => { if (ov.isConnected) show(); });
  });
}
