// Mapa "Nós 💛" — mundo → estado → cidade → lugar.
// 1 toque = balão com o nome · 2 toques = aproxima e desce um nível · na cidade, tocar abre o lugar.
import { readToken } from '../../js/config.js';
import { liberado } from '../../../js/lancamento.js';
import * as G from './geo.js';
import * as A from './api.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const MOCK = params.get('mock') === '1';
const EMBED = params.get('embed') === '1' && window.parent !== window;
const T0 = performance.now();
const DUPLO_MS = 350;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ===================== toast =====================
let tToast = null;
export function toast(msg, acao) {
  const el = $('toast');
  el.innerHTML = `<span>${esc(msg)}</span>` + (acao ? `<button type="button">${esc(acao.rotulo)}</button>` : '');
  if (acao) el.querySelector('button').onclick = () => { el.hidden = true; acao.fn(); };
  el.hidden = false;
  clearTimeout(tToast);
  tToast = setTimeout(() => { el.hidden = true; acao?.fim?.(); }, acao ? 4500 : 2800);
}

// ===================== pilha de telas (voltar do Android / site) =====================
const pilha = []; // funções que desfazem cada camada
const toParent = (msg) => { try { window.parent.postMessage(msg, location.origin); } catch { /* nada */ } };
const contarProfundidade = () => { if (EMBED) toParent({ type: 'nos:depth', depth: pilha.length }); };

export function empilhar(desfazer) {
  pilha.push(desfazer);
  if (EMBED) contarProfundidade();
  else history.pushState({ nosMapa: pilha.length }, '');
}
/** troca a camada do topo sem mexer no histórico (ex.: outro país no mesmo nível) */
function trocarTopo(desfazer) { pilha[pilha.length - 1] = desfazer; }

function desfazerAte(n) {
  while (pilha.length > n) {
    const f = pilha.pop();
    try { f(); } catch (e) { console.error(e); }
  }
  atualizarBarra();
}

export function voltar() {
  if (!pilha.length) {
    if (EMBED) toParent({ type: 'nos:home' });
    else location.href = '../';
    return;
  }
  if (EMBED) { desfazerAte(pilha.length - 1); contarProfundidade(); } else history.back();
}

let pendente = null; // { n, depois } — esperando o histórico voltar até n camadas
addEventListener('popstate', (e) => {
  desfazerAte(e.state?.nosMapa || 0);
  if (pendente && pilha.length <= pendente.n) { const f = pendente.depois; pendente = null; f(); }
});

/** fecha camadas até sobrarem n e depois chama depois() */
function voltarAte(n, depois) {
  if (pilha.length <= n) { depois(); return; }
  if (EMBED) { desfazerAte(n); contarProfundidade(); depois(); return; }
  pendente = { n, depois };
  history.go(n - pilha.length);
}
if (EMBED) {
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    if (e.data?.type === 'nos:pop') desfazerAte(e.data.depth | 0);
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') voltar(); });
  const campo = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['file', 'button', 'checkbox', 'radio', 'range'].includes(el.type)));
  addEventListener('focusin', (e) => { if (campo(e.target)) toParent({ type: 'nos:keyboard', open: true }); });
  addEventListener('focusout', (e) => { if (campo(e.target)) toParent({ type: 'nos:keyboard', open: false }); });
}

// ===================== estado do mapa =====================
let L = null;
let map = null;
let R = null; // renderer canvas
const V = {
  nivel: 'mundo', // mundo | estado | cidade
  paises: [],
  pais: null, // registro do país aberto
  geo: null, // { estados, todas, adm1 }
  estado: null, // registro do estado aberto
  marcado: null, // camada destacada pelo 1º toque
};
let camPaises = null;
let camEstados = null;
let camCidades = null; // pontinhos (canvas)
let camRotulos = null; // nomes (DOM)
let camLugares = null; // pinos com capa
let balao = null;
let vistaMundo = null;

