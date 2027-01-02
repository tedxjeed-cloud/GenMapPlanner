// Motor da batalha: ordens, movimento, visão, combate, blindados, apoio de fogo e vitória.
// Não toca na tela: roda igual no navegador e em testes.
import { WEAPONS, UNITS, VEHICLES, ROCKET, FRAG, GL, SMOKE, SUPPORT, SIDES, SQUADS } from './defs.js';
import { T } from './world.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const turnTo = (a, b, max) => a + clamp(angDiff(a, b), -max, max);
export const QUAD = 100;                                     // largura de um quadrante da grade, em metros
export const MOVES = ['move', 'amove', 'run', 'sneak', 'retreat'];
const SPEED = { move: 2.3, amove: 2.5, run: 4.2, sneak: 1.15, retreat: 4.4, stalk: 2.1 };

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function makeUnit(i, s) {
  const d = UNITS[s.type];
  return {
    id: 'u' + i, kind: 'inf', side: s.side, type: s.type, x: s.x, y: s.y, dir: s.side ? 0 : Math.PI, squad: s.squad || 'Alfa', name: s.name || d.name,
    st: 'ok', hurt: false, supp: 0, order: null, queue: [], fire: 'free', stance: 'auto', pose: 'crouch', path: null, pi: 0, veh: null, seat: null,
    ammo: { rocket: d.rocket || 0, frag: d.frag || 0, smoke: d.smoke || 0, gl: d.gl || 0, build: d.build || 0 },
    cd: 0, glcd: 0, aim: 0, aimAt: null, target: null, retarget: 0, shotAt: -99, firedAt: -99, downAt: 0, work: 0, dug: 0, moving: false, suppAt: null,
  };
}
export function makeVehicle(i, s) {
  const d = VEHICLES[s.type];
  return {
    id: 'v' + i, kind: 'veh', side: s.side, type: s.type, x: s.x, y: s.y, hull: s.side ? 0 : Math.PI, turret: s.side ? 0 : Math.PI, squad: s.squad || 'Blindados', name: s.name || d.name,
    mob: true, gun: true, dead: false, hp: d.hp || 100, driver: null, gunner: null, pax: [], order: null, queue: [], path: null, pi: 0,
    fire: 'free', cd: 0, coaxcd: 0, smoke: 2, firedAt: -99, shotAt: -99, target: null, retarget: 0, moving: false,
  };
}

export class Battle {
  /** setup: {units:[{side,type,x,y,squad,name,veh?,seat?}], vehicles:[{side,type,x,y,squad,name}], objectives, options} */
  constructor(setup, world, seed = 1) {
    this.world = world; this.rand = rng(seed);
    this.grid = { w: QUAD, h: QUAD, x0: 0, y0: 0, ...setup.grid };
    this.opt = { fog: true, tickets: 200, limit: 20 * 60, mode: 'conquest', ...setup.options };
    this.zones = setup.zones || null;
    this.units = setup.units.map((s, i) => makeUnit(i, s));
    this.vehicles = (setup.vehicles || []).map((s, i) => makeVehicle(i, s));
    setup.units.forEach((s, i) => {
      if (s.veh == null) return;
      const v = this.vehicles[s.veh], u = this.units[i];
      u.veh = v.id; u.seat = s.seat; u.x = v.x; u.y = v.y; u.squad = v.squad;
      if (s.seat === 'driver') v.driver = u.id; else if (s.seat === 'gunner') v.gunner = u.id; else v.pax.push(u.id);
    });
    this.byId = new Map([...this.units, ...this.vehicles].map((e) => [e.id, e]));
    this.objectives = (setup.objectives || []).map((o) => ({ ...o, owner: null, prog: 0, by: null }));
    this.tickets = [this.opt.tickets, this.opt.tickets];
    this.support = [0, 1].map(() => Object.fromEntries(Object.entries(SUPPORT).map(([k, s]) => [k, { left: s.charges, ready: 0 }])));
    this.stats = [0, 1].map(() => ({ dead: 0, wounded: 0, vehicles: 0, shots: 0 }));
    this.time = 0; this.over = null; this.shells = []; this.smokes = []; this.fx = []; this.events = []; this.seq = 0;
    this.spotted = [new Map(), new Map()];
    this._spotAt = 0; this._secAt = 1; this._leaders = [[], []]; this._said = new Map();
  }

  // ---------- consultas ----------
  ent(id) { return this.byId.get(id); }
  alive(e) { return e && (e.kind === 'veh' ? !e.dead : e.st === 'ok'); }
  crewed(v) { return !v.dead && !!(v.driver || v.gunner); }
  /** inimigos visíveis agora (ou há pouco) para um lado */
  visible(side, e) { if (e.side === side || !this.opt.fog) return true; const s = this.spotted[side].get(e.id); return !!s && this.time - s.t < 1.2; }
  quad(x, y) { const g = this.grid; return String.fromCharCode(65 + clamp(Math.floor((x - g.x0) / g.w), 0, 25)) + (Math.max(0, Math.floor((y - g.y0) / g.h)) + 1); }

  say(side, text, x, y, kind = 'info', key = null, every = 20) {
    if (key) { const last = this._said.get(key); if (last !== undefined && this.time - last < every) return; this._said.set(key, this.time); }
    this.events.push({ n: ++this.seq, t: this.time, side, text, x, y, kind });
    if (this.events.length > 200) this.events.splice(0, this.events.length - 200);
  }
  addFx(f) { f.n = ++this.seq; f.t = this.time; this.fx.push(f); }

  // ---------- ciclo ----------
  tick(dt) {
    if (this.over) return;
    this.time += dt;
    this._paths = 0;
    // alterna quem age primeiro, para nenhum lado ter sempre o primeiro tiro
    const odd = (this._n = (this._n || 0) + 1) & 1, nu = this.units.length, nv = this.vehicles.length;
    for (let i = 0; i < nu; i++) this._unit(this.units[odd ? i : nu - 1 - i], dt);
    for (let i = 0; i < nv; i++) this._vehicle(this.vehicles[odd ? i : nv - 1 - i], dt);
    this._separate();
    this._shells();
    if (this.smokes.length) this.smokes = this.smokes.filter((s) => s.t1 > this.time);
    if (this.time >= this._spotAt) { this._spotAt = this.time + 0.5; this._spot(); }
    if (this.time >= this._secAt) { this._secAt += 1; this._second(); }
    if (this.fx.length && this.time - this.fx[0].t > 1.6) this.fx = this.fx.filter((f) => this.time - f.t <= 1.6);
  }

  _second() {
    this._leaders = [0, 1].map((s) => this.units.filter((u) => u.side === s && u.st === 'ok' && !u.veh && UNITS[u.type].aura));
    // suprimentos: reabastece quem está perto
    for (const s of this.units) {
      if (!UNITS[s.type].supply || s.st !== 'ok' || (this.time | 0) % 4) continue;
      for (const u of this.units) {
        if (u.side !== s.side || u.st !== 'ok' || u === s || dist(u, s) > 12) continue;
        const d = UNITS[u.type];
        for (const k of ['rocket', 'frag', 'smoke', 'gl', 'build']) if (u.ammo[k] < (d[k] || 0)) { u.ammo[k]++; break; }
      }
    }
    // médicos ociosos procuram feridos
    for (const m of this.units) {
      if (!UNITS[m.type].medic || m.st !== 'ok' || m.veh || (m.order && m.order.t !== 'hold')) continue;
      let best = null, bd = 45;
      for (const u of this.units) if (u.side === m.side && u.st === 'down' && !u.veh) { const d = dist(m, u); if (d < bd) { bd = d; best = u; } }
      if (best) { m.order = { t: 'treat', id: best.id, auto: true, back: m.order }; m.path = null; m.work = 0; }
    }
    if (this.opt.mode === 'conquest') this._objectives();
    this._checkOver();
  }

