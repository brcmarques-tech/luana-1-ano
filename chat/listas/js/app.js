// "Nossas listas" (Nós 2.0): 🎬 Filmes · 📍 Lugares · 🎁 Presentes (secretos) · 📝 Listas livres.
// Atalho do Mais: /chat/listas/?embed=1 (?seg=filmes|lugares|presentes|livres abre já no segmento).
// Login, camadas (voltar do Android / do site), folhas e tempo real vêm de chat/fotos/js/nucleo.js.
import { partir, aoAtualizar, params, $, cache } from '../../fotos/js/nucleo.js';

const SEGS = {
  filmes: { mod: () => import('./filmes.js'), kinds: ['filme'] },
  lugares: { mod: () => import('./lugares.js'), kinds: ['lugar'] },
  presentes: { mod: () => import('./presentes.js'), kinds: ['presente'] },
  livres: { mod: () => import('./livres.js'), kinds: ['lista'] },
};

let seg = null;
let inst = null;
const montados = {}; // seg -> módulo (as coleções ficam vivas entre trocas)

async function abrir(nome) {
  if (!SEGS[nome]) nome = 'filmes';
  if (seg === nome && inst) return;
  seg = nome;
  cache.set('listas.seg', nome);
  for (const b of document.querySelectorAll('#segs [data-seg]')) {
    const on = b.dataset.seg === nome;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  }
  try { inst?.destroy?.(); } catch (e) { console.error(e); }
  inst = null;
  const view = $('view');
  const mod = montados[nome] || (montados[nome] = await SEGS[nome].mod());
  if (seg !== nome) return;
  view.replaceChildren();
  window.scrollTo(0, 0);
  try { inst = mod.montar(view); } catch (e) {
    console.error(e);
    view.innerHTML = '<div class="vazio"><div class="grande">😕</div><h3>Algo deu errado</h3><p>Tente abrir de novo.</p></div>';
  }
}

// os segmentos grudam logo abaixo do topo (altura muda com embed / safe-area)
function medirTopo() {
  const t = document.querySelector('.top');
  if (!t) return;
  const medir = () => document.documentElement.style.setProperty('--topo', t.offsetHeight + 'px');
  medir();
  if (window.ResizeObserver) new ResizeObserver(medir).observe(t);
}

async function boot() {
  medirTopo();
  if (!(await partir({ prefixoCache: 'listas.' }))) {
    document.body.classList.add('sem-login');
    return;
  }
  $('segs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-seg]');
    if (b) abrir(b.dataset.seg);
  });
  // tempo real: o segmento da vez revalida; os outros, quando forem abertos
  aoAtualizar((p) => {
    for (const [nome, s] of Object.entries(SEGS)) {
      if (p.kind !== 'reconnect' && !s.kinds.includes(p.kind)) continue;
      montados[nome]?.aoMudarServidor?.(p);
    }
  });
  await abrir(params.get('seg') || cache.get('listas.seg') || 'filmes');
  document.documentElement.dataset.ready = '1';
  // pré-carrega os outros segmentos quando o aparelho estiver livre
  const ocioso = window.requestIdleCallback || ((f) => setTimeout(f, 400));
  ocioso(() => { for (const [nome, s] of Object.entries(SEGS)) if (!montados[nome]) s.mod().then((m) => { montados[nome] = montados[nome] || m; m.preCarregar?.(); }); });
}

boot();
window.__listas = { abrir, get seg() { return seg; } };
