// O SHOW DA MEIA-NOITE: roteiro dos fogos (~47 s), o "2027" de partículas,
// as fotos do casal abrindo dentro dos fogos grandes e o "Feliz 2027".
// O motor (fogos.js) só sabe explodir; quem decide o quê/quando é aqui.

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
  const cy = Math.max(d / 2 + 60, Math.min(vh - d / 2 - 60, y));

  const el = document.createElement('div');
  el.className = 'foto-fogo';
  el.style.width = el.style.height = `${d}px`;
  el.style.transform = `translate3d(${cx - d / 2}px, ${cy - d / 2}px, 0)`;
  const img = fonte.cloneNode();
  img.alt = '';
  el.appendChild(img);
  camada().appendChild(el);

  const dur = reduzido ? 3400 : 3600;
  const anim = el.animate(reduzido ? [
    { opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.78 }, { opacity: 0 },
  ] : [
    { opacity: 0, transform: `translate3d(${cx - d / 2}px, ${cy - d / 2}px, 0) scale(0.15) rotate(-8deg)`, filter: 'brightness(3)' },
    { opacity: 1, transform: `translate3d(${cx - d / 2}px, ${cy - d / 2}px, 0) scale(1.08) rotate(2deg)`, filter: 'brightness(1.6)', offset: 0.12 },
    { opacity: 1, transform: `translate3d(${cx - d / 2}px, ${cy - d / 2}px, 0) scale(1) rotate(0deg)`, filter: 'brightness(1)', offset: 0.24 },
    { opacity: 1, transform: `translate3d(${cx - d / 2}px, ${cy - d / 2 + 6}px, 0) scale(1.03)`, filter: 'brightness(1)', offset: 0.76 },
    { opacity: 0, transform: `translate3d(${cx - d / 2}px, ${cy - d / 2 + 26}px, 0) scale(1.12)`, filter: 'brightness(1.4)' },
  ], { duration: dur, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
  anim.onfinish = () => { el.remove(); fotoOcupada = false; };
}

// ------------------------------------------------------------ textos DOM
function textoDom(cls, html, ms = null) {
  const el = document.createElement('div');
  el.className = `show-texto ${cls}`;
  el.innerHTML = html;
  document.getElementById('show-textos').appendChild(el);
  if (ms) setTimeout(() => { el.classList.add('saindo'); setTimeout(() => el.remove(), 900); }, ms);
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

  if (rotulo) at(0, () => textoDom('rotulo', rotulo, 3800));

  if (reduzido) {
    // versão calma: poucos fogos, sem clarão, sem tremida, "2027" só aparece
    at(0.2, () => textoDom('ano-calmo', '2027', 5200));
    E(0.3, 0.5, 0.36, 'peonia', { cor: 'ouro', cor2: 'amarelo', escala: 1 });
    L(3, 0.28, 0.32, 'peonia', { cor: 'rosa', duracao: 1.6 });
    L(6, 0.72, 0.3, 'anel', { cor: 'lilas', duracao: 1.6 });
    L(9, 0.5, 0.34, 'coracao', { cor: 'rosa', cor2: 'vermelho', duracao: 1.6 });
    L(12, 0.5, 0.3, 'foto', { duracao: 1.6 });
    L(16, 0.4, 0.28, 'salgueiro', { cor: 'ouro', duracao: 1.6 });
    at(17.5, () => textoDom('feliz', 'Feliz 2027 <span>💛</span>'));
    at(21, () => aoFim?.());
    return 21;
  }

  // 00:00 — clarão triplo
  E(0, 0.5, 0.36, 'peonia', { cor: 'ouro', cor2: 'amarelo', escala: 1.55, longe: 0 });
  E(0.05, 0.18, 0.26, 'anel', { cor: 'rosa', escala: 1.0, longe: 0.25 });
  E(0.1, 0.82, 0.26, 'anel', { cor: 'lilas', escala: 1.0, longe: 0.25 });
  // "2027" de partículas saindo do centro
  at(0.22, () => eng.texto('2027', W() * 0.5, H() * 0.37, { segurar: 3.2, pontos: 950 }));
  // laterais baixinhas enquanto o 2027 segura (longe do texto)
  [0.9, 1.6, 2.3, 3.0, 3.7, 4.4].forEach((t, k) => {
    L(t, k % 2 ? 0.86 : 0.14, rnd(0.6, 0.7), escolha(['glitter', 'peonia', 'crossette']),
      { escala: 0.55, cor: escolha(['rosa', 'amarelo', 'ciano', 'lilas']), longe: 0.55, duracao: 0.8 });
  });
  // o 2027 cai junto com um salgueiro dourado
  L(5.0, 0.5, 0.22, 'salgueiro', { cor: 'ouro', escala: 1.45, longe: 0.15 });
  at(5.6, () => textoDom('frase', 'feliz ano novo, meu amor', 3200));

  // fotos dentro dos fogos (uma por vez)
  [6.8, 12.6, 18.6, 25.2, 31.4].forEach((t, k) => {
    L(t, k % 2 ? 0.66 : 0.34, rnd(0.3, 0.36), 'foto', { escala: 1.3, longe: 0.1, duracao: 1.15 });
  });

  // miolo aleatório (evita os instantes das fotos)
  const tiposMeio = ['peonia', 'peonia', 'anel', 'glitter', 'crossette', 'coracao', 'salgueiro'];
  const coresMeio = ['rosa', 'amarelo', 'ciano', 'lilas', 'ouro', 'vermelho', 'verde', 'laranja'];
  for (let t = 7.6; t < 33.5; t += rnd(0.5, 0.85)) {
    if ([12.6, 18.6, 25.2, 31.4].some((f) => Math.abs(t - f) < 0.9)) continue;
    if (t > 13.6 && t < 15) continue; // corações
    if (t > 19.8 && t < 21.4) continue; // cortina de salgueiros
    L(t, rnd(0.12, 0.88), rnd(0.16, 0.5), escolha(tiposMeio), {
      escala: rnd(0.75, 1.15), cor: escolha(coresMeio), cor2: escolha(coresMeio), longe: rnd(0.1, 0.7),
    });
  }
  // dois corações
  L(13.8, 0.3, 0.34, 'coracao', { cor: 'rosa', cor2: 'vermelho', escala: 1.05 });
  L(14.1, 0.7, 0.3, 'coracao', { cor: 'vermelho', cor2: 'rosa', escala: 1.05 });
  // cortina de salgueiros dourados
  [0.1, 0.3, 0.5, 0.7, 0.9].forEach((x, k) => L(19.9 + k * 0.14, x, 0.2, 'salgueiro', { cor: 'ouro', escala: 1.0, longe: 0.3 }));
  // salva de anéis
  [0.25, 0.5, 0.75].forEach((x, k) => L(27 + k * 0.2, x, 0.28, 'anel', { cor: ['ciano', 'rosa', 'amarelo'][k], escala: 1.1 }));

  // GRAN FINALE
  for (let t = 34; t < 39.6; t += rnd(0.14, 0.26)) {
    L(t, rnd(0.08, 0.92), rnd(0.14, 0.48), escolha(['peonia', 'glitter', 'peonia', 'crossette', 'anel']), {
      escala: rnd(0.8, 1.25), cor: escolha(coresMeio), cor2: escolha(coresMeio), longe: rnd(0, 0.6), duracao: rnd(0.7, 1.1),
    });
  }
  E(40.0, 0.5, 0.3, 'glitter', { cor: 'ouro', escala: 1.6, longe: 0 });
  E(40.1, 0.2, 0.36, 'peonia', { cor: 'rosa', cor2: 'amarelo', escala: 1.2 });
  E(40.2, 0.8, 0.36, 'peonia', { cor: 'lilas', cor2: 'ciano', escala: 1.2 });
  // fim: foto grande + "Feliz 2027"
  L(41.4, 0.5, 0.33, 'foto', { escala: 1.5, duracao: 1.0, longe: 0 });
  at(42.6, () => textoDom('feliz', 'Feliz 2027 <span>💛</span>'));
  L(43.2, 0.25, 0.22, 'salgueiro', { cor: 'ouro', escala: 1.1 });
  L(43.6, 0.75, 0.22, 'salgueiro', { cor: 'ouro', escala: 1.1 });
  at(47, () => aoFim?.());
  return 47;
}

/** fogos de fundo mais espaçados (tela "depois") por `seg` segundos */
export function fogosAmbiente(eng, seg = 40) {
  for (let t = 0.8; t < seg; t += rnd(1.8, 3.2)) {
    eng.agendar(t, () => eng.lancar(eng.w * rnd(0.15, 0.85), eng.h * rnd(0.12, 0.3),
      escolha(['peonia', 'anel', 'salgueiro', 'glitter', 'coracao']),
      { escala: rnd(0.6, 0.9), cor: escolha(['rosa', 'ouro', 'amarelo', 'lilas', 'ciano']), longe: rnd(0.5, 0.9) }));
  }
}
