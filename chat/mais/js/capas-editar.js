// Modo edição das capas do Mais (só carrega quando alguém toca em "✏️ trocar as fotos do menu").
// Cada cartão ganha o selo "📷 trocar"; tocar abre a folha com:
//   📷 escolher da galeria/câmera → comprime no celular, envia como FOTO PERMANENTE (+ versão média ~400 px)
//      com os 5 sinais do upload-ux (área que reage, progresso honesto, retry na linha, prévia, faixa própria)
//   🎯 ajustar enquadramento → arrastar a foto dentro do cartão (foco {x,y} em % → background-position)
//   ↩️ voltar à original
// A escolha vale para o casal: PUT /nos/config/menu/:item; o outro recebe nos:update { kind: 'menu' }.
import { API_URL } from '../../js/config.js';
import { uploadXHR } from '../../js/media.js';
import { S, api, prepararFoto, ApiError } from './api.js';
import { $, esc, toast, folha, camada, fmtBytes } from './ui.js';
import { capaDe, capaUrl, definirCapas, tirarQuebrada, aoMudarCapas, todasCapas } from './capas.js';

const MAX_ORIGINAL = 40 * 1024 * 1024;
const MAX_FOTO = 8 * 1024 * 1024;
const EXT = /\.(jpe?g|png|webp|heic|heif|gif|avif)$/i;

// ===== entrar / sair do modo edição (conta como camada: o voltar do Android sai dele) =====
let tirar = null;
export function alternar() {
  if (tirar) tirar();
  else entrar();
}
function entrar() {
  document.body.classList.add('editando-capas');
  pintarBotao();
  tirar = camada(sair);
  toast('Toque num cartão para trocar a foto 📷', 2400);
}
function sair() {
  tirar = null;
  document.body.classList.remove('editando-capas');
  pintarBotao();
}
function pintarBotao() {
  const b = $('capas-editar');
  if (!b) return;
  const on = document.body.classList.contains('editando-capas');
  b.textContent = on ? '✓ pronto' : '✏️ trocar as fotos do menu';
  b.setAttribute('aria-pressed', String(on));
}

// ===== salvar (otimista: muda o cartão na hora, desfaz se o servidor recusar) =====
async function salvar(item, body) {
  const antes = todasCapas();
  const novas = { ...antes };
  if (body.photoId === null) delete novas[item];
  else {
    const atual = antes[item];
    const photoId = body.photoId || atual?.photoId;
    const foco = body.foco || (atual && atual.photoId === photoId ? atual.foco : { x: 50, y: 50 });
    novas[item] = { photoId, foco };
  }
  definirCapas(novas);
  try {
    const r = await api(`/nos/config/menu/${item}`, { method: 'PUT', body });
    definirCapas(r?.capas || novas);
  } catch (e) {
    definirCapas(antes);
    toast(e.status ? `Não deu: ${e.message}` : 'Sem conexão — a capa não mudou 😕');
    throw e;
  }
}

// proporção real do cartão na grade (o enquadramento vale para o que aparece lá)
function proporcao(item) {
  const el = document.querySelector(`.atalho[data-item="${item}"]`);
  const r = el?.getBoundingClientRect();
  return r && r.width && r.height ? r.width / r.height : 1.15;
}

function cartaoHtml(it, cls = '') {
  return `<span class="atalho-emoji" aria-hidden="true">${it.emoji}</span>
    <span class="atalho-txt"><strong>${esc(it.titulo)}</strong><small>${esc(it.sub)}</small></span>${cls}`;
}