const COR = {
  terra: '#2a1448', terraLugar: '#4a1f5e', borda: 'rgba(255,94,138,.45)', marcado: '#ff5e8a', amarelo: '#ffd93d',
};

function estiloPais(f) {
  const rec = f.properties._rec;
  const temLugar = rec && contarLugaresPais(rec.iso2) > 0;
  const base = { renderer: R, weight: 0.6, color: COR.borda, fillColor: temLugar ? COR.terraLugar : COR.terra, fillOpacity: 1, opacity: 1 };
  if (V.nivel !== 'mundo') {
    if (rec === V.pais) return { ...base, fillOpacity: 0.15, opacity: 0.2 };
    return { ...base, fillOpacity: 0.35, opacity: 0.25 };
  }
  return base;
}
function estiloEstado(f) {
  const e = f.properties._est;
  const base = { renderer: R, weight: 0.9, color: 'rgba(255,217,61,.55)', fillColor: COR.terra, fillOpacity: 0.95, opacity: 1 };
  if (V.nivel === 'cidade') {
    if (e === V.estado) return { ...base, fillColor: '#24103f', fillOpacity: 1, color: COR.amarelo, weight: 2 };
    return { ...base, fillOpacity: 0.55, opacity: 0.35 };
  }
  if (contarLugaresEstado(e) > 0) base.fillColor = COR.terraLugar;
  return base;
}

const contarLugaresPais = (iso2) => A.S.places.filter((p) => p.country === iso2).length;
function contarLugaresEstado(e) {
  if (!e) return 0;
  return A.S.places.filter((p) => p.country === V.pais?.iso2 && ((e.adm1 && p.admin1 === e.adm1) || G.dentro(p.lng, p.lat, e.feature.geometry))).length;
}
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// ---------- toque / toque-duplo
let ultimo = { k: null, t: 0 };
function toques(chave, um, dois) {
  return (e) => {
    e.originalEvent && (e.originalEvent._nos = true);
    const agora = performance.now();
    if (ultimo.k === chave && agora - ultimo.t < DUPLO_MS) {
      ultimo = { k: null, t: 0 };
      dois(e);
    } else {
      ultimo = { k: chave, t: agora };
      um(e);
    }
  };
}

function destacar(layer, estilo) {
  if (V.marcado && V.marcado !== layer) V.marcado._nosVolta?.();
  V.marcado = layer;
  const antes = { ...layer.options };
  layer.setStyle(estilo);
  layer._nosVolta = () => { layer.setStyle({ fillColor: antes.fillColor, color: antes.color, weight: antes.weight, fillOpacity: antes.fillOpacity, opacity: antes.opacity }); };
}
function tirarDestaque() {
  V.marcado?._nosVolta?.();
  V.marcado = null;
  balao?.close();
}

function abrirBalao(latlng, titulo, sub, dica, entrar) {
  const el = document.createElement('div');
  el.className = 'balao-in';
  el.innerHTML = `<b>${esc(titulo)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}${dica ? `<small>${esc(dica)}</small>` : ''}`;
  if (entrar) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'entrar ›';
    b.onclick = (ev) => { ev.stopPropagation(); entrar(); };
    el.appendChild(b);
  }
  balao.setLatLng(latlng).setContent(el).openOn(map);
}

// ===================== barra (voltar + trilha) =====================
function atualizarBarra() {
  const partes = ['🌎 Mundo'];
  if (V.pais && V.nivel !== 'mundo') partes.push(V.pais.nome);
  if (V.estado && V.nivel === 'cidade' && V.geo?.estados) partes.push(V.estado.nome);
  $('trilha').innerHTML = partes.map((p, i) => `<span${i === partes.length - 1 ? ' class="on"' : ''}>${esc(p)}</span>`).join('<i>›</i>');
  const lugarAberto = document.body.classList.contains('com-lugar');
  $('voltar').textContent = !pilha.length ? (EMBED ? '← voltar' : '← chat') : '← voltar';
  $('voltar').classList.toggle('apagado', !pilha.length && EMBED);
  document.body.dataset.nivel = V.nivel;
  const dicas = {
    mundo: 'Toque num país · 2 toques para aproximar',
    estado: 'Toque num estado · 2 toques para ver as cidades',
    cidade: 'Arraste com o dedo · toque numa cidade',
  };
  $('dica').textContent = dicas[V.nivel];
  $('dica').hidden = lugarAberto;
}

