// Página do jogo: capa grande com fundo desfocado, status, quando/horas/plataforma/mundo,
// nota de cada um, galeria de prints nossos (tela cheia) e as anotações dos dois.
import { api, esc, $, toast, folha, confirmar, S, abrirCamada, fotoSrc, baixarFoto, avatarSrc, nomeDe, uid } from '../../fotos/js/nucleo.js';
import { abrirVisor } from '../../fotos/js/visor.js';
import { textoProgresso, ligarSoltar, recusa } from '../../fotos/js/envio.js';
import {
  D, STATUS, ORDEM_STATUS, TIPOS, PLATAFORMAS, aoMudar, avisar, carregarJogo, carregarLista, acharJogo, mudarJogo, idReal, fila,
  capaHtml, capaSrc, estrelasHtml, quandoTxt, horasTxt, dataTxt, escolherArquivos,
} from './comum.js';

let atual = null; // id do jogo aberto
let tirarCamada = null;
let filtro = '';
const envios = []; // itens da fila indo para a galeria do jogo aberto: { it, jogoId }
const el = () => $('pagina');

aoMudar((o) => {
  if (o.trocou && o.trocou.de === atual) {
    if (!o.trocou.para) { fechar(); return; }
    atual = o.trocou.para;
    for (const e of envios) if (e.jogoId === o.trocou.de) e.jogoId = atual;
  }
  if (!atual || el().hidden) return;
  if (o.envio) { pintarEnvio(o.envio); return; }
  if (o.jogo === atual || o.trocou || (o.lista && !D.detalhes.get(atual))) pintar();
});

export function abrir(id) {
  if (atual && !el().hidden) { atual = id; filtro = ''; pintar(); el().scrollTop = 0; carregar(); return; }
  atual = id;
  filtro = '';
  el().hidden = false;
  el().scrollTop = 0;
  document.body.classList.add('com-pagina');
  pintar();
  tirarCamada = abrirCamada(() => {
    el().hidden = true;
    el().replaceChildren();
    document.body.classList.remove('com-pagina');
    atual = null;
    tirarCamada = null;
  });
  carregar();
}

function fechar() { tirarCamada?.(); }

export function abrirEAnotar(id) {
  abrir(id);
  anotar();
}

async function carregar() {
  const id = atual;
  if (!id || id.startsWith('tmp-')) return;
  try { await carregarJogo(id); } catch (e) {
    if (e.status === 404) { toast('Esse jogo saiu da estante'); fechar(); carregarLista().catch(() => {}); }
  }
}

export function revalidar(id) {
  if (atual && (!id || id === atual)) carregar();
}

// ===================== desenho =====================
const det = () => D.detalhes.get(atual);
const jogo = () => det()?.jogo || acharJogo(atual);

function minhasEstrelas(n) {
  let s = '';
  for (let i = 1; i <= 5; i++) s += `<button type="button" class="${i <= (n || 0) ? 'cheia' : ''}" data-nota="${i}" aria-label="${i} estrela${i > 1 ? 's' : ''}">★</button>`;
  return `<span class="estrelas minhas" role="group" aria-label="Minha nota">${s}</span>`;
}

function notaLinha(u, j) {
  const n = j.notas?.[u] ?? null;
  const eu = u === S.me;
  return `<div class="nota-linha">
    <img class="av" src="${avatarSrc(u)}" alt="" width="34" height="34">
    <span class="nota-quem">${esc(nomeDe(u))}${eu ? ' <small>(você)</small>' : ''}</span>
    ${eu ? minhasEstrelas(n) : n ? estrelasHtml(n, { tam: 20 }) : '<span class="muted pequeno">ainda sem nota</span>'}
  </div>`;
}

function infoLinha(campo, ico, rot, val, vazio) {
  return `<button type="button" class="info-linha" data-editar="${campo}">
    <span class="info-ico" aria-hidden="true">${ico}</span>
    <span class="info-rot">${rot}</span>
    <span class="info-val ${val ? '' : 'vazio'}">${val ? esc(val) : vazio}</span>
  </button>`;
}

function overlayEnvio(it) {
  if (!it || it.estado === 'pronto') return '';
  if (it.estado === 'erro') return `<span class="envio erro"><span>⚠ ${esc(it.erro || 'falhou')}</span><button type="button" class="tentar" data-tentar="${esc(it.id)}">↻ tentar</button></span>`;
  const p = it.estado === 'enviando' ? it.pct || 0 : it.estado === 'salvando' ? 100 : 0;
  return `<span class="envio" title="${esc(textoProgresso(it))}"><span class="anel" style="--p:${p}" data-t="${it.estado === 'enviando' ? p + '%' : '…'}"></span></span>`;
}

