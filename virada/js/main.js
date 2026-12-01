// VIRADA 2026 → 2027 — quem decide qual etapa aparece, pela hora de Brasília
// (do servidor). Etapas:
//   antes     → contagem até 31/12 23:00 + player das 5 músicas
//   historia  → 23:00–00:00, "nossa história de 2026" (stories)
//   espera    → acabou a história, relógio grande até a contagem
//   contagem  → 23:59:50 → 00:00, assume a tela em QUALQUER etapa
//   fogos     → 00:00, o show
//   depois    → "Feliz 2027", fogos de novo, vídeo, carta selada
// Abriu depois da meia-noite: vai direto pro "depois", com os fogos uma vez
// ("a virada foi assim:").

import { HORA_HISTORIA, HORA_VIRADA, HORA_CARTA, MUSICAS, PLAYLIST_ESPERA, MUSICA_VIRADA, VIDEO_VIRADA, NOSSA_VIRADA, CARTA_2027 } from './dados.js';
import { iniciarRelogio, agora, agoraCarta, partes, pad, modoTeste, ehLocal } from './relogio.js';
import * as audio from './audio.js';
import { criarCeu } from './ceu.js';
import { Fogos } from './fogos.js';
import { rodarShow, abrirFoto, preCarregarFotos, fogosAmbiente, limparTextos } from './show.js';

const $ = (id) => document.getElementById(id);
const INICIO_CONTAGEM = HORA_VIRADA - 10e3;
const LS_FOGOS_VISTOS = 'virada2027_fogos_vistos';
const reduzido = matchMedia('(prefers-reduced-motion: reduce)').matches;
const params = new URLSearchParams(location.search);

let etapa = 'portao';
let historia = null;
let showRodando = false;

const vibrar = (p) => { try { navigator.vibrate?.(p); } catch { /* sem vibração */ } };

// ------------------------------------------------------------ céu + motor de fogos
const ceu = criarCeu($('ceu-fixo'), $('ceu-vivo'), { reduzido });

let ultimosBooms = [];
const eng = new Fogos($('fogos'), {
  reduzido,
  aoExplodir(o) {
    if (o.tipo === 'estalo') { audio.estalinho({ x: o.x }); return; }
    // muitos booms no mesmo instante viram barulho: no máx. 4 a cada 150 ms
    const t = performance.now();
    ultimosBooms = ultimosBooms.filter((v) => t - v < 150);
    if (ultimosBooms.length < 4) {
      ultimosBooms.push(t);
      audio.boom(o);
    }
    if (o.tamanho > 0.9 && !reduzido) vibrar(35);
  },
  aoSubir(o) { if (Math.random() < 0.6) audio.subida(o); },
  aoFoto(x, y, R) { abrirFoto(x, y, R, { reduzido }); },
});

// ------------------------------------------------------------ telas
function mostrarTela(id) {
  document.querySelectorAll('.tela').forEach((t) => t.classList.toggle('ativa', t.id === id));
}

// ------------------------------------------------------------ portão
function etapaPeloRelogio(t = agora()) {
  if (modoTeste === 'fogos') return 'fogos';
  if (t < HORA_HISTORIA) return 'antes';
  if (t < INICIO_CONTAGEM) return 'historia';
  if (t < HORA_VIRADA) return 'contagem';
  return 'depois';
}

function textoPortao() {
  const e = etapaPeloRelogio();
  const [tit, sub, btn] = {
    antes: ['a virada', '2026 → 2027', 'entrar 💛'],
    historia: ['começou 💛', 'nossa história de 2026 tá te esperando', 'ver nossa história'],
    contagem: ['é agora!', '2027 tá chegando', 'entrar 💛'],
    fogos: ['é meia-noite!', 'feliz 2027', 'ver os fogos 🎆'],
    depois: ['Feliz 2027', 'a virada foi assim…', 'ver 🎆'],
  }[e];
  $('portao-titulo').textContent = tit;
  $('portao-sub').textContent = sub;
  $('portao-entrar').textContent = btn;
}

// qualquer toque destrava o áudio (navegador exige gesto)
// no celular só vale como gesto quando o dedo solta (touchend/click); pointerdown é pro mouse
['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach((ev) =>
  document.addEventListener(ev, () => audio.destravar(), { passive: true }));

