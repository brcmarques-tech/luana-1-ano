// 📍 Lugares para ir / comer: nome, cidade, link e foto opcionais, quem sugeriu,
// "fomos!" com data, a nota dos dois e foto — e o atalho para pôr a cidade no mapa.
import { folha, confirmar } from '../../fotos/js/nucleo.js';
import {
  toast, esc, S, nomeDe, avatarSrc, fotoSrc, uid, colecao, criarOtimista, editarOtimista, apagarOtimista,
  notasLadoALado, ligarEstrelas, pintarVeredito, veredito, notaCurta, dataBonita, hojeISO, campoFoto, esperarFoto,
  confete, chips, vazio, cache, EMBED,
} from './comum.js';

const col = colecao({ chave: 'lugares', caminho: '/listas/lugares', campo: 'lugares' });
const CAMINHO = '/listas/lugares';
let filtro = cache.get('listas.lugares.filtro') || 'ir';
let viva = null;

export function preCarregar() { if (!col.carregou) col.recarregar(); }
let tRe = null;
export function aoMudarServidor() { clearTimeout(tRe); tRe = setTimeout(() => col.recarregar(), 200); }

const outro = () => S.other || (S.me === 'bruno' ? 'luana' : 'bruno');
const mapaHref = (cidade) => `/chat/mapa/?cidade=${encodeURIComponent(cidade || '')}`;
const linkCurto = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'link'; } };

// no iframe do Mais, o mapa é outra aba do site: pede a troca (a cidade vai junto)
function ligarMapa(raiz) {
  raiz.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-mapa]');
    if (!a || !EMBED) return;
    e.preventDefault();
    try { window.parent.postMessage({ type: 'nos:tab', tab: 'mapa', cidade: a.dataset.mapa }, location.origin); } catch { /* nada */ }
  });
}

export function montar(view) {
  view.innerHTML = '<div id="l-corpo"></div>';
  const corpo = view.querySelector('#l-corpo');
  ligarMapa(corpo);

  corpo.addEventListener('click', (e) => {
    const f = e.target.closest('[data-filtro]');
    if (f) { filtro = f.dataset.filtro; cache.set('listas.lugares.filtro', filtro); pintar(); return; }
    if (e.target.closest('[data-novo]')) { abrirForm(null); return; }
    const fom = e.target.closest('[data-fomos]');
    if (fom) { abrirFomos(fom.dataset.fomos); return; }
    if (e.target.closest('a')) return;
    const c = e.target.closest('[data-id]');
    if (c) abrirDetalhe(c.dataset.id);
  });

  function cartao(l) {
    const foto = l.fomos && l.fotoFomosId ? l.fotoFomosId : l.fotoId;
    const v = l.fomos ? veredito(l.notas) : null;
    return `<article class="lugar${l._pend ? ' pend' : ''}${l.fomos ? ' fomos' : ''}" data-id="${esc(l.id)}" tabindex="0" role="button" aria-label="${esc(l.nome)}">
      <span class="lugar-foto">${foto ? `<img src="${esc(fotoSrc({ id: foto }, { w: 400 }))}" alt="" loading="lazy" decoding="async">` : '<span aria-hidden="true">📍</span>'}</span>
      <span class="lugar-txt">
        <strong>${esc(l.nome)}</strong>
        ${l.cidade ? `<small>📌 ${esc(l.cidade)}</small>` : ''}
        <small class="quem"><img class="av" src="${avatarSrc(l.sugeridoPor)}" alt="" width="18" height="18">${l.sugeridoPor === S.me ? 'você sugeriu' : esc(nomeDe(l.sugeridoPor)) + ' sugeriu'}</small>
        ${l.fomos ? `<small class="fomos-linha">✅ fomos ${esc(dataBonita(l.fomosEm))}${notaCurta(l.notas) ? ' · ' + notaCurta(l.notas) : ''} ${v.emoji}</small>` : ''}
      </span>
      <span class="lugar-acoes">
        ${l.link ? `<a class="chip" href="${esc(l.link)}" target="_blank" rel="noopener noreferrer">🔗 ${esc(linkCurto(l.link))}</a>` : ''}
        ${l.fomos
          ? (l.cidade ? `<a class="chip" href="${esc(mapaHref(l.cidade))}" data-mapa="${esc(l.cidade)}">🗺️ mapa</a>` : '')
          : `<button type="button" class="btn mini primary" data-fomos="${esc(l.id)}" ${l._pend ? 'disabled' : ''}>✅ Fomos!</button>`}
      </span>
    </article>`;
  }

  function pintar() {
    if (!col.itens) {
      corpo.innerHTML = '<div class="lista-sk"><span class="sk"></span><span class="sk"></span><span class="sk"></span></div>';
      return;
    }
    const ir = col.itens.filter((l) => !l.fomos);
    const fomos = col.itens.filter((l) => l.fomos).sort((a, b) => String(b.fomosEm || '').localeCompare(String(a.fomosEm || '')));
    const lista = filtro === 'ir' ? ir : fomos;
    corpo.innerHTML = `
      <button type="button" class="btn primary largo" data-novo>＋ Novo lugar</button>
      ${chips([{ v: 'ir', rotulo: '🧭 Para ir', n: ir.length }, { v: 'fomos', rotulo: '✅ Fomos!', n: fomos.length }], filtro)}
      ${lista.length ? `<div class="lugares">${lista.map(cartao).join('')}</div>`
        : filtro === 'ir'
          ? vazio('🗺️', 'Nenhum lugar ainda', 'Aquele restaurante, a cachoeira, o bar novo… guardem aqui e marquem “fomos!” quando forem.')
          : vazio('🥂', 'Ainda não foram em nenhum', 'Quando forem num lugar da lista, toquem em “✅ Fomos!”.')}
      ${col.erro && !col.carregou ? '<p class="res-aviso">Sem conexão — mostrando o que estava guardado.</p>' : ''}`;
  }

  corpo.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-id]')) abrirDetalhe(e.target.dataset.id); });
  const solta = col.aoMudar(() => { pintar(); viva?.aoMudar?.(); });
  pintar();
  col.recarregar();
  viva = {};
  return { destroy() { solta(); viva = null; } };
}

