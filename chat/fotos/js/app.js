// Fotos — álbum "Nossas fotos" (fotos permanentes) + "Da conversa" (mídias do chat que ainda não expiraram).
// Grade virtualizada, miniatura borrada enquanto carrega, envio com fila de 2, tela cheia com zoom,
// seleção múltipla (toque longo) para apagar ou mandar para um momento da linha do tempo.
import {
  $, S, esc, api, partir, toast, fotoSrc, baixarFoto, midiaChatSrc, confirmar, mesDe, nomeMes, nomeDe, cache, aoAtualizar, EMBED,
} from './nucleo.js';
import { criarFila, textoProgresso, ligarSoltar, recusa } from './envio.js';
import { criarGrade } from './grade.js';
import { abrirVisor } from './visor.js';
import * as Mo from './momentos.js';

const PAG = 60;
const A = { fotos: [], hasMore: true, carregando: false, erro: null, carregou: false, total: null };
const C = { msgs: [], oldestAt: null, hasMore: true, carregando: false, iniciou: false, erro: null };
let aba = 'album';
let grade = null;
let selecao = null; // Set de ids (modo seleção) ou null
let visor = null;

const fila = criarFila({ paralelo: 2, aoMudar: (it) => aoMudarEnvio(it) });

// ===================== tela =====================
function montar() {
  $('view').innerHTML = `
    <div class="seg" role="tablist" aria-label="Qual álbum">
      <button role="tab" data-aba="album" class="on" aria-selected="true">💛 Nossas fotos</button>
      <button role="tab" data-aba="chat" aria-selected="false">💬 Da conversa</button>
    </div>
    <div class="acoes-album" id="acoes-album">
      <button class="btn primary" id="b-enviar" type="button">＋ Enviar fotos</button>
      <button class="btn ghost" id="b-camera" type="button" aria-label="Tirar foto">📷</button>
      <span class="dica">JPG, PNG, WEBP ou HEIC · ficam para sempre<span class="so-pc"> · ou solte aqui</span></span>
    </div>
    <p class="total-album" id="total-album" aria-live="polite"></p>
    <p class="dica-chat" id="dica-chat" hidden>As fotos e vídeos da conversa somem com o tempo. Guarde no álbum as que quiser para sempre 💛</p>
    <div id="fila" class="fila" hidden></div>
    <div id="grade-host"></div>
    <div id="rodape" class="rodape-grade"></div>`;
  grade = criarGrade($('grade-host'), { celula, aoFim: () => (aba === 'album' ? carregarMais() : carregarChat()) });

  $('view').querySelector('.seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-aba]');
    if (b && b.dataset.aba !== aba) trocarAba(b.dataset.aba);
  });
  $('b-enviar').onclick = () => $('arq-galeria').click();
  $('b-camera').onclick = () => $('arq-camera').click();
  for (const id of ['arq-galeria', 'arq-camera']) {
    $(id).addEventListener('change', (e) => {
      const fs = [...e.target.files];
      e.target.value = '';
      enviar(fs);
    });
  }
  ligarSoltar(document.body, (fs) => { if (aba !== 'album') trocarAba('album'); enviar(fs); });
  ligarToques($('grade-host'));
  $('fila').addEventListener('click', (e) => {
    const b = e.target.closest('[data-up]');
    if (!b) return;
    const it = fila.itens.find((x) => x.id === b.dataset.up);
    if (!it) return;
    if (b.dataset.f === 'tentar') fila.tentarDeNovo(it); else fila.remover(it);
  });
  $('rodape').addEventListener('click', (e) => { if (e.target.closest('[data-tentar]')) (aba === 'album' ? carregarMais(true) : carregarChat(true)); });
}

function trocarAba(nova) {
  aba = nova;
  sairSelecao();
  for (const b of document.querySelectorAll('[data-aba]')) {
    const on = b.dataset.aba === nova;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  }
  $('acoes-album').hidden = nova !== 'album';
  $('dica-chat').hidden = nova !== 'chat';
  $('fila').hidden = nova !== 'album' || !fila.itens.length;
  scrollTo(0, 0);
  if (nova === 'chat' && !C.iniciou) { C.iniciou = true; carregarChat(); }
  pintar();
}

// ===================== células =====================
const mesDaFoto = (p) => mesDe(p.createdAt);

