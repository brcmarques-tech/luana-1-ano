// 🎬 Filmes e séries para ver juntos: busca com capa (Wikipedia / TVmaze pelo servidor, sem chave),
// quero ver · vendo (temporada/episódio) · vimos (data), a nota de cada um, o veredito do casal
// e o "🎲 Sorteia o filme de hoje" com roleta.
import { folha, confirmar } from '../../fotos/js/nucleo.js';
import {
  api, toast, esc, S, nomeDe, fotoSrc, uid, colecao, criarOtimista, editarOtimista, apagarOtimista,
  notasLadoALado, ligarEstrelas, pintarVeredito, veredito, notaCurta, dataBonita, hojeISO, campoFoto, esperarFoto,
  confete, chips, vazio, cache,
} from './comum.js';

const col = colecao({ chave: 'filmes', caminho: '/listas/filmes', campo: 'filmes' });
const CAMINHO = '/listas/filmes';
const STATUS = { quero: '🍿 Quero ver', vendo: '▶️ Vendo', visto: '✅ Vimos' };
const FONTE = { wiki: 'Wikipédia', tvmaze: 'TVmaze', manual: 'adicionado à mão' };

let filtro = cache.get('listas.filmes.filtro') || 'quero';
let tipoBusca = 'filme';
let viva = null; // tela montada

export function preCarregar() { if (!col.carregou) col.recarregar(); }
let tRe = null;
export function aoMudarServidor() { clearTimeout(tRe); tRe = setTimeout(() => col.recarregar(), 200); }

const capaSrc = (f) => (f.capaFotoId ? fotoSrc({ id: f.capaFotoId }, { w: 400 }) : f.capa || '');
const capaImg = (f, cls = '') => {
  const src = capaSrc(f);
  const ini = esc((f.titulo || '?').slice(0, 1).toUpperCase());
  return src
    ? `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'${cls} sem-capa',textContent:'${f.tipo === 'serie' ? '📺' : '🎬'}'}))">`
    : `<span class="${cls} sem-capa" aria-hidden="true">${f.tipo === 'serie' ? '📺' : '🎬'}<b>${ini}</b></span>`;
};

function linhaStatus(f) {
  if (f.status === 'vendo') return f.tipo === 'serie' && (f.temporada || f.episodio) ? `▶️ T${f.temporada || 1} · E${f.episodio || 1}` : '▶️ vendo';
  if (f.status === 'visto') {
    const v = veredito(f.notas);
    const n = notaCurta(f.notas);
    return `${v.emoji} ${n || 'sem notas'}`;
  }
  return f.createdBy ? `💡 ${f.createdBy === S.me ? 'você' : esc(nomeDe(f.createdBy))}` : '';
}

function ordenar(lista) {
  const k = { quero: (f) => f.createdAt, vendo: (f) => f.updatedAt || f.createdAt, visto: (f) => f.vistoEm || f.updatedAt || '' }[filtro];
  return lista.slice().sort((a, b) => String(k(b)).localeCompare(String(k(a))));
}

