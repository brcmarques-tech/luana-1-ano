// PRÉVIA só do Bruno no site publicado: ver o 2.0, a apresentação, a contagem de
// 1 dia e a noite da virada antes de 01/01/2027, sem que a Luana consiga.
//
// Quem confirma é o SERVIDOR: o aparelho entra pelo /?previa com o código do
// Bruno (POST /chat/login com user 'bruno' — o código dela não serve, o servidor
// compara com o dele, com as mesmas travas do login normal) e, a cada carga, o
// token é conferido no GET /chat/me (me === 'bruno'). Resultado guardado 15 min
// (cache curto: não atrasa a página). Token recusado ou de outra pessoa: sai da
// prévia na hora. A prévia vence sozinha 12 h depois de entrar.
//
// Este arquivo só é baixado quando o aparelho está marcado (`nos.previa`) ou o
// endereço tem ?previa (js/lancamento.js e virada/js/relogio.js conferem a marca
// antes): para a Luana nada muda, nem uma chamada a mais.

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
export const MARCA = 'nos.previa'; // localStorage: { em } (aparelho em prévia)
const OK = 'nos.previa.ok'; // localStorage: { h, em } (servidor confirmou este token como do Bruno)
const VALIDADE_OK = 15 * 60e3;
const VALIDADE_MARCA = 12 * 3600e3;
// o que é de uma pessoa no chat (igual ao chat/js/config.js)
const PER_USER = ['nos.cache', 'nos.me', 'nos.outbox', 'nos.pushOn'];
// o que a noite e a apresentação guardam no aparelho: a prévia não pode deixar
// o celular dele "já visto" para a noite de verdade
const MARCAS_DA_NOITE = ['virada2027_fogos_vistos', 'virada2027_video_visto', 'virada2027_carta', 'nos.apresentou_2_0'];
// começo da noite na prévia: 10 s antes da meia-noite (hora de Brasília)
export const NOITE_URL = '/virada/?agora=2026-12-31T23:59:50';

// mesma regra do chat/js/config.js
export const API = (() => {
  if (!LOCAL) return 'https://luana-api-88aw.onrender.com';
  let porta = new URLSearchParams(location.search).get('api');
  try { if (!/^\d{2,5}$/.test(porta || '')) porta = sessionStorage.getItem('nos.apiPort'); } catch { /* sem storage */ }
  return `http://${location.hostname}:${/^\d{2,5}$/.test(porta || '') ? porta : '3003'}`;
})();

const ler = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem storage */ } };
const tirar = (...ks) => { try { ks.forEach((k) => localStorage.removeItem(k)); } catch { /* nada */ } };

export const token = () => { const t = ler('nos.token'); return typeof t === 'string' && t ? t : null; };
// impressão do token (não é segredo nenhum: só diz "é o mesmo token de antes?")
const marcaDoToken = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36); };
const recente = (em, validade) => { const idade = Date.now() - Number(em); return Number.isFinite(idade) && idade >= 0 && idade < validade; };

/** aparelho marcado em prévia (ainda dentro das 12 h) e com token. Síncrono, sem rede. */
export function marcado() {
  const m = ler(MARCA);
  return !!(m && recente(m.em, VALIDADE_MARCA) && token());
}

/** servidor confirmou há pouco que este token é do Bruno. Síncrono, sem rede. */
export function confirmadaAgora() {
  if (!marcado()) return false;
  const ok = ler(OK);
  return !!(ok && ok.h === marcaDoToken(token()) && recente(ok.em, VALIDADE_OK));
}

function fetchComPrazo(url, opts, ms) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = setTimeout(() => ctl?.abort(), ms);
  return fetch(url, { ...opts, cache: 'no-store', signal: ctl?.signal }).finally(() => clearTimeout(t));
}

export function limparMarcasDaNoite() {
  tirar(...MARCAS_DA_NOITE);
  try { sessionStorage.removeItem('contagem_teste'); sessionStorage.removeItem('nos_site'); } catch { /* nada */ }
}

// tira tudo da prévia deste aparelho (token revogado no servidor, se der)
async function desfazer(revogar) {
  const t = token();
  if (revogar && t) {
    await fetchComPrazo(`${API}/chat/logout`, { method: 'POST', headers: { Authorization: `Bearer ${t}` } }, 5000).catch(() => {});
  }
  tirar(MARCA, OK, 'nos.token', ...PER_USER);
  limparMarcasDaNoite();
}

let pedido = null;
/**
 * true se o servidor confirma: este aparelho tem token válido do BRUNO.
 * Sem marca: false na hora (sem rede). API dormindo/sem rede: false (tenta de novo depois).
 */
export function confirmar({ prazo = 8000 } = {}) {
  if (!marcado()) {
    if (ler(MARCA)) desfazer(true); // venceu as 12 h: sai sozinha
    return Promise.resolve(false);
  }
  if (confirmadaAgora()) { mostrarSelo(); return Promise.resolve(true); }
  pedido ||= (async () => {
    const t = token();
    try {
      const r = await fetchComPrazo(`${API}/chat/me`, { headers: { Authorization: `Bearer ${t}` } }, prazo);
      if (r.status === 401 || r.status === 403) { await desfazer(false); return false; } // token morto ou não é dele
      if (!r.ok) return false;
      const j = await r.json().catch(() => null);
      if (j?.me !== 'bruno') { await desfazer(false); return false; }
      gravar(OK, { h: marcaDoToken(t), em: Date.now() });
      mostrarSelo();
      return true;
    } catch { return false; } finally { pedido = null; }
  })();
  return pedido;
}

/** entrada pelo /?previa: código do Bruno → token (mesmas travas do login normal). */
export async function entrar(pin) {
  let r;
  try {
    r = await fetchComPrazo(`${API}/chat/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: 'bruno', pin: String(pin) }),
    }, 60000); // o servidor grátis pode estar acordando (~50 s)
  } catch { return { erro: 'sem resposta do servidor, tenta de novo' }; }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.token) return { erro: j?.error || 'não deu, tenta de novo' };
  if (token() !== j.token) tirar(...PER_USER);
  gravar('nos.token', j.token);
  gravar(MARCA, { em: Date.now() });
  gravar(OK, { h: marcaDoToken(j.token), em: Date.now() }); // o login com user 'bruno' acabou de confirmar
  limparMarcasDaNoite();
  return { ok: true };
}

/** "sair da prévia": revoga o token no servidor, limpa as marcas e volta ao site normal. */
export async function sair() {
  await desfazer(true);
  location.replace('/');
}

/** "ver a noite de novo": limpa o que a noite guardou e recomeça dos 10 s. */
export function verNoite() {
  limparMarcasDaNoite();
  location.href = NOITE_URL;
}

// selo "prévia (só você vê)": só na janela de cima (nada dentro dos iframes do app)
let selo = false;
function mostrarSelo() {
  if (selo || window.top !== window) return;
  selo = true;
  import('./previa-ui.js').then((m) => m.selo()).catch(() => { selo = false; });
}

/** tela do /?previa */
export function abrirEntrada() {
  if (window.top !== window) return;
  import('./previa-ui.js').then((m) => m.entrada()).catch(() => {});
}