function itensAlbum() {
  const subindo = fila.itens.filter((it) => it.estado !== 'pronto' && !it.paraMomento).map((it) => ({ id: it.id, _up: it, mes: mesDe(new Date().toISOString()) }));
  return [...subindo, ...A.fotos.map((p) => ({ ...p, mes: mesDaFoto(p) }))];
}
function itensChat() {
  const vivos = C.msgs.filter(midiaViva).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return vivos.map((m) => ({ ...m, mes: mesDe(m.createdAt), _chat: true }));
}
function midiaViva(m) {
  if (!m.id || (m.type !== 'image' && m.type !== 'video') || m.deletedAt || m.mediaExpired) return false;
  return !m.mediaExpiresAt || Date.parse(m.mediaExpiresAt) > Date.now();
}

function overlayEnvio(it) {
  if (it.estado === 'erro') return `<span class="envio erro"><span class="tentar" role="button" tabindex="0" data-tentar-up="${esc(it.id)}">↻ tentar de novo</span></span>`;
  const p = it.estado === 'enviando' ? it.pct || 0 : it.estado === 'salvando' ? 100 : 0;
  return `<span class="envio"><span class="anel" style="--p:${p}" data-t="${it.estado === 'enviando' ? p + '%' : '…'}"></span></span>`;
}

function celula(it) {
  const sel = selecao?.has(it.id) ? ' sel' : '';
  if (it._up) {
    const u = it._up;
    return `<button class="cel subindo" data-id="${esc(it.id)}" aria-label="Foto enviando">${u.previa ? `<img class="cel-img ok" src="${esc(u.previa)}" alt="">` : ''}${overlayEnvio(u)}</button>`;
  }
  if (it._chat) {
    const exp = it.mediaExpiresAt ? Math.max(1, Math.ceil((Date.parse(it.mediaExpiresAt) - Date.now()) / 864e5)) : null;
    const th = it.mediaThumb ? `<img class="cel-th" src="${esc(it.mediaThumb)}" alt="" aria-hidden="true">` : '';
    const img = it.type === 'image' ? `<img class="cel-img" loading="lazy" decoding="async" src="${esc(midiaChatSrc(it))}" alt="" onload="this.classList.add('ok')">` : '';
    return `<button class="cel${it.type === 'video' ? ' video' : ''}" data-id="${esc(it.id)}" aria-label="${it.type === 'video' ? 'Vídeo' : 'Foto'} da conversa de ${esc(nomeDe(it.author))}">${th}${img}${it.type === 'video' ? '<span class="cel-play">▶</span>' : ''}${exp ? `<span class="cel-exp${exp <= 1 ? ' urgente' : ''}">${exp <= 1 ? 'hoje' : exp + ' d'}</span>` : ''}</button>`;
  }
  const th = it.thumb ? `<img class="cel-th" src="${esc(it.thumb)}" alt="" aria-hidden="true">` : '';
  return `<button class="cel${sel}" data-id="${esc(it.id)}" aria-label="Foto de ${esc(nomeDe(it.createdBy))}, ${esc(nomeMes(it.mes))}">${th}<img class="cel-img" loading="lazy" decoding="async" src="${esc(fotoSrc(it, { w: 400 }))}" alt="" onload="this.classList.add('ok')" onerror="this.remove()"><span class="cel-check" aria-hidden="true"></span></button>`;
}

let pintarPedido = 0;
function pintar() {
  if (pintarPedido) return;
  pintarPedido = requestAnimationFrame(() => {
    pintarPedido = 0;
    const its = aba === 'album' ? itensAlbum() : itensChat();
    grade.definir(its);
    pintarRodape(its.length);
  });
}

function pintarTotal() {
  const el = $('total-album');
  if (!el) return;
  el.hidden = aba !== 'album' || A.total == null;
  if (A.total != null) el.textContent = A.total === 1 ? '1 foto guardada 💛' : `${A.total.toLocaleString('pt-BR')} fotos guardadas 💛`;
}
function pintarRodape(n) {
  pintarTotal();
  const R = aba === 'album' ? A : C;
  let h = '';
  if (R.erro && !R.carregando) h = `<div class="vazio"><div class="grande">📡</div><p>Sem conexão agora.</p><button class="btn ghost" data-tentar>Tentar de novo</button></div>`;
  else if (R.carregando || (aba === 'album' && !A.carregou)) h = `<div class="grade-sk">${'<span class="sk"></span>'.repeat(n ? 3 : 12)}</div>`;
  else if (!n) {
    h = aba === 'album'
      ? '<div class="vazio"><div class="grande">📷</div><h3>Nenhuma foto ainda</h3><p>Envie a primeira — ela fica guardada para sempre aqui.</p></div>'
      : '<div class="vazio"><div class="grande">💬</div><h3>Nada na conversa</h3><p>Nenhuma foto ou vídeo da conversa disponível agora.</p></div>';
  } else if (!R.hasMore) h = `<p class="fim-grade">${n} ${aba === 'album' ? (n === 1 ? 'foto' : 'fotos') : (n === 1 ? 'mídia' : 'mídias')} · é tudo 💛</p>`;
  $('rodape').innerHTML = h;
}

