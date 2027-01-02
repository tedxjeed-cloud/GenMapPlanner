// Telas da batalha: escolha da partida, preparação, comandos, rádio e resultado.
import { SIDES, UNITS, VEHICLES, PRESETS, SUPPORT, MAX_UNITS, totalOf, crewOf } from './defs.js';
import { createRenderer } from './render.js';
import { buildBattle, LocalSession, HostSession, ClientSession } from './session.js';
import { gridMeters, presetArmy, isTroopIcon } from './setup.js';
import { ph } from './glyphs.js';

const HOSTILE = '#d63b3b';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mmss = (s) => `${String((s / 60) | 0).padStart(2, '0')}:${String(s % 60 | 0).padStart(2, '0')}`;
const store = { get: (k, d) => { try { const v = localStorage.getItem('mgp.sim.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('mgp.sim.' + k, JSON.stringify(v)); } catch {} } };
const touch = matchMedia('(pointer: coarse)').matches;
const TAP = touch ? 'toque' : 'clique';

// ordens: mode = fica valendo para os próximos toques; now = age na hora; target = pede um toque no mapa
const ORDERS = {
  mover: { name: 'Mover', list: [
    { id: 'amove', label: 'Avançar', icon: 'crosshair', mode: 1, key: 'a', tip: 'Avança e para para atirar em quem aparecer' },
    { id: 'move', label: 'Andar', icon: 'person-simple-walk', mode: 1, key: 'm', tip: 'Vai até o ponto, atirando sem parar' },
    { id: 'run', label: 'Correr', icon: 'person-simple-run', mode: 1, key: 'r', tip: 'Rápido, sem atirar' },
    { id: 'sneak', label: 'Furtivo', icon: 'footprints', mode: 1, key: 'f', tip: 'Devagar e abaixado; só atira se for alvejado' },
    { id: 'retreat', label: 'Recuar', icon: 'arrow-bend-down-left', mode: 1, key: 'v', tip: 'Sai do combate correndo' },
    { id: 'patrol', label: 'Patrulhar', icon: 'arrows-clockwise', target: 'ground', tip: 'Vai e volta entre aqui e o ponto' },
    { id: 'watch', label: 'Vigiar', icon: 'eye', target: 'ground', tip: 'Fica parado olhando para o ponto' },
    { id: 'follow', label: 'Seguir', icon: 'users', target: 'own', tip: 'Acompanha uma tropa ou veículo seu' },
    { id: 'hold', label: 'Segurar', icon: 'shield', now: 1, key: 'h', tip: 'Defende onde está' },
    { id: 'stop', label: 'Parar', icon: 'hand-palm', now: 1, key: 's', tip: 'Cancela as ordens' },
  ] },
  fogo: { name: 'Fogo', list: [
    { id: 'fire:free', label: 'Fogo livre', icon: 'fire', now: 1, state: 'free' },
    { id: 'fire:return', label: 'Só revidar', icon: 'shield-warning', now: 1, state: 'return' },
    { id: 'fire:hold', label: 'Cessar fogo', icon: 'prohibit', now: 1, state: 'hold' },
    { id: 'fire:ambush', label: 'Emboscada', icon: 'eye-slash', now: 1, state: 'ambush', tip: 'Espera o inimigo chegar perto e abre fogo junto' },
    { id: 'attack', label: 'Atacar alvo', icon: 'target', target: 'enemy' },
    { id: 'suppress', label: 'Suprimir', icon: 'lightning', target: 'ground', tip: 'Atira sem parar num ponto para prender o inimigo' },
    { id: 'grenade', label: 'Granada', icon: 'grenade', target: 'ground', key: 'g', ammo: 'frag' },
    { id: 'gl', label: '40 mm', icon: 'shell40', target: 'ground', ammo: 'gl' },
    { id: 'smoke', label: 'Fumaça', icon: 'cloud-fog', target: 'ground', key: 't', ammo: 'smoke' },
    { id: 'dig', label: 'Cavar', icon: 'shovel', now: 1, tip: 'Cava posição: muito mais difícil de acertar' },
    { id: 'treat', label: 'Tratar', icon: 'first-aid-kit', target: 'ground', tip: 'O médico vai até o ferido' },
  ] },
  eng: { name: 'Engenharia', list: [
    { id: 'build:at', label: 'Barreira', icon: 'barricade', target: 'ground', ammo: 'build', tip: 'Barreira anti-blindado: veículo não passa' },
    { id: 'build:bags', label: 'Sacos de areia', icon: 'stack', target: 'ground', ammo: 'build', tip: 'Cobertura para a tropa' },
    { id: 'demolish', label: 'Demolir', icon: 'bomb', target: 'ground' },
    { id: 'repair', label: 'Reparar', icon: 'wrench', target: 'ownveh' },
  ] },
  veic: { name: 'Veículo', list: [
    { id: 'embark', label: 'Embarcar', icon: 'arrow-square-in', target: 'ownveh' },
    { id: 'disembark', label: 'Desembarcar', icon: 'arrow-square-out', now: 1 },
    { id: 'cannon', label: 'Canhão no ponto', icon: 'crosshair-simple', target: 'ground' },
    { id: 'bail', label: 'Tripulação sai', icon: 'sign-out', now: 1 },
  ] },
  apoio: { name: 'Apoio', list: [
    { id: 'sup:arty', label: 'Artilharia', icon: 'meteor', target: 'ground', sup: 'arty', radius: 32 },
    { id: 'sup:asmoke', label: 'Cortina de fumaça', icon: 'cloud', target: 'ground', sup: 'asmoke', radius: 34 },
    { id: 'sup:air', label: 'Ataque aéreo', icon: 'airplane-tilt', target: 'ground', sup: 'air', radius: 32 },
  ] },
};
const ALL = Object.values(ORDERS).flatMap((t) => t.list);
const BY_ID = Object.fromEntries(ALL.map((o) => [o.id, o]));
const FORMS = [['auto', 'Formação: auto'], ['line', 'Em linha'], ['column', 'Em coluna'], ['wedge', 'Em cunha'], ['spread', 'Espalhados'], ['tight', 'Juntos']];
const STANCES = [['auto', 'Postura: auto'], ['stand', 'Em pé'], ['crouch', 'Agachados'], ['prone', 'Deitados']];

let ctx = null, root = null, session = null, R = null, U = null, raf = 0, timer = 0;
let invite = null, lastLobby = null, redraw = null;

export const isOpen = () => !!root;

function mount() {
  if (!document.getElementById('simCss')) { const l = document.createElement('link'); l.id = 'simCss'; l.rel = 'stylesheet'; l.href = 'css/sim.css'; document.head.appendChild(l); }
  if (root) return;
  root = document.createElement('div'); root.id = 'sim';
  document.body.appendChild(root);
  document.getElementById('app').style.visibility = 'hidden';
  window.addEventListener('keydown', onKey, true);
  window.__sim = { get session() { return session; }, get U() { return U; }, get R() { return R; } };   // para testes
  history.pushState({ sim: 1 }, ''); window.addEventListener('popstate', onBack);
}
export function close() {
  cancelAnimationFrame(raf); clearInterval(timer); raf = timer = 0;
  if (session?.battleId) ctx.declined = session.battleId;          // saiu de propósito: não convida de novo
  if (session) { session.close?.(); session = null; }
  redraw = null;
  window.removeEventListener('keydown', onKey, true);
  window.removeEventListener('popstate', onBack);
  if (history.state?.sim) history.back();
  root?.remove(); root = null; U = null; R = null;
  document.getElementById('app').style.visibility = '';
  ctx?.onClose?.();
}
function onBack() { history.pushState({ sim: 1 }, ''); askExit(); }
function askExit() {
  if (!session) return close();
  if (confirm('Sair da batalha? Ela será encerrada neste aparelho.')) close();
}

// =============== tela inicial ===============
export function open(c) { ctx = c; mount(); setupScreen(); }

const planCount = (side) => (ctx.planObjects().filter((o) => o.k === 'unit' && (side === 1) === (o.color === HOSTILE) && isTroopIcon(o.icon)).length);

function setupScreen() {
  if (session) { session.close?.(); session = null; }
  cancelAnimationFrame(raf); clearInterval(timer); U = null; R = null;
  const net = ctx.netInfo();
  const c = { who: 'bot', side: 0, armyA: 'pelotao', armyB: 'pelotao', custom: [presetArmy('pelotao'), presetArmy('pelotao')], mode: 'conquest', minutes: 20, level: 1, fog: true, obst: true, fill: true, ...store.get('cfg', {}) };
  for (const { vehicles: v } of c.custom) if (v?.tank) { v.apc = (v.apc || 0) + v.tank; delete v.tank; }   // composição salva de quando havia tanque
  if (c.who === 'room' && !net.connected) c.who = 'bot';
  const save = () => store.set('cfg', c);
  const seg = (k, opts) => `<div class="sim-seg" data-k="${k}">${opts.map(([v, t, off]) => `<button data-v="${v}" class="${String(c[k]) === String(v) ? 'on' : ''}" ${off ? 'disabled' : ''}>${t}</button>`).join('')}</div>`;
  const armyVal = (i) => (i ? c.armyB : c.armyA);
  const armyTotal = (i) => { const a = armyVal(i); if (a === 'plan') return Math.min(MAX_UNITS, planCount(i)); return totalOf(a === 'custom' ? c.custom[i] : PRESETS[a] || PRESETS.pelotao); };
  const armySel = (i) => {
    const n = planCount(i), cur = armyVal(i);
    const opts = [...Object.entries(PRESETS).map(([k, p]) => [k, p.name]), ['custom', 'Personalizado'], ...(n ? [['plan', `Do plano (${n} no mapa)`]] : [])];
    return `<div class="sim-army"><span class="tag s${i}">${SIDES[i].name}</span><select data-army="${i}">${opts.map(([v, t]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>` +
      `<b>${armyTotal(i)}<small>/${MAX_UNITS}</small></b><button class="btn" data-edit="${i}" ${cur === 'plan' ? 'disabled' : ''}>Editar</button></div>`;
  };
  const draw = () => {
    if (c.armyA === 'plan' && !planCount(0)) c.armyA = 'pelotao';
    if (c.armyB === 'plan' && !planCount(1)) c.armyB = 'pelotao';
    const blocks = ctx.planObjects().filter((o) => o.k === 'block').length;
    const top = root.querySelector('.sim-setup')?.scrollTop || 0;
    root.innerHTML = `<div class="sim-setup"><div class="sim-sheet">
      <header><h2>Batalha simulada</h2><button class="icb" data-act="close" aria-label="Fechar">${ph('x')}</button></header>
      <p class="sim-sub">No mapa <b>${esc(ctx.map.name)}</b>. Você é o general: dá as ordens e a tropa obedece.</p>
      ${net.connected && lastLobby && Date.now() - lastLobby.at < 9000 ? `<div class="sim-open"><p><b>${esc(lastLobby.m.name)}</b> está com uma batalha aberta na sala.</p><div><button class="btn primary" data-join="0">Entrar como NATO</button><button class="btn primary" data-join="1">Entrar como PACT</button><button class="btn" data-join="x">Assistir</button></div></div>` : ''}
      <h3>Quem joga</h3>
      ${seg('who', [['bot', 'Contra o computador'], ['both', 'Você nos dois lados'], ['watch', 'Só assistir'], ['room', 'Na sala, NATO contra PACT', !net.connected]])}
      ${net.connected ? '' : '<p class="sim-note">Para jogar na sala, entre numa sala primeiro. Todos precisam da mesma versão de teste.</p>'}
      ${c.who === 'bot' || c.who === 'room' ? `<h3>Seu lado</h3>${seg('side', [[0, 'NATO, começa a leste'], [1, 'PACT, começa a oeste']])}` : ''}
      <h3>Exércitos</h3>${armySel(0)}${armySel(1)}
      <h3>Como se vence</h3>${seg('mode', [['conquest', 'Dominar os pontos'], ['elimination', 'Eliminar o inimigo'], ['free', 'Treino sem fim']])}
      ${c.mode === 'free' ? '' : `<h3>Duração máxima</h3>${seg('minutes', [[10, '10 min'], [20, '20 min'], [30, '30 min']])}`}
      ${c.who === 'both' ? '' : `<h3>Computador</h3>${seg('level', [[0, 'Fácil'], [1, 'Normal'], [2, 'Difícil']])}`}
      <div class="sim-checks">
        ${c.who === 'bot' || c.who === 'room' ? `<label><input type="checkbox" data-c="fog" ${c.fog ? 'checked' : ''}> Neblina de guerra: só aparece o inimigo que sua tropa vê</label>` : ''}
        <label><input type="checkbox" data-c="obst" ${c.obst ? 'checked' : ''}> Usar os obstáculos desenhados no plano (${blocks})</label>
        ${c.who === 'room' ? `<label><input type="checkbox" data-c="fill" ${c.fill ? 'checked' : ''}> Lado sem jogador fica com o computador</label>` : ''}
      </div>
      <button class="btn primary sim-go" data-act="go">${c.who === 'room' ? 'Abrir batalha na sala' : 'Preparar batalha'}</button>
      <details><summary>Regras e comandos</summary>${helpHtml()}</details>
    </div></div>`;
    root.querySelector('.sim-setup').scrollTop = top;
    root.querySelectorAll('.sim-seg button').forEach((b) => (b.onclick = () => { const k = b.parentElement.dataset.k, v = b.dataset.v; c[k] = ['side', 'minutes', 'level'].includes(k) ? +v : v; save(); draw(); }));
    root.querySelectorAll('[data-army]').forEach((s) => (s.onchange = () => { const i = +s.dataset.army; c[i ? 'armyB' : 'armyA'] = s.value; if (s.value !== 'custom' && s.value !== 'plan') c.custom[i] = presetArmy(s.value); save(); draw(); }));
    root.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => { const i = +b.dataset.edit, key = i ? 'armyB' : 'armyA'; if (c[key] !== 'custom') { c.custom[i] = presetArmy(c[key]); c[key] = 'custom'; } armyEditor(c.custom[i], i, () => { save(); draw(); }); }));
    root.querySelectorAll('[data-c]').forEach((i) => (i.onchange = () => { c[i.dataset.c] = i.checked; save(); }));
    root.querySelector('[data-act=close]').onclick = close;
    root.querySelector('[data-act=go]').onclick = () => start(c);
    root.querySelectorAll('[data-join]').forEach((b) => (b.onclick = () => joinBattle(lastLobby.m, b.dataset.join === 'x' ? null : +b.dataset.join)));
  };
  redraw = draw;
  draw();
}

function armyEditor(army, side, done) {
  const box = document.createElement('div'); box.className = 'sim-modal';
  root.appendChild(box);
  const types = ['cmd', 'pl', 'sl', 'tl', 'rifle', 'at', 'mg', 'ar', 'gl', 'dm', 'sniper', 'recon', 'radio', 'medic', 'eng', 'supply'];
  const draw = () => {
    const total = totalOf(army), row = (kind, key, name, note) => { const n = army[kind][key] || 0; return `<div class="sim-step"><span>${esc(name)}${note ? `<small>${note}</small>` : ''}</span><button data-k="${kind}:${key}" data-d="-1" ${n ? '' : 'disabled'} aria-label="Tirar">${ph('minus')}</button><b>${n}</b><button data-k="${kind}:${key}" data-d="1" ${total + (kind === 'vehicles' ? VEHICLES[key].crew.length : 1) > MAX_UNITS ? 'disabled' : ''} aria-label="Pôr">${ph('plus')}</button></div>`; };
    const top = box.firstElementChild?.scrollTop || 0;
    box.innerHTML = `<div class="sim-sheet"><header><h2>Exército ${SIDES[side].name}</h2><b class="sim-total">${total}<small>/${MAX_UNITS}</small></b></header>
      <h3>Infantaria</h3>${types.map((t) => row('units', t, UNITS[t].name)).join('')}
      <h3>Veículos</h3>${Object.entries(VEHICLES).map(([k, v]) => row('vehicles', k, v.name, `${v.crew.length} tripulante${v.crew.length > 1 ? 's' : ''}${v.seats ? `, leva ${v.seats}` : ''}`)).join('')}
      <p class="sim-note">Os tripulantes contam no limite de ${MAX_UNITS}${crewOf(army.vehicles) ? ` (${crewOf(army.vehicles)} agora)` : ''}.</p>
      <button class="btn primary sim-go" ${total ? '' : 'disabled'}>Pronto</button></div>`;
    box.firstElementChild.scrollTop = top;
    box.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { const [kind, key] = b.dataset.k.split(':'); army[kind][key] = Math.max(0, (army[kind][key] || 0) + +b.dataset.d); if (!army[kind][key]) delete army[kind][key]; draw(); }));
    box.querySelector('.sim-go').onclick = () => { box.remove(); done(); };
  };
  draw();
}

