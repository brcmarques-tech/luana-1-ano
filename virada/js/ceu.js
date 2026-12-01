// CÉU ESTRELADO de fundo: estrelas fixas desenhadas UMA vez (canvas parado) +
// um canvas leve com estrelas piscando e faíscas subindo devagar.
// Para sozinho quando a aba some ou quando alguém chama pausar().

const rnd = (a, b) => a + Math.random() * (b - a);

export function criarCeu(fixo, vivo, { reduzido = false } = {}) {
  const cf = fixo.getContext('2d');
  const cv = vivo.getContext('2d');
  let w = 0, h = 0, dpr = 1;
  let pisca = [];
  let faiscas = [];
  let rodando = false;
  let pausado = false;
  let ultimo = 0;

  function desenharFixo() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = window.innerWidth; h = window.innerHeight;
    for (const c of [fixo, vivo]) {
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    }
    cf.setTransform(dpr, 0, 0, dpr, 0, 0);
    cv.setTransform(dpr, 0, 0, dpr, 0, 0);
    cf.clearRect(0, 0, w, h);
    const n = Math.round((w * h) / 1800);
    for (let i = 0; i < n; i++) {
      const y = Math.pow(Math.random(), 1.4) * h; // mais estrelas no alto
      const r = Math.random() < 0.08 ? rnd(1, 1.6) : rnd(0.3, 0.9);
      cf.globalAlpha = rnd(0.25, 0.9) * (1 - y / h * 0.6);
      cf.fillStyle = Math.random() < 0.15 ? '#ffe9b0' : Math.random() < 0.2 ? '#ffc6d9' : '#ffffff';
      cf.beginPath(); cf.arc(rnd(0, w), y, r, 0, Math.PI * 2); cf.fill();
    }
    cf.globalAlpha = 1;
    pisca = Array.from({ length: Math.round(n / 14) }, () => ({
      x: rnd(0, w), y: Math.pow(Math.random(), 1.3) * h * 0.85, r: rnd(0.8, 1.8), f: rnd(0.6, 2.2), ph: rnd(0, 6.3),
    }));
  }

  function novaFaisca() {
    return { x: rnd(0, w), y: h + rnd(0, 40), v: rnd(14, 38), vida: 0, max: rnd(5, 11), r: rnd(0.8, 1.9), osc: rnd(0, 6.3), cor: Math.random() < 0.6 ? '255,217,61' : '255,94,138' };
  }

  function quadro(ts) {
    if (!rodando) return;
    const dt = Math.min(0.05, (ts - ultimo) / 1000 || 0.016);
    ultimo = ts;
    cv.clearRect(0, 0, w, h);
    const t = ts / 1000;
    for (const s of pisca) {
      const a = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * s.f + s.ph));
      cv.globalAlpha = a;
      cv.fillStyle = '#fff';
      cv.fillRect(s.x - s.r / 2, s.y - s.r / 2, s.r, s.r);
    }
    if (!reduzido) {
      const alvo = Math.round(w / 9);
      while (faiscas.length < alvo) faiscas.push(novaFaisca());
      cv.globalCompositeOperation = 'lighter';
      for (let i = faiscas.length - 1; i >= 0; i--) {
        const f = faiscas[i];
        f.vida += dt;
        f.y -= f.v * dt;
        f.x += Math.sin(f.osc + f.vida * 1.3) * 8 * dt;
        const k = f.vida / f.max;
        if (k >= 1 || f.y < -10) { faiscas[i] = novaFaisca(); continue; }
        const a = Math.sin(k * Math.PI) * 0.8;
        cv.globalAlpha = a;
        cv.fillStyle = `rgb(${f.cor})`;
        cv.beginPath(); cv.arc(f.x, f.y, f.r, 0, Math.PI * 2); cv.fill();
        cv.globalAlpha = a * 0.25;
        cv.beginPath(); cv.arc(f.x, f.y, f.r * 3.2, 0, Math.PI * 2); cv.fill();
      }
      cv.globalCompositeOperation = 'source-over';
    }
    cv.globalAlpha = 1;
    requestAnimationFrame(quadro);
  }

  function ligar() {
    if (rodando || pausado || document.hidden) return;
    rodando = true;
    ultimo = performance.now();
    requestAnimationFrame(quadro);
  }

  desenharFixo();
  // espalha as faíscas já na primeira tela (não nascem todas no chão)
  faiscas = Array.from({ length: Math.round(w / 9) }, () => { const f = novaFaisca(); f.y = rnd(0, h); f.vida = rnd(0, f.max * 0.8); return f; });
  window.addEventListener('resize', desenharFixo);
  document.addEventListener('visibilitychange', () => { if (document.hidden) rodando = false; else ligar(); });
  ligar();

  return {
    pausar() { pausado = true; rodando = false; vivo.style.opacity = '0'; },
    retomar() { pausado = false; vivo.style.opacity = ''; ligar(); },
  };
}
