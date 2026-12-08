// Salvar / carregar / compartilhar planos (arquivo .mgplan e código de texto).
import { S, listObjects } from './state.js';
import { customIcons } from './icons.js';

export const FORMAT = 'mapgenplanner';

export function buildPlan({ embedMap = true } = {}) {
  const ref = S.mapRef ? { ...S.mapRef } : null;
  if (ref && !embedMap) delete ref.data;
  return {
    format: FORMAT, v: 1, saved: new Date().toISOString(),
    map: ref, icons: (() => { const used = new Set(listObjects().map((o) => o.icon)); return customIcons().filter((i) => used.has(i.id)); })(), objects: listObjects().map((o) => { const c = { ...o }; return c; }),
  };
}

export function parsePlan(text) {
  const obj = typeof text === 'string' ? JSON.parse(text) : text;
  if (!obj || obj.format !== FORMAT || !Array.isArray(obj.objects)) throw new Error('Arquivo/código de plano inválido');
  return obj;
}

// ---- código de compartilhamento (texto) ----
const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64 = (b) => { b = b.replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '='; const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

async function pipe(bytes, stream) {
  const r = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await r.arrayBuffer());
}

export async function planToCode() {
  const p = buildPlan({ embedMap: false });
  const bytes = new TextEncoder().encode(JSON.stringify(p));
  if (typeof CompressionStream !== 'undefined') return 'MGP1:' + toB64(await pipe(bytes, new CompressionStream('deflate-raw')));
  return 'MGP0:' + toB64(bytes);
}
export async function codeToPlan(code) {
  code = code.trim().replace(/\s+/g, '');
  const m = code.match(/^MGP([01]):(.+)$/);
  if (!m) throw new Error('Código inválido (deve começar com MGP1:)');
  let bytes = fromB64(m[2]);
  if (m[1] === '1') {
    if (typeof DecompressionStream === 'undefined') throw new Error('Este dispositivo não suporta o código comprimido');
    bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  }
  return parsePlan(new TextDecoder().decode(bytes));
}

// ---- arquivos ----
const cap = () => (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() ? window.Capacitor.Plugins : null);

export async function saveFile(filename, text, mime = 'application/json') {
  const P = cap();
  if (P && P.Filesystem && P.Share) {
    const w = await P.Filesystem.writeFile({ path: filename, data: text, directory: 'CACHE', encoding: 'utf8' });
    await P.Share.share({ title: filename, url: w.uri, dialogTitle: 'Compartilhar plano' });
    return 'shared';
  }
  const blob = new Blob([text], { type: mime }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return 'downloaded';
}
export async function shareText(title, text) {
  const P = cap();
  if (P && P.Share) { await P.Share.share({ title, text, dialogTitle: title }); return true; }
  if (navigator.share) { await navigator.share({ title, text }); return true; }
  return false;
}
export function pickFile(accept) {
  return new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept || '';
    i.onchange = () => res(i.files[0] || null); i.click();
  });
}
export const readText = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(file); });

// ---- autosave ----
const KEY = 'mgp.plan';
export function autosave() {
  try {
    const p = buildPlan({ embedMap: false });
    localStorage.setItem(KEY, JSON.stringify(p));
    if (S.mapRef && S.mapRef.data) localStorage.setItem('mgp.mapdata', JSON.stringify(S.mapRef));
  } catch { /* quota */ }
}
export function loadAutosave() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!p) return null;
    if (p.map && !p.map.data && !/^mapa\d+$/.test(p.map.id)) {
      const md = JSON.parse(localStorage.getItem('mgp.mapdata') || 'null');
      if (md && md.id === p.map.id) p.map = md;
    }
    return p;
  } catch { return null; }
}
export function backupBeforeJoin() {
  try { localStorage.setItem('mgp.backup', JSON.stringify(buildPlan({ embedMap: false }))); } catch {}
}