function galeriaHtml(j) {
  const fotos = j.fotos || [];
  const subindo = envios.filter((e) => e.jogoId === atual && !e.pronto);
  const cel = fotos.map((p, i) => `<button type="button" class="print" data-foto="${i}" aria-label="Abrir print ${i + 1}" ${p.thumb ? `style="background-image:url('${p.thumb}')"` : ''}>
      <img src="${esc(fotoSrc(p, { w: 400 }))}" alt="" loading="lazy" decoding="async" onload="this.classList.add('ok')"></button>`).join('')
    + subindo.map((e) => `<span class="print subindo" data-up="${esc(e.it.id)}"><img class="ok" src="${esc(e.it.previa || '')}" alt="">${overlayEnvio(e.it)}</span>`).join('');
  return `<section class="pg-sec" id="sec-galeria">
    <div class="sec-cab"><h3>📸 Nossos prints <small>${fotos.length || ''}</small></h3><button type="button" class="btn mini" data-acao="prints">＋ prints</button></div>
    ${fotos.length || subindo.length ? `<div class="galeria">${cel}</div>` : `<button type="button" class="galeria-vazia" data-acao="prints">📸<span>Guarde aqui os prints e fotos de vocês jogando<br><small>a base, o carro novo, a hora da morte…</small></span></button>`}
  </section>`;
}

function anotacaoHtml(a) {
  const t = TIPOS[a.tipo] || TIPOS.livre;
  const meu = a.autor === S.me;
  return `<article class="anot t-${esc(a.tipo)} ${a._pendente ? 'pendente' : ''}" data-anot="${esc(a.id)}">
    <header><span class="anot-tipo">${t.emoji} ${t.rotulo}</span>${meu && !a._pendente ? `<button type="button" class="icone-btn mini" data-menu-anot="${esc(a.id)}" aria-label="Opções da anotação">⋯</button>` : ''}</header>
    <p class="anot-txt">${esc(a.texto)}</p>
    ${a.foto || a._previa ? `<button type="button" class="anot-foto" data-foto-anot="${esc(a.id)}" ${a.foto?.thumb ? `style="background-image:url('${a.foto.thumb}')"` : ''}><img src="${esc(a._previa || fotoSrc(a.foto, { w: 400 }))}" alt="foto da anotação" loading="lazy" onload="this.classList.add('ok')"></button>` : ''}
    <footer><img class="av" src="${avatarSrc(a.autor)}" alt="" width="22" height="22"> ${esc(nomeDe(a.autor))} · ${a._pendente ? 'salvando…' : esc(dataTxt(a.createdAt))}</footer>
  </article>`;
}

function anotacoesHtml() {
  const d = det();
  const todas = d?.anotacoes || null;
  const lista = todas ? todas.filter((a) => !filtro || a.tipo === filtro) : null;
  const cont = (t) => (todas || []).filter((a) => a.tipo === t).length;
  return `<section class="pg-sec" id="sec-anot">
    <div class="sec-cab"><h3>📝 Nosso diário <small>${todas?.length || ''}</small></h3><button type="button" class="btn mini primary" data-acao="anotar">＋ anotar</button></div>
    ${todas?.length ? `<div class="filtros" role="group" aria-label="Filtrar anotações">
      <button type="button" class="chip ${!filtro ? 'on' : ''}" data-filtro="">todas</button>
      ${Object.entries(TIPOS).filter(([k]) => cont(k)).map(([k, t]) => `<button type="button" class="chip ${filtro === k ? 'on' : ''}" data-filtro="${k}">${t.emoji} ${cont(k)}</button>`).join('')}
    </div>` : ''}
    ${lista == null ? '<div class="sk sk-anot"></div><div class="sk sk-anot"></div>'
      : lista.length ? `<div class="anots">${lista.map(anotacaoHtml).join('')}</div>`
        : `<div class="anot-vazia">
            <p>Nada escrito ainda. Que tal começar por…</p>
            <div class="sugestoes">${Object.entries(TIPOS).filter(([k]) => k !== 'livre').map(([k, t]) => `<button type="button" class="chip" data-anotar="${k}">${t.emoji} ${t.rotulo}</button>`).join('')}</div>
          </div>`}
  </section>`;
}

