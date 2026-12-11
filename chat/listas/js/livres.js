// 📝 Listas livres (mercado, coisas para a casa, nomes de pets…): itens marcáveis,
// compartilhados e em tempo real — o check de um aparece na hora para o outro.
import { folha, confirmar, api } from '../../fotos/js/nucleo.js';
import { toast, esc, S, nomeDe, avatarSrc, uid, colecao, cache, vazio } from './comum.js';

const col = colecao({ chave: 'livres', caminho: '/listas/livres', campo: 'listas' });
let aberta = cache.get('listas.livres.aberta') || null;

export function preCarregar() { if (!col.carregou) col.recarregar(); }
let tRe = null;
export function aoMudarServidor() { clearTimeout(tRe); tRe = setTimeout(() => col.recarregar(), 120); }

const SUGESTOES = [['🛒', 'Mercado'], ['🏠', 'Coisas para a casa'], ['🐶', 'Nomes de pets'], ['✈️', 'Mala de viagem']];
const EMOJIS = ['📝', '🛒', '🏠', '🐶', '✈️', '🎄', '🍳', '💡', '🎁', '📚', '🌱', '💍'];

// escrita de item: muda local já; o servidor confirma (e o outro recebe o nos:update)
async function escreverItem(fn, desfazer) {
  try { return await col.escrever(fn); } catch (e) {
    desfazer?.();
    col.avisar();
    toast('Não salvou: ' + (e.message || 'erro'));
    return null;
  }
}

