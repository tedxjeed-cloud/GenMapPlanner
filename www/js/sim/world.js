// Terreno em grade, obstáculos, linha de visão e caminhos. Coordenadas em metros.
export const T = { OPEN: 0, ROAD: 1, FIELD: 2, WOODS: 3, URBAN: 4, BUILD: 5, ROCK: 6, OUT: 7 };
export const F = { WALL: 1, AT: 2, BAGS: 4, WRECK: 8, BLOCK: 16 };
export const CELL = 4;

const INF_SPEED = [1, 1.2, 0.9, 0.7, 0.85, 0.5, 0.45, 0];
const VEH_OFF = [1, 1, 0.9, 0.45, 0.55, 0, 0, 0];            // fração da velocidade "campo"
const COVER = [1, 1, 0.9, 0.62, 0.6, 0.35, 0.5, 1];          // multiplica a chance de ser atingido
const CONCEAL = [1, 1.05, 0.8, 0.5, 0.65, 0.4, 0.6, 1];      // multiplica o alcance de observação de quem procura

const distSeg = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
const cross = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
const segCross = (ax, ay, bx, by, cx, cy, dx, dy) =>
  cross(ax, ay, bx, by, cx, cy) * cross(ax, ay, bx, by, dx, dy) < 0 && cross(cx, cy, dx, dy, ax, ay) * cross(cx, cy, dx, dy, bx, by) < 0;

