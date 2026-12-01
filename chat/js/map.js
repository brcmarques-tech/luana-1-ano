// mapas: Leaflet sob demanda, mapinha estático na bolha e o mapa ao vivo
import { $, esc, haversine, fmtDistance, ago, toast } from './util.js';

const LEAFLET_JS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
const LEAFLET_CSS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTR = '© OpenStreetMap';

let leafletP = null;
export function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletP) {
    leafletP = new Promise((resolve, reject) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = LEAFLET_CSS;
      document.head.append(css);
      const s = document.createElement('script');
      s.src = LEAFLET_JS;
      s.onload = () => resolve(window.L);
      s.onerror = () => { leafletP = null; s.remove(); reject(new Error('mapa indisponível')); };
      document.head.append(s);
    });
  }
  return leafletP;
}

const pinIcon = (L) => L.divIcon({ className: '', html: '<div style="font-size:30px;line-height:1;transform:translate(-2px,-26px)">📍</div>', iconSize: [0, 0] });

// mapinha estático dentro da bolha (sem arrastar; tocar abre o Maps)
export async function mountStaticMap(el, lat, lng) {
  if (el.dataset.mounted) return;
  el.dataset.mounted = '1';
  try {
    const L = await loadLeaflet();
    const map = L.map(el, {
      zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false,
      touchZoom: false, boxZoom: false, keyboard: false, tap: false, attributionControl: true,
    }).setView([lat, lng], 15);
    map.attributionControl.setPrefix(false);
    L.tileLayer(TILES, { attribution: ATTR, maxZoom: 19 }).addTo(map);
    L.marker([lat, lng], { icon: pinIcon(L), interactive: false }).addTo(map);
  } catch {
    el.textContent = '📍';
    el.style.cssText += ';display:grid;place-items:center;font-size:40px';
  }
}

// ===== mapa ao vivo "Onde a gente está" =====
// ctx: { me, other:{id,name}, avatar(id), api, socket() }
export function createLiveMap(ctx) {
  let map = null;
  let markers = {};
  let watchId = null;
  let tick = null;
  let lastEmit = 0;
  let trailing = null;
  let fitted = false;
  let geoError = '';
  const pos = {}; // id -> {lat,lng,accuracy,at(ms)}

  const nameOf = (id) => (id === ctx.me() ? 'Você' : ctx.other().name);

  function render() {
    const me = ctx.me();
    const other = ctx.other().id;
    const a = pos[me];
    const b = pos[other];
    const dist = $('map-dist');
    if (a && b) {
      const d = haversine(a, b);
      dist.textContent = d < 30 ? 'vocês estão juntinhos 💛' : `vocês estão a ${fmtDistance(d)}`;
    } else if (!b) {
      dist.textContent = `esperando ${ctx.other().name} abrir o mapa…`;
    } else {
      dist.textContent = 'procurando você…';
    }
    const row = (id) => {
      const p = pos[id];
      let txt;
      if (p) txt = `atualizado ${ago(p.at)}${p.accuracy ? ` · ±${Math.round(p.accuracy)} m` : ''}`;
      else if (id === me) txt = geoError || 'pegando sua localização…';
      else txt = 'sem localização ainda (precisa abrir esta tela)';
      return `<div><img src="${ctx.avatar(id)}" alt=""><b>${esc(nameOf(id))}</b><span>· ${esc(txt)}</span></div>`;
    };
    $('map-rows').innerHTML = row(me) + row(other);
  }

  function placeMarker(id) {
    const L = window.L;
    const p = pos[id];
    if (!map || !L || !p) return;
    if (!markers[id]) {
      const icon = L.divIcon({
        className: '',
        html: `<div class="pin-avatar${id === ctx.me() ? ' me' : ''}"><img src="${ctx.avatar(id)}" alt=""></div>`,
        iconSize: [46, 46],
        iconAnchor: [23, 23],
      });
      markers[id] = L.marker([p.lat, p.lng], { icon }).addTo(map);
    } else {
      markers[id].setLatLng([p.lat, p.lng]);
    }
    fit();
  }

  function fit() {
    const pts = Object.values(pos).map((p) => [p.lat, p.lng]);
    if (!map || !pts.length) return;
    if (pts.length === 1 && !fitted) map.setView(pts[0], 15);
    if (pts.length === 2 && !fitted) {
      map.fitBounds(pts, { padding: [60, 60], maxZoom: 16 });
      fitted = true;
    }
  }

  function emitMine() {
    const p = pos[ctx.me()];
    const s = ctx.socket();
    if (!p || !s?.connected) return;
    lastEmit = Date.now();
    s.emit('location:update', { lat: p.lat, lng: p.lng, accuracy: p.accuracy });
  }

  function onPosition(gp) {
    const { latitude: lat, longitude: lng, accuracy } = gp.coords;
    pos[ctx.me()] = { lat, lng, accuracy, at: Date.now() };
    geoError = '';
    placeMarker(ctx.me());
    render();
    // no máximo a cada 5 s (com envio atrasado do último ponto)
    const wait = 5000 - (Date.now() - lastEmit);
    if (wait <= 0) emitMine();
    else if (!trailing) trailing = setTimeout(() => { trailing = null; emitMine(); }, wait);
  }

  function onGeoError(e) {
    geoError = e.code === 1 ? 'permita a localização no navegador 📍' : 'não consegui pegar sua localização';
    render();
  }

  async function open() {
    $('live-map').hidden = false;
    fitted = false;
    render();
    try {
      const L = await loadLeaflet();
      if (!map) {
        map = L.map($('map-box'), { zoomControl: true, attributionControl: true }).setView([-15.78, -47.93], 4);
        map.attributionControl.setPrefix(false);
        L.tileLayer(TILES, { attribution: ATTR, maxZoom: 19 }).addTo(map);
      }
      setTimeout(() => map.invalidateSize(), 50);
    } catch {
      toast('Não consegui carregar o mapa 😕');
    }
    try {
      const r = await ctx.api('/chat/locations');
      for (const id of Object.keys(r || {})) {
        const p = r[id];
        if (p && Number.isFinite(p.lat) && (!pos[id] || id !== ctx.me())) {
          pos[id] = { lat: p.lat, lng: p.lng, accuracy: p.accuracy, at: Date.parse(p.at) || Date.now() };
          placeMarker(id);
        }
      }
      render();
    } catch { /* endpoint pode não existir ainda */ }
    if ('geolocation' in navigator) {
      watchId = navigator.geolocation.watchPosition(onPosition, onGeoError, {
        enableHighAccuracy: true, maximumAge: 5000, timeout: 30000,
      });
    } else {
      geoError = 'este aparelho não tem localização';
    }
    tick = setInterval(render, 1000);
  }

  function close() {
    $('live-map').hidden = true;
    if (watchId != null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    clearInterval(tick);
    clearTimeout(trailing);
    trailing = null;
  }

  // posição do outro chegando pelo socket
  function onRemote(data) {
    if (!data || data.user === ctx.me() || !Number.isFinite(data.lat)) return;
    pos[data.user] = { lat: data.lat, lng: data.lng, accuracy: data.accuracy, at: Date.parse(data.at) || Date.now() };
    if (!$('live-map').hidden) {
      placeMarker(data.user);
      render();
    }
  }

  return { open, close, onRemote };
}
