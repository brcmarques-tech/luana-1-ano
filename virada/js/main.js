// VIRADA 2026 → 2027 — quem decide qual etapa aparece, pela hora de Brasília
// (do servidor). Etapas:
//   antes     → contagem até 31/12 23:00 + player das 5 músicas
//   espera    → 23:00–00:00, relógio grande, "ligar o som", "ver nossa história";
//               baixa tudo da meia-noite pro celular (guardar.js) e mantém a tela acesa
//   historia  → os stories de 2026 (aberto pela espera)
//   contagem  → 23:59:50 → 00:00, assume a tela em QUALQUER etapa
//   fogos     → 00:00, o show (sozinho)
//   video     → "Nossa virada" cobrindo a tela (mudo + "tocar com som" se ninguém tocou)
//   depois    → "Feliz 2027", abrir o nosso app, carta
// Tela apagada perto da meia-noite: ao voltar, os fogos começam do início.
// Abriu depois da meia-noite: até 3 min, fogos sozinhos; depois disso, o portão
// "ver a nossa virada" (ou já o vídeo/"Feliz 2027", se viu os fogos).

import { HORA_HISTORIA, HORA_VIRADA, HORA_CARTA, MUSICAS, PLAYLIST_ESPERA, MUSICA_VIRADA, VIDEO_VIRADA, NOSSA_VIRADA } from './dados.js';
import { iniciarRelogio, ressincronizar, agora, agoraCarta, partes, pad, modoTeste, ehLocal, previa } from './relogio.js';
import * as audio from './audio.js';
import { mudo } from '../../js/som.js';
import { registrarSW, guardarTudo } from './guardar.js';
import { criarCeu } from './ceu.js';
import { Fogos } from './fogos.js';
import { rodarShow, abrirFoto, preCarregarFotos, fogosAmbiente, limparTextos } from './show.js';

const $ = (id) => document.getElementById(id);
const INICIO_CONTAGEM = HORA_VIRADA - 10e3;
const LS_FOGOS_VISTOS = 'virada2027_fogos_vistos';
const LS_VIDEO_VISTO = 'virada2027_video_visto';
// abriu (ou voltou pra página) depois da meia-noite: até aqui os fogos começam
// sozinhos, "ao vivo"; depois disso, quem abre do zero vê o portão "ver a nossa
// virada" — o toque libera o som, e a virada repetida fica com som (sem toque
// em 15 s, começa sozinha mesmo assim).
const JANELA_AO_VIVO = 3 * 60e3;
const lsTem = (k) => { try { return !!localStorage.getItem(k); } catch { return false; } };
const lsMarca = (k) => { try { localStorage.setItem(k, String(Date.now())); } catch { /* nada */ } };
const reduzido = matchMedia('(prefers-reduced-motion: reduce)').matches;
const params = new URLSearchParams(location.search);

let etapa = 'portao';
let portaoDesde = 0; // quando o portão do "depois" apareceu (sem toque em 15 s, os fogos começam sozinhos)
let historia = null;
let showRodando = false;

// sem nenhum toque na página o Chrome bloqueia (e reclama no console): só vibra depois do 1º toque
const vibrar = (p) => {
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  try { navigator.vibrate?.(p); } catch { /* sem vibração */ }
};

// ------------------------------------------------------------ tela acesa (Wake Lock)
// Da espera até o fim do vídeo a tela não apaga sozinha. O navegador solta o
// pedido quando a aba some; ao voltar, pede de novo (visibilitychange).
let telaAcesa = null;
let querTelaAcesa = false;
async function manterTelaAcesa(sim = true) {
  querTelaAcesa = sim;
  if (!sim) { const w = telaAcesa; telaAcesa = null; w?.release?.().catch(() => {}); return; }
  if (!('wakeLock' in navigator) || document.hidden || (telaAcesa && !telaAcesa.released)) return;
  try {
    telaAcesa = await navigator.wakeLock.request('screen');
    telaAcesa.addEventListener?.('release', () => { telaAcesa = null; });
  } catch { /* economia de bateria ou navegador sem suporte: segue sem */ }
}

