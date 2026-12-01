// Liga a barra de abas do app (js/app-tabs.js) só a partir do lançamento.
// Antes disso não baixa nada além deste arquivo e do lancamento.js: nem o CSS
// da barra, nem o módulo, nem o chat. Na virada, com o site aberto, a barra
// entra sozinha (sem recarregar a página).

import { quandoLiberar } from './lancamento.js';

const css = (href) => new Promise((resolve) => {
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = href;
  l.onload = l.onerror = () => resolve();
  document.head.appendChild(l);
});

quandoLiberar(async (aoVivo) => {
  // CSS antes da barra: nada de piscar sem estilo
  const [, m] = await Promise.all([css('css/app-tabs.css?v=1'), import('./app-tabs.js?v=1')]);
  m.iniciar({ aoVivo });
});
