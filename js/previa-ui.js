// Telinhas da prévia do Bruno (js/previa.js): a entrada do /?previa e o selo
// "prévia (só você vê)" com o menu (ver a noite de novo, apresentação, contagem
// de 1 dia, sair). Só é baixado com ?previa ou com o aparelho em prévia.
import { entrar, sair, verNoite, confirmadaAgora, NOITE_URL } from './previa.js';

const Z = 2147482000; // acima do site, da contagem em tela cheia e da barra do app

function estilo() {
  if (document.getElementById('previa-css')) return;
  const st = document.createElement('style');
  st.id = 'previa-css';
  st.textContent = `
.pv-fundo{position:fixed;inset:0;z-index:${Z};display:grid;place-items:center;background:rgba(10,4,20,.72);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);padding:20px;box-sizing:border-box}
.pv-caixa{width:min(320px,100%);box-sizing:border-box;background:#2a1448;border:1px solid rgba(255,94,138,.35);border-radius:18px;padding:18px;color:#fff;font:500 15px/1.35 'Quicksand',system-ui,sans-serif;box-shadow:0 14px 40px rgba(0,0,0,.5)}
.pv-caixa h2{margin:0 0 12px;font:600 14px/1.2 'Quicksand',system-ui,sans-serif;color:#e0d5f0;letter-spacing:.02em}
.pv-caixa input{width:100%;box-sizing:border-box;font:600 26px/1 'Quicksand',system-ui,sans-serif;letter-spacing:.35em;text-align:center;padding:12px 8px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:#1a0a2e;color:#fff;outline:none}
.pv-caixa input:focus{border-color:#ff5e8a}
.pv-erro{min-height:1.3em;margin:8px 0 0;font-size:13px;color:#ffd93d}
.pv-botoes{display:flex;gap:8px;margin-top:12px}
.pv-botoes button,.pv-menu button{flex:1;min-height:44px;border:0;border-radius:12px;font:600 15px/1.2 'Quicksand',system-ui,sans-serif;cursor:pointer;color:#fff;background:rgba(255,255,255,.1)}
.pv-botoes .pv-sim{background:#ff5e8a}
.pv-botoes button:disabled{opacity:.6}
.pv-selo{position:fixed;left:50%;top:env(safe-area-inset-top,0px);transform:translateX(-50%);z-index:${Z};padding:1px 10px 2px;border-radius:0 0 9px 9px;border:1px solid rgba(255,217,61,.55);border-top:0;font-size:10px!important;background:rgba(26,10,46,.88);color:#ffd93d;font:600 11px/1.3 'Quicksand',system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.35)}
.pv-menu{display:flex;flex-direction:column;gap:8px}
.pv-menu button{flex:none;text-align:left;padding:0 14px}
.pv-menu .pv-sair{background:rgba(255,94,138,.22);color:#ffb3c7}
.pv-menu small{display:block;color:#e0d5f0;font-size:12px;margin:-2px 0 4px}`;
  document.head.appendChild(st);
}

const caixa = (html) => {
  estilo();
  const f = document.createElement('div');
  f.className = 'pv-fundo';
  f.innerHTML = `<div class="pv-caixa" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(f);
  return f;
};

/** /?previa: código do Bruno */
export function entrada() {
  if (document.querySelector('.pv-fundo')) return;
  if (confirmadaAgora()) { menu(); return; } // já está em prévia: o menu
  const f = caixa(`<h2>prévia · código do Bruno</h2>
    <form autocomplete="off"><input inputmode="numeric" pattern="[0-9]*" maxlength="6" aria-label="código do Bruno" placeholder="••••••">
    <p class="pv-erro" role="alert"></p>
    <div class="pv-botoes"><button type="button" class="pv-nao">cancelar</button><button type="submit" class="pv-sim">entrar</button></div></form>`);
  const form = f.querySelector('form');
  const campo = form.querySelector('input');
  const erro = form.querySelector('.pv-erro');
  const btn = form.querySelector('.pv-sim');
  // tira o ?previa do endereço (recarregar não reabre)
  const limparUrl = () => {
    const p = new URLSearchParams(location.search);
    p.delete('previa');
    const q = p.toString();
    history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash);
  };
  f.querySelector('.pv-nao').addEventListener('click', () => { limparUrl(); f.remove(); });
  let indo = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (indo) return;
    if (!/^\d{6}$/.test(campo.value)) { erro.textContent = 'são 6 números'; return; }
    indo = true;
    btn.disabled = true;
    erro.textContent = '';
    const espera = setTimeout(() => { erro.textContent = 'o servidor tá acordando… só um pouquinho'; }, 3000);
    const r = await entrar(campo.value);
    clearTimeout(espera);
    if (r.ok) { location.replace(NOITE_URL); return; } // a noite inteira, dos 10 s
    indo = false;
    btn.disabled = false;
    campo.value = '';
    erro.textContent = r.erro;
    campo.focus();
  });
  setTimeout(() => campo.focus(), 50);
}

/** selo "prévia (só você vê)" → menu */
export function selo() {
  if (document.querySelector('.pv-selo')) return;
  estilo();
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pv-selo';
  b.textContent = 'prévia (só você vê)';
  b.addEventListener('click', menu);
  const por = () => document.body.appendChild(b);
  if (document.body) por(); else addEventListener('DOMContentLoaded', por, { once: true });
}

function menu() {
  if (document.querySelector('.pv-fundo')) return;
  let contagem = false;
  try { contagem = sessionStorage.getItem('contagem_teste') === '1dia'; } catch { /* nada */ }
  const f = caixa(`<h2>prévia · só você vê</h2><div class="pv-menu">
    <button type="button" data-a="noite">▶ ver a noite de novo</button><small>dos 10 s antes da meia-noite até o app</small>
    <button type="button" data-a="apresenta">✨ rever a apresentação</button>
    <button type="button" data-a="contagem">${contagem ? '↩ sair da contagem (voltar ao normal)' : '⏳ ver a contagem de 1 dia'}</button>
    <button type="button" data-a="app">💛 ir pro app</button>
    <button type="button" data-a="sair" class="pv-sair">sair da prévia</button>
    <button type="button" data-a="fechar">fechar</button></div>`);
  f.addEventListener('click', (e) => {
    if (e.target === f) { f.remove(); return; }
    const a = e.target.closest('button')?.dataset.a;
    if (!a) return;
    if (a === 'fechar') f.remove();
    else if (a === 'noite') verNoite();
    else if (a === 'apresenta') location.href = '/?apresenta=1';
    else if (a === 'contagem') location.href = contagem ? '/?contagem=normal' : '/?contagem=1dia';
    else if (a === 'app') location.href = '/';
    else if (a === 'sair') { e.target.disabled = true; e.target.textContent = 'saindo…'; sair(); }
  });
}
