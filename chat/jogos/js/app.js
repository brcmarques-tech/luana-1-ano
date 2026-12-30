// 🎮 Jogos — os jogos do site para jogar quando quiser (aberto pelo Mais).
//
// Reaproveita os módulos do Início sem cópia: js/screens/memory-game.js,
// puzzle.js e constellation.js são importados como estão; o import map do
// index.html troca só o que é do fluxo do Início (nav, música, final,
// conquistas). Nada do Início muda.
//
// Embutido (?embed=1, dentro do Mais): jogo aberto = profundidade 1
// (nos:depth); nos:pop 0 volta à lista; teclado avisa com nos:keyboard.
import { entrar, sair } from './nav-jogos.js';
import { liberado } from '/js/lancamento.js';

const qs = new URLSearchParams(location.search);
const EMBED = qs.get('embed') === '1' && window.parent !== window;
const MOCK = qs.get('mock') === '1' && ['localhost', '127.0.0.1'].includes(location.hostname); // API falsa só em teste local: fora dele ?mock=1 não abre nada (nem antes do lançamento)
const toParent = (m) => { try { window.parent.postMessage(m, location.origin); } catch { /* nada */ } };
const $ = (id) => document.getElementById(id);

const JOGOS = {
  game: { nome: 'Jogo da memória', emoji: '🧠', capa: '/assets/img/game-07.jpg', desc: 'ache os 6 pares de fotos nossas', iniciar: async () => (await import('/js/screens/memory-game.js')).initMemoryGame() },
  puzzle: { nome: 'Quebra-cabeça', emoji: '🧩', capa: '/assets/img/puzzle.jpg', desc: 'deslize as peças até a foto aparecer', iniciar: async () => (await import('/js/screens/puzzle.js')).initPuzzle() },
  constellation: { nome: 'Constelação', emoji: '✨', capa: '/assets/img/balloons/balloon-12.jpg', desc: 'uma estrela por dia, até descobrir onde tudo começou', iniciar: async () => (await import('/js/screens/constellation.js')).initConstellationScreen() },
};
const iniciados = new Set();

// ===== recordes locais =====
const KEY = 'nos.jogos.stats';
const lerStats = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
function registrarVitoria(jogo, jogadas) {
  const s = lerStats();
  const j = s[jogo] || { vitorias: 0, melhor: null };
  j.vitorias += 1;
  const recorde = jogadas > 0 && (j.melhor == null || jogadas < j.melhor);
  if (recorde) j.melhor = jogadas;
  s[jogo] = j;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* nada */ }
  return recorde;
}

async function legenda(k) {
  const s = lerStats()[k];
  if (k === 'constellation') {
    try {
      const d = await import('/js/constellation/data.js');
      const st = await d.initConstellation();
      return st.complete ? '🌟 todas as 7 estrelas acesas' : `${st.answered}/7 estrelas acesas${st.canAnswerToday ? ' · tem estrela nova hoje!' : ''}`;
    } catch { return ''; }
  }
  if (!s?.vitorias) return 'ainda sem recorde — bora?';
  return `🏆 recorde: ${s.melhor} jogadas · ${s.vitorias} vitória${s.vitorias > 1 ? 's' : ''}`;
}

function montarLista() {
  $('cartoes').innerHTML = Object.entries(JOGOS).map(([k, j], i) => `<button type="button" class="lj-cartao" data-jogo="${k}" style="--capa:url('${j.capa}');--i:${i}">
    <span class="lj-emoji">${j.emoji}</span>
    <span class="lj-txt"><strong>${j.nome}</strong><small>${j.desc}</small><em data-rec="${k}"></em></span>
    <span class="lj-play" aria-hidden="true">▶</span></button>`).join('');
  pintarRecordes();
  $('cartoes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-jogo]');
    if (b) abrir(b.dataset.jogo);
  });
}
function pintarRecordes() {
  for (const k of Object.keys(JOGOS)) legenda(k).then((t) => { const el = document.querySelector(`[data-rec="${k}"]`); if (el) el.textContent = t; });
}

// ===== abrir / fechar um jogo =====
let aberto = null;
let obs = null;