  _objectives() {
    for (const o of this.objectives) {
      const n = [0, 0];
      for (const u of this.units) if (u.st === 'ok' && !u.veh && Math.hypot(u.x - o.x, u.y - o.y) < 32) n[u.side]++;
      for (const v of this.vehicles) if (this.crewed(v) && Math.hypot(v.x - o.x, v.y - o.y) < 32) n[v.side] += 2;
      const who = n[0] && !n[1] ? 0 : n[1] && !n[0] ? 1 : null;
      if (who === null) { if (!n[0] && !n[1]) o.prog = Math.max(0, o.prog - 0.1); continue; }
      if (o.owner === who) { o.prog = 0; o.by = null; continue; }
      if (o.by !== who) { o.by = who; o.prog = 0; }
      o.prog += 1 / 10;
      if (o.prog >= 0.999) {
        const lost = o.owner; o.owner = who; o.prog = 0; o.by = null;
        this.say(who, `Capturamos ${o.n} (${this.quad(o.x, o.y)})`, o.x, o.y, 'good');
        if (lost !== null) this.say(lost, `Perdemos ${o.n} (${this.quad(o.x, o.y)})`, o.x, o.y, 'bad');
      }
    }
    const diff = this.objectives.filter((o) => o.owner === 0).length - this.objectives.filter((o) => o.owner === 1).length;
    if (diff > 0) this.tickets[1] -= diff * 0.25; else if (diff < 0) this.tickets[0] += diff * 0.25;   // por segundo, por ponto a mais
  }
  /** o lado a ainda tem como ferir alguém do lado b? (blindado só cai com foguete anti-tanque) */
  _canHurt(a, b) {
    const ok = (s) => this.units.filter((u) => u.side === s && u.st === 'ok'), mine = ok(a), theirs = ok(b);
    const hulls = this.vehicles.filter((v) => v.side === b && !v.dead && theirs.some((u) => u.veh === v.id));
    const exposed = theirs.some((u) => !u.veh) || hulls.some((v) => !VEHICLES[v.type].armored);
    const s = this.support[a], fires = (s.arty.left > 0 || s.air.left > 0) && mine.some((u) => UNITS[u.type].radio);
    const guns = mine.some((u) => !u.veh) || this.vehicles.some((v) => v.side === a && !v.dead && v.gun && v.gunner);
    if (exposed && (guns || fires)) return true;
    const rockets = mine.some((u) => u.ammo.rocket > 0) || (mine.some((u) => UNITS[u.type].rocket) && mine.some((u) => UNITS[u.type].supply));
    return rockets && hulls.some((v) => VEHICLES[v.type].armored);
  }
  _checkOver() {
    if (this.opt.mode === 'free') return;
    const able = [0, 0];
    for (const u of this.units) if (u.st === 'ok') able[u.side]++;
    let w;
    if (!able[0] || !able[1]) w = { winner: able[0] ? 0 : able[1] ? 1 : null, why: 'A outra força não tem mais ninguém em condição de lutar' };
    else if (this.opt.mode === 'elimination' && !this._canHurt(0, 1) && !this._canHurt(1, 0)) w = { winner: able[0] === able[1] ? null : able[0] > able[1] ? 0 : 1, why: 'Nenhum lado consegue mais ferir o outro' };
    else if (this.opt.mode === 'conquest' && (this.tickets[0] <= 0 || this.tickets[1] <= 0)) w = { winner: this.tickets[0] > this.tickets[1] ? 0 : 1, why: 'Os tickets do outro lado acabaram' };
    else if (this.opt.limit && this.time >= this.opt.limit) {
      const s = this.opt.mode === 'conquest' ? this.tickets : able;
      w = { winner: s[0] === s[1] ? null : s[0] > s[1] ? 0 : 1, why: 'Tempo esgotado' };
    }
    if (w) { this.over = w; this.tickets = this.tickets.map((t) => Math.max(0, t)); }
  }

  // ---------- infantaria ----------
  _unit(u, dt) {
    if (u.st === 'dead') return;
    if (u.cd > 0) u.cd -= dt;
    if (u.glcd > 0) u.glcd -= dt;
    if (u.st === 'down') { if (this.time - u.downAt > 100) this._die(u, true); return; }
    if (u.veh) { const v = this.ent(u.veh); u.x = v.x; u.y = v.y; u.supp = 0; return; }
    if (u.supp > 0) {
      const led = this._leaders[u.side].some((l) => l !== u && dist(l, u) < UNITS[l.type].aura);
      u.supp = Math.max(0, u.supp - dt * (led ? 0.2 : 0.11));
    }
    u.moving = false;
    u.stalk = false;
    if (u.order) this._orderInf(u, dt);
    if (!u.order && u.queue.length) { u.order = u.queue.shift(); u.path = null; u.work = 0; }
    if (u.moving) u.dug = 0;
    // postura
    u.pose = u.stance !== 'auto' ? u.stance : u.moving ? (u.order?.t === 'sneak' ? 'prone' : u.stalk ? 'crouch' : 'stand') : u.supp > 0.45 || u.dug > 0.5 ? 'prone' : 'crouch';
    this._fireInf(u, dt);
  }

