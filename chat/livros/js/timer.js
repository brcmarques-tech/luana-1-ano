// Cronômetro de leitura: sobrevive a recarregar (estado no localStorage), pílula flutuante
// em qualquer tela do módulo, mantém a tela acesa (wakeLock) e no fim envia a sessão (otimista).
import { $, esc, toast, modal, fmtDur } from '../../js/util.js';
import * as St from './store.js';

const KEY = 'timer';
let navigate = () => {};
let tick = null;
let wake = null;
const subs = new Set();

export const timerState = () => St.cache.get(KEY);
const save = (t) => { if (t) St.cache.set(KEY, t); else St.cache.del(KEY); paint(); subs.forEach((f) => f(t)); };
export function onTimer(fn) { subs.add(fn); return () => subs.delete(fn); }

export function elapsedMs(t = timerState()) {
  if (!t) return 0;
  return t.acc + (t.runSince ? Date.now() - t.runSince : 0);
}

async function lockScreen() {
  try {
    if ('wakeLock' in navigator && !wake && document.visibilityState === 'visible') {
      wake = await navigator.wakeLock.request('screen');
      wake.addEventListener('release', () => { wake = null; });
    }
  } catch { /* sem permissão / bateria fraca */ }
}
function unlockScreen() { try { wake?.release(); } catch { /* nada */ } wake = null; }

export async function startTimer(book) {
  const t = timerState();
  if (t && t.bookId === book.id) { if (!t.runSince) resumeTimer(); return; }
  if (t) {
    const v = await modal(
      `<h2>Já tem um cronômetro</h2><p>Você está lendo <b>${esc(t.title)}</b> há ${fmtDur(elapsedMs(t) / 1000)}.</p>`,
      [{ label: 'Deixar como está', value: false }, { label: 'Encerrar e trocar', value: true, primary: true }],
    );
    if (!v) return;
    const ok = await finishTimer();
    if (!ok) return;
  }
  const entry = St.getEntry(St.S.me, book.id);
  if (!entry || entry.status !== 'lendo') St.updateShelf(book.id, { status: 'lendo' });
  save({ bookId: book.id, title: book.title, start: Date.now(), acc: 0, runSince: Date.now(), fromPage: entry?.currentPage ?? 0 });
  lockScreen();
  toast('Cronômetro ligado — boa leitura 📖');
}

export function pauseTimer() {
  const t = timerState();
  if (!t || !t.runSince) return;
  save({ ...t, acc: elapsedMs(t), runSince: null });
  unlockScreen();
}
export function resumeTimer() {
  const t = timerState();
  if (!t || t.runSince) return;
  save({ ...t, runSince: Date.now() });
  lockScreen();
}

/** Para, pergunta a página e envia a sessão. Devolve false se a pessoa cancelou. */
export async function finishTimer() {
  const t0 = timerState();
  if (!t0) return true;
  pauseTimer();
  const t = timerState();
  const ms = elapsedMs(t);
  const book = St.getBook(St.realIdOf(t.bookId));
  const entry = St.getEntry(St.S.me, St.realIdOf(t.bookId));
  const pages = book?.pages;
  const curPage = entry?.currentPage ?? t.fromPage ?? 0;
  const v = await modal(
    `<h2>Parou em qual página?</h2>
     <p>Você leu por <b>${fmtDur(ms / 1000)}</b>${book ? ` · ${esc(book.title)}` : ''}.</p>
     <label class="field"><span>Página</span>
       <input id="tm-page" type="number" inputmode="numeric" min="0" ${pages ? `max="${pages}"` : ''} value="${curPage}" />
       ${pages ? `<small>de ${pages}</small>` : ''}</label>`,
    [
      { label: 'Descartar', value: 'drop' },
      { label: 'Continuar lendo', value: 'back' },
      { label: 'Salvar', value: 'save', primary: true },
    ],
  );
  const inp = document.getElementById('tm-page');
  const toPage = inp && inp.value !== '' ? Math.max(0, Math.round(+inp.value)) : null;
  if (v === 'back' || v == null) { resumeTimer(); return false; }
  save(null);
  unlockScreen();
  if (v === 'drop') { toast('Sessão descartada'); return true; }
  // startedAt = fim − tempo ativo, para os minutos do servidor descontarem as pausas
  const endedAt = new Date();
  const startedAt = new Date(endedAt.getTime() - Math.max(ms, 1000));
  const fromPage = t.fromPage ?? null;
  St.addSession(t.bookId, { startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(), fromPage, toPage });
  const delta = toPage != null && fromPage != null ? toPage - fromPage : 0;
  toast(`Sessão salva: ${Math.max(1, Math.round(ms / 60000))} min${delta > 0 ? ` · +${delta} páginas` : ''} 💛`);
  if (pages && toPage >= pages && entry?.status !== 'lido') {
    const done = await modal('<h2>Terminou! 🎉</h2><p>Quer marcar como lido?</p>', [{ label: 'Ainda não', value: false }, { label: 'Marcar como lido', value: true, primary: true }]);
    if (done) St.updateShelf(St.realIdOf(t.bookId), { status: 'lido' });
  }
  return true;
}

export function paint() {
  const el = $('timer-pill');
  const t = timerState();
  // na página do próprio livro o cronômetro aparece dentro da tela, sem a pílula
  if (!t || document.body.classList.contains('no-auth') || document.body.dataset.timerBook === St.realIdOf(t.bookId)) {
    el.hidden = true;
    clearInterval(tick); tick = null;
    return;
  }
  const running = !!t.runSince;
  el.hidden = false;
  el.classList.toggle('paused', !running);
  el.innerHTML = `
    <button type="button" class="tp-main" data-tp="open" aria-label="Abrir o livro">
      <span class="tp-dot" aria-hidden="true"></span>
      <span class="tp-txt">${running ? 'lendo' : 'pausado'} • <b class="tp-time">${fmtDur(elapsedMs(t) / 1000)}</b></span>
    </button>
    <button type="button" class="tp-btn" data-tp="${running ? 'pause' : 'resume'}" aria-label="${running ? 'Pausar' : 'Continuar'}">${running ? '⏸' : '▶'}</button>
    <button type="button" class="tp-btn stop" data-tp="stop" aria-label="Terminar sessão">■</button>`;
  clearInterval(tick); tick = null;
  if (running) {
    tick = setInterval(() => {
      const s = el.querySelector('.tp-time');
      if (s) s.textContent = fmtDur(elapsedMs() / 1000);
    }, 1000);
  }
}

export function initTimer(opts) {
  navigate = opts.navigate;
  $('timer-pill').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tp]');
    if (!b) return;
    const a = b.dataset.tp;
    if (a === 'open') { const t = timerState(); if (t) navigate('#/livro/' + St.realIdOf(t.bookId)); }
    else if (a === 'pause') pauseTimer();
    else if (a === 'resume') resumeTimer();
    else if (a === 'stop') finishTimer();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && timerState()?.runSince) lockScreen();
  });
  // outra aba mexeu no cronômetro
  window.addEventListener('storage', (e) => { if (e.key === 'nos.livros.timer') { paint(); subs.forEach((f) => f(timerState())); } });
  St.on((ev) => { if (ev.kind === 'swap') { const t = timerState(); if (t?.bookId === ev.from) save({ ...t, bookId: ev.to }); } });
  paint();
  if (timerState()?.runSince) lockScreen();
}