function pintar() {
  const j = jogo();
  const box = el();
  if (!j) {
    box.innerHTML = `<div class="pg-topo"><button type="button" class="pg-voltar" data-acao="voltar" aria-label="Voltar para a estante">←</button></div>
      <div class="pg-hero"><span class="sk sk-capa-grande"></span></div>`;
    return;
  }
  const src = capaSrc(j);
  const meta = [quandoTxt(j), j.horas != null ? horasTxt(j.horas) : '', j.plataforma].filter(Boolean).join(' · ');
  const scroll = box.scrollTop;
  box.innerHTML = `
    <div class="pg-topo">
      <button type="button" class="pg-voltar" data-acao="voltar" aria-label="Voltar para a estante">←</button>
      <span class="pg-topo-tit">${esc(j.titulo)}</span>
      <button type="button" class="icone-btn" data-acao="menu" aria-label="Mais opções">⋯</button>
    </div>
    <header class="pg-hero">
      ${src ? `<img class="fundo-borrado" src="${esc(src)}" alt="" aria-hidden="true">` : ''}
      ${capaHtml(j, { classe: 'grande', lazy: false })}
      <h2 class="pg-tit">${esc(j.titulo)}</h2>
      ${meta ? `<p class="pg-meta">${esc(meta)}</p>` : ''}
      ${j.status === 'zeramos' ? '<span class="selo-zerado grande">zeramos 🏆</span>' : ''}
    </header>
    <div class="seg seg-status pg-status" role="radiogroup" aria-label="Status">
      ${ORDEM_STATUS.map((s) => `<button type="button" data-status="${s}" class="${j.status === s ? 'on' : ''}" role="radio" aria-checked="${j.status === s}">${STATUS[s].emoji}<span>${STATUS[s].curto}</span></button>`).join('')}
    </div>
    <section class="pg-sec info">
      ${infoLinha('quando', '📅', 'Quando jogamos', quandoTxt(j), 'contar quando')}
      ${infoLinha('horas', '⏱', 'Horas juntos', j.horas != null ? horasTxt(j.horas) : '', 'mais ou menos quantas?')}
      ${infoLinha('plataforma', '🎮', 'Plataforma', j.plataforma, 'onde jogamos')}
      ${infoLinha('mundo', '🌍', 'Nosso mundo / save', j.mundo, 'nome do mundo ou servidor')}
    </section>
    <section class="pg-sec notas">
      <h3>⭐ Nota de cada um</h3>
      ${notaLinha(S.me, j)}${notaLinha(S.other, j)}
    </section>
    ${galeriaHtml(j)}
    ${anotacoesHtml()}`;
  box.scrollTop = scroll;
}

function pintarEnvio(it) {
  const e = envios.find((x) => x.it === it);
  if (!e || e.jogoId !== atual) return;
  const cel = el().querySelector(`[data-up="${CSS.escape(it.id)}"]`);
  if (!cel) { pintar(); return; }
  cel.querySelector('.envio')?.remove();
  cel.insertAdjacentHTML('beforeend', overlayEnvio(it));
}

// ===================== ações =====================
el().addEventListener('click', async (e) => {
  const t = e.target;
  const acao = t.closest('[data-acao]')?.dataset.acao;
  if (acao === 'voltar') return fechar();
  if (acao === 'menu') return menu();
  if (acao === 'prints') return mandarPrints();
  if (acao === 'anotar') return anotar();
  const tentar = t.closest('[data-tentar]');
  if (tentar) { const x = envios.find((y) => y.it.id === tentar.dataset.tentar); if (x) fila.tentarDeNovo(x.it); return; }
  const st = t.closest('[data-status]');
  if (st) {
    const s = st.dataset.status;
    const j = jogo();
    if (!j || j.status === s) return;
    const patch = { status: s };
    const hoje = new Date();
    const ym = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
    if (s === 'zeramos' && !j.ateMes) patch.ateMes = ym;
    if (s === 'jogando' && !j.deMes) patch.deMes = ym;
    if (s === 'zeramos') festa();
    return mudarJogo(atual, patch).catch((er) => toast('Não mudou: ' + er.message));
  }
  const nota = t.closest('[data-nota]');
  if (nota) {
    const n = +nota.dataset.nota;
    const j = jogo();
    const novo = j?.notas?.[S.me] === n ? null : n; // tocar na mesma tira a nota
    return mudarJogo(atual, { nota: novo }).catch((er) => toast('Não salvou a nota: ' + er.message));
  }
  const ed = t.closest('[data-editar]');
  if (ed) return editar(ed.dataset.editar);
  const f = t.closest('[data-foto]');
  if (f) return verPrints(+f.dataset.foto);
  const fil = t.closest('[data-filtro]');
  if (fil) { filtro = fil.dataset.filtro; pintar(); return; }
  const an = t.closest('[data-anotar]');
  if (an) return anotar(null, an.dataset.anotar);
  const ma = t.closest('[data-menu-anot]');
  if (ma) return menuAnotacao(ma.dataset.menuAnot);
  const fa = t.closest('[data-foto-anot]');
  if (fa) {
    const a = det()?.anotacoes.find((x) => x.id === fa.dataset.fotoAnot);
    if (a?.foto) abrirVisor({ itens: [{ src: fotoSrc(a.foto), thumb: a.foto.thumb, tipo: 'image', legenda: `${TIPOS[a.tipo]?.emoji || ''} ${a.texto.slice(0, 80)}` }] });
  }
});

