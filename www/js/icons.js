// Símbolos militares (APP-6) para as unidades. Os desenhos vêm de symbols.js (gerado a partir do milsymbol).
import { SYM, SYM_INK } from './symbols.js';

export const CATS = ['Infantaria', 'Especialistas', 'Apoio', 'Veículos', 'Marcações', 'Ícone pra criança'];

export const ICONS = [
  { id: 'rifle', name: 'Fuzileiro', cat: 0 },
  { id: 'tl', name: 'Líder de equipe (TL)', cat: 0 },
  { id: 'sl', name: 'Líder de esquadrão (SL)', cat: 0 },
  { id: 'pl', name: 'Líder de pelotão (PL)', cat: 0 },
  { id: 'cmd', name: 'Comandante', cat: 0 },
  { id: 'hq', name: 'Quartel / QG', cat: 0 },
  { id: 'at', name: 'Anti-tanque (AT)', cat: 1 },
  { id: 'mg', name: 'Metralhadora (MG)', cat: 1 },
  { id: 'ar', name: 'Fuzileiro automático (AR)', cat: 1 },
  { id: 'gl', name: 'Granadeiro (GL)', cat: 1 },
  { id: 'dm', name: 'Atirador designado (DM)', cat: 1 },
  { id: 'sniper', name: 'Sniper', cat: 1 },
  { id: 'recon', name: 'Reconhecimento (Recon)', cat: 1 },
  { id: 'radio', name: 'Operador de rádio (RTO)', cat: 1 },
  { id: 'medic', name: 'Médico', cat: 1 },
  { id: 'eng', name: 'Engenheiro (EN)', cat: 1 },
  { id: 'supply', name: 'Suprimentos', cat: 2 },
  { id: 'tank', name: 'Tanque', cat: 3 },
  { id: 'apc', name: 'Blindado (APC/IFV)', cat: 3 },
  { id: 'truck', name: 'Caminhão', cat: 3 },
  { id: 'jeep', name: 'Veículo leve', cat: 3 },
  { id: 'rally', name: 'Ponto de encontro', cat: 4 },
  { id: 'obj', name: 'Objetivo', cat: 4 },
  { id: 'cp', name: 'Ponto de controle (CP)', cat: 4 },
  { id: 'danger', name: 'Perigo / Mina / IED', cat: 4 },
  { id: 'binoc', name: 'Reconhecimento (Recon)', cat: 5 },
  { id: 'radio2', name: 'Operador de rádio (RTO)', cat: 5 },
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

// tom claro da cor da equipe, como nas cores de preenchimento da APP-6 (o traço preto continua legível)
export function tint(hex, k = 0.28) {
  const n = parseInt(String(hex || '#ffffff').slice(1), 16) || 0;
  const mix = (v) => Math.round(v + (255 - v) * k).toString(16).padStart(2, '0');
  return '#' + mix((n >> 16) & 255) + mix((n >> 8) & 255) + mix(n & 255);
}
// quadro padrão do símbolo (a moldura fica sempre do mesmo tamanho); escalão e haste podem passar dele
const STD = [11, 11, 189, 189];
export function iconBox(id, color) {
  const ic = ICON_BY_ID[id] || ICON_BY_ID.rifle, def = SYM[ic.id];
  return (!ic.custom && def && (color === HOSTILE ? def.hb : def.fb)) || STD;
}
const svg = (inner, [x0, y0, x1, y1] = STD) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" width="${((x1 - x0) * 128) / 178}" height="${((y1 - y0) * 128) / 178}">${inner}</svg>`;

export function iconSvg(id, color) {
  const ic = ICON_BY_ID[id] || ICON_BY_ID.rifle;
  const hostile = color === HOSTILE, fill = tint(color);
  if (ic.custom) {
    if (!ic.frame) return svg(`<image href="${ic.data}" x="11" y="11" width="178" height="178" preserveAspectRatio="xMidYMid meet"/>`);
    const frame = hostile ? `<path d="M100,28L172,100L100,172L28,100Z" fill="${fill}" stroke="${SYM_INK}" stroke-width="9"/>`
      : `<path d="M25,50h150v100H25z" fill="${fill}" stroke="${SYM_INK}" stroke-width="9"/>`;
    const box = hostile ? 'x="64" y="68" width="72" height="64"' : 'x="45" y="58" width="110" height="84"';
    return svg(frame + `<image href="${ic.data}" ${box} preserveAspectRatio="xMidYMid meet"/>`);
  }
  const def = SYM[ic.id] || SYM.rifle;
  return svg((hostile ? def.h : def.f).replaceAll('{F}', fill), iconBox(ic.id, color));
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
