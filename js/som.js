// Som do app: mudo global + pausa geral.
// Carregado no site e em cada iframe (conversa, livros): o estado fica no
// localStorage ('nos.mute') e o evento 'storage' avisa as outras telas na hora.
// Todo <audio>/<video> (inclusive new Audio() fora do DOM) passa pelo play()
// abaixo, então nada toca com o app no mudo. Exceção: elementos com
// `el.nosSemMudo = true` (a voz de uma chamada).
// Quem usa Web Audio (fogos da virada, toque de chamada) lê `mudo()` e
// escuta `aoMudar(cb)`.

const KEY = 'nos.mute';
const media = new Set();
const ouvintes = new Set();

const ler = () => {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
};
let estado = ler();

export const mudo = () => estado;

const aplicar = (el) => {
  if (el.nosSemMudo) return;
  if (estado) {
    if (!el.muted) { el.muted = true; el.nosMutadoPorMim = true; }
  } else if (el.nosMutadoPorMim) {
    el.muted = false;
    el.nosMutadoPorMim = false;
  }
};

const todos = () => new Set([...media, ...document.querySelectorAll('audio, video')]);

const avisar = () => {
  for (const el of todos()) aplicar(el);
  for (const cb of ouvintes) { try { cb(estado); } catch { /* segue */ } }
};

export function setMudo(v) {
  estado = !!v;
  try { localStorage.setItem(KEY, estado ? '1' : '0'); } catch { /* sem storage */ }
  avisar();
}

export function aoMudar(cb) {
  ouvintes.add(cb);
  return () => ouvintes.delete(cb);
}

// outra tela (site ↔ iframe) mudou o mudo
addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  const v = ler();
  if (v === estado) return;
  estado = v;
  avisar();
});

// pausa tudo que estiver tocando nesta tela e devolve a lista pra retomar depois
export function pausarTudo() {
  const tocando = [];
  for (const el of todos()) {
    if (!el.paused && !el.ended) { tocando.push(el); el.pause(); }
  }
  return tocando;
}

export function retomar(lista) {
  for (const el of lista || []) el.play().catch(() => {});
}

// uma vez por documento
if (!HTMLMediaElement.prototype.play.nosPatch) {
  const original = HTMLMediaElement.prototype.play;
  const play = function (...args) {
    media.add(this);
    aplicar(this);
    return original.apply(this, args);
  };
  play.nosPatch = true;
  HTMLMediaElement.prototype.play = play;
}
