// Configuração do chat "Nós 💛"

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
// teste local: ?api=<porta> aponta o chat (e as abas, pelo sessionStorage) para outra instância
// da API em localhost. Fora de localhost não existe override.
const localApi = () => {
  let port = new URLSearchParams(location.search).get('api');
  try {
    if (/^\d{2,5}$/.test(port || '')) sessionStorage.setItem('nos.apiPort', port);
    else port = sessionStorage.getItem('nos.apiPort');
  } catch { /* sem storage */ }
  return 'http://localhost:' + (/^\d{2,5}$/.test(port || '') ? port : '3003');
};
export const API_URL = LOCAL ? localApi() : 'https://luana-api-88aw.onrender.com';

export const MAX_FILE = 200 * 1024 * 1024; // 200 MB
export const BG_DEFAULT = 12; // foto de fundo padrão: balloon-12.jpg
export const BG_COUNT = 54;
export const REACTIONS = ['❤️', '😂', '😮', '😢', '🙏', '👍'];
export const PAGE = 40;

const PREFIX = 'nos.';

// localStorage seguro (pode não existir em aba anônima)
export const store = {
  get(key, def = null) {
    try {
      const v = localStorage.getItem(PREFIX + key);
      return v == null ? def : JSON.parse(v);
    } catch { return def; }
  },
  set(key, val) {
    try { localStorage.setItem(PREFIX + key, JSON.stringify(val)); } catch { /* cheio ou bloqueado */ }
  },
  del(key) {
    try { localStorage.removeItem(PREFIX + key); } catch { /* nada */ }
  },
};

// dados que pertencem a um token (somem ao trocar de pessoa/sair)
const PER_USER = ['cache', 'me', 'outbox', 'pushOn'];

// lê ?k=<token> do link pessoal, guarda e limpa a URL
export function readToken() {
  const params = new URLSearchParams(location.search);
  const k = params.get('k');
  if (k) {
    if (store.get('token') !== k) PER_USER.forEach((key) => store.del(key));
    store.set('token', k);
    params.delete('k');
    const q = params.toString();
    history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
    return k;
  }
  return store.get('token');
}

// token devolvido pela tela "quem é você?"
export function saveToken(t) {
  if (store.get('token') !== t) PER_USER.forEach((key) => store.del(key));
  store.set('token', t);
}

export function clearToken() {
  store.del('token');
  PER_USER.forEach((key) => store.del(key));
}
