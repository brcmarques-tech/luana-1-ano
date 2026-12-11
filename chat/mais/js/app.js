// Mais — a 5ª aba do app (grade de atalhos grandes).
//
// Atalhos "nativos" (telas desta página): ⏳ Nossas datas · 🌠 Lista de sonhos · 💌 Cartas.
// Atalhos em quadro (iframe dentro do Mais, guardado vivo depois de aberto):
//   🖼️ Fotos → /chat/fotos/?embed=1 · 📚 Livros → /chat/livros/?embed=1 · 🎮 Jogos → /chat/jogar/?embed=1 (3 abas)
//   🎬 Vídeos do app → /chat/videos/?embed=1
// E o 🔊/🔇 Som: o mudo do app inteiro (js/som.js, vale para o site e todas as abas).
//
// Embutido no site (?embed=1) o Mais é um "mini-site": repassa o protocolo das
// abas (js/app-tabs.js) para o quadro aberto e soma as profundidades:
//   profundidade = (atalho aberto ? 1 : 0) + (quadro ? profundidade do quadro : folhas abertas)
//   site → Mais: nos:visible · nos:pop · nos:abrir {item}
//   Mais → site: nos:depth · nos:keyboard · nos:tab · nos:home
// Aberto direto (/chat/mais/), as mesmas camadas usam o histórico do navegador.
// ?ir=<item> abre já no atalho (o site usa para ?aba=livros|fotos).
import { S, MOCK, params, iniciar, carregarMe, api, cache } from './api.js';
import { $, esc, toast, ligarCamadas, hojeISO, diaN, plural } from './ui.js';
import { mudo, setMudo, aoMudar } from '../../../js/som.js';
import { liberado } from '../../../js/lancamento.js';
import { estiloCapa, revalidarCapas, ligarTempoReal } from './capas.js';

const EMBED = params.get('embed') === '1' && window.parent !== window;
const toParent = (msg) => { try { window.parent.postMessage(msg, location.origin); } catch { /* nada */ } };
const comMock = (u) => (MOCK ? u + '&mock=1' : u);

const ITENS = {
  // álbum solto saiu (pedido do Bruno): as fotos vivem só no mapa, na linha do tempo, nos jogos etc.
  fotos: { emoji: '🖼️', titulo: 'Nossas fotos', sub: 'o álbum de vocês', capa: '/assets/img/game-12.jpg', quadro: '/chat/fotos/?embed=1' },
  livros: { emoji: '📚', titulo: 'Livros', sub: 'a estante dos dois', capa: '/assets/img/timeline-07.jpg', quadro: '/chat/livros/?embed=1' },
  videos: { emoji: '🎬', titulo: 'Vídeos do app', sub: 'os vídeos que fizemos', capa: '/assets/img/timeline-04.jpg', quadro: '/chat/videos/?embed=1' },
  // os 3 de jogos (jogamos, adois, jogos) viraram um só: /chat/jogar/ com 3 abas internas
  jogar: { emoji: '🎮', titulo: 'Jogos', sub: 'os que jogamos, a dois e os joguinhos', capa: '/assets/img/game-08.jpg', quadro: '/chat/jogar/?embed=1' },
  datas: { emoji: '⏳', titulo: 'Nossas datas', sub: 'contadores e marcos', capa: '/assets/img/timeline-01.jpg', mod: () => import('./datas.js') },
  sonhos: { emoji: '🌠', titulo: 'Lista de sonhos', sub: 'o que vamos viver juntos', capa: '/assets/img/timeline-10.jpg', mod: () => import('./sonhos.js') },
  cartas: { emoji: '💌', titulo: 'Cartas “abra quando…”', sub: 'surpresas guardadas', capa: '/assets/img/começo-3.jpg', mod: () => import('./cartas.js') },
  lembrancas: { emoji: '🕰️', titulo: 'Lembranças', sub: 'neste dia e cápsulas do tempo', capa: '/assets/img/timeline-02.jpg', quadro: '/chat/lembrancas/?embed=1' },
  listas: { emoji: '📝', titulo: 'Nossas listas', sub: 'filmes, lugares, presentes e mais', capa: '/assets/img/timeline-05.jpg', quadro: '/chat/listas/?embed=1' },
};
const ORDEM = ['lembrancas', 'jogar', 'livros', 'listas', 'datas', 'sonhos', 'cartas', 'videos'];
// nomes antigos (links do site, ?aba=, ?ir=) abrem o atalho novo
const APELIDO = { jogamos: 'jogar', adois: 'jogar', jogos: 'jogar' };
const itemDe = (k) => (ITENS[k] ? k : ITENS[APELIDO[k]] ? APELIDO[k] : null);

