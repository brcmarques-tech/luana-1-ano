// ÁUDIO da virada: música (elementos <audio>, crossfade por volume) + efeitos
// (Web Audio: sons reais decodificados UMA vez, crepitar sintetizado).
//
// Navegador não deixa tocar nada antes de um gesto: `destravar()` é chamado no
// primeiro toque e cria/retoma o AudioContext. Antes disso tudo vira no-op.

import { MUSICAS } from './dados.js';
import { mudo, aoMudar } from '../../js/som.js'; // mudo global do app

const SONS = {
  boomGrande: 'sons/boom-grande.mp3',
  boomSeco: 'sons/boom-seco.mp3',
  subida: 'sons/subida.mp3',
  riser: 'sons/riser.mp3',
};
const RISER_PICO = 7.637; // s — medido (o pico do riser fica no fim do arquivo)

let ctx = null;
let mestre = null;
let saidaMudo = null; // ganho final: 0 quando o app está no mudo
let buffers = {};
let crepitares = []; // buffers sintetizados
let carregando = null;
let destravado = false;

const rnd = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- destravar
export function destravar() {
  if (destravado && ctx?.state === 'running') return;
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC({ latencyHint: 'interactive' });
      mestre = ctx.createDynamicsCompressor(); // segura os picos quando vários booms somam
      mestre.threshold.value = -10;
      mestre.knee.value = 8;
      mestre.ratio.value = 6;
      saidaMudo = ctx.createGain();
      saidaMudo.gain.value = mudo() ? 0 : 1;
      mestre.connect(saidaMudo);
      saidaMudo.connect(ctx.destination);
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    destravado = true;
    carregarEfeitos();
  } catch { /* sem áudio, segue a vida */ }
  // a música pendente (pedida antes do toque) começa agora
  if (pendente) { const p = pendente; pendente = null; tocarMusica(p.id, p.opts); }
}

export const audioPronto = () => !!ctx && ctx.state === 'running';

function carregarEfeitos() {
  if (carregando) return carregando;
  carregando = Promise.all(Object.entries(SONS).map(async ([k, url]) => {
    try {
      const r = await fetch(url);
      const arr = await r.arrayBuffer();
      buffers[k] = await ctx.decodeAudioData(arr);
    } catch { /* som que falhou vira silêncio */ }
  })).then(() => {
    crepitares = [0, 1, 2].map((i) => sintetizarCrepitar(1.6 + i * 0.4, i));
  });
  return carregando;
}

// crepitar de fogos: estalos curtíssimos de ruído com decaimento, densos no
// começo e rareando — gerado uma vez num buffer (barato pra tocar depois)
function sintetizarCrepitar(dur, semente) {
  const sr = ctx.sampleRate;
  const n = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, n, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const estalos = 260 + semente * 60;
  for (let i = 0; i < estalos; i++) {
    // distribuição mais densa no início
    const t = Math.pow(Math.random(), 1.8) * (dur - 0.02);
    const ini = Math.floor(t * sr);
    const len = Math.floor(rnd(0.002, 0.009) * sr);
    const amp = rnd(0.15, 1) * (1 - t / dur * 0.6);
    const pan = Math.random();
    const decai = rnd(250, 900);
    for (let j = 0; j < len && ini + j < n; j++) {
      const v = (Math.random() * 2 - 1) * amp * Math.exp(-j / sr * decai);
      L[ini + j] += v * (1 - pan);
      R[ini + j] += v * pan;
    }
  }
  return buf;
}

// ---------------------------------------------------------------- efeitos
function saida(vol, pan, longe = 0) {
  // vol → panner → (lowpass pela distância) → mestre
  const g = ctx.createGain();
  g.gain.value = vol;
  let ult = g;
  if (ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    ult.connect(p);
    ult = p;
  }
  if (longe > 0.05) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 16000 - longe * 13500; // longe = mais abafado
    ult.connect(f);
    ult = f;
  }
  ult.connect(mestre);
  return g;
}

function tocarBuffer(buf, { vol = 1, pan = 0, rate = 1, quando = 0, longe = 0, offset = 0 } = {}) {
  if (!audioPronto() || !buf) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  src.connect(saida(vol, pan, longe));
  src.start(ctx.currentTime + Math.max(0, quando), offset);
}

/**
 * Explosão: tamanho 0..1 (peso do boom), longe 0..1 (som chega atrasado e abafado),
 * x 0..1 na tela (pan).
 */
export function boom({ tamanho = 0.6, longe = 0.3, x = 0.5, crepita = 0.5 } = {}) {
  if (!audioPronto()) return;
  const grande = tamanho > 0.55;
  const buf = grande ? buffers.boomGrande : (Math.random() < 0.5 ? buffers.boomSeco : buffers.boomGrande);
  const atraso = longe * 0.32; // luz antes do som
  const vol = (0.35 + tamanho * 0.75) * (1 - longe * 0.6);
  const rate = grande ? rnd(0.78, 1.0) : rnd(0.95, 1.35);
  tocarBuffer(buf, { vol, pan: (x - 0.5) * 1.4, rate, quando: atraso, longe });
  if (crepita > 0 && crepitares.length) {
    const c = crepitares[Math.floor(Math.random() * crepitares.length)];
    tocarBuffer(c, {
      vol: 0.22 * crepita * (1 - longe * 0.5),
      pan: (x - 0.5) * 1.2,
      rate: rnd(0.85, 1.25),
      quando: atraso + rnd(0.25, 0.55), // crepita quando as estrelas já abriram
      longe: longe * 0.5,
    });
  }
}

export function subida({ x = 0.5, vol = 0.18 } = {}) {
  tocarBuffer(buffers.subida, { vol, pan: (x - 0.5), rate: rnd(0.55, 0.85) });
}

