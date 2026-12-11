// Tela cheia: zoom (pinça, toque duplo, roda do mouse), arrastar com zoom,
// deslizar para os lados entre fotos e para baixo para fechar.
// itens: [{ src, thumb, tipo: 'image'|'video', selo? (html), legenda? }]
// acoes(item, i) => [{ id, icone, rotulo, onClick(item, i, visor) }]
import { abrirCamada, esc } from './nucleo.js';

export function abrirVisor({ itens, indice = 0, acoes = () => [], aoFechar }) {
  let i = Math.max(0, Math.min(indice, itens.length - 1));
  const el = document.createElement('div');
  el.className = 'visor';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Foto em tela cheia');
  el.innerHTML = `
    <div class="visor-topo">
      <span class="visor-conta" aria-live="polite"></span>
      <button class="visor-x" aria-label="Fechar">✕</button>
    </div>
    <div class="visor-palco"></div>
    <div class="visor-selo"></div>
    <div class="visor-acoes"></div>`;
  document.body.append(el);
  document.documentElement.classList.add('travado');
  const palco = el.querySelector('.visor-palco');
  let fechado = false;

  // estado do gesto
  let s = 1, tx = 0, ty = 0;
  let midia = null;
  const pts = new Map();
  let ini = null; // { s, tx, ty, d, cx, cy, x, y }
  let ultimoToque = 0;

  const aplicar = (anim = false) => {
    if (!midia) return;
    midia.style.transition = anim ? 'transform .2s ease-out' : 'none';
    midia.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
  };
  const limitar = () => {
    if (s <= 1) { s = 1; tx = 0; ty = 0; return; }
    const r = palco.getBoundingClientRect();
    const mx = (r.width * (s - 1)) / 2;
    const my = (r.height * (s - 1)) / 2;
    tx = Math.max(-mx, Math.min(mx, tx));
    ty = Math.max(-my, Math.min(my, ty));
  };

  function mostrar(dir = 0) {
    const it = itens[i];
    s = 1; tx = 0; ty = 0;
    palco.innerHTML = '';
    if (it.thumb && it.tipo !== 'video') {
      const b = document.createElement('img');
      b.className = 'visor-borrado';
      b.src = it.thumb;
      b.alt = '';
      palco.append(b);
    }
    if (it.tipo === 'video') {
      midia = document.createElement('video');
      midia.controls = true;
      midia.playsInline = true;
      midia.preload = 'metadata';
      if (it.thumb) midia.poster = it.thumb;
      midia.src = it.src;
    } else {
      midia = document.createElement('img');
      midia.alt = it.legenda || 'foto';
      midia.decoding = 'async';
      midia.draggable = false;
      midia.onload = () => midia.classList.add('ok');
      midia.onerror = () => midia.classList.add('falhou');
      midia.src = it.src;
    }
    midia.className = 'visor-midia' + (dir ? (dir > 0 ? ' vem-dir' : ' vem-esq') : '');
    palco.append(midia);
    aplicar();
    el.querySelector('.visor-conta').textContent = itens.length > 1 ? `${i + 1} / ${itens.length}` : '';
    el.querySelector('.visor-selo').innerHTML = it.selo || (it.legenda ? `<span>${esc(it.legenda)}</span>` : '');
    const as = acoes(it, i) || [];
    el.querySelector('.visor-acoes').innerHTML = as.map((a) => `<button data-acao="${esc(a.id)}" aria-label="${esc(a.rotulo)}"><span aria-hidden="true">${a.icone}</span><small>${esc(a.rotulo)}</small></button>`).join('');
    el._acoes = as;
    // pré-carrega as vizinhas
    for (const j of [i - 1, i + 1]) {
      const v = itens[j];
      if (v && v.tipo !== 'video') { const im = new Image(); im.decoding = 'async'; im.src = v.src; }
    }
  }

  function ir(passo) {
    const j = i + passo;
    if (j < 0 || j >= itens.length) { tx = 0; aplicar(true); return; }
    i = j;
    mostrar(passo);
  }

  // ---------- gestos ----------
  palco.addEventListener('pointerdown', (e) => {
    // o vídeo usa os controles próprios; desliza-se pelo resto do palco
    if (e.target.tagName === 'VIDEO') return;
    palco.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    comecar();
  });
  function comecar() {
    const v = [...pts.values()];
    if (v.length === 1) ini = { s, tx, ty, x: v[0].x, y: v[0].y, t: performance.now() };
    else if (v.length === 2) {
      const r = palco.getBoundingClientRect();
      ini = {
        s, tx, ty,
        d: Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y),
        cx: (v[0].x + v[1].x) / 2 - r.left - r.width / 2,
        cy: (v[0].y + v[1].y) / 2 - r.top - r.height / 2,
        pinca: true,
      };
    }
  }
  palco.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId) || !ini) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const v = [...pts.values()];
    if (v.length === 2 && ini.pinca) {
      const d = Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y);
      const ns = Math.max(1, Math.min(5, ini.s * (d / ini.d)));
      // mantém o ponto entre os dedos parado
      tx = ini.cx - ((ini.cx - ini.tx) * ns) / ini.s;
      ty = ini.cy - ((ini.cy - ini.ty) * ns) / ini.s;
      s = ns;
      limitar();
      aplicar();
    } else if (v.length === 1 && !ini.pinca) {
      const dx = v[0].x - ini.x;
      const dy = v[0].y - ini.y;
      if (s > 1) { tx = ini.tx + dx; ty = ini.ty + dy; limitar(); aplicar(); }
      else if (Math.abs(dx) > Math.abs(dy)) { tx = dx; ty = 0; aplicar(); }
      else if (dy > 0) { ty = dy; tx = 0; aplicar(); el.style.setProperty('--fundo', String(Math.max(0.35, 1 - dy / 400))); }
    }
  });
  const soltar = (e) => {
    if (!pts.has(e.pointerId)) return;
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (!ini) return;
    if (ini.pinca) { if (pts.size === 0) { ini = null; limitar(); aplicar(true); } else comecar(); return; }
    const dx = p.x - ini.x;
    const dy = p.y - ini.y;
    const curto = performance.now() - ini.t < 300 && Math.hypot(dx, dy) < 10;
    ini = null;
    el.style.removeProperty('--fundo');
    if (curto) {
      const agora = performance.now();
      if (agora - ultimoToque < 320 && itens[i]?.tipo !== 'video') {
        // toque duplo: zoom 2,5× no ponto tocado (ou volta)
        ultimoToque = 0;
        if (s > 1) { s = 1; tx = 0; ty = 0; } else {
          const r = palco.getBoundingClientRect();
          const cx = p.x - r.left - r.width / 2;
          const cy = p.y - r.top - r.height / 2;
          s = 2.5; tx = -cx * 1.5; ty = -cy * 1.5; limitar();
        }
        aplicar(true);
        return;
      }
      ultimoToque = agora;
      return;
    }
    if (s > 1) return;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) ir(dx < 0 ? 1 : -1);
    else if (dy > 110 && Math.abs(dy) > Math.abs(dx)) fechar();
    else { tx = 0; ty = 0; aplicar(true); }
  };
  palco.addEventListener('pointerup', soltar);
  palco.addEventListener('pointercancel', soltar);
  palco.addEventListener('wheel', (e) => {
    if (itens[i]?.tipo === 'video') return;
    e.preventDefault();
    s = Math.max(1, Math.min(5, s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    limitar();
    aplicar();
  }, { passive: false });

  const teclas = (e) => {
    if (e.key === 'ArrowRight') ir(1);
    else if (e.key === 'ArrowLeft') ir(-1);
  };
  addEventListener('keydown', teclas);

  el.querySelector('.visor-x').onclick = () => fechar();
  el.querySelector('.visor-acoes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    const a = el._acoes.find((x) => x.id === b.dataset.acao);
    a?.onClick?.(itens[i], i, api);
  });

  function fecharDom() {
    if (fechado) return;
    fechado = true;
    removeEventListener('keydown', teclas);
    el.classList.add('saindo');
    el.querySelector('video')?.pause();
    setTimeout(() => el.remove(), 160);
    if (!document.querySelector('.folha-fundo:not(.saindo)')) document.documentElement.classList.remove('travado');
    aoFechar?.();
  }
  const tirar = abrirCamada(fecharDom);
  function fechar() { tirar(); }

  const api = {
    fechar,
    get indice() { return i; },
    /** troca a lista (ex.: apagou a foto atual) */
    trocar(novos, novoIndice = i) {
      if (!novos.length) { fechar(); return; }
      itens = novos;
      i = Math.max(0, Math.min(novoIndice, novos.length - 1));
      mostrar();
    },
    redesenhar() { mostrar(); },
  };
  mostrar();
  return api;
}
