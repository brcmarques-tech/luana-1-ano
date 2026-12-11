// Linha do tempo do casal: de 17/06/2025 até hoje, por ano e mês.
// Momentos com fotos (carrossel + tela cheia com zoom), selo do lugar do mapa,
// adicionar/editar/apagar à mão (fotos com fila de envio), e os marcos do site como semente.
import { $, S, esc, partir, toast, fotoSrc, baixarFoto, folha, confirmar, nomeMes, mesAtual, proxMes, diasJuntos, nomeDe, avatarSrc, EMBED } from '../../fotos/js/nucleo.js';
import * as Mo from '../../fotos/js/momentos.js';
import { criarFila, textoProgresso, ligarSoltar, recusa, ACEITA } from '../../fotos/js/envio.js';
import { abrirVisor } from '../../fotos/js/visor.js';

const COMECO = '2025-06';
const fila = criarFila({ paralelo: 2, aoMudar: (it) => aoMudarEnvio(it) });
let importando = false;

// ===================== envio: progresso no lugar (sem redesenhar a linha) =====================
function overlay(it) {
  if (!it || it.estado === 'pronto') return '';
  if (it.estado === 'erro') return `<span class="envio erro" data-up="${esc(it.id)}"><span>⚠ ${esc(it.erro || 'falhou')}</span><button type="button" class="tentar" data-tentar="${esc(it.id)}">↻ tentar de novo</button></span>`;
  const p = it.estado === 'enviando' ? it.pct || 0 : it.estado === 'salvando' ? 100 : 0;
  return `<span class="envio" data-up="${esc(it.id)}" title="${esc(textoProgresso(it))}"><span class="anel" style="--p:${p}" data-t="${it.estado === 'enviando' ? p + '%' : '…'}"></span></span>`;
}
function aoMudarEnvio(it) {
  for (const el of document.querySelectorAll(`[data-up="${CSS.escape(it.id)}"]`)) {
    if (it.estado === 'pronto') el.remove();
    else el.outerHTML = overlay(it);
  }
  for (const el of document.querySelectorAll(`[data-info="${CSS.escape(it.id)}"]`)) el.textContent = textoProgresso(it);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tentar]');
  if (!b) return;
  e.stopPropagation();
  const it = fila.itens.find((x) => x.id === b.dataset.tentar);
  if (it) fila.tentarDeNovo(it);
}, true);

// ===================== datas =====================
const dataMomento = (m) => (m.day ? `${m.day} de ${nomeMes(m.month, false)}` : nomeMes(m.month, false));
function subtitulo(ym) {
  if (ym === COMECO) return 'onde tudo começou';
  if (ym === mesAtual()) return 'agora';
  if (ym === '2026-06') return '1 ano 💛';
  return '';
}

