// ⏳ Nossas datas — dias juntos, próximos marcos, casamento e datas especiais.
import { api, cache, uid } from './api.js';
import { esc, toast, folha, confirmar, confete, hojeISO, partes, diaN, isoDeN, diasNoMes, dataLonga, dataCurta, plural } from './ui.js';

const INICIO_PADRAO = '2025-06-17';
const KINDS = { namoro: 'namoro', noivado: 'noivado', casamento: 'casamento', aniversario: 'aniversário', outro: 'outro' };
const MARCOS_DIAS = [100, 200, 300, 365, 400, 500, 600, 700, 730, 800, 900, 1000, 1095, 1111, 1500, 2000, 2222, 2500, 3000, 3333, 3650, 4000, 5000];

// anos/meses/dias entre duas datas ISO (a ≤ b)
function amd(a, b) {
  const A = partes(a); const B = partes(b);
  let y = B.y - A.y; let m = B.m - A.m; let d = B.d - A.d;
  if (d < 0) { m -= 1; const pm = B.m === 1 ? 12 : B.m - 1; d += diasNoMes(pm === 12 ? B.y - 1 : B.y, pm); }
  if (m < 0) { y -= 1; m += 12; }
  return { y, m, d };
}
const fmtAmd = ({ y, m, d }, { dias = true } = {}) => {
  const p = [];
  if (y) p.push(plural(y, 'ano', 'anos'));
  if (m) p.push(plural(m, 'mês', 'meses'));
  if (dias && d) p.push(plural(d, 'dia', 'dias'));
  if (!p.length) return dias ? '0 dias' : '';
  return p.length === 1 ? p[0] : p.slice(0, -1).join(', ') + ' e ' + p[p.length - 1];
};

// próxima ocorrência anual (29/02 cai em 28/02 nos anos comuns)
function proxAnual(iso, hoje) {
  const { m, d } = partes(iso);
  const H = partes(hoje);
  for (const y of [H.y, H.y + 1]) {
    const dd = Math.min(d, diasNoMes(y, m));
    const cand = `${y}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    if (diaN(cand) >= diaN(hoje)) return { iso: cand, n: y - partes(iso).y };
  }
  return null;
}
// próximo "mesversário" (aniversário de meses) a partir do início
function proxMes(inicio, hoje) {
  const I = partes(inicio);
  const H = partes(hoje);
  for (let k = 0; k < 3; k++) {
    const tot = (H.y - I.y) * 12 + (H.m - I.m) + k;
    if (tot <= 0) continue;
    const y = I.y + Math.floor((I.m - 1 + tot) / 12);
    const m = ((I.m - 1 + tot) % 12) + 1;
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(I.d, diasNoMes(y, m))).padStart(2, '0')}`;
    if (diaN(iso) >= diaN(hoje)) return { iso, meses: tot };
  }
  return null;
}

const rotuloAnual = (dt, n) => {
  if (n <= 0) return dt.title;
  const anos = plural(n, 'ano', 'anos');
  if (dt.kind === 'namoro') return `${anos} de namoro`;
  if (dt.kind === 'noivado') return `${anos} de noivado`;
  if (dt.kind === 'casamento') return `${anos} de casados`;
  if (dt.kind === 'aniversario') return dt.title.toLowerCase().startsWith('aniv') ? dt.title : `aniversário: ${dt.title}`;
  return `${dt.title} (${anos})`;
};
const falta = (n) => (n === 0 ? 'é hoje! 🎉' : n === 1 ? 'é amanhã!' : `faltam ${n} dias`);

