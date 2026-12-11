// "NOSSA HISTÓRIA DE 2026" — capítulos estilo stories.
// Toque na direita: próximo · esquerda: anterior · segurar: pausa.
// Barra de progresso = animação CSS (fim dela → próximo capítulo), então pausar é
// só `animation-play-state: paused` em tudo (barra, Ken Burns, textos).
// Só o capítulo atual tem <img> no DOM; o próximo é pré-carregado com new Image().

import { CAPITULOS } from './dados.js';
import * as audio from './audio.js';

// capítulo com 3+ fotos vira "série": passa por todas, ~3 s cada, com Ken Burns
// em cada foto (a barrinha continua uma por capítulo; a duração cresce para caber)
const SEG_POR_FOTO = 3;
const emSerie = (c) => c.fotos.length > 2;

const caps = CAPITULOS.filter((c) => c.texto && c.texto.trim())
  .map((c) => (emSerie(c) ? { ...c, segundos: Math.max(c.segundos, c.fotos.length * SEG_POR_FOTO) } : c));

const preCarregadas = new Set();
function preCarregar(cap) {
  if (!cap) return;
  [cap.fundo, ...cap.fotos].forEach((src) => {
    if (!src || preCarregadas.has(src)) return;
    preCarregadas.add(src);
    const i = new Image();
    i.decoding = 'async';
    i.src = src;
  });
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// palavras entram uma a uma
const palavras = (txt, atraso0 = 0.35) => txt.split(/\s+/).map((p, i) =>
  `<span class="pal" style="animation-delay:${(atraso0 + i * 0.07).toFixed(2)}s">${esc(p)}</span>`).join(' ');

// direções de Ken Burns (alternam a cada capítulo)
const KB = ['kb-a', 'kb-b', 'kb-c', 'kb-d'];

function fotoHtml(cap, i, src, k) {
  if (!emSerie(cap)) {
    return `
      <div class="cap-foto${k ? ' segunda' : ''}"><img src="${src}" alt="" decoding="async" ${k ? 'loading="lazy"' : 'fetchpriority="high"'}></div>`;
  }
  // série: cada foto entra por cima da anterior no seu tempo (--i × --slot),
  // e cada uma tem sua direção de Ken Burns
  return `
      <div class="cap-foto seq kbf-${'abcd'[(i + k) % 4]}" style="--i:${k}"><img src="${src}" alt="" decoding="async"${k ? '' : ' fetchpriority="high"'}></div>`;
}

export function iniciarHistoria(raiz, { aoFim }) {
  const barras = raiz.querySelector('.hs-barras');
  const palco = raiz.querySelector('.hs-palco');
  let idx = -1;
  let pausado = false;
  let ativo = true;

  barras.innerHTML = caps.map(() => '<div class="hs-barra"><i></i></div>').join('');
  const fills = [...barras.querySelectorAll('i')];

  function montar(i) {
    const cap = caps[i];
    const el = document.createElement('article');
    el.className = `cap ${KB[i % KB.length]}${cap.destaque ? ' destaque' : ''}${cap.final ? ' final' : ''}`;
    el.style.setProperty('--dur', `${cap.segundos}s`);
    if (emSerie(cap)) {
      el.classList.add('serie');
      el.style.setProperty('--slot', `${(cap.segundos / cap.fotos.length).toFixed(2)}s`);
    }
    const fotos = cap.fotos.map((src, k) => fotoHtml(cap, i, src, k)).join('');
    const linhas = cap.linhas ? `<ul class="cap-linhas">${cap.linhas.map((l, k) =>
      `<li style="animation-delay:${(1.4 + k * 0.35).toFixed(2)}s">${esc(l)}</li>`).join('')}</ul>` : '';
    el.innerHTML = `
      <div class="cap-fundo" style="background-image:url('${cap.fundo || cap.fotos[0]}')"></div>
      <div class="cap-fotos">${fotos}</div>
      <div class="cap-veu"></div>
      <div class="cap-texto">
        <div class="cap-data">${esc(cap.data)}</div>
        <p class="cap-frase">${palavras(cap.texto)}</p>
        ${linhas}
        ${cap.final ? '<button class="btn cap-ir" type="button">ver os fogos 🎆</button>' : ''}
      </div>`;
    if (cap.final) {
      el.querySelector('.cap-ir').addEventListener('click', (e) => { e.stopPropagation(); fim(); });
    }
    return el;
  }

  function ir(i) {
    if (!ativo) return;
    if (i < 0) i = 0;
    if (i >= caps.length) { fim(); return; }
    const antes = palco.querySelector('.cap.atual');
    idx = i;
    const el = montar(i);
    palco.appendChild(el);
    // força o estilo inicial antes de animar a entrada
    requestAnimationFrame(() => el.classList.add('atual'));
    if (antes) {
      antes.classList.remove('atual');
      antes.classList.add('saindo');
      setTimeout(() => antes.remove(), 700);
    }
    fills.forEach((f, k) => {
      f.getAnimations?.().forEach((a) => a.cancel());
      f.className = k < i ? 'cheia' : '';
      f.style.animationDuration = '';
    });
    const f = fills[i];
    f.style.animationDuration = `${caps[i].segundos}s`;
    void f.offsetWidth; // reinicia a animação
    f.className = 'enchendo';
    f.onanimationend = () => { if (idx === i && !caps[i].final) ir(i + 1); };
    audio.tocarMusica(caps[i].musica, { fade: 1600 });
    preCarregar(caps[i + 1]);
  }

  function fim() {
    if (!ativo) return;
    ativo = false;
    aoFim?.();
  }

  function pausar(p) {
    pausado = p;
    raiz.classList.toggle('pausado', p);
  }

  // toque / segurar
  let segurando = null;
  let segurou = false;
  const toque = raiz.querySelector('.hs-toque');
  toque.addEventListener('pointerdown', (e) => {
    segurou = false;
    clearTimeout(segurando);
    segurando = setTimeout(() => { segurou = true; pausar(true); }, 220);
    e.preventDefault();
  });
  const soltar = (e) => {
    clearTimeout(segurando);
    if (segurou) { pausar(false); return; }
    if (e.type !== 'pointerup') return;
    const esquerda = e.clientX < window.innerWidth * 0.33;
    ir(esquerda ? idx - 1 : idx + 1);
  };
  toque.addEventListener('pointerup', soltar);
  toque.addEventListener('pointercancel', soltar);
  toque.addEventListener('contextmenu', (e) => e.preventDefault());

  preCarregar(caps[0]);
  ir(0);

  return {
    parar() { ativo = false; pausar(true); },
    reiniciar() { ativo = true; pausar(false); ir(0); },
    get pausado() { return pausado; },
    get capitulo() { return idx; },
    total: caps.length,
  };
}
