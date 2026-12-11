// 🕰️ Neste dia — o que aconteceu na mesma data, 1, 2, 3… meses e anos atrás:
// momentos da linha do tempo, fotos, trechos da conversa, livros terminados, lugares do mapa
// (GET /nos/neste-dia, uma consulta por fonte no servidor) + os marcos fixos do site de 1 ano
// (js/timeline-data.js, no dia 17). Nada inventado: se o dia está vazio, mostra a lembrança
// real mais perto (de outra data) ou um convite para guardar o dia.
import { S, API_URL, EMBED, api, esc, cache, fotoSrc, nomeDe, MESES } from '../../fotos/js/nucleo.js';

const MAIS_ANTIGO = '2024-01-01';
const p2 = (n) => String(n).padStart(2, '0');
const diasNoMes = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const somaDias = (dia, n) => { const [y, m, d] = dia.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return `${t.getUTCFullYear()}-${p2(t.getUTCMonth() + 1)}-${p2(t.getUTCDate())}`; };
function mesmoDiaAntes(dia, k) {
  const [y, m, d] = dia.split('-').map(Number);
  const idx = y * 12 + (m - 1) - k;
  const yy = Math.floor(idx / 12);
  const mm = (idx % 12) + 1;
  return d > diasNoMes(yy, mm) ? null : `${yy}-${p2(mm)}-${p2(d)}`;
}
function rotulo(k) {
  const a = Math.floor(k / 12);
  const m = k % 12;
  return 'há ' + [a ? `${a} ${a === 1 ? 'ano' : 'anos'}` : '', m ? `${m} ${m === 1 ? 'mês' : 'meses'}` : ''].filter(Boolean).join(' e ');
}
const dataLonga = (dia, ano = true) => { const [y, m, d] = dia.split('-').map(Number); return `${d} de ${MESES[m - 1]}${ano ? ' de ' + y : ''}`; };
// hoje em Brasília pelo relógio do aparelho (só até a resposta do servidor chegar)
const hojeLocal = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

const SIGLAS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
let marcosP = null;
// marcos do site de 1 ano: um por mês (jun/25 → mai/26) + 17/06/2026. Contam no dia 17.
const marcos = () => (marcosP ||= import('../../../js/timeline-data.js').then((m) => m.TIMELINE || []).catch(() => []));
function marcoDoDia(lista, dia) {
  const [y, m, d] = dia.split('-').map(Number);
  if (d !== 17) return null;
  return lista.find((t) => {
    const s = String(t.date || '').trim().toUpperCase();
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) { const [dd, mm, yy] = s.split('/').map(Number); return dd === d && mm === m && yy === y; }
    const [sig, ano] = s.split(/\s+/);
    return SIGLAS.indexOf(sig) === m - 1 && Number(ano) === y;
  }) || null;
}

let box = null;
let dia = null; // null = hoje
let hoje = hojeLocal();
let dados = null;
let pedido = 0;
let tAtualizar = 0;

export function montar(el) {
  box = el;
  const salvo = cache.get('lemb.nd');
  if (!dia && salvo?.date === hojeLocal()) { dados = salvo; hoje = salvo.hoje || hoje; pintar(); }
  else box.innerHTML = '<div class="dia-topo"><h2>&nbsp;</h2></div><div class="sk-cartao sk"></div>';
  carregar();
  box.addEventListener('click', clique);
}

export function desmontar() {
  box?.removeEventListener('click', clique);
  box = null;
}

export function aoAtualizar(p) {
  if (!box || !['moment', 'photo', 'place', 'reconnect', 'visivel'].includes(p.kind)) return;
  clearTimeout(tAtualizar);
  tAtualizar = setTimeout(carregar, 600);
}

async function carregar() {
  const n = ++pedido;
  try {
    const r = await api('/nos/neste-dia' + (dia ? '?date=' + dia : ''));
    if (n !== pedido || !box) return;
    hoje = r.hoje || hoje;
    dados = r;
    if (!dia) cache.set('lemb.nd', r);
    pintar();
  } catch (e) {
    if (n !== pedido || !box || e.status === 401) return;
    if (!dados) box.innerHTML = `<div class="vazio"><div class="grande">📡</div><h3>Sem conexão</h3><p>Não consegui buscar as lembranças agora.</p><button class="btn primary" data-acao="recarregar">Tentar de novo</button></div>`;
  }
}

function irPara(novo) {
  dia = !novo || novo >= hoje ? null : novo;
  dados = null;
  box.innerHTML = topo(dia || hoje) + '<div class="sk-cartao sk"></div>';
  carregar();
}