let tCarregando = null;
function carregando(on, txt = 'carregando…') {
  clearTimeout(tCarregando);
  if (!on) { $('carregando').hidden = true; return; }
  // só aparece se demorar (evita piscar com cache)
  tCarregando = setTimeout(() => { $('carregando').textContent = txt; $('carregando').hidden = false; }, 150);
}

/** voa até a caixa e só depois prende o arrasto nela (prender antes corta a animação) */
let voo = 0;
function voar(caixa, { padding = [24, 24], maxZoom = 7, duration = 0.9, folga = 0.8 } = {}) {
  const meu = ++voo;
  map.setMaxBounds(null);
  map.flyToBounds(caixa, { padding, duration, maxZoom });
  map.once('moveend', () => { if (meu === voo) map.setMaxBounds(L.latLngBounds(caixa).pad(folga)); });
}

// ===================== nível MUNDO =====================
function montarPaises() {
  camPaises = L.geoJSON(V.paises.map((p) => { p.feature.properties._rec = p; return p.feature; }), {
    renderer: R,
    style: estiloPais,
    onEachFeature: (f, layer) => {
      const rec = f.properties._rec;
      rec.layer = layer;
      layer.on('click', toques('p:' + rec.id, (e) => umToquePais(rec, e), () => doisToquesPais(rec)));
    },
  }).addTo(map);
}

function umToquePais(rec, e) {
  destacar(rec.layer, { fillColor: COR.marcado, fillOpacity: 0.55, color: COR.amarelo, weight: 1.4, opacity: 1 });
  const n = contarLugaresPais(rec.iso2);
  abrirBalao(e.latlng, rec.nome, n ? plural(n, 'lugar nosso', 'lugares nossos') + ' 💛' : 'nenhum lugar nosso ainda', 'toque 2× para aproximar', () => doisToquesPais(rec));
}

async function doisToquesPais(rec) {
  tirarDestaque();
  if (V.nivel === 'mundo') {
    await entrarPais(rec, false);
  } else if (V.nivel === 'cidade') {
    voltarAte(0, () => entrarPais(rec, false));
  } else {
    // já dentro de outro país: troca sem empilhar
    sairPaisVisual();
    await entrarPais(rec, true);
  }
}

async function entrarPais(rec, trocar) {
  V.nivel = 'estado';
  V.pais = rec;
  V.estado = null;
  V.geo = null;
  const undo = () => { sairPaisVisual(); voarMundo(); };
  if (trocar) trocarTopo(undo); else empilhar(undo);
  voar(rec.caixa);
  camPaises.setStyle(estiloPais);
  rec.layer.options.interactive = false;
  atualizarBarra();
  carregando(true, 'desenhando os estados…');
  let geo;
  try { geo = await G.estados(rec); } catch { geo = { estados: null, todas: [], adm1: {} }; }
  carregando(false);
  if (V.pais !== rec || V.nivel !== 'estado') return; // saiu enquanto carregava
  V.geo = geo;
  if (!geo.estados) {
    // sem ADM1 para este país: o país inteiro vira um "estado" e pula direto para as cidades
    const unico = { id: rec.id + ':todo', nome: rec.nome, adm1: null, feature: rec.feature, caixa: rec.caixa, cidades: geo.todas, unico: true };
    entrarEstado(unico, { trocar: true });
    return;
  }
  camEstados = L.geoJSON(geo.estados.map((e) => {
    e.feature.properties._est = e;
    return e.feature;
  }), {
    renderer: R,
    style: estiloEstado,
    onEachFeature: (f, layer) => {
      const e = f.properties._est;
      e.layer = layer;
      layer.on('click', toques('e:' + e.id, (ev) => umToqueEstado(e, ev), () => doisToquesEstado(e)));
    },
  }).addTo(map);
  camLugares?.bringToFront?.();
}