export function montar(box) {
  let datas = cache.get('dates') || null;
  let vivo = true;
  let mexeu = 0; // mudanças locais: um GET que saiu antes delas não as atropela

  const salvarCache = () => cache.set('dates', datas);

  function render() {
    if (!vivo) return;
    const hoje = hojeISO();
    const lista = datas || [];
    const namoro = lista.find((d) => d.kind === 'namoro');
    const inicio = namoro?.date || INICIO_PADRAO;
    const dias = diaN(hoje) - diaN(inicio);
    const tempo = amd(inicio, hoje);
    const casamento = lista.find((d) => d.kind === 'casamento');

    // ===== próximos =====
    const prox = [];
    for (const dt of lista) {
      if (dt.kind === 'casamento') continue;
      if (dt.yearly) {
        const p = proxAnual(dt.date, hoje);
        if (p) prox.push({ iso: p.iso, emoji: dt.emoji || '💛', txt: rotuloAnual(dt, p.n) });
      } else if (diaN(dt.date) >= diaN(hoje)) {
        prox.push({ iso: dt.date, emoji: dt.emoji || '📅', txt: dt.title });
      }
    }
    const pm = proxMes(inicio, hoje);
    if (pm && pm.meses % 12) prox.push({ iso: pm.iso, emoji: '🌙', txt: fmtAmd({ y: Math.floor(pm.meses / 12), m: pm.meses % 12, d: 0 }, { dias: false }) + ' juntos' });
    MARCOS_DIAS.filter((n) => n >= dias).slice(0, 2).forEach((n) => prox.push({ iso: isoDeN(diaN(inicio) + n), emoji: '✨', txt: `${n.toLocaleString('pt-BR')} dias juntos` }));
    prox.sort((a, b) => diaN(a.iso) - diaN(b.iso));
    const proximos = prox.slice(0, 6);

    // ===== marcos já vividos =====
    const vividos = MARCOS_DIAS.filter((n) => n <= dias).slice(-6).map((n) => ({ n, iso: isoDeN(diaN(inicio) + n) }));

    // ===== casamento =====
    let casHtml;
    if (casamento) {
      const n = diaN(casamento.date) - diaN(hoje);
      casHtml = `<button type="button" class="cartao casamento" data-acao="casamento">
        <span class="cas-anel">💍</span>
        <span class="cas-txt">${n > 0 ? `<strong>${plural(n, 'dia', 'dias')}</strong><small>para o casamento · ${dataLonga(casamento.date)}</small>`
          : n === 0 ? '<strong>é hoje! 💒</strong><small>o dia do nosso casamento</small>'
            : `<strong>casados há ${plural(-n, 'dia', 'dias')}</strong><small>desde ${dataLonga(casamento.date)}</small>`}</span>
        <span class="cas-edit" aria-label="editar">✎</span></button>`;
    } else {
      casHtml = `<button type="button" class="cartao casamento vazio-cas" data-acao="casamento"><span class="cas-anel">💍</span>
        <span class="cas-txt"><strong>quando vai ser? 💍</strong><small>toque para marcar a data do casamento</small></span></button>`;
    }

    const especiais = lista.filter((d) => d.kind !== 'casamento')
      .sort((a, b) => a.date.localeCompare(b.date));

    box.innerHTML = `<div class="datas">
      <section class="cartao juntos">
        <div class="juntos-brilho" aria-hidden="true"></div>
        <p class="juntos-pre">estamos juntos há</p>
        <p class="juntos-n"><strong data-n="${dias}">${dias.toLocaleString('pt-BR')}</strong> dias</p>
        <p class="juntos-amd">${fmtAmd(tempo)}</p>
        <p class="juntos-desde">desde ${dataLonga(inicio)} 💛</p>
      </section>
      ${casHtml}
      <h2 class="sec-titulo">próximos marcos</h2>
      <ol class="proximos">${proximos.map((p) => {
        const n = diaN(p.iso) - diaN(hoje);
        return `<li class="${n === 0 ? 'hoje' : ''}"><span class="px-emoji">${p.emoji}</span>
          <span class="px-txt"><strong>${esc(falta(n))}</strong><small>${n > 0 ? 'para ' : ''}${esc(p.txt)} · ${dataCurta(p.iso)}</small></span>
          <span class="px-n">${n > 0 ? n : '🎉'}</span></li>`;
      }).join('') || '<li class="vazio">nenhum marco à vista</li>'}</ol>
      ${vividos.length ? `<h2 class="sec-titulo">marcos que já vivemos</h2>
      <div class="vividos">${vividos.map((v) => `<span class="vivido"><strong>${v.n.toLocaleString('pt-BR')}</strong><small>dias · ${dataCurta(v.iso)}</small></span>`).join('')}</div>` : ''}
      <h2 class="sec-titulo">datas especiais <button type="button" class="mini-btn" data-acao="nova">+ adicionar</button></h2>
      <ul class="especiais">${especiais.map((d) => `<li><button type="button" data-edit="${esc(d.id)}">
        <span class="es-emoji">${esc(d.emoji || '📅')}</span>
        <span class="es-txt"><strong>${esc(d.title)}</strong><small>${dataLonga(d.date)} · ${d.yearly ? 'todo ano' : 'uma vez'} · ${KINDS[d.kind] || 'outro'}</small></span>
        <span class="es-edit" aria-hidden="true">✎</span></button></li>`).join('')}</ul>
      ${datas ? '' : '<p class="carregando-txt">carregando…</p>'}
    </div>`;
    // contador sobe rapidinho até o número de dias
    const el = box.querySelector('.juntos-n strong');
    if (el && !box.dataset.contou && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      box.dataset.contou = '1';
      const t0 = performance.now();
      const step = (t) => {
        const k = Math.min(1, (t - t0) / 700);
        el.textContent = Math.round(dias * (1 - (1 - k) ** 3)).toLocaleString('pt-BR');
        if (k < 1 && vivo) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }

  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-acao],[data-edit]');
    if (!b) return;
    if (b.dataset.edit) editar((datas || []).find((d) => d.id === b.dataset.edit));
    else if (b.dataset.acao === 'nova') editar(null);
    else if (b.dataset.acao === 'casamento') editarCasamento();
  });

  function formulario(dt, { casamento = false } = {}) {
    const f = folha(`<form class="form">
      ${casamento ? '' : `<label>Nome<input name="title" required maxlength="80" value="${esc(dt?.title || '')}" placeholder="ex.: primeira viagem juntos"></label>`}
      <label>Data<input name="date" type="date" required value="${esc(dt?.date || '')}"></label>
      ${casamento ? '' : `<div class="linha2">
        <label>Emoji<input name="emoji" maxlength="8" value="${esc(dt?.emoji || '💛')}" class="emoji-in"></label>
        <label>Tipo<select name="kind">${Object.entries(KINDS).filter(([k]) => k !== 'casamento').map(([k, v]) => `<option value="${k}" ${dt?.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
        <label class="chk"><input type="checkbox" name="yearly" ${dt ? (dt.yearly ? 'checked' : '') : 'checked'}> repete todo ano (aniversário)</label>`}
      <div class="acoes">
        ${dt ? '<button type="button" class="btn perigo" data-apagar>Apagar</button>' : ''}
        <button class="btn primario" type="submit">${dt ? 'Salvar' : casamento ? 'Marcar 💍' : 'Adicionar'}</button></div></form>`,
    { titulo: casamento ? (dt ? 'Data do casamento' : 'Quando vai ser? 💍') : dt ? 'Editar data' : 'Nova data especial' });
    return f;
  }

  async function salvar(dt, body) {
    mexeu += 1;
    const antes = JSON.parse(JSON.stringify(datas || []));
    if (dt) {
      Object.assign(dt, body);
    } else {
      dt = { id: 'tmp-' + uid(), createdBy: null, ...body };
      datas = [...(datas || []), dt];
    }
    render();
    try {
      const r = dt.id.startsWith('tmp-')
        ? await api('/nos/dates', { method: 'POST', body })
        : await api('/nos/dates/' + encodeURIComponent(dt.id), { method: 'PUT', body });
      const novo = r?.date || r;
      if (novo?.id) Object.assign(dt, novo);
      salvarCache();
      render();
      return true;
    } catch (e) {
      datas = antes;
      render();
      toast('Não deu para salvar: ' + (e.message || 'erro'));
      return false;
    }
  }

  async function apagar(dt) {
    if (!(await confirmar({ titulo: `Apagar “${dt.title}”?`, sim: 'Apagar', perigo: true, emoji: '🗑️' }))) return;
    mexeu += 1;
    const antes = datas;
    datas = datas.filter((d) => d !== dt);
    render();
    try {
      await api('/nos/dates/' + encodeURIComponent(dt.id), { method: 'DELETE' });
      salvarCache();
    } catch (e) {
      datas = antes;
      render();
      toast('Não deu para apagar: ' + (e.message || 'erro'));
    }
  }

  function editar(dt) {
    const f = formulario(dt);
    const form = f.corpo.querySelector('form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const body = { title: fd.get('title').trim(), date: fd.get('date'), emoji: fd.get('emoji').trim() || null, kind: fd.get('kind'), yearly: fd.get('yearly') === 'on' };
      if (!body.title || !body.date) return;
      f.fechar();
      salvar(dt, body).then((ok) => ok && toast(dt ? 'Data atualizada 💛' : 'Data adicionada 💛'));
    });
    form.querySelector('[data-apagar]')?.addEventListener('click', () => { f.fechar(); apagar(dt); });
  }

  function editarCasamento() {
    const dt = (datas || []).find((d) => d.kind === 'casamento');
    const f = formulario(dt, { casamento: true });
    const form = f.corpo.querySelector('form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const date = new FormData(form).get('date');
      if (!date) return;
      f.fechar();
      const novo = !dt;
      salvar(dt, { title: 'Nosso casamento', date, kind: 'casamento', yearly: true, emoji: '💍' }).then((ok) => {
        if (ok && novo) { confete(60); toast('Data marcada! 💍'); }
      });
    });
    form.querySelector('[data-apagar]')?.addEventListener('click', () => { f.fechar(); apagar(dt); });
  }

  async function atualizar() {
    const m0 = mexeu;
    try {
      const r = await api('/nos/dates');
      if (!vivo || mexeu !== m0) return;
      datas = r.dates || r;
      salvarCache();
      render();
    } catch (e) {
      if (!datas && vivo) { datas = []; render(); }
      if (e.status !== 401) toast('Sem conexão — mostrando o que eu lembro');
    }
  }

  render();
  atualizar();
  return { destroy() { vivo = false; }, atualizar };
}