// ------------------------------------------------------------ guardar a meia-noite no celular
let guardado = false;
let proxGuardar = 0;
function guardarMeiaNoite() {
  if (guardado || Date.now() < proxGuardar) return;
  proxGuardar = Date.now() + 60e3; // tenta de novo a cada minuto até completar
  guardarTudo().then((ok) => {
    if (!ok) return;
    guardado = true;
    $('es-pronto').hidden = false;
  }).catch(() => {});
}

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
    // o "2027" e o B ♥ L (tipo 'texto') sempre têm som; o limite vale pros outros
    if (o.tipo === 'texto' || ultimosBooms.length < 4) {
      ultimosBooms.push(t);
      audio.boom(o);
    }
    if (o.tamanho > 0.9 && !reduzido) vibrar(35);
  },
  aoSubir(o) { if (Math.random() < 0.6) audio.subida(o); },
  aoFoto(x, y, R) { abrirFoto(x, y, R, { reduzido }); },
});

// ------------------------------------------------------------ telas
// a tela que sai some de vez (display:none) depois do fade: nada de "fantasma"
// translúcido atrás da próxima; a que entra volta pro layout antes do fade começar
const someTimers = new Map();
function mostrarTela(id) {
  document.querySelectorAll('.tela').forEach((t) => {
    clearTimeout(someTimers.get(t));
    if (t.id === id) {
      if (t.style.display === 'none') { t.style.display = ''; void t.offsetWidth; }
      t.classList.add('ativa');
    } else if (t.classList.contains('ativa') || t.style.display !== 'none') {
      t.classList.remove('ativa');
      someTimers.set(t, setTimeout(() => { if (!t.classList.contains('ativa')) t.style.display = 'none'; }, 950));
    }
  });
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
    depois: ['Feliz 2027', 'a virada foi assim…', 'ver a nossa virada 🎆'],
  }[e];
  $('portao-titulo').textContent = tit;
  $('portao-sub').textContent = sub;
  $('portao-entrar').textContent = btn;
}

// qualquer toque destrava o áudio (navegador exige gesto)
// no celular só vale como gesto quando o dedo solta (touchend/click); pointerdown é pro mouse
['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach((ev) =>
  document.addEventListener(ev, () => {
    // sem ativação de verdade (ex.: pointerdown do dedo), criar o AudioContext só gera aviso no console
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    audio.destravar();
    liberarVideo();
  }, { passive: true }));

// iPhone: um <video> só começa COM SOM sozinho (no fim dos fogos) se ele mesmo já passou por
// um load() dentro de um toque. Então o elemento do "Nossa virada" nasce aqui, vazio, no
// primeiro toque da noite, e é ele que o fim do show usa. Sem toque nenhum (ou se o iPhone
// não aceitar), nada muda: o vídeo entra mudo com o botão "🔊 tocar com som".
let videoLiberado = null;
function liberarVideo() {
  if (!NOSSA_VIRADA?.video || document.getElementById('nv-tela')) return;
  if (!videoLiberado) { videoLiberado = document.createElement('video'); videoLiberado.playsInline = true; }
  try { videoLiberado.load(); } catch { /* segue */ }
}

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
    // já viu os fogos: o vídeo (se ainda não viu até o fim) e o "Feliz 2027"
    if (!lsTem(LS_FOGOS_VISTOS)) iniciarFogos({ aoVivo: false, rotulo: 'a virada foi assim:' });
    else if (!lsTem(LS_VIDEO_VISTO)) { etapa = 'video'; mostrarTela(null); verNossaViradaTelaCheia(() => mostrarDepois(true)); }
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
  if (agora() >= HORA_HISTORIA) manterTelaAcesa(true);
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
  manterTelaAcesa(true);
  guardarMeiaNoite();
}
$('es-rever').addEventListener('click', () => irHistoria());
// som ainda preso (recarregou sem tocar): o 1º toque em QUALQUER lugar da espera
// libera o som e já começa a música (o aviso do rodapé some sozinho)
$('tela-espera').addEventListener('click', () => {
  audio.destravar();
  if (etapa === 'espera' && !audio.estadoMusica().id) tocarPlaylist(PLAYLIST_ESPERA.indexOf(MUSICA_VIRADA.id));
});