// ===================== cartão de momento =====================
function assinatura(m) {
  return JSON.stringify([m.title, m.text, m.month, m.day, m.placeId, Mo.M.lugares[m.placeId], m._erro, !!m._indo, m.photos.map((p) => p.id)]);
}
function proporcao(m) {
  const p = m.photos.find((x) => x.width && x.height);
  if (!p) return 4 / 3;
  return Math.max(4 / 5, Math.min(16 / 9, p.width / p.height));
}
function slide(p, k) {
  if (p._up) {
    const it = p._up;
    return `<figure class="car-slide" data-k="${k}">${it.previa ? `<img class="full ok" src="${esc(it.previa)}" alt="">` : ''}${overlay(it)}</figure>`;
  }
  return `<figure class="car-slide" data-k="${k}" data-foto="${esc(p.id)}">${p.thumb ? `<img class="th" src="${esc(p.thumb)}" alt="" aria-hidden="true">` : ''}<img class="full" src="${esc(fotoSrc(p, { w: 400 }))}" alt="" loading="lazy" decoding="async" onload="this.classList.add('ok')" onerror="this.remove()"></figure>`;
}
function cartaoHtml(m) {
  const n = m.photos.length;
  const lugar = m.placeId && Mo.M.lugares[m.placeId];
  return `
    <div class="mom-topo">
      <span class="mom-data">${esc(dataMomento(m))}</span>
      <img class="av" src="${avatarSrc(m.createdBy)}" alt="" title="marcado por ${esc(nomeDe(m.createdBy))}" width="22" height="22">
      ${m._indo ? '<span class="mom-salvando" aria-label="salvando">salvando…</span>' : ''}
      <button type="button" class="icone-btn mom-menu" data-acao="menu" aria-label="Opções do momento ${esc(m.title)}">⋯</button>
    </div>
    <h3 class="mom-tit">${esc(m.title)}</h3>
    ${n ? `<div class="car" style="--ar:${proporcao(m)}">
      <div class="car-trilho">${m.photos.map(slide).join('')}</div>
      ${n > 1 ? `<div class="car-pontos" aria-hidden="true">${m.photos.map((_, k) => `<i${k ? '' : ' class="on"'}></i>`).join('')}</div><span class="car-n">1/${n}</span>` : ''}
    </div>` : ''}
    ${m.text ? `<p class="mom-txt">${esc(m.text)}</p>` : ''}
    ${lugar ? `<div class="mom-rodape"><span class="chip lugar">📍 ${esc(lugar)}</span></div>` : ''}
    ${m._erro ? `<div class="mom-erro">⚠ não salvou (${esc(m._erro)}) <button type="button" class="btn mini primary" data-acao="salvar">↻ tentar de novo</button></div>` : ''}`;
}
function criarCartao(m) {
  const el = document.createElement('article');
  el.className = 'mom';
  el.dataset.id = m.id;
  el.innerHTML = cartaoHtml(m);
  el._sig = assinatura(m);
  ligarCarrossel(el);
  return el;
}
function ligarCarrossel(el) {
  const tr = el.querySelector('.car-trilho');
  if (!tr) return;
  const pts = el.querySelectorAll('.car-pontos i');
  const cont = el.querySelector('.car-n');
  if (!pts.length) return;
  let pedido = 0;
  tr.addEventListener('scroll', () => {
    if (pedido) return;
    pedido = requestAnimationFrame(() => {
      pedido = 0;
      const k = Math.round(tr.scrollLeft / tr.clientWidth);
      pts.forEach((p, j) => p.classList.toggle('on', j === k));
      if (cont) cont.textContent = `${k + 1}/${pts.length}`;
    });
  }, { passive: true });
}

// ===================== linha (reconcilia por chave, sem perder rolagem dos carrosséis) =====================
const nos = new Map(); // chave -> el (anos e meses)
const cartoes = new Map(); // id -> el

function faixaDeMeses() {
  let ini = COMECO;
  let fim = mesAtual();
  for (const m of Mo.M.lista) {
    if (m.month < ini) ini = m.month;
  }
  const out = [];
  for (let ym = ini; ym <= fim; ym = proxMes(ym)) out.push(ym);
  return out;
}

// carrega aos poucos (pedido do Bruno): abre com os meses mais recentes e vai trazendo mais ao rolar para baixo
const LOTE_MESES = 4;
let limiteMeses = LOTE_MESES;
let sentinela = null;
function ligarSentinela(ol, temMais) {
  if (!sentinela) {
    sentinela = document.createElement('div');
    sentinela.className = 'linha-mais';
    sentinela.setAttribute('aria-hidden', 'true');
    sentinela.innerHTML = '<span></span><span></span><span></span>';
    new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting) && !sentinela.hidden) { limiteMeses += LOTE_MESES; pintar(); }
    }, { rootMargin: '120px 0px' }).observe(sentinela);
  }
  if (sentinela.previousElementSibling !== ol) ol.after(sentinela);
  sentinela.hidden = !temMais;
}

// mês fora do que já carregou (ex.: marcou um momento antigo): carrega até ele
function garantirMes(ym) {
  const i = faixaDeMeses().reverse().indexOf(ym);
  if (i >= limiteMeses) { limiteMeses = i + 1; pintar(); }
}

