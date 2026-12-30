// Apresentação do app 2.0 — roda UMA vez por aparelho, na primeira vez que o
// 2.0 aparece (vindo do "abrir o nosso app 💛" da virada, ?site=1, ou abrindo o
// app depois). Chamada pelo fim de iniciar() em js/app-tabs.js, então nunca
// roda antes do lançamento.
//
// Roteiro (~23 s; toque em qualquer lugar avança, "pular ›" encerra):
//   1. tela escura → "Luana 💛" se forma de partículas douradas; "o seu app, versão 2.0"
//   2. "fiz cada pedacinho disso pensando em você 💛"
//   3. a barra de abas de verdade sobe do rodapé e cada aba acende num holofote
//      (recorte escuro em volta da aba real) com uma frase curta
//   4. "feliz 2027, meu amor. é tudo seu 💛" → o app fica livre
// Termina na Conversa quando vem da virada (é pra lá que o botão leva: o ano
// novo continua na nossa conversa) e no Início quando ela abriu o app normal.
//
// Aberto direto numa aba (?aba= da notificação): não atrapalha — espera ela
// voltar pro Início e roda lá.
// Teste só em localhost: ?lancamento=ja&apresenta=1 força rodar de novo. Na prévia
// do Bruno (js/previa.js; o app só abriu porque o servidor confirmou) ?apresenta=1
// também força — é o que o "abrir o nosso app 💛" da virada manda na prévia.
// Sons (CC0): brilho.mp3 = "Wind Chime (G-003)" GnoteSoundz (freesound 169855);
// subida.mp3 = "Swipe Whoosh" qubodup (freesound 60007), o mesmo da virada.

import { mudo } from './som.js';

const KEY = 'nos.apresentou_2_0';
const LOGO = 'Luana';
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const calma = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fraco = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 2;
const root = document.documentElement;

const ABAS = [
  ['conversa', 'Conversa', 'aqui é onde eu te falo tudo, a qualquer\u00a0hora'],
  ['mapa', 'Mapa', 'cada lugar que a gente for, guardado com foto'],
  ['linha', 'Linha do tempo', 'todos os nossos meses, desde o primeiro'],
  ['mais', 'Mais', 'e mais: cartas, lembranças, jogos… explora sem pressa'],
];

const jaFoi = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };
const marcar = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* nada */ } };

let rodando = false;

/** gancho do app-tabs: decide se (e quando) a apresentação roda. */
export function apresentar({ go, pedida = null, viaVirada = false } = {}) {
  const previa = (() => { try { return !LOCAL && !!localStorage.getItem('nos.previa'); } catch { return false; } })();
  const forcar = (LOCAL || previa) && new URLSearchParams(location.search).get('apresenta') === '1';
  if (forcar && previa) { // recarregar não repete
    const p = new URLSearchParams(location.search);
    p.delete('apresenta');
    const q = p.toString();
    history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash);
  }
  if (!forcar && jaFoi()) return;
  const noInicio = () => !root.classList.contains('tab-on');
  if (forcar || viaVirada || (!pedida && noInicio())) {
    // só 1 vez (pedido do Bruno): conta como vista assim que começa (rodar marca), mesmo se fechar/recarregar no meio
    rodar({ go, destino: viaVirada ? 'conversa' : 'inicio', contar: !forcar });
    return;
  }
  // abriu direto numa aba: fica pra quando ela voltar pro Início
  const mo = new MutationObserver(() => {
    if (!noInicio() || jaFoi()) return;
    mo.disconnect();
    rodar({ go, destino: 'inicio', contar: true });
  });
  mo.observe(root, { attributes: true, attributeFilter: ['class'] });
}

// ===== utilidades =====

