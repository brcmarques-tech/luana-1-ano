// Meta anual + estatísticas dos dois. Gráficos em SVG feitos à mão (sem biblioteca).
import { esc, modal } from '../../js/util.js';
import * as St from './store.js';
import { avatarHtml, coverHtml, starsHtml, fmtMinutes, nf, fmtRating } from './ui.js';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const COLOR = (u) => (u === St.S.me ? 'var(--pink)' : 'var(--yellow)');
let metric = 'books';
let year = new Date().getFullYear();

function niceMax(v) {
  if (v <= 4) return 4;
  const raw = v / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw);
  return step * 4;
}

function ring(user, g) {
  const done = g?.done || 0;
  const target = g?.target || null;
  const r = 44;
  const c = 2 * Math.PI * r;
  const f = target ? Math.min(1, done / target) : 0;
  const mine = user === St.S.me;
  return `<div class="ring-card">
    <svg viewBox="0 0 110 110" class="ring" role="img" aria-label="${esc(St.nameOf(user))}: ${done} de ${target ?? 'sem meta'} livros">
      <circle cx="55" cy="55" r="${r}" class="ring-bg"/>
      <circle cx="55" cy="55" r="${r}" class="ring-fg" style="stroke:${COLOR(user)}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - f)}" transform="rotate(-90 55 55)"/>
      <text x="55" y="54" class="ring-num">${done}</text>
      <text x="55" y="72" class="ring-sub">${target ? `de ${target} livros` : 'livros'}</text>
    </svg>
    <div class="ring-who">${avatarHtml(user, 22)} <b>${mine ? 'Você' : esc(St.nameOf(user))}</b></div>
    <p class="small muted ring-pace">${pace(done, target)}</p>
    ${mine ? `<button type="button" class="chip" data-goal>${target ? '✏️ editar meta' : '🎯 definir meta'}</button>` : ''}
  </div>`;
}

function pace(done, target) {
  if (!target) return 'sem meta';
  if (done >= target) return 'meta batida! 🎉';
  const now = new Date();
  if (year !== now.getFullYear()) return year < now.getFullYear() ? `faltaram ${target - done}` : 'o ano nem começou';
  const start = new Date(year, 0, 1);
  const days = (new Date(year + 1, 0, 1) - start) / 864e5;
  const expected = (target * ((now - start) / 864e5)) / days;
  const diff = Math.round(done - expected);
  return diff > 0 ? `adiantado ${diff} livro${diff > 1 ? 's' : ''} 🚀` : diff < 0 ? `${-diff} atrás do ritmo` : 'no ritmo certinho';
}

function barChart(stats) {
  const users = [St.S.me, St.S.other];
  const val = (u, i) => stats?.[u]?.byMonth?.[i]?.[metric] || 0;
  let max = 0;
  for (const u of users) for (let i = 0; i < 12; i++) max = Math.max(max, val(u, i));
  const top = niceMax(max);
  const W = 340, H = 170, L = 30, B = 22, T = 8;
  const gw = (W - L) / 12;
  const bw = Math.min(9, (gw - 6) / 2);
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const base = H - B;
  const bar = (x, v) => {
    if (!v) return '';
    const yy = y(v), r = Math.min(4, bw / 2, base - yy);
    return `M${x},${base}V${yy + r}Q${x},${yy} ${x + r},${yy}H${x + bw - r}Q${x + bw},${yy} ${x + bw},${yy + r}V${base}Z`;
  };
  const ticks = [0, 1, 2, 3, 4].map((k) => (top / 4) * k);
  const unit = metric === 'books' ? 'livros' : 'páginas';
  let g = '';
  for (let i = 0; i < 12; i++) {
    const x0 = L + i * gw + (gw - bw * 2 - 2) / 2;
    const label = `${MONTHS[i]}: ${users.map((u) => `${St.nameOf(u)} ${nf(val(u, i))}`).join(', ')} ${unit}`;
    g += `<g class="mgroup" data-m="${i}" tabindex="0" role="button" aria-label="${esc(label)}">
      <rect class="hit" x="${L + i * gw}" y="${T}" width="${gw}" height="${H - T}" />
      ${users.map((u, k) => `<path d="${bar(x0 + k * (bw + 2), val(u, i))}" style="fill:${COLOR(u)}"><title>${esc(St.nameOf(u))} · ${MONTHS[i]}: ${nf(val(u, i))} ${unit}</title></path>`).join('')}
      <text x="${L + i * gw + gw / 2}" y="${H - 6}" class="ax-x">${MONTHS[i][0].toUpperCase()}</text></g>`;
  }
  const grid = ticks.map((t) => `<line x1="${L}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="${t ? 'grid' : 'axis'}"/><text x="${L - 6}" y="${y(t) + 4}" class="ax-y">${nf(t)}</text>`).join('');
  const table = `<table class="sr"><caption>${unit} por mês</caption><tr><th>mês</th>${users.map((u) => `<th>${esc(St.nameOf(u))}</th>`).join('')}</tr>${MONTHS.map((m, i) => `<tr><td>${m}</td>${users.map((u) => `<td>${val(u, i)}</td>`).join('')}</tr>`).join('')}</table>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="group" aria-label="${unit} por mês, ${users.map((u) => St.nameOf(u)).join(' e ')}">${grid}${g}</svg>${table}`;
}