function helpHtml() {
  return `<ul class="sim-help">
    <li>Até ${MAX_UNITS} por lado. Cada IFV usa 2 como tripulação, e essas contam.</li>
    <li><b>Só anti-tanque danifica blindado.</b> Cada foguete rola acerto, depois penetração (a traseira é a mais fraca) e o que foi atingido: esteira, torre, tripulante, paiol ou nada vital. O resultado chega pelo rádio.</li>
    <li>Ferido caído sobrevive um tempo e um médico pode levantá-lo.</li>
    <li>O apoio de fogo precisa de um operador de rádio ou do comandante vivo. Fogo amigo existe.</li>
    <li>Prédios, mata, morros, paredes e fumaça bloqueiam a visão. Barreira anti-blindado segura veículo, mas não bloqueia visão.</li>
    <li>Nos pontos redondos, quem ficar sozinho por 10 s toma o ponto. Quem tem mais pontos vai tirando os tickets do outro.</li>
  </ul>
  <p class="sim-legend"><span><i class="lg dot"></i>fuzileiro</span><span><i class="lg ring"></i>líder</span><span><i class="lg tri"></i>anti-tanque</span><span><i class="lg sq"></i>metralhadora, AR, GL</span><span><i class="lg med"></i>médico</span><span><i class="lg pin"></i>recon, sniper, DM</span><span><i class="lg en"></i>engenheiro</span></p>
  <p class="sim-note">${touch ? 'Toque numa tropa ou num nome de esquadrão e depois no mapa. Dois toques pegam o esquadrão. Segure o dedo para ver as opções do lugar. Dois dedos movem e aproximam.' : 'Clique ou arraste para selecionar, botão direito dá a ordem, Shift põe na fila. Roda aproxima, botão direito arrastando move o mapa. Espaço pausa, 1 a 9 pegam os esquadrões, 0 pega todos.'}</p>`;
}

