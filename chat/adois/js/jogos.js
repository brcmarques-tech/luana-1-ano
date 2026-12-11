// As telas dos 4 jogos. pintar(corpo, partida, estado) é chamado a cada adois:estado;
// cada jogo remonta só o que mudou e anima o que é novo (marca nova, revelação…).
import { S, esc, nome, avatar, outroDe, emitir, toast, confete, som, placarLinha } from './app.js';
import * as desenho from './desenho.js';

let montado = null; // { id, jogo, chave }
const quadro = (corpo) => corpo;

export function desmontar() {
  desenho.desmontar();
  montado = null;
}

export function pintar(corpo, p, e) {
  if (!montado || montado.id !== p.id) {
    desenho.desmontar();
    montado = { id: p.id, jogo: p.jogo };
    corpo.replaceChildren();
    corpo.dataset.jogo = p.jogo;
  }
  if (p.jogo === 'velha') velha(quadro(corpo), p, e);
  else if (p.jogo === 'provavel') provavel(corpo, p, e);
  else if (p.jogo === 'isso') isso(corpo, p, e);
  else desenho.pintar(corpo, p, e);
}

// ===== peças comuns =====
const mini = (u) => `<img class="mini-av" src="${avatar(u)}" alt="" width="26" height="26" />`;

export function placarTopo(p, e, rotulo = '') {
  const s = p.sessao;
  const hist = placarLinha(p.jogo, e.placar?.[p.jogo]);
  return `<div class="placar-topo">
    <span class="pt-lado">${mini('bruno')}<b>${s.bruno}</b></span>
    <span class="pt-meio"><small>${esc(rotulo || 'nesta partida')}</small><em>×</em><small class="pt-hist">sempre: ${esc(hist)}</small></span>
    <span class="pt-lado dir"><b>${s.luana}</b>${mini('luana')}</span></div>`;
}

export function telaFim(corpo, p, { emoji, titulo, texto, lista = '' }) {
  const k = 'fim:' + p.id;
  if (corpo.dataset.k === k) return;
  corpo.dataset.k = k;
  corpo.innerHTML = `<div class="fim">
    <div class="fim-emoji">${emoji}</div>
    <h2>${titulo}</h2>
    <p>${texto}</p>
    ${lista ? `<ol class="fim-lista">${lista}</ol>` : ''}
    <div class="fim-acoes"><button type="button" class="btn" data-acao="sair">voltar aos jogos</button>
    <button type="button" class="btn primario" data-acao="denovo">↻ jogar de novo</button></div></div>`;
  corpo.querySelector('[data-acao="denovo"]').onclick = async (ev) => {
    ev.currentTarget.disabled = true;
    const r = await emitir('adois:denovo', { id: p.id });
    if (!r.ok) { toast(r.error || 'não deu'); ev.currentTarget.disabled = false; }
  };
  corpo.querySelector('[data-acao="sair"]').onclick = () => window.__adois.fecharJogo();
}

// ===== jogo da velha =====
const LINHA_XY = (i) => [50 + (i % 3) * 100, 50 + Math.floor(i / 3) * 100];
const MARCA = {
  bruno: '<svg viewBox="0 0 100 100" class="mx"><path d="M26 26 74 74"/><path d="M74 26 26 74"/></svg>',
  luana: '<svg viewBox="0 0 100 100" class="mo"><circle cx="50" cy="50" r="27"/></svg>',
};
let velhaAnt = null; // { id, tab, fimVisto }
let velhaOtimista = null; // { id, casa }

