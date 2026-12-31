// Peças comuns da página "Nossas listas": coleção com cache + otimista, estrelas,
// veredito do casal, foto com envio (5 sinais) e datas.
// Base (login, API, folha, toast, tempo real) vem de chat/fotos/js/nucleo.js.
import { api, cache, toast, esc, S, nomeDe, avatarSrc, fotoSrc, uid, EMBED } from '../../fotos/js/nucleo.js';
import { criarFila, recusa, textoProgresso, ligarSoltar, ACEITA } from '../../fotos/js/envio.js';

export { api, cache, toast, esc, S, nomeDe, avatarSrc, fotoSrc, uid, EMBED };

// ===================== coleção (lista do servidor com cache local) =====================
/**
 * colecao({ chave, caminho, campo }) — lê do cache na hora, revalida pela rede,
 * e não deixa uma resposta velha apagar uma mudança otimista ainda no ar.
 */
export function colecao({ chave, caminho, campo }) {
  const c = {
    itens: cache.get('listas.' + chave) || null,
    carregou: false,
    erro: null,
    emVoo: 0,
    sujo: false,
    ouvintes: new Set(),
    aoMudar(f) { c.ouvintes.add(f); return () => c.ouvintes.delete(f); },
    avisar() {
      if (c.itens) cache.set('listas.' + chave, c.itens.filter((x) => !x._pend));
      for (const f of [...c.ouvintes]) { try { f(); } catch (e) { console.error(e); } }
    },
    async recarregar() {
      if (c.emVoo) { c.sujo = true; return; }
      try {
        const r = await api(caminho);
        if (c.emVoo) { c.sujo = true; return; } // chegou escrita no meio: pede de novo depois
        const pend = (c.itens || []).filter((x) => x._pend);
        c.itens = [...pend, ...(r[campo] || [])];
        c.carregou = true;
        c.erro = null;
      } catch (e) {
        if (e.status === 401) return;
        c.erro = e;
      }
      c.avisar();
    },
    /** roda uma escrita contando como "no ar"; ao terminar a última, revalida se pediram. */
    async escrever(fn) {
      c.emVoo++;
      try { return await fn(); } finally {
        c.emVoo--;
        if (!c.emVoo && c.sujo) { c.sujo = false; c.recarregar(); }
      }
    },
    trocar(id, novo) {
      if (!c.itens) c.itens = [];
      const i = c.itens.findIndex((x) => x.id === id || (novo.clientId && x.clientId === novo.clientId));
      if (i >= 0) c.itens[i] = novo; else c.itens.unshift(novo);
      c.avisar();
    },
    tirar(id) {
      if (!c.itens) return;
      c.itens = c.itens.filter((x) => x.id !== id);
      c.avisar();
    },
    achar: (id) => (c.itens || []).find((x) => x.id === id),
  };
  return c;
}

/**
 * criação otimista: entra na hora com _pend; troca pela resposta; some (com aviso) se falhar.
 * dados precisa ter clientId.
 */
export async function criarOtimista(col, caminho, dados, campo, local = {}) {
  const tmp = { ...dados, ...local, id: 'tmp-' + dados.clientId, _pend: true, createdBy: S.me, createdAt: new Date().toISOString() };
  col.trocar(tmp.id, tmp);
  try {
    const r = await col.escrever(() => api(caminho, { method: 'POST', body: dados }));
    const novo = r[campo];
    if (!col.itens) col.itens = [];
    col.itens = col.itens.filter((x) => x.id !== tmp.id && x.id !== novo.id);
    col.itens.unshift(novo);
    col.avisar();
    return r;
  } catch (e) {
    col.tirar(tmp.id);
    toast('Não salvou: ' + (e.message || 'erro'));
    throw e;
  }
}

/** edição otimista: aplica já; volta atrás se o servidor recusar. */
export async function editarOtimista(col, caminho, id, patchLocal, corpo, campo) {
  const antes = col.achar(id);
  if (!antes) return null;
  col.trocar(id, { ...antes, ...patchLocal });
  try {
    const r = await col.escrever(() => api(`${caminho}/${id}`, { method: 'PUT', body: corpo }));
    col.trocar(id, r[campo]);
    return r[campo];
  } catch (e) {
    if (e.status === 404) col.tirar(id); else col.trocar(id, antes);
    toast('Não salvou: ' + (e.message || 'erro'));
    return null;
  }
}

export async function apagarOtimista(col, caminho, id) {
  const antes = col.achar(id);
  col.tirar(id);
  try {
    await col.escrever(() => api(`${caminho}/${id}`, { method: 'DELETE' }));
    return true;
  } catch (e) {
    if (e.status !== 404 && antes) col.trocar(id, antes);
    if (e.status !== 404) toast('Não apagou: ' + (e.message || 'erro'));
    return false;
  }
}

