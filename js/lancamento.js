// Liberação por horário: a hora vem do SERVIDOR (header Date do próprio site e,
// de reserva, GET /hora da API), então mexer no relógio do celular não libera
// antes. Regra: NADA destrava pelo relógio local. Sem hora confirmada do
// servidor (sem rede, servidor mudo) é "ainda não chegou": fica trancado e tenta
// de novo; só destrava com a hora do servidor. O que já destravou com a hora do
// servidor neste aparelho (`luana_2_0`) continua aberto.
//
// A hora confirmada anda pelo performance.now() (relógio monotônico): trocar a
// hora do celular com a página aberta também não adianta.
//
// Usado pelo site (js/abas.js, js/contagem-virada.js), pelo chat e pelas
// páginas do app (chat/*), e pelos Vídeos/Cartas.
//
// Atalhos de teste SÓ em localhost (guardados no sessionStorage, então valem
// também dentro dos iframes): ?lancamento=ja · ?lancamento=espera · ?lancamento=em5s
//
// PRÉVIA do Bruno (js/previa.js): aparelho marcado em prévia com token do Bruno
// CONFIRMADO PELO SERVIDOR (GET /chat/me) também libera — sem marcar o aparelho
// como liberado (sair da prévia volta tudo ao trancado). Sem a marca nada muda:
// o previa.js nem é baixado. ?previa abre a entrada (código do Bruno).

export const LANCAMENTO_2_0 = new Date('2027-01-01T00:00:00-03:00').getTime();

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const KEY_TESTE = 'lancamento_teste';
const KEY_VISTO = 'luana_2_0'; // já liberou neste aparelho (pela hora do servidor)
const KEY_OFFSET = 'nos_hora_offset'; // última diferença servidor − celular (só para MOSTRAR)
const KEY_OFFSET_VIRADA = 'virada2027_offset'; // a mesma, no formato do virada/js/relogio.js

// ===== prévia do Bruno =====
const PREVIA_MARCADA = (() => { try { return !!localStorage.getItem('nos.previa'); } catch { return false; } })();
let previaMod = null;
const carregarPrevia = () => (previaMod ||= import('./previa.js'));
if (window.top === window && new URLSearchParams(location.search).has('previa')) {
  carregarPrevia().then((m) => m.abrirEntrada()).catch(() => {});
}
// contagem de 1 dia da prévia (?contagem=1dia): o site fica como o dela, trancado
const contagemTeste = () => {
  const p = new URLSearchParams(location.search).get('contagem');
  if (p === '1dia' || p === 'normal') return p === '1dia';
  try { return sessionStorage.getItem('contagem_teste') === '1dia'; } catch { return false; }
};
/** true se o servidor confirma a prévia do Bruno neste aparelho (sem marca: false, sem rede). */
async function previa(prazo) {
  if (!PREVIA_MARCADA) return false;
  try {
    const ok = await (await carregarPrevia()).confirmar({ prazo }); // também põe o selo "prévia"
    return ok && !contagemTeste();
  } catch { return false; }
}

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

// API (reserva da hora): mesma regra do chat/js/config.js (em localhost, ?api=<porta>)
const API = (() => {
  if (!LOCAL) return 'https://luana-api-88aw.onrender.com';
  let porta = new URLSearchParams(location.search).get('api');
  // guarda a porta como o chat/js/config.js: as abas (iframes sem ?api=) usam a mesma API.
  // Sem isso elas caíam na 3003 e, com outra API lá, o 401 apagava o token (só em teste local).
  try {
    if (/^\d{2,5}$/.test(porta || '')) sessionStorage.setItem('nos.apiPort', porta);
    else porta = sessionStorage.getItem('nos.apiPort');
  } catch { /* sem storage */ }
  return `http://${location.hostname}:${/^\d{2,5}$/.test(porta || '') ? porta : '3003'}`;
})();