function clique(e) {
  const b = e.target.closest('[data-acao]');
  if (!b) return;
  const atual = dia || hoje;
  switch (b.dataset.acao) {
    case 'antes': irPara(somaDias(atual, -1)); break;
    case 'depois': irPara(somaDias(atual, 1)); break;
    case 'hoje': irPara(null); break;
    case 'recarregar': carregar(); break;
    case 'linha':
      if (EMBED) { e.preventDefault(); try { window.parent.postMessage({ type: 'nos:tab', tab: 'linha' }, location.origin); } catch { /* nada */ } }
      break;
  }
}

function topo(d) {
  const ehHoje = d === hoje;
  return `<div class="dia-topo">
      <button class="icone-btn dia-seta" data-acao="antes" aria-label="Dia anterior">‹</button>
      <h2>${esc(dataLonga(d, false))}<small>${ehHoje ? 'hoje, em outros meses e anos' : 'em outros meses e anos'}</small></h2>
      <button class="icone-btn dia-seta" data-acao="depois" aria-label="Próximo dia" ${ehHoje ? 'disabled style="visibility:hidden"' : ''}>›</button>
    </div>${ehHoje ? '' : '<button class="btn mini ghost dia-hoje" data-acao="hoje">↺ voltar para hoje</button>'}`;
}

// ===== cartões =====
const img = (p, cls = '') => `${p.thumb ? `<img class="th" src="${esc(p.thumb)}" alt="" aria-hidden="true">` : ''}<img class="${cls}" loading="lazy" decoding="async" src="${esc(fotoSrc(p, { w: 400 }))}" alt="" onload="this.classList.add('ok')" onerror="this.remove()">`;
const capa = (p) => `<div class="cartao-capa">${img(p)}</div>`;
const quem = (u, verbo = 'guardado por') => (u ? `<p class="cartao-quem">${verbo} <b>${esc(nomeDe(u))}</b></p>` : '');
const casca = (g, fonte, miolo, { foto = null, mosaico = '', classe = '' } = {}) => ({
  html: (i) => `<article class="cartao ${classe}" style="--i:${i}">
    <span class="selo">${esc(g.rotulo)}</span><span class="fonte">${fonte}</span>
    ${foto ? capa(foto) : mosaico}
    <div class="cartao-corpo${foto || mosaico ? '' : ' sem-capa'}"><p class="cartao-data">${esc(dataLonga(g.dia))}</p>${miolo}</div></article>`,
});