function pintar() {
  const ol = $('linha');
  if (!ol) return;
  // 1ª vez neste aparelho (nada guardado) e a lista ainda vindo: só os esqueletos. Pintar os
  // meses vazios e trocar por cartões logo depois fazia a tela pular (CLS 0,23)
  if (!Mo.M.carregado && !Mo.M.lista.length) { pintarContador(); return; }
  const porMes = new Map();
  for (const m of Mo.ordenados()) {
    if (!porMes.has(m.month)) porMes.set(m.month, []);
    porMes.get(m.month).push(m);
  }
  // de baixo pra cima (pedido do Bruno): o mais novo no topo, o começo (jun/2025) lá embaixo
  for (const l of porMes.values()) l.reverse();
  const quer = [];
  let anoAnt = null;
  const meses = faixaDeMeses().reverse(); // o mês atual sempre primeiro
  const visiveis = meses.slice(0, limiteMeses);
  for (const ym of visiveis) {
    const ano = ym.slice(0, 4);
    if (ano !== anoAnt) { quer.push({ chave: 'a' + ano, tipo: 'ano', ano }); anoAnt = ano; }
    quer.push({ chave: 'm' + ym + (porMes.has(ym) ? '' : '-v'), tipo: porMes.has(ym) ? 'mes' : 'vazio', ym, ms: porMes.get(ym) || [] });
  }
  const vivos = new Set();
  let ref = ol.firstChild;
  for (const q of quer) {
    vivos.add(q.chave);
    let el = nos.get(q.chave);
    if (!el) {
      el = document.createElement('li');
      if (q.tipo === 'ano') { el.className = 'ano'; el.innerHTML = `<h2>${q.ano}</h2>`; }
      else if (q.tipo === 'vazio') {
        el.className = 'mes mes-vazio';
        el.dataset.mes = q.ym;
        const sub = subtitulo(q.ym);
        el.innerHTML = `<span class="ponto" aria-hidden="true"></span><button type="button" class="marcar" data-add="${q.ym}">${esc(nomeMes(q.ym))}${sub ? ` · ${esc(sub)}` : ''} · <span>+ marcar este mês</span></button>`;
      } else {
        el.className = 'mes';
        el.dataset.mes = q.ym;
        const sub = subtitulo(q.ym);
        el.innerHTML = `<div class="mes-cab"><span class="ponto" aria-hidden="true"></span><h3>${esc(nomeMes(q.ym))}${sub ? `<small> · ${esc(sub)}</small>` : ''}</h3><button type="button" class="mais-mes" data-add="${q.ym}" aria-label="Marcar outro momento em ${esc(nomeMes(q.ym))}">＋</button></div><div class="cards"></div>`;
      }
      nos.set(q.chave, el);
    }
    if (el !== ref) ol.insertBefore(el, ref);
    ref = el.nextSibling;
    if (q.tipo === 'mes') pintarCartoes(el.querySelector('.cards'), q.ms);
  }
  for (const [k, el] of nos) if (!vivos.has(k)) { el.remove(); nos.delete(k); }
  const ids = new Set(Mo.M.lista.map((m) => m.id));
  for (const [id, el] of cartoes) if (!ids.has(id)) { el.remove(); cartoes.delete(id); }
  ligarSentinela(ol, meses.length > visiveis.length);
  pintarContador();
  pintarSemente();
  // a tela ainda não encheu: traz mais meses já, na mesma pintura (esperar o observador
  // trazer o lote seguinte um quadro depois empurrava tudo — CLS)
  if (!sentinela.hidden && sentinela.getBoundingClientRect().top < innerHeight + 120) { limiteMeses += LOTE_MESES; pintar(); }
}