// fetch com prazo: servidor mudo não segura nada
async function comPrazo(url, opts, ms) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = setTimeout(() => ctl?.abort(), ms);
  try { return await fetch(url, { ...opts, cache: 'no-store', signal: ctl?.signal }); } finally { clearTimeout(t); }
}

// ===== hora confirmada pelo servidor =====
// base = { srv: ms do servidor, perf: performance.now() no mesmo instante }
let base = null;

// Celular que dormiu: o performance.now() para junto e a hora confirmada fica
// para TRÁS (nunca adianta: segue trancado, só que atrasado — a contagem mostraria
// tempo a mais e as 23h chegariam tarde). Quando o relógio do celular anda bem
// diferente do performance.now() desde a última leitura, pergunta a hora de novo
// ao servidor (no máx. a cada 10 s, até ele responder). A base só muda com a
// hora do SERVIDOR: o relógio do celular aqui só serve de aviso.
let marca = null; // { perf, date } na última leitura boa do servidor
let proxConferir = 0;
function conferirSono() {
  if (!base || !marca) return;
  const d = (Date.now() - marca.date) - (performance.now() - marca.perf);
  if (Math.abs(d) < 5000 || performance.now() < proxConferir) return;
  proxConferir = performance.now() + 10000;
  sincronizar();
}

/** hora do servidor agora (ms), ou null se ainda não deu pra confirmar. Síncrono. */
export const horaConfirmada = () => {
  conferirSono();
  return base ? base.srv + (performance.now() - base.perf) : null;
};

function guardar() {
  const off = horaConfirmada() - Date.now();
  try {
    localStorage.setItem(KEY_OFFSET, String(Math.round(off)));
    localStorage.setItem(KEY_OFFSET_VIRADA, JSON.stringify({ off, em: Date.now() }));
  } catch { /* sem storage */ }
}

// 1) header Date do próprio site (HEAD não passa pelo cache dos service workers)
async function doSite() {
  const p0 = performance.now();
  const res = await comPrazo(`${location.pathname}?t=${Date.now()}`, { method: 'HEAD' }, 5000);
  const p1 = performance.now();
  const d = new Date(res.headers.get('Date') || '').getTime();
  if (!Number.isFinite(d)) throw new Error('sem Date');
  // o Date vem truncado no segundo: o meio do segundo, no meio da ida e volta
  return { srv: d + 500, perf: (p0 + p1) / 2 };
}
// 2) reserva: GET /hora da API ({ agora } em ms)
async function daApi() {
  const p0 = performance.now();
  const res = await comPrazo(`${API}/hora`, {}, 8000);
  const p1 = performance.now();
  const j = await res.json();
  if (!Number.isFinite(j?.agora)) throw new Error('sem hora');
  return { srv: j.agora, perf: (p0 + p1) / 2 };
}

let pedido = null;
/** Pergunta a hora ao servidor (uma leitura por vez). Devolve a hora confirmada ou null. */
export function sincronizar() {
  pedido ||= (async () => {
    try {
      base = await doSite().catch(() => daApi());
      marca = { perf: performance.now(), date: Date.now() };
      guardar();
    } catch { /* sem servidor: fica como estava (base antiga continua valendo) */ }
    pedido = null;
    return horaConfirmada();
  })();
  return pedido;
}

/**
 * Hora "de verdade" (servidor), em ms. Rejeita (Error) se não deu pra falar com
 * o servidor — quem usa trata como "ainda não chegou".
 */
export async function agoraServidor() {
  if (!base) await sincronizar();
  const t = horaConfirmada();
  if (t == null) throw new Error('sem hora do servidor');
  return t;
}

/**
 * Hora só para MOSTRAR (contagem na tela): a do servidor se já veio; senão o
 * relógio do celular corrigido pela última diferença conhecida. NUNCA use para
 * decidir se libera.
 */
