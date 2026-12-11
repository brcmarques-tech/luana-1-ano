// "acordando… 💛": o servidor grátis (Render) dorme quando ninguém usa e leva
// ~50 s para acordar. Se uma chamada à API passa de 3 s sem resposta — e a API
// não respondeu nada nos últimos 10 min (cara de servidor dormindo) — aparece um
// aviso carinhoso no topo; some assim que a API responder.
// Sem CSS próprio em arquivo (não mexe no visual das páginas): o estilo vem daqui.
//
// Uso: vigiar(fetch(...)) devolve a mesma promise. chat/js/api.js já usa;
// outros clientes da API (chat/mais/js/api.js, chat/fotos/js/nucleo.js…) podem
// importar e envolver o fetch do mesmo jeito.

const ESPERA = 3000;
const DORMINDO_APOS = 10 * 60e3;
let ultimaResposta = 0; // performance.now() da última resposta da API nesta página
let pendentes = 0;
let el = null;

function aviso(on) {
  if (on && !el) {
    const st = document.createElement('style');
    st.textContent = `.nos-acordando{position:fixed;inset:auto;margin:0;left:50%;top:calc(env(safe-area-inset-top,0px) + 12px);z-index:2147483000;transform:translate(-50%,-8px);opacity:0;transition:opacity .4s ease,transform .4s ease;pointer-events:none;padding:8px 16px;border-radius:999px;background:rgba(26,10,46,.9);border:1px solid rgba(255,94,138,.45);box-shadow:0 8px 22px rgba(0,0,0,.4);color:#fff;font:600 14px/1.2 'Quicksand',system-ui,sans-serif;white-space:nowrap}
.nos-acordando[popover]{border:1px solid rgba(255,94,138,.45);overflow:visible}
.nos-acordando.on{opacity:1;transform:translate(-50%,0)}
.nos-acordando i{font-style:normal;display:inline-block;animation:nos-acordando 1.6s ease-in-out infinite}
@keyframes nos-acordando{0%,100%{transform:scale(1)}50%{transform:scale(1.25)}}
@media (prefers-reduced-motion:reduce){.nos-acordando,.nos-acordando i{transition:none;animation:none}}`;
    document.head.appendChild(st);
    el = document.createElement('div');
    el.className = 'nos-acordando';
    el.setAttribute('role', 'status');
    el.innerHTML = 'acordando… <i>💛</i>';
    // popover = camada do topo: fica por cima até de diálogos e avisos em tela cheia
    if (typeof el.showPopover === 'function') el.setAttribute('popover', 'manual');
    document.body.appendChild(el);
  }
  if (!el) return;
  if (on) {
    try { if (el.popover && !el.matches(':popover-open')) el.showPopover(); } catch { /* sem popover: fica o fixed */ }
    requestAnimationFrame(() => el.classList.add('on'));
  } else el.classList.remove('on');
}

/** Envolve uma chamada à API: se demorar com cara de servidor dormindo, avisa. */
export function vigiar(promessa) {
  const dormindo = !ultimaResposta || performance.now() - ultimaResposta > DORMINDO_APOS;
  if (!dormindo || !navigator.onLine) {
    return promessa.then((r) => { ultimaResposta = performance.now(); return r; });
  }
  pendentes++;
  const t = setTimeout(() => { if (pendentes) aviso(true); }, ESPERA);
  const fim = () => {
    clearTimeout(t);
    pendentes = Math.max(0, pendentes - 1);
    if (!pendentes) aviso(false);
  };
  return promessa.then(
    (r) => { ultimaResposta = performance.now(); fim(); return r; },
    (e) => { fim(); throw e; },
  );
}
