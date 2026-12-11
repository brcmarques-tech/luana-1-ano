// Liga a barra de abas do app (js/app-tabs.js) só a partir do lançamento.
// Antes disso não baixa nada além deste arquivo e do lancamento.js: nem o CSS
// da barra, nem o módulo, nem o chat. Na virada, com o site aberto, a barra
// entra sozinha (sem recarregar a página).

import { quandoLiberar, horaConfirmada, sincronizar } from './lancamento.js';

// Noite da virada: das 23h do dia 31 às 2h do dia 1º o site vira a contagem
// (/virada/). Até a meia-noite não tem saída; depois dela, quem volta pelo
// "abrir o nosso app" vem com ?site=1 (vale pra sessão inteira). Com o site já
// aberto antes das 23h, ele vai sozinho na hora. Teste só em localhost: ?noite=ja
// Só pela hora do SERVIDOR (js/lancamento.js): sem resposta dele, o site fica
// como está e pergunta de novo — o relógio do celular não decide nada.
const NOITE_DE = new Date('2026-12-31T23:00:00-03:00').getTime();
const MEIA_NOITE = new Date('2027-01-01T00:00:00-03:00').getTime();
const NOITE_ATE = new Date('2027-01-01T02:00:00-03:00').getTime();
(async () => {
  const qs = new URLSearchParams(location.search);
  let voltouPeloApp = false;
  try {
    if (qs.get('site') === '1') sessionStorage.setItem('nos_site', '1');
    voltouPeloApp = !!sessionStorage.getItem('nos_site');
  } catch { /* sem storage: segue a regra do horário */ }
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const p0 = performance.now();
  const hora = local && qs.get('noite') === 'ja' ? () => NOITE_DE + (performance.now() - p0) : horaConfirmada;
  if (hora() == null) await sincronizar();
  // true = foi (ou não tem mais o que esperar nesta noite)
  const checar = () => {
    const t = hora();
    if (t == null) return false;
    if (t >= NOITE_ATE || (voltouPeloApp && t >= MEIA_NOITE)) return true;
    if (t < NOITE_DE) return false;
    location.replace('/virada/');
    return true;
  };
  // site aberto antes das 23h: vai sozinho na hora (em pedaços: o celular dorme)
  let timer = null;
  const esperar = async () => {
    clearTimeout(timer);
    if (hora() == null) await sincronizar(); // sem hora do servidor: pergunta de novo
    if (checar()) return;
    const t = hora();
    clearTimeout(timer);
    timer = setTimeout(esperar, t == null ? 20_000 : Math.max(500, Math.min(60_000, NOITE_DE - t)));
  };
  if (checar()) return;
  esperar();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    sincronizar().then(() => { if (!checar()) esperar(); });
  });
})();

const css = (href) => new Promise((resolve) => {
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = href;
  l.onload = l.onerror = () => resolve();
  document.head.appendChild(l);
});

quandoLiberar(async (aoVivo) => {
  // CSS antes da barra: nada de piscar sem estilo
  const [, m] = await Promise.all([css('css/app-tabs.css?v=2'), import('./app-tabs.js?v=2')]);
  m.iniciar({ aoVivo });
});