// soltar prints direto na página (computador)
ligarSoltar(el(), (fs) => { if (atual) subirPrints(fs.filter((f) => !recusa(f))); });

function festa() {
  const box = document.createElement('div');
  box.className = 'festa';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = Array.from({ length: 18 }, (_, i) => `<span style="--x:${Math.round(Math.random() * 100)}%;--d:${(Math.random() * 0.6).toFixed(2)}s;--r:${Math.round(Math.random() * 360)}deg">${['🏆', '🎉', '⭐', '💛'][i % 4]}</span>`).join('');
  document.body.append(box);
  setTimeout(() => box.remove(), 2200);
}

// ----- galeria -----
async function mandarPrints() {
  const fs = await escolherArquivos(true);
  if (fs.length) subirPrints(fs);
}

function subirPrints(fs) {
  if (!fs.length) return;
  const jogoId = atual;
  const novos = fila.adicionar(fs);
  for (const it of novos) {
    const e = { it, jogoId };
    envios.push(e);
    it.feito.then(async (foto) => {
      try {
        const id = await idReal(e.jogoId);
        const r = await api(`/jogamos/${id}/fotos`, { method: 'POST', body: { photoIds: [foto.id] } });
        const d = D.detalhes.get(id);
        if (d) d.jogo = r.jogo;
        e.pronto = true;
        avisar({ jogo: id, lista: true });
        const j = acharJogo(id);
        if (j) { j.fotosCount = r.jogo.fotosCount; }
      } catch (er) {
        e.pronto = true;
        toast('O print subiu mas não entrou na galeria: ' + er.message);
        avisar({ jogo: e.jogoId });
      }
    }, () => { e.pronto = true; avisar({ jogo: e.jogoId }); });
  }
  pintar();
  el().querySelector('#sec-galeria')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function verPrints(i) {
  const j = det()?.jogo;
  const fotos = j?.fotos || [];
  if (!fotos.length) return;
  abrirVisor({
    itens: fotos.map((p, k) => ({ src: fotoSrc(p), thumb: p.thumb, tipo: 'image', legenda: `${j.titulo} · print ${k + 1} de ${fotos.length}`, foto: p })),
    indice: i,
    acoes: (it) => [
      { id: 'baixar', icone: '⬇', rotulo: 'baixar', onClick: () => baixarFoto(it.foto, `jogo-${it.foto.id}.jpg`) },
      { id: 'capa', icone: '🖼️', rotulo: 'virar capa', onClick: () => mudarJogo(atual, { capaFotoId: it.foto.id }).then(() => toast('Capa trocada 💛'), (er) => toast(er.message)) },
      { id: 'tirar', icone: '🗑', rotulo: 'tirar', onClick: async (item, k, visor) => {
        if (!(await confirmar('Tirar esse print da galeria?', 'A foto continua no álbum “Nossas fotos”.', 'Tirar', true))) return;
        visor?.fechar?.();
        try {
          const r = await api(`/jogamos/${atual}/fotos/${it.foto.id}`, { method: 'DELETE' });
          D.detalhes.get(atual).jogo = r.jogo;
          avisar({ jogo: atual, lista: true });
        } catch (er) { toast('Não tirou: ' + er.message); }
      } },
    ],
  });
}

// ----- editar informações -----
function editar(foco) {
  const j = jogo();
  if (!j) return;
  folha(`<h2 class="folha-titulo">${esc(j.titulo)}</h2>
    <label>Nome do jogo<input id="e-tit" maxlength="120" value="${esc(j.titulo)}"></label>
    <div class="linha-campos">
      <label>Começamos em<input id="e-de" type="month" value="${esc(j.deMes || '')}" max="2200-12"></label>
      <label>Até<input id="e-ate" type="month" value="${esc(j.ateMes || '')}" max="2200-12"></label>
    </div>
    <div class="linha-campos">
      <label>Horas juntos (mais ou menos)<input id="e-horas" type="number" inputmode="numeric" min="0" max="100000" value="${j.horas ?? ''}" placeholder="ex.: 120"></label>
      <label>Plataforma<input id="e-plat" list="e-plats" maxlength="40" value="${esc(j.plataforma || '')}" placeholder="PC"></label>
    </div>
    <datalist id="e-plats">${PLATAFORMAS.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
    <label>Nosso mundo / save / servidor<input id="e-mundo" maxlength="120" value="${esc(j.mundo || '')}" placeholder="ex.: Extinction-Limpo"></label>
    <div class="folha-acoes"><button type="button" class="btn ghost" data-x>Cancelar</button><button type="button" class="btn primary" data-ok>Salvar</button></div>`,
  (f, fechar) => {
    const alvo = { quando: '#e-de', horas: '#e-horas', plataforma: '#e-plat', mundo: '#e-mundo' }[foco] || '#e-tit';
    setTimeout(() => f.querySelector(alvo)?.focus(), 80);
    f.querySelector('[data-x]').addEventListener('click', () => fechar());
    f.querySelector('[data-ok]').addEventListener('click', () => {
      const v = (s) => f.querySelector(s).value.trim();
      const tit = f.querySelector('#e-tit');
      if (!v('#e-tit')) { tit.classList.add('faltando'); tit.focus(); return; }
      const de = v('#e-de') || null;
      const ate = v('#e-ate') || null;
      if (de && ate && ate < de) { f.querySelector('#e-ate').classList.add('faltando'); toast('“Até” não pode ser antes de quando começaram'); return; }
      const h = v('#e-horas');
      const patch = { titulo: v('#e-tit'), deMes: de, ateMes: ate, horas: h === '' ? null : Math.max(0, Math.round(+h)), plataforma: v('#e-plat') || null, mundo: v('#e-mundo') || null };
      fechar();
      mudarJogo(atual, patch).catch((er) => toast('Não salvou: ' + er.message));
    });
  });
}

function menu() {
  const j = jogo();
  if (!j) return;
  folha(`<h2 class="folha-titulo">${esc(j.titulo)}</h2>
    <div class="menu-lista">
      <button type="button" data-m="editar">✏️ Editar informações</button>
      <button type="button" data-m="capa">🖼️ Trocar a capa por uma foto nossa</button>
      ${j.capaFotoId && (j.capa || j.capaLarga) ? '<button type="button" data-m="steam">🎮 Voltar para a capa da Steam</button>' : ''}
      <button type="button" data-m="apagar" class="perigo">🗑 Tirar da estante</button>
    </div>`,
  (f, fechar) => f.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) fechar(b.dataset.m); }), { classe: 'curta' })
    .then(async (m) => {
      if (m === 'editar') editar();
      if (m === 'steam') mudarJogo(atual, { capaFotoId: null }).catch((er) => toast(er.message));
      if (m === 'capa') {
        const [file] = await escolherArquivos(false);
        if (!file) return;
        const [it] = fila.adicionar([file]);
        const id = atual;
        const jj = acharJogo(id);
        if (jj) { jj._capaLocal = it.previa; avisar({ jogo: id, lista: true }); }
        toast('Subindo a capa…');
        try {
          const foto = await it.feito;
          await mudarJogo(id, { capaFotoId: foto.id });
          toast('Capa nova 💛');
        } catch (er) { toast('A capa não subiu: ' + (er.message || 'erro')); }
      }
      if (m === 'apagar') {
        if (!(await confirmar(`Tirar ${j.titulo} da estante?`, 'As anotações dele somem junto. Os prints continuam no álbum “Nossas fotos”.', 'Tirar', true))) return;
        const id = await idReal(atual).catch(() => null);
        if (!id) return;
        const antes = D.jogos;
        D.jogos = D.jogos.filter((x) => x.id !== id);
        avisar({ lista: true });
        fechar();
        try { await api('/jogamos/' + id, { method: 'DELETE' }); D.detalhes.delete(id); toast('Saiu da estante'); carregarLista().catch(() => {}); } catch (er) { D.jogos = antes; avisar({ lista: true }); toast('Não tirou: ' + er.message); }
      }
    });
}

