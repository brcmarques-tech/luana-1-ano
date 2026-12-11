// 💌 Cápsulas do tempo — mensagem (texto + fotos) trancada até uma data.
// O servidor só devolve título/texto/fotos a partir do dia (hora do servidor, Brasília);
// antes, os dois veem só quem fez, para quem e quando abre (contagem regressiva).
// Fotos da cápsula têm envio próprio (POST /nos/capsulas/upload-url): não entram no álbum,
// senão a surpresa aparecia em "Nossas fotos". Envio com os 5 sinais (prévia na hora,
// % honesto, ↻ na própria foto, uma faixa por foto, área de soltar no PC).
import { S, api, esc, toast, folha, confirmar, abrirCamada, nomeDe, uid, cache, MESES, $ } from '../../fotos/js/nucleo.js';
import { prepararFoto, recusa, ligarSoltar } from '../../fotos/js/envio.js';
import { uploadXHR } from '../../js/media.js';

const FOTOS_MAX = 10;
const p2 = (n) => String(n).padStart(2, '0');
const somaDias = (dia, n) => { const [y, m, d] = dia.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return `${t.getUTCFullYear()}-${p2(t.getUTCMonth() + 1)}-${p2(t.getUTCDate())}`; };
function somaMeses(dia, k) {
  const [y, m, d] = dia.split('-').map(Number);
  const idx = y * 12 + (m - 1) + k;
  const yy = Math.floor(idx / 12);
  const mm = (idx % 12) + 1;
  return `${yy}-${p2(mm)}-${p2(Math.min(d, new Date(Date.UTC(yy, mm, 0)).getUTCDate()))}`;
}
// próxima vez que cai dd/mm a partir de "min"
function proxima(min, mm, dd) {
  const y = Number(min.slice(0, 4));
  const a = `${y}-${p2(mm)}-${p2(dd)}`;
  return a >= min ? a : `${y + 1}-${p2(mm)}-${p2(dd)}`;
}
const dataLonga = (dia) => { const [y, m, d] = dia.split('-').map(Number); return `${d} de ${MESES[m - 1]} de ${y}`; };
const abreMs = (dia) => Date.parse(dia + 'T00:00:00-03:00');

let box = null;
let lista = cache.get('lemb.caps') || [];
let hoje = null;
let offset = 0; // servidor − aparelho (a contagem usa a hora do servidor)
let timer = 0;
const pendentes = []; // criadas aqui, ainda indo pro servidor
let tAtualizar = 0;

export function montar(el) {
  box = el;
  box.addEventListener('click', clique);
  pintar();
  carregar();
  timer = setInterval(tique, 1000);
}

export function desmontar() {
  clearInterval(timer);
  box?.removeEventListener('click', clique);
  box = null;
}

export function aoAtualizar(p) {
  if (!box || !['capsula', 'reconnect', 'visivel'].includes(p.kind)) return;
  clearTimeout(tAtualizar);
  tAtualizar = setTimeout(carregar, 300);
}

async function carregar() {
  try {
    const r = await api('/nos/capsulas');
    hoje = r.hoje;
    offset = Date.parse(r.agora) - Date.now();
    lista = r.capsulas;
    cache.set('lemb.caps', lista);
    if (box) pintar();
  } catch (e) {
    if (box && e.status !== 401 && !lista.length) box.innerHTML = `<div class="vazio"><div class="grande">📡</div><h3>Sem conexão</h3><p>Não consegui buscar as cápsulas agora.</p><button class="btn primary" data-acao="recarregar">Tentar de novo</button></div>`;
  }
}

const agora = () => Date.now() + offset;

function falta(c) {
  const ms = abreMs(c.abreEm) - agora();
  if (ms <= 0) return null;
  const dias = Math.floor(ms / 864e5);
  if (dias >= 2) return `faltam ${dias} dias`;
  const h = Math.floor(ms / 3600e3);
  const m = Math.floor((ms % 3600e3) / 60e3);
  const s = Math.floor((ms % 60e3) / 1000);
  return `abre em ${p2(h)}:${p2(m)}:${p2(s)}`;
}

function paraQuem(c) {
  if (c.para === 'nos') return `${c.createdBy === S.me ? 'Você' : nomeDe(c.createdBy)} → nós dois`;
  return c.createdBy === S.me ? `Você → ${nomeDe(c.para)}` : `${nomeDe(c.createdBy)} → você`;
}