// =============== começo ===============
function start(c) {
  const armies = [0, 1].map((i) => { const v = i ? c.armyB : c.armyA; return v === 'plan' ? 'plan' : v === 'custom' ? c.custom[i] : presetArmy(v); });
  const cfg = { map: { id: ctx.map.id, w: ctx.map.w, h: ctx.map.h }, grid: ctx.grid, armies, plan: ctx.planObjects(), planObstacles: c.obst, planObjectives: true, mode: c.mode, minutes: c.minutes, fog: c.fog && (c.who === 'bot' || c.who === 'room') };
  let built;
  try { built = buildBattle(cfg); } catch (e) { console.error(e); return ctx.toast('Não consegui montar a batalha: ' + e.message, 5000); }
  if (![0, 1].every((s) => built.battle.units.some((u) => u.side === s)) && c.mode !== 'free') return ctx.toast('Os dois lados precisam de pelo menos uma tropa', 4000);
  if (built.skipped) ctx.toast(`${built.skipped} do plano ficaram de fora (limite de ${MAX_UNITS} por lado)`, 4000);
  const ui = { who: c.who, side: c.who === 'watch' || c.who === 'both' ? null : c.side, cmd: c.who === 'watch' ? null : c.who === 'both' ? 0 : c.side };
  if (c.who === 'room') {
    const info = { by: ctx.netInfo().name, map: { id: ctx.map.id, name: ctx.map.name, w: ctx.map.w, h: ctx.map.h }, grid: built.grid };
    session = new HostSession(built.battle, ctx.net, { info, hostSide: c.side, fill: c.fill, level: c.level });
    session.beacon();
    setTimeout(() => { if (session instanceof HostSession && !session.acked) ctx.toast('O servidor desta sala não aceita batalha. Quem hospeda precisa da versão de teste.', 7000); }, 3000);
  } else session = new LocalSession(built.battle, { bots: c.who === 'bot' ? [1 - c.side] : c.who === 'watch' ? [0, 1] : [], level: c.level });
  battleScreen(ui, built.grid, { w: ctx.map.w * built.grid.mpp, h: ctx.map.h * built.grid.mpp });
  if (c.who === 'watch') { session.start(); U.speed = 2; session.speed = 2; }
}

// =============== convidado ===============
export function onNet(m, c) {
  ctx = c || ctx;
  if (session instanceof HostSession) { const note = session.onMessage(m); if (note) hint(note, 3500); return; }
  if (session instanceof ClientSession) {
    const note = session.onMessage(m);
    if (note) U ? hint(note, 3500) : ctx.toast(note, 3500);
    if (session.roster && session.cur && !U) { const info = session.info; battleScreen({ who: 'guest', side: session.side, cmd: session.side }, info.grid, { w: info.map.w * info.grid.mpp, h: info.map.h * info.grid.mpp }); }
    if (session.closed && U && !session.cur?.over) setTimeout(() => root && close(), 1500);
    else if (session.closed && !U) close();
    return;
  }
  if (m.k === 'lobby') {
    lastLobby = { m, at: Date.now() };
    if (!root) showInvite(m);
    else if (!U && !session && redraw && !root.querySelector('.sim-open, .sim-modal')) redraw();
  }
  if (m.k === 'close') { lastLobby = null; hideInvite(); }
}
export function onDisconnect() { if (session instanceof ClientSession) close(); hideInvite(); lastLobby = null; }
export function onReconnect() { if (session instanceof ClientSession) session.join(); if (session instanceof HostSession) session.beacon(); }

