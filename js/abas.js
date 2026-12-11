// Liga a barra de abas do app (js/app-tabs.js) só a partir do lançamento.
// Antes disso não baixa nada além deste arquivo e do lancamento.js: nem o CSS
// da barra, nem o módulo, nem o chat. Na virada, com o site aberto, a barra
// entra sozinha (sem recarregar a página).

import { quandoLiberar, agoraServidor } from './lancamento.js';

// Noite da virada: das 23h do dia 31 às 2h do dia 1º o site vira a contagem
// (/virada/). Até a meia-noite não tem saída; depois dela, quem volta pelo
// "abrir o nosso app" vem com ?site=1 (vale pra sessão inteira). Com o site já
// aberto antes das 23h, ele vai sozinho na hora. Teste só em localhost: ?noite=ja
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
  // rede ruim não segura o site: 4 s sem resposta do servidor → relógio do celular
  const t0 = local && qs.get('noite') === 'ja' ? NOITE_DE
    : await Promise.race([agoraServidor(), new Promise((r) => setTimeout(() => r(Date.now()), 4000))]);
  const offset = t0 - Date.now();
  const checar = () => {
    const t = Date.now() + offset;
    if (t < NOITE_DE || t >= NOITE_ATE) return false;
    if (voltouPeloApp && t >= MEIA_NOITE) return false;
    location.replace('/virada/');
    return true;
  };
  if (checar() || t0 >= NOITE_DE) return;
  // site aberto antes das 23h: vai sozinho na hora (em pedaços: o celular dorme)
  const esperar = () => {
    if (checar()) return;
    setTimeout(esperar, Math.max(500, Math.min(60_000, NOITE_DE - (Date.now() + offset))));
  };
  esperar();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checar(); });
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