// ===================== estrelas e veredito =====================
export function estrelasHtml(n, { editavel = false, rotulo = 'nota' } = {}) {
  let h = `<span class="estrelas${editavel ? ' editavel' : ''}" role="${editavel ? 'radiogroup' : 'img'}" aria-label="${esc(rotulo)}: ${n || 0} de 5">`;
  for (let i = 1; i <= 5; i++) {
    const on = n && i <= n;
    h += editavel
      ? `<button type="button" class="est${on ? ' on' : ''}" data-est="${i}" role="radio" aria-checked="${n === i}" aria-label="${i} estrela${i > 1 ? 's' : ''}">★</button>`
      : `<span class="est${on ? ' on' : ''}" aria-hidden="true">★</span>`;
  }
  return h + '</span>';
}

/** liga as estrelas editáveis: tocar na mesma tira a nota. */
export function ligarEstrelas(el, atual, aoEscolher) {
  let n = atual || 0;
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-est]');
    if (!b) return;
    const v = Number(b.dataset.est);
    n = v === n ? 0 : v;
    el.querySelectorAll('.est').forEach((s, i) => { s.classList.toggle('on', i < n); s.setAttribute('aria-checked', String(i + 1 === n)); });
    el.querySelector('.estrelas')?.setAttribute('aria-label', `sua nota: ${n} de 5`);
    if (navigator.vibrate) navigator.vibrate(8);
    aoEscolher(n || null);
  });
}

/** o que o casal achou, com as duas notas. */
export function veredito(notas) {
  const b = notas?.bruno || 0;
  const l = notas?.luana || 0;
  if (!b && !l) return { emoji: '⭐', texto: 'Deem suas notas!' };
  if (!b || !l) return { emoji: '⏳', texto: `Falta a nota ${!b ? 'do ' + nomeDe('bruno') : 'da ' + nomeDe('luana')}` };
  const media = (b + l) / 2;
  if (Math.abs(b - l) >= 3) return { emoji: '😅', texto: 'Opiniões opostas — rende conversa!', media };
  if (b === 5 && l === 5) return { emoji: '💛', texto: 'Favorito do casal!', media };
  if (b >= 4 && l >= 4) return { emoji: '😍', texto: 'Os dois amaram', media };
  if (media >= 3) return { emoji: '🙂', texto: 'Valeu a pena', media };
  if (media >= 2) return { emoji: '😐', texto: 'Mais ou menos', media };
  return { emoji: '🙈', texto: 'Furada — esquece esse', media };
}

/** as duas notas lado a lado (+ comentário), a minha editável. */
export function notasLadoALado(notas, comentarios = null, { comComentario = false } = {}) {
  const lado = (u) => {
    const eu = u === S.me;
    const c = comentarios?.[u] || '';
    return `<div class="nota-lado${eu ? ' eu' : ''}" data-lado="${u}">
      <div class="nota-quem"><img class="av" src="${avatarSrc(u)}" alt="" width="28" height="28"><strong>${eu ? 'Você' : esc(nomeDe(u))}</strong></div>
      <div class="nota-est" ${eu ? 'data-minhas-estrelas' : ''}>${estrelasHtml(notas?.[u] || 0, { editavel: eu, rotulo: eu ? 'sua nota' : 'nota ' + nomeDe(u) })}</div>
      ${comComentario ? (eu
        ? `<textarea class="nota-coment" data-meu-coment maxlength="4000" rows="2" placeholder="o que você achou?">${esc(c)}</textarea>`
        : `<p class="nota-coment-outro">${c ? '“' + esc(c) + '”' : '<span class="muted">sem comentário ainda</span>'}</p>`) : ''}
    </div>`;
  };
  // eu sempre à esquerda
  const ordem = S.me === 'luana' ? ['luana', 'bruno'] : ['bruno', 'luana'];
  const v = veredito(notas);
  return `<div class="notas">${ordem.map(lado).join('')}</div>
    <div class="veredito" data-veredito><span class="veredito-emoji">${v.emoji}</span><span><small>veredito do casal</small><strong>${esc(v.texto)}</strong>${v.media ? `<em>média ${String(v.media).replace('.', ',')} ★</em>` : ''}</span></div>`;
}

export function pintarVeredito(el, notas) {
  const box = el.querySelector('[data-veredito]');
  if (!box) return;
  const v = veredito(notas);
  box.innerHTML = `<span class="veredito-emoji">${v.emoji}</span><span><small>veredito do casal</small><strong>${esc(v.texto)}</strong>${v.media ? `<em>média ${String(v.media).replace('.', ',')} ★</em>` : ''}</span>`;
}

export const notaCurta = (notas) => {
  const p = [];
  for (const u of ['bruno', 'luana']) if (notas?.[u]) p.push(`${nomeDe(u)[0]} ${notas[u]}★`);
  return p.join(' · ');
};

// ===================== datas =====================
const TZ = 'America/Sao_Paulo';
export const hojeISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export function dataBonita(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const ano = String(y) === hojeISO().slice(0, 4) ? '' : ` ${y}`;
  return `${d} ${MESES[m - 1]}${ano}`;
}

// ===================== dinheiro =====================
export const reais = (v) => (v == null ? '' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: v % 1 ? 2 : 0 }));

// ===================== foto (uma por campo) com os 5 sinais =====================
const fila = criarFila({ paralelo: 2, aoMudar: (it) => it._ui?.() });

