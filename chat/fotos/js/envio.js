// Envio de fotos permanentes com os 5 sinais (skill upload-ux):
// prévia na hora, progresso honesto (% + tempo + velocidade), retry na própria foto
// sem recomeçar, fila com 2 em paralelo (cada foto a sua faixa) e área de soltar que reage.
// Celular: comprime para ≤ 2000 px JPEG 0,85 e gera miniatura data URL ≤ 12 KB.
import { uploadXHR } from '../../js/media.js';
import { api, MOCK, params, uid, fmtBytes } from './nucleo.js';

export const ACEITA = 'image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif,image/avif';
export const LIMITE = 8 * 1024 * 1024; // contrato: máx 8 MB por foto (depois de comprimir)
const LADO = 2000;
const QUALIDADE = 0.85;
const THUMB_MAX = 12 * 1024; // caracteres da data URL

const paraBlob = (c, q) => new Promise((r) => c.toBlob(r, 'image/jpeg', q));

// ---------- EXIF: DateTimeOriginal (para sugerir o mês certo) ----------
async function dataDaFoto(file) {
  try {
    if (!/jpe?g/i.test(file.type || file.name || '')) return null;
    const buf = await file.slice(0, 128 * 1024).arrayBuffer();
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xffd8) return null;
    let o = 2;
    while (o + 4 < v.byteLength) {
      const marca = v.getUint16(o);
      const tam = v.getUint16(o + 2);
      if (marca === 0xffe1 && v.getUint32(o + 4) === 0x45786966) { // "Exif"
        const t = o + 10;
        const le = v.getUint16(t) === 0x4949;
        const u16 = (p) => v.getUint16(t + p, le);
        const u32 = (p) => v.getUint32(t + p, le);
        const lerIfd = (p, tagAlvo) => {
          const n = u16(p);
          for (let i = 0; i < n; i++) {
            const e = p + 2 + i * 12;
            if (u16(e) === tagAlvo) return e;
          }
          return null;
        };
        const ifd0 = u32(4);
        const ptr = lerIfd(ifd0, 0x8769);
        if (ptr == null) return null;
        const exif = u32(ptr + 8);
        const e = lerIfd(exif, 0x9003) ?? lerIfd(exif, 0x9004);
        if (e == null) return null;
        const off = u32(e + 8);
        let s = '';
        for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(t + off + i));
        const m = s.match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
        if (!m || m[1] === '0000') return null;
        return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString();
      }
      if ((marca & 0xff00) !== 0xff00) break;
      o += 2 + tam;
    }
  } catch { /* sem exif */ }
  return null;
}

