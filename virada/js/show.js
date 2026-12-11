// O SHOW DA MEIA-NOITE: roteiro coreografado dos fogos (~72 s), o "2027" e o
// "B ♥ L" de partículas, as fotos do casal abrindo dentro dos fogos grandes e o
// "Feliz 2027". O motor (fogos.js) só sabe explodir; quem decide o quê/quando é aqui.
//
// Atos:  I   00–07 s  a meia-noite: clarão, "2027" no céu, salgueiro dourado
//        II  07–24 s  abertura: um fogo de cada vez (crisântemo, peônia, palmeira,
//                     anéis, corações), fotos abrindo, pares espelhados
//        III 24–46 s  meio: cortina de salgueiros, salva de anéis, "B ♥ L"
//        IV  46–66 s  finale: leques dos lados, a tripla, barragem, cortina
//                     dourada, foto grande + "Feliz 2027"
//        epílogo 66–72 s  brasas caindo, o céu acalma

import { FOTOS_FOGOS } from './dados.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const escolha = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ------------------------------------------------------------ fotos
const camada = () => document.getElementById('fotos-fogos');
let fotos = [];
let proxFoto = 0;
let fotoOcupada = false;

/** baixa e decodifica as fotos antes (na contagem), pra não travar na hora */
export function preCarregarFotos() {
  if (fotos.length) return;
  fotos = FOTOS_FOGOS.map((src) => {
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
    img.decode?.().catch(() => {});
    return img;
  });
}

