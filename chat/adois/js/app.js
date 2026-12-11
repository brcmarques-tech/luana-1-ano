// Jogos a dois — os dois jogando juntos, cada um no seu celular, em tempo real.
//
// Tudo passa pelo namespace socket.io /adois da luana-api (mesmo login do chat).
// O servidor guarda a sala (convite + partida) e manda para cada um a SUA visão
// em `adois:estado`; esta página só desenha o que chegou (e adianta a jogada na
// tela enquanto o servidor confirma). Caiu a conexão? Ao voltar, o estado inteiro
// (com os traços do desenho) chega de novo e a partida continua de onde estava.
//
// Embutido no Mais (?embed=1): jogo aberto = profundidade 1 (nos:depth);
// nos:pop 0 volta ao lobby (a partida continua valendo no servidor).
import { API_URL, readToken, store } from '../../js/config.js';
import { liberado } from '../../../js/lancamento.js';
import { mudo } from '../../../js/som.js';

const qs = new URLSearchParams(location.search);
const EMBED = qs.get('embed') === '1' && window.parent !== window;
const toParent = (msg) => { try { window.parent.postMessage(msg, location.origin); } catch { /* nada */ } };

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const NOMES = { bruno: 'Bruno', luana: 'Luana' };
export const nome = (u) => NOMES[u] || '';
export const artigo = (u) => (u === 'luana' ? 'a' : 'o');
export const avatar = (u) => `../../assets/img/avatar-${u === 'luana' ? 'luana' : 'bruno'}.jpg`;
export const outroDe = (u) => (u === 'bruno' ? 'luana' : 'bruno');

const JOGOS = {
  velha: { emoji: '⭕', titulo: 'Jogo da velha', sub: 'o clássico, vez por vez', cor: '#ffd93d' },
  provavel: { emoji: '🤔', titulo: 'Quem é mais provável…', sub: 'escolham em segredo e revelem juntos', cor: '#ff5e8a' },
  isso: { emoji: '⚖️', titulo: 'Isso ou aquilo', sub: 'escolha o seu e adivinhe o dela', cor: '#9b5de5' },
  desenho: { emoji: '🎨', titulo: 'Desenha e adivinha', sub: 'um desenha, o outro chuta', cor: '#3ecf8e' },
};
const ORDEM = ['velha', 'provavel', 'isso', 'desenho'];

// ===== estado =====
export const S = {
  token: null,
  estado: null, // último adois:estado
  eu: store.get('adois.eu') || store.get('me')?.me || null,
  offset: 0, // relógio do servidor − local
  socket: null,
  vista: 'lobby', // 'lobby' | 'jogo'
  partidaVista: null, // id da partida aberta na tela
  esperando: null, // convite que EU mandei e estou esperando { jogo }
};
export const agoraServidor = () => Date.now() + S.offset;

// ===== interface comum =====
let toastT = null;
export function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  t.classList.remove('show');
  void t.offsetWidth;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.classList.remove('show'); setTimeout(() => { t.hidden = true; }, 250); }, ms);
}

const CORES = ['#ff5e8a', '#ffd93d', '#ffffff', '#e0436e', '#c9a7ff', '#3ecf8e'];
export function confete(n = 50, emojis = null) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = $('confete');
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    if (emojis) { p.textContent = emojis[i % emojis.length]; p.className = 'em'; } else p.style.background = CORES[i % CORES.length];
    p.style.left = Math.random() * 100 + '%';
    p.style.setProperty('--x', (Math.random() * 140 - 70) + 'px');
    p.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
    p.style.animationDuration = 1.8 + Math.random() * 1.4 + 's';
    p.style.animationDelay = Math.random() * 0.3 + 's';
    if (!emojis) { p.style.width = 6 + Math.random() * 6 + 'px'; p.style.height = 8 + Math.random() * 8 + 'px'; }
    box.appendChild(p);
    setTimeout(() => p.remove(), 3900);
  }
}

// sons curtinhos em Web Audio (respeitam o mudo do app)
let ac = null;
const NOTAS = {
  jogada: [[660, 0.06]],
  outro: [[520, 0.06]],
  acerto: [[660, 0.08], [880, 0.1], [1320, 0.14]],
  erro: [[300, 0.12], [220, 0.16]],
  vitoria: [[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.25]],
  convite: [[880, 0.09], [1175, 0.14]],
  revela: [[440, 0.07], [660, 0.12]],
  tique: [[1200, 0.03]],
};
export function som(tipo) {
  if (tipo !== 'tique') try { navigator.vibrate?.(tipo === 'vitoria' || tipo === 'acerto' ? [30, 40, 60] : 18); } catch { /* nada */ }
  if (mudo()) return;
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    let t = ac.currentTime;
    for (const [f, d] of NOTAS[tipo] || []) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(ac.destination);
      o.start(t);
      o.stop(t + d + 0.02);
      t += d * 0.8;
    }
  } catch { /* sem áudio */ }
}

