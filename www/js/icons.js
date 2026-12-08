// Ícones táticos (estilo simbologia militar/APP-6), gerados como SVG.
const S = 'fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"';
const SW = (w) => S.replace('stroke-width="3.6"', `stroke-width="${w}"`);
const txt = (t, fs = 19, dy = 0) =>
  `<text x="32" y="${(32 + fs * 0.36 + dy).toFixed(1)}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="${fs}" fill="#fff">${t}</text>`;
const X = (o = 1) => `<path ${S} opacity="${o}" d="M10 18L54 46M54 18L10 46"/>`;
const star = () => {
  const p = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 7 : 16, a = -Math.PI / 2 + (i * Math.PI) / 5;
    p.push((32 + r * Math.cos(a)).toFixed(1) + ',' + (32 + r * Math.sin(a)).toFixed(1));
  }
  return `<polygon points="${p.join(' ')}" fill="#fff"/>`;
};
const wheel = (x, y) => `<circle cx="${x}" cy="${y}" r="4.2" fill="#fff"/>`;

export const CATS = ['Infantaria', 'Especialistas', 'Apoio', 'Veículos', 'Marcações', 'Ícone pra criança'];

export const ICONS = [
  // Infantaria
  { id: 'rifle', name: 'Fuzileiro', cat: 0, g: X() },
  { id: 'tl', name: 'Líder de equipe (TL)', cat: 0, g: X(0.35) + txt('TL') },
  { id: 'sl', name: 'Líder de esquadrão (SL)', cat: 0, g: X(0.35) + txt('SL') },
  { id: 'pl', name: 'Líder de pelotão (PL)', cat: 0, g: X(0.35) + txt('PL') },
  { id: 'cmd', name: 'Comandante', cat: 0, g: star() },
  { id: 'hq', name: 'Quartel / QG', cat: 0, g: txt('HQ', 20) },
  // Especialistas
  { id: 'at', name: 'Anti-tanque (AT)', cat: 1, g: `<path ${S} d="M10 47L32 17L54 47"/>` + txt('AT', 13, 8) },
  { id: 'mg', name: 'Metralhadora (MG)', cat: 1, g: X(0.35) + txt('MG') },
  { id: 'ar', name: 'Fuzileiro automático (AR)', cat: 1, g: X(0.35) + txt('AR') },
  { id: 'gl', name: 'Granadeiro (GL)', cat: 1, g: X(0.35) + txt('GL') },
  { id: 'dm', name: 'Atirador designado (DM)', cat: 1, g: X(0.35) + txt('DM') },
  {
    id: 'sniper', name: 'Sniper', cat: 1,
    g: `<circle cx="32" cy="32" r="10" ${S}/><path ${S} d="M32 14V24M32 40V50M14 32H24M40 32H50"/><circle cx="32" cy="32" r="2" fill="#fff"/>`,
  },
  { id: 'recon', name: 'Reconhecimento (Recon)', cat: 1, g: `<path ${SW(4.4)} d="M8 48L56 16"/>` },
  { id: 'radio', name: 'Operador de rádio (RTO)', cat: 1, g: `<path d="M40 15L23 35H33L25 50L45 27H34Z" fill="#fff"/>` },
  { id: 'medic', name: 'Médico', cat: 1, g: `<path ${SW(6.5)} d="M32 17V47M17 32H47"/>` },
  { id: 'eng', name: 'Engenheiro (EN)', cat: 1, g: txt('EN', 20) },
  // Apoio
  { id: 'supply', name: 'Suprimentos', cat: 2, g: `<rect x="16" y="19" width="32" height="26" ${S}/><path ${S} d="M16 28H48M32 19V45"/>` },
  // Veículos
  { id: 'tank', name: 'Tanque', cat: 3, g: `<rect x="12" y="22" width="40" height="20" rx="10" ${S}/>` },
  { id: 'apc', name: 'Blindado (APC/IFV)', cat: 3, g: `<rect x="12" y="20" width="40" height="24" rx="12" ${S}/><path ${SW(3)} d="M24 27L40 37M40 27L24 37"/>` },
  {
    id: 'truck', name: 'Caminhão', cat: 3,
    g: `<path ${S} d="M11 22H36V40H11ZM36 28H47L53 34V40H36"/>` + wheel(21, 43) + wheel(44, 43),
  },
  { id: 'jeep', name: 'Veículo leve', cat: 3, g: `<path ${S} d="M11 38L15 27H27L31 21H40L44 27H53L53 38Z"/>` + wheel(22, 41) + wheel(43, 41) },
  // Marcações
  { id: 'rally', name: 'Ponto de encontro', cat: 4, g: `<path ${S} d="M21 48V16"/><path d="M21 17L46 24L21 32Z" fill="#fff"/>` },
  {
    id: 'obj', name: 'Objetivo', cat: 4,
    g: `<circle cx="32" cy="32" r="15" ${S}/><circle cx="32" cy="32" r="6" ${S}/><circle cx="32" cy="32" r="1.5" fill="#fff"/>`,
  },
  { id: 'cp', name: 'Ponto de controle (CP)', cat: 4, g: txt('CP', 20) },
  { id: 'danger', name: 'Perigo / Mina / IED', cat: 4, g: `<path ${S} d="M32 15L51 48H13Z"/>` + txt('!', 17, 6) },
  { id: 'binoc', name: 'Reconhecimento (Recon)', cat: 5, g: `<path fill="#000" fill-rule="evenodd" d="M13 20Q13 15 18 15L22 15Q27 15 27 20L27 23L37 23L37 20Q37 15 42 15L46 15Q51 15 51 20L51 25Q56 28 56 36C56 43 51 48 44.500 48C39 48 36 45 35 41L29 41C28 45 25 48 19.500 48C13 48 8 43 8 36Q8 28 13 25ZM27 36A7.500 7.500 0 1 0 12 36A7.500 7.500 0 1 0 27 36ZM52 36A7.500 7.500 0 1 0 37 36A7.500 7.500 0 1 0 52 36Z"/>` },
  { id: 'radio2', name: 'Operador de rádio (RTO)', cat: 5, g: `<g stroke="#0d1117" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">`
      + `<path d="M21 31C12 31 11 41 17 47" fill="none" stroke-width="5.4"/><path d="M21 31C12 31 11 41 17 47" fill="none" stroke="#fff" stroke-width="2.4"/>`
      + `<rect x="24" y="14" width="4.4" height="10" rx="1.2" fill="#fff"/><rect x="35.6" y="14" width="4.4" height="10" rx="1.2" fill="#fff"/>`
      + `<rect x="20" y="22" width="24" height="27" rx="5" fill="#fff"/></g>`
      + `<circle cx="26" cy="29" r="2.3" fill="#0d1117"/><circle cx="32" cy="29" r="2.3" fill="#0d1117"/><circle cx="38" cy="29" r="2.3" fill="#0d1117"/>`
      + `<rect x="23.5" y="38" width="17" height="3.2" rx="1" fill="#0d1117"/><rect x="23.5" y="43" width="17" height="2.4" rx="1" fill="#0d1117"/>` },
];