function pintarCartoes(box, ms) {
  let ref = box.firstChild;
  for (const m of ms) {
    let el = cartoes.get(m.id);
    const sig = assinatura(m);
    if (el && el._sig !== sig) {
      const tr = el.querySelector('.car-trilho');
      const x = tr?.scrollLeft || 0;
      el.innerHTML = cartaoHtml(m);
      el._sig = sig;
      ligarCarrossel(el);
      const tr2 = el.querySelector('.car-trilho');
      if (tr2 && x) tr2.scrollLeft = x;
    }
    if (!el) { el = criarCartao(m); cartoes.set(m.id, el); }
    if (el !== ref) box.insertBefore(el, ref);
    ref = el.nextSibling;
  }
  while (ref) { const n = ref.nextSibling; if (!ms.some((m) => cartoes.get(m.id) === ref)) ref.remove(); ref = n; }
}

function pintarContador() {
  $('c-dias').textContent = diasJuntos().toLocaleString('pt-BR');
  const n = Mo.M.lista.length;
  $('c-mom').textContent = Mo.M.carregado || n ? n.toLocaleString('pt-BR') : '…';
  $('c-mom-r').textContent = n === 1 ? 'momento marcado' : 'momentos marcados';
}

// ===================== semente: os marcos do site =====================
const MES_ABREV = { JAN: '01', FEV: '02', MAR: '03', ABR: '04', MAI: '05', JUN: '06', JUL: '07', AGO: '08', SET: '09', OUT: '10', NOV: '11', DEZ: '12' };
let marcos = null;
async function carregarMarcos() {
  if (marcos) return marcos;
  const { TIMELINE } = await import('../../../js/timeline-data.js');
  marcos = TIMELINE.map((t) => {
    let month, day = null;
    const a = String(t.date).match(/^([A-Z]{3}) (\d{4})$/);
    const b = String(t.date).match(/^(\d\d)\/(\d\d)\/(\d{4})$/);
    if (a) month = `${a[2]}-${MES_ABREV[a[1]]}`;
    else if (b) { month = `${b[3]}-${b[2]}`; day = +b[1]; }
    else return null;
    if (month === COMECO) day = 17;
    const q = t.quotes?.[0];
    return {
      clientId: 'semente-' + month + (t.isFinal ? '-final' : ''),
      month, day,
      title: t.isFinal ? '1 ano 💛' : t.caption,
      text: t.isFinal ? t.finalText || null : q ? `“${q.text}” — ${q.source}` : null,
      foto: t.photo ? '../../' + t.photo : null,
    };
  }).filter(Boolean);
  return marcos;
}

// marco já importado: mesmo clientId (a API devolve); mês + título só como reserva para dados antigos
const ehMarco = (m, x) => m.clientId === x.clientId || (m.month === x.month && m.title === x.title);
const marcoJaExiste = (x) => Mo.M.lista.some((m) => ehMarco(m, x));

// os marcos do site de 1 ano já vêm na linha (pedido do Bruno): com a linha vazia, entram sozinhos,
// uma vez (idempotente pelo clientId — se os dois abrirem juntos, não duplica). Sem botão de importar.
let semeou = false;
async function pintarSemente() {
  const box = $('semente');
  if (box) { box.hidden = true; box.innerHTML = ''; }
  if (semeou || !Mo.M.carregado || Mo.M.lista.length) return;
  semeou = true;
  await importar('todos', { quieto: true });
}

async function importar(qual, { quieto = false } = {}) {
  const ms = await carregarMarcos();
  const alvo = ms.filter((x) => !marcoJaExiste(x) && (qual === 'todos' || x.clientId === qual));
  if (!alvo.length) return;
  importando = alvo.length > 1;
  for (const x of alvo) {
    const pendentes = x.foto ? fila.adicionar([{
      nome: x.foto.split('/').pop(),
      previa: x.foto,
      pegar: async () => {
        const r = await fetch(x.foto);
        if (!r.ok) throw new Error('foto do site não encontrada');
        const b = await r.blob();
        return new File([b], x.foto.split('/').pop(), { type: b.type || 'image/jpeg' });
      },
    }]) : [];
    Mo.criar({ clientId: x.clientId, month: x.month, day: x.day, title: x.title, text: x.text, pendentes });
  }
  importando = false;
  if (!quieto) toast(alvo.length > 1 ? `${alvo.length} marcos importados 💛 as fotos estão subindo` : 'Marco importado 💛');
}

