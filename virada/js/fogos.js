// MOTOR DE FOGOS — canvas 2D próprio, sem biblioteca.
//
// - Partículas em arrays tipados (sem objeto por faísca → sem lixo pro GC)
// - Cada quadro é LIMPO (sem "fantasma" de rastro): o rastro de cada estrela é
//   um risco do tamanho da velocidade (como foto de longa exposição), desenhado
//   em lote por cor/opacidade (~30 traços por quadro, não 2000).
// - Brilho (bloom) barato: o quadro é copiado pra 2 canvas pequenos (1/4 e 1/10)
//   e devolvido ampliado com 'lighter' — o borrão vem da própria ampliação.
// - Reflexo: o canvas de 1/10 (já borrado) é desenhado de cabeça pra baixo na
//   água, em faixas que ondulam. Fumaça: poucos "puffs" que acendem nos clarões.
// - Cenário (cidade, água, morro com o casal) = o mesmo do céu (ceu.js).
// - Qualidade adaptativa medida no rAF: se cair de ~50 fps, menos partículas →
//   DPR menor → sem bloom/reflexo; volta a subir quando sobra.
//
// Tipos de fogo: peonia, crisantemo, anel, coracao, salgueiro, glitter,
// crossette, palmeira, foto (+ texto/forma de partículas: "2027", "B ♥ L").

import { desenharCenario, linhaAgua } from './ceu.js';

const MAX = 3000;

// [r, g, b]
export const CORES = {
  ouro: [255, 190, 90],
  rosa: [255, 92, 140],
  amarelo: [255, 220, 70],
  branco: [255, 246, 232],
  lilas: [190, 130, 255],
  ciano: [110, 220, 255],
  vermelho: [255, 64, 80],
  verde: [120, 255, 150],
  laranja: [255, 140, 40],
  prata: [226, 234, 255],
};
const NOMES = Object.keys(CORES);
const IDX = Object.fromEntries(NOMES.map((n, i) => [n, i]));
const RGB = NOMES.map((n) => CORES[n]);

// tipos internos de partícula
const ESTRELA = 0, FAISCA = 1, TEXTO = 2, CROSSETTE = 3, SALGUEIRO = 4, GLITTER = 5, COMETA = 6;

const rnd = (a, b) => a + Math.random() * (b - a);
const escolha = (arr) => arr[Math.floor(Math.random() * arr.length)];

function criarSprite([r, g, b]) {
  const s = 32;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.16, `rgba(${Math.min(255, r + 70)},${Math.min(255, g + 70)},${Math.min(255, b + 70)},1)`);
  gr.addColorStop(0.38, `rgba(${r},${g},${b},0.55)`);
  gr.addColorStop(0.7, `rgba(${r},${g},${b},0.1)`);
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr;
  x.fillRect(0, 0, s, s);
  return c;
}

