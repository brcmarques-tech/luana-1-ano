// Momentos da linha do tempo: estado compartilhado pelas abas Linha e Fotos.
// Tudo otimista: a tela muda na hora (id 'tmp-<clientId>'), a rede confirma por baixo,
// e cada momento sincroniza em série (fotos que terminam de subir viram PUT photoIds).
import { api, cache, uid, S, toast, folha, esc, MESES, nomeMes, mesAtual, mesDe, aoAtualizar } from './nucleo.js';

const K = 'linha.momentos';
export const M = { lista: [], carregado: false, lugares: {}, erroCarga: null };

const subs = new Set();
export function aoMudar(fn) { subs.add(fn); return () => subs.delete(fn); }
let emitT = null;
function emitir(ev = {}) {
  if (ev.agora) { for (const f of [...subs]) { try { f(ev); } catch (e) { console.error(e); } } return; }
  cancelAnimationFrame(emitT);
  emitT = requestAnimationFrame(() => { for (const f of [...subs]) { try { f(ev); } catch (e) { console.error(e); } } });
}

let salvarT = null;
function salvar() {
  clearTimeout(salvarT);
  salvarT = setTimeout(() => {
    const limpos = M.lista
      .filter((m) => !m.id.startsWith('tmp-'))
      .map(({ _erro, _sujo, _indo, _apagado, ...m }) => ({ ...m, photos: m.photos.filter((p) => !p._up) }));
    cache.set(K, limpos);
    const lugares = cache.get('linha.lugares');
    if (JSON.stringify(lugares) !== JSON.stringify(M.lugares)) cache.set('linha.lugares', M.lugares);
  }, 200);
}

export const chave = (m) => `${m.month}-${String(m.day || 0).padStart(2, '0')}-${m.createdAt || ''}`;
export const ordenados = () => [...M.lista].sort((a, b) => (chave(a) < chave(b) ? -1 : chave(a) > chave(b) ? 1 : 0));

let iniciado = false;
export function iniciar() {
  if (iniciado) return;
  iniciado = true;
  const c = cache.get(K);
  if (Array.isArray(c)) M.lista = c;
  M.lugares = cache.get('linha.lugares', {}) || {};
  aoAtualizar((p) => {
    if (p.kind === 'moment' || p.kind === 'reconnect' || p.kind === 'photo') carregar().catch(() => {});
    if (p.kind === 'place') carregarLugares();
  });
}

let emVoo = null;
/** GET /nos/timeline — junta com o que ainda está só aqui (tmp, pendentes). */
export function carregar() {
  if (emVoo) return emVoo;
  emVoo = api('/nos/timeline')
    .then((r) => {
      const locais = new Map(M.lista.map((m) => [m.clientId || m.id, m]));
      const porId = new Map(M.lista.map((m) => [m.id, m]));
      const nova = [];
      for (const sm of r.moments || []) {
        const loc = porId.get(sm.id) || (sm.clientId && locais.get(sm.clientId));
        if (loc && (loc._indo || loc._sujo || loc.photos.some((p) => p._up) || loc._erro)) {
          aplicarServidor(loc, sm);
          nova.push(loc);
        } else if (loc && loc._apagado) {
          // apagado aqui, o DELETE ainda vai
        } else nova.push(sm);
      }
      // os que ainda não chegaram ao servidor
      for (const m of M.lista) if (m.id.startsWith('tmp-') && !m._apagado && !nova.includes(m)) nova.push(m);
      M.lista = nova;
      M.carregado = true;
      M.erroCarga = null;
      salvar();
      emitir({ tipo: 'carga' });
      return M.lista;
    })
    .catch((e) => { M.erroCarga = e; emitir({ tipo: 'erro' }); throw e; })
    .finally(() => { emVoo = null; });
  return emVoo;
}

export function carregarLugares() {
  return api('/nos/places')
    .then((r) => {
      const l = {};
      for (const p of r.places || []) l[p.id] = p.city || p.title || p.admin1Name || p.countryName || 'um lugar';
      M.lugares = l;
      salvar();
      emitir({ tipo: 'lugares' });
    })
    .catch(() => { /* mapa ainda não existe: sem selo */ });
}

function aplicarServidor(m, sm) {
  const local = { title: m.title, text: m.text, month: m.month, day: m.day, placeId: m.placeId };
  const pend = m.photos.filter((p) => p._up);
  const porId = new Map((sm.photos || []).map((p) => [p.id, p]));
  let fotos;
  if (!m._sujo && !pend.length) fotos = sm.photos || [];
  else fotos = m.photos.map((p) => porId.get(p.id) || p);
  const ant = m.id;
  Object.assign(m, sm, { photos: fotos });
  if (m._sujo) Object.assign(m, local);
  if (ant !== m.id) {
    // um GET que chegou no meio do POST pode ter trazido a cópia do servidor: fica só esta
    M.lista = M.lista.filter((x) => x === m || x.id !== m.id);
    emitir({ tipo: 'id', de: ant, para: m.id, agora: true });
  }
}

