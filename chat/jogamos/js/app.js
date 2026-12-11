// Jogos que jogamos — a estante dos videogames que o Bruno e a Luana jogaram juntos.
// Estante agrupada por status (destaque do "jogando agora"), contador de jogos e horas,
// adicionar pela busca da Steam (capa sem chave, pelo servidor) ou manual com foto.
import { partir, api, esc, $, toast, folha, aoAtualizar, S, abrirCamada, EMBED } from '../../fotos/js/nucleo.js';
import { textoProgresso } from '../../fotos/js/envio.js';
import {
  D, STATUS, ORDEM_STATUS, PLATAFORMAS, aoMudar, carregarLista, criarJogo, capaHtml, capaSrc, estrelasHtml, horasTxt, media, fila, acharJogo, escolherArquivos,
} from './comum.js';

let paginaMod = null;
const pagina = () => (paginaMod ||= import('./jogo.js'));

// ===================== estante =====================
function placarHtml(js) {
  const horas = js.reduce((s, j) => s + (j.horas || 0), 0);
  const zer = js.filter((j) => j.status === 'zeramos').length;
  return `<section class="placar" aria-label="Nossos números">
    <div><strong>${js.length}</strong><small>${js.length === 1 ? 'jogo juntos' : 'jogos juntos'}</small></div>
    <div><strong>${horas.toLocaleString('pt-BR')}h</strong><small>de jogatina a dois</small></div>
    <div><strong>${zer}</strong><small>${zer === 1 ? 'zerado 🏆' : 'zerados 🏆'}</small></div>
  </section>`;
}

function destaqueHtml(j) {
  const src = capaSrc(j);
  const info = [j.mundo ? `🌍 ${esc(j.mundo)}` : '', j.horas != null ? `⏱ ${esc(horasTxt(j.horas))}` : '', j.plataforma ? esc(j.plataforma) : ''].filter(Boolean).join(' · ');
  return `<article class="destaque" data-abrir="${esc(j.id)}" tabindex="0" role="button" aria-label="Abrir ${esc(j.titulo)}">
    ${src ? `<img class="destaque-fundo" src="${esc(src)}" alt="" aria-hidden="true" decoding="async">` : ''}
    ${capaHtml(j, { classe: 'destaque-capa', lazy: false })}
    <div class="destaque-txt">
      <span class="selo-agora">🕹️ jogando agora</span>
      <h3>${esc(j.titulo)}</h3>
      ${info ? `<p>${info}</p>` : ''}
      <p class="destaque-n">${j.anotacoesCount ? `📝 ${j.anotacoesCount}` : ''} ${j.fotosCount ? `📸 ${j.fotosCount}` : ''}</p>
      <span class="btn mini primary" data-anotar-jogo="${esc(j.id)}">anotar o de hoje ✍️</span>
    </div>
  </article>`;
}

function cartaHtml(j, i) {
  const m = media(j.notas);
  return `<button type="button" class="carta ${j._pendente ? 'pendente' : ''}" data-abrir="${esc(j.id)}" style="--i:${Math.min(i, 12)}" aria-label="${esc(j.titulo)}">
    ${capaHtml(j)}
    ${j.status === 'zeramos' ? '<span class="selo-zerado">zeramos 🏆</span>' : ''}
    <span class="carta-tit">${esc(j.titulo)}</span>
    <span class="carta-sub">${m ? estrelasHtml(Math.round(m), { tam: 11 }) : ''}${j.horas != null ? `<small>${j.horas}h</small>` : ''}</span>
  </button>`;
}

