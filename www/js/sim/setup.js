// Montagem da batalha: exércitos, esquadrões, posições iniciais e importação do plano. Sem tela.
import { UNITS, VEHICLES, PRESETS, SQUADS, MAX_UNITS, totalOf } from './defs.js';
import { World, T, CELL } from './world.js';
import { MAPDATA, genericData } from './mapdata.js';

const HOSTILE = '#d63b3b';

/** escala: um quadrante da grade tem 100 m de largura */
export function gridMeters(mapW, mapH, grid) {
  const cols = grid?.cols || 10, rows = grid?.rows || 7, cw = grid?.cw || mapW / cols, ch = grid?.ch || mapH / rows, mpp = 100 / cw;
  return { mpp, w: 100, h: ch * mpp, x0: (grid?.x0 || 0) * mpp, y0: (grid?.y0 || 0) * mpp, cols, rows };
}
export const dataFor = (mapId, w, h) => MAPDATA[mapId] || genericData(w, h);
export function makeWorld(map, grid, obstacles = []) {
  const g = gridMeters(map.w, map.h, grid), data = dataFor(map.id, map.w, map.h);
  return { world: new World(map.w, map.h, g.mpp, data, obstacles), grid: g, data };
}
const inMeters = (poly, mpp) => poly.map(([x, y]) => [x * mpp, y * mpp]);
export const zoneBox = (data, side, mpp) => {
  const pts = inMeters(data.zones[side], mpp), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};
export const objectivesFor = (data, mpp) => data.objectives.map((o) => ({ n: o.n, x: o.x * mpp, y: o.y * mpp }));

const LINE_ORDER = ['tl', 'mg', 'ar', 'gl', 'at', 'medic', 'eng', 'dm', 'radio', 'rifle'];

/** composição -> lista de soldados com esquadrão, e veículos com tripulação (sem posições) */
export function roster(army) {
  const left = { ...army.units }, units = [], vehicles = [];
  const take = (type, squad) => { if (!left[type]) return false; left[type]--; units.push({ type, squad }); return true; };
  take('cmd', 'Comando'); while (take('pl', 'Comando')); take('radio', 'Comando'); while (take('supply', 'Comando'));
  while (take('recon', 'Recon')); while (take('sniper', 'Recon'));
  const rest = LINE_ORDER.reduce((n, t) => n + (left[t] || 0), 0);
  const nSquads = Math.max(left.sl || 0, rest ? Math.ceil(rest / 10) : 0);
  const names = SQUADS.slice(0, Math.min(SQUADS.length, Math.max(1, nSquads)));
  let k = 0;
  while (left.sl) take('sl', names[k++ % names.length]);
  k = 0;
  for (const t of LINE_ORDER) while (left[t]) take(t, names[k++ % names.length]);
  for (const t of Object.keys(left)) while (left[t]) take(t, names[0]);   // tipos fora da lista
  const count = {};
  for (const [type, n] of Object.entries(army.vehicles || {}))
    for (let i = 0; i < n; i++) {
      const vi = vehicles.length; count[type] = (count[type] || 0) + 1;
      vehicles.push({ type, squad: 'Blindados', name: `${VEHICLES[type].name.replace(/ \(.*\)/, '')} ${count[type]}` });
      for (const seat of VEHICLES[type].crew) units.push({ type: 'crew', squad: 'Blindados', veh: vi, seat });
    }
  // nunca passa de 40 por lado: primeiro sai infantaria (do fim da lista), depois veículo com a tripulação
  while (units.length > MAX_UNITS) {
    let i = units.length - 1; while (i >= 0 && units[i].veh != null) i--;
    if (i >= 0) units.splice(i, 1);
    else { const vi = vehicles.length - 1; vehicles.pop(); for (let k = units.length - 1; k >= 0; k--) if (units[k].veh === vi) units.splice(k, 1); }
  }
  return { units, vehicles };
}

/** coloca os esquadrões dentro da zona do lado */
export function deploy(world, data, mpp, side, list) {
  const z = zoneBox(data, side, mpp), dir = side ? 1 : -1;           // PACT avança para leste (+1), NATO para oeste (-1)
  const front = side ? z.x1 : z.x0, h = z.y1 - z.y0, w = z.x1 - z.x0;
  const squads = [...new Set(list.units.filter((u) => u.veh == null).map((u) => u.squad))];
  const line = squads.filter((s) => s !== 'Comando' && s !== 'Recon');
  const anchor = {};
  line.forEach((s, i) => (anchor[s] = [front - dir * Math.min(22, w * 0.25), z.y0 + h * (0.18 + (0.64 * (i + 0.5)) / line.length)]));
  anchor.Comando = [front - dir * Math.min(70, w * 0.75), z.y0 + h * 0.5];
  anchor.Recon = [front - dir * 8, z.y0 + h * 0.1];
  const seat = {};
  for (const u of list.units) {
    u.side = side;
    if (u.veh != null) continue;
    const i = (seat[u.squad] = (seat[u.squad] ?? -1) + 1), [ax, ay] = anchor[u.squad];
    const p = world.nearestPassable(ax - dir * ((i / 3) | 0) * 5, ay + ((i % 3) - 1) * 5.5, false, 90) || [ax, ay];
    u.x = p[0]; u.y = p[1];
  }
  list.vehicles.forEach((v, i) => {
    v.side = side;
    const ty = z.y0 + h * (0.3 + (0.45 * (i + 0.5)) / list.vehicles.length), tx = front - dir * Math.min(45, w * 0.5);
    const p = roadNear(world, tx, ty, 60, i) || world.nearestPassable(tx, ty, true, 120) || [tx, ty];
    v.x = p[0]; v.y = p[1];
  });
  for (const u of list.units) if (u.veh != null) { u.side = side; u.x = list.vehicles[u.veh].x; u.y = list.vehicles[u.veh].y; }
  return list;
}
function roadNear(world, x, y, maxR, skip = 0) {
  const used = world._parked || (world._parked = []);
  for (let r = 0; r <= maxR; r += CELL)
    for (let a = 0; a < 24; a++) {
      const px = x + Math.cos((a / 24) * 6.283) * r, py = y + Math.sin((a / 24) * 6.283) * r;
      if (px < 6 || py < 6 || px > world.w - 6 || py > world.h - 6) continue;
      const k = world.idx(px, py);
      if (world.type[k] === T.ROAD && world.passable(k, true) && used.every(([ux, uy]) => Math.hypot(ux - px, uy - py) > 11)) { used.push([px, py]); return [px, py]; }
    }
  return null;
}