// ===================== formulário (novo / editar) =====================
function abrirForm({ momento = null, mes = mesAtual() } = {}) {
  const m = momento;
  const [y, mo] = (m?.month || mes).split('-').map(Number);
  // fotos no formulário: { foto } já salva | { it } subindo agora
  let fotos = m ? m.photos.filter((p) => !p._up).map((p) => ({ foto: p })) : [];
  const jaSubindo = m ? m.photos.filter((p) => p._up).length : 0;
  const novos = [];
  const lugares = Object.entries(Mo.M.lugares);
  const html = `
    <h2 class="folha-titulo">${m ? 'Editar momento' : 'Marcar um momento'} ✨</h2>
    <form class="form-mom" novalidate>
      <div class="linha-campos">
        <label>Mês<select name="mes">${Mo.opcoesMes(mo)}</select></label>
        <label>Ano<select name="ano">${Mo.opcoesAno(y)}</select></label>
        <label class="dia">Dia<input name="dia" type="number" inputmode="numeric" min="1" max="31" placeholder="—" value="${m?.day || ''}"></label>
      </div>
      <label>Título<input name="titulo" maxlength="80" required placeholder="ex.: primeira viagem juntos" value="${esc(m?.title || '')}" autocomplete="off"></label>
      <label>Texto <span class="opc">(opcional)</span><textarea name="texto" maxlength="2000" placeholder="o que aconteceu, o que a gente sentiu…">${esc(m?.text || '')}</textarea></label>
      ${lugares.length ? `<label>Lugar do mapa <span class="opc">(opcional)</span><select name="lugar"><option value="">—</option>${lugares.map(([id, n]) => `<option value="${esc(id)}"${m?.placeId === id ? ' selected' : ''}>📍 ${esc(n)}</option>`).join('')}</select></label>` : ''}
      <div class="form-fotos-cab"><span>Fotos</span><span class="opc">JPG, PNG, WEBP ou HEIC · comprimidas no celular</span></div>
      <div class="form-fotos" id="form-fotos"></div>
      ${jaSubindo ? `<p class="opc">${jaSubindo} foto(s) deste momento ainda subindo — aparecem no cartão.</p>` : ''}
      <div class="form-add">
        <button type="button" class="btn ghost" data-pegar="galeria">🖼 Galeria</button>
        <button type="button" class="btn ghost" data-pegar="camera">📷 Câmera</button>
        <input type="file" name="galeria" accept="${ACEITA},image/*" multiple hidden>
        <input type="file" name="camera" accept="image/*" capture="environment" hidden>
      </div>
      <div class="folha-acoes">
        ${m ? '<button type="button" class="btn perigo" data-f="apagar">🗑 Apagar</button><span style="flex:1"></span>' : ''}
        <button type="button" class="btn ghost" data-f="cancelar">Cancelar</button>
        <button type="submit" class="btn primary">${m ? 'Salvar' : 'Marcar'}</button>
      </div>
    </form>`;
  let salvo = false;
  folha(html, (el, fechar) => {
    const f = el.querySelector('form');
    const box = el.querySelector('#form-fotos');
    const pintarFotos = () => {
      box.innerHTML = fotos.map((x, k) => {
        if (x.foto) return `<div class="ff" data-k="${k}">${x.foto.thumb ? `<img class="th" src="${esc(x.foto.thumb)}" alt="">` : ''}<img src="${esc(fotoSrc(x.foto, { w: 400 }))}" alt="" loading="lazy" onload="this.classList.add('ok')"><button type="button" class="ff-x" data-tirar="${k}" aria-label="Tirar esta foto">✕</button></div>`;
        const it = x.it;
        return `<div class="ff" data-k="${k}">${it.previa ? `<img class="ok" src="${esc(it.previa)}" alt="">` : ''}${overlay(it)}<span class="ff-info" data-info="${esc(it.id)}">${esc(textoProgresso(it))}</span><button type="button" class="ff-x" data-tirar="${k}" aria-label="Tirar esta foto">✕</button></div>`;
      }).join('') || '<p class="ff-vazio">Nenhuma foto ainda — toque em Galeria ou Câmera (ou solte aqui).</p>';
    };
    pintarFotos();
    const adicionar = (lista) => {
      const ok = [];
      for (const a of lista) { const r = recusa(a); if (r) toast(r); else ok.push(a); }
      if (!ok.length) return;
      const its = fila.adicionar(ok);
      novos.push(...its);
      fotos.push(...its.map((it) => ({ it })));
      pintarFotos();
    };
    el.addEventListener('click', (e) => {
      const p = e.target.closest('[data-pegar]');
      if (p) { f[p.dataset.pegar].click(); return; }
      const t = e.target.closest('[data-tirar]');
      if (t) {
        const x = fotos.splice(+t.dataset.tirar, 1)[0];
        if (x?.it && x.it.estado !== 'pronto') fila.remover(x.it);
        pintarFotos();
        return;
      }
      const b = e.target.closest('[data-f]');
      if (b?.dataset.f === 'cancelar') fechar(null);
      if (b?.dataset.f === 'apagar') { fechar(null); setTimeout(() => apagarMomento(m), 200); }
    });
    for (const n of ['galeria', 'camera']) f[n].addEventListener('change', (e) => { const fs = [...e.target.files]; e.target.value = ''; adicionar(fs); });
    ligarSoltar(box, adicionar);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = f.titulo.value.trim();
      if (!title) { f.titulo.classList.add('faltando'); f.titulo.focus(); toast('Dê um título para o momento'); return; }
      const day = Number(f.dia.value) || null;
      const dados = {
        month: `${f.ano.value}-${f.mes.value}`,
        day: day && day >= 1 && day <= 31 ? day : null,
        title,
        text: f.texto.value.trim() || null,
        placeId: f.lugar ? f.lugar.value || null : m?.placeId || null,
      };
      const prontas = fotos.map((x) => x.foto || (x.it.estado === 'pronto' ? x.it.foto : null)).filter(Boolean);
      const pendentes = fotos.filter((x) => x.it && x.it.estado !== 'pronto').map((x) => x.it);
      salvo = true;
      if (m) Mo.editar(m, { ...dados, fotos: prontas, pendentes });
      else {
        const novo = Mo.criar({ ...dados, fotos: prontas, pendentes });
        garantirMes(dados.month);
        requestAnimationFrame(() => {
          const c = cartoes.get(novo.id);
          c?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          c?.classList.add('acabou-de-chegar');
        });
      }
      fechar(true);
    });
    if (!m) setTimeout(() => f.titulo.focus({ preventScroll: true }), 250);
  }, { classe: 'folha-form' }).then(() => {
    // cancelou: as fotos que estavam subindo só para este formulário param
    if (!salvo) for (const it of novos) if (it.estado !== 'pronto') fila.remover(it);
  });
}

