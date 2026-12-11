// 🎁 Ideias de presente SECRETAS: cada um tem a sua lista para o outro, e o outro nunca vê
// (o servidor só devolve as do dono e o aviso em tempo real só vai para o dono).
import { folha, confirmar } from '../../fotos/js/nucleo.js';
import { toast, esc, S, nomeDe, avatarSrc, uid, colecao, criarOtimista, editarOtimista, apagarOtimista, reais, dataBonita, chips, vazio, cache } from './comum.js';

const col = colecao({ chave: 'presentes', caminho: '/listas/presentes', campo: 'presentes' });
const CAMINHO = '/listas/presentes';
const OCASIOES = { aniversario: '🎂 Aniversário', natal: '🎄 Natal', namoro: '💑 Namoro', 'sem-motivo': '🎁 Sem motivo' };
let filtro = 'todas';

export function preCarregar() { if (!col.carregou) col.recarregar(); }
let tRe = null;
export function aoMudarServidor() { clearTimeout(tRe); tRe = setTimeout(() => col.recarregar(), 200); }

const outro = () => S.other || (S.me === 'bruno' ? 'luana' : 'bruno');
const artigo = (u) => (u === 'luana' ? 'a' : 'o');
const linkCurto = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'link'; } };

export function montar(view) {
  view.innerHTML = '<div id="p-corpo"></div>';
  const corpo = view.querySelector('#p-corpo');
  corpo.addEventListener('click', (e) => {
    const f = e.target.closest('[data-filtro]');
    if (f) { filtro = f.dataset.filtro; pintar(); return; }
    if (e.target.closest('[data-novo]')) { abrirForm(null); return; }
    const d = e.target.closest('[data-dei]');
    if (d) {
      const p = col.achar(d.dataset.dei);
      if (!p || p._pend) return;
      const dado = !p.dado;
      editarOtimista(col, CAMINHO, p.id, { dado, dadoEm: dado ? new Date().toISOString().slice(0, 10) : null }, { dado }, 'presente');
      if (dado) toast(`Deu! ${nomeDe(outro())} vai amar 💛`);
      return;
    }
    if (e.target.closest('a')) return;
    const c = e.target.closest('[data-id]');
    if (c) abrirForm(c.dataset.id);
  });

  const cartao = (p) => `<article class="presente${p.dado ? ' dado' : ''}${p._pend ? ' pend' : ''}" data-id="${esc(p.id)}">
      <button type="button" class="check${p.dado ? ' on' : ''}" data-dei="${esc(p.id)}" aria-pressed="${p.dado}" aria-label="${p.dado ? 'Desmarcar já dei' : 'Marcar já dei'}">✓</button>
      <span class="presente-txt"><strong>${esc(p.titulo)}</strong>
        <small>${esc(OCASIOES[p.ocasiao] || '')}${p.preco != null ? ' · ~' + esc(reais(p.preco)) : ''}${p.dado && p.dadoEm ? ' · dei ' + esc(dataBonita(p.dadoEm)) : ''}</small>
        ${p.texto ? `<em>${esc(p.texto)}</em>` : ''}</span>
      ${p.link ? `<a class="chip" href="${esc(p.link)}" target="_blank" rel="noopener noreferrer">🔗 ${esc(linkCurto(p.link))}</a>` : ''}
    </article>`;

  function pintar() {
    const o = outro();
    const topo = `<div class="segredo"><span aria-hidden="true">🤫</span><span><strong>Só você vê esta lista</strong><small>Ideias de presente para ${artigo(o)} ${esc(nomeDe(o))} — ${artigo(o) === 'a' ? 'ela' : 'ele'} nunca vê nada daqui.</small></span>
      <img class="av" src="${avatarSrc(o)}" alt="" width="36" height="36"></div>`;
    if (!col.itens) {
      corpo.innerHTML = topo + '<div class="lista-sk"><span class="sk"></span><span class="sk"></span><span class="sk"></span></div>';
      return;
    }
    const todos = col.itens;
    const porOc = (k) => todos.filter((p) => !p.dado && p.ocasiao === k).length;
    const vis = todos.filter((p) => filtro === 'todas' || p.ocasiao === filtro);
    const falta = vis.filter((p) => !p.dado);
    const dados = vis.filter((p) => p.dado);
    const total = falta.reduce((s, p) => s + (p.preco || 0), 0);
    corpo.innerHTML = `${topo}
      <button type="button" class="btn primary largo" data-novo>＋ Nova ideia</button>
      ${chips([{ v: 'todas', rotulo: 'Todas', n: todos.filter((p) => !p.dado).length }, ...Object.entries(OCASIOES).map(([k, v]) => ({ v: k, rotulo: v, n: porOc(k) || null }))], filtro)}
      ${falta.length ? `<div class="presentes">${falta.map(cartao).join('')}</div>
        ${total ? `<p class="total muted pequeno">Tudo junto dá uns <strong>${esc(reais(total))}</strong> 💸</p>` : ''}`
        : vazio('💡', dados.length ? 'Tudo dado por aqui!' : 'Nenhuma ideia ainda', `Viu algo que ${artigo(o) === 'a' ? 'ela' : 'ele'} ia amar? Anote aqui antes de esquecer.`)}
      ${dados.length ? `<details class="dados"><summary>✓ Já dei (${dados.length})</summary><div class="presentes">${dados.map(cartao).join('')}</div></details>` : ''}
      ${col.erro && !col.carregou ? '<p class="res-aviso">Sem conexão — mostrando o que estava guardado.</p>' : ''}`;
  }
  const solta = col.aoMudar(pintar);
  pintar();
  col.recarregar();
  return { destroy() { solta(); } };
}