const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
const carregarCss = () => new Promise((resolve) => {
  if (document.querySelector('link[data-apresenta]')) { resolve(); return; }
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../css/apresenta-2-0.css?v=1', import.meta.url).href;
  l.dataset.apresenta = '1';
  l.onload = l.onerror = () => resolve();
  document.head.appendChild(l);
  setTimeout(resolve, 2500);
});
// O site recarrega sozinho quando o service worker troca (js/main.js, 'controllerchange'):
// na 1ª visita do aparelho e a cada versão nova do sw.js. Se a apresentação começasse
// antes disso, a recarga cortava ela no 1º segundo e — já contada como vista — ela nunca
// mais aparecia. Então espera o SW assentar (a tela já está coberta); se a recarga vier,
// a apresentação começa do zero na página nova.
const swAssentado = async () => {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  const troca = (ms) => new Promise((r) => {
    const t = setTimeout(r, ms);
    sw.addEventListener('controllerchange', () => { clearTimeout(t); setTimeout(r, 3000); }, { once: true }); // a recarga vem em seguida
  });
  const prazo = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
  try {
    if (!sw.controller) { await troca(4000); return; } // 1ª visita: o SW instala e recarrega
    const reg = await prazo(sw.getRegistration('/'), 1500);
    if (!reg) return;
    if (!reg.installing && !reg.waiting) await prazo(reg.update().catch(() => {}), 3500); // tem versão nova do sw.js?
    if (reg.installing || reg.waiting) await troca(6000);
  } catch { /* sem SW: segue */ }
};
const fontes = () => Promise.race([
  Promise.all([document.fonts?.load('700 100px Caveat'), document.fonts?.load('600 16px Quicksand')]).catch(() => {}),
  new Promise((r) => setTimeout(r, 1500)),
]);
const somDe = (arq, vol) => {
  try {
    const a = new Audio(new URL('../assets/apresenta/' + arq, import.meta.url).href);
    a.preload = 'auto';
    a.volume = vol;
    a.nosVol = vol;
    return a;
  } catch { return null; }
};
// iPhone: o volume de <audio> é só leitura (fica 1) — o 0,35 da subida viraria 1.
// Lá o ganho vai pelo Web Audio, ligado só se o contexto já rodar (destravado num
// toque); se não rodar, toca direto (alto, mas nunca mudo).
const VOL_FIXO = (() => {
  try { const a = new Audio(); a.volume = 0.5; return a.volume !== 0.5; } catch { return false; }
})();
let ac = null;
if (VOL_FIXO) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const destravar = () => { try { ac ||= new AC(); ac.resume().catch(() => {}); } catch { /* sem Web Audio */ } };
  if (AC) ['pointerdown', 'touchend'].forEach((ev) => addEventListener(ev, destravar, { once: true, capture: true, passive: true }));
}
const ganho = (a) => {
  if (!VOL_FIXO || a.nosGanho || ac?.state !== 'running' || !(a.nosVol < 1)) return;
  try {
    const g = ac.createGain();
    g.gain.value = a.nosVol;
    ac.createMediaElementSource(a).connect(g).connect(ac.destination);
    a.nosGanho = true;
  } catch { /* fica no volume cheio */ }
};
// só toca se o áudio já está liberado (ela tocou no botão) e o app não está no mudo
const tocar = (a) => {
  if (!a || mudo()) return;
  ganho(a);
  try { a.currentTime = 0; a.play().catch(() => {}); } catch { /* nada */ }
};
const coracao = (c, x, y, s) => {
  // coração de bézier, centro em (x, y), largura s
  const w = s / 2;
  c.beginPath();
  c.moveTo(x, y + s * 0.42);
  c.bezierCurveTo(x - w * 0.2, y + s * 0.3, x - w * 1.02, y + s * 0.02, x - w * 0.98, y - s * 0.17);
  c.bezierCurveTo(x - w * 0.94, y - s * 0.43, x - w * 0.36, y - s * 0.5, x, y - s * 0.2);
  c.bezierCurveTo(x + w * 0.36, y - s * 0.5, x + w * 0.94, y - s * 0.43, x + w * 0.98, y - s * 0.17);
  c.bezierCurveTo(x + w * 1.02, y + s * 0.02, x + w * 0.2, y + s * 0.3, x, y + s * 0.42);
  c.closePath();
};
const sprite = (cor, r) => {
  const c = document.createElement('canvas');
  c.width = c.height = r * 2;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, '#fff');
  gr.addColorStop(0.22, cor);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, r * 2, r * 2);
  return c;
};
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// ===== partículas: "Nós 💛" de faíscas douradas, e a chuva do final =====