function sairPaisVisual() {
  sairEstadoVisual();
  if (camEstados) { map.removeLayer(camEstados); camEstados = null; }
  if (V.pais?.layer) V.pais.layer.options.interactive = true;
  V.nivel = 'mundo';
  V.pais = null;
  V.geo = null;
  V.estado = null;
  tirarDestaque();
  camPaises.setStyle(estiloPais);
  atualizarBarra();
}

function voarMundo() {
  const meu = ++voo;
  map.setMaxBounds(null);
  map.flyTo(vistaMundo.centro, vistaMundo.zoom, { duration: 0.8 });
  map.once('moveend', () => { if (meu === voo) map.setMaxBounds(vistaMundo.limites); });
}

// ===================== nível ESTADO =====================
function umToqueEstado(e, ev) {
  destacar(e.layer, { fillColor: COR.marcado, fillOpacity: 0.5, color: COR.amarelo, weight: 1.6, opacity: 1 });
  const n = contarLugaresEstado(e);
  abrirBalao(ev.latlng, e.nome, n ? plural(n, 'lugar nosso', 'lugares nossos') + ' 💛' : plural(e.cidades.length, 'cidade', 'cidades'), 'toque 2× para ver as cidades', () => doisToquesEstado(e));
}

function doisToquesEstado(e) {
  tirarDestaque();
  if (V.nivel === 'cidade') { sairEstadoVisual(); entrarEstado(e, { trocar: true }); } else entrarEstado(e, { trocar: false });
}

function entrarEstado(e, { trocar }) {
  const voltarPara = V.geo?.estados ? 'estado' : 'mundo';
  V.nivel = 'cidade';
  V.estado = e;
  const undo = () => {
    sairEstadoVisual();
    if (voltarPara === 'mundo') { sairPaisVisual(); voarMundo(); return; }
    V.nivel = 'estado';
    camEstados?.setStyle(estiloEstado);
    voar(V.pais.caixa, { duration: 0.8 });
    atualizarBarra();
  };
  if (trocar) trocarTopo(undo); else empilhar(undo);
  if (e.layer) e.layer.options.interactive = false;
  camEstados?.setStyle(estiloEstado);
  // sem tiles de fundo: o CARTO passou a pedir chave e só os polígonos ficam mais leves e na cor do app
  voar(e.caixa, { padding: [16, 16], maxZoom: 10, folga: 0.5 });
  mostrarCidades(e);
  atualizarBarra();
}

function sairEstadoVisual() {
  if (V.estado?.layer) V.estado.layer.options.interactive = true;
  if (camCidades) { map.removeLayer(camCidades); camCidades = null; }
  if (camRotulos) { map.removeLayer(camRotulos); camRotulos = null; }
  map.off('moveend', rotular);
  V.cidadesVis = null;
  V.estado = null;
  tirarDestaque();
}

// ===================== nível CIDADE =====================
function cidadeInfo(c) {
  const [nome, lat, lng, adm1] = c;
  const e = V.estado;
  const adm1Name = e && !e.unico ? e.nome : (V.geo?.adm1?.[adm1] || '');
  return { country: V.pais.iso2, countryName: V.pais.nome, admin1: adm1 || e?.adm1 || '', admin1Name: adm1Name, city: nome, lat, lng };
}

function mostrarCidades(e) {
  camCidades = L.layerGroup().addTo(map);
  camRotulos = L.layerGroup().addTo(map);
  V.cidadesVis = { pontos: new Map(), rotulos: new Map(), lista: [...e.cidades].sort((a, b) => b[4] - a[4]) };
  map.on('moveend', rotular);
  rotular();
  if (!e.cidades.length) toast('Não tenho cidades deste lugar no mapa 😕');
}

