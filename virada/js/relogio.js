// RELÓGIO da virada: hora do servidor (header Date), igual ao js/screens/sunday.js —
// mexer no relógio do celular não adianta nada. Sem rede, cai no relógio local.
//
// Atalhos de teste (SÓ em localhost):
//   ?virada=antes     → 2 h antes da história começar
//   ?virada=historia  → 23:05 do dia 31
//   ?virada=quase     → faltando 15 s para 00:00 (o relógio anda)
//   ?virada=fogos     → 00:00 em ponto, fogos "ao vivo"
//   ?virada=depois    → 1º de janeiro, 03:00 (abre direto no "Feliz 2027")
//   ?agora=2026-12-31T23:59:30   → qualquer horário (Brasília)
//   ?carta=aberta     → finge que já é 31/12/2027 23:59 só para a carta

import { HORA_HISTORIA, HORA_VIRADA, HORA_CARTA } from './dados.js';

// localhost ou o PC na rede de casa (testar no celular pelo Wi-Fi); em produção nunca
export const ehLocal = ['localhost', '127.0.0.1'].includes(location.hostname) || /^(192\.168|10)\.\d+\.\d+$/.test(location.hostname);
const params = new URLSearchParams(location.search);
export const modoTeste = ehLocal ? params.get('virada') : null;
export const cartaAberta = ehLocal && params.get('carta') === 'aberta';

const ALVOS = {
  antes: HORA_HISTORIA - 2 * 3600e3,
  historia: HORA_HISTORIA + 5 * 60e3,
  quase: HORA_VIRADA - 15e3,
  fogos: HORA_VIRADA,
  depois: HORA_VIRADA + 3 * 3600e3,
};

let offset = 0;

async function offsetServidor() {
  try {
    const res = await fetch(`${location.pathname}?t=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
    const d = res.headers.get('Date');
    if (!d) return 0;
    return new Date(d).getTime() - Date.now();
  } catch {
    return 0;
  }
}

export async function iniciarRelogio() {
  const agoraParam = ehLocal ? params.get('agora') : null;
  if (modoTeste && ALVOS[modoTeste] != null) {
    offset = ALVOS[modoTeste] - Date.now();
  } else if (agoraParam) {
    const t = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(agoraParam) ? agoraParam : `${agoraParam}-03:00`).getTime();
    offset = Number.isFinite(t) ? t - Date.now() : 0;
  } else {
    offset = await offsetServidor();
  }
}

export const agora = () => Date.now() + offset;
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
