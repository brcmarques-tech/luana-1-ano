// CÉU DA NOITE de fundo (espera 23h → 00h e "Feliz 2027").
//
// - canvas FIXO (desenhado uma vez por tamanho de tela): estrelas, via láctea
//   suave e o CENÁRIO — cidade ao longe, a água e o morrinho com nós dois
//   sentados olhando o céu. O motor de fogos desenha o MESMO cenário por cima
//   (mesma semente), então a troca entre as telas não "pula".
// - canvas VIVO (leve, ~30 fps pra poupar bateria por 1 h): estrelas piscando,
//   vagalumes vagando perto do chão, lanternas de papel subindo devagar e, de
//   vez em quando, uma estrela cadente.
// A aurora é CSS (camadas desfocadas que só mexem transform — custo ~zero).
// Para sozinho quando a aba some ou quando alguém chama pausar().

const rnd = (a, b) => a + Math.random() * (b - a);

// ------------------------------------------------------------ cenário (compartilhado com fogos.js)
function semente(s) {
  return () => {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** linha d'água (y em px) para uma tela de altura h */
export const linhaAgua = (h) => Math.round(h * 0.872);

/**
 * Desenha o cenário em dois pedaços (pra água refletir os fogos no meio):
 *  'fundo'  → morros ao longe, cidade e água
 *  'frente' → morrinho escuro com o casal sentado
 */
export function desenharCenario(c, w, h, camada) {
  const r = semente(camada === 'fundo' ? 2027 : 1225);
  const hz = linhaAgua(h);
  if (camada === 'fundo') {
    // névoa quente no horizonte (luz da cidade)
    const nev = c.createLinearGradient(0, hz - 80, 0, hz);
    nev.addColorStop(0, 'rgba(255,120,150,0)');
    nev.addColorStop(1, 'rgba(255,140,120,0.12)');
    c.fillStyle = nev;
    c.fillRect(0, hz - 80, w, 80);
    // morros bem ao longe
    c.fillStyle = '#1c0e2e';
    c.beginPath();
    c.moveTo(0, hz);
    for (let x = 0; x <= w + 20; x += 10) c.lineTo(x, hz - 9 - 8 * Math.sin(x / 70) - 4 * Math.sin(x / 23 + 1));
    c.lineTo(w + 20, hz); c.closePath(); c.fill();
    // cidade (mais densa à direita)
    const janelas = [];
    let x = w * 0.36;
    while (x < w + 10) {
      const bw = 5 + r() * 11;
      const perto = (x - w * 0.36) / (w * 0.64);
      const bh = 5 + r() * (8 + perto * 24) + (r() < 0.08 ? 16 : 0);
      c.fillStyle = r() < 0.5 ? '#150a25' : '#190d2b';
      c.fillRect(x, hz - bh, bw, bh);
      for (let jy = hz - bh + 3; jy < hz - 2; jy += 4) {
        for (let jx = x + 1.5; jx < x + bw - 1.5; jx += 3) if (r() < 0.16) janelas.push(jx, jy);
      }
      x += bw + (r() < 0.25 ? r() * 6 : 0);
    }
    for (let k = 0; k < janelas.length; k += 2) {
      c.fillStyle = r() < 0.7 ? 'rgba(255,205,120,0.8)' : 'rgba(255,240,210,0.65)';
      c.fillRect(janelas[k], janelas[k + 1], 1.2, 1.2);
    }
    // água
    const ag = c.createLinearGradient(0, hz, 0, h);
    ag.addColorStop(0, '#140b27');
    ag.addColorStop(1, '#06030d');
    c.fillStyle = ag;
    c.fillRect(0, hz, w, h - hz);
    // reflexo das luzes da cidade (risquinhos tremidos)
    for (let k = 0; k < 70; k++) {
      const lx = w * 0.38 + r() * w * 0.62, ly = hz + 2 + Math.pow(r(), 1.6) * (h - hz) * 0.7;
      c.fillStyle = `rgba(255,200,130,${0.07 + r() * 0.14})`;
      c.fillRect(lx, ly, 2 + r() * 7, 1);
    }
    c.fillStyle = 'rgba(255,190,170,0.14)';
    c.fillRect(0, hz, w, 1);
    return;
  }
  // ---- frente: morrinho + nós dois
  const px = w * 0.27, py = h * 0.887; // topo do morro
  c.fillStyle = '#040108';
  c.beginPath();
  c.moveTo(-20, h * 0.95);
  c.bezierCurveTo(w * 0.05, h * 0.9, px - w * 0.12, py, px, py);
  c.bezierCurveTo(px + w * 0.16, py, w * 0.5, h * 0.93, w * 0.72, h + 4);
  c.lineTo(-20, h + 4); c.closePath(); c.fill();
  // capim na crista
  c.strokeStyle = '#040108'; c.lineWidth = 1;
  for (let k = 0; k < 80; k++) {
    const gx = -10 + r() * (w * 0.62);
    const gy = gx < px ? py + Math.pow((px - gx) / (px + 10), 1.7) * (h * 0.065)
      : py + Math.pow((gx - px) / (w * 0.45), 1.6) * (h * 0.11);
    c.beginPath(); c.moveTo(gx, gy + 3); c.lineTo(gx + (r() - 0.5) * 4, gy - 2 - r() * 5); c.stroke();
  }
  // o casal sentado (silhueta), ela encostada no ombro dele
  const s = Math.max(0.85, Math.min(1.3, w / 390));
  const cx = px - 2 * s, cy = py + 2;
  c.fillStyle = '#040108';
  // ele (esquerda)
  c.beginPath(); c.ellipse(cx - 7 * s, cy - 11 * s, 6.2 * s, 10.5 * s, -0.06, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.arc(cx - 7.8 * s, cy - 25.5 * s, 4.7 * s, 0, Math.PI * 2); c.fill();
  // ela (direita), cabeça inclinada pro ombro dele, cabelo solto
  c.beginPath(); c.ellipse(cx + 5 * s, cy - 9.5 * s, 5.3 * s, 9.2 * s, 0.1, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.arc(cx + 1.6 * s, cy - 21.8 * s, 4.3 * s, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.ellipse(cx + 4.4 * s, cy - 17 * s, 3.3 * s, 6.4 * s, 0.35, 0, Math.PI * 2); c.fill();
  // braço dele por trás dela
  c.lineWidth = 2.6 * s; c.lineCap = 'round'; c.strokeStyle = '#040108';
  c.beginPath(); c.moveTo(cx - 3 * s, cy - 18 * s); c.quadraticCurveTo(cx + 4 * s, cy - 20.5 * s, cx + 9 * s, cy - 14 * s); c.stroke();
}

// ------------------------------------------------------------ sprites
function spriteBrilho(r, g, b, tam = 48) {
  const c = document.createElement('canvas');
  c.width = c.height = tam;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(tam / 2, tam / 2, 0, tam / 2, tam / 2, tam / 2);
  gr.addColorStop(0, 'rgba(255,255,240,1)');
  gr.addColorStop(0.1, `rgba(${r},${g},${b},0.95)`);
  gr.addColorStop(0.3, `rgba(${r},${g},${b},0.3)`);
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr;
  x.fillRect(0, 0, tam, tam);
  return c;
}

function spriteLanterna() {
  const W = 40, H = 64;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  const halo = x.createRadialGradient(W / 2, H * 0.5, 2, W / 2, H * 0.5, W / 2);
  halo.addColorStop(0, 'rgba(255,170,80,0.42)');
  halo.addColorStop(1, 'rgba(255,140,60,0)');
  x.fillStyle = halo; x.fillRect(0, 0, W, H);
  const corpo = x.createLinearGradient(0, H * 0.3, 0, H * 0.72);
  corpo.addColorStop(0, '#ffb35c');
  corpo.addColorStop(0.7, '#ff7a3d');
  corpo.addColorStop(1, '#ffd27a');
  x.fillStyle = corpo;
  x.beginPath();
  x.moveTo(W * 0.31, H * 0.31);
  x.quadraticCurveTo(W * 0.5, H * 0.27, W * 0.69, H * 0.31);
  x.lineTo(W * 0.65, H * 0.69);
  x.quadraticCurveTo(W * 0.5, H * 0.72, W * 0.35, H * 0.69);
  x.closePath(); x.fill();
  const ch = x.createRadialGradient(W / 2, H * 0.69, 0, W / 2, H * 0.69, 5);
  ch.addColorStop(0, 'rgba(255,255,220,1)');
  ch.addColorStop(1, 'rgba(255,200,100,0)');
  x.fillStyle = ch; x.fillRect(W / 2 - 6, H * 0.69 - 6, 12, 12);
  return c;
}

// ------------------------------------------------------------ céu
export function criarCeu(fixo, vivo, { reduzido = false } = {}) {
  const cf = fixo.getContext('2d');
  const cv = vivo.getContext('2d');
  let w = 0, h = 0, dpr = 1;
  let pisca = [];
  let vagalumes = [];
  let lanternas = [];
  let cadente = null;
  let proxCadente = 0;
  let rodando = false;
  let pausado = false;
  let ultimo = 0;
  let acum = 0;
  const brilhoVaga = spriteBrilho(255, 214, 110);
  const brilhoRosa = spriteBrilho(255, 120, 160);
  const lanterna = spriteLanterna();

  function desenharFixo() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = window.innerWidth; h = window.innerHeight;
    fixo.width = Math.round(w * dpr); fixo.height = Math.round(h * dpr);
    // o vivo só tem pontinhos: DPR 1,5 basta (menos pixels por 1 h)
    const dv = Math.min(dpr, 1.5);
    vivo.width = Math.round(w * dv); vivo.height = Math.round(h * dv);
    cf.setTransform(dpr, 0, 0, dpr, 0, 0);
    cv.setTransform(dv, 0, 0, dv, 0, 0);
    cf.clearRect(0, 0, w, h);
    const hz = linhaAgua(h);

    // via láctea: faixa diagonal bem suave
    cf.save();
    cf.translate(w * 0.5, h * 0.3);
    cf.rotate(-0.55);
    const via = cf.createLinearGradient(0, -80, 0, 80);
    via.addColorStop(0, 'rgba(200,170,255,0)');
    via.addColorStop(0.5, 'rgba(215,190,255,0.08)');
    via.addColorStop(1, 'rgba(200,170,255,0)');
    cf.fillStyle = via;
    cf.fillRect(-w * 1.3, -80, w * 2.6, 160);
    cf.restore();

    const n = Math.round((w * hz) / 1400);
    for (let i = 0; i < n; i++) {
      const y = Math.pow(Math.random(), 1.35) * hz;
      const r = Math.random() < 0.06 ? rnd(0.9, 1.4) : rnd(0.25, 0.8);
      cf.globalAlpha = rnd(0.3, 0.95) * (1 - (y / hz) * 0.65);
      cf.fillStyle = Math.random() < 0.15 ? '#ffe9b0' : Math.random() < 0.2 ? '#ffd0e0' : Math.random() < 0.2 ? '#cfe0ff' : '#ffffff';
      cf.beginPath(); cf.arc(rnd(0, w), y, r, 0, Math.PI * 2); cf.fill();
    }
    cf.globalAlpha = 1;
    desenharCenario(cf, w, h, 'fundo');
    desenharCenario(cf, w, h, 'frente');

    pisca = Array.from({ length: Math.round(n / 12) }, () => ({
      x: rnd(0, w), y: Math.pow(Math.random(), 1.3) * hz * 0.9, r: rnd(0.9, 1.9), f: rnd(0.4, 1.6), ph: rnd(0, 6.3),
    }));
    vagalumes = Array.from({ length: reduzido ? 10 : Math.round(Math.min(30, w / 13)) }, novoVagalume);
  }

  function novoVagalume() {
    const hz = linhaAgua(h);
    return {
      x: rnd(0, w), y: rnd(hz - h * 0.26, h - 10),
      ph: rnd(0, 100), vel: rnd(6, 15), f: rnd(0.25, 0.7), fase: rnd(0, 6.3),
      rosa: Math.random() < 0.18, tam: rnd(7, 12),
    };
  }

  function novaLanterna(espalhar = false) {
    const hz = linhaAgua(h);
    const longe = Math.random();
    return {
      x: rnd(w * 0.05, w * 0.95), y: espalhar ? rnd(h * 0.3, hz) : hz + rnd(0, 20),
      v: 6 + (1 - longe) * 8, esc: 0.3 + (1 - longe) * 0.38, ph: rnd(0, 6.3), a: 0, vida: espalhar ? 5 : 0,
    };
  }

  function quadro(ts) {
    if (!rodando) return;
    requestAnimationFrame(quadro);
    // ~30 fps: céu calmo não precisa de 60 (bateria por 1 h)
    acum += ts - ultimo;
    ultimo = ts;
    if (acum < 31) return;
    const dt = Math.min(0.1, acum / 1000);
    acum = 0;
    cv.clearRect(0, 0, w, h);
    const t = ts / 1000;
    const hz = linhaAgua(h);

    cv.fillStyle = '#fff';
    for (const s of pisca) {
      cv.globalAlpha = 0.2 + 0.8 * Math.pow(0.5 + 0.5 * Math.sin(t * s.f + s.ph), 2);
      cv.fillRect(s.x - s.r / 2, s.y - s.r / 2, s.r, s.r);
    }

    cv.globalCompositeOperation = 'lighter';
    // vagalumes: vagam num "vento" suave e acendem/apagam devagar
    for (const v of vagalumes) {
      if (!reduzido) {
        v.ph += dt * 0.25;
        v.x += Math.cos(v.ph * 1.7 + v.fase) * v.vel * dt;
        v.y += Math.sin(v.ph * 1.3 + v.fase * 2) * v.vel * 0.6 * dt;
        if (v.x < -20) v.x = w + 20; else if (v.x > w + 20) v.x = -20;
        if (v.y < hz - h * 0.3) v.y += 0.6; else if (v.y > h - 6) v.y -= 0.6;
      }
      const a = Math.max(0, Math.sin(t * v.f + v.fase)) ** 3;
      if (a < 0.02) continue;
      cv.globalAlpha = a * 0.9;
      const s = v.tam * (0.7 + a * 0.3);
      cv.drawImage(v.rosa ? brilhoRosa : brilhoVaga, v.x - s / 2, v.y - s / 2, s, s);
    }

    if (!reduzido) {
      // lanternas de papel: poucas, subindo devagar e balançando
      const alvo = w > 500 ? 6 : 4;
      if (lanternas.length < alvo && Math.random() < dt * 0.1) lanternas.push(novaLanterna());
      for (let i = lanternas.length - 1; i >= 0; i--) {
        const L = lanternas[i];
        L.vida += dt;
        L.y -= L.v * dt;
        L.x += Math.sin(t * 0.4 + L.ph) * 4 * dt;
        L.a = Math.min(1, L.vida / 4) * Math.min(1, (L.y - h * 0.04) / (h * 0.3));
        if (L.a <= 0 && L.vida > 5) { lanternas.splice(i, 1); continue; }
        const tre = 0.85 + 0.15 * Math.sin(t * 7 + L.ph) * Math.sin(t * 3.1 + L.ph);
        cv.globalAlpha = Math.max(0, L.a) * tre * 0.9;
        const lw = 40 * L.esc, lh = 64 * L.esc;
        cv.drawImage(lanterna, L.x - lw / 2, L.y - lh / 2, lw, lh);
      }

      // estrela cadente a cada 25–60 s
      if (!cadente && t > proxCadente) {
        if (proxCadente) {
          cadente = { x: rnd(w * 0.3, w * 1.05), y: rnd(h * 0.04, h * 0.28), vx: -rnd(260, 400), vy: rnd(100, 170), vida: 0, max: rnd(0.7, 1.1) };
        }
        proxCadente = t + rnd(25, 60);
      }
      if (cadente) {
        const c = cadente;
        c.vida += dt;
        c.x += c.vx * dt; c.y += c.vy * dt;
        const k = c.vida / c.max;
        if (k >= 1) cadente = null;
        else {
          const a = Math.sin(k * Math.PI);
          const g = cv.createLinearGradient(c.x, c.y, c.x - c.vx * 0.22, c.y - c.vy * 0.22);
          g.addColorStop(0, `rgba(255,250,235,${0.9 * a})`);
          g.addColorStop(1, 'rgba(255,220,200,0)');
          cv.globalAlpha = 1;
          cv.strokeStyle = g; cv.lineWidth = 1.6; cv.lineCap = 'round';
          cv.beginPath(); cv.moveTo(c.x, c.y); cv.lineTo(c.x - c.vx * 0.22, c.y - c.vy * 0.22); cv.stroke();
          cv.globalAlpha = a;
          cv.drawImage(brilhoVaga, c.x - 5, c.y - 5, 10, 10);
        }
      }
    }
    cv.globalCompositeOperation = 'source-over';
    cv.globalAlpha = 1;
  }

  function ligar() {
    if (rodando || pausado || document.hidden) return;
    rodando = true;
    ultimo = performance.now();
    acum = 40;
    requestAnimationFrame(quadro);
  }

  desenharFixo();
  if (!reduzido) lanternas = [novaLanterna(true), novaLanterna(true)];
  let tRes = 0;
  window.addEventListener('resize', () => { clearTimeout(tRes); tRes = setTimeout(desenharFixo, 120); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) rodando = false; else ligar(); });
  ligar();

  return {
    pausar() { pausado = true; rodando = false; vivo.style.opacity = '0'; },
    retomar() { pausado = false; vivo.style.opacity = ''; ligar(); },
  };
}
