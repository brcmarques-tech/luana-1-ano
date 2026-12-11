// Navegação dos jogos avulsos (substitui /js/nav.js nesta página pelo import map).
// As telas do site registram onEnter aqui; qualquer "ir para outra tela" do fluxo
// do Início (continuar →, pular jogo, voltar da constelação) volta para a lista.

const enter = new Map();
const exit = new Map();
let atual = null;

export const initNav = () => {};
export const getScreenEl = (name) => document.getElementById(`screen-${name}`);
export const registerScreenEnter = (name, fn) => { enter.set(name, fn); };
export const registerScreenExit = (name, fn) => { exit.set(name, fn); };

/** usado pelo app dos jogos: mostra a tela e roda o onEnter dela */
export function entrar(name) {
  if (atual && atual !== name) sair();
  atual = name;
  document.querySelectorAll('#app .screen').forEach((el) => el.classList.toggle('active', el.id === `screen-${name}`));
  document.body.dataset.screen = name;
  enter.get(name)?.();
}
export function sair() {
  if (!atual) return;
  try { exit.get(atual)?.(null); } catch (e) { console.error(e); }
  document.getElementById(`screen-${atual}`)?.classList.remove('active');
  atual = null;
  delete document.body.dataset.screen;
}

export const goToScreen = async (name) => {
  if (name && name === atual) return;
  dispatchEvent(new CustomEvent('jogos:fim', { detail: { de: atual, para: name } }));
};
export const goBack = () => { goToScreen(null); return true; };
export const canGoBack = () => true;
export const getCurrentScreen = () => atual;