function sincronizar(m) {
  m._sujo = true;
  if (m._indo) return;
  m._indo = true;
  m._erro = null;
  emitir();
  (async () => {
    while (m._sujo) {
      m._sujo = false;
      const photoIds = m.photos.filter((p) => !p._up).map((p) => p.id);
      try {
        let r;
        if (m.id.startsWith('tmp-')) {
          const corpo = { clientId: m.clientId, month: m.month, title: m.title, photoIds };
          if (m.day) corpo.day = m.day;
          if (m.text) corpo.text = m.text;
          if (m.placeId) corpo.placeId = m.placeId;
          r = await api('/nos/timeline', { method: 'POST', body: corpo });
          if (m._apagado) { // apagaram enquanto criava
            await api('/nos/timeline/' + r.moment.id, { method: 'DELETE' }).catch(() => {});
            break;
          }
        } else {
          r = await api('/nos/timeline/' + m.id, {
            method: 'PUT',
            body: { month: m.month, day: m.day || null, title: m.title, text: m.text || null, placeId: m.placeId || null, photoIds },
          });
        }
        aplicarServidor(m, r.moment);
      } catch (e) {
        m._erro = e.status === 0 ? 'sem conexão' : e.message || 'falhou';
        m._sujo = false;
        toast(`Não salvou “${m.title}” — ${m._erro}. Toque em tentar de novo.`);
        break;
      }
    }
    m._indo = false;
    salvar();
    emitir();
  })();
}

function ligarPendentes(m, itens) {
  for (const it of itens) {
    it.feito
      .then((foto) => {
        const k = m.photos.findIndex((p) => p.id === it.id);
        if (k < 0) return; // tiraram a foto do momento
        m.photos[k] = foto;
        sincronizar(m);
      })
      .catch(() => {
        m.photos = m.photos.filter((p) => p.id !== it.id);
        emitir();
      });
  }
}
const marcador = (it) => ({ id: it.id, _up: it, thumb: null, width: null, height: null });

/** cria (otimista). fotos = Photo[] já salvas; pendentes = itens da fila ainda subindo. */
export function criar({ clientId, month, day = null, title, text = null, placeId = null, fotos = [], pendentes = [] }) {
  clientId ||= uid();
  const ja = M.lista.find((x) => x.clientId === clientId);
  if (ja) return ja;
  const agora = new Date().toISOString();
  const m = {
    id: 'tmp-' + clientId, clientId, month, day: day || null, title, text: text || null, placeId: placeId || null,
    photos: [...fotos, ...pendentes.map(marcador)], createdBy: S.me, createdAt: agora, updatedAt: agora,
  };
  M.lista.push(m);
  ligarPendentes(m, pendentes);
  emitir({ tipo: 'novo', id: m.id, agora: true });
  sincronizar(m);
  return m;
}

/** edita (otimista). fotos = lista final das já salvas, na ordem; pendentes = novas subindo. */
export function editar(m, { month, day, title, text, placeId, fotos, pendentes = [] }) {
  Object.assign(m, { month, day: day || null, title, text: text || null, placeId: placeId ?? m.placeId ?? null });
  if (fotos) m.photos = [...fotos, ...m.photos.filter((p) => p._up && fotos.every((f) => f.id !== p.id))];
  m.photos.push(...pendentes.map(marcador));
  ligarPendentes(m, pendentes);
  sincronizar(m);
}

export function adicionarFotos(m, fotos) {
  const tem = new Set(m.photos.map((p) => p.id));
  m.photos.push(...fotos.filter((f) => !tem.has(f.id)));
  sincronizar(m);
}

export const tentarDeNovo = (m) => sincronizar(m);

export async function apagar(m) {
  const k = M.lista.indexOf(m);
  if (k < 0) return;
  M.lista.splice(k, 1);
  emitir({ agora: true });
  if (m.id.startsWith('tmp-')) {
    m._apagado = true;
    for (const p of m.photos) if (p._up) p._up.cancelado = true;
    salvar();
    return;
  }
  try {
    await api('/nos/timeline/' + m.id, { method: 'DELETE' });
    salvar();
  } catch (e) {
    M.lista.splice(Math.min(k, M.lista.length), 0, m);
    emitir();
    toast(`Não deu para apagar — ${e.status === 0 ? 'sem conexão' : e.message}`);
  }
}

