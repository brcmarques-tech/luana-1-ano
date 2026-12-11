// Desenha e adivinha: um desenha no canvas (traços em tempo real, pedaços a cada 40 ms),
// o outro chuta. Coordenadas normalizadas 0..10000 (cada celular tem um tamanho de tela).
// O servidor guarda os traços da rodada: quem cai e volta recebe tudo e redesenha.
import { S, esc, nome, outroDe, emitir, emitirSolto, toast, confete, som, agoraServidor } from './app.js';
import { placarTopo, telaFim } from './jogos.js';

const PAPEL = '#fffaf2';
const CORES = ['#2a1448', '#ff5e8a', '#ffd93d', '#3ecf8e', '#4aa8ff', '#9b5de5', '#ff8c42', '#8b5a2b'];
const LARGURA = { 1: 0.007, 2: 0.016, 3: 0.03, 4: 0.07 }; // fração da largura do quadro
const FLUSH_MS = 40;
const MAX_PEDACO = 400;

let m = null; // montagem atual

export function desmontar() {
  if (!m) return;
  cancelAnimationFrame(m.raf);
  clearInterval(m.flushT);
  removeEventListener('resize', m.onResize);
  m.ro?.disconnect();
  m = null;
}

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

function montar(corpo, p) {
  desmontar();
  corpo.dataset.k = 'dz';
  corpo.innerHTML = `<div class="desenho">
    <div class="dz-placar"></div>
    <div class="dz-info"><span class="dz-rodada"></span><span class="dz-papel"></span><span class="dz-tempo"><b>60</b>s</span></div>
    <div class="dz-barra"><i></i></div>
    <div class="dz-palavra" aria-live="polite"></div>
    <div class="dz-quadro"><canvas aria-label="quadro de desenho"></canvas><div class="dz-resultado" hidden></div></div>
    <div class="dz-ferramentas" hidden>
      ${CORES.map((c, i) => `<button type="button" class="dz-cor ${i === 0 ? 'sel' : ''}" data-cor="${c}" style="--c:${c}" aria-label="cor ${i + 1}"></button>`).join('')}
      <button type="button" class="dz-borracha" data-cor="borracha" aria-label="borracha">🧽</button>
      <button type="button" class="dz-larg" aria-label="espessura"><i></i></button>
      <button type="button" class="dz-limpar" aria-label="limpar tudo">🗑️</button>
    </div>
    <form class="dz-chute" hidden><input type="text" maxlength="40" placeholder="seu palpite…" autocomplete="off" autocapitalize="off" enterkeyhint="send" aria-label="palpite" /><button type="submit" class="btn primario">chutar</button></form>
    <ul class="dz-palpites" aria-live="polite"></ul>
  </div>`;
  const q = (s) => corpo.querySelector(s);
  m = {
    id: p.id,
    corpo,
    rodada: null,
    canvas: q('canvas'),
    tracos: [], // [{ id, cor, larg, pts: [] }]
    porId: new Map(),
    cor: CORES[0],
    larg: 2,
    atual: null, // traço sendo feito por mim
    pend: [],
    raf: 0,
    flushT: setInterval(() => flush(), FLUSH_MS),
    seg: null,
    fimVisto: -1,
    el: {
      placar: q('.dz-placar'), rodada: q('.dz-rodada'), papel: q('.dz-papel'), tempo: q('.dz-tempo'), barra: q('.dz-barra i'),
      palavra: q('.dz-palavra'), res: q('.dz-resultado'), ferr: q('.dz-ferramentas'), chute: q('.dz-chute'), input: q('.dz-chute input'),
      palpites: q('.dz-palpites'), larg: q('.dz-larg'),
    },
  };
  m.ctx = m.canvas.getContext('2d');
  m.onResize = () => dimensionar();
  addEventListener('resize', m.onResize);
  if (window.ResizeObserver) { m.ro = new ResizeObserver(() => dimensionar()); m.ro.observe(m.canvas); }
  dimensionar();
  ligarFerramentas();
  ligarDesenho();
  ligarChute();
  m.raf = requestAnimationFrame(tique);
}