/** decide quais pontos e nomes cabem na tela sem se encostar (mais cidades conforme o zoom) */
function rotular() {
  const vis = V.cidadesVis;
  if (!vis) return;
  const tam = map.getSize();
  const bounds = map.getBounds().pad(0.1);
  const grade = new Set();
  const caixas = [];
  // pinos dos lugares nossos reservam espaço
  for (const p of A.S.places) {
    const pt = map.latLngToContainerPoint([p.lat, p.lng]);
    caixas.push([pt.x - 26, pt.y - 26, pt.x + 26, pt.y + 34]);
  }
  const bate = (b) => caixas.some((c) => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1]);
  const querPontos = new Set();
  const querRotulos = new Set();
  let nRot = 0;
  for (const c of vis.lista) {
    if (!bounds.contains([c[1], c[2]])) continue;
    const pt = map.latLngToContainerPoint([c[1], c[2]]);
    const cel = Math.round(pt.x / 9) + ':' + Math.round(pt.y / 9);
    if (grade.has(cel)) continue;
    grade.add(cel);
    if (A.acharLugar({ country: V.pais.iso2, city: c[0], lat: c[1], lng: c[2] })) continue; // já tem pino com capa
    querPontos.add(c);
    if (nRot < 70 && pt.x > -40 && pt.x < tam.x + 40 && pt.y > -20 && pt.y < tam.y + 20) {
      const w = c[0].length * 6.6 + 12;
      const b = [pt.x - w / 2, pt.y + 3, pt.x + w / 2, pt.y + 21];
      if (!bate(b)) { caixas.push(b); querRotulos.add(c); nRot++; }
    }
  }
  for (const [c, m] of vis.pontos) if (!querPontos.has(c)) { camCidades.removeLayer(m); vis.pontos.delete(c); }
  for (const [c, m] of vis.rotulos) if (!querRotulos.has(c)) { camRotulos.removeLayer(m); vis.rotulos.delete(c); }
  for (const c of querPontos) {
    if (vis.pontos.has(c)) continue;
    const m = L.circleMarker([c[1], c[2]], { renderer: R, radius: c[4] > 100000 ? 4.5 : 3.2, weight: 1.5, color: '#1a0a2e', fillColor: COR.amarelo, fillOpacity: 1 });
    m.on('click', (ev) => { ev.originalEvent && (ev.originalEvent._nos = true); abrirCidade(c); });
    m.addTo(camCidades);
    vis.pontos.set(c, m);
  }
  for (const c of querRotulos) {
    if (vis.rotulos.has(c)) continue;
    const m = L.marker([c[1], c[2]], {
      icon: L.divIcon({ className: 'rot', html: `<span>${esc(c[0])}</span>`, iconSize: [0, 0], iconAnchor: [0, -4] }),
      keyboard: false,
      riseOnHover: false,
    });
    m.on('click', (ev) => { ev.originalEvent && (ev.originalEvent._nos = true); abrirCidade(c); });
    m.addTo(camRotulos);
    m.getElement()?.setAttribute('data-cidade', c[0]);
    vis.rotulos.set(c, m);
  }
}

function abrirCidade(c) {
  tirarDestaque();
  const info = cidadeInfo(c);
  abrirLugar(info, A.acharLugar(info));
}

// ===================== pinos dos lugares nossos =====================
function desenharLugares() {
  if (!map) return;
  if (!camLugares) camLugares = L.layerGroup().addTo(map);
  camLugares.clearLayers();
  for (const p of A.S.places) {
    const capa = p.cover?.thumb || (p.cover ? A.photoUrl(p.cover) : '');
    const html = `<div class="pino-in">${capa ? `<img src="${esc(capa)}" alt="">` : '<span class="pino-vazio">💛</span>'}<i>💛</i></div><b>${esc(p.title || p.city)}</b>`;
    const m = L.marker([p.lat, p.lng], {
      icon: L.divIcon({ className: 'pino', html, iconSize: [46, 46], iconAnchor: [23, 23] }),
      zIndexOffset: 1000,
      keyboard: false,
    });
    m.on('click', (ev) => { ev.originalEvent && (ev.originalEvent._nos = true); abrirLugarDoPino(p); });
    m.addTo(camLugares);
    m.getElement()?.setAttribute('data-lugar', p.city);
  }
  camPaises?.setStyle(estiloPais);
  if (V.nivel === 'estado') camEstados?.setStyle(estiloEstado);
  rotular();
}

