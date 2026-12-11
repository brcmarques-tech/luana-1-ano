// Contagem até a virada no site (antes do 2.0), sem spoiler.
//  - até faltar 1 dia: selo "faltam 20 dias, 23:41:05 pra nossa virada 🎆" no topo;
//  - nas últimas 24 h: TELA INTEIRA por cima do site ("a nossa virada chega em…"
//    + horas:min:seg gigantes), PRESA: sem link, sem voltar, sem teclado. As
//    páginas do app (/chat/…) antes do lançamento já voltam para "/" (lancamento.js),
//    então caem aqui também. Saída escondida só para o Bruno: segurar o relógio
//    3 s → código dele → POST /chat/login como bruno (a Luana não tem o código).
// Às 23h do dia 31 o js/abas.js leva o site para /virada/. Depois da virada
// não aparece mais.
//
// Atualiza a cada segundo pela hora do SERVIDOR (js/lancamento.js); enquanto ela
// não vem, mostra pelo relógio do celular corrigido pela última diferença
// conhecida (só para MOSTRAR — liberar algo nunca depende disto).
//
// Teste só em localhost — ou no aparelho em prévia do Bruno (js/previa.js):
// ?contagem=1dia (finge que falta 23:59:59) · ?contagem=normal (volta ao normal).
// Na prévia, sem o teste, o aparelho já está no 2.0: sem selo de contagem.
import { LANCAMENTO_2_0, horaConfirmada, sincronizar, agoraParaMostrar } from './lancamento.js';

const DIA = 86400e3;
const pad = (n) => String(n).padStart(2, '0');
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
// aparelho em prévia do Bruno (marca de até 12 h; quem libera o 2.0 é o servidor, em js/previa.js)
const PREVIA = (() => {
  try {
    const m = JSON.parse(localStorage.getItem('nos.previa') || 'null');
    const idade = Date.now() - Number(m?.em);
    return idade >= 0 && idade < 12 * 3600e3;
  } catch { return false; }
})();

const teste1dia = (() => {
  if (!LOCAL && !PREVIA) return false;
  const p = new URLSearchParams(location.search).get('contagem');
  try {
    if (p === '1dia') sessionStorage.setItem('contagem_teste', '1dia');
    else if (p === 'normal') sessionStorage.removeItem('contagem_teste');
    return sessionStorage.getItem('contagem_teste') === '1dia';
  } catch { return p === '1dia'; }
})();
const p0 = performance.now();
const agora = teste1dia
  ? () => LANCAMENTO_2_0 - (DIA - 1000) + (performance.now() - p0)
  : () => horaConfirmada() ?? agoraParaMostrar();

// API (para a saída do Bruno): mesma regra do js/lancamento.js
const API = (() => {
  if (!LOCAL) return 'https://luana-api-88aw.onrender.com';
  let porta = null;
  try { porta = sessionStorage.getItem('nos.apiPort'); } catch { /* nada */ }
  return `http://${location.hostname}:${/^\d{2,5}$/.test(porta || '') ? porta : '3003'}`;
})();

const jaPassou = () => {
  try {
    if (localStorage.getItem('luana_2_0')) return true; // já liberou neste aparelho
    if (sessionStorage.getItem('lancamento_teste') === 'ja') return true; // teste (localhost)
    if (PREVIA && !teste1dia) return true; // prévia do Bruno: já está no 2.0
  } catch { /* sem storage */ }
  return false;
};

// céu: pontinhos de luz feitos com box-shadow (3 camadas que piscam devagar)
function estrelas(n, semente) {
  let s = semente;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (0.35 + r() * 0.65).toFixed(2);
    const cor = r() < 0.15 ? `rgba(255,217,61,${a})` : r() < 0.25 ? `rgba(255,94,138,${a})` : `rgba(255,255,255,${a})`;
    out.push(`${(r() * 100).toFixed(2)}vw ${(r() * 100).toFixed(2)}vh 0 ${r() < 0.2 ? 1 : 0}px ${cor}`);
  }
  return out.join(',');
}