// ----- anotações -----
function anotar(existente = null, tipoInicial = 'lembranca') {
  let tipo = existente?.tipo || tipoInicial;
  let envio = null;
  let tirarFoto = false;
  let parar = () => {};
  folha(`<h2 class="folha-titulo">${existente ? 'Editar anotação' : 'Anotar no nosso diário'}</h2>
    <div class="tipos" role="radiogroup" aria-label="Tipo">
      ${Object.entries(TIPOS).map(([k, t]) => `<button type="button" class="chip ${k === tipo ? 'on' : ''}" data-tipo="${k}" role="radio" aria-checked="${k === tipo}">${t.emoji} ${t.rotulo}</button>`).join('')}
    </div>
    <label><span id="a-rot">O que aconteceu?</span><textarea id="a-txt" maxlength="4000" rows="4"></textarea></label>
    <p class="rotulo">Foto <small class="muted">(opcional)</small></p>
    <div class="anot-foto-escolha" id="a-foto"></div>
    <div class="folha-acoes"><button type="button" class="btn ghost" data-x>Cancelar</button><button type="button" class="btn primary" data-ok>${existente ? 'Salvar' : 'Anotar'}</button></div>`,
  (f, fechar) => {
    const txt = f.querySelector('#a-txt');
    txt.value = existente?.texto || '';
    const dicas = { lembranca: 'O que vocês querem lembrar desse jogo?', engracado: 'Conta o momento que vocês riram muito', morte: 'Como foi que a gente morreu dessa vez? 💀', conquista: 'Qual conquista foi nossa?', livre: 'Escreva o que quiser' };
    const pintaTipo = () => {
      f.querySelector('#a-rot').textContent = dicas[tipo];
      for (const b of f.querySelectorAll('[data-tipo]')) { b.classList.toggle('on', b.dataset.tipo === tipo); b.setAttribute('aria-checked', String(b.dataset.tipo === tipo)); }
    };
    pintaTipo();
    const boxFoto = f.querySelector('#a-foto');
    const pintaFoto = () => {
      const atualFoto = !tirarFoto && existente?.foto;
      if (envio) {
        const ov = envio.estado === 'pronto' ? '' : envio.estado === 'erro'
          ? `<span class="envio erro"><span>⚠ ${esc(envio.erro || 'falhou')}</span><button type="button" class="tentar" data-tentar-a>↻ tentar</button></span>`
          : `<span class="envio"><span class="anel" style="--p:${envio.estado === 'enviando' ? envio.pct || 0 : envio.estado === 'salvando' ? 100 : 0}" data-t="${envio.estado === 'enviando' ? (envio.pct || 0) + '%' : '…'}"></span></span>`;
        boxFoto.innerHTML = `<span class="mini-foto"><img src="${esc(envio.previa)}" alt="">${ov}</span><span class="pequeno muted">${esc(textoProgresso(envio))}</span><button type="button" class="btn mini ghost" data-sem-foto>tirar</button>`;
      } else if (atualFoto) {
        boxFoto.innerHTML = `<span class="mini-foto"><img src="${esc(fotoSrc(atualFoto, { w: 400 }))}" alt=""></span><button type="button" class="btn mini ghost" data-por-foto>trocar</button><button type="button" class="btn mini ghost" data-sem-foto>tirar</button>`;
      } else boxFoto.innerHTML = '<button type="button" class="btn mini" data-por-foto>📷 pôr uma foto</button>';
    };
    pintaFoto();
    parar = aoMudar((o) => { if (o.envio && o.envio === envio) pintaFoto(); });
    f.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-tipo]');
      if (b) { tipo = b.dataset.tipo; pintaTipo(); return; }
      if (e.target.closest('[data-tentar-a]')) { fila.tentarDeNovo(envio); return; }
      if (e.target.closest('[data-sem-foto]')) { if (envio && envio.estado !== 'pronto') fila.remover(envio); envio = null; tirarFoto = true; pintaFoto(); return; }
      if (e.target.closest('[data-por-foto]')) {
        const [file] = await escolherArquivos(false);
        if (!file) return;
        if (envio && envio.estado !== 'pronto') fila.remover(envio);
        [envio] = fila.adicionar([file]);
        pintaFoto();
        return;
      }
      if (e.target.closest('[data-x]')) { if (envio && envio.estado !== 'pronto' && !existente) fila.remover(envio); fechar(); return; }
      if (e.target.closest('[data-ok]')) {
        const texto = txt.value.trim();
        if (!texto) { txt.classList.add('faltando'); txt.focus(); return; }
        if (envio?.estado === 'erro') { toast('A foto não subiu: toque em “tentar”'); return; }
        fechar();
        if (existente) salvarEdicao(existente, { tipo, texto }, envio, tirarFoto);
        else salvarNova({ tipo, texto }, envio);
      }
    });
    setTimeout(() => txt.focus(), 80);
  }).finally(() => parar());
}

