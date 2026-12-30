// ÁUDIO da virada: música (elementos <audio> → GainNode, crossfade por ganho) + efeitos
// (Web Audio: sons reais decodificados UMA vez, crepitar sintetizado).
//
// Navegador não deixa tocar nada antes de um gesto: `destravar()` é chamado no
// primeiro toque e cria/retoma o AudioContext. Antes disso tudo vira no-op.

import { MUSICAS } from './dados.js';
import { mudo, aoMudar } from '../../js/som.js'; // mudo global do app

export const SONS = {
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
  // iPhone: sem isso o Web Audio fica MUDO com a chave de silencioso ligada
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* sem audioSession */ }
  liberarPlayers();
  if (destravado && ctx?.state === 'running') { rotearMusica(); tocarPendente(); return; }
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      // navegador sem Web Audio: ficam sem efeitos, mas a música (<audio>) toca
      if (!AC) { destravado = true; tocarPendente(); return; }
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
    if (ctx.state !== 'running') ctx.resume().then(rotearMusica).catch(() => {});
    else rotearMusica();
    destravado = true;
    carregarEfeitos();
  } catch { /* sem áudio, segue a vida */ }
  tocarPendente();
}

// iPhone: cada <audio> só toca SOZINHO (a música acabou → começa de novo; a meia-noite)
// depois de passar por um load()/play() DENTRO de um toque — e a regra vale por elemento.
// São dois players que se alternam: sem isto o segundo nunca era "tocado" e a música
// parava no fim da primeira volta (e podia faltar nos fogos) até ela tocar na tela de novo.
// load() num <audio> ainda sem src não baixa nada; só registra o toque naquele elemento.
const liberados = new WeakSet();
function liberarPlayers() {
  for (const a of players) {
    if (liberados.has(a)) continue;
    if (!a.paused) { liberados.add(a); continue; } // já está tocando: liberado
    if (a.getAttribute('src')) continue; // com música carregada: quem libera é o play() do próprio toque
    try { a.load(); } catch { /* segue */ }
    // Safari antigo (sem userActivation): repete a cada toque, não custa nada
    if (navigator.userActivation?.isActive) liberados.add(a);
  }
}

// a música pendente (pedida antes do toque, ou que falhou no play) começa agora.
// Fica fora do "já destravado": um play que falhou depois (rede) tenta de novo no próximo toque.
function tocarPendente() {
  if (pendente) { const p = pendente; pendente = null; tocarMusica(p.id, p.opts); }
}

export const audioPronto = () => !!ctx && ctx.state === 'running';