function abrirLugarDoPino(p) {
  tirarDestaque();
  abrirLugar({ country: p.country, countryName: p.countryName, admin1: p.admin1, admin1Name: p.admin1Name, city: p.city, lat: p.lat, lng: p.lng }, p);
}

// ===================== página do LUGAR =====================
let lugarMod = null;
export async function abrirLugar(info, resumo) {
  carregando(true, 'abrindo…');
  try {
    lugarMod ||= await import('./lugar.js');
  } catch (e) {
    console.error(e);
    toast('Não consegui abrir 😕');
    return;
  } finally { carregando(false); }
  document.body.classList.add('com-lugar');
  atualizarBarra();
  const fechar = lugarMod.abrir($('lugar'), { info, resumo, empilhar, voltar, toast });
  empilhar(() => {
    fechar();
    document.body.classList.remove('com-lugar');
    atualizarBarra();
  });
}

// ===================== lista "nossos lugares" =====================
function abrirLista() {
  const folha = $('folha');
  const lista = [...A.S.places].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  $('folha-lista').innerHTML = lista.length
    ? lista.map((p) => {
      const capa = p.cover?.thumb || (p.cover ? A.photoUrl(p.cover) : '');
      return `<button type="button" class="item" data-id="${esc(p.id)}">
        <span class="item-capa">${capa ? `<img src="${esc(capa)}" alt="" loading="lazy">` : '💛'}</span>
        <span class="item-txt"><b>${esc(p.title || p.city)}</b><small>${esc([p.title ? p.city : null, p.admin1Name, p.countryName].filter(Boolean).join(' · '))}</small></span>
        <span class="item-n">${p.photoCount ? '📷 ' + p.photoCount : ''}</span></button>`;
    }).join('')
    : '<p class="vazio">Ainda nenhum lugar. Toque 2× num país, 2× num estado e escolha uma cidade 💛</p>';
  folha.hidden = false;
  requestAnimationFrame(() => folha.classList.add('aberta'));
  empilhar(() => { folha.classList.remove('aberta'); setTimeout(() => { folha.hidden = true; }, 200); });
}

$('folha-lista').addEventListener('click', (e) => {
  const b = e.target.closest('.item');
  if (!b) return;
  const p = A.S.places.find((x) => x.id === b.dataset.id);
  if (!p) return;
  // fecha a folha (e o país aberto, se o lugar é de outro país) e voa
  const mesmoPais = V.pais && V.pais.iso2 === p.country;
  voltarAte(mesmoPais ? pilha.length - 1 : 0, () => voarAte(p));
});

/** voa até o lugar: entra no país e no estado dele e destaca o pino */
async function voarAte(p) {
  const rec = V.paises.find((x) => x.iso2 === p.country);
  if (!rec) { map.flyTo([p.lat, p.lng], 9); return; }
  // volta ao mundo se estiver em outro lugar
  if (V.pais !== rec) await entrarPais(rec, false);
  const geo = V.geo;
  if (geo?.estados) {
    const e = geo.estados.find((x) => G.dentro(p.lng, p.lat, x.feature.geometry)) || geo.estados.find((x) => x.adm1 === p.admin1);
    if (e && e !== V.estado) {
      if (V.nivel === 'cidade') { sairEstadoVisual(); entrarEstado(e, { trocar: true }); } else entrarEstado(e, { trocar: false });
    }
  }
  setTimeout(() => {
    map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 9), { duration: 0.8 });
    map.once('moveend', () => {
      const el = [...document.querySelectorAll('.pino')].find((x) => x.dataset.lugar === p.city);
      el?.classList.add('pulsa');
      setTimeout(() => el?.classList.remove('pulsa'), 2400);
    });
  }, 950);
}