function criarFumaca() {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(150,130,170,0.55)');
  gr.addColorStop(0.5, 'rgba(120,100,145,0.25)');
  gr.addColorStop(1, 'rgba(110,90,140,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, s, s);
  return c;
}

const N_ALFA = 3; // faixas de opacidade dos riscos

export class Fogos {
  constructor(canvas, { reduzido = false, aoExplodir = null, aoSubir = null, aoFoto = null } = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.reduzido = reduzido;
    this.aoExplodir = aoExplodir;
    this.aoSubir = aoSubir;
    this.aoFoto = aoFoto;
    this.sprites = NOMES.map((n) => criarSprite(CORES[n]));
    this.spriteFumaca = criarFumaca();
    this.estilos = RGB.map(([r, g, b]) => `rgb(${Math.min(255, r + 40)},${Math.min(255, g + 40)},${Math.min(255, b + 40)})`);

    const F = () => new Float32Array(MAX);
    this.x = F(); this.y = F(); this.vx = F(); this.vy = F();
    this.age = F(); this.life = F(); this.drag = F(); this.grav = F();
    this.size = F(); this.tx = F(); this.ty = F(); this.aux = F(); this.rs = F();
    this.cor = new Uint8Array(MAX);
    this.tipo = new Uint8Array(MAX);
    this.n = 0;
    // baldes dos riscos (cor × opacidade) — índices das partículas
    this.balde = Array.from({ length: NOMES.length * N_ALFA }, () => new Uint16Array(MAX));
    this.baldeN = new Uint16Array(NOMES.length * N_ALFA);

    this.foguetes = [];
    this.fumaca = [];
    this.fila = [];
    this.tempo = 0;
    this.rodando = false;
    this.ocioso = 0;
    this.flash = 0; this.flashX = 0; this.flashY = 0; this.flashCor = [255, 220, 170];
    this.cenario = true; // cidade/água/morro (some com eng.cenario = false)

    // camadas do bloom / reflexo (fora do DOM)
    this.b1 = document.createElement('canvas');
    this.b2 = document.createElement('canvas');
    this.b1c = this.b1.getContext('2d');
    this.b2c = this.b2.getContext('2d');

    // qualidade adaptativa
    this.qualidade = reduzido ? 0.5 : 1;
    this.bloom = true;
    this.dprMax = Math.min(2, window.devicePixelRatio || 1);
    this.amostras = [];
    this.ruins = 0; this.bons = 0;
    this.stats = { fps: 0, fpsMin: 999, qualidade: this.qualidade, particulas: 0, dpr: this.dprMax, bloom: true, quadros: 0 };

    this.redimensionar = this.redimensionar.bind(this);
    this.quadro = this.quadro.bind(this);
    window.addEventListener('resize', this.redimensionar);
    this.redimensionar();
  }

  redimensionar() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.w = w; this.h = h;
    this.dpr = this.dprMax;
    this.cv.width = Math.round(w * this.dpr);
    this.cv.height = Math.round(h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.base = Math.min(w, h * 0.75); // tamanho de referência das explosões
    this.hz = linhaAgua(h);
    // bloom em CSS px (não depende do DPR)
    this.b1.width = Math.max(1, Math.round(w / 4)); this.b1.height = Math.max(1, Math.round(h / 4));
    this.b2.width = Math.max(1, Math.round(w / 10)); this.b2.height = Math.max(1, Math.round(h / 10));
    // cenário pré-desenhado (2 camadas, no DPR da tela)
    const camada = (nome) => {
      const c = document.createElement('canvas');
      c.width = this.cv.width; c.height = this.cv.height;
      const x = c.getContext('2d');
      x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      desenharCenario(x, w, h, nome);
      return c;
    };
    this.cenFundo = camada('fundo');
    this.cenFrente = camada('frente');
    this.stats.dpr = this.dpr;
  }

  get limite() { return Math.floor(MAX * this.qualidade); }

  // ------------------------------------------------------------ partículas
  nova(x, y, vx, vy, life, cor, size, tipo = ESTRELA, drag = 0.965, grav = 60, rs = 0.03) {
    if (this.n >= this.limite) return -1;
    const i = this.n++;
    this.x[i] = x; this.y[i] = y; this.vx[i] = vx; this.vy[i] = vy;
    this.age[i] = 0; this.life[i] = life; this.cor[i] = cor; this.size[i] = size;
    this.tipo[i] = tipo; this.drag[i] = drag; this.grav[i] = grav; this.aux[i] = 0; this.rs[i] = rs;
    return i;
  }

  matar(i) {
    const j = --this.n;
    if (i === j) return;
    this.x[i] = this.x[j]; this.y[i] = this.y[j]; this.vx[i] = this.vx[j]; this.vy[i] = this.vy[j];
    this.age[i] = this.age[j]; this.life[i] = this.life[j]; this.cor[i] = this.cor[j];
    this.size[i] = this.size[j]; this.tipo[i] = this.tipo[j]; this.drag[i] = this.drag[j];
    this.grav[i] = this.grav[j]; this.tx[i] = this.tx[j]; this.ty[i] = this.ty[j]; this.aux[i] = this.aux[j];
    this.rs[i] = this.rs[j];
  }

  qtd(n) {
    // orçamento: com o céu já cheio, cada fogo novo vem mais "magro" (evita pico de custo)
    const folga = Math.max(0.35, Math.min(1, (this.limite - this.n) / (this.limite * 0.55)));
    return Math.max(6, Math.round(n * this.qualidade * folga * (this.reduzido ? 0.6 : 1)));
  }

  // ------------------------------------------------------------ agenda / loop
  agendar(seg, fn) {
    this.fila.push({ t: this.tempo + seg, fn });
    this.iniciar();
  }

  limparAgenda() { this.fila.length = 0; }

  iniciar() {
    if (this.rodando) return;
    this.rodando = true;
    this.ocioso = 0;
    this.ultimo = performance.now();
    requestAnimationFrame(this.quadro);
  }

  get ativo() { return this.n > 0 || this.foguetes.length > 0 || this.fila.length > 0 || this.fumaca.length > 0; }

  // ------------------------------------------------------------ lançamento
  /** foguete do horizonte (x0) até (x, y); explode com `tipo` e opções */
  lancar(x, y, tipo = 'peonia', o = {}) {
    const x0 = o.x0 ?? x + rnd(-30, 30);
    const T = o.duracao ?? rnd(0.95, 1.4);
    const y0 = this.hz + 4;
    this.foguetes.push({ x0, y0, x: x0, y: y0, xT: x, yT: y, t: 0, T, tipo, o, fase: rnd(0, 6) });
    this.aoSubir?.({ x: x / this.w });
    this.iniciar();
  }

  toque(x, y) {
    const tipo = escolha(['peonia', 'crisantemo', 'anel', 'coracao', 'glitter', 'crossette', 'salgueiro', 'palmeira']);
    this.lancar(x, Math.min(y, this.hz - 40), tipo, { duracao: 0.5, x0: x + rnd(-25, 25), escala: 0.85, cor: escolha(NOMES), longe: 0.1 });
  }

  // ------------------------------------------------------------ explosões
  explodir(x, y, tipo = 'peonia', o = {}) {
    const esc = o.escala ?? 1;
    const R = this.base * 0.36 * esc;
    const cor = IDX[o.cor] ?? IDX[escolha(NOMES)];
    const cor2 = IDX[o.cor2] ?? cor;
    const longe = o.longe ?? 0.3;
    const crep = { glitter: 1, crossette: 0.8, salgueiro: 0.7, crisantemo: 0.55, palmeira: 0.5 }[tipo] ?? 0.3;

    switch (tipo) {
      case 'anel': this.anel(x, y, R, cor, cor2); break;
      case 'coracao': this.coracao(x, y, R, cor, cor2); break;
      case 'salgueiro': this.salgueiro(x, y, R, cor); break;
      case 'glitter': this.glitter(x, y, R, cor); break;
      case 'crossette': this.crossette(x, y, R, cor); break;
      case 'crisantemo': this.crisantemo(x, y, R, cor, cor2); break;
      case 'palmeira': this.palmeira(x, y, R, cor); break;
      case 'foto':
        this.peonia(x, y, R * 1.15, IDX.ouro, IDX.amarelo, 160);
        this.anel(x, y, R * 0.8, IDX.rosa, IDX.rosa);
        this.aoFoto?.(x, y, R);
        break;
      default: this.peonia(x, y, R, cor, cor2, 150);
    }

    if (!this.reduzido) {
      this.flash = Math.max(this.flash, Math.min(0.6, 0.14 + esc * 0.2));
      this.flashX = x; this.flashY = y;
      this.flashCor = RGB[cor];
      if (esc >= 1.3) this.tremer(esc);
      // fumaça: 2–4 puffs onde explodiu
      const np = Math.round(2 + esc * 1.5);
      for (let k = 0; k < np && this.fumaca.length < 46; k++) {
        this.fumaca.push({ x: x + rnd(-R, R) * 0.4, y: y + rnd(-R, R) * 0.3, r: R * rnd(0.35, 0.6), vr: R * rnd(0.08, 0.16),
          vx: rnd(4, 14), vy: rnd(-4, 3), a: rnd(0.04, 0.08) * Math.min(1.3, esc), vida: 0, max: rnd(5, 8) });
      }
    }
    this.aoExplodir?.({ x: x / this.w, y: y / this.h, tamanho: Math.min(1, 0.35 + esc * 0.4), longe, crepita: crep, tipo });
    this.iniciar();
  }

  /** velocidade inicial para a estrela parar a ~R px com esse arrasto */
  vel(R, drag) { return R * 60 * (1 - drag); }

  // peônia: estrelas "de ponto" (sem rastro longo), borda cheia, miolo branco
  peonia(x, y, R, cor, cor2, N = 150) {
    const n = this.qtd(N);
    const drag = 0.962;
    const v = this.vel(R, drag);
    const life = rnd(1.2, 1.6);
    for (let k = 0; k < n; k++) {
      const u = rnd(-1, 1), th = rnd(0, Math.PI * 2), r2 = Math.sqrt(1 - u * u);
      const s = v * rnd(0.93, 1.04);
      this.nova(x, y, Math.cos(th) * r2 * s, Math.sin(th) * r2 * s, life * rnd(0.85, 1.15), k & 1 ? cor : cor2, rnd(2.1, 2.8), ESTRELA, drag, 55, 0.022);
    }
    const m = this.qtd(N * 0.22);
    for (let k = 0; k < m; k++) {
      const th = rnd(0, Math.PI * 2), s = v * 0.36 * rnd(0.8, 1.1);
      this.nova(x, y, Math.cos(th) * s, Math.sin(th) * s, life * 0.7, IDX.branco, 1.9, GLITTER, drag, 40, 0.02);
    }
  }

  // crisântemo: estrelas que deixam rastro de faísca (risco longo + brasinhas)
  crisantemo(x, y, R, cor, cor2) {
    const n = this.qtd(130);
    const drag = 0.964;
    const v = this.vel(R, drag);
    const life = rnd(1.5, 1.9);
    for (let k = 0; k < n; k++) {
      const u = rnd(-1, 1), th = rnd(0, Math.PI * 2), r2 = Math.sqrt(1 - u * u);
      const s = v * rnd(0.95, 1.03);
      this.nova(x, y, Math.cos(th) * r2 * s, Math.sin(th) * r2 * s, life * rnd(0.9, 1.1), k % 5 ? cor : cor2, 2.2, COMETA, drag, 45, 0.075);
    }
  }

  // palmeira: poucos "galhos" grossos dourados que caem em arco
  palmeira(x, y, R, cor) {
    const n = Math.max(7, Math.round(10 * (this.reduzido ? 0.7 : 1)));
    const drag = 0.968;
    const v = this.vel(R * 1.05, drag);
    for (let k = 0; k < n; k++) {
      const th = (k / n) * Math.PI * 2 + rnd(-0.12, 0.12);
      this.nova(x, y, Math.cos(th) * v, Math.sin(th) * v - v * 0.15, rnd(1.9, 2.3), cor, 3.4, SALGUEIRO, drag, 70, 0.09);
    }
    this.peonia(x, y, R * 0.25, IDX.branco, IDX.ouro, 30);
  }

  anel(x, y, R, cor, cor2) {
    const n = this.qtd(84);
    const drag = 0.963;
    const v = this.vel(R, drag);
    const incl = rnd(0.25, 0.95);
    const giro = rnd(0, Math.PI);
    const cg = Math.cos(giro), sg = Math.sin(giro);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const ax = Math.cos(a), ay = Math.sin(a) * incl;
      const vx = (ax * cg - ay * sg) * v, vy = (ax * sg + ay * cg) * v;
      this.nova(x, y, vx, vy, rnd(1.25, 1.55), k % 3 ? cor : cor2, 2.5, ESTRELA, drag, 42, 0.03);
    }
  }

  coracao(x, y, R, cor, cor2) {
    const n = this.qtd(120);
    const drag = 0.958;
    const v = this.vel(R * 0.95, drag);
    for (let k = 0; k < n; k++) {
      const t = (k / n) * Math.PI * 2;
      const hx = 16 * Math.sin(t) ** 3;
      const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      const j = rnd(0.98, 1.02);
      this.nova(x, y, (hx / 17) * v * j, (hy / 17) * v * j, rnd(1.6, 1.9), k % 4 ? cor : cor2, 2.7, ESTRELA, drag, 16, 0.025);
    }
  }

  // salgueiro: estrelas douradas pesadas que "choram" brasas por muito tempo
  salgueiro(x, y, R, cor) {
    const n = this.qtd(75);
    const drag = 0.955;
    const v = this.vel(R * 0.9, drag);
    for (let k = 0; k < n; k++) {
      const u = rnd(-1, 1), th = rnd(0, Math.PI * 2), r2 = Math.sqrt(1 - u * u);
      const s = v * rnd(0.9, 1.05);
      this.nova(x, y, Math.cos(th) * r2 * s, Math.sin(th) * r2 * s - 20, rnd(3, 4), cor, 2.3, SALGUEIRO, drag, 90, 0.06);
    }
  }

  glitter(x, y, R, cor) {
    const n = this.qtd(120);
    const drag = 0.962;
    const v = this.vel(R * 0.95, drag);
    for (let k = 0; k < n; k++) {
      const u = rnd(-1, 1), th = rnd(0, Math.PI * 2), r2 = Math.sqrt(1 - u * u);
      const s = v * rnd(0.85, 1.05);
      this.nova(x, y, Math.cos(th) * r2 * s, Math.sin(th) * r2 * s, rnd(1.6, 2.3), k % 3 ? IDX.prata : cor, 2.1, GLITTER, drag, 70, 0.02);
    }
  }

  crossette(x, y, R, cor) {
    const n = Math.max(8, Math.round(12 * (this.reduzido ? 0.7 : 1)));
    const drag = 0.965;
    const v = this.vel(R * 0.55, drag);
    for (let k = 0; k < n; k++) {
      const th = (k / n) * Math.PI * 2 + rnd(-0.1, 0.1);
      const i = this.nova(x, y, Math.cos(th) * v, Math.sin(th) * v, rnd(0.55, 0.7), cor, 3.2, CROSSETTE, drag, 50, 0.06);
      if (i >= 0) this.aux[i] = R;
    }
  }

  dividirCrossette(i) {
    const R = this.aux[i] * 0.45;
    const drag = 0.96;
    const v = this.vel(R, drag);
    const base = Math.atan2(this.vy[i], this.vx[i]) + Math.PI / 4;
    for (let k = 0; k < 4; k++) {
      const th = base + (k * Math.PI) / 2;
      this.nova(this.x[i], this.y[i], Math.cos(th) * v + this.vx[i] * 0.3, Math.sin(th) * v + this.vy[i] * 0.3,
        rnd(0.8, 1.05), this.cor[i], 2.3, ESTRELA, drag, 70, 0.04);
    }
    this.aoExplodir?.({ x: this.x[i] / this.w, tamanho: 0.05, longe: 0.5, crepita: 0.25, tipo: 'estalo' });
  }

  /**
   * Texto (ou desenho) formado por partículas que voam do ponto (cx, cy).
   * `desenhar(c, W, H)` opcional desenha a forma no lugar do texto.
   * `cores(fx, fy)` opcional devolve o nome da cor de cada ponto.
   */
  texto(txt, cx, cy, { largura = this.w * 0.86, segurar = 3, pontos = 900, fonte = 'Caveat', desenhar = null, cores = null, altura = null } = {}) {
    const W = Math.round(Math.min(largura, 700));
    const off = document.createElement('canvas');
    let fs = Math.round(W / (Math.max(2, txt.length) * 0.5));
    off.width = W; off.height = altura ? Math.round(altura) : Math.round(fs * 1.25);
    const c = off.getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#fff';
    if (desenhar) desenhar(c, W, off.height);
    else {
      c.font = `700 ${fs}px ${fonte}, Quicksand, sans-serif`;
      const mw = c.measureText(txt).width;
      if (mw > W * 0.96) { fs = Math.floor(fs * (W * 0.96) / mw); c.font = `700 ${fs}px ${fonte}, Quicksand, sans-serif`; }
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(txt, W / 2, off.height / 2);
    }
    const dados = c.getImageData(0, 0, off.width, off.height).data;
    const pts = [];
    const passo = 3;
    for (let yy = 0; yy < off.height; yy += passo) {
      for (let xx = (yy / passo) & 1 ? 1 : 0; xx < W; xx += passo) {
        if (dados[(yy * W + xx) * 4 + 3] > 140) pts.push(xx, yy);
      }
    }
    const total = pts.length / 2;
    if (!total) return;
    const alvo = Math.min(total, Math.round(pontos * Math.max(0.55, this.qualidade) * (this.reduzido ? 0.6 : 1)));
    const pulo = total / alvo;
    const ox = cx - W / 2, oy = cy - off.height / 2;
    const fimSegurar = 1.5 + segurar;
    for (let k = 0; k < alvo; k++) {
      const p = Math.floor(k * pulo) * 2;
      const px = pts[p], py = pts[p + 1];
      const f = px / W;
      let cor;
      if (cores) cor = IDX[cores(f, py / off.height)] ?? IDX.ouro;
      else cor = Math.random() < 0.14 ? IDX.branco : f < 0.3 ? IDX.rosa : f < 0.65 ? IDX.ouro : IDX.amarelo;
      if (Math.random() < 0.1) cor = IDX.branco;
      const th = rnd(0, Math.PI * 2), s = rnd(120, 520);
      // o texto ignora o teto de qualidade (é o momento principal)
      if (this.n >= MAX) break;
      const i = this.n++;
      this.x[i] = cx; this.y[i] = cy; this.vx[i] = Math.cos(th) * s; this.vy[i] = Math.sin(th) * s;
      this.age[i] = 0; this.life[i] = 99; this.cor[i] = cor; this.size[i] = rnd(1.5, 2);
      this.tipo[i] = TEXTO; this.drag[i] = 0.93; this.grav[i] = 0; this.rs[i] = 0.02;
      this.tx[i] = ox + px; this.ty[i] = oy + py; this.aux[i] = fimSegurar + rnd(0, 0.5);
    }
    if (!this.reduzido) { this.flash = Math.max(this.flash, 0.35); this.flashX = cx; this.flashY = cy; this.flashCor = RGB[IDX.ouro]; }
    this.aoExplodir?.({ x: cx / this.w, y: cy / this.h, tamanho: 0.75, longe: 0.1, crepita: 1, tipo: 'texto' });
    this.iniciar();
  }

  /** "B ♥ L": iniciais com um coração desenhado no meio */
  iniciais(cx, cy, { segurar = 3.2, pontos = 760 } = {}) {
    const larg = Math.min(this.w * 0.9, 520);
    const alt = larg * 0.42;
    this.texto('B♥L', cx, cy, {
      largura: larg, altura: alt, segurar, pontos,
      desenhar: (c, W, H) => {
        const fs = Math.round(H * 0.95);
        c.font = `700 ${fs}px Caveat, Quicksand, sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('B', W * 0.17, H * 0.52);
        c.fillText('L', W * 0.83, H * 0.52);
        // coração (curva clássica)
        const hx = W / 2, hy = H * 0.5, e = H * 0.024;
        c.beginPath();
        for (let t = 0; t <= Math.PI * 2 + 0.01; t += 0.05) {
          const x = 16 * Math.sin(t) ** 3;
          const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
          if (t === 0) c.moveTo(hx + x * e, hy + y * e); else c.lineTo(hx + x * e, hy + y * e);
        }
        c.fill();
      },
      cores: (fx) => (fx > 0.33 && fx < 0.67 ? (Math.random() < 0.7 ? 'rosa' : 'vermelho') : (Math.random() < 0.6 ? 'ouro' : 'amarelo')),
    });
  }

  tremer(esc) {
    const a = Math.min(6, 1.5 + esc * 2);
    this.cv.animate?.([
      { transform: 'translate(0,0)' },
      { transform: `translate(${a}px, ${-a}px)` },
      { transform: `translate(${-a * 0.7}px, ${a * 0.6}px)` },
      { transform: `translate(${a * 0.4}px, ${a * 0.3}px)` },
      { transform: 'translate(0,0)' },
    ], { duration: 240, easing: 'ease-out' });
  }

  limpar() {
    this.n = 0;
    this.foguetes.length = 0;
    this.fumaca.length = 0;
    this.fila.length = 0;
    this.ctx.clearRect(0, 0, this.w, this.h);
  }

  // ------------------------------------------------------------ quadro
  quadro(ts) {
    if (!this.rodando) return;
    let dt = (ts - this.ultimo) / 1000;
    this.ultimo = ts;
    this.medir(dt);
    if (dt > 0.05) dt = 0.05;
    if (dt <= 0) dt = 1 / 60;
    this.tempo += dt;

    if (this.fila.length) {
      for (let k = this.fila.length - 1; k >= 0; k--) {
        const ev = this.fila[k];
        if (ev.t <= this.tempo) { this.fila.splice(k, 1); try { ev.fn(); } catch (e) { console.error(e); } }
      }
    }

    const c = this.ctx;
    const w = this.w, h = this.h, hz = this.hz;
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.clearRect(0, 0, w, h);

    // fumaça (acende com o clarão)
    if (this.fumaca.length) {
      const luz = 1 + this.flash * 2.2;
      for (let k = this.fumaca.length - 1; k >= 0; k--) {
        const f = this.fumaca[k];
        f.vida += dt;
        if (f.vida >= f.max) { this.fumaca.splice(k, 1); continue; }
        f.r += f.vr * dt; f.x += f.vx * dt; f.y += f.vy * dt;
        const kk = f.vida / f.max;
        const a = f.a * Math.min(1, f.vida * 3) * (1 - kk) * luz;
        if (a < 0.005) continue;
        c.globalAlpha = Math.min(0.22, a);
        c.drawImage(this.spriteFumaca, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      }
    }

    c.globalCompositeOperation = 'lighter';

    // clarão no céu (só neste quadro — sem acumular)
    if (this.flash > 0.01) {
      const [r, g, b] = this.flashCor;
      const fr = (r + 255) >> 1, fg = (g + 225) >> 1, fb = (b + 200) >> 1;
      const gr = c.createRadialGradient(this.flashX, this.flashY, 0, this.flashX, this.flashY, Math.max(w, h) * 0.75);
      gr.addColorStop(0, `rgba(${fr},${fg},${fb},${this.flash * 0.42})`);
      gr.addColorStop(0.4, `rgba(${fr},${fg},${fb},${this.flash * 0.12})`);
      gr.addColorStop(1, `rgba(${fr},${fg},${fb},0)`);
      c.globalAlpha = 1;
      c.fillStyle = gr;
      c.fillRect(0, 0, w, hz);
      this.flash = Math.max(0, this.flash - dt * 2.6);
    }

    // foguetes subindo
    const sp = this.sprites;
    for (let k = this.foguetes.length - 1; k >= 0; k--) {
      const f = this.foguetes[k];
      f.t += dt;
      const p = Math.min(1, f.t / f.T);
      const e = 1 - (1 - p) * (1 - p);
      f.x = f.x0 + (f.xT - f.x0) * e + Math.sin(f.fase + f.t * 18) * 1.2 * (1 - p);
      f.y = f.y0 + (f.yT - f.y0) * e;
      const nf = this.qualidade > 0.6 ? 2 : 1;
      for (let q = 0; q < nf; q++) {
        this.nova(f.x + rnd(-1.2, 1.2), f.y + rnd(0, 4), rnd(-14, 14), rnd(20, 70), rnd(0.18, 0.38),
          Math.random() < 0.75 ? IDX.ouro : IDX.branco, rnd(1.3, 1.9), FAISCA, 0.94, 140, 0);
      }
      c.globalAlpha = 1;
      c.drawImage(sp[IDX.branco], f.x - 4, f.y - 4, 8, 8);
      if (p >= 1) {
        this.foguetes.splice(k, 1);
        this.explodir(f.x, f.y, f.tipo, f.o);
      }
    }

    // partículas: física + cabeça (sprite) + risco em lote
    const X = this.x, Y = this.y, VX = this.vx, VY = this.vy, AGE = this.age, LIFE = this.life;
    const DR = this.drag, GR = this.grav, SZ = this.size, COR = this.cor, TP = this.tipo, RS = this.rs;
    const BN = this.baldeN, B = this.balde;
    BN.fill(0);
    const f60 = dt * 60;
    const brasa = 0.2 * this.qualidade;
    for (let i = 0; i < this.n;) {
      AGE[i] += dt;
      const tp = TP[i];
      if (AGE[i] >= LIFE[i]) {
        if (tp === CROSSETTE) this.dividirCrossette(i);
        this.matar(i);
        continue;
      }
      let a;
      if (tp === TEXTO) {
        const age = AGE[i];
        if (age < 0.32) {
          const k = 1 - (1 - DR[i]) * f60;
          VX[i] *= k; VY[i] *= k;
          X[i] += VX[i] * dt; Y[i] += VY[i] * dt;
        } else if (age < this.aux[i]) {
          const k = Math.min(1, dt * (age < 1.1 ? 4.2 : 9));
          const nx = X[i] + (this.tx[i] - X[i]) * k, ny = Y[i] + (this.ty[i] - Y[i]) * k;
          VX[i] = (nx - X[i]) / dt; VY[i] = (ny - Y[i]) / dt;
          X[i] = nx; Y[i] = ny;
        } else {
          TP[i] = ESTRELA;
          VX[i] = rnd(-30, 30); VY[i] = rnd(-50, 10);
          GR[i] = 240; DR[i] = 0.985; RS[i] = 0.03;
          LIFE[i] = age + rnd(1.4, 2.4);
        }
        a = age < 0.32 ? 0.4 : age < 1.1 ? 0.9 : 0.75 + 0.25 * Math.sin(age * 13 + i);
      } else {
        const k = 1 - (1 - DR[i]) * f60;
        VX[i] *= k; VY[i] *= k;
        VY[i] += GR[i] * dt;
        X[i] += VX[i] * dt; Y[i] += VY[i] * dt;
        const r = AGE[i] / LIFE[i];
        a = r < 0.6 ? 1 : 1 - (r - 0.6) / 0.4;
        if (tp === GLITTER && r > 0.35) a *= Math.random() < 0.45 ? 1.3 : 0.12;
        else if (tp === SALGUEIRO || tp === COMETA) {
          if (tp === SALGUEIRO) a *= 0.95;
          // brasa que fica pra trás (o "chorão" dourado / o rastro do crisântemo)
          if (Math.random() < (tp === SALGUEIRO ? brasa * 0.55 : brasa * 0.5)) {
            this.nova(X[i], Y[i], VX[i] * 0.08 + rnd(-6, 6), VY[i] * 0.08, rnd(0.4, tp === SALGUEIRO ? 0.9 : 0.55),
              tp === SALGUEIRO ? COR[i] : (Math.random() < 0.5 ? IDX.ouro : COR[i]), 1.4, FAISCA, 0.95, 36, 0);
          }
        } else if (tp === ESTRELA && r > 0.75 && Math.random() < 0.25) a *= 0.4;
        else if (tp === FAISCA) a *= 0.8;
      }
      if (a > 0.02) {
        if (a > 1) a = 1;
        const s = SZ[i] * (tp === FAISCA ? 1.1 : 1.6);
        c.globalAlpha = a;
        c.drawImage(sp[COR[i]], X[i] - s, Y[i] - s, s * 2, s * 2);
        if (RS[i] > 0 && Y[i] < hz) {
          const ba = COR[i] * N_ALFA + (a > 0.66 ? 2 : a > 0.33 ? 1 : 0);
          B[ba][BN[ba]++] = i;
        }
      }
      i++;
    }

    // riscos (rastro) em lote: 1 traço por cor × faixa de opacidade
    c.lineCap = 'round';
    for (let ba = 0; ba < BN.length; ba++) {
      const nb = BN[ba];
      if (!nb) continue;
      const lista = B[ba];
      c.globalAlpha = [0.18, 0.38, 0.6][ba % N_ALFA];
      c.strokeStyle = this.estilos[(ba / N_ALFA) | 0];
      c.lineWidth = 1.3;
      c.beginPath();
      for (let q = 0; q < nb; q++) {
        const i = lista[q];
        const k = RS[i];
        c.moveTo(X[i], Y[i]);
        if (TP[i] === SALGUEIRO) c.lineTo(X[i] - VX[i] * k, Y[i] - VY[i] * k - Math.min(34, AGE[i] * 20));
        else c.lineTo(X[i] - VX[i] * k, Y[i] - VY[i] * k);
      }
      c.stroke();
    }

    // bloom + reflexo (a partir do quadro já desenhado)
    if (this.bloom && !this.reduzido) {
      const b1 = this.b1, b2 = this.b2;
      this.b1c.globalCompositeOperation = 'copy';
      this.b1c.drawImage(this.cv, 0, 0, b1.width, b1.height);
      this.b2c.globalCompositeOperation = 'copy';
      this.b2c.drawImage(b1, 0, 0, b2.width, b2.height);
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = 0.55;
      c.drawImage(b2, 0, 0, w, h);
      c.globalAlpha = 0.3;
      c.drawImage(b1, 0, 0, w, h);
    }

    // cenário: cidade + água, reflexo dos fogos na água, morro com o casal
    if (this.cenario) {
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(this.cenFundo, 0, 0);
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (this.bloom && !this.reduzido) {
        // o céu [0, hz] espelhado e achatado em faixas que ondulam
        const D = h - hz, b2 = this.b2;
        const faixas = 10, fh = D / faixas;
        const fonteH = b2.height * (hz / h);
        c.globalCompositeOperation = 'lighter';
        for (let k = 0; k < faixas; k++) {
          const sy0 = fonteH * (1 - (k + 1) / faixas), sh = fonteH / faixas;
          const dx = Math.sin(this.tempo * 1.7 + k * 1.3) * (2 + k * 0.8);
          const fonte = k < 4 ? this.b1 : b2, esc = fonte.height / b2.height;
          c.globalAlpha = Math.min(1, 1.25 * (1 - k / faixas) ** 1.1);
          c.drawImage(fonte, 0, sy0 * esc, fonte.width, sh * esc, dx - 4, hz + k * fh, w + 8, fh + 0.5);
        }
      }
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(this.cenFrente, 0, 0);
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';

    this.stats.particulas = this.n;

    if (!this.ativo && this.flash <= 0.01) {
      this.ocioso += dt;
      if (this.ocioso > 1.2) {
        c.clearRect(0, 0, w, h);
        this.rodando = false;
        return;
      }
    } else this.ocioso = 0;
    requestAnimationFrame(this.quadro);
  }

  // ------------------------------------------------------------ FPS e degradê
  medir(dt) {
    if (dt <= 0 || dt > 0.25) return;
    this.amostras.push(dt);
    this.stats.quadros++;
    if (this.amostras.length < 20) return;
    const media = this.amostras.reduce((s, v) => s + v, 0) / this.amostras.length;
    this.amostras.length = 0;
    const fps = 1 / media;
    this.stats.fps = Math.round(fps);
    if (this.n > 150) this.stats.fpsMin = Math.min(this.stats.fpsMin, Math.round(fps));
    if (fps < 52 && this.n > 120) {
      this.bons = 0;
      if (++this.ruins >= 2 || fps < 40) {
        this.ruins = 0;
        // ordem de degradê: partículas → DPR → bloom/reflexo → partículas de novo
        if (this.qualidade > 0.62) {
          this.qualidade = Math.max(0.6, this.qualidade * 0.8);
        } else if (this.dprMax > 1) {
          this.dprMax = Math.max(1, this.dprMax - 0.5);
          this.redimensionar();
        } else if (this.bloom) {
          this.bloom = false;
        } else if (this.qualidade > 0.3) {
          this.qualidade = Math.max(0.3, this.qualidade * 0.8);
        }
        this.stats.qualidade = +this.qualidade.toFixed(2);
        this.stats.bloom = this.bloom;
        this.stats.dpr = this.dprMax;
      }
    } else if (fps > 58) {
      this.ruins = 0;
      // sobrou fôlego por ~4 s: devolve o brilho (uma vez só, pra não ficar piscando)
      if (this.bons >= 12 && !this.bloom && !this.bloomVoltou && !this.reduzido) {
        this.bloom = true; this.bloomVoltou = true; this.stats.bloom = true; this.bons = 0;
      }
      if (++this.bons >= 12 && this.qualidade < (this.reduzido ? 0.5 : 1)) {
        this.bons = 0;
        this.qualidade = Math.min(this.reduzido ? 0.5 : 1, this.qualidade * 1.06);
        this.stats.qualidade = +this.qualidade.toFixed(2);
      }
    }
  }
}