// ===================== tela =====================
export function montar(view) {
  view.innerHTML = `
    <div class="busca">
      <label class="busca-campo"><span aria-hidden="true">🔎</span>
        <input id="f-q" type="search" placeholder="Buscar filme ou série…" enterkeyhint="search" autocomplete="off" maxlength="80" aria-label="Buscar filme ou série">
        <button type="button" class="busca-x" id="f-x" aria-label="Limpar busca" hidden>✕</button></label>
      <div class="seg mini" id="f-tipo"><button type="button" data-tipo="filme" class="on">🎬 Filme</button><button type="button" data-tipo="serie">📺 Série</button></div>
    </div>
    <div id="f-res" class="resultados" hidden></div>
    <div id="f-corpo"></div>`;
  const q = view.querySelector('#f-q');
  const res = view.querySelector('#f-res');
  const corpo = view.querySelector('#f-corpo');
  const bx = view.querySelector('#f-x');
  let tBusca = null;
  let ctl = null;
  let ultimo = '';

  const buscar = async () => {
    const termo = q.value.trim();
    bx.hidden = !q.value;
    if (termo.length < 2) { res.hidden = true; corpo.hidden = false; ultimo = ''; ctl?.abort(); return; }
    const chave = tipoBusca + ':' + termo.toLowerCase();
    if (chave === ultimo) return;
    ultimo = chave;
    ctl?.abort();
    ctl = new AbortController();
    res.hidden = false;
    corpo.hidden = true;
    res.innerHTML = '<div class="res-sk"><span class="sk"></span><span class="sk"></span><span class="sk"></span></div>';
    try {
      const r = await api(`/listas/busca?tipo=${tipoBusca}&q=${encodeURIComponent(termo)}`, { signal: ctl.signal });
      if (chave !== ultimo) return;
      pintarResultados(res, r.resultados || [], termo, r.falhou);
    } catch (e) {
      if (e.name === 'AbortError' || chave !== ultimo) return;
      res.innerHTML = `<p class="res-aviso">${e.status === 429 ? 'Muitas buscas seguidas — espera um pouquinho.' : 'A busca não respondeu agora.'}</p>${botaoManual(termo)}`;
    }
  };
  q.addEventListener('input', () => { clearTimeout(tBusca); tBusca = setTimeout(buscar, 350); bx.hidden = !q.value; });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(tBusca); buscar(); q.blur(); } });
  bx.addEventListener('click', () => { q.value = ''; buscar(); q.focus(); });
  view.querySelector('#f-tipo').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tipo]');
    if (!b || b.dataset.tipo === tipoBusca) return;
    tipoBusca = b.dataset.tipo;
    view.querySelectorAll('#f-tipo button').forEach((x) => x.classList.toggle('on', x === b));
    q.placeholder = tipoBusca === 'serie' ? 'Buscar série…' : 'Buscar filme…';
    ultimo = '';
    buscar();
  });

  res.addEventListener('click', async (e) => {
    const add = e.target.closest('[data-add]');
    if (add) {
      const a = JSON.parse(add.dataset.add);
      add.disabled = true;
      add.textContent = '✓';
      add.classList.add('feito');
      const r = await criarOtimista(col, CAMINHO, { clientId: uid(), status: 'quero', ...a }, 'filme').catch(() => null);
      if (r?.ja) toast('Esse já estava na lista 😉');
      else if (r) toast(`Entrou em “Quero ver” 🍿`);
      return;
    }
    const man = e.target.closest('[data-manual]');
    if (man) abrirManual(man.dataset.manual);
  });

  corpo.addEventListener('click', (e) => {
    const f = e.target.closest('[data-filtro]');
    if (f) { filtro = f.dataset.filtro; cache.set('listas.filmes.filtro', filtro); pintar(); return; }
    if (e.target.closest('[data-sortear]')) { sortear(); return; }
    if (e.target.closest('[data-manual]')) { abrirManual(''); return; }
    const c = e.target.closest('[data-id]');
    if (c) abrirDetalhe(c.dataset.id);
  });

  function pintar() {
    if (!col.itens) {
      corpo.innerHTML = '<div class="grade-cartazes"><span class="sk cartaz-sk"></span><span class="sk cartaz-sk"></span><span class="sk cartaz-sk"></span><span class="sk cartaz-sk"></span></div>';
      return;
    }
    const todos = col.itens;
    const n = (s) => todos.filter((f) => f.status === s).length;
    const lista = ordenar(todos.filter((f) => f.status === filtro));
    const queroN = n('quero');
    corpo.innerHTML = `
      <button type="button" class="sorteio" data-sortear ${queroN ? '' : 'disabled'}>
        <span class="dado" aria-hidden="true">🎲</span><span><strong>Sorteia o filme de hoje</strong><small>${queroN ? `entre ${queroN} na lista “quero ver”` : 'adicione filmes em “quero ver” primeiro'}</small></span></button>
      ${chips([{ v: 'quero', rotulo: STATUS.quero, n: queroN }, { v: 'vendo', rotulo: STATUS.vendo, n: n('vendo') }, { v: 'visto', rotulo: STATUS.visto, n: n('visto') }], filtro)}
      ${lista.length ? `<div class="grade-cartazes">${lista.map((f) => `
        <button type="button" class="cartaz${f._pend ? ' pend' : ''}" data-id="${esc(f.id)}" aria-label="${esc(f.titulo)}">
          <span class="cartaz-capa">${capaImg(f, 'cartaz-img')}${f.tipo === 'serie' ? '<span class="selo-serie">série</span>' : ''}</span>
          <span class="cartaz-tit">${esc(f.titulo)}</span>
          <span class="cartaz-sub">${f.ano ? f.ano + ' · ' : ''}${linhaStatus(f)}</span>
        </button>`).join('')}</div>`
      : vazio({ quero: '🍿', vendo: '📺', visto: '🎞️' }[filtro],
        { quero: 'Nada na fila ainda', vendo: 'Nada começado', visto: 'Nenhum visto ainda' }[filtro],
        { quero: 'Busque ali em cima e toque no ＋ para guardar o que vocês querem ver.', vendo: 'Quando começarem algo, marquem como “vendo” — dá para guardar a temporada e o episódio.', visto: 'Depois de ver, cada um dá a sua nota e sai o veredito do casal.' }[filtro])}
      <button type="button" class="link-manual" data-manual>✍️ Adicionar à mão</button>
      ${col.erro && !col.carregou ? '<p class="res-aviso">Sem conexão — mostrando o que estava guardado.</p>' : ''}`;
  }

  const solta = col.aoMudar(() => { pintar(); viva?.aoMudar?.(); });
  pintar();
  col.recarregar();
  viva = {};
  return { destroy() { solta(); ctl?.abort(); clearTimeout(tBusca); viva = null; } };
}