// ===== socket =====
const loadScript = (src) => new Promise((res, rej) => {
  const s = document.createElement('script');
  s.src = src;
  s.onload = res;
  s.onerror = () => rej(new Error('não carregou ' + src));
  document.head.appendChild(s);
});

/** manda um evento e espera o ack { ok, error } (8 s) */
export function emitir(evento, corpo = {}) {
  return new Promise((resolve) => {
    const s = S.socket;
    if (!s?.connected) { resolve({ ok: false, error: 'sem conexão' }); return; }
    s.timeout(8000).emit(evento, corpo, (err, r) => resolve(err ? { ok: false, error: 'sem resposta' } : r || { ok: false }));
  });
}
export const emitirSolto = (evento, corpo) => { if (S.socket?.connected) S.socket.emit(evento, corpo); };

async function conectar() {
  if (!window.io) await loadScript(`${API_URL}/socket.io/socket.io.js`);
  const s = window.io(API_URL + '/adois', { auth: { token: S.token }, transports: ['websocket', 'polling'] });
  S.socket = s;
  s.on('connect', () => { $('conexao').hidden = true; });
  s.on('disconnect', () => { $('conexao').hidden = false; });
  s.on('connect_error', () => { $('conexao').hidden = false; });
  s.on('auth:error', () => { s.disconnect(); portao(); });
  s.on('adois:estado', (e) => receberEstado(e));
  s.on('adois:traco', (t) => jogosMod?.desenhoTraco?.(t));
  s.on('adois:limpar', (x) => jogosMod?.desenhoLimpar?.(x));
  s.on('adois:itens', () => nossasMod().then((m) => m.recarregar()));
  s.on('adois:recusado', ({ jogo }) => {
    S.esperando = null;
    pintarConvite();
    toast(`${nome(outroDe(S.eu))} disse "agora não" 💛`);
  });
}

// ===== estado chegando =====
let jogosMod = null;
const carregarJogos = () => import('./jogos.js').then((m) => (jogosMod = m));

function receberEstado(e) {
  const antes = S.estado;
  S.offset = e.agora - Date.now();
  S.estado = e;
  if (S.eu !== e.eu) { S.eu = e.eu; store.set('adois.eu', e.eu); }
  store.set('adois.placar', e.placar);

  const p = e.partida;
  const outro = outroDe(S.eu);
  // presença do outro mudou: avisa
  if (antes && antes.presentes[outro] !== e.presentes[outro]) {
    toast(e.presentes[outro] ? `${nome(outro)} chegou ✓` : `${nome(outro)} saiu da sala…`, 2000);
  }
  // convite novo do outro
  if (e.convite && e.convite.de !== S.eu && (!antes?.convite || antes.convite.em !== e.convite.em)) som('convite');
  // meu convite foi aceito / caiu
  if (S.esperando && !(e.convite && e.convite.de === S.eu)) S.esperando = null;
  else if (e.convite && e.convite.de === S.eu) S.esperando = { jogo: e.convite.jogo };

  // partida nova (ou a de sempre ao abrir a página): vai direto pro jogo
  if (p && p.id !== S.partidaVista && valendo()) { abrirJogo(); return; }
  if (!p && S.vista === 'jogo') {
    if (antes?.partida) toast('a partida foi encerrada');
    fecharJogo({ silencioso: true });
  }
  render();
}

// ===== nossas frases (folha) =====
let nossasP = null;
const nossasMod = () => (nossasP ||= import('./nossas.js'));
let fecharFolha = null;
async function abrirNossas(tipo) {
  const m = await nossasMod();
  if (fecharFolha) return;
  fecharFolha = m.abrir(tipo, () => { fecharFolha = null; informar(); });
  informar();
}
function pintarNossas() {
  const b = $('nossas');
  if (!b) return;
  const n = nossasCache();
  b.querySelector('small').textContent = n ? `${n} frase${n > 1 ? 's' : ''} de vocês no sorteio` : 'escrevam frases e palavras que só vocês entendem';
}
const nossasCache = () => { const l = store.get('adois.itens'); return Array.isArray(l) ? l.length : 0; };