function hideInvite() { invite?.remove(); invite = null; }
const battleId = (m) => m.info?.id || m.from;
function showInvite(m) {
  const id = battleId(m);
  if (invite?.dataset.id === id || ctx.declined === id) return;
  hideInvite();
  mountCss();
  invite = document.createElement('div'); invite.id = 'simInvite'; invite.dataset.id = id;
  invite.innerHTML = `<p><b>${esc(m.name)}</b> abriu uma batalha em ${esc(m.info?.map?.name || 'um mapa')}.</p><div><button class="btn primary" data-s="0">NATO</button><button class="btn primary" data-s="1">PACT</button><button class="btn" data-s="x">Assistir</button><button class="btn" data-s="no">Agora não</button></div>`;
  document.body.appendChild(invite);
  invite.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => {
    const s = b.dataset.s;
    if (s === 'no') { ctx.declined = id; return hideInvite(); }
    joinBattle(m, s === 'x' ? null : +s);
  }));
}
function joinBattle(m, side) {
  hideInvite();
  if (m.info?.map?.id && m.info.map.id !== ctx.map.id) ctx.toast('Seu mapa é diferente do da batalha. Espere o mapa da sala carregar.', 5000);
  mount();
  redraw = null;
  root.innerHTML = `<div class="sim-setup"><div class="sim-sheet"><header><h2>Entrando na batalha</h2><button class="icb" data-act="close" aria-label="Fechar">${ph('x')}</button></header><p class="sim-sub">Esperando o anfitrião responder.</p></div></div>`;
  root.querySelector('[data-act=close]').onclick = close;
  session = new ClientSession(ctx.net, { side, hostId: m.from });
  session.battleId = battleId(m);
  session.join();
}
function mountCss() { if (!document.getElementById('simCss')) { const l = document.createElement('link'); l.id = 'simCss'; l.rel = 'stylesheet'; l.href = 'css/sim.css'; document.head.appendChild(l); } }

// =============== batalha ===============
function battleScreen(ui, grid, world) {
  const guest = ui.who === 'guest';
  U = { ...ui, grid, world, sel: new Set(), mode: 'amove', armed: null, queue: false, form: 'auto', tab: 'mover', speed: 1, areaMode: false, seenEv: 0, log: [], feed: [], labels: [], box: null, drag: null, cache: {}, hover: null, ended: false, view: null, last: performance.now() };
  root.innerHTML = `<div class="sim-battle">
    <header class="sim-top">
      <button class="icb" data-act="exit" aria-label="Sair">${ph('x')}</button>
      <div class="sim-score"><span class="s0"><b>NATO</b><em data-tk="0"></em></span><span class="sim-flags"></span><span class="s1"><em data-tk="1"></em><b>PACT</b></span></div>
      <span class="sim-clock"></span>
      <button class="icb" data-act="pause" aria-label="Pausar" ${guest ? 'disabled' : ''}>${ph('pause')}</button>
      <button class="sim-spd" data-act="speed" ${guest ? 'disabled' : ''}>1×</button>
      <button class="icb sim-logbtn" data-act="log" aria-label="Rádio">${ph('list-dashes')}</button>
    </header>
    <div class="sim-body">
      <div class="sim-stage">
        <canvas></canvas>
        <div class="sim-feed"></div>
        <div class="sim-tools">
          <button data-act="fit" title="Ver o mapa inteiro">${ph('corners-out')}</button>
          <button data-act="area" title="Selecionar área" class="only-touch">${ph('selection')}</button>
          <button data-act="help" title="Regras e comandos">${ph('question')}</button>
        </div>
        <div class="sim-bottom"><div class="sim-hint" hidden></div><div class="sim-deploy" hidden></div></div>
        <div class="sim-ctx" hidden></div>
        <div class="sim-sheetlog" hidden></div>
        <div class="sim-end" hidden></div>
      </div>
      <aside class="sim-panel">
        <div class="sim-squads"></div>
        <div class="sim-sel"></div>
        <nav class="sim-tabs">${Object.entries(ORDERS).map(([k, t]) => `<button data-tab="${k}">${t.name}</button>`).join('')}</nav>
        <div class="sim-orders"></div>
        <div class="sim-opts">
          <select data-o="form" aria-label="Formação">${FORMS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
          <select data-o="stance" aria-label="Postura">${STANCES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
          <button data-o="queue" aria-pressed="false" title="Encadear ordens: uma depois da outra">${ph('list-plus')}<span>Em fila</span></button>
        </div>
        <div class="sim-log"></div>
      </aside>
    </div>
  </div>`;
  const $ = (s) => root.querySelector(s);
  U.el = { cv: $('canvas'), feed: $('.sim-feed'), hint: $('.sim-hint'), deploy: $('.sim-deploy'), ctx: $('.sim-ctx'), squads: $('.sim-squads'), sel: $('.sim-sel'), orders: $('.sim-orders'), log: $('.sim-log'), sheetlog: $('.sim-sheetlog'), end: $('.sim-end'), flags: $('.sim-flags'), clock: $('.sim-clock'), tk: [$('[data-tk="0"]'), $('[data-tk="1"]')], pause: $('[data-act=pause]'), spd: $('[data-act=speed]') };
  root.classList.toggle('watching', U.cmd == null);          // só assistindo: sem botões de ordem
  R = createRenderer(U.el.cv);
  root.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => action(b.dataset.act)));
  root.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { U.tab = b.dataset.tab; U.cache.orders = null; }));
  $('[data-o=form]').onchange = (e) => (U.form = e.target.value);
  $('[data-o=stance]').onchange = (e) => { issue({ t: 'stance', mode: e.target.value }); };
  $('[data-o=queue]').onclick = (e) => { U.queue = !U.queue; e.currentTarget.setAttribute('aria-pressed', String(U.queue)); };
  bindCanvas(U.el.cv);
  new ResizeObserver(() => { if (R) { R.resize(); if (U.framed) R.clampCam(U.world); } }).observe(U.el.cv);
  R.resize();
  if (guest) hint('Aguarde o anfitrião começar. Você já pode posicionar sua tropa e dar ordens.', 6000);
  else if (ui.who === 'watch') hint('Você está assistindo. O computador joga pelos dois lados.', 5000);
  else hint(touch ? 'Toque num esquadrão e depois no mapa. Quando estiver pronto, toque em Começar.' : 'Selecione um esquadrão e clique com o botão direito no destino. Depois, Começar.', 7000);
  cancelAnimationFrame(raf); clearInterval(timer);
  let prev = performance.now();
  timer = setInterval(() => { const now = performance.now(); session?.step(Math.min(1.5, (now - prev) / 1000)); prev = now; }, 50);
  const loop = () => { raf = requestAnimationFrame(loop); render(); };
  loop();
}
function frameStart(v) {
  if (R.width < 20 || R.height < 20) return;                     // ainda sem tamanho: tenta no próximo quadro
  const own = [...v.units, ...v.vehicles].filter((e) => U.cmd == null || e.side === U.cmd);
  const pts = (U.cmd == null ? [] : own).map((e) => [e.x, e.y]);
  const o = v.objectives;
  if (pts.length && o.length) {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const near = o.slice().sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0];
    R.frame({ x0: Math.min(near.x, ...pts.map((p) => p[0])) - 20, x1: Math.max(near.x, ...pts.map((p) => p[0])) + 20, y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])) }, U.world, 30);
  } else R.frame({ x0: 0, y0: 0, x1: U.world.w, y1: U.world.h }, U.world, 10);
  U.framed = true;
}

const deployArea = (v) => (v.phase !== 'deploy' || U.cmd == null ? null : session.battle ? session.deploy.area(U.cmd) : session.info?.areas?.[U.cmd] || null);