function botaoManual(termo) {
  return `<button type="button" class="res-manual" data-manual="${esc(termo)}">✍️ Não achou? Adicionar ${termo ? `“${esc(termo)}”` : ''} à mão</button>`;
}

function pintarResultados(res, lista, termo, falhou) {
  const naLista = (a) => (col.itens || []).some((f) => (f.fonte === a.fonte && f.fonteId === a.fonteId) || (f.titulo.toLowerCase() === a.titulo.toLowerCase() && (f.ano || 0) === (a.ano || 0)));
  if (!lista.length) {
    res.innerHTML = `<p class="res-aviso">${falhou ? 'A busca não respondeu agora.' : `Nada encontrado para “${esc(termo)}”.`}</p>${botaoManual(termo)}`;
    return;
  }
  res.innerHTML = `<ul class="res-lista">${lista.map((a) => {
    const ja = naLista(a);
    const dados = { tipo: a.tipo, titulo: a.titulo, ano: a.ano, capa: a.capa, fonte: a.fonte, fonteId: a.fonteId, sinopse: a.sinopse };
    return `<li class="res-item">
      ${a.capa ? `<img class="res-capa" src="${esc(a.capa)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : `<span class="res-capa sem-capa">${a.tipo === 'serie' ? '📺' : '🎬'}</span>`}
      <span class="res-txt"><strong>${esc(a.titulo)}</strong><small>${a.ano || ''}${a.ano ? ' · ' : ''}${a.tipo === 'serie' ? 'série' : 'filme'} · ${FONTE[a.fonte]}</small>
        ${a.sinopse ? `<em>${esc(a.sinopse)}</em>` : ''}</span>
      <button type="button" class="res-add${ja ? ' feito' : ''}" ${ja ? 'disabled aria-label="Já está na lista"' : `aria-label="Adicionar ${esc(a.titulo)} em quero ver"`} data-add='${esc(JSON.stringify(dados))}'>${ja ? '✓' : '＋'}</button>
    </li>`;
  }).join('')}</ul>${botaoManual(termo)}`;
}

// ===================== adicionar à mão =====================
function abrirManual(titulo) {
  let tipo = tipoBusca;
  let status = 'quero';
  const foto = campoFoto({ rotulo: 'Capa (opcional)' });
  folha(`<h2 class="folha-titulo">✍️ Adicionar à mão</h2>
    <div class="seg mini" data-tipo-m><button type="button" data-t="filme" class="${tipo === 'filme' ? 'on' : ''}">🎬 Filme</button><button type="button" data-t="serie" class="${tipo === 'serie' ? 'on' : ''}">📺 Série</button></div>
    <label>Título<input data-tit maxlength="120" value="${esc(titulo)}" placeholder="ex.: Central do Brasil" autocomplete="off"></label>
    <label>Ano (opcional)<input data-ano type="number" inputmode="numeric" min="1880" max="2100" placeholder="ex.: 1998"></label>
    <div class="campo-rotulo">Capa</div><div data-foto></div>
    <div class="campo-rotulo">Status</div>
    <div class="seg mini" data-st-m>${Object.entries(STATUS).map(([k, v]) => `<button type="button" data-s="${k}" class="${k === status ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div class="folha-acoes"><button type="button" class="btn ghost" data-v="0">Cancelar</button><button type="button" class="btn primary" data-salvar>Adicionar</button></div>`,
  (el, fechar) => {
    el.querySelector('[data-foto]').append(foto.el);
    const tit = el.querySelector('[data-tit]');
    setTimeout(() => { if (!tit.value) tit.focus(); }, 250);
    el.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-t]');
      if (t) { tipo = t.dataset.t; el.querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('on', x === t)); return; }
      const s = e.target.closest('[data-s]');
      if (s) { status = s.dataset.s; el.querySelectorAll('[data-s]').forEach((x) => x.classList.toggle('on', x === s)); return; }
      if (e.target.closest('[data-v="0"]')) { fechar(); return; }
      const b = e.target.closest('[data-salvar]');
      if (!b) return;
      const titulo = tit.value.trim();
      if (!titulo) { tit.classList.add('faltando'); tit.focus(); return; }
      const fotoId = await esperarFoto(foto, b);
      if (fotoId === undefined) return;
      const ano = Number(el.querySelector('[data-ano]').value) || null;
      fechar();
      criarOtimista(col, CAMINHO, { clientId: uid(), tipo, titulo, ano: ano && ano >= 1880 && ano <= 2100 ? ano : null, capaFotoId: fotoId || null, fonte: 'manual', status }, 'filme')
        .then(() => { toast('Adicionado 🎬'); if (status !== filtro) { filtro = status; cache.set('listas.filmes.filtro', filtro); col.avisar(); } }, () => {});
    });
  });
}