function pintarEstante() {
  const v = $('view');
  if (!D.jogos) return; // skeleton do HTML continua
  $('mais-jogo').hidden = false;
  const js = D.jogos;
  if (!js.length) {
    v.innerHTML = `<div class="vazio estante-vazia">
      <div class="grande">🎮</div>
      <h3>A nossa estante de jogos</h3>
      <p>Aqui fica o diário dos jogos que a gente jogou junto: os mundos, as mortes ridículas, as conquistas e os prints.</p>
      <p class="muted pequeno">Comece por um que marcou vocês:</p>
      <div class="sugestoes">
        <button type="button" class="chip" data-sugere="Project Zomboid">🧟 Project Zomboid</button>
        <button type="button" class="chip" data-sugere="Palworld">🐑 Palworld</button>
      </div>
      <button type="button" class="btn primary" data-add>＋ adicionar jogo</button>
    </div>`;
    return;
  }
  const por = Object.fromEntries(ORDEM_STATUS.map((s) => [s, []]));
  for (const j of js) (por[j.status] || por.jogando).push(j);
  let html = placarHtml(js);
  if (por.jogando.length) {
    html += `<h2 class="sec-tit">🕹️ Jogando agora</h2><div class="destaques">${por.jogando.map(destaqueHtml).join('')}</div>`;
  }
  for (const s of ['zeramos', 'queremos', 'largamos']) {
    if (!por[s].length) continue;
    html += `<h2 class="sec-tit">${STATUS[s].emoji} ${STATUS[s].rotulo} <small>${por[s].length}</small></h2>
      <div class="grade-capas">${por[s].map(cartaHtml).join('')}</div>`;
  }
  v.innerHTML = html;
}

// ===================== adicionar =====================
function adicionar(termo = '') {
  let statusEscolhido = 'jogando';
  let ctl = null;
  let timer = 0;
  folha(`<h2 class="folha-titulo">Que jogo a gente jogou? 🎮</h2>
    <div class="seg seg-status" role="radiogroup" aria-label="Como está">
      ${ORDEM_STATUS.map((s) => `<button type="button" data-st="${s}" class="${s === 'jogando' ? 'on' : ''}" role="radio" aria-checked="${s === 'jogando'}">${STATUS[s].emoji} ${STATUS[s].curto}</button>`).join('')}
    </div>
    <label>Buscar na Steam<input type="search" id="busca" placeholder="ex.: Project Zomboid" autocomplete="off" enterkeyhint="search" maxlength="80"></label>
    <div id="resultados" class="resultados" aria-live="polite"></div>
    <button type="button" class="btn ghost largo" id="ir-manual">✍️ Não achou? Adicionar manual (capa com foto nossa)</button>`,
  (el, fechar) => {
    const inp = el.querySelector('#busca');
    const res = el.querySelector('#resultados');
    el.querySelector('.seg-status').addEventListener('click', (e) => {
      const b = e.target.closest('[data-st]');
      if (!b) return;
      statusEscolhido = b.dataset.st;
      for (const x of el.querySelectorAll('[data-st]')) { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }
    });
    let achados = [];
    const buscar = async () => {
      const q = inp.value.trim();
      ctl?.abort();
      if (q.length < 2) { res.innerHTML = ''; return; }
      ctl = new AbortController();
      res.innerHTML = '<div class="res-sk"><span class="sk"></span><span class="sk"></span><span class="sk"></span></div>';
      try {
        const r = await api('/jogamos/busca?q=' + encodeURIComponent(q), { signal: ctl.signal });
        achados = r.resultados || [];
        if (r.falhou) {
          res.innerHTML = '<p class="aviso">A Steam não respondeu agora 😕 — adicione manual aqui embaixo, com uma foto de capa.</p>';
          return;
        }
        if (!achados.length) { res.innerHTML = `<p class="muted pequeno">Nada na Steam com “${esc(q)}”. Dá pra adicionar manual 👇</p>`; return; }
        const tem = new Set((D.jogos || []).map((j) => j.steamId).filter(Boolean));
        res.innerHTML = achados.map((a, i) => `<button type="button" class="achado" data-i="${i}" ${tem.has(a.steamId) ? 'data-ja="1"' : ''}>
          ${capaHtml({ titulo: a.titulo, capa: a.capa, capaLarga: a.capaLarga }, { classe: 'mini' })}
          <span class="achado-tit">${esc(a.titulo)}</span>
          <span class="achado-acao">${tem.has(a.steamId) ? 'já está ✓' : '＋'}</span></button>`).join('');
      } catch (e) {
        if (e?.name === 'AbortError') return;
        res.innerHTML = `<p class="aviso">Não consegui buscar (${esc(e.message || 'erro')}). Tente de novo ou adicione manual.</p>`;
      }
    };
    inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(buscar, 350); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(timer); buscar(); } });
    res.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      const a = achados[+b.dataset.i];
      if (b.dataset.ja) {
        const j = (D.jogos || []).find((x) => x.steamId === a.steamId);
        fechar(j ? { abrir: j.id } : null);
        return;
      }
      fechar({ novo: { titulo: a.titulo, fonte: 'steam', steamId: a.steamId, capa: a.capa, capaLarga: a.capaLarga, status: statusEscolhido, plataforma: 'PC' } });
    });
    el.querySelector('#ir-manual').addEventListener('click', () => fechar({ manual: inp.value.trim() }));
    if (termo) { inp.value = termo; buscar(); } else setTimeout(() => inp.focus(), 60);
  }).then((v) => {
    ctl?.abort();
    clearTimeout(timer);
    // só depois da folha sair (o voltar do celular fica certo)
    if (v?.abrir) abrirJogo(v.abrir);
    if (v?.novo) salvarNovo(v.novo);
    if (v?.manual != null) adicionarManual(v.manual, statusEscolhido);
  });
}