  _orderInf(u, dt) {
    const o = u.order, done = () => { u.order = null; u.path = null; u.work = 0; };
    switch (o.t) {
      case 'move': case 'run': case 'sneak': case 'retreat':
        if (this._walk(u, o.x, o.y, SPEED[o.t], dt)) done();
        break;
      case 'amove': {
        const t = u.target && this.ent(u.target), w = WEAPONS[UNITS[u.type].weapon];
        const av = u.ammo.rocket > 0 && u.atTarget && this.ent(u.atTarget);
        if (av && this.alive(av) && u.fire !== 'hold' && this.visible(u.side, av) && dist(u, av) < ROCKET.range * 0.9 && this.world.los(u.x, u.y, av.x, av.y, this.smokes)) { u.path = null; break; }
        if (t && this.alive(t) && u.fire !== 'hold' && dist(u, t) < w.range * 0.72 && (t.kind === 'inf' || u.ammo.rocket > 0) && this.time - (u.seenT || 0) < 1.5) { u.path = null; break; }
        if (this._walk(u, o.x, o.y, SPEED.amove, dt)) done();
        break;
      }
      case 'patrol':
        if (this._walk(u, o.x, o.y, SPEED.move, dt)) { [o.x, o.y, o.x0, o.y0] = [o.x0, o.y0, o.x, o.y]; u.path = null; }
        break;
      case 'follow': {
        const t = this.ent(o.id);
        if (!t || !this.alive(t)) return done();
        if (dist(u, t) > 9) { if (!o.at || this.time - o.at > 1.5 || !u.path) { o.at = this.time; o.x = t.x + (this.rand() - 0.5) * 8; o.y = t.y + (this.rand() - 0.5) * 8; u.path = null; } this._walk(u, o.x, o.y, dist(u, t) > 25 ? SPEED.run : SPEED.move, dt); }
        break;
      }
      case 'dig': u.dug = Math.min(1, u.dug + dt / 12); if (u.dug >= 1) { done(); this.say(u.side, `${u.squad}: posição cavada em ${this.quad(u.x, u.y)} (${u.name})`, u.x, u.y, 'info', 'dig' + u.side + u.squad); } break;
      case 'hold': case 'suppress': {
        if (o.t === 'suppress') {
          const w = WEAPONS[UNITS[u.type].weapon];
          if (Math.hypot(o.x - u.x, o.y - u.y) > w.range * 0.95) this._walk(u, o.x, o.y, SPEED.move, dt); else u.dir = Math.atan2(o.y - u.y, o.x - u.x);
          if (this.time - o.t0 > 45) done();
        }
        break;
      }
      case 'attack': {
        const t = this.ent(o.id);
        if (!t || !this.alive(t)) return done();
        const armored = t.kind === 'veh' && VEHICLES[t.type].armored;
        if (armored && !u.ammo.rocket) return done();
        const range = armored ? ROCKET.range : WEAPONS[UNITS[u.type].weapon].range;
        const seen = this.visible(u.side, t), d = dist(u, t);
        if (seen && d < range * 0.85 && this.world.los(u.x, u.y, t.x, t.y, this.smokes)) { u.target = t.id; u.dir = Math.atan2(t.y - u.y, t.x - u.x); u.path = null; break; }
        const last = seen ? t : this.spotted[u.side].get(t.id);
        if (!last) return done();
        if (!o.at || this.time - o.at > 2) { o.at = this.time; o.x = last.x; o.y = last.y; u.path = null; }
        if (this._walk(u, o.x, o.y, armored ? SPEED.stalk : SPEED.amove, dt)) done();
        u.stalk = armored;
        break;
      }
      case 'grenade': case 'smoke': case 'gl': {
        const range = o.t === 'gl' ? GL.range : o.t === 'grenade' ? FRAG.range : SMOKE.range, key = o.t === 'grenade' ? 'frag' : o.t;
        if (u.ammo[key] <= 0) return done();
        const d = Math.hypot(o.x - u.x, o.y - u.y);
        if (d > range) { this._walk(u, o.x, o.y, SPEED.run, dt); break; }
        u.work += dt; u.dir = Math.atan2(o.y - u.y, o.x - u.x);
        if (u.work < 0.8) break;
        u.ammo[key]--; u.firedAt = this.time;
        const err = o.t === 'gl' ? 2 + d * 0.012 : 1.5 + d * 0.06;
        const x = o.x + (this.rand() - 0.5) * err * 2, y = o.y + (this.rand() - 0.5) * err * 2;
        this.shells.push({ n: ++this.seq, kind: o.t === 'grenade' ? 'frag' : o.t, x0: u.x, y0: u.y, x, y, t0: this.time, t1: this.time + (o.t === 'gl' ? d / 75 : o.t === 'grenade' ? FRAG.fuse : 1.2), side: u.side });
        done();
        break;
      }
      case 'embark': {
        const v = this.ent(o.id);
        if (!v || v.dead || v.side !== u.side) return done();
        if (dist(u, v) > 7) { if (!o.at || this.time - o.at > 2) { o.at = this.time; u.path = null; } this._walk(u, v.x, v.y, SPEED.run, dt, v); break; }
        const def = VEHICLES[v.type];
        const seat = !v.driver ? 'driver' : !v.gunner && def.crew.includes('gunner') ? 'gunner' : v.pax.length < def.seats ? 'pax' : null;
        if (seat) {
          u.veh = v.id; u.seat = seat; u.x = v.x; u.y = v.y; u.queue = []; u.supp = 0; u.dug = 0;
          if (seat === 'pax') v.pax.push(u.id); else v[seat] = u.id;
        } else this.say(u.side, `${v.name} sem vaga para ${u.name}`, v.x, v.y, 'info', 'full' + v.id);
        done();
        break;
      }
      case 'treat': {
        const t = this.ent(o.id);
        if (!t || t.st !== 'down') { u.order = o.back || null; u.path = null; u.work = 0; return; }
        if (dist(u, t) > 3) { this._walk(u, t.x, t.y, SPEED.run, dt); u.work = 0; break; }
        u.work += dt;
        if (u.work >= 7) {
          t.st = 'ok'; t.hurt = true; t.supp = 0.2; t.order = null; t.queue = [];
          this.say(u.side, `${t.squad}: ${t.name} voltou ao combate`, t.x, t.y, 'good');
          u.order = o.back || null; u.path = null; u.work = 0;
        }
        break;
      }
      case 'build': case 'demolish': {
        const d = Math.hypot(o.x - u.x, o.y - u.y);
        if (d > 7) { this._walk(u, o.x, o.y, SPEED.move, dt); u.work = 0; break; }
        u.work += dt; u.dir = Math.atan2(o.y - u.y, o.x - u.x);
        if (o.t === 'build') {
          if (u.work < (o.kind === 'at' ? 14 : 8)) break;
          if (u.ammo.build <= 0) return done();
          u.ammo.build--;
          const a = o.face ?? (u.side ? 0 : Math.PI), half = o.kind === 'at' ? 9 : 5, px = -Math.sin(a) * half, py = Math.cos(a) * half;
          this.world.addObstacle({ id: 'b' + ++this.seq, kind: o.kind, x1: o.x - px, y1: o.y - py, x2: o.x + px, y2: o.y + py });
          this._repathAll();
          this.say(u.side, `${o.kind === 'at' ? 'Barreira anti-blindado' : 'Sacos de areia'} pronta em ${this.quad(o.x, o.y)}`, o.x, o.y, 'good');
        } else {
          if (u.work < 10) break;
          const hit = this.world.obstacles.find((b) => b.kind !== 'wreck' && segDist(o.x, o.y, b) < 9);
          if (hit) { this.world.removeObstacle(hit.id); this._repathAll(); this.say(u.side, `Obstáculo removido em ${this.quad(o.x, o.y)}`, o.x, o.y, 'good'); }
          else this.say(u.side, `Não há obstáculo para remover em ${this.quad(o.x, o.y)}`, o.x, o.y);
        }
        done();
        break;
      }
      case 'repair': {
        const v = this.ent(o.id);
        if (!v || v.dead || (v.mob && v.gun)) return done();
        if (dist(u, v) > 7) { this._walk(u, v.x, v.y, SPEED.run, dt, v); u.work = 0; break; }
        u.work += dt;
        if (u.work >= 18) {
          if (!v.mob) v.mob = true; else v.gun = true;
          this.say(u.side, `${v.name}: ${v.gun && v.mob ? 'reparado' : 'anda de novo, falta o armamento'}`, v.x, v.y, 'good');
          u.work = 0; if (v.mob && v.gun) done();
        }
        break;
      }
      default: done();
    }
  }

  _repathAll() { for (const e of [...this.units, ...this.vehicles]) { e.path = null; } }

  /** anda até o destino; devolve true quando chega (ou não há como chegar) */
  _walk(u, x, y, speed, dt, ignore) {
    if (Math.hypot(x - u.x, y - u.y) < 2) return true;
    if (!u.path) {
      if (this._paths >= 7) return false;                 // espalha o custo dos caminhos entre os ciclos
      this._paths++;
      u.path = this.world.findPath(u.x, u.y, x, y, false); u.pi = 0;
      if (!u.path.length) return true;
    }
    const d = UNITS[u.type], run = speed >= 4;
    let v = speed * (d.slow || 1) * (d.fast || 1) * this.world.infSpeed(u.x, u.y) * (u.hurt ? 0.75 : 1) * (1 - u.supp * (run ? 0.25 : 0.55));
    let left = v * dt;
    while (left > 0) {
      const p = u.path[u.pi]; if (!p) { u.path = null; return true; }
      const dx = p[0] - u.x, dy = p[1] - u.y, len = Math.hypot(dx, dy);
      if (len <= left) { u.x = p[0]; u.y = p[1]; left -= len; u.pi++; if (u.pi >= u.path.length) { u.path = null; u.moving = true; return true; } }
      else { u.x += (dx / len) * left; u.y += (dy / len) * left; u.dir = Math.atan2(dy, dx); left = 0; }
    }
    u.moving = true;
    return false;
  }

  _separate() {
    const cell = new Map(), key = (x, y) => (((x / 3) | 0) << 12) | ((y / 3) | 0);
    for (const u of this.units) {
      if (u.st !== 'ok' || u.veh) continue;
      const k = key(u.x, u.y), other = cell.get(k);
      if (other && !u.moving && Math.hypot(u.x - other.x, u.y - other.y) < 2.6) {
        const a = (parseInt(u.id.slice(1), 10) * 2.399) % (Math.PI * 2), nx = u.x + Math.cos(a) * 1.2, ny = u.y + Math.sin(a) * 1.2;
        if (this.world.passable(this.world.idx(nx, ny), false)) { u.x = nx; u.y = ny; }
      } else cell.set(k, u);
    }
  }