/** tirou a foto do álbum: some dos momentos daqui também (o servidor já tirou). */
export function esquecerFoto(id) {
  let mudou = false;
  for (const m of M.lista) {
    const n = m.photos.length;
    m.photos = m.photos.filter((p) => p.id !== id);
    if (m.photos.length !== n) mudou = true;
  }
  if (mudou) { salvar(); emitir(); }
}

// ===================== "usar numa data da linha do tempo" =====================
export function opcoesMes(sel) {
  return MESES.map((n, i) => `<option value="${String(i + 1).padStart(2, '0')}"${sel === i + 1 ? ' selected' : ''}>${n}</option>`).join('');
}
export function opcoesAno(sel) {
  const fim = new Date().getFullYear() + 1;
  let h = '';
  for (let y = Math.min(2025, sel || 2025); y <= Math.max(fim, sel || 0); y++) h += `<option${y === sel ? ' selected' : ''}>${y}</option>`;
  return h;
}

/**
 * Folha: escolher mês (novo momento) ou um momento que já existe.
 * Resolve { novo: { month, day, title } } | { momento } | null.
 */
export function escolherMomento({ quantas = 1, quando = null } = {}) {
  iniciar();
  const base = quando ? mesDe(quando) : mesAtual();
  const [y, mo] = base.split('-').map(Number);
  const html = `
    <h2 class="folha-titulo">Usar numa data 📅</h2>
    <p class="folha-texto">${quantas === 1 ? 'Esta foto vai' : `Estas ${quantas} fotos vão`} para a linha do tempo.</p>
    <form class="form-mes" novalidate>
      <div class="linha-campos">
        <label>Mês<select name="mes">${opcoesMes(mo)}</select></label>
        <label>Ano<select name="ano">${opcoesAno(y)}</select></label>
        <label class="dia">Dia<input name="dia" type="number" inputmode="numeric" min="1" max="31" placeholder="—"></label>
      </div>
      <label>Título<input name="titulo" maxlength="80" placeholder="ex.: nosso passeio no parque" autocomplete="off"></label>
      <button class="btn primary largo" type="submit">Criar momento</button>
    </form>
    <div class="ou">ou junte a um momento que já existe</div>
    <div class="lista-momentos" role="list"></div>`;
  return folha(html, (el, fechar) => {
    const lista = el.querySelector('.lista-momentos');
    const pintar = () => {
      const ms = ordenados().reverse();
      lista.innerHTML = ms.length
        ? ms.map((m) => `<button type="button" role="listitem" class="lm" data-id="${esc(m.id)}"><span class="lm-mes">${esc(nomeMes(m.month))}${m.day ? ` · dia ${m.day}` : ''}</span><span class="lm-tit">${esc(m.title)}</span><span class="lm-n">${m.photos.length} 📷</span></button>`).join('')
        : `<p class="muted pequeno">${M.carregado ? 'Ainda não tem nenhum momento marcado.' : 'Carregando momentos…'}</p>`;
    };
    pintar();
    if (!M.carregado) carregar().then(pintar, () => { lista.innerHTML = '<p class="muted pequeno">Sem conexão para ver os momentos.</p>'; });
    lista.addEventListener('click', (e) => {
      const b = e.target.closest('[data-id]');
      if (!b) return;
      const m = M.lista.find((x) => x.id === b.dataset.id);
      if (m) fechar({ momento: m });
    });
    const f = el.querySelector('form');
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = f.titulo.value.trim();
      if (!title) { f.titulo.focus(); f.titulo.classList.add('faltando'); toast('Dê um título para o momento'); return; }
      const day = Number(f.dia.value) || null;
      fechar({ novo: { month: `${f.ano.value}-${f.mes.value}`, day: day && day <= 31 ? day : null, title } });
    });
  }, { classe: 'folha-mes' });
}

/** fotos (Photo[] já salvas) → momento escolhido na folha. */
export async function mandarParaMomento(fotos) {
  if (!fotos.length) return null;
  const quando = fotos.find((f) => f.takenAt)?.takenAt || null;
  const r = await escolherMomento({ quantas: fotos.length, quando });
  if (!r) return null;
  if (r.novo) {
    const m = criar({ ...r.novo, fotos });
    toast(`Criei “${m.title}” em ${nomeMes(m.month)} 💛`);
    return m;
  }
  adicionarFotos(r.momento, fotos);
  toast(`${fotos.length === 1 ? 'Foto mandada' : `${fotos.length} fotos mandadas`} para “${r.momento.title}” 💛`);
  return r.momento;
}
