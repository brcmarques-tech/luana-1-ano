// Página do LUGAR (tela cheia por cima do mapa): capa que troca, todas as fotos, título, texto e música.
// UI otimista em tudo; o lugar só é criado no servidor quando chega a primeira coisa (foto/texto/música).
import * as A from './api.js';
import { mudo, setMudo, aoMudar } from '../../../js/som.js';

// lugares antigos que escolheram uma das músicas do app continuam tocando (não dá mais para escolher)
const NOMES_NOSSAS = {
  'antes-do-primeiro-beijo': 'Antes do primeiro beijo', 'kimi-datta': '君だった', 'cetait-toi': "C'était Toi", neoyeosseo: '너였어', 'eto-ty': 'Это ты',
};
const MAX_FOTO = 40 * 1024 * 1024;
const MAX_MP3 = 15 * 1024 * 1024;
const PARALELO = 2;
const VOL = 0.85;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'u' + Math.random().toString(36).slice(2));
const fmtSeg = (s) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`);
const fmtMB = (b) => (b / 1048576).toFixed(b > 10485760 ? 0 : 1).replace('.', ',') + ' MB';

let st = null; // estado da página aberta

// ===================== compressão (no celular, antes de subir) =====================
const toBlob = (c, q) => new Promise((r) => c.toBlob(r, 'image/jpeg', q));
async function comprimir(file) {
  let src;
  let w0;
  let h0;
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
    w0 = src.width; h0 = src.height;
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      src = img; w0 = img.naturalWidth; h0 = img.naturalHeight;
    } catch {
      throw Object.assign(new Error('formato que o celular não abre (HEIC?) — escolha JPG'), { fatal: true });
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const s = Math.min(1, 2000 / Math.max(w0, h0));
  const w = Math.round(w0 * s);
  const h = Math.round(h0 * s);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(src, 0, 0, w, h);
  const blob = await toBlob(c, 0.85);
  // miniatura ≤ 12 KB (data URL) — aparece na hora no mapa e na lista
  let t = 200;
  let q = 0.7;
  let thumb = '';
  for (let i = 0; i < 8; i++) {
    const tc = document.createElement('canvas');
    const ts = t / Math.max(w, h);
    tc.width = Math.max(1, Math.round(w * ts)); tc.height = Math.max(1, Math.round(h * ts));
    tc.getContext('2d').drawImage(c, 0, 0, tc.width, tc.height);
    thumb = tc.toDataURL('image/jpeg', q);
    if (thumb.length <= 12000) break;
    t = Math.round(t * 0.8); q = Math.max(0.35, q - 0.08);
  }
  src.close?.();
  return { blob, width: w, height: h, thumb };
}

// ===================== fila serial das escritas do lugar (respostas em ordem) =====================
function serial(s, fn) {
  const p = s.cadeia.then(fn, fn);
  s.cadeia = p.catch(() => {});
  return p;
}

/** cria o lugar no servidor na primeira coisa adicionada; devolve o id */
function garantir(s) {
  if (s.place?.id) return Promise.resolve(s.place.id);
  s.criando ||= A.criarLugar(s.info).then((place) => {
    const local = s.place || {};
    s.place = { ...place, photos: place.photos || local.photos || [], text: local.text ?? place.text, title: local.title ?? place.title, music: local.music ?? place.music };
    A.atualizarResumo(s.place);
    return place.id;
  }).finally(() => { s.criando = null; });
  return s.criando;
}

/** resposta do servidor → estado, sem atropelar o que está sendo digitado */
function aplicar(place, { manterTexto = true } = {}) {
  if (!place || !st) return;
  const t = st.place?.text;
  const ti = st.place?.title;
  st.place = { ...place, photos: place.photos || st.place?.photos || [] };
  if (manterTexto && st.digitando.text) st.place.text = t;
  if (manterTexto && st.digitando.title) st.place.title = ti;
  A.atualizarResumo(st.place);
  desenharCapa();
  desenharGrade();
  desenharMusica();
}

function salvar(patch, desfazer, s = st) {
  return serial(s, async () => {
    const id = await garantir(s);
    const place = await A.salvarLugar(id, patch);
    if (st === s) aplicar(place); else A.atualizarResumo(place);
    return place;
  }).catch((e) => {
    if (st === s) desfazer?.();
    s.toast(e.status === 0 ? 'Sem conexão — não salvou' : 'Não salvou: ' + e.message);
    throw e;
  });
}

// ===================== abrir / fechar =====================
export function abrir(root, { info, resumo, empilhar, voltar, toast }) {
  if (st) fecharAgora();
  st = {
    root, info, empilhar, voltar, toast,
    place: resumo?.id ? { ...resumo, photos: null } : null,
    capaI: 0,
    cadeia: Promise.resolve(),
    criando: null,
    digitando: {},
    fila: [],
    ativos: 0,
    previews: new Map(),
    organizar: false,
    audio: null,
    tocando: null,
    offs: [],
  };
  // página de cidade, de estado ou de país (mesma página)
  const nivel = info.level || (info.city ? 'cidade' : info.admin1 ? 'estado' : 'pais');
  const nome = nivel === 'cidade' ? info.city : nivel === 'estado' ? info.admin1Name || info.admin1 : info.countryName;
  const lugarTxt = nivel === 'cidade' ? [info.admin1Name, info.countryName].filter(Boolean).join(' · ') : nivel === 'estado' ? info.countryName : 'nosso país 💛';
  const trilha = nivel === 'cidade' ? [info.countryName, info.admin1Name] : nivel === 'estado' ? [info.countryName] : ['🌎 Mundo'];
  root.innerHTML = `
    <div class="lg-top">
      <button type="button" class="pill" data-a="voltar">← mapa</button>
      <span class="lg-trilha">${esc(trilha.filter(Boolean).join(' › '))}</span>
      <button type="button" class="pill redondo" data-a="mudo" aria-label="som"></button>
    </div>
    <div class="lg-rolo">
      <div class="capa" data-a="capa" role="button" aria-label="trocar a foto da capa">
        <img class="capa-a" alt=""><img class="capa-b" alt="">
        <div class="capa-vazia"><span>📷</span><b>Coloque as fotos de vocês aqui</b><small>toque para escolher</small></div>
        <div class="capa-sombra"></div>
        <div class="capa-txt"><h1 class="lg-nome">${esc(nome)}</h1><small>${esc(lugarTxt)}</small></div>
        <div class="capa-pontos"></div>
      </div>
      <div class="lg-corpo">
        <label class="campo"><span>título</span>
          <input class="lg-titulo" maxlength="80" placeholder="${esc(nome)} — dê um nome pra esse lugar" autocomplete="off"></label>
        <section class="bloco bloco-musica">
          <div class="bloco-cab"><h2>Nossa música</h2></div>
          <div class="musicas"></div>
          <input type="file" class="in-mp3" accept="audio/mpeg,audio/mp3,.mp3,audio/*" hidden>
        </section>
        <section class="bloco">
          <div class="bloco-cab"><h2>Nosso texto</h2><small class="salvo" aria-live="polite"></small></div>
          <textarea class="lg-texto" rows="4" placeholder="O que vocês viveram aqui? 💛"></textarea>
        </section>
        <section class="bloco">
          <div class="bloco-cab"><h2>Fotos <small class="n-fotos"></small></h2>
            <span class="acoes"><button type="button" class="pill" data-a="organizar" hidden>✏️ organizar</button>
            <button type="button" class="pill rosa" data-a="mais">+ fotos</button></span></div>
          <div class="fila-cab" hidden></div>
          <div class="grade"></div>
          <p class="aceitos">JPG, PNG, WEBP · várias de uma vez · a foto é reduzida no celular antes de subir</p>
          <input type="file" class="in-fotos" accept="image/*" multiple hidden>
        </section>
      </div>
    </div>
    <div class="visor" hidden>
      <div class="visor-palco"><img alt=""></div>
      <div class="visor-barra">
        <button type="button" class="pill" data-a="v-fechar">✕</button>
        <span class="visor-n"></span>
        <button type="button" class="pill" data-a="v-capa">⭐ usar como capa</button>
      </div>
    </div>`;
  root.dataset.nivel = nivel;
  root.hidden = false;
  root.scrollTop = 0;
  requestAnimationFrame(() => root.classList.add('aberto'));
  const q = (s) => root.querySelector(s);
  st.q = q;
  // a barra de cima ganha fundo ao rolar: o título da capa não passa por baixo do "← mapa"
  root.classList.remove('rolou');
  fixarAlturaCapa(root, true);
  const rolo = q('.lg-rolo');
  rolo.addEventListener('scroll', () => root.classList.toggle('rolou', rolo.scrollTop > 24), { passive: true });

  // eventos
  root.onclick = cliques;
  q('.in-fotos').onchange = (e) => { adicionarFotos([...e.target.files]); e.target.value = ''; };
  q('.in-mp3').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) escolherMp3(f); };
  ligarSoltar(q('.bloco-musica'));
  ligarCampo(q('.lg-texto'), 'text', 900);
  ligarCampo(q('.lg-titulo'), 'title', 900);
  ligarCapa(q('.capa'));
  ligarVisor(q('.visor'));
  const off = aoMudar(() => desenharMudo());
  st.offs.push(off);
  st.offs.push(A.onRemote((p) => {
    if (p.kind === 'place' && st?.place?.id && p.id === st.place.id) recarregar();
  }));
  desenharMudo();
  desenharTudo();

  if (resumo?.music) tocarMusica(true); // ainda dentro do toque: o navegador deixa tocar
  if (resumo?.id) recarregar(true);
  return () => fecharAnimado();
}

async function recarregar(primeira = false) {
  const id = st?.place?.id;
  if (!id) return;
  try {
    const place = await A.pegarLugar(id);
    if (!st || st.place?.id !== id) return;
    aplicar(place);
    // nunca troca o campo que está com o cursor
    const tx = q('.lg-texto');
    const ti = q('.lg-titulo');
    if (!st.digitando.text && document.activeElement !== tx) { tx.value = st.place.text || ''; autoAltura(tx); }
    if (!st.digitando.title && document.activeElement !== ti) ti.value = st.place.title || '';
    if (primeira) tocarMusica(true);
  } catch (e) {
    if (e.status === 404) { A.tirarResumo(id); st.toast('Esse lugar foi apagado'); st.voltar(); return; }
    if (primeira) st?.toast('Sem conexão — mostrando o que já estava salvo');
  }
}
const q = (s) => st?.q(s);

function desenharTudo() {
  const p = st.place;
  q('.lg-titulo').value = p?.title || '';
  q('.lg-texto').value = p?.text || '';
  desenharCapa();
  desenharGrade();
  desenharMusica();
}

function fecharAgora() {
  if (!st) return;
  pararMusica(0);
  if (st.mp3) { st.mp3.fechou = true; URL.revokeObjectURL(st.mp3.url); }
  st.offs.forEach((f) => f());
  st.root.onclick = null;
  st.root.hidden = true;
  st.root.classList.remove('aberto');
  st.root.innerHTML = '';
  st = null;
}

function fecharAnimado() {
  if (!st) return;
  // texto pendente: salva já
  for (const k of ['text', 'title']) if (st.pendente?.[k]) { clearTimeout(st.pendente[k]); st.pendente[k] = null; salvarCampo(k); }
  const s = st;
  if (s.pendente?.mp3Nome) { clearTimeout(s.pendente.mp3Nome); s.pendente.mp3Nome = null; salvarNome(); }
  pararMusica(500);
  if (s.mp3) { const u = s.mp3.url; setTimeout(() => URL.revokeObjectURL(u), 800); }
  s.offs.forEach((f) => f());
  s.root.classList.remove('aberto');
  st = null;
  setTimeout(() => { if (!st) { s.root.hidden = true; s.root.innerHTML = ''; } }, 220);
}

// ===================== cliques =====================
function cliques(e) {
  const b = e.target.closest('[data-a]');
  if (!b || !st) return;
  const a = b.dataset.a;
  if (a === 'voltar') st.voltar();
  else if (a === 'mudo') setMudo(!mudo());
  else if (a === 'mais') q('.in-fotos').click();
  else if (a === 'organizar') { st.organizar = !st.organizar; desenharGrade(); }
  else if (a === 'tocar') alternarMusica();
  else if (a === 'mp3-retry') tentarMp3DeNovo();
  else if (a === 'mp3-remover') removerMusica();
  else if (a === 'mp3') q('.in-mp3').click();
  else if (a === 'foto') abrirVisor(b.dataset.id);
  else if (a === 'capa-de') usarComoCapa(b.dataset.id);
  else if (a === 'esq' || a === 'dir') mover(b.dataset.id, a === 'esq' ? -1 : 1);
  else if (a === 'remover') remover(b.dataset.id);
  else if (a === 'retry') tentarDeNovo(b.dataset.id);
  else if (a === 'cancelar') cancelarItem(b.dataset.id);
  else if (a === 'v-fechar') st.voltar();
  else if (a === 'v-capa') { usarComoCapa(st.visor?.id); st.toast('Agora é a capa ⭐'); }
}

// ===================== capa =====================
// altura da capa em px, medida ao abrir: com 62vh ela encolhia/crescia junto com o teclado
// (o app encolhe a aba) e tudo embaixo pulava (CLS 0,4 ao fechar o teclado). Só muda se a
// largura mudar (girou o celular).
let larguraCapa = 0;
function fixarAlturaCapa(root, forcar = false) {
  if (!forcar && innerWidth === larguraCapa) return;
  larguraCapa = innerWidth;
  root.style.setProperty('--capa-h', Math.round(Math.max(300, Math.min(innerHeight * 0.62, 520))) + 'px');
}
addEventListener('resize', () => { if (st) fixarAlturaCapa(st.root); });
const fotos = () => st.place?.photos || [];
function sequenciaCapa() {
  const f = st.place?.photos || (st.place?.cover ? [st.place.cover] : []);
  if (!f.length) return [];
  const i = Math.max(0, f.findIndex((x) => x.id === st.place.coverPhotoId));
  return [...f.slice(i), ...f.slice(0, i)];
}
const srcDe = (f) => st.previews.get(f.id) || A.photoUrl(f);

function desenharCapa() {
  if (!st) return;
  const seq = sequenciaCapa();
  const capa = q('.capa');
  capa.classList.toggle('vazia', !seq.length);
  const pontos = q('.capa-pontos');
  if (!seq.length) { pontos.innerHTML = ''; return; }
  st.capaI = ((st.capaI % seq.length) + seq.length) % seq.length;
  const f = seq[st.capaI];
  const [a, b] = [q('.capa-a'), q('.capa-b')];
  const visivel = a.classList.contains('on') ? a : b.classList.contains('on') ? b : null;
  const outra = visivel === a ? b : a;
  if (visivel?.dataset.id === f.id) { /* já está */ } else {
    outra.dataset.id = f.id;
    outra.style.backgroundImage = f.thumb ? `url("${f.thumb}")` : '';
    const mostrar = () => { outra.classList.add('on'); visivel?.classList.remove('on'); };
    outra.onload = mostrar;
    outra.onerror = mostrar;
    outra.src = srcDe(f);
    if (outra.complete && outra.naturalWidth) mostrar();
  }
  pontos.innerHTML = seq.length > 1 ? seq.map((_, i) => `<i${i === st.capaI ? ' class="on"' : ''}></i>`).join('') : '';
  capa.dataset.fotoId = f.id;
}

function ligarCapa(el) {
  let x0 = null;
  let y0 = 0;
  let mexeu = false;
  el.addEventListener('pointerdown', (e) => { x0 = e.clientX; y0 = e.clientY; mexeu = false; });
  el.addEventListener('pointermove', (e) => { if (x0 != null && Math.abs(e.clientX - x0) > 10) mexeu = true; });
  el.addEventListener('pointerup', (e) => {
    if (x0 == null) return;
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    x0 = null;
    if (!fotos().length) { q('.in-fotos').click(); return; }
    if (mexeu && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) st.capaI += dx < 0 ? 1 : -1;
    else if (!mexeu) st.capaI += 1;
    else return;
    desenharCapa();
  });
  el.addEventListener('pointercancel', () => { x0 = null; });
}

// ===================== grade =====================
function desenharGrade() {
  if (!st) return;
  if (st.place?.id && !st.place.photos) {
    // ainda buscando: esqueleto do tamanho certo
    q('.grade').innerHTML = '<div class="tile sk"></div>'.repeat(Math.min(st.place.photoCount || 3, 6));
    return;
  }
  const f = fotos();
  const ids = new Set(f.map((x) => x.id));
  const pend = st.fila.filter((it) => !(it.photo && ids.has(it.photo.id)));
  const capaId = sequenciaCapa()[0]?.id;
  q('.n-fotos').textContent = f.length ? `(${f.length})` : '';
  const org = st.organizar && f.length > 0;
  q('[data-a="organizar"]').hidden = f.length < 1;
  q('[data-a="organizar"]').textContent = org ? '✓ pronto' : '✏️ organizar';
  q('.grade').classList.toggle('org', org);
  q('.grade').innerHTML = f.map((x, i) => `
    <div class="tile${x.id === capaId ? ' e-capa' : ''}" data-id="${esc(x.id)}">
      <button type="button" class="tile-img" data-a="foto" data-id="${esc(x.id)}" aria-label="abrir foto ${i + 1}"
        style="${x.thumb ? `background-image:url('${x.thumb}')` : ''}"><img src="${esc(srcDe(x))}" alt="" loading="lazy" decoding="async"></button>
      ${x.id === capaId ? '<span class="selo">⭐ capa</span>' : ''}
      ${org ? `<div class="tile-org">
        <button type="button" data-a="capa-de" data-id="${esc(x.id)}" aria-label="usar como capa">⭐</button>
        <button type="button" data-a="esq" data-id="${esc(x.id)}" aria-label="mover para trás"${i === 0 ? ' disabled' : ''}>‹</button>
        <button type="button" data-a="dir" data-id="${esc(x.id)}" aria-label="mover para frente"${i === f.length - 1 ? ' disabled' : ''}>›</button>
        <button type="button" data-a="remover" data-id="${esc(x.id)}" aria-label="remover">🗑</button></div>` : ''}
    </div>`).join('') + pend.map(htmlItem).join('');
  desenharFilaCab();
}

// ===================== fila de upload (5 sinais) =====================
function htmlItem(it) {
  const pct = Math.round((it.pct || 0) * 100);
  let txt = '';
  if (it.estado === 'aguardando') txt = '<b>na fila</b>';
  else if (it.estado === 'comprimindo') txt = '<b>preparando…</b>';
  else if (it.estado === 'enviando') txt = `<b>${pct}%</b><small>${it.faltam ? 'faltam ' + fmtSeg(it.faltam) : fmtMB(it.tam || it.file.size)}</small>`;
  else if (it.estado === 'salvando') txt = '<b>100%</b><small>salvando…</small>';
  else if (it.estado === 'pronto') txt = '<b>✓</b><small>enviada agora</small>';
  else if (it.estado === 'erro') txt = `<b>Falhou</b><small>${esc(it.erro)}${it.pct ? ` · parou em ${pct}% — foto guardada` : ''}</small>
      ${it.fatal ? '' : `<button type="button" class="mini" data-a="retry" data-id="${it.id}">↻ tentar de novo</button>`}
      <button type="button" class="mini x" data-a="cancelar" data-id="${it.id}" aria-label="tirar da fila">✕</button>`;
  return `<div class="tile up ${it.estado}" data-up="${it.id}">
    <img src="${it.preview}" alt="">
    <div class="up-cob"><div class="up-barra"><i style="width:${it.estado === 'erro' ? pct : pct}%"></i></div><div class="up-txt">${txt}</div></div>
  </div>`;
}

function desenharItem(it) {
  const el = st?.root.querySelector(`[data-up="${it.id}"]`);
  if (!el) { desenharGrade(); return; }
  el.outerHTML = htmlItem(it);
  desenharFilaCab();
}

function desenharFilaCab() {
  const cab = q('.fila-cab');
  const fila = st.fila;
  if (!fila.length) { cab.hidden = true; return; }
  const prontas = fila.filter((i) => i.estado === 'pronto').length;
  const falhas = fila.filter((i) => i.estado === 'erro').length;
  const enviando = fila.filter((i) => i.estado === 'enviando');
  const resta = enviando.reduce((s, i) => Math.max(s, i.faltam || 0), 0);
  cab.hidden = false;
  cab.innerHTML = prontas === fila.length ? `<b>✓ ${fila.length === 1 ? 'foto enviada' : fila.length + ' fotos enviadas'}</b>` : `<b>Enviando ${fila.length} ${fila.length === 1 ? 'foto' : 'fotos'}</b> · ${prontas} de ${fila.length} ${prontas === 1 ? 'pronta' : 'prontas'}${falhas ? ` · <span class="falhou">${falhas} falhou</span>` : ''}${resta ? ` · faltam ${fmtSeg(resta)}` : ''}`;
  if (prontas === fila.length) {
    const s = st;
    s.tFila ||= setTimeout(() => {
      s.tFila = null;
      if (st === s && s.fila.every((i) => i.estado === 'pronto')) { s.fila = []; desenharGrade(); }
    }, 2500);
  }
}

function adicionarFotos(files) {
  const novos = [];
  for (const f of files) {
    if (!/^image\//.test(f.type) && !/\.(jpe?g|png|webp|heic|heif|gif|avif)$/i.test(f.name)) { st.toast(`${f.name}: só fotos`); continue; }
    if (f.size > MAX_FOTO) { st.toast(`${f.name}: ${fmtMB(f.size)} é grande demais (máx 40 MB)`); continue; }
    if (!f.size) { st.toast(`${f.name}: arquivo vazio`); continue; }
    novos.push({ id: uid(), file: f, preview: URL.createObjectURL(f), estado: 'aguardando', pct: 0, tentativas: 0 });
  }
  if (!novos.length) return;
  st.fila.push(...novos);
  desenharGrade();
  q('.fila-cab').scrollIntoView({ block: 'center', behavior: 'smooth' }); // mostra o progresso
  bombear();
}

function bombear() {
  if (!st) return;
  while (st.ativos < PARALELO) {
    const it = st.fila.find((i) => i.estado === 'aguardando' && !i.espera);
    if (!it) break;
    rodar(it);
  }
}

async function rodar(it) {
  const s = st;
  s.ativos++;
  const pintar = () => { if (st === s) desenharItem(it); };
  try {
    if (!it.prep) {
      it.estado = 'comprimindo'; pintar();
      it.prep = await comprimir(it.file);
      it.tam = it.prep.blob.size;
    }
    if (!it.key) {
      it.estado = 'enviando'; it.pct = 0; pintar();
      let ult = 0;
      it.key = await A.enviarArquivo({
        blob: it.prep.blob,
        mime: 'image/jpeg',
        onProgress: (l, t, v) => {
          it.pct = t ? l / t : 0;
          it.faltam = v > 0 ? (t - l) / v : 0;
          const agora = performance.now();
          if (agora - ult > 120 || l >= t) { ult = agora; pintar(); }
        },
      });
    }
    it.pct = 1;
    it.estado = 'salvando'; pintar();
    if (!it.photo) {
      it.photo = await A.criarFoto({ key: it.key, width: it.prep.width, height: it.prep.height, thumb: it.prep.thumb });
      s.previews.set(it.photo.id, it.preview);
    }
    const place = await serial(s, async () => {
      const id = await garantir(s);
      return A.ligarFoto(id, it.photo.id);
    });
    it.estado = 'pronto';
    if (st === s) aplicar(place); else A.atualizarResumo(place);
  } catch (e) {
    console.warn('upload', e);
    it.fatal = !!e.fatal || (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429);
    if (!it.fatal && (e.network || e.status === 0 || e.status >= 500) && it.tentativas < 2) {
      // rede caiu: tenta sozinho de novo com espera crescente, do passo onde parou
      it.tentativas++;
      it.estado = 'aguardando';
      it.espera = true;
      setTimeout(() => { it.espera = false; if (st === s) bombear(); }, 1200 * 2 ** it.tentativas);
    } else {
      it.estado = 'erro';
      it.erro = e.network || e.status === 0 ? 'conexão perdida' : e.message || 'erro';
    }
  } finally {
    s.ativos--;
    if (st === s) { pintar(); bombear(); }
  }
}

function tentarDeNovo(id) {
  const it = st.fila.find((i) => i.id === id);
  if (!it) return;
  it.estado = 'aguardando'; it.erro = null; it.tentativas = 0; it.espera = false;
  desenharItem(it);
  bombear();
}
function cancelarItem(id) {
  st.fila = st.fila.filter((i) => i.id !== id);
  desenharGrade();
}

// ===================== organizar: capa, ordem, remover =====================
function usarComoCapa(id) {
  if (!id || !st.place) return;
  const antes = st.place.coverPhotoId;
  st.place.coverPhotoId = id;
  st.capaI = 0;
  A.atualizarResumo(st.place);
  desenharCapa(); desenharGrade();
  salvar({ coverPhotoId: id }, () => { st.place.coverPhotoId = antes; desenharCapa(); desenharGrade(); }).catch(() => {});
}

function mover(id, d) {
  const f = [...fotos()];
  const i = f.findIndex((x) => x.id === id);
  const j = i + d;
  if (i < 0 || j < 0 || j >= f.length) return;
  const antes = [...f];
  [f[i], f[j]] = [f[j], f[i]];
  st.place.photos = f;
  desenharGrade(); desenharCapa();
  salvar({ photoIds: f.map((x) => x.id) }, () => { st.place.photos = antes; desenharGrade(); desenharCapa(); }).catch(() => {});
}

function remover(id) {
  const f = fotos();
  const i = f.findIndex((x) => x.id === id);
  if (i < 0) return;
  const foto = f[i];
  const ordem = f.map((x) => x.id);
  const s = st;
  st.place.photos = f.filter((x) => x.id !== id);
  if (st.place.coverPhotoId === id) st.place.coverPhotoId = null;
  A.atualizarResumo(st.place);
  desenharGrade(); desenharCapa();
  const pid = st.place.id;
  const req = serial(s, () => A.soltarFoto(pid, id)).then((p) => { if (st === s) aplicar(p); return p; });
  req.catch(() => {
    if (st !== s) return;
    st.place.photos.splice(i, 0, foto);
    desenharGrade(); desenharCapa();
    st.toast('Não consegui remover — tente de novo');
  });
  st.toast('Foto removida', {
    rotulo: 'desfazer',
    fn: () => {
      serial(s, async () => {
        await req.catch(() => {});
        await A.ligarFoto(pid, id);
        return A.salvarLugar(pid, { photoIds: ordem });
      }).then((p) => { if (st === s) aplicar(p); else A.atualizarResumo(p); }).catch(() => s.toast('Não consegui desfazer'));
    },
  });
}

// ===================== título e texto (salvam sozinhos) =====================
function ligarCampo(el, campo, ms) {
  st.pendente ||= {};
  el.addEventListener('input', () => {
    st.digitando[campo] = true;
    st.place ||= { ...st.info, photos: [] };
    st.place[campo] = el.value;
    marcarSalvo('salvando…');
    clearTimeout(st.pendente[campo]);
    st.pendente[campo] = setTimeout(() => { st.pendente[campo] = null; salvarCampo(campo); }, ms);
    if (campo === 'text') autoAltura(el);
  });
  el.addEventListener('blur', () => {
    if (st?.pendente[campo]) { clearTimeout(st.pendente[campo]); st.pendente[campo] = null; salvarCampo(campo); }
  });
}
function autoAltura(el) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight + 2, 520) + 'px'; }

function salvarCampo(campo) {
  const s = st;
  const valor = (s.place?.[campo] || '').trim() || null;
  if (!s.place?.id && !valor) { marcarSalvo(''); return; } // nada para criar
  salvar({ [campo]: valor })
    .then(() => { if (st === s && !s.pendente[campo]) { s.digitando[campo] = false; marcarSalvo('salvo ✓'); } })
    .catch(() => { if (st === s) marcarSalvo('não salvou'); });
}
function marcarSalvo(t) { const el = q('.salvo'); if (el) { el.textContent = t; el.classList.toggle('ok', t === 'salvo ✓'); } }

// ===================== música (um mp3 enviado ali mesmo) =====================
// Estados do mp3 escolhido (st.mp3): subindo(%) → pronto | erro(motivo, arquivo mantido p/ tentar de novo).
// Prévia ▶/⏸ toca o arquivo LOCAL (antes e depois de salvar), sem baixar de novo.
const ehMp3 = (f) => /^audio\/(mpeg|mp3|x-mp3|mpeg3)$/i.test(f.type || '') || /\.mp3$/i.test(f.name || '');
const semExt = (n) => String(n || '').replace(/\.[a-z0-9]{2,4}$/i, '').trim();
const fmtDur = (s) => (Number.isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');

function musicaHtml() {
  const m = st.place?.music || null;
  const x = st.mp3;
  const aviso = st.mp3Aviso ? `<p class="mp3-aviso" role="alert">${esc(st.mp3Aviso)}</p>` : '';
  if (!x && !m) {
    return `<button type="button" class="mp3-add" data-a="mp3"><span class="mp3-ico">🎵</span>
      <span><b>adicionar música</b><small>MP3 · até 15 MB · toca sozinha quando vocês abrirem este lugar</small></span></button>${aviso}`;
  }
  const nossa = !x && m?.kind === 'nossa';
  const nome = x ? x.nome : nossa ? NOMES_NOSSAS[m.id] || 'Nossa música' : m.name || '';
  const meta = x
    ? ['MP3', x.size < 1048576 ? Math.max(1, Math.round(x.size / 1024)) + ' KB' : fmtMB(x.size), fmtDur(x.dur)].filter(Boolean).join(' · ')
    : nossa ? 'música do app · escolhida antes' : 'MP3';
  const estado = !x ? '<span class="ok">salva ✓</span>'
    : x.status === 'pronto' ? '<span class="ok">enviada agora ✓</span>'
      : x.status === 'erro' ? `<span class="falhou">Falha no envio · ${esc(x.erro)}</span>`
        : '';
  const barra = x && x.status !== 'pronto'
    ? `<div class="mp3-barra${x.status === 'erro' ? ' erro' : ''}"><i style="width:${Math.round(x.pct * 100)}%"></i></div>
       <small class="mp3-prog">${progressoTxt(x)}</small>` : '';
  return `<div class="mp3-card ${x ? x.status : 'salva'}">
      <button type="button" class="mp3-play" data-a="tocar" aria-label="ouvir">▶</button>
      <div class="mp3-info">
        ${nossa ? `<b class="mp3-nome-fixo">${esc(nome)}</b>`
          : `<input class="mp3-nome" maxlength="80" placeholder="nome da música (opcional)" value="${esc(nome)}" autocomplete="off" aria-label="nome da música">`}
        <small class="mp3-meta">${esc(meta)} ${estado}</small>
        ${barra}
      </div>
    </div>
    <div class="mp3-acoes">
      ${x?.status === 'erro' ? '<button type="button" class="pill rosa" data-a="mp3-retry">↻ tentar de novo</button>' : ''}
      <button type="button" class="pill" data-a="mp3">🔁 trocar</button>
      <button type="button" class="pill" data-a="mp3-remover">🗑️ remover</button>
    </div>${aviso}`;
}

function progressoTxt(x) {
  if (x.status === 'erro') return `Pausado em ${Math.round(x.pct * 100)}% — o arquivo continua guardado aqui`;
  const pct = Math.round(x.pct * 100);
  if (!x.vel || pct >= 100) return `Enviando ${pct}%`;
  const falta = (x.size * (1 - x.pct)) / x.vel;
  return `Enviando ${pct}% · faltam ${fmtSeg(falta)} · ${fmtMB(x.vel)}/s`;
}

function desenharMusica() {
  if (!st) return;
  const box = q('.musicas');
  if (!box) return;
  // não perde o que está sendo digitado no nome
  const ant = box.querySelector('.mp3-nome');
  const foco = ant && document.activeElement === ant ? { v: ant.value, a: ant.selectionStart, b: ant.selectionEnd } : null;
  box.innerHTML = musicaHtml();
  const inp = box.querySelector('.mp3-nome');
  if (inp) {
    if (foco) { inp.value = foco.v; inp.focus(); try { inp.setSelectionRange(foco.a, foco.b); } catch { /* nada */ } }
    inp.oninput = () => mudouNome(inp.value);
    inp.onblur = () => { if (st?.pendente?.mp3Nome) { clearTimeout(st.pendente.mp3Nome); st.pendente.mp3Nome = null; salvarNome(); } };
  }
  desenharTocar();
}

// só a barra e o texto (sem redesenhar o campo do nome)
function desenharProgresso() {
  const x = st?.mp3;
  if (!x) return;
  const i = q('.mp3-barra i');
  const t = q('.mp3-prog');
  if (i) i.style.width = Math.round(x.pct * 100) + '%';
  if (t) t.textContent = progressoTxt(x);
}

function desenharTocar() {
  const b = q('.mp3-play');
  if (!b) return;
  const tocando = st.audio && !st.audio.paused;
  b.textContent = tocando ? '⏸' : '▶';
  b.setAttribute('aria-label', tocando ? 'pausar' : 'ouvir');
  b.classList.toggle('on', !!tocando);
}

function desenharMudo() {
  const b = q('[data-a="mudo"]');
  if (b) { b.textContent = mudo() ? '🔇' : '🔊'; b.setAttribute('aria-label', mudo() ? 'ligar o som' : 'desligar o som'); }
}

// iOS: audio.volume é só leitura (sempre 1). Lá o fade passa por um GainNode do Web Audio —
// só para arquivo da mesma origem ou blob (fonte de outra origem sem CORS sairia muda pelo Web Audio);
// nos outros casos no iOS toca sem fade (o mudo global segue pelo muted, do som.js).
const VOLUME_FIXO = (() => { try { const a = new Audio(); a.volume = 0.5; return a.volume !== 0.5; } catch { return false; } })();
let actx = null;
function ligarGanho(a, url) {
  if (!VOLUME_FIXO) return;
  try {
    const u = new URL(url, location.href);
    if (u.protocol !== 'blob:' && u.origin !== location.origin) return;
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    actx.resume?.().catch(() => {});
    const g = actx.createGain();
    g.gain.value = 0;
    actx.createMediaElementSource(a).connect(g).connect(actx.destination);
    a._ganho = g;
  } catch { /* sem Web Audio: toca sem fade */ }
}
const lerVol = (a) => (a._ganho ? a._ganho.gain.value : a.volume);
function porVol(a, v) {
  if (a._ganho) a._ganho.gain.value = v;
  else if (!VOLUME_FIXO) a.volume = v;
}

function fade(audio, alvo, ms, fim) {
  clearInterval(audio._fade);
  const ini = lerVol(audio);
  const t0 = performance.now();
  audio._fade = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / Math.max(1, ms));
    porVol(audio, Math.max(0, Math.min(1, ini + (alvo - ini) * k)));
    if (k >= 1) { clearInterval(audio._fade); fim?.(); }
  }, 40);
}

// o que tocar agora: o arquivo local escolhido (prévia, antes e depois de salvar) ou a música salva do lugar
function urlDaMusica() {
  const x = st?.mp3;
  if (x && (x.status !== 'pronto' || (st.place?.music?.kind === 'arquivo' && st.place.music.key === x.key))) return x.url;
  return A.musicUrl(st?.place?.music);
}

function tocarMusica(abrindo = false) {
  if (!st) return;
  const url = urlDaMusica();
  if (!url) { pararMusica(300); return; }
  if (st.audio && st.tocando === url) {
    if (st.audio.paused) { porVol(st.audio, 0); st.audio.play().then(() => fade(st.audio, VOL, 1200)).catch(() => {}); }
    desenharTocar();
    return;
  }
  pararMusica(abrindo ? 0 : 300);
  const a = new Audio();
  a.loop = true;
  a.preload = 'auto';
  porVol(a, 0);
  a.src = url;
  ligarGanho(a, url);
  a.addEventListener('play', () => desenharTocar());
  a.addEventListener('pause', () => desenharTocar());
  st.audio = a;
  st.tocando = url;
  window.__mapaAudio = a;
  a.play().then(() => fade(a, VOL, 1500)).catch(() => { desenharTocar(); }); // sem permissão: fica o ▶
  desenharTocar();
}

function pararMusica(ms) {
  const a = st?.audio;
  if (!a) return;
  st.audio = null;
  st.tocando = null;
  const fim = () => { a.pause(); a.removeAttribute('src'); a.load(); };
  if (ms && !a.paused) fade(a, 0, ms, fim); else fim();
}

function alternarMusica() {
  if (!st.audio || st.tocando !== urlDaMusica()) { tocarMusica(); return; }
  if (st.audio.paused) { porVol(st.audio, 0); st.audio.play().then(() => fade(st.audio, VOL, 600)).catch(() => {}); } else fade(st.audio, 0, 300, () => st?.audio?.pause());
}

function soltarMp3Local() {
  const x = st?.mp3;
  if (!x) return;
  x.morto = true;
  if (st.tocando === x.url) pararMusica(0);
  URL.revokeObjectURL(x.url);
  st.mp3 = null;
}

function escolherMp3(f) {
  st.mp3Aviso = '';
  if (!ehMp3(f)) {
    const ext = (/\.([a-z0-9]{2,4})$/i.exec(f.name || '') || [])[1];
    st.mp3Aviso = `${ext ? 'Esse arquivo é ' + ext.toUpperCase() : 'Esse arquivo não é MP3'} — aqui só dá para usar MP3.`;
    desenharMusica();
    return;
  }
  if (f.size > MAX_MP3) {
    st.mp3Aviso = `Esse MP3 tem ${(f.size / 1048576).toFixed(1).replace(".", ",")} MB — o limite é 15 MB. Escolha uma versão menor (ex.: 128 kbps).`;
    desenharMusica();
    return;
  }
  if (!f.size) { st.mp3Aviso = 'Esse arquivo está vazio.'; desenharMusica(); return; }
  const tocavaAntigo = st.audio && !st.audio.paused;
  soltarMp3Local();
  const x = { file: f, url: URL.createObjectURL(f), nome: semExt(f.name), size: f.size, dur: NaN, pct: 0, vel: 0, status: 'subindo', erro: '', key: null, tentativas: 0 };
  st.mp3 = x;
  // duração (metadados do arquivo local)
  const meta = new Audio();
  meta.preload = 'metadata';
  meta.onloadedmetadata = () => { x.dur = meta.duration; meta.removeAttribute('src'); if (st?.mp3 === x) desenharMusica(); };
  meta.src = x.url;
  desenharMusica();
  if (tocavaAntigo || !st.audio) tocarMusica(); // prévia já tocando enquanto sobe
  enviarMp3(x);
}

async function enviarMp3(x) {
  const s = st;
  x.status = 'subindo';
  x.erro = '';
  if (st === s) desenharMusica();
  try {
    let ult = 0;
    const key = await A.enviarArquivo({
      blob: x.file, mime: 'audio/mpeg', tipo: 'musica',
      onProgress: (l, t, v) => {
        if (x.morto) return;
        x.pct = t ? Math.min(1, l / t) : 0;
        if (v) x.vel = v;
        if (performance.now() - ult > 120) { ult = performance.now(); if (st === s && s.mp3 === x) desenharProgresso(); }
      },
    });
    if (x.morto) return; // trocou ou removeu no meio: o servidor apaga o órfão
    x.key = key;
    x.pct = 1;
    x.status = 'pronto';
    const music = { kind: 'arquivo', key, name: (x.nome || '').trim() || 'Nossa música' };
    const antes = s.place?.music || null;
    s.place ||= { ...s.info, photos: [] };
    s.place.music = music;
    if (st === s) desenharMusica();
    salvar({ music }, () => {
      if (st !== s) return;
      s.place.music = antes;
      x.status = 'erro';
      x.erro = 'não salvou no lugar';
      desenharMusica();
    }, s).catch(() => {});
  } catch (e) {
    if (x.morto) return;
    // rede: tenta sozinho de novo (1 s, 3 s); erro do servidor: mostra o motivo
    if ((e.network || e.status === 0) && x.tentativas < 2) {
      x.tentativas++;
      setTimeout(() => { if (!x.morto) enviarMp3(x); }, x.tentativas === 1 ? 1000 : 3000);
      return;
    }
    x.status = 'erro';
    x.erro = e.network || e.status === 0 ? 'conexão perdida' : e.message || 'erro';
    if (st === s) desenharMusica();
  }
}

function tentarMp3DeNovo() {
  const x = st?.mp3;
  if (!x || x.status !== 'erro') return;
  if (x.key) { // subiu, só não salvou no lugar
    x.status = 'pronto';
    const music = { kind: 'arquivo', key: x.key, name: (x.nome || '').trim() || 'Nossa música' };
    st.place ||= { ...st.info, photos: [] };
    st.place.music = music;
    desenharMusica();
    salvar({ music }, () => { if (st) { x.status = 'erro'; x.erro = 'não salvou no lugar'; desenharMusica(); } }).catch(() => {});
    return;
  }
  x.tentativas = 0;
  enviarMp3(x);
}

function removerMusica() {
  const antes = st.place?.music || null;
  const x = st.mp3;
  pararMusica(300);
  if (x) { x.morto = true; setTimeout(() => URL.revokeObjectURL(x.url), 600); st.mp3 = null; }
  st.mp3Aviso = '';
  if (!antes) { desenharMusica(); return; }
  st.place.music = null;
  desenharMusica();
  salvar({ music: null }, () => { if (st) { st.place.music = antes; desenharMusica(); } }).catch(() => {});
}

// nome (opcional): salva sozinho, com debounce
function mudouNome(v) {
  if (!st) return;
  if (st.mp3) st.mp3.nome = v;
  st.pendente ||= {};
  clearTimeout(st.pendente.mp3Nome);
  st.pendente.mp3Nome = setTimeout(() => { if (st) { st.pendente.mp3Nome = null; salvarNome(); } }, 900);
}
function salvarNome() {
  const m = st?.place?.music;
  if (!m || m.kind !== 'arquivo') return; // ainda subindo: o nome vai junto quando terminar
  const inp = q('.mp3-nome');
  const name = ((inp ? inp.value : st.mp3?.nome) || '').trim() || 'Nossa música';
  if (name === m.name) return;
  const antes = m;
  st.place.music = { ...m, name };
  salvar({ music: st.place.music }, () => { if (st) { st.place.music = antes; desenharMusica(); } }).catch(() => {});
}

// PC: arrastar um mp3 por cima do bloco da música
function ligarSoltar(el) {
  let n = 0;
  const liga = (on) => { el.classList.toggle('soltar', on); const t = el.querySelector('.mp3-add b'); if (t) t.textContent = on ? 'solte para enviar' : 'adicionar música'; };
  el.addEventListener('dragenter', (e) => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; e.preventDefault(); n++; liga(true); });
  el.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
  el.addEventListener('dragleave', () => { if (--n <= 0) { n = 0; liga(false); } });
  el.addEventListener('drop', (e) => { e.preventDefault(); n = 0; liga(false); const f = e.dataTransfer?.files?.[0]; if (f && st) escolherMp3(f); });
}

// ===================== visor (tela cheia com zoom) =====================
function abrirVisor(id) {
  const f = fotos();
  const i = f.findIndex((x) => x.id === id);
  if (i < 0) return;
  st.visor = { i, id, s: 1, x: 0, y: 0 };
  const v = q('.visor');
  v.hidden = false;
  mostrarNoVisor();
  const s = st;
  st.empilhar(() => { if (st === s) { q('.visor').hidden = true; st.visor = null; } });
}

function mostrarNoVisor() {
  const f = fotos();
  const vz = st.visor;
  if (!vz || !f.length) return;
  vz.i = (vz.i + f.length) % f.length;
  vz.id = f[vz.i].id;
  vz.s = 1; vz.x = 0; vz.y = 0;
  const img = q('.visor img');
  img.style.backgroundImage = f[vz.i].thumb ? `url("${f[vz.i].thumb}")` : '';
  img.src = srcDe(f[vz.i]);
  aplicarZoom();
  q('.visor-n').textContent = `${vz.i + 1} / ${f.length}`;
}
function aplicarZoom() {
  const vz = st.visor;
  q('.visor img').style.transform = `translate(${vz.x}px, ${vz.y}px) scale(${vz.s})`;
}

function ligarVisor(el) {
  const palco = el.querySelector('.visor-palco');
  const pts = new Map();
  let ini = null;
  let ultTap = 0;
  palco.addEventListener('pointerdown', (e) => {
    palco.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const vz = st.visor;
    if (!vz) return;
    const p = [...pts.values()];
    ini = { s: vz.s, x: vz.x, y: vz.y, p0: p[0], d0: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0, n: p.length, t: performance.now(), moveu: false };
  });
  palco.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId) || !ini || !st?.visor) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const vz = st.visor;
    const p = [...pts.values()];
    if (p.length > 1 && ini.d0) {
      vz.s = Math.max(1, Math.min(5, ini.s * (Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / ini.d0)));
      ini.moveu = true;
    } else {
      const dx = p[0].x - ini.p0.x;
      const dy = p[0].y - ini.p0.y;
      if (Math.abs(dx) + Math.abs(dy) > 8) ini.moveu = true;
      if (vz.s > 1) { vz.x = ini.x + dx; vz.y = ini.y + dy; } else { vz.x = dx; vz.y = 0; }
    }
    aplicarZoom();
  });
  const fim = (e) => {
    if (!pts.has(e.pointerId)) return;
    const p0 = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    const vz = st?.visor;
    if (!vz || !ini) return;
    if (pts.size) { const p = [...pts.values()]; ini = { ...ini, s: vz.s, x: vz.x, y: vz.y, p0: p[0], d0: 0, n: 1 }; return; }
    const dx = p0.x - ini.p0.x;
    if (vz.s <= 1.02 && ini.n === 1 && Math.abs(dx) > 60) { vz.i += dx < 0 ? 1 : -1; mostrarNoVisor(); ini = null; return; }
    if (!ini.moveu) {
      const agora = performance.now();
      if (agora - ultTap < 320) { vz.s = vz.s > 1 ? 1 : 2.5; vz.x = 0; vz.y = 0; ultTap = 0; } else ultTap = agora;
    }
    if (vz.s <= 1.02) { vz.s = 1; vz.x = 0; vz.y = 0; }
    aplicarZoom();
    ini = null;
  };
  palco.addEventListener('pointerup', fim);
  palco.addEventListener('pointercancel', fim);
}
