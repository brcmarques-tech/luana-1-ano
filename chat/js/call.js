/*
 * call.js — chamadas de voz e vídeo do "Nós 💛" (WebRTC, estilo WhatsApp).
 * Módulo independente: abre a PRÓPRIA conexão socket.io no namespace /calls da luana-api
 * (mesmo token do chat), desenha a própria tela por cima de tudo e não depende do app.js.
 *
 * ───────────────────────── COMO ENCAIXAR NO CHAT (app.js / index.html / sw.js) ─────────────────────────
 *
 * 1) index.html — CSS no <head> e os dois botões no cabeçalho da conversa (antes do 📚):
 *      <link rel="stylesheet" href="css/call.css" />
 *      <button class="icon-btn" id="btn-call-voz" type="button" aria-label="Ligar" title="Ligar">📞</button>
 *      <button class="icon-btn" id="btn-call-video" type="button" aria-label="Chamada de vídeo" title="Chamada de vídeo">🎥</button>
 *    (opcional) <link rel="modulepreload" href="js/call.js" />
 *
 * 2) app.js — depois que o socket do chat conectou e S.me / S.other já existem (fim do boot):
 *      import { initCalls } from './call.js';
 *      ...
 *      S.calls = initCalls({
 *        apiUrl: API_URL,
 *        token: S.token,
 *        me: S.me,                                  // 'bruno' | 'luana'
 *        other: { id: S.other.id, name: S.other.name },
 *        avatarUrl: (user) => avatarOf(user),       // a mesma função que pinta o #other-avatar
 *      });
 *      $('btn-call-voz').onclick = () => S.calls.startCall('voz');
 *      $('btn-call-video').onclick = () => S.calls.startCall('video');
 *      S.calls.onIncoming(({ callId, from, kind }) => {
 *        // a tela de chamada já aparece sozinha; aqui é só para, se quiser, ir para a aba da conversa
 *      });
 *    - No logout/troca de pessoa: S.calls?.destroy(); S.calls = null;
 *    - Foto de perfil nova (evento 'profile'): S.calls?.setAvatar(avatarOf(S.other.id)).
 *    - Chegou pelo push com ?chamada=<id>: não precisa fazer nada — ao conectar no /calls o servidor
 *      reenvia o convite que ainda está tocando e a tela de "recebendo" abre sozinha.
 *      (Pode só limpar o parâmetro da URL com history.replaceState.)
 *    - O socket.io client: se window.io ainda não existir, o call.js carrega ${apiUrl}/socket.io/socket.io.js.
 *      Com o mesmo window.io, a conexão do /calls reaproveita o MESMO WebSocket do /chat (multiplex).
 *
 * 3) sw.js — o push de chamada chega com { title, body, tag:'call', callId, kind, url }. Hoje o sw.js
 *    força tag:'chat' e abre sempre o INDEX. Para ficar igual WhatsApp, no 'push':
 *      tag: data.tag || 'chat', renotify: true,
 *      requireInteraction: data.tag === 'call', vibrate: data.tag === 'call' ? [600, 300, 600, 300, 600] : undefined,
 *      data: { url: data.url || INDEX }
 *    e no 'notificationclick' usar event.notification.data.url quando abrir janela nova
 *    (clients.openWindow(new URL(data.url, SCOPE).href)). A URL do payload é '/?aba=conversa&chamada=<id>'
 *    (combinado com a barra de abas). O push só é mandado quando NENHUMA aba do outro está visível.
 *
 * 4) Histórico "📞 Chamada perdida / de voz 3:12" no chat (backend): em src/calls existe o gancho
 *    CallsService.onCallLog(entry) com entry.text já pronto. Para gravar como mensagem, no ChatModule
 *    (ou num provider que tenha ChatService + ChatGateway) faça algo como:
 *      calls.onCallLog(async (e) => {
 *        const { message, created } = await chat.send(e.from, { type: 'text', text: e.text, clientId: 'call-' + e.callId }, true);
 *        if (created) gateway.broadcastMessage(e.from, message);
 *      });
 *    (ajuste ao formato real de SendInput; o ideal é um type 'call' com e.status/e.durationSec para
 *    desenhar a bolha com ícone e o botão "ligar de volta").
 *
 * 5) Mudo global (js/som.js, do outro agente): o call.js importa { mudo, aoMudar } de '../../js/som.js'.
 *    Os toques (Web Audio) não tocam com o app no mudo — a vibração continua — e param na hora se
 *    mutar no meio. Os elementos da chamada (<audio> da voz, <video> remoto e local) têm
 *    el.nosSemMudo = true, então o mudo do app NUNCA corta a conversa. O som.js precisa estar
 *    commitado junto quando o call.js for para o ar.
 *
 * API:
 *   const calls = initCalls({ apiUrl, token, me, other, avatarUrl })
 *   calls.startCall('voz' | 'video')   → liga (Promise<boolean>)
 *   calls.onIncoming(cb)               → cb({ callId, from, kind }) a cada chamada recebida; devolve "desinscrever"
 *   calls.onState(cb)                  → cb(phase) a cada mudança ('idle','calling','incoming','connecting',
 *                                        'active','reconnecting','ended'); devolve "desinscrever"
 *   calls.inCall()                     → true se tiver chamada em andamento
 *   calls.hangup()                     → encerra/recusa/cancela a chamada atual
 *   calls.setAvatar(url)               → troca a foto do outro na tela de chamada
 *   calls.destroy()                    → encerra tudo, desconecta e remove a tela
 */