function abrirForm(id) {
  const p = id ? col.achar(id) : null;
  if (p?._pend) { toast('Salvando… um instante'); return; }
  let ocasiao = p?.ocasiao || (filtro !== 'todas' ? filtro : 'sem-motivo');
  folha(`<h2 class="folha-titulo">${p ? '✏️ Editar ideia' : '🎁 Nova ideia'}</h2>
    <p class="folha-texto pequeno">🤫 só você vê</p>
    <label>O quê?<input data-tit maxlength="120" value="${esc(p?.titulo || '')}" placeholder="ex.: aquele livro da Jane Austen" autocomplete="off"></label>
    <div class="linha-campos">
      <label>Preço aprox. (R$)<input data-preco inputmode="decimal" maxlength="12" value="${p?.preco != null ? esc(String(p.preco).replace('.', ',')) : ''}" placeholder="ex.: 120" autocomplete="off"></label>
    </div>
    <label>Link (opcional)<input data-link type="url" inputmode="url" maxlength="500" value="${esc(p?.link || '')}" placeholder="onde vende" autocomplete="off"></label>
    <div class="campo-rotulo">Ocasião</div>
    <div class="chips" data-oc>${Object.entries(OCASIOES).map(([k, v]) => `<button type="button" class="chip-f${k === ocasiao ? ' on' : ''}" data-o="${k}">${v}</button>`).join('')}</div>
    <label>Anotação (opcional)<textarea data-texto maxlength="4000" rows="2" placeholder="tamanho, cor, onde vi…">${esc(p?.texto || '')}</textarea></label>
    <div class="folha-acoes">${p ? '<button type="button" class="btn perigo" data-apagar>🗑</button>' : ''}<button type="button" class="btn ghost" data-v="0">Cancelar</button><button type="button" class="btn primary" data-salvar>${p ? 'Salvar' : 'Guardar'}</button></div>`,
  (el, fechar) => {
    const tit = el.querySelector('[data-tit]');
    if (!p) setTimeout(() => tit.focus(), 250);
    el.addEventListener('click', async (e) => {
      const o = e.target.closest('[data-o]');
      if (o) { ocasiao = o.dataset.o; el.querySelectorAll('[data-o]').forEach((x) => x.classList.toggle('on', x === o)); return; }
      if (e.target.closest('[data-v="0"]')) { fechar(); return; }
      if (e.target.closest('[data-apagar]')) {
        if (await confirmar('Apagar esta ideia?', '', 'Apagar', true)) { fechar(); apagarOtimista(col, CAMINHO, p.id); }
        return;
      }
      if (!e.target.closest('[data-salvar]')) return;
      const titulo = tit.value.trim();
      if (!titulo) { tit.classList.add('faltando'); tit.focus(); return; }
      const precoTxt = el.querySelector('[data-preco]').value.trim().replace(/[R$\s]/g, '');
      let preco = null;
      if (precoTxt) {
        preco = Number(precoTxt.includes(',') ? precoTxt.replace(/\./g, '').replace(',', '.') : precoTxt);
        if (!Number.isFinite(preco) || preco < 0) { toast('Preço inválido'); return; }
      }
      const dados = { titulo, preco, link: el.querySelector('[data-link]').value.trim() || null, ocasiao, texto: el.querySelector('[data-texto]').value.trim() || null };
      fechar();
      if (p) editarOtimista(col, CAMINHO, p.id, dados, dados, 'presente');
      else criarOtimista(col, CAMINHO, { clientId: uid(), ...dados }, 'presente', { dono: S.me, dado: false }).then(() => toast('Guardado no segredo 🤫'), () => {});
    });
  });
}
