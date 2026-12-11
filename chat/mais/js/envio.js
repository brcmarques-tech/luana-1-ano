// Envio de fotos com os 5 sinais (skill upload-ux):
//  1. área que reage ao arrastar (borda, brilho e texto "Solte para enviar") + tipos/limite à vista
//  2. progresso honesto: % + tempo que falta + velocidade
//  3. falhou? a linha fica vermelha, guarda o arquivo e "tentar de novo" ali mesmo (e 2 tentativas automáticas na rede)
//  4. prévia: miniatura, tipo e tamanho, ✓ "enviada agora"; trocar/remover
//  5. fila: cada foto com a sua faixa; cabeçalho "Enviando 3 fotos · 1 de 3 prontas · 1 falhou"; uma falha não trava as outras
import { prepararFoto, enviarFoto } from './api.js';
import { esc, fmtBytes } from './ui.js';

const ACEITA = /^image\//;
const EXT = /\.(jpe?g|png|webp|heic|heif|gif|avif)$/i;
const MAX_ORIGINAL = 40 * 1024 * 1024;
const SIMULTANEOS = 2;

/**
 * cria o componente dentro de `alvo`. aoMudar(estado) é chamado a cada mudança.
 * Devolve { fotos() → Photo[] prontas (com localUrl), pendentes() → nº enviando/aguardando, falhas(), destroy() }
 */