export class World {
  /** data: polígonos em px do mapa; mpp: metros por px; obstacles em metros */
  constructor(mapW, mapH, mpp, data, obstacles = []) {
    this.w = mapW * mpp; this.h = mapH * mpp;
    this.cols = Math.ceil(this.w / CELL); this.rows = Math.ceil(this.h / CELL);
    const n = this.cols * this.rows;
    this.type = new Uint8Array(n); this.high = new Uint8Array(n); this.flags = new Uint8Array(n);
    const m = (poly) => poly.map(([x, y]) => [x * mpp, y * mpp]);
    for (const p of data.fields) this._poly(m(p), this.type, T.FIELD);
    for (const p of data.woods) this._poly(m(p), this.type, T.WOODS);
    for (const p of data.rock) this._poly(m(p), this.type, T.ROCK);
    for (const p of data.urban) this._poly(m(p), this.type, T.URBAN);
    for (const r of data.roads) { const pts = m(r.p); for (let i = 1; i < pts.length; i++) this._line(pts[i - 1], pts[i], Math.max(CELL * 0.8, (r.w * mpp) / 2), (k) => (this.type[k] = T.ROAD)); }
    for (const p of data.buildings) this._poly(m(p), this.type, T.BUILD);
    for (const p of data.out) this._poly(m(p), this.type, T.OUT);
    for (const p of data.hills) this._poly(m(p), this.high, 1);
    this.obstacles = [];
    for (const o of obstacles) this.addObstacle(o);
  }
  _poly(pts, arr, v) {
    let y0 = Infinity, y1 = -Infinity;
    for (const [, y] of pts) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let r = Math.max(0, Math.floor(y0 / CELL)); r <= Math.min(this.rows - 1, Math.floor(y1 / CELL)); r++) {
      const y = (r + 0.5) * CELL, xs = [];
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[j];
        if (ay > y !== by > y) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2)
        for (let c = Math.max(0, Math.ceil(xs[i] / CELL - 0.5)); c <= Math.min(this.cols - 1, Math.floor(xs[i + 1] / CELL - 0.5)); c++) arr[r * this.cols + c] = v;
    }
  }
  _line(a, b, rad, fn) {
    const c0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - rad) / CELL)), c1 = Math.min(this.cols - 1, Math.floor((Math.max(a[0], b[0]) + rad) / CELL));
    const r0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - rad) / CELL)), r1 = Math.min(this.rows - 1, Math.floor((Math.max(a[1], b[1]) + rad) / CELL));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++)
        if (distSeg((c + 0.5) * CELL, (r + 0.5) * CELL, a[0], a[1], b[0], b[1]) <= rad) fn(r * this.cols + c);
  }
  // o = {id, kind:'wall'|'block'|'at'|'bags'|'wreck', x1,y1,x2,y2}  (block: x2,y2 = canto oposto)
  addObstacle(o) { this.obstacles.push(o); this._stamp(o); this.version = (this.version || 0) + 1; }
  removeObstacle(id) {
    const i = this.obstacles.findIndex((o) => o.id === id); if (i < 0) return;
    this.obstacles.splice(i, 1); this.flags.fill(0); for (const o of this.obstacles) this._stamp(o); this.version = (this.version || 0) + 1;
  }
  setObstacles(list) { this.obstacles = []; this.flags.fill(0); for (const o of list) { this.obstacles.push(o); this._stamp(o); } this.version = (this.version || 0) + 1; }
  _stamp(o) {
    const set = (bit) => (k) => (this.flags[k] |= bit);
    if (o.kind === 'block') {
      const xa = Math.min(o.x1, o.x2), xb = Math.max(o.x1, o.x2), ya = Math.min(o.y1, o.y2), yb = Math.max(o.y1, o.y2);
      for (let r = Math.max(0, Math.floor(ya / CELL)); r <= Math.min(this.rows - 1, Math.floor(yb / CELL)); r++)
        for (let c = Math.max(0, Math.floor(xa / CELL)); c <= Math.min(this.cols - 1, Math.floor(xb / CELL)); c++) this.flags[r * this.cols + c] |= F.BLOCK;
      return;
    }
    const bit = o.kind === 'wall' ? F.WALL : o.kind === 'at' ? F.AT : o.kind === 'bags' ? F.BAGS : F.WRECK;
    this._line([o.x1, o.y1], [o.x2, o.y2], o.kind === 'wreck' ? 3.2 : 2.9, set(bit));
  }

  idx(x, y) {
    const c = Math.max(0, Math.min(this.cols - 1, (x / CELL) | 0)), r = Math.max(0, Math.min(this.rows - 1, (y / CELL) | 0));
    return r * this.cols + c;
  }
  typeAt(x, y) { const k = this.idx(x, y); return this.flags[k] & F.BLOCK ? T.BUILD : this.type[k]; }
  passable(k, veh) {
    const t = this.type[k], f = this.flags[k];
    if (t === T.OUT || f & F.WALL) return false;
    if (veh && (t === T.BUILD || t === T.ROCK || f & (F.AT | F.WRECK | F.BLOCK))) return false;
    return true;
  }
  infSpeed(x, y) { const k = this.idx(x, y), f = this.flags[k]; return (f & F.BLOCK ? INF_SPEED[T.BUILD] : INF_SPEED[this.type[k]] || 0.5) * (f & F.AT ? 0.7 : 1); }
  vehSpeed(x, y, def) { const k = this.idx(x, y), t = this.type[k]; return t === T.ROAD ? def.road : def.off * (VEH_OFF[t] || 0.3); }
  cover(x, y) {
    const k = this.idx(x, y), f = this.flags[k];
    let c = f & F.BLOCK ? COVER[T.BUILD] : COVER[this.type[k]];
    if (f & F.BAGS) c *= 0.5; else if (f & F.WRECK) c *= 0.6; else if (f & F.AT) c *= 0.75;
    return c;
  }
  conceal(x, y) { const k = this.idx(x, y); return this.flags[k] & F.BLOCK ? CONCEAL[T.BUILD] : CONCEAL[this.type[k]]; }

  los(x1, y1, x2, y2, smokes) {
    const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy);
    if (d < 7) return true;
    if (smokes) for (const s of smokes) if (distSeg(s.x, s.y, x1, y1, x2, y2) < s.r) return false;
    for (const o of this.obstacles) {
      if (o.kind === 'wall') { if (segCross(x1, y1, x2, y2, o.x1, o.y1, o.x2, o.y2)) return false; }
      else if (o.kind === 'block') {
        const xa = Math.min(o.x1, o.x2), xb = Math.max(o.x1, o.x2), ya = Math.min(o.y1, o.y2), yb = Math.max(o.y1, o.y2);
        const in1 = x1 > xa && x1 < xb && y1 > ya && y1 < yb, in2 = x2 > xa && x2 < xb && y2 > ya && y2 < yb;
        if (in1 || in2) continue;
        if (segCross(x1, y1, x2, y2, xa, ya, xb, yb) || segCross(x1, y1, x2, y2, xa, yb, xb, ya)) return false;
      }
    }
    const top = Math.max(this.high[this.idx(x1, y1)], this.high[this.idx(x2, y2)]);
    const step = 3.5, n = Math.floor(d / step), ux = dx / n, uy = dy / n, ds = d / n;
    let woods = 0, urban = 0;
    for (let i = 1; i < n; i++) {
      const from = i * ds, to = d - from;
      if (from < 6 || to < 6) continue;
      const k = this.idx(x1 + ux * i, y1 + uy * i), t = this.type[k];
      if (this.high[k] > top && from > 14 && to > 14) return false;
      if (t === T.BUILD) { if (from > 10 && to > 10) return false; }
      else if (t === T.WOODS) { woods += ds; if (woods > 34) return false; }
      else if (t === T.URBAN) { urban += ds; if (urban > 75) return false; }
    }
    return true;
  }

  nearestPassable(x, y, veh, maxR = 60) {
    x = Math.max(2, Math.min(this.w - 2, x)); y = Math.max(2, Math.min(this.h - 2, y));
    if (this.passable(this.idx(x, y), veh)) return [x, y];
    for (let r = CELL; r <= maxR; r += CELL)
      for (let a = 0; a < 16; a++) {
        const px = x + Math.cos((a / 16) * Math.PI * 2) * r, py = y + Math.sin((a / 16) * Math.PI * 2) * r;
        if (px > 0 && py > 0 && px < this.w && py < this.h && this.passable(this.idx(px, py), veh)) return [px, py];
      }
    return null;
  }

  _cost(k, veh) {
    const t = this.type[k], f = this.flags[k];
    if (veh) return t === T.ROAD ? 0.6 : 1 / (VEH_OFF[t] || 0.3);
    return (1 / (f & F.BLOCK ? INF_SPEED[T.BUILD] : INF_SPEED[t] || 0.45)) * (f & F.AT ? 1.4 : 1);
  }
  _clear(ax, ay, bx, by, veh, maxCost) {
    const d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(d / 2));
    for (let i = 0; i <= n; i++) {
      const k = this.idx(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n);
      if (!this.passable(k, veh) || this._cost(k, veh) > maxCost) return false;
    }
    return true;
  }
  /** A* em grade; devolve lista de pontos (sem o de partida). Se o destino for inalcançável, vai até o mais próximo. */
  findPath(x1, y1, x2, y2, veh) {
    const goalP = this.nearestPassable(x2, y2, veh); if (!goalP) return [];
    const [gx, gy] = goalP;
    if (this._clear(x1, y1, gx, gy, veh, veh ? 0.65 : 1.05)) return [[gx, gy]];
    const { cols, rows } = this, n = cols * rows, start = this.idx(x1, y1), goal = this.idx(gx, gy);
    if (!this._g || this._g.length !== n) { this._g = new Float32Array(n); this._from = new Int32Array(n); this._mark = new Int32Array(n); this._done = new Int32Array(n); this._run = 0; }
    const g = this._g, from = this._from, mark = this._mark, done = this._done, run = ++this._run;
    const heapK = [], heapF = [];
    const push = (k, f) => {
      let i = heapK.length; heapK.push(k); heapF.push(f);
      while (i > 0) { const p = (i - 1) >> 1; if (heapF[p] <= f) break; heapK[i] = heapK[p]; heapF[i] = heapF[p]; i = p; }
      heapK[i] = k; heapF[i] = f;
    };
    const pop = () => {
      const top = heapK[0], k = heapK.pop(), f = heapF.pop();
      if (heapK.length) {
        let i = 0; const len = heapK.length;
        for (;;) { let c = 2 * i + 1; if (c >= len) break; if (c + 1 < len && heapF[c + 1] < heapF[c]) c++; if (heapF[c] >= f) break; heapK[i] = heapK[c]; heapF[i] = heapF[c]; i = c; }
        heapK[i] = k; heapF[i] = f;
      }
      return top;
    };
    const gc = goal % cols, gr = (goal / cols) | 0, hMin = veh ? 0.6 : 0.85;
    const h = (k) => { const dc = Math.abs((k % cols) - gc), dr = Math.abs(((k / cols) | 0) - gr); return (Math.max(dc, dr) + 0.414 * Math.min(dc, dr)) * hMin * 1.08; };
    g[start] = 0; mark[start] = run; from[start] = -1; push(start, h(start));
    let best = start, bestH = h(start), expanded = 0;
    while (heapK.length && expanded < 30000) {
      const k = pop(); if (done[k] === run) continue; done[k] = run; expanded++;
      if (k === goal) { best = k; break; }
      const hk = h(k); if (hk < bestH) { bestH = hk; best = k; }
      const c = k % cols, r = (k / cols) | 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nc = c + dc, nr = r + dr; if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const m = nr * cols + nc; if (done[m] === run || !this.passable(m, veh)) continue;
        if (dr && dc && (!this.passable(r * cols + nc, veh) || !this.passable(nr * cols + c, veh))) continue;   // não corta quina
        const cost = g[k] + (dr && dc ? 1.414 : 1) * this._cost(m, veh);
        if (mark[m] === run && cost >= g[m]) continue;
        mark[m] = run; g[m] = cost; from[m] = k; push(m, cost + h(m));
      }
    }
    const cells = []; for (let k = best; k >= 0 && k !== start; k = from[k]) cells.push(k);
    cells.reverse();
    if (!cells.length) return [];
    const pts = cells.map((k) => [((k % cols) + 0.5) * CELL, (((k / cols) | 0) + 0.5) * CELL]);
    if (best === goal) pts[pts.length - 1] = [gx, gy];
    // alisa o caminho sem sair da estrada quando ele já estava nela
    const out = []; let ax = x1, ay = y1, i = 0;
    while (i < pts.length) {
      let j = i, maxC = this._cost(cells[i], veh);
      while (j + 1 < pts.length && j - i < 24) {
        const c = Math.max(maxC, this._cost(cells[j + 1], veh));
        if (!this._clear(ax, ay, pts[j + 1][0], pts[j + 1][1], veh, c * 1.02)) break;
        maxC = c; j++;
      }
      out.push(pts[j]); ax = pts[j][0]; ay = pts[j][1]; i = j + 1;
    }
    return out;
  }
}