$('portao-entrar').addEventListener('click', () => {
  audio.destravar();
  entrar(etapaPeloRelogio());
});

function entrar(e) {
  if (e === 'antes') irAntes();
  else if (e === 'historia') irHistoria();
  else if (e === 'contagem') iniciarContagem();
  else if (e === 'fogos') iniciarFogos({ aoVivo: true });
  else {
    let visto = false;
    try { visto = !!localStorage.getItem(LS_FOGOS_VISTOS); } catch { /* nada */ }
    if (!visto || modoTeste === 'depois') iniciarFogos({ aoVivo: false, rotulo: 'a virada foi assim:' });
    else mostrarDepois(false);
  }
}

// ------------------------------------------------------------ 1. antes
let playlistIdx = 0;
function tocarPlaylist(i) {
  playlistIdx = (i + PLAYLIST_ESPERA.length) % PLAYLIST_ESPERA.length;
  audio.tocarMusica(PLAYLIST_ESPERA[playlistIdx], { fade: 900, aoAcabar: () => tocarPlaylist(playlistIdx + 1) });
}

function irAntes() {
  etapa = 'antes';
  mostrarTela('tela-antes');
  tocarPlaylist(0);
}

audio.aoMudarMusica((s) => {
  $('player-titulo').textContent = s.titulo || MUSICAS[PLAYLIST_ESPERA[playlistIdx]].titulo;
  $('player-tocar').textContent = s.tocando ? '⏸' : '▶';
  $('player-tocar').setAttribute('aria-label', s.tocando ? 'pausar' : 'tocar');
  $('player').classList.toggle('tocando', s.tocando);
});
$('player-tocar').addEventListener('click', () => {
  if (audio.musicaTocando()) audio.pausarMusica();
  else if (audio.estadoMusica().id) audio.retomarMusica();
  else tocarPlaylist(playlistIdx);
});
$('player-prox').addEventListener('click', () => tocarPlaylist(playlistIdx + 1));

// ------------------------------------------------------------ 2. história
async function irHistoria() {
  etapa = 'historia';
  mostrarTela('tela-historia');
  ceu.pausar();
  if (historia) { historia.reiniciar(); return; }
  const { iniciarHistoria } = await import('./historia.js');
  historia = iniciarHistoria($('tela-historia'), { aoFim: irEspera });
}

function irEspera() {
  if (etapa === 'contagem' || etapa === 'fogos') return;
  etapa = 'espera';
  historia?.parar();
  mostrarTela('tela-espera');
  ceu.retomar();
}
$('es-rever').addEventListener('click', () => irHistoria());
// o toque aqui é o gesto que o celular exige pra liberar o som; já começa a música
$('es-som').addEventListener('click', () => {
  audio.destravar();
  if (!audio.estadoMusica().id) tocarPlaylist(PLAYLIST_ESPERA.indexOf(MUSICA_VIRADA.id));
});

// ------------------------------------------------------------ 3. contagem final
let contagemRaf = 0;
function iniciarContagem() {
  if (etapa === 'contagem' || etapa === 'fogos' || etapa === 'depois') return;
  etapa = 'contagem';
  $('tela-portao').classList.remove('ativa');
  historia?.parar();
  preCarregarFotos();
  audio.volumeMusica(0.22, 1200);
  audio.preCarregarMusica(MUSICA_VIRADA.id);

  const box = $('contagem');
  const num = $('ct-num');
  const onda = $('ct-onda');
  box.hidden = false;
  box.classList.remove('saindo');
  num.textContent = '';
  let ultimo = null;
  let riserFeito = false;

  const passo = () => {
    const falta = HORA_VIRADA - agora();
    // riser agendado pro pico cair em 00:00 (assim que o áudio estiver destravado)
    if (!riserFeito && audio.audioPronto()) { riserFeito = true; audio.riserAte(falta); }
    if (falta <= 0) {
      vibrar([120, 60, 260]);
      box.classList.remove('tremendo');
      box.classList.add('saindo');
      setTimeout(() => { box.hidden = true; }, 500);
      iniciarFogos({ aoVivo: true });
      return;
    }
    const n = Math.ceil(falta / 1000);
    if (n !== ultimo && n <= 10) {
      ultimo = n;
      num.textContent = n;
      num.className = `ct-num ${n <= 3 ? 'fervendo' : n <= 6 ? 'quente' : ''}`;
      void num.offsetWidth; // reinicia o pulso
      num.classList.add('pulso');
      onda.classList.remove('vai'); void onda.offsetWidth; onda.classList.add('vai');
      $('ct-sup').textContent = n <= 3 ? 'é agora…' : '2026 tá acabando…';
      box.classList.toggle('tremendo', n <= 3 && !reduzido);
      vibrar(n <= 3 ? 90 : 45);
      audio.batida(n <= 3);
    }
    contagemRaf = requestAnimationFrame(passo);
  };
  contagemRaf = requestAnimationFrame(passo);
}

