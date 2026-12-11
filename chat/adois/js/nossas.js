// "＋ nossa frase": os dois escrevem frases do "quem é mais provável", pares do "isso ou aquilo"
// e palavras do "desenha e adivinha" — entram no sorteio junto com as do banco (com vez garantida).
// REST: GET/POST /adois/itens, DELETE /adois/itens/:id. UI otimista com clientId.
import { API_URL, store } from '../../js/config.js';
import { S, esc, nome, toast, som } from './app.js';

const TIPOS = {
  provavel: { rotulo: 'mais provável', vazio: 'nenhuma frase de vocês ainda', ph: 'de… (ex.: de dormir no meio do Zomboid)', botao: '＋ adicionar frase' },
  isso: { rotulo: 'isso ou aquilo', vazio: 'nenhum par de vocês ainda', ph: 'isso…', ph2: 'ou aquilo…', botao: '＋ adicionar par' },
  desenho: { rotulo: 'desenho', vazio: 'nenhuma palavra de vocês ainda', ph: 'uma palavra pra desenhar', botao: '＋ adicionar palavra' },
};

let itens = store.get('adois.itens') || [];
let aberto = null; // { fundo, tipo }

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2));

async function req(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: { Authorization: 'Bearer ' + S.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('sem conexão');
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((Array.isArray(j.message) ? j.message[0] : j.message) || 'erro ' + res.status);
  return j;
}

export const contar = () => itens.filter((x) => !x.falhou).length;

export async function recarregar() {
  try {
    const r = await req('/adois/itens');
    const pendentes = itens.filter((x) => x.pendente || x.falhou);
    itens = [...r.itens, ...pendentes];
    store.set('adois.itens', r.itens);
    if (aberto) pintarLista();
    window.__adois?.render?.();
  } catch { /* fica o cache */ }
}

const textoDe = (x) => (x.tipo === 'isso' ? `${x.texto} <i>ou</i> ${x.b}` : x.tipo === 'provavel' ? `Quem é mais provável${x.texto}` : x.texto);

function pintarLista() {
  const { fundo, tipo } = aberto;
  const t = TIPOS[tipo];
  fundo.querySelectorAll('[data-aba]').forEach((b) => b.classList.toggle('sel', b.dataset.aba === tipo));
  const form = fundo.querySelector('.nf-form');
  if (form.dataset.tipo !== tipo) {
    form.dataset.tipo = tipo;
    form.innerHTML = `<input name="a" type="text" maxlength="${tipo === 'provavel' ? 110 : tipo === 'isso' ? 60 : 30}" placeholder="${esc(t.ph)}" autocomplete="off" />
      ${tipo === 'isso' ? `<input name="b" type="text" maxlength="60" placeholder="${esc(t.ph2)}" autocomplete="off" />` : ''}
      <button type="submit" class="btn primario">${t.botao}</button>`;
  }
  const meus = itens.filter((x) => x.tipo === tipo).slice().reverse();
  fundo.querySelector('.nf-lista').innerHTML = meus.length
    ? meus.map((x) => `<li class="${x.pendente ? 'pendente' : ''} ${x.falhou ? 'falhou' : ''}" data-id="${esc(x.id || x.clientId)}">
        <span class="nf-txt">${x.tipo === 'isso' ? `${esc(x.texto)} <i>ou</i> ${esc(x.b)}` : esc(x.tipo === 'provavel' ? x.texto : x.texto)}
        <small>${x.falhou ? `não salvou (${esc(x.falhou)}) · <button type="button" class="nf-tentar">tentar de novo</button>` : x.pendente ? 'salvando…' : `por ${x.createdBy === S.eu ? 'você' : nome(x.createdBy)}`}</small></span>
        ${!x.pendente && (x.createdBy === S.eu || x.falhou) ? '<button type="button" class="nf-apagar" aria-label="apagar">✕</button>' : ''}</li>`).join('')
    : `<li class="nf-vazio">${t.vazio} — escrevam coisas que só vocês entendem 💛</li>`;
}

async function salvar(item) {
  item.pendente = true;
  item.falhou = null;
  pintarLista();
  try {
    const r = await req('/adois/itens', { method: 'POST', body: { clientId: item.clientId, tipo: item.tipo, texto: item.texto, b: item.b || undefined } });
    Object.assign(item, r.item, { pendente: false, falhou: null });
    som('acerto');
    store.set('adois.itens', itens.filter((x) => !x.pendente && !x.falhou));
  } catch (e) {
    item.pendente = false;
    item.falhou = e.message;
  }
  if (aberto) pintarLista();
  window.__adois?.render?.();
}

export function abrir(tipo = 'provavel', aoFechar) {
  if (aberto) return;
  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo';
  fundo.innerHTML = `<div class="folha" role="dialog" aria-modal="true" aria-label="Nossas frases">
    <div class="folha-alca" aria-hidden="true"></div>
    <div class="folha-topo"><h2>nossas frases 💛</h2><button type="button" class="folha-x" aria-label="Fechar">✕</button></div>
    <p class="nf-sub">o que vocês escreverem entra no sorteio dos jogos</p>
    <div class="nf-abas">${Object.entries(TIPOS).map(([k, t]) => `<button type="button" data-aba="${k}">${t.rotulo}</button>`).join('')}</div>
    <form class="nf-form"></form>
    <ul class="nf-lista"></ul></div>`;
  document.body.appendChild(fundo);
  requestAnimationFrame(() => fundo.classList.add('on'));
  aberto = { fundo, tipo };
  pintarLista();
  const fechar = () => {
    if (!aberto) return;
    aberto = null;
    fundo.classList.remove('on');
    setTimeout(() => fundo.remove(), 260);
    aoFechar?.();
  };
  fundo.addEventListener('click', (e) => {
    if (e.target === fundo || e.target.closest('.folha-x')) return fechar();
    const aba = e.target.closest('[data-aba]');
    if (aba) { aberto.tipo = aba.dataset.aba; pintarLista(); return; }
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    const x = itens.find((i) => (i.id || i.clientId) === li.dataset.id);
    if (!x) return;
    if (e.target.closest('.nf-tentar')) salvar(x);
    else if (e.target.closest('.nf-apagar')) apagar(x);
  });
  fundo.querySelector('.nf-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const a = f.elements.a.value.trim();
    const b = f.elements.b?.value.trim();
    if (!a || (aberto.tipo === 'isso' && !b)) { toast(aberto.tipo === 'isso' ? 'escreva as duas opções' : 'escreva primeiro 😉'); return; }
    let texto = a;
    if (aberto.tipo === 'provavel') {
      // mesma arrumação do servidor, pra prévia otimista já sair certa
      texto = texto.replace(/^(quem (é|e) (o )?mais prov(á|a)vel)\s*/i, '').replace(/^(\.\.\.|…)\s*/, '');
      if (!/^d[eoa]s?\s/i.test(texto)) texto = 'de ' + texto;
      if (!/[?!]$/.test(texto)) texto += '?';
      texto = '…' + texto.charAt(0).toLowerCase() + texto.slice(1);
    }
    const item = { clientId: uid(), tipo: aberto.tipo, texto, b: b || null, createdBy: S.eu };
    itens.push(item);
    f.reset();
    f.elements.a.focus();
    salvar(item);
  });
  return fechar;
}

async function apagar(x) {
  const i = itens.indexOf(x);
  if (i < 0) return;
  itens.splice(i, 1);
  pintarLista();
  if (!x.id) return; // nunca chegou no servidor
  try {
    await req('/adois/itens/' + x.id, { method: 'DELETE' });
    store.set('adois.itens', itens.filter((y) => !y.pendente && !y.falhou));
  } catch (e) {
    itens.splice(i, 0, x);
    toast(e.message || 'não deu pra apagar');
    if (aberto) pintarLista();
  }
  window.__adois?.render?.();
}

export { textoDe };
