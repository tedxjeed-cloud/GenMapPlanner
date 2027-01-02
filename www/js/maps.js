// Mapas embutidos, importação de mapas próprios e upscale (Lanczos/bicúbico do navegador + nitidez).
// lw/lh = tamanho lógico do mapa, em que posições, grade e planos salvos são medidos; não muda com a resolução do arquivo.
const KHO = { cols: 10, rows: 7 };                                            // A–J × 1–7 (confere com o jogo)
// Valley View no jogo: quadrantes de tamanho fixo, A–G; a última coluna fica cortada e a linha 7 quase fora do mapa.
const VV = { cols: 7, rows: 7, cw: 139.55, ch: 139.55, x0: 0, y0: -3 };
// Mapa sem grade própria usa o padrão: A–J × 1–7 dividindo a imagem.
const mapa = (id, file, name, lw, lh, grid) => ({ id, name, src: `maps/${file}.webp`, thumb: `maps/thumbs/${file}.webp`, lw, lh, ...(grid && { grid }) });

export const BUNDLED = [
  mapa('fulda', 'fulda-gap', 'Fulda Gap', 610, 1200),
  mapa('fuldae', 'fulda-gap-esrgan', 'Fulda Gap (Upscale ESRGAN)', 610, 1200),
  mapa('mapa1', 'mapa1', 'Khokhlovka', 1183, 786, KHO),
  mapa('morslingen', 'morslingen', 'Morslingen', 1200, 1154),
  mapa('mapa2', 'mapa2', 'Valley View', 932, 843, VV),
  mapa('vavidas', 'vavidas', 'Vavidas', 782, 1200),
  mapa('vavidase', 'vavidas-esrgan', 'Vavidas (Upscale ESRGAN)', 782, 1200),
  mapa('wukong', 'wukong-delta', 'Wukong Delta', 1200, 983),
  mapa('rudna', 'zts-rudna', 'ZTS Rudna', 910, 1200),
  mapa('rudnae', 'zts-rudna-esrgan', 'ZTS Rudna (Upscale ESRGAN)', 910, 1200),
];
export const DEFAULT_MAP = 'mapa1';
// variantes retiradas: planos e salas antigos abrem na versão atual do mesmo mapa
export const MAP_ALIAS = { mapa1e: 'mapa1', mapa1e8: 'mapa1', mapa2e: 'mapa2', mapa2e8: 'mapa2' };
const lowMem = /Android|iPhone|iPad/i.test(navigator.userAgent) || (navigator.deviceMemory || 8) < 4;
export const MAX_PIXELS = lowMem ? 64e6 : 150e6; // limite de memória do upscale
export const MAX_SIDE = 16384;

export function loadImage(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('Não foi possível carregar a imagem'));
    im.src = src;
  });
}

export function maxFactor(w, h) {
  return Math.max(1, Math.min(MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_PIXELS / (w * h))));
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function sharpen(canvas, amount) {
  const w = canvas.width, h = canvas.height, ctx = canvas.getContext('2d'), BAND = 256, c = 1 + 4 * amount;
  for (let y0 = 0; y0 < h; y0 += BAND) {
    const ya = Math.max(0, y0 - 1), yb = Math.min(h, y0 + BAND + 1), n = yb - ya;
    const img = ctx.getImageData(0, ya, w, n), src = new Uint8ClampedArray(img.data), d = img.data;
    for (let y = 1; y < n - 1; y++) {
      let i = (y * w + 1) * 4;
      for (let x = 1; x < w - 1; x++, i += 4)
        for (let k = 0; k < 3; k++) { const j = i + k; d[j] = c * src[j] - amount * (src[j - 4] + src[j + 4] + src[j - w * 4] + src[j + w * 4]); }
    }
    const top = y0 - ya; // descarta a linha de sobreposição
    ctx.putImageData(img, 0, ya, 0, top, w, Math.min(BAND, h - y0));
    if ((y0 / BAND) % 8 === 7) await tick();
  }
}

/**
 * Gera uma versão ampliada do mapa. factor=1 e sem nitidez devolve a própria imagem.
 * Retorna {canvas|img, factor}
 */
export async function buildMapBitmap(img, factor, doSharpen, onProgress) {
  const w0 = img.naturalWidth, h0 = img.naturalHeight;
  const f = Math.min(factor, maxFactor(w0, h0));
  if (f <= 1 && !doSharpen) return { source: img, factor: 1 };
  let cur = img, cw = w0, ch = h0;
  const target = f;
  let done = 1;
  // ampliação em passos de até 2x (resultado mais limpo que um salto único)
  while (done < target - 1e-6) {
    const step = Math.min(2, target / done);
    const nw = Math.round(cw * step), nh = Math.round(ch * step);
    const c = document.createElement('canvas'); c.width = nw; c.height = nh;
    const x = c.getContext('2d');
    if (!x) { if (cur === img) return { source: img, factor: 1 }; break; }
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(cur, 0, 0, nw, nh);
    cur = c; cw = nw; ch = nh; done *= step;
    onProgress && onProgress(done / target);
    await tick();
  }
  if (cur === img) {
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    c.getContext('2d').drawImage(img, 0, 0); cur = c;
  }
  if (doSharpen) { await tick(); await sharpen(cur, f > 1 ? 0.35 : 0.25); }
  return { source: cur, factor: f };
}

/** Lê um arquivo de imagem e devolve data URL (reduzido se muito grande, para caber na sala). */
export async function fileToMapData(file) {
  const url = await new Promise((res, rej) => {
    const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file);
  });
  const img = await loadImage(url);
  const side = Math.max(img.naturalWidth, img.naturalHeight);
  if (url.length < 6e6 && side <= 4096) return { data: url, w: img.naturalWidth, h: img.naturalHeight };
  const s = Math.min(1, 4096 / side);
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return { data: c.toDataURL('image/jpeg', 0.88), w: c.width, h: c.height };
}