function criarCeu(canvas, nitido) {
  const W = innerWidth;
  const H = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, fraco ? 1.5 : 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // desenho-alvo: texto no vermelho, coração no verde (pra saber a cor de cada ponto)
  // o nome dela (pedido do Bruno: o app é pra ela), encolhendo até caber
  let fs = Math.round(Math.min(W * 0.3, H * 0.16, 150));
  const medir = (c) => { c.font = `700 ${fs}px Caveat, cursive`; return c.measureText(LOGO).width + fs * 0.16 + fs * 0.62; };
  const off = document.createElement('canvas');
  off.width = W;
  off.height = H;
  const o = off.getContext('2d', { willReadFrequently: true });
  while (medir(o) > W * 0.84 && fs > 40) fs -= 4;
  const hs = fs * 0.62;
  o.textBaseline = 'middle';
  const tw = o.measureText(LOGO).width;
  const gap = fs * 0.16;
  const x0 = (W - (tw + gap + hs)) / 2;
  const cy = Math.round(H * 0.4);
  const hx = x0 + tw + gap + hs / 2;
  const hy = cy + fs * 0.04;
  o.fillStyle = '#f00';
  o.fillText(LOGO, x0, cy);
  o.fillStyle = '#0f0';
  coracao(o, hx, hy, hs);
  o.fill();
  const px = o.getImageData(0, 0, W, H).data;
  let cheios = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] > 128) cheios++;
  const N = fraco ? 520 : 820;
  const passo = Math.max(2, Math.sqrt(cheios / N));
  const alvos = [];
  for (let y = 0; y < H; y += passo) {
    for (let x = 0; x < W; x += passo) {
      const xx = Math.min(W - 1, Math.round(x + (Math.random() - 0.5) * passo * 0.6));
      const yy = Math.min(H - 1, Math.round(y + (Math.random() - 0.5) * passo * 0.6));
      const i = (yy * W + xx) * 4;
      if (px[i + 3] > 128) alvos.push([xx, yy, px[i + 1] > px[i] ? 1 : 0]);
    }
  }

  // o logo nítido, pra onde as faíscas se dissolvem (mesmas coordenadas)
  nitido.width = canvas.width;
  nitido.height = canvas.height;
  const n = nitido.getContext('2d');
  n.setTransform(dpr, 0, 0, dpr, 0, 0);
  n.font = o.font;
  n.textBaseline = 'middle';
  const gr = n.createLinearGradient(0, cy - fs / 2, 0, cy + fs / 2);
  gr.addColorStop(0, '#fff3b0');
  gr.addColorStop(1, '#ffd93d');
  n.shadowColor = 'rgba(255, 217, 61, 0.55)';
  n.shadowBlur = 22;
  n.fillStyle = gr;
  n.fillText(LOGO, x0, cy);
  n.shadowColor = 'rgba(255, 94, 138, 0.7)';
  n.fillStyle = '#ff5e8a';
  coracao(n, hx, hy, hs);
  n.fill();

  const ouro = sprite('rgba(255, 210, 90, 0.9)', 8);
  const rosa = sprite('rgba(255, 110, 150, 0.9)', 8);

  // cada faísca vem de cima/dos lados (o resto dos fogos) numa curva até o alvo
  const ps = alvos.map(([tx, ty, h]) => {
    const ang = Math.random() * Math.PI * 2;
    const raio = Math.max(W, H) * (0.55 + Math.random() * 0.5);
    const sx = W / 2 + Math.cos(ang) * raio;
    const sy = H * 0.25 + Math.sin(ang) * raio * 0.8;
    return {
      sx, sy, tx, ty, h,
      cx: (sx + tx) / 2 + (Math.random() - 0.5) * W * 0.6,
      cy: (sy + ty) / 2 - Math.random() * H * 0.3,
      d: Math.random() * 0.9,
      dur: 1.3 + Math.random() * 0.9,
      r: 2.4 + Math.random() * 2.2,
      f: Math.random() * 6.28,
      w: 2 + Math.random() * 4,
    };
  });

  let chuva = [];
  let t0 = 0;
  let raf = 0;
  let vivo = false;
  let ultimo = 0;
  const quadros = []; // ms entre quadros (medição de fps)

  const desenhar = (now) => {
    if (!vivo) return;
    raf = requestAnimationFrame(desenhar);
    if (ultimo) quadros.push(now - ultimo);
    ultimo = now;
    const t = (now - t0) / 1000;
    ctx.clearRect(0, 0, W, H);
    // depois de formado, o logo nítido (outro canvas, opacidade no CSS) aparece e as faíscas viram brilho
    const nit = Math.max(0, Math.min(1, (t - 2.5) / 0.9));
    ctx.globalCompositeOperation = 'lighter';
    if (!calma) {
      const brilho = 1 - nit * 0.7;
      for (const p of ps) {
        const k = (t - p.d) / p.dur;
        if (k <= 0) continue;
        let x;
        let y;
        let a;
        if (k < 1) {
          const e = ease(k);
          const u = 1 - e;
          x = u * u * p.sx + 2 * u * e * p.cx + e * e * p.tx;
          y = u * u * p.sy + 2 * u * e * p.cy + e * e * p.ty;
          a = Math.min(1, k * 3);
        } else {
          x = p.tx + Math.sin(t * 1.3 + p.f) * 0.6;
          y = p.ty + Math.cos(t * 1.1 + p.f) * 0.6;
          a = 0.65 + 0.35 * Math.sin(t * p.w + p.f);
        }
        ctx.globalAlpha = a * brilho;
        const r = p.r;
        ctx.drawImage(p.h ? rosa : ouro, x - r, y - r, r * 2, r * 2);
      }
    }
    // chuva dourada do final
    if (chuva.length) {
      ctx.globalAlpha = 1;
      const vivos = [];
      for (const c of chuva) {
        const k = (now - c.t0) / 1000;
        if (k > c.vida) continue;
        vivos.push(c);
        const x = c.x + c.vx * k;
        const y = c.y + c.vy * k + 70 * k * k;
        ctx.globalAlpha = Math.max(0, 1 - k / c.vida);
        ctx.drawImage(c.h ? rosa : ouro, x - c.r, y - c.r, c.r * 2, c.r * 2);
      }
      chuva = vivos;
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  };

  return {
    baseLogo: cy + Math.max(fs * 0.48, hs * 0.5),
    quadros,
    comecar() {
      vivo = !calma;
      t0 = performance.now();
      ultimo = 0;
      raf = requestAnimationFrame(desenhar);
      if (ps.length) setTimeout(() => nitido.classList.add('ap-ve'), calma ? 50 : 2500);
    },
    // só a chuva (o logo já saiu)
    soChuva() { ps.length = 0; nitido.classList.remove('ap-ve'); },
    explodir(x, y) {
      if (calma) return;
      const qtd = fraco ? 90 : 150;
      const agora = performance.now();
      for (let i = 0; i < qtd; i++) {
        const ang = Math.random() * Math.PI * 2;
        const v = 60 + Math.random() * 220;
        chuva.push({ x, y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v - 60, r: 2 + Math.random() * 2.5, h: Math.random() < 0.35, vida: 1.4 + Math.random() * 1.2, t0: agora + Math.random() * 150 });
      }
      if (!vivo) { vivo = true; ultimo = 0; raf = requestAnimationFrame(desenhar); }
    },
    parar() { vivo = false; cancelAnimationFrame(raf); ctx.clearRect(0, 0, W, H); },
  };
}