function carregarEfeitos() {
  if (carregando) return carregando;
  let faltou = false;
  carregando = Promise.all(Object.entries(SONS).map(async ([k, url]) => {
    if (buffers[k]) return;
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(r.status);
      const arr = await r.arrayBuffer();
      buffers[k] = await ctx.decodeAudioData(arr);
    } catch { faltou = true; /* som que falhou vira silêncio (e tenta de novo no próximo toque) */ }
  })).then(() => {
    if (!crepitares.length) crepitares = [0, 1, 2].map((i) => sintetizarCrepitar(1.6 + i * 0.4, i));
    if (faltou) carregando = null;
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
// MIXAGEM: cada efeito → ganho → pan → (lowpass da distância) → mestre, e um
// "envio" pro ECO (convolver com resposta sintetizada: cauda de ~2,6 s + dois
// rebatimentos nos prédios). Longe = mais abafado, mais atrasado e mais eco.
let eco = null;
function pegarEco() {
  if (eco || !ctx) return eco;
  try {
    const sr = ctx.sampleRate, dur = 2.8, n = Math.floor(sr * dur);
    const ir = ctx.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const ruido = Math.random() * 2 - 1;
        lp += (ruido - lp) * (0.08 + 0.5 * Math.exp(-t * 3)); // escurece com o tempo
        d[i] = t < 0.02 ? 0 : lp * Math.exp(-t * 2.2) * 0.9;
      }
      // rebatimentos (eco da cidade), um pouco diferentes em cada lado
      for (const [tt, a] of [[0.34 + ch * 0.03, 0.35], [0.78 - ch * 0.04, 0.2]]) {
        const i0 = Math.floor(tt * sr);
        for (let j = 0; j < sr * 0.05 && i0 + j < n; j++) d[i0 + j] += (Math.random() * 2 - 1) * a * Math.exp(-j / (sr * 0.012));
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    const ret = ctx.createGain();
    ret.gain.value = 0.42;
    conv.connect(ret);
    ret.connect(mestre);
    eco = conv;
  } catch { eco = null; }
  return eco;
}

function saida(vol, pan, longe = 0, { envio = 0, corte = 0 } = {}) {
  // vol → panner → (lowpass pela distância) → mestre (+ envio pro eco)
  const g = ctx.createGain();
  g.gain.value = vol;
  let ult = g;
  if (ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    ult.connect(p);
    ult = p;
  }
  const fc = corte || (longe > 0.05 ? 16000 - longe * 13500 : 0); // longe = mais abafado
  if (fc) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = fc;
    ult.connect(f);
    ult = f;
  }
  ult.connect(mestre);
  if (envio > 0 && pegarEco()) {
    const e = ctx.createGain();
    e.gain.value = envio;
    ult.connect(e);
    e.connect(eco);
  }
  return g;
}

function tocarBuffer(buf, { vol = 1, pan = 0, rate = 1, quando = 0, longe = 0, offset = 0, envio = 0, corte = 0 } = {}) {
  if (!audioPronto() || !buf) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  src.connect(saida(vol, pan, longe, { envio, corte }));
  src.start(ctx.currentTime + Math.max(0, quando), offset);
}

/**
 * Explosão: tamanho 0..1 (peso do boom), longe 0..1 (som chega atrasado, abafado
 * e com mais eco), x 0..1 na tela (pan), tipo (muda o "depois" do estouro).
 */
export function boom({ tamanho = 0.6, longe = 0.3, x = 0.5, crepita = 0.5, tipo = '' } = {}) {
  if (!audioPronto()) return;
  const grande = tamanho > 0.55;
  const buf = grande ? buffers.boomGrande : (Math.random() < 0.5 ? buffers.boomSeco : buffers.boomGrande);
  const atraso = longe * 0.32; // luz antes do som
  const vol = (0.28 + tamanho * 0.62) * (1 - longe * 0.55); // pico medido +0,2 dBTP com 0,32+0,72: baixado ~1,5 dB
  const rate = grande ? rnd(0.8, 1.0) : rnd(0.95, 1.3);
  const pan = (x - 0.5) * 1.4;
  const envio = 0.18 + longe * 0.5;
  tocarBuffer(buf, { vol, pan, rate, quando: atraso, longe, envio });
  // os grandões ganham um "peito" grave por baixo (sente no celular com fone)
  if (tamanho > 0.8 && buffers.boomGrande) {
    tocarBuffer(buffers.boomGrande, { vol: vol * 0.55, pan: pan * 0.5, rate: rnd(0.55, 0.65), quando: atraso + 0.01, corte: 260, envio: 0.1 });
  }
  if (crepita > 0 && crepitares.length) {
    const pega = () => crepitares[Math.floor(Math.random() * crepitares.length)];
    const chuva = tipo === 'salgueiro' || tipo === 'palmeira';
    // salgueiro/palmeira: chiado comprido e grave das brasas caindo; glitter/texto: estalinho denso
    tocarBuffer(pega(), {
      vol: (chuva ? 0.2 : 0.24) * crepita * (1 - longe * 0.5),
      pan: (x - 0.5) * 1.2,
      rate: chuva ? rnd(0.62, 0.75) : rnd(0.9, 1.25),
      quando: atraso + (chuva ? rnd(0.45, 0.7) : rnd(0.25, 0.5)),
      longe: longe * 0.5,
      envio: 0.12,
    });
    if (tipo === 'glitter' || tipo === 'texto' || tipo === 'crisantemo') {
      // segunda camada, mais aberta no estéreo e atrasada (o brilho "espalha")
      tocarBuffer(pega(), {
        vol: 0.16 * crepita, pan: -(x - 0.5) * 1.2 + (Math.random() - 0.5) * 0.6,
        rate: rnd(1.05, 1.35), quando: atraso + rnd(0.6, 0.9), longe: longe * 0.5, envio: 0.15,
      });
    }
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

/** batida de cada segundo da contagem: um CORAÇÃO (tum-tum), mais forte no fim */
export function batida(forte = false) {
  if (!audioPronto()) return;
  const t = ctx.currentTime;
  const pancada = (quando, f0, ganho) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, quando);
    o.frequency.exponentialRampToValueAtTime(36, quando + 0.16);
    g.gain.setValueAtTime(0.0001, quando);
    g.gain.exponentialRampToValueAtTime(ganho, quando + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, quando + 0.24);
    o.connect(g);
    g.connect(mestre);
    if (pegarEco()) { const e = ctx.createGain(); e.gain.value = 0.12; g.connect(e); e.connect(eco); }
    o.start(quando);
    o.stop(quando + 0.3);
    // "pele": um toque curtinho de ruído grave por cima (dá o corpo do tum)
    const n = Math.floor(ctx.sampleRate * 0.05);
    const b = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n * 0.18));
    const src = ctx.createBufferSource();
    src.buffer = b;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 160;
    const gn = ctx.createGain();
    gn.gain.value = ganho * 0.9;
    src.connect(lp); lp.connect(gn); gn.connect(mestre);
    src.start(quando);
  };
  pancada(t, forte ? 92 : 78, forte ? 0.95 : 0.7);           // tum
  pancada(t + 0.24, forte ? 76 : 64, forte ? 0.6 : 0.42);    // -tum
}