// ---------- plano do Planner ----------
const ICON_UNIT = { rifle: 'rifle', tl: 'tl', sl: 'sl', pl: 'pl', cmd: 'cmd', at: 'at', mg: 'mg', ar: 'ar', gl: 'gl', dm: 'dm', sniper: 'sniper', recon: 'recon', binoc: 'recon', radio: 'radio', radio2: 'radio', medic: 'medic', eng: 'eng', supply: 'supply' };
const ICON_VEH = { tank: 'apc', apc: 'apc', truck: 'truck', jeep: 'jeep' };   // ícone de tanque do plano vira IFV

/** este ícone do plano vira tropa na simulação? */
export const isTroopIcon = (icon) => !!(ICON_UNIT[icon] || ICON_VEH[icon]);

/** obstáculos desenhados no plano, em metros */
export function planObstacles(objects, mpp) {
  return objects.filter((o) => o.k === 'block').map((o) => {
    if (o.shape === 'rect') return { id: o.id, kind: 'block', x1: o.x * mpp, y1: o.y * mpp, x2: (o.x + o.w) * mpp, y2: (o.y + o.h) * mpp };
    return { id: o.id, kind: o.shape === 'at' ? 'at' : 'wall', x1: o.x * mpp, y1: o.y * mpp, x2: o.x2 * mpp, y2: o.y2 * mpp };
  });
}
export const planObjectives = (objects, mpp) => objects.filter((o) => o.k === 'unit' && (o.icon === 'obj' || o.icon === 'cp')).slice(0, 5)
  .map((o, i) => ({ n: o.label || `Objetivo ${i + 1}`, x: o.x * mpp, y: o.y * mpp }));

/** unidades do plano viram tropas: vermelho = PACT, outras cores = NATO. Devolve {sides:[list,list], skipped} */
export function fromPlan(objects, world, mpp) {
  const sides = [{ units: [], vehicles: [] }, { units: [], vehicles: [] }], used = [0, 0];
  let skipped = 0;
  for (const o of objects) {
    if (o.k !== 'unit') continue;
    const side = o.color === HOSTILE ? 1 : 0, list = sides[side], x = o.x * mpp, y = o.y * mpp;
    const vt = ICON_VEH[o.icon], ut = ICON_UNIT[o.icon];
    if (!vt && !ut) continue;
    const cost = vt ? VEHICLES[vt].crew.length : 1;
    if (used[side] + cost > MAX_UNITS) { skipped++; continue; }
    used[side] += cost;
    const label = (o.label || '').trim(), m = label.match(/^(\p{L}{2,12})[\s\-_]*\d*$/u);
    if (vt) {
      const p = world.nearestPassable(x, y, true, 90) || [x, y], vi = list.vehicles.length;
      list.vehicles.push({ side, type: vt, x: p[0], y: p[1], squad: 'Blindados', name: label || `${VEHICLES[vt].name.replace(/ \(.*\)/, '')} ${vi + 1}` });
      for (const seat of VEHICLES[vt].crew) list.units.push({ side, type: 'crew', squad: 'Blindados', veh: vi, seat, x: p[0], y: p[1] });
    } else {
      const p = world.nearestPassable(x, y, false, 60) || [x, y];
      list.units.push({ side, type: ut, x: p[0], y: p[1], squad: m ? m[1][0].toUpperCase() + m[1].slice(1) : null, name: label || UNITS[ut].name });
    }
  }
  // sem nome de esquadrão: agrupa por proximidade
  for (const list of sides) {
    const free = list.units.filter((u) => !u.squad);
    const taken = new Set(list.units.map((u) => u.squad));
    let i = 0;
    while (free.length) {
      while (taken.has(SQUADS[i]) && i < SQUADS.length - 1) i++;
      const name = SQUADS[i] || 'Esquadrão'; taken.add(name);
      const seed = free.shift(); seed.squad = name;
      free.sort((a, b) => Math.hypot(a.x - seed.x, a.y - seed.y) - Math.hypot(b.x - seed.x, b.y - seed.y));
      let n = 1;
      while (free.length && n < 10 && (Math.hypot(free[0].x - seed.x, free[0].y - seed.y) < 70 || i >= SQUADS.length - 1)) { free.shift().squad = name; n++; }
    }
  }
  return { sides, skipped };
}

/** junta as listas dos dois lados numa configuração para o motor (ajusta os índices dos veículos) */
export function combine(lists) {
  const units = [], vehicles = [];
  for (const l of lists) {
    const base = vehicles.length;
    vehicles.push(...l.vehicles);
    units.push(...l.units.map((u) => (u.veh == null ? u : { ...u, veh: u.veh + base })));
  }
  return { units, vehicles };
}

export const presetArmy = (id) => { const p = PRESETS[id] || PRESETS.pelotao; return { preset: id, units: { ...p.units }, vehicles: { ...p.vehicles } }; };
export const armyOk = (a) => totalOf(a) > 0 && totalOf(a) <= MAX_UNITS;