// ===================== dados: álbum =====================
function guardarCache() {
  cache.set('fotos.cache', A.fotos.slice(0, 24));
}

/** primeira página (abertura, tempo real, reconexão): junta sem piscar. */
async function carregarInicio() {
  A.carregando = true;
  pintar();
  try {
    const r = await api(`/nos/photos?limit=${PAG}`);
    const pag = r.photos || [];
    if (Number.isFinite(r.total)) A.total = r.total;
    const maisVelha = pag.length ? pag[pag.length - 1].createdAt : null;
    const resto = maisVelha && r.hasMore ? A.fotos.filter((p) => p.createdAt < maisVelha) : [];
    A.fotos = [...pag, ...resto];
    if (!A.carregou || !resto.length) A.hasMore = !!r.hasMore;
    A.carregou = true;
    A.erro = null;
    guardarCache();
  } catch (e) {
    A.erro = e;
  } finally {
    A.carregando = false;
    pintar();
  }
}

async function carregarMais(forcar = false) {
  if (A.carregando || !A.carregou || !A.hasMore || (A.erro && !forcar)) return;
  const ult = A.fotos[A.fotos.length - 1];
  if (!ult) return;
  A.carregando = true;
  A.erro = null;
  pintar();
  try {
    const r = await api(`/nos/photos?before=${encodeURIComponent(ult.createdAt)}&limit=${PAG}`);
    const tem = new Set(A.fotos.map((p) => p.id));
    A.fotos.push(...(r.photos || []).filter((p) => !tem.has(p.id)));
    A.hasMore = !!r.hasMore;
    if (Number.isFinite(r.total)) A.total = r.total;
  } catch (e) {
    A.erro = e;
  } finally {
    A.carregando = false;
    pintar();
  }
}

// ===================== dados: da conversa =====================
async function carregarChat(forcar = false) {
  if (C.carregando || !C.hasMore || (C.erro && !forcar)) return;
  C.carregando = true;
  C.erro = null;
  pintar();
  try {
    // páginas de 40 mensagens até juntar umas 24 mídias novas (no máx. 6 páginas por vez)
    let achou = 0;
    for (let k = 0; k < 6 && C.hasMore && achou < 24; k++) {
      const q = C.oldestAt ? `before=${encodeURIComponent(C.oldestAt)}&` : '';
      const r = await api(`/chat/messages?${q}limit=40`);
      const ms = r.messages || [];
      if (ms.length) C.oldestAt = ms.reduce((a, m) => (m.createdAt < a ? m.createdAt : a), ms[0].createdAt);
      C.hasMore = !!r.hasMore && ms.length > 0;
      const tem = new Set(C.msgs.map((m) => m.id));
      const novas = ms.filter((m) => midiaViva(m) && !tem.has(m.id));
      C.msgs.push(...novas);
      achou += novas.length;
    }
  } catch (e) {
    C.erro = e;
  } finally {
    C.carregando = false;
    pintar();
  }
}

// ===================== envio =====================
function enviar(arquivos) {
  const ok = [];
  for (const f of arquivos) {
    const r = recusa(f);
    if (r) toast(r); else ok.push(f);
  }
  if (!ok.length) return;
  fila.adicionar(ok);
  $('fila').hidden = aba !== 'album';
  scrollTo({ top: 0, behavior: 'smooth' });
}

let filaPedido = 0;
let esconderFilaT = null;
function aoMudarEnvio(it) {
  if (it.estado === 'pronto' && it.foto && !it._entrou) {
    it._entrou = true;
    if (!A.fotos.some((p) => p.id === it.foto.id)) { A.fotos.unshift(it.foto); if (A.total != null) A.total++; }
    guardarCache();
  }
  // progresso: só a célula muda (a grade não é refeita a cada %)
  const el = grade?.celulaEl(it.id);
  const ov = el && it.estado !== 'pronto' ? el.querySelector('.envio') : null;
  if (ov) ov.outerHTML = overlayEnvio(it);
  else pintar();
  if (!filaPedido) filaPedido = requestAnimationFrame(pintarFila);
}