export function agoraParaMostrar() {
  const h = horaConfirmada();
  if (h != null) return h;
  let off = 0;
  try { off = Number(localStorage.getItem(KEY_OFFSET)) || 0; } catch { /* nada */ }
  return Date.now() + off;
}

const jaVisto = () => {
  try { return !!localStorage.getItem(KEY_VISTO); } catch { return false; }
};
const marcarVisto = () => {
  if (teste) return;
  try { localStorage.setItem(KEY_VISTO, '1'); } catch { /* nada */ }
};

/** quanto falta (ms) — <= 0 = liberado; Infinity = nunca (teste "espera"); null = sem hora do servidor. */
async function falta() {
  if (teste === 'ja') return 0;
  if (teste === 'espera') return Infinity;
  if (teste?.startsWith('em:')) return Number(teste.slice(3)) - Date.now();
  if (jaVisto()) return 0;
  if (await previa(25000)) return 0; // prévia do Bruno (não marca o aparelho)
  const t = await agoraServidor().catch(() => null);
  if (t == null) return null;
  const ms = LANCAMENTO_2_0 - t;
  if (ms <= 0) marcarVisto();
  return ms;
}

/** true se o 2.0 já pode aparecer (só com a hora do servidor, ou já liberado neste aparelho). */
export async function liberado() {
  const ms = await falta();
  return ms != null && ms <= 0;
}

/**
 * Chama cb(aoVivo) quando liberar: na hora, se já liberou (aoVivo = false),
 * ou no instante exato da virada com o site aberto (aoVivo = true).
 * Sem hora do servidor, espera e tenta de novo (a cada 20 s, ao voltar a rede
 * ou ao desbloquear o celular).
 */
export async function quandoLiberar(cb) {
  let t = null;
  let feito = false;
  let viuAntes = false; // viu que ainda faltava: se liberar depois, é "ao vivo"
  const checar = async () => {
    clearTimeout(t);
    if (feito) return;
    let ms;
    if (teste || jaVisto()) ms = await falta();
    else {
      const h = horaConfirmada();
      ms = h == null ? null : LANCAMENTO_2_0 - h;
    }
    if (feito) return;
    if (ms == null) { // sem hora do servidor: trancado, pergunta de novo
      t = setTimeout(() => sincronizar().then(checar), 20000);
      return;
    }
    if (!Number.isFinite(ms)) return; // teste "espera"
    if (ms <= 0) {
      feito = true;
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('online', aoVoltar);
      marcarVisto();
      cb(viuAntes);
      return;
    }
    viuAntes = true;
    // em pedaços: setTimeout longo estoura e o celular dorme no meio
    t = setTimeout(checar, Math.min(ms, 60000));
  };
  // voltou pro site (celular desbloqueado) ou voltou a rede: confere com o servidor
  const aoVoltar = () => {
    if (document.hidden || feito) return;
    if (teste || jaVisto()) { checar(); return; }
    sincronizar().then(checar);
  };
  document.addEventListener('visibilitychange', aoVoltar);
  window.addEventListener('online', aoVoltar);
  // prévia do Bruno: libera assim que o servidor confirmar (API dormindo: tenta
  // de novo a cada 15 s, por uns 3 min), sem marcar o aparelho
  if (!teste && PREVIA_MARCADA && !jaVisto()) {
    const tentarPrevia = async (n) => {
      const ok = await previa(10000);
      if (feito) return;
      if (ok) {
        feito = true;
        clearTimeout(t);
        document.removeEventListener('visibilitychange', aoVoltar);
        window.removeEventListener('online', aoVoltar);
        cb(false);
        return;
      }
      let ainda = false;
      try { ainda = !!localStorage.getItem('nos.previa'); } catch { /* nada */ }
      if (ainda && !contagemTeste() && n < 12) setTimeout(() => tentarPrevia(n + 1), 15000);
    };
    tentarPrevia(0);
  }
  if (!teste && !jaVisto() && !base) await sincronizar();
  checar();
}