// partida que ainda não terminou (a terminada fica só pra tela de fim)
const valendo = () => {
  const p = S.estado?.partida;
  if (!p || p.velha?.fim || p.pergunta?.fim || p.desenho?.fim) return null;
  return p;
};

// ===== lobby =====
function pintarPresenca() {
  const e = S.estado;
  const box = $('presenca');
  const outro = outroDe(S.eu);
  if (!e) { box.className = 'presenca'; box.querySelector('.presenca-txt').textContent = 'conectando…'; return; }
  const aqui = e.presentes[outro];
  box.className = 'presenca ' + (aqui ? 'on' : 'off');
  box.querySelector('.presenca-txt').innerHTML = aqui
    ? `<strong>${nome(outro)}</strong> está aqui ✓`
    : `${nome(outro)} não está na sala — chame ${artigo(outro) === 'a' ? 'ela' : 'ele'} num jogo 💌`;
  const jp = $('jogo-presenca');
  jp.className = 'jogo-presenca ' + (aqui ? 'on' : 'off');
  jp.innerHTML = `<img src="${avatar(outro)}" alt="" width="28" height="28" /><i></i>`;
  jp.title = aqui ? `${nome(outro)} está aqui` : `${nome(outro)} saiu`;
}

// pontos "de disputa" de cada jogo (provável é cooperativo: fica de fora da soma)
export const placarLinha = (jogo, pl) => {
  if (!pl) return '';
  if (jogo === 'velha') return `${pl.bruno} × ${pl.luana}${pl.empates ? ` · ${pl.empates} velha${pl.empates > 1 ? 's' : ''}` : ''}`;
  if (jogo === 'provavel') return pl.partidas ? `💛 pensaram igual ${pl.juntos} de ${pl.partidas}` : 'ainda sem rodadas';
  if (jogo === 'isso') return `${pl.bruno} × ${pl.luana} acertos`;
  return `${pl.bruno} × ${pl.luana} pontos`;
};

function pintarGeral() {
  const pl = S.estado?.placar || store.get('adois.placar');
  const box = $('geral');
  if (!pl) {
    box.innerHTML = '<div class="geral-esq esqueleto"></div>';
    return;
  }
  const soma = (u) => pl.velha[u] + pl.isso[u] + pl.desenho[u];
  const b = soma('bruno');
  const l = soma('luana');
  const lider = b === l ? null : b > l ? 'bruno' : 'luana';
  box.innerHTML = `<div class="geral-lado ${lider === 'bruno' ? 'lider' : ''}"><img src="${avatar('bruno')}" alt="" width="52" height="52" /><span>Bruno</span></div>
    <div class="geral-num"><strong data-n="b">${b}</strong><em>×</em><strong data-n="l">${l}</strong><small>placar de todos os tempos</small></div>
    <div class="geral-lado ${lider === 'luana' ? 'lider' : ''}"><img src="${avatar('luana')}" alt="" width="52" height="52" /><span>Luana</span></div>`;
}

function montarCartoes() {
  $('cartoes').innerHTML = ORDEM.map((k, i) => {
    const j = JOGOS[k];
    return `<button type="button" class="cartao" data-jogo="${k}" style="--i:${i};--cor:${j.cor}">
      <span class="cartao-emoji" aria-hidden="true">${j.emoji}</span>
      <span class="cartao-txt"><strong>${esc(j.titulo)}</strong><small>${esc(j.sub)}</small>
      <em class="cartao-placar" data-placar="${k}"></em></span>
      <span class="cartao-seta" aria-hidden="true">›</span></button>`;
  }).join('');
  $('cartoes').insertAdjacentHTML('afterend', `<button type="button" class="nossas-btn" id="nossas"><span aria-hidden="true">✍️</span><span><strong>＋ nossa frase</strong><small></small></span></button>`);
  $('nossas').onclick = () => abrirNossas('provavel');
  $('cartoes').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-jogo]');
    if (b) escolherJogo(b.dataset.jogo);
  });
}

function pintarCartoes() {
  const pl = S.estado?.placar || store.get('adois.placar');
  for (const k of ORDEM) {
    const el = document.querySelector(`[data-placar="${k}"]`);
    if (el) el.textContent = pl ? placarLinha(k, pl[k]) : '';
  }
  const p = valendo();
  const box = $('retomar');
  box.hidden = !p;
  if (p) {
    box.innerHTML = `<button type="button" class="retomar-ir" id="retomar-ir"><span>${JOGOS[p.jogo].emoji}</span><span><strong>partida em andamento</strong><small>${esc(p.nome)} — toque para voltar</small></span></button>
      <button type="button" class="retomar-x" id="retomar-x" aria-label="Encerrar partida">encerrar</button>`;
    $('retomar-ir').onclick = () => abrirJogo();
    $('retomar-x').onclick = async () => {
      const r = await emitir('adois:encerrar');
      if (!r.ok) toast(r.error || 'não deu');
    };
  }
}