function render() {
  if (!U || !session) return;
  const v = session.view(U.side);
  if (!v) return;
  U.view = v;
  if (!U.framed) { hud(v); frameStart(v); }                     // o HUD vem antes: a barra de preparação muda o enquadramento
  // quem sumiu da seleção (morreu, embarcou) sai dela
  if (U.sel.size) { const ok = new Set([...v.units.filter((u) => u.st === 'ok' && !u.veh && u.own).map((u) => u.id), ...v.vehicles.filter((x) => !x.dead && x.own).map((x) => x.id)]); for (const id of U.sel) if (!ok.has(id)) U.sel.delete(id); }
  const area = deployArea(v);
  const armed = U.armed && BY_ID[U.armed];
  R.draw({ view: v, side: U.side, img: ctx.img(), world: U.world, grid: U.grid, sel: U.sel, colors: ctx.colors(), labels: U.labels, area, areaSide: U.cmd, box: U.box,
    preview: armed?.radius && U.hover ? { x: U.hover[0], y: U.hover[1], r: armed.radius, color: '#ff6a3d' } : U.drag ? { x: U.drag.x, y: U.drag.y, r: 10 } : null });
  const now = performance.now();
  if (now - (U.hudAt || 0) > 160) { U.hudAt = now; hud(v); }
}

function hud(v) {
  const set = (key, el, html) => { if (U.cache[key] !== html) { U.cache[key] = html; el.innerHTML = html; } };
  const plain = v.mode !== 'conquest';                          // treino e eliminação não têm tickets nem pontos
  root.classList.toggle('plain', plain);
  set('tk0', U.el.tk[0], plain ? '' : String(v.tickets[0])); set('tk1', U.el.tk[1], plain ? '' : String(v.tickets[1]));
  set('flags', U.el.flags, plain ? `<span class="sim-mode">${v.mode === 'free' ? 'Treino' : 'Eliminação'}</span>`
    : v.objectives.map((o, i) => `<i class="${o.owner === null ? '' : 'o' + o.owner}" title="${esc(o.n)}">${String.fromCharCode(65 + i)}</i>`).join(''));
  set('clock', U.el.clock, mmss(v.time | 0));
  set('pause', U.el.pause, ph(v.paused ? 'play' : 'pause'));
  set('spd', U.el.spd, `${v.speed}×`);
  const alive = v.units.filter((u) => u.own && u.st === 'ok' && (U.cmd == null || u.side === U.cmd)), veh = v.vehicles.filter((x) => x.own && !x.dead && (U.cmd == null || x.side === U.cmd));
  squads(v, alive, veh, set);
  selection(v, alive, veh, set);
  orders(v, set);
  radio(v, set);
  deployBar(v, set);
  if (v.over && !U.ended) { U.ended = true; endScreen(v); }
}