function salvarNovo(dados, capaLocal) {
  const { tmp, feito } = criarJogo(dados);
  if (capaLocal) tmp._capaLocal = capaLocal;
  toast(`${dados.titulo} na estante 🎮`);
  abrirJogo(tmp.id);
  feito.then((j) => { if (j.jaTinha) toast('Esse jogo já estava na estante 💛'); }, (e) => toast('Não salvou: ' + (e.message || 'erro')));
}

function adicionarManual(titulo = '', st = 'jogando') {
  let envio = null; // item da fila (capa)
  let tirar = () => {};
  folha(`<h2 class="folha-titulo">Adicionar manual ✍️</h2>
    <label>Nome do jogo<input id="m-tit" maxlength="120" value="${esc(titulo)}" placeholder="ex.: aquele jogo de fazendinha" required></label>
    <div class="linha-campos">
      <label>Status<select id="m-st">${ORDEM_STATUS.map((s) => `<option value="${s}" ${s === st ? 'selected' : ''}>${STATUS[s].emoji} ${STATUS[s].curto}</option>`).join('')}</select></label>
      <label>Plataforma<input id="m-plat" list="plats" maxlength="40" placeholder="PC"></label>
    </div>
    <datalist id="plats">${PLATAFORMAS.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
    <p class="rotulo">Capa <small class="muted">(uma foto ou print nosso)</small></p>
    <div class="capa-escolha" id="m-capa" tabindex="0" role="button" aria-label="Escolher foto de capa">
      <span class="capa-vazia">📷<small>escolher foto</small></span>
    </div>
    <div class="folha-acoes"><button type="button" class="btn ghost" data-x>Cancelar</button><button type="button" class="btn primary" id="m-ok">Adicionar</button></div>`,
  (el, fechar) => {
    const box = el.querySelector('#m-capa');
    const pinta = () => {
      if (!envio) return;
      const p = envio.estado === 'pronto' ? '' : envio.estado === 'erro'
        ? `<span class="envio erro"><span>⚠ ${esc(envio.erro || 'falhou')}</span><button type="button" class="tentar" data-tentar>↻ tentar de novo</button></span>`
        : `<span class="envio" title="${esc(textoProgresso(envio))}"><span class="anel" style="--p:${envio.estado === 'enviando' ? envio.pct || 0 : envio.estado === 'salvando' ? 100 : 0}" data-t="${envio.estado === 'enviando' ? (envio.pct || 0) + '%' : '…'}"></span></span>`;
      box.innerHTML = `<img src="${esc(envio.previa)}" alt="capa escolhida">${p}<small class="capa-estado">${esc(textoProgresso(envio))}</small>`;
    };
    tirar = aoMudar((o) => { if (o.envio && o.envio === envio) pinta(); });
    const escolher = () => escolherArquivos(false).then((fs) => {
      if (!fs.length) return;
      if (envio && envio.estado !== 'pronto') fila.remover(envio);
      [envio] = fila.adicionar(fs.slice(0, 1));
      pinta();
    });
    box.addEventListener('click', (e) => {
      if (e.target.closest('[data-tentar]')) { e.stopPropagation(); fila.tentarDeNovo(envio); return; }
      escolher();
    });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); escolher(); } });
    el.querySelector('[data-x]').addEventListener('click', () => fechar());
    el.querySelector('#m-ok').addEventListener('click', async (e) => {
      const tit = el.querySelector('#m-tit');
      if (!tit.value.trim()) { tit.classList.add('faltando'); tit.focus(); return; }
      const dados = { titulo: tit.value.trim(), fonte: 'manual', status: el.querySelector('#m-st').value, plataforma: el.querySelector('#m-plat').value.trim() || undefined };
      if (envio) {
        if (envio.estado === 'erro') { toast('A foto não subiu: toque em “tentar de novo”'); return; }
        e.target.disabled = true;
        e.target.textContent = 'esperando a foto…';
        try { dados.capaFotoId = (await envio.feito).id; } catch { e.target.disabled = false; e.target.textContent = 'Adicionar'; return; }
      }
      fechar({ novo: dados, local: envio?.previa });
    });
    setTimeout(() => el.querySelector('#m-tit').focus(), 60);
  }).then((v) => {
    tirar();
    if (v?.novo) salvarNovo(v.novo, v.local);
  });
}

