// MOTOR DE FOGOS — canvas 2D próprio, sem biblioteca.
//
// - Partículas em arrays tipados (sem objeto por faísca → sem lixo pro GC)
// - Brilho: sprites de gradiente pré-desenhados por cor + 'lighter' (soma luz)
// - Rastro: a cada quadro "apaga" um pouco com 'destination-out' (o céu é CSS atrás)
// - DPR ≤ 2; teto de 2500 partículas; se o FPS cair, a qualidade desce sozinha
//   (menos partículas e depois DPR 1) — medido com rAF.
//
// Tipos de fogo: peonia, anel, coracao, salgueiro, glitter, crossette, foto
// (+ texto de partículas, ex.: "2027").

const MAX = 2500;

// [r, g, b]
export const CORES = {
  ouro: [255, 196, 92],
  rosa: [255, 94, 138],
  amarelo: [255, 217, 61],
  branco: [255, 246, 232],
  lilas: [196, 132, 255],
  ciano: [120, 224, 255],
  vermelho: [255, 72, 84],
  verde: [130, 255, 160],
  laranja: [255, 146, 48],
  prata: [226, 234, 255],
};
const NOMES = Object.keys(CORES);
const IDX = Object.fromEntries(NOMES.map((n, i) => [n, i]));

// tipos internos de partícula
const ESTRELA = 0, FAISCA = 1, TEXTO = 2, CROSSETTE = 3, SALGUEIRO = 4, GLITTER = 5;

const rnd = (a, b) => a + Math.random() * (b - a);
const escolha = (arr) => arr[Math.floor(Math.random() * arr.length)];

function criarSprite([r, g, b]) {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.12, `rgba(${Math.min(255, r + 60)},${Math.min(255, g + 60)},${Math.min(255, b + 60)},1)`);
  gr.addColorStop(0.28, `rgba(${r},${g},${b},0.85)`);
  gr.addColorStop(0.55, `rgba(${r},${g},${b},0.22)`);
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr;
  x.fillRect(0, 0, s, s);
  return c;
}

export class Fogos {
  constructor(canvas, { reduzido = false, aoExplodir = null, aoSubir = null, aoFoto = null } = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.reduzido = reduzido;
    this.aoExplodir = aoExplodir;
    this.aoSubir = aoSubir;
    this.aoFoto = aoFoto;
    this.sprites = NOMES.map((n) => criarSprite(CORES[n]));

    const F = () => new Float32Array(MAX);
    this.x = F(); this.y = F(); this.vx = F(); this.vy = F();
    this.age = F(); this.life = F(); this.drag = F(); this.grav = F();
    this.size = F(); this.tx = F(); this.ty = F(); this.aux = F();
    this.cor = new Uint8Array(MAX);
    this.tipo = new Uint8Array(MAX);
    this.n = 0;

    this.foguetes = [];
    this.fila = [];
    this.tempo = 0;
    this.rodando = false;
    this.ocioso = 0;
    this.flash = 0; this.flashX = 0; this.flashY = 0; this.flashCor = '255,220,170';

    // qualidade adaptativa
    this.qualidade = reduzido ? 0.5 : 1;
    this.dprMax = Math.min(2, window.devicePixelRatio || 1);
    this.amostras = [];
    this.ruins = 0; this.bons = 0;
    this.stats = { fps: 0, fpsMin: 999, qualidade: this.qualidade, particulas: 0, dpr: this.dprMax, quadros: 0 };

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
    this.stats.dpr = this.dpr;
  }

  get limite() { return Math.floor(MAX * this.qualidade); }

  // ------------------------------------------------------------ partículas
  nova(x, y, vx, vy, life, cor, size, tipo = ESTRELA, drag = 0.965, grav = 60) {
    if (this.n >= this.limite) return -1;
    const i = this.n++;
    this.x[i] = x; this.y[i] = y; this.vx[i] = vx; this.vy[i] = vy;
    this.age[i] = 0; this.life[i] = life; this.cor[i] = cor; this.size[i] = size;
    this.tipo[i] = tipo; this.drag[i] = drag; this.grav[i] = grav; this.aux[i] = 0;
    return i;
  }

