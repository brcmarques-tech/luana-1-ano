// "Nós agora": onde o Bruno e a Luana estão AGORA, no mesmo mapa dos lugares.
// Mesmo protocolo do mapa ao vivo do chat (chat/js/map.js):
//   GET /chat/locations → { bruno: {lat,lng,accuracy,at}|null, luana: … }
//   socket /chat: emit 'location:update' {lat,lng,accuracy} · recebe {user,lat,lng,accuracy,at} (servidor recusa < 3 s)
// A minha posição só sai enquanto o Mapa está aberto E à vista (bateria): watchPosition liga ao
// aparecer e desliga ao esconder. Antes do pedido do navegador, uma explicação simpática.
import { API_URL, store } from '../../js/config.js';
import * as A from './api.js';

const ENVIO_MS = 5000; // no máximo 1 envio a cada 5 s (o servidor recusa < 3 s)
const PERTO_M = 200; // "juntinhos"
const PRECISAO_CIRCULO = 60; // precisão pior que isso vira círculo translúcido
const AV_PADRAO = (u) => new URL(`../../../assets/img/avatar-${u === 'luana' ? 'luana' : 'bruno'}.jpg`, import.meta.url).href;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function distancia(a, b) {
  const R = 6371e3;
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export function fmtDist(m) {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toLocaleString('pt-BR', { maximumFractionDigits: m < 10000 ? 1 : 0 })} km`;
}
function haQuanto(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'agora';
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return `há ${d} ${d === 1 ? 'dia' : 'dias'}`;
}
/** frase da distância entre os dois */
export const fraseDist = (d) => (d < PERTO_M ? 'juntinhos 💛' : `estamos a ${fmtDist(d)} 💛`);

/**
 * opts: { L, map, embed, toParent, toast }
 * devolve { alvo(), pedir(), destacar(), st }
 */
export function criarAgora({ L, map, embed, toParent, toast }) {
  const pane = map.createPane('nos-agora');
  pane.style.zIndex = 660; // acima dos pinos dos lugares
  pane.style.pointerEvents = 'none'; // só o avatar pega o toque
  const paneLinha = map.createPane('nos-linha');
  paneLinha.style.zIndex = 450; // acima dos polígonos, abaixo dos pinos
  paneLinha.style.pointerEvents = 'none';
  const svg = L.svg({ pane: 'nos-linha', padding: 0.5 });

  const st = {
    me: null,
    other: null,
    names: { bruno: 'Bruno', luana: 'Luana' },
    avVer: { bruno: null, luana: null },
    pos: {}, // user → { lat, lng, accuracy, at }
    marc: {}, // user → L.marker
    circ: {}, // user → L.circle
    linha: null,
    watch: null,
    consent: store.get('mapa.geo'), // 'sim' | 'nao' | null (ainda não perguntei)
    perm: 'prompt', // granted | denied | prompt (Permissions API)
    paiVisivel: !embed, // embutido: o site avisa (nos:visible); começa escondido (pré-carregado)
    ativo: false,
    ultimoEnvio: 0,
    trailing: null,
    pedindo: false,
    erro: '',
  };
  window.__agora = st;

  const nome = (u) => (u === st.me ? 'você' : st.names[u] || u);
  const avatar = (u) => {
    const v = st.avVer[u];
    if (v && A.S.token && !A.S.mock) return `${API_URL}/chat/avatar/${u}?k=${encodeURIComponent(A.S.token)}&v=${encodeURIComponent(v)}`;
    return AV_PADRAO(u);
  };

  // ---------- quem sou eu (cache do chat primeiro, rede depois)
  function aplicarMe(m) {
    if (!m?.me) return;
    st.me = m.me;
    st.other = m.other?.id || (m.me === 'bruno' ? 'luana' : 'bruno');
    if (m.other?.name) st.names[st.other] = m.other.name;
    if (m.myAvatarVersion !== undefined) st.avVer[st.me] = m.myAvatarVersion;
    if (m.other?.avatarVersion !== undefined) st.avVer[st.other] = m.other.avatarVersion;
  }

  // ---------- desenho
  function legenda(u) {
    const p = st.pos[u];
    if (!p) return `${nome(u)} · sem localização ainda`;
    return `${nome(u)} · ${haQuanto(p.at)}`;
  }

  function desenhar(u) {
    const p = st.pos[u];
    if (!p) return;
    const ll = [p.lat, p.lng];
    if (!st.marc[u]) {
      const sou = u === st.me;
      const html = `<div class="nos-av ${sou ? 'eu' : 'outro'}" data-user="${esc(u)}"><span class="nos-pulso"></span>`
        + `<img src="${esc(avatar(u))}" alt="${esc(nome(u))}" onerror="this.onerror=null;this.src='${esc(AV_PADRAO(u))}'"></div>`
        + `<b class="nos-leg"></b>`;
      const m = L.marker(ll, {
        pane: 'nos-agora',
        icon: L.divIcon({ className: 'nos-marca', html, iconSize: [46, 46], iconAnchor: [23, 23] }),
        keyboard: false,
        bubblingMouseEvents: false,
        zIndexOffset: sou ? 0 : 10,
      });
      m.on('click', (ev) => { if (ev.originalEvent) ev.originalEvent._nos = true; balao(u); });
      m.addTo(map);
      st.marc[u] = m;
    } else {
      st.marc[u].setLatLng(ll);
    }
    const leg = st.marc[u].getElement()?.querySelector('.nos-leg');
    if (leg) leg.textContent = legenda(u);
    // precisão ruim = círculo translúcido
    const acc = Number(p.accuracy) || 0;
    if (acc > PRECISAO_CIRCULO) {
      if (!st.circ[u]) {
        st.circ[u] = L.circle(ll, { renderer: svg, pane: 'nos-linha', radius: acc, interactive: false, weight: 1, color: u === st.me ? '#ff5e8a' : '#ffd93d', opacity: 0.5, fillOpacity: 0.12 }).addTo(map);
      } else st.circ[u].setLatLng(ll).setRadius(acc);
    } else if (st.circ[u]) { map.removeLayer(st.circ[u]); delete st.circ[u]; }
    desenharLinha();
    separar();
  }

  // de longe (mundo/país) os dois avatares se cobrem: abre um do lado do outro
  function separar() {
    const a = st.pos[st.me];
    const b = st.pos[st.other];
    const ea = st.marc[st.me]?.getElement();
    const eb = st.marc[st.other]?.getElement();
    let dx = 0;
    if (a && b && ea && eb) {
      const pa = map.latLngToContainerPoint([a.lat, a.lng]);
      const pb = map.latLngToContainerPoint([b.lat, b.lng]);
      if (pa.distanceTo(pb) < 44) dx = 25;
    }
    if (ea) { ea.style.setProperty('--nos-dx', -dx + 'px'); ea.classList.toggle('leg-cima', dx > 0); }
    if (eb) eb.style.setProperty('--nos-dx', dx + 'px');
  }
  map.on('zoomend', separar);

  function desenharLinha() {
    const a = st.pos[st.me];
    const b = st.pos[st.other];
    if (!a || !b || distancia(a, b) < PERTO_M) {
      if (st.linha) { map.removeLayer(st.linha); st.linha = null; }
      return;
    }
    const pts = [[a.lat, a.lng], [b.lat, b.lng]];
    if (!st.linha) st.linha = L.polyline(pts, { renderer: svg, pane: 'nos-linha', interactive: false, color: '#ffd93d', weight: 2.5, opacity: 0.9, dashArray: '2 9', lineCap: 'round' }).addTo(map);
    else st.linha.setLatLngs(pts);
  }

  function atualizarLegendas() {
    for (const u of Object.keys(st.marc)) {
      const leg = st.marc[u].getElement()?.querySelector('.nos-leg');
      if (leg) leg.textContent = legenda(u);
    }
  }

  // balão do avatar: hora, precisão, distância e "abrir a conversa"
  const pop = L.popup({ closeButton: false, autoPan: true, autoPanPaddingTopLeft: L.point(10, 140), autoPanPaddingBottomRight: L.point(10, 130), className: 'balao balao-nos', offset: [0, -20], maxWidth: 240 });
  function balao(u) {
    const p = st.pos[u];
    if (!p) return;
    const sou = u === st.me;
    const el = document.createElement('div');
    el.className = 'balao-in';
    const hora = new Date(p.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const outro = st.pos[sou ? st.other : st.me];
    const linhas = [
      `<b>${esc(sou ? 'Você' : st.names[u] || u)}</b>`,
      `<span>${esc(haQuanto(p.at) === 'agora' ? 'agora' : 'visto ' + haQuanto(p.at))} · ${esc(hora)}</span>`,
    ];
    if (p.accuracy) linhas.push(`<small>precisão de ±${esc(fmtDist(p.accuracy))}</small>`);
    if (outro) linhas.push(`<small class="nos-dist">${esc(fraseDist(distancia(p, outro)))}</small>`);
    el.innerHTML = linhas.join('');
    if (!sou) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'b-conversa';
      b.textContent = '💬 abrir a conversa';
      b.onclick = (ev) => {
        ev.stopPropagation();
        if (embed) toParent({ type: 'nos:tab', tab: 'conversa' });
        else location.href = '../';
      };
      el.appendChild(b);
    }
    pop.setLatLng([p.lat, p.lng]).setContent(el).openOn(map);
    pop._nosUser = u;
  }

  // ---------- envio da minha posição
  function enviar() {
    const p = st.pos[st.me];
    if (!p || !st.ativo) return;
    if (A.emitir('location:update', { lat: p.lat, lng: p.lng, accuracy: p.accuracy ?? null })) st.ultimoEnvio = Date.now();
  }
  function agendarEnvio() {
    const falta = ENVIO_MS - (Date.now() - st.ultimoEnvio);
    if (falta <= 0) enviar();
    else if (!st.trailing) st.trailing = setTimeout(() => { st.trailing = null; enviar(); }, falta);
  }

  function aoPosicionar(gp) {
    const { latitude: lat, longitude: lng, accuracy } = gp.coords;
    if (!st.me) return;
    st.pos[st.me] = { lat, lng, accuracy: Number.isFinite(accuracy) ? Math.round(accuracy) : null, at: Date.now() };
    st.erro = '';
    if (st.perm !== 'granted') st.perm = 'granted';
    aviso();
    desenhar(st.me);
    agendarEnvio();
  }
  function aoErrar(e) {
    if (e.code === 1) {
      st.perm = 'denied';
      desligar();
    } else st.erro = 'não consegui pegar sua localização';
    aviso();
  }

  function ligar() {
    if (st.watch != null || !('geolocation' in navigator)) return;
    st.watch = navigator.geolocation.watchPosition(aoPosicionar, aoErrar, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  }
  function desligar() {
    if (st.watch != null) navigator.geolocation.clearWatch(st.watch);
    st.watch = null;
    clearTimeout(st.trailing);
    st.trailing = null;
  }

  function atualizarAtivo() {
    st.ativo = !document.hidden && st.paiVisivel;
    if (!st.ativo) { desligar(); return; }
    atualizarLegendas();
    if (st.perm === 'denied' || !('geolocation' in navigator)) { aviso(); return; }
    if (st.consent === 'sim' || (st.consent == null && st.perm === 'granted')) ligar();
    // ainda não perguntei: convite discreto (tocar nele ou no 'nós agora' abre a explicação) —
    // nada aparece por cima do mapa sem pedir, o primeiro toque é sempre do mapa
    else aviso();
  }

  // ---------- pedido simpático + aviso discreto
  function pedir() {
    if (st.pedindo) return;
    if (st.perm === 'denied') {
      toast('A localização está bloqueada no navegador — libere nas permissões do site 📍');
      return;
    }
    st.pedindo = true;
    const outro = st.names[st.other] || 'o outro';
    const box = document.createElement('div');
    box.className = 'agora-pedido';
    box.innerHTML = `<div class="agora-card" role="dialog" aria-label="mostrar onde você está">
      <div class="agora-ico">📍💛</div>
      <h2>Mostrar onde a gente está?</h2>
      <p>Com o mapa aberto, ${esc(outro)} vê onde você está agora (e você vê ${esc(outro)}).
      Fechou o mapa ou trocou de aba, para de enviar — nada fica rodando escondido.</p>
      <div class="agora-botoes">
        <button type="button" class="pill" data-r="nao">agora não</button>
        <button type="button" class="pill rosa" data-r="sim">mostrar 📍</button>
      </div></div>`;
    box.addEventListener('click', (e) => {
      const r = e.target.closest('[data-r]')?.dataset.r;
      if (!r) return;
      box.remove();
      st.pedindo = false;
      st.consent = r;
      store.set('mapa.geo', r);
      if (r === 'sim') { if (st.ativo) ligar(); } else aviso();
    });
    document.body.appendChild(box);
  }

  const avisoEl = document.createElement('button');
  avisoEl.type = 'button';
  avisoEl.className = 'agora-aviso';
  avisoEl.hidden = true;
  avisoEl.addEventListener('click', () => pedir());
  document.body.appendChild(avisoEl);
  function aviso() {
    let txt = '';
    if (!('geolocation' in navigator)) txt = '📍 este aparelho não tem localização';
    else if (st.perm === 'denied') txt = `📍 localização bloqueada · só ${st.names[st.other] || 'o outro'} aparece`;
    else if (st.consent === 'nao') txt = '📍 sua localização está desligada · ligar';
    else if (st.consent == null && st.perm !== 'granted') txt = '📍 mostrar onde você está? · ligar';
    else if (st.erro) txt = '📍 ' + st.erro;
    avisoEl.textContent = txt;
    avisoEl.hidden = !txt;
  }

  // ---------- chegando do servidor
  function guardar(u, p) {
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return false;
    st.pos[u] = { lat: p.lat, lng: p.lng, accuracy: p.accuracy ?? null, at: Date.parse(p.at) || Date.now() };
    return true;
  }

  async function iniciar() {
    aplicarMe(store.get('me')); // cache do chat (só leitura)
    try { aplicarMe(await A.request('/chat/me')); } catch { /* fica com o cache */ }
    if (!st.me) return;
    A.onSocket((ev, d) => {
      if (ev === 'location:update') {
        if (!d || d.user === st.me || !guardar(d.user, d)) return;
        desenhar(d.user);
        if (pop.isOpen() && pop._nosUser === d.user) balao(d.user);
      } else if (ev === 'connect') {
        // (re)conectou: manda a última posição e confere a do outro
        if (st.ativo && st.pos[st.me]) agendarEnvio();
        carregarPosicoes();
      }
    });
    carregarPosicoes();
    // permissão (Android/Chrome: Permissions API)
    try {
      const s = await navigator.permissions?.query({ name: 'geolocation' });
      if (s) {
        st.perm = s.state;
        s.onchange = () => { st.perm = s.state; if (s.state === 'granted' && st.consent !== 'nao') { st.consent = 'sim'; store.set('mapa.geo', 'sim'); } atualizarAtivo(); aviso(); };
      }
    } catch { /* sem Permissions API: pergunta e o navegador decide */ }
    document.addEventListener('visibilitychange', atualizarAtivo);
    if (embed) {
      addEventListener('message', (e) => {
        if (e.origin !== location.origin || e.source !== window.parent) return;
        if (e.data?.type === 'nos:visible') { st.paiVisivel = !!e.data.visible; atualizarAtivo(); }
      });
    }
    setInterval(() => { if (!document.hidden) atualizarLegendas(); }, 30000);
    atualizarAtivo();
    aviso();
  }

  async function carregarPosicoes() {
    try {
      const r = await A.request('/chat/locations');
      for (const u of Object.keys(r || {})) {
        // a minha, se o GPS já respondeu, é mais nova que a do servidor
        if (u === st.me && st.pos[u] && st.watch != null) continue;
        if (guardar(u, r[u])) desenhar(u);
      }
    } catch { /* sem rede: segue com o que tem */ }
  }

  /** pontos para o "nós agora" + a frase do momento */
  function alvo() {
    const a = st.pos[st.me];
    const b = st.pos[st.other];
    const outro = st.names[st.other] || 'o outro';
    const pts = [a, b].filter(Boolean).map((p) => [p.lat, p.lng]);
    let msg;
    if (a && b) msg = fraseDist(distancia(a, b));
    else if (b) msg = st.perm === 'denied' || st.consent === 'nao' ? `sua localização está desligada · ${outro} ${haQuanto(b.at)}` : `procurando você… ${outro} ${haQuanto(b.at)}`;
    else if (a) msg = `${outro} sem localização ainda`;
    else msg = `sem localização ainda — nem sua, nem de ${outro}`;
    return { pts, msg, perto: !!(a && b && distancia(a, b) < PERTO_M) };
  }

  /** pulso forte nos dois avatares depois do voo */
  function destacar() {
    for (const m of Object.values(st.marc)) {
      const el = m.getElement()?.querySelector('.nos-av');
      if (!el) continue;
      el.classList.remove('chegou');
      void el.offsetWidth;
      el.classList.add('chegou');
    }
  }

  return {
    st,
    iniciar,
    alvo,
    destacar,
    pedir: () => { if (st.consent !== 'sim' || st.perm === 'denied') pedir(); },
    balao,
  };
}