function cartoesDoGrupo(g) {
  const out = [];
  for (const m of g.momentos) {
    out.push(casca(g, '📅 Linha do tempo', `<h3 class="cartao-tit">${esc(m.title)}</h3>${m.text ? `<p class="cartao-txt">${esc(m.text)}</p>` : ''}${quem(m.createdBy)}`, { foto: m.fotos?.[0] }));
  }
  for (const l of g.livros) {
    const src = l.coverUrl ? (l.coverUrl.startsWith('/') ? `${API_URL}${l.coverUrl}?k=${encodeURIComponent(S.token)}` : l.coverUrl) : '';
    const est = l.rating ? `<p class="estrelas">${'★'.repeat(Math.round(l.rating))}${'☆'.repeat(5 - Math.round(l.rating))}</p>` : '';
    out.push(casca(g, '📚 Livros', `<div class="livro"><div class="livro-capa">${src ? `<img src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()">` : '📖'}</div>
      <div><p class="muted pequeno">${esc(nomeDe(l.user))} terminou de ler</p><h3 class="cartao-tit">${esc(l.title)}</h3>
      ${l.authors?.length ? `<p class="cartao-txt">${esc(l.authors.join(', '))}</p>` : ''}${est}</div></div>`));
  }
  for (const p of g.lugares) {
    out.push(casca(g, '📍 Mapa', `<h3 class="cartao-tit">${esc(p.nome)}</h3><p class="cartao-txt">${p.novo ? 'entrou no nosso mapa nesse dia 💛' : 'ganhou lembranças novas nesse dia'}</p>${quem(p.createdBy, p.novo ? 'marcado por' : 'mexido por')}`, { foto: p.capa }));
  }
  if (g.fotos.length) {
    const fs = g.fotos.slice(0, 5);
    const resto = g.fotos.length - fs.length;
    const mosaico = fs.length === 1 ? '' : `<div class="cartao-mosaico">${fs.map((f, i) => `<div class="m">${img(f)}${i === fs.length - 1 && resto > 0 ? `<span class="mais">+${resto}</span>` : ''}</div>`).join('')}</div>`;
    const autores = [...new Set(g.fotos.map((f) => f.createdBy))].map(nomeDe).join(' e ');
    out.push(casca(g, '📷 Fotos', `<h3 class="cartao-tit">${g.fotos.length === 1 ? 'Uma foto nossa' : `${g.fotos.length} fotos nossas`}</h3><p class="cartao-quem">por <b>${esc(autores)}</b></p>`, fs.length === 1 ? { foto: fs[0] } : { mosaico }));
  }
  if (g.conversa) {
    const a = g.conversa.amostra;
    const baloes = a.map((m, i) => {
      const pulo = i > 0 && a[i - 1] && Date.parse(m.at) - Date.parse(a[i - 1].at) > 3 * 3600e3 ? '<span class="reticencias">• • •</span>' : '';
      const h = new Date(m.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
      return `${pulo}<p class="balao ${m.author === S.me ? 'eu' : 'outro'}">${esc(m.text)}<small>${esc(nomeDe(m.author))} · ${h}</small></p>`;
    }).join('');
    out.push(casca(g, '💬 Conversa', `<h3 class="cartao-tit">${g.conversa.total} ${g.conversa.total === 1 ? 'mensagem' : 'mensagens'} nesse dia</h3><div class="baloes">${baloes}</div>`));
  }
  return out;
}

function cartaoMarco(t, k, d) {
  const g = { rotulo: rotulo(k), dia: d };
  const q = t.quotes?.[0];
  const foto = t.photo ? { _src: '/' + String(t.photo).replace(/^\//, '') } : null;
  return casca(g, '💫 Nosso 1º ano', `<h3 class="cartao-tit">${esc(t.caption || '')}</h3>${q ? `<p class="citacao">${esc(q.text)}<br><small>— ${esc(q.source || '')}</small></p>` : ''}`, { foto, classe: 'marco' });
}

async function pintar() {
  if (!box || !dados) return;
  const d = dados.date || dia || hoje;
  const lista = await marcos();
  if (!box || dados.date !== d) return;
  // grupos do servidor + marcos do site (há 1 ano primeiro)
  const porMeses = new Map((dados.grupos || []).map((g) => [g.meses, g]));
  const cartoes = [];
  for (let k = 120; k >= 1; k--) {
    const alvo = mesmoDiaAntes(d, k);
    if (!alvo || alvo < MAIS_ANTIGO) continue;
    // marcos só nas datas redondas: há 1 mês, há 6 meses, há N anos
    const t = k === 1 || k === 6 || k % 12 === 0 ? marcoDoDia(lista, alvo) : null;
    if (t) cartoes.push(cartaoMarco(t, k, alvo));
    const g = porMeses.get(k);
    if (g) cartoes.push(...cartoesDoGrupo(g));
  }
  let html = topo(d);
  if (cartoes.length) {
    const datas = new Set((dados.grupos || []).map((g) => g.dia)).size;
    html += `<p class="resumo-dia">${cartoes.length} ${cartoes.length === 1 ? 'lembrança' : 'lembranças'}${datas > 1 ? ` de ${datas} datas` : ''} 💛</p>
      <div class="carrossel" id="carrossel">${cartoes.map((c, i) => c.html(i)).join('')}</div>
      <div class="pontos" id="pontos">${cartoes.length > 1 ? cartoes.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('') : ''}</div>`;
    if (d === hoje) html += `<p class="aviso-trava" style="text-align:center">O que vocês viverem hoje aparece aqui daqui a um mês. <a href="../linha/" data-acao="linha">Guardar o dia de hoje</a></p>`;
  } else html += vazio(d);
  box.innerHTML = html;
  ligarPontos();
}

function vazio(d) {
  const a = dados.aleatoria;
  const titulo = `Nenhum ${Number(d.slice(8))} de outros meses guardado ainda`;
  if (!a) {
    return `<div class="nada"><div class="grande">📅</div><h3>${esc(titulo)}</h3>
      <p>Guardem o que viverem ${d === hoje ? 'hoje' : 'nos dias'} na linha do tempo — daqui a um mês já aparece aqui.</p>
      <a class="btn primary" href="../linha/" data-acao="linha">Guardar o dia de hoje</a></div>`;
  }
  const g = { rotulo: 'a mais perto', dia: a.dia };
  const c = a.tipo === 'momento'
    ? casca(g, '📅 Linha do tempo', `<h3 class="cartao-tit">${esc(a.titulo || '')}</h3>`, { foto: a.foto })
    : casca(g, '📷 Fotos', `<h3 class="cartao-tit">Uma foto nossa</h3>`, { foto: a.foto });
  return `<div class="nada"><h3>${esc(titulo)}</h3><p>A lembrança de vocês mais perto dessa data é de ${esc(dataLonga(a.dia))}:</p></div>
    <div class="carrossel">${c.html(0)}</div>
    <p class="aviso-trava" style="text-align:center"><a href="../linha/" data-acao="linha">Guardar o dia de hoje na linha do tempo</a></p>`;
}

function ligarPontos() {
  const c = box?.querySelector('#carrossel');
  const pts = box?.querySelectorAll('#pontos i');
  if (!c || !pts?.length) return;
  let raf = 0;
  c.addEventListener('scroll', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const w = c.firstElementChild?.getBoundingClientRect().width || 1;
      const i = Math.round(c.scrollLeft / (w + 12));
      pts.forEach((p, j) => p.classList.toggle('on', j === i));
    });
  }, { passive: true });
}
