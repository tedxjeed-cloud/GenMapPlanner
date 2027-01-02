// Quadro compacto do estado da batalha, já filtrado pelo que cada lado enxerga.
// A mesma forma serve para a partida local e para quem joga pela sala.
import { SUPPORT } from './defs.js';

const ORDERS = ['', 'move', 'amove', 'run', 'sneak', 'retreat', 'patrol', 'follow', 'hold', 'suppress', 'cannon', 'attack', 'grenade', 'smoke', 'gl', 'embark', 'treat', 'build', 'demolish', 'repair', 'dig'];
const FIRE = ['free', 'return', 'hold', 'ambush'];
const STANCE = ['auto', 'stand', 'crouch', 'prone'];
const ST = ['ok', 'down', 'dead'];
const SHELLS = ['rocket', 'frag', 'gl', 'smoke', 'asmoke', 'arty', 'air', 'auto'];
const OBS = ['wall', 'block', 'at', 'bags', 'wreck'];
const q = (n) => Math.round(n * 10);

export const rosterOf = (b) => ({
  u: b.units.map((u) => [u.id, u.side, u.type, u.squad, u.name]),
  v: b.vehicles.map((v) => [v.id, v.side, v.type, v.squad, v.name]),
});

/** side: 0, 1 ou null (vê tudo). since: número do último aviso já enviado. */
export function frameOf(b, side, { since = 0, obstacles = true, reveal = false } = {}) {
  const all = side == null || reveal || !!b.over, fog = !all && b.opt.fog;
  const vi = new Map(b.vehicles.map((v, i) => [v.id, i]));
  const f = { t: q(b.time), u: [], v: [] };
  for (let i = 0; i < b.units.length; i++) {
    const u = b.units[i], own = side == null || u.side === side;
    if (!own) {
      if (u.veh || u.st === 'dead' && fog || (fog && !b.visible(side, u))) continue;
      f.u.push([i, q(u.x), q(u.y), q(u.dir), ST.indexOf(u.st), 0, (u.moving ? 2 : 0) | (u.pose === 'prone' ? 4 : 0)]);
      continue;
    }
    const o = u.order;
    f.u.push([i, q(u.x), q(u.y), q(u.dir), ST.indexOf(u.st), Math.round(u.supp * 99),
      (u.hurt ? 1 : 0) | (u.moving ? 2 : 0) | (u.pose === 'prone' ? 4 : 0) | (u.dug > 0.5 ? 8 : 0),
      u.veh ? vi.get(u.veh) : -1, o ? ORDERS.indexOf(o.t) : 0, o && o.x != null ? q(o.x) : -1, o && o.y != null ? q(o.y) : -1,
      u.ammo.rocket, u.ammo.frag, u.ammo.smoke, u.ammo.gl, u.ammo.build, FIRE.indexOf(u.fire), STANCE.indexOf(u.stance)]);
  }
  for (let i = 0; i < b.vehicles.length; i++) {
    const v = b.vehicles[i], own = side == null || v.side === side;
    if (!own && !v.dead && fog && !b.visible(side, v)) continue;
    const o = v.order, row = [i, q(v.x), q(v.y), q(v.hull), q(v.turret), (v.dead ? 1 : 0) | (v.mob ? 2 : 0) | (v.gun ? 4 : 0) | (v.moving ? 8 : 0) | (v.driver || v.gunner ? 16 : 0)];
    if (own) row.push(v.driver ? 1 : 0, v.gunner ? 1 : 0, v.pax.length, o ? ORDERS.indexOf(o.t) : 0, o && o.x != null ? q(o.x) : -1, o && o.y != null ? q(o.y) : -1, FIRE.indexOf(v.fire), v.smoke, Math.round(v.hp));
    f.v.push(row);
  }
  if (fog) {
    f.g = [];
    for (const [id, s] of b.spotted[side]) { const age = b.time - s.t, e = b.ent(id); if (age > 1.2 && e && (e.kind === 'veh' ? !e.dead : e.st === 'ok')) f.g.push([q(s.x), q(s.y), s.kind === 'veh' ? 1 : 0, Math.round(age)]); }
  }
  f.o = b.objectives.map((o) => [o.n, q(o.x), q(o.y), o.owner ?? -1, Math.round(o.prog * 100), o.by ?? -1]);
  f.k = b.tickets.map((n) => Math.max(0, Math.ceil(n)));
  f.md = b.opt.mode;
  if (side != null) f.sp = Object.keys(SUPPORT).map((k) => [b.support[side][k].left, Math.max(0, Math.ceil(b.support[side][k].ready - b.time))]);
  f.sm = b.smokes.map((s) => [q(s.x), q(s.y), q(s.r), q(s.t1 - b.time)]);
  f.sh = b.shells.filter((s) => s.kind === 'rocket' || s.kind === 'frag' || s.kind === 'gl' || s.kind === 'smoke' || s.side === side || side == null || s.t1 - b.time < 1.2)
    .map((s) => [s.n, SHELLS.indexOf(s.kind), q(s.x0), q(s.y0), q(s.x), q(s.y), q(s.t1 - b.time), q(s.t1 - s.t0)]);
  f.fx = [];
  for (const e of b.fx) {
    if (e.k === 'call' && side != null && e.side !== side) continue;
    if (e.k === 'tracer') { if (fog && e.side !== side && !seen(b, side, e.x1, e.y1) && !seen(b, side, e.x2, e.y2)) continue; f.fx.push([e.n, 0, q(e.x1), q(e.y1), q(e.x2), q(e.y2), e.side, q(b.time - e.t)]); }
    else if (e.k === 'boom') f.fx.push([e.n, 1, q(e.x), q(e.y), q(e.r), 0, 0, q(b.time - e.t)]);
    else if ((e.k === 'down' || e.k === 'kill') && (side == null || e.side === side)) f.fx.push([e.n, e.k === 'kill' ? 3 : 2, q(e.x), q(e.y), 0, 0, e.side, q(b.time - e.t)]);
  }
  f.ev = b.events.filter((e) => e.n > since && (side == null || e.side === side)).slice(-40).map((e) => [e.n, q(e.t), e.side, e.text, q(e.x ?? 0), q(e.y ?? 0), e.kind]);
  if (obstacles) f.ob = b.world.obstacles.map((o) => [OBS.indexOf(o.kind), q(o.x1), q(o.y1), q(o.x2), q(o.y2)]);
  if (b.over) { f.over = b.over; f.st = b.stats; }
  return f;
}
/** o jogador vê o ponto (para não desenhar tiros que acontecem onde ele não enxerga) */
function seen(b, side, x, y) {
  for (const u of b.units) if (u.side === side && u.st === 'ok' && Math.abs(u.x - x) < 60 && Math.abs(u.y - y) < 60) return true;
  return false;
}