function groupsOf(v) {
  const m = new Map(), side = U.cmd ?? 0;
  const roster = session.roster;
  for (const r of roster.u) if (r[1] === side && r[2] !== 'crew') { const g = m.get(r[3]) || { name: r[3], total: 0, ids: [] }; g.total++; m.set(r[3], g); }
  for (const u of v.units) if (u.own && u.side === side && u.st === 'ok' && !u.veh && u.type !== 'crew') m.get(u.squad)?.ids.push(u.id);
  const order = ['Comando', 'Alfa', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Recon'];
  const list = [...m.values()].sort((a, b) => (order.indexOf(a.name) + 1 || 50) - (order.indexOf(b.name) + 1 || 50));
  const vehs = v.vehicles.filter((x) => x.own && x.side === side && !x.dead);
  if (roster.v.some((r) => r[1] === side)) list.push({ name: 'Blindados', total: roster.v.filter((r) => r[1] === side).length, ids: vehs.map((x) => x.id) });
  // tropa desembarcada de blindado (tripulação a pé) também precisa de um grupo
  const crew = v.units.filter((u) => u.own && u.side === side && u.st === 'ok' && !u.veh && u.type === 'crew').map((u) => u.id);
  if (crew.length) list.push({ name: 'Tripulação', total: crew.length, ids: crew });
  return list;
}
function squads(v, alive, veh, set) {
  if (U.cmd == null) return set('squads', U.el.squads, '<span class="sim-watch">Assistindo</span>');
  const groups = (U.groups = groupsOf(v)), all = [...alive.filter((u) => !u.veh).map((u) => u.id), ...veh.map((x) => x.id)];
  const chip = (name, ids, total, i) => `<button data-g="${i}" class="${ids.length && ids.every((id) => U.sel.has(id)) && (i >= 0 ? true : U.sel.size === ids.length) ? 'on' : ''}" ${ids.length ? '' : 'disabled'}>${esc(name)}<b>${ids.length}${total ? `<small>/${total}</small>` : ''}</b></button>`;
  const sw = U.who === 'both' ? `<button data-g="sw" class="sim-switch s${U.cmd}">${SIDES[U.cmd].name}${ph('arrows-clockwise')}</button>` : '';
  set('squads', U.el.squads, sw + chip('Todos', all, 0, -1) + groups.map((g, i) => chip(g.name, g.ids, g.total, i)).join(''));
  U.el.squads.onclick = (e) => {
    const b = e.target.closest('button[data-g]'); if (!b) return;
    if (b.dataset.g === 'sw') { U.cmd = 1 - U.cmd; U.sel.clear(); U.cache = {}; return; }
    const i = +b.dataset.g, ids = i < 0 ? [...U.view.units.filter((u) => u.own && u.side === U.cmd && u.st === 'ok' && !u.veh).map((u) => u.id), ...U.view.vehicles.filter((x) => x.own && x.side === U.cmd && !x.dead).map((x) => x.id)] : U.groups[i].ids;
    const same = ids.length === U.sel.size && ids.every((id) => U.sel.has(id));
    if (e.shiftKey) ids.forEach((id) => U.sel.add(id));
    else if (same) return centerOn(ids);
    else U.sel = new Set(ids);
    U.armed = null; hud(U.view);
  };
}
function picked(v = U.view) { return [...v.units.filter((u) => U.sel.has(u.id)), ...v.vehicles.filter((x) => U.sel.has(x.id))]; }
function selection(v, alive, veh, set) {
  const list = picked(v);
  if (!list.length) return set('sel', U.el.sel, `<p class="sim-empty">${U.cmd == null ? `${touch ? 'Toque' : 'Clique'} num aviso do rádio para olhar de perto.` : 'Nada selecionado.'}</p>`);
  const inf = list.filter((e) => e.kind !== 'veh'), vehicles = list.filter((e) => e.kind === 'veh');
  const title = list.length === 1 ? list[0].name : new Set(list.map((e) => e.squad)).size === 1 ? list[0].squad : `${list.length} selecionados`;
  const bits = [];
  if (inf.length) {
    const down = inf.filter((u) => u.supp > 0.35).length, hurt = inf.filter((u) => u.hurt).length;
    const ammo = (k) => inf.reduce((s, u) => s + (u.ammo?.[k] || 0), 0);
    if (inf.length > 1) bits.push(`${inf.length} a pé`);
    else bits.push(`${UNITS[inf[0].type].name}, ${inf[0].squad}`);
    if (ammo('rocket')) bits.push(`${ammo('rocket')} foguetes`);
    if (down) bits.push(`<em>${down} sob fogo</em>`);
    if (hurt) bits.push(`${hurt} com ferimento`);
  }
  for (const x of vehicles.slice(0, 3)) bits.push(`${esc(x.name)}: ${[!x.mob && '<em>não anda</em>', !x.gun && VEHICLES[x.type].cannon && '<em>sem armamento</em>', !x.driver && '<em>sem motorista</em>', !x.gunner && VEHICLES[x.type].crew.includes('gunner') && '<em>sem atirador</em>', VEHICLES[x.type].seats ? `${x.pax} a bordo` : ''].filter(Boolean).join(', ') || 'inteiro'}`);
  set('sel', U.el.sel, `<div><b>${esc(title)}</b><span>${bits.join(' · ')}</span></div><button data-s="center" aria-label="Centralizar">${ph('target')}</button><button data-s="clear" aria-label="Limpar seleção">${ph('x')}</button>`);
  U.el.sel.onclick = (e) => { const b = e.target.closest('[data-s]'); if (!b) return; if (b.dataset.s === 'clear') { U.sel.clear(); U.armed = null; } else centerOn([...U.sel]); hud(U.view); };
}
function orders(v, set) {
  const list = picked(v), inf = list.filter((e) => e.kind !== 'veh'), veh = list.filter((e) => e.kind === 'veh');
  const dead = U.cmd == null || v.over;
  root.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === U.tab));
  const ammo = (k) => inf.reduce((s, u) => s + (u.ammo?.[k] || 0), 0);
  const fire = list.length && new Set(list.map((e) => e.fire)).size === 1 ? list[0].fire : null;
  const html = ORDERS[U.tab].list.map((o) => {
    let off = dead || !list.length, badge = '';
    if (o.sup) {
      const s = v.support?.[o.sup];
      const radio = v.units.some((u) => u.own && u.side === U.cmd && u.st === 'ok' && UNITS[u.type].radio);
      off = dead || !s || !s.left || s.wait > 0 || !radio;
      badge = !s ? '' : !radio ? 'sem rádio' : s.wait > 0 && s.left ? `${s.wait}s` : `${s.left}×`;
    } else if (!off) {
      if (o.id === 'demolish' || o.id === 'repair' || o.id.startsWith('build')) off = !inf.some((u) => u.type === 'eng');
      if (o.id === 'treat') off = !inf.some((u) => u.type === 'medic');
      if (o.id === 'disembark') off = !veh.some((x) => x.pax);
      if (o.id === 'cannon') off = !veh.some((x) => VEHICLES[x.type].cannon && x.gun && x.gunner);
      if (o.id === 'bail') off = !veh.length;
      if (o.id === 'embark' || o.id === 'dig') off = !inf.length;
      if (o.ammo) { const n = ammo(o.ammo) + (o.id === 'smoke' ? veh.reduce((s, x) => s + (x.smoke || 0), 0) : 0); badge = n ? String(n) : ''; off = off || !n; }
    }
    const on = (o.mode && U.mode === o.id && !U.armed) || U.armed === o.id || (o.state && fire === o.state);
    return `<button data-ord="${o.id}" class="${on ? 'on' : ''}" ${off ? 'disabled' : ''} title="${esc((o.tip || o.label) + (o.key && !touch ? ` (${o.key.toUpperCase()})` : ''))}">${ph(o.icon)}<span>${o.label}</span>${badge ? `<b>${badge}</b>` : ''}</button>`;
  }).join('');
  set('orders', U.el.orders, html);
  U.el.orders.onclick = (e) => { const b = e.target.closest('[data-ord]'); if (b && !b.disabled) choose(b.dataset.ord); };
}
function radio(v, set) {
  const list = session.local ? v.events : session.events;
  for (const e of list) if (e.n > U.seenEv) { U.seenEv = e.n; U.log.unshift(e); U.feed.push({ ...e, at: performance.now() }); }
  if (U.log.length > 80) U.log.length = 80;
  U.feed = U.feed.filter((e) => performance.now() - e.at < 6500).slice(-3);
  const line = (e, time) => `<button data-n="${e.n}" class="k-${e.kind}">${time ? `<time>${mmss(e.t | 0)}</time>` : ''}<i class="s${e.side}"></i><span>${esc(e.text)}</span></button>`;
  set('feed', U.el.feed, U.feed.map((e) => line(e, false)).join(''));
  const full = U.log.length ? U.log.map((e) => line(e, true)).join('') : '<p class="sim-empty">Nada no rádio ainda.</p>';
  set('log', U.el.log, full);
  if (!U.el.sheetlog.hidden) set('sheetlog', U.el.sheetlog, `<header><b>Rádio</b><button data-close aria-label="Fechar">${ph('x')}</button></header><div>${full}</div>`);
  const go = (ev) => {
    if (ev.target.closest('[data-close]')) { U.el.sheetlog.hidden = true; return; }
    const b = ev.target.closest('[data-n]'); if (!b) return;
    const e = U.log.find((x) => x.n === +b.dataset.n); if (!e) return;
    R.cam.x = e.x; R.cam.y = e.y; R.cam.s = Math.max(R.cam.s, 2.4); R.clampCam(U.world); U.el.sheetlog.hidden = true;
  };
  U.el.feed.onclick = U.el.log.onclick = U.el.sheetlog.onclick = go;
}
function deployBar(v, set) {
  const el = U.el.deploy;
  if (v.phase !== 'deploy' || U.cmd == null) { el.hidden = true; R.pad.b = 0; return; }
  el.hidden = false;
  const host = session instanceof HostSession, guest = !session.local;
  const players = host ? [...session.players.values()].map((p) => `${esc(p.name)} <small>${p.side === null ? 'assiste' : SIDES[p.side].name}</small>`).join(', ') : '';
  set('deploy', el, `    ${host ? `<p class="sim-players">${players || 'Ninguém entrou ainda. Quem está na sala recebe o convite.'}</p>` : ''}
    ${guest ? '<p class="sim-players">Esperando o anfitrião começar.</p>' : `<button class="btn primary" data-start>${ph('play')}Começar batalha</button>`}`);
  R.pad.b = el.offsetHeight + 10;
  el.onclick = (e) => { if (e.target.closest('[data-start]')) startBattle(); };
}
function startBattle() {
  if (!session || session.phase !== 'deploy') return;
  session.start();
  hint('', 0);
}
function endScreen(v) {
  hint('', 0); closeCtx(); U.armed = null;
  const w = v.over.winner, st = v.stats || [{}, {}];
  const title = w === null || w === undefined ? 'Empate' : `${SIDES[w].name} venceu`;
  const row = (label, k) => `<tr><th>${label}</th><td>${st[0][k] ?? '-'}</td><td>${st[1][k] ?? '-'}</td></tr>`;
  U.el.end.hidden = false;
  U.el.end.innerHTML = `<div class="sim-sheet"><h2 class="${w === null ? '' : 's' + w}">${title}</h2><p class="sim-sub">${esc(v.over.why)}. Duração ${mmss(v.time | 0)}.</p>
    <table><tr><th></th><th>NATO</th><th>PACT</th></tr>${row('Mortos', 'dead')}${row('Feridos', 'wounded')}${row('Veículos perdidos', 'vehicles')}${v.mode === 'conquest' ? `<tr><th>Tickets</th><td>${v.tickets[0]}</td><td>${v.tickets[1]}</td></tr>` : ''}</table>
    <div class="sim-endbtns">${session.local && !(session instanceof HostSession) ? '<button class="btn primary" data-e="again">Nova batalha</button>' : ''}<button class="btn" data-e="look">Ver o mapa</button><button class="btn" data-e="exit">Sair</button></div></div>`;
  U.el.end.onclick = (e) => { const b = e.target.closest('[data-e]'); if (!b) return; if (b.dataset.e === 'look') U.el.end.hidden = true; else if (b.dataset.e === 'again') setupScreen(); else close(); };
}

