// Canvas do mapa: render, zoom/pan, ferramentas de desenho e interação por toque/mouse.
import { S, commit, live, pushUndo, uid, canEdit, clone, on, emit, now } from './state.js';
import { MARKS, CALLS, ARTY_R, TTL, endTime, isExpired, fmtAge, drawBadge, markLift } from './marks.js';
import { iconImage, iconBox, HOSTILE } from './icons.js';

let cv, ctx, dpr = 1, W = 0, H = 0;
let mapSrc = null, mapW = 1, mapH = 1;
const view = { s: 1, tx: 0, ty: 0 };
let dirty = true, animUntil = 0;
const pings = [];
const cursors = new Map();
let preview = null; // desenho em andamento
let spaceDown = false;
export const hooks = { askText: async () => null, toast: () => {}, onPing: () => {}, onCursor: () => {}, onSelect: () => {}, onViewChange: () => {}, onContext: () => {} };

export const getView = () => view;
export const redraw = () => { dirty = true; };
const PAD = 24;   // margem para a régua da grade em volta do mapa
const fitScale = () => Math.max(0.01, Math.min((W - PAD * 2) / mapW, (H - PAD * 2) / mapH));
const FONT = "'Archivo Variable', system-ui, Arial, sans-serif";
const theme = { sheet: '#c2c5b2', paper: '#cdd0bf', ink: '#171a11' };
export function setTheme(t) { Object.assign(theme, t); redraw(); }

export function initCanvas(el) {
  cv = el; ctx = cv.getContext('2d');
  const ro = new ResizeObserver(resize); ro.observe(cv.parentElement);
  resize();
  bindInput();
  on('objects', redraw);
  const loop = () => { if (dirty || performance.now() < animUntil) draw(); requestAnimationFrame(loop); };
  loop();
  window.addEventListener('keydown', (e) => { if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) spaceDown = true; });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') spaceDown = false; });
}

function resize() {
  const r = cv.parentElement.getBoundingClientRect();
  const first = W === 0;
  const keep = !first && mapSrc ? { c: toMap(W / 2, (H - inset) / 2), k: view.s / fitScale() } : null;
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  W = Math.max(1, r.width); H = Math.max(1, r.height);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  if (first && mapSrc) fitView();
  if (keep) { view.s = keep.k * fitScale(); view.tx = W / 2 - keep.c[0] * view.s; view.ty = (H - inset) / 2 - keep.c[1] * view.s; hooks.onViewChange(); }
  redraw();
}

export function setMapBitmap(source, w, h, keepView) {
  mapSrc = source; mapW = w; mapH = h;
  if (!keepView) fitView();
  redraw();
}
let inset = 0;   // altura (px) coberta pelo painel no celular
export function setInset(px) {
  const next = Math.max(0, Math.min(px, H - 80)), d = next - inset;
  if (!d) return;
  inset = next; view.ty -= d / 2; redraw(); hooks.onViewChange();
}
export function fitView() {
  view.s = fitScale();
  view.tx = (W - mapW * view.s) / 2; view.ty = (H - inset - mapH * view.s) / 2;
  redraw(); hooks.onViewChange();
}
export function zoomAt(f, cx = W / 2, cy = H / 2) {
  const ns = Math.max(fitScale() * 0.5, Math.min(view.s * f, 24));
  const k = ns / view.s;
  view.tx = cx - (cx - view.tx) * k; view.ty = cy - (cy - view.ty) * k; view.s = ns;
  redraw(); hooks.onViewChange();
}
export function centerOn(x, y, minScale) {
  if (minScale && view.s < minScale) view.s = minScale;
  view.tx = W / 2 - x * view.s; view.ty = (H - inset) / 2 - y * view.s; redraw(); hooks.onViewChange();
}
export const toScreen = (x, y) => [x * view.s + view.tx, y * view.s + view.ty];
export const toMap = (sx, sy) => [(sx - view.tx) / view.s, (sy - view.ty) / view.s];

export function addPing(x, y, color, name) {
  pings.push({ x, y, color: color || '#ffd54a', name, t: performance.now() });
  animUntil = performance.now() + 3200; redraw();
}
export function setCursor(id, x, y, name, gone) {
  if (gone) cursors.delete(id); else cursors.set(id, { x, y, name, t: performance.now() });
  redraw();
}

// ---------- render ----------
const unitPx = (o) => {
  const k = Math.max(0.6, Math.min(4, Math.pow(view.s / fitScale(), 0.7)));
  return 46 * (o.size || 1) * k * uiScale;
};

function draw() {
  dirty = false;
  const now = performance.now();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = theme.sheet; ctx.fillRect(0, 0, W, H);
  if (mapSrc) {
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.tx, dpr * view.ty);
    ctx.drawImage(mapSrc, 0, 0, mapW, mapH);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  if (S.grid && mapSrc) drawGrid();
  const objs = [...S.objects.values()].sort((a, b) => a.rev - b.rev);
  for (const o of objs) if (o.k === 'area') drawArea(o);
  for (const o of objs) if (o.k === 'unit' && o.fov) drawFov(o);
  for (const o of objs) if (o.k === 'block') drawBlock(o);
  for (const o of objs) if (o.k === 'line') drawLine(o);
  for (const o of objs) if (o.k === 'text') drawText(o);
  for (const o of objs) if (o.k === 'unit') drawUnit(o);
  if (S.sel.size === 1 && canEdit()) { const u = S.objects.get([...S.sel][0]); if (u && u.k === 'unit' && u.fov) drawFovHandles(u); }
  for (const o of objs) if (o.k === 'call') drawCall(o);
  for (const o of objs) if (o.k === 'mark') drawMark(o);
  if (preview) drawPreview(preview);
  if (mapSrc) drawCollar();
  // cursores remotos
  for (const [id, c] of cursors) {
    if (now - c.t > 6000) { cursors.delete(id); continue; }
    const [x, y] = toScreen(c.x, c.y);
    ctx.fillStyle = '#ffd54a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 4, y + 16); ctx.lineTo(x + 9, y + 11); ctx.closePath(); ctx.fill(); ctx.stroke();
    label(c.name || '', x + 12, y + 20, 11, '#ffd54a');
    animUntil = Math.max(animUntil, now + 200);
  }
  // pings
  for (let i = pings.length - 1; i >= 0; i--) {
    const p = pings[i], t = (now - p.t) / 3000;
    if (t > 1) { pings.splice(i, 1); continue; }
    const [x, y] = toScreen(p.x, p.y);
    for (let k = 0; k < 3; k++) {
      const tt = (t * 3 - k * 0.5); if (tt < 0 || tt > 1.2) continue;
      ctx.strokeStyle = p.color; ctx.globalAlpha = Math.max(0, 1 - tt); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, 8 + tt * 46, 0, 7); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill();
    if (p.name) label(p.name, x + 10, y - 10, 12, p.color);
  }
  hooks.onFrame && hooks.onFrame();
}

export let uiScale = 1;
export function setUiScale(v) { uiScale = v; redraw(); }
function label(text, x, y, size, color = '#fff', align = 'left') {
  size = Math.max(7, size * uiScale);
  ctx.font = `700 ${size}px ${FONT}`; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.lineJoin = 'round'; ctx.strokeText(text, x, y);
  ctx.fillStyle = color; ctx.fillText(text, x, y);
}

let gridCfg = null;
export function setGrid(g) { gridCfg = g || null; }
// Padrão geral: A–J × 1–7 dividindo o mapa; mapas conhecidos trazem a própria configuração.
function gridDef() {
  const g = gridCfg || {}, cols = g.cols || 10, rows = g.rows || 7;
  return { cols, rows, cw: g.cw || mapW / cols, ch: g.ch || mapH / rows, x0: g.x0 || 0, y0: g.y0 || 0 };
}