/**
 * Campo de foto: prévia na hora, anel com % e tempo, "tentar de novo" na própria foto,
 * área de soltar no computador. Devolve { el, valor(): Promise<photoId|null>, ocupado() }.
 * fotoId inicial = foto já salva (mostra a média).
 */
export function campoFoto({ fotoId = null, rotulo = 'Foto (opcional)' } = {}) {
  const el = document.createElement('div');
  el.className = 'campo-foto';
  let atual = fotoId;
  let item = null;
  const pintar = () => {
    let dentro;
    if (item) {
      const erro = item.estado === 'erro';
      dentro = `<img src="${esc(item.previa || '')}" alt="">
        <div class="envio${erro ? ' erro' : ''}">${erro
          ? `<div><div>⚠️ ${esc(item.erro || 'falhou')}</div><button type="button" class="tentar" data-tentar>Tentar de novo</button></div>`
          : item.estado === 'pronto' ? '' : `<div><span class="anel" style="--p:${item.pct || 0}" data-t="${item.pct || 0}%"></span><small class="envio-txt">${esc(textoProgresso(item))}</small></div>`}</div>`;
    } else if (atual) {
      dentro = `<img src="${esc(fotoSrc({ id: atual }, { w: 400 }))}" alt="">`;
    } else {
      dentro = `<span class="campo-foto-vazio"><span aria-hidden="true">📷</span>${esc(rotulo)}<small>toque para escolher · ou solte aqui</small></span>`;
    }
    el.innerHTML = `<label class="campo-foto-alvo">${dentro}<input type="file" accept="${ACEITA}" hidden></label>
      ${atual || item ? '<button type="button" class="campo-foto-x" data-tirar aria-label="Tirar a foto">✕</button>' : ''}`;
  };
  const escolher = (files) => {
    const f = files?.[0];
    if (!f) return;
    const r = recusa(f);
    if (r) { toast(r); return; }
    if (item && item.estado !== 'pronto') fila.remover(item);
    [item] = fila.adicionar([f]);
    item._ui = pintar;
    item.feito.then((p) => { atual = p.id; pintar(); }, () => {});
    pintar();
  };
  el.addEventListener('change', (e) => { if (e.target.type === 'file') escolher(e.target.files); });
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-tentar]')) { e.preventDefault(); fila.tentarDeNovo(item); }
    else if (e.target.closest('[data-tirar]')) {
      e.preventDefault();
      if (item && item.estado !== 'pronto') fila.remover(item);
      item = null;
      atual = null;
      pintar();
    }
  });
  ligarSoltar(el, escolher);
  pintar();
  return {
    el,
    ocupado: () => !!item && item.estado !== 'pronto' && item.estado !== 'erro',
    falhou: () => item?.estado === 'erro',
    /** espera o envio terminar. */
    async valor() {
      if (item && item.estado !== 'pronto') { try { await item.feito; } catch { return undefined; } }
      return atual;
    },
  };
}

/** botão salvar que espera a foto: mostra o progresso nele. */
export async function esperarFoto(campo, botao) {
  if (!campo) return null;
  if (campo.falhou()) { toast('A foto não subiu — toque em "Tentar de novo" ou tire a foto'); return undefined; }
  if (campo.ocupado()) {
    const txt = botao.textContent;
    botao.disabled = true;
    botao.textContent = 'esperando a foto…';
    const v = await campo.valor();
    botao.disabled = false;
    botao.textContent = txt;
    if (v === undefined || campo.falhou()) { toast('A foto não subiu — tente de novo'); return undefined; }
    return v;
  }
  return campo.valor();
}

// ===================== confete leve =====================
const CORES = ['#ff5e8a', '#ffd93d', '#ffffff', '#e0436e', '#c9a7ff'];
export function confete(n = 40) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.getElementById('confete');
  if (!box) return;
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + '%';
    p.style.background = CORES[i % CORES.length];
    p.style.setProperty('--x', (Math.random() * 120 - 60) + 'px');
    p.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
    p.style.animationDuration = 1.8 + Math.random() * 1.4 + 's';
    p.style.animationDelay = Math.random() * 0.25 + 's';
    box.appendChild(p);
    setTimeout(() => p.remove(), 3800);
  }
}

/** chip de filtro: [{ v, rotulo, n }]. Até 3 chips: têm que caber na tela (360 px) sem rolar. */
export const chips = (lista, atual, attr = 'data-filtro') =>
  `<div class="chips${lista.length <= 3 ? ' cabem' : ''}" role="tablist">${lista.map((c) => `<button type="button" class="chip-f${c.v === atual ? ' on' : ''}" ${attr}="${c.v}" role="tab" aria-selected="${c.v === atual}">${c.rotulo}${c.n != null ? ` <b>${c.n}</b>` : ''}</button>`).join('')}</div>`;

export const vazio = (emoji, titulo, texto, extra = '') =>
  `<div class="vazio"><div class="grande">${emoji}</div><h3>${esc(titulo)}</h3><p>${esc(texto)}</p>${extra}</div>`;