async function salvarNova(dados, envio) {
  const jogoId = atual;
  const d = D.detalhes.get(jogoId) || { jogo: jogo(), anotacoes: [] };
  D.detalhes.set(jogoId, d);
  const clientId = uid();
  const tmp = { id: 'tmp-' + clientId, clientId, jogoId, ...dados, fotoId: null, foto: null, autor: S.me, createdAt: new Date().toISOString(), _pendente: true, _previa: envio?.previa };
  d.anotacoes.unshift(tmp);
  filtro = '';
  avisar({ jogo: jogoId });
  try {
    const corpo = { clientId, ...dados };
    if (envio) corpo.fotoId = (await envio.feito).id;
    const id = await idReal(jogoId);
    const r = await api(`/jogamos/${id}/anotacoes`, { method: 'POST', body: corpo });
    const dd = D.detalhes.get(id) || d;
    dd.anotacoes = [r.anotacao, ...dd.anotacoes.filter((a) => a.clientId !== clientId)];
    D.detalhes.set(id, dd);
    const j = acharJogo(id);
    if (j) j.anotacoesCount = (j.anotacoesCount || 0) + 1;
    avisar({ jogo: id, lista: true });
  } catch (e) {
    const dd = D.detalhes.get(atual) || d;
    dd.anotacoes = dd.anotacoes.filter((a) => a.clientId !== clientId);
    avisar({ jogo: atual });
    toast('A anotação não salvou: ' + (e.message || 'erro'));
  }
}