function drawGrid() {
  const { cols, rows, cw, ch, x0, y0 } = gridDef(), cl = (v, m) => Math.max(0, Math.min(m, v));
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let i = 0; i <= cols; i++) { const mx = x0 + i * cw; if (mx < -0.5 || mx > mapW + 0.5) continue; const [x, ya] = toScreen(mx, 0), [, yb] = toScreen(0, mapH); ctx.moveTo(x, ya); ctx.lineTo(x, yb); }
  for (let j = 0; j <= rows; j++) { const my = y0 + j * ch; if (my < -0.5 || my > mapH + 0.5) continue; const [xa, y] = toScreen(0, my), [xb] = toScreen(mapW, 0); ctx.moveTo(xa, y); ctx.lineTo(xb, y); }
  ctx.stroke();
  ctx.restore();
}

// Régua da folha: letras das colunas em cima e números das linhas à esquerda, presas à borda do mapa
// (ou à borda da tela quando o mapa está ampliado), para sempre saber em que quadrante se está olhando.
function drawCollar() {
  const { cols, rows, cw, ch, x0, y0 } = gridDef(), B = 20;
  const [ml, mt] = toScreen(0, 0), [mr, mb] = toScreen(mapW, mapH);
  const top = Math.max(mt - B, 0), left = Math.max(ml - B, 0), R = Math.min(mr, W), Bt = Math.min(mb, H);
  const vl = Math.max(ml, left + B), vt = Math.max(mt, top + B);
  ctx.save();
  ctx.lineWidth = 1.5; ctx.strokeStyle = theme.ink; ctx.strokeRect(ml, mt, mr - ml, mb - mt);
  if (R > left && Bt > top) {
    ctx.fillStyle = theme.paper; ctx.fillRect(left, top, R - left, B); ctx.fillRect(left, top, B, Bt - top);
    ctx.fillStyle = theme.ink; ctx.font = `700 12px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.beginPath(); ctx.moveTo(left + B, top + B); ctx.lineTo(R, top + B); ctx.moveTo(left + B, top + B); ctx.lineTo(left + B, Bt); ctx.lineWidth = 1.5; ctx.stroke();
    ctx.lineWidth = 1; ctx.beginPath();
    for (let i = 0; i < cols; i++) {
      const a = toScreen(x0 + i * cw, 0)[0], b = toScreen(x0 + (i + 1) * cw, 0)[0], va = Math.max(a, vl), vb = Math.min(b, R);
      if (a >= vl && a <= R) { ctx.moveTo(a, top + 3); ctx.lineTo(a, top + B); }
      if (vb - va >= 11) ctx.fillText(String.fromCharCode(65 + i), (va + vb) / 2, top + B / 2 + 1);
    }
    for (let j = 0; j < rows; j++) {
      const a = toScreen(0, y0 + j * ch)[1], b = toScreen(0, y0 + (j + 1) * ch)[1], va = Math.max(a, vt), vb = Math.min(b, Bt);
      if (a >= vt && a <= Bt) { ctx.moveTo(left + 3, a); ctx.lineTo(left + B, a); }
      if (vb - va >= 13) ctx.fillText(String(j + 1), left + B / 2, (va + vb) / 2 + 1);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export const gridInfo = () => gridDef();
export function gridRef(x, y) {
  const { cols, rows, cw, ch, x0, y0 } = gridDef();
  const i = Math.max(0, Math.min(cols - 1, Math.floor((x - x0) / cw))), j = Math.max(0, Math.min(rows - 1, Math.floor((y - y0) / ch)));
  return String.fromCharCode(65 + i) + (j + 1);
}
export { CALLS, fmtAge };

function drawCall(o, ghost) {
  const def = CALLS[o.type] || CALLS.arty, col = def.color, n = now(), age = n - (o.t || n), del = o.delay || 0, dur = o.dur ?? 30000;
  if (!ghost && n > endTime(o)) return;
  const pending = !ghost && age < del, remain = pending ? del - age : del + dur - age, sel = S.sel.has(o.id), ph = (performance.now() % 1200) / 1200;
  ctx.save(); ctx.globalAlpha = ghost ? 0.75 : pending ? 0.7 : 1;
  let lx, ly;
  if (o.type === 'air') {
    const [x1, y1] = toScreen(o.x, o.y), [x2, y2] = toScreen(o.x2, o.y2), a = Math.atan2(y2 - y1, x2 - x1), w = Math.max(12, (o.w || 20) * view.s);
    ctx.lineCap = 'round'; ctx.setLineDash([]);
    ctx.strokeStyle = col + (pending ? '1f' : '3a'); ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.setLineDash([10, 7]); ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
    const L = 16; ctx.fillStyle = col; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x2 + Math.cos(a) * 4, y2 + Math.sin(a) * 4); ctx.lineTo(x2 - Math.cos(a - 0.5) * L, y2 - Math.sin(a - 0.5) * L); ctx.lineTo(x2 - Math.cos(a + 0.5) * L, y2 - Math.sin(a + 0.5) * L); ctx.closePath(); ctx.stroke(); ctx.fill();
    ctx.save(); ctx.translate(x1, y1); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-4, -4); ctx.lineTo(-7, -13); ctx.lineTo(-10, -13); ctx.lineTo(-8, -3); ctx.lineTo(-12, -2); ctx.lineTo(-13, -6); ctx.lineTo(-15, -6); ctx.lineTo(-15, 6); ctx.lineTo(-13, 6); ctx.lineTo(-12, 2); ctx.lineTo(-8, 3); ctx.lineTo(-10, 13); ctx.lineTo(-7, 13); ctx.lineTo(-4, 4); ctx.closePath();
    ctx.fill(); ctx.stroke(); ctx.restore();
    lx = (x1 + x2) / 2; ly = (y1 + y2) / 2 - w / 2 - 22;
    if (!ghost && !pending) { ctx.strokeStyle = col; ctx.globalAlpha = 1 - ph; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x2, y2, 8 + ph * 34, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
  } else {
    const [x, y] = toScreen(o.x, o.y), r = Math.max(16, (o.r || ARTY_R) * view.s);
    ctx.fillStyle = col + (pending ? '1c' : '40'); ctx.setLineDash([12, 7]);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 6; ctx.stroke(); ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.stroke(); ctx.setLineDash([]);
    ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x - r - 6, y); ctx.lineTo(x - 6, y); ctx.moveTo(x + 6, y); ctx.lineTo(x + r + 6, y); ctx.moveTo(x, y - r - 6); ctx.lineTo(x, y - 6); ctx.moveTo(x, y + 6); ctx.lineTo(x, y + r + 6); ctx.stroke();
    ctx.fillStyle = col; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); ctx.stroke();
    lx = x; ly = y - r - 26;
    if (!ghost && !pending) { ctx.strokeStyle = col; ctx.globalAlpha = 1 - ph; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, r * (0.3 + ph * 0.8), 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
  }
  const t1 = def.name + ' ' + gridRef(o.x, o.y);
  const t2 = ghost ? '' : (pending ? 'chega em ' + fmtAge(remain) : 'faltam ' + fmtAge(remain)) + (o.by_name ? ', ' + o.by_name : '');
  label(t1, lx, ly, 13, col, 'center'); if (t2) label(t2, lx, ly + 14, 11, '#fff', 'center');
  if (sel) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 4]); ctx.strokeRect(lx - 80, ly - 14, 160, 32); ctx.setLineDash([]); }
  ctx.restore();
}

function markPos(o) { return o.two ? toScreen(o.x2, o.y2) : toScreen(o.x, o.y); }
function drawMark(o, ghost) {
  const def = MARKS[o.type]; if (!def) return;
  const n = now(); if (!ghost && n > endTime(o)) return;
  const [x, y] = markPos(o), sz = unitPx({ size: def.size }), sel = S.sel.has(o.id);
  const left = Math.max(0, endTime(o) - n), frac = ghost ? 1 : Math.min(1, left / (o.ttl || TTL)), fresh = !ghost && n - o.t < 5000;
  ctx.save(); ctx.globalAlpha = ghost ? 0.7 : 1;
  if (o.two) {
    const [x0, y0] = toScreen(o.x, o.y), a = Math.atan2(y - y0, x - x0), d = Math.hypot(x - x0, y - y0), stop = Math.max(0, d - sz * 0.9);
    const ex = x0 + Math.cos(a) * stop, ey = y0 + Math.sin(a) * stop;
    ctx.lineCap = 'round'; ctx.setLineDash([8, 6]); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.lineWidth = 2.2; ctx.strokeStyle = def.color; ctx.stroke(); ctx.setLineDash([]);
    const L = 9; ctx.fillStyle = def.color; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(ex + Math.cos(a) * 3, ey + Math.sin(a) * 3); ctx.lineTo(ex - Math.cos(a - 0.5) * L, ey - Math.sin(a - 0.5) * L); ctx.lineTo(ex - Math.cos(a + 0.5) * L, ey - Math.sin(a + 0.5) * L); ctx.closePath(); ctx.stroke(); ctx.fill();
    ctx.beginPath(); ctx.arc(x0, y0, 3.5, 0, 7); ctx.fill(); ctx.stroke();
  }
  const lift = markLift(o.type, sz), cy = y - lift, R = sz * 0.9;
  if (!ghost && fresh) { const ph = (performance.now() % 900) / 900; ctx.globalAlpha = 1 - ph; ctx.lineWidth = 2; ctx.strokeStyle = def.color; ctx.beginPath(); ctx.arc(x, y, 4 + ph * sz * 1.6, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; animUntil = Math.max(animUntil, performance.now() + 100); }
  drawBadge(ctx, o.type, x, y, sz, frac);
  if (sel) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.arc(x, cy, R + 4, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
  const fs = Math.max(9, Math.min(12, sz * 0.38 + 6)), base = o.type.startsWith('enemy') ? y + sz * 0.66 : y;
  label(def.short + (ghost ? '' : ' ' + fmtAge(left)), x, base + fs + 3, fs, '#fff', 'center');
  if (def.group === 'order' && o.by_name && !ghost) label(o.by_name, x, base + fs * 2 + 4, fs - 1, '#ffd54a', 'center');
  ctx.restore();
}

// ---------- campo de visão (cone) ----------
// unit.fov = { a1, a2, len, op, occl, broken, pts }
//   a1/a2: bordas em graus (0° = leste, horário, igual ao mapa); len: alcance em px do mapa; op: opacidade 0..1
//   occl: false desliga o bloqueio por obstáculos (padrão: ligado)
//   broken: LoS "quebrado": pts = [{a,l}, …] vértices da borda externa (cada um independente); a1/a2 acompanham o 1º/último
const normDeg = (d) => ((d % 360) + 360) % 360;
const RAD = Math.PI / 180;
const fovSpan = (f) => normDeg(f.a2 - f.a1) || 360;
export function defaultFov(o, op = 0.25) {
  const dir = o.rot !== null && o.rot !== undefined ? o.rot - 90 : -90;   // direção da unidade (0° = norte) ou para cima
  return { a1: normDeg(dir - 30), a2: normDeg(dir + 30), len: 160, op };
}
export const fovToBroken = (f) => { const sp = fovSpan(f); return { ...f, broken: true, pts: [{ a: normDeg(f.a1), l: f.len }, { a: normDeg(f.a1 + sp / 2), l: f.len }, { a: normDeg(f.a1 + sp), l: f.len }] }; };
export const fovToCone = (f) => { const n = f.pts.length, len = Math.round(f.pts.reduce((t, q) => t + q.l, 0) / n); const { pts, broken, ...r } = f; return { ...r, a1: f.pts[0].a, a2: f.pts[n - 1].a, len }; };
export function fovRotate(f, delta) {
  const g = { ...f, a1: normDeg(f.a1 + delta), a2: normDeg(f.a2 + delta) };
  if (f.broken) g.pts = f.pts.map((q) => ({ a: normDeg(q.a + delta), l: q.l }));
  return g;
}
export const fovMid = (f) => normDeg(f.a1 + fovSpan(f) / 2);
function validPts(pts) {
  let prev = 0;
  for (let i = 1; i < pts.length; i++) { const off = normDeg(pts[i].a - pts[0].a); if (off < prev + 0.5 || off > 357) return false; prev = off; }
  return true;
}
let lastVtx = -1;
export function fovAddPoint(f) {
  const n = f.pts.length; let best = 0, bg = -1;
  for (let i = 0; i < n - 1; i++) { const g = normDeg(f.pts[i + 1].a - f.pts[i].a); if (g > bg) { bg = g; best = i; } }
  const A = f.pts[best], B = f.pts[best + 1], pts = f.pts.slice();
  pts.splice(best + 1, 0, { a: normDeg(A.a + bg / 2), l: Math.round((A.l + B.l) / 2) });
  return { ...f, pts };
}
export function fovRemovePoint(f) {
  const n = f.pts.length; if (n <= 2) return f;
  let i = lastVtx > 0 && lastVtx < n - 1 ? lastVtx : Math.floor((n - 1) / 2);
  if (i <= 0 || i >= n - 1) i = 1;
  lastVtx = -1; return { ...f, pts: f.pts.filter((_, k) => k !== i) };
}
function rgba(hex, a) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || '#ffffff') || [0, 'ff', 'ff', 'ff'];
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
}
// obstáculos (k:'block') -> segmentos em coordenadas do mapa; blocos que contêm a unidade não a bloqueiam
function blockSegs(ox, oy) {
  const segs = [];
  for (const b of S.objects.values()) {
    if (b.k !== 'block' || b.shape === 'at') continue;     // barreira anti-blindado não tampa a visão
    if (b.shape === 'rect') {
      const x1 = b.x, y1 = b.y, x2 = b.x + b.w, y2 = b.y + b.h;
      if (ox > x1 && ox < x2 && oy > y1 && oy < y2) continue;
      segs.push([x1, y1, x2, y1], [x2, y1, x2, y2], [x2, y2, x1, y2], [x1, y2, x1, y1]);
    } else segs.push([b.x, b.y, b.x2, b.y2]);
  }
  return segs;
}
function rayHit(ox, oy, dx, dy, sg) {      // distância t>0 do raio ao segmento, ou Infinity
  const ex = sg[2] - sg[0], ey = sg[3] - sg[1], den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return Infinity;
  const t = ((sg[0] - ox) * ey - (sg[1] - oy) * ex) / den, u = ((sg[0] - ox) * dy - (sg[1] - oy) * dx) / den;
  return t > 1e-6 && u >= -1e-9 && u <= 1 + 1e-9 ? t : Infinity;
}
// polígono do campo de visão (coordenadas do mapa), já recortado pelos obstáculos
function fovPoly(o) {
  const f = o.fov, sp = f.broken ? normDeg(f.pts[f.pts.length - 1].a - f.pts[0].a) || 360 : fovSpan(f), start = f.broken ? f.pts[0].a : f.a1;
  const segs = f.occl === false ? [] : blockSegs(o.x, o.y), offs = new Set([0, sp]);
  for (let d = 1; d < sp; d++) offs.add(d);
  if (f.broken) for (const q of f.pts) offs.add(normDeg(q.a - start));
  for (const sg of segs) for (const [px, py] of [[sg[0], sg[1]], [sg[2], sg[3]]]) {
    const off = normDeg((Math.atan2(py - o.y, px - o.x) / RAD) - start);
    for (const e of [-0.02, 0, 0.02]) { const v = off + e; if (v > 0 && v < sp) offs.add(v); }
  }
  const list = [...offs].sort((x, y) => x - y), pts = [];
  const vtx = f.broken ? f.pts.map((q) => ({ off: normDeg(q.a - start) || 0, l: q.l, x: o.x + Math.cos(q.a * RAD) * q.l, y: o.y + Math.sin(q.a * RAD) * q.l })) : null;
  if (vtx) vtx[vtx.length - 1].off = sp;
  for (const off of list) {
    const th = (start + off) * RAD, dx = Math.cos(th), dy = Math.sin(th);
    let r = f.len;
    if (vtx) {
      let i = 0; while (i < vtx.length - 2 && off > vtx[i + 1].off) i++;
      const A = vtx[i], B = vtx[i + 1], t = rayHit(o.x, o.y, dx, dy, [A.x, A.y, B.x, B.y]);
      r = Number.isFinite(t) ? t : (A.l + B.l) / 2;
    }
    for (const sg of segs) { const t = rayHit(o.x, o.y, dx, dy, sg); if (t < r) r = t; }
    pts.push([o.x + dx * r, o.y + dy * r]);
  }
  return { pts, full: sp >= 359.5 };
}
function fovMaxLen(f) { return f.broken ? Math.max(...f.pts.map((q) => q.l)) : f.len; }
function drawFov(o) {
  const f = o.fov, [x, y] = toScreen(o.x, o.y), op = Math.max(0.03, Math.min(0.8, f.op ?? 0.25)), poly = fovPoly(o);
  ctx.save();
  const grd = ctx.createRadialGradient(x, y, 0, x, y, Math.max(8, fovMaxLen(f) * view.s));
  grd.addColorStop(0, rgba(o.color, op)); grd.addColorStop(1, rgba(o.color, op * 0.55));
  ctx.beginPath();
  if (!poly.full) ctx.moveTo(x, y);
  poly.pts.forEach((q, i) => { const [sx, sy] = toScreen(q[0], q[1]); (i === 0 && poly.full) ? ctx.moveTo(sx, sy) : ctx.lineTo(sx, sy); });
  ctx.closePath();
  ctx.fillStyle = grd; ctx.fill();
  ctx.lineJoin = 'round'; ctx.lineWidth = 3.4; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.stroke();
  ctx.lineWidth = 1.6; ctx.strokeStyle = rgba(o.color, 0.9); ctx.stroke();
  ctx.restore();
}
// alças: cone normal = 2 pontas + meio (gira); LoS quebrado = um ponto por vértice
function fovHandles(o) {
  const f = o.fov, [x, y] = toScreen(o.x, o.y), at = (deg, l) => [x + Math.cos(deg * RAD) * l * view.s, y + Math.sin(deg * RAD) * l * view.s];
  if (f.broken) return f.pts.map((q, i) => ({ n: 'v' + i, pt: at(q.a, q.l), r: 7 }));
  const sp = fovSpan(f);
  return [{ n: 'e1', pt: at(f.a1, f.len), r: 7 }, { n: 'e2', pt: at(f.a1 + sp, f.len), r: 7 }, { n: 'mid', pt: at(f.a1 + sp / 2, f.len), r: 5 }];
}
function drawFovHandles(o) {
  ctx.save(); ctx.lineWidth = 2; ctx.strokeStyle = '#0d1117'; ctx.fillStyle = '#fff';
  for (const h of fovHandles(o)) { ctx.beginPath(); ctx.arc(h.pt[0], h.pt[1], h.r, 0, 7); ctx.fill(); ctx.stroke(); }
  ctx.restore();
}
function fovHandleAt(o, p) {
  for (const h of fovHandles(o)) if (Math.hypot(p.x - h.pt[0], p.y - h.pt[1]) < 18) return h.n;
  return null;
}
function fovDrag(before, handle) {
  if (handle[0] === 'v') lastVtx = +handle.slice(1);
  return {
    move(q) {
      const [mx, my] = toMap(q.x, q.y), o = clone(S.objects.get(before.id)), f = { ...o.fov };
      const ang = normDeg((Math.atan2(my - o.y, mx - o.x) / RAD)), d = Math.max(20, +Math.hypot(mx - o.x, my - o.y).toFixed(1));
      if (f.broken) {                                   // cada vértice é independente: só ele muda
        const i = +handle.slice(1), pts = f.pts.map((v) => ({ ...v })), old = pts[i];
        pts[i] = { a: ang, l: d };
        if (!validPts(pts)) pts[i] = { a: old.a, l: d };   // ângulo inválido (cruzaria o vizinho): só o comprimento muda
        f.pts = pts; f.a1 = pts[0].a; f.a2 = pts[pts.length - 1].a;
      } else {
        if (handle === 'e1') { const ns = normDeg(f.a2 - ang) || 360; if (ns >= 3 && ns <= 357) f.a1 = ang; }
        else if (handle === 'e2') { const ns = normDeg(ang - f.a1) || 360; if (ns >= 3 && ns <= 357) f.a2 = ang; }
        else { const delta = ang - (f.a1 + fovSpan(f) / 2); f.a1 = normDeg(f.a1 + delta); f.a2 = normDeg(f.a2 + delta); }
        f.len = d;
      }
      o.fov = f; live([{ a: 'set', o }]);
    },
    up() { const after = clone(S.objects.get(before.id)); pushUndo([{ a: 'set', o: after }], [{ a: 'set', o: before }]); },
  };
}

// ---------- obstáculos de visão (k:'block') ----------
function drawBlock(o, ghost) {
  const sel = S.sel.has(o.id), op = Math.max(0, Math.min(1, o.op ?? 1)), th = Math.max(0.5, o.th ?? (o.shape === 'rect' ? 2 : 5));
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.globalAlpha = (ghost ? 0.7 : 1) * op;           // op = 0 → invisível (continua bloqueando a visão)
  if (o.shape === 'at') {                              // barreira anti-blindado: fileira de cavaletes
    const [x1, y1] = toScreen(o.x, o.y), [x2, y2] = toScreen(o.x2, o.y2), r = Math.max(3.5, th * view.s * 0.9), n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / (r * 2.4)));
    for (let i = 0; i <= n; i++) {
      const x = x1 + ((x2 - x1) * i) / n, y = y1 + ((y2 - y1) * i) / n;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) { const a = (k * Math.PI) / 3 + 0.3, dx = Math.cos(a) * r, dy = Math.sin(a) * r; ctx.moveTo(x - dx, y - dy); ctx.lineTo(x + dx, y + dy); }
      ctx.strokeStyle = '#17190f'; ctx.lineWidth = Math.max(3.5, r * 0.55); ctx.stroke();
      ctx.strokeStyle = '#e6e2cf'; ctx.lineWidth = Math.max(1.5, r * 0.24); ctx.stroke();
    }
    ctx.globalAlpha = ghost ? 0.7 : 1;
    if (sel) {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1; ctx.setLineDash([4, 5]); ctx.stroke(); ctx.setLineDash([]);
      for (const [x, y] of [[x1, y1], [x2, y2]]) { ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill(); ctx.stroke(); }
    }
  } else if (o.shape === 'rect') {
    const [x, y] = toScreen(o.x, o.y), w = o.w * view.s, h = o.h * view.s, lw = Math.max(1, th * (o.th ? view.s : 1));
    ctx.fillStyle = 'rgba(20,20,20,.6)'; ctx.fillRect(x, y, w, h);
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.strokeStyle = 'rgba(242,184,75,.45)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); for (let k = -h; k < w; k += 9) { ctx.moveTo(x + k, y + h); ctx.lineTo(x + k + h, y); } ctx.stroke(); ctx.restore();
    ctx.strokeStyle = '#f2b84b'; ctx.lineWidth = lw; ctx.strokeRect(x, y, w, h);
    ctx.globalAlpha = ghost ? 0.7 : 1;
    if (sel) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 5]); ctx.strokeRect(x - 4, y - 4, w + 8, h + 8); ctx.setLineDash([]); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x + w, y + h, 7, 0, 7); ctx.fill(); ctx.stroke(); }
  } else {
    const [x1, y1] = toScreen(o.x, o.y), [x2, y2] = toScreen(o.x2, o.y2), tw = Math.max(1, th * view.s);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.lineWidth = tw + Math.min(3, 1 + tw * 0.25); ctx.strokeStyle = '#f2b84b'; ctx.stroke(); ctx.lineWidth = tw; ctx.strokeStyle = 'rgba(20,20,20,.92)'; ctx.stroke();
    ctx.globalAlpha = ghost ? 0.7 : 1;
    if (sel) {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1; ctx.setLineDash([4, 5]); ctx.stroke(); ctx.setLineDash([]);
      for (const [x, y] of [[x1, y1], [x2, y2]]) { ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill(); ctx.stroke(); }
    }
  }
  ctx.restore();
}
function blockAction(p) {
  const a = toMap(p.x, p.y); let b = a; const shape = S.blockShape || 'wall';
  const mk = () => shape === 'rect'
    ? { id: 'p', k: 'block', shape, x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]), color: '#f2b84b' }
    : { id: 'p', k: 'block', shape, x: a[0], y: a[1], x2: b[0], y2: b[1], color: shape === 'at' ? '#e6e2cf' : '#f2b84b' };
  const r1 = (v) => +v.toFixed(1);
  return {
    move(q) { b = toMap(q.x, q.y); preview = { k: 'block', o: mk() }; redraw(); },
    up(q) {
      preview = null; if (Math.hypot(q.x - p.x, q.y - p.y) < 8) return;
      const o = mk(), out = { ...o, id: uid() };
      for (const k of ['x', 'y', 'w', 'h', 'x2', 'y2']) if (out[k] !== undefined) out[k] = r1(out[k]);
      commit([{ a: 'set', o: out }]);
    },
  };
}

// cantoneiras: marcam a unidade selecionada (brancas) e as suas (amarelas)
function brackets(x, y, h, color) {
  const a = Math.max(4, h * 0.45);
  ctx.beginPath();
  for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.moveTo(x + dx * h, y + dy * (h - a)); ctx.lineTo(x + dx * h, y + dy * h); ctx.lineTo(x + dx * (h - a), y + dy * h); }
  ctx.lineCap = 'square'; ctx.strokeStyle = '#000'; ctx.lineWidth = 4.5; ctx.stroke(); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
}

function drawUnit(o) {
  const [x, y] = toScreen(o.x, o.y), sz = unitPx(o);
  const sel = S.sel.has(o.id);
  if (o.rot !== null && o.rot !== undefined) {
    const a = (o.rot * Math.PI) / 180;
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = o.color; ctx.strokeStyle = '#0d1117'; ctx.lineWidth = 2;
    const r = sz * 0.62;
    ctx.beginPath(); ctx.moveTo(0, -r - sz * 0.32); ctx.lineTo(sz * 0.2, -r + 2); ctx.lineTo(-sz * 0.2, -r + 2); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  const img = iconImage(o.icon, o.color, redraw);
  if (img) { const [x0, y0, x1, y1] = iconBox(o.icon, o.color), u = sz / 178; ctx.drawImage(img, x - (100 - x0) * u, y - (100 - y0) * u, (x1 - x0) * u, (y1 - y0) * u); }
  else { ctx.fillStyle = o.color; ctx.fillRect(x - sz / 2, y - sz / 3, sz, sz * 0.66); }
  const mine = S.me.name && o.owner && o.owner === S.me.name;
  if (sel || mine) brackets(x, y, sz * 0.62, sel ? '#fff' : '#ffd54a');
  let ty = y + sz * 0.5 + 11;
  const fs = Math.max(9, Math.min(13, sz * 0.3));
  if (S.showLabels === false) return;
  if (o.label) { label(o.label, x, ty, fs, '#fff', 'center'); ty += fs + 1; }
  if (o.owner) label(o.owner, x, ty, fs - 1, '#ffd54a', 'center');
}

function pathLine(o) {
  ctx.beginPath();
  o.pts.forEach((p, i) => { const [x, y] = toScreen(p[0], p[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
}
function drawLine(o, ghost) {
  if (o.pts.length < 2) return;
  const w = o.w || 4, sel = S.sel.has(o.id);
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (ghost) ctx.globalAlpha = 0.8;
  ctx.setLineDash(o.dash ? [w * 2.4, w * 1.8] : []);
  pathLine(o); ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = w + 3; ctx.stroke();
  pathLine(o); ctx.strokeStyle = o.color; ctx.lineWidth = w; ctx.stroke();
  ctx.setLineDash([]);
  if (o.arrow) {
    const n = o.pts.length;
    let [x1, y1] = toScreen(...o.pts[n - 1]); let x0, y0, i = n - 2;
    do { [x0, y0] = toScreen(...o.pts[i]); i--; } while (i >= 0 && Math.hypot(x1 - x0, y1 - y0) < 8);
    const a = Math.atan2(y1 - y0, x1 - x0), L = 10 + w * 2.2;
    ctx.beginPath(); ctx.moveTo(x1 + Math.cos(a) * w, y1 + Math.sin(a) * w);
    ctx.lineTo(x1 - Math.cos(a - 0.45) * L, y1 - Math.sin(a - 0.45) * L);
    ctx.lineTo(x1 - Math.cos(a + 0.45) * L, y1 - Math.sin(a + 0.45) * L); ctx.closePath();
    ctx.fillStyle = o.color; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 2; ctx.stroke(); ctx.fill();
  }
  if (sel) {
    pathLine(o); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 5]); ctx.stroke(); ctx.setLineDash([]);
    for (const p of [o.pts[0], o.pts[o.pts.length - 1]]) {
      const [x, y] = toScreen(...p); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fill();
    }
  }
  ctx.restore();
}
function drawRect(o, ghost) {
  const [x, y] = toScreen(o.x, o.y), w = o.w * view.s, h = o.h * view.s, sel = S.sel.has(o.id);
  ctx.save(); ctx.globalAlpha = ghost ? 0.7 : 1;
  ctx.fillStyle = o.color + '33'; ctx.strokeStyle = o.color; ctx.lineWidth = 2.5; if (o.dash) ctx.setLineDash([9, 6]);
  ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h); ctx.setLineDash([]);
  if (sel) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 5]); ctx.strokeRect(x - 4, y - 4, w + 8, h + 8); ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.beginPath(); ctx.arc(x + w, y + h, 7, 0, 7); ctx.fill(); ctx.stroke();
  }
  if (o.label) label(o.label, x + w / 2, y + h / 2 + 4, 13, '#fff', 'center');
  ctx.restore();
}
function drawArea(o, ghost) {
  if (o.shape === 'rect') return drawRect(o, ghost);
  const [x, y] = toScreen(o.x, o.y), r = o.r * view.s, sel = S.sel.has(o.id);
  ctx.save();
  ctx.globalAlpha = ghost ? 0.7 : 1;
  ctx.fillStyle = o.color + '33'; ctx.strokeStyle = o.color; ctx.lineWidth = 2.5;
  if (o.dash) ctx.setLineDash([9, 6]);
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
  if (sel) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 5]); ctx.beginPath(); ctx.arc(x, y, r + 4, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.beginPath(); ctx.arc(x + r, y, 7, 0, 7); ctx.fill(); ctx.stroke();
  }
  if (o.label) label(o.label, x, y + 4, 13, '#fff', 'center');
  ctx.restore();
}
function textFont(o) { return `800 ${Math.max(7, Math.round((o.size || 16) * uiScale))}px ${FONT}`; }
function textBox(o) {
  ctx.font = textFont(o);
  const lines = String(o.text).split('\n'), w = Math.max(...lines.map((l) => ctx.measureText(l).width)), lh = (o.size || 16) * 1.2;
  const [x, y] = toScreen(o.x, o.y);
  return { x: x - w / 2, y: y - lh / 2, w, h: lh * lines.length, lines, lh };
}
function drawText(o) {
  const b = textBox(o);
  ctx.font = textFont(o); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  b.lines.forEach((l, i) => {
    const y = b.y + b.lh * (i + 0.5), x = b.x + b.w / 2;
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.lineJoin = 'round'; ctx.strokeText(l, x, y);
    ctx.fillStyle = o.color; ctx.fillText(l, x, y);
  });
  if (S.sel.has(o.id)) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]); ctx.strokeRect(b.x - 4, b.y - 3, b.w + 8, b.h + 6); ctx.setLineDash([]); }
}
function drawPreview(p) {
  if (p.k === 'line') drawLine(p.o, true);
  else if (p.k === 'area') drawArea(p.o, true);
  else if (p.k === 'block') drawBlock(p.o, true);
  else if (p.k === 'call') drawCall(p.o, true);
  else if (p.k === 'mark') drawMark(p.o, true);
  else if (p.k === 'unit') {
    drawUnit(p.o);
  }
}

// ---------- hit test ----------
function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function hitObj(o, sx, sy, tol) {
  if (isExpired(o, now())) return false;
  if (o.k === 'mark') { const [x, y] = markPos(o), sz = unitPx({ size: (MARKS[o.type] || {}).size || 0.5 }), R = sz * 0.9 + 10; return Math.hypot(sx - x, sy - (y - markLift(o.type, sz))) <= R || Math.hypot(sx - x, sy - y) <= 10; }
  if (o.k === 'unit') { const [x, y] = toScreen(o.x, o.y), h = unitPx(o) / 2 + 3; return Math.abs(sx - x) <= h && Math.abs(sy - y) <= h; }
  if (o.k === 'text') { const b = textBox(o); return sx >= b.x - 6 && sx <= b.x + b.w + 6 && sy >= b.y - 5 && sy <= b.y + b.h + 5; }
  if (o.k === 'line') {
    const t = tol + (o.w || 4) / 2;
    for (let i = 1; i < o.pts.length; i++) {
      const [ax, ay] = toScreen(...o.pts[i - 1]), [bx, by] = toScreen(...o.pts[i]);
      if (distSeg(sx, sy, ax, ay, bx, by) <= t) return true;
    }
    return false;
  }
  if (o.k === 'call') {
    if (o.type === 'air') { const [ax, ay] = toScreen(o.x, o.y), [bx, by] = toScreen(o.x2, o.y2); return distSeg(sx, sy, ax, ay, bx, by) <= Math.max(14, (o.w || 20) * view.s / 2); }
    const [x, y] = toScreen(o.x, o.y), d = Math.hypot(sx - x, sy - y), r = Math.max(16, (o.r || ARTY_R) * view.s); return d <= r + 6;
  }
  if (o.k === 'block') {
    if (o.shape !== 'rect') { const [ax, ay] = toScreen(o.x, o.y), [bx, by] = toScreen(o.x2, o.y2); return distSeg(sx, sy, ax, ay, bx, by) <= tol + 4; }
    const [x, y] = toScreen(o.x, o.y), w = o.w * view.s, h = o.h * view.s;
    const inside = sx >= x - tol && sx <= x + w + tol && sy >= y - tol && sy <= y + h + tol, inner = sx > x + tol && sx < x + w - tol && sy > y + tol && sy < y + h - tol;
    return inside && (!inner || (w < 40 && h < 40));
  }
  if (o.k === 'area' && o.shape === 'rect') {
    const [x, y] = toScreen(o.x, o.y), w = o.w * view.s, h = o.h * view.s;
    const inside = sx >= x - tol && sx <= x + w + tol && sy >= y - tol && sy <= y + h + tol, inner = sx > x + tol && sx < x + w - tol && sy > y + tol && sy < y + h - tol;
    return inside && (!inner || (w < 40 && h < 40));
  }
  if (o.k === 'area') { const [x, y] = toScreen(o.x, o.y), d = Math.hypot(sx - x, sy - y), r = o.r * view.s; return Math.abs(d - r) <= tol || (r < 30 && d <= r); }
  return false;
}
export function hitTest(sx, sy, tol = 9) {
  const pr = { unit: 0, mark: 0.5, call: 1, text: 2, line: 3, block: 3.5, area: 4 };
  const list = [...S.objects.values()].sort((a, b) => pr[a.k] - pr[b.k] || b.rev - a.rev);
  return list.find((o) => hitObj(o, sx, sy, tol)) || null;
}

// ---------- entrada ----------
const ptrs = new Map();
let act = null, pinch = null;

function bindInput() {
  cv.style.touchAction = 'none';
  cv.addEventListener('contextmenu', (e) => { e.preventDefault(); if (e.pointerType === 'touch') return; const p = pos(e); openContext(p.x, p.y); });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = pos(e); zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), p.x, p.y);
  }, { passive: false });
  cv.addEventListener('pointerdown', down);
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('dblclick', (e) => {
    const o = hitTest(...Object.values(pos(e)));
    if (o) { S.sel = new Set([o.id]); redraw(); hooks.onSelect(true); }
  });
}
const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

let pend = null, longT = null, lockSingle = false;
function startPending() {
  if (!pend) return;
  const { e, p, forcePan } = pend; pend = null;
  if (ptrs.size !== 1 || pinch) return;
  const cur = [...ptrs.values()][0] || p;
  act = begin(e, p, forcePan);
  if (act && act.move && (cur.x !== p.x || cur.y !== p.y)) act.move(cur, e);
}
function down(e) {
  cv.setPointerCapture(e.pointerId);
  const p = pos(e);
  if (lockSingle && ptrs.size >= 1 && e.pointerType === 'touch') { ptrs.set(e.pointerId, p); return; }
  ptrs.set(e.pointerId, p);
  if (ptrs.size === 2) {
    clearTimeout(longT); pend = null; lockSingle = true;
    if (act && act.cancel) act.cancel();
    act = null; preview = null;
    const [a, b] = [...ptrs.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, s: view.s, tx: view.tx, ty: view.ty };
    redraw(); return;
  }
  if (ptrs.size > 2) return;
  const forcePan = e.button === 1 || e.button === 2 || spaceDown;
  if (e.button === 2) return; // clique direito = menu de atalhos (evento contextmenu)
  if (e.pointerType === 'touch') {
    // espera um instante: se um segundo dedo chegar, é gesto de mapa (não desenha)
    pend = { e, p, forcePan };
    setTimeout(startPending, 90);
    if (S.tool === 'select' || S.tool === 'pan') {
      longT = setTimeout(() => { if (ptrs.size === 1 && !pinch) { const q = [...ptrs.values()][0]; if (Math.hypot(q.x - p.x, q.y - p.y) < 10) { act = null; pend = null; lockSingle = true; ptrs.clear(); openContext(q.x, q.y); } } }, 520);
    }
    return;
  }
  act = begin(e, p, forcePan);
}
function move(e) {
  const p = pos(e);
  if (e.pointerType === 'mouse') hooks.onCursor(...toMap(p.x, p.y));
  if (!ptrs.has(e.pointerId)) return;
  const q0 = ptrs.get(e.pointerId); ptrs.set(e.pointerId, p);
  if (longT && Math.hypot(p.x - q0.x, p.y - q0.y) > 0 && pend && Math.hypot(p.x - pend.p.x, p.y - pend.p.y) > 10) clearTimeout(longT);
  if (pinch && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const ns = Math.max(fitScale() * 0.5, Math.min(pinch.s * d / pinch.d, 24));
    const mx = (pinch.cx - pinch.tx) / pinch.s, my = (pinch.cy - pinch.ty) / pinch.s;
    view.s = ns; view.tx = cx - mx * ns; view.ty = cy - my * ns; redraw(); hooks.onViewChange(); return;
  }
  if (pend && Math.hypot(p.x - pend.p.x, p.y - pend.p.y) > 14 && ptrs.size === 1) { startPending(); return; }
  if (act && act.move) act.move(p, e);
}
function up(e) {
  const p = pos(e);
  clearTimeout(longT);
  if (pend && ptrs.size === 1 && !pinch) startPending(); // toque rápido
  ptrs.delete(e.pointerId);
  if (!ptrs.size) lockSingle = false;
  if (pinch) { if (ptrs.size < 2) pinch = null; act = null; return; }
  if (act && act.up) act.up(p, e);
  act = null; redraw();
}
function openContext(sx, sy) {
  const [mx, my] = toMap(sx, sy);
  hooks.onContext(sx, sy, mx, my, hitTest(sx, sy));
}

function panAction(p) {
  const s0 = { x: p.x, y: p.y, tx: view.tx, ty: view.ty };
  return { move(q) { view.tx = s0.tx + q.x - s0.x; view.ty = s0.ty + q.y - s0.y; redraw(); hooks.onViewChange(); }, up() {} };
}
const base = (extra) => ({ id: uid(), color: S.color, ...extra });

function begin(e, p, forcePan) {
  const tool = S.tool;
  if (forcePan || tool === 'pan') return panAction(p);
  if (tool === 'ping') { act = null; const [x, y] = toMap(p.x, p.y); addPing(x, y, S.color, S.me.name); hooks.onPing(x, y); return null; }
  if (tool === 'select') return selectAction(e, p);
  if (tool === 'call') return callAction(p);
  if (tool === 'mark') return markAction(p);
  if (!canEdit()) { hooks.toast('A sala está em modo somente leitura (apenas o host edita)'); return panAction(p); }
  switch (tool) {
    case 'unit': return unitAction(p);
    case 'draw': return drawAction(p);
    case 'line': return lineAction(p, false);
    case 'arrow': return lineAction(p, true);
    case 'circle': return circleAction(p);
    case 'rect': return rectAction(p);
    case 'block': return blockAction(p);
    case 'text': return textAction(p);
    case 'erase': return eraseAction(p);
  }
  return panAction(p);
}

function selectAction(e, p) {
  // alça de redimensionar círculo
  const sel1 = S.sel.size === 1 ? S.objects.get([...S.sel][0]) : null;
  if (sel1 && sel1.k === 'block' && sel1.shape !== 'rect' && canEdit()) {
    for (const [fx, fy] of [['x', 'y'], ['x2', 'y2']]) {
      const [hx, hy] = toScreen(sel1[fx], sel1[fy]);
      if (Math.hypot(p.x - hx, p.y - hy) < 16) {
        const before = clone(sel1);
        return {
          move(q) { const [mx, my] = toMap(q.x, q.y); const o = clone(S.objects.get(before.id)); o[fx] = +mx.toFixed(1); o[fy] = +my.toFixed(1); live([{ a: 'set', o }]); },
          up() { const after = clone(S.objects.get(before.id)); pushUndo([{ a: 'set', o: after }], [{ a: 'set', o: before }]); },
        };
      }
    }
  }
  if (sel1 && (sel1.k === 'area' || sel1.k === 'block') && sel1.shape === 'rect' && canEdit()) {
    const [x, y] = toScreen(sel1.x + sel1.w, sel1.y + sel1.h);
    if (Math.hypot(p.x - x, p.y - y) < 16) {
      const before = clone(sel1);
      return {
        move(q) { const [mx, my] = toMap(q.x, q.y); const o = clone(S.objects.get(before.id)); o.w = Math.max(5, mx - o.x); o.h = Math.max(5, my - o.y); live([{ a: 'set', o }]); },
        up() { const after = clone(S.objects.get(before.id)); pushUndo([{ a: 'set', o: after }], [{ a: 'set', o: before }]); },
      };
    }
  }
  if (sel1 && sel1.k === 'area' && sel1.shape !== 'rect' && canEdit()) {
    const [x, y] = toScreen(sel1.x, sel1.y);
    if (Math.hypot(p.x - (x + sel1.r * view.s), p.y - y) < 14) {
      const before = clone(sel1);
      return {
        move(q) { const [mx, my] = toMap(q.x, q.y); const o = clone(S.objects.get(before.id)); o.r = Math.max(5, Math.hypot(mx - o.x, my - o.y)); live([{ a: 'set', o }]); },
        up() { const after = clone(S.objects.get(before.id)); pushUndo([{ a: 'set', o: after }], [{ a: 'set', o: before }]); },
      };
    }
  }
  if (sel1 && sel1.k === 'unit' && sel1.fov && canEdit()) {
    const h = fovHandleAt(sel1, p);
    if (h) return fovDrag(clone(sel1), h);
  }
  const hit = hitTest(p.x, p.y);
  if (!hit) {
    const wasSel = S.sel.size; const pa = panAction(p), s0 = p;
    return { move: pa.move, up(q) { if (Math.hypot(q.x - s0.x, q.y - s0.y) < 5 && wasSel) { S.sel.clear(); redraw(); hooks.onSelect(false); } } };
  }
  if (e.shiftKey || e.ctrlKey) { S.sel.has(hit.id) ? S.sel.delete(hit.id) : S.sel.add(hit.id); }
  else if (!S.sel.has(hit.id)) S.sel = new Set([hit.id]);
  redraw(); hooks.onSelect(false);
  if (!canEdit()) return null;
  const ids = [...S.sel], before = ids.map((id) => clone(S.objects.get(id))), start = toMap(p.x, p.y);
  let moved = false;
  return {
    move(q) {
      const [mx, my] = toMap(q.x, q.y), dx = mx - start[0], dy = my - start[1];
      if (!moved && Math.hypot(q.x - p.x, q.y - p.y) < 4) return;
      moved = true;
      live(before.map((b) => {
        const o = clone(b);
        if (o.k === 'line') o.pts = o.pts.map((pt) => [pt[0] + dx, pt[1] + dy]); else { o.x += dx; o.y += dy; if (o.x2 !== undefined) { o.x2 += dx; o.y2 += dy; } }
        return { a: 'set', o };
      }));
    },
    up() {
      if (!moved) return;
      const after = ids.map((id) => clone(S.objects.get(id))).filter(Boolean);
      pushUndo(after.map((o) => ({ a: 'set', o })), before.map((o) => ({ a: 'set', o })));
    },
  };
}

function unitAction(p) {
  const start = p; let rot = null;
  const [mx, my] = toMap(p.x, p.y);
  return {
    move(q) {
      const dx = q.x - start.x, dy = q.y - start.y;
      if (Math.hypot(dx, dy) > 16) {
        rot = Math.round((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
        preview = { k: 'unit', o: { id: 'p', k: 'unit', x: mx, y: my, icon: S.icon, color: S.color, size: S.opts.size, rot, label: '' } };
      }
      redraw();
    },
    up() {
      preview = null;
      const o = base({ k: 'unit', x: mx, y: my, icon: S.icon, size: S.opts.size, rot, label: S.nextLabel || '', owner: '', note: '' });
      commit([{ a: 'set', o }]); hooks.onUnitPlaced && hooks.onUnitPlaced(o);
      S.sel = new Set([o.id]); redraw(); hooks.onSelect(false, true);
    },
  };
}

function drawAction(p) {
  const pts = [toMap(p.x, p.y)], mk = () => ({ id: 'p', k: 'line', pts: pts.slice(), color: S.color, w: S.opts.width, arrow: false, dash: S.opts.dash });
  preview = { k: 'line', o: mk() };
  return {
    move(q) { const m = toMap(q.x, q.y), l = pts[pts.length - 1]; if (Math.hypot((m[0] - l[0]) * view.s, (m[1] - l[1]) * view.s) > 3) { pts.push(m); preview = { k: 'line', o: mk() }; redraw(); } },
    up() {
      preview = null; if (pts.length < 2) return;
      commit([{ a: 'set', o: { ...mk(), id: uid(), pts: pts.map((x) => [+x[0].toFixed(1), +x[1].toFixed(1)]) } }]);
    },
  };
}
function lineAction(p, arrow) {
  const a = toMap(p.x, p.y); let b = a;
  const mk = () => ({ id: 'p', k: 'line', pts: [a, b], color: S.color, w: S.opts.width, arrow: arrow && S.opts.arrow !== 'never', dash: S.opts.dash });
  return {
    move(q) { b = toMap(q.x, q.y); preview = { k: 'line', o: mk() }; redraw(); },
    up(q) {
      preview = null;
      if (Math.hypot(q.x - p.x, q.y - p.y) < 8) return;
      commit([{ a: 'set', o: { ...mk(), id: uid(), pts: [a, b].map((x) => [+x[0].toFixed(1), +x[1].toFixed(1)]) } }]);
    },
  };
}
function circleAction(p) {
  const c = toMap(p.x, p.y); let r = 0;
  const mk = () => ({ id: 'p', k: 'area', x: c[0], y: c[1], r, color: S.color, dash: S.opts.dash, label: '' });
  return {
    move(q) { const m = toMap(q.x, q.y); r = Math.hypot(m[0] - c[0], m[1] - c[1]); preview = { k: 'area', o: mk() }; redraw(); },
    up(q) {
      preview = null; if (Math.hypot(q.x - p.x, q.y - p.y) < 8) return;
      commit([{ a: 'set', o: { ...mk(), id: uid(), x: +c[0].toFixed(1), y: +c[1].toFixed(1), r: +r.toFixed(1) } }]);
    },
  };
}
export function placeCall(type, x, y, x2, y2, r) {
  const tm = S.timing[type] || { delay: 15, dur: 30 };
  const o = { id: uid(), k: 'call', type, x: +x.toFixed(1), y: +y.toFixed(1), t: now(), delay: tm.delay * 1000, dur: tm.dur * 1000, by_name: S.me.name || 'Jogador', status: 'active', note: '', color: S.color };
  if (type === 'air') { o.x2 = +x2.toFixed(1); o.y2 = +y2.toFixed(1); o.w = 20; } else o.r = +(r || ARTY_R).toFixed(1);
  commit([{ a: 'set', o }]); hooks.onCallPlaced && hooks.onCallPlaced(o); return o;
}
export function placeMark(type, x, y, x2, y2) {
  const def = MARKS[type];
  const o = { id: uid(), k: 'mark', type, t: now(), ttl: TTL, by_name: S.me.name || 'Jogador', color: def.color };
  if (def.two) { o.two = true; o.x = +x.toFixed(1); o.y = +y.toFixed(1); o.x2 = +x2.toFixed(1); o.y2 = +y2.toFixed(1); } else { o.x = +x.toFixed(1); o.y = +y.toFixed(1); }
  commit([{ a: 'set', o }]); hooks.onCallPlaced && hooks.onCallPlaced(o); return o;
}
function callAction(p) {
  const a = toMap(p.x, p.y), type = S.callType; let b = a, drag = false;
  const tm = S.timing[type] || { delay: 15, dur: 30 };
  const mk = () => type === 'air' ? { id: 'p', k: 'call', type, x: a[0], y: a[1], x2: b[0], y2: b[1], w: 20, t: now(), delay: tm.delay * 1000, dur: tm.dur * 1000 }
    : { id: 'p', k: 'call', type, x: a[0], y: a[1], r: drag ? Math.max(8, Math.hypot(b[0] - a[0], b[1] - a[1])) : ARTY_R, t: now(), delay: tm.delay * 1000, dur: tm.dur * 1000 };
  return {
    move(q) { b = toMap(q.x, q.y); drag = Math.hypot(q.x - p.x, q.y - p.y) > 8; if (drag || type === 'arty') preview = { k: 'call', o: mk() }; redraw(); },
    up() {
      preview = null;
      if (type === 'air' && !drag) { hooks.toast('Arraste no mapa para definir a direção da rajada aérea'); return; }
      placeCall(type, a[0], a[1], b[0], b[1], drag ? Math.hypot(b[0] - a[0], b[1] - a[1]) : ARTY_R);
    },
  };
}
function markAction(p) {
  const def = MARKS[S.markType]; if (!def) return null;
  const a = toMap(p.x, p.y); let b = a, drag = false;
  const mk = () => ({ id: 'p', k: 'mark', type: S.markType, two: !!def.two, x: a[0], y: a[1], x2: b[0], y2: b[1], t: now(), ttl: TTL, color: def.color });
  return {
    move(q) { b = toMap(q.x, q.y); drag = Math.hypot(q.x - p.x, q.y - p.y) > 14; if (def.two && drag) preview = { k: 'mark', o: mk() }; redraw(); },
    up() {
      preview = null;
      if (def.two) { if (!drag) { hooks.toast('Arraste: do ponto de origem até onde o inimigo está agora'); return; } placeMark(S.markType, a[0], a[1], b[0], b[1]); }
      else placeMark(S.markType, a[0], a[1]);
    },
  };
}
function rectAction(p) {
  const a = toMap(p.x, p.y); let b = a;
  const mk = () => ({ id: 'p', k: 'area', shape: 'rect', x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]), color: S.color, dash: S.opts.dash, label: '' });
  return {
    move(q) { b = toMap(q.x, q.y); preview = { k: 'area', o: mk() }; redraw(); },
    up(q) {
      preview = null; if (Math.hypot(q.x - p.x, q.y - p.y) < 8) return;
      const o = mk(); commit([{ a: 'set', o: { ...o, id: uid(), x: +o.x.toFixed(1), y: +o.y.toFixed(1), w: +o.w.toFixed(1), h: +o.h.toFixed(1) } }]);
    },
  };
}
function textAction(p) {
  const [x, y] = toMap(p.x, p.y);
  return {
    up(q) {
      if (Math.hypot(q.x - p.x, q.y - p.y) > 8) return;
      hooks.askText('Texto no mapa', '').then((t) => {
        if (!t) return;
        const o = base({ k: 'text', x, y, text: t, size: S.opts.fontSize });
        commit([{ a: 'set', o }]); S.sel = new Set([o.id]); redraw(); hooks.onSelect(false);
      });
    },
  };
}
function eraseAction(p) {
  const gone = new Map();
  const hitAt = (q) => { const h = hitTest(q.x, q.y, 10); if (h && !gone.has(h.id)) { gone.set(h.id, clone(h)); live([{ a: 'del', id: h.id }]); } };
  hitAt(p);
  return {
    move: hitAt,
    up() {
      if (!gone.size) return;
      const inv = [...gone.values()].map((o) => ({ a: 'set', o }));
      pushUndo([...gone.keys()].map((id) => ({ a: 'del', id })), inv);
    },
  };
}

export { emit };
