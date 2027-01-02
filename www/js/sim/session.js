// Quem roda a batalha e quem só assiste: partida local, anfitrião da sala e convidado.
import { Battle } from './engine.js';
import { Bot } from './bot.js';
import { frameOf, decodeFrame, rosterOf } from './view.js';
import * as S from './setup.js';

const STEP = 0.1, FRAME_EVERY = 0.3, BEACON_EVERY = 3;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * Monta a batalha a partir das escolhas da tela inicial.
 * cfg: {map:{id,w,h}, grid, armies:[army|'plan', army|'plan'], plan:[objetos do plano], mode, minutes, fog, tickets, planObstacles, planObjectives}
 */
export function buildBattle(cfg, seed = (Date.now() % 100000) | 1) {
  const g0 = S.gridMeters(cfg.map.w, cfg.map.h, cfg.grid), objects = cfg.plan || [];
  const obstacles = cfg.planObstacles === false ? [] : S.planObstacles(objects, g0.mpp);
  const { world, grid, data } = S.makeWorld(cfg.map, cfg.grid, obstacles);
  const planned = cfg.armies.includes('plan') ? S.fromPlan(objects, world, grid.mpp) : null;
  const lists = cfg.armies.map((a, side) => (a === 'plan' ? planned.sides[side] : S.deploy(world, data, grid.mpp, side, S.roster(a))));
  const objs = (cfg.planObjectives && S.planObjectives(objects, grid.mpp).length ? S.planObjectives(objects, grid.mpp) : S.objectivesFor(data, grid.mpp));
  const battle = new Battle({ ...S.combine(lists), grid, objectives: objs, zones: [0, 1].map((s) => S.zoneBox(data, s, grid.mpp)),
    options: { mode: cfg.mode, limit: cfg.mode === 'free' ? 0 : cfg.minutes * 60, fog: cfg.fog !== false, tickets: cfg.tickets || 200 } }, world, seed);
  return { battle, grid, skipped: planned?.skipped || 0 };
}

/** preparação: mover os esquadrões antes de o relógio andar */
export function deployApi(battle) {
  const area = (side) => { const z = battle.zones?.[side] || { x0: 0, x1: battle.world.w, y0: 0, y1: battle.world.h }; return { x0: z.x0 - 70, x1: z.x1 + 70, y0: z.y0 - 60, y1: z.y1 + 60 }; };
  return {
    area,
    move(side, ids, x, y) {
      if (battle.time > 0) return 'A batalha já começou';
      const list = ids.map((id) => battle.ent(id)).filter((e) => e && e.side === side && !e.veh);
      if (!list.length) return null;
      const a = area(side), cx = list.reduce((n, e) => n + e.x, 0) / list.length, cy = list.reduce((n, e) => n + e.y, 0) / list.length;
      const tx = clamp(x, a.x0, a.x1), ty = clamp(y, a.y0, a.y1);
      for (const e of list) {
        const p = battle.world.nearestPassable(e.x - cx + tx, e.y - cy + ty, e.kind === 'veh', 50); if (!p) continue;
        e.x = p[0]; e.y = p[1];
        if (e.kind === 'veh') for (const id of [e.driver, e.gunner, ...e.pax].filter(Boolean)) { const u = battle.ent(id); u.x = p[0]; u.y = p[1]; }
      }
      return null;
    },
  };
}

/** partida rodando neste aparelho */
export class LocalSession {
  constructor(battle, { bots = [], level = 1, seed = 3 } = {}) {
    this.battle = battle; this.roster = rosterOf(battle); this.deploy = deployApi(battle);
    this.bots = bots.map((side) => new Bot(battle, side, { level, seed: seed + side * 5 }));
    this.phase = 'deploy'; this.speed = 1; this.paused = false; this.acc = 0;
    this.local = true;
  }
  start() { if (this.phase === 'deploy') this.phase = 'run'; }
  /** avança o relógio; chame a cada quadro de animação */
  step(dt) {
    if (this.phase !== 'run' || this.paused) return;
    this.acc += Math.min(dt, 1.2) * this.speed;      // janela escondida atrasa o temporizador: compensa até 1,2 s
    for (let n = 0; this.acc >= STEP && n < 100; n++) {
      this.acc -= STEP;
      for (const b of this.bots) b.tick(STEP);
      this.battle.tick(STEP);
      if (this.battle.over) { this.phase = 'over'; break; }
    }
    if (this.acc > 1) this.acc = 0;
  }
  view(side, opts) { const v = decodeFrame(frameOf(this.battle, side, opts), this.roster); v.phase = this.phase; v.paused = this.paused; v.speed = this.speed; return v; }
  command(side, ids, c) { return this.battle.command(side, ids, c); }
  move(side, ids, x, y) { return this.deploy.move(side, ids, x, y); }
}