function velha(corpo, p, e) {
  const v = p.velha;
  const eu = S.eu;
  const outro = outroDe(eu);
  const tab = [...v.tab];
  if (velhaOtimista?.id === p.id && !tab[velhaOtimista.casa] && !v.fim) tab[velhaOtimista.casa] = eu;
  else velhaOtimista = null;
  const ant = velhaAnt?.id === p.id ? velhaAnt : { id: p.id, tab: Array(9).fill(null), fimVisto: false };
  const novas = tab.map((x, i) => !!x && !ant.tab[i]);
  // som da jogada do outro
  if (novas.some((n, i) => n && tab[i] === outro)) som('outro');

  let status;
  if (v.fim) {
    status = v.fim.vencedor === eu ? 'você ganhou! 🏆' : v.fim.vencedor ? `${nome(v.fim.vencedor)} ganhou! 👑` : 'deu velha! 🤝';
  } else if (velhaOtimista) status = 'enviando…';
  else status = v.vez === eu ? `sua vez! você é <span class="tag-${eu}">${eu === 'bruno' ? '✕' : '◯'}</span>` : `vez ${outro === 'luana' ? 'da' : 'do'} ${nome(outro)}…`;

  let linha = '';
  if (v.fim?.linha) {
    const [a, , c] = v.fim.linha;
    const [x1, y1] = LINHA_XY(a);
    const [x2, y2] = LINHA_XY(c);
    const dx = (x2 - x1) * 0.18;
    const dy = (y2 - y1) * 0.18;
    linha = `<svg class="velha-linha ${ant.fimVisto ? 'quieta' : ''}" viewBox="0 0 300 300" aria-hidden="true"><line x1="${x1 - dx}" y1="${y1 - dy}" x2="${x2 + dx}" y2="${y2 + dy}"/></svg>`;
  }
  const minhaVez = !v.fim && v.vez === eu && !velhaOtimista;
  corpo.innerHTML = `<div class="velha">
    ${placarTopo(p, e, 'nesta partida')}
    <p class="vez ${minhaVez ? 'minha' : ''}" aria-live="polite">${status}</p>
    <div class="tabuleiro ${v.fim ? 'acabou' : ''} ${minhaVez ? 'jogavel' : ''}">
      ${tab.map((x, i) => `<button type="button" class="casa ${x ? 'cheia ' + x : ''} ${novas[i] ? 'nova' : ''} ${v.fim?.linha?.includes(i) ? 'ganhou' : ''}" data-casa="${i}" aria-label="casa ${i + 1}${x ? ' — ' + nome(x) : ''}" ${x || !minhaVez ? 'disabled' : ''}>${x ? MARCA[x] : ''}</button>`).join('')}
      ${linha}
    </div>
    ${v.fim ? `<div class="velha-fim"><button type="button" class="btn primario" id="revanche">↻ revanche</button><button type="button" class="btn" id="velha-sair">voltar aos jogos</button></div>`
      : `<p class="legenda">${mini('bruno')} Bruno é ✕ · Luana é ◯ ${mini('luana')}</p>`}
  </div>`;

  if (v.fim && !ant.fimVisto) {
    if (v.fim.vencedor === eu) { som('vitoria'); confete(60); } else if (v.fim.vencedor) som('erro'); else som('revela');
  }
  velhaAnt = { id: p.id, tab, fimVisto: !!v.fim };

  corpo.querySelector('.tabuleiro').onclick = async (ev) => {
    const b = ev.target.closest('[data-casa]');
    if (!b || b.disabled) return;
    const casa = Number(b.dataset.casa);
    velhaOtimista = { id: p.id, casa };
    som('jogada');
    velha(corpo, S.estado.partida, S.estado);
    const r = await emitir('adois:jogada', { casa });
    if (!r.ok) {
      velhaOtimista = null;
      toast(r.error || 'não deu');
      velhaAnt = { ...velhaAnt, tab: [...S.estado.partida.velha.tab] };
      velha(corpo, S.estado.partida, S.estado);
    }
  };
  const rv = corpo.querySelector('#revanche');
  if (rv) rv.onclick = async () => { rv.disabled = true; const r = await emitir('adois:denovo', { id: p.id }); if (!r.ok) { rv.disabled = false; toast(r.error || 'não deu'); } };
  const vs = corpo.querySelector('#velha-sair');
  if (vs) vs.onclick = () => window.__adois.fecharJogo();
}

// ===== perguntas (provável / isso ou aquilo) =====
// "💛 frase de vocês" quando quem escreveu foi um dos dois
const tagNossa = (por, o = 'frase') => (por ? `<span class="tag-nossa">💛 ${o} de vocês · por ${por === S.eu ? 'você' : nome(por)}</span>` : '');

const pontos = (q) => `<div class="progresso" aria-label="rodada ${q.i + 1} de ${q.total}">${Array.from({ length: q.total }, (_, i) =>
  `<i class="${i < q.i || (i === q.i && q.revelado) ? 'feito' : i === q.i ? 'atual' : ''}"></i>`).join('')}</div>`;

let pergAnt = null; // { id, i, revelado } — para animar só o que é novo
const pergNovo = (p, q) => {
  const ant = pergAnt?.id === p.id ? pergAnt : null;
  const cartaoNovo = !ant || ant.i !== q.i;
  const revelouAgora = q.revelado && (!ant || ant.i !== q.i || !ant.revelado);
  pergAnt = { id: p.id, i: q.i, revelado: q.revelado };
  return { cartaoNovo, revelouAgora };
};

function statusOutro(q, outro) {
  return q.escolheu[outro]
    ? `<span class="st ok">${nome(outro)} já escolheu 🤫</span>`
    : `<span class="st pensando">${nome(outro)} está pensando<span class="pontinhos"><span></span><span></span><span></span></span></span>`;
}

function botaoProxima(q) {
  return `<button type="button" class="btn primario largo" id="proxima" data-de="${q.i}">${q.i + 1 >= q.total ? 'ver o resultado ✨' : 'próxima →'}</button>`;
}

