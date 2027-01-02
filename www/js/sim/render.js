// Desenho do campo de batalha. Recebe um "quadro" (view.js) e desenha; não decide nada.
import { SIDES, UNITS, VEHICLES } from './defs.js';
import { SYM, SYM_INK } from '../symbols.js';
import { tint } from '../icons.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const FONT = (px, w = 700) => `${w} ${px}px 'Archivo Variable', system-ui, sans-serif`;
const DOT_BELOW = 3;                         // px por metro: abaixo disso, tropas viram pontos

// símbolo APP-6 do ponto de vista de quem joga: aliado em retângulo, inimigo em losango, na cor da equipe
const cache = new Map();
function symbol(type, side, hostile) {
  const key = type + side + hostile;
  let e = cache.get(key);
  if (!e) {
    const def = SYM[type] || SYM.rifle, color = side ? '#d9463f' : SIDES[0].color;
    const box = (hostile ? def.hb : def.fb) || [11, 11, 189, 189], [x0, y0, x1, y1] = box;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" width="${((x1 - x0) * 96) / 178}" height="${((y1 - y0) * 96) / 178}">${(hostile ? def.h : def.f).replaceAll('{F}', tint(color))}</svg>`;
    e = { img: new Image(), ok: false };
    e.img.onload = () => (e.ok = true);
    e.img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replaceAll('SYM_INK', SYM_INK));
    cache.set(key, e);
  }
  return e.ok ? e.img : null;
}
export const vehicleIcon = { apc: 'apc', jeep: 'jeep', truck: 'truck', crew: 'rifle' };

