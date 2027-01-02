// General do computador: segue regras simples e só usa o que o próprio lado enxerga.
import { UNITS, VEHICLES } from './defs.js';
import { rng } from './engine.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mean = (arr) => ({ x: arr.reduce((s, e) => s + e.x, 0) / arr.length, y: arr.reduce((s, e) => s + e.y, 0) / arr.length });

export class Bot {
  /** level: 0 fácil, 1 normal, 2 difícil */
  constructor(battle, side, { level = 1, seed = 11 } = {}) {
    this.b = battle; this.side = side; this.level = level; this.rand = rng(seed * 7 + side);
    this.every = [7, 4, 2.2][level];
    this.think = 1 + side * 0.4;
    const mine = battle.units.filter((u) => u.side === side);
    this.home = mine.length ? mean(mine) : { x: side ? 0 : battle.world.w, y: battle.world.h / 2 };
    this.size = new Map(); for (const u of mine) this.size.set(u.squad, (this.size.get(u.squad) || 0) + 1);
    this.plan = new Map();
    this.over = new Map();
    this.built = false;
  }

  tick(dt) {
    this.think -= dt;
    if (this.think > 0 || this.b.over) return;
    this.think = this.every * (0.85 + this.rand() * 0.3);
    const b = this.b, side = this.side;
    this.inf = b.units.filter((u) => u.side === side && u.st === 'ok' && !u.veh);
    this.known = [];
    for (const [id, s] of b.spotted[side]) { const e = b.ent(id); if (e && b.time - s.t < 5 && (e.kind === 'veh' ? !e.dead : e.st === 'ok')) this.known.push({ e, x: s.x, y: s.y, age: b.time - s.t }); }
    this._armor();
    this._squads();
    this._vehicles();
    this._support();
    this._works();
  }
  cmd(units, c) { if (units.length) this.b.command(this.side, units.map((u) => u.id), c); }
  idle(u) { return !u.order || u.order.t === 'hold' || u.order.auto; }
  objList() { return this.b.objectives.length ? this.b.objectives : [{ n: 'centro', x: this.b.world.w / 2, y: this.b.world.h / 2, owner: null }]; }