async function escolherJogo(jogo) {
  const e = S.estado;
  if (!S.socket?.connected || !e) { toast('conectando… tenta de novo em um instante'); return; }
  if (valendo()?.jogo === jogo) { abrirJogo(); return; }
  if (e.convite && e.convite.de !== S.eu && e.convite.jogo === jogo) { responder(true); return; }
  S.esperando = { jogo };
  pintarConvite();
  const r = await emitir('adois:convidar', { jogo });
  if (!r.ok) {
    S.esperando = null;
    pintarConvite();
    toast(r.error || 'não deu pra chamar');
  }
}

async function responder(aceitar) {
  const r = await emitir('adois:responder', { aceitar });
  if (!r.ok) toast(r.error || 'não deu');
}

// convite chegando (do outro) ou esperando (meu)
function pintarConvite() {
  const e = S.estado;
  const box = $('convite');
  const outro = outroDe(S.eu);
  const chegou = e?.convite && e.convite.de !== S.eu ? e.convite : null;
  if (chegou) {
    const j = JOGOS[chegou.jogo];
    if (box.dataset.k !== 'c' + chegou.em) {
      box.dataset.k = 'c' + chegou.em;
      box.innerHTML = `<div class="convite" role="dialog" aria-label="Convite para jogar">
        <img class="convite-foto" src="${avatar(outro)}" alt="" width="84" height="84" />
        <div class="convite-emoji">${j.emoji}</div>
        <h2>${artigo(outro) === 'a' ? 'A' : 'O'} ${nome(outro)} te chamou pra jogar 🎮</h2>
        <p>${esc(j.titulo)}</p>
        <div class="convite-acoes"><button type="button" class="btn" data-r="0">agora não</button>
        <button type="button" class="btn primario" data-r="1">bora! 💛</button></div></div>`;
      box.querySelector('[data-r="1"]').onclick = () => responder(true);
      box.querySelector('[data-r="0"]').onclick = () => responder(false);
    }
    box.hidden = false;
    return;
  }
  if (S.esperando) {
    const j = JOGOS[S.esperando.jogo];
    const aqui = e?.presentes?.[outro];
    const k = 'e' + S.esperando.jogo + (aqui ? 1 : 0);
    if (box.dataset.k !== k) {
      box.dataset.k = k;
      box.innerHTML = `<div class="convite esperando" role="dialog" aria-label="Esperando">
        <div class="convite-emoji pula">${j.emoji}</div>
        <h2>chamando ${artigo(outro) === 'a' ? 'a' : 'o'} ${nome(outro)}…</h2>
        <p>${esc(j.titulo)}<br><small>${aqui ? `${artigo(outro) === 'a' ? 'ela' : 'ele'} está na sala ✓ — é só aceitar` : 'mandei um aviso no celular 📲'}</small></p>
        <div class="pontinhos"><span></span><span></span><span></span></div>
        <button type="button" class="btn" id="cancelar-convite">cancelar</button></div>`;
      $('cancelar-convite').onclick = cancelarEspera;
    }
    box.hidden = false;
    informar();
    return;
  }
  box.hidden = true;
  box.dataset.k = '';
  informar();
}

// "chamando…" é uma camada: o voltar do Android cancela o convite (antes fechava os Jogos inteiros
// e o convite ficava valendo, com o aviso já no celular do outro)
const esperandoAberto = () => !!S.esperando && S.vista !== 'jogo';
async function cancelarEspera() {
  if (!S.esperando) return;
  S.esperando = null;
  pintarConvite();
  await emitir('adois:cancelar');
}

// ===== jogo aberto =====
let profAvisada = 0;
const prof = () => (S.vista === 'jogo' ? 1 : 0) + (fecharFolha ? 1 : 0) + (esperandoAberto() ? 1 : 0);
function informar(d = prof()) {
  if (EMBED) { if (d !== profAvisada) { profAvisada = d; toParent({ type: 'nos:depth', depth: d }); } return; }
  d = S.vista === 'jogo' ? 1 : 0; // aberto direto, só o jogo entra no histórico (a folha fecha no ✕)
  const h = history.state?.jogo ? 1 : 0;
  if (d > h) history.pushState({ jogo: 1 }, '');
  else if (d < h) { ignorarPop += 1; history.back(); }
}
let ignorarPop = 0;

