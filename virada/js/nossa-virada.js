// NOSSA VIRADA — o vídeo do nosso 2026 → 2027, montado em código.
//
// Palco fixo 1080x1920. Tudo é função do tempo `t` (segundos do vídeo):
//   - relógio virtual: performance.now e requestAnimationFrame são trocados por
//     um relógio que só anda quando a gente manda (passos fixos de 1/60 s), então
//     o motor de fogos (fogos.js, importado como está) fica determinístico;
//   - Math.random com semente: o mesmo quadro sai igual em toda gravação.
// ?render=1 → quem grava chama window.__nv.quadro(n) e tira o screenshot.
// Sem ?render → prévia em tempo real com a música (toque para tocar; ?t=40 pula).

import { Fogos } from './fogos.js';

// ------------------------------------------------------------ constantes
const params = new URLSearchParams(location.search);
const RENDER = params.has('render');
const W = 1080, H = 1920, IW = 768, IH = 1344;
const S0 = Math.max(W / IW, H / IH);
const FPS = 30;
const DT = 1 / 60;
const DURACAO = 58.0;
const MEIA_NOITE = 45.81; // = 4:01.81 da música (o refrão volta depois do respiro)
const MUSICA = { src: '../assets/audio/antes-do-primeiro-beijo.mp3', inicio: 196.0 };

// ------------------------------------------------------------ sorte com semente
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
Math.random = mulberry32(20270101); // o motor de fogos usa Math.random
const rp = mulberry32(17062025);    // partículas do cenário
const rg = mulberry32(31122026);    // granulação
const r = (a, b) => a + rp() * (b - a);

// ------------------------------------------------------------ relógio virtual
const agoraReal = performance.now.bind(performance);
const rafReal = window.requestAnimationFrame.bind(window);
let vt = 0;          // ms virtuais
let tempo = 0;       // s do vídeo (simulação)
let filaRaf = [];
Object.defineProperty(performance, 'now', { value: () => vt, configurable: true });
window.requestAnimationFrame = (cb) => { filaRaf.push(cb); return filaRaf.length; };
function rodarRaf() {
  const cbs = filaRaf; filaRaf = [];
  for (const cb of cbs) cb(vt);
}

// ------------------------------------------------------------ util
const $ = (id) => document.getElementById(id);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;
const prog = (t, a, b) => clamp((t - a) / (b - a));
const E = {
  lin: (x) => x,
  io: (x) => 0.5 - 0.5 * Math.cos(Math.PI * x),
  out: (x) => 1 - (1 - x) ** 3,
  in: (x) => x ** 3,
  in2: (x) => x * x,
  outBack: (x) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2; },
};
const smooth = (t, a, b) => { const x = prog(t, a, b); return x * x * (3 - 2 * x); };

function sprite([rr, gg, bb], s = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, `rgba(${rr},${gg},${bb},0.9)`);
  g.addColorStop(0.5, `rgba(${rr},${gg},${bb},0.25)`);
  g.addColorStop(1, `rgba(${rr},${gg},${bb},0)`);
  x.fillStyle = g; x.fillRect(0, 0, s, s);
  return c;
}
const SP = {
  ouro: sprite([255, 200, 100]), branco: sprite([255, 246, 230]), laranja: sprite([255, 120, 40]),
  rosa: sprite([255, 110, 160]), lilas: sprite([200, 140, 255]), verde: sprite([150, 255, 190]),
  ciano: sprite([130, 225, 255]), creme: sprite([255, 236, 200]),
};

// ------------------------------------------------------------ cenas
// cam: quadros-chave {t, x, y (foco 0..1 na ilustração), z (zoom sobre "cobrir"), r (graus), e (easing até aqui)}
// paralaxe: quanto o fundo "atrasa" em relação ao casal (0 = sem atraso)
// mascara: elipse do casal (camada da frente, nítida)
const CENAS = [
  { id: 'c1', src: 'momentos/1-champanhe-porta.webp', t0: 0, t1: 5.82, lembranca: true, noite: true, part: 'champanhe',
    cam: [{ t: 0, x: 0.50, y: 0.42, z: 1.26 }, { t: 5.82, x: 0.52, y: 0.52, z: 1.08, e: 'out' }],
    mascara: { x: 0.50, y: 0.62, rx: 0.46, ry: 0.42 }, paralaxe: 0.3 },
  { id: 'c2', src: 'momentos/2-carnaval.webp', t0: 5.82, t1: 11.44, lembranca: true, part: 'confete',
    cam: [{ t: 5.82, x: 0.44, y: 0.56, z: 1.10, r: -0.7 }, { t: 11.44, x: 0.47, y: 0.46, z: 1.22, r: 0.7, e: 'io' }],
    mascara: { x: 0.48, y: 0.62, rx: 0.44, ry: 0.40 }, paralaxe: 0.3 },
  { id: 'c3', src: 'momentos/3-cavalo.webp', t0: 11.44, t1: 17.05, lembranca: true, part: 'poeira',
    // enquadramento sempre à direita/abaixo: o canto superior esquerdo da arte tem um borrão de texto
    cam: [{ t: 11.44, x: 0.585, y: 0.57, z: 1.19 }, { t: 17.05, x: 0.585, y: 0.50, z: 1.27, e: 'io' }],
    mascara: { x: 0.55, y: 0.55, rx: 0.42, ry: 0.42 }, paralaxe: 0.3 },
  { id: 'c4', src: 'momentos/4-um-ano.webp', t0: 17.05, t1: 21.97, lembranca: true, part: 'coracoes',
    cam: [{ t: 17.05, x: 0.50, y: 0.50, z: 1.06 }, { t: 21.3, x: 0.53, y: 0.54, z: 1.2, e: 'io' },
      { t: 21.97, x: 0.592, y: 0.588, z: 3.6, e: 'in' }],
    mascara: { x: 0.52, y: 0.55, rx: 0.46, ry: 0.40 }, paralaxe: 0.3 },
  { id: 'c5', src: 'momentos/5-zumbis.webp', t0: 25.49, t1: 31.11, noite: true, part: 'brasas',
    cam: [{ t: 25.49, x: 0.50, y: 0.62, z: 1.22 }, { t: 31.11, x: 0.50, y: 0.40, z: 1.10, e: 'io' }],
    mascara: { x: 0.52, y: 0.58, rx: 0.40, ry: 0.36 }, paralaxe: 0.35 },
  { id: 'c6', src: 'momentos/6-criaturas.webp', t0: 31.11, t1: 36.74, noite: true, part: 'vagalumes',
    cam: [{ t: 31.11, x: 0.50, y: 0.56, z: 1.30, r: -1.2 }, { t: 36.74, x: 0.50, y: 0.46, z: 1.08, r: 0, e: 'out' }],
    mascara: { x: 0.50, y: 0.62, rx: 0.48, ry: 0.40 }, paralaxe: 0.3 },
  { id: 'c7', src: 'momentos/7-bichos.webp', t0: 36.74, t1: MEIA_NOITE, noite: true, part: 'flocos',
    cam: [{ t: 36.74, x: 0.50, y: 0.62, z: 1.16 }, { t: 41.67, x: 0.50, y: 0.53, z: 1.06, e: 'out' },
      { t: MEIA_NOITE, x: 0.50, y: 0.45, z: 1.34, e: 'in2' }],
    mascara: { x: 0.50, y: 0.62, rx: 0.48, ry: 0.40 }, paralaxe: 0.3 },
  { id: 'c8', src: 'momentos/8-meia-noite.webp', t0: MEIA_NOITE, t1: 99, noite: true, part: 'ouro',
    cam: [{ t: MEIA_NOITE, x: 0.48, y: 0.44, z: 1.30 }, { t: 46.9, x: 0.50, y: 0.50, z: 1.0, e: 'out' },
      { t: 49.6, x: 0.50, y: 0.50, z: 1.0 }, { t: DURACAO, x: 0.50, y: 0.56, z: 1.12, e: 'io' }],
    mascara: { x: 0.48, y: 0.62, rx: 0.46, ry: 0.40 }, paralaxe: 0 },
];
const INTERLUDIO = { t0: 21.97, t1: 25.49 };

