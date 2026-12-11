// ☁️ Armazenamento — cartão discreto no topo do Mais, SÓ para o Bruno (GET /nos/uso devolve 403 para a Luana).
// Pinta na hora do cache (nos.mais.uso) e revalida por baixo; o servidor lista o bucket no máximo a cada 15 min.
import { api, cache } from './api.js';
import { esc, folha } from './ui.js';

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const num = (n) => Number(n || 0).toLocaleString('pt-BR');

export function tamanho(b) {
  b = Number(b) || 0;
  if (b >= 0.1 * GB) return (b / GB).toFixed(b >= 10 * GB ? 1 : 2).replace('.', ',') + ' GB';
  if (b >= MB) return (b / MB).toFixed(b >= 100 * MB ? 0 : 1).replace('.', ',') + ' MB';
  if (b >= 1024) return Math.round(b / 1024) + ' KB';
  return b + ' B';
}
const gbRedondo = (b) => (b / GB).toFixed(1).replace('.', ',').replace(/,0$/, '') + ' GB';

// cor pelo quanto já foi da trava (é nela que o app para de aceitar envios)
const nivel = (u) => {
  const f = u.total / (u.trava || 1);
  return f >= 0.7 ? 'alto' : f >= 0.5 ? 'medio' : 'ok';
};

function haQuanto(iso) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'agora há pouco';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `há ${h} h` : `há ${Math.round(h / 24)} dia${h >= 48 ? 's' : ''}`;
}

function barra(u) {
  const p = Math.min(100, (u.total / u.limiteGratis) * 100);
  const trava = Math.min(100, (u.trava / u.limiteGratis) * 100);
  return `<div class="uso-barra ${nivel(u)}" role="img" aria-label="${esc(tamanho(u.total))} de ${esc(gbRedondo(u.limiteGratis))}">
    <i style="width:${Math.max(p, u.total ? 1.5 : 0).toFixed(2)}%"></i>
    <b class="uso-trava" style="left:${trava.toFixed(2)}%" title="trava do app"></b></div>`;
}

const TIPOS = [
  ['nos_fotos', '🖼️', 'Fotos', 'ficam para sempre'],
  ['nos_medias', '🔎', 'Versões médias', 'cópias leves das fotos'],
  ['nos_musicas', '🎵', 'Músicas do mapa', ''],
  ['nos_capsulas', '⏳', 'Cápsulas do tempo', ''],
  ['chat', '💬', 'Mídia do chat', 'some sozinho em 7 dias'],
  ['books', '📚', 'Capas e fotos de livros', ''],
  ['avatar', '🙂', 'Fotos de perfil', ''],
  ['outros', '📦', 'Outros', ''],
];

let slot = null;
let atual = null;
let pedindo = null;

function pintar() {
  const u = atual;
  if (!slot) return;
  if (!u) {
    slot.innerHTML = `<div class="uso-cartao esqueleto" aria-hidden="true"><span class="uso-linha"></span><span class="uso-barra"></span></div>`;
    return;
  }
  slot.innerHTML = `<button type="button" class="uso-cartao" id="uso-abrir" aria-label="Armazenamento: ${esc(tamanho(u.total))} de ${esc(gbRedondo(u.limiteGratis))} grátis. Ver detalhes">
    <span class="uso-linha"><strong>☁️ Armazenamento</strong><small>${esc(tamanho(u.total))} de ${esc(gbRedondo(u.limiteGratis))} grátis</small></span>
    ${barra(u)}</button>`;
  slot.querySelector('#uso-abrir').addEventListener('click', abrirDetalhe);
}

/** busca de novo (o servidor responde do cache dele); some com o cartão se não for o Bruno */
export function atualizar() {
  if (pedindo) return pedindo;
  pedindo = api('/nos/uso')
    .then((u) => {
      atual = u;
      cache.set('uso', u);
      pintar();
      return u;
    })
    .catch((e) => {
      if (e.status === 403 || e.status === 401) {
        cache.set('uso', null);
        atual = null;
        if (slot) { slot.replaceChildren(); slot.hidden = true; }
        slot = null;
      } else if (!atual && slot) slot.replaceChildren();
      return null;
    })
    .finally(() => { pedindo = null; });
  return pedindo;
}