  // ---------- visão ----------
  _visFactor(e) {
    if (e.kind === 'veh') return 1.45 * Math.sqrt(this.world.conceal(e.x, e.y)) * (this.time - e.firedAt < 3 ? 1.6 : 1) * (e.moving ? 1.15 : 1);
    const pose = e.pose === 'prone' ? 0.55 : e.pose === 'crouch' ? 0.8 : 1;
    const fired = this.time - e.firedAt < 2.5 ? 1.9 : 1;
    return pose * (e.moving ? 1.2 : 1) * fired * this.world.conceal(e.x, e.y) * (UNITS[e.type].stealth || 1) * (e.stalk ? 0.6 : 1) * (e.dug > 0.5 ? 0.75 : 1);
  }
  _spot() {
    const obs = [[], []];
    const high = (p) => (this.world.high[this.world.idx(p.x, p.y)] ? 1.15 : 1);
    for (const u of this.units) if (u.st === 'ok' && !u.veh) obs[u.side].push({ x: u.x, y: u.y, r: UNITS[u.type].spot * high(u), squad: u.squad });
    for (const v of this.vehicles) if (this.crewed(v)) obs[v.side].push({ x: v.x, y: v.y, r: VEHICLES[v.type].spot, squad: v.squad });
    const targets = [...this.units.filter((u) => u.st === 'ok' && !u.veh), ...this.vehicles.filter((v) => !v.dead)];
    for (const e of targets) {
      const side = 1 - e.side, known = this.spotted[side].get(e.id), fresh = known && this.time - known.t < 1.5;
      const f = this._visFactor(e) * (fresh ? 1.2 : 1);
      const near = [];
      for (const o of obs[side]) {
        const d = Math.hypot(o.x - e.x, o.y - e.y);
        if (d < 16 || d < Math.min(650, o.r * f)) near.push([d, o]);
      }
      near.sort((a, b) => a[0] - b[0]);
      let seen = null;
      for (let i = 0; i < near.length && i < 9; i++) if (this.world.los(near[i][1].x, near[i][1].y, e.x, e.y, this.smokes)) { seen = near[i][1]; break; }
      if (!seen) continue;
      if (!known || this.time - known.t > 12) {
        const what = e.kind === 'veh' ? (VEHICLES[e.type].armored ? 'Blindado inimigo' : 'Veículo inimigo') : 'Infantaria inimiga';
        this.say(side, `${seen.squad}: contato! ${what} em ${this.quad(e.x, e.y)}`, e.x, e.y, e.kind === 'veh' ? 'warn' : 'contact', (e.kind === 'veh' ? 'cv' : 'ci') + side + seen.squad, e.kind === 'veh' ? 12 : 30);
      }
      this.spotted[side].set(e.id, { t: this.time, x: e.x, y: e.y, kind: e.kind });
    }
    for (const m of this.spotted) for (const [id, s] of m) { const e = this.ent(id); if (this.time - s.t > 15 || !e || (e.kind === 'veh' ? e.dead : e.st !== 'ok' || e.veh)) m.delete(id); }
  }