/** chamado pelo motor quando explode um fogo do tipo 'foto' */
export function abrirFoto(x, y, R, { reduzido = false } = {}) {
  if (fotoOcupada || !fotos.length) return; // uma por vez
  const fonte = fotos[proxFoto++ % fotos.length];
  if (!fonte.complete || !fonte.naturalWidth) return;
  fotoOcupada = true;
  const vw = window.innerWidth, vh = window.innerHeight;
  const d = Math.round(Math.min(R * 1.25, vw * 0.62, vh * 0.36));
  const cx = Math.max(d / 2 + 12, Math.min(vw - d / 2 - 12, x));
  const cy = Math.max(d / 2 + 60, Math.min(vh * 0.8 - d / 2, y));

  const el = document.createElement('div');
  el.className = 'foto-fogo';
  el.style.width = el.style.height = `${d}px`;
  el.style.transform = `translate3d(${cx - d / 2}px, ${cy - d / 2}px, 0)`;
  const img = fonte.cloneNode();
  img.alt = '';
  el.appendChild(img);
  camada().appendChild(el);

  const T = (dy, s, r = 0) => `translate3d(${cx - d / 2}px, ${cy - d / 2 + dy}px, 0) scale(${s}) rotate(${r}deg)`;
  const dur = reduzido ? 3400 : 3800;
  const anim = el.animate(reduzido ? [
    { opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.78 }, { opacity: 0 },
  ] : [
    { opacity: 0, transform: T(0, 0.12, -10), filter: 'brightness(3.2)' },
    { opacity: 1, transform: T(0, 1.07, 2), filter: 'brightness(1.6)', offset: 0.11 },
    { opacity: 1, transform: T(0, 1, 0), filter: 'brightness(1)', offset: 0.22 },
    { opacity: 1, transform: T(8, 1.03, 0), filter: 'brightness(1)', offset: 0.74 },
    // some como as estrelas: cai um pouco, clareia e se desfaz em luz
    { opacity: 0, transform: T(34, 1.1, 0), filter: 'brightness(2.2)' },
  ], { duration: dur, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
  anim.onfinish = () => { el.remove(); fotoOcupada = false; };
}

// ------------------------------------------------------------ textos DOM
function textoDom(cls, html, ms = null) {
  const el = document.createElement('div');
  el.className = `show-texto ${cls}`;
  el.innerHTML = html;
  document.getElementById('show-textos').appendChild(el);
  if (ms) setTimeout(() => { el.classList.add('saindo'); setTimeout(() => el.remove(), 1000); }, ms);
  return el;
}

export function limparTextos() {
  const box = document.getElementById('show-textos');
  if (box) box.innerHTML = '';
}

// ------------------------------------------------------------ roteiro
/**
 * Roda o show inteiro. opts: { reduzido, rotulo (texto no topo), aoFim }
 * Devolve a duração em segundos.
 */
export function rodarShow(eng, { reduzido = false, rotulo = '', aoFim = null } = {}) {
  eng.limparAgenda();
  limparTextos();
  preCarregarFotos();
  const W = () => eng.w, H = () => eng.h;
  const L = (t, xf, yf, tipo, o = {}) => eng.agendar(t, () => eng.lancar(W() * xf, H() * yf, tipo, o));
  const E = (t, xf, yf, tipo, o = {}) => eng.agendar(t, () => eng.explodir(W() * xf, H() * yf, tipo, o));
  const at = (t, fn) => eng.agendar(t, fn);
  const CORES = ['rosa', 'amarelo', 'ciano', 'lilas', 'ouro', 'vermelho', 'verde', 'laranja'];

  if (rotulo) at(0, () => textoDom('rotulo', rotulo, 3800));

  if (reduzido) {
    // versão calma: poucos fogos, sem clarão, sem tremida, "2027" só aparece
    at(0.2, () => textoDom('ano-calmo', '2027', 5200));
    E(0.3, 0.5, 0.36, 'peonia', { cor: 'ouro', cor2: 'amarelo', escala: 1 });
    L(3, 0.28, 0.32, 'peonia', { cor: 'rosa', duracao: 1.6 });
    L(6, 0.72, 0.3, 'anel', { cor: 'lilas', duracao: 1.6 });
    L(9, 0.5, 0.34, 'coracao', { cor: 'amarelo', cor2: 'ouro', duracao: 1.6 });
    L(12, 0.5, 0.3, 'foto', { duracao: 1.6 });
    L(16, 0.4, 0.28, 'salgueiro', { cor: 'ouro', duracao: 1.6 });
    at(19, () => eng.iniciais(W() * 0.5, H() * 0.3, { segurar: 3 }));
    at(24, () => textoDom('feliz', 'Feliz 2027 <span>💛</span>'));
    at(28, () => aoFim?.());
    return 28;
  }

  // ===== ATO I — a meia-noite (00–07 s)
  E(0, 0.5, 0.36, 'peonia', { cor: 'ouro', cor2: 'amarelo', escala: 1.6, longe: 0 });
  E(0.06, 0.17, 0.25, 'anel', { cor: 'rosa', escala: 1.0, longe: 0.25 });
  E(0.12, 0.83, 0.25, 'anel', { cor: 'lilas', escala: 1.0, longe: 0.25 });
  at(0.3, () => eng.texto('2027', W() * 0.5, H() * 0.36, { segurar: 3.4, pontos: 1000 }));
  [1.1, 1.8, 2.5, 3.2, 3.9, 4.5].forEach((t, k) => {
    L(t, k % 2 ? 0.88 : 0.12, rnd(0.6, 0.68), escolha(['glitter', 'peonia', 'crossette']),
      { escala: 0.5, cor: escolha(['rosa', 'amarelo', 'ciano', 'lilas']), longe: 0.6, duracao: 0.8 });
  });
  // o 2027 cai junto com um salgueiro dourado
  L(5.0, 0.5, 0.2, 'salgueiro', { cor: 'ouro', escala: 1.5, longe: 0.15 });
  at(5.7, () => textoDom('frase', 'feliz ano novo, meu amor', 3400));

  // ===== ATO II — abertura: um de cada vez (07–24 s)
  L(7.0, 0.3, 0.28, 'crisantemo', { cor: 'ciano', cor2: 'branco', escala: 1.1, longe: 0.3 });
  L(8.3, 0.66, 0.32, 'foto', { escala: 1.3, longe: 0.1, duracao: 1.15 });
  L(9.7, 0.24, 0.26, 'peonia', { cor: 'rosa', cor2: 'amarelo', escala: 1.0, longe: 0.4 });
  L(10.4, 0.78, 0.22, 'peonia', { cor: 'lilas', cor2: 'ciano', escala: 0.95, longe: 0.5 });
  L(11.3, 0.5, 0.27, 'palmeira', { cor: 'ouro', escala: 1.15, longe: 0.2 });
  L(12.9, 0.27, 0.3, 'anel', { cor: 'ciano', escala: 1.0 });
  L(13.1, 0.73, 0.3, 'anel', { cor: 'rosa', escala: 1.0 });
  L(14.2, 0.34, 0.33, 'foto', { escala: 1.3, longe: 0.1, duracao: 1.15 });
  L(15.6, 0.72, 0.24, 'crisantemo', { cor: 'vermelho', cor2: 'ouro', escala: 1.05, longe: 0.35 });
  L(16.4, 0.26, 0.28, 'glitter', { cor: 'ouro', escala: 1.0, longe: 0.4 });
  // três corações (o do meio amarelo 💛)
  L(17.4, 0.2, 0.34, 'coracao', { cor: 'rosa', cor2: 'vermelho', escala: 0.85 });
  L(17.7, 0.5, 0.25, 'coracao', { cor: 'amarelo', cor2: 'ouro', escala: 1.1 });
  L(18.0, 0.8, 0.34, 'coracao', { cor: 'vermelho', cor2: 'rosa', escala: 0.85 });
  L(19.8, 0.66, 0.3, 'foto', { escala: 1.3, longe: 0.1, duracao: 1.15 });
  // pares espelhados
  [[21.0, 'crisantemo', 'lilas'], [21.8, 'peonia', 'amarelo'], [22.6, 'crossette', 'ciano'], [23.3, 'crisantemo', 'rosa']].forEach(([t, tipo, cor], k) => {
    const dx = 0.2 + k * 0.05, y = 0.22 + (k % 2) * 0.08;
    at(t, () => {
      eng.lancar(W() * dx, H() * y, tipo, { cor, cor2: 'branco', escala: 0.9, longe: 0.4, x0: W() * dx, duracao: 1.1 });
      eng.lancar(W() * (1 - dx), H() * y, tipo, { cor, cor2: 'branco', escala: 0.9, longe: 0.4, x0: W() * (1 - dx), duracao: 1.1 });
    });
  });

  // ===== ATO III — meio (24–46 s)
  [0.1, 0.3, 0.5, 0.7, 0.9].forEach((x, k) => L(24.4 + k * 0.14, x, 0.19, 'salgueiro', { cor: 'ouro', escala: 1.0, longe: 0.3 }));
  L(26.8, 0.5, 0.32, 'foto', { escala: 1.4, longe: 0.05, duracao: 1.1 });
  [0.25, 0.5, 0.75].forEach((x, k) => L(28.6 + k * 0.2, x, 0.27, 'anel', { cor: ['ciano', 'rosa', 'amarelo'][k], escala: 1.1 }));
  for (let t = 29.8; t < 33.2; t += rnd(0.45, 0.7)) {
    L(t, rnd(0.12, 0.88), rnd(0.16, 0.42), escolha(['peonia', 'crisantemo', 'glitter', 'crossette', 'palmeira']), {
      escala: rnd(0.75, 1.1), cor: escolha(CORES), cor2: escolha(CORES), longe: rnd(0.2, 0.7),
    });
  }
  // respiro… e as iniciais no céu
  at(34.6, () => eng.iniciais(W() * 0.5, H() * 0.32, { segurar: 3.6 }));
  L(36.4, 0.16, 0.56, 'coracao', { cor: 'rosa', cor2: 'vermelho', escala: 0.6, longe: 0.5 });
  L(36.7, 0.84, 0.56, 'coracao', { cor: 'rosa', cor2: 'vermelho', escala: 0.6, longe: 0.5 });
  L(39.8, 0.5, 0.3, 'foto', { escala: 1.4, longe: 0.05, duracao: 1.1 });
  for (let t = 41.4; t < 45.6; t += rnd(0.35, 0.55)) {
    L(t, rnd(0.12, 0.88), rnd(0.16, 0.42), escolha(['crisantemo', 'peonia', 'palmeira', 'glitter', 'anel']), {
      escala: rnd(0.85, 1.15), cor: escolha(CORES), cor2: escolha(CORES), longe: rnd(0.1, 0.6),
    });
  }

  // ===== ATO IV — finale (46–66 s)
  // leques: dos cantos pro meio
  for (let k = 0; k < 14; k++) {
    const t = 46 + k * 0.32;
    const lado = k % 2;
    const x = lado ? 0.9 - (k / 14) * 0.35 : 0.1 + (k / 14) * 0.35;
    L(t, x, rnd(0.2, 0.36), escolha(['crisantemo', 'peonia']), {
      escala: 0.9, cor: lado ? 'ciano' : 'rosa', cor2: 'branco', longe: 0.3, duracao: 0.9, x0: W() * (lado ? 0.96 : 0.04),
    });
  }
  // a tripla (depois de 1 s de respiro)
  E(51.4, 0.5, 0.3, 'peonia', { cor: 'ouro', cor2: 'amarelo', escala: 1.5, longe: 0 });
  E(51.5, 0.2, 0.36, 'crisantemo', { cor: 'rosa', cor2: 'branco', escala: 1.15, longe: 0.1 });
  E(51.6, 0.8, 0.36, 'crisantemo', { cor: 'ciano', cor2: 'branco', escala: 1.15, longe: 0.1 });
  // barragem
  for (let t = 52.4; t < 58.6; t += rnd(0.13, 0.22)) {
    L(t, rnd(0.08, 0.92), rnd(0.13, 0.45), escolha(['peonia', 'crisantemo', 'glitter', 'peonia', 'crossette', 'anel', 'palmeira']), {
      escala: rnd(0.8, 1.2), cor: escolha(CORES), cor2: escolha(CORES), longe: rnd(0, 0.6), duracao: rnd(0.7, 1.05),
    });
  }
  E(59.0, 0.5, 0.28, 'glitter', { cor: 'ouro', escala: 1.7, longe: 0 });
  E(59.1, 0.2, 0.34, 'peonia', { cor: 'rosa', cor2: 'amarelo', escala: 1.25 });
  E(59.2, 0.8, 0.34, 'peonia', { cor: 'lilas', cor2: 'ciano', escala: 1.25 });
  // cortina dourada que fica pendurada no céu
  [0.06, 0.22, 0.38, 0.5, 0.62, 0.78, 0.94].forEach((x, k) => L(59.6 + Math.abs(k - 3) * 0.12, x, 0.17, 'salgueiro', { cor: 'ouro', escala: 1.05, longe: 0.2 }));
  // fim: foto grande + "Feliz 2027"
  L(61.4, 0.5, 0.33, 'foto', { escala: 1.55, duracao: 1.0, longe: 0 });
  at(62.6, () => textoDom('feliz', 'Feliz 2027 <span>💛</span>'));
  L(63.4, 0.22, 0.2, 'salgueiro', { cor: 'ouro', escala: 1.1 });
  L(63.8, 0.78, 0.2, 'salgueiro', { cor: 'ouro', escala: 1.1 });
  L(65.2, 0.5, 0.16, 'glitter', { cor: 'amarelo', escala: 0.9, longe: 0.5 });
  // epílogo: as brasas caem e o céu acalma
  at(72, () => aoFim?.());
  return 72;
}

/** fogos de fundo mais espaçados (tela "depois") por `seg` segundos */
export function fogosAmbiente(eng, seg = 40) {
  for (let t = 0.8; t < seg; t += rnd(1.8, 3.2)) {
    eng.agendar(t, () => eng.lancar(eng.w * rnd(0.15, 0.85), eng.h * rnd(0.12, 0.3),
      escolha(['peonia', 'anel', 'salgueiro', 'glitter', 'coracao', 'crisantemo', 'palmeira']),
      { escala: rnd(0.6, 0.9), cor: escolha(['rosa', 'ouro', 'amarelo', 'lilas', 'ciano']), longe: rnd(0.5, 0.9) }));
  }
}
