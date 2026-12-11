// Jogos que jogamos — estado, cache, API e pedacinhos de tela usados pela estante e pela página do jogo.
// Regra da casa: a tela pinta do cache na hora, a rede revalida por baixo e as ações
// mudam o estado antes da resposta (otimista, com clientId).
import { api, cache, esc, S, nomeDe, uid, fotoSrc, MESES, $, toast } from '../../fotos/js/nucleo.js';
import { criarFila, ACEITA, recusa } from '../../fotos/js/envio.js';

export const STATUS = {
  jogando: { rotulo: 'Jogando agora', curto: 'jogando agora', emoji: '🕹️' },
  zeramos: { rotulo: 'Zeramos', curto: 'zeramos', emoji: '🏆' },
  queremos: { rotulo: 'Queremos jogar', curto: 'queremos jogar', emoji: '✨' },
  largamos: { rotulo: 'Largamos', curto: 'largamos', emoji: '💤' },
};
export const ORDEM_STATUS = ['jogando', 'zeramos', 'queremos', 'largamos'];

export const TIPOS = {
  lembranca: { emoji: '💭', rotulo: 'lembrança' },
  engracado: { emoji: '😂', rotulo: 'momento engraçado' },
  morte: { emoji: '💀', rotulo: 'como a gente morreu' },
  conquista: { emoji: '🏆', rotulo: 'conquista nossa' },
  livre: { emoji: '📝', rotulo: 'livre' },
};

export const PLATAFORMAS = ['PC', 'PlayStation', 'Xbox', 'Switch', 'Celular', 'Steam Deck'];

// ===== estado =====
export const D = {
  jogos: cache.get('jogamos.lista') || null, // null = ainda não carregou nada
  detalhes: new Map(), // id -> { jogo, anotacoes }
};
const ouvintes = new Set();
export const aoMudar = (f) => { ouvintes.add(f); return () => ouvintes.delete(f); };
export const avisar = (o = {}) => { for (const f of [...ouvintes]) { try { f(o); } catch (e) { console.error(e); } } };

const guardar = () => cache.set('jogamos.lista', (D.jogos || []).filter((j) => !j._pendente));

export async function carregarLista() {
  const r = await api('/jogamos');
  const pend = (D.jogos || []).filter((j) => j._pendente);
  D.jogos = [...pend, ...r.jogos];
  guardar();
  avisar({ lista: true });
  return D.jogos;
}

export async function carregarJogo(id) {
  const r = await api('/jogamos/' + encodeURIComponent(id));
  const pend = (D.detalhes.get(id)?.anotacoes || []).filter((a) => a._pendente);
  D.detalhes.set(id, { jogo: r.jogo, anotacoes: [...pend, ...r.anotacoes] });
  trocarNaLista(r.jogo);
  avisar({ jogo: id });
  return D.detalhes.get(id);
}

export function trocarNaLista(jogo) {
  if (!D.jogos) D.jogos = [];
  const i = D.jogos.findIndex((x) => x.id === jogo.id || x.clientId === jogo.clientId);
  const resumo = { ...jogo };
  delete resumo.fotos;
  if (i >= 0) D.jogos[i] = resumo; else D.jogos.unshift(resumo);
  guardar();
}

export const acharJogo = (id) => (D.jogos || []).find((j) => j.id === id) || D.detalhes.get(id)?.jogo || null;

// ===== criação otimista =====
const criando = new Map(); // id provisório -> Promise<jogo real>

/** id de verdade (espera a criação terminar se o jogo ainda é provisório) */
export async function idReal(id) {
  if (!String(id).startsWith('tmp-')) return id;
  const p = criando.get(id);
  if (!p) throw new Error('jogo ainda não foi salvo');
  return (await p).id;
}

export function criarJogo(dados) {
  const clientId = uid();
  const tmp = {
    id: 'tmp-' + clientId, clientId, fonte: 'manual', steamId: null, capa: null, capaLarga: null, capaFotoId: null, capaFoto: null,
    status: 'jogando', deMes: null, ateMes: null, horas: null, plataforma: null, mundo: null,
    notas: { bruno: null, luana: null }, fotosCount: 0, anotacoesCount: 0, createdBy: S.me,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...dados, _pendente: true,
  };
  if (dados.nota) tmp.notas = { ...tmp.notas, [S.me]: dados.nota };
  if (!D.jogos) D.jogos = [];
  D.jogos.unshift(tmp);
  D.detalhes.set(tmp.id, { jogo: { ...tmp, fotos: [] }, anotacoes: [] });
  avisar({ lista: true });
  const p = api('/jogamos', { method: 'POST', body: { clientId, ...dados } }).then((r) => {
    D.jogos = D.jogos.filter((j) => j.id !== tmp.id);
    const ja = D.jogos.find((j) => j.id === r.jogo.id);
    if (!ja) D.jogos.unshift({ ...r.jogo, fotos: undefined });
    D.detalhes.set(r.jogo.id, { jogo: r.jogo, anotacoes: D.detalhes.get(r.jogo.id)?.anotacoes || [] });
    D.detalhes.delete(tmp.id);
    guardar();
    avisar({ lista: true, trocou: { de: tmp.id, para: r.jogo.id } });
    return { ...r.jogo, jaTinha: !!r.jaTinha };
  }, (e) => {
    D.jogos = D.jogos.filter((j) => j.id !== tmp.id);
    D.detalhes.delete(tmp.id);
    avisar({ lista: true, trocou: { de: tmp.id, para: null } });
    throw e;
  });
  criando.set(tmp.id, p);
  p.catch(() => {});
  return { tmp, feito: p };
}