export function estalinho({ x = 0.5, vol = 0.12 } = {}) {
  if (!crepitares.length) return;
  tocarBuffer(crepitares[0], { vol, pan: (x - 0.5), rate: rnd(1.3, 1.8), offset: rnd(0, 0.3) });
}

/** riser agendado para o pico cair exatamente em `msAteZero` */
let riserSrc = null;
export function riserAte(msAteZero) {
  if (!audioPronto() || !buffers.riser) return;
  pararRiser();
  const s = msAteZero / 1000;
  const src = ctx.createBufferSource();
  src.buffer = buffers.riser;
  src.connect(saida(2.4, 0)); // arquivo gravado baixo (-28 LUFS)
  if (s >= RISER_PICO) src.start(ctx.currentTime + (s - RISER_PICO));
  else src.start(ctx.currentTime, RISER_PICO - s);
  riserSrc = src;
}
export function pararRiser() { try { riserSrc?.stop(); } catch { /* já parou */ } riserSrc = null; }

/** batida grave de cada segundo da contagem (sintetizada) */
export function batida(forte = false) {
  if (!audioPronto()) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(forte ? 110 : 85, t);
  o.frequency.exponentialRampToValueAtTime(38, t + 0.25);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(forte ? 0.9 : 0.6, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
  o.connect(g);
  g.connect(mestre);
  o.start(t);
  o.stop(t + 0.4);
}

// ---------------------------------------------------------------- música
// Dois <audio> que se alternam: o que entra sobe o volume enquanto o outro desce.
const VOL_MUSICA = 0.6;
const players = [new Audio(), new Audio()];
players.forEach((a) => { a.preload = 'none'; a.volume = 0; });
let ativo = 0;
let atualId = null;
let alvoVol = VOL_MUSICA;
let fades = new Map();
let pendente = null;
const ouvintes = new Set();

const avisar = () => ouvintes.forEach((f) => f(estadoMusica()));
export const aoMudarMusica = (f) => { ouvintes.add(f); return () => ouvintes.delete(f); };
export const estadoMusica = () => ({ id: atualId, tocando: !players[ativo].paused, titulo: MUSICAS[atualId]?.titulo || '' });

function rampa(el, para, ms, fim) {
  clearInterval(fades.get(el));
  const de = el.volume;
  const t0 = performance.now();
  const id = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    el.volume = Math.max(0, Math.min(1, de + (para - de) * k));
    if (k >= 1) { clearInterval(id); fades.delete(el); fim?.(); }
  }, 40);
  fades.set(el, id);
}

/** pré-carrega uma música (ex.: a da virada, durante a contagem) */
export function preCarregarMusica(id) {
  const m = MUSICAS[id];
  if (!m) return;
  const livre = players[1 - ativo];
  if (!livre.src.endsWith(m.src.replace('..', ''))) {
    livre.preload = 'auto';
    livre.src = m.src;
    livre.load();
  }
}

/**
 * Toca a música `id`. Se já for a atual, só garante que está tocando.
 * opts: { fade (ms), inicio (s), loop, aoAcabar }
 */
export function tocarMusica(id, opts = {}) {
  const m = MUSICAS[id];
  if (!m) return;
  if (!destravado) { pendente = { id, opts }; atualId = id; avisar(); return; }
  const { fade = 1500, inicio = 0, aoAcabar = null } = opts;
  const atual = players[ativo];
  if (id === atualId && atual.src && !atual.paused) {
    rampa(atual, alvoVol, fade);
    return;
  }
  const novo = players[1 - ativo];
  if (!novo.src.endsWith(m.src.replace('..', ''))) novo.src = m.src;
  novo.preload = 'auto';
  try { if (inicio) novo.currentTime = inicio; } catch { /* metadados ainda não */ }
  novo.volume = 0;
  novo.onended = aoAcabar;
  novo.play().then(avisar).catch(() => { pendente = { id, opts }; });
  rampa(novo, alvoVol, fade);
  if (atualId && !atual.paused) rampa(atual, 0, fade, () => { atual.pause(); });
  ativo = 1 - ativo;
  atualId = id;
  avisar();
}

export function pausarMusica(fade = 500) {
  const a = players[ativo];
  rampa(a, 0, fade, () => { a.pause(); avisar(); });
}
export function retomarMusica(fade = 600) {
  const a = players[ativo];
  if (!a.src) return;
  a.play().then(avisar).catch(() => {});
  rampa(a, alvoVol, fade);
}
export const musicaTocando = () => !players[ativo].paused;

/** abaixa (ducking) ou devolve o volume da música */
export function volumeMusica(fator, ms = 800) {
  alvoVol = VOL_MUSICA * fator;
  const a = players[ativo];
  if (!a.paused) rampa(a, alvoVol, ms);
}

/** para tudo de música com fade */
export function pararMusica(ms = 800) {
  players.forEach((a) => { if (!a.paused) rampa(a, 0, ms, () => a.pause()); });
}

// mudo global: rampa curta no ganho final do Web Audio (os <audio> o som.js já cala)
aoMudar((m) => {
  if (!ctx || !saidaMudo) return;
  const t = ctx.currentTime;
  saidaMudo.gain.cancelScheduledValues(t);
  saidaMudo.gain.setValueAtTime(saidaMudo.gain.value, t);
  saidaMudo.gain.linearRampToValueAtTime(m ? 0 : 1, t + 0.08);
});

// aba escondida: AudioContext suspende sozinho em alguns Androids; ao voltar, retoma
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && ctx && ctx.state !== 'running' && destravado) ctx.resume().catch(() => {});
});