// ===== a apresentação =====

async function rodar({ go, destino, contar = false }) {
  if (rodando) return;
  rodando = true;

  // cobre já (antes do CSS) pra não piscar o app por baixo
  const ap = el('div', 'ap ap-escuro');
  ap.style.cssText = 'position:fixed;inset:0;z-index:10200;background:#1a0a2e';
  ap.setAttribute('role', 'dialog');
  ap.setAttribute('aria-modal', 'true');
  ap.setAttribute('aria-label', 'Apresentação do nosso app 2.0');
  document.body.appendChild(ap);
  root.classList.add('ap-on', 'ap-barra-fora');

  const brilho = somDe('brilho.mp3', 0.9);
  const subida = somDe('subida.mp3', 0.35);
  await Promise.all([carregarCss(), fontes(), swAssentado()]);
  if (contar) marcar();

  ap.style.cssText = '';
  const fundo = el('div', 'ap-fundo');
  const logo = el('div', 'ap-logo');
  const canvas = el('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const nitido = el('canvas', 'ap-nitido');
  nitido.setAttribute('aria-hidden', 'true');
  const versao = el('div', 'ap-versao', 'o seu app, versão 2.0');
  logo.append(nitido, canvas, versao);
  const frase = el('p', 'ap-frase');
  frase.setAttribute('aria-live', 'polite');
  const legenda = el('div', 'ap-legenda', '<b></b><span></span>');
  legenda.setAttribute('aria-live', 'polite');
  const toque = el('div', 'ap-toque', 'toque pra avançar');
  const pular = el('button', 'ap-pular', 'pular ›');
  pular.type = 'button';
  ap.append(fundo, logo, frase, legenda, toque, pular);
  const holofote = el('div', 'ap-holofote');
  document.body.appendChild(holofote);

  const ceu = criarCeu(canvas, nitido);
  versao.style.top = Math.round(ceu.baseLogo + 6) + 'px';
  window.__apresenta = { quadros: ceu.quadros, cena: 0, fim: false };

  // ---- relógio que anda só com a tela visível; o toque adianta ----
  let fim = false;
  let adiantar = null;
  const espera = (ms) => new Promise((resolve) => {
    let t = 0;
    let antes = performance.now();
    let id = 0;
    const pronto = () => { cancelAnimationFrame(id); adiantar = null; resolve(); };
    adiantar = pronto;
    const tick = (now) => {
      t += Math.min(100, now - antes);
      antes = now;
      if (fim || t >= ms) pronto(); else id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
  });
  let ultimoToque = 0;
  const avancar = () => {
    const agora = performance.now();
    if (agora - ultimoToque < 350) return;
    ultimoToque = agora;
    adiantar?.();
  };
  const encerrarJa = () => { fim = true; adiantar?.(); };
  ap.addEventListener('click', (e) => { if (e.target !== pular) avancar(); });
  pular.addEventListener('click', (e) => { e.stopPropagation(); encerrarJa(); });
  const teclas = (e) => {
    if (e.key === 'Escape') encerrarJa();
    else if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { if (e.target !== pular) avancar(); }
    else return;
    e.preventDefault();
    e.stopPropagation(); // o Esc do app-tabs voltaria pro Início
  };
  addEventListener('keydown', teclas, true);

  // ---- holofote em volta de um retângulo da tela ----
  const barra = document.getElementById('app-tabbar');
  let alvo = null;
  const posicionar = () => {
    if (!alvo) return;
    let r;
    if (alvo === 'barra') {
      const h = barra ? barra.offsetHeight : 58;
      r = { left: 6, top: innerHeight - h + 2, width: innerWidth - 12, height: h - 4 };
    } else {
      const a = barra?.querySelector(`[data-tab="${alvo}"]`);
      if (!a) return;
      const b = a.getBoundingClientRect();
      r = { left: b.left - 2, top: b.top + 3, width: b.width + 4, height: b.height - 6 };
      const lg = legenda.getBoundingClientRect();
      legenda.style.setProperty('--ap-seta', Math.max(22, Math.min(lg.width - 22, b.left + b.width / 2 - lg.left)) + 'px');
    }
    holofote.style.width = r.width + 'px';
    holofote.style.height = r.height + 'px';
    holofote.style.transform = `translate(${r.left}px, ${r.top}px)`;
  };
  addEventListener('resize', posicionar);

  const mostrarFrase = (txt, cls = '') => {
    frase.className = 'ap-frase ' + cls;
    frase.innerHTML = txt.split(' ').map((p, i) => `<span class="ap-palavra" style="--d:${(i * 0.12).toFixed(2)}s">${p}</span>`).join(' ');
    void frase.offsetWidth;
    frase.classList.add('ap-ve');
  };

  try {
    // 1. faíscas formam "Nós 💛" e aparece "versão 2.0"
    window.__apresenta.cena = 1;
    ceu.comecar();
    setTimeout(() => tocar(brilho), calma ? 0 : 350);
    setTimeout(() => { if (!fim) toque.classList.add('ap-ve'); }, 2600);
    await espera(calma ? 1400 : 3000);
    if (fim) return;
    versao.classList.add('ap-ve');
    await espera(1700);
    if (fim) return;

    // 2. de quem e pra quem
    window.__apresenta.cena = 2;
    logo.classList.add('ap-sobe');
    mostrarFrase('fiz cada pedacinho disso pensando em você 💛');
    await espera(3600);
    if (fim) return;

    // 3. a barra de verdade sobe e cada aba acende
    window.__apresenta.cena = 3;
    marcar(); // já viu o principal: não repete se fechar daqui pra frente
    frase.classList.remove('ap-ve');
    logo.classList.add('ap-sai');
    toque.classList.remove('ap-ve');
    setTimeout(() => ceu.parar(), 650);
    ap.classList.remove('ap-escuro');
    legenda.style.setProperty('--ap-barra', (barra?.offsetHeight || 58) + 'px');
    alvo = 'barra';
    posicionar();
    holofote.classList.add('ap-ve');
    root.classList.remove('ap-barra-fora');
    tocar(subida);
    await espera(1300);
    if (fim) return;
    let antes = null;
    for (const [aba, nome, texto] of ABAS) {
      antes?.classList.remove('ap-acesa');
      const link = barra?.querySelector(`[data-tab="${aba}"]`);
      link?.classList.add('ap-acesa');
      antes = link;
      const trocar = () => {
        legenda.querySelector('b').textContent = nome;
        legenda.querySelector('span').textContent = texto;
        alvo = aba;
        posicionar();
        legenda.classList.add('ap-ve');
      };
      if (legenda.classList.contains('ap-ve')) {
        legenda.classList.remove('ap-ve');
        alvo = aba;
        posicionar();
        setTimeout(trocar, 220);
      } else trocar();
      await espera(2700);
      if (fim) return;
    }
    antes?.classList.remove('ap-acesa');

    // 4. bem-vinda
    window.__apresenta.cena = 4;
    legenda.classList.remove('ap-ve');
    holofote.classList.remove('ap-ve');
    ap.classList.add('ap-escuro');
    logo.style.transition = 'opacity 0.6s ease';
    logo.classList.remove('ap-sai', 'ap-sobe');
    versao.remove();
    ceu.soChuva();
    mostrarFrase('feliz 2027, meu amor. é\u00a0tudo\u00a0seu 💛', 'ap-final'); // espaços que não quebram: o "é" não fica sozinho no fim da linha
    setTimeout(() => { if (!fim) { ceu.explodir(innerWidth / 2, innerHeight * 0.42); tocar(brilho); } }, 350);
    await espera(3400);
  } finally {
    // o app fica livre
    marcar();
    removeEventListener('keydown', teclas, true);
    removeEventListener('resize', posicionar);
    barra?.querySelectorAll('.ap-acesa').forEach((a) => a.classList.remove('ap-acesa'));
    root.classList.remove('ap-barra-fora');
    try { go?.(destino); } catch { /* nada */ }
    ap.style.transition = 'opacity 0.7s ease';
    holofote.style.transition = 'opacity 0.5s ease';
    ap.style.opacity = '0';
    holofote.style.opacity = '0';
    ap.style.pointerEvents = 'none';
    window.__apresenta.fim = true;
    setTimeout(() => {
      ceu.parar();
      ap.remove();
      holofote.remove();
      root.classList.remove('ap-on');
      rodando = false;
    }, 750);
  }
}