const d = (n) => n / 10;
/** remonta o estado legível a partir do quadro e da lista de participantes */
export function decodeFrame(f, roster) {
  const units = f.u.map((r) => {
    const [id, side, type, squad, name] = roster.u[r[0]], own = r.length > 7;
    const u = { id, side, type, squad, name, own, x: d(r[1]), y: d(r[2]), dir: d(r[3]), st: ST[r[4]], supp: r[5] / 99, hurt: !!(r[6] & 1), moving: !!(r[6] & 2), prone: !!(r[6] & 4), dug: !!(r[6] & 8) };
    if (own) Object.assign(u, { veh: r[7] >= 0 ? roster.v[r[7]][0] : null, order: r[8] ? { t: ORDERS[r[8]], x: r[9] >= 0 ? d(r[9]) : null, y: r[10] >= 0 ? d(r[10]) : null } : null,
      ammo: { rocket: r[11], frag: r[12], smoke: r[13], gl: r[14], build: r[15] }, fire: FIRE[r[16]], stance: STANCE[r[17]] });
    return u;
  });
  const vehicles = f.v.map((r) => {
    const [id, side, type, squad, name] = roster.v[r[0]], own = r.length > 6;
    const v = { id, side, type, squad, name, own, kind: 'veh', x: d(r[1]), y: d(r[2]), hull: d(r[3]), turret: d(r[4]), dead: !!(r[5] & 1), mob: !!(r[5] & 2), gun: !!(r[5] & 4), moving: !!(r[5] & 8), crewed: !!(r[5] & 16) };
    if (own) Object.assign(v, { driver: !!r[6], gunner: !!r[7], pax: r[8], order: r[9] ? { t: ORDERS[r[9]], x: r[10] >= 0 ? d(r[10]) : null, y: r[11] >= 0 ? d(r[11]) : null } : null, fire: FIRE[r[12]], smoke: r[13], hp: r[14] });
    return v;
  });
  return {
    time: d(f.t), units, vehicles, over: f.over || null, stats: f.st || null,
    ghosts: (f.g || []).map((g) => ({ x: d(g[0]), y: d(g[1]), veh: !!g[2], age: g[3] })),
    objectives: f.o.map((o) => ({ n: o[0], x: d(o[1]), y: d(o[2]), owner: o[3] < 0 ? null : o[3], prog: o[4] / 100, by: o[5] < 0 ? null : o[5] })),
    tickets: f.k,
    mode: f.md || 'conquest',
    support: f.sp ? Object.fromEntries(Object.keys(SUPPORT).map((k, i) => [k, { left: f.sp[i][0], wait: f.sp[i][1] }])) : null,
    smokes: f.sm.map((s) => ({ x: d(s[0]), y: d(s[1]), r: d(s[2]), ttl: d(s[3]) })),
    shells: f.sh.map((s) => ({ n: s[0], kind: SHELLS[s[1]], x0: d(s[2]), y0: d(s[3]), x: d(s[4]), y: d(s[5]), left: d(s[6]), dur: d(s[7]) })),
    fx: f.fx.map((e) => (e[1] === 0 ? { n: e[0], k: 'tracer', x1: d(e[2]), y1: d(e[3]), x2: d(e[4]), y2: d(e[5]), side: e[6], age: d(e[7]) }
      : { n: e[0], k: e[1] === 1 ? 'boom' : e[1] === 2 ? 'down' : 'kill', x: d(e[2]), y: d(e[3]), r: d(e[4]), side: e[6], age: d(e[7]) })),
    events: f.ev.map((e) => ({ n: e[0], t: d(e[1]), side: e[2], text: e[3], x: d(e[4]), y: d(e[5]), kind: e[6] })),
    obstacles: f.ob ? f.ob.map((o) => ({ kind: OBS[o[0]], x1: d(o[1]), y1: d(o[2]), x2: d(o[3]), y2: d(o[4]) })) : null,
  };
}