// ===== estado das camadas =====
let tela = null; // atalho aberto
let inst = null; // tela nativa montada
const pilha = []; // folhas abertas por cima da tela nativa: { sumir }
const quadros = {}; // item -> iframe
let filho = 0; // profundidade dentro do quadro aberto
let visivel = !EMBED;
let logado = false;
let meP = null;
// ☁️ Armazenamento: só o Bruno (cartão no topo da grade, js/uso.js)
let uso = null;
function ligarUso() {
  if (S.me !== 'bruno' || uso || !logado) return;
  uso = import('./uso.js').then((m) => { m.montarUso($('uso-slot')); return m; }).catch(() => null);
}

const ehQuadro = () => !!(tela && ITENS[tela].quadro);
const prof = () => (tela ? 1 : 0) + (ehQuadro() ? filho : pilha.length);

// avisa a profundidade nova (embutido). Aberto direto, só o atalho entra no
// histórico do navegador (voltar = grade); as folhas fecham pelo ✕.
let profAvisada = 0;
let ignorarPop = 0;
function informar() {
  const p = prof();
  if (EMBED) { if (p !== profAvisada) { profAvisada = p; toParent({ type: 'nos:depth', depth: p }); } return; }
  const quer = tela ? 1 : 0;
  const h = history.state?.d | 0;
  if (quer > h) history.pushState({ d: 1 }, '');
  else if (quer < h) { ignorarPop += 1; history.back(); }
}

// fecha camadas até sobrar a profundidade d (voltar do Android / do navegador)
function popTo(d) {
  d = Math.max(0, d | 0);
  if (ehQuadro() && d >= 1) {
    if (filho > d - 1) { filho = d - 1; postFilho({ type: 'nos:pop', depth: filho }); }
    return;
  }
  while (pilha.length && prof() > d) pilha.pop().sumir();
  if (d === 0 && tela) fecharTela();
  if (EMBED) profAvisada = prof();
}

// ação do usuário (✕, ←, Esc): fecha até d e avisa
function voltarPara(d) {
  popTo(d);
  // o popTo já marca a profundidade como avisada (é o caminho do voltar do site);
  // aqui quem fechou foi o ✕/salvar, então o site ainda não sabe: avisa de novo
  if (EMBED) profAvisada = -1;
  informar();
}

ligarCamadas({
  abrir(sumir) {
    const e = { sumir };
    pilha.push(e);
    informar();
    return () => {
      const i = pilha.indexOf(e);
      if (i < 0) return;
      if (i === pilha.length - 1) voltarPara(prof() - 1);
      else { pilha.splice(i, 1); sumir(); informar(); }
    };
  },
});

// ===== quadros (iframes dos atalhos Fotos/Livros/Jogos) =====
const postFilho = (msg) => { try { quadros[tela]?.contentWindow?.postMessage(msg, location.origin); } catch { /* nada */ } };
const contarVisivel = () => {
  for (const [item, f] of Object.entries(quadros)) {
    try { f.contentWindow.postMessage({ type: 'nos:visible', visible: visivel && tela === item && !document.hidden }, location.origin); } catch { /* nada */ }
  }
};
const chegando = (it) => `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#1a0a2e;color:#fff;font-family:Quicksand,system-ui,sans-serif}body{display:grid;place-items:center;text-align:center}
.b{font-size:60px;animation:f 2.6s ease-in-out infinite}h1{font:700 32px/1.1 Caveat,cursive;color:#ffd93d;margin:12px 0 6px}p{margin:0 28px;color:#e0d5f0}
@keyframes f{50%{transform:translateY(-10px)}}</style></head><body><div><div class="b">${it.emoji}</div><h1>${it.titulo}</h1><p>chegando… 💛</p></div></body></html>`;