function cartao(c, i) {
  const pend = c._pendente;
  const pronta = !pend && (c.aberta || !falta(c));
  const vista = c.aberta && c.abertaPor?.[S.me];
  let linha3;
  if (pend) linha3 = `<span class="cap-conta">${c._erro ? '⚠️ não foi' : 'guardando…'}</span>`;
  else if (vista) linha3 = `<span class="cap-previa">${esc(c.titulo || c.texto || (c.fotos?.length ? '📷 fotos' : ''))}</span>`;
  else if (pronta) linha3 = '<span class="cap-conta">✨ chegou o dia! toque para abrir</span>';
  else linha3 = `<span class="cap-conta" data-conta="${esc(c.id)}">${esc(falta(c) || '')}</span>`;
  const meu = !pend && c.createdBy === S.me;
  return `<div class="cap${pronta && !vista ? ' pronta' : ''}${pend ? ' pendente' : ''}" role="button" tabindex="0" data-cap="${esc(c.id || c.clientId)}" style="--i:${i}">
    <div class="cap-env"><span class="env"></span><span class="lacre">${vista ? '💛' : pronta ? '✨' : '🔒'}</span></div>
    <div class="cap-info"><span class="cap-quem">${esc(paraQuem(c))}</span>
      <span class="cap-quando">${c.aberta || pronta ? 'abriu em' : 'abre em'} ${esc(dataLonga(c.abreEm))}</span>${linha3}</div>
    ${meu ? `<button class="icone-btn cap-mais" data-apagar="${esc(c.id)}" aria-label="Apagar cápsula">⋯</button>` : ''}
    ${pend && c._erro ? `<button class="btn mini primary" data-reenviar="${esc(c.clientId)}" style="grid-column:2">↻ tentar de novo</button>` : ''}</div>`;
}

function pintar() {
  if (!box) return;
  const todas = [...pendentes, ...lista];
  const fechadas = todas.filter((c) => c._pendente || (!c.aberta && falta(c)));
  const abertas = todas.filter((c) => !fechadas.includes(c)).sort((a, b) => (a.abreEm < b.abreEm ? 1 : -1));
  let i = 0;
  box.innerHTML = `<div class="cap-acoes"><button class="btn primary" data-acao="nova">＋ Nova cápsula do tempo</button></div>
    ${!todas.length ? `<div class="nada"><div class="grande">💌</div><h3>Nenhuma cápsula ainda</h3><p>Escreva algo para vocês lerem no futuro: só abre no dia que escolherem, nem quem escreveu consegue espiar antes.</p></div>` : ''}
    ${abertas.length ? `<h3 class="cap-secao">Abertas</h3><div class="cap-lista">${abertas.map((c) => cartao(c, i++)).join('')}</div>` : ''}
    ${fechadas.length ? `<h3 class="cap-secao">Trancadas 🔒</h3><div class="cap-lista">${fechadas.map((c) => cartao(c, i++)).join('')}</div>` : ''}`;
}

// contagem regressiva ao vivo; chegou a hora: pede de novo ao servidor (é ele quem libera)
let pediuEm = 0;
function tique() {
  if (!box) return;
  let virou = false;
  for (const el of box.querySelectorAll('[data-conta]')) {
    const c = lista.find((x) => x.id === el.dataset.conta);
    if (!c) continue;
    const t = falta(c);
    if (!t) virou = true;
    else if (el.textContent !== t) el.textContent = t;
  }
  if (virou && Date.now() - pediuEm > 5000) { pediuEm = Date.now(); carregar(); }
}

async function clique(e) {
  if (e.target.closest('[data-acao="nova"]')) return nova();
  if (e.target.closest('[data-acao="recarregar"]')) return carregar();
  const ap = e.target.closest('[data-apagar]');
  if (ap) {
    e.stopPropagation();
    const ok = await confirmar('Apagar a cápsula?', 'Ela some para os dois, com as fotos. Não dá para desfazer.', 'Apagar', true);
    if (!ok) return;
    const antes = lista;
    lista = lista.filter((c) => c.id !== ap.dataset.apagar);
    pintar();
    try { await api('/nos/capsulas/' + ap.dataset.apagar, { method: 'DELETE' }); toast('Cápsula apagada'); }
    catch (err) { lista = antes; pintar(); toast(err.message || 'Não deu para apagar'); }
    return;
  }
  const re = e.target.closest('[data-reenviar]');
  if (re) { const p = pendentes.find((x) => x.clientId === re.dataset.reenviar); if (p) enviar(p); return; }
  const el = e.target.closest('[data-cap]');
  if (!el) return;
  const c = lista.find((x) => x.id === el.dataset.cap);
  if (!c) return;
  if (!c.aberta) {
    if (!falta(c)) { await carregar(); const n = lista.find((x) => x.id === c.id); if (n?.aberta) return abrirAnimado(n); }
    toast(`🔒 Trancada até ${dataLonga(c.abreEm)}. ${c.createdBy === S.me ? 'Nem você pode espiar 😉' : 'Paciência 💛'}`, 3200);
    return;
  }
  if (!c.abertaPor?.[S.me]) abrirAnimado(c);
  else mostrarConteudo(c);
}