  matar(i) {
    const j = --this.n;
    if (i === j) return;
    this.x[i] = this.x[j]; this.y[i] = this.y[j]; this.vx[i] = this.vx[j]; this.vy[i] = this.vy[j];
    this.age[i] = this.age[j]; this.life[i] = this.life[j]; this.cor[i] = this.cor[j];
    this.size[i] = this.size[j]; this.tipo[i] = this.tipo[j]; this.drag[i] = this.drag[j];
    this.grav[i] = this.grav[j]; this.tx[i] = this.tx[j]; this.ty[i] = this.ty[j]; this.aux[i] = this.aux[j];
  }

  qtd(n) { return Math.max(6, Math.round(n * this.qualidade * (this.reduzido ? 0.6 : 1))); }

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

  get ativo() { return this.n > 0 || this.foguetes.length > 0 || this.fila.length > 0; }

  // ------------------------------------------------------------ lançamento
  /** foguete de (x0, chão) até (x, y); explode com `tipo` e opções */
  lancar(x, y, tipo = 'peonia', o = {}) {
    const x0 = o.x0 ?? x + rnd(-40, 40);
    const T = o.duracao ?? rnd(0.9, 1.4);
    this.foguetes.push({ x0, y0: this.h + 10, x: x0, y: this.h + 10, xT: x, yT: y, t: 0, T, tipo, o, fase: rnd(0, 6) });
    this.aoSubir?.({ x: x / this.w });
    this.iniciar();
  }

  toque(x, y) {
    const tipo = escolha(['peonia', 'peonia', 'anel', 'coracao', 'glitter', 'crossette', 'salgueiro']);
    this.lancar(x, y, tipo, { duracao: 0.45, x0: x + rnd(-25, 25), escala: 0.85, cor: escolha(NOMES), longe: 0.1 });
  }

  // ------------------------------------------------------------ explosões
  explodir(x, y, tipo = 'peonia', o = {}) {
    const esc = o.escala ?? 1;
    const R = this.base * 0.36 * esc;
    const cor = IDX[o.cor] ?? IDX[escolha(NOMES)];
    const cor2 = IDX[o.cor2] ?? cor;
    const longe = o.longe ?? 0.3;
    const crep = { glitter: 1, crossette: 0.8, salgueiro: 0.6 }[tipo] ?? 0.35;

    switch (tipo) {
      case 'anel': this.anel(x, y, R, cor, cor2); break;
      case 'coracao': this.coracao(x, y, R, cor, cor2); break;
      case 'salgueiro': this.salgueiro(x, y, R, cor); break;
      case 'glitter': this.glitter(x, y, R, cor); break;
      case 'crossette': this.crossette(x, y, R, cor); break;
      case 'foto':
        this.peonia(x, y, R * 1.15, IDX.ouro, IDX.amarelo, 170);
        this.anel(x, y, R * 0.75, IDX.rosa, IDX.rosa);
        this.aoFoto?.(x, y, R);
        break;
      default: this.peonia(x, y, R, cor, cor2, 150);
    }

    if (!this.reduzido) {
      this.flash = Math.max(this.flash, Math.min(0.55, 0.16 + esc * 0.18));
      this.flashX = x; this.flashY = y;
      const [r, g, b] = CORES[NOMES[cor]];
      this.flashCor = `${(r + 255) >> 1},${(g + 230) >> 1},${(b + 200) >> 1}`;
      if (esc >= 1.25) this.tremer(esc);
    }
    this.aoExplodir?.({ x: x / this.w, y: y / this.h, tamanho: Math.min(1, 0.35 + esc * 0.4), longe, crepita: crep, tipo });
    this.iniciar();
  }

  /** velocidade inicial para a estrela parar a ~R px com esse arrasto */
  vel(R, drag) { return R * 60 * (1 - drag); }

  peonia(x, y, R, cor, cor2, N = 150) {
    const n = this.qtd(N);
    const drag = 0.962;
    const v = this.vel(R, drag);
    const life = rnd(1.15, 1.6);
    for (let k = 0; k < n; k++) {
      // ponto na esfera projetado → borda mais densa (parece 3D)
      const u = rnd(-1, 1), th = rnd(0, Math.PI * 2), r2 = Math.sqrt(1 - u * u);
      const s = v * rnd(0.92, 1.05);
      this.nova(x, y, Math.cos(th) * r2 * s, Math.sin(th) * r2 * s, life * rnd(0.85, 1.15), k & 1 ? cor : cor2, rnd(2.3, 3.1), ESTRELA, drag, 55);
    }
    // miolo (pistilo)
    const m = this.qtd(N * 0.25);
    for (let k = 0; k < m; k++) {
      const th = rnd(0, Math.PI * 2), s = v * 0.38 * rnd(0.8, 1.1);
      this.nova(x, y, Math.cos(th) * s, Math.sin(th) * s, life * 0.7, IDX.branco, 2.1, GLITTER, drag, 40);
    }
  }