async function apagarMomento(m) {
  if (!m) return;
  const ok = await confirmar(`Apagar “${m.title}”?`, 'O momento some da linha do tempo para os dois. As fotos continuam no álbum.', 'Apagar', true);
  if (!ok) return;
  await Mo.apagar(m);
  toast('Momento apagado');
}

function menuMomento(m) {
  folha(`
    <h2 class="folha-titulo">${esc(m.title)}</h2>
    <p class="folha-texto">${esc(dataMomento(m))} ${m.month.slice(0, 4)} · marcado por ${esc(nomeDe(m.createdBy))}</p>
    <div class="menu-lista">
      <button type="button" class="btn ghost largo" data-v="editar">✏️ Editar</button>
      <button type="button" class="btn perigo largo" data-v="apagar">🗑 Apagar momento</button>
    </div>`, (el, fechar) => el.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) fechar(b.dataset.v); }), { classe: 'curta' })
    .then((v) => {
      if (v === 'editar') setTimeout(() => abrirForm({ momento: m }), 180);
      if (v === 'apagar') setTimeout(() => apagarMomento(m), 180);
    });
}

function abrirFotos(m, k) {
  const fotos = m.photos.filter((p) => !p._up);
  const alvo = m.photos[k];
  const i = Math.max(0, fotos.indexOf(alvo));
  if (!fotos.length) return;
  abrirVisor({
    itens: fotos.map((p) => ({ src: fotoSrc(p), thumb: p.thumb, tipo: 'image', legenda: `${m.title} · ${dataMomento(m)} ${m.month.slice(0, 4)}`, foto: p })),
    indice: i,
    acoes: (it) => [{
      id: 'baixar', icone: '⬇', rotulo: 'baixar',
      onClick: () => baixarFoto(it.foto, `nos-${it.foto.id}.jpg`),
    }],
  });
}