// ===== abrir: animação do envelope e depois o conteúdo =====
function abrirAnimado(c) {
  const el = document.createElement('div');
  el.className = 'abrindo';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Abrindo a cápsula');
  const faiscas = Array.from({ length: 10 }, (_, i) => `<span class="faisca" style="--d:${i * 60}ms;--x:${Math.round(Math.cos(i * 0.63) * 140)}px;--y:${Math.round(Math.sin(i * 0.63) * 140 - 60)}px">${['✨', '💛', '💌', '⭐'][i % 4]}</span>`).join('');
  el.innerHTML = `<div class="palco"><span class="brilho"></span><span class="corpo"></span><span class="carta">${esc(c.titulo || 'para vocês 💛')}</span><span class="aba"></span><span class="lacre">💌</span>${faiscas}</div>`;
  document.body.append(el);
  let feito = false;
  const sumir = () => { if (feito) return; feito = true; el.remove(); };
  const tirar = abrirCamada(sumir);
  api(`/nos/capsulas/${c.id}/abrir`, { method: 'POST' }).then((r) => {
    const i = lista.findIndex((x) => x.id === c.id);
    if (i >= 0) lista[i] = r.capsula;
    cache.set('lemb.caps', lista);
  }).catch(() => {});
  const seguir = () => { if (feito) return; tirar(); setTimeout(() => { mostrarConteudo(c); pintar(); }, 60); };
  const t = setTimeout(seguir, 2500);
  el.addEventListener('click', () => { clearTimeout(t); seguir(); });
}

function mostrarConteudo(c) {
  const fotos = (c.fotos || []).map((f) => {
    const src = f.url + encodeURIComponent(S.token);
    return `<a href="${esc(src)}" target="_blank" rel="noopener" style="aspect-ratio:${f.width}/${f.height}">${f.thumb ? `<img class="th" src="${esc(f.thumb)}" alt="">` : ''}<img class="f" src="${esc(src)}" alt="Foto da cápsula" loading="lazy" onload="this.classList.add('ok')"></a>`;
  }).join('');
  const viu = Object.keys(c.abertaPor || {}).filter((u) => u !== S.me);
  folha(`<div class="cap-aberta"><h2 class="folha-titulo">Cápsula do tempo 💌</h2>
      <p class="quem-abriu">${esc(paraQuem(c))} · guardada em ${esc(dataLonga(new Date(c.createdAt).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })))}, aberta em ${esc(dataLonga(c.abreEm))}${viu.length ? ` · ${esc(nomeDe(viu[0]))} já abriu` : ''}</p>
      <div class="papel">${c.titulo ? `<h3>${esc(c.titulo)}</h3>` : ''}${esc(c.texto || '')}</div>
      ${fotos ? `<div class="fotos-cap">${fotos}</div>` : ''}
      <div class="folha-acoes"><button class="btn primary" data-v="1">Fechar 💛</button></div></div>`,
  (el, fechar) => el.querySelector('[data-v]').addEventListener('click', () => fechar()));
}