function pintarFila() {
  filaPedido = 0;
  const box = $('fila');
  const its = fila.itens.filter((x) => !x.paraMomento);
  if (!its.length) { box.hidden = true; return; }
  const { n, prontas, falhas, ativos } = (() => {
    const pr = its.filter((x) => x.estado === 'pronto').length;
    const fa = its.filter((x) => x.estado === 'erro').length;
    return { n: its.length, prontas: pr, falhas: fa, ativos: its.length - pr - fa };
  })();
  const resumo = ativos
    ? `Enviando ${n} ${n === 1 ? 'foto' : 'fotos'} · ${prontas} de ${n} ${prontas === 1 ? 'pronta' : 'prontas'}`
    : falhas ? `${prontas} de ${n} enviadas` : `✓ ${n === 1 ? '1 foto enviada' : n + ' fotos enviadas'}`;
  box.hidden = aba !== 'album';
  box.innerHTML = `
    <div class="fila-topo"><span class="resumo">${resumo}${falhas ? ` · <span class="falhou">${falhas} falhou</span>` : ''}</span>
      ${!ativos ? '<button class="btn mini ghost" data-limpar>ok</button>' : ''}</div>
    <div class="fila-lista">${its.map((it) => `
      <div class="faixa ${it.estado}" data-faixa="${esc(it.id)}">
        ${it.previa ? `<img src="${esc(it.previa)}" alt="">` : '<span class="sem-previa"></span>'}
        <span class="nome">${esc(it.nome)}</span>
        <span class="barra"><span style="width:${it.estado === 'pronto' ? 100 : it.pct || 0}%"></span></span>
        <span class="info">${esc(textoProgresso(it))}${it.tamanho ? ' · ' + fmtTam(it) : ''}</span>
        <span class="acao">${it.estado === 'erro'
          ? `<button class="btn mini primary" data-up="${esc(it.id)}" data-f="tentar">↻ tentar de novo</button><button class="icone-btn" data-up="${esc(it.id)}" data-f="tirar" aria-label="Remover">✕</button>`
          : ''}</span>
      </div>`).join('')}</div>`;
  box.querySelector('[data-limpar]')?.addEventListener('click', limparFila);
  clearTimeout(esconderFilaT);
  if (!ativos && !falhas) esconderFilaT = setTimeout(limparFila, 4000);
}
function fmtTam(it) {
  const b = it.prep?.blob?.size || it.tamanho;
  return b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB';
}
function limparFila() {
  for (const it of fila.itens) if (it.estado === 'pronto' && it.previa) setTimeout(() => URL.revokeObjectURL(it.previa), 1000);
  fila.limparProntos();
  pintarFila();
}

// ===================== toques: abrir, toque longo = seleção =====================
function ligarToques(host) {
  let t = null;
  let ini = null;
  let longo = false;
  host.addEventListener('contextmenu', (e) => { if (e.target.closest('.cel')) e.preventDefault(); });
  host.addEventListener('pointerdown', (e) => {
    const c = e.target.closest('.cel');
    longo = false;
    if (!c || aba !== 'album' || c.classList.contains('subindo')) return;
    ini = { x: e.clientX, y: e.clientY };
    clearTimeout(t);
    t = setTimeout(() => {
      longo = true;
      navigator.vibrate?.(15);
      if (!selecao) entrarSelecao();
      alternar(c.dataset.id);
    }, 480);
  });
  const cancelar = () => clearTimeout(t);
  host.addEventListener('pointermove', (e) => { if (ini && Math.hypot(e.clientX - ini.x, e.clientY - ini.y) > 10) cancelar(); });
  host.addEventListener('pointerup', cancelar);
  host.addEventListener('pointercancel', cancelar);
  host.addEventListener('click', (e) => {
    const tentar = e.target.closest('[data-tentar-up]');
    if (tentar) {
      const it = fila.itens.find((x) => x.id === tentar.dataset.tentarUp);
      if (it) fila.tentarDeNovo(it);
      return;
    }
    const c = e.target.closest('.cel');
    if (!c) return;
    if (longo) { longo = false; return; }
    if (c.classList.contains('subindo')) return;
    if (selecao) { alternar(c.dataset.id); return; }
    abrir(c.dataset.id);
  });
}