async function salvarEdicao(a, dados, envio, tirarFoto) {
  const antes = { ...a };
  Object.assign(a, dados, { _previa: envio?.previa || (tirarFoto ? null : a._previa) });
  if (tirarFoto && !envio) a.foto = null;
  avisar({ jogo: atual });
  try {
    const corpo = { ...dados };
    if (envio) corpo.fotoId = (await envio.feito).id;
    else if (tirarFoto) corpo.fotoId = null;
    const r = await api(`/jogamos/anotacoes/${a.id}`, { method: 'PUT', body: corpo });
    Object.assign(a, r.anotacao, { _previa: null });
    avisar({ jogo: atual });
  } catch (e) {
    Object.assign(a, antes);
    avisar({ jogo: atual });
    toast('Não salvou: ' + (e.message || 'erro'));
  }
}

function menuAnotacao(id) {
  const d = det();
  const a = d?.anotacoes.find((x) => x.id === id);
  if (!a) return;
  folha(`<div class="menu-lista"><button type="button" data-m="editar">✏️ Editar</button><button type="button" data-m="apagar" class="perigo">🗑 Apagar</button></div>`,
    (f, fechar) => f.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) fechar(b.dataset.m); }), { classe: 'curta' })
    .then(async (m) => {
      if (m === 'editar') anotar(a);
      if (m === 'apagar') {
        if (!(await confirmar('Apagar essa anotação?', '', 'Apagar', true))) return;
        const antes = d.anotacoes;
        d.anotacoes = d.anotacoes.filter((x) => x.id !== id);
        avisar({ jogo: atual });
        try {
          await api('/jogamos/anotacoes/' + id, { method: 'DELETE' });
          const j = acharJogo(atual);
          if (j) { j.anotacoesCount = Math.max(0, (j.anotacoesCount || 1) - 1); avisar({ lista: true }); }
        } catch (e) { d.anotacoes = antes; avisar({ jogo: atual }); toast('Não apagou: ' + e.message); }
      }
    });
}
