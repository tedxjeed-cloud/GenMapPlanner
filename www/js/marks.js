// Ordens, sinais de inimigo e apoio de fogo (todos temporários).
import { GLYPH, SYM_INK } from './symbols.js';
import { tint } from './icons.js';

export const TTL = 60000; // ordens e sinais somem após 1 minuto

export const MARKS = {
  move:     { name: 'Avançar / mover aqui', short: 'Avançar', group: 'order', color: '#3b8eea', size: 0.30 },
  hold:     { name: 'Segurar / defender aqui', short: 'Segurar', group: 'order', color: '#3fa34d', size: 0.30 },
  attack:   { name: 'Atacar aqui', short: 'Atacar', group: 'order', color: '#f08a24', size: 0.30 },
  fall:     { name: 'Recuar para cá', short: 'Recuar', group: 'order', color: '#aab4bd', size: 0.30 },
  rally:    { name: 'Reunir aqui', short: 'Reunir', group: 'order', color: '#d9b02a', size: 0.30 },
  scout:    { name: 'Reconhecer aqui', short: 'Reconhecer', group: 'order', color: '#27b5c9', size: 0.30 },
  req_arty: { name: 'Pedir artilharia aqui', short: 'Pede artilharia', group: 'order', color: '#ff5a2a', size: 0.30 },
  req_air:  { name: 'Pedir rajada aérea aqui', short: 'Pede rajada', group: 'order', color: '#e8c52e', size: 0.30 },
  enemy:      { name: 'Inimigo aqui', short: 'Inimigo', group: 'signal', color: '#d63b3b', size: 0.2 },
  enemy_from: { name: 'Inimigo veio de (arraste)', short: 'Inimigo', group: 'signal', color: '#d63b3b', size: 0.2, two: true },
};
export const CALLS = {
  arty: { name: 'Artilharia', color: '#ff5a2a' },
  air: { name: 'Rajada aérea', color: '#ffd23a' },
};
// Tempos estimados (segundos). NÃO são valores oficiais do jogo: ajuste na aba Ordens.
export const ARTY_R = 19; // raio padrão (px do mapa) do clique rápido de artilharia
export const TIMING_DEFAULT = { arty: { delay: 15, dur: 30 }, air: { delay: 10, dur: 15 } };

export const endTime = (o) => (o.k === 'call' ? o.t + (o.delay || 0) + (o.dur ?? 30000) : o.t + (o.ttl || TTL));
export const isExpired = (o, now) => (o.k === 'call' || o.k === 'mark') && now > endTime(o);
export const fmtAge = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// Cada ordem é uma ficha com ponta (a ponta marca o lugar exato); inimigos são o losango hostil da APP-6.
// O preenchimento colorido desce conforme o tempo acaba.
const paths = {};
const glyphPath = (t) => (paths[t] = paths[t] || new Path2D(GLYPH[t]));
export function drawGlyph(ctx, type, cx, cy, size, color = SYM_INK) {
  ctx.save(); ctx.translate(cx - size / 2, cy - size / 2); ctx.scale(size / 256, size / 256);
  ctx.fillStyle = color; ctx.fill(glyphPath(type)); ctx.restore();
}
/** Distância (px) do ponto marcado até o centro do desenho. */
export const markLift = (type, size) => (MARKS[type]?.group === 'order' ? size * 0.93 : 0);

export function drawBadge(ctx, type, x, y, size, frac = 1) {
  const def = MARKS[type]; if (!def) return;
  ctx.save(); ctx.lineJoin = 'round'; ctx.beginPath();
  let top, height;
  const enemy = def.group === 'signal';
  if (enemy) {
    const h = size * 0.66; top = y - h; height = h * 2;
    ctx.moveTo(x, y - h); ctx.lineTo(x + h, y); ctx.lineTo(x, y + h); ctx.lineTo(x - h, y);
  } else {
    const w = size * 1.12, body = size * 1.02, tip = size * 0.42;
    top = y - body - tip; height = body + tip;
    ctx.moveTo(x - w / 2, top); ctx.lineTo(x + w / 2, top); ctx.lineTo(x + w / 2, top + body); ctx.lineTo(x, y); ctx.lineTo(x - w / 2, top + body);
  }
  ctx.closePath();
  ctx.lineWidth = Math.max(1.2, size * 0.09) + Math.max(2, size * 0.14); ctx.strokeStyle = '#eceee2'; ctx.stroke();
  ctx.fillStyle = '#eceee2'; ctx.fill();
  ctx.save(); ctx.clip(); ctx.fillStyle = tint(def.color, 0.22); const f = height * Math.max(0, Math.min(1, frac)); ctx.fillRect(x - size, top + height - f, size * 2, f); ctx.restore();
  ctx.lineWidth = Math.max(1.2, size * 0.09); ctx.strokeStyle = SYM_INK; ctx.stroke();
  if (enemy) {
    const k = size * 0.3; ctx.lineWidth = Math.max(1, size * 0.08); ctx.beginPath();
    ctx.moveTo(x - k, y - k); ctx.lineTo(x + k, y + k); ctx.moveTo(x + k, y - k); ctx.lineTo(x - k, y + k); ctx.stroke();
  } else drawGlyph(ctx, type, x, y - size * 0.93, size * 0.82);
  ctx.restore();
}

const urlCache = {};
export function markIconUrl(type, px = 48) {
  if (urlCache[type]) return urlCache[type];
  const c = document.createElement('canvas'); c.width = c.height = px * 2;
  const x = c.getContext('2d'), def = MARKS[type];
  if (!def) { drawGlyph(x, type, px, px, px * 1.6); return (urlCache[type] = c.toDataURL()); }
  if (def.group === 'signal') drawBadge(x, type, px, px, px * 1.4); else drawBadge(x, type, px, px * 1.93, px * 1.3);
  return (urlCache[type] = c.toDataURL());
}