// ------------------------------------------------------------ 3. contagem final
let contagemRaf = 0;
function iniciarContagem() {
  if (['contagem', 'fogos', 'video', 'depois'].includes(etapa)) return;
  manterTelaAcesa(true);
  // voltou do bloqueio já depois da meia-noite: direto nos fogos (sem piscar a contagem).
  // Muito depois (mais que a janela "ao vivo"), com o rótulo "a virada foi assim:"
  const passou = agora() - HORA_VIRADA;
  if (passou >= 0) {
    $('contagem').hidden = true;
    iniciarFogos({ aoVivo: true, rotulo: passou > JANELA_AO_VIVO ? 'a virada foi assim:' : '' });
    return;
  }
  etapa = 'contagem';
  historia?.parar();
  // a tela de trás (espera, história, portão) some: o fundo da contagem é translúcido e o
  // relógio parado da espera aparecia como fantasma atrás do número
  mostrarTela(null);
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
      iniciarFogos({ aoVivo: true, rotulo: -falta > JANELA_AO_VIVO ? 'a virada foi assim:' : '' });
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
  manterTelaAcesa(true);
  document.body.classList.add('show');
  if ($('tela-portao').classList.contains('ativa')) mostrarTela(document.querySelector('.tela.ativa:not(#tela-portao)')?.id || null);
  mostrarTela(null);
  ceu.pausar();
  historia?.parar();
  audio.pararRiser();
  audio.volumeMusica(1, 300);
  audio.tocarMusica(MUSICA_VIRADA.id, { fade: aoVivo ? 250 : 1200, inicio: MUSICA_VIRADA.inicio, aoAcabar: depoisAcabarMusica });
  // depois do show (meia-noite ao vivo ou "a virada foi assim:"): "Nossa virada" em tela cheia → Feliz 2027
  const fim = () => (comVideo ? verNossaViradaTelaCheia(() => mostrarDepois(true)) : mostrarDepois(true));
  // "visto" só no fim do show: se a página recarregar no meio, os fogos recomeçam
  rodarShow(eng, { reduzido, rotulo, aoFim: () => { lsMarca(LS_FOGOS_VISTOS); fim(); } });
}