// ===================== início =====================
function mostrarPortao() {
  $('portao').hidden = false;
  $('mapa').hidden = true;
  document.querySelector('.barra').hidden = true;
  $('dica').hidden = true;
}

async function iniciarMapa() {
  await G.libs();
  L = window.L;
  const el = $('mapa');
  const w = el.clientWidth || innerWidth;
  const zoomMin = Math.max(0.25, Math.log2(w / 256) - 0.05);
  // abre perto de casa (Américas + Atlântico), o resto é só arrastar
  const zoom0 = zoomMin + 1;
  vistaMundo = { centro: [2, -40], zoom: zoom0, limites: L.latLngBounds([[-62, -200], [84, 210]]) };
  R = L.canvas({ padding: 0.4, tolerance: 6 });
  map = L.map(el, {
    renderer: R,
    zoomControl: false,
    doubleClickZoom: false, // o toque-duplo é nosso
    boxZoom: false,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    minZoom: Math.max(0, zoomMin - 0.25),
    maxZoom: 13,
    worldCopyJump: false,
    maxBounds: vistaMundo.limites,
    maxBoundsViscosity: 0.85,
    bounceAtZoomLimits: false,
    attributionControl: true,
  }).setView(vistaMundo.centro, zoom0);
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('dados: <a href="https://www.geonames.org/">GeoNames</a>, <a href="https://www.geoboundaries.org/">geoBoundaries</a>, OpenStreetMap');
  balao = L.popup({ closeButton: false, autoPan: false, className: 'balao', offset: [0, -4], maxWidth: 240 });
  map.on('click', (e) => { if (!e.originalEvent?._nos) tirarDestaque(); });
  window.__mapa = { map, V, A, G, abrirLugar, voltar, pilha };

  V.paises = await G.paises();
  montarPaises();
  desenharLugares();
  $('esqueleto').hidden = true;
  document.documentElement.dataset.ready = '1';
  window.__mapaPrimeiraPintura = Math.round(performance.now() - T0);
}

async function boot() {
  if (!EMBED && !MOCK) {
    if (!(await liberado())) { location.replace('/'); return; }
  }
  document.documentElement.style.visibility = '';
  if (EMBED) document.documentElement.classList.add('embed');
  let token = readToken();
  let mock = null;
  if (MOCK) {
    mock = (await import('./mock.js')).default;
    token = 'mock-token-' + mock.me;
  }
  if (EMBED) {
    // "Ir para o chat" = aba Conversa do site
    document.querySelector('#portao a').addEventListener('click', (e) => { e.preventDefault(); toParent({ type: 'nos:tab', tab: 'conversa' }); });
  }
  if (!token) { mostrarPortao(); return; }
  A.init({ token, mock, unauthorized: mostrarPortao });
  if (mock) window.__mock.emit = A.tratarRemoto;

  $('voltar').addEventListener('click', voltar);
  $('btn-lugares').addEventListener('click', abrirLista);
  $('folha').addEventListener('click', (e) => { if (e.target === $('folha')) voltar(); });
  atualizarBarra();

  A.onPlaces(() => desenharLugares());
  const lugaresP = A.carregarLugares().catch((e) => { if (e.status !== 401) toast('Sem conexão — mostrando o que já estava salvo'); });
  try {
    await iniciarMapa();
  } catch (e) {
    console.error(e);
    $('esqueleto').innerHTML = '<div class="erro"><b>Não consegui baixar o mapa 😕</b><p>Confira a internet e tente de novo.</p><button type="button" onclick="location.reload()">Tentar de novo</button></div>';
    return;
  }
  await lugaresP;
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 300));
  idle(() => { A.conectar(); import('./lugar.js').then((m) => { lugarMod = m; }).catch(() => {}); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) A.carregarLugares().catch(() => {}); });
}

boot();