function camEm(cena, t) {
  const k = cena.cam;
  if (t <= k[0].t) return { r: 0, ...k[0] };
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i].t) {
      const a = k[i - 1], b = k[i];
      const e = E[b.e || 'io'](prog(t, a.t, b.t));
      return { x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), z: lerp(a.z, b.z, e), r: lerp(a.r || 0, b.r || 0, e) };
    }
  }
  return { r: 0, ...k[k.length - 1] };
}

/** escala e foco já presos dentro da ilustração (nunca mostra borda, nem girando) */
function resolver(c) {
  const rad = (c.r || 0) * Math.PI / 180, co = Math.abs(Math.cos(rad)), si = Math.abs(Math.sin(rad));
  let s = S0 * c.z;
  s = Math.max(s, (W * co + H * si) / IW, (W * si + H * co) / IH);
  const hw = (W / 2 * co + H / 2 * si) / s / IW;
  const hh = (W / 2 * si + H / 2 * co) / s / IH;
  return { s, fx: clamp(c.x, hw, 1 - hw), fy: clamp(c.y, hh, 1 - hh), r: c.r || 0 };
}
function transformDe(c) {
  const q = resolver(c);
  return `translate(${W / 2}px,${H / 2}px) rotate(${q.r}deg) scale(${q.s}) translate(${-q.fx * IW}px,${-q.fy * IH}px)`;
}
/** ponto da ilustração (0..1) → ponto na tela */
function naTela(c, ix, iy) {
  const q = resolver(c);
  const rad = q.r * Math.PI / 180;
  const dx = (ix - q.fx) * IW * q.s, dy = (iy - q.fy) * IH * q.s;
  return [W / 2 + dx * Math.cos(rad) - dy * Math.sin(rad), H / 2 + dx * Math.sin(rad) + dy * Math.cos(rad)];
}

// monta o DOM das cenas (fundo desfocado + casal nítido por cima, mesma arte)
const imgs = [];
for (const c of CENAS) {
  const el = document.createElement('div');
  el.className = 'cena';
  el.id = c.id;
  const fundo = new Image(); fundo.src = c.src; fundo.className = 'fundo';
  const frente = new Image(); frente.src = c.src; frente.className = 'frente';
  const m = c.mascara;
  const mask = `radial-gradient(ellipse ${m.rx * IW}px ${m.ry * IH}px at ${m.x * IW}px ${m.y * IH}px, #000 58%, rgba(0,0,0,0) 100%)`;
  frente.style.webkitMaskImage = mask; frente.style.maskImage = mask;
  el.append(fundo, frente);
  $('cenas').append(el);
  c.el = el; c.fundo = fundo; c.frente = frente;
  imgs.push(fundo, frente);
}

