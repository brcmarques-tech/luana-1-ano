// GUARDAR A MEIA-NOITE NO CELULAR: durante a espera (23h → 00h) baixa, devagar
// e em ordem de importância, tudo que a meia-noite usa — sons dos fogos, fotos
// que abrem nos fogos, a música da virada, o vídeo "Nossa virada", a página e o
// código — para o Cache Storage. O service worker do site (/sw.js) serve daqui
// quando a rede falha (e responde Range para <video>/<audio>). Assim, se a
// internet cair às 23:59, fogos, vídeo e "Feliz 2027" funcionam do mesmo jeito.

import { MUSICAS, PLAYLIST_ESPERA, MUSICA_VIRADA, FOTOS_FOGOS, NOSSA_VIRADA, CAPITULOS } from './dados.js';
import { SONS } from './audio.js';

const CACHE = 'nos-virada-v1'; // o mesmo nome do sw.js

/** registra o SW do site também por aqui (quem abriu direto em /virada/) */
export function registrarSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// em ordem: o que não pode faltar à meia-noite vem primeiro
function lista() {
  const urls = [];
  const add = (u) => {
    if (!u) return;
    const abs = new URL(u, location.href);
    abs.hash = '';
    if (!urls.includes(abs.href)) urls.push(abs.href);
  };
  add(location.pathname); // a página (sem ?agora= etc.)
  // o código e o estilo que a página carregou (com o ?v= que estiver valendo)
  for (const e of performance.getEntriesByType('resource')) {
    const u = new URL(e.name);
    if (u.origin === location.origin && /\.(js|css)$/.test(u.pathname)) add(u.href);
    if (/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) add(u.href);
  }
  add('js/historia.js'); // import dinâmico (só baixa se ela abrir os stories)
  Object.values(SONS).forEach(add);
  FOTOS_FOGOS.forEach(add);
  add(NOSSA_VIRADA?.capa);
  add(MUSICAS[MUSICA_VIRADA.id]?.src);
  add(NOSSA_VIRADA?.video);
  // depois: o que já é bonus (stories e o resto da playlist)
  CAPITULOS.filter((c) => c.texto).forEach((c) => { (c.fotos || []).forEach(add); add(c.fundo); });
  PLAYLIST_ESPERA.forEach((id) => add(MUSICAS[id]?.src));
  return urls;
}

let rodando = null;

/**
 * Baixa o que falta. aoProgresso(feitos, total). Devolve true quando está tudo
 * guardado. Pode chamar de novo à vontade (só baixa o que falta).
 */
export function guardarTudo(aoProgresso) {
  if (rodando) return rodando;
  rodando = (async () => {
    if (!('caches' in window)) return false;
    try { await navigator.storage?.persist?.(); } catch { /* o navegador decide */ }
    const cache = await caches.open(CACHE);
    const urls = lista();
    let feitos = 0;
    // as fontes (Google) baixam aos pedaços, só quando uma letra aparece: lê o CSS
    // delas e guarda todos os arquivos (sem isso, sem rede a letra cai na do sistema)
    for (const css of urls.filter((u) => u.startsWith('https://fonts.googleapis.com/'))) {
      try {
        const r = (await cache.match(css)) || (await fetch(css, { mode: 'cors', credentials: 'omit' }));
        const txt = await r.clone().text();
        for (const m of txt.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)) if (!urls.includes(m[1])) urls.push(m[1]);
      } catch { /* sem rede agora: na próxima rodada */ }
    }
    for (const u of urls) {
      if (await cache.match(u, { ignoreVary: true })) { feitos++; aoProgresso?.(feitos, urls.length); continue; }
      if (!navigator.onLine) continue;
      try {
        const outra = new URL(u).origin !== location.origin;
        // o header avisa o SW pra não responder do cache nem guardar de novo (quem guarda é aqui)
        const r = await fetch(u, outra
          ? { mode: 'cors', credentials: 'omit', priority: 'low' }
          : { headers: { 'x-virada-guardar': '1' }, priority: 'low', cache: 'no-cache' });
        if (r.status === 200) { await cache.put(u, r); feitos++; }
      } catch { /* rede caiu no meio: tenta de novo na próxima rodada */ }
      aoProgresso?.(feitos, urls.length);
    }
    return feitos === urls.length;
  })().finally(() => { rodando = null; });
  return rodando;
}