export function montarUso(el) {
  slot = el;
  slot.hidden = false;
  atual = cache.get('uso');
  pintar();
  atualizar();
}

function detalheHTML(u) {
  const maior = Math.max(1, ...TIPOS.map(([k]) => u.porPrefixo?.[k]?.bytes || 0));
  const linhas = TIPOS.filter(([k]) => k !== 'outros' || u.porPrefixo?.outros?.arquivos)
    .map(([k, emoji, nome, obs]) => {
      const g = u.porPrefixo?.[k] || { bytes: 0, arquivos: 0 };
      const w = g.bytes ? Math.max(2, (g.bytes / maior) * 100) : 0;
      return `<li class="uso-tipo"><span class="uso-tipo-emoji" aria-hidden="true">${emoji}</span>
        <span class="uso-tipo-txt"><strong>${esc(nome)}</strong><small>${num(g.arquivos)} ${g.arquivos === 1 ? 'arquivo' : 'arquivos'}${obs ? ' · ' + esc(obs) : ''}</small>
        <span class="uso-mini"><i style="width:${w.toFixed(1)}%"></i></span></span>
        <span class="uso-tipo-tam">${esc(tamanho(g.bytes))}</span></li>`;
    })
    .join('');
  const ops = u.opsEstimadas || {};
  const pa = ((ops.classeA || 0) / (ops.gratisA || 1)) * 100;
  const pb = ((ops.classeB || 0) / (ops.gratisB || 1)) * 100;
  const pct = (p) => (p < 0.1 ? '< 0,1' : p.toFixed(1).replace('.', ','));
  return `<div class="uso-det">
    <div class="uso-grande ${nivel(u)}"><strong>${esc(tamanho(u.total))}</strong><span>de ${esc(gbRedondo(u.limiteGratis))} grátis · ${num(u.arquivos)} ${u.arquivos === 1 ? 'arquivo' : 'arquivos'}</span></div>
    ${barra(u)}
    <div class="uso-legenda"><span>0</span><span class="uso-legenda-trava" style="left:${((u.trava / u.limiteGratis) * 100).toFixed(2)}%">trava ${esc(gbRedondo(u.trava))}</span><span>${esc(gbRedondo(u.limiteGratis))}</span></div>
    <p class="uso-explica">🔒 O app trava sozinho em ${esc(gbRedondo(u.trava))}, então nunca passa do grátis.</p>
    ${u.fonte === 'banco' ? '<p class="uso-aviso">Não consegui ler o armazenamento agora; estes números vêm do banco e deixam de fora capas, perfis, músicas e cápsulas.</p>' : ''}

    <h3 class="uso-sec">Por tipo</h3>
    <ul class="uso-tipos">${linhas}</ul>

    <h3 class="uso-sec">Envios nas últimas 24 h</h3>
    <div class="uso-par"><span>Você</span><strong>${esc(tamanho(u.hojeEnviado))} <small>de ${esc(gbRedondo(u.limiteDiario))}</small></strong></div>
    <div class="uso-par"><span>Luana</span><strong>${esc(tamanho(u.hojeEnviadoLuana || 0))} <small>de ${esc(gbRedondo(u.limiteDiario))}</small></strong></div>

    <h3 class="uso-sec">Operações do mês <small>(estimativa)</small></h3>
    <div class="uso-par"><span>Escritas (classe A)</span><strong>${num(ops.classeA)} <small>de 1 milhão · ${pct(pa)}%</small></strong></div>
    <div class="uso-par"><span>Leituras (classe B)</span><strong>${num(ops.classeB)} <small>de 10 milhões · ${pct(pb)}%</small></strong></div>
    <p class="uso-nota">Contadas pelo próprio app; o número oficial fica no painel da Cloudflare.</p>

    <p class="uso-rodape" data-uso-quando>atualizado ${esc(haQuanto(u.atualizadoEm))} · o app confere a cada 15 min</p>
  </div>`;
}

function abrirDetalhe() {
  if (!atual) return;
  const f = folha(detalheHTML(atual), { titulo: '☁️ Armazenamento', classe: 'uso-folha' });
  // revalida com a folha aberta (o servidor só lista o bucket se o cache dele venceu)
  atualizar().then((u) => { if (u && f.corpo.isConnected) f.corpo.innerHTML = detalheHTML(u); });
}
