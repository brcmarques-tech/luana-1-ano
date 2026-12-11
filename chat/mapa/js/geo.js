// Dados geográficos do mapa: bibliotecas, países, estados (geoBoundaries) e cidades (GeoNames).
// Tudo sob demanda e guardado no Cache Storage (segunda visita = sem rede).

const CACHE = 'nos-mapa-geo-v1';
const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
const TOPOJSON = 'https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js';
const MUNDO = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json';
const GB_API = (iso3) => `https://www.geoboundaries.org/api/current/gbOpen/${iso3}/ADM1/`;
const DATA = new URL('../data/', import.meta.url).href;
// data da geração dos arquivos de data/ (troque ao regerar). Mesmo se esquecer, os arquivos daqui são
// revalidados por baixo a cada visita (ver getJSON): versão ruim no cache dura no máximo uma visita.
const V_DATA = 'v=2026-12-10';
const LOCAL = (url) => url.startsWith(DATA);

const mem = new Map();

async function abrirCache() {
  try { return 'caches' in self ? await caches.open(CACHE) : null; } catch { return null; }
}

/** GET de JSON com cache persistente (Cache Storage) + memória. */
export function getJSON(url, { timeout = 20000 } = {}) {
  if (mem.has(url)) return mem.get(url);
  const p = (async () => {
    const cache = await abrirCache();
    if (cache) {
      const hit = await cache.match(url).catch(() => null);
      if (hit) {
        try {
          const j = await hit.json();
          // arquivo nosso: usa o do cache agora e confere o servidor por baixo (ETag; mudou → troca no cache)
          if (LOCAL(url)) fetch(url, { cache: 'no-cache' }).then((r) => (r.ok ? r.clone().json().then(() => cache.put(url, r)) : null)).catch(() => {});
          return j;
        } catch { cache.delete(url).catch(() => {}); } // corrompido: busca de novo
      }
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, { signal: ctrl.signal, mode: 'cors' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const j = await res.clone().json(); // só guarda o que é JSON válido
      if (cache) cache.put(url, res).catch(() => {});
      return j;
    } finally { clearTimeout(t); }
  })();
  mem.set(url, p);
  p.catch(() => mem.delete(url));
  return p;
}

function script(src) {
  return new Promise((ok, erro) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.onload = ok;
    s.onerror = () => erro(new Error('falhou ' + src));
    document.head.appendChild(s);
  });
}

let libsP = null;
/** Leaflet + topojson-client (globais L e topojson). */
export function libs() {
  if (libsP) return libsP;
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = LEAFLET + 'leaflet.min.css';
  css.crossOrigin = 'anonymous';
  // antes do mapa.css, para o nosso estilo ganhar
  const meu = document.querySelector('link[rel="stylesheet"]');
  document.head.insertBefore(css, meu || null);
  libsP = Promise.all([
    window.L ? null : script(LEAFLET + 'leaflet.min.js'),
    window.topojson ? null : script(TOPOJSON),
  ]);
  libsP.catch(() => { libsP = null; });
  return libsP;
}

// ---------- nomes em pt-BR
let dn = null;
try { dn = new Intl.DisplayNames(['pt-BR'], { type: 'region' }); } catch { /* navegador velho */ }
export const nomePais = (iso2, fallback) => {
  try { return (iso2 && dn?.of(iso2)) || fallback || iso2; } catch { return fallback || iso2; }
};

const fold = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// ---------- geometria
/** bbox [minX, minY, maxX, maxY] de um anel/polígono/multipolígono. */
function bboxCoords(coords, b = [Infinity, Infinity, -Infinity, -Infinity]) {
  if (typeof coords[0] === 'number') {
    const [x, y] = coords;
    if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
    return b;
  }
  for (const c of coords) bboxCoords(c, b);
  return b;
}

const poligonos = (geom) => (geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : []);

/**
 * Enquadramento "inteligente": a maior parte do país/estado + as partes perto dela
 * (sem isso EUA/Rússia/Fiji viram o mundo inteiro por causa do antimeridiano).
 * Devolve [[sul, oeste], [norte, leste]].
 */