  _squads() {
    const b = this.b, objs = this.objList(), groups = new Map();
    for (const u of this.inf) { if (!groups.has(u.squad)) groups.set(u.squad, []); groups.get(u.squad).push(u); }
    // Conquista: disputar pontos. Eliminação e treino: os pontos não mudam de dono, então é procurar o inimigo.
    const hunt = b.opt.mode !== 'conquest';
    const front = [...groups.keys()].filter((s) => s !== 'Comando' && s !== 'Recon' && s !== 'Blindados');
    const all = !front.length || (hunt && b.time > 420);          // fim de jogo: comando e reconhecimento também vão
    const line = all ? [...groups.keys()].filter((s) => s !== 'Blindados') : front;
    const spots = hunt ? [...objs, { n: 'lado inimigo', x: b.world.w - this.home.x, y: this.home.y, owner: null }] : objs;
    if (hunt && this.known.length) spots.push({ n: 'contato', ...mean(this.known), owner: null, contact: true });
    const ahead = objs.filter((o) => o.owner === this.side).length > objs.length / 2;
    const taken = new Map(), stale = new Set();
    for (const name of line) {                                    // primeiro conta quem mantém o alvo, para não largar a defesa
      const p = this.plan.get(name), o = p && spots[p.i], m = groups.get(name);
      if (hunt && o) {
        const c = mean(m);
        if (!p.there && Math.hypot(c.x - o.x, c.y - o.y) < 45) { p.there = true; p.until = b.time + 20 + this.rand() * 25; }
        if (!p.there && b.time > p.since + 150) p.there = true;   // não conseguiu chegar: tenta outro lugar
      }
      const done = o && b.time > p.until && (hunt ? p.there && this._threat(mean(m), 90) === 0
        : o.owner === this.side && objs.some((x) => x.owner !== this.side) && this._threat(o, 110) === 0);
      if (!p || !o || done) stale.add(name); else taken.set(p.i, (taken.get(p.i) || 0) + 1);
    }
    for (const name of line) {
      const m = groups.get(name), c = mean(m);
      const strong = m.length >= Math.max(3, (this.size.get(name) || 8) * 0.35) || (hunt && b.time > 420);
      let p = this.plan.get(name);
      if (stale.has(name)) {
        let best = 0, bs = Infinity;
        spots.forEach((o, i) => {
          let s = dist(c, o) + 170 * (taken.get(i) || 0) + this.rand() * 60;
          if (hunt) s = dist(c, o) * 0.35 + 170 * (taken.get(i) || 0) + this.rand() * 300 - (o.contact ? 220 : 0) + (p && p.i === i ? 1000 : 0);
          else if (o.owner !== this.side) s -= o.owner === null || ahead ? 140 : 600;
          if (s < bs) { bs = s; best = i; }
        });
        p = { i: best, since: b.time, there: false, until: b.time + (hunt ? 0 : 45 + this.rand() * 30), ox: (this.rand() - 0.5) * 22, oy: (this.rand() - 0.5) * 22 };
        this.plan.set(name, p);
        taken.set(best, (taken.get(best) || 0) + 1);
        for (const u of m) if (u.order?.t === 'hold' || u.order?.t === 'dig' || u.order?.t === 'watch') u.order = null;
      }
      const o = spots[p.i];
      if (!strong) {                                            // esquadrão reduzido: recua e segura
        const back = this._fallback();
        this.cmd(m.filter((u) => this.idle(u) && dist(u, back) > 40), { t: 'retreat', x: back.x, y: back.y });
        continue;
      }
      const tx = o.x + p.ox, ty = o.y + p.oy;
      const far = m.filter((u) => this.idle(u) && Math.hypot(u.x - tx, u.y - ty) > 28);
      if (far.length) this.cmd(far, { t: 'amove', x: tx, y: ty, formation: dist(c, o) > 200 ? 'auto' : 'spread' });
      const there = m.filter((u) => this.idle(u) && Math.hypot(u.x - tx, u.y - ty) <= 28);
      if (there.length && o.owner === this.side) {
        const foe = this._enemyDir(o);
        this.cmd(there.filter((u) => u.order?.t !== 'hold'), { t: 'watch', x: foe.x, y: foe.y });
        if (this.level > 0 && this.rand() < 0.2) this.cmd(there.filter((u) => !u.dug).slice(0, 2), { t: 'dig' });
      }
      if (this.level > 0) {
        const close = this.known.find((k) => k.e.kind === 'inf' && k.age < 2 && m.some((u) => Math.hypot(u.x - k.x, u.y - k.y) < 32));
        if (close && this.rand() < 0.5) this.cmd(m, { t: 'grenade', x: close.x, y: close.y });
        const supp = m.reduce((s, u) => s + u.supp, 0) / m.length;
        if (supp > 0.45 && dist(c, o) > 45 && this.rand() < 0.5) {
          const a = Math.atan2(o.y - c.y, o.x - c.x);
          this.cmd(m, { t: 'smoke', x: c.x + Math.cos(a) * 22, y: c.y + Math.sin(a) * 22 });
        }
      }
    }
    // reconhecimento procura um ponto com boa visão; comando fica atrás
    const recon = !all && groups.get('Recon');
    if (recon) {
      const central = objs[(objs.length / 2) | 0];
      if (!this.over.has('recon') || this.rand() < 0.03) this.over.set('recon', this._overwatch(central));
      const p = this.over.get('recon');
      this.cmd(recon.filter((u) => this.idle(u) && Math.hypot(u.x - p.x, u.y - p.y) > 14), { t: 'move', x: p.x, y: p.y, formation: 'spread' });
    }
    const hq = !all && groups.get('Comando');
    if (hq) {
      const central = objs[(objs.length / 2) | 0], a = Math.atan2(this.home.y - central.y, this.home.x - central.x);
      const px = central.x + Math.cos(a) * 110, py = central.y + Math.sin(a) * 110;
      this.cmd(hq.filter((u) => this.idle(u) && Math.hypot(u.x - px, u.y - py) > 40), { t: 'amove', x: px, y: py });
    }
  }
  _fallback() {
    const own = this.objList().filter((o) => o.owner === this.side);
    return own.length ? own.sort((a, b) => dist(a, this.home) - dist(b, this.home))[0] : this.home;
  }
  _enemyDir(o) {
    if (this.known.length) return mean(this.known);
    return { x: o.x + (this.side ? 100 : -100), y: o.y };
  }
  _threat(p, r) { return this.known.filter((k) => Math.hypot(k.x - p.x, k.y - p.y) < r).length; }
  _overwatch(o) {
    const w = this.b.world, base = Math.atan2(this.home.y - o.y, this.home.x - o.x);
    let best = { x: o.x + Math.cos(base) * 150, y: o.y + Math.sin(base) * 150 }, bs = -1;
    for (let i = 0; i < 40; i++) {
      const a = base + (this.rand() - 0.5) * 2.4, r = 90 + this.rand() * 130, x = o.x + Math.cos(a) * r, y = o.y + Math.sin(a) * r;
      if (x < 5 || y < 5 || x > w.w - 5 || y > w.h - 5 || !w.passable(w.idx(x, y), false) || !w.los(x, y, o.x, o.y)) continue;
      const s = (w.high[w.idx(x, y)] ? 1 : 0) + (1 - w.cover(x, y)) * 1.5 + this.rand() * 0.2;
      if (s > bs) { bs = s; best = { x, y }; }
    }
    return best;
  }