// ===== folha de um cartão =====
export function tocar(item, it) {
  if (!it) return;
  let envio = null;
  let pararOuvir = () => {};
  const f = folha('', { titulo: `Capa de ${it.titulo.replace(/[“”"]/g, '')}`, classe: 'capa-folha', aoFechar: () => { envio?.parar(); pararOuvir(); } });
  const ratio = proporcao(item);

  function menu() {
    const c = capaDe(item);
    f.corpo.innerHTML = `<div class="capa-ed">
      <div class="atalho capa-prev" style="aspect-ratio:${ratio.toFixed(3)};--capa:url('${c ? capaUrl(c.photoId) : it.capa}');${c ? `--foco:${c.foco.x}% ${c.foco.y}%` : ''}">${cartaoHtml(it)}</div>
      <p class="capa-nota">${c ? 'Foto escolhida por vocês 💛' : 'Capa original do app'} · vale para os dois</p>
      <label class="soltar capa-soltar" tabindex="0">
        <input type="file" accept="image/*" hidden>
        <span class="soltar-ico" aria-hidden="true">📷</span>
        <strong class="soltar-txt">Escolher da galeria ou câmera</strong>
        <small>ou arraste aqui · JPG, PNG, WEBP, HEIC · até 40 MB (comprimimos antes)</small>
      </label>
      <ul class="fila capa-fila"></ul>
      <div class="capa-acoes">
        ${c ? '<button type="button" class="btn largo" data-acao="enquadrar">🎯 Ajustar enquadramento</button>' : ''}
        ${c ? '<button type="button" class="btn largo perigo" data-acao="original">↩️ Voltar à original</button>' : ''}
      </div></div>`;
    envio?.parar();
    envio = ligarEnvio(f.corpo.querySelector('.capa-soltar'), f.corpo.querySelector('.capa-fila'), {
      aoEnviar: async (foto) => {
        tirarQuebrada(foto.id);
        await salvar(item, { photoId: foto.id });
        toast('Capa nova! Agora ajuste o enquadramento 🎯', 2200);
        enquadrar();
      },
    });
  }

  f.corpo.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    if (b.dataset.acao === 'enquadrar') enquadrar();
    else if (b.dataset.acao === 'original') {
      b.disabled = true;
      try { await salvar(item, { photoId: null }); toast('Voltou para a capa original ↩️', 1800); f.fechar(); } catch { b.disabled = false; }
    }
  });

  // ===== ajustar enquadramento: arrastar a foto dentro do cartão =====
  function enquadrar() {
    const c = capaDe(item);
    if (!c) { menu(); return; }
    let foco = { ...c.foco };
    const url = capaUrl(c.photoId);
    f.corpo.innerHTML = `<div class="capa-ed">
      <p class="intro">Arraste a foto para escolher o que aparece no cartão.</p>
      <div class="atalho capa-prev enq" tabindex="0" role="slider" aria-label="Enquadramento (setas também movem)"
        style="aspect-ratio:${ratio.toFixed(3)};--capa:url('${url}');--foco:${foco.x}% ${foco.y}%">${cartaoHtml(it, '<span class="enq-mao" aria-hidden="true">✋ arraste</span>')}</div>
      <div class="acoes"><button type="button" class="btn" data-enq="voltar">Voltar</button>
        <button type="button" class="btn primario" data-enq="salvar">Salvar enquadramento</button></div></div>`;
    const box = f.corpo.querySelector('.enq');
    const pinta = () => box.style.setProperty('--foco', `${foco.x}% ${foco.y}%`);
    let nat = null; // tamanho natural da foto
    const img = new Image();
    img.onload = () => { nat = { w: img.naturalWidth, h: img.naturalHeight }; };
    img.src = url;
    // quanto a foto "sobra" para cada lado com background-size: cover
    const sobra = () => {
      const W = box.clientWidth;
      const H = box.clientHeight;
      if (!nat || !W || !H) return { x: 0, y: 0 };
      const k = Math.max(W / nat.w, H / nat.h);
      return { x: nat.w * k - W, y: nat.h * k - H };
    };
    const lim = (v) => Math.max(0, Math.min(100, Math.round(v)));
    let ini = null;
    box.addEventListener('pointerdown', (e) => {
      ini = { x: e.clientX, y: e.clientY, f: { ...foco }, s: sobra() };
      box.setPointerCapture(e.pointerId);
      box.classList.add('arrastando');
    });
    box.addEventListener('pointermove', (e) => {
      if (!ini) return;
      const dx = e.clientX - ini.x;
      const dy = e.clientY - ini.y;
      // arrastar a foto para a direita mostra mais da esquerda (foco x diminui)
      if (ini.s.x > 1) foco.x = lim(ini.f.x - (dx / ini.s.x) * 100);
      if (ini.s.y > 1) foco.y = lim(ini.f.y - (dy / ini.s.y) * 100);
      pinta();
    });
    const solta = () => { ini = null; box.classList.remove('arrastando'); };
    box.addEventListener('pointerup', solta);
    box.addEventListener('pointercancel', solta);
    box.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key];
      if (!d) return;
      e.preventDefault();
      foco = { x: lim(foco.x + d[0]), y: lim(foco.y + d[1]) };
      pinta();
    });
    f.corpo.querySelector('[data-enq="voltar"]').addEventListener('click', menu);
    f.corpo.querySelector('[data-enq="salvar"]').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try { await salvar(item, { foco }); toast('Enquadramento salvo 💛', 1600); f.fechar(); } catch { e.currentTarget.disabled = false; }
    });
  }

  // se o outro mudar esta capa enquanto a folha está aberta no menu, repinta
  pararOuvir = aoMudarCapas(() => { if (f.corpo.querySelector('.capa-soltar') && !envio?.ocupado()) menu(); });
  menu();
}