// ------------------------------------------------------------ motor de fogos (fogos.js, como está)
const cvF = $('fogos');
const eventos = [];  // explosões → mixagem dos booms
const subidas = [];  // foguetes subindo → assobio
const eng = new Fogos(cvF, {
  aoExplodir(o) { eventos.push({ t: +tempo.toFixed(4), x: +o.x.toFixed(3), tamanho: +o.tamanho.toFixed(3), longe: o.longe, crepita: o.crepita, tipo: o.tipo }); },
  aoSubir(o) { subidas.push({ t: +tempo.toFixed(4), x: +o.x.toFixed(3) }); },
});
// o motor mede a janela; aqui o "mundo" é sempre o palco 1080x1920, DPR 1
window.removeEventListener('resize', eng.redimensionar);
Object.assign(eng, { w: W, h: H, dpr: 1, dprMax: 1, base: Math.min(W, H * 0.75) });
cvF.width = W; cvF.height = H;
eng.ctx.setTransform(1, 0, 0, 1, 0, 0);
eng.stats.dpr = 1;
// tremor do motor (Web Animations, tempo real) → vira tremor de câmera no relógio virtual
let tremor = { t0: -9, a: 0 };
cvF.animate = (kf) => {
  const m = /translate\(([-\d.]+)px/.exec(kf?.[1]?.transform || '');
  tremor = { t0: tempo, a: m ? Math.abs(+m[1]) : 4 };
  return { cancel() {}, finished: Promise.resolve() };
};

// ------------------------------------------------------------ agenda dos fogos (t = hora do ESTOURO)
const agenda = [];
// foguete que sobe e estoura em t
const F = (t, x, y, tipo, o = {}) => {
  const dur = o.dur ?? 1.05;
  agenda.push({ t: t - dur, fn: () => eng.lancar(x, y, tipo, { duracao: dur, ...o }) });
};
// estouro direto (sem foguete)
const X = (t, x, y, tipo, o = {}) => agenda.push({ t, fn: () => eng.explodir(x, y, tipo, o) });

// 01.01.2026 — fogos ao fundo, à direita (lembrança: mais longe, mais baixinho)
X(0.32, 830, 300, 'peonia', { cor: 'ouro', cor2: 'amarelo', escala: 0.85, longe: 0.6 });
F(1.4, 700, 210, 'anel', { cor: 'rosa', escala: 0.8, longe: 0.6 });
F(2.3, 950, 430, 'glitter', { cor: 'ouro', escala: 0.7, longe: 0.6 });
F(3.2, 780, 250, 'peonia', { cor: 'ciano', cor2: 'lilas', escala: 0.8, longe: 0.6 });
F(4.1, 920, 190, 'salgueiro', { cor: 'ouro', escala: 0.8, longe: 0.6 });
F(4.9, 690, 380, 'coracao', { cor: 'rosa', escala: 0.7, longe: 0.6 });
// "e agora…" — céu da virada
F(22.7, 320, 520, 'peonia', { cor: 'ouro', cor2: 'amarelo', escala: 0.9 });
F(23.3, 790, 450, 'anel', { cor: 'lilas', cor2: 'rosa', escala: 0.9 });
F(23.95, 540, 330, 'coracao', { cor: 'rosa', escala: 1.0 });
F(24.6, 230, 280, 'glitter', { cor: 'ciano', escala: 0.85 });
F(24.9, 860, 260, 'peonia', { cor: 'verde', cor2: 'ciano', escala: 0.85 });
X(25.40, 540, 760, 'peonia', { cor: 'branco', cor2: 'ouro', escala: 1.6 }); // estouro que vira corte
// no apocalipse
F(26.2, 300, 260, 'peonia', { cor: 'verde', cor2: 'ciano', escala: 0.9 });
F(27.0, 800, 200, 'crossette', { cor: 'ouro', escala: 1.0 });
F(27.8, 520, 330, 'peonia', { cor: 'rosa', cor2: 'lilas', escala: 1.0 });
F(28.6, 200, 180, 'salgueiro', { cor: 'ouro', escala: 1.0 });
F(29.3, 880, 350, 'glitter', { cor: 'ciano', escala: 0.9 });
F(30.1, 600, 160, 'anel', { cor: 'ouro', cor2: 'laranja', escala: 1.0 });
X(30.98, 540, 430, 'glitter', { cor: 'prata', escala: 1.5 }); // corte
// na ilha das criaturas
F(31.7, 280, 300, 'peonia', { cor: 'ciano', cor2: 'verde', escala: 0.95 });
F(32.4, 800, 230, 'coracao', { cor: 'rosa', escala: 1.0 });
F(33.2, 540, 150, 'peonia', { cor: 'lilas', cor2: 'rosa', escala: 1.1 });
F(33.9, 200, 420, 'glitter', { cor: 'ouro', escala: 0.9 });
F(34.7, 860, 380, 'anel', { cor: 'verde', cor2: 'ciano', escala: 1.0 });
F(35.5, 450, 250, 'salgueiro', { cor: 'ouro', escala: 1.0 });
F(36.1, 720, 170, 'crossette', { cor: 'laranja', escala: 0.95 });
// em casa, com a tropa
F(37.5, 300, 250, 'peonia', { cor: 'rosa', cor2: 'ouro', escala: 0.95 });
F(38.2, 780, 200, 'anel', { cor: 'ouro', cor2: 'amarelo', escala: 1.0 });
F(39.0, 540, 300, 'coracao', { cor: 'vermelho', cor2: 'rosa', escala: 1.05 });
F(39.8, 220, 180, 'glitter', { cor: 'prata', escala: 0.9 });
F(40.6, 860, 320, 'peonia', { cor: 'ciano', cor2: 'lilas', escala: 0.95 });
F(41.3, 540, 160, 'salgueiro', { cor: 'ouro', escala: 1.0 });
// o foguete que sobe durante o "1" e estoura na meia-noite
F(MEIA_NOITE, 540, 560, 'peonia', { cor: 'ouro', cor2: 'amarelo', escala: 2.0, dur: 0.96, x0: 540 });
// meia-noite: "2027" de partículas acendendo o 2027 pintado no céu
agenda.push({ t: MEIA_NOITE + 0.05, fn: () => eng.texto('2027', TXT2027.x, TXT2027.y, { largura: 700, segurar: 2.7, pontos: 1100, fonte: 'Quicksand' }) });
X(MEIA_NOITE + 0.18, 170, 300, 'peonia', { cor: 'rosa', cor2: 'lilas', escala: 1.25 });
X(MEIA_NOITE + 0.30, 910, 330, 'peonia', { cor: 'ciano', cor2: 'verde', escala: 1.25 });
F(46.5, 150, 660, 'coracao', { cor: 'rosa', escala: 1.0 });
F(46.9, 930, 620, 'coracao', { cor: 'rosa', escala: 1.0 });
F(47.4, 190, 170, 'glitter', { cor: 'ouro', escala: 1.0 });
F(47.9, 890, 160, 'crossette', { cor: 'ouro', escala: 1.0 });
F(48.4, 120, 520, 'salgueiro', { cor: 'ouro', escala: 1.1 });
F(48.9, 960, 480, 'salgueiro', { cor: 'ouro', escala: 1.1 });
F(49.5, 300, 130, 'peonia', { cor: 'lilas', cor2: 'rosa', escala: 0.9 });
F(50.3, 540, 380, 'coracao', { cor: 'rosa', cor2: 'vermelho', escala: 1.35 });
F(50.9, 240, 260, 'peonia', { cor: 'lilas', cor2: 'ciano', escala: 1.05 });
F(51.4, 840, 240, 'peonia', { cor: 'ouro', cor2: 'amarelo', escala: 1.05 });
F(51.9, 540, 180, 'salgueiro', { cor: 'ouro', escala: 1.3 });
F(52.5, 300, 430, 'glitter', { cor: 'prata', escala: 1.0 });
F(53.0, 780, 400, 'anel', { cor: 'rosa', cor2: 'ouro', escala: 1.1 });
F(53.6, 540, 290, 'peonia', { cor: 'ouro', cor2: 'rosa', escala: 1.2 });
F(54.2, 200, 210, 'salgueiro', { cor: 'ouro', escala: 1.1 });
F(54.8, 880, 220, 'glitter', { cor: 'ouro', escala: 1.0 });
F(55.5, 540, 250, 'salgueiro', { cor: 'ouro', escala: 1.3 });
agenda.sort((a, b) => a.t - b.t);
let agendaI = 0;

// posição do "2027" pintado em 8-meia-noite (px 388,290 da arte) com a câmera parada em z=1
const TXT2027 = (() => { const [x, y] = naTela({ x: 0.5, y: 0.5, z: 1, r: 0 }, 388 / IW, 292 / IH); return { x, y }; })();

// ------------------------------------------------------------ partículas do cenário
const cvP = $('part');
const cxP = cvP.getContext('2d');
const P = [];
const CONF = ['#ff5e8a', '#ffd93d', '#78e0ff', '#82ffa0', '#c484ff', '#ff9230', '#ffffff'];

function nova(o) { P.push({ age: 0, vx: 0, vy: 0, g: 0, drag: 1, rot: 0, vr: 0, ph: r(0, 6.28), ...o }); }

function emitir(cena, t, dt) {
  const tipo = cena?.part;
  const c = cena ? camEm(cena, t) : null;
  const taxa = (n) => { const q = n * dt; return Math.floor(q) + (rp() < q % 1 ? 1 : 0); };
  if (!tipo) {
    // interlúdio: faisquinhas
    for (let k = taxa(10); k--;) nova({ k: 'brilho', x: r(60, 1020), y: r(300, 1500), vy: r(-30, -10), life: r(1.4, 2.4), s: r(2, 4.5), sp: 'ouro' });
    return;
  }
  if (tipo === 'champanhe') {
    if (t > 0.26 && t < 1.8) {
      const [bx, by] = naTela(c, 368 / IW, 572 / IH);
      const forca = 1 - prog(t, 0.26, 1.8);
      for (let k = taxa(170 * forca + 20); k--;) {
        const a = -1.1 + r(-0.32, 0.32), v = r(500, 1150) * (0.5 + forca * 0.6);
        nova({ k: 'gota', x: bx + r(-6, 6), y: by + r(-6, 6), vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 1500, drag: 0.992, life: r(0.8, 1.4), s: r(2, 5.5) });
      }
    }
    for (let k = taxa(14); k--;) nova({ k: 'brilho', x: r(0, W), y: r(200, 1700), vy: r(-40, -12), vx: r(-8, 8), life: r(1.5, 2.6), s: r(2, 4), sp: 'ouro' });
  } else if (tipo === 'confete') {
    for (let k = taxa(46); k--;) {
      const perto = rp() < 0.16;
      nova({ k: 'confete', x: r(-40, W + 40), y: -40, vx: r(-40, 40), vy: perto ? r(300, 420) : r(140, 260), life: 12, s: perto ? r(26, 36) : r(12, 20),
        cor: CONF[Math.floor(rp() * CONF.length)], rot: r(0, 6.28), vr: r(-4, 4), sway: r(30, 90), fl: r(4, 9), perto });
    }
  } else if (tipo === 'poeira') {
    for (let k = taxa(26); k--;) nova({ k: 'poeira', x: r(-50, W), y: r(100, 1800), vx: r(8, 30), vy: r(-22, -4), life: r(4, 7), s: r(1.6, 5.5), sp: rp() < 0.8 ? 'ouro' : 'creme' });
  } else if (tipo === 'coracoes') {
    if (t < 21.5) {
      const [px, py] = naTela(c, 455 / IW, 785 / IH);
      for (let k = taxa(5.5); k--;) nova({ k: 'coracao', x: px + r(-50, 50), y: py + r(-30, 10), vx: r(-40, 40), vy: r(-140, -80), life: r(2.2, 3.2), s: r(14, 26), cor: rp() < 0.5 ? [255, 120, 170] : [200, 150, 255], sway: r(20, 50), fl: r(2, 4) });
      for (let k = taxa(16); k--;) nova({ k: 'brilho', x: px + r(-160, 160), y: py + r(-260, 40), vy: r(-50, -15), vx: r(-15, 15), life: r(1, 2), s: r(2, 4), sp: rp() < 0.5 ? 'rosa' : 'lilas' });
    }
  } else if (tipo === 'brasas') {
    for (let k = taxa(30); k--;) nova({ k: 'brasa', x: r(0, W), y: H + 20, vx: r(-20, 20), vy: r(-210, -90), life: r(3.5, 6), s: r(1.6, 3.8), sway: r(15, 45), fl: r(1, 3), sp: rp() < 0.8 ? 'laranja' : 'ouro' });
  } else if (tipo === 'vagalumes') {
    for (let k = taxa(9); k--;) nova({ k: 'vaga', x: r(0, W), y: r(700, 1850), vx: r(-25, 25), vy: r(-25, 10), life: r(4, 6.5), s: r(3, 6), sway: r(10, 30), fl: r(0.6, 1.6), sp: rp() < 0.6 ? 'verde' : 'ciano' });
  } else if (tipo === 'flocos') {
    for (let k = taxa(5); k--;) nova({ k: 'floco', x: r(0, W), y: r(0, H), vx: r(-12, 12), vy: r(-18, 6), life: r(4, 6), s: r(14, 46), sp: rp() < 0.7 ? 'ouro' : 'rosa' });
    for (let k = taxa(12); k--;) nova({ k: 'brilho', x: r(0, W), y: r(200, 1800), vy: r(-30, -8), vx: r(-8, 8), life: r(1.4, 2.4), s: r(2, 4), sp: 'ouro' });
  } else if (tipo === 'ouro') {
    for (let k = taxa(52); k--;) nova({ k: 'ouro', x: r(-20, W + 20), y: r(-60, -10), vx: r(-20, 20), vy: r(120, 280), life: r(5, 8), s: r(2.2, 4.6), sp: 'ouro', fl: r(8, 16) });
  }
}

function moverParticulas(dt) {
  for (let i = P.length - 1; i >= 0; i--) {
    const p = P[i];
    p.age += dt;
    if (p.age >= p.life || p.y > H + 80 || p.y < -200) { P[i] = P[P.length - 1]; P.pop(); continue; }
    p.vy += p.g * dt;
    if (p.drag !== 1) { const k = Math.pow(p.drag, dt * 60); p.vx *= k; p.vy *= k; }
    const sway = p.sway ? Math.cos(p.ph + p.age * (p.fl || 2)) * p.sway * dt : 0;
    p.x += p.vx * dt + sway; p.y += p.vy * dt;
    p.rot += p.vr * dt;
  }
}

function desenharParticulas(t) {
  const c = cxP;
  c.clearRect(0, 0, W, H);
  for (const p of P) {
    const vida = p.age / p.life;
    const fade = Math.min(1, p.age / 0.3) * (vida > 0.7 ? 1 - (vida - 0.7) / 0.3 : 1);
    if (p.k === 'confete') {
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = p.perto ? 0.95 : 0.85;
      c.save();
      c.translate(p.x, p.y); c.rotate(p.rot); c.scale(1, Math.cos(p.ph + p.age * p.fl));
      c.fillStyle = p.cor; c.fillRect(-p.s / 2, -p.s * 0.32, p.s, p.s * 0.64);
      c.restore();
    } else if (p.k === 'gota') {
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 0.9 * (1 - vida);
      c.fillStyle = '#fffaf0';
      c.beginPath(); c.arc(p.x, p.y, p.s, 0, 6.283); c.fill();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = 0.35 * (1 - vida);
      c.drawImage(SP.creme, p.x - p.s * 3, p.y - p.s * 3, p.s * 6, p.s * 6);
    } else if (p.k === 'coracao') {
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = 0.5 * fade;
      c.drawImage(SP.rosa, p.x - p.s * 1.6, p.y - p.s * 1.6, p.s * 3.2, p.s * 3.2);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 0.9 * fade;
      const [rr, gg, bb] = p.cor;
      c.fillStyle = `rgb(${rr},${gg},${bb})`;
      coracao(c, p.x, p.y, p.s * (0.8 + 0.2 * Math.sin(p.age * 6)), Math.sin(p.ph + p.age * 2) * 0.25);
    } else {
      // brilhos (somam luz)
      c.globalCompositeOperation = 'lighter';
      let a = fade, s = p.s;
      if (p.k === 'brilho' || p.k === 'poeira') a *= 0.55 + 0.45 * Math.sin(p.ph + p.age * 7);
      if (p.k === 'vaga') a *= 0.35 + 0.65 * Math.max(0, Math.sin(p.ph + p.age * 2.4));
      if (p.k === 'floco') a *= 0.28;
      if (p.k === 'ouro') a *= rp() < 0.3 ? 0.25 : 1;
      if (p.k === 'brasa') a *= 0.7 + 0.3 * Math.sin(p.ph + p.age * 11);
      c.globalAlpha = clamp(a);
      const sp = SP[p.sp] || SP.ouro;
      if (p.k === 'ouro') c.drawImage(sp, p.x - s * 1.6, p.y - s * 3.2, s * 3.2, s * 6.4);
      else if (p.k === 'floco') c.drawImage(sp, p.x - s, p.y - s, s * 2, s * 2);
      else c.drawImage(sp, p.x - s * 3, p.y - s * 3, s * 6, s * 6);
    }
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
}

function coracao(c, x, y, s, rot) {
  c.save(); c.translate(x, y); c.rotate(rot); c.scale(s / 16, s / 16);
  c.beginPath();
  c.moveTo(0, 5);
  c.bezierCurveTo(-14, -4, -8, -16, 0, -8);
  c.bezierCurveTo(8, -16, 14, -4, 0, 5);
  c.fill(); c.restore();
}

// ------------------------------------------------------------ céu do interlúdio
const cvC = $('ceu');
const cxC = cvC.getContext('2d');
const ESTRELAS = Array.from({ length: 260 }, () => ({ x: r(0, W), y: r(0, H * 0.85), s: r(0.6, 2.4), f: r(0.5, 2.5), ph: r(0, 6.28) }));
function desenharCeu(t) {
  const g = cxC.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#070414'); g.addColorStop(0.55, '#140a2c'); g.addColorStop(0.85, '#2d1240'); g.addColorStop(1, '#4a1d3e');
  cxC.globalCompositeOperation = 'source-over'; cxC.globalAlpha = 1;
  cxC.fillStyle = g; cxC.fillRect(0, 0, W, H);
  cxC.globalCompositeOperation = 'lighter';
  for (const e of ESTRELAS) {
    cxC.globalAlpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(e.ph + t * e.f * 3));
    cxC.drawImage(SP.branco, e.x - e.s * 2, e.y - e.s * 2 + (t - INTERLUDIO.t0) * -6, e.s * 4, e.s * 4);
  }
  cxC.globalCompositeOperation = 'source-over';
}

// ------------------------------------------------------------ legendas
const LEGENDAS = [
  { t0: -1.2, t1: 5.4, y: 220, sup: '01.01.2026', tit: ['o primeiro brinde', 'do nosso ano'], lado: 'topo' },
  { t0: 6.15, t1: 11.05, y: 220, sup: 'fev · 2026', tit: ['o primeiro carnaval'], lado: 'topo' },
  { t0: 11.8, t1: 16.55, y: 220, sup: 'abr · 2026', tit: ['a aula de cavalo'], lado: 'topo' },
  { t0: 17.4, t1: 21.2, y: 220, sup: '17.06.2026', tit: ['1 ano de nós 💛'], lado: 'topo' },
  { t0: 22.25, t1: 24.95, y: 610, tit: ['e agora…'], classe: 'grande' },
  { t0: 22.95, t1: 24.95, y: 830, tit: ['a virada pra 2027'] },
  { t0: 23.6, t1: 24.95, y: 990, sub: ['em todos os nossos mundos ✨'] },
  { t0: 25.8, t1: 30.75, y: 1000, tit: ['nos nossos jogos', 'apocalípticos', 'de sobrevivência'], classe: 'media', lado: 'base' },
  { t0: 31.4, t1: 35.9, y: 1000, tit: ['nos nossos joguinhos', 'fantásticos', 'de aventura'], classe: 'media', lado: 'base' },
  { t0: 37.05, t1: 41.45, y: 1040, tit: ['em casa'], sub: ['com o Wolf, a Winter,', 'a Moira e o Jairo'], lado: 'base' },
  { t0: 41.9, t1: 45.55, y: 330, sub: ['2026 tá acabando…'] },
  { t0: 49.7, t1: 99, y: 1020, tit: ['Feliz 2027,', 'meu amor 💛'], classe: 'final', lado: 'base', lento: true },
];
const EMOJI = /\p{Extended_Pictographic}/u;
for (const L of LEGENDAS) {
  const el = document.createElement('div');
  el.className = `legenda ${L.classe || ''}`;
  el.style.top = `${L.y}px`;
  L.chars = [];
  const bloco = (cls, linhas, base) => {
    const b = document.createElement('div');
    b.className = cls;
    let i = 0;
    for (const linha of linhas) {
      const l = document.createElement('span');
      l.className = 'linha';
      for (const ch of Array.from(linha)) {
        const s = document.createElement('span');
        s.className = `ch${EMOJI.test(ch) ? ' emoji' : ''}`;
        s.textContent = ch;
        l.append(s);
        L.chars.push({ el: s, d: base + i * (cls === 'tit' ? 0.034 : 0.016) });
        i++;
      }
      b.append(l);
    }
    el.append(b);
    return base + i * (cls === 'tit' ? 0.034 : 0.016);
  };
  let d = 0;
  if (L.sup) d = bloco('sup', [L.sup], 0) * 0.6 + 0.12;
  if (L.tit) d = bloco('tit', L.tit, d) + 0.1;
  if (L.sub) bloco('sub', L.sub, d);
  L.el = el;
  $('textos').append(el);
}

function desenharLegendas(t) {
  let topo = 0, base = 0;
  for (const L of LEGENDAS) {
    const vis = t >= L.t0 - 0.05 && t <= L.t1 + 0.6;
    L.el.style.display = vis ? '' : 'none';
    if (!vis) continue;
    const dIn = L.lento ? 0.9 : 0.55;
    for (const c of L.chars) {
      const p = E.out(prog(t, L.t0 + c.d * (L.lento ? 1.6 : 1), L.t0 + c.d * (L.lento ? 1.6 : 1) + dIn));
      const q = E.in2(prog(t, L.t1 - 0.05 + c.d * 0.25, L.t1 + 0.4 + c.d * 0.25));
      const a = p * (1 - q);
      const ty = (1 - p) * 30 - q * 22;
      const bl = (1 - p) * 10 + q * 8;
      c.el.style.opacity = a.toFixed(3);
      c.el.style.transform = `translateY(${ty.toFixed(1)}px) rotate(${((1 - p) * -6).toFixed(2)}deg)`;
      c.el.style.filter = bl > 0.15 ? `blur(${bl.toFixed(1)}px)` : 'none';
    }
    const vida = smooth(t, L.t0 - 0.2, L.t0 + 0.4) * (1 - smooth(t, L.t1, L.t1 + 0.5));
    if (L.lado === 'topo') topo = Math.max(topo, vida);
    if (L.lado === 'base') base = Math.max(base, vida);
  }
  $('degrade-topo').style.opacity = topo.toFixed(3);
  $('degrade-base').style.opacity = base.toFixed(3);
}

// ------------------------------------------------------------ contagem 3-2-1
const NUMS = [[3, MEIA_NOITE - 3], [2, MEIA_NOITE - 2], [1, MEIA_NOITE - 1]];
function desenharContagem(t) {
  const box = $('contagem');
  if (t < NUMS[0][1] - 0.1 || t >= MEIA_NOITE) { box.style.opacity = 0; return 0; }
  box.style.opacity = 1;
  let n = null, u = 0;
  for (const [num, tn] of NUMS) if (t >= tn) { n = num; u = t - tn; }
  const num = $('ct-num'), anel = $('ct-anel');
  if (n === null) { num.style.opacity = 0; anel.style.opacity = 0; return 0; }
  num.textContent = String(n);
  const sc = lerp(1.7, 1, E.outBack(clamp(u / 0.42))) * (1 - 0.1 * smooth(u, 0.78, 1));
  num.style.opacity = (clamp(u / 0.07) * (1 - smooth(u, 0.8, 1))).toFixed(3);
  num.style.transform = `scale(${sc.toFixed(4)})`;
  const tam = 160 + E.out(clamp(u / 0.9)) * 1100;
  anel.style.width = anel.style.height = `${tam}px`;
  anel.style.transform = `translate(${-tam / 2}px, ${-tam / 2}px)`;
  anel.style.opacity = (0.85 * (1 - E.out(clamp(u / 0.9)))).toFixed(3);
  return Math.exp(-u * 6); // pulso (coração) que clareia a cena
}

// ------------------------------------------------------------ espuma do champanhe (transição 1 → 2)
const cvE = $('espuma');
const cxE = cvE.getContext('2d');
const T1 = { a: 5.3, c: 5.82, b: 6.45 };
const BOLHAS = Array.from({ length: 170 }, (_, i) => ({
  ang: -1.1 + r(-1.2, 1.2) * (i < 60 ? 0.4 : 2.6), dist: r(0.1, 1.25), r0: r(70, 210), d: r(0, 0.45), cor: rp() < 0.25 ? '255,236,196' : '255,252,244',
}));
function desenharEspuma(t) {
  cxE.clearRect(0, 0, W, H);
  if (t < T1.a || t > T1.b) { cvE.style.display = 'none'; return; }
  cvE.style.display = '';
  const c1 = CENAS[0];
  const [ox, oy] = naTela(camEm(c1, T1.a), 368 / IW, 560 / IH);
  const ida = t < T1.c;
  const p = prog(t, T1.a, T1.c), q = prog(t, T1.c, T1.b);
  for (const b of BOLHAS) {
    const pb = E.out(clamp((p - b.d) / (1 - b.d)));
    if (ida && pb <= 0) continue;
    const k = ida ? pb : 1;
    const dist = b.dist * 1500 * k * (ida ? 1 : 1 + q * 0.4);
    const x = ox + Math.cos(b.ang) * dist, y = oy + Math.sin(b.ang) * dist;
    const rad = b.r0 * (0.25 + k * 1.9) * (ida ? 1 : 1 + q * 0.8);
    const a = ida ? 0.95 : (1 - q) ** 1.6;
    const g = cxE.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${b.cor},${a})`);
    g.addColorStop(0.6, `rgba(${b.cor},${a * 0.85})`);
    g.addColorStop(1, `rgba(${b.cor},0)`);
    cxE.fillStyle = g;
    cxE.beginPath(); cxE.arc(x, y, rad, 0, 6.283); cxE.fill();
  }
  // cobertura total no instante do corte
  const cheio = ida ? smooth(t, T1.c - 0.16, T1.c) : (1 - q) ** 2.2;
  if (cheio > 0.001) { cxE.fillStyle = `rgba(255,251,242,${cheio})`; cxE.fillRect(0, 0, W, H); }
  // bolhinhas subindo enquanto abre
  if (!ida) {
    cxE.strokeStyle = `rgba(255,255,255,${0.7 * (1 - q)})`;
    cxE.lineWidth = 3;
    for (let i = 0; i < 40; i++) {
      const bx = (i * 263.7) % W, by = H - ((i * 517.3) % H) - q * 600;
      cxE.beginPath(); cxE.arc(bx, by, 6 + (i % 5) * 4, 0, 6.283); cxE.stroke();
    }
  }
}

// ------------------------------------------------------------ luz (pôr do sol → noite; celular → interlúdio)
function desenharLuz(t) {
  const el = $('luz');
  // T3: o sol do fim de tarde estoura em luz e vira a noite do 1 ano
  if (t > 16.2 && t < 17.75) {
    let x, y;
    if (t < 17.05) [x, y] = naTela(camEm(CENAS[2], t), 60 / IW, 455 / IH);
    else [x, y] = [-120, 800];
    const sobe = E.in2(prog(t, 16.2, 17.05)), desce = 1 - E.out(prog(t, 17.05, 17.75));
    const a = t < 17.05 ? sobe : desce;
    const R = 400 + (t < 17.05 ? sobe : 1) * 2600;
    const cheio = t < 17.05 ? smooth(t, 16.82, 17.05) : desce ** 1.5;
    el.style.background = `radial-gradient(circle ${R}px at ${x}px ${y}px, rgba(255,250,232,${a}) 0%, rgba(255,206,130,${a * 0.85}) 32%, rgba(255,140,70,${a * 0.35}) 65%, rgba(255,120,60,0) 100%), linear-gradient(rgba(255,240,214,${cheio}), rgba(255,240,214,${cheio}))`;
    el.style.mixBlendMode = 'normal';
    el.style.opacity = 1;
    return;
  }
  // T4: mergulho na tela do celular (o site que ele fez) → noite da virada
  if (t > 20.9 && t < 22.6) {
    let x = 540, y = 960;
    if (t < 21.97) [x, y] = naTela(camEm(CENAS[3], t), 455 / IW, 790 / IH);
    const sobe = E.in2(prog(t, 20.9, 21.97)), desce = 1 - E.out(prog(t, 21.97, 22.6));
    const a = t < 21.97 ? sobe : desce;
    const R = 200 + (t < 21.97 ? sobe : 1) * 2400;
    const cheio = t < 21.97 ? smooth(t, 21.72, 21.97) : desce ** 1.4;
    el.style.background = `radial-gradient(circle ${R}px at ${x}px ${y}px, rgba(255,246,255,${a}) 0%, rgba(226,150,255,${a * 0.8}) 30%, rgba(255,110,170,${a * 0.35}) 62%, rgba(120,60,200,0) 100%), linear-gradient(rgba(246,226,255,${cheio}), rgba(246,226,255,${cheio}))`;
    el.style.mixBlendMode = 'normal';
    el.style.opacity = 1;
    return;
  }
  el.style.opacity = 0;
}

// ------------------------------------------------------------ flash branco (estouros que viram corte, meia-noite)
const FLASHES = [[25.45, 0.6, 0.4], [30.98, 0.5, 0.35], [MEIA_NOITE, 1.0, 0.9]];
function nivelFlash(t) {
  let f = 0;
  for (const [t0, a, d] of FLASHES) {
    if (t >= t0 - 0.05 && t < t0) f = Math.max(f, a * (t - t0 + 0.05) / 0.05);
    else if (t >= t0) f = Math.max(f, a * (1 - E.out(clamp((t - t0) / d))));
  }
  return f;
}

// ------------------------------------------------------------ lembrança: granulação, vazamento de luz, vinheta
const cvG = $('grao');
const cxG = cvG.getContext('2d');
const gImg = cxG.createImageData(cvG.width, cvG.height);
function desenharLembranca(t) {
  const a = t < 21.4 ? 1 : 1 - smooth(t, 21.4, 21.97);
  $('lembranca').style.opacity = a.toFixed(3);
  if (a <= 0) return;
  const d = gImg.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = 128 + (rg() - 0.5) * 255;
    d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
  }
  cxG.putImageData(gImg, 0, 0);
  const x1 = 540 + Math.sin(t * 0.7) * 520, y1 = 300 + Math.cos(t * 0.5) * 220;
  const x2 = 540 + Math.cos(t * 0.45 + 1) * 560, y2 = 1500 + Math.sin(t * 0.6) * 260;
  const a1 = 0.16 + 0.1 * Math.sin(t * 1.3), a2 = 0.12 + 0.08 * Math.cos(t * 1.1);
  $('vazamento').style.background = `radial-gradient(circle 720px at ${x1}px ${y1}px, rgba(255,150,70,${a1}), rgba(255,150,70,0) 70%), radial-gradient(circle 640px at ${x2}px ${y2}px, rgba(255,90,140,${a2}), rgba(255,90,140,0) 70%)`;
}

// ------------------------------------------------------------ simulação
let simT = 0;
let cenaAtual = null;
function cenaEm(t) {
  if (t >= INTERLUDIO.t0 && t < INTERLUDIO.t1) return null;
  return CENAS.find((c) => t >= c.t0 && t < c.t1) || null;
}
function passo(t) {
  vt = t * 1000;
  tempo = t;
  while (agendaI < agenda.length && agenda[agendaI].t <= t + 1e-6) { agenda[agendaI].fn(); agendaI++; }
  rodarRaf();
  const c = cenaEm(t);
  if (c !== cenaAtual) { P.length = 0; cenaAtual = c; preAquecer(c); }
  emitir(c, t, DT);
  moverParticulas(DT);
}
function avancarAte(t) {
  while (simT + DT / 2 < t) { simT += DT; passo(simT); }
}
// partículas já no ar quando a cena começa (confete, brasas, vaga-lumes…)
const PREAQ = { confete: 3, poeira: 5, brasas: 4, vagalumes: 5, flocos: 5, ouro: 1.5 };
function preAquecer(c) {
  const s = PREAQ[c?.part];
  if (!s) return;
  for (let k = 0; k < s * 60; k++) { emitir(c, c.t0, DT); moverParticulas(DT); }
}

// ------------------------------------------------------------ desenho de um quadro (tudo função de t)
const bloomCx = $('bloom').getContext('2d');
const borrao = $('borrao-g');
function desenhar(t) {
  const c = cenaEm(t);
  const flashFogos = eng.flash || 0;
  const pulso = desenharContagem(t);

  // giro (2→3) e inclinação pro céu (6→7): as duas cenas passam lado a lado
  const T2 = 11.44, T6 = 36.74;
  const desl = new Map();
  let bx = 0, by = 0, rot = 0;
  if (t > T2 - 0.24 && t < T2 + 0.24) {
    const p = prog(t, T2 - 0.24, T2 + 0.24), PP = E.io(p);
    desl.set(CENAS[1], [-PP * W * 1.06, 0]); desl.set(CENAS[2], [(1 - PP) * W * 1.06, 0]);
    bx = 75 * Math.sin(Math.PI * p); rot = 2.2 * Math.sin(Math.PI * p);
  }
  if (t > T6 - 0.4 && t < T6 + 0.4) {
    const p = prog(t, T6 - 0.4, T6 + 0.4), PP = E.io(p);
    desl.set(CENAS[5], [0, PP * H]); desl.set(CENAS[6], [0, -(1 - PP) * H]);
    by = 65 * Math.sin(Math.PI * p);
  }

  // cenas
  for (const cena of CENAS) {
    const d = desl.get(cena);
    const vis = cena === c || !!d;
    cena.el.style.visibility = vis ? 'visible' : 'hidden';
    if (!vis) continue;
    cena.el.style.transform = d ? `translate(${d[0].toFixed(1)}px, ${d[1].toFixed(1)}px)` : 'none';
    const cam = camEm(cena, t);
    const c0 = camEm(cena, cena.t0);
    const lag = cena.paralaxe;
    const fundoCam = { x: lerp(cam.x, c0.x, lag), y: lerp(cam.y, c0.y, lag), z: cam.z * (1 + 0.004 * Math.sin(t * 1.1)), r: cam.r };
    const resp = 1 + 0.035 * (lag > 0 ? 1 : 0) + 0.006 * Math.sin(t * 1.9);
    const frenteCam = { ...cam, z: cam.z * resp };
    cena.fundo.style.transform = transformDe(fundoCam);
    cena.frente.style.transform = transformDe(frenteCam);
    cena.fundo.style.filter = lag > 0 ? 'blur(2.2px)' : 'none';
    cena.frente.style.display = lag > 0 ? '' : 'none';
    let filtro;
    if (cena.lembranca) filtro = 'sepia(0.16) saturate(1.06) contrast(1.04) brightness(1.02)';
    else filtro = `saturate(1.08) contrast(1.05) brightness(${(1 + flashFogos * 0.3).toFixed(3)})`;
    if (cena.id === 'c7' && t > 41.67) {
      const k = smooth(t, 41.67, 42.7);
      filtro = `saturate(${1.08 - k * 0.3}) contrast(1.05) brightness(${(1 + flashFogos * 0.6 - k * 0.5 + pulso * 0.12).toFixed(3)}) blur(${(k * 11).toFixed(1)}px)`;
    }
    cena.el.style.filter = filtro;
  }

  // céu do interlúdio
  const noInter = t >= INTERLUDIO.t0 && t < INTERLUDIO.t1;
  cvC.style.visibility = noInter ? 'visible' : 'hidden';
  if (noInter) desenharCeu(t);

  // câmera geral: giro (2→3), inclinação pro céu (6→7) e tremor dos estouros
  let ox = 0, oy = 0;
  const dtT = t - tremor.t0;
  if (dtT >= 0 && dtT < 0.3) {
    const k = tremor.a * 1.6 * (1 - dtT / 0.3);
    ox += Math.sin(dtT * 90) * k; oy += Math.cos(dtT * 70) * k;
  }
  const cam = $('camera');
  cam.style.transform = `translate(${ox.toFixed(1)}px, ${oy.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${1 + Math.abs(rot) * 0.02})`;
  borrao.setAttribute('stdDeviation', `${bx.toFixed(1)} ${by.toFixed(1)}`);
  cam.style.filter = bx > 0.5 || by > 0.5 ? 'url(#borrao)' : 'none';

  // camadas
  desenharParticulas(t);
  bloomCx.clearRect(0, 0, 270, 480);
  bloomCx.drawImage(cvF, 0, 0, 270, 480);
  desenharLembranca(t);
  desenharEspuma(t);
  desenharLuz(t);
  desenharLegendas(t);
  $('flash').style.opacity = nivelFlash(t).toFixed(3);
  $('preto').style.opacity = smooth(t, 55.4, DURACAO - 0.05).toFixed(3);
}

// ------------------------------------------------------------ boot
async function preparar() {
  await Promise.all(imgs.map((i) => i.decode().catch(() => {})));
  await Promise.all([
    document.fonts.load('700 128px Caveat'), document.fonts.load('400 128px Caveat'),
    document.fonts.load('700 60px Quicksand'), document.fonts.load('600 44px Quicksand'),
  ]);
  await document.fonts.ready;
  // nenhuma linha passa de 900 px (área útil do 9:16) e as legendas de baixo terminam acima de y=1330
  for (const L of LEGENDAS) {
    const antes = L.el.style.display;
    L.el.style.display = '';
    const tit = L.el.querySelector('.tit');
    if (tit) {
      const larg = Math.max(...[...tit.querySelectorAll('.linha')].map((l) => [...l.children].reduce((s, ch) => s + ch.offsetWidth, 0)));
      if (larg > 900) tit.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(tit).fontSize) * 900 / larg)}px`;
    }
    if (L.lado === 'base') {
      const alt = L.el.offsetHeight;
      L.el.style.top = `${Math.min(L.y, 1325 - alt)}px`;
    }
    L.el.style.display = antes;
  }
}