export const ICON_BY_ID = Object.fromEntries(ICONS.map((i) => [i.id, i]));

export const COLORS = [
  { c: '#2f7de1', n: 'Azul' },
  { c: '#3fa34d', n: 'Verde' },
  { c: '#e0b72a', n: 'Amarelo' },
  { c: '#e8832a', n: 'Laranja' },
  { c: '#8e5bd6', n: 'Roxo' },
  { c: '#27b5c9', n: 'Ciano' },
  { c: '#cfd6dd', n: 'Branco' },
  { c: '#d63b3b', n: 'Vermelho (inimigo)' },
];
export const HOSTILE = '#d63b3b';

export function iconSvg(id, color) {
  const ic = ICON_BY_ID[id] || ICON_BY_ID.rifle;
  const hostile = color === HOSTILE;
  const frame = hostile
    ? `<polygon points="32,3 61,32 32,61 3,32" fill="${color}" stroke="#0d1117" stroke-width="3" stroke-linejoin="round"/>`
    : `<rect x="5" y="13" width="54" height="38" rx="4" fill="${color}" stroke="#0d1117" stroke-width="3"/>`;
  if (ic.custom) {
    if (!ic.frame) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="128" height="128"><image href="${ic.data}" x="0" y="0" width="64" height="64" preserveAspectRatio="xMidYMid meet"/></svg>`;
    const im = `<image href="${ic.data}" x="12" y="16" width="40" height="32" preserveAspectRatio="xMidYMid meet"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="128" height="128">${frame}${hostile ? `<g transform="translate(32 32) scale(.64) translate(-32 -32)">${im}</g>` : im}</svg>`;
  }
  const g = hostile ? `<g transform="translate(32 32) scale(.64) translate(-32 -32)">${ic.g}</g>` : ic.g;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="128" height="128">${frame}${g}</svg>`;
}
export const iconUri = (id, color) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(iconSvg(id, color));

const cache = new Map();
/** Retorna HTMLImageElement carregada ou null (e chama onLoad quando ficar pronta). */
export function iconImage(id, color, onLoad) {
  const k = id + color;
  let e = cache.get(k);
  if (!e) {
    const img = new Image();
    e = { img, ok: false };
    img.onload = () => { e.ok = true; onLoad && onLoad(); };
    img.src = iconUri(id, color);
    cache.set(k, e);
  }
  return e.ok ? e.img : null;
}

// ---------- ícones personalizados ----------
/** Registra (ou atualiza) um ícone personalizado {id,name,group,data,frame}. */
export function registerIcon(ic) {
  let ci = CATS.indexOf(ic.group);
  if (ci < 0) { CATS.push(ic.group); ci = CATS.length - 1; }
  const entry = { id: ic.id, name: ic.name, cat: ci, custom: true, data: ic.data, frame: ic.frame !== false, group: ic.group };
  const i = ICONS.findIndex((x) => x.id === ic.id);
  if (i >= 0) ICONS[i] = entry; else ICONS.push(entry);
  ICON_BY_ID[ic.id] = entry;
  for (const k of [...cache.keys()]) if (k.startsWith(ic.id)) cache.delete(k);
  return entry;
}
export function removeIcon(id) {
  const i = ICONS.findIndex((x) => x.id === id && x.custom);
  if (i < 0) return;
  ICONS.splice(i, 1); delete ICON_BY_ID[id];
  for (const k of [...cache.keys()]) if (k.startsWith(id)) cache.delete(k);
}
export const customIcons = () => ICONS.filter((i) => i.custom).map((i) => ({ id: i.id, name: i.name, group: i.group, data: i.data, frame: i.frame }));
