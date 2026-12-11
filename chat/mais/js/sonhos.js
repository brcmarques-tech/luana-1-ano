// 🌠 Lista de sonhos — o que querem viver juntos; ao realizar, "como foi?" com
// fotos e data → POST /nos/dreams/:id/done (a API cria o momento na linha do tempo).
import { api, cache, uid, fotoUrl, nomeDe } from './api.js';
import { esc, toast, folha, confirmar, confete, hojeISO, dataLonga, EMOJIS } from './ui.js';
import { criarEnvio } from './envio.js';

export function montar(box) {
  let sonhos = cache.get('dreams') || null;
  let vivo = true;
  let mexeu = 0; // mudanças locais: um GET que saiu antes delas não as atropela
  const salvarCache = () => cache.set('dreams', (sonhos || []).map((d) => ({ ...d, photos: (d.photos || []).map(({ localUrl, ...p }) => p) })));

  function cartao(d) {
    return `<li class="sonho ${d.done ? 'feito' : ''}" data-id="${esc(d.id)}">
      <span class="sonho-emoji">${esc(d.emoji || '🌠')}</span>
      <span class="sonho-txt"><strong>${esc(d.title)}</strong>${d.text ? `<small>${esc(d.text)}</small>` : ''}
        ${d.done ? `<em>realizado em ${dataLonga(d.doneAt)} ✨</em>` : d.createdBy ? `<em>ideia ${d.createdBy === 'luana' ? 'da' : 'do'} ${esc(nomeDe(d.createdBy))}</em>` : ''}</span>
      ${d.done ? '' : '<button type="button" class="btn realizar" data-realizar>realizamos! ✨</button>'}
      <button type="button" class="sonho-mais" data-editar aria-label="Editar">⋯</button>
      ${d.done && d.photos?.length ? `<div class="sonho-fotos">${d.photos.slice(0, 6).map((p) => `<img src="${esc(fotoUrl(p))}" alt="" loading="lazy" ${p.thumb ? `style="background-image:url('${p.thumb}')"` : ''}>`).join('')}${d.photos.length > 6 ? `<span class="mais-fotos">+${d.photos.length - 6}</span>` : ''}</div>` : ''}
    </li>`;
  }

  function render() {
    if (!vivo) return;
    const lista = sonhos || [];
    const abertos = lista.filter((d) => !d.done).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    const feitos = lista.filter((d) => d.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
    box.innerHTML = `<div class="sonhos">
      <p class="intro">tudo que a gente ainda vai viver junto 🌠</p>
      <button type="button" class="btn primario largo" data-novo>+ novo sonho</button>
      ${!sonhos ? '<div class="carregando"><span></span><span></span><span></span></div>'
        : !lista.length ? '<div class="vazio-grande"><div>🌠</div><p>A lista está vazia.<br>Qual é o primeiro sonho de vocês?</p></div>' : ''}
      ${abertos.length ? `<h2 class="sec-titulo">esperando por nós · ${abertos.length}</h2><ul class="lista-sonhos">${abertos.map(cartao).join('')}</ul>` : ''}
      ${feitos.length ? `<h2 class="sec-titulo">realizados · ${feitos.length} ✨</h2><ul class="lista-sonhos">${feitos.map(cartao).join('')}</ul>` : ''}
    </div>`;
  }

  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-novo]')) return editar(null);
    const li = e.target.closest('[data-id]');
    const d = li && sonhos?.find((x) => x.id === li.dataset.id);
    if (!d) return;
    if (e.target.closest('[data-realizar]')) realizar(d);
    else if (e.target.closest('[data-editar]')) editar(d);
  });

  // ===== criar / editar / apagar =====
  function editar(d) {
    const f = folha(`<form class="form">
      <label>Sonho<input name="title" required maxlength="100" value="${esc(d?.title || '')}" placeholder="ex.: ver a aurora boreal"></label>
      <label>Emoji<input name="emoji" maxlength="8" class="emoji-in" value="${esc(d?.emoji || '🌠')}"></label>
      <div class="emojis">${EMOJIS.map((x) => `<button type="button" data-emoji="${x}">${x}</button>`).join('')}</div>
      <label>Detalhes <span class="opc">(opcional)</span><textarea name="text" rows="3" maxlength="500" placeholder="como imaginam esse dia?">${esc(d?.text || '')}</textarea></label>
      <div class="acoes">${d ? '<button type="button" class="btn perigo" data-apagar>Apagar</button>' : ''}
        <button class="btn primario" type="submit">${d ? 'Salvar' : 'Adicionar 🌠'}</button></div></form>`,
    { titulo: d ? 'Editar sonho' : 'Novo sonho' });
    const form = f.corpo.querySelector('form');
    form.addEventListener('click', (e) => {
      const b = e.target.closest('[data-emoji]');
      if (b) form.elements.emoji.value = b.dataset.emoji;
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const body = { title: form.elements.title.value.trim(), emoji: form.elements.emoji.value.trim() || null, text: form.elements.text.value.trim() || null };
      if (!body.title) return;
      f.fechar();
      if (d) atualizarSonho(d, body); else criar(body);
    });
    form.querySelector('[data-apagar]')?.addEventListener('click', async () => {
      f.fechar();
      if (!(await confirmar({ titulo: `Apagar “${d.title}”?`, sim: 'Apagar', perigo: true, emoji: '🗑️' }))) return;
      mexeu += 1;
      const antes = sonhos;
      sonhos = sonhos.filter((x) => x !== d);
      render();
      try { await api('/nos/dreams/' + encodeURIComponent(d.id), { method: 'DELETE' }); salvarCache(); } catch (err) { sonhos = antes; render(); toast('Não deu para apagar: ' + err.message); }
    });
  }

  async function criar(body) {
    mexeu += 1;
    const clientId = uid();
    const d = { id: 'tmp-' + clientId, ...body, done: false, doneAt: null, photos: [], createdBy: null, createdAt: new Date().toISOString() };
    sonhos = [...(sonhos || []), d];
    render();
    try {
      const r = await api('/nos/dreams', { method: 'POST', body: { clientId, ...body } });
      Object.assign(d, r.dream || r);
      salvarCache();
      render();
      toast('Sonho anotado 🌠');
    } catch (e) {
      sonhos = sonhos.filter((x) => x !== d);
      render();
      toast('Não deu para salvar: ' + e.message);
    }
  }

  async function atualizarSonho(d, body) {
    mexeu += 1;
    const antes = { ...d };
    Object.assign(d, body);
    render();
    try {
      const r = await api('/nos/dreams/' + encodeURIComponent(d.id), { method: 'PUT', body });
      Object.assign(d, r.dream || r);
      salvarCache();
      render();
    } catch (e) {
      Object.assign(d, antes);
      render();
      toast('Não deu para salvar: ' + e.message);
    }
  }

  // ===== realizar: "como foi?" =====
  function realizar(d) {
    let envio = null;
    const f = folha(`<div class="form como-foi">
      <p class="como-foi-titulo">${esc(d.emoji || '🌠')} ${esc(d.title)}</p>
      <label>Quando foi?<input type="date" name="quando" value="${hojeISO()}" max="${hojeISO()}"></label>
      <p class="rotulo">Fotos desse dia <span class="opc">(opcional)</span></p>
      <div class="envio-box"></div>
      <div class="acoes"><button type="button" class="btn primario largo" data-salvar>Realizamos! ✨</button></div></div>`,
    { titulo: 'Como foi? 💛', aoFechar: () => envio?.destroy() });
    const botao = f.corpo.querySelector('[data-salvar]');
    const pintaBotao = (c) => {
      botao.disabled = !!c.andando;
      botao.textContent = c.andando ? `esperando ${c.andando} foto${c.andando > 1 ? 's' : ''}…` : c.prontas ? `Realizamos! ✨ (${c.prontas} foto${c.prontas > 1 ? 's' : ''})` : 'Realizamos! ✨';
    };
    envio = criarEnvio(f.corpo.querySelector('.envio-box'), { aoMudar: pintaBotao });
    botao.addEventListener('click', async () => {
      const c = envio.contar();
      if (c.falhas && !(await confirmar({ titulo: `${c.falhas} foto${c.falhas > 1 ? 's' : ''} não foi${c.falhas > 1 ? 'ram' : ''}`, texto: 'Salvar sem elas?', sim: 'Salvar assim', nao: 'Voltar' }))) return;
      const fotos = envio.fotos();
      const dia = f.corpo.querySelector('[name=quando]').value || hojeISO();
      const doneAt = new Date(dia + 'T12:00:00-03:00').toISOString();
      f.fechar();
      concluir(d, fotos, doneAt);
    });
  }

  async function concluir(d, fotos, doneAt) {
    mexeu += 1;
    const antes = { ...d };
    Object.assign(d, { done: true, doneAt, photos: fotos });
    render();
    confete();
    const li = box.querySelector(`[data-id="${CSS.escape(d.id)}"]`);
    li?.classList.add('acabou-de-realizar');
    li?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    try {
      const r = await api(`/nos/dreams/${encodeURIComponent(d.id)}/done`, { method: 'POST', body: { photoIds: fotos.map((p) => p.id), doneAt } });
      const novo = r.dream || r;
      // mantém a prévia local enquanto a foto do servidor não carregou
      const locais = new Map(fotos.map((p) => [p.id, p.localUrl]));
      Object.assign(d, novo, { photos: (novo.photos || fotos).map((p) => ({ ...p, localUrl: locais.get(p.id) })) });
      salvarCache();
      render();
      toast(r.moment ? 'Realizado! Virou um momento na linha do tempo 💛' : 'Realizado! ✨', 3600);
    } catch (e) {
      Object.assign(d, antes);
      render();
      toast('Não deu para marcar: ' + e.message);
    }
  }

  async function atualizar() {
    const m0 = mexeu;
    try {
      const r = await api('/nos/dreams');
      if (!vivo || mexeu !== m0) return;
      sonhos = r.dreams || r;
      salvarCache();
      render();
    } catch (e) {
      if (!sonhos && vivo) { sonhos = []; render(); }
      if (e.status !== 401) toast('Sem conexão — mostrando o que eu lembro');
    }
  }

  render();
  atualizar();
  return { destroy() { vivo = false; }, atualizar };
}