function montarTela(aoVerSite) {
  const tela = document.createElement('div');
  tela.className = 'cv-tela';
  tela.setAttribute('role', 'dialog');
  tela.setAttribute('aria-modal', 'true');
  tela.setAttribute('aria-label', 'contagem pra nossa virada');
  tela.innerHTML = `
    <div class="cv-ceu" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="cv-meio">
      <p class="cv-t1">a nossa virada chega em…</p>
      <p class="cv-relogio" aria-hidden="true"><span>00</span><b>:</b><span>00</span><b>:</b><span>00</span></p>
      <p class="cv-legenda" aria-hidden="true"><span>horas</span><span>min</span><span>seg</span></p>
      <p class="cv-t2">31 de dezembro · meia-noite 🎆</p>
    </div>
    <form class="cv-chave" hidden autocomplete="off"><input inputmode="numeric" pattern="[0-9]*" maxlength="6" aria-label="código" placeholder="••••••"></form>`;
  const camadas = tela.querySelectorAll('.cv-ceu i');
  camadas.forEach((c, i) => { c.style.boxShadow = estrelas([70, 45, 25][i], 7 + i * 101); });
  // saída escondida do Bruno: segurar o relógio 3 s
  const relogio = tela.querySelector('.cv-relogio');
  const form = tela.querySelector('.cv-chave');
  const campo = form.querySelector('input');
  let segura = 0;
  const soltar = () => clearTimeout(segura);
  relogio.addEventListener('pointerdown', () => { soltar(); segura = setTimeout(() => { form.hidden = false; campo.value = ''; campo.focus(); }, 3000); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => relogio.addEventListener(ev, soltar));
  relogio.addEventListener('contextmenu', (e) => e.preventDefault());
  const tentar = async () => {
    const pin = campo.value;
    if (!/^\d{6}$/.test(pin)) return;
    campo.disabled = true;
    try {
      const r = await fetch(`${API}/chat/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'bruno', pin }) });
      const j = r.ok ? await r.json() : null;
      if (j?.token) {
        try { localStorage.setItem('nos.token', JSON.stringify(j.token)); } catch { /* nada */ }
        aoVerSite();
        return;
      }
    } catch { /* sem rede */ }
    campo.disabled = false;
    form.hidden = true;
  };
  campo.addEventListener('input', tentar);
  form.addEventListener('submit', (e) => { e.preventDefault(); tentar(); });
  return tela;
}

export function iniciar() {
  if (jaPassou() || document.querySelector('.contagem-virada')) return;
  if (!teste1dia && LANCAMENTO_2_0 - agora() <= 0 && horaConfirmada() != null) return;

  const el = document.createElement('div');
  el.className = 'contagem-virada';
  el.setAttribute('role', 'note');
  el.innerHTML = '<span class="cv-ini"></span><span class="cv-dias"></span><span class="cv-hora"></span><span class="cv-fim">pra nossa virada 🎆</span>';
  const [ini, dias, hora] = el.children;

  // CSS antes de aparecer (sem piscar sem estilo)
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('../css/contagem-virada.css?v=2', import.meta.url).href;
  const pronto = new Promise((ok) => { css.onload = css.onerror = ok; });
  document.head.appendChild(css);

  let timer = 0;
  let rotulo = '';
  let tela = null;
  let viuSite = false; // só a saída do Bruno: a tela inteira some nesta visita
  // presa: voltar do Android/navegador não sai (empurra o histórico de novo)
  // e o teclado não chega no site (atalhos, easter eggs)
  const prender = (e) => {
    if (!tela) return;
    if (e.type === 'popstate') { history.pushState({ cv: 1 }, '', location.href); return; }
    if (e.target?.closest?.('.cv-chave')) return;
    e.stopImmediatePropagation();
    if (e.key !== 'Tab') e.preventDefault();
  };
  const travar = (on) => {
    const f = on ? 'addEventListener' : 'removeEventListener';
    window[f]('popstate', prender);
    ['keydown', 'keyup', 'keypress'].forEach((ev) => window[f](ev, prender, true));
    if (on) history.pushState({ cv: 1 }, '', location.href);
  };
  const fecharTela = () => {
    if (!tela) return;
    const t = tela;
    tela = null;
    travar(false);
    t.classList.remove('on');
    document.documentElement.classList.remove('cv-tela-on');
    setTimeout(() => t.remove(), 600);
  };
  const sumir = () => {
    clearTimeout(timer);
    el.classList.remove('on');
    fecharTela();
    setTimeout(() => el.remove(), 700);
    document.removeEventListener('visibilitychange', aoVoltar);
  };
  const desenhar = () => {
    const falta = LANCAMENTO_2_0 - agora();
    if (falta <= 0) { sumir(); return false; }
    const d = Math.floor(falta / DIA);
    const resto = falta % DIA;
    const hh = pad(Math.floor(resto / 3600e3));
    const mm = pad(Math.floor((resto % 3600e3) / 60e3));
    const ss = pad(Math.floor((resto % 60e3) / 1000));
    const quase = falta <= DIA;
    // últimas 24 h: tela inteira (até ela pedir para ver o site)
    if (quase && !viuSite && !tela) {
      tela = montarTela(() => { viuSite = true; fecharTela(); });
      document.body.appendChild(tela);
      document.documentElement.classList.add('cv-tela-on');
      travar(true);
      requestAnimationFrame(() => requestAnimationFrame(() => tela?.classList.add('on')));
    }
    if (tela) {
      const [h, m, s] = tela.querySelectorAll('.cv-relogio span');
      h.textContent = hh; m.textContent = mm; s.textContent = ss;
    }
    el.classList.toggle('quase', quase);
    ini.textContent = quase ? 'é hoje! faltam' : 'faltam';
    dias.textContent = d > 0 ? `${d} ${d === 1 ? 'dia' : 'dias'},` : '';
    dias.hidden = d === 0;
    hora.textContent = `${hh}:${mm}:${ss}`;
    // leitor de tela: só o resumo, uma vez por minuto (sem falar a cada segundo)
    const r = `faltam ${d ? `${d} ${d === 1 ? 'dia' : 'dias'} e ` : ''}${Number(hh)} horas e ${Number(mm)} minutos pra nossa virada`;
    if (r !== rotulo) { rotulo = r; el.setAttribute('aria-label', r); tela?.setAttribute('aria-label', r); }
    return true;
  };
  // a cada virada de segundo (alinhado: o número não "pula" dois de uma vez)
  const tic = () => {
    clearTimeout(timer);
    if (!desenhar()) return;
    timer = setTimeout(tic, ((((LANCAMENTO_2_0 - agora()) % 1000) + 1000) % 1000) + 15);
  };
  const aoVoltar = () => {
    if (document.hidden) { clearTimeout(timer); return; }
    sincronizar().finally(tic);
  };

  pronto.then(() => {
    if (!desenhar()) return;
    document.body.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
    tic();
    document.addEventListener('visibilitychange', aoVoltar);
    if (horaConfirmada() == null) sincronizar().then(tic);
  });
}