// ------------------------------------------------------------ 4. fogos
function iniciarFogos({ aoVivo = true, rotulo = '', comVideo = true } = {}) {
  etapa = 'fogos';
  showRodando = true;
  document.body.classList.add('show');
  $('tela-portao').classList.remove('ativa');
  mostrarTela(null);
  ceu.pausar();
  historia?.parar();
  audio.pararRiser();
  audio.volumeMusica(1, 300);
  audio.tocarMusica(MUSICA_VIRADA.id, { fade: aoVivo ? 250 : 1200, inicio: MUSICA_VIRADA.inicio, aoAcabar: depoisAcabarMusica });
  try { localStorage.setItem(LS_FOGOS_VISTOS, String(Date.now())); } catch { /* nada */ }
  // depois do show (meia-noite ao vivo ou "a virada foi assim:"): "Nossa virada" em tela cheia → Feliz 2027
  const fim = () => (comVideo ? verNossaViradaTelaCheia(() => mostrarDepois(true)) : mostrarDepois(true));
  rodarShow(eng, { reduzido, rotulo, aoFim: fim });
}

// vídeo "Nossa virada" cobrindo a tela; ✕ ou o fim do vídeo levam pro "depois".
// O mudo global (../js/som.js) vale aqui; se o navegador barrar o play com som, aparece "▶ assistir".
function verNossaViradaTelaCheia(depois) {
  if (!NOSSA_VIRADA?.video) { depois(); return; }
  showRodando = false;
  document.body.classList.remove('show');
  limparTextos();
  const tela = document.createElement('div');
  tela.id = 'nv-tela';
  Object.assign(tela.style, { position: 'fixed', inset: '0', zIndex: '40', background: '#07040f', opacity: '0', transition: 'opacity 0.6s ease', overflow: 'hidden' });
  // capa desfocada no lugar das "barras" quando a tela não é 9:16
  const fundo = document.createElement('div');
  Object.assign(fundo.style, { position: 'absolute', inset: '-60px', background: `#07040f url("${NOSSA_VIRADA.capa}") center / cover no-repeat`, filter: 'blur(30px) brightness(0.5)' });
  const v = document.createElement('video');
  v.id = 'nv-tela-video';
  v.src = NOSSA_VIRADA.video;
  v.playsInline = true;
  v.preload = 'auto';
  const ar = innerWidth / innerHeight, vr = 9 / 16;
  const corte = 1 - Math.min(ar, vr) / Math.max(ar, vr); // quanto o "cover" cortaria
  Object.assign(v.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: corte <= 0.07 ? 'cover' : 'contain', background: 'transparent' });
  const fechar = document.createElement('button');
  fechar.type = 'button';
  fechar.textContent = '✕';
  fechar.setAttribute('aria-label', 'fechar o vídeo');
  Object.assign(fechar.style, { position: 'absolute', top: 'calc(14px + env(safe-area-inset-top))', right: '14px', width: '40px', height: '40px', borderRadius: '50%',
    border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(0,0,0,0.35)', color: 'rgba(255,255,255,0.85)', font: '18px/1 sans-serif', cursor: 'pointer', zIndex: '2' });
  const assistir = document.createElement('button');
  assistir.type = 'button';
  assistir.className = 'btn btn-grande';
  assistir.textContent = '▶ assistir';
  assistir.hidden = true;
  Object.assign(assistir.style, { position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', zIndex: '2' });
  tela.append(fundo, v, fechar, assistir);
  document.body.append(tela);
  requestAnimationFrame(() => { tela.style.opacity = '1'; });

  let acabou = false;
  const fim = () => {
    if (acabou) return;
    acabou = true;
    v.pause();
    tela.style.opacity = '0';
    setTimeout(() => tela.remove(), 650);
    audio.retomarMusica(900);
    depois();
  };
  v.addEventListener('play', () => { assistir.hidden = true; audio.pausarMusica(400); });
  v.addEventListener('ended', fim);
  v.addEventListener('error', fim); // sem vídeo: segue pro "depois"
  fechar.addEventListener('click', fim);
  assistir.addEventListener('click', () => { v.play().catch(() => {}); });
  v.play().catch((e) => { if (!acabou && e?.name !== 'AbortError') assistir.hidden = false; });
}

function depoisAcabarMusica() {
  // depois da música da virada, segue a playlist do casal
  const i = PLAYLIST_ESPERA.indexOf(MUSICA_VIRADA.id);
  tocarPlaylist(i + 1);
}

// toque solta fogos onde tocar (durante o show e no céu do "depois")
$('fogos').addEventListener('pointerdown', (e) => { if (showRodando) eng.toque(e.clientX, e.clientY); });

// ------------------------------------------------------------ 5. depois
let cartaTimer = 0;
let videoChecado = false;
function mostrarDepois(vindoDoShow) {
  etapa = 'depois';
  showRodando = false;
  document.body.classList.remove('show');
  limparTextos();
  mostrarTela('tela-depois');
  ceu.retomar();
  if (vindoDoShow && !reduzido) fogosAmbiente(eng, 30);
  if (!audio.estadoMusica().id) tocarPlaylist(PLAYLIST_ESPERA.indexOf(MUSICA_VIRADA.id));
  checarVideo();
  montarBotaoApp();
  clearInterval(cartaTimer);
  atualizarCarta();
  cartaTimer = setInterval(atualizarCarta, 1000);
}

// (o botão "ver os fogos de novo" saiu da tela; fica o handler caso volte)
$('dp-fogos')?.addEventListener('click', () => {
  clearInterval(cartaTimer);
  $('dp-video').pause();
  document.getElementById('dp-nossa-video')?.pause();
  iniciarFogos({ aoVivo: false, comVideo: false });
});

// toque no "céu" do depois (fora dos cartões) solta fogos
$('tela-depois').addEventListener('pointerdown', (e) => {
  if (e.target.closest('.card, .btn, video')) return;
  eng.toque(e.clientX, e.clientY);
});

async function checarVideo() {
  if (videoChecado || !VIDEO_VIRADA) return;
  videoChecado = true;
  try {
    const r = await fetch(VIDEO_VIRADA, { method: 'HEAD', cache: 'no-store' });
    const tipo = r.headers.get('content-type') || '';
    if (!r.ok || tipo.includes('text/html')) return; // não existe (ou o servidor devolveu a página)
    const v = $('dp-video');
    v.src = VIDEO_VIRADA;
    $('dp-video-card').hidden = false;
    v.addEventListener('play', () => audio.pausarMusica(400));
  } catch { /* sem vídeo, sem etapa */ }
}

// cartão "🎬 Nossa virada": o vídeo animado do nosso ano (o mudo global de ../js/som.js vale pra ele)
function montarNossaVirada() {
  if (!NOSSA_VIRADA?.video || $('dp-nossa')) return;
  const card = document.createElement('div');
  card.className = 'card';
  card.id = 'dp-nossa';
  const rot = document.createElement('p');
  rot.className = 'card-rot';
  rot.textContent = '🎬 Nossa virada';
  const v = document.createElement('video');
  v.id = 'dp-nossa-video';
  v.controls = true;
  v.playsInline = true;
  v.preload = 'none';
  if (NOSSA_VIRADA.capa) v.poster = NOSSA_VIRADA.capa;
  v.src = NOSSA_VIRADA.video;
  v.addEventListener('play', () => audio.pausarMusica(400));
  v.addEventListener('error', () => card.remove()); // arquivo sumiu: some o cartão, sem erro na tela
  card.append(rot, v);
  $('dp-video-card').before(card);
}

// botão de volta pro app, já na conversa (?site=1 = o site não manda de novo pra virada)
function montarBotaoApp() {
  if ($('dp-app')) return;
  const a = document.createElement('a');
  a.id = 'dp-app';
  a.className = 'btn btn-grande';
  a.href = '../?site=1&aba=conversa';
  a.textContent = 'abrir o nosso app 💛';
  a.style.textDecoration = 'none';
  a.addEventListener('click', () => { document.getElementById('dp-nossa-video')?.pause(); });
  // logo abaixo do "mais um ano inteirinho pra gente"
  document.querySelector('#tela-depois .depois-sub').after(a);
}

function atualizarCarta() {
  const falta = HORA_CARTA - agoraCarta();
  if (falta <= 0) {
    $('carta-selo').textContent = '💌';
    $('carta-quando').textContent = 'chegou a hora 💛';
    $('carta-falta').textContent = 'pode abrir';
    $('carta-abrir').hidden = false;
    clearInterval(cartaTimer);
    return;
  }
  const p = partes(falta);
  $('carta-falta').textContent = `abre em ${p.dias}d ${pad(p.horas)}h ${pad(p.min)}m ${pad(p.seg)}s`;
}

$('carta-abrir').addEventListener('click', () => {
  if (HORA_CARTA - agoraCarta() > 0) return;
  $('carta-titulo').textContent = CARTA_2027.titulo;
  $('carta-texto').innerHTML = '';
  CARTA_2027.texto.split(/\n\s*\n/).forEach((par) => {
    const p = document.createElement('p');
    p.textContent = par.trim();
    $('carta-texto').appendChild(p);
  });
  $('carta-ass').textContent = CARTA_2027.assinatura;
  $('carta').showModal();
});
$('carta-fechar').addEventListener('click', () => $('carta').close());

// ------------------------------------------------------------ relógio central
function tick() {
  const t = agora();
  // a partir das 23h não tem portão: cai direto na contagem regressiva
  // (e depois da meia-noite, direto nos fogos), sem pedir nada
  if (etapa === 'portao' && t >= HORA_HISTORIA && modoTeste !== 'fogos') {
    if (t < INICIO_CONTAGEM) irEspera();
    else entrar(etapaPeloRelogio(t));
  }
  if (etapa === 'portao') textoPortao();

  // a contagem final assume a tela em qualquer etapa anterior
  if (['portao', 'antes', 'historia', 'espera'].includes(etapa) && t >= INICIO_CONTAGEM) {
    if (t < HORA_VIRADA || etapa !== 'portao') iniciarContagem();
    return;
  }
  if (etapa === 'antes' && t >= HORA_HISTORIA) { irEspera(); return; }
  if (etapa === 'espera') $('es-som').hidden = audio.audioPronto();

  if (etapa === 'antes') {
    const p = partes(HORA_HISTORIA - t);
    $('a-d').textContent = pad(p.dias);
    $('a-h').textContent = pad(p.horas);
    $('a-m').textContent = pad(p.min);
    $('a-s').textContent = pad(p.seg);
  } else if (etapa === 'historia' || etapa === 'espera') {
    const p = partes(HORA_VIRADA - t);
    const txt = p.horas ? `${p.horas}:${pad(p.min)}:${pad(p.seg)}` : `${pad(p.min)}:${pad(p.seg)}`;
    $('hs-falta').textContent = txt;
    $('es-falta').textContent = txt;
  }
}

// ------------------------------------------------------------ FPS (teste)
function mostrarFps() {
  const el = $('fps');
  el.hidden = false;
  setInterval(() => {
    const s = eng.stats;
    el.textContent = `fps ${s.fps} (mín ${s.fpsMin === 999 ? '-' : s.fpsMin})\npart ${s.particulas}\nqual ${s.qualidade} dpr ${s.dpr}`;
  }, 500);
}

// ------------------------------------------------------------ boot
(async () => {
  await iniciarRelogio();
  textoPortao();
  tick();
  setInterval(tick, 200);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  if (ehLocal) {
    window.__virada = { eng, etapa: () => etapa, agora, historia: () => historia };
    if (params.get('fps')) mostrarFps();
  }
})();