// =============== ações ===============
function action(a) {
  if (a === 'exit') askExit();
  else if (a === 'pause' && session.local) { session.paused = !session.paused; session.frameNow?.(); }
  else if (a === 'speed' && session.local) { session.speed = session.speed >= 8 ? 1 : session.speed * 2; }
  else if (a === 'fit') R.frame({ x0: 0, y0: 0, x1: U.world.w, y1: U.world.h }, U.world, 10);
  else if (a === 'area') { U.areaMode = !U.areaMode; root.querySelector('[data-act=area]').classList.toggle('on', U.areaMode); hint(U.areaMode ? 'Arraste para marcar uma área.' : '', 3000); }
  else if (a === 'log') { U.el.sheetlog.hidden = !U.el.sheetlog.hidden; U.cache.sheetlog = null; hud(U.view); }
  else if (a === 'help') { const box = document.createElement('div'); box.className = 'sim-modal'; box.innerHTML = `<div class="sim-sheet"><header><h2>Regras e comandos</h2><button class="icb" aria-label="Fechar">${ph('x')}</button></header>${helpHtml()}</div>`; root.appendChild(box); box.onclick = (e) => { if (e.target === box || e.target.closest('.icb')) box.remove(); }; }
}
function hint(text, ms = 3500) {
  const el = U?.el.hint; if (!el) return;
  clearTimeout(U.hintT);
  el.hidden = !text; el.textContent = text;
  if (text && ms) U.hintT = setTimeout(() => (el.hidden = true), ms);
}
function issue(c, ids = [...U.sel]) {
  if (U.cmd == null) return;
  if (U.queue && !c.queue) c.queue = true;
  const note = session.command(U.cmd, ids, c);
  if (note) hint(note, 3200);
  session.frameNow?.();
  U.cache.orders = null;
}
function choose(id) {
  const o = BY_ID[id];
  if (o.mode) { U.mode = id; U.armed = null; hint(`${o.label}: ${touch ? 'toque no destino' : 'botão direito no destino'}.`, 2500); }
  else if (o.now) {
    const [t, mode] = id.split(':');
    issue(mode ? { t, mode } : { t });
    U.armed = null;
  } else if (U.armed === id) { U.armed = null; hint('', 0); }
  else {
    U.armed = id;
    hint(`${o.label}: ${TAP} ${o.target === 'enemy' ? 'no inimigo' : o.target === 'own' ? 'na tropa ou veículo seu' : o.target === 'ownveh' ? 'no veículo' : 'no lugar'}.`, 6000);
  }
  U.cache.orders = null; hud(U.view);
}
/** dá a ordem de id no ponto (e, se houver, na tropa tocada) */
function apply(id, x, y, hit, queue) {
  const [t, arg] = id.split(':');
  const c = { t, x, y, formation: U.form, queue };
  if (t === 'sup') { issue({ t: 'support', kind: arg, x, y }, []); return true; }
  if (t === 'build') c.kind = arg;
  if (t === 'attack') { if (!hit || hit.own) { hint(`${touch ? 'Toque' : 'Clique'} num inimigo visível`); return false; } c.id = hit.e.id; }
  if (t === 'follow' || t === 'embark') { if (!hit || !hit.own) { hint(`${touch ? 'Toque' : 'Clique'} numa tropa ou veículo seu`); return false; } c.id = hit.e.id; }
  if (t === 'embark' && hit.e.kind !== 'veh') { hint(`${touch ? 'Toque' : 'Clique'} num veículo`); return false; }
  if (t === 'repair') { if (hit?.own && hit.e.kind === 'veh') c.id = hit.e.id; }
  if (t === 'treat' && hit?.own) c.id = hit.e.id;
  let ids = [...U.sel];
  if (t === 'follow' || t === 'embark') ids = ids.filter((i) => i !== c.id);
  issue(c, ids);
  return true;
}

// =============== toque e mouse ===============
function hitTest(sx, sy) {
  const v = U.view, slack = touch ? 7 : 3;
  let best = null, bd = Infinity;
  for (const e of v.vehicles) {
    const [x, y] = R.toScreen(e.x, e.y), d = Math.hypot(x - sx, y - sy), r = Math.max(13, VEHICLES[e.type].size * R.cam.s * 0.6) + slack;
    if (d < r && d - 4 < bd) { bd = d - 4; best = { e, own: U.cmd != null && e.side === U.cmd && !e.dead, veh: true }; }
  }
  for (const e of v.units) {
    if (e.veh || e.st === 'dead') continue;
    const [x, y] = R.toScreen(e.x, e.y), d = Math.hypot(x - sx, y - sy);
    if (d < R.unitRadius() + slack + 3 && d < bd) { bd = d; best = { e, own: U.cmd != null && e.side === U.cmd, down: e.st === 'down' }; }
  }
  if (best && U.who === 'both' && !best.own && !U.sel.size && best.e.side !== U.cmd && !best.e.dead) { U.cmd = best.e.side; best.own = true; U.cache = {}; }
  return best;
}
const labelHit = (sx, sy) => U.labels.find((l) => l.side === U.cmd && Math.abs(l.x - sx) < l.w / 2 + 3 && Math.abs(l.y - sy) < l.h / 2 + 5);
function selectSquad(name, add) {
  const ids = name === 'Blindados' ? U.view.vehicles.filter((x) => x.own && x.side === U.cmd && !x.dead).map((x) => x.id) : U.view.units.filter((u) => u.own && u.side === U.cmd && u.squad === name && u.st === 'ok' && !u.veh).map((u) => u.id);
  U.sel = add ? new Set([...U.sel, ...ids]) : new Set(ids);
}
function centerOn(ids) {
  const set = new Set(ids), list = [...U.view.units, ...U.view.vehicles].filter((e) => set.has(e.id));
  if (!list.length) return;
  R.cam.x = list.reduce((s, e) => s + e.x, 0) / list.length; R.cam.y = list.reduce((s, e) => s + e.y, 0) / list.length;
  R.cam.s = Math.max(R.cam.s, 2.4); R.clampCam(U.world);
}
function tap(sx, sy, { shift = false, right = false } = {}) {
  const [x, y] = R.toWorld(sx, sy), v = U.view;
  closeCtx();
  if (v.over) return;
  const hit = hitTest(sx, sy), label = !hit && labelHit(sx, sy);
  if (right) {
    if (!U.sel.size) return;
    if (hit && !hit.own) return void apply('attack', x, y, hit, shift);
    if (hit?.veh && hit.own && picked().some((e) => e.kind !== 'veh')) return void apply(!hit.e.mob || !hit.e.gun ? 'repair' : 'embark', x, y, hit, shift);
    if (hit?.down && hit.own) return void apply('treat', x, y, hit, shift);
    return void apply(U.armed || U.mode, x, y, hit, shift);
  }
  if (U.armed) {
    const o = BY_ID[U.armed];
    if (apply(U.armed, x, y, hit, shift)) { if (!shift) U.armed = null; hint('', 0); U.cache.orders = null; if (o.sup) U.hover = null; }
    return;
  }
  if (label) { selectSquad(label.squad, shift); hud(v); return; }
  const now = performance.now(), dbl = now - (U.tapAt || 0) < 340 && Math.hypot(sx - U.tapX, sy - U.tapY) < 24;
  U.tapAt = now; U.tapX = sx; U.tapY = sy;
  if (hit && hit.own && !hit.down) {
    if (dbl) selectSquad(hit.e.squad, shift);
    else if (shift) U.sel.has(hit.e.id) ? U.sel.delete(hit.e.id) : U.sel.add(hit.e.id);
    else U.sel = new Set([hit.e.id]);
    hud(v); return;
  }
  if (!U.sel.size) return;
  if (hit && !hit.own) return void apply('attack', x, y, hit, false);
  if (hit?.down && hit.own) return void apply('treat', x, y, hit, false);
  if (!touch) { U.sel.clear(); hud(v); return; }                  // no PC o clique esquerdo só seleciona
  const area = deployArea(v);
  if (area && x >= area.x0 && x <= area.x1 && y >= area.y0 && y <= area.y1) { session.move(U.cmd, [...U.sel], x, y); session.frameNow?.(); return; }
  apply(U.mode, x, y, null, shift);
}
function closeCtx() { if (U) U.el.ctx.hidden = true; }
function openCtx(sx, sy) {
  if (U.cmd == null || U.view.over) return;
  const [x, y] = R.toWorld(sx, sy), hit = hitTest(sx, sy), list = picked();
  if (!list.length) { if (hit?.own) { U.sel = new Set([hit.e.id]); hud(U.view); } return; }
  const has = (f) => list.some(f), inf = (e) => e.kind !== 'veh';
  let ids;
  if (hit && !hit.own) ids = ['attack', 'suppress', 'grenade', 'sup:arty'];
  else if (hit?.veh && hit.own) ids = ['embark', 'repair', 'follow'];
  else if (hit?.down) ids = ['treat'];
  else ids = ['amove', 'move', 'run', 'sneak', 'retreat', 'watch', 'suppress', 'smoke', 'grenade', 'sup:arty', 'sup:air', 'build:at'];
  ids = ids.filter((id) => !((id === 'build:at' || id === 'repair') && !has((e) => e.type === 'eng')) && !(id === 'grenade' && !has((e) => inf(e) && e.ammo?.frag)) && !(id === 'embark' && !has(inf)) && !(id === 'treat' && !has((e) => e.type === 'medic')));
  const box = U.el.ctx;
  box.innerHTML = ids.map((id) => `<button data-c="${id}">${ph(BY_ID[id].icon)}<span>${BY_ID[id].label}</span></button>`).join('') + (hit?.veh && hit.own ? `<button data-c="pick">${ph('selection')}<span>Selecionar ${esc(hit.e.name)}</span></button>` : '');
  box.hidden = false;
  const w = box.offsetWidth, h = box.offsetHeight;
  box.style.left = clamp(sx - w / 2, 6, Math.max(6, R.width - w - 6)) + 'px';
  box.style.top = clamp(sy + 14, 6, Math.max(6, R.height - h - 6)) + 'px';
  box.onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; closeCtx(); if (b.dataset.c === 'pick') { U.sel = new Set([hit.e.id]); } else { apply(b.dataset.c, x, y, hit, false); hint(`${BY_ID[b.dataset.c].label}: ordem dada.`, 1800); } hud(U.view); };
}