// ===== canvas =====
function dimensionar() {
  if (!m) return;
  const w = m.canvas.clientWidth;
  if (!w) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const px = Math.round(w * dpr);
  if (m.canvas.width === px) return;
  m.canvas.width = px;
  m.canvas.height = px;
  redesenhar();
}

function redesenhar() {
  const { ctx, canvas } = m;
  ctx.fillStyle = PAPEL;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const t of m.tracos) desenharDe(t, 0);
}

function desenharDe(t, de) {
  const { ctx, canvas } = m;
  const W = canvas.width;
  const k = W / 10000;
  ctx.strokeStyle = ctx.fillStyle = t.cor === 'borracha' ? PAPEL : t.cor;
  const lw = Math.max(1.5, LARGURA[t.cor === 'borracha' ? 4 : t.larg] * W);
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const pts = t.pts;
  if (pts.length === 2) {
    ctx.beginPath();
    ctx.arc(pts[0] * k, pts[1] * k, lw / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const ini = Math.max(0, de - 2);
  ctx.beginPath();
  ctx.moveTo(pts[ini] * k, pts[ini + 1] * k);
  for (let i = ini + 2; i < pts.length; i += 2) ctx.lineTo(pts[i] * k, pts[i + 1] * k);
  if (pts.length - ini === 2) ctx.lineTo(pts[ini] * k + 0.01, pts[ini + 1] * k);
  ctx.stroke();
}

function limparQuadro() {
  m.tracos = [];
  m.porId.clear();
  m.atual = null;
  m.pend = [];
  redesenhar();
}

function carregarTracos(lista) {
  m.tracos = lista.map((t) => ({ id: t.id, cor: t.cor, larg: t.larg, pts: [...t.pts] }));
  m.porId = new Map(m.tracos.map((t) => [t.id, t]));
  redesenhar();
}

// ===== traços chegando do outro =====
export function receberTraco(t) {
  if (!m || t.rodada !== m.rodada) return;
  let x = m.porId.get(t.id);
  if (!x) {
    x = { id: t.id, cor: t.cor, larg: t.larg, pts: [] };
    m.tracos.push(x);
    m.porId.set(t.id, x);
  }
  const de = x.pts.length;
  x.pts.push(...t.pts);
  desenharDe(x, de);
}

export function receberLimpar({ rodada }) {
  if (!m || rodada !== m.rodada) return;
  limparQuadro();
}

// ===== eu desenhando =====
const souDesenhista = () => {
  const d = S.estado?.partida?.desenho;
  return !!d && d.desenhista === S.eu && !d.acabou && !d.fim;
};

function ponto(ev) {
  const r = m.canvas.getBoundingClientRect();
  const x = Math.round(((ev.clientX - r.left) / r.width) * 10000);
  const y = Math.round(((ev.clientY - r.top) / r.height) * 10000);
  return [Math.max(0, Math.min(10000, x)), Math.max(0, Math.min(10000, y))];
}

function flush() {
  if (!m?.atual || !m.pend.length) return;
  const t = m.atual;
  while (m.pend.length) {
    const pts = m.pend.splice(0, MAX_PEDACO);
    emitirSolto('adois:traco', { id: t.id, cor: t.cor, larg: t.larg, pts });
  }
}

function ligarDesenho() {
  const c = m.canvas;
  c.addEventListener('pointerdown', (ev) => {
    if (!souDesenhista()) return;
    ev.preventDefault();
    c.setPointerCapture?.(ev.pointerId);
    flush();
    const [x, y] = ponto(ev);
    const t = { id: uid(), cor: m.cor, larg: m.larg, pts: [x, y] };
    m.tracos.push(t);
    m.porId.set(t.id, t);
    m.atual = t;
    m.pend = [x, y];
    desenharDe(t, 0);
  });
  c.addEventListener('pointermove', (ev) => {
    const t = m?.atual;
    if (!t) return;
    ev.preventDefault();
    const evs = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
    const de = t.pts.length;
    for (const e2 of evs.length ? evs : [ev]) {
      const [x, y] = ponto(e2);
      const lx = t.pts[t.pts.length - 2];
      const ly = t.pts[t.pts.length - 1];
      if (Math.abs(x - lx) + Math.abs(y - ly) < 18) continue; // ignora tremidinha
      t.pts.push(x, y);
      m.pend.push(x, y);
    }
    if (t.pts.length > de) desenharDe(t, de);
  });
  const fim = () => { if (!m?.atual) return; flush(); m.atual = null; };
  c.addEventListener('pointerup', fim);
  c.addEventListener('pointercancel', fim);
  c.addEventListener('pointerleave', fim);
}

function ligarFerramentas() {
  const { ferr, larg } = m.el;
  const pintaLarg = () => { larg.querySelector('i').style.setProperty('--l', m.larg); };
  pintaLarg();
  ferr.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.cor) {
      m.cor = b.dataset.cor;
      ferr.querySelectorAll('[data-cor]').forEach((x) => x.classList.toggle('sel', x === b));
    } else if (b === larg) {
      m.larg = m.larg >= 3 ? 1 : m.larg + 1;
      pintaLarg();
    } else if (b.classList.contains('dz-limpar')) {
      flush();
      limparQuadro();
      const r = await emitir('adois:limpar');
      if (!r.ok) toast(r.error || 'não deu');
    }
  });
}