// ---------------------------------------------------------------- música
// Dois <audio> que se alternam: o que entra sobe o volume enquanto o outro desce.
const VOL_MUSICA = 0.6;
const players = [new Audio(), new Audio()];
players.forEach((a) => { a.preload = 'none'; a.volume = 0; });
// (vols/ganhos e rotearMusica ficam logo abaixo, junto da rampa)
let ativo = 0;
let atualId = null;
let alvoVol = VOL_MUSICA;
let fades = new Map();
let pendente = null;
const ouvintes = new Set();

const avisar = () => ouvintes.forEach((f) => f(estadoMusica()));
export const aoMudarMusica = (f) => { ouvintes.add(f); return () => ouvintes.delete(f); };
export const estadoMusica = () => ({ id: atualId, tocando: !players[ativo].paused, titulo: MUSICAS[atualId]?.titulo || '' });

// VOLUME da música: no iPhone `audio.volume` é só leitura (sempre 1) — fade e
// crossfade por .volume não funcionam lá. Então cada <audio> passa por um GainNode
// (createMediaElementSource, no MESMO AudioContext dos efeitos) assim que o toque
// destrava o som; antes disso (ou se der erro) o .volume segue de plano B.
// `vols` guarda o volume "de verdade" de cada player, valha por onde valer.
const vols = new Map(players.map((a) => [a, 0]));
const ganhos = new Map();
function rotearMusica() {
  if (!ctx || ctx.state !== 'running' || ganhos.size) return;
  try {
    for (const a of players) {
      const fonte = ctx.createMediaElementSource(a);
      const g = ctx.createGain();
      g.gain.value = vols.get(a) ?? 0;
      fonte.connect(g);
      g.connect(saidaMudo); // direto na saída: o compressor dos booms não "bombeia" a música
      ganhos.set(a, g);
      try { a.volume = 1; } catch { /* iOS: só leitura */ }
    }
  } catch { ganhos.clear(); /* fica no .volume */ }
}
function aplicarVol(el, v) {
  vols.set(el, v);
  const g = ganhos.get(el);
  if (g) g.gain.setTargetAtTime(v, ctx.currentTime, 0.015);
  else { try { el.volume = v; } catch { /* iOS */ } }
}

function rampa(el, para, ms, fim) {
  clearInterval(fades.get(el));
  const de = vols.get(el) ?? 0;
  const t0 = performance.now();
  const id = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    aplicarVol(el, Math.max(0, Math.min(1, de + (para - de) * k)));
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
  aplicarVol(novo, 0);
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
/** devolve false se não havia música começada pra retomar */
export function retomarMusica(fade = 600) {
  const a = players[ativo];
  if (!a.src || !destravado) return false;
  a.play().then(avisar).catch(() => {});
  rampa(a, alvoVol, fade);
  return true;
}

/** esquece a música que ia começar no próximo toque (o vídeo vai tocar com som) */
export function descartarPendente() { pendente = null; }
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