function quadro(item) {
  if (quadros[item]) return quadros[item];
  const it = ITENS[item];
  const f = document.createElement('iframe');
  f.title = it.titulo;
  f.dataset.item = item;
  f.setAttribute('allow', 'camera; microphone; geolocation; clipboard-write; fullscreen; autoplay');
  const url = comMock(it.quadro);
  fetch(url, { method: 'HEAD', cache: 'no-store' }).then((r) => r.ok, () => true).then((ok) => {
    if (ok) f.src = url; else f.srcdoc = chegando(it);
  });
  f.addEventListener('load', () => {
    if (filho && tela === item) { filho = 0; informar(); }
    contarVisivel();
  });
  $('quadros').appendChild(f);
  quadros[item] = f;
  return f;
}

// ===== abrir / fechar atalho =====
async function abrir(item) {
  const it = ITENS[item];
  if (!it || tela === item) return;
  if (tela || pilha.length) popTo(0); // sai também do modo edição das capas
  tela = item;
  document.body.dataset.tela = item;
  $('top-title').textContent = it.titulo;
  $('top').hidden = false;
  $('grade').hidden = true;
  if (it.quadro) {
    filho = 0;
    const f = quadro(item);
    for (const q of Object.values(quadros)) q.classList.toggle('on', q === f);
    $('quadros').hidden = false;
    $('tela').hidden = true;
    contarVisivel();
  } else {
    $('quadros').hidden = true;
    const box = $('tela');
    box.hidden = false;
    box.replaceChildren();
    box.scrollTop = 0;
    if (!logado) mostrarPortao(box);
    else {
      box.innerHTML = '<div class="carregando"><span></span><span></span><span></span></div>';
      const mod = await it.mod();
      if (tela !== item) return;
      box.replaceChildren();
      try { inst = mod.montar(box); } catch (e) {
        console.error(e);
        box.innerHTML = '<p class="vazio">Algo deu errado nesta tela. 😕</p>';
      }
    }
  }
  informar();
}

function fecharTela() {
  const era = tela;
  tela = null;
  delete document.body.dataset.tela;
  try { inst?.destroy?.(); } catch (e) { console.error(e); }
  inst = null;
  $('tela').hidden = true;
  $('tela').replaceChildren();
  $('quadros').hidden = true;
  $('top').hidden = true;
  $('grade').hidden = false;
  if (era && ITENS[era].quadro) {
    // volta o quadro para a raiz dele (fica vivo para reabrir na hora)
    try { quadros[era]?.contentWindow?.postMessage({ type: 'nos:pop', depth: 0 }, location.origin); } catch { /* nada */ }
    filho = 0;
    contarVisivel();
  }
  pintarSubs();
  uso?.then((m) => m?.atualizar());
}

function mostrarPortao(box) {
  box.innerHTML = `<div class="portao"><div class="portao-emoji">💛</div><h2>Entre pelo chat primeiro</h2>
    <p>O Mais usa o mesmo login da conversa. Entre lá e volte aqui.</p>
    <a class="btn primario" href="../" id="ir-chat">Ir para o chat</a></div>`;
  $('ir-chat').addEventListener('click', (e) => {
    if (!EMBED) return;
    e.preventDefault();
    toParent({ type: 'nos:tab', tab: 'conversa' });
  });
}

// ===== grade =====
const SOM_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const SOM_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5m0-5-5 5"/></svg>';