function bindCanvas(cv) {
  const pts = new Map();
  let g = null;                                                   // gesto atual
  const at = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    const p = at(e); pts.set(e.pointerId, p);
    closeCtx();
    if (pts.size === 2) { const [a, b] = [...pts.values()]; clearTimeout(g?.press); g = { type: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; U.box = null; U.drag = null; return; }
    g = { type: 'wait', x: p[0], y: p[1], lx: p[0], ly: p[1], button: e.button, mouse: e.pointerType === 'mouse', shift: e.shiftKey };
    if (!g.mouse) g.press = setTimeout(() => { if (g && g.type === 'wait') { g.type = 'done'; navigator.vibrate?.(12); openCtx(g.x, g.y); } }, 480);
  });
  cv.addEventListener('pointermove', (e) => {
    const p = at(e);
    U.hover = R.toWorld(p[0], p[1]);
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, p);
    if (!g) return;
    if (g.type === 'pinch') {
      if (pts.size < 2) return;
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      R.cam.x -= (m[0] - g.m[0]) / R.cam.s; R.cam.y -= (m[1] - g.m[1]) / R.cam.s;
      if (g.d > 10) R.zoomAt(d / g.d, m[0], m[1], U.world);
      g.d = d; g.m = m; return;
    }
    if (g.type === 'wait' && Math.hypot(p[0] - g.x, p[1] - g.y) > (g.mouse ? 5 : 9)) {
      clearTimeout(g.press);
      const hit = U.view.phase === 'deploy' && g.button === 0 ? hitTest(g.x, g.y) : null;
      if (hit?.own) { g.type = 'squad'; if (!U.sel.has(hit.e.id)) selectSquad(hit.veh ? 'Blindados' : hit.e.squad, false); if (hit.veh) U.sel = new Set([hit.e.id]); }
      else if (U.cmd != null && ((g.mouse && g.button === 0) || (!g.mouse && U.areaMode))) g.type = 'box';
      else g.type = 'pan';
    }
    if (g.type === 'pan') { R.cam.x -= (p[0] - g.lx) / R.cam.s; R.cam.y -= (p[1] - g.ly) / R.cam.s; R.clampCam(U.world); }
    else if (g.type === 'box') U.box = { x0: Math.min(g.x, p[0]), y0: Math.min(g.y, p[1]), x1: Math.max(g.x, p[0]), y1: Math.max(g.y, p[1]) };
    else if (g.type === 'squad') { const [x, y] = R.toWorld(p[0], p[1]); U.drag = { x, y }; }
    g.lx = p[0]; g.ly = p[1];
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (!g) return;
    clearTimeout(g.press);
    if (g.type === 'pinch') { if (!pts.size) g = null; return; }
    if (e.type === 'pointerup') {
      if (g.type === 'wait') tap(g.x, g.y, { shift: g.shift, right: g.button === 2 });
      else if (g.type === 'box' && U.box) {
        const b = U.box, ids = [...U.view.units.filter((u) => u.st === 'ok' && !u.veh && u.side === U.cmd), ...U.view.vehicles.filter((x) => !x.dead && x.side === U.cmd)]
          .filter((en) => { const [x, y] = R.toScreen(en.x, en.y); return x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1; }).map((en) => en.id);
        U.sel = new Set(g.shift ? [...U.sel, ...ids] : ids);
        if (U.areaMode) action('area');
        hud(U.view);
      } else if (g.type === 'squad' && U.drag) { const note = session.move(U.cmd, [...U.sel], U.drag.x, U.drag.y); if (note) hint(note); session.frameNow?.(); }
    }
    U.box = null; U.drag = null; g = null;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const p = at(e); R.zoomAt(Math.exp(-e.deltaY * 0.0015), p[0], p[1], U.world); }, { passive: false });
}

function onKey(e) {
  if (!root) return;
  if (/input|select|textarea/i.test(e.target.tagName)) return;
  e.stopImmediatePropagation();
  if (!U) { if (e.key === 'Escape') close(); return; }
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); if (U.view?.phase === 'deploy') startBattle(); else action('pause'); }
  else if (k === 'escape') { if (!U.el.ctx.hidden) closeCtx(); else if (U.armed) { U.armed = null; hint('', 0); } else U.sel.clear(); hud(U.view); }
  else if (k === '+' || k === '=') R.zoomAt(1.25, R.width / 2, R.height / 2, U.world);
  else if (k === '-') R.zoomAt(0.8, R.width / 2, R.height / 2, U.world);
  else if (k.startsWith('arrow')) { e.preventDefault(); const d = 80 / R.cam.s; if (k === 'arrowleft') R.cam.x -= d; if (k === 'arrowright') R.cam.x += d; if (k === 'arrowup') R.cam.y -= d; if (k === 'arrowdown') R.cam.y += d; R.clampCam(U.world); }
  else if (/^[0-9]$/.test(k) && U.cmd != null) {
    const i = k === '0' ? -1 : +k - 1, g = i < 0 ? null : U.groups?.[i];
    const ids = i < 0 ? [...U.view.units.filter((u) => u.side === U.cmd && u.st === 'ok' && !u.veh), ...U.view.vehicles.filter((x) => x.side === U.cmd && !x.dead)].map((x) => x.id) : g?.ids || [];
    if (ids.length && ids.every((id) => U.sel.has(id)) && ids.length === U.sel.size) centerOn(ids); else U.sel = new Set(ids);
    hud(U.view);
  } else if (k === 'q') root.querySelector('[data-o=queue]').click();
  else {
    const o = ALL.find((x) => x.key === k);
    if (o && U.sel.size) choose(o.id);
  }
}