function ligarChute() {
  const { chute, input } = m.el;
  chute.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const texto = input.value.trim();
    if (!texto) return;
    input.value = '';
    input.focus();
    const r = await emitir('adois:palpite', { texto });
    if (!r.ok) { toast(r.error || 'não deu'); return; }
    if (r.quase) { toast('quase!! 🔥', 1400); som('revela'); } else if (!r.certo) {
      chute.classList.remove('treme');
      void chute.offsetWidth;
      chute.classList.add('treme');
    }
  });
}

// ===== relógio =====
function tique() {
  if (!m) return;
  const d = S.estado?.partida?.desenho;
  if (d && !d.fim) {
    let resto;
    let pausado = false;
    if (d.acabou) resto = 0;
    else if (d.fimEm) resto = Math.max(0, d.fimEm - agoraServidor());
    else { resto = d.resto ?? d.duracao; pausado = true; }
    const seg = Math.ceil(resto / 1000);
    const chave = seg + (pausado ? 'p' : '');
    if (chave !== m.seg) {
      if (!pausado && !d.acabou && seg <= 10 && seg > 0 && m.seg != null) som('tique');
      m.seg = chave;
      m.el.tempo.innerHTML = pausado ? '⏸ pausado' : `<b>${seg}</b>s`;
      m.el.tempo.classList.toggle('urgente', !pausado && !d.acabou && seg <= 10);
    }
    m.el.barra.style.transform = `scaleX(${Math.max(0, Math.min(1, resto / d.duracao))})`;
  }
  m.raf = requestAnimationFrame(tique);
}