// ===================== partida =====================
async function iniciar() {
  const ok = await partir({ prefixoCache: 'linha.' });
  if (!ok) return;
  $('view').innerHTML = `
    <section class="contador" aria-label="Contadores">
      <div><b id="c-dias">…</b><span>dias juntos</span></div>
      <div class="sep" aria-hidden="true">💛</div>
      <div><b id="c-mom">…</b><span id="c-mom-r">momentos marcados</span></div>
    </section>
    <p class="desde">desde 17 de junho de 2025</p>
    <section id="semente" class="semente" hidden></section>
    <ol class="linha" id="linha" aria-label="Linha do tempo"></ol>
    <div id="linha-estado"></div>`;
  $('fab').hidden = false;
  Mo.iniciar();
  Mo.aoMudar((ev) => {
    // id temporário virou o do servidor: o cartão é o mesmo (não pisca nem perde a rolagem)
    if (ev.tipo === 'id' && cartoes.has(ev.de)) {
      const el = cartoes.get(ev.de);
      cartoes.delete(ev.de);
      cartoes.set(ev.para, el);
      el.dataset.id = ev.para;
    }
    pintar();
  });
  pintar();
  if (!Mo.M.lista.length) $('linha-estado').innerHTML = '<div class="sk sk-cartao"></div><div class="sk sk-cartao"></div>';

  $('view').addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) { abrirForm({ mes: add.dataset.add }); return; }
    const sem = e.target.closest('[data-semente]');
    if (sem) { importar(sem.dataset.semente); return; }
    const card = e.target.closest('.mom');
    if (!card) return;
    const m = Mo.M.lista.find((x) => x.id === card.dataset.id);
    if (!m) return;
    const ac = e.target.closest('[data-acao]');
    if (ac?.dataset.acao === 'menu') { menuMomento(m); return; }
    if (ac?.dataset.acao === 'salvar') { Mo.tentarDeNovo(m); return; }
    const s = e.target.closest('.car-slide[data-foto]');
    if (s) abrirFotos(m, +s.dataset.k);
  });
  $('fab').onclick = () => abrirForm();
  // o ＋ sai do caminho ao rolar para baixo (cobria o ⋯ dos cartões) e volta ao subir
  let yAnt = scrollY;
  addEventListener('scroll', () => {
    const y = scrollY;
    if (Math.abs(y - yAnt) < 10) return;
    $('fab').classList.toggle('some', y > yAnt && y > 120);
    yAnt = y;
  }, { passive: true });

  try {
    await Mo.carregar();
    $('linha-estado').innerHTML = '';
  } catch (e) {
    $('linha-estado').innerHTML = Mo.M.lista.length ? '' : '<div class="vazio"><div class="grande">📡</div><p>Sem conexão agora.</p><button class="btn ghost" onclick="location.reload()">Tentar de novo</button></div>';
    if (Mo.M.lista.length) toast('Sem conexão — mostrando o que já estava salvo aqui');
  }
  pintar();
  const ocioso = window.requestIdleCallback || ((f) => setTimeout(f, 300));
  ocioso(() => Mo.carregarLugares());
  document.documentElement.dataset.pronto = '1';
  if (EMBED) document.title = 'Linha do tempo · Nós 💛';
  window.__linha = { M: Mo.M, fila, S };
}
iniciar();