function vsRow(label, a, b, hint = '') {
  return `<div class="vs-row"><span class="vs-a">${a}</span><span class="vs-l">${label}${hint ? `<small>${hint}</small>` : ''}</span><span class="vs-b">${b}</span></div>`;
}

function authorsHtml(stats) {
  const m = new Map();
  for (const u of St.USERS) for (const a of stats?.[u]?.topAuthors || []) {
    const it = m.get(a.name) || { name: a.name, total: 0, by: {} };
    it.total += a.books; it.by[u] = a.books; m.set(a.name, it);
  }
  const list = [...m.values()].sort((a, b) => b.total - a.total).slice(0, 6);
  if (!list.length) return '<p class="muted small">Termine um livro para aparecer aqui.</p>';
  const max = list[0].total;
  return `<ul class="authors">${list.map((a) => `<li><span class="au-name clamp1">${esc(a.name)}</span>
    <span class="au-bar" aria-hidden="true">${[St.S.me, St.S.other].map((u) => a.by[u] ? `<span style="width:${(a.by[u] / max) * 100}%;background:${COLOR(u)}"></span>` : '').join('')}</span>
    <span class="au-n">${a.total}</span></li>`).join('')}</ul>`;
}

function bothRead() {
  const lib = St.S.lib;
  if (!lib) return [];
  return Object.values(lib.books).filter((b) => lib.entries.bruno[b.id]?.status === 'lido' && lib.entries.luana[b.id]?.status === 'lido');
}

