// Lembranças — duas abas: 🕰️ Neste dia (carrossel de memórias da mesma data em meses/anos
// anteriores) e 💌 Cápsulas do tempo (trancadas no servidor até a data).
// Login, API, camadas (voltar do Android), folhas e tempo real vêm do núcleo das Fotos.
// ?aba=capsulas abre direto nas cápsulas (clique do push).
import { $, partir, aoAtualizar, params } from '../../fotos/js/nucleo.js';
import * as Dia from './neste-dia.js';

let aba = params.get('aba') === 'capsulas' ? 'capsulas' : 'dia';
let atual = null; // módulo montado
let capsMod = null;
const carregarCaps = () => (capsMod ||= import('./capsulas.js'));

async function mostrar(nova) {
  aba = nova;
  for (const b of document.querySelectorAll('[data-aba]')) {
    const on = b.dataset.aba === nova;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  }
  atual?.desmontar?.();
  const box = $('view');
  box.replaceChildren();
  scrollTo(0, 0);
  if (nova === 'dia') atual = Dia;
  else {
    box.innerHTML = '<div class="sk-cartao sk" style="height:120px"></div><div class="sk-cartao sk" style="height:120px"></div>';
    atual = await carregarCaps();
    if (aba !== nova) return;
    box.replaceChildren();
  }
  atual.montar(box);
}

async function boot() {
  const ok = await partir({ prefixoCache: 'lemb.' });
  if (!ok) { document.querySelector('.abas-lemb').hidden = true; return; }
  document.querySelector('.abas-lemb .seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-aba]');
    if (b && b.dataset.aba !== aba) mostrar(b.dataset.aba);
  });
  aoAtualizar((p) => atual?.aoAtualizar?.(p));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) atual?.aoAtualizar?.({ kind: 'visivel' }); });
  await mostrar(aba);
  // a outra aba fica pronta em segundo plano
  const ocioso = window.requestIdleCallback || ((f) => setTimeout(f, 400));
  ocioso(() => carregarCaps());
  document.documentElement.dataset.ready = '1';
}

boot();