// ===== nova cápsula =====
function nova() {
  const amanha = somaDias(hoje || new Date(agora()).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }), 1);
  const hj = somaDias(amanha, -1);
  // 'daqui 1 mês / 6 meses / 1 ano' contam de hoje; aniversário de namoro e Natal: a próxima data
  const atalhos = [
    ['daqui 1 mês', somaMeses(hj, 1)],
    ['daqui 6 meses', somaMeses(hj, 6)],
    ['daqui 1 ano', somaMeses(hj, 12)],
    ['💍 17/06, nosso dia', proxima(amanha, 6, 17)],
    ['🎄 no Natal', proxima(amanha, 12, 25)],
  ];
  const f = { para: 'nos', abreEm: atalhos[2][1], fotos: [] };
  let fila = null;
  folha(`<h2 class="folha-titulo">Nova cápsula do tempo</h2>
    <p class="folha-texto">Fica trancada no servidor até o dia escolhido — nem quem escreveu consegue ler antes.</p>
    <p class="campo-tit">Para quem</p>
    <div class="para"><button type="button" class="chip on" data-para="nos">💑 nós dois</button><button type="button" class="chip" data-para="outro">💌 só ${esc(nomeDe(S.other))}</button></div>
    <label>Título (opcional)<input id="c-tit" maxlength="120" placeholder="ex.: para o nosso eu de daqui a um ano"></label>
    <label>Mensagem<textarea id="c-txt" maxlength="4000" rows="5" placeholder="O que vocês querem lembrar?"></textarea></label>
    <p class="campo-tit">Fotos (opcional, até ${FOTOS_MAX})</p>
    <div class="fotos-form" id="c-fotos"></div>
    <p class="campo-tit">Abre em</p>
    <div class="atalhos-data" id="c-atalhos">${atalhos.map(([t, d]) => `<button type="button" class="chip${d === f.abreEm ? ' on' : ''}" data-d="${d}">${esc(t)}</button>`).join('')}</div>
    <label>ou escolha o dia<input type="date" id="c-data" min="${amanha}" value="${f.abreEm}"></label>
    <p class="aviso-trava" id="c-aviso"></p>
    <div class="folha-acoes"><button class="btn ghost" data-v="0">Cancelar</button><button class="btn primary" id="c-ok">🔒 Trancar cápsula</button></div>`,
  (el, fechar) => {
    const aviso = () => { el.querySelector('#c-aviso').textContent = `Abre em ${dataLonga(f.abreEm)}, à meia-noite (Brasília).`; };
    aviso();
    const ok = el.querySelector('#c-ok');
    const atualizarOk = () => {
      const subindo = (fila?.itens || []).some((x) => x.estado !== 'pronto');
      ok.disabled = subindo;
      ok.textContent = subindo ? 'esperando as fotos…' : '🔒 Trancar cápsula';
    };
    fila = filaFotos(el.querySelector('#c-fotos'), () => atualizarOk());
    ligarSoltar(el, (fs) => fila.adicionar(fs));
    el.addEventListener('click', (e) => {
      const pa = e.target.closest('[data-para]');
      if (pa) { f.para = pa.dataset.para; el.querySelectorAll('[data-para]').forEach((b) => b.classList.toggle('on', b === pa)); }
      const at = e.target.closest('[data-d]');
      if (at) { f.abreEm = at.dataset.d; el.querySelector('#c-data').value = f.abreEm; el.querySelectorAll('[data-d]').forEach((b) => b.classList.toggle('on', b === at)); aviso(); }
      if (e.target.closest('[data-v="0"]')) fechar(null);
    });
    el.querySelector('#c-data').addEventListener('change', (e) => {
      const v = e.target.value;
      if (!v || v < amanha) { toast('A cápsula precisa abrir de amanhã em diante'); e.target.value = f.abreEm; return; }
      f.abreEm = v;
      el.querySelectorAll('[data-d]').forEach((b) => b.classList.toggle('on', b.dataset.d === v));
      aviso();
    });
    ok.addEventListener('click', () => {
      const texto = el.querySelector('#c-txt').value.trim();
      const titulo = el.querySelector('#c-tit').value.trim();
      const fotos = fila.itens.filter((x) => x.estado === 'pronto').map((x) => ({ key: x.key, width: x.width, height: x.height, thumb: x.thumb }));
      if (!texto && !fotos.length) { el.querySelector('#c-txt').classList.add('faltando'); el.querySelector('#c-txt').focus(); toast('Escreva uma mensagem ou ponha uma foto'); return; }
      fechar({ clientId: uid(), para: f.para, titulo: titulo || null, texto: texto || null, abreEm: f.abreEm, fotos });
    });
  }).then((corpo) => {
    if (!corpo) { fila?.cancelar(); return; }
    const p = { ...corpo, createdBy: S.me, para: corpo.para === 'nos' ? 'nos' : S.other, aberta: false, _pendente: true, _corpo: corpo };
    pendentes.unshift(p);
    pintar();
    enviar(p);
  });
}

