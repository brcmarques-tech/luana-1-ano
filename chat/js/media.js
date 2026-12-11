// preparo de mídia (compressão, miniatura, metadados) e upload com progresso
import { MAX_FILE, API_URL } from './config.js';
import { fmtBytes } from './util.js';

const IMG_EXT = /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp)$/i;
const VID_EXT = /\.(mp4|mov|webm|mkv|3gp|m4v)$/i;

export function classify(file) {
  const t = file.type || '';
  if (t.startsWith('image/') || (!t && IMG_EXT.test(file.name))) return 'image';
  if (t.startsWith('video/') || (!t && VID_EXT.test(file.name))) return 'video';
  return null;
}

// devolve o motivo da recusa ou null
export function rejectReason(file) {
  if (!classify(file)) return `${file.name}: só fotos e vídeos`;
  if (file.size > MAX_FILE) return `${file.name}: ${fmtBytes(file.size)} passa do limite de 200 MB`;
  if (!file.size) return `${file.name}: arquivo vazio`;
  return null;
}

const toBlob = (canvas, type, q) => new Promise((r) => canvas.toBlob(r, type, q));

// miniatura ~24 px em JPEG baixo (< 2 KB) — fica pra sempre depois que a mídia expira
export function makeThumb(source, w, h) {
  if (!w || !h) return null;
  try {
    const tw = 24;
    const th = Math.max(1, Math.round((tw * h) / w));
    const c = document.createElement('canvas');
    c.width = tw;
    c.height = Math.min(th, 64);
    c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
    let url = c.toDataURL('image/jpeg', 0.5);
    if (url.length > 2000) url = c.toDataURL('image/jpeg', 0.25);
    return url;
  } catch {
    return null;
  }
}

// foto: no máx. 1920 px no lado maior, JPEG 0.82
export async function prepareImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    const scale = Math.min(1, 1920 / Math.max(w0, h0));
    const w = Math.round(w0 * scale);
    const h = Math.round(h0 * scale);
    let blob = file;
    let mime = file.type || 'image/jpeg';
    let width = w0;
    let height = h0;
    if (!/gif/i.test(file.type)) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      const out = await toBlob(c, 'image/jpeg', 0.82);
      const okMime = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
      if (out && (scale < 1 || out.size < file.size || !okMime)) {
        blob = out;
        mime = 'image/jpeg';
        width = w;
        height = h;
      }
    }
    return { blob, mime, width, height, thumb: makeThumb(img, w0, h0) };
  } catch {
    // formato que o navegador não decodifica (ex.: HEIC): manda o original
    return { blob: file, mime: file.type || 'image/jpeg', width: null, height: null, thumb: null };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// vídeo: sem recompressão; miniatura do primeiro frame + metadados
export function prepareVideo(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    let done = false;
    const finish = (thumb) => {
      if (done) return;
      done = true;
      const out = {
        blob: file,
        mime: file.type || 'video/mp4',
        width: v.videoWidth || null,
        height: v.videoHeight || null,
        duration: Number.isFinite(v.duration) ? v.duration : null,
        thumb: thumb || null,
      };
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
      resolve(out);
    };
    v.onloadeddata = () => {
      try { v.currentTime = Math.min(0.1, (v.duration || 1) / 2); } catch { finish(); }
    };
    v.onseeked = () => finish(makeThumb(v, v.videoWidth, v.videoHeight));
    v.onerror = () => finish();
    setTimeout(() => finish(v.videoWidth ? makeThumb(v, v.videoWidth, v.videoHeight) : null), 8000);
    v.src = url;
  });
}

// PUT com progresso: onProgress(loaded, total, bytesPorSegundo)
export function uploadXHR({ url, method = 'PUT', headers = {}, body, token, onProgress }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    if (url.startsWith('/')) url = API_URL + url;
    xhr.open(method || 'PUT', url);
    for (const [k, v] of Object.entries(headers || {})) {
      try { xhr.setRequestHeader(k, v); } catch { /* header proibido pelo navegador */ }
    }

    // velocidade em média móvel (EMA)
    let lastT = performance.now();
    let lastLoaded = 0;
    let speed = 0;
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      const now = performance.now();
      const dt = (now - lastT) / 1000;
      if (dt >= 0.15) {
        const inst = (e.loaded - lastLoaded) / dt;
        speed = speed ? speed * 0.7 + inst * 0.3 : inst;
        lastT = now;
        lastLoaded = e.loaded;
      }
      onProgress?.(e.loaded, e.total, speed);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(xhr);
      let msg = '';
      try {
        const j = JSON.parse(xhr.responseText);
        msg = Array.isArray(j.message) ? j.message.join(', ') : j.message || j.error;
      } catch { /* sem json */ }
      const err = new Error(msg || `erro ${xhr.status}`);
      err.status = xhr.status;
      reject(err);
    };
    const netErr = () => {
      const err = new Error('sem conexão');
      err.network = true;
      reject(err);
    };
    xhr.onerror = netErr;
    xhr.ontimeout = netErr;
    xhr.send(body);
  });
}

// formato de gravação de áudio suportado
export function pickAudioMime() {
  if (!window.MediaRecorder) return null;
  // AAC em MP4 primeiro (quando o aparelho grava): toca no iPhone e no Android.
  // O Safari 18.4+ também grava webm, e iPhone mais antigo não toca webm/opus.
  const opts = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac'];
  return opts.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
}