// ===================== novo / editar =====================
function abrirForm(id) {
  const l = id ? col.achar(id) : null;
  let sugeriu = l?.sugeridoPor || S.me;
  const foto = campoFoto({ fotoId: l?.fotoId || null, rotulo: 'Foto do lugar (opcional)' });
  folha(`<h2 class="folha-titulo">${l ? '✏️ Editar lugar' : '📍 Novo lugar'}</h2>
    <label>Nome<input data-nome maxlength="120" value="${esc(l?.nome || '')}" placeholder="ex.: Cantina da Nonna" autocomplete="off"></label>
    <label>Cidade<input data-cidade maxlength="120" value="${esc(l?.cidade || '')}" placeholder="ex.: Curitiba" autocomplete="off"></label>
    <label>Link (opcional)<input data-link type="url" inputmode="url" maxlength="500" value="${esc(l?.link || '')}" placeholder="instagram, site, maps…" autocomplete="off"></label>
    <label>Anotação (opcional)<textarea data-texto maxlength="4000" rows="2" placeholder="o que pedir, quando abre…">${esc(l?.texto || '')}</textarea></label>
    <div class="campo-rotulo">Foto</div><div data-foto></div>
    <div class="campo-rotulo">Quem sugeriu</div>
    <div class="seg mini" data-sug>${['bruno', 'luana'].map((u) => `<button type="button" data-u="${u}" class="${u === sugeriu ? 'on' : ''}">${u === S.me ? 'Eu' : esc(nomeDe(u))}</button>`).join('')}</div>
    <div class="folha-acoes"><button type="button" class="btn ghost" data-v="0">Cancelar</button><button type="button" class="btn primary" data-salvar>${l ? 'Salvar' : 'Adicionar'}</button></div>`,
  (el, fechar) => {
    el.querySelector('[data-foto]').append(foto.el);
    const nome = el.querySelector('[data-nome]');
    if (!l) setTimeout(() => nome.focus(), 250);
    el.addEventListener('click', async (e) => {
      const u = e.target.closest('[data-u]');
      if (u) { sugeriu = u.dataset.u; el.querySelectorAll('[data-u]').forEach((x) => x.classList.toggle('on', x === u)); return; }
      if (e.target.closest('[data-v="0"]')) { fechar(); return; }
      const b = e.target.closest('[data-salvar]');
      if (!b) return;
      const dados = {
        nome: nome.value.trim(),
        cidade: el.querySelector('[data-cidade]').value.trim() || null,
        link: el.querySelector('[data-link]').value.trim() || null,
        texto: el.querySelector('[data-texto]').value.trim() || null,
        sugeridoPor: sugeriu,
      };
      if (!dados.nome) { nome.classList.add('faltando'); nome.focus(); return; }
      if (dados.link && !/^(https?:\/\/)?[^\s/$.?#][^\s]*\.[^\s]+/i.test(dados.link)) { toast('Esse link não parece um endereço'); return; }
      const fotoId = await esperarFoto(foto, b);
      if (fotoId === undefined) return;
      dados.fotoId = fotoId || null;
      fechar();
      if (l) editarOtimista(col, CAMINHO, l.id, dados, dados, 'lugar');
      else criarOtimista(col, CAMINHO, { clientId: uid(), ...dados }, 'lugar').then(() => toast('Guardado 📍'), () => {});
    });
  });
}

// ===================== fomos! =====================
function abrirFomos(id) {
  const l = col.achar(id);
  if (!l) return;
  let nota = l.notas?.[S.me] || 0;
  const foto = campoFoto({ fotoId: l.fotoFomosId || null, rotulo: 'Foto de lá (opcional)' });
  folha(`<h2 class="folha-titulo">✅ Fomos no ${esc(l.nome)}!</h2>
    <label>Quando?<input type="date" data-data value="${esc(l.fomosEm || hojeISO())}" max="${hojeISO()}"></label>
    <div class="campo-rotulo">Sua nota</div><div data-est>${notasEstrelas(nota)}</div>
    <div class="campo-rotulo">Foto de lá</div><div data-foto></div>
    <div class="folha-acoes"><button type="button" class="btn ghost" data-v="0">Cancelar</button><button type="button" class="btn primary" data-salvar>Salvar 🥂</button></div>`,
  (el, fechar) => {
    el.querySelector('[data-foto]').append(foto.el);
    ligarEstrelas(el.querySelector('[data-est]'), nota, (n) => { nota = n || 0; });
    el.addEventListener('click', async (e) => {
      if (e.target.closest('[data-v="0"]')) { fechar(); return; }
      const b = e.target.closest('[data-salvar]');
      if (!b) return;
      const fotoId = await esperarFoto(foto, b);
      if (fotoId === undefined) return;
      const data = el.querySelector('[data-data]').value || hojeISO();
      const corpo = { fomos: true, fomosEm: data, nota: nota || null, fotoFomosId: fotoId || null };
      fechar();
      const r = await editarOtimista(col, CAMINHO, id, { fomos: true, fomosEm: data, fotoFomosId: fotoId || null, notas: { ...l.notas, [S.me]: nota || null } }, corpo, 'lugar');
      if (!r) return;
      confete(36);
      oferecerMapa(r);
    });
  }, { classe: 'curta' });
}

function notasEstrelas(n) {
  let h = '<span class="estrelas editavel grande" role="radiogroup" aria-label="sua nota">';
  for (let i = 1; i <= 5; i++) h += `<button type="button" class="est${n && i <= n ? ' on' : ''}" data-est="${i}" role="radio" aria-checked="${n === i}" aria-label="${i} estrela${i > 1 ? 's' : ''}">★</button>`;
  return h + '</span>';
}

// depois do "fomos!": oferece pôr a cidade no mapa (só um link; o mapa é de outra aba)
function oferecerMapa(l) {
  folha(`<div class="oferta-mapa"><div class="grande">🗺️</div>
      <h2 class="folha-titulo">Colocar no mapa?</h2>
      <p class="folha-texto">${l.cidade ? `Marquem <strong>${esc(l.cidade)}</strong> no nosso mapa, com as fotos de lá.` : 'Abram o nosso mapa e marquem a cidade de vocês.'}</p>
      <div class="folha-acoes"><button type="button" class="btn ghost" data-v="0">Agora não</button>
      <a class="btn primary" href="${esc(mapaHref(l.cidade))}" data-mapa="${esc(l.cidade || '')}">🗺️ Abrir o mapa</a></div></div>`,
  (el, fechar) => {
    ligarMapa(el);
    el.addEventListener('click', (e) => { if (e.target.closest('[data-v="0"]') || (EMBED && e.target.closest('a[data-mapa]'))) fechar(); });
  }, { classe: 'curta' });
}

// ===================== detalhe =====================
function abrirDetalhe(id) {
  const l0 = col.achar(id);
  if (!l0) return;
  if (l0._pend) { toast('Salvando… um instante'); return; }
  folha('<div data-det></div>', (el, fechar) => {
    const box = el.querySelector('[data-det]');
    const pintar = (tudo = true) => {
      const l = col.achar(id);
      if (!l) { fechar(); return; }
      if (!tudo && l.fomos) {
        const notas = box.querySelector('[data-notas]');
        if (notas) {
          const o = outro();
          const tmp = document.createElement('div');
          tmp.innerHTML = notasLadoALado(l.notas);
          notas.querySelector(`[data-lado="${o}"]`)?.replaceWith(tmp.querySelector(`[data-lado="${o}"]`));
          pintarVeredito(notas, l.notas);
          return;
        }
      }
      const fotos = [l.fotoId, l.fotoFomosId].filter(Boolean);
      box.innerHTML = `
        ${fotos.length ? `<div class="det-fotos">${fotos.map((f) => `<img src="${esc(fotoSrc({ id: f }, { w: 400 }))}" alt="" loading="lazy">`).join('')}</div>` : ''}
        <h2 class="folha-titulo">${esc(l.nome)}</h2>
        <p class="muted pequeno">${l.cidade ? '📌 ' + esc(l.cidade) + ' · ' : ''}💡 ${l.sugeridoPor === S.me ? 'você sugeriu' : esc(nomeDe(l.sugeridoPor)) + ' sugeriu'}</p>
        ${l.texto ? `<p class="det-texto">${esc(l.texto)}</p>` : ''}
        <div class="det-links">
          ${l.link ? `<a class="chip" href="${esc(l.link)}" target="_blank" rel="noopener noreferrer">🔗 ${esc(linkCurto(l.link))}</a>` : ''}
          ${l.fomos && l.cidade ? `<a class="chip" href="${esc(mapaHref(l.cidade))}" data-mapa="${esc(l.cidade)}">🗺️ colocar no mapa</a>` : ''}
        </div>
        ${l.fomos ? `<h3 class="det-h">✅ Fomos ${esc(dataBonita(l.fomosEm))}</h3><div data-notas>${notasLadoALado(l.notas)}</div>` : ''}
        <div class="folha-acoes">
          <button type="button" class="btn perigo" data-apagar>🗑</button>
          ${l.fomos ? '<button type="button" class="btn ghost" data-desfazer>↩︎ Ainda não fomos</button><button type="button" class="btn ghost" data-fomos>📷 Data e foto</button>' : '<button type="button" class="btn primary" data-fomos>✅ Fomos!</button>'}
          <button type="button" class="btn ghost" data-editar>✏️ Editar</button>
        </div>`;
      const minhas = box.querySelector('[data-minhas-estrelas]');
      if (minhas) {
        ligarEstrelas(minhas, l.notas?.[S.me] || 0, (n) => {
          const notas = { ...col.achar(id).notas, [S.me]: n };
          pintarVeredito(box.querySelector('[data-notas]'), notas);
          editarOtimista(col, CAMINHO, id, { notas }, { nota: n }, 'lugar');
        });
      }
    };
    pintar();
    ligarMapa(box);
    if (viva) viva.aoMudar = () => pintar(false);
    box.addEventListener('click', async (e) => {
      if (e.target.closest('[data-editar]')) { fechar(); setTimeout(() => abrirForm(id), 180); return; }
      if (e.target.closest('[data-fomos]')) { fechar(); setTimeout(() => abrirFomos(id), 180); return; }
      if (e.target.closest('[data-desfazer]')) { editarOtimista(col, CAMINHO, id, { fomos: false, fomosEm: null }, { fomos: false }, 'lugar'); return; }
      if (e.target.closest('[data-apagar]')) {
        const l = col.achar(id);
        if (await confirmar('Apagar este lugar?', `“${l?.nome}” sai da lista dos dois.`, 'Apagar', true)) { fechar(); apagarOtimista(col, CAMINHO, id); }
      }
    });
  }).then(() => { if (viva) viva.aoMudar = null; });
}