function abrirJogo() {
  const p = S.estado?.partida;
  if (!p) return;
  S.vista = 'jogo';
  S.partidaVista = p.id;
  $('lobby').hidden = true;
  $('jogo').hidden = false;
  informar();
  render();
}

function fecharJogo({ silencioso = false, doHistorico = false } = {}) {
  if (S.vista !== 'jogo') return;
  S.vista = 'lobby';
  $('jogo').hidden = true;
  $('lobby').hidden = false;
  jogosMod?.desmontar?.();
  if (!doHistorico) informar();
  else if (EMBED) profAvisada = 0;
  if (!silencioso) render();
}

function pintarJogo() {
  const p = S.estado?.partida;
  if (!p) return;
  S.partidaVista = p.id;
  $('jogo-nome').textContent = `${JOGOS[p.jogo].emoji} ${p.nome}`;
  const outro = outroDe(S.eu);
  const aus = $('ausente');
  const fora = !S.estado.presentes[outro];
  aus.hidden = !fora;
  if (fora) aus.innerHTML = `<span class="ausente-ico">📡</span> ${nome(outro)} saiu da sala… a partida fica guardada até ${artigo(outro) === 'a' ? 'ela' : 'ele'} voltar${p.jogo === 'desenho' ? ' (o relógio pausou)' : ''}`;
  if (!jogosMod) { $('jogo-corpo').innerHTML = '<div class="carregando"><span></span><span></span><span></span></div>'; carregarJogos().then(render); return; }
  jogosMod.pintar($('jogo-corpo'), p, S.estado);
}

export function render() {
  pintarPresenca();
  pintarGeral();
  pintarCartoes();
  pintarConvite();
  pintarNossas();
  if (S.vista === 'jogo') pintarJogo();
}

// ===== sem login =====
function portao() {
  $('lobby').innerHTML = `<div class="portao"><div class="portao-emoji">💛</div><h2>Entre pelo chat primeiro</h2>
    <p>Os jogos a dois usam o mesmo login da conversa. Entre lá e volte aqui.</p>
    <a class="btn primario" href="../" id="ir-chat">Ir para o chat</a></div>`;
  $('lobby').hidden = false;
  $('jogo').hidden = true;
  $('convite').hidden = true;
  $('ir-chat').addEventListener('click', (e) => {
    if (!EMBED) return;
    e.preventDefault();
    toParent({ type: 'nos:tab', tab: 'conversa' });
  });
}

// ===== boot =====
async function boot() {
  if (!EMBED) {
    if (!(await liberado())) { location.replace('/'); return; }
  }
  document.documentElement.style.visibility = '';
  $('voltar').addEventListener('click', () => fecharJogo());
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (fecharFolha) fecharFolha(); else if (S.vista === 'jogo') fecharJogo(); else if (EMBED) toParent({ type: 'nos:home' });
  });
  if (EMBED) {
    addEventListener('message', (e) => {
      if (e.origin !== location.origin || e.source !== window.parent) return;
      if (e.data?.type !== 'nos:pop') return;
      const d = e.data.depth | 0;
      if (esperandoAberto() && d < prof()) { profAvisada = d; cancelarEspera(); }
      if (fecharFolha && d < prof()) { const f = fecharFolha; fecharFolha = null; f(); }
      if (d === 0) fecharJogo({ doHistorico: true });
      profAvisada = prof();
    });
    const campo = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type === 'text'));
    addEventListener('focusin', (e) => { if (campo(e.target)) toParent({ type: 'nos:keyboard', open: true }); });
    addEventListener('focusout', (e) => { if (campo(e.target)) toParent({ type: 'nos:keyboard', open: false }); });
  } else {
    history.replaceState({}, '');
    addEventListener('popstate', () => {
      if (ignorarPop) { ignorarPop -= 1; return; }
      if (!history.state?.jogo) fecharJogo({ doHistorico: true });
    });
  }

  S.token = readToken();
  if (!S.token) { portao(); document.documentElement.dataset.ready = '1'; return; }
  // 1ª pintura: do cache (placar) e esqueleto; a rede chega por baixo
  montarCartoes();
  render();
  document.documentElement.dataset.ready = '1';
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
  idle(() => { carregarJogos(); nossasMod().then((m) => m.recarregar()); });
  try {
    await conectar();
  } catch {
    $('conexao').hidden = false;
    $('conexao').textContent = 'sem conexão com o servidor 😕';
  }
}

boot();
window.__adois = { S, abrirJogo, fecharJogo, render };