export function criarEnvio(alvo, { aoMudar } = {}) {
  alvo.innerHTML = `<div class="envio">
    <label class="soltar" tabindex="0">
      <input type="file" accept="image/*" multiple hidden>
      <span class="soltar-ico" aria-hidden="true">📷</span>
      <strong class="soltar-txt">Toque para escolher fotos</strong>
      <small>ou arraste aqui · JPG, PNG, WEBP, HEIC · até 40 MB cada (comprimimos antes)</small>
    </label>
    <div class="fila-topo" hidden></div>
    <ul class="fila"></ul></div>`;
  const zona = alvo.querySelector('.soltar');
  const input = zona.querySelector('input');
  const txt = zona.querySelector('.soltar-txt');
  const topo = alvo.querySelector('.fila-topo');
  const lista = alvo.querySelector('.fila');
  const itens = [];
  let vivo = true;
  let seq = 0;

  // ===== sinal 1: arrastar =====
  let dentro = 0;
  const textoBase = () => { txt.textContent = itens.length ? 'Adicionar mais fotos' : 'Toque para escolher fotos'; };
  zona.addEventListener('dragenter', (e) => { e.preventDefault(); dentro += 1; zona.classList.add('arrastando'); txt.textContent = 'Solte para enviar 💛'; });
  zona.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  zona.addEventListener('dragleave', () => { dentro = Math.max(0, dentro - 1); if (!dentro) { zona.classList.remove('arrastando'); textoBase(); } });
  zona.addEventListener('drop', (e) => {
    e.preventDefault();
    dentro = 0;
    zona.classList.remove('arrastando');
    textoBase();
    adicionar([...(e.dataTransfer?.files || [])]);
  });
  zona.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', () => { adicionar([...input.files]); input.value = ''; });

  function adicionar(files) {
    for (const file of files) {
      const it = { id: ++seq, file, estado: 'aguardando', pct: 0, eta: null, vel: 0, erro: null, prep: null, foto: null, tentativas: 0, url: URL.createObjectURL(file) };
      if (!(ACEITA.test(file.type) || (!file.type && EXT.test(file.name)))) { it.estado = 'recusada'; it.erro = 'não é uma foto'; }
      else if (!file.size) { it.estado = 'recusada'; it.erro = 'arquivo vazio'; }
      else if (file.size > MAX_ORIGINAL) { it.estado = 'recusada'; it.erro = `${fmtBytes(file.size)} passa de 40 MB`; }
      itens.push(it);
    }
    textoBase();
    pintar();
    bombear();
  }

  // ===== sinal 5: fila com concorrência limitada =====
  function bombear() {
    if (!vivo) return;
    const ativos = itens.filter((i) => i.estado === 'preparando' || i.estado === 'enviando').length;
    const prox = itens.filter((i) => i.estado === 'aguardando').slice(0, Math.max(0, SIMULTANEOS - ativos));
    prox.forEach(enviar);
  }

  async function enviar(it) {
    it.estado = 'preparando';
    it.erro = null;
    it.pct = 0;
    pintar();
    try {
      it.prep ||= await prepararFoto(it.file); // sinal 3: no "tentar de novo" não recomprime
      it.estado = 'enviando';
      pintar();
      const t0 = performance.now();
      it.foto = await enviarFoto(it.prep, {
        onProgress: (loaded, total, vel) => {
          if (!vivo) return;
          it.pct = Math.min(99, Math.floor((loaded / total) * 100));
          it.vel = vel || loaded / Math.max(0.2, (performance.now() - t0) / 1000);
          it.eta = it.vel ? Math.ceil((total - loaded) / it.vel) : null;
          pintarItem(it);
          pintarTopo();
        },
      });
      it.foto = { ...it.foto, localUrl: it.url };
      it.estado = 'pronta';
      it.pct = 100;
    } catch (e) {
      it.tentativas += 1;
      const rede = !e.status;
      // falha de rede: tenta sozinho mais 2 vezes (1 s, 3 s); erro do servidor mostra o motivo
      if (rede && it.tentativas < 3 && vivo) {
        it.estado = 'aguardando';
        it.erro = `conexão caiu — tentando de novo (${it.tentativas}/2)…`;
        pintar();
        setTimeout(() => { if (it.estado === 'aguardando') { bombear(); } }, it.tentativas === 1 ? 1000 : 3000);
        return;
      }
      it.estado = 'erro';
      it.erro = rede ? 'conexão perdida' : e.message || 'o servidor recusou';
    }
    pintar();
    bombear();
  }

  // ===== desenho =====
  const contar = () => {
    const validos = itens.filter((i) => i.estado !== 'recusada');
    return {
      total: validos.length,
      prontas: validos.filter((i) => i.estado === 'pronta').length,
      falhas: validos.filter((i) => i.estado === 'erro').length,
      andando: validos.filter((i) => ['aguardando', 'preparando', 'enviando'].includes(i.estado)).length,
    };
  };
  function pintarTopo() {
    const c = contar();
    topo.hidden = !itens.length;
    if (!c.total) { topo.textContent = ''; return; }
    const partes = [c.andando ? `Enviando ${c.total} foto${c.total > 1 ? 's' : ''}` : `${c.total} foto${c.total > 1 ? 's' : ''}`, `${c.prontas} de ${c.total} pronta${c.total > 1 ? 's' : ''}`];
    if (c.falhas) partes.push(`${c.falhas} falhou`);
    topo.textContent = partes.join(' · ');
    topo.classList.toggle('com-falha', !!c.falhas);
  }
  function linhaHtml(it) {
    const tipo = (it.file.type.split('/')[1] || it.file.name.split('.').pop() || 'foto').toUpperCase();
    const tam = it.prep ? `${fmtBytes(it.file.size)} → ${fmtBytes(it.prep.blob.size)}` : fmtBytes(it.file.size);
    let status;
    if (it.estado === 'recusada') status = `<span class="st erro">Recusada · ${esc(it.erro)}</span>`;
    else if (it.estado === 'erro') status = `<span class="st erro">Falha no envio · ${esc(it.erro)}${it.pct ? ` · parou em ${it.pct}% — foto guardada` : ''}</span>`;
    else if (it.estado === 'pronta') status = '<span class="st ok">✓ Enviada agora</span>';
    else if (it.estado === 'preparando') status = '<span class="st">Comprimindo…</span>';
    else if (it.estado === 'enviando') status = `<span class="st">${it.pct}%${it.eta != null ? ` · faltam ${it.eta} s` : ''}${it.vel ? ` · ${fmtBytes(it.vel)}/s` : ''}</span>`;
    else status = `<span class="st">${esc(it.erro || 'Na fila…')}</span>`;
    return `<img class="fila-prev" src="${esc(it.url)}" alt="">
      <span class="fila-info"><span class="fila-nome">${esc(it.file.name)}</span><small>${esc(tipo)} · ${tam}</small>${status}
        <span class="barra"><i style="width:${it.estado === 'pronta' ? 100 : it.pct}%"></i></span></span>
      <span class="fila-acoes">${it.estado === 'erro' ? '<button type="button" class="mini-btn" data-de-novo>Tentar de novo</button>' : ''}
        <button type="button" class="fila-x" data-tirar aria-label="Remover foto">✕</button></span>`;
  }
  function pintarItem(it) {
    const li = lista.querySelector(`[data-id="${it.id}"]`);
    if (!li) return;
    li.className = 'fila-item ' + it.estado;
    li.innerHTML = linhaHtml(it);
  }
  function pintar() {
    if (!vivo) return;
    for (const it of itens) {
      if (!lista.querySelector(`[data-id="${it.id}"]`)) {
        const li = document.createElement('li');
        li.dataset.id = it.id;
        lista.appendChild(li);
      }
      pintarItem(it);
    }
    pintarTopo();
    aoMudar?.(contar());
  }
  lista.addEventListener('click', (e) => {
    const li = e.target.closest('[data-id]');
    const it = li && itens.find((i) => i.id === Number(li.dataset.id));
    if (!it) return;
    if (e.target.closest('[data-de-novo]')) { it.estado = 'aguardando'; it.tentativas = 0; it.erro = null; pintar(); bombear(); }
    else if (e.target.closest('[data-tirar]')) {
      itens.splice(itens.indexOf(it), 1);
      li.remove();
      if (!it.foto) URL.revokeObjectURL(it.url);
      it.estado = 'removida';
      textoBase();
      pintar();
      bombear();
    }
  });

  return {
    fotos: () => itens.filter((i) => i.estado === 'pronta').map((i) => i.foto),
    contar,
    destroy() { vivo = false; },
  };
}
