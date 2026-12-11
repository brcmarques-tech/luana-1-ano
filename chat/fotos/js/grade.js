// Grade de fotos virtualizada (3 colunas, cabeçalho por mês): só existem no DOM as
// linhas perto da tela — 2.000 fotos custam o mesmo que 60. Rolagem da própria página.
// itens: [{ id, mes: 'YYYY-MM', ... }] já na ordem (mais novas primeiro).
// celula(item, i) → html de um <button class="cel" data-id data-i>…</button>
import { nomeMes, mesAtual } from './nucleo.js';

const COLS = 3;
const GAP = 3;
const ALT_CAB = 46;
const FOLGA = 900; // px desenhados acima/abaixo da tela

export function criarGrade(host, { celula, rotuloMes, aoFim }) {
  host.classList.add('grade');
  let itens = [];
  let linhas = []; // { y, h, chave, tipo, mes?, de?, ate? }
  let alturaTotal = 0;
  let lado = 0;
  const vivas = new Map(); // chave -> el
  let pedido = 0;

  function medir() {
    const w = host.clientWidth || Math.min(640, innerWidth) - 28;
    lado = (w - GAP * (COLS - 1)) / COLS;
  }

  function montarLinhas() {
    medir();
    linhas = [];
    let y = 0;
    let i = 0;
    const hoje = mesAtual();
    while (i < itens.length) {
      const mes = itens[i].mes;
      linhas.push({ y, h: ALT_CAB, chave: 'h:' + mes, tipo: 'h', mes, rotulo: rotuloMes ? rotuloMes(mes) : (mes === hoje ? 'este mês' : nomeMes(mes)) });
      y += ALT_CAB;
      let j = i;
      while (j < itens.length && itens[j].mes === mes) j++;
      for (let k = i; k < j; k += COLS) {
        const ate = Math.min(j, k + COLS);
        const ids = itens.slice(k, ate).map((x) => x.id + (x._v || '')).join(',');
        linhas.push({ y, h: lado + GAP, chave: 'r:' + ids, tipo: 'r', de: k, ate });
        y += lado + GAP;
      }
      i = j;
    }
    alturaTotal = y;
    host.style.height = alturaTotal + 'px';
  }

  function desenhar() {
    pedido = 0;
    const r = host.getBoundingClientRect();
    const topo = -r.top - FOLGA;
    const fim = -r.top + innerHeight + FOLGA;
    // busca binária da primeira linha visível
    let lo = 0, hi = linhas.length - 1, ini = linhas.length;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (linhas[mid].y + linhas[mid].h >= topo) { ini = mid; hi = mid - 1; } else lo = mid + 1;
    }
    const querer = new Set();
    let ultima = -1;
    for (let k = ini; k < linhas.length && linhas[k].y <= fim; k++) {
      const L = linhas[k];
      querer.add(L.chave);
      ultima = k;
      let el = vivas.get(L.chave);
      if (!el) {
        el = document.createElement('div');
        el.className = L.tipo === 'h' ? 'gl gl-cab' : 'gl gl-fotos';
        if (L.tipo === 'h') el.textContent = L.rotulo;
        else {
          el.style.gridTemplateColumns = `repeat(${COLS}, ${lado}px)`;
          el.innerHTML = itens.slice(L.de, L.ate).map((it, n) => celula(it, L.de + n)).join('');
        }
        vivas.set(L.chave, el);
        host.append(el);
      }
      el.style.transform = `translateY(${L.y}px)`;
      el.style.height = (L.tipo === 'h' ? L.h : lado) + 'px';
    }
    for (const [k, el] of vivas) if (!querer.has(k)) { el.remove(); vivas.delete(k); }
    if (aoFim && (linhas.length === 0 || ultima >= linhas.length - 4)) aoFim();
  }

  const agendar = () => { if (!pedido) pedido = requestAnimationFrame(desenhar); };
  addEventListener('scroll', agendar, { passive: true });
  let larguraAnt = 0;
  const ro = new ResizeObserver(() => {
    if (host.clientWidth === larguraAnt) return;
    larguraAnt = host.clientWidth;
    for (const el of vivas.values()) el.remove();
    vivas.clear();
    montarLinhas();
    agendar();
  });
  ro.observe(host);

  return {
    definir(novos) {
      itens = novos;
      montarLinhas();
      // linhas que mudaram de conteúdo saem; as iguais só mudam de lugar
      const chaves = new Set(linhas.map((l) => l.chave));
      for (const [k, el] of vivas) if (!chaves.has(k)) { el.remove(); vivas.delete(k); }
      desenhar();
    },
    get itens() { return itens; },
    get total() { return itens.length; },
    get noDom() { return host.querySelectorAll('.cel').length; },
    redesenhar: agendar,
    /** troca uma célula já desenhada (ex.: seleção) sem refazer a grade */
    celulaEl: (id) => host.querySelector(`.cel[data-id="${CSS.escape(id)}"]`),
    destruir() { removeEventListener('scroll', agendar); ro.disconnect(); host.innerHTML = ''; vivas.clear(); },
  };
}