function montarGrade() {
  $('grade').innerHTML = `<header class="grade-topo"><h1>Mais <span>💛</span></h1><p>tudo que é nosso, num lugar só</p></header>
    <div id="uso-slot" class="uso-slot" hidden></div>
    <div class="atalhos">${ORDEM.map((k, i) => {
      const it = ITENS[k];
      return `<a class="atalho" href="?ir=${k}" data-item="${k}" style="--i:${i};${estiloCapa(k, it.capa)}">
        <span class="atalho-emoji" aria-hidden="true">${it.emoji}</span>
        <span class="atalho-txt"><strong>${esc(it.titulo)}</strong><small data-sub="${k}">${esc(it.sub)}</small></span>
        <span class="atalho-badge" data-badge="${k}" hidden></span><span class="capa-selo" aria-hidden="true">📷 trocar</span></a>`;
    }).join('')}</div>
    ${logado && !MOCK ? '<button type="button" class="capas-editar" id="capas-editar">✏️ trocar as fotos do menu</button>' : ''}
    <button type="button" class="som" id="som"></button>`;
  $('grade').addEventListener('click', (e) => {
    if (e.target.closest('#capas-editar')) { import('./capas-editar.js').then((m) => m.alternar()); return; }
    const a = e.target.closest('[data-item]');
    if (!a) return;
    e.preventDefault();
    // modo edição: o toque troca a capa em vez de abrir o atalho
    if (document.body.classList.contains('editando-capas')) { import('./capas-editar.js').then((m) => m.tocar(a.dataset.item, ITENS[a.dataset.item])); return; }
    abrir(a.dataset.item);
  });
  const pintaSom = () => {
    const m = mudo();
    const b = $('som');
    b.classList.toggle('mudo', m);
    b.setAttribute('aria-pressed', String(m));
    b.innerHTML = `<span class="som-ico">${m ? SOM_OFF : SOM_ON}</span><span class="som-txt"><strong>${m ? 'App no mudo 🔇' : 'Som ligado 🔊'}</strong>
      <small>${m ? 'toque para ligar o som de novo' : 'toque para deixar o app todo sem som'}</small></span><span class="som-chave" aria-hidden="true"></span>`;
  };
  pintaSom();
  $('som').addEventListener('click', () => { setMudo(!mudo()); toast(mudo() ? 'App no mudo 🔇' : 'Som ligado 🔊', 1600); });
  aoMudar(pintaSom);
}

// legendas vivas dos atalhos (do cache; revalidado em segundo plano)
function pintarSubs() {
  const sub = (k, txt) => { const el = document.querySelector(`[data-sub="${k}"]`); if (el && txt) el.textContent = txt; };
  const badge = (k, n) => { const el = document.querySelector(`[data-badge="${k}"]`); if (el) { el.hidden = !n; el.textContent = n; } };
  const datas = cache.get('dates');
  const inicio = datas?.find?.((d) => d.kind === 'namoro')?.date || '2025-06-17';
  sub('datas', `${plural(diaN(hojeISO()) - diaN(inicio), 'dia', 'dias')} juntos 💛`);
  const sonhos = cache.get('dreams');
  if (Array.isArray(sonhos)) {
    const falta = sonhos.filter((d) => !d.done).length;
    const feitos = sonhos.length - falta;
    sub('sonhos', sonhos.length ? `${plural(falta, 'sonho esperando', 'sonhos esperando')}${feitos ? ` · ${feitos} ✓` : ''}` : 'comecem a lista de vocês');
  }
  const cartas = cache.get('letters');
  if (cartas?.para_mim) {
    const fechadas = cartas.para_mim.filter((l) => !l.openedAt).length;
    sub('cartas', fechadas ? `${plural(fechadas, 'carta fechada', 'cartas fechadas')} pra você` : 'escreva uma surpresa');
    badge('cartas', fechadas);
  }
}

async function previa() {
  const pega = (path, k, f) => api(path).then((r) => { cache.set(k, f(r)); }).catch(() => {});
  await Promise.all([
    pega('/nos/dates', 'dates', (r) => r.dates || r),
    pega('/nos/dreams', 'dreams', (r) => r.dreams || r),
    pega('/nos/letters', 'letters', (r) => r),
  ]);
  if (!tela) pintarSubs();
}