async function abrir(k) {
  if (aberto === k) return;
  aberto = k;
  document.body.classList.remove('na-lista');
  $('lista').hidden = true;
  $('app').hidden = false;
  $('jogo-topo').hidden = k === 'constellation'; // a constelação tem o próprio ← no céu
  $('jogo-nome').textContent = `${JOGOS[k].emoji} ${JOGOS[k].nome}`;
  if (!iniciados.has(k)) { iniciados.add(k); await JOGOS[k].iniciar(); }
  if (aberto !== k) return;
  entrar(k);
  vigiarVitoria(k);
  if (EMBED) toParent({ type: 'nos:depth', depth: 1 });
  else if (!history.state?.jogo) history.pushState({ jogo: k }, '');
}

function fechar({ doHistorico = false } = {}) {
  if (!aberto) return;
  obs?.disconnect();
  obs = null;
  sair();
  aberto = null;
  document.querySelector('.cn-reveal-overlay')?.remove();
  $('app').hidden = true;
  $('jogo-topo').hidden = true;
  $('lista').hidden = false;
  document.body.classList.add('na-lista');
  pintarRecordes();
  if (EMBED) { if (!doHistorico) toParent({ type: 'nos:depth', depth: 0 }); } else if (!doHistorico && history.state?.jogo) history.back();
}

// vitória = o overlay do jogo aparece; anota jogadas e recorde
function vigiarVitoria(k) {
  obs?.disconnect();
  const alvo = { game: ['game-win', 'game-moves'], puzzle: ['puzzle-win', 'puzzle-moves'] }[k];
  if (!alvo) return;
  const tela = $('screen-' + k);
  // a tela do quebra-cabeça monta o overlay no 1º render: completa os botões dele aqui
  if (k === 'puzzle') ajustarPuzzle();
  obs = new MutationObserver(() => {
    const win = $(alvo[0]);
    if (!win || win.hidden || win.dataset.contado) return;
    win.dataset.contado = '1';
    const recorde = registrarVitoria(k, parseInt($(alvo[1])?.textContent, 10) || 0);
    if (k === 'game' && recorde) $('game-win-text').textContent = `novo recorde: ${$(alvo[1]).textContent} jogadas! 🏆`;
    if (recorde && k === 'puzzle') { const c = $('puzzle-win-caption'); if (c) c.textContent = `novo recorde: ${$(alvo[1]).textContent} jogadas! 🏆`; }
  });
  obs.observe(tela, { attributes: true, attributeFilter: ['hidden'], subtree: true });
  // novo jogo (↻): libera contar de novo
  tela.addEventListener('click', (e) => {
    if (e.target.closest('#btn-game-restart, #btn-game-again, #puzzle-restart, #puzzle-again')) {
      const w = $(alvo[0]);
      if (w) delete w.dataset.contado;
    }
  });
}
function ajustarPuzzle() {
  const btn = $('puzzle-win-btn');
  if (btn && !$('puzzle-again')) {
    btn.textContent = 'voltar aos jogos';
    const de = document.createElement('button');
    de.id = 'puzzle-again';
    de.type = 'button';
    de.className = 'btn puzzle-win-btn';
    de.textContent = '↻ jogar de novo';
    de.addEventListener('click', () => $('puzzle-restart')?.click());
    btn.before(de);
  }
}

// ===== boot =====
async function boot() {
  if (!EMBED && !MOCK) {
    if (!(await liberado())) { location.replace('/'); return; }
  }
  document.documentElement.style.visibility = '';
  montarLista();
  $('voltar-jogos').addEventListener('click', () => fechar());
  $('btn-game-again').addEventListener('click', () => $('btn-game-restart').click());
  addEventListener('jogos:fim', () => fechar());
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (aberto) fechar(); else if (EMBED) toParent({ type: 'nos:home' });
  });
  if (EMBED) {
    addEventListener('message', (e) => {
      if (e.origin !== location.origin || e.source !== window.parent) return;
      if (e.data?.type === 'nos:pop' && (e.data.depth | 0) === 0) fechar({ doHistorico: true });
    });
    const campo = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type === 'text'));
    addEventListener('focusin', (e) => { if (campo(e.target)) toParent({ type: 'nos:keyboard', open: true }); });
    addEventListener('focusout', (e) => { if (campo(e.target)) toParent({ type: 'nos:keyboard', open: false }); });
  } else {
    addEventListener('popstate', () => { if (!history.state?.jogo) fechar({ doHistorico: true }); });
  }
  const j = qs.get('jogo');
  if (j && JOGOS[j]) abrir(j);
  document.documentElement.dataset.ready = '1';
}
boot();
window.__jogos = { abrir, fechar, get aberto() { return aberto; } };