export function createRenderer(cv) {
  const g = cv.getContext('2d');
  const cam = { x: 0, y: 0, s: 1 };
  let W = 0, H = 0, dpr = 1;
  const pad = { b: 0 };                       // faixa de baixo (px) coberta pela barra de preparação

  const api = {
    cam, pad,
    get width() { return W; }, get height() { return H; },
    resize() {
      const r = cv.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = r.width; H = r.height;
      cv.width = Math.max(1, Math.round(W * dpr)); cv.height = Math.max(1, Math.round(H * dpr));
    },
    toScreen: (x, y) => [(x - cam.x) * cam.s + W / 2, (y - cam.y) * cam.s + H / 2],
    toWorld: (sx, sy) => [(sx - W / 2) / cam.s + cam.x, (sy - H / 2) / cam.s + cam.y],
    minScale: (world) => Math.min(W / world.w, H / world.h) * 0.9,
    clampCam(world) {
      cam.s = clamp(cam.s, api.minScale(world), 12);
      const hw = W / 2 / cam.s, hh = H / 2 / cam.s, m = 24 / cam.s, below = pad.b / cam.s;
      // sem sobra de área vazia ao lado do mapa; quando ele cabe inteiro, fica no centro
      cam.x = world.w + 2 * m <= 2 * hw ? world.w / 2 : clamp(cam.x, hw - m, world.w - hw + m);
      cam.y = world.h + 2 * m + below <= 2 * hh ? world.h / 2 + below / 2 : clamp(cam.y, hh - m, world.h - hh + m + below);
    },
    frame(box, world, margin = 40) {                               // enquadra um retângulo do mundo
      const h = Math.max(120, H - pad.b);
      cam.s = clamp(Math.min((W - margin) / Math.max(20, box.x1 - box.x0), (h - margin) / Math.max(20, box.y1 - box.y0)), api.minScale(world), 12);
      cam.x = (box.x0 + box.x1) / 2; cam.y = (box.y0 + box.y1) / 2 + pad.b / 2 / cam.s;
      api.clampCam(world);
    },
    zoomAt(k, sx, sy, world) {
      const [wx, wy] = api.toWorld(sx, sy);
      cam.s *= k; api.clampCam(world);
      cam.x = wx - (sx - W / 2) / cam.s; cam.y = wy - (sy - H / 2) / cam.s; api.clampCam(world);
    },
    unitRadius: () => (cam.s < DOT_BELOW ? clamp(3 + cam.s * 1.8, 4.2, 6.8) : clamp(cam.s * 2.4, 8.5, 17)),

    draw(sc) {
      const { view: v, side, img, world, grid, sel, colors } = sc, s = cam.s, t = performance.now() / 1000;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = colors.sheet; g.fillRect(0, 0, W, H);
      const [ox, oy] = api.toScreen(0, 0);
      if (img) {
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'low';
        g.drawImage(img, ox, oy, world.w * s, world.h * s);
        g.fillStyle = 'rgba(6,10,4,.16)'; g.fillRect(ox, oy, world.w * s, world.h * s);
      } else { g.fillStyle = '#3c4a32'; g.fillRect(ox, oy, world.w * s, world.h * s); }
      drawGrid(ox, oy, world, grid);
      if (sc.area) drawArea(sc.area, SIDES[sc.areaSide].color);
      drawObstacles(v.obstacles || []);
      if (v.mode === 'conquest') drawObjectives(v.objectives, side);
      for (const gh of v.ghosts) drawGhost(gh, side);
      if (sel.size) drawOrders(v, sel);
      // baixas primeiro, para ficarem por baixo
      for (const u of v.units) if (u.st !== 'ok' && !u.veh) drawFallen(u, t, side);
      for (const ve of v.vehicles) drawVehicle(ve, side, sel.has(ve.id), t);
      if (s >= DOT_BELOW) for (const u of v.units) if (u.st === 'ok' && !u.veh) drawFacing(u);   // por baixo de todos os símbolos
      for (const u of v.units) if (u.st === 'ok' && !u.veh) drawUnit(u, side, sel.has(u.id), t);
      for (const sm of v.smokes) drawSmoke(sm, t);
      for (const sh of v.shells) drawShell(sh, t, side);
      for (const f of v.fx) drawFx(f);
      if (s < DOT_BELOW) drawSquadLabels(v, side, sel, sc.labels);
      else if (sc.labels) sc.labels.length = 0;
      if (sc.preview) drawPreview(sc.preview);
      if (sc.box) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.setLineDash([5, 4]); g.fillStyle = 'rgba(255,255,255,.12)'; const b = sc.box; g.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); g.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); g.setLineDash([]); }
    },
  };

  function text(str, x, y, px, color = '#fff', align = 'center', weight = 750) {
    g.font = FONT(px, weight); g.textAlign = align; g.textBaseline = 'middle';
    g.lineWidth = Math.max(2.5, px * 0.28); g.strokeStyle = 'rgba(8,10,6,.85)'; g.lineJoin = 'round';
    g.strokeText(str, x, y); g.fillStyle = color; g.fillText(str, x, y);
  }
  function drawGrid(ox, oy, world, grid) {
    if (!grid) return;
    const s = cam.s, x1 = ox + world.w * s, y1 = oy + world.h * s;
    g.strokeStyle = 'rgba(236,238,226,.22)'; g.lineWidth = 1; g.beginPath();
    for (let x = grid.x0; x <= world.w + 0.5; x += grid.w) { const p = ox + x * s; g.moveTo(p, Math.max(0, oy)); g.lineTo(p, Math.min(H, y1)); }
    for (let y = grid.y0; y <= world.h + 0.5; y += grid.h) { const p = oy + y * s; g.moveTo(Math.max(0, ox), p); g.lineTo(Math.min(W, x1), p); }
    g.stroke();
    for (let i = 0; grid.x0 + i * grid.w < world.w - 8; i++) { const p = ox + (grid.x0 + (i + 0.5) * grid.w) * s; if (p > 8 && p < W - 8) text(String.fromCharCode(65 + i), p, Math.max(oy + 9, 9), 11, '#eceee2'); }
    for (let j = 0; grid.y0 + j * grid.h < world.h - 8; j++) { const p = oy + (grid.y0 + (j + 0.5) * grid.h) * s; if (p > 18 && p < H - 8) text(String(j + 1), Math.max(ox + 9, 9), p, 11, '#eceee2'); }
  }
  function drawArea(a, color) {
    const [x0, y0] = api.toScreen(a.x0, a.y0), [x1, y1] = api.toScreen(a.x1, a.y1);
    g.fillStyle = color + '24'; g.strokeStyle = color; g.lineWidth = 2; g.setLineDash([9, 6]);
    g.fillRect(x0, y0, x1 - x0, y1 - y0); g.strokeRect(x0, y0, x1 - x0, y1 - y0); g.setLineDash([]);
  }
  function drawObstacles(list) {
    const s = cam.s;
    for (const o of list) {
      if (o.kind === 'wreck') continue;
      const [x1, y1] = api.toScreen(o.x1, o.y1), [x2, y2] = api.toScreen(o.x2, o.y2);
      g.lineCap = 'round';
      if (o.kind === 'block') { g.fillStyle = 'rgba(242,184,75,.22)'; g.strokeStyle = '#f2b84b'; g.lineWidth = 2; g.fillRect(x1, y1, x2 - x1, y2 - y1); g.strokeRect(x1, y1, x2 - x1, y2 - y1); }
      else if (o.kind === 'wall') { g.strokeStyle = '#f2b84b'; g.lineWidth = Math.max(3, 1.6 * s); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
      else if (o.kind === 'bags') { g.strokeStyle = '#17190f'; g.lineWidth = Math.max(5, 2.4 * s); g.setLineDash([]); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.strokeStyle = '#cbb583'; g.lineWidth = Math.max(3, 1.7 * s); g.setLineDash([Math.max(3, 2 * s), Math.max(3, 1.4 * s)]); g.stroke(); g.setLineDash([]); }
      else {                                                       // barreira anti-blindado: fileira de cavaletes
        const len = Math.hypot(x2 - x1, y2 - y1), r = clamp(2 * s, 3.5, 9), n = Math.max(2, Math.round(len / (r * 2.4)));
        for (let i = 0; i <= n; i++) {
          const x = x1 + ((x2 - x1) * i) / n, y = y1 + ((y2 - y1) * i) / n;
          g.strokeStyle = '#17190f'; g.lineWidth = 4; star(x, y, r); g.strokeStyle = '#e6e2cf'; g.lineWidth = 1.8; star(x, y, r);
        }
      }
    }
    g.lineCap = 'butt';
  }
  function star(x, y, r) { g.beginPath(); for (let k = 0; k < 3; k++) { const a = (k * Math.PI) / 3 + 0.3; g.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.stroke(); }

  function drawObjectives(list, side) {
    list.forEach((o, i) => {
      const [x, y] = api.toScreen(o.x, o.y), s = cam.s, col = o.owner === null ? '#eceee2' : SIDES[o.owner].color;
      g.beginPath(); g.arc(x, y, 32 * s, 0, TAU);
      g.fillStyle = o.owner === null ? 'rgba(236,238,226,.07)' : SIDES[o.owner].color + '22'; g.fill();
      g.setLineDash([6, 5]); g.strokeStyle = col; g.lineWidth = 1.5; g.stroke(); g.setLineDash([]);
      const r = 11;
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = o.owner === null ? '#171a11' : SIDES[o.owner].color; g.fill(); g.lineWidth = 2; g.strokeStyle = '#eceee2'; g.stroke();
      text(String.fromCharCode(65 + i), x, y + 0.5, 12, '#fff');
      if (o.by !== null && o.prog > 0) { g.beginPath(); g.arc(x, y, r + 4, -Math.PI / 2, -Math.PI / 2 + TAU * o.prog); g.strokeStyle = SIDES[o.by].color; g.lineWidth = 4; g.stroke(); }
      if (s > 0.9) text(o.n, x, y + r + 11, 11, '#eceee2');
    });
  }
  function drawGhost(gh, side) {
    const [x, y] = api.toScreen(gh.x, gh.y), a = clamp(1 - gh.age / 16, 0.15, 0.85), col = SIDES[1 - (side ?? 0)].color;
    g.globalAlpha = a; g.beginPath();
    const r = gh.veh ? 9 : 6; g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath();
    g.setLineDash([3, 3]); g.strokeStyle = col; g.lineWidth = 2; g.stroke(); g.setLineDash([]);
    text('?', x, y + 0.5, 9, '#fff'); g.globalAlpha = 1;
  }
  function drawOrders(v, sel) {
    let list = [...v.units, ...v.vehicles].filter((e) => sel.has(e.id) && e.order && e.order.x != null)
      .map((e) => ({ x: e.x, y: e.y, tx: e.order.x, ty: e.order.y, t: e.order.t, squad: e.squad }));
    if (list.length > 6) {                                          // muita gente: uma linha por esquadrão e tipo de ordem
      const m = new Map();
      for (const e of list) {
        const a = m.get(e.squad + e.t) || { x: 0, y: 0, tx: 0, ty: 0, n: 0, t: e.t };
        a.x += e.x; a.y += e.y; a.tx += e.tx; a.ty += e.ty; a.n++; m.set(e.squad + e.t, a);
      }
      list = [...m.values()].map((a) => ({ x: a.x / a.n, y: a.y / a.n, tx: a.tx / a.n, ty: a.ty / a.n, t: a.t }));
    }
    for (const o of list) {
      const [x, y] = api.toScreen(o.x, o.y), [tx, ty] = api.toScreen(o.tx, o.ty);
      if (Math.hypot(tx - x, ty - y) < 6) continue;
      const fire = o.t === 'suppress' || o.t === 'cannon' || o.t === 'grenade' || o.t === 'gl' || o.t === 'attack';
      g.setLineDash([5, 5]); g.strokeStyle = 'rgba(8,10,6,.55)'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.stroke();
      g.strokeStyle = fire ? '#ff9a70' : '#fff'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.stroke();
      g.setLineDash([]); g.beginPath(); g.arc(tx, ty, 3.5, 0, TAU); g.fillStyle = fire ? '#ff9a70' : '#fff'; g.fill(); g.lineWidth = 1; g.strokeStyle = '#0b0d07'; g.stroke();
    }
  }

  function drawUnit(u, side, selected, t) {
    const [x, y] = api.toScreen(u.x, u.y);
    if (x < -30 || y < -30 || x > W + 30 || y > H + 30) return;
    const r = api.unitRadius(), color = SIDES[u.side].color, hostile = side != null ? u.side !== side : u.side === 1;
    const type = u.type === 'crew' ? 'rifle' : u.type;
    let hw = r, hh = r;
    if (cam.s >= DOT_BELOW) {
      const im = symbol(type, u.side, hostile), h = r * 2, w = im ? (h * im.naturalWidth) / im.naturalHeight : r * 2;
      hw = w / 2;
      if (selected) { g.fillStyle = 'rgba(255,255,255,.3)'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.fillRect(x - hw - 3, y - hh - 3, w + 6, h + 6); g.strokeRect(x - hw - 3, y - hh - 3, w + 6, h + 6); }
      if (im) { g.globalAlpha = u.prone ? 0.85 : 1; g.drawImage(im, x - hw, y - hh, w, h); g.globalAlpha = 1; }
      else { g.fillStyle = color; g.fillRect(x - r, y - r * 0.7, r * 2, r * 1.4); }
    } else dot(u.type, x, y, r, color, selected);
    if (u.supp > 0.35) { g.beginPath(); g.arc(x, y, r + 3, -Math.PI * 0.85, -Math.PI * 0.15); g.strokeStyle = '#ffd83d'; g.lineWidth = 2.2; g.globalAlpha = clamp(u.supp, 0.4, 1); g.stroke(); g.globalAlpha = 1; }
    if (u.hurt) { g.fillStyle = '#ff5447'; g.beginPath(); g.arc(x + hw * 0.9, y - hh * 0.9, 2.4, 0, TAU); g.fill(); }
  }
  /** para onde a tropa está olhando: risco curto saindo do símbolo */
  function drawFacing(u) {
    const [x, y] = api.toScreen(u.x, u.y), r = api.unitRadius(), c = Math.cos(u.dir), s = Math.sin(u.dir);
    const edge = Math.min((r * 1.45) / Math.max(1e-6, Math.abs(c)), r / Math.max(1e-6, Math.abs(s))) + 1;
    g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x + c * edge, y + s * edge); g.lineTo(x + c * (edge + 5), y + s * (edge + 5)); g.stroke();
  }
  function dot(type, x, y, r, color, selected) {
    const d = UNITS[type] || UNITS.rifle;
    const path = () => {
      g.beginPath();
      if (type === 'at') { g.moveTo(x, y - r * 1.35); g.lineTo(x + r * 1.25, y + r * 0.9); g.lineTo(x - r * 1.25, y + r * 0.9); g.closePath(); }
      else if (type === 'mg' || type === 'ar' || type === 'gl') g.rect(x - r, y - r, r * 2, r * 2);
      else g.arc(x, y, r, 0, TAU);
    };
    // selecionado: borda branca acompanhando o formato
    if (selected) { path(); g.strokeStyle = '#fff'; g.lineWidth = 5; g.lineJoin = 'round'; g.stroke(); }
    path(); g.fillStyle = color; g.strokeStyle = '#0b0d07'; g.lineWidth = 1.4; g.fill(); g.stroke();
    if (d.aura) { g.beginPath(); g.arc(x, y, r * 0.52, 0, TAU); g.strokeStyle = '#fff'; g.lineWidth = 1.8; g.stroke(); }
    else if (type === 'medic') { g.strokeStyle = '#fff'; g.lineWidth = Math.max(1.6, r * 0.4); g.beginPath(); g.moveTo(x - r * 0.65, y); g.lineTo(x + r * 0.65, y); g.moveTo(x, y - r * 0.65); g.lineTo(x, y + r * 0.65); g.stroke(); }
    else if (type === 'recon' || type === 'sniper' || type === 'dm') { g.beginPath(); g.arc(x, y, r * 0.45, 0, TAU); g.fillStyle = '#fff'; g.fill(); }
    else if (type === 'eng') { g.fillStyle = '#ffd83d'; g.fillRect(x - r * 0.4, y - r * 0.4, r * 0.8, r * 0.8); }
    else if (type === 'radio') { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y + r * 0.4); g.lineTo(x + r * 0.5, y - r * 0.9); g.stroke(); }
  }
  function drawFallen(u, t, side) {
    const [x, y] = api.toScreen(u.x, u.y), r = Math.min(6, api.unitRadius());
    if (u.st === 'down') {
      g.globalAlpha = 0.65 + 0.35 * Math.sin(t * 4);
      g.beginPath(); g.arc(x, y, r + 1, 0, TAU); g.fillStyle = '#eceee2'; g.fill(); g.lineWidth = 1.2; g.strokeStyle = '#0b0d07'; g.stroke();
      g.strokeStyle = '#d02a1e'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(x - r * 0.7, y); g.lineTo(x + r * 0.7, y); g.moveTo(x, y - r * 0.7); g.lineTo(x, y + r * 0.7); g.stroke();
      g.globalAlpha = 1;
    } else {
      g.strokeStyle = '#0b0d07'; g.lineWidth = 3.6; cross(x, y, r * 0.75);
      g.strokeStyle = side != null && u.side !== side ? '#ff9a90' : '#b9bda8'; g.lineWidth = 1.6; cross(x, y, r * 0.75);
    }
  }
  function cross(x, y, r) { g.beginPath(); g.moveTo(x - r, y - r); g.lineTo(x + r, y + r); g.moveTo(x + r, y - r); g.lineTo(x - r, y + r); g.stroke(); }

  function drawVehicle(ve, side, selected, t) {
    const [x, y] = api.toScreen(ve.x, ve.y), def = VEHICLES[ve.type], L = Math.max(17, def.size * cam.s), Wd = L * 0.56;
    const color = ve.dead ? '#3a3c33' : SIDES[ve.side].color;
    if (selected) { g.beginPath(); g.arc(x, y, L * 0.75 + 3, 0, TAU); g.strokeStyle = '#fff'; g.lineWidth = 2.2; g.stroke(); }
    g.save(); g.translate(x, y); g.rotate(ve.hull);
    g.fillStyle = color; g.strokeStyle = '#0b0d07'; g.lineWidth = 2;
    rr(-L / 2, -Wd / 2, L, Wd, 3); g.fill(); g.stroke();
    if (def.armored) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(-L / 2 + 1, -Wd / 2 + 1, L - 2, Wd * 0.2); g.fillRect(-L / 2 + 1, Wd / 2 - 1 - Wd * 0.2, L - 2, Wd * 0.2); }
    g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.moveTo(L / 2 - 2, 0); g.lineTo(L / 2 - L * 0.2, -Wd * 0.18); g.lineTo(L / 2 - L * 0.2, Wd * 0.18); g.fill();
    g.restore();
    if (ve.dead) { g.strokeStyle = '#eceee2'; g.lineWidth = 2; cross(x, y, Wd * 0.4); g.fillStyle = 'rgba(30,30,26,.45)'; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(x + Math.sin(t * 0.7 + i * 2) * 4 + i * 3, y - 6 - i * 6 - ((t * 5 + i * 7) % 8), 4 + i * 2, 0, TAU); g.fill(); } return; }
    if (def.cannon || def.coax) {
      g.save(); g.translate(x, y); g.rotate(ve.turret);
      if (ve.gun) { g.strokeStyle = '#0b0d07'; g.lineWidth = 3.5; g.beginPath(); g.moveTo(0, 0); g.lineTo(L * 0.55, 0); g.stroke(); }
      g.beginPath(); g.arc(0, 0, Wd * 0.3, 0, TAU); g.fillStyle = color; g.fill(); g.lineWidth = 2; g.strokeStyle = '#0b0d07'; g.stroke();
      g.restore();
    }
    if (side != null && ve.side !== side) { g.strokeStyle = SIDES[ve.side].color; g.lineWidth = 2; const d = L * 0.72; g.beginPath(); g.moveTo(x, y - d); g.lineTo(x + d, y); g.lineTo(x, y + d); g.lineTo(x - d, y); g.closePath(); g.stroke(); }
    if (cam.s > 0.85) text(def.short, x, y + Wd / 2 + 9, 10);
    if (!ve.mob) text('parado', x, y - Wd / 2 - 8, 10, '#ffd83d');
    else if (!ve.crewed && ve.own) text('vazio', x, y - Wd / 2 - 8, 10, '#eceee2');
  }
  function rr(x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  function drawSmoke(sm, t) {
    const [x, y] = api.toScreen(sm.x, sm.y), r = sm.r * cam.s, a = clamp(sm.ttl / 5, 0, 1) * 0.82;
    for (let i = 0; i < 6; i++) {
      const an = i * 2.4 + sm.x, d = i ? r * 0.5 : 0, px = x + Math.cos(an + t * 0.15) * d, py = y + Math.sin(an + t * 0.15) * d;
      g.beginPath(); g.arc(px, py, r * (i ? 0.62 : 0.85), 0, TAU); g.fillStyle = `rgba(205,209,196,${a * 0.34})`; g.fill();
    }
  }
  function drawShell(sh, t, side) {
    const k = clamp(1 - sh.left / Math.max(0.01, sh.dur), 0, 1);
    const [x0, y0] = api.toScreen(sh.x0, sh.y0), [x, y] = api.toScreen(sh.x, sh.y);
    if (sh.kind === 'arty' || sh.kind === 'air' || sh.kind === 'asmoke') {
      const r = (sh.kind === 'arty' ? 12 : sh.kind === 'air' ? 8 : 18) * cam.s;
      g.globalAlpha = 0.55 + 0.4 * Math.sin(t * 9);
      g.setLineDash([4, 4]); g.beginPath(); g.arc(x, y, r, 0, TAU); g.strokeStyle = sh.kind === 'asmoke' ? '#eceee2' : '#ff6a3d'; g.lineWidth = 1.6; g.stroke(); g.setLineDash([]);
      g.globalAlpha = 1; cross(x, y, 4);
      return;
    }
    const px = x0 + (x - x0) * k, py = y0 + (y - y0) * k;
    if (sh.kind === 'rocket' || sh.kind === 'auto') {
      const tail = sh.kind === 'rocket' ? 0.25 : 0.12;
      g.strokeStyle = sh.kind === 'rocket' ? '#ffb13d' : '#fff2b0'; g.lineWidth = sh.kind === 'auto' ? 1.5 : 3;
      g.beginPath(); g.moveTo(x0 + (x - x0) * Math.max(0, k - tail), y0 + (y - y0) * Math.max(0, k - tail)); g.lineTo(px, py); g.stroke();
    } else {
      const h = Math.sin(k * Math.PI) * Math.min(40, Math.hypot(x - x0, y - y0) * 0.3);
      g.beginPath(); g.arc(px, py - h, 2.8, 0, TAU); g.fillStyle = sh.kind === 'smoke' ? '#eceee2' : '#171a11'; g.fill(); g.strokeStyle = '#eceee2'; g.lineWidth = 1; g.stroke();
    }
  }
  function drawFx(f) {
    if (f.k === 'tracer') {
      if (f.age > 0.22) return;
      const [x1, y1] = api.toScreen(f.x1, f.y1), [x2, y2] = api.toScreen(f.x2, f.y2), k = clamp(f.age / 0.16, 0, 1);
      g.globalAlpha = 1 - f.age / 0.24; g.strokeStyle = f.side ? '#ff9d6e' : '#ffe27a'; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(x1 + (x2 - x1) * k * 0.55, y1 + (y2 - y1) * k * 0.55); g.lineTo(x1 + (x2 - x1) * (0.4 + k * 0.6), y1 + (y2 - y1) * (0.4 + k * 0.6)); g.stroke(); g.globalAlpha = 1;
    } else if (f.k === 'boom') {
      if (f.age > 1.4) return;
      const [x, y] = api.toScreen(f.x, f.y), R = Math.max(7, f.r * cam.s), k = clamp(f.age / 0.35, 0, 1), fade = clamp(1 - (f.age - 0.25) / 1.15, 0, 1);
      g.globalAlpha = fade * 0.55; g.beginPath(); g.arc(x, y, R * (0.5 + 0.7 * k), 0, TAU); g.fillStyle = f.age < 0.25 ? '#ffd76a' : '#4a453a'; g.fill();
      if (f.age < 0.45) { g.globalAlpha = 1 - f.age / 0.45; g.beginPath(); g.arc(x, y, R * 0.55 * (0.4 + k), 0, TAU); g.fillStyle = '#ff8a2a'; g.fill(); }
      g.globalAlpha = 1;
    } else if (f.age < 1.2) {
      const [x, y] = api.toScreen(f.x, f.y);
      g.globalAlpha = 1 - f.age / 1.2; g.beginPath(); g.arc(x, y, 6 + f.age * 14, 0, TAU); g.strokeStyle = '#ff5447'; g.lineWidth = 2; g.stroke(); g.globalAlpha = 1;
    }
  }
  function drawSquadLabels(v, side, sel, out) {
    const groups = new Map();
    for (const u of v.units) {
      if (u.st !== 'ok' || u.veh || !u.own || (side != null && u.side !== side)) continue;
      const k = u.side + '|' + u.squad; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(u);
    }
    if (out) out.length = 0;
    const placed = [];
    for (const [k, list] of groups) {
      const [sd, name] = k.split('|');
      // rótulo em cima do grupo principal (ignora quem ficou muito para trás)
      const mx = median(list.map((u) => u.x)), my = median(list.map((u) => u.y));
      const near = list.filter((u) => Math.hypot(u.x - mx, u.y - my) < 60), top = Math.min(...(near.length ? near : list).map((u) => u.y));
      let [x, y] = api.toScreen(mx, top); y -= 13;
      for (let n = 0; n < 8; n++) { const hit = placed.find((p) => Math.abs(p.x - x) < 70 && Math.abs(p.y - y) < 18); if (!hit) break; y = hit.y - 19; }
      placed.push({ x, y });
      const label = `${name} ${list.length}`;
      g.font = FONT(11, 750);
      const w = g.measureText(label).width + 12, on = list.some((u) => sel.has(u.id));
      rr(x - w / 2, y - 8.5, w, 17, 3); g.fillStyle = on ? '#fff' : 'rgba(12,14,9,.82)'; g.fill();
      g.strokeStyle = SIDES[+sd].color; g.lineWidth = 1.8; g.stroke();
      g.fillStyle = on ? '#12150d' : '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, x, y + 0.5);
      if (out) out.push({ side: +sd, squad: name, x, y, w, h: 17 });
    }
  }
  const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[(s.length - 1) >> 1]; };
  function drawPreview(p) {
    const [x, y] = api.toScreen(p.x, p.y);
    g.setLineDash([6, 5]); g.strokeStyle = p.color || '#fff'; g.lineWidth = 1.8;
    g.beginPath(); g.arc(x, y, Math.max(8, p.r * cam.s), 0, TAU); g.stroke(); g.setLineDash([]);
  }
  return api;
}
