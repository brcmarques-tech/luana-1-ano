// 💌 Cartas "abra quando…" — envelopes fechados para você; as que você escreveu
// com "aberta em …" ou "ainda fechada". Abrir é uma vez só (surpresa).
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

export function montar(box) {
  let dados = cache.get('letters') || null; // { para_mim, minhas }
  let vivo = true;
  let mexeu = 0; // mudanças locais: um GET que saiu antes delas não as atropela
  const salvarCache = () => cache.set('letters', dados);

  function envelope(l) {
    const aberta = !!l.openedAt;
    return `<li><button type="button" class="envelope ${aberta ? 'aberta' : ''}" data-ler="${esc(l.id)}">
      <span class="env-corpo"><span class="env-aba"></span><span class="env-selo">${aberta ? '💛' : '❤'}</span></span>
      <span class="env-quando"><small>abra quando</small>${esc(quandoTxt(l))} ${quandoEmoji(l)}</span>
      <span class="env-titulo">${esc(l.title)}</span>
      <span class="env-de">${aberta ? `aberta ${quando(l.openedAt)}` : `de ${esc(nomeDe(l.from))}`}</span></button></li>`;
  }
  function minha(l) {
    const aberta = !!l.openedAt;
    return `<li class="minha ${aberta ? 'aberta' : ''}" data-id="${esc(l.id)}">
      <span class="minha-emoji">${quandoEmoji(l)}</span>
      <span class="minha-txt"><strong>${esc(l.title)}</strong><small>abra quando ${esc(quandoTxt(l))}</small>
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
      toast('Não deu para abrir: ' + e.message);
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
      <p class="papel-data">escrita em ${dataLonga(hojeISO(new Date(l.createdAt || Date.now())))}${l.openedAt ? ` · aberta ${quando(l.openedAt)}` : ''}</p></article>`;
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
      <div class="acoes">${l ? '<button type="button" class="btn perigo" data-apagar>Apagar</button>' : ''}
        <button class="btn primario" type="submit">${l ? 'Salvar' : 'Fechar o envelope 💌'}</button></div></form>`,
    { titulo: l ? 'Editar carta' : `Carta para ${nomeDe(S.other) || 'você sabe quem'}` });
    const form = f.corpo.querySelector('form');
    const outroBox = form.querySelector('.outro-quando');
    form.addEventListener('change', () => { outroBox.hidden = form.elements.when.value !== 'outro'; });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const el = form.elements;
      const body = { when: el.when.value, whenText: el.when.value === 'outro' ? el.whenText.value.trim() || null : null, title: el.titulo.value.trim(), text: el.texto.value.trim() };
      if (!body.title || !body.text) return;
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
      const r = await api('/nos/letters');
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
  return { destroy() { vivo = false; }, atualizar };
}