// ===== embutido: protocolo com o site e com o quadro =====
function ligarEmbed() {
  addEventListener('message', (e) => {
    if (e.origin !== location.origin) return;
    const d = e.data || {};
    if (e.source === window.parent) {
      if (d.type === 'nos:visible') {
        const antes = visivel;
        visivel = !!d.visible;
        contarVisivel();
        if (visivel && !antes) { inst?.atualizar?.(); if (!tela) revalidarCapas(); }
      } else if (d.type === 'nos:pop') popTo(d.depth);
      else if (d.type === 'nos:abrir' && itemDe(d.item)) {
        d.item = itemDe(d.item);
        if (tela === d.item) { if (ehQuadro() && filho) { popTo(1); informar(); } return; }
        if (tela) popTo(0);
        abrir(d.item);
      }
      return;
    }
    const item = Object.keys(quadros).find((k) => quadros[k].contentWindow === e.source);
    if (!item) return;
    switch (d.type) {
      case 'nos:depth':
        if (tela !== item) break;
        filho = Math.max(0, d.depth | 0);
        informar();
        break;
      case 'nos:keyboard': if (tela === item) toParent(d); break;
      case 'nos:tab': toParent(d); break;
      case 'nos:home':
      case 'nos:close':
        if (tela === item) voltarPara(0);
        break;
    }
  });
  const ehCampo = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['file', 'button', 'submit', 'checkbox', 'radio', 'range', 'date'].includes(el.type)));
  addEventListener('focusin', (e) => { if (ehCampo(e.target)) toParent({ type: 'nos:keyboard', open: true }); });
  addEventListener('focusout', (e) => { if (ehCampo(e.target)) toParent({ type: 'nos:keyboard', open: false }); });
}

function ligarSozinho() {
  history.replaceState({ d: 0 }, '');
  addEventListener('popstate', () => {
    if (ignorarPop) { ignorarPop -= 1; return; }
    if (!(history.state?.d | 0)) popTo(0);
  });
  // mesmo sozinho, o quadro conversa com esta página
  addEventListener('message', (e) => {
    if (e.origin !== location.origin) return;
    const item = Object.keys(quadros).find((k) => quadros[k].contentWindow === e.source);
    if (!item || tela !== item) return;
    if (e.data?.type === 'nos:depth') { filho = Math.max(0, e.data.depth | 0); informar(); }
    if (e.data?.type === 'nos:home' || e.data?.type === 'nos:close') voltarPara(0);
    if (e.data?.type === 'nos:tab') location.href = '/?aba=' + e.data.tab;
  });
}

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (pilha.length) voltarPara(prof() - 1);
  else if (tela) voltarPara(0);
  else if (EMBED) toParent({ type: 'nos:home' });
});
document.addEventListener('visibilitychange', () => { contarVisivel(); if (!document.hidden) { inst?.atualizar?.(); revalidarCapas(); } });

// ===== boot =====
async function boot() {
  if (!EMBED && !MOCK) {
    if (!(await liberado())) { location.replace('/'); return; }
  }
  document.documentElement.style.visibility = '';
  $('top-back').addEventListener('click', () => voltarPara(0));
  if (EMBED) ligarEmbed(); else ligarSozinho();
  logado = await iniciar({
    unauthorized: () => { logado = false; if (tela && !ehQuadro()) { inst?.destroy?.(); inst = null; mostrarPortao($('tela')); } },
  });
  montarGrade();
  pintarSubs();
  const ir = itemDe(params.get('ir'));
  if (ir) {
    params.delete('ir');
    const q = params.toString();
    history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash);
    abrir(ir);
  }
  document.documentElement.dataset.ready = '1';
  if (!logado) return;
  ligarUso();
  meP = carregarMe().then(ligarUso).catch(() => {});
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 250));
  revalidarCapas();
  idle(() => { previa(); ligarTempoReal(); import('./datas.js'); import('./sonhos.js'); import('./cartas.js'); });
}

history.scrollRestoration = 'manual';
boot();
window.__mais = { abrir, get tela() { return tela; }, get prof() { return prof(); }, voltarPara };
