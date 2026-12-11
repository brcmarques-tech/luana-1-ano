// RELÓGIO da virada: hora do servidor (header Date), igual ao js/screens/sunday.js —
// mexer no relógio do celular não adianta nada. Sem rede, usa a última diferença
// servidor − celular medida há pouco (até 6 h) neste aparelho; sem nenhuma, NÃO
// avança pelo relógio do celular: fica antes da história (portão) e pergunta de
// novo ao servidor a cada 15 s.
//
// Atalhos de teste (SÓ em localhost):
//   ?virada=antes     → 2 h antes da história começar
//   ?virada=historia  → 23:05 do dia 31
//   ?virada=quase     → faltando 15 s para 00:00 (o relógio anda)
//   ?virada=fogos     → 00:00 em ponto, fogos "ao vivo"
//   ?virada=depois    → 1º de janeiro, 03:00 (abre direto no "Feliz 2027")
//   ?agora=2026-12-31T23:59:30   → qualquer horário (Brasília)
//   ?carta=aberta     → finge que já é 31/12/2027 23:59 só para a carta
// Também valem na PRÉVIA do Bruno (js/previa.js): aparelho marcado + token do
// Bruno confirmado pelo SERVIDOR (GET /chat/me). Sem a marca nem se pergunta nada.

import { HORA_HISTORIA, HORA_VIRADA, HORA_CARTA } from './dados.js';

// localhost ou o PC na rede de casa (testar no celular pelo Wi-Fi); em produção nunca
export const ehLocal = ['localhost', '127.0.0.1'].includes(location.hostname) || /^(192\.168|10)\.\d+\.\d+$/.test(location.hostname);
const marcadoPrevia = (() => { try { return !ehLocal && !!localStorage.getItem('nos.previa'); } catch { return false; } })();
/** prévia do Bruno confirmada pelo servidor (fora de localhost). */
export const previa = marcadoPrevia
  ? await import('../../js/previa.js').then((m) => m.confirmar({ prazo: 12000 })).catch(() => false)
  : false;
const atalhos = ehLocal || previa;
const params = new URLSearchParams(location.search);
export const modoTeste = atalhos ? params.get('virada') : null;
export const cartaAberta = atalhos && params.get('carta') === 'aberta';

const ALVOS = {
  antes: HORA_HISTORIA - 2 * 3600e3,
  historia: HORA_HISTORIA + 5 * 60e3,
  quase: HORA_VIRADA - 15e3,
  fogos: HORA_VIRADA,
  depois: HORA_VIRADA + 3 * 3600e3,
};

let offset = 0;
let fixo = false;
let confirmado = false; // tem hora do servidor (agora ou guardada há pouco)? // ?agora= / ?virada=: o relógio de teste não é corrigido pelo servidor
const LS_OFFSET = 'virada2027_offset'; // última diferença servidor − celular que deu certo

// fetch com prazo: rede ruim não pode segurar a noite
function comPrazo(url, ms) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = setTimeout(() => ctl?.abort(), ms);
  return fetch(url, { method: 'HEAD', cache: 'no-store', signal: ctl?.signal }).finally(() => clearTimeout(t));
}

// O header Date vem truncado no segundo. Cada amostra dá um intervalo onde a
// hora certa tem que estar; várias amostras espaçadas (pegando a virada do
// segundo do servidor) estreitam a interseção para bem menos de 1 s.
// Devolve null se não deu pra falar com o servidor.
async function offsetServidor(amostras = 1, intervalo = 0) {
  let baixo = -Infinity, alto = Infinity, ok = 0;
  for (let i = 0; i < amostras; i++) {
    if (i && intervalo) await new Promise((r) => setTimeout(r, intervalo));
    try {
      const t0 = Date.now();
      const res = await comPrazo(`${location.pathname}?t=${t0}`, 4000);
      const t1 = Date.now();
      const d = new Date(res.headers.get('Date') || '').getTime();
      if (!Number.isFinite(d)) continue;
      // servidor viu algo entre d e d+1000, num instante entre t0 e t1 (relógio local)
      baixo = Math.max(baixo, d - t1);
      alto = Math.min(alto, d + 1000 - t0);
      ok++;
    } catch { break; } // sem rede: nem tenta as outras
  }
  if (!ok) return null;
  const off = baixo <= alto ? (baixo + alto) / 2 : baixo + 500;
  try { localStorage.setItem(LS_OFFSET, JSON.stringify({ off, em: Date.now() })); } catch { /* sem storage */ }
  return off;
}

// Plano B (sem rede): a última diferença que deu certo neste aparelho, se foi
// medida há menos de 6 h (pelo relógio do celular: adiantar o relógio além
// disso invalida a leitura). Sem nada guardado: null (o relógio do celular não
// decide nada).
const VALIDADE_GUARDADO = 6 * 3600e3;
function offsetGuardado() {
  try {
    const g = JSON.parse(localStorage.getItem(LS_OFFSET) || 'null');
    const idade = g ? Date.now() - g.em : NaN;
    if (g && Number.isFinite(g.off) && idade >= 0 && idade < VALIDADE_GUARDADO) return g.off;
  } catch { /* nada */ }
  return null;
}

export async function iniciarRelogio() {
  const agoraParam = atalhos ? params.get('agora') : null;
  if (modoTeste && ALVOS[modoTeste] != null) {
    offset = ALVOS[modoTeste] - Date.now();
    fixo = true;
  } else if (agoraParam) {
    const t = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(agoraParam) ? agoraParam : `${agoraParam}-03:00`).getTime();
    offset = Number.isFinite(t) ? t - Date.now() : 0;
    fixo = true;
  } else {
    const off = (await offsetServidor()) ?? offsetGuardado();
    confirmado = off != null;
    offset = off ?? 0;
    if (!confirmado) {
      // sem hora nenhuma: pergunta de novo até o servidor responder
      const tentar = () => { if (!confirmado) ressincronizar(); };
      setInterval(tentar, 15e3);
      window.addEventListener('online', tentar);
    }
  }
}

/**
 * Confere de novo com o servidor (ao voltar do bloqueio, de tempos em tempos).
 * Só aceita a correção se `podeMexer(diferença)` deixar — durante a contagem e os
 * fogos o relógio não pula.
 */
let ressincronizando = false;
export async function ressincronizar(podeMexer = () => true) {
  if (fixo || ressincronizando || (confirmado && !navigator.onLine)) return;
  ressincronizando = true;
  try {
    const off = await offsetServidor(4, 280);
    if (off == null) return;
    if (!confirmado) { confirmado = true; offset = off; return; } // primeira hora de verdade: vale na hora
    if (Math.abs(off - offset) > 400 && podeMexer(off - offset)) offset = off;
  } finally { ressincronizando = false; }
}

// Sem hora do servidor, o relógio do celular não passa das 22:59 do dia 31:
// a noite (história, contagem, fogos, vídeo) só anda com a hora confirmada.
const TETO_SEM_SERVIDOR = HORA_HISTORIA - 60e3;
export const agora = () => (confirmado || fixo ? Date.now() + offset : Math.min(Date.now() + offset, TETO_SEM_SERVIDOR));
export const temHoraDoServidor = () => confirmado || fixo;
export const agoraCarta = () => (cartaAberta ? HORA_CARTA + 1000 : agora());

export const pad = (n) => String(n).padStart(2, '0');
export function partes(ms) {
  const d = Math.max(0, ms);
  return {
    dias: Math.floor(d / 86400e3),
    horas: Math.floor((d % 86400e3) / 3600e3),
    min: Math.floor((d % 3600e3) / 60e3),
    seg: Math.floor((d % 60e3) / 1000),
  };
}