// vídeo "Nossa virada" cobrindo a tela; ✕ ou o fim do vídeo levam pro "depois".
// Nada aqui pode ficar parado esperando um toque:
//  - tenta tocar com som; se o navegador barrar (ninguém tocou na tela a noite
//    toda), toca MUDO e mostra "🔊 tocar com som" (o toque liga o som e, se ainda
//    estiver no comecinho, recomeça do início);
//  - tela cheia de verdade só com gesto: tenta na hora (se houver gesto recente)
//    e no toque do botão; sem isso, o próprio vídeo já cobre a tela (position fixed);
//  - vídeo que não anda (sem rede e sem cópia guardada) segue pro "depois".
// O mudo global (../js/som.js) vale aqui: com o app no mudo, sem botão de som.
function verNossaViradaTelaCheia(depois) {
  if (!NOSSA_VIRADA?.video) { depois(); return; }
  etapa = 'video';
  manterTelaAcesa(true);
  showRodando = false;
  document.body.classList.remove('show');
  limparTextos();
  audio.descartarPendente(); // a música que esperava um toque não atropela o vídeo
  const tela = document.createElement('div');
  tela.id = 'nv-tela';
  Object.assign(tela.style, { position: 'fixed', inset: '0', zIndex: '40', background: '#07040f', opacity: '0', transition: 'opacity 0.6s ease', overflow: 'hidden' });
  // capa desfocada no lugar das "barras" quando a tela não tem o formato do vídeo
  const fundo = document.createElement('div');
  Object.assign(fundo.style, { position: 'absolute', inset: '-60px', background: `#07040f url("${NOSSA_VIRADA.capa}") center / cover no-repeat`, filter: 'blur(30px) brightness(0.5)' });
  const v = videoLiberado || document.createElement('video');
  videoLiberado = null;
  v.id = 'nv-tela-video';
  v.src = NOSSA_VIRADA.video;
  v.playsInline = true;
  v.preload = 'auto';
  if (NOSSA_VIRADA.capa) v.poster = NOSSA_VIRADA.capa;
  Object.assign(v.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'contain', background: 'transparent' });
  // cover só quando cortaria quase nada (até 7%); senão contain + fundo desfocado (9:16 ou 16:9, em pé ou deitado)
  const enquadrar = () => {
    const vr = v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 9 / 16;
    const ar = innerWidth / innerHeight;
    const corte = 1 - Math.min(ar, vr) / Math.max(ar, vr);
    v.style.objectFit = corte <= 0.07 ? 'cover' : 'contain';
  };
  enquadrar();
  v.addEventListener('loadedmetadata', enquadrar);
  addEventListener('resize', enquadrar);

  const botao = (txt, rot, estilo) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = txt;
    if (rot) b.setAttribute('aria-label', rot);
    Object.assign(b.style, { position: 'absolute', zIndex: '2', ...estilo });
    return b;
  };
  // sair: discreto, mas sempre lá
  const fechar = botao('✕', 'fechar o vídeo', { top: 'calc(14px + env(safe-area-inset-top))', right: '14px', width: '44px', height: '44px', borderRadius: '50%',
    border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(0,0,0,0.35)', color: 'rgba(255,255,255,0.85)', font: '18px/1 sans-serif', cursor: 'pointer' });
  const comSom = botao('🔊 tocar com som', null, { left: '50%', bottom: 'calc(48px + env(safe-area-inset-bottom))', transform: 'translateX(-50%)', whiteSpace: 'nowrap' });
  comSom.className = 'btn btn-grande';
  comSom.hidden = true;
  const assistir = botao('▶ assistir', null, { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' });
  assistir.className = 'btn btn-grande';
  assistir.hidden = true;
  tela.append(fundo, v, fechar, comSom, assistir);
  document.body.append(tela);
  requestAnimationFrame(() => { tela.style.opacity = '1'; });

  const telaCheia = () => {
    const el = document.documentElement;
    if (document.fullscreenElement || !el.requestFullscreen) return;
    if (navigator.userActivation && !navigator.userActivation.isActive) return; // sem gesto: nem tenta (falharia)
    el.requestFullscreen({ navigationUI: 'hide' }).catch(() => { /* o vídeo já cobre a tela */ });
  };

  let acabou = false;
  let vigia = 0;
  // visto = false: o vídeo não chegou a passar (rede travou, arquivo falhou) — não marca como
  // visto, então na próxima vez que ela abrir a virada ele aparece de novo
  const fim = (visto = true) => {
    if (acabou) return;
    acabou = true;
    clearInterval(vigia);
    removeEventListener('resize', enquadrar);
    document.removeEventListener('visibilitychange', aoVoltar);
    if (visto !== false) lsMarca(LS_VIDEO_VISTO);
    v.pause();
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    tela.style.opacity = '0';
    setTimeout(() => { tela.remove(); v.removeAttribute('src'); v.load(); }, 650);
    // a música da virada volta (ou começa no primeiro toque, se o som ainda não foi liberado)
    if (!audio.retomarMusica(900)) audio.tocarMusica(MUSICA_VIRADA.id, { fade: 1200, aoAcabar: depoisAcabarMusica });
    depois();
  };
  const tocarMudo = () => {
    v.muted = true;
    v.play().then(() => { if (!mudo()) comSom.hidden = false; })
      .catch((e) => { if (!acabou && e?.name !== 'AbortError') assistir.hidden = false; });
  };
  v.addEventListener('play', () => { assistir.hidden = true; audio.pausarMusica(400); });
  v.addEventListener('ended', () => fim(true));
  v.addEventListener('error', () => fim(false)); // sem vídeo: segue pro "depois"
  fechar.addEventListener('click', () => fim(true));
  comSom.addEventListener('click', () => {
    comSom.hidden = true;
    audio.pausarMusica(200);
    v.muted = false;
    if (v.currentTime < 15) v.currentTime = 0; // perdeu só o comecinho: recomeça, agora com som
    v.play().catch(() => {});
    telaCheia();
  });
  assistir.addEventListener('click', () => { v.play().catch(() => {}); telaCheia(); });
  // sem gesto nenhum: com som falha → mudo. Com o app no mudo, já vai mudo direto.
  if (mudo()) tocarMudo();
  else v.play().catch((e) => { if (!acabou && e?.name === 'NotAllowedError') tocarMudo(); else if (!acabou && e?.name !== 'AbortError') assistir.hidden = false; });
  telaCheia();

  // celular bloqueou no meio: o navegador pausa o vídeo; ao voltar, continua
  function aoVoltar() { if (!document.hidden && !acabou && v.paused && !v.ended && assistir.hidden) v.play().catch(() => {}); }
  document.addEventListener('visibilitychange', aoVoltar);

  // vigia: vídeo que não anda por 15 s (rede caiu sem cópia guardada) ou
  // "▶ assistir" ignorado por 20 s → segue pro "Feliz 2027"
  // Rede lenta não é rede caída: enquanto o vídeo ainda está BAIXANDO (o trecho
  // carregado cresce), espera — só desiste se nem a imagem nem o download andam.
  let ultimoT = -1, ultimoBuf = -1, parado = 0;
  vigia = setInterval(() => {
    if (document.hidden) return;
    let buf = 0;
    try { if (v.buffered.length) buf = v.buffered.end(v.buffered.length - 1); } catch { /* sem dados ainda */ }
    const andando = v.currentTime !== ultimoT || (assistir.hidden && buf > ultimoBuf + 0.05);
    ultimoT = v.currentTime;
    ultimoBuf = buf;
    if (andando || (v.paused && assistir.hidden)) { parado = 0; return; }
    parado += 1;
    if (parado >= (assistir.hidden ? 15 : 20)) fim(false);
  }, 1000);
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
  manterTelaAcesa(false); // acabou a parte "ao vivo": a tela pode apagar normal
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
  // teste com relógio falso (só localhost): o site também precisa achar que já é 2027
  const relogioFalso = ehLocal && (modoTeste || params.get('agora'));
  // prévia do Bruno: o app abre pela prévia, com a apresentação de novo (mesmo se já viu)
  a.href = relogioFalso ? '../?site=1&aba=conversa&lancamento=ja' : previa ? '../?site=1&aba=conversa&apresenta=1' : '../?site=1&aba=conversa';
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

// a carta vem da API (GET /virada/carta), que só entrega depois da meia-noite pela
// hora do SERVIDOR; aberta uma vez, fica guardada no aparelho (abre sem rede depois)
const LS_CARTA = 'virada2027_carta';
const API_CARTA = (() => {
  if (!ehLocal) return 'https://luana-api-88aw.onrender.com';
  let porta = params.get('api');
  try { if (!/^\d{2,5}$/.test(porta || '')) porta = sessionStorage.getItem('nos.apiPort'); } catch { /* nada */ }
  return `http://${location.hostname}:${/^\d{2,5}$/.test(porta || '') ? porta : '3003'}`;
})();
const cartaGuardada = () => {
  try { const c = JSON.parse(localStorage.getItem(LS_CARTA) || 'null'); return c?.texto ? c : null; } catch { return null; }
};
async function buscarCarta(tentativas = 3) {
  // o servidor grátis dorme: a 1ª chamada pode levar ~50 s para acordar
  for (let tentativa = 0; tentativa < tentativas; tentativa++) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 25e3);
    try {
      // prévia do Bruno: o token dele abre a carta antes da hora (o servidor confere)
      let tok = null;
      if (previa) { try { tok = JSON.parse(localStorage.getItem('nos.token') || 'null'); } catch { /* nada */ } }
      const r = await fetch(`${API_CARTA}/virada/carta`, { cache: 'no-store', signal: ctl.signal, ...(tok ? { headers: { Authorization: `Bearer ${tok}` } } : {}) });
      const j = await r.json().catch(() => null);
      if (r.status === 403) return { ainda: true, faltaMs: j?.faltaMs };
      if (r.ok && j?.texto) {
        try { localStorage.setItem(LS_CARTA, JSON.stringify(j)); } catch { /* sem storage */ }
        return { carta: j };
      }
    } catch { /* sem rede / demorou: tenta de novo */ } finally { clearTimeout(t); }
    if (tentativa + 1 < tentativas) await new Promise((ok) => setTimeout(ok, 1500 * (tentativa + 1)));
  }
  return { falhou: true };
}
// A carta já chega buscada. Das 23h em diante a página pergunta por ela sozinha:
// antes da meia-noite o servidor só responde "ainda não" (e essa visita, de 4 em
// 4 min, não deixa o servidor grátis dormir — mesmo se o ping de fora falhar);
// na virada ela vem e fica guardada no aparelho. Quando a Luana tocar em
// "abrir 💌" já está lá, mesmo com o servidor lento ou a rede caindo depois.
let cartaProx = 0;
let cartaBuscando = false;
let cartaJaTem = !!cartaGuardada();
function vigiarCarta() {
  if (cartaJaTem || cartaBuscando || performance.now() < cartaProx || !navigator.onLine) return;
  cartaBuscando = true;
  buscarCarta(1).then((r) => {
    if (r.carta) { cartaJaTem = true; return; }
    // "ainda não": de novo logo depois da hora (ou em 4 min); falhou: em 30 s
    const espera = r.ainda ? Math.min(4 * 60e3, Math.max(1500, (Number(r.faltaMs) || 0) + 1500)) : 30e3;
    cartaProx = performance.now() + espera;
  }).catch(() => { cartaProx = performance.now() + 30e3; }).finally(() => { cartaBuscando = false; });
}
function mostrarCarta(c) {
  $('carta-titulo').textContent = c.titulo || 'Luana ❤️';
  $('carta-texto').innerHTML = '';
  String(c.texto).split(/\n\s*\n/).forEach((par) => {
    const p = document.createElement('p');
    p.textContent = par.trim();
    $('carta-texto').appendChild(p);
  });
  $('carta-ass').textContent = c.assinatura || '';
  $('carta').showModal();
  // o showModal() põe o foco no "fechar" (lá no fim) e o navegador rola o papel até ele:
  // a carta abria já no final. Volta pro começo (agora e depois do foco assentar).
  const papel = $('carta').querySelector('.carta-papel');
  const topo = () => { papel.scrollTop = 0; };
  topo(); requestAnimationFrame(topo); setTimeout(topo, 120);
}
let abrindoCarta = false;
$('carta-abrir').addEventListener('click', async () => {
  if (abrindoCarta || HORA_CARTA - agoraCarta() > 0) return;
  const guardada = cartaGuardada();
  if (guardada) { mostrarCarta(guardada); return; }
  abrindoCarta = true;
  const btn = $('carta-abrir');
  btn.disabled = true;
  btn.textContent = 'abrindo… 💌';
  $('carta-falta').textContent = 'o carteiro tá chegando…';
  const devagar = setTimeout(() => { $('carta-falta').textContent = 'o carteiro tá acordando, só um pouquinho 💛'; }, 4000);
  const r = await buscarCarta();
  clearTimeout(devagar);
  abrindoCarta = false;
  btn.disabled = false;
  btn.textContent = 'abrir 💌';
  if (r.carta) {
    $('carta-falta').textContent = 'pode abrir';
    mostrarCarta(r.carta);
  } else if (r.ainda) {
    // o servidor diz que ainda não deu a hora (relógio daqui adiantado): volta a contar
    $('carta-falta').textContent = 'ainda não chegou a hora 💛';
  } else {
    $('carta-falta').textContent = 'a carta tá demorando pra chegar… toca de novo daqui a pouquinho 💛';
    btn.textContent = 'tentar de novo 💌';
  }
});
$('carta-fechar').addEventListener('click', () => $('carta').close());

// ------------------------------------------------------------ relógio central
function tick() {
  const t = agora();
  if (t >= HORA_HISTORIA) vigiarCarta();
  // tela apagada perto da meia-noite: não começa contagem nem fogos no escuro
  // (a música andaria sozinha e o show ficaria parado). Ao voltar
  // (visibilitychange), começa na hora — os fogos inteiros, do início.
  if (document.hidden && t >= INICIO_CONTAGEM - 1000 && ['portao', 'antes', 'historia', 'espera'].includes(etapa)) return;
  // a partir das 23h não tem portão: cai direto na contagem regressiva
  // (e depois da meia-noite, direto nos fogos), sem pedir nada
  if (etapa === 'portao' && t >= HORA_HISTORIA && modoTeste !== 'fogos') {
    const vistos = lsTem(LS_FOGOS_VISTOS);
    if (modoTeste === 'depois') mostrarDepois(false); // atalho de teste: direto no Feliz 2027
    else if (t < INICIO_CONTAGEM) irEspera();
    else if (t < HORA_VIRADA) iniciarContagem();
    else if (vistos) entrar('depois'); // já viu os fogos: vídeo (se faltou) ou o Feliz 2027
    else if (t - HORA_VIRADA < JANELA_AO_VIVO) iniciarFogos({ aoVivo: true }); // ainda é "agora": fogos sozinhos
    // passou da janela e nunca viu: portão "Feliz 2027 · ver a nossa virada 🎆" (o toque libera o som).
    // Ninguém tocou em 15 s? Começa sozinho (mudo) — nada fica parado esperando
    else if (!portaoDesde) portaoDesde = performance.now();
    else if (performance.now() - portaoDesde > 15e3 && !document.hidden) iniciarFogos({ aoVivo: false, rotulo: 'a virada foi assim:' });
  }
  // o portão só aparece quando a etapa (já pela hora certa) pede — nunca "de passagem"
  if (etapa === 'portao') { textoPortao(); if (!$('tela-portao').classList.contains('ativa')) mostrarTela('tela-portao'); }

  // a contagem final assume a tela em qualquer etapa anterior
  if (['portao', 'antes', 'historia', 'espera'].includes(etapa) && t >= INICIO_CONTAGEM) {
    if (t < HORA_VIRADA || etapa !== 'portao') iniciarContagem();
    return;
  }
  if (etapa === 'antes' && t >= HORA_HISTORIA) { irEspera(); return; }
  if (etapa === 'espera') $('es-som-dica').hidden = audio.audioPronto();
  if (['espera', 'historia', 'contagem'].includes(etapa)) guardarMeiaNoite();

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
// o relógio só é corrigido longe da meia-noite (nada de pular na contagem/fogos)
const podeAcertarRelogio = () => !['contagem', 'fogos', 'video'].includes(etapa) && Math.abs(HORA_VIRADA - agora()) > 30e3;

(async () => {
  registrarSW();
  await iniciarRelogio();
  textoPortao();
  tick();
  setInterval(tick, 200);
  ressincronizar(podeAcertarRelogio); // refina (várias amostras) sem segurar a abertura
  setInterval(() => ressincronizar(podeAcertarRelogio), 10 * 60e3);
  // celular dormiu / outra aba: ao voltar, confere a hora com o servidor, a etapa
  // certa (contagem? fogos?) e pede a tela acesa de novo
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    tick();
    if (querTelaAcesa) manterTelaAcesa(true);
    ressincronizar(podeAcertarRelogio).then(tick);
  });
  if (ehLocal) {
    window.__virada = { eng, etapa: () => etapa, agora, historia: () => historia, telaAcesa: () => !!telaAcesa && !telaAcesa.released };
    if (params.get('fps')) mostrarFps();
  }
})();