// ===================== detalhe =====================
function abrirDetalhe(id) {
  const f0 = col.achar(id);
  if (!f0) return;
  if (f0._pend) { toast('Salvando… um instante'); return; }
  let temporadas = null;
  let tSalvar = null;
  folha(`<div class="det">
      <div class="det-topo">${capaImg(f0, 'det-capa')}
        <div class="det-info"><h2 class="folha-titulo">${esc(f0.titulo)}</h2>
          <p class="muted pequeno">${[f0.ano, f0.tipo === 'serie' ? 'série' : 'filme', f0.fonte !== 'manual' ? 'via ' + FONTE[f0.fonte] : null].filter(Boolean).join(' · ')}</p>
          <p class="muted pequeno">💡 ${f0.createdBy === S.me ? 'você colocou' : esc(nomeDe(f0.createdBy)) + ' colocou'}</p></div></div>
      ${f0.sinopse ? `<p class="det-sinopse" data-sinopse>${esc(f0.sinopse)}</p>` : ''}
      <div class="seg det-status" data-status>${Object.entries(STATUS).map(([k, v]) => `<button type="button" data-st="${k}">${v}</button>`).join('')}</div>
      <div data-sub></div>
      <h3 class="det-h">Nossas notas</h3>
      <div data-notas></div>
      <div class="folha-acoes"><button type="button" class="btn perigo" data-apagar>🗑 Tirar da lista</button><button type="button" class="btn primary" data-ok>Pronto</button></div>
    </div>`,
  (el, fechar) => {
    const f = () => col.achar(id) || f0;
    const salvar = (patch) => editarOtimista(col, CAMINHO, id, patch, patch, 'filme');

    const pintarStatus = () => {
      const x = f();
      el.querySelectorAll('[data-st]').forEach((b) => b.classList.toggle('on', b.dataset.st === x.status));
      const sub = el.querySelector('[data-sub]');
      if (x.status === 'vendo' && x.tipo === 'serie') {
        const t = x.temporada || 1;
        const ep = x.episodio || 1;
        const maxEp = temporadas?.find((s) => s.numero === t)?.episodios;
        sub.innerHTML = `<div class="ep">
          <div class="ep-c"><small>temporada</small><div class="passo"><button type="button" data-p="t-">−</button><b>${t}</b><button type="button" data-p="t+">＋</button></div>${temporadas?.length ? `<small class="muted">de ${temporadas.length}</small>` : ''}</div>
          <div class="ep-c"><small>episódio</small><div class="passo"><button type="button" data-p="e-">−</button><b>${ep}</b><button type="button" data-p="e+">＋</button></div>${maxEp ? `<small class="muted">de ${maxEp}</small>` : ''}</div></div>`;
      } else if (x.status === 'visto') {
        sub.innerHTML = `<label class="det-data">Vimos em<input type="date" data-visto value="${esc(x.vistoEm || hojeISO())}" max="${hojeISO()}"></label>`;
      } else sub.innerHTML = '';
    };
    const pintarNotas = (tudo = true) => {
      const x = f();
      const box = el.querySelector('[data-notas]');
      if (tudo) {
        box.innerHTML = notasLadoALado(x.notas, x.comentarios, { comComentario: true });
        ligarEstrelas(box.querySelector('[data-minhas-estrelas]'), x.notas?.[S.me] || 0, (n) => {
          const notas = { ...f().notas, [S.me]: n };
          pintarVeredito(box, notas);
          editarOtimista(col, CAMINHO, id, { notas }, { nota: n }, 'filme');
        });
        const ta = box.querySelector('[data-meu-coment]');
        ta.addEventListener('change', () => {
          const c = ta.value.trim();
          editarOtimista(col, CAMINHO, id, { comentarios: { ...f().comentarios, [S.me]: c || null } }, { comentario: c || null }, 'filme');
        });
      } else {
        // tempo real: só o lado do outro e o veredito (não mexe no que eu estou digitando)
        const outro = S.other || (S.me === 'bruno' ? 'luana' : 'bruno');
        const lado = box.querySelector(`[data-lado="${outro}"]`);
        if (lado) {
          const tmp = document.createElement('div');
          tmp.innerHTML = notasLadoALado(x.notas, x.comentarios, { comComentario: true });
          lado.replaceWith(tmp.querySelector(`[data-lado="${outro}"]`));
        }
        pintarVeredito(box, x.notas);
      }
    };
    pintarStatus();
    pintarNotas();
    if (f0.tipo === 'serie' && f0.fonte === 'tvmaze') {
      api('/listas/temporadas?tvmaze=' + encodeURIComponent(f0.fonteId)).then((r) => { temporadas = r.temporadas; pintarStatus(); }, () => {});
    }
    if (viva) viva.aoMudar = () => { if (!col.achar(id)) { fechar(); return; } pintarStatus(); pintarNotas(false); };

    el.addEventListener('change', (e) => {
      if (e.target.matches('[data-visto]') && e.target.value) salvar({ vistoEm: e.target.value });
    });
    el.addEventListener('click', async (e) => {
      if (e.target.closest('[data-sinopse]')) { e.target.closest('[data-sinopse]').classList.toggle('aberta'); return; }
      const st = e.target.closest('[data-st]');
      if (st && st.dataset.st !== f().status) {
        const patch = { status: st.dataset.st };
        if (st.dataset.st === 'visto' && !f().vistoEm) patch.vistoEm = hojeISO();
        if (st.dataset.st === 'vendo' && f().tipo === 'serie' && !f().temporada) Object.assign(patch, { temporada: 1, episodio: 1 });
        const prom = salvar(patch);
        pintarStatus();
        if (st.dataset.st === 'visto') { confete(30); toast('Visto! Agora deem as notas ⭐'); }
        await prom;
        return;
      }
      const p = e.target.closest('[data-p]');
      if (p) {
        const x = f();
        let t = x.temporada || 1;
        let ep = x.episodio || 1;
        const maxEp = temporadas?.find((s) => s.numero === t)?.episodios;
        if (p.dataset.p === 't+') { if (!temporadas?.length || t < temporadas.length) { t++; ep = 1; } }
        if (p.dataset.p === 't-') { t = Math.max(1, t - 1); ep = 1; }
        if (p.dataset.p === 'e+') { if (maxEp && ep >= maxEp && (!temporadas || t < temporadas.length)) { t++; ep = 1; toast(`Temporada ${t}! 🎉`); } else ep++; }
        if (p.dataset.p === 'e-') ep = Math.max(1, ep - 1);
        const ant = col.achar(id);
        col.trocar(id, { ...ant, temporada: t, episodio: ep });
        pintarStatus();
        clearTimeout(tSalvar);
        tSalvar = setTimeout(() => salvar({ temporada: t, episodio: ep }), 600);
        return;
      }
      if (e.target.closest('[data-ok]')) { fechar(); return; }
      if (e.target.closest('[data-apagar]')) {
        if (await confirmar('Tirar da lista?', `“${f().titulo}” sai da lista dos dois (as notas também).`, 'Tirar', true)) {
          fechar();
          apagarOtimista(col, CAMINHO, id);
        }
      }
    });
  }).then(() => {
    if (tSalvar) { clearTimeout(tSalvar); const x = col.achar(id); if (x) editarOtimista(col, CAMINHO, id, {}, { temporada: x.temporada, episodio: x.episodio }, 'filme'); }
    if (viva) viva.aoMudar = null;
  });
}