// ===== estado chegando =====
export function pintar(corpo, p, e) {
  const d = p.desenho;
  if (d.fim) {
    desmontar();
    const s = p.sessao;
    const eu = S.eu;
    const ganhou = s.bruno === s.luana ? null : s.bruno > s.luana ? 'bruno' : 'luana';
    if (corpo.dataset.k !== 'fim:' + p.id && ganhou === eu) setTimeout(() => confete(60), 150);
    telaFim(corpo, p, {
      emoji: ganhou ? '🎨🏆' : '🎨🤝',
      titulo: ganhou ? `${ganhou === eu ? 'você' : nome(ganhou)} ${ganhou === eu ? 'mandou' : 'mandou'} muito bem!` : 'empatados no traço!',
      texto: `pontos: Bruno ${s.bruno} × ${s.luana} Luana · adivinharam ${s.juntos} de ${d.total}`,
      lista: (d.hist || []).map((h) => `<li class="${h.acertou ? 'sim' : 'nao'}"><span>✏️ ${nome(h.desenhista)} desenhou <strong>${esc(h.palavra)}</strong></span><b>${h.acertou ? '✓' : '⏰'}</b></li>`).join(''),
    });
    return;
  }
  if (!m || m.id !== p.id || !corpo.contains(m.canvas)) montar(corpo, p);
  const eu = S.eu;
  const outro = outroDe(eu);
  const desenhista = d.desenhista === eu;
  if (m.rodada !== d.rodada) {
    m.rodada = d.rodada;
    m.seg = null;
    if (d.tracos) carregarTracos(d.tracos); else limparQuadro();
    m.el.palpites.replaceChildren();
    if (desenhista) toast('sua vez de desenhar ✏️', 1800);
  } else if (d.tracos && !m.atual) {
    // voltou de uma queda: o servidor é quem sabe
    carregarTracos(d.tracos);
  }
  const el = m.el;
  el.placar.innerHTML = placarTopo(p, e, 'pontos');
  el.rodada.textContent = `rodada ${d.rodada + 1}/${d.total}`;
  el.papel.innerHTML = desenhista ? 'você desenha ✏️' : `${nome(outro)} desenha — adivinhe! 🤔`;
  const nossa = d.por ? `<span class="tag-nossa">💛 palavra de vocês${d.por !== eu ? ` · por ${nome(d.por)}` : ''}</span>` : '';
  if (d.acabou) el.palavra.innerHTML = `era <strong>${esc(d.acabou.palavra)}</strong>${nossa}`;
  else if (desenhista) el.palavra.innerHTML = `desenhe: <strong>${esc(d.palavra)}</strong>${nossa}`;
  else {
    const letras = d.dica.replace(/[\s-]/g, '').length;
    el.palavra.innerHTML = `<span class="dica">${esc(d.dica).split('').map((c) => (c === ' ' ? '<i class="esp"></i>' : `<i>${c === '_' ? '' : c}</i>`)).join('')}</span><small>${letras} letras</small>`;
  }
  el.ferr.hidden = !(desenhista && !d.acabou);
  el.chute.hidden = desenhista || !!d.acabou;
  m.canvas.classList.toggle('pode', desenhista && !d.acabou);

  // palpites (mais novo em cima)
  const lista = d.palpites.slice(-12).reverse();
  el.palpites.innerHTML = lista.map((x, i) => `<li class="${x.certo ? 'certo' : x.quase ? 'quase' : ''} ${i === 0 && x.em > agoraServidor() - 3000 ? 'novo' : ''}">
    <b>${x.de === eu ? 'você' : nome(x.de)}</b> ${esc(x.texto)}${x.certo ? ' 🎉' : x.quase ? ' <em>quase!</em>' : ''}</li>`).join('');

  // fim da rodada
  if (d.acabou) {
    const a = d.acabou;
    const ultima = d.rodada + 1 >= d.total;
    const pts = Object.entries(a.pontos || {}).map(([u, n]) => `+${n} ${u === eu ? 'pra você' : u === 'luana' ? 'pra Luana' : 'pro Bruno'}`).join(' · ');
    el.res.innerHTML = `<div class="dz-res-caixa ${m.fimVisto === d.rodada ? '' : 'anima'}">
      <div class="dz-res-emoji">${a.acertou ? '🎉' : '⏰'}</div>
      <h3>${a.acertou ? `${a.acertou === eu ? 'você' : nome(a.acertou)} acertou!` : 'o tempo acabou…'}</h3>
      <p>era <strong>${esc(a.palavra)}</strong>${pts ? `<br><small>${pts}</small>` : ''}</p>
      <button type="button" class="btn primario" id="dz-proxima">${ultima ? 'ver o resultado ✨' : 'próxima rodada →'}</button></div>`;
    el.res.hidden = false;
    if (m.fimVisto !== d.rodada) {
      m.fimVisto = d.rodada;
      if (a.acertou) { som('acerto'); confete(40, ['🎨', '💛', '✨']); } else som('erro');
    }
    const b = el.res.querySelector('#dz-proxima');
    b.onclick = async () => {
      b.disabled = true;
      const r = await emitir('adois:proxima', { de: d.rodada });
      if (!r.ok) { b.disabled = false; toast(r.error || 'não deu'); }
    };
  } else {
    el.res.hidden = true;
  }
}
