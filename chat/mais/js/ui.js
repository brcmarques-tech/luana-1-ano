// Peças de interface do Mais: toast, folha (bottom sheet), confirmar, confete, datas.

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let toastT = null;
export function toast(msg, ms = 2800) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  t.classList.remove('show');
  void t.offsetWidth;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.classList.remove('show'); setTimeout(() => { t.hidden = true; }, 250); }, ms);
}

// camadas (folhas/modais) contam como "profundidade" para o voltar do Android.
// app.js liga isto em ligarCamadas().
let camadaHook = { abrir: () => () => {}, };
export function ligarCamadas(h) { camadaHook = h; }
/** abre uma camada qualquer (ex.: modo edição das capas). Devolve tirar(). */
export const camada = (sumir) => camadaHook.abrir(sumir);

/**
 * Folha que sobe de baixo. conteudo = string HTML ou nó.
 * Devolve { el, corpo, fechar }. fechar() some com a folha (e tira a camada).
 */
export function folha(conteudo, { titulo = '', classe = '', aoFechar } = {}) {
  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo';
  fundo.innerHTML = `<div class="folha ${classe}" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
    <div class="folha-alca" aria-hidden="true"></div>
    ${titulo ? `<div class="folha-topo"><h2>${esc(titulo)}</h2><button type="button" class="folha-x" aria-label="Fechar">✕</button></div>` : ''}
    <div class="folha-corpo"></div></div>`;
  const corpo = fundo.querySelector('.folha-corpo');
  if (typeof conteudo === 'string') corpo.innerHTML = conteudo; else if (conteudo) corpo.appendChild(conteudo);
  document.body.appendChild(fundo);
  requestAnimationFrame(() => fundo.classList.add('on'));
  let fechada = false;
  const sumir = () => {
    if (fechada) return;
    fechada = true;
    fundo.classList.remove('on');
    setTimeout(() => fundo.remove(), 260);
    try { aoFechar?.(); } catch (e) { console.error(e); }
  };
  // a camada chama sumir() quando o voltar (ou o X) fecha
  const tirar = camadaHook.abrir(sumir);
  const fechar = () => { if (!fechada) tirar(); };
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelector('.folha-x')?.addEventListener('click', fechar);
  return { el: fundo.querySelector('.folha'), corpo, fechar };
}

/** pergunta sim/não numa folha pequena. Resolve true/false. */
export function confirmar({ titulo, texto = '', sim = 'Sim', nao = 'Agora não', perigo = false, emoji = '' }) {
  return new Promise((resolve) => {
    let r = false;
    const f = folha(`<div class="confirmar">
      ${emoji ? `<div class="confirmar-emoji">${emoji}</div>` : ''}
      <h3>${esc(titulo)}</h3>${texto ? `<p>${esc(texto)}</p>` : ''}
      <div class="acoes"><button type="button" class="btn" data-v="0">${esc(nao)}</button>
      <button type="button" class="btn ${perigo ? 'perigo' : 'primario'}" data-v="1">${esc(sim)}</button></div></div>`,
    { classe: 'pequena', aoFechar: () => resolve(r) });
    f.corpo.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      r = b.dataset.v === '1';
      f.fechar();
    });
  });
}

// confete leve (DOM, ~45 peças, some sozinho)
const CORES = ['#ff5e8a', '#ffd93d', '#ffffff', '#e0436e', '#c9a7ff'];
export function confete(n = 45) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = $('confete');
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + '%';
    p.style.background = CORES[i % CORES.length];
    p.style.setProperty('--x', (Math.random() * 120 - 60) + 'px');
    p.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
    p.style.animationDuration = 1.8 + Math.random() * 1.4 + 's';
    p.style.animationDelay = Math.random() * 0.25 + 's';
    p.style.width = 6 + Math.random() * 6 + 'px';
    p.style.height = 8 + Math.random() * 8 + 'px';
    box.appendChild(p);
    setTimeout(() => p.remove(), 3800);
  }
}

// ===== datas (dia civil em São Paulo, sem fuso atrapalhando) =====
const TZ = 'America/Sao_Paulo';
export function hojeISO(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return p; // YYYY-MM-DD
}
export const partes = (iso) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return { y, m, d }; };
export const diaN = (iso) => { const { y, m, d } = partes(iso); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
export const isoDeN = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
export const diasNoMes = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m = 1..12
const MESES = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const dataCurta = (iso) => { const { y, m, d } = partes(iso); return `${d} de ${MESES[m - 1]} de ${y}`; };
export const dataLonga = (iso) => { const { y, m, d } = partes(iso); return `${d} de ${MESES_LONGOS[m - 1]} de ${y}`; };
export const diaMes = (iso) => { const { m, d } = partes(iso); return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`; };
export function quando(isoDateTime) {
  const d = new Date(isoDateTime);
  const dia = hojeISO(d);
  const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);
  const hoje = hojeISO();
  if (dia === hoje) return `hoje às ${hora}`;
  if (diaN(hoje) - diaN(dia) === 1) return `ontem às ${hora}`;
  return `${diaMes(dia)}${partes(dia).y !== partes(hoje).y ? '/' + partes(dia).y : ''} às ${hora}`;
}
export const plural = (n, um, varios) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
export const fmtBytes = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1).replace('.', ',') + ' MB');

// emoji sugerido rápido
export const EMOJIS = ['💛', '✈️', '🏖️', '🏔️', '🍝', '🎢', '🎬', '🏠', '🐶', '🌅', '🎡', '📚', '🎸', '🍷', '🌸', '🚗', '⛺', '🎆', '💍', '👶'];