// ===================== 🎲 sorteio =====================
function sortear() {
  const quero = (col.itens || []).filter((f) => f.status === 'quero' && !f._pend);
  if (!quero.length) { toast('Coloque filmes em “quero ver” primeiro 🍿'); return; }
  let soFilmes = quero.some((f) => f.tipo === 'filme');
  let ganhador = null;
  const reduz = matchMedia('(prefers-reduced-motion: reduce)').matches;
  folha(`<h2 class="folha-titulo">🎲 O filme de hoje é…</h2>
    <div class="roleta" data-roleta><div class="roleta-fita" data-fita></div><span class="roleta-seta" aria-hidden="true"></span></div>
    <p class="roleta-res" data-res aria-live="polite">&nbsp;</p>
    ${quero.some((f) => f.tipo === 'serie') && quero.some((f) => f.tipo === 'filme') ? `<div class="chips centro" data-so><button type="button" class="chip-f${soFilmes ? ' on' : ''}" data-so-v="1">🎬 só filmes</button><button type="button" class="chip-f${soFilmes ? '' : ' on'}" data-so-v="0">🎬📺 filmes e séries</button></div>` : ''}
    <div class="folha-acoes"><button type="button" class="btn ghost" data-de-novo>🎲 De novo</button><button type="button" class="btn primary" data-bora disabled>▶️ Bora ver!</button></div>`,
  (el, fechar) => {
    const fita = el.querySelector('[data-fita]');
    const resEl = el.querySelector('[data-res]');
    const bora = el.querySelector('[data-bora]');
    const girar = () => {
      const pool = quero.filter((f) => !soFilmes || f.tipo === 'filme');
      if (!pool.length) return;
      ganhador = pool[Math.floor(Math.random() * pool.length)];
      bora.disabled = true;
      resEl.innerHTML = '&nbsp;';
      const N = reduz ? 1 : 34;
      const alvo = N - 4 < 0 ? 0 : N - 4;
      const seq = [];
      for (let i = 0; i < N; i++) seq.push(i === alvo ? ganhador : pool[Math.floor(Math.random() * pool.length)]);
      fita.style.transition = 'none';
      fita.style.transform = 'translateX(0)';
      fita.innerHTML = seq.map((x, i) => `<span class="roleta-item${i === alvo ? ' alvo' : ''}">${capaImg(x, 'roleta-img')}<small>${esc(x.titulo)}</small></span>`).join('');
      const item = fita.children[alvo];
      const box = el.querySelector('[data-roleta]');
      const fim = () => {
        item.classList.add('ganhou');
        resEl.innerHTML = `<strong>${esc(ganhador.titulo)}</strong>${ganhador.ano ? ` <span class="muted">(${ganhador.ano})</span>` : ''} 🍿`;
        bora.disabled = false;
        if (navigator.vibrate) navigator.vibrate([20, 40, 30]);
        confete(36);
      };
      requestAnimationFrame(() => {
        const dx = item.offsetLeft + item.offsetWidth / 2 - box.clientWidth / 2;
        if (reduz) { fita.style.transform = `translateX(${-dx}px)`; fim(); return; }
        // um pouco fora do centro no fim, para parecer roleta de verdade
        const jitter = (Math.random() - 0.5) * item.offsetWidth * 0.5;
        requestAnimationFrame(() => {
          fita.style.transition = 'transform 3.6s cubic-bezier(.08,.72,.12,1)';
          fita.style.transform = `translateX(${-(dx + jitter)}px)`;
          let feito = false;
          const acabou = () => { if (feito) return; feito = true; fim(); };
          fita.addEventListener('transitionend', acabou, { once: true });
          setTimeout(acabou, 3900);
        });
      });
    };
    el.addEventListener('click', async (e) => {
      const so = e.target.closest('[data-so-v]');
      if (so) { soFilmes = so.dataset.soV === '1'; el.querySelectorAll('[data-so-v]').forEach((b) => b.classList.toggle('on', b === so)); girar(); return; }
      if (e.target.closest('[data-de-novo]')) { girar(); return; }
      if (e.target.closest('[data-bora]') && ganhador) {
        const g = ganhador;
        fechar();
        await editarOtimista(col, CAMINHO, g.id, { status: 'vendo' }, { status: 'vendo', ...(g.tipo === 'serie' ? { temporada: 1, episodio: 1 } : {}) }, 'filme');
        filtro = 'vendo';
        cache.set('listas.filmes.filtro', filtro);
        col.avisar();
        toast(`Bom ${g.tipo === 'serie' ? 'episódio' : 'filme'}! 🍿`);
      }
    });
    setTimeout(girar, 220);
  }, { classe: 'folha-roleta' });
}