async function enviar(p) {
  p._erro = false;
  pintar();
  try {
    const r = await api('/nos/capsulas', { method: 'POST', body: p._corpo });
    pendentes.splice(pendentes.indexOf(p), 1);
    if (!lista.some((c) => c.id === r.capsula.id)) lista.push(r.capsula);
    cache.set('lemb.caps', lista);
    pintar();
    toast(`Cápsula trancada até ${dataLonga(r.capsula.abreEm)} 🔒💛`, 3200);
  } catch (e) {
    p._erro = true;
    pintar();
    toast(e.status && e.status < 500 ? e.message : 'Sem conexão: a cápsula ficou aqui, toque em tentar de novo');
  }
}

// ===== fotos da cápsula: fila de 2, prévia na hora, % e ↻ na própria foto =====
function filaFotos(host, aoMudar) {
  const itens = [];
  let ativos = 0;
  let cancelada = false;
  const input = $('arq-fotos');
  const pintarF = () => {
    host.innerHTML = itens.map((x) => {
      const p = x.estado === 'enviando' ? x.pct || 0 : x.estado === 'pronto' ? 100 : 0;
      const sob = x.estado === 'erro'
        ? `<span class="envio erro"><button type="button" class="tentar" data-tentar="${x.id}">↻ ${esc(x.erro || 'tentar')}</button></span>`
        : x.estado !== 'pronto' ? `<span class="envio"><span class="anel" style="--p:${p}" data-t="${x.estado === 'enviando' ? p + '%' : '…'}"></span></span>` : '<span class="ok">✓</span>';
      return `<div class="ff">${x.previa ? `<img src="${esc(x.previa)}" alt="">` : ''}${sob}<button type="button" class="tira" data-tira="${x.id}" aria-label="Tirar foto">✕</button></div>`;
    }).join('') + (itens.length < FOTOS_MAX ? '<button type="button" class="add" data-add>＋ fotos<br><small class="muted">ou solte aqui</small></button>' : '');
    aoMudar();
  };
  const escolher = (e) => { const fs = [...e.target.files]; e.target.value = ''; adicionar(fs); };
  input.addEventListener('change', escolher);
  host.addEventListener('click', (e) => {
    if (e.target.closest('[data-add]')) input.click();
    const t = e.target.closest('[data-tentar]');
    if (t) { const x = itens.find((i) => i.id === t.dataset.tentar); if (x) { x.estado = 'aguardando'; x.erro = null; proximo(); pintarF(); } }
    const r = e.target.closest('[data-tira]');
    if (r) { const i = itens.findIndex((x) => x.id === r.dataset.tira); if (i >= 0) { itens[i].cancelado = true; itens.splice(i, 1); pintarF(); } }
  });
  function adicionar(fs) {
    for (const file of fs) {
      if (itens.length >= FOTOS_MAX) { toast(`No máximo ${FOTOS_MAX} fotos`); break; }
      const motivo = recusa(file);
      if (motivo) { toast(motivo); continue; }
      itens.push({ id: uid(), file, previa: URL.createObjectURL(file), estado: 'aguardando', pct: 0 });
    }
    pintarF();
    proximo();
  }
  function proximo() {
    while (ativos < 2) {
      const x = itens.find((i) => i.estado === 'aguardando');
      if (!x || cancelada) return;
      ativos++;
      x.estado = 'preparando';
      rodar(x).finally(() => { ativos--; proximo(); });
    }
  }
  async function rodar(x) {
    try {
      x.prep ||= await prepararFoto(x.file);
      if (x.cancelado) return;
      x.estado = 'enviando';
      pintarF();
      const alvo = await api('/nos/capsulas/upload-url', { method: 'POST', body: { mime: 'image/jpeg', size: x.prep.blob.size } });
      await uploadXHR({ url: alvo.uploadUrl, method: alvo.method || 'PUT', headers: alvo.headers, body: x.prep.blob, onProgress: (a, t) => { x.pct = Math.min(99, Math.round((a / t) * 100)); pintarF(); } });
      Object.assign(x, { key: alvo.key, width: x.prep.width, height: x.prep.height, thumb: x.prep.thumb, estado: 'pronto' });
    } catch (e) {
      x.estado = 'erro';
      x.erro = e.network || e.status === 0 ? 'sem conexão' : 'tentar';
      if (e.status && e.status < 500) toast(e.message);
    }
    pintarF();
  }
  pintarF();
  return {
    itens,
    adicionar,
    cancelar() { cancelada = true; input.removeEventListener('change', escolher); itens.forEach((x) => URL.revokeObjectURL(x.previa)); },
  };
}