// ===== envio de UMA foto com os 5 sinais =====
async function fazerMedia(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    let b = await new Promise((r) => c.toBlob(r, 'image/webp', 0.8));
    if (!b || b.type !== 'image/webp') b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
    return b && b.size <= 1024 * 1024 ? b : null;
  } catch { return null; }
}

function cabecalhos(up) {
  const h = { ...(up.headers || {}) };
  if (up.uploadUrl.startsWith('/') || up.uploadUrl.startsWith(API_URL)) h.Authorization = 'Bearer ' + S.token;
  return h;
}

function ligarEnvio(zona, lista, { aoEnviar }) {
  const input = zona.querySelector('input');
  const txt = zona.querySelector('.soltar-txt');
  let it = null;
  let vivo = true;

  // sinal 1: a área reage ao arrastar
  let dentro = 0;
  zona.addEventListener('dragenter', (e) => { e.preventDefault(); dentro += 1; zona.classList.add('arrastando'); txt.textContent = 'Solte para enviar 💛'; });
  zona.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  zona.addEventListener('dragleave', () => { dentro = Math.max(0, dentro - 1); if (!dentro) { zona.classList.remove('arrastando'); txt.textContent = 'Escolher da galeria ou câmera'; } });
  zona.addEventListener('drop', (e) => {
    e.preventDefault();
    dentro = 0;
    zona.classList.remove('arrastando');
    txt.textContent = 'Escolher da galeria ou câmera';
    const file = e.dataTransfer?.files?.[0];
    if (file) comecar(file);
  });
  zona.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', () => { const file = input.files?.[0]; input.value = ''; if (file) comecar(file); });

  function comecar(file) {
    if (it && ['preparando', 'enviando', 'salvando'].includes(it.estado)) { toast('Espera essa foto terminar 💛'); return; }
    if (it?.url) URL.revokeObjectURL(it.url);
    it = { file, url: URL.createObjectURL(file), estado: 'aguardando', pct: 0, vel: 0, eta: null, erro: null, prep: null, media: null, chave: null, chaveMedia: null, semMedia: false, foto: null, tentativas: 0 };
    if (!(/^image\//.test(file.type) || (!file.type && EXT.test(file.name)))) { it.estado = 'recusada'; it.erro = 'não é uma foto'; }
    else if (!file.size) { it.estado = 'recusada'; it.erro = 'arquivo vazio'; }
    else if (file.size > MAX_ORIGINAL) { it.estado = 'recusada'; it.erro = `${fmtBytes(file.size)} passa de 40 MB`; }
    zona.hidden = it.estado !== 'recusada';
    pintar();
    if (it.estado !== 'recusada') enviar();
  }

  async function enviar() {
    const a = it;
    a.erro = null;
    try {
      if (!a.prep) {
        a.estado = 'preparando';
        pintar();
        a.prep = await prepararFoto(a.file); // no "tentar de novo" não recomprime
        if (a.prep.blob.size > MAX_FOTO) throw Object.assign(new ApiError(413, 'passa de 8 MB mesmo comprimida'), { fatal: true });
        a.media = await fazerMedia(a.prep.blob);
      }
      if (!a.chave) {
        a.estado = 'enviando';
        a.pct = 0;
        pintar();
        const up = await api('/nos/photos/upload-url', { method: 'POST', body: { mime: a.prep.mime, size: a.prep.blob.size } });
        const t0 = performance.now();
        await uploadXHR({
          url: up.uploadUrl, method: up.method || 'PUT', headers: cabecalhos(up), body: a.prep.blob,
          onProgress: (loaded, total, vel) => {
            if (!vivo || a !== it) return;
            a.pct = Math.min(99, Math.floor((loaded / total) * 100));
            a.vel = vel || loaded / Math.max(0.2, (performance.now() - t0) / 1000);
            a.eta = a.vel ? Math.ceil((total - loaded) / a.vel) : null;
            pintar();
          },
        });
        a.chave = up.key;
      }
      // versão média (~400 px): é ela que o cartão usa (?w=400). Falhou no servidor? sobe sem (cai na original)
      if (a.media && !a.chaveMedia && !a.semMedia) {
        try {
          const upM = await api('/nos/photos/upload-url', { method: 'POST', body: { mime: a.media.type || 'image/jpeg', size: a.media.size } });
          await uploadXHR({ url: upM.uploadUrl, method: upM.method || 'PUT', headers: cabecalhos(upM), body: a.media });
          a.chaveMedia = upM.key;
        } catch (e) {
          if (e.network || !e.status) throw e;
          a.semMedia = true;
        }
      }
      if (!a.foto) {
        a.estado = 'salvando';
        a.pct = 100;
        pintar();
        const corpo = { key: a.chave, width: a.prep.width || undefined, height: a.prep.height || undefined, thumb: a.prep.thumb || undefined };
        if (a.chaveMedia) corpo.thumbKey = a.chaveMedia;
        const r = await api('/nos/photos', { method: 'POST', body: corpo });
        a.foto = r.photo || r;
      }
      a.estado = 'aplicando';
      pintar();
      await aoEnviar(a.foto);
      a.estado = 'pronta';
      if (vivo && a === it) pintar();
    } catch (e) {
      if (a !== it) return;
      a.tentativas += 1;
      const rede = e.network || !e.status;
      // rede: tenta sozinho mais 2 vezes (1 s, 3 s); erro do servidor mostra o motivo
      if (rede && !e.fatal && a.tentativas < 3 && vivo) {
        a.estado = 'aguardando';
        a.erro = `conexão caiu — tentando de novo (${a.tentativas}/2)…`;
        pintar();
        setTimeout(() => { if (vivo && a === it && a.estado === 'aguardando') enviar(); }, a.tentativas === 1 ? 1000 : 3000);
        return;
      }
      a.estado = 'erro';
      a.erro = rede ? 'conexão perdida' : e.message || 'o servidor recusou';
      pintar();
    }
  }

  function pintar() {
    if (!vivo || !it) return;
    const a = it;
    const tipo = (a.file.type.split('/')[1] || a.file.name.split('.').pop() || 'foto').toUpperCase();
    const tam = a.prep ? `${fmtBytes(a.file.size)} → ${fmtBytes(a.prep.blob.size)}` : fmtBytes(a.file.size);
    let st;
    if (a.estado === 'recusada') st = `<span class="st erro">Recusada · ${esc(a.erro)}</span>`;
    else if (a.estado === 'erro') st = `<span class="st erro">Falha no envio · ${esc(a.erro)}${a.pct && a.pct < 100 ? ` · parou em ${a.pct}% — foto guardada` : ''}</span>`;
    else if (a.estado === 'pronta') st = '<span class="st ok">✓ Enviada agora — já é a capa</span>';
    else if (a.estado === 'preparando') st = '<span class="st">Comprimindo…</span>';
    else if (a.estado === 'enviando') st = `<span class="st">${a.pct}%${a.eta != null ? ` · faltam ${a.eta} s` : ''}${a.vel ? ` · ${fmtBytes(a.vel)}/s` : ''}</span>`;
    else if (a.estado === 'salvando') st = '<span class="st">Guardando a foto…</span>';
    else if (a.estado === 'aplicando') st = '<span class="st">Pondo no cartão…</span>';
    else st = `<span class="st">${esc(a.erro || 'Na fila…')}</span>`;
    const pct = ['pronta', 'salvando', 'aplicando'].includes(a.estado) ? 100 : a.pct;
    lista.innerHTML = `<li class="fila-item ${a.estado}"><img class="fila-prev" src="${esc(a.url)}" alt="">
      <span class="fila-info"><span class="fila-nome">${esc(a.file.name)}</span><small>${esc(tipo)} · ${tam}</small>${st}
        <span class="barra"><i style="width:${pct}%"></i></span></span>
      <span class="fila-acoes">${a.estado === 'erro' ? '<button type="button" class="mini-btn" data-de-novo>Tentar de novo</button>' : ''}
        ${['erro', 'recusada'].includes(a.estado) ? '<button type="button" class="fila-x" data-tirar aria-label="Escolher outra foto">✕</button>' : ''}</span></li>`;
  }
  lista.addEventListener('click', (e) => {
    if (!it) return;
    if (e.target.closest('[data-de-novo]')) { it.tentativas = 0; enviar(); }
    else if (e.target.closest('[data-tirar]')) {
      URL.revokeObjectURL(it.url);
      it = null;
      lista.innerHTML = '';
      zona.hidden = false;
    }
  });

  return {
    ocupado: () => !!it && it.estado !== 'recusada',
    parar() { vivo = false; },
  };
}