function ligarProxima(corpo) {
  const b = corpo.querySelector('#proxima');
  if (!b) return;
  b.onclick = async () => {
    b.disabled = true;
    const r = await emitir('adois:proxima', { de: Number(b.dataset.de) });
    if (!r.ok) { b.disabled = false; toast(r.error || 'não deu'); }
  };
}

function provavel(corpo, p, e) {
  const q = p.pergunta;
  const eu = S.eu;
  const outro = outroDe(eu);
  if (q.fim) {
    const lista = (q.hist || []).map((h) => `<li class="${h.juntos ? 'sim' : 'nao'}"><span>${esc(h.texto)}</span>
      <b>${h.juntos ? `${mini(h.escolhas.bruno)} 💛` : `${mini(h.escolhas.bruno)}${mini(h.escolhas.luana)}`}</b></li>`).join('');
    const j = p.sessao.juntos;
    if (corpo.dataset.k !== 'fim:' + p.id && j >= q.total / 2) setTimeout(() => confete(50, ['💛', '💖', '✨']), 150);
    telaFim(corpo, p, {
      emoji: j >= q.total * 0.75 ? '💞' : j >= q.total / 2 ? '💛' : '😂',
      titulo: `pensaram igual ${j} de ${q.total}`,
      texto: j >= q.total * 0.75 ? 'almas gêmeas, confirmado 💘' : j >= q.total / 2 ? 'vocês se conhecem bem demais 💛' : 'pelo menos deu pra rir 😂',
      lista,
    });
    return;
  }
  const { cartaoNovo, revelouAgora } = pergNovo(p, q);
  corpo.dataset.k = '';
  let baixo;
  if (!q.revelado) {
    baixo = `<div class="escolhas dupla">${['bruno', 'luana'].map((u) => `<button type="button" class="escolha-av ${q.minha === u ? 'sel' : ''}" data-v="${u}">
        <img src="${avatar(u)}" alt="" width="96" height="96" /><strong>${u === eu ? 'eu' : nome(u)}</strong></button>`).join('')}</div>
      <p class="status-linha">${q.minha ? '<span class="st meu">sua escolha está guardada ✓</span>' : '<span class="st">escolha em segredo 🤫</span>'} ${statusOutro(q, outro)}</p>`;
  } else {
    const r = q.resultado;
    baixo = `<div class="revela ${revelouAgora ? 'anima' : ''}">
        ${['bruno', 'luana'].map((u, k) => `<div class="revela-lado" style="--d:${k * 0.25}s"><small>${u === eu ? 'você' : nome(u)} escolheu</small>
          <div class="revela-carta"><img src="${avatar(r.escolhas[u])}" alt="" width="84" height="84" /><strong>${nome(r.escolhas[u])}</strong></div></div>`).join('')}
      </div>
      <div class="veredito ${r.juntos ? 'juntos' : 'separados'} ${revelouAgora ? 'anima' : ''}">${r.juntos ? 'vocês pensam igual 💛' : 'opa! cada um pensou num 😅'}</div>
      ${botaoProxima(q)}`;
  }
  corpo.innerHTML = `<div class="perg">
    ${placarTopo(p, e, 'pensaram igual')}
    ${pontos(q)}
    <div class="perg-cartao ${cartaoNovo ? 'entra' : ''}"><small>Quem é mais provável…</small>${tagNossa(q.por)}<h2>${esc(q.texto.replace(/^…/, ''))}</h2></div>
    ${baixo}</div>`;
  if (revelouAgora) {
    som('revela');
    if (q.resultado.juntos) setTimeout(() => { som('acerto'); confete(36, ['💛', '💖', '✨']); }, 520);
  }
  corpo.querySelectorAll('[data-v]').forEach((b) => {
    b.onclick = async () => {
      corpo.querySelectorAll('[data-v]').forEach((x) => x.classList.toggle('sel', x === b));
      som('jogada');
      const r = await emitir('adois:escolher', { valor: b.dataset.v });
      if (!r.ok) toast(r.error || 'não deu');
    };
  });
  ligarProxima(corpo);
}

let rasc = null; // { id, i, meu, palpite } — escolhas do "isso ou aquilo" antes de mandar

