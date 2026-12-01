// Liberação por horário (mesma ideia do js/screens/sunday.js): a hora vem do
// header Date do próprio servidor, então mexer no relógio do celular não
// libera antes. Sem rede, cai no relógio local.
//
// Usado pelo site (js/abas.js), pelo chat (chat/js/app.js) e pelos livros
// (chat/livros/js/app.js).
//
// Atalhos de teste SÓ em localhost (guardados no sessionStorage, então valem
// também dentro dos iframes): ?lancamento=ja · ?lancamento=espera · ?lancamento=em5s

export const LANCAMENTO_2_0 = new Date('2027-01-01T00:00:00-03:00').getTime();

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const KEY_TESTE = 'lancamento_teste';
const KEY_VISTO = 'luana_2_0'; // já liberou neste aparelho (pela hora do servidor)

const teste = (() => {
  if (!LOCAL) return null;
  const p = new URLSearchParams(location.search).get('lancamento');
  try {
    if (p === 'ja' || p === 'espera') sessionStorage.setItem(KEY_TESTE, p);
    else if (p === 'em5s') sessionStorage.setItem(KEY_TESTE, 'em:' + (Date.now() + 5000));
    return sessionStorage.getItem(KEY_TESTE);
  } catch {
    return p === 'em5s' ? 'em:' + (Date.now() + 5000) : p;
  }
})();

// diferença servidor − local, em ms (uma vez por página)
let offsetP = null;
const clockOffset = () => (offsetP ||= fetch(`${location.pathname}?t=${Date.now()}`, { method: 'HEAD', cache: 'no-store' })
  .then((res) => {
    const date = res.headers.get('Date');
    return date ? new Date(date).getTime() - Date.now() : 0;
  })
  .catch(() => 0));

const jaVisto = () => {
  try { return !!localStorage.getItem(KEY_VISTO); } catch { return false; }
};

/** quanto falta (ms) — <= 0 = liberado; Infinity = nunca (teste "espera"). */
async function falta() {
  if (teste === 'ja') return 0;
  if (teste === 'espera') return Infinity;
  if (teste?.startsWith('em:')) return Number(teste.slice(3)) - Date.now();
  if (jaVisto()) return 0;
  const off = await clockOffset();
  const ms = LANCAMENTO_2_0 - (Date.now() + off);
  if (ms <= 0) { try { localStorage.setItem(KEY_VISTO, '1'); } catch { /* nada */ } }
  return ms;
}

/** hora "de verdade" (servidor), em ms. */
export async function agoraServidor() {
  return Date.now() + (await clockOffset());
}

/** true se o 2.0 já pode aparecer. */
export async function liberado() {
  return (await falta()) <= 0;
}

/**
 * Chama cb(aoVivo) quando liberar: na hora, se já liberou (aoVivo = false),
 * ou no instante exato da virada com o site aberto (aoVivo = true).
 */
export async function quandoLiberar(cb) {
  let ms = await falta();
  if (ms <= 0) { cb(false); return; }
  if (!Number.isFinite(ms)) return;
  const alvo = Date.now() + ms; // no relógio local já corrigido pelo servidor
  let t = null;
  let feito = false;
  const checar = () => {
    clearTimeout(t);
    if (feito) return;
    const resta = alvo - Date.now();
    if (resta <= 0) {
      feito = true;
      document.removeEventListener('visibilitychange', checar);
      try { if (!teste) localStorage.setItem(KEY_VISTO, '1'); } catch { /* nada */ }
      cb(true);
      return;
    }
    // em pedaços: setTimeout longo estoura e o celular dorme no meio
    t = setTimeout(checar, Math.min(resta, 60000));
  };
  // voltou pro site (celular desbloqueado): confere na hora
  document.addEventListener('visibilitychange', checar);
  checar();
}
