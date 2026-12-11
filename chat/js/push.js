// service worker, notificações push e "instalar app"
import { api } from './api.js';
import { store } from './config.js';

let swReg = null;

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    swReg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
  } catch {
    swReg = null;
  }
  return swReg;
}

export const pushSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// iPhone/iPad no Safari, fora do app instalado na Tela de Início: lá não existe
// Push nem "instalar" automático (iOS 16.4+ só avisa com o app adicionado à tela)
export const iosSemInstalar = () => {
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!ios) return false;
  let instalado = !!navigator.standalone;
  try { instalado ||= !!top.navigator.standalone || top.matchMedia('(display-mode: standalone)').matches; } catch { /* iframe de outra origem */ }
  return !instalado;
};

function b64ToBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function readyReg() {
  return swReg || (await navigator.serviceWorker.ready);
}

// 'unsupported' | 'denied' | 'on' | 'off'
export async function pushState() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const reg = await readyReg();
    const sub = await reg.pushManager.getSubscription();
    return sub && Notification.permission === 'granted' ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

// precisa ser chamado a partir de um toque do usuário
export async function enablePush() {
  if (!pushSupported()) throw new Error('Este navegador não aceita notificações');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Permissão de notificação negada');
  const reg = await readyReg();
  const { publicKey } = await api('/chat/push/key');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
  }
  await api('/chat/push/subscribe', { method: 'POST', body: sub.toJSON() });
  store.set('pushOn', true);
}

export async function disablePush() {
  store.del('pushOn');
  if (!pushSupported()) return;
  const reg = await readyReg();
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  try { await api('/chat/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }); } catch { /* segue */ }
  await sub.unsubscribe();
}

// reenvia a assinatura existente (servidor pode ter perdido)
export async function resyncPush() {
  if ((await pushState()) !== 'on') return;
  try {
    const reg = await readyReg();
    const sub = await reg.pushManager.getSubscription();
    if (sub) await api('/chat/push/subscribe', { method: 'POST', body: sub.toJSON() });
  } catch { /* tenta de novo na próxima abertura */ }
}

// ===== instalar app =====
let deferred = null;
export function listenInstall(cb) {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    cb(true);
  });
  addEventListener('appinstalled', () => {
    deferred = null;
    cb(false);
  });
}
export const canInstall = () => !!deferred;
export async function promptInstall() {
  if (!deferred) return false;
  deferred.prompt();
  const r = await deferred.userChoice.catch(() => null);
  deferred = null;
  return r?.outcome === 'accepted';
}