export function mount(box, ctx) {
  let dead = false;
  St.setWatchedYear(year);

  function render() {
    const g = St.S.goals[year];
    const s = St.S.stats[year];
    const me = St.S.me, o = St.S.other;
    const head = `<div class="year-sw"><button type="button" class="icon-btn" data-y="-1" aria-label="Ano anterior">‹</button><h2>${year}</h2>
      <button type="button" class="icon-btn" data-y="1" aria-label="Próximo ano" ${year >= new Date().getFullYear() + 1 ? 'disabled' : ''}>›</button></div>`;
    if (!g || !s) {
      box.innerHTML = `${head}<section class="sec"><div class="rings"><div class="ring-card"><span class="sk-ring"></span></div><div class="ring-card"><span class="sk-ring"></span></div></div></section>
        <section class="sec"><div class="sk-box" style="height:170px;border-radius:12px"></div></section>`;
      return;
    }
    const sm = s[me] || {}, so = s[o] || {};
    const both = bothRead();
    box.innerHTML = `${head}
      <section class="sec"><h2 class="sec-title">Meta de ${year}</h2><div class="rings">${ring(me, g[me])}${ring(o, g[o])}</div></section>
      <section class="sec">
        <div class="sec-head"><h2 class="sec-title">Por mês</h2>
          <div class="seg small" role="tablist" aria-label="Medida">
            <button type="button" role="tab" data-metric="books" class="${metric === 'books' ? 'on' : ''}" aria-selected="${metric === 'books'}">Livros</button>
            <button type="button" role="tab" data-metric="pages" class="${metric === 'pages' ? 'on' : ''}" aria-selected="${metric === 'pages'}">Páginas</button>
          </div></div>
        <div class="legend">${[me, o].map((u) => `<span><i style="background:${COLOR(u)}"></i>${u === me ? 'Você' : esc(St.nameOf(u))}</span>`).join('')}</div>
        <div class="chart-wrap">${barChart(s)}</div>
        <p class="small chart-tip" id="tip" aria-live="polite">Toque num mês para ver os números.</p>
      </section>
      <section class="sec vs">
        <div class="vs-head"><span>${avatarHtml(me, 30)}<b>Você</b></span><span>${avatarHtml(o, 30)}<b>${esc(St.nameOf(o))}</b></span></div>
        ${vsRow('livros lidos', nf(sm.booksFinished), nf(so.booksFinished))}
        ${vsRow('páginas', nf(sm.pagesRead), nf(so.pagesRead))}
        ${vsRow('tempo lendo', fmtMinutes(sm.minutesRead), fmtMinutes(so.minutesRead))}
        ${vsRow('média de estrelas', sm.avgRating != null ? `${starsHtml(sm.avgRating, 11)} ${fmtRating(sm.avgRating)}` : '—', so.avgRating != null ? `${starsHtml(so.avgRating, 11)} ${fmtRating(so.avgRating)}` : '—')}
        ${vsRow('sequência', `${sm.streakDays || 0} 🔥`, `${so.streakDays || 0} 🔥`, 'dias seguidos')}
        ${vsRow('lendo agora', nf(sm.currentlyReading), nf(so.currentlyReading))}
      </section>
      <section class="sec"><h2 class="sec-title">Autores mais lidos</h2>${authorsHtml(s)}</section>
      <section class="sec"><h2 class="sec-title">Livros que os dois leram</h2>
        ${both.length ? `<div class="both">${both.map((b) => `<a class="both-item" href="#/livro/${esc(b.id)}">${coverHtml(b, { w: 84 })}
          <span class="both-r">${avatarHtml(me, 16)}${St.getEntry(me, b.id)?.rating != null ? fmtRating(St.getEntry(me, b.id).rating) + '★' : '—'}
          ${avatarHtml(o, 16)}${St.getEntry(o, b.id)?.rating != null ? fmtRating(St.getEntry(o, b.id).rating) + '★' : '—'}</span></a>`).join('')}</div>`
          : '<p class="muted small">Quando os dois terminarem o mesmo livro, ele aparece aqui. 💛</p>'}
      </section>`;
  }

  function load() {
    St.loadYear(year).catch((e) => {
      if (!dead && !St.S.stats[year]) box.innerHTML = `<div class="empty-state"><div class="big">📡</div><h3>Sem conexão</h3><p>${esc(e.message || '')}</p></div>`;
    });
  }

  box.addEventListener('click', async (ev) => {
    const t = ev.target;
    let b;
    if ((b = t.closest('[data-y]'))) { year += +b.dataset.y; St.setWatchedYear(year); render(); load(); return; }
    if ((b = t.closest('[data-metric]'))) { metric = b.dataset.metric; render(); return; }
    if ((b = t.closest('.mgroup'))) {
      box.querySelectorAll('.mgroup.sel').forEach((x) => x.classList.remove('sel'));
      b.classList.add('sel');
      box.querySelector('#tip').textContent = b.getAttribute('aria-label');
      return;
    }
    if (t.closest('[data-goal]')) {
      const curT = St.S.goals[year]?.[St.S.me]?.target || '';
      const ok = await modal(`<h2>Minha meta de ${year}</h2><p>Quantos livros você quer ler este ano?</p>
        <label class="field"><span>Livros</span><input id="goal-in" type="number" inputmode="numeric" min="1" max="500" value="${curT}" /></label>
        <div class="quick">${[6, 12, 24, 52].map((n) => `<button type="button" class="chip" onclick="document.getElementById('goal-in').value=${n}">${n}</button>`).join('')}</div>`,
      [{ label: 'Cancelar', value: false }, { label: 'Salvar', value: true, primary: true }]);
      const v = Math.round(+document.getElementById('goal-in')?.value || 0);
      if (ok && v > 0) St.setGoal(year, Math.min(500, v));
    }
  });
  box.addEventListener('keydown', (ev) => {
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.classList?.contains('mgroup')) { ev.preventDefault(); ev.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  });

  const off = St.on((ev) => { if (['year', 'goal', 'library', 'me'].includes(ev.kind)) render(); });
  render();
  load();
  return { destroy() { dead = true; off(); St.setWatchedYear(null); } };
}