/** miniatura ≤ 12 KB (data URL) — aparece borrada enquanto a foto carrega. */
export function fazerMiniatura(fonte, w, h) {
  if (!w || !h) return null;
  try {
    for (const lado of [200, 150, 110, 80]) {
      const k = Math.min(1, lado / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      c.getContext('2d').drawImage(fonte, 0, 0, c.width, c.height);
      for (const q of [0.7, 0.55, 0.4]) {
        const url = c.toDataURL('image/jpeg', q);
        if (url.length <= THUMB_MAX) return url;
      }
    }
  } catch { /* nada */ }
  return null;
}

/** versão média (~400 px no lado maior, webp; jpg se o navegador não fizer webp) ≤ 1 MB — grade e carrosséis. */
async function fazerMedia(img, w0, h0) {
  try {
    const k = Math.min(1, 400 / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * k));
    c.height = Math.max(1, Math.round(h0 * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    let b = await new Promise((r) => c.toBlob(r, 'image/webp', 0.8));
    if (!b || b.type !== 'image/webp') b = await paraBlob(c, 0.8);
    return b && b.size <= 1024 * 1024 ? b : null;
  } catch { return null; }
}

/** comprime no aparelho: ≤ 2000 px, JPEG 0,85. */
export async function prepararFoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    const k = Math.min(1, LADO / Math.max(w0, h0));
    const w = Math.round(w0 * k);
    const h = Math.round(h0 * k);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    let blob = await paraBlob(c, QUALIDADE);
    c.width = c.height = 0; // iPhone: o Safari tem teto de memória de canvas somando todos; solta já (lote de muitas fotos)
    // JPEG pequeno que já cabe: manda o original se ele for menor
    if (k === 1 && /jpe?g/i.test(file.type) && file.size < (blob?.size || Infinity)) blob = file;
    if (!blob) throw new Error('não deu para comprimir');
    return { blob, width: w, height: h, media: await fazerMedia(img, w0, h0), thumb: fazerMiniatura(img, w0, h0), takenAt: await dataDaFoto(file) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function recusa(file) {
  const t = file.type || '';
  if (t && !t.startsWith('image/')) return `${file.name}: só fotos`;
  if (!file.size) return `${file.name}: arquivo vazio`;
  if (file.size > 60 * 1024 * 1024) return `${file.name}: grande demais`;
  return null;
}

// ---------- fila ----------
/**
 * Item: { id, nome, tamanho, previa (blob URL), estado: 'aguardando'|'preparando'|'enviando'|'salvando'|'pronto'|'erro',
 *         pct, faltaS, velocidade, erro, foto (Photo do servidor), feito: Promise<Photo> }
 */
export function criarFila({ paralelo = 2, aoMudar = () => {} } = {}) {
  const itens = [];
  let ativos = 0;
  const espera = [];

  const mudou = (it) => aoMudar(it, itens);

  function proximo() {
    while (ativos < paralelo && espera.length) {
      const it = espera.shift();
      if (it.cancelado) continue;
      ativos++;
      rodar(it).finally(() => { ativos--; proximo(); });
    }
  }

  async function rodar(it) {
    try {
      if (!it.prep) {
        it.estado = 'preparando';
        mudou(it);
        const arquivo = it.file || (it.file = await it.pegarArquivo());
        if (!it.previa) it.previa = URL.createObjectURL(arquivo);
        it.tamanho = arquivo.size;
        it.prep = await prepararFoto(arquivo);
        if (it.prep.blob.size > LIMITE) throw Object.assign(new Error('passa de 8 MB mesmo comprimida'), { fatal: true });
      }
      if (!it.chave) {
        it.estado = 'enviando';
        it.pct = 0;
        mudou(it);
        const alvo = await api('/nos/photos/upload-url', { method: 'POST', body: { mime: 'image/jpeg', size: it.prep.blob.size } });
        await enviarBytes(it, alvo);
        it.chave = alvo.key;
        window.__mock?.guardarBlob?.(alvo.key, it.prep.blob);
      }
      // versão média: um segundo upload-url; se falhar, a foto sobe sem ela (a grade cai na original)
      if (it.prep.media && !it.chaveMedia && !it.semMedia) {
        try {
          const m = it.prep.media;
          const alvoM = await api('/nos/photos/upload-url', { method: 'POST', body: { mime: m.type || 'image/jpeg', size: m.size } });
          if (MOCK && params.get('put') !== 'rede') await new Promise((r) => setTimeout(r, 60));
          else await uploadXHR({ url: alvoM.uploadUrl, method: alvoM.method || 'PUT', headers: alvoM.headers, body: m });
          it.chaveMedia = alvoM.key;
        } catch (e) {
          if (e.network || e.status === 0) throw e; // rede: o retry tenta de novo só a média
          it.semMedia = true;
        }
      }
      it.estado = 'salvando';
      it.pct = 100;
      mudou(it);
      const corpo = { key: it.chave, width: it.prep.width, height: it.prep.height };
      if (it.prep.thumb) corpo.thumb = it.prep.thumb;
      if (it.prep.takenAt) corpo.takenAt = it.prep.takenAt;
      if (it.chaveMedia) corpo.thumbKey = it.chaveMedia;
      const r = await api('/nos/photos', { method: 'POST', body: corpo });
      it.foto = r.photo;
      it.estado = 'pronto';
      it.erro = null;
      mudou(it);
      it._ok(r.photo);
    } catch (e) {
      it.estado = 'erro';
      it.erro = e.network || e.status === 0 ? 'conexão perdida' : e.message || 'falhou';
      it.tentativas = (it.tentativas || 0) + 1;
      mudou(it);
      // rede: uma tentativa automática depois de 2 s; servidor (4xx) mostra o motivo, sem insistir
      const rede = e.network || e.status === 0 || (e.status >= 500);
      if (rede && !e.fatal && it.tentativas === 1) setTimeout(() => { if (it.estado === 'erro') tentarDeNovo(it); }, 2000);
    }
  }

  function enviarBytes(it, alvo) {
    const t0 = performance.now();
    const progresso = (enviado, total, vel) => {
      it.pct = Math.min(99, Math.round((enviado / total) * 100));
      const v = vel || enviado / Math.max(0.001, (performance.now() - t0) / 1000);
      it.velocidade = v;
      it.faltaS = v > 0 ? Math.ceil((total - enviado) / v) : null;
      mudou(it);
    };
    // mock sem rede: progresso simulado (?put=rede usa um PUT de verdade, para testar com page.route)
    if (MOCK && params.get('put') !== 'rede') return simularPut(it, progresso);
    return uploadXHR({ url: alvo.uploadUrl, method: alvo.method || 'PUT', headers: alvo.headers, body: it.prep.blob, onProgress: progresso });
  }

  async function simularPut(it, progresso) {
    const total = it.prep.blob.size;
    const falhar = window.__mock?.falharPut > 0 ? (window.__mock.falharPut--, true) : false;
    for (let i = 1; i <= 8; i++) {
      await new Promise((r) => setTimeout(r, 90));
      if (falhar && i === 5) throw Object.assign(new Error('sem conexão'), { network: true });
      progresso((total * i) / 8, total, total / 0.72);
    }
  }

  function adicionar(fontes, extra = {}) {
    const novos = [];
    for (const f of fontes) {
      const it = {
        id: 'up-' + uid(),
        nome: f.name || extra.nome || 'foto.jpg',
        tamanho: f.size || 0,
        file: f instanceof Blob ? f : null,
        pegarArquivo: f instanceof Blob ? null : f.pegar,
        previa: f instanceof Blob ? URL.createObjectURL(f) : f.previa || null,
        estado: 'aguardando',
        pct: 0,
        ...extra,
      };
      if (!(f instanceof Blob)) it.nome = f.nome || it.nome;
      it.feito = new Promise((ok, falha) => { it._ok = ok; it._falha = falha; });
      it.feito.catch(() => {});
      itens.push(it);
      novos.push(it);
      espera.push(it);
      mudou(it);
    }
    proximo();
    return novos;
  }

  function tentarDeNovo(it) {
    if (it.estado !== 'erro') return;
    it.estado = 'aguardando';
    it.erro = null;
    mudou(it);
    espera.push(it);
    proximo();
  }

  function remover(it) {
    it.cancelado = true;
    const i = itens.indexOf(it);
    if (i >= 0) itens.splice(i, 1);
    const j = espera.indexOf(it);
    if (j >= 0) espera.splice(j, 1);
    it._falha(new Error('removida'));
    mudou(it);
  }

  function resumo() {
    const n = itens.length;
    const prontas = itens.filter((x) => x.estado === 'pronto').length;
    const falhas = itens.filter((x) => x.estado === 'erro').length;
    return { n, prontas, falhas, ativos: n - prontas - falhas };
  }

  function limparProntos() {
    for (let i = itens.length - 1; i >= 0; i--) if (itens[i].estado === 'pronto') itens.splice(i, 1);
  }

  return { itens, adicionar, tentarDeNovo, remover, resumo, limparProntos };
}

/** texto da faixa de progresso: "42% · faltam 3 s · 1,2 MB/s" */
export function textoProgresso(it) {
  switch (it.estado) {
    case 'aguardando': return 'na fila';
    case 'preparando': return 'comprimindo…';
    case 'enviando': {
      const p = [`${it.pct || 0}%`];
      if (it.faltaS != null && it.pct < 99) p.push(it.faltaS <= 1 ? 'falta 1 s' : `faltam ${it.faltaS} s`);
      if (it.velocidade) p.push(`${fmtBytes(it.velocidade)}/s`);
      return p.join(' · ');
    }
    case 'salvando': return 'salvando…';
    case 'pronto': return 'enviada agora ✓';
    case 'erro': return `falhou · ${it.erro}` + (it.pct ? ` · parou em ${it.pct}%, foto guardada` : '');
    default: return '';
  }
}

/**
 * Liga uma área de soltar (desktop): 3 sinais antes de soltar — borda, brilho e texto.
 * Contador de enter/leave para não piscar ao passar por cima dos filhos.
 */
export function ligarSoltar(alvo, aoSoltar) {
  let n = 0;
  const temArquivo = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  alvo.addEventListener('dragenter', (e) => { if (!temArquivo(e)) return; e.preventDefault(); n++; alvo.classList.add('soltando'); });
  alvo.addEventListener('dragover', (e) => { if (!temArquivo(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  alvo.addEventListener('dragleave', () => { n = Math.max(0, n - 1); if (!n) alvo.classList.remove('soltando'); });
  alvo.addEventListener('drop', (e) => {
    if (!temArquivo(e)) return;
    e.preventDefault();
    n = 0;
    alvo.classList.remove('soltando');
    aoSoltar([...e.dataTransfer.files]);
  });
}