/** anfitrião: roda a batalha e manda para cada convidado o que o lado dele enxerga */
export class HostSession extends LocalSession {
  constructor(battle, net, { info, hostSide = 0, fill = true, level = 1 } = {}) {
    super(battle, { level });
    this.net = net; this.hostSide = hostSide; this.fill = fill; this.level = level;
    this.info = { ...info, id: Math.random().toString(36).slice(2, 8), areas: [0, 1].map((s) => this.deploy.area(s)) };
    this.players = new Map(); this.tFrame = 0; this.tBeacon = 0; this.sent = {}; this.acked = null;
  }
  start() { super.start(); this.syncBots(); this.frameNow(); }
  /** o computador comanda só o lado que não tem nenhuma pessoa */
  syncBots() {
    if (this.phase !== 'run') return;
    const human = new Set([this.hostSide, ...[...this.players.values()].map((p) => p.side)]);
    this.bots = this.bots.filter((b) => !human.has(b.side));
    if (this.fill) for (const s of [0, 1]) if (!human.has(s) && !this.bots.some((b) => b.side === s)) this.bots.push(new Bot(this.battle, s, { level: this.level, seed: 5 + s }));
  }
  send(m) { this.net.send({ t: 'sim', ...m }); }
  beacon() { this.send({ k: 'lobby', info: this.info, phase: this.phase, players: [...this.players.values()] }); }
  sendRoster(id) { this.send({ k: 'roster', to: [id], roster: this.roster, info: this.info }); }
  onMessage(m) {
    if (m.k === 'ack') { this.acked = true; return null; }
    const p = this.players.get(m.from);
    if (m.k === 'join') {
      const side = m.side === 0 || m.side === 1 ? m.side : null;
      this.players.set(m.from, { id: m.from, name: m.name, side });
      this.syncBots(); this.sendRoster(m.from); this.frameNow(); this.beacon();
      return `${m.name} entrou na batalha (${side === null ? 'assistindo' : side ? 'PACT' : 'NATO'})`;
    }
    if (m.k === 'leave') { this.players.delete(m.from); this.syncBots(); this.beacon(); return p ? `${p.name} saiu da batalha` : null; }
    if (!p || p.side === null) return null;
    let note = null;
    if (m.k === 'cmd' && Array.isArray(m.ids) && m.c && this.phase !== 'over') note = this.command(p.side, m.ids.slice(0, 80), m.c);
    else if (m.k === 'mv' && Array.isArray(m.ids)) note = this.move(p.side, m.ids.slice(0, 80), +m.x, +m.y);
    if (note) this.send({ k: 'note', to: [m.from], text: note });
    if (this.phase !== 'run' || this.paused) this.frameNow();
    return null;
  }
  frameNow() { this.tFrame = 99; }
  step(dt) {
    super.step(dt);
    this.tBeacon += dt; this.tFrame += dt;
    if (this.tBeacon >= BEACON_EVERY) { this.tBeacon = 0; this.beacon(); }
    if (this.tFrame < (this.phase === 'run' && !this.paused ? FRAME_EVERY : 1)) return;
    this.tFrame = 0;
    for (const side of [0, 1, null]) {
      const to = [...this.players.values()].filter((p) => p.side === side).map((p) => p.id);
      if (!to.length) continue;
      const f = frameOf(this.battle, side, { since: this.sent[side] || 0 });
      if (f.ev.length) this.sent[side] = f.ev[f.ev.length - 1][0];
      this.send({ k: 'f', to, f, phase: this.phase, paused: this.paused, speed: this.speed });
    }
  }
  close() { this.send({ k: 'close' }); }
}

/** convidado: só envia ordens e desenha os quadros que chegam */
export class ClientSession {
  constructor(net, { side, hostId }) {
    this.net = net; this.side = side; this.hostId = hostId; this.roster = null; this.cur = null; this.prev = null; this.at = 0; this.gap = FRAME_EVERY;
    this.phase = 'deploy'; this.paused = false; this.speed = 1; this.info = null; this.local = false; this.events = []; this.obstacles = [];
  }
  send(m) { this.net.send({ t: 'sim', to: [this.hostId], ...m }); }
  join() { this.send({ k: 'join', side: this.side }); }
  onMessage(m, now = Date.now() / 1000) {
    if (m.from !== this.hostId) return null;
    if (m.k === 'roster') { this.roster = m.roster; this.info = m.info; return null; }
    if (m.k === 'note') return m.text;
    if (m.k === 'close') { this.closed = true; return 'O anfitrião encerrou a batalha'; }
    if (m.k === 'f' && this.roster) {
      const v = decodeFrame(m.f, this.roster);
      if (v.obstacles) this.obstacles = v.obstacles; else v.obstacles = this.obstacles;
      this.prev = this.cur; this.gap = clamp(now - this.at, 0.1, 0.6); this.at = now; this.cur = v;
      this.phase = m.phase; this.paused = m.paused; this.speed = m.speed;
      for (const e of v.events) this.events.push(e);
      if (this.events.length > 200) this.events.splice(0, this.events.length - 200);
    }
    return null;
  }
  /** posições suavizadas entre os dois últimos quadros */
  view(side, now = Date.now() / 1000) {
    const v = this.cur; if (!v) return null;
    const k = clamp((now - this.at) / this.gap, 0, 1);
    const before = new Map([...(this.prev?.units || []), ...(this.prev?.vehicles || [])].map((e) => [e.id, e]));
    const lerp = (e) => { const p = before.get(e.id); if (!p || Math.hypot(p.x - e.x, p.y - e.y) > 30) return e; return { ...e, x: p.x + (e.x - p.x) * k, y: p.y + (e.y - p.y) * k }; };
    const age = now - this.at;
    return { ...v, units: v.units.map(lerp), vehicles: v.vehicles.map(lerp), fx: v.fx.map((e) => ({ ...e, age: e.age + age })),
      shells: v.shells.map((s) => ({ ...s, left: s.left - age * (this.paused ? 0 : this.speed) })), phase: this.phase, paused: this.paused, speed: this.speed };
  }
  command(side, ids, c) { this.send({ k: 'cmd', ids, c }); return null; }
  move(side, ids, x, y) { this.send({ k: 'mv', ids, x, y }); return null; }
  start() {}
  step() {}
  close() { this.send({ k: 'leave' }); }
}