  /** melhor alvo para quem está em (x,y); armor: 'only' = só blindados, 'no' = ignora blindados */
  _pick(side, x, y, range, armor, prefer) {
    const list = [];
    for (const [id, s] of this.spotted[side]) {
      if (this.opt.fog && this.time - s.t > 1.2) continue;
      const e = this.ent(id); if (!e || !this.alive(e) || (e.kind === 'inf' && e.veh)) continue;
      const arm = e.kind === 'veh' && VEHICLES[e.type].armored;
      if ((armor === 'only' && !arm) || (armor === 'no' && arm)) continue;
      const d = Math.hypot(e.x - x, e.y - y); if (d > range) continue;
      list.push([d * (prefer ? prefer(e) : 1), e]);
    }
    if (!this.opt.fog) for (const e of [...this.units, ...this.vehicles]) {
      if (e.side === side || !this.alive(e) || (e.kind === 'inf' && e.veh) || this.spotted[side].has(e.id)) continue;
      const arm = e.kind === 'veh' && VEHICLES[e.type].armored, d = Math.hypot(e.x - x, e.y - y);
      if (d <= range && !((armor === 'only' && !arm) || (armor === 'no' && arm))) list.push([d, e]);
    }
    list.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < list.length && i < 5; i++) if (this.world.los(x, y, list[i][1].x, list[i][1].y, this.smokes)) return list[i][1];
    return null;
  }

  _mayFire(e, explicit) {
    if (explicit) return true;
    if (e.fire === 'hold' || e.fire === 'ambush') return false;
    if (e.fire === 'return') return this.time - e.shotAt < 7;
    return true;
  }

  _fireInf(u, dt) {
    const o = u.order, t = o?.t;
    if (t === 'run' || t === 'retreat' || t === 'treat' || t === 'build' || t === 'demolish' || t === 'repair') return;
    const d = UNITS[u.type], w = WEAPONS[d.weapon];
    // emboscada: segura o fogo até o inimigo chegar perto, e então o esquadrão abre junto
    if (u.fire === 'ambush') {
      if (this.time < u.retarget) return;
      u.retarget = this.time + 0.4;
      const near = this._pick(u.side, u.x, u.y, 85);
      if (!near && this.time - u.shotAt > 2) return;
      for (const m of this.units) if (m.side === u.side && m.squad === u.squad && m.fire === 'ambush') { m.fire = 'free'; m.retarget = 0; }
      this.say(u.side, `${u.squad}: abrindo fogo da emboscada em ${this.quad(u.x, u.y)}`, u.x, u.y, 'warn', 'amb' + u.side + u.squad);
    }
    const explicit = t === 'attack' || t === 'suppress';
    const may = this._mayFire(u, explicit) && !(t === 'sneak' && this.time - u.shotAt > 5);
    if (!may && u.fire !== 'ambush') { u.aimAt = null; return; }
    // anti-tanque: blindado tem prioridade
    if (u.ammo.rocket > 0) {
      let v = t === 'attack' ? this.ent(o.id) : null;
      if (!(v && v.kind === 'veh' && this.alive(v))) v = this.time >= (u.atScan || 0) ? null : this.ent(u.atTarget);
      if (this.time >= (u.atScan || 0)) {
        u.atScan = this.time + 0.6;
        v = v && v.kind === 'veh' && this.alive(v) ? v : this._pick(u.side, u.x, u.y, ROCKET.range, 'only') || this._pick(u.side, u.x, u.y, 220, null, (e) => (e.kind === 'veh' ? 1 : 1e6));
        if (v && v.kind !== 'veh') v = null;
        u.atTarget = v?.id || null;
      }
      if (!u.moving && v && this.alive(v) && this.visible(u.side, v) && dist(u, v) <= ROCKET.range && this.world.los(u.x, u.y, v.x, v.y, this.smokes)) {
        u.dir = Math.atan2(v.y - u.y, v.x - u.x);
        if (u.cd > 0) return;
        if (u.aimAt !== v.id) { u.aimAt = v.id; u.aim = ROCKET.aim * (1 + u.supp); }
        u.aim -= dt;
        if (u.aim <= 0) this._rocket(u, v);
        return;
      }
    }
    if (u.moving && (w.deploy || t === 'sneak')) return;
    if (t === 'suppress') {
      if (u.cd <= 0 && Math.hypot(o.x - u.x, o.y - u.y) <= w.range && this.world.los(u.x, u.y, o.x, o.y, this.smokes)) this._area(u, w, o.x, o.y);
      return;
    }
    // escolhe alvo
    if (this.time >= u.retarget) {
      u.retarget = this.time + 0.5 + this.rand() * 0.3;
      const forced = t === 'attack' && this.ent(o.id);
      const e = forced && this.alive(forced) && this.visible(u.side, forced) && dist(u, forced) <= w.range && this.world.los(u.x, u.y, forced.x, forced.y, this.smokes)
        ? forced : this._pick(u.side, u.x, u.y, w.range, 'no');
      u.target = e?.id || null; if (e) u.seenT = this.time;
    }
    const e = u.target && this.ent(u.target);
    if (!e || !this.alive(e) || (e.kind === 'inf' && e.veh)) { u.aimAt = null; return; }
    if (e.kind === 'veh' && VEHICLES[e.type].armored) return;
    const range = dist(u, e); if (range > w.range) return;
    if (!u.moving) u.dir = Math.atan2(e.y - u.y, e.x - u.x);
    if (u.aimAt !== e.id) { u.aimAt = e.id; u.aim = (w.aim || 0.5) * (1 + u.supp) + this.rand() * 0.4; }
    if (u.aim > 0) { u.aim -= dt; return; }
    // granadeiro usa o lança-granadas contra grupos ou quem está em construção
    if (u.ammo.gl > 0 && u.glcd <= 0 && !u.moving && range > 25 && range <= GL.range && (this.world.typeAt(e.x, e.y) === T.BUILD || this._group(e, 9) >= 3)) {
      u.ammo.gl--; u.glcd = GL.cd; u.firedAt = this.time;
      const err = 2 + range * 0.015;
      this.shells.push({ n: ++this.seq, kind: 'gl', x0: u.x, y0: u.y, x: e.x + (this.rand() - 0.5) * err * 2, y: e.y + (this.rand() - 0.5) * err * 2, t0: this.time, t1: this.time + range / 75, side: u.side });
      u.cd = 1.5; return;
    }
    if (u.cd > 0) return;
    if (u.supp > 0.88 && d.weapon !== 'mg') return;
    u.cd = w.cd * (0.85 + this.rand() * 0.3) * (1 + u.supp * 0.5);
    this._shot(u, w, e, range);
  }

  _group(e, r) { let n = 0; for (const u of this.units) if (u.side === e.side && u.st === 'ok' && !u.veh && Math.hypot(u.x - e.x, u.y - e.y) < r) n++; return n; }

  _hitChance(w, range) { const k = clamp(range / w.range, 0, 1); return w.p0 + (w.p1 - w.p0) * Math.pow(k, 0.7); }

  _shot(u, w, e, range) {
    u.firedAt = this.time; this.stats[u.side].shots++;
    let p = this._hitChance(w, range) * (u.moving ? 0.35 : 1) * (1 - 0.7 * u.supp) * (u.hurt ? 0.75 : 1);
    const hx = e.x + (this.rand() - 0.5) * 3, hy = e.y + (this.rand() - 0.5) * 3;
    this.addFx({ k: 'tracer', x1: u.x, y1: u.y, x2: hx, y2: hy, side: u.side, w: w.shots });
    if (e.kind === 'veh') { e.shotAt = this.time; if (this.rand() < p * 1.6) this._damageSoft(e, w === WEAPONS.mg ? 12 : 7); return; }
    p *= this.world.cover(e.x, e.y) * (e.pose === 'prone' ? 0.55 : e.pose === 'crouch' ? 0.8 : 1) * (e.moving ? 0.85 : 1) * (e.dug > 0.5 ? 0.55 : 1);
    this._suppress(e, w.supp);
    if (this.rand() < p) this._casualty(e, w.kill, u);
  }
  _area(u, w, x, y) {
    u.cd = w.cd * (0.9 + this.rand() * 0.25); u.firedAt = this.time; this.stats[u.side].shots++;
    const px = x + (this.rand() - 0.5) * 16, py = y + (this.rand() - 0.5) * 16;
    this.addFx({ k: 'tracer', x1: u.x, y1: u.y, x2: px, y2: py, side: u.side, w: w.shots });
    const base = this._hitChance(w, Math.hypot(x - u.x, y - u.y)) * 0.2;
    for (const e of this.units) {
      if (e.side === u.side || e.st !== 'ok' || e.veh) continue;
      const d = Math.hypot(e.x - px, e.y - py); if (d > 12) continue;
      this._suppress(e, w.supp * 1.25);
      if (d < 6 && this.rand() < base * this.world.cover(e.x, e.y) * (e.pose === 'prone' ? 0.55 : 1)) this._casualty(e, w.kill, u);
    }
  }
  _suppress(e, amount) {
    e.shotAt = this.time; e.supp = Math.min(1, e.supp + amount);
    for (const m of this.units) if (m !== e && m.side === e.side && m.st === 'ok' && !m.veh && Math.abs(m.x - e.x) < 7 && Math.abs(m.y - e.y) < 7) { m.supp = Math.min(1, m.supp + amount * 0.4); m.shotAt = this.time; }
    if (e.supp > 0.85) this.say(e.side, `${e.squad}: sob fogo pesado em ${this.quad(e.x, e.y)}`, e.x, e.y, 'warn', 'pin' + e.side + e.squad, 35);
  }

  _casualty(e, killFrac) {
    if (e.st !== 'ok') return;
    if (e.hurt || this.rand() < killFrac) this._die(e); else this._down(e);
  }
  _leaveVehicle(u) {
    if (!u.veh) return;
    const v = this.ent(u.veh);
    if (v.driver === u.id) v.driver = null; if (v.gunner === u.id) v.gunner = null;
    v.pax = v.pax.filter((id) => id !== u.id);
    const a = this.rand() * Math.PI * 2, p = this.world.nearestPassable(v.x + Math.cos(a) * 5, v.y + Math.sin(a) * 5, false) || [v.x, v.y];
    u.veh = null; u.seat = null; u.x = p[0]; u.y = p[1];
  }
  _down(u) {
    this._leaveVehicle(u);
    u.st = 'down'; u.downAt = this.time; u.order = null; u.queue = []; u.path = null; u.supp = 0; u.moving = false; u.dug = 0; u.pose = 'prone';
    this.stats[u.side].wounded++;
    this.say(u.side, `${u.squad}: ferido em ${this.quad(u.x, u.y)} (${u.name})`, u.x, u.y, 'bad', 'down' + u.side + u.squad, 8);
    this.addFx({ k: 'down', x: u.x, y: u.y, side: u.side });
  }
  _die(u, bled) {
    if (u.st === 'dead') return;
    this._leaveVehicle(u);
    u.st = 'dead'; u.order = null; u.queue = []; u.path = null; u.moving = false;
    this.stats[u.side].dead++; this.tickets[u.side] -= 1;
    const key = UNITS[u.type].aura || ['at', 'radio', 'medic', 'mg'].includes(u.type);
    this.say(u.side, `${u.squad}: baixa em ${this.quad(u.x, u.y)} (${u.name}${bled ? ', sem socorro' : ''})`, u.x, u.y, 'bad', key ? null : 'dead' + u.side + u.squad, 8);
    this.addFx({ k: 'kill', x: u.x, y: u.y, side: u.side });
  }

  // ---------- anti-tanque ----------
  _rocket(u, v) {
    u.ammo.rocket--; u.cd = ROCKET.cd; u.aimAt = null; u.firedAt = this.time; this.stats[u.side].shots++;
    const d = dist(u, v);
    const p = clamp(0.93 - 0.5 * (d / ROCKET.range), 0.35, 0.93) * (1 - 0.5 * u.supp) * (u.hurt ? 0.85 : 1);
    this.shells.push({ n: ++this.seq, kind: 'rocket', x0: u.x, y0: u.y, x: v.x, y: v.y, t0: this.time, t1: this.time + d / ROCKET.speed, side: u.side, target: v.id, p, by: u.id });
    this.say(u.side, `${u.squad}: AT disparou no blindado em ${this.quad(v.x, v.y)}`, v.x, v.y, 'info', 'fire' + u.id, 5);
    if (u.ammo.rocket === 0) this.say(u.side, `${u.squad}: AT sem foguetes`, u.x, u.y, 'warn');
  }
  _rocketHit(s) {
    const v = this.ent(s.target); if (!v || v.dead) return this._blast(s.x, s.y, 4, 0.3, s.side);
    v.shotAt = this.time;
    const name = `${VEHICLES[v.type].name} ${SIDES[v.side].name}`, q = this.quad(v.x, v.y), both = (atk, def, kind) => { this.say(s.side, atk, v.x, v.y, kind); this.say(v.side, def, v.x, v.y, kind === 'good' ? 'bad' : 'warn'); };
    if (this.rand() > s.p * (v.moving ? 0.72 : 1)) {                     // 1ª rolagem: acerto
      const x = v.x + (this.rand() - 0.5) * 16, y = v.y + (this.rand() - 0.5) * 16;
      this._blast(x, y, 4, 0.35, s.side);
      return both(`AT errou o ${name} em ${q}`, `Foguete passou perto do nosso ${VEHICLES[v.type].name} em ${q}`, 'info');
    }
    this.addFx({ k: 'boom', x: v.x, y: v.y, r: 5 });
    if (!VEHICLES[v.type].armored) return this._destroy(v, s.side, 'atingido por foguete');
    const a = Math.abs(angDiff(v.hull, Math.atan2(s.y0 - v.y, s.x0 - v.x)));          // de onde veio em relação à frente
    const side = a < Math.PI / 4 ? 'frente' : a > (3 * Math.PI) / 4 ? 'traseira' : 'lateral';
    const pen = { frente: 0.8, lateral: 0.9, traseira: 0.97 }[side];
    if (this.rand() > pen) return both(`AT acertou a ${side} do ${name}, mas a blindagem segurou`, `Impacto na ${side} do nosso ${VEHICLES[v.type].name}: a blindagem segurou`, 'info');
    // 2ª rolagem: o que foi atingido
    const ammoW = 13 + (side === 'traseira' ? 12 : side === 'lateral' ? 5 : 0);
    const table = [['mob', 26], ['gun', 16], ['driver', 15], ['gunner', 15], ['ammo', ammoW], ['none', 14]];
    let r = this.rand() * table.reduce((n, [, w]) => n + w, 0), part = 'none';
    for (const [k, w] of table) { r -= w; if (r <= 0) { part = k; break; } }
    let what;
    if (v.type === 'apc' && v.pax.length && this.rand() < 0.35) { const p = this.ent(v.pax[(this.rand() * v.pax.length) | 0]); this._casualty(p, 0.5); }
    if (part === 'mob') { if (!v.mob) part = 'ammo'; else { v.mob = false; v.path = null; what = 'esteira e motor destruídos (não anda)'; } }
    if (part === 'gun') { if (!v.gun) part = 'ammo'; else { v.gun = false; what = 'armamento da torre destruído'; } }
    if (part === 'driver' || part === 'gunner') {
      const id = v[part] || v.driver || v.gunner || v.pax[0], c = id && this.ent(id);
      if (c) { const dead = this.rand() < 0.55; if (dead) this._die(c); else this._down(c); what = `tripulação atingida: ${part === 'driver' ? 'motorista' : 'atirador'} ${dead ? 'morto' : 'ferido'}`; }
      else what = 'compartimento da tripulação atingido, estava vazio';
    }
    if (part === 'ammo') return this._destroy(v, s.side, 'paiol atingido');
    if (part === 'none') what = 'perfurou, mas não pegou nada vital';
    both(`AT acertou o ${name} (${side}): ${what}`, `Nosso ${VEHICLES[v.type].name} foi perfurado (${side}): ${what}`, 'good');
  }
  _damageSoft(v, dmg) {
    if (v.dead || VEHICLES[v.type].armored) return;
    v.hp -= dmg;
    if (v.hp <= 0) this._destroy(v, 1 - v.side, 'destruído');
  }
  _destroy(v, by, why) {
    if (v.dead) return;
    v.dead = true; v.mob = false; v.gun = false; v.order = null; v.path = null; v.moving = false;
    for (const id of [v.driver, v.gunner, ...v.pax].filter(Boolean)) {
      const u = this.ent(id), r = this.rand(); this._leaveVehicle(u);
      if (r < 0.5) this._die(u); else if (r < 0.75) this._down(u); else { u.hurt = true; u.supp = 0.8; u.shotAt = this.time; }
    }
    this.world.addObstacle({ id: 'w' + v.id, kind: 'wreck', x1: v.x - Math.cos(v.hull) * 2, y1: v.y - Math.sin(v.hull) * 2, x2: v.x + Math.cos(v.hull) * 2, y2: v.y + Math.sin(v.hull) * 2 });
    this._repathAll();
    this.stats[v.side].vehicles++; this.tickets[v.side] -= 5;
    const name = VEHICLES[v.type].name;
    this.say(by, `${name} inimigo destruído em ${this.quad(v.x, v.y)}: ${why}`, v.x, v.y, 'good');
    this.say(v.side, `Perdemos um ${name} em ${this.quad(v.x, v.y)}: ${why}`, v.x, v.y, 'bad');
    this.addFx({ k: 'boom', x: v.x, y: v.y, r: 11 });
  }

  // ---------- veículos ----------
  _vehicle(v, dt) {
    if (v.dead) return;
    if (v.cd > 0) v.cd -= dt;
    if (v.coaxcd > 0) v.coaxcd -= dt;
    v.moving = false;
    const def = VEHICLES[v.type];
    if (!v.order && v.queue.length) { v.order = v.queue.shift(); v.path = null; }
    const o = v.order;
    if (o) {
      const done = () => { v.order = null; v.path = null; };
      if (MOVES.includes(o.t) || o.t === 'patrol' || o.t === 'follow') {
        let x = o.x, y = o.y, go = true;
        if (o.t === 'follow') {
          const t = this.ent(o.id);
          if (!t || !this.alive(t)) { done(); go = false; }
          else if (dist(v, t) < 18) go = false;
          else { if (!o.at || this.time - o.at > 2) { o.at = this.time; o.x = t.x; o.y = t.y; v.path = null; } x = o.x; y = o.y; }
        }
        if (o.t === 'amove' && v.target && this.alive(this.ent(v.target)) && v.fire !== 'hold' && dist(v, this.ent(v.target)) < 260 && this.time - (v.seenT || 0) < 1.5) go = false;
        if (go && this._drive(v, x, y, dt, o.t === 'sneak' ? 0.5 : 1)) {
          if (o.t === 'patrol') { [o.x, o.y, o.x0, o.y0] = [o.x0, o.y0, o.x, o.y]; v.path = null; } else if (o.t !== 'follow') done();
        }
      } else if (o.t === 'attack') {
        const t = this.ent(o.id);
        if (!t || !this.alive(t)) done();
        else if (!(this.visible(v.side, t) && dist(v, t) < 300 && this.world.los(v.x, v.y, t.x, t.y, this.smokes))) {
          const last = this.spotted[v.side].get(t.id) || t;
          if (!o.at || this.time - o.at > 3) { o.at = this.time; o.x = last.x; o.y = last.y; v.path = null; }
          this._drive(v, o.x, o.y, dt, 1);
        }
      } else if (o.t === 'suppress' || o.t === 'cannon') {
        if (Math.hypot(o.x - v.x, o.y - v.y) > (def.cannon?.range || 360)) this._drive(v, o.x, o.y, dt, 1);
        if (o.t === 'suppress' && this.time - o.t0 > 45) done();
      } else if (o.t !== 'hold') done();
    }
    this._fireVeh(v, dt);
  }
  _drive(v, x, y, dt, k) {
    if (!v.driver || !v.mob) return false;
    if (Math.hypot(x - v.x, y - v.y) < 3) return true;
    if (!v.path) {
      if (this._paths >= 7) return false;
      this._paths++;
      v.path = this.world.findPath(v.x, v.y, x, y, true); v.pi = 0;
      if (!v.path.length) { this.say(v.side, `${v.name}: não há caminho até lá`, v.x, v.y, 'warn', 'np' + v.id, 10); return true; }
    }
    const def = VEHICLES[v.type], p = v.path[v.pi];
    if (!p) { v.path = null; return true; }
    const want = Math.atan2(p[1] - v.y, p[0] - v.x);
    v.hull = turnTo(v.hull, want, ((def.turn * Math.PI) / 180) * dt * 1.6);
    if (Math.abs(angDiff(v.hull, want)) > 0.6) return false;               // manobra antes de andar
    let left = this.world.vehSpeed(v.x, v.y, def) * k * dt;
    const len = Math.hypot(p[0] - v.x, p[1] - v.y);
    if (len <= Math.max(left, 1)) { v.x = p[0]; v.y = p[1]; v.pi++; if (v.pi >= v.path.length) { v.path = null; v.moving = true; return true; } }
    else { v.x += ((p[0] - v.x) / len) * left; v.y += ((p[1] - v.y) / len) * left; }
    v.moving = true;
    return false;
  }
  _fireVeh(v, dt) {
    const def = VEHICLES[v.type], o = v.order;
    if (!v.gunner || !v.gun) { v.turret = turnTo(v.turret, v.hull, dt); return; }
    const area = o && (o.t === 'suppress' || o.t === 'cannon') ? o : null;
    if (v.fire === 'ambush' && (this._pick(v.side, v.x, v.y, 110) || this.time - v.shotAt < 2)) v.fire = 'free';
    if (!area && this.time >= v.retarget) {
      v.retarget = this.time + 0.7;
      const may = this._mayFire(v, o?.t === 'attack');
      let e = null;
      if (may) {
        const forced = o?.t === 'attack' && this.ent(o.id);
        if (forced && this.alive(forced) && this.visible(v.side, forced) && !(forced.kind === 'veh' && VEHICLES[forced.type].armored) && this.world.los(v.x, v.y, forced.x, forced.y, this.smokes)) e = forced;
        else e = this._pick(v.side, v.x, v.y, def.cannon?.range || 360, 'no', (t) => (t.type === 'at' ? 0.4 : t.kind === 'veh' ? 0.6 : 1));
      }
      v.target = e?.id || null; if (e) v.seenT = this.time;
    }
    const e = !area && v.target && this.ent(v.target);
    const aim = area ? area : e && this.alive(e) ? e : null;
    if (!aim) { v.turret = turnTo(v.turret, v.moving ? v.hull : v.turret, dt); return; }
    const want = Math.atan2(aim.y - v.y, aim.x - v.x), d = Math.hypot(aim.x - v.x, aim.y - v.y);
    v.turret = turnTo(v.turret, want, dt * 1.2);
    if (Math.abs(angDiff(v.turret, want)) > 0.12 || !this.world.los(v.x, v.y, aim.x, aim.y, this.smokes)) return;
    const c = def.cannon;
    if (c && d <= c.range && d > 12 && v.cd <= 0 && (area || this._group(e, 10) >= 1 || (e.kind === 'inf' && this.world.typeAt(e.x, e.y) === T.BUILD) || e.kind === 'veh')) {
      v.cd = c.cd * (0.9 + this.rand() * 0.2); v.firedAt = this.time; this.stats[v.side].shots++;
      if (o?.t === 'cannon' && (o.n = (o.n || 0) + 1) >= 4) v.order = null;
      const err = 1.5 + d * (v.moving ? 0.04 : 0.014), x = aim.x + (this.rand() - 0.5) * err * 2, y = aim.y + (this.rand() - 0.5) * err * 2;
      this.shells.push({ n: ++this.seq, kind: 'auto', x0: v.x, y0: v.y, x, y, t0: this.time, t1: this.time + d / c.speed, side: v.side, r: c.blast, lethal: c.lethal });
    }
    if (def.coax && v.coaxcd <= 0 && d <= WEAPONS.coax.range) {
      const w = WEAPONS.coax;
      v.coaxcd = w.cd * (0.9 + this.rand() * 0.3); v.firedAt = this.time;
      if (area) this._area({ side: v.side, x: v.x, y: v.y, cd: 0 }, w, aim.x, aim.y);
      else this._shot({ side: v.side, x: v.x, y: v.y, moving: false, supp: 0, hurt: false }, w, e, d);
      if (v.moving) v.coaxcd *= 1.6;
    }
  }

  // ---------- projéteis e apoio ----------
  _shells() {
    if (!this.shells.length) return;
    const due = this.shells.filter((s) => s.t1 <= this.time);
    if (!due.length) return;
    this.shells = this.shells.filter((s) => s.t1 > this.time);
    for (const s of due) {
      if (s.kind === 'rocket') this._rocketHit(s);
      else if (s.kind === 'smoke' || s.kind === 'asmoke') this.smokes.push({ n: ++this.seq, x: s.x, y: s.y, r: s.kind === 'smoke' ? SMOKE.radius : 18, t0: this.time, t1: this.time + (s.kind === 'smoke' ? SMOKE.dur : 40) });
      else if (s.kind === 'frag') this._blast(s.x, s.y, FRAG.blast, FRAG.lethal, s.side);
      else if (s.kind === 'gl') this._blast(s.x, s.y, GL.blast, GL.lethal, s.side);
      else if (s.kind === 'arty') this._blast(s.x, s.y, 12, 0.55, s.side);
      else if (s.kind === 'air') this._blast(s.x, s.y, 8, 0.6, s.side);
      else this._blast(s.x, s.y, s.r, s.lethal, s.side);
    }
  }
  _blast(x, y, r, lethal) {
    this.addFx({ k: 'boom', x, y, r });
    for (const u of this.units) {
      if (u.st !== 'ok' || u.veh) continue;
      const d = Math.hypot(u.x - x, u.y - y); if (d > r * 2.2) continue;
      if (d <= r && this.world.los(x, y, u.x, u.y)) {
        const p = lethal * (1 - 0.65 * (d / r)) * Math.pow(this.world.cover(u.x, u.y), 0.8) * (u.pose === 'prone' ? 0.7 : 1) * (u.dug > 0.5 ? 0.6 : 1);
        if (this.rand() < p) { this._casualty(u, 0.5); continue; }
        u.supp = Math.min(1, u.supp + 0.5); u.shotAt = this.time;
      } else { u.supp = Math.min(1, u.supp + 0.22); u.shotAt = this.time; }
    }
    for (const v of this.vehicles) if (!v.dead && !VEHICLES[v.type].armored) { const d = Math.hypot(v.x - x, v.y - y); if (d <= r + 2) this._damageSoft(v, 90 * lethal * (1 - 0.5 * (d / (r + 2)))); }
  }

  /** chama apoio de fogo; devolve null se deu certo ou o motivo */
  callSupport(side, kind, x, y) {
    const def = SUPPORT[kind], s = this.support[side][kind];
    if (!def || !s) return 'Apoio desconhecido';
    const radio = this.units.find((u) => u.side === side && u.st === 'ok' && UNITS[u.type].radio);
    if (!radio) return 'Ninguém com rádio: o apoio precisa de um operador de rádio ou do comandante';
    if (s.left <= 0) return `${def.name}: sem mais pedidos`;
    if (this.time < s.ready) return `${def.name}: disponível em ${Math.ceil(s.ready - this.time)} s`;
    s.left--; s.ready = this.time + def.cd;
    const t = this.time + def.delay;
    if (kind === 'arty') for (let i = 0; i < 7; i++) { const a = this.rand() * 7, r = Math.sqrt(this.rand()) * 32; this._incoming('arty', side, x + Math.cos(a) * r, y + Math.sin(a) * r, t + i * 1.3); }
    else if (kind === 'asmoke') for (let i = -2; i <= 2; i++) this._incoming('asmoke', side, x + (this.rand() - 0.5) * 8, y + i * 17, t + Math.abs(i) * 0.4);
    else for (let i = -3; i <= 3; i++) this._incoming('air', side, x + (side ? 1 : -1) * i * 10, y + (this.rand() - 0.5) * 9, t + (i + 3) * 0.15);
    this.say(side, `${radio.squad}: ${def.name} a caminho de ${this.quad(x, y)}, chega em ${def.delay} s`, x, y, 'good');
    this.addFx({ k: 'call', x, y, side, kind });
    return null;
  }
  _incoming(kind, side, x, y, t1) { this.shells.push({ n: ++this.seq, kind, x0: x, y0: y - 60, x, y, t0: t1 - 1.2, t1, side }); }

  // ---------- ordens do jogador ----------
  /** ids = unidades/veículos do lado; c = {t, x, y, id, mode, formation, queue, kind}. Devolve um aviso ou null. */
  command(side, ids, c) {
    if (this.over) return null;
    if (c.t === 'support') return this.callSupport(side, c.kind, c.x, c.y);
    const list = ids.map((id) => this.ent(id)).filter((e) => e && e.side === side && (e.kind === 'veh' ? !e.dead : e.st === 'ok'));
    const inf = list.filter((e) => e.kind === 'inf' && !e.veh), veh = list.filter((e) => e.kind === 'veh');
    if (!list.length) return 'Selecione tropas primeiro';
    const set = (e, order) => {
      if (c.queue && e.order) { if (e.queue.length < 8) e.queue.push(order); return; }
      e.order = order; e.queue = []; e.path = null; e.work = 0;
    };
    const pt = () => ({ x: clamp(c.x, 2, this.world.w - 2), y: clamp(c.y, 2, this.world.h - 2) });
    const nearest = (arr, x, y) => arr.slice().sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    switch (c.t) {
      case 'move': case 'amove': case 'run': case 'sneak': case 'retreat': case 'patrol': {
        const movers = [...veh, ...inf];
        const slots = formationSlots(movers, pt().x, pt().y, c.formation || 'auto', side);
        movers.forEach((e, i) => {
          const q = this.world.nearestPassable(slots[i][0], slots[i][1], e.kind === 'veh') || [pt().x, pt().y];
          set(e, c.t === 'patrol' ? { t: 'patrol', x: q[0], y: q[1], x0: e.x, y0: e.y } : { t: c.t, x: q[0], y: q[1] });
        });
        const stuck = veh.find((v) => !v.mob || !v.driver);
        return stuck ? `${stuck.name} não pode andar (${!stuck.mob ? 'danificado' : 'sem motorista'})` : null;
      }
      case 'stop': for (const e of [...inf, ...veh]) { e.order = null; e.queue = []; e.path = null; } return null;
      case 'hold': for (const e of [...inf, ...veh]) set(e, { t: 'hold' }); return null;
      case 'dig': inf.forEach((u) => set(u, { t: 'dig' })); return inf.length ? null : 'Só a infantaria cava posição';
      case 'watch':
        for (const u of inf) { set(u, { t: 'hold' }); u.dir = Math.atan2(c.y - u.y, c.x - u.x); }
        for (const v of veh) { set(v, { t: 'hold' }); v.turret = Math.atan2(c.y - v.y, c.x - v.x); }
        return null;
      case 'follow': {
        const t = this.ent(c.id); if (!t || t.side !== side) return 'Toque em uma tropa sua para seguir';
        for (const e of [...inf, ...veh]) if (e !== t) set(e, { t: 'follow', id: t.id });
        return null;
      }
      case 'attack': {
        const t = this.ent(c.id); if (!t || t.side === side || !this.alive(t)) return 'Toque em um inimigo visível';
        const armored = t.kind === 'veh' && VEHICLES[t.type].armored;
        const who = armored ? inf.filter((u) => u.ammo.rocket > 0) : [...inf, ...veh];
        if (armored && !who.length) return 'Só AT com foguete danifica blindado';
        for (const e of who) set(e, { t: 'attack', id: t.id });
        return null;
      }
      case 'suppress': case 'cannon':
        if (c.t === 'suppress') inf.forEach((u) => set(u, { t: 'suppress', ...pt(), t0: this.time }));
        veh.forEach((v) => set(v, { t: c.t, ...pt(), t0: this.time }));
        return c.t === 'cannon' && !veh.length ? 'Selecione um blindado' : null;
      case 'fire': for (const e of list) e.fire = c.mode; for (const v of veh) for (const id of [v.driver, v.gunner, ...v.pax].filter(Boolean)) this.ent(id).fire = c.mode; return null;
      case 'stance': for (const u of inf) u.stance = c.mode; return null;
      case 'grenade': case 'gl': case 'smoke': {
        const key = c.t === 'grenade' ? 'frag' : c.t;
        if (c.t === 'smoke' && !inf.some((u) => u.ammo.smoke > 0) && veh.length) {
          const v = veh.find((x) => x.smoke > 0); if (!v) return 'Sem fumaça';
          v.smoke--; for (let k = 0; k < 4; k++) this.smokes.push({ n: ++this.seq, x: v.x + Math.cos(k * 1.57) * 11, y: v.y + Math.sin(k * 1.57) * 11, r: 9, t0: this.time, t1: this.time + 22 });
          return null;
        }
        const ready = inf.filter((u) => u.ammo[key] > 0 && !(u.order && u.order.t === key) && !(u.order && u.order.t === c.t));
        const who = nearest(ready, c.x, c.y);
        if (!who) return c.t === 'gl' ? 'Nenhum granadeiro com munição na seleção' : c.t === 'grenade' ? 'Ninguém com granada na seleção' : 'Ninguém com fumaça na seleção';
        set(who, { t: c.t, ...pt() });
        return null;
      }
      case 'embark': {
        const v = this.ent(c.id); if (!v || v.kind !== 'veh' || v.side !== side || v.dead) return 'Toque em um veículo seu';
        const def = VEHICLES[v.type], free = def.seats - v.pax.length + (v.driver ? 0 : 1) + (def.crew.includes('gunner') && !v.gunner ? 1 : 0);
        if (free <= 0) return 'Veículo cheio';
        nearestN(inf, v.x, v.y, free).forEach((u) => set(u, { t: 'embark', id: v.id }));
        return inf.length > free ? `Só cabem ${free}` : inf.length ? null : 'Selecione infantaria para embarcar';
      }
      case 'disembark': case 'bail': {
        let n = 0;
        for (const v of veh) for (const id of c.t === 'bail' ? [v.driver, v.gunner, ...v.pax].filter(Boolean) : [...v.pax]) { this._leaveVehicle(this.ent(id)); n++; }
        return n ? null : c.t === 'bail' ? 'Nenhum veículo selecionado' : 'Não há passageiros';
      }
      case 'treat': {
        const medics = inf.filter((u) => UNITS[u.type].medic), t = this.units.filter((u) => u.side === side && u.st === 'down');
        if (!medics.length) return 'Selecione um médico';
        const hurt = (c.id && t.find((u) => u.id === c.id)) || nearest(t, c.x ?? medics[0].x, c.y ?? medics[0].y);
        if (!hurt) return 'Não há feridos';
        set(nearest(medics, hurt.x, hurt.y), { t: 'treat', id: hurt.id });
        return null;
      }
      case 'build': case 'demolish': {
        const engs = inf.filter((u) => UNITS[u.type].eng && (c.t !== 'build' || u.ammo.build > 0));
        const eng = nearest(engs.filter((u) => u.order?.t !== c.t), c.x, c.y) || nearest(engs, c.x, c.y);
        if (!eng) return inf.some((u) => UNITS[u.type].eng) ? 'Engenheiro sem material (reabasteça com Suprimentos)' : 'Selecione um engenheiro';
        set(eng, { t: c.t, kind: c.kind, ...pt() });
        return null;
      }
      case 'repair': {
        const v = (c.id && this.ent(c.id)) || nearest(this.vehicles.filter((x) => x.side === side && !x.dead && (!x.mob || !x.gun)), c.x ?? 0, c.y ?? 0);
        if (!v || v.side !== side || v.dead || (v.mob && v.gun)) return 'Nenhum veículo seu precisa de reparo';
        const eng = nearest(inf.filter((u) => UNITS[u.type].eng), v.x, v.y);
        if (!eng) return 'Selecione um engenheiro';
        set(eng, { t: 'repair', id: v.id });
        return null;
      }
      default: return null;
    }
  }
}

