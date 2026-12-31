// 💌 Cartas "abra quando…" — envelopes fechados para você; as que você escreveu
// com "aberta em …" ou "ainda fechada". Abrir é uma vez só (surpresa).
// Hora marcada ("só pode abrir a partir de…"): o servidor recusa antes (403) e a
// tela conta o tempo pela hora do SERVIDOR (o "now" do GET + performance.now(),
// que não muda quando alguém mexe no relógio do celular).
import { api, cache, uid, S, carregarMe, nomeDe } from './api.js';
import { esc, toast, folha, confirmar, confete, quando, dataLonga, hojeISO } from './ui.js';

export const QUANDO = {
  triste: { emoji: '😢', txt: 'você estiver triste' },
  saudade: { emoji: '🥺', txt: 'estiver com saudade' },
  brigamos: { emoji: '😤', txt: 'a gente brigar' },
  feliz: { emoji: '😄', txt: 'estiver feliz' },
  'nao-dormir': { emoji: '🌙', txt: 'não conseguir dormir' },
  aniversario: { emoji: '🎂', txt: 'for seu aniversário' },
  outro: { emoji: '💌', txt: '…' },
};
const quandoTxt = (l) => (l.when === 'outro' ? (l.whenText || 'você quiser') : QUANDO[l.when]?.txt || 'você quiser');
const quandoEmoji = (l) => QUANDO[l.when]?.emoji || '💌';

// estilo da hora marcada (arquivo próprio, carregado uma vez)
if (!document.querySelector('link[data-cartas-hora]')) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('../css/cartas-hora.css', import.meta.url).href;
  css.dataset.cartasHora = '';
  document.head.appendChild(css);
}

// ===== hora do servidor =====
// base = { srv: ms do servidor, perf: performance.now() no mesmo instante }
let base = null;
const agoraSrv = () => (base ? base.srv + (performance.now() - base.perf) : null);
function acertarRelogio(nowIso, p0, p1) {
  const srv = Date.parse(nowIso);
  if (!Number.isNaN(srv)) base = { srv, perf: (p0 + p1) / 2 };
}
// sem "now" na resposta (modo mock): hora do servidor do site, como o lançamento
function relogioReserva() {
  if (base) return;
  import('../../../js/lancamento.js').then((m) => m.agoraServidor()).then((ms) => { base ||= { srv: ms, perf: performance.now() }; }).catch(() => {});
}

