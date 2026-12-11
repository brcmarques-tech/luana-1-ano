// Selo "faltam 20 dias, 23:41:05 pra nossa virada 🎆" no site, até a virada.
// Atualiza a cada segundo pela hora do SERVIDOR (js/lancamento.js); enquanto ela
// não vem, mostra pelo relógio do celular corrigido pela última diferença
// conhecida (só para mostrar — liberar algo nunca depende disto).
// Nas últimas 24 h fica mais chamativo; às 23h do dia 31 o js/abas.js leva o
// site para /virada/. Depois da virada não aparece mais. Sem spoiler.
import { LANCAMENTO_2_0, horaConfirmada, sincronizar, agoraParaMostrar } from './lancamento.js';

const DIA = 86400e3;
const pad = (n) => String(n).padStart(2, '0');

const jaPassou = () => {
  try {
    if (localStorage.getItem('luana_2_0')) return true; // já liberou neste aparelho
    if (sessionStorage.getItem('lancamento_teste') === 'ja') return true; // teste (localhost)
  } catch { /* sem storage */ }
  return false;
};

export function iniciar() {
  if (jaPassou() || document.querySelector('.contagem-virada')) return;
  if (LANCAMENTO_2_0 - agoraParaMostrar() <= 0 && horaConfirmada() != null) return;

  const el = document.createElement('div');
  el.className = 'contagem-virada';
  el.setAttribute('role', 'note');
  el.innerHTML = '<span class="cv-ini"></span><span class="cv-dias"></span><span class="cv-hora"></span><span class="cv-fim">pra nossa virada 🎆</span>';
  const [ini, dias, hora] = el.children;

  // CSS antes de aparecer (sem piscar sem estilo)
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('../css/contagem-virada.css?v=1', import.meta.url).href;
  const pronto = new Promise((ok) => { css.onload = css.onerror = ok; });
  document.head.appendChild(css);

  let timer = 0;
  let rotulo = '';
  const sumir = () => {
    clearTimeout(timer);
    el.classList.remove('on');
    setTimeout(() => el.remove(), 700);
    document.removeEventListener('visibilitychange', aoVoltar);
  };
  const desenhar = () => {
    const confirmada = horaConfirmada();
    const falta = LANCAMENTO_2_0 - (confirmada ?? agoraParaMostrar());
    if (falta <= 0) { sumir(); return false; }
    const d = Math.floor(falta / DIA);
    const resto = falta % DIA;
    const hms = `${pad(Math.floor(resto / 3600e3))}:${pad(Math.floor((resto % 3600e3) / 60e3))}:${pad(Math.floor((resto % 60e3) / 1000))}`;
    const quase = falta <= DIA;
    el.classList.toggle('quase', quase);
    ini.textContent = quase ? 'é hoje! faltam' : 'faltam';
    dias.textContent = d > 0 ? `${d} ${d === 1 ? 'dia' : 'dias'},` : '';
    dias.hidden = d === 0;
    hora.textContent = hms;
    // leitor de tela: só o resumo, uma vez por minuto (sem falar a cada segundo)
    const r = `faltam ${d ? `${d} ${d === 1 ? 'dia' : 'dias'} e ` : ''}${Math.floor(resto / 3600e3)} horas e ${Math.floor((resto % 3600e3) / 60e3)} minutos pra nossa virada`;
    if (r !== rotulo) { rotulo = r; el.setAttribute('aria-label', r); }
    return true;
  };
  // a cada virada de segundo (alinhado: o número não "pula" dois de uma vez)
  const tic = () => {
    if (!desenhar()) return;
    const agora = horaConfirmada() ?? agoraParaMostrar();
    timer = setTimeout(tic, ((((LANCAMENTO_2_0 - agora) % 1000) + 1000) % 1000) + 15);
  };
  const aoVoltar = () => {
    if (document.hidden) { clearTimeout(timer); return; }
    sincronizar().finally(() => { clearTimeout(timer); tic(); });
  };

  pronto.then(() => {
    if (!desenhar()) return;
    document.body.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
    tic();
    document.addEventListener('visibilitychange', aoVoltar);
    if (horaConfirmada() == null) sincronizar().then(() => { clearTimeout(timer); tic(); });
  });
}