const nearestN = (arr, x, y, n) => arr.slice().sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)).slice(0, n);
const segDist = (px, py, o) => {
  const dx = o.x2 - o.x1, dy = o.y2 - o.y1;
  if (o.kind === 'block') return Math.hypot(px - clamp(px, Math.min(o.x1, o.x2), Math.max(o.x1, o.x2)), py - clamp(py, Math.min(o.y1, o.y2), Math.max(o.y1, o.y2)));
  const l = dx * dx + dy * dy, t = l ? clamp(((px - o.x1) * dx + (py - o.y1) * dy) / l, 0, 1) : 0;
  return Math.hypot(px - o.x1 - t * dx, py - o.y1 - t * dy);
};

/** posições de destino para um grupo, conforme a formação; devolve uma por entidade, na mesma ordem */
export function formationSlots(list, x, y, formation, side) {
  const n = list.length; if (n === 1) return [[x, y]];
  const cx = list.reduce((s, e) => s + e.x, 0) / n, cy = list.reduce((s, e) => s + e.y, 0) / n;
  let dx = x - cx, dy = y - cy; const l = Math.hypot(dx, dy);
  if (l < 5) { dx = side ? 1 : -1; dy = 0; } else { dx /= l; dy /= l; }
  const px = -dy, py = dx, sp = 5.5, slots = [];
  for (let i = 0; i < n; i++) {
    let f = 0, s = 0;                                          // f = para trás, s = para o lado
    if (formation === 'line') { const per = n > 14 ? Math.ceil(n / 2) : n; f = ((i / per) | 0) * sp; s = ((i % per) - (Math.min(per, n) - 1) / 2) * sp; }
    else if (formation === 'column') { f = (i >> 1) * sp; s = (i & 1 ? 1 : -1) * sp * 0.45; }
    else if (formation === 'wedge') { const k = Math.ceil(i / 2); f = k * sp * 0.9; s = (i % 2 ? 1 : -1) * k * sp; }
    else { const r = (formation === 'spread' ? 9 : formation === 'tight' ? 2.5 : 5.6) * Math.sqrt(i + 0.3), a = i * 2.39996; f = Math.cos(a) * r; s = Math.sin(a) * r; }
    slots.push([x - dx * f + px * s, y - dy * f + py * s, s]);
  }
  // quem está mais à esquerda vai para a vaga mais à esquerda (evita cruzar)
  const vehFirst = list.map((e, i) => i);
  const order = vehFirst.sort((a, b) => (list[a].x * px + list[a].y * py) - (list[b].x * px + list[b].y * py));
  const sorted = slots.slice().sort((a, b) => a[2] - b[2]);
  const out = new Array(n);
  order.forEach((i, k) => (out[i] = [sorted[k][0], sorted[k][1]]));
  return out;
}