// ===================== seleção =====================
function entrarSelecao() {
  selecao = new Set();
  document.body.classList.add('selecionando');
  $('selecao').hidden = false;
  pintarSelecao();
}
function sairSelecao() {
  if (!selecao) return;
  const ids = [...selecao];
  selecao = null;
  document.body.classList.remove('selecionando');
  $('selecao').hidden = true;
  for (const id of ids) grade?.celulaEl(id)?.classList.remove('sel');
}
function alternar(id) {
  if (!selecao) return;
  if (selecao.has(id)) selecao.delete(id); else selecao.add(id);
  grade.celulaEl(id)?.classList.toggle('sel', selecao.has(id));
  if (!selecao.size) { sairSelecao(); return; }
  pintarSelecao();
}
function pintarSelecao() {
  $('sel-n').textContent = selecao.size === 1 ? '1 selecionada' : `${selecao.size} selecionadas`;
}
function ligarBarraSelecao() {
  $('sel-x').onclick = sairSelecao;
  $('sel-momento').onclick = async () => {
    const fotos = A.fotos.filter((p) => selecao?.has(p.id));
    const m = await Mo.mandarParaMomento(fotos);
    if (m) sairSelecao();
  };
  $('sel-apagar').onclick = async () => {
    const fotos = A.fotos.filter((p) => selecao?.has(p.id));
    if (await apagarFotos(fotos)) sairSelecao();
  };
}

// ===================== apagar =====================
async function apagarFotos(fotos) {
  const minhas = fotos.filter((p) => p.createdBy === S.me);
  const outras = fotos.length - minhas.length;
  if (!minhas.length) { toast(`Só quem enviou pode apagar — ${fotos.length === 1 ? 'esta é' : 'estas são'} de ${nomeDe(S.other)}`); return false; }
  const ok = await confirmar(
    minhas.length === 1 ? 'Apagar esta foto?' : `Apagar ${minhas.length} fotos?`,
    `Some do álbum e dos momentos da linha do tempo, para os dois.${outras ? ` ${outras === 1 ? '1 foto é' : outras + ' fotos são'} de ${nomeDe(S.other)} e ${outras === 1 ? 'fica' : 'ficam'}.` : ''}`,
    'Apagar', true,
  );
  if (!ok) return false;
  const antes = A.fotos.slice();
  const ids = new Set(minhas.map((p) => p.id));
  A.fotos = A.fotos.filter((p) => !ids.has(p.id));
  pintar();
  const rs = await Promise.allSettled(minhas.map((p) => api('/nos/photos/' + encodeURIComponent(p.id), { method: 'DELETE' })));
  const falhas = minhas.filter((_, k) => rs[k].status === 'rejected');
  for (const p of minhas) if (!falhas.includes(p)) Mo.esquecerFoto(p.id);
  if (A.total != null) A.total = Math.max(0, A.total - (minhas.length - falhas.length));
  if (falhas.length) {
    const volta = new Set(falhas.map((p) => p.id));
    A.fotos = antes.filter((p) => !ids.has(p.id) || volta.has(p.id));
    toast(`${falhas.length === 1 ? 'Uma foto não' : falhas.length + ' fotos não'} foi apagada — ${rs.find((r) => r.status === 'rejected').reason.message}`);
    pintar();
  } else toast(minhas.length === 1 ? 'Foto apagada' : `${minhas.length} fotos apagadas`);
  guardarCache();
  return true;
}

// ===================== tela cheia =====================
async function baixar(src, nome) {
  try {
    const r = await fetch(src);
    if (!r.ok) throw new Error();
    const b = await r.blob();
    const u = URL.createObjectURL(b);
    const a = document.createElement('a');
    a.href = u;
    a.download = nome;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 4000);
  } catch {
    window.open(src, '_blank', 'noopener');
  }
}
const dataCurta = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });

function abrir(id) {
  if (aba === 'album') {
    const lista = A.fotos;
    const k = lista.findIndex((p) => p.id === id);
    if (k < 0) return;
    const comoItem = (p) => ({ src: fotoSrc(p), thumb: p.thumb, tipo: 'image', legenda: `${nomeDe(p.createdBy)} · ${dataCurta(p.takenAt || p.createdAt)}`, foto: p });
    visor = abrirVisor({
      itens: lista.map(comoItem),
      indice: k,
      aoFechar: () => { visor = null; },
      acoes: (it) => [
        { id: 'baixar', icone: '⬇', rotulo: 'baixar', onClick: () => baixarFoto(it.foto, `nos-${it.foto.id}.jpg`) },
        { id: 'momento', icone: '📅', rotulo: 'usar numa data', onClick: () => Mo.mandarParaMomento([it.foto]) },
        ...(it.foto.createdBy === S.me ? [{
          id: 'apagar', icone: '🗑', rotulo: 'apagar',
          onClick: async (item, i, v) => {
            if (await apagarFotos([item.foto])) v.trocar(A.fotos.map(comoItem), i);
          },
        }] : []),
      ],
    });
  } else {
    const lista = itensChat();
    const k = lista.findIndex((m) => m.id === id);
    if (k < 0) return;
    visor = abrirVisor({
      itens: lista.map((m) => {
        const exp = m.mediaExpiresAt ? Math.max(1, Math.ceil((Date.parse(m.mediaExpiresAt) - Date.now()) / 864e5)) : null;
        return {
          src: midiaChatSrc(m), thumb: m.mediaThumb, tipo: m.type === 'video' ? 'video' : 'image', msg: m,
          selo: exp ? `<span class="exp${exp <= 1 ? ' urgente' : ''}">${exp <= 1 ? 'some hoje' : `some em ${exp} dias`} · <a href="${esc(midiaChatSrc(m, true))}" download>⬇ baixar</a></span>` : '',
        };
      }),
      indice: k,
      aoFechar: () => { visor = null; },
      acoes: (it) => [
        { id: 'baixar', icone: '⬇', rotulo: 'baixar', onClick: () => baixar(midiaChatSrc(it.msg, true), `conversa-${it.msg.id}.${it.tipo === 'video' ? 'mp4' : 'jpg'}`) },
        ...(it.tipo === 'image' ? [
          { id: 'guardar', icone: '💛', rotulo: 'guardar no álbum', onClick: () => guardarDoChat(it.msg) },
          { id: 'momento', icone: '📅', rotulo: 'usar numa data', onClick: () => guardarDoChat(it.msg, true) },
        ] : []),
      ],
    });
  }
}

/** mídia do chat (expira) → foto permanente; com paraMomento, escolhe o mês antes. */
async function guardarDoChat(m, paraMomento = false) {
  let escolha = null;
  if (paraMomento) {
    escolha = await Mo.escolherMomento({ quando: m.createdAt });
    if (!escolha) return;
  }
  const fonte = {
    nome: `conversa-${m.id}.jpg`,
    previa: m.mediaThumb || null,
    pegar: async () => {
      const r = await fetch(midiaChatSrc(m));
      if (!r.ok) throw new Error('a foto já expirou?');
      const b = await r.blob();
      return new File([b], `conversa-${m.id}.jpg`, { type: b.type || 'image/jpeg' });
    },
  };
  const [it] = fila.adicionar([fonte]);
  if (escolha?.novo) {
    Mo.criar({ ...escolha.novo, pendentes: [it] });
    toast(`Guardando e criando “${escolha.novo.title}” 💛`);
  } else if (escolha?.momento) {
    const mm = escolha.momento;
    Mo.editar(mm, { month: mm.month, day: mm.day, title: mm.title, text: mm.text, placeId: mm.placeId, pendentes: [it] });
    toast(`Guardando e mandando para “${mm.title}” 💛`);
  } else toast('Guardando no álbum… 💛');
}

// ===================== partida =====================
async function iniciar() {
  const ok = await partir({ prefixoCache: 'fotos.' });
  if (!ok) return;
  montar();
  ligarBarraSelecao();
  const c = cache.get('fotos.cache');
  if (Array.isArray(c) && c.length) { A.fotos = c; A.carregou = true; }
  pintar();
  await carregarInicio();
  document.documentElement.dataset.pronto = '1';
  aoAtualizar((p) => {
    if (p.kind === 'photo' || p.kind === 'reconnect') carregarInicio();
    if ((p.kind === 'reconnect') && C.iniciou) { C.msgs = []; C.oldestAt = null; C.hasMore = true; carregarChat(); }
  });
  if (EMBED) document.title = 'Nossas fotos · Nós 💛';
  // ganchos de teste
  window.__fotos = { A, C, fila, get grade() { return grade; }, get selecao() { return selecao; } };
}
iniciar();