export function montar(view) {
  view.innerHTML = '<div id="v-corpo"></div>';
  const corpo = view.querySelector('#v-corpo');
  let foco = false; // manter o foco no campo de item depois de adicionar

  const lista = () => (col.itens || []).find((l) => l.id === aberta) || null;

  corpo.addEventListener('click', async (e) => {
    const ab = e.target.closest('[data-abrir]');
    if (ab) { aberta = ab.dataset.abrir; cache.set('listas.livres.aberta', aberta); pintar(); return; }
    if (e.target.closest('[data-nova]')) { novaLista(); return; }
    const sug = e.target.closest('[data-sug]');
    if (sug) { const [emoji, titulo] = JSON.parse(sug.dataset.sug); criarLista(titulo, emoji); return; }
    const chk = e.target.closest('[data-chk]');
    if (chk) { alternar(chk.dataset.chk); return; }
    const del = e.target.closest('[data-del]');
    if (del) { apagarItem(del.dataset.del); return; }
    if (e.target.closest('[data-limpar]')) { limpar(); return; }
    if (e.target.closest('[data-menu]')) { menu(); }
  });
  corpo.addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = e.target.querySelector('input');
    const t = inp.value.trim();
    if (!t) return;
    inp.value = '';
    foco = true;
    // vários de uma vez: "leite, pão, ovos"
    for (const parte of t.split(/\s*[,;\n]\s*/).filter(Boolean).slice(0, 30)) addItem(parte.slice(0, 200));
  });

  async function criarLista(titulo, emoji) {
    const clientId = uid();
    const tmp = { id: 'tmp-' + clientId, clientId, titulo, emoji, itens: [], _pend: true, createdBy: S.me, createdAt: new Date().toISOString() };
    col.itens = [...(col.itens || []), tmp];
    aberta = tmp.id;
    col.avisar();
    const r = await escreverItem(() => api('/listas/livres', { method: 'POST', body: { clientId, titulo, emoji } }), () => { col.itens = col.itens.filter((x) => x.id !== tmp.id); aberta = null; });
    if (!r) return;
    col.itens = col.itens.map((x) => (x.id === tmp.id ? { ...r.lista, itens: [...r.lista.itens, ...x.itens.filter((i) => i._pend)] } : x));
    if (aberta === tmp.id) aberta = r.lista.id;
    cache.set('listas.livres.aberta', aberta);
    foco = true;
    col.avisar();
  }

  function novaLista() {
    let emoji = '📝';
    folha(`<h2 class="folha-titulo">📝 Nova lista</h2>
      <label>Nome<input data-tit maxlength="120" placeholder="ex.: mercado, nomes de pets…" autocomplete="off"></label>
      <div class="campo-rotulo">Emoji</div>
      <div class="emojis" data-emojis>${EMOJIS.map((x) => `<button type="button" data-e="${x}" class="${x === emoji ? 'on' : ''}">${x}</button>`).join('')}</div>
      <div class="folha-acoes"><button type="button" class="btn ghost" data-v="0">Cancelar</button><button type="button" class="btn primary" data-salvar>Criar</button></div>`,
    (el, fechar) => {
      const tit = el.querySelector('[data-tit]');
      setTimeout(() => tit.focus(), 250);
      const salvar = () => {
        const t = tit.value.trim();
        if (!t) { tit.classList.add('faltando'); tit.focus(); return; }
        fechar();
        criarLista(t, emoji);
      };
      tit.addEventListener('keydown', (e) => { if (e.key === 'Enter') salvar(); });
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-e]');
        if (b) { emoji = b.dataset.e; el.querySelectorAll('[data-e]').forEach((x) => x.classList.toggle('on', x === b)); return; }
        if (e.target.closest('[data-v="0"]')) fechar();
        if (e.target.closest('[data-salvar]')) salvar();
      });
    }, { classe: 'curta' });
  }

  async function addItem(texto) {
    const l = lista();
    if (!l) return;
    const clientId = uid();
    const tmp = { id: 'tmp-' + clientId, clientId, listaId: l.id, texto, feito: false, _pend: true, createdBy: S.me, createdAt: new Date().toISOString() };
    l.itens = [...l.itens, tmp];
    col.avisar();
    if (l._pend) return; // a lista ainda está nascendo: o item vai junto quando ela chegar (raro)
    const r = await escreverItem(() => api(`/listas/livres/${l.id}/itens`, { method: 'POST', body: { clientId, texto } }), () => { l.itens = l.itens.filter((i) => i.id !== tmp.id); });
    if (!r) return;
    const atual = (col.itens || []).find((x) => x.id === l.id);
    if (atual) { atual.itens = atual.itens.map((i) => (i.id === tmp.id ? r.item : i)); col.avisar(); }
  }

  function achaItem(id) {
    for (const l of col.itens || []) { const i = l.itens.find((x) => x.id === id); if (i) return [l, i]; }
    return [];
  }

  async function alternar(id) {
    const [, it] = achaItem(id);
    if (!it || it._pend) return;
    const antes = { feito: it.feito, feitoPor: it.feitoPor };
    it.feito = !it.feito;
    it.feitoPor = it.feito ? S.me : null;
    if (navigator.vibrate) navigator.vibrate(8);
    col.avisar();
    await escreverItem(() => api('/listas/itens/' + id, { method: 'PUT', body: { feito: it.feito } }), () => Object.assign(it, antes));
  }

  async function apagarItem(id) {
    const [l, it] = achaItem(id);
    if (!it || it._pend) return;
    const pos = l.itens.indexOf(it);
    l.itens = l.itens.filter((x) => x !== it);
    col.avisar();
    await escreverItem(() => api('/listas/itens/' + id, { method: 'DELETE' }), () => { l.itens.splice(pos, 0, it); });
  }

  async function limpar() {
    const l = lista();
    if (!l) return;
    const n = l.itens.filter((i) => i.feito).length;
    if (!n || !(await confirmar(`Tirar ${n} marcado${n > 1 ? 's' : ''}?`, 'Somem da lista dos dois.', 'Tirar'))) return;
    const antes = l.itens;
    l.itens = l.itens.filter((i) => !i.feito);
    col.avisar();
    await escreverItem(() => api(`/listas/livres/${l.id}/feitos`, { method: 'DELETE' }), () => { l.itens = antes; });
  }

  function menu() {
    const l = lista();
    if (!l || l._pend) return;
    folha(`<h2 class="folha-titulo">${esc(l.emoji || '📝')} ${esc(l.titulo)}</h2>
      <label>Nome<input data-tit maxlength="120" value="${esc(l.titulo)}" autocomplete="off"></label>
      <div class="emojis">${EMOJIS.map((x) => `<button type="button" data-e="${x}" class="${x === l.emoji ? 'on' : ''}">${x}</button>`).join('')}</div>
      <div class="folha-acoes"><button type="button" class="btn perigo" data-apagar>🗑 Apagar lista</button><button type="button" class="btn primary" data-salvar>Salvar</button></div>`,
    (el, fechar) => {
      let emoji = l.emoji;
      el.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-e]');
        if (b) { emoji = b.dataset.e; el.querySelectorAll('[data-e]').forEach((x) => x.classList.toggle('on', x === b)); return; }
        if (e.target.closest('[data-salvar]')) {
          const titulo = el.querySelector('[data-tit]').value.trim();
          if (!titulo) return;
          fechar();
          const antes = { titulo: l.titulo, emoji: l.emoji };
          Object.assign(l, { titulo, emoji });
          col.avisar();
          await escreverItem(() => api('/listas/livres/' + l.id, { method: 'PUT', body: { titulo, emoji } }), () => Object.assign(l, antes));
          return;
        }
        if (e.target.closest('[data-apagar]')) {
          if (!(await confirmar('Apagar a lista inteira?', `“${l.titulo}” e os ${l.itens.length} itens somem para os dois.`, 'Apagar', true))) return;
          fechar();
          const antes = col.itens;
          col.itens = col.itens.filter((x) => x.id !== l.id);
          aberta = col.itens[0]?.id || null;
          col.avisar();
          await escreverItem(() => api('/listas/livres/' + l.id, { method: 'DELETE' }), () => { col.itens = antes; });
        }
      });
    }, { classe: 'curta' });
  }

  function pintar() {
    if (!col.itens) {
      corpo.innerHTML = '<div class="lista-sk"><span class="sk"></span><span class="sk"></span><span class="sk"></span></div>';
      return;
    }
    const ls = col.itens;
    if (!ls.length) {
      corpo.innerHTML = vazio('📝', 'Nenhuma lista ainda', 'Criem listas de vocês — os dois veem e marcam na hora.',
        `<div class="sugestoes">${SUGESTOES.map((s) => `<button type="button" class="chip-f" data-sug='${esc(JSON.stringify(s))}'>${s[0]} ${esc(s[1])}</button>`).join('')}</div>
         <button type="button" class="btn primary" data-nova>＋ Nova lista</button>`);
      return;
    }
    if (!ls.some((l) => l.id === aberta)) aberta = ls[0].id;
    const l = lista();
    const falta = l.itens.filter((i) => !i.feito);
    const feitos = l.itens.filter((i) => i.feito);
    const ativo = document.activeElement?.matches?.('[data-novo-item]');
    const digitando = corpo.querySelector('[data-novo-item]')?.value || '';
    const item = (i) => `<li class="item${i.feito ? ' feito' : ''}${i._pend ? ' pend' : ''}">
        <button type="button" class="check${i.feito ? ' on' : ''}" data-chk="${esc(i.id)}" aria-pressed="${i.feito}" aria-label="${i.feito ? 'Desmarcar' : 'Marcar'} ${esc(i.texto)}">✓</button>
        <span class="item-txt">${esc(i.texto)}</span>
        ${i.feito && i.feitoPor ? `<img class="av" src="${avatarSrc(i.feitoPor)}" alt="${i.feitoPor === S.me ? 'você marcou' : esc(nomeDe(i.feitoPor)) + ' marcou'}" title="${i.feitoPor === S.me ? 'você marcou' : esc(nomeDe(i.feitoPor)) + ' marcou'}" width="22" height="22">` : ''}
        <button type="button" class="item-x" data-del="${esc(i.id)}" aria-label="Apagar ${esc(i.texto)}">✕</button></li>`;
    corpo.innerHTML = `
      <div class="abas-listas" role="tablist">${ls.map((x) => {
        const n = x.itens.filter((i) => !i.feito).length;
        return `<button type="button" role="tab" aria-selected="${x.id === aberta}" class="aba-lista${x.id === aberta ? ' on' : ''}" data-abrir="${esc(x.id)}">${esc(x.emoji || '📝')} ${esc(x.titulo)}${n ? ` <b>${n}</b>` : ''}</button>`;
      }).join('')}<button type="button" class="aba-lista nova" data-nova aria-label="Nova lista">＋</button></div>
      <section class="lista-livre">
        <header class="lista-topo"><h2>${esc(l.emoji || '📝')} ${esc(l.titulo)}</h2><button type="button" class="icone-btn" data-menu aria-label="Opções da lista">⋯</button></header>
        <form class="add-item" autocomplete="off"><input data-novo-item maxlength="400" placeholder="Adicionar item…" enterkeyhint="done" aria-label="Novo item"><button type="submit" class="btn mini primary" aria-label="Adicionar">＋</button></form>
        ${l.itens.length ? `<ul class="itens">${falta.map(item).join('')}</ul>
          ${feitos.length ? `<div class="feitos-topo"><span class="muted pequeno">✓ ${feitos.length} marcado${feitos.length > 1 ? 's' : ''}</span><button type="button" class="btn mini ghost" data-limpar>🧹 Tirar marcados</button></div><ul class="itens">${feitos.map(item).join('')}</ul>` : ''}`
        : '<p class="muted centro pequeno">Lista vazia — escreva ali em cima (dá para pôr vários separados por vírgula).</p>'}
      </section>
      ${col.erro && !col.carregou ? '<p class="res-aviso">Sem conexão — mostrando o que estava guardado.</p>' : ''}`;
    const campo = corpo.querySelector('[data-novo-item]');
    if (campo && digitando) campo.value = digitando; // tempo real não apaga o que está sendo escrito
    if (ativo || foco) { foco = false; campo?.focus({ preventScroll: true }); }
  }

  const solta = col.aoMudar(pintar);
  pintar();
  col.recarregar();
  return { destroy() { solta(); } };
}