// mudo global do app (js/som.js): os toques respeitam; a voz/vídeo da chamada é exceção (nosSemMudo)
import { mudo, aoMudar } from '../../js/som.js';

const DEFAULT_NAMES = { bruno: 'Bruno', luana: 'Luana' };
const RECONNECT_GIVE_UP_MS = 35_000;
const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const VIDEO_HD = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };

const pad = (n) => String(n).padStart(2, '0');
const fmt = (sec) => {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(sec % 60)}` : `${m}:${pad(sec % 60)}`;
};
const uuid = () =>
  crypto.randomUUID?.() ?? 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('falha ao carregar ' + src));
    document.head.appendChild(s);
  });
}

// ───────────────────────── toques (Web Audio, sem arquivo) ─────────────────────────
class Tones {
  constructor() {
    this.ctx = null;
    this.loop = null;
    this.vibrating = false;
    // destrava o áudio no primeiro toque na tela (política de autoplay)
    this.unlock = () => this.ensure()?.resume?.().catch(() => {});
    ['pointerdown', 'keydown', 'touchend'].forEach((ev) => window.addEventListener(ev, this.unlock, { passive: true }));
    // mudou o mudo no meio do toque: corta (ou volta) na hora
    this.offMudo = aoMudar((m) => {
      if (!this.ctx) return;
      (m ? this.ctx.suspend() : this.ctx.resume()).catch?.(() => {});
    });
  }
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { this.ctx = new AC(); } catch { return null; }
    }
    if (this.ctx.state === 'suspended' && !mudo()) this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  // um "bip" com envelope suave
  note(freq, start, dur, gain = 0.18, type = 'sine', freq2 = null) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + start;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.02);
    g.gain.setValueAtTime(gain, t0 + Math.max(0.03, dur - 0.05));
    g.gain.linearRampToValueAtTime(0, t0 + dur);
    g.connect(ctx.destination);
    for (const f of freq2 ? [freq, freq2] : [freq]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.connect(g);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
    }
  }
  play(pattern, everyMs) {
    this.stop();
    if (!this.ensure()) return;
    const run = () => {
      if (mudo()) return; // app no mudo: sem som (a vibração do ringtone continua)
      try { pattern(); } catch { /* contexto fechado */ }
    };
    run();
    if (everyMs) this.loop = setInterval(run, everyMs);
  }
  // quem liga: tom de chamada brasileiro (425 Hz, 1 s ligado / 4 s desligado)
  ringback() { this.play(() => this.note(425, 0, 1.0, 0.12), 5000); }
  // quem recebe: melodia curta e alegre + vibração
  ringtone() {
    const notes = [659.25, 783.99, 1046.5, 783.99, 880, 1046.5];
    this.play(() => notes.forEach((f, i) => this.note(f, i * 0.16, 0.15, 0.2, 'triangle')), 2600);
    if (navigator.vibrate) {
      this.vibrating = true;
      const v = () => this.vibrating && navigator.vibrate([700, 400, 700]);
      v();
      this.vibLoop = setInterval(v, 2600);
    }
  }
  busy() { this.play(() => [0, 0.5, 1, 1.5].forEach((t) => this.note(425, t, 0.25, 0.12))); }
  connected() { this.play(() => { this.note(880, 0, 0.09, 0.12); this.note(1320, 0.1, 0.12, 0.12); }); }
  ended() { this.play(() => { this.note(660, 0, 0.14, 0.13); this.note(440, 0.17, 0.22, 0.13); }); }
  stop() {
    clearInterval(this.loop);
    this.loop = null;
    clearInterval(this.vibLoop);
    if (this.vibrating) { this.vibrating = false; navigator.vibrate?.(0); }
  }
  destroy() {
    this.stop();
    ['pointerdown', 'keydown', 'touchend'].forEach((ev) => window.removeEventListener(ev, this.unlock));
    this.offMudo?.();
    this.ctx?.close?.().catch(() => {});
  }
}

// ───────────────────────── tela ─────────────────────────
const ICONS = {
  mic: '<svg viewBox="0 0 24 24"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V22h2v-3.08A7 7 0 0 0 19 12z"/></svg>',
  micOff: '<svg viewBox="0 0 24 24"><path d="M19 12h-2c0 .74-.16 1.44-.45 2.07l1.47 1.47A6.9 6.9 0 0 0 19 12zm-4-.17V6a3 3 0 0 0-5.94-.6L15 11.83zM4.27 3 3 4.27l6 6V12a3 3 0 0 0 4.47 2.61l1.52 1.52A5 5 0 0 1 7 12H5a7 7 0 0 0 6 6.92V22h2v-3.08a6.9 6.9 0 0 0 2.98-1.07L19.73 21 21 19.73z"/></svg>',
  cam: '<svg viewBox="0 0 24 24"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11z"/></svg>',
  camOff: '<svg viewBox="0 0 24 24"><path d="m21 6.5-4 4V7a1 1 0 0 0-1-1H9.82L21 17.18zM3.27 2 2 3.27 4.73 6H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12c.21 0 .39-.08.55-.18L19.73 21 21 19.73z"/></svg>',
  flip: '<svg viewBox="0 0 24 24"><path d="M20 5h-3.17L15 3H9L7.17 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm-8 13a5 5 0 0 1-4.9-4H5l3-3 3 3H9.1A3 3 0 0 0 12 16a3 3 0 0 0 1.5-.4l1.46 1.46A5 5 0 0 1 12 18zm4-5-3-3h1.9A3 3 0 0 0 12 8a3 3 0 0 0-1.5.4L9.04 6.94A5 5 0 0 1 16.9 10H19z"/></svg>',
  speaker: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.5 4.5 0 0 0 16.5 12zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06a9 9 0 0 0 0-17.54z"/></svg>',
  end: '<svg viewBox="0 0 24 24"><path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28a1 1 0 0 1-.71-.29L.29 13.08a1 1 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67a1 1 0 0 1 0 1.41l-2.48 2.48a1 1 0 0 1-.7.29 1 1 0 0 1-.7-.28 11.3 11.3 0 0 0-2.67-1.85.99.99 0 0 1-.56-.9v-3.1A14.9 14.9 0 0 0 12 9z"/></svg>',
  accept: '<svg viewBox="0 0 24 24"><path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.02-.24c1.12.37 2.33.57 3.57.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1.02z"/></svg>',
  video: '<svg viewBox="0 0 24 24"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11z"/></svg>',
};

function buildUi() {
  const root = document.createElement('div');
  root.className = 'nos-call';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.innerHTML = `
    <div class="nc-bg"></div>
    <video class="nc-remote" playsinline autoplay muted></video>
    <audio class="nc-audio" autoplay></audio>
    <div class="nc-top">
      <div class="nc-kind"></div>
    </div>
    <div class="nc-center">
      <div class="nc-avatar-wrap"><img class="nc-avatar" alt="" /></div>
      <div class="nc-name"></div>
      <div class="nc-status" aria-live="polite"></div>
      <div class="nc-flags"></div>
    </div>
    <video class="nc-local" playsinline autoplay muted></video>
    <div class="nc-toast" hidden></div>
    <div class="nc-incoming">
      <div class="nc-swipe" title="Deslize para cima para atender, para baixo para recusar">
        <div class="nc-swipe-hint nc-hint-up">deslize ↑ para atender</div>
        <button type="button" class="nc-swipe-knob" aria-label="Deslizar para atender"></button>
        <div class="nc-swipe-hint nc-hint-down">↓ recusar</div>
      </div>
      <div class="nc-incoming-btns">
        <div class="nc-btn-col"><button type="button" class="nc-btn nc-red nc-big" data-act="reject" aria-label="Recusar">${ICONS.end}</button><span>Recusar</span></div>
        <div class="nc-btn-col"><button type="button" class="nc-btn nc-green nc-big" data-act="accept" aria-label="Atender">${ICONS.accept}</button><span>Atender</span></div>
      </div>
    </div>
    <div class="nc-controls">
      <button type="button" class="nc-btn" data-act="speaker" aria-label="Alto-falante" hidden>${ICONS.speaker}</button>
      <button type="button" class="nc-btn" data-act="flip" aria-label="Trocar câmera">${ICONS.flip}</button>
      <button type="button" class="nc-btn" data-act="cam" aria-label="Desligar câmera">${ICONS.cam}</button>
      <button type="button" class="nc-btn" data-act="mic" aria-label="Mudo">${ICONS.mic}</button>
      <button type="button" class="nc-btn nc-red" data-act="end" aria-label="Encerrar">${ICONS.end}</button>
    </div>`;
  document.body.appendChild(root);
  const q = (s) => root.querySelector(s);
  return {
    root,
    bg: q('.nc-bg'),
    remote: q('.nc-remote'),
    audio: q('.nc-audio'),
    local: q('.nc-local'),
    kind: q('.nc-kind'),
    avatar: q('.nc-avatar'),
    name: q('.nc-name'),
    status: q('.nc-status'),
    flags: q('.nc-flags'),
    toast: q('.nc-toast'),
    knob: q('.nc-swipe-knob'),
    btn: (act) => q(`[data-act="${act}"]`),
  };
}

// miniatura arrastável que gruda no canto mais próximo
function makeDraggable(el, bounds) {
  let start = null;
  el.addEventListener('pointerdown', (e) => {
    if (!['connecting', 'active', 'reconnecting'].includes(bounds.dataset.phase)) return;
    const r = el.getBoundingClientRect();
    start = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false };
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
  });
  el.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) start.moved = true;
    const b = bounds.getBoundingClientRect();
    const left = Math.min(Math.max(8, start.left + dx), b.width - el.offsetWidth - 8);
    const top = Math.min(Math.max(8, start.top + dy), b.height - el.offsetHeight - 8);
    Object.assign(el.style, { left: left + 'px', top: top + 'px', right: 'auto', bottom: 'auto' });
  });
  const up = () => {
    if (!start) return;
    start = null;
    el.classList.remove('dragging');
    const b = bounds.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const right = r.left + r.width / 2 > b.width / 2;
    const bottom = r.top + r.height / 2 > b.height / 2;
    el.style.left = el.style.top = el.style.right = el.style.bottom = '';
    el.dataset.corner = (bottom ? 'b' : 't') + (right ? 'r' : 'l');
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

// ───────────────────────── módulo ─────────────────────────
export function initCalls({ apiUrl, token, me, other, avatarUrl, names = DEFAULT_NAMES, io: ioFn, forceRelay = false } = {}) {
  if (!apiUrl || !token || !me) throw new Error('initCalls: apiUrl, token e me são obrigatórios');
  const meId = typeof me === 'object' ? me.id : me;
  const otherId = typeof other === 'object' && other ? other.id : other || (meId === 'bruno' ? 'luana' : 'bruno');
  const otherName = (typeof other === 'object' && other?.name) || names[otherId] || otherId;
  const avatarOf = (u) =>
    typeof avatarUrl === 'function' ? avatarUrl(u) : avatarUrl || new URL(`../assets/img/avatar-${u}.jpg`, location.href).href;

  const ui = buildUi();
  const tones = new Tones();
  const incomingCbs = new Set();
  const stateCbs = new Set();
  let destroyed = false;
  let socket = null;
  let C = null; // chamada atual
  let iceCache = null;
  let wakeLock = null;
  let timerInt = null;
  let toastTimer = null;
  let hideTimer = null;

  ui.avatar.src = avatarOf(otherId);
  ui.bg.style.backgroundImage = `url("${ui.avatar.src}")`;
  ui.name.textContent = otherName;
  makeDraggable(ui.local, ui.root);
  // a voz e o vídeo do outro NÃO obedecem o mudo global do app (senão o mudo corta a conversa)
  ui.audio.nosSemMudo = true;
  ui.remote.nosSemMudo = true;
  ui.local.nosSemMudo = true; // a própria câmera já é muted; só não deixa o som.js mexer

  // ───── utilidades de tela ─────
  function setPhase(phase) {
    if (C) C.phase = phase;
    ui.root.dataset.phase = phase;
    ui.root.hidden = phase === 'idle';
    ui.root.scrollTop = ui.root.scrollLeft = 0; // navegador sem overflow:clip pode ter rolado
    stateCbs.forEach((cb) => { try { cb(phase); } catch { /* nada */ } });
  }
  function setStatus(text) { ui.status.textContent = text; }
  function toast(msg, ms = 2600) {
    ui.toast.textContent = msg;
    ui.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (ui.toast.hidden = true), ms);
  }
  function paintFlags() {
    if (!C) return;
    const f = [];
    if (C.remoteMic === false) f.push(`🔇 ${otherName} está no mudo`);
    if (C.kind === 'video' && C.remoteCam === false) f.push('📷 câmera desligada');
    ui.flags.innerHTML = f.map((t) => `<span>${t}</span>`).join('');
    ui.root.classList.toggle('remote-cam-off', C.kind === 'video' && C.remoteCam === false);
    ui.root.classList.toggle('local-cam-off', C.kind === 'video' && C.cam === false);
    ui.btn('mic').innerHTML = C.mic ? ICONS.mic : ICONS.micOff;
    ui.btn('mic').classList.toggle('on', !C.mic);
    ui.btn('mic').setAttribute('aria-pressed', String(!C.mic));
    ui.btn('cam').innerHTML = C.cam ? ICONS.cam : ICONS.camOff;
    ui.btn('cam').classList.toggle('on', !C.cam);
    ui.btn('cam').setAttribute('aria-pressed', String(!C.cam));
  }
  function startTimer() {
    clearInterval(timerInt);
    const tick = () => {
      if (!C?.connectedAt) return;
      if (C.phase === 'active') setStatus(fmt((Date.now() - C.connectedAt) / 1000));
    };
    tick();
    timerInt = setInterval(tick, 1000);
  }
  async function lockScreen() {
    try {
      if ('wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener?.('release', () => (wakeLock = null));
      }
    } catch { /* sem suporte ou negado */ }
  }
  function unlockScreen() {
    try { wakeLock?.release(); } catch { /* nada */ }
    wakeLock = null;
  }
  const onVisibility = () => {
    socket?.emit('call:visibility', { visible: document.visibilityState === 'visible' });
    if (document.visibilityState === 'visible' && C && ['connecting', 'active', 'reconnecting'].includes(C.phase)) lockScreen();
  };
  document.addEventListener('visibilitychange', onVisibility);

  // ───── socket ─────
  async function connect() {
    const ioF = ioFn || window.io;
    if (!ioF) {
      try {
        await loadScript(`${apiUrl}/socket.io/socket.io.js`);
      } catch {
        if (!destroyed) setTimeout(connect, 5000);
        return;
      }
    }
    if (destroyed) return;
    socket = (ioFn || window.io)(apiUrl + '/calls', {
      auth: { token, visible: document.visibilityState === 'visible' },
      transports: ['websocket', 'polling'],
    });
    socket.on('connect', onSocketConnect);
    socket.on('disconnect', () => {
      if (!C) return;
      // a mídia é direta (P2P): se ela segue conectada, a chamada continua sem o servidor
      if (C.pc?.connectionState === 'connected') toast('sem conexão com o servidor — a chamada continua');
      else if (['connecting', 'active'].includes(C.phase)) enterReconnecting('sem conexão…');
    });
    socket.on('call:invite', onInvite);
    socket.on('call:ringing', (p) => { if (isMine(p) && C.phase === 'calling') { C.ringing = true; setStatus('tocando…'); } });
    socket.on('call:accept', (p) => isMine(p) && onAccepted());
    socket.on('call:reject', (p) => isMine(p) && finish('recusou', { tone: 'busy' }));
    socket.on('call:busy', (p) => isMine(p) && finish('ocupado em outra chamada', { tone: 'busy' }));
    socket.on('call:cancel', (p) => isMine(p) && finish(C.role === 'callee' ? 'chamada perdida' : 'cancelada'));
    socket.on('call:missed', (p) => isMine(p) && finish(C.role === 'caller' ? 'não atendeu' : 'chamada perdida'));
    socket.on('call:handled', (p) => isMine(p) && finish(p.how === 'accepted' ? 'atendida em outro aparelho' : 'recusada em outro aparelho', { quiet: true }));
    socket.on('call:end', (p) => isMine(p) && finish(p.reason === 'caiu' ? 'a ligação caiu' : 'chamada encerrada'));
    socket.on('call:offer', (p) => isMine(p) && onDescription(p.sdp));
    socket.on('call:answer', (p) => isMine(p) && onDescription(p.sdp));
    socket.on('call:ice', (p) => isMine(p) && onCandidate(p.candidate));
    socket.on('call:media', (p) => {
      if (!isMine(p)) return;
      C.remoteMic = p.mic;
      C.remoteCam = p.cam;
      paintFlags();
    });
    socket.on('call:peer-away', (p) => isMine(p) && C.phase === 'active' && enterReconnecting(`${otherName} está reconectando…`));
    socket.on('call:peer-back', (p) => {
      if (!isMine(p)) return;
      if (C.pc?.connectionState === 'connected' && C.phase === 'reconnecting') { setPhase('active'); startTimer(); }
      kickIce('o outro voltou');
    });
  }
  const isMine = (p) => !!C && p?.callId === C.id;
  const emit = (ev, payload, timeout = 8000) =>
    new Promise((resolve) => {
      if (!socket?.connected) return resolve({ ok: false, error: 'sem conexão' });
      socket.timeout(timeout).emit(ev, payload, (err, res) => resolve(err ? { ok: false, error: 'sem resposta' } : res || { ok: false }));
    });

  async function onSocketConnect() {
    socket.emit('call:visibility', { visible: document.visibilityState === 'visible' });
    if (!C) return;
    // voltou a conexão no meio de uma chamada
    if (['connecting', 'active', 'reconnecting'].includes(C.phase) || (C.role === 'caller' && C.phase === 'calling')) {
      const res = await emit('call:resume', { callId: C.id });
      if (!res.ok) return finish(res.error === 'chamada em outro aparelho' ? 'continuou em outro aparelho' : 'chamada encerrada');
      if (C.pc) kickIce('socket voltou');
    }
  }

  // ───── ICE servers (STUN/TURN) ─────
  async function iceServers() {
    if (iceCache && iceCache.until > Date.now()) return iceCache.servers;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    try {
      const r = await fetch(apiUrl + '/calls/ice', { headers: { Authorization: 'Bearer ' + token }, signal: ctrl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const ttl = j.ttl ? Math.min(j.ttl, 3600) : 3600;
      iceCache = { servers: j.iceServers, until: Date.now() + (ttl - 120) * 1000 };
      return j.iceServers;
    } catch {
      return [{ urls: 'stun:stun.l.google.com:19302' }];
    } finally {
      clearTimeout(t);
    }
  }

  // ───── mídia local ─────
  async function getMedia(kind, facing = 'user') {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('sem suporte a chamada neste navegador'), { name: 'NoSupport' });
    if (kind !== 'video') return navigator.mediaDevices.getUserMedia({ audio: AUDIO, video: false });
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: AUDIO, video: { ...VIDEO_HD, facingMode: facing } });
    } catch (e) {
      if (e.name === 'NotAllowedError' && !/video|camera/i.test(e.message || '')) throw e;
      try {
        // câmera não aguenta 720p: tenta qualquer resolução
        return await navigator.mediaDevices.getUserMedia({ audio: AUDIO, video: { facingMode: facing } });
      } catch {
        // sem câmera (ou negada): segue só com áudio
        const s = await navigator.mediaDevices.getUserMedia({ audio: AUDIO, video: false });
        s._noCam = true;
        return s;
      }
    }
  }
  function showLocal() {
    if (!C?.local) return;
    const hasVideo = C.local.getVideoTracks().length > 0;
    ui.local.srcObject = hasVideo ? C.local : null;
    ui.local.classList.toggle('mirror', C.facing === 'user');
    ui.root.classList.toggle('has-local-video', hasVideo);
  }
  function mediaError(e) {
    if (e?.name === 'NotAllowedError') return 'sem permissão para o microfone/câmera';
    if (e?.name === 'NotFoundError') return 'microfone não encontrado';
    if (e?.name === 'NoSupport') return e.message;
    return 'não deu para abrir o microfone';
  }

  // ───── ligar ─────
  async function startCall(kind = 'voz') {
    kind = kind === 'video' ? 'video' : 'voz';
    if (C) { toast('Você já está em uma chamada'); return false; }
    if (!socket?.connected) { flash('sem conexão com o servidor'); return false; }
    tones.ensure();
    const call = (C = newCall(uuid(), kind, 'caller'));
    paintKind();
    setPhase('calling');
    setStatus('abrindo o microfone…');
    let stream;
    try {
      stream = await getMedia(kind);
    } catch (e) {
      if (C === call) finish(mediaError(e), { tone: 'busy' });
      return false;
    }
    // desligou enquanto o navegador pedia permissão
    if (C !== call) { stream.getTracks().forEach((t) => t.stop()); return false; }
    C.local = stream;
    if (C.local._noCam) { C.cam = false; toast('Câmera indisponível — seguindo só com áudio'); }
    showLocal();
    setStatus('chamando…');
    const res = await emit('call:invite', { callId: C.id, kind });
    if (C !== call) return false;
    if (!res.ok) {
      finish(res.busy ? 'ocupado em outra chamada' : res.error || 'não deu para ligar', { tone: 'busy' });
      return false;
    }
    if (C.phase === 'calling') tones.ringback();
    lockScreen();
    return true;
  }

  function newCall(id, kind, role) {
    clearTimeout(hideTimer);
    return {
      id, kind, role,
      phase: 'idle',
      polite: role === 'callee', // quem recebe cede em caso de "glare"
      pc: null,
      local: null,
      remote: new MediaStream(),
      mic: true,
      cam: kind === 'video',
      remoteMic: true,
      remoteCam: kind === 'video',
      facing: 'user',
      makingOffer: false,
      ignoreOffer: false,
      pendingIce: [],
      connectedAt: null,
      reconnectTimer: null,
      restartTimer: null,
    };
  }
  function paintKind() {
    ui.root.dataset.kind = C.kind;
    ui.kind.textContent = C.kind === 'video' ? '🎥 Chamada de vídeo' : '📞 Chamada de voz';
    ui.avatar.src = avatarOf(otherId);
    ui.bg.style.backgroundImage = `url("${ui.avatar.src}")`;
    paintFlags();
  }
  function flash(msg) {
    // sem chamada: mostra a tela só com o aviso
    toast(msg);
  }

  // ───── receber ─────
  function onInvite(p) {
    if (!p?.callId) return;
    if (C) {
      if (C.id === p.callId) return; // reenvio do mesmo convite
      return; // o servidor não manda convite se já estou em chamada
    }
    C = newCall(p.callId, p.kind === 'video' ? 'video' : 'voz', 'callee');
    paintKind();
    setPhase('incoming');
    setStatus(C.kind === 'video' ? 'chamada de vídeo…' : 'te ligando…');
    tones.ringtone();
    socket.emit('call:ringing', { callId: C.id });
    incomingCbs.forEach((cb) => { try { cb({ callId: p.callId, from: p.from, kind: C.kind }); } catch { /* nada */ } });
  }

  async function accept() {
    if (!C || C.role !== 'callee' || C.phase !== 'incoming') return;
    tones.stop();
    tones.ensure();
    setPhase('connecting');
    setStatus('conectando…');
    const call = C;
    let stream;
    try {
      stream = await getMedia(C.kind);
    } catch (e) {
      if (C !== call) return;
      emit('call:reject', { callId: C.id });
      return finish(mediaError(e));
    }
    if (C !== call) { stream.getTracks().forEach((t) => t.stop()); return; }
    C.local = stream;
    if (C.local._noCam) { C.cam = false; toast('Câmera indisponível — seguindo só com áudio'); }
    showLocal();
    const res = await emit('call:accept', { callId: C.id });
    if (C !== call) return;
    if (!res.ok) return finish(res.error || 'a chamada não existe mais');
    await createPc();
    sendMedia();
    lockScreen();
  }

  function reject() {
    if (!C || C.phase !== 'incoming') return;
    emit('call:reject', { callId: C.id });
    finish('recusada', { quiet: true });
  }

  // quem ligou: o outro atendeu → cria a conexão e manda a oferta
  async function onAccepted() {
    if (!C || C.role !== 'caller') return;
    tones.stop();
    setPhase('connecting');
    setStatus('conectando…');
    await createPc();
    sendMedia();
  }

  // ───── WebRTC (perfect negotiation) ─────
  async function createPc() {
    const call = C;
    // forceRelay: só TURN (teste do relay; em produção fica false)
    const pc = new RTCPeerConnection({ iceServers: await iceServers(), bundlePolicy: 'max-bundle', iceTransportPolicy: forceRelay ? 'relay' : 'all' });
    if (C !== call) { pc.close(); return; }
    call.pc = pc;

    pc.onicecandidate = ({ candidate }) => {
      if (C === call) socket?.emit('call:ice', { callId: call.id, candidate: candidate ? candidate.toJSON() : null });
    };
    pc.ontrack = ({ track }) => {
      call.remote.addTrack(track);
      ui.audio.srcObject = call.remote;
      if (track.kind === 'video') {
        ui.remote.srcObject = call.remote;
        ui.root.classList.add('has-remote-video');
      }
      ui.audio.play?.().catch(() => {});
      ui.remote.play?.().catch(() => {});
      track.onunmute = () => ui.remote.play?.().catch(() => {});
    };
    pc.onnegotiationneeded = async () => {
      try {
        call.makingOffer = true;
        await pc.setLocalDescription();
        socket?.emit('call:offer', { callId: call.id, sdp: pc.localDescription.toJSON() });
      } catch (e) {
        console.warn('[call] oferta falhou', e);
      } finally {
        call.makingOffer = false;
      }
    };
    pc.onconnectionstatechange = () => onPcState(call);
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') kickIce('ice failed');
    };

    if (call.role === 'caller') {
      // quem liga adiciona as faixas → negotiationneeded → oferta
      call.local.getTracks().forEach((t) => pc.addTrack(t, call.local));
    }
    // quem recebe só anexa as faixas quando a oferta chegar (sem "glare" no começo)
    flushIce(call);
  }

  async function onDescription(desc) {
    const call = C;
    const pc = call?.pc;
    if (!pc || !desc) return;
    try {
      const collision = desc.type === 'offer' && (call.makingOffer || pc.signalingState !== 'stable');
      call.ignoreOffer = !call.polite && collision;
      if (call.ignoreOffer) return;
      await pc.setRemoteDescription(desc); // com colisão, o lado educado faz rollback sozinho
      if (desc.type === 'offer') {
        attachLocalTracks(call);
        await pc.setLocalDescription();
        socket?.emit('call:answer', { callId: call.id, sdp: pc.localDescription.toJSON() });
      }
      flushIce(call);
    } catch (e) {
      console.warn('[call] descrição falhou', e);
    }
  }

  // quem recebe: põe mic/câmera nos transceivers criados pela oferta
  function attachLocalTracks(call) {
    const pc = call.pc;
    for (const track of call.local?.getTracks() ?? []) {
      if (pc.getSenders().some((s) => s.track === track)) continue;
      const tr = pc.getTransceivers().find((t) => !t.stopped && t.receiver.track?.kind === track.kind && !t.sender.track);
      if (tr) {
        tr.sender.replaceTrack(track);
        tr.sender.setStreams?.(call.local);
        tr.direction = 'sendrecv';
      } else {
        pc.addTrack(track, call.local);
      }
    }
  }

  async function onCandidate(cand) {
    if (!C) return;
    C.pendingIce.push(cand);
    flushIce(C);
  }
  async function flushIce(call) {
    const pc = call.pc;
    if (!pc || !pc.remoteDescription) return;
    const list = call.pendingIce.splice(0);
    for (const c of list) {
      try {
        await pc.addIceCandidate(c || undefined);
      } catch (e) {
        if (!call.ignoreOffer) console.warn('[call] candidato ICE rejeitado', e?.message);
      }
    }
  }

  function onPcState(call) {
    if (C !== call) return;
    const st = call.pc.connectionState;
    if (st === 'connected') {
      clearTimeout(call.reconnectTimer);
      clearTimeout(call.restartTimer);
      call.reconnectTimer = call.restartTimer = null;
      if (!call.connectedAt) {
        call.connectedAt = Date.now();
        tones.connected();
      }
      setPhase('active');
      startTimer();
      lockScreen();
      sendMedia();
      if (call.kind === 'video') ui.remote.play?.().catch(() => {});
    } else if (st === 'disconnected') {
      enterReconnecting('reconectando…');
      // às vezes volta sozinho; se não voltar em 2,5 s, reinicia o ICE
      clearTimeout(call.restartTimer);
      call.restartTimer = setTimeout(() => C === call && call.pc?.connectionState !== 'connected' && kickIce('disconnected'), 2500);
    } else if (st === 'failed') {
      enterReconnecting('reconectando…');
      kickIce('failed');
    }
  }

  function enterReconnecting(msg) {
    if (!C || !['active', 'connecting', 'reconnecting'].includes(C.phase)) return;
    // mídia P2P ainda conectada: nada a mostrar (o servidor/outro socket volta sozinho)
    if (C.pc?.connectionState === 'connected') return;
    if (C.phase !== 'connecting') setPhase('reconnecting');
    setStatus(msg);
    if (!C.reconnectTimer) {
      const call = C;
      call.reconnectTimer = setTimeout(() => {
        if (C === call && call.pc?.connectionState !== 'connected') {
          emit('call:end', { callId: call.id });
          finish('a ligação caiu');
        }
      }, RECONNECT_GIVE_UP_MS);
    }
  }

  // ICE restart: só quem ligou puxa (evita os dois oferecendo juntos); o outro pede por evento
  function kickIce(why) {
    const call = C;
    const pc = call?.pc;
    if (!pc || pc.connectionState === 'closed' || pc.connectionState === 'connected') return;
    // quem recebe só puxa se falhou de vez; normalmente quem ligou (lado "impolite") reinicia
    if (call.role !== 'caller' && pc.connectionState !== 'failed') return;
    if (pc.signalingState === 'have-local-offer' && pc.localDescription) {
      // a oferta anterior pode ter se perdido com a queda do socket: manda de novo
      socket?.emit('call:offer', { callId: call.id, sdp: pc.localDescription.toJSON() });
    } else {
      console.info('[call] ICE restart:', why);
      call.iceRestarts = (call.iceRestarts || 0) + 1;
      pc.restartIce();
    }
  }

  function sendMedia() {
    if (!C || !socket?.connected) return;
    socket.emit('call:media', { callId: C.id, mic: C.mic, cam: C.cam });
  }

  // ───── controles ─────
  function toggleMic() {
    if (!C?.local) return;
    C.mic = !C.mic;
    C.local.getAudioTracks().forEach((t) => (t.enabled = C.mic));
    paintFlags();
    sendMedia();
  }
  function toggleCam() {
    if (!C?.local || C.kind !== 'video') return;
    const tracks = C.local.getVideoTracks();
    if (!tracks.length) return toast('Câmera indisponível');
    C.cam = !C.cam;
    tracks.forEach((t) => (t.enabled = C.cam));
    paintFlags();
    sendMedia();
  }
  async function flipCam() {
    if (!C?.local || C.kind !== 'video' || !C.cam) return;
    const old = C.local.getVideoTracks()[0];
    const facing = C.facing === 'user' ? 'environment' : 'user';
    try {
      // celular costuma não abrir duas câmeras juntas: solta a atual antes
      old?.stop();
      const s = await navigator.mediaDevices.getUserMedia({ video: { ...VIDEO_HD, facingMode: { exact: facing } } })
        .catch(() => navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } }));
      const track = s.getVideoTracks()[0];
      if (old) C.local.removeTrack(old);
      C.local.addTrack(track);
      const sender = C.pc?.getSenders().find((x) => x.track === old || x.track?.kind === 'video');
      if (sender) await sender.replaceTrack(track);
      C.facing = facing;
      showLocal();
    } catch {
      toast('Não deu para trocar de câmera');
      // tenta reabrir a anterior
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { ...VIDEO_HD, facingMode: C.facing } });
        const track = s.getVideoTracks()[0];
        if (old) C.local.removeTrack(old);
        C.local.addTrack(track);
        const sender = C.pc?.getSenders().find((x) => x.track?.kind === 'video' || x.track === old);
        if (sender) await sender.replaceTrack(track);
        showLocal();
      } catch { /* fica sem vídeo */ }
    }
  }
  async function toggleSpeaker() {
    if (!ui.audio.setSinkId) return;
    try {
      const outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
      if (outs.length < 2) return toast('Só tem uma saída de som aqui');
      const cur = outs.findIndex((d) => d.deviceId === (ui.audio.sinkId || 'default'));
      const next = outs[(cur + 1) % outs.length];
      await ui.audio.setSinkId(next.deviceId);
      ui.btn('speaker').classList.toggle('on', next.deviceId !== 'default');
      toast('🔊 ' + (next.label || 'saída de som trocada'));
    } catch {
      toast('Não deu para trocar a saída de som');
    }
  }
  async function refreshSpeakerBtn() {
    let show = false;
    try {
      if (ui.audio.setSinkId && navigator.mediaDevices?.enumerateDevices) {
        const outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
        show = outs.length > 1;
      }
    } catch { /* nada */ }
    ui.btn('speaker').hidden = !show;
  }

  function hangup() {
    if (!C) return;
    if (C.phase === 'incoming') return reject();
    if (C.phase === 'ended') return;
    const ev = C.role === 'caller' && C.phase === 'calling' ? 'call:cancel' : 'call:end';
    emit(ev, { callId: C.id });
    finish(ev === 'call:cancel' ? 'cancelada' : 'chamada encerrada');
  }

  // encerra localmente e mostra o resumo por 2,5 s
  function finish(msg, { tone = 'ended', quiet = false } = {}) {
    const call = C;
    if (!call) return;
    C = null;
    tones.stop();
    clearInterval(timerInt);
    clearTimeout(call.reconnectTimer);
    clearTimeout(call.restartTimer);
    try { call.pc?.close(); } catch { /* nada */ }
    call.local?.getTracks().forEach((t) => t.stop());
    call.remote?.getTracks().forEach((t) => t.stop());
    unlockScreen();
    ui.remote.srcObject = null;
    ui.audio.srcObject = null;
    ui.local.srcObject = null;
    ui.root.classList.remove('has-remote-video', 'has-local-video', 'remote-cam-off', 'local-cam-off');
    const dur = call.connectedAt ? fmt((Date.now() - call.connectedAt) / 1000) : '';
    ui.root.dataset.phase = 'ended';
    ui.status.textContent = dur ? `${msg} · ${dur}` : msg;
    ui.flags.innerHTML = '';
    stateCbs.forEach((cb) => { try { cb('ended'); } catch { /* nada */ } });
    if (!quiet) tone === 'busy' ? tones.busy() : tones.ended();
    lastEnded = { msg, duration: call.connectedAt ? Math.round((Date.now() - call.connectedAt) / 1000) : 0 };
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (C) return;
      ui.root.hidden = true;
      ui.root.dataset.phase = 'idle';
      stateCbs.forEach((cb) => { try { cb('idle'); } catch { /* nada */ } });
    }, quiet ? 900 : 2500);
  }
  let lastEnded = null;

  // botões
  ui.root.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    ({ accept, reject, end: hangup, mic: toggleMic, cam: toggleCam, flip: flipCam, speaker: toggleSpeaker })[act]?.();
  });
  // deslizar: ↑ atende, ↓ recusa
  (() => {
    let y0 = null;
    const knob = ui.knob;
    knob.addEventListener('pointerdown', (e) => { y0 = e.clientY; knob.setPointerCapture(e.pointerId); });
    knob.addEventListener('pointermove', (e) => {
      if (y0 == null) return;
      const dy = Math.max(-110, Math.min(110, e.clientY - y0));
      knob.style.transform = `translateY(${dy}px)`;
      knob.classList.toggle('go-up', dy < -70);
      knob.classList.toggle('go-down', dy > 70);
    });
    const up = (e) => {
      if (y0 == null) return;
      const dy = e.clientY - y0;
      y0 = null;
      knob.style.transform = '';
      knob.classList.remove('go-up', 'go-down');
      if (dy < -70) accept();
      else if (dy > 70) reject();
    };
    knob.addEventListener('pointerup', up);
    knob.addEventListener('pointercancel', () => { y0 = null; knob.style.transform = ''; });
  })();
  // Esc encerra (desktop)
  const onKey = (e) => { if (e.key === 'Escape' && C && C.phase !== 'incoming') hangup(); };
  window.addEventListener('keydown', onKey);
  // fechou a aba no meio: avisa o outro
  const onUnload = () => { if (C) hangup(); };
  window.addEventListener('pagehide', onUnload);

  refreshSpeakerBtn();
  navigator.mediaDevices?.addEventListener?.('devicechange', refreshSpeakerBtn);
  connect();

  return {
    startCall,
    onIncoming(cb) { incomingCbs.add(cb); return () => incomingCbs.delete(cb); },
    onState(cb) { stateCbs.add(cb); return () => stateCbs.delete(cb); },
    inCall: () => !!C,
    hangup,
    accept,
    reject,
    toggleMic,
    toggleCam,
    flipCam,
    setAvatar(url) {
      if (!url) return;
      ui.avatar.src = url;
      ui.bg.style.backgroundImage = `url("${url}")`;
    },
    destroy() {
      if (destroyed) return;
      hangup();
      destroyed = true;
      tones.destroy();
      clearTimeout(hideTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pagehide', onUnload);
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshSpeakerBtn);
      try { socket?.disconnect(); } catch { /* nada */ }
      ui.root.remove();
    },
    // para teste/diagnóstico
    _debug: () => ({ call: C, socket, lastEnded, phase: ui.root.dataset.phase, status: ui.status.textContent }),
  };
}