// ===================== página do jogo =====================
async function abrirJogo(id) {
  const m = await pagina();
  m.abrir(id);
}

// ===================== partida =====================
async function iniciar() {
  const ok = await partir({ prefixoCache: 'jogamos.' });
  if (!ok) return;
  pintarEstante();
  $('mais-jogo').addEventListener('click', () => adicionar());
  $('view').addEventListener('click', (e) => {
    const an = e.target.closest('[data-anotar-jogo]');
    if (an) { pagina().then((m) => m.abrirEAnotar(an.dataset.anotarJogo)); return; }
    const a = e.target.closest('[data-abrir]');
    if (a) { abrirJogo(a.dataset.abrir); return; }
    const s = e.target.closest('[data-sugere]');
    if (s) { adicionar(s.dataset.sugere); return; }
    if (e.target.closest('[data-add]')) adicionar();
  });
  $('view').addEventListener('keydown', (e) => {
    const a = e.target.closest?.('[data-abrir]');
    if (a && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); abrirJogo(a.dataset.abrir); }
  });
  let raf = 0;
  aoMudar((o) => { if (o.lista) { cancelAnimationFrame(raf); raf = requestAnimationFrame(pintarEstante); } });
  try { await carregarLista(); } catch (e) {
    if (!D.jogos) $('view').innerHTML = `<div class="vazio"><div class="grande">📡</div><h3>Sem conexão</h3><p>${esc(e.message || '')}</p><button class="btn primary" onclick="location.reload()">Tentar de novo</button></div>`;
  }
  // tempo real: o outro mexeu → revalida
  let t = 0;
  aoAtualizar((p) => {
    if (p.kind !== 'jogo' && p.kind !== 'reconnect') return;
    if (p.kind === 'jogo' && p.user === S.me && acharJogo(p.id)) return; // eu mesmo: já está na tela
    clearTimeout(t);
    t = setTimeout(() => {
      carregarLista().catch(() => {});
      paginaMod?.then((m) => m.revalidar(p.id));
    }, 150);
  });
  const ocioso = window.requestIdleCallback || ((f) => setTimeout(f, 400));
  ocioso(() => pagina());
}

window.__jogamos = { D, abrirJogo, adicionar, get embed() { return EMBED; }, abrirCamada };
iniciar();