  _armor() {
    const armor = this.known.filter((k) => k.e.kind === 'veh' && VEHICLES[k.e.type].armored && k.age < 4);
    for (const t of armor) {
      const at = this.inf.filter((u) => u.ammo.rocket > 0 && !(u.order?.t === 'attack')).map((u) => [Math.hypot(u.x - t.x, u.y - t.y), u]).sort((a, b) => a[0] - b[0]);
      const need = this.level === 2 ? 3 : 2;
      const busy = this.inf.filter((u) => u.order?.t === 'attack' && u.order.id === t.e.id).length;
      for (let i = 0; i < Math.min(need - busy, at.length); i++) if (at[i][0] < (this.level ? 380 : 260)) this.cmd([at[i][1]], { t: 'attack', id: t.e.id });
    }
  }

  _vehicles() {
    const b = this.b, objs = this.objList();
    for (const v of b.vehicles) {
      if (v.side !== this.side || !b.crewed(v)) continue;
      if (!v.mob || !v.gun) {
        const eng = this.inf.find((u) => UNITS[u.type].eng && dist(u, v) < 160 && u.order?.t !== 'repair');
        if (eng && !this.inf.some((u) => u.order?.t === 'repair' && u.order.id === v.id)) this.cmd([eng], { t: 'repair', id: v.id });
        if (v.mob && !v.gun && dist(v, this.home) > 60) { if (v.order?.t !== 'retreat') this.cmd([v], { t: 'retreat', x: this.home.x, y: this.home.y }); }
        continue;
      }
      const at = this.known.find((k) => k.e.kind === 'inf' && k.e.type === 'at' && Math.hypot(k.x - v.x, k.y - v.y) < 130);
      if (at && this.level > 0 && VEHICLES[v.type].armored) {
        const a = Math.atan2(v.y - at.y, v.x - at.x);
        if (!v.order || v.order.t !== 'retreat') this.cmd([v], { t: 'retreat', x: v.x + Math.cos(a) * 70, y: v.y + Math.sin(a) * 70 });
        continue;
      }
      // apoia o esquadrão mais à frente
      let best = null, bd = Infinity;
      for (const [name, p] of this.plan) {
        const o = objs[p.i] || { x: b.world.w - this.home.x, y: this.home.y, owner: null }; if (!o) continue;
        const m = this.inf.filter((u) => u.squad === name); if (!m.length) continue;
        const d = dist(v, mean(m)) + (o.owner === this.side ? 150 : 0);
        if (d < bd) { bd = d; best = { m: mean(m), o }; }
      }
      if (!best) {                                                // sem infantaria: o veículo procura sozinho
        if (v.order) continue;
        const foe = this.known.filter((k) => k.e.kind === 'inf').sort((p, q) => dist(v, p) - dist(v, q))[0];
        const open = objs.filter((o) => o.owner !== this.side);
        const list = [...(open.length ? open : objs), { x: b.world.w - this.home.x, y: this.home.y }];
        const goal = foe || list[(this.rand() * list.length) | 0];
        if (Math.hypot(v.x - goal.x, v.y - goal.y) > 30) this.cmd([v], { t: 'amove', x: goal.x, y: goal.y });
        continue;
      }
      const a = Math.atan2(this.home.y - best.o.y, this.home.x - best.o.x), tx = best.m.x * 0.55 + (best.o.x + Math.cos(a) * 45) * 0.45, ty = best.m.y * 0.55 + (best.o.y + Math.sin(a) * 45) * 0.45;
      if (!v.order && Math.hypot(v.x - tx, v.y - ty) > 45) this.cmd([v], { t: 'amove', x: tx, y: ty });
    }
  }

  _support() {
    if (this.level === 0) return;
    const b = this.b, s = b.support[this.side], need = this.level === 2 ? 4 : 5;
    const foes = this.known.filter((k) => k.e.kind === 'inf' && k.age < 1.5);
    for (const f of foes) {
      const group = foes.filter((k) => Math.hypot(k.x - f.x, k.y - f.y) < 25);
      if (group.length < need) continue;
      const c = mean(group);
      if (this.inf.some((u) => Math.hypot(u.x - c.x, u.y - c.y) < 55)) continue;
      const kind = s.arty.left && b.time >= s.arty.ready ? 'arty' : s.air.left && b.time >= s.air.ready ? 'air' : null;
      if (kind) b.callSupport(this.side, kind, c.x, c.y);
      return;
    }
    if (s.asmoke.left && b.time >= s.asmoke.ready && foes.length > 3) {
      const pinned = this.inf.filter((u) => u.supp > 0.6);
      if (pinned.length >= 5) { const p = mean(pinned), f = mean(foes); b.callSupport(this.side, 'asmoke', (p.x + f.x) / 2, (p.y + f.y) / 2); }
    }
  }

  _works() {
    if (this.built || this.level === 0) return;
    const eng = this.inf.find((u) => UNITS[u.type].eng && u.ammo.build > 0);
    if (!eng) return;
    this.built = true;
    const o = this.objList().slice().sort((a, b) => dist(a, this.home) - dist(b, this.home))[0];
    const a = Math.atan2(this.home.y - o.y, this.home.x - o.x);
    this.cmd([eng], { t: 'build', kind: 'at', x: o.x + Math.cos(a) * 35, y: o.y + Math.sin(a) * 35 });
  }
}