/** muda campos na hora; se o servidor recusar, volta ao que era */
export async function mudarJogo(id, patch) {
  const antes = acharJogo(id);
  if (!antes) return;
  const local = { ...patch };
  if ('nota' in local) { local.notas = { ...antes.notas, [S.me]: local.nota || null }; delete local.nota; }
  const det = D.detalhes.get(id);
  const copia = { ...antes };
  Object.assign(antes, local);
  if (det?.jogo && det.jogo !== antes) Object.assign(det.jogo, local);
  guardar();
  avisar({ jogo: id, lista: true });
  try {
    const rid = await idReal(id);
    const r = await api('/jogamos/' + rid, { method: 'PUT', body: patch });
    if (det) det.jogo = { ...r.jogo };
    D.detalhes.set(rid, { jogo: r.jogo, anotacoes: D.detalhes.get(rid)?.anotacoes || det?.anotacoes || [] });
    trocarNaLista(r.jogo);
    avisar({ jogo: rid, lista: true });
  } catch (e) {
    Object.assign(antes, copia);
    if (det?.jogo) Object.assign(det.jogo, copia);
    guardar();
    avisar({ jogo: id, lista: true });
    throw e;
  }
}

// ===== fotos (fila única: os 5 sinais do upload) =====
export const fila = criarFila({ paralelo: 2, aoMudar: (it) => avisar({ envio: it }) });

// file input → Promise<File[]> (com recusa de não-foto)
export function escolherArquivos(varios = true) {
  const inp = $(varios ? 'arq-fotos' : 'arq-uma');
  inp.accept = ACEITA;
  return new Promise((ok) => {
    const fim = () => {
      inp.removeEventListener('change', fim);
      const fs = [...(inp.files || [])];
      inp.value = '';
      const bons = [];
      for (const f of fs) { const r = recusa(f); if (r) toast(r); else bons.push(f); }
      ok(bons);
    };
    inp.addEventListener('change', fim);
    inp.click();
  });
}

// ===== pedacinhos de tela =====
export const capaFotoSrc = (j) => (j.capaFoto ? fotoSrc(j.capaFoto, { w: 400 }) : j._capaLocal || '');
/** a melhor capa: foto nossa > Steam vertical > Steam larga */
export function capaSrc(j) {
  return capaFotoSrc(j) || j.capa || j.capaLarga || '';
}

export function capaHtml(j, { classe = '', lazy = true } = {}) {
  const src = capaSrc(j);
  const thumb = j.capaFoto?.thumb;
  const inicial = esc((j.titulo || '?').trim().slice(0, 1).toUpperCase());
  const largo = !j.capaFoto && !j._capaLocal && j.capa && j.capa === j.capaLarga;
  return `<span class="capa ${classe} ${largo ? 'larga' : ''}" ${thumb ? `style="background-image:url('${thumb}')"` : ''}>
    <span class="capa-letra" aria-hidden="true">${inicial}</span>
    ${src ? `<img src="${esc(src)}" alt="" ${lazy ? 'loading="lazy"' : ''} decoding="async" ${j.capaLarga && j.capaLarga !== src ? `data-reserva="${esc(j.capaLarga)}"` : ''}>` : ''}
  </span>`;
}

// capa vertical que não existe na Steam: cai na larga (uma vez), depois na letra
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.closest('.capa, .fundo-borrado')) return;
  const r = img.dataset.reserva;
  if (r) { delete img.dataset.reserva; img.src = r; img.closest('.capa')?.classList.add('larga'); } else img.remove();
}, true);
document.addEventListener('load', (e) => {
  if (e.target instanceof HTMLImageElement && e.target.closest('.capa')) e.target.classList.add('ok');
}, true);

export function estrelasHtml(n, { tam = 14 } = {}) {
  let s = '';
  for (let i = 1; i <= 5; i++) s += `<span class="${i <= (n || 0) ? 'cheia' : ''}">★</span>`;
  return `<span class="estrelas" style="font-size:${tam}px" aria-label="${n ? n + ' de 5 estrelas' : 'sem nota'}">${s}</span>`;
}

export const nomeMesCurto = (ym) => { if (!ym) return ''; const [y, m] = ym.split('-').map(Number); return `${MESES[m - 1].slice(0, 3)}/${y}`; };
export function quandoTxt(j) {
  if (j.deMes && j.ateMes) return j.deMes === j.ateMes ? nomeMesCurto(j.deMes) : `${nomeMesCurto(j.deMes)} → ${nomeMesCurto(j.ateMes)}`;
  if (j.deMes) return `desde ${nomeMesCurto(j.deMes)}`;
  if (j.ateMes) return `até ${nomeMesCurto(j.ateMes)}`;
  return '';
}
export const horasTxt = (h) => (h == null ? '' : h === 1 ? '1 hora' : `${h.toLocaleString('pt-BR')} horas`);
export function dataTxt(iso) {
  const d = new Date(iso);
  const hoje = new Date();
  const ontem = new Date(Date.now() - 864e5);
  const mesmo = (a, b) => a.toDateString() === b.toDateString();
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (mesmo(d, hoje)) return `hoje, ${hora}`;
  if (mesmo(d, ontem)) return `ontem, ${hora}`;
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: d.getFullYear() === hoje.getFullYear() ? undefined : 'numeric' });
}
export const media = (n) => { const v = [n?.bruno, n?.luana].filter(Boolean); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
export { nomeDe };