const MIN_MS = 60e3;
const HORA_MS = 36e5;
const DIA_MS = 864e5;
const pad = (n) => String(n).padStart(2, '0');
const chaveDia = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
// "17/06 às 00:00" (com o ano se não for o ano de agora)
function diaHora(iso, agora = agoraSrv() ?? Date.now()) {
  const d = new Date(iso);
  const ano = d.getFullYear() !== new Date(agora).getFullYear() ? `/${d.getFullYear()}` : '';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}${ano} às ${hhmm(d)}`;
}
// contagem: "abre em 2 dias, 3 h" → últimas 24 h "abre às 20:00" → último minuto "abre em 42 s"
function contagem(alvo, agora) {
  const ms = alvo - agora;
  if (ms <= MIN_MS) return `abre em ${Math.max(1, Math.ceil(ms / 1000))} s`;
  if (ms <= DIA_MS) {
    const d = new Date(alvo);
    const amanha = new Date(agora + DIA_MS);
    const dia = chaveDia(d) === chaveDia(new Date(agora)) ? '' : chaveDia(d) === chaveDia(amanha) ? 'amanhã ' : '';
    return `abre ${dia}às ${hhmm(d)}`;
  }
  const dias = Math.floor(ms / DIA_MS);
  const h = Math.floor((ms % DIA_MS) / HORA_MS);
  return `abre em ${dias} ${dias === 1 ? 'dia' : 'dias'}${h ? `, ${h} h` : ''}`;
}
// fechada pela hora? (sem a hora do servidor ainda, fica fechada — quem decide é ele)
const trancada = (l) => {
  if (l.openedAt || !l.opensAt) return false;
  const agora = agoraSrv();
  return agora == null || Date.parse(l.opensAt) > agora;
};

// atalhos do "só pode abrir a partir de…" (contados da hora do servidor)
function atalhos(agora) {
  const h = new Date(agora);
  const em = (dd, hh = 0) => new Date(h.getFullYear(), h.getMonth(), h.getDate() + dd, hh, 0, 0, 0);
  const proximo = (mes, dia) => {
    let d = new Date(h.getFullYear(), mes - 1, dia, 0, 0, 0, 0);
    if (d - agora < 5 * MIN_MS) d = new Date(h.getFullYear() + 1, mes - 1, dia, 0, 0, 0, 0);
    return d;
  };
  return [
    { txt: '🌙 à meia-noite de hoje', d: em(1, 0) },
    { txt: '☀️ amanhã de manhã, 8h', d: em(1, 8) },
    { txt: '💕 no nosso aniversário (17/06)', d: proximo(6, 17) },
    { txt: '🎄 no Natal (25/12)', d: proximo(12, 25) },
  ];
}
const paraInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const bonita = (d) => d.toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function montar(box) {
  let dados = cache.get('letters') || null; // { para_mim, minhas }
  let vivo = true;
  let mexeu = 0; // mudanças locais: um GET que saiu antes delas não as atropela
  const salvarCache = () => cache.set('letters', dados);

  function envelope(l) {
    if (trancada(l)) return `<li data-env="${esc(l.id)}">${envelopeTrancado(l)}</li>`;
    const aberta = !!l.openedAt;
    return `<li data-env="${esc(l.id)}"><button type="button" class="envelope ${aberta ? 'aberta' : ''}" data-ler="${esc(l.id)}">
      <span class="env-corpo"><span class="env-aba"></span><span class="env-selo">${aberta ? '💛' : '❤'}</span></span>
      <span class="env-quando"><small>abra quando</small>${esc(quandoTxt(l))} ${quandoEmoji(l)}</span>
      <span class="env-titulo">${esc(l.title)}</span>
      <span class="env-de">${aberta ? `aberta ${quando(l.openedAt)}` : `de ${esc(nomeDe(l.from))}`}</span></button></li>`;
  }
  // fechada pela hora: cadeado + contagem, botão desabilitado
  function envelopeTrancado(l) {
    const alvo = Date.parse(l.opensAt);
    const agora = agoraSrv();
    return `<button type="button" class="envelope trancada" disabled aria-label="carta de ${esc(nomeDe(l.from))}: só abre em ${esc(diaHora(l.opensAt))}">
      <span class="env-corpo"><span class="env-aba"></span><span class="env-selo env-cadeado">🔒</span></span>
      <span class="env-quando"><small>abra quando</small>${esc(quandoTxt(l))} ${quandoEmoji(l)}</span>
      <span class="env-titulo">${esc(l.title)}</span>
      <span class="env-de">de ${esc(nomeDe(l.from))}</span>
      <span class="env-conta" data-conta="${esc(l.id)}" data-alvo="${alvo}">⏰ ${agora == null ? `abre em ${esc(diaHora(l.opensAt))}` : contagem(alvo, agora)}</span></button>`;
  }
  function minha(l) {
    const aberta = !!l.openedAt;
    return `<li class="minha ${aberta ? 'aberta' : ''}" data-id="${esc(l.id)}">
      <span class="minha-emoji">${quandoEmoji(l)}</span>
      <span class="minha-txt"><strong>${esc(l.title)}</strong><small>abra quando ${esc(quandoTxt(l))}</small>
        ${!aberta && l.opensAt ? `<small class="minha-hora">⏰ abre em ${esc(diaHora(l.opensAt))}</small>` : ''}
        <em>${aberta ? `💛 aberta ${quando(l.openedAt)}` : '🔒 ainda fechada'}</em></span>
      ${aberta ? '<button type="button" class="mini-btn" data-reler>reler</button>' : '<button type="button" class="mini-btn" data-editar>editar</button>'}</li>`;
  }

  function render() {
    if (!vivo) return;
    const para = (dados?.para_mim || []).slice().sort((a, b) => (!!a.openedAt - !!b.openedAt) || (b.createdAt || '').localeCompare(a.createdAt || ''));
    const minhas = (dados?.minhas || []).slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    const outro = nomeDe(S.other);
    box.innerHTML = `<div class="cartas">
      <button type="button" class="btn primario largo" data-escrever>✍️ escrever uma carta ${S.other ? `para ${S.other === 'luana' ? 'a' : 'o'} ${esc(outro)}` : ''}</button>
      <h2 class="sec-titulo">para você 💌</h2>
      ${!dados ? '<div class="carregando"><span></span><span></span><span></span></div>'
        : para.length ? `<ul class="envelopes">${para.map(envelope).join('')}</ul>`
          : `<div class="vazio-grande"><div>📭</div><p>Nenhuma carta para você ainda.<br>Quando ${esc(outro || 'o outro')} escrever, ela aparece aqui fechadinha.</p></div>`}
      <h2 class="sec-titulo">que eu escrevi ✍️</h2>
      ${dados && !minhas.length ? '<p class="vazio">Você ainda não escreveu nenhuma. Que tal uma para um dia triste?</p>' : ''}
      <ul class="minhas">${minhas.map(minha).join('')}</ul></div>`;
    ligarRelogio();
  }

  // ===== contagem regressiva (1 timer só, enquanto houver envelope trancado) =====
  let timer = null;
  function ligarRelogio() {
    if (timer || !vivo || !box.querySelector('[data-conta]')) return;
    timer = setInterval(tique, 1000);
  }
  function pararRelogio() { clearInterval(timer); timer = null; }
  function tique() {
    const contas = box.querySelectorAll('[data-conta]');
    if (!vivo || !contas.length) return pararRelogio();
    const agora = agoraSrv();
    if (agora == null) return;
    for (const el of contas) {
      const alvo = Number(el.dataset.alvo);
      if (alvo <= agora) destravar(el.dataset.conta);
      else {
        const t = '⏰ ' + contagem(alvo, agora);
        if (el.textContent !== t) el.textContent = t;
      }
    }
  }
  // chegou a hora: o envelope destrava sozinho, com animação
  function destravar(id) {
    const li = box.querySelector(`[data-env="${CSS.escape(id)}"]`);
    const l = dados?.para_mim?.find((x) => x.id === id);
    if (!li || !l) return;
    li.outerHTML = envelope(l);
    const novo = box.querySelector(`[data-env="${CSS.escape(id)}"] .envelope`);
    if (!novo) return;
    novo.classList.add('destrava');
    novo.querySelector('.env-corpo')?.insertAdjacentHTML('beforeend', '<span class="env-cai" aria-hidden="true">🔓</span>');
    novo.addEventListener('animationend', (e) => {
      if (e.target === novo) novo.classList.remove('destrava');
      else if (e.target.classList.contains('env-cai')) e.target.remove();
    });
  }

  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-escrever]')) return escrever(null);
    const env = e.target.closest('[data-ler]');
    if (env) { const l = dados.para_mim.find((x) => x.id === env.dataset.ler); if (l) (l.openedAt ? mostrar(l) : abrir(l)); return; }
    const li = e.target.closest('.minha');
    const l = li && dados.minhas.find((x) => x.id === li.dataset.id);
    if (!l) return;
    if (e.target.closest('[data-editar]')) escrever(l);
    else mostrar(l, { minha: true });
  });

  // ===== abrir (uma vez só) =====
  async function abrir(l) {
    const ok = await confirmar({
      emoji: '💌',
      titulo: 'Abrir agora?',
      texto: `“Abra quando ${quandoTxt(l)}”. Ela só abre uma vez, como surpresa — ${nomeDe(l.from)} vai saber que você abriu.`,
      sim: 'Abrir 💌',
      nao: 'Agora não',
    });
    if (!ok) return;
    mexeu += 1;
    const req = api(`/nos/letters/${encodeURIComponent(l.id)}/open`, { method: 'POST' });
    const anim = animarEnvelope(l);
    try {
      const r = await req;
      Object.assign(l, r.letter || r);
      if (!l.openedAt) l.openedAt = new Date().toISOString();
      salvarCache();
      render();
      anim.revelar(l);
    } catch (e) {
      anim.cancelar();
      if (e.status === 403 && e.message === 'ainda não') {
        toast(`Ainda não 🔒 ${l.opensAt ? 'ela só abre em ' + diaHora(l.opensAt) : ''}`);
        atualizar();
      } else toast('Não deu para abrir: ' + e.message);
    }
  }

  // envelope abre (aba gira, carta sobe) e vira a carta
  function animarEnvelope(l) {
    const f = folha(`<div class="abrindo"><div class="env-grande">
        <div class="eg-fundo"></div><div class="eg-carta"><span>${esc(l.title)}</span></div>
        <div class="eg-frente"></div><div class="eg-aba"></div><div class="eg-selo">❤</div></div>
      <p class="abrindo-txt">abrindo…</p></div>`, { classe: 'carta-folha' });
    const env = f.corpo.querySelector('.env-grande');
    requestAnimationFrame(() => requestAnimationFrame(() => env.classList.add('abrir')));
    const t0 = performance.now();
    return {
      revelar(carta) {
        const esperar = Math.max(0, 1300 - (performance.now() - t0));
        setTimeout(() => { f.corpo.innerHTML = papel(carta); f.el.classList.add('lendo'); confete(30); }, esperar);
      },
      cancelar() { f.fechar(); },
    };
  }

  function papel(l) {
    return `<article class="papel">
      <p class="papel-quando">abra quando ${esc(quandoTxt(l))} ${quandoEmoji(l)}</p>
      <h2>${esc(l.title)}</h2>
      <div class="papel-texto">${esc(l.text || '').replace(/\n/g, '<br>') || '<em>(sem texto)</em>'}</div>
      <p class="papel-ass">com amor,<br>${esc(nomeDe(l.from))} 💛</p>
      <p class="papel-data">escrita em ${dataLonga(hojeISO(new Date(l.createdAt || Date.now())))}${l.openedAt ? ` · aberta ${quando(l.openedAt)}` : l.opensAt ? ` · abre em ${esc(diaHora(l.opensAt))}` : ''}</p></article>`;
  }
  function mostrar(l) {
    const f = folha(papel(l), { classe: 'carta-folha lendo' });
    return f;
  }

  // ===== escrever / editar (só o autor, só antes de aberta) =====
  function escrever(l) {
    const f = folha(`<form class="form">
      <p class="rotulo">Abra quando…</p>
      <div class="chips">${Object.entries(QUANDO).map(([k, v]) => `<label class="chip"><input type="radio" name="when" value="${k}" ${(l?.when || 'saudade') === k ? 'checked' : ''}><span>${v.emoji} ${k === 'outro' ? 'outro…' : esc(v.txt)}</span></label>`).join('')}</div>
      <label class="outro-quando" ${l?.when === 'outro' ? '' : 'hidden'}>Quando?<input name="whenText" maxlength="80" value="${esc(l?.whenText || '')}" placeholder="ex.: passar na prova"></label>
      <label>Título<input name="titulo" required maxlength="80" value="${esc(l?.title || '')}" placeholder="ex.: pra te lembrar do nosso dia"></label>
      <label>Carta<textarea name="texto" rows="8" required maxlength="5000" class="texto-carta" placeholder="escreva com o coração…">${esc(l?.text || '')}</textarea></label>
      <div class="hora-box">
        <p class="rotulo">⏰ só pode abrir a partir de… <small>(opcional)</small></p>
        <div class="hora-atalhos">${atalhos(agoraSrv() ?? Date.now()).map((a) => `<button type="button" class="hora-chip" data-hora="${paraInput(a.d)}">${esc(a.txt)}</button>`).join('')}</div>
        <div class="hora-linha"><input type="datetime-local" name="abreEm" step="60" aria-label="dia e hora para poder abrir" value="${l?.opensAt ? paraInput(new Date(l.opensAt)) : ''}">
          <button type="button" class="mini-btn hora-limpar" data-sem-hora>sem hora</button></div>
        <p class="hora-dica" aria-live="polite"></p>
      </div>
      <div class="acoes">${l ? '<button type="button" class="btn perigo" data-apagar>Apagar</button>' : ''}
        <button class="btn primario" type="submit">${l ? 'Salvar' : 'Fechar o envelope 💌'}</button></div></form>`,
    { titulo: l ? 'Editar carta' : `Carta para ${nomeDe(S.other) || 'você sabe quem'}` });
    const form = f.corpo.querySelector('form');
    const outroBox = form.querySelector('.outro-quando');
    form.addEventListener('change', () => { outroBox.hidden = form.elements.when.value !== 'outro'; });
    const horaIn = form.elements.abreEm;
    const horaAntes = horaIn.value;
    const outroNome = nomeDe(l?.to || S.other) || 'quem recebe';
    function horaUi() {
      const v = horaIn.value;
      form.querySelectorAll('[data-hora]').forEach((b) => b.classList.toggle('ativo', b.dataset.hora === v));
      form.querySelector('[data-sem-hora]').hidden = !v;
      const d = v ? new Date(v) : null;
      form.querySelector('.hora-dica').innerHTML = d && !Number.isNaN(d.getTime())
        ? `🔒 ${esc(outroNome)} só consegue abrir a partir de <strong>${esc(bonita(d))}</strong>`
        : 'sem hora: dá para abrir quando quiser';
    }
    const agora0 = agoraSrv() ?? Date.now();
    horaIn.min = paraInput(new Date(agora0 + 5 * MIN_MS));
    horaIn.max = paraInput(new Date(agora0 + 30 * 365 * DIA_MS));
    horaIn.addEventListener('input', horaUi);
    form.addEventListener('click', (e) => {
      const b = e.target.closest('[data-hora]');
      if (b) { horaIn.value = b.dataset.hora; horaUi(); return; }
      if (e.target.closest('[data-sem-hora]')) { horaIn.value = ''; horaUi(); }
    });
    horaUi();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const el = form.elements;
      const body = { when: el.when.value, whenText: el.when.value === 'outro' ? el.whenText.value.trim() || null : null, title: el.titulo.value.trim(), text: el.texto.value.trim() };
      if (!body.title || !body.text) return;
      if (!l || horaIn.value !== horaAntes) {
        const d = horaIn.value ? new Date(horaIn.value) : null;
        if (d && (Number.isNaN(d.getTime()) || d.getTime() <= (agoraSrv() ?? Date.now()))) { toast('Essa hora já passou ⏰ escolha uma no futuro'); return; }
        body.opensAt = d ? d.toISOString() : null;
      }
      f.fechar();
      if (l) editar(l, body); else criar(body);
    });
    form.querySelector('[data-apagar]')?.addEventListener('click', async () => {
      f.fechar();
      if (!(await confirmar({ titulo: `Apagar “${l.title}”?`, texto: 'Ela ainda não foi aberta — some de vez.', sim: 'Apagar', perigo: true, emoji: '🗑️' }))) return;
      mexeu += 1;
      const antes = dados.minhas;
      dados.minhas = dados.minhas.filter((x) => x !== l);
      render();
      try { await api('/nos/letters/' + encodeURIComponent(l.id), { method: 'DELETE' }); salvarCache(); } catch (err) { dados.minhas = antes; render(); toast('Não deu para apagar: ' + err.message); }
    });
  }

  async function criar(body) {
    mexeu += 1;
    const clientId = uid();
    const l = { id: 'tmp-' + clientId, from: S.me, to: S.other, ...body, openedAt: null, createdAt: new Date().toISOString() };
    dados = dados || { para_mim: [], minhas: [] };
    dados.minhas = [l, ...dados.minhas];
    render();
    try {
      const r = await api('/nos/letters', { method: 'POST', body: { clientId, ...body } });
      Object.assign(l, r.letter || r);
      salvarCache();
      render();
      toast('Carta guardada no envelope 💌');
    } catch (e) {
      dados.minhas = dados.minhas.filter((x) => x !== l);
      render();
      toast('Não deu para guardar: ' + e.message);
    }
  }

  async function editar(l, body) {
    mexeu += 1;
    const antes = { ...l };
    Object.assign(l, body);
    render();
    try {
      const r = await api('/nos/letters/' + encodeURIComponent(l.id), { method: 'PUT', body });
      Object.assign(l, r.letter || r);
      salvarCache();
      render();
      toast('Carta atualizada 💌');
    } catch (e) {
      Object.assign(l, antes);
      render();
      toast(e.status === 409 ? 'Ela já foi aberta — não dá mais para mudar 💛' : 'Não deu para salvar: ' + e.message);
      if (e.status === 409) atualizar();
    }
  }

  async function atualizar() {
    const m0 = mexeu;
    try {
      if (!S.me) await carregarMe();
      const p0 = performance.now();
      const r = await api('/nos/letters');
      if (r?.now) acertarRelogio(r.now, p0, performance.now());
      else relogioReserva();
      if (!vivo || mexeu !== m0) return;
      dados = { para_mim: r.para_mim || [], minhas: r.minhas || [] };
      salvarCache();
      render();
    } catch (e) {
      if (!dados && vivo) { dados = { para_mim: [], minhas: [] }; render(); }
      if (e.status !== 401) toast('Sem conexão — mostrando o que eu lembro');
    }
  }

  render();
  atualizar();
  return { destroy() { vivo = false; pararRelogio(); }, atualizar };
}
