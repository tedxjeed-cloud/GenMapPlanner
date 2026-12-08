// Ordens, sinais de inimigo e apoio de fogo (todos temporários).
export const TTL = 60000; // ordens e sinais somem após 1 minuto

export const MARKS = {
  move:     { name: 'Avançar / mover aqui', short: 'AVANÇAR', group: 'order', color: '#3b8eea', size: 0.30 },
  hold:     { name: 'Segurar / defender aqui', short: 'SEGURAR', group: 'order', color: '#3fa34d', size: 0.30 },
  attack:   { name: 'Atacar aqui', short: 'ATACAR', group: 'order', color: '#f08a24', size: 0.30 },
  fall:     { name: 'Recuar para cá', short: 'RECUAR', group: 'order', color: '#aab4bd', size: 0.30 },
  rally:    { name: 'Reunir aqui', short: 'REUNIR', group: 'order', color: '#d9b02a', size: 0.30 },
  scout:    { name: 'Reconhecer aqui', short: 'RECON', group: 'order', color: '#27b5c9', size: 0.30 },
  req_arty: { name: 'Pedir artilharia aqui', short: 'PEDIR ARTILHARIA', group: 'order', color: '#ff5a2a', size: 0.30 },
  req_air:  { name: 'Pedir rajada aérea aqui', short: 'PEDIR RAJADA', group: 'order', color: '#e8c52e', size: 0.30 },
  enemy:      { name: 'Inimigo aqui', short: 'INIMIGO', group: 'signal', color: '#d63b3b', size: 0.2 },
  enemy_from: { name: 'Inimigos vieram de → até (arraste)', short: 'INIMIGO', group: 'signal', color: '#d63b3b', size: 0.2, two: true },
};
export const CALLS = {
  arty: { name: 'ARTILHARIA', color: '#ff5a2a' },
  air: { name: 'RAJADA AÉREA', color: '#ffd23a' },
};
// Tempos estimados (segundos). NÃO são valores oficiais do jogo: ajuste na aba Ordens.
export const ARTY_R = 19; // raio padrão (px do mapa) do clique rápido de artilharia
export const TIMING_DEFAULT = { arty: { delay: 15, dur: 30 }, air: { delay: 10, dur: 15 } };

export const endTime = (o) => (o.k === 'call' ? o.t + (o.delay || 0) + (o.dur ?? 30000) : o.t + (o.ttl || TTL));
export const isExpired = (o, now) => (o.k === 'call' || o.k === 'mark') && now > endTime(o);
export const fmtAge = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

/** Desenha o glifo branco do tipo de marca, centrado em (0,0), raio r. */
export function drawGlyph(ctx, type, r) {
  ctx.save();
  ctx.strokeStyle = '#fff'; ctx.fillStyle = '#fff'; ctx.lineWidth = Math.max(1.2, r * 0.2); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const L = (...p) => { ctx.beginPath(); ctx.moveTo(p[0] * r, p[1] * r); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * r, p[i + 1] * r); };
  switch (type) {
    case 'move': L(-0.7, 0, 0.55, 0); ctx.stroke(); L(0.1, -0.5, 0.7, 0, 0.1, 0.5); ctx.stroke(); break;
    case 'fall': L(0.7, 0, -0.55, 0); ctx.stroke(); L(-0.1, -0.5, -0.7, 0, -0.1, 0.5); ctx.stroke(); break;
    case 'hold': L(0, -0.8, 0.65, -0.5, 0.55, 0.2, 0, 0.8, -0.55, 0.2, -0.65, -0.5, 0, -0.8); ctx.stroke(); break;
    case 'attack': L(-0.6, -0.6, 0.6, 0.6); ctx.stroke(); L(0.6, -0.6, -0.6, 0.6); ctx.stroke(); break;
    case 'rally': L(-0.45, 0.8, -0.45, -0.8); ctx.stroke(); L(-0.4, -0.75, 0.7, -0.35, -0.4, 0.05); ctx.fill(); break;
    case 'scout': ctx.beginPath(); ctx.arc(0, 0, r * 0.55, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, r * 0.12, 0, 7); ctx.fill(); break;
    case 'req_arty': ctx.beginPath(); ctx.arc(0, 0, r * 0.5, 0, 7); ctx.stroke(); L(0, -0.85, 0, -0.35); ctx.stroke(); L(0, 0.35, 0, 0.85); ctx.stroke(); L(-0.85, 0, -0.35, 0); ctx.stroke(); L(0.35, 0, 0.85, 0); ctx.stroke(); break;
    case 'req_air': ctx.lineWidth = 1; L(0.8, 0, -0.1, -0.2, -0.35, -0.75, -0.55, -0.75, -0.45, -0.15, -0.8, -0.1, -0.85, -0.35, -1, -0.35, -1, 0.35, -0.85, 0.35, -0.8, 0.1, -0.45, 0.15, -0.55, 0.75, -0.35, 0.75, -0.1, 0.2); ctx.closePath(); ctx.fill(); break;
    default: ctx.font = `800 ${r * 1.6}px Arial,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', 0, r * 0.08);
  }
  ctx.restore();
}

/** Desenha o selo (quadrado arredondado ou losango) de uma marca. */
export function drawBadge(ctx, type, x, y, size) {
  const def = MARKS[type]; if (!def) return;
  const h = size / 2;
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = def.color; ctx.strokeStyle = '#0d1117'; ctx.lineWidth = Math.max(1, size * 0.07); ctx.lineJoin = 'round';
  ctx.beginPath();
  if (def.group === 'signal') { ctx.moveTo(0, -h * 1.15); ctx.lineTo(h * 1.15, 0); ctx.lineTo(0, h * 1.15); ctx.lineTo(-h * 1.15, 0); ctx.closePath(); }
  else { const r = h * 0.28; ctx.moveTo(-h + r, -h); ctx.arcTo(h, -h, h, h, r); ctx.arcTo(h, h, -h, h, r); ctx.arcTo(-h, h, -h, -h, r); ctx.arcTo(-h, -h, h, -h, r); ctx.closePath(); }
  ctx.fill(); ctx.stroke();
  ctx.scale(def.group === 'signal' ? 0.72 : 1, def.group === 'signal' ? 0.72 : 1);
  drawGlyph(ctx, type, h * 0.62);
  ctx.restore();
}

const urlCache = {};
export function markIconUrl(type, px = 44) {
  if (urlCache[type]) return urlCache[type];
  const c = document.createElement('canvas'); c.width = c.height = px * 2;
  const x = c.getContext('2d'); drawBadge(x, type, px, px, px * 1.55);
  return (urlCache[type] = c.toDataURL());
}