function isso(corpo, p, e) {
  const q = p.pergunta;
  const eu = S.eu;
  const outro = outroDe(eu);
  if (q.fim) {
    const lista = (q.hist || []).map((h) => {
      const op = (u) => esc(h.par[h.escolhas[u].meu]);
      return `<li class="${h.iguais ? 'sim' : ''}"><span>${mini('bruno')} ${op('bruno')} · ${op('luana')} ${mini('luana')}</span>
        <b>${h.acertos.bruno ? '✓' : '✗'} ${h.acertos.luana ? '✓' : '✗'}</b></li>`;
    }).join('');
    const s = p.sessao;
    const ganhou = s.bruno === s.luana ? null : s.bruno > s.luana ? 'bruno' : 'luana';
    if (corpo.dataset.k !== 'fim:' + p.id && ganhou === eu) setTimeout(() => confete(60), 150);
    telaFim(corpo, p, {
      emoji: ganhou ? '🏆' : '🤝',
      titulo: ganhou ? `${ganhou === eu ? 'você' : nome(ganhou)} ${ganhou === eu ? 'conhece' : 'conhece'} melhor!` : 'empate de almas!',
      texto: `acertos: Bruno ${s.bruno} × ${s.luana} Luana · escolheram igual ${s.juntos} de ${q.total} 💛`,
      lista,
    });
    return;
  }
  const { cartaoNovo, revelouAgora } = pergNovo(p, q);
  corpo.dataset.k = '';
  if (!rasc || rasc.id !== p.id || rasc.i !== q.i) rasc = { id: p.id, i: q.i, meu: q.minha?.meu ?? null, palpite: q.minha?.palpite ?? null };
  const [a, b] = q.par;
  let baixo;
  if (!q.revelado) {
    const opc = (campo) => `<div class="opcoes">${[a, b].map((t, k) => `<button type="button" class="opcao ${rasc[campo] === k ? 'sel' : ''}" data-campo="${campo}" data-k="${k}">${esc(t)}</button>`).join('<span class="ou">ou</span>')}</div>`;
    baixo = `<p class="passo"><b>1.</b> e você, vai de…?</p>${opc('meu')}
      <p class="passo"><b>2.</b> e ${outro === 'luana' ? 'a' : 'o'} ${nome(outro)}, vai de…?</p>${opc('palpite')}
      <p class="status-linha">${q.minha ? '<span class="st meu">guardado ✓ (dá pra trocar até revelar)</span>' : rasc.meu != null || rasc.palpite != null ? '<span class="st">falta escolher os dois 👆</span>' : '<span class="st">escolha em segredo 🤫</span>'} ${statusOutro(q, outro)}</p>`;
  } else {
    const r = q.resultado;
    const linha = (u, k) => {
      const o = outroDe(u);
      const ok = r.acertos[o];
      return `<div class="revela-isso" style="--d:${k * 0.25}s">${mini(u)}<span><b>${u === eu ? 'você' : nome(u)}</b> foi de <strong>${esc(q.par[r.escolhas[u].meu])}</strong>
        <small>${o === eu ? 'você' : nome(o)} chutou ${esc(q.par[r.escolhas[o].palpite])} ${ok ? '<em class="ok">✓ +1</em>' : '<em class="nok">✗</em>'}</small></span></div>`;
    };
    const meuAcerto = r.acertos[eu];
    baixo = `<div class="revela col ${revelouAgora ? 'anima' : ''}">${linha('bruno', 0)}${linha('luana', 1)}</div>
      <div class="veredito ${meuAcerto ? 'juntos' : 'separados'} ${revelouAgora ? 'anima' : ''}">${meuAcerto ? 'você acertou! +1 🎯' : `${outro === 'luana' ? 'ela' : 'ele'} te pegou dessa vez 😜`}${r.iguais ? '<small>e vocês escolheram igual 💛</small>' : ''}</div>
      ${botaoProxima(q)}`;
  }
  corpo.innerHTML = `<div class="perg isso">
    ${placarTopo(p, e, 'acertos')}
    ${pontos(q)}
    <div class="perg-cartao ${cartaoNovo ? 'entra' : ''}"><small>isso ou aquilo?</small>${tagNossa(q.por, 'par')}<h2 class="par"><span>${esc(a)}</span><i>ou</i><span>${esc(b)}</span></h2></div>
    ${baixo}</div>`;
  if (revelouAgora) {
    som('revela');
    if (q.resultado.acertos[eu]) setTimeout(() => { som('acerto'); confete(30, ['🎯', '💛', '✨']); }, 520);
  }
  corpo.querySelectorAll('[data-campo]').forEach((bt) => {
    bt.onclick = async () => {
      rasc[bt.dataset.campo] = Number(bt.dataset.k);
      som('jogada');
      corpo.querySelectorAll(`[data-campo="${bt.dataset.campo}"]`).forEach((x) => x.classList.toggle('sel', x === bt));
      if (rasc.meu == null || rasc.palpite == null) {
        const st = corpo.querySelector('.status-linha .st');
        if (st) st.textContent = 'falta escolher os dois 👆';
        return;
      }
      const r = await emitir('adois:escolher', { valor: { meu: rasc.meu, palpite: rasc.palpite } });
      if (!r.ok) toast(r.error || 'não deu');
    };
  });
  ligarProxima(corpo);
}

// repassados pelo app.js
export const desenhoTraco = (t) => desenho.receberTraco(t);
export const desenhoLimpar = (x) => desenho.receberLimpar(x);