export function enquadrar(geom) {
  const partes = poligonos(geom).map((p) => bboxCoords(p[0]));
  if (!partes.length) return null;
  const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
  partes.sort((a, b) => area(b) - area(a));
  const m = [...partes[0]];
  const perto = [m[0] - 8, m[1] - 8, m[2] + 8, m[3] + 8];
  for (const b of partes.slice(1)) {
    if (b[2] >= perto[0] && b[0] <= perto[2] && b[3] >= perto[1] && b[1] <= perto[3]) {
      m[0] = Math.min(m[0], b[0]); m[1] = Math.min(m[1], b[1]);
      m[2] = Math.max(m[2], b[2]); m[3] = Math.max(m[3], b[3]);
    }
  }
  return [[m[1], m[0]], [m[3], m[2]]];
}

function dentroAnel(x, y, anel) {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const xi = anel[i][0], yi = anel[i][1], xj = anel[j][0], yj = anel[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

/** ponto dentro do polígono (com buracos). */
export function dentro(lng, lat, geom) {
  for (const p of poligonos(geom)) {
    if (!dentroAnel(lng, lat, p[0])) continue;
    let buraco = false;
    for (let k = 1; k < p.length; k++) if (dentroAnel(lng, lat, p[k])) { buraco = true; break; }
    if (!buraco) return true;
  }
  return false;
}

const normLng = (x) => ((((x + 180) % 360) + 360) % 360) - 180;

/**
 * Centro de um país/estado: centroide (área) da MAIOR parte (ilhas não puxam o ponto pro mar).
 * Se cair fora (forma de "C"), usa um ponto de dentro na linha do meio. → [lat, lng]
 */
export function centro(geom) {
  const ps = poligonos(geom);
  if (!ps.length) return null;
  const areaAnel = (a) => { let s = 0; for (let i = 0, j = a.length - 1; i < a.length; j = i++) s += a[j][0] * a[i][1] - a[i][0] * a[j][1]; return s / 2; };
  let maior = ps[0];
  let am = 0;
  for (const p of ps) { const a = Math.abs(areaAnel(p[0])); if (a > am) { am = a; maior = p; } }
  const anel = maior[0];
  let cx = 0;
  let cy = 0;
  let A2 = 0;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const f = anel[j][0] * anel[i][1] - anel[i][0] * anel[j][1];
    cx += (anel[j][0] + anel[i][0]) * f;
    cy += (anel[j][1] + anel[i][1]) * f;
    A2 += f;
  }
  let x;
  let y;
  if (Math.abs(A2) < 1e-12) { const b = bboxCoords(anel); x = (b[0] + b[2]) / 2; y = (b[1] + b[3]) / 2; } else { x = cx / (3 * A2); y = cy / (3 * A2); }
  if (!dentro(x, y, { type: 'Polygon', coordinates: maior })) {
    // varre a linha horizontal do centro e pega o meio do trecho de dentro mais largo
    const b = bboxCoords(anel);
    const passos = 60;
    let melhor = null;
    let ini = null;
    for (let k = 0; k <= passos; k++) {
      const xx = b[0] + ((b[2] - b[0]) * k) / passos;
      const d = dentro(xx, y, { type: 'Polygon', coordinates: maior });
      if (d && ini == null) ini = xx;
      if ((!d || k === passos) && ini != null) {
        if (!melhor || xx - ini > melhor[1] - melhor[0]) melhor = [ini, xx];
        ini = null;
      }
    }
    if (melhor) x = (melhor[0] + melhor[1]) / 2; else { x = anel[0][0]; y = anel[0][1]; }
  }
  return [Math.round(y * 1e5) / 1e5, Math.round(normLng(x) * 1e5) / 1e5];
}

/** anel que cruza o antimeridiano (Rússia, Fiji…): deixa a longitude contínua (ex.: 181 em vez de -179) */
function desenrolarAnel(anel) {
  let off = 0;
  for (let i = 1; i < anel.length; i++) {
    let x = anel[i][0] + off;
    const dx = x - anel[i - 1][0];
    if (dx > 180) { off -= 360; x -= 360; } else if (dx < -180) { off += 360; x += 360; }
    anel[i] = [x, anel[i][1]];
  }
}
function desenrolarGeom(geom) {
  for (const p of poligonos(geom)) for (const anel of p) desenrolarAnel(anel);
}

// ---------- países
let paisesP = null;
/** [{ id, iso2, iso3, nome, feature, caixa }] */
export function paises() {
  if (paisesP) return paisesP;
  paisesP = (async () => {
    const [topo, tabela] = await Promise.all([getJSON(MUNDO), getJSON(DATA + 'paises.json?' + V_DATA), libs()]);
    const fc = window.topojson.feature(topo, topo.objects.countries);
    return fc.features.filter((f) => f.id !== '010').map((f, i) => { // sem a Antártida (cerca o polo e risca o mapa)
      desenrolarGeom(f.geometry);
      const nomeEn = f.properties?.name || '';
      const [iso2, iso3] = tabela.id[f.id] || tabela.nome[nomeEn] || [null, null];
      f.properties = { ...f.properties, iso2, iso3 };
      return { id: f.id || 'x' + i, iso2, iso3, nome: nomePais(iso2, nomeEn), feature: f, caixa: enquadrar(f.geometry) };
    }).filter((p) => p.caixa);
  })();
  paisesP.catch(() => { paisesP = null; });
  return paisesP;
}

// ---------- cidades: { a: {cod: nome}, c: [[nome, lat, lng, adm1, pop]] }
export function cidades(iso2) {
  if (!iso2) return Promise.resolve({ a: {}, c: [] });
  return getJSON(`${DATA}cidades/${iso2}.json?${V_DATA}`).catch(() => ({ a: {}, c: [] }));
}

// ---------- estados (ADM1) via geoBoundaries
async function estadosBrutos(iso3) {
  const meta = await getJSON(GB_API(iso3), { timeout: 15000 });
  const url = meta?.simplifiedGeometryGeoJSON || meta?.gjDownloadURL;
  if (!url) throw new Error('sem ADM1');
  const gj = await getJSON(url, { timeout: 40000 });
  if (!gj?.features?.length) throw new Error('ADM1 vazio');
  return gj.features;
}

const estadosMem = new Map();
/**
 * Estados de um país, já com as cidades de cada um (ponto-dentro-do-polígono) e o
 * nome com acento do GeoNames quando bate. Se o geoBoundaries falhar: null.
 * → { estados: [{ id, nome, adm1, feature, caixa, cidades: [...] }], todas: [...] }
 */
export function estados(pais) {
  const k = pais.iso3 || pais.id;
  if (estadosMem.has(k)) return estadosMem.get(k);
  const p = (async () => {
    const [feats, cid] = await Promise.all([
      pais.iso3 ? estadosBrutos(pais.iso3).catch(() => null) : null,
      cidades(pais.iso2),
    ]);
    const todas = cid.c;
    if (!feats) return { estados: null, todas, adm1: cid.a };
    const lista = feats.map((f, i) => {
      const b = bboxCoords(f.geometry.coordinates);
      return { id: k + ':' + i, nomeGb: f.properties?.shapeName || '', feature: f, b, caixa: enquadrar(f.geometry), cidades: [], votos: {} };
    }).filter((e) => e.caixa);
    const soltas = [];
    for (const c of todas) {
      const lat = c[1], lng = c[2];
      let achou = null;
      for (const e of lista) {
        if (lng < e.b[0] || lng > e.b[2] || lat < e.b[1] || lat > e.b[3]) continue;
        if (dentro(lng, lat, e.feature.geometry)) { achou = e; break; }
      }
      if (achou) {
        achou.cidades.push(c);
        achou.votos[c[3]] = (achou.votos[c[3]] || 0) + 1;
      } else soltas.push(c);
    }
    for (const e of lista) {
      const top = Object.entries(e.votos).sort((a, b) => b[1] - a[1])[0];
      e.adm1 = top ? top[0] : null;
      const gn = e.adm1 ? cid.a[e.adm1] : null;
      e.nome = gn && fold(gn) === fold(e.nomeGb) ? gn : (e.nomeGb || gn || 'Estado');
      delete e.votos;
    }
    // cidade que caiu numa fresta da simplificação: vai pro estado do mesmo código ADM1
    const porCod = new Map(lista.filter((e) => e.adm1).map((e) => [e.adm1, e]));
    for (const c of soltas) porCod.get(c[3])?.cidades.push(c);
    return { estados: lista, todas, adm1: cid.a };
  })();
  estadosMem.set(k, p);
  p.catch(() => estadosMem.delete(k));
  return p;
}