  anel(x, y, R, cor, cor2) {
    const n = this.qtd(80);
    const drag = 0.963;
    const v = this.vel(R, drag);
    const incl = rnd(0.25, 0.95); // inclinação do anel (achatado)
    const giro = rnd(0, Math.PI);
    const cg = Math.cos(giro), sg = Math.sin(giro);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const ax = Math.cos(a), ay = Math.sin(a) * incl;
      const vx = (ax * cg - ay * sg) * v, vy = (ax * sg + ay * cg) * v;
      this.nova(x, y, vx, vy, rnd(1.2, 1.5), k % 3 ? cor : cor2, 2.8, ESTRELA, drag, 45);
    }
  }

  coracao(x, y, R, cor, cor2) {
    const n = this.qtd(110);
    const drag = 0.958;
    const v = this.vel(R * 0.95, drag);
    for (let k = 0; k < n; k++) {
      const t = (k / n) * Math.PI * 2;
      const hx = 16 * Math.sin(t) ** 3;
      const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      const j = rnd(0.97, 1.03);
      this.nova(x, y, (hx / 17) * v * j, (hy / 17) * v * j, rnd(1.5, 1.8), k % 4 ? cor : cor2, 3, ESTRELA, drag, 18);
    }
  }

  salgueiro(x, y, R, cor) {
    const n = this.qtd(95);
    const drag = 0.955;
    const v = this.vel(R * 0.9, drag);
    for (let k = 0; k < n; k++) {
      const u = rnd(-1, 1), th = rnd(0, Math.PI * 2), r2 = Math.sqrt(1 - u * u);
      const s = v * rnd(0.9, 1.05);
      this.nova(x, y, Math.cos(th) * r2 * s, Math.sin(th) * r2 * s - 20, rnd(2.8, 3.8), cor, 2.4, SALGUEIRO, drag, 95);
    }
  }

  glitter(x, y, R, cor) {
    const n = this.qtd(120);
    const drag = 0.962;
    const v = this.vel(R * 0.95, drag);
    for (let k = 0; k < n; k++) {
      const u = rnd(-1, 1), th = rnd(0, Math.PI * 2), r2 = Math.sqrt(1 - u * u);
      const s = v * rnd(0.85, 1.05);
      this.nova(x, y, Math.cos(th) * r2 * s, Math.sin(th) * r2 * s, rnd(1.6, 2.3), k % 3 ? IDX.prata : cor, 2.3, GLITTER, drag, 70);
    }
  }

  crossette(x, y, R, cor) {
    const n = Math.max(8, Math.round(12 * (this.reduzido ? 0.7 : 1)));
    const drag = 0.965;
    const v = this.vel(R * 0.55, drag);
    for (let k = 0; k < n; k++) {
      const th = (k / n) * Math.PI * 2 + rnd(-0.1, 0.1);
      const i = this.nova(x, y, Math.cos(th) * v, Math.sin(th) * v, rnd(0.55, 0.7), cor, 3.8, CROSSETTE, drag, 50);
      if (i >= 0) this.aux[i] = R; // raio usado na divisão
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
        rnd(0.8, 1.05), this.cor[i], 2.6, ESTRELA, drag, 70);
    }
    this.aoExplodir?.({ x: this.x[i] / this.w, tamanho: 0.05, longe: 0.5, crepita: 0.25, tipo: 'estalo' });
  }

  /** "2027" (ou qualquer texto) formado por partículas que voam do ponto (cx, cy) */
  texto(txt, cx, cy, { largura = this.w * 0.86, segurar = 3, pontos = 900, fonte = 'Caveat' } = {}) {
    const W = Math.round(Math.min(largura, 700));
    const off = document.createElement('canvas');
    let fs = Math.round(W / (txt.length * 0.5));
    off.width = W; off.height = Math.round(fs * 1.25);
    const c = off.getContext('2d', { willReadFrequently: true });
    c.font = `700 ${fs}px ${fonte}, Quicksand, sans-serif`;
    const mw = c.measureText(txt).width;
    if (mw > W * 0.96) { fs = Math.floor(fs * (W * 0.96) / mw); c.font = `700 ${fs}px ${fonte}, Quicksand, sans-serif`; }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#fff';
    c.fillText(txt, W / 2, off.height / 2);
    const dados = c.getImageData(0, 0, off.width, off.height).data;
    const pts = [];
    const passo = 3;
    for (let yy = 0; yy < off.height; yy += passo) {
      for (let xx = 0; xx < W; xx += passo) {
        if (dados[(yy * W + xx) * 4 + 3] > 140) pts.push(xx, yy);
      }
    }
    const total = pts.length / 2;
    const alvo = Math.min(total, Math.round(pontos * this.qualidade * (this.reduzido ? 0.6 : 1)));
    const pulo = total / alvo;
    const ox = cx - W / 2, oy = cy - off.height / 2;
    const fimSegurar = 1.5 + segurar;
    for (let k = 0; k < alvo; k++) {
      const p = Math.floor(k * pulo) * 2;
      const px = pts[p], py = pts[p + 1];
      const f = px / W; // degradê rosa → ouro → amarelo
      const cor = Math.random() < 0.12 ? IDX.branco : f < 0.33 ? IDX.rosa : f < 0.66 ? IDX.ouro : IDX.amarelo;
      const th = rnd(0, Math.PI * 2), s = rnd(120, 520);
      const i = this.nova(cx, cy, Math.cos(th) * s, Math.sin(th) * s, 99, cor, rnd(1.8, 2.3), TEXTO, 0.93, 0);
      if (i < 0) break;
      this.tx[i] = ox + px; this.ty[i] = oy + py; this.aux[i] = fimSegurar + rnd(0, 0.5);
    }
    this.iniciar();
  }

  tremer(esc) {
    const a = Math.min(7, 2 + esc * 2.5);
    this.cv.animate?.([
      { transform: 'translate(0,0)' },
      { transform: `translate(${a}px, ${-a}px)` },
      { transform: `translate(${-a * 0.7}px, ${a * 0.6}px)` },
      { transform: `translate(${a * 0.4}px, ${a * 0.3}px)` },
      { transform: 'translate(0,0)' },
    ], { duration: 220, easing: 'ease-out' });
  }

  limpar() {
    this.n = 0;
    this.foguetes.length = 0;
    this.fila.length = 0;
    this.ctx.clearRect(0, 0, this.w, this.h);
  }

  // ------------------------------------------------------------ quadro
  quadro(ts) {
    if (!this.rodando) return;
    let dt = (ts - this.ultimo) / 1000;
    this.ultimo = ts;
    this.medir(dt);
    if (dt > 0.05) dt = 0.05; // aba voltou do fundo: não teletransporta
    if (dt <= 0) dt = 1 / 60;
    this.tempo += dt;

    // agenda
    if (this.fila.length) {
      for (let k = this.fila.length - 1; k >= 0; k--) {
        const ev = this.fila[k];
        if (ev.t <= this.tempo) { this.fila.splice(k, 1); try { ev.fn(); } catch (e) { console.error(e); } }
      }
    }

    const c = this.ctx;
    const w = this.w, h = this.h;

    // rastro: apaga um pouco do quadro anterior
    c.globalCompositeOperation = 'destination-out';
    const apaga = this.reduzido ? 0.14 : 0.2;
    c.globalAlpha = 1;
    c.fillStyle = `rgba(0,0,0,${1 - Math.pow(1 - apaga, dt * 60)})`;
    c.fillRect(0, 0, w, h);

    c.globalCompositeOperation = 'lighter';

    // clarão no céu
    if (this.flash > 0.01) {
      const g = c.createRadialGradient(this.flashX, this.flashY, 0, this.flashX, this.flashY, Math.max(w, h) * 0.8);
      g.addColorStop(0, `rgba(${this.flashCor},${this.flash * 0.5})`);
      g.addColorStop(1, `rgba(${this.flashCor},0)`);
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      this.flash = Math.max(0, this.flash - dt * 2.8);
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
      // rastro de faísca
      const nf = this.qualidade > 0.6 ? 3 : 2;
      for (let q = 0; q < nf; q++) {
        this.nova(f.x + rnd(-1.5, 1.5), f.y + rnd(0, 4), rnd(-22, 22), rnd(30, 110), rnd(0.25, 0.6),
          Math.random() < 0.7 ? IDX.ouro : IDX.branco, rnd(1.6, 2.4), FAISCA, 0.94, 140);
      }
      c.globalAlpha = 1;
      c.drawImage(sp[IDX.branco], f.x - 5, f.y - 5, 10, 10);
      if (p >= 1) {
        this.foguetes.splice(k, 1);
        this.explodir(f.x, f.y, f.tipo, f.o);
      }
    }

    // partículas
    const X = this.x, Y = this.y, VX = this.vx, VY = this.vy, AGE = this.age, LIFE = this.life;
    const DR = this.drag, GR = this.grav, SZ = this.size, COR = this.cor, TP = this.tipo;
    const f60 = dt * 60;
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
          // estoura pra fora
          const k = 1 - (1 - DR[i]) * f60;
          VX[i] *= k; VY[i] *= k;
          X[i] += VX[i] * dt; Y[i] += VY[i] * dt;
        } else if (age < this.aux[i]) {
          // voa até a posição da letra e segura brilhando
          const k = Math.min(1, dt * (age < 1.1 ? 4.2 : 9));
          X[i] += (this.tx[i] - X[i]) * k;
          Y[i] += (this.ty[i] - Y[i]) * k;
        } else {
          // solta: cai com gravidade
          TP[i] = ESTRELA;
          VX[i] = rnd(-35, 35); VY[i] = rnd(-60, 10);
          GR[i] = 260; DR[i] = 0.985;
          LIFE[i] = age + rnd(1.4, 2.4);
        }
        a = age < 0.32 ? 0.35 : age < 1.1 ? 0.85 : 0.72 + 0.28 * Math.sin(age * 14 + i);
      } else {
        const k = 1 - (1 - DR[i]) * f60;
        VX[i] *= k; VY[i] *= k;
        VY[i] += GR[i] * dt;
        X[i] += VX[i] * dt; Y[i] += VY[i] * dt;
        const r = AGE[i] / LIFE[i];
        a = r < 0.6 ? 1 : 1 - (r - 0.6) / 0.4;
        if (tp === GLITTER && r > 0.35) a *= Math.random() < 0.45 ? 1.3 : 0.12; // pisca
        else if (tp === SALGUEIRO) {
          a *= 0.9;
          // brasa caindo atrás (o "chorão" dourado)
          if (Math.random() < 0.22 * this.qualidade) {
            this.nova(X[i], Y[i], VX[i] * 0.1, VY[i] * 0.1, rnd(0.5, 0.9), COR[i], 1.9, FAISCA, 0.95, 40);
          }
        } else if (tp === ESTRELA && r > 0.75 && Math.random() < 0.25) a *= 0.4; // cintila no fim
      }
      if (a > 0.02) {
        const s = SZ[i] * (tp === FAISCA ? 1 : 1.9);
        c.globalAlpha = a > 1 ? 1 : a;
        c.drawImage(sp[COR[i]], X[i] - s, Y[i] - s, s * 2, s * 2);
      }
      i++;
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';

    this.stats.particulas = this.n;

    if (!this.ativo && this.flash <= 0.01) {
      this.ocioso += dt;
      if (this.ocioso > 1.2) {
        c.clearRect(0, 0, w, h); // tira o "fantasma" de 1/255 que o destination-out deixa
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
    if (this.amostras.length < 30) return;
    const media = this.amostras.reduce((s, v) => s + v, 0) / this.amostras.length;
    this.amostras.length = 0;
    const fps = 1 / media;
    this.stats.fps = Math.round(fps);
    // só conta o mínimo quando há carga de verdade
    if (this.n > 150) this.stats.fpsMin = Math.min(this.stats.fpsMin, Math.round(fps));
    if (fps < 50 && this.n > 200) {
      this.bons = 0;
      if (++this.ruins >= 2) {
        this.ruins = 0;
        if (this.qualidade > 0.4) {
          this.qualidade = Math.max(0.35, this.qualidade * 0.78);
        } else if (this.dprMax > 1) {
          this.dprMax = 1;
          this.redimensionar();
        }
        this.stats.qualidade = +this.qualidade.toFixed(2);
      }
    } else if (fps > 57) {
      this.ruins = 0;
      if (++this.bons >= 6 && this.qualidade < (this.reduzido ? 0.5 : 1)) {
        this.bons = 0;
        this.qualidade = Math.min(this.reduzido ? 0.5 : 1, this.qualidade * 1.08);
        this.stats.qualidade = +this.qualidade.toFixed(2);
      }
    }
  }
}