function escalarPalco() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  const p = $('palco');
  p.style.transform = `translate(${(innerWidth - W * s) / 2}px, ${(innerHeight - H * s) / 2}px) scale(${s})`;
}

const pronto = preparar();
window.__nv = {
  pronto, FPS, DURACAO, MEIA_NOITE, MUSICA, eventos, subidas,
  quadros: Math.round(DURACAO * FPS),
  /** avança a simulação até o quadro n (sempre para frente) e desenha */
  quadro(n) { const t = n / FPS; avancarAte(t); desenhar(t); return t; },
};

if (!RENDER) {
  escalarPalco();
  addEventListener('resize', escalarPalco);
  pronto.then(() => {
    const ini = +(params.get('t') || 0);
    avancarAte(ini); desenhar(ini);
    const audio = new Audio(MUSICA.src);
    let t0Real = null;
    const loop = () => {
      if (t0Real === null) return;
      const t = ini + (agoraReal() - t0Real) / 1000;
      if (t > DURACAO) { audio.pause(); return; }
      avancarAte(t); desenhar(t);
      rafReal(loop);
    };
    addEventListener('pointerdown', () => {
      if (t0Real !== null) return;
      audio.currentTime = MUSICA.inicio + ini;
      audio.play().catch(() => {});
      t0Real = agoraReal();
      rafReal(loop);
    }, { once: true });
  });
}
