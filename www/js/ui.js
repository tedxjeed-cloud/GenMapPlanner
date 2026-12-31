// Interface: ferramentas, painéis, mapas, sala (rede) e planos.
import { now, S, on, emit, applyOps, commit, live, pushUndo, undo, redo, canUndo, canRedo, canEdit, uid, clone, replaceLocal, resetHistory, listObjects } from './state.js';
import { ICONS, CATS, COLORS, ICON_BY_ID, iconUri, registerIcon, removeIcon, customIcons } from './icons.js';
import { defaultFov, fovToBroken, fovToCone, fovRotate, fovMid, fovAddPoint, fovRemovePoint, setGrid, setUiScale, initCanvas, hooks, setMapBitmap, fitView, zoomAt, centerOn, redraw, addPing, setCursor, gridRef, placeMark, placeCall, toMap } from './canvas.js';
import { MARKS, CALLS, ARTY_R, TIMING_DEFAULT, fmtAge, isExpired, endTime, markIconUrl } from './marks.js';
import { BUNDLED, MAP_ALIAS, loadImage, buildMapBitmap, fileToMapData, maxFactor } from './maps.js';
import { Net, normalizeUrl, resolveCode, extractCode } from './net.js';
import { buildPlan, parsePlan, planToCode, codeToPlan, saveFile, shareText, pickFile, readText, autosave, loadAutosave, backupBeforeJoin } from './plan.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: (k, d) => { try { const v = localStorage.getItem('mgp.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('mgp.' + k, JSON.stringify(v)); } catch {} } };

// ---------- identidade e preferências ----------
S.me.id = store.get('id', null) || (crypto.randomUUID ? crypto.randomUUID() : uid() + uid());
store.set('id', S.me.id);
S.me.name = store.get('name', '');
const prefs = { res: store.get('res', '2'), sharp: store.get('sharp', true) };
S.color = store.get('color', COLORS[0].c);
S.grid = store.get('grid', false);
S.opts.size = store.get('usize', 0.35);

let toastT;
function toast(msg, ms = 2800) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => (t.style.display = 'none'), ms); }
function busy(on_, txt) { $('#busy').hidden = !on_; if (txt) $('#busyTxt').textContent = txt; }

// ---------- diálogos ----------
$$('dialog').forEach((d) => $$('.close', d).forEach((b) => b.addEventListener('click', () => d.close())));
function askText(title, initial) {
  return new Promise((res) => {
    const d = $('#dText'); $('#dTextTitle').textContent = title; const inp = $('#dTextIn'); inp.value = initial || '';
    let val = null;
    const ok = () => { val = inp.value.trim(); d.close(); };
    $('#dTextOk').onclick = ok;
    d.onclose = () => res(val);
    d.showModal(); setTimeout(() => inp.focus(), 50);
  });
}
hooks.askText = askText; hooks.toast = toast;

// ---------- mapa ----------
let baseImg = null, mapToken = 0;
async function setMap(ref, { broadcast = false } = {}) {
  const tk = ++mapToken;
  if (MAP_ALIAS[ref.id]) ref = { id: MAP_ALIAS[ref.id] };
  const b = BUNDLED.find((x) => x.id === ref.id);
  const src = ref.data || (b && b.src);
  if (!src) { toast('Mapa "' + (ref.name || ref.id) + '" não está disponível neste dispositivo'); return false; }
  busy(true, 'Carregando mapa…');
  try {
    const img = await loadImage(src);
    if (tk !== mapToken) return false;
    baseImg = img;
    S.mapRef = { id: ref.id, name: (b && b.name) || ref.name || 'Mapa personalizado', ...(ref.data ? { data: ref.data } : {}) };
    S.map = { id: ref.id, name: S.mapRef.name, w: (b && b.lw) || img.naturalWidth, h: (b && b.lh) || img.naturalHeight };
    $('#mapName').textContent = S.mapRef.name;
    setGrid(b ? b.grid : null);
    await rebuildBitmap(false, tk);
    if (broadcast && net.isOpen && S.isHost) net.send({ t: 'map', map: S.mapRef });
    autosave();
    return true;
  } catch (e) { toast(e.message); return false; } finally { if (tk === mapToken) busy(false); }
}
async function rebuildBitmap(keepView, tk = mapToken) {
  if (!baseImg) return;
  busy(true, 'Aplicando resolução…');
  const r = await buildMapBitmap(baseImg, +prefs.res, prefs.sharp);
  if (tk !== mapToken) return;
  setMapBitmap(r.source, S.map.w, S.map.h, keepView);
  const w = r.source.width || r.source.naturalWidth, h = r.source.height || r.source.naturalHeight;
  $('#resInfo').textContent = `Resolução em uso: ${r.factor.toFixed(r.factor % 1 ? 1 : 0)}× — ${w}×${h} px` + (+prefs.res > r.factor + 0.01 ? ` (limitado de ${prefs.res}× por memória)` : '');
  busy(false);
}
function renderMapList() {
  $('#mapList').innerHTML = BUNDLED.map((b) => `<div class="m ${S.mapRef && S.mapRef.id === b.id ? 'on' : ''}" data-id="${b.id}"><img src="${b.src}" alt=""><div>${esc(b.name)}</div></div>`).join('') +
    (S.mapRef && S.mapRef.data ? `<div class="m on"><div style="width:70px;text-align:center">🖼</div><div>${esc(S.mapRef.name)} (personalizado)</div></div>` : '');
  $$('#mapList .m[data-id]').forEach((el) => (el.onclick = async () => {
    if (!mapAllowed()) return;
    const b = BUNDLED.find((x) => x.id === el.dataset.id);
    if (await setMap({ id: b.id, name: b.name }, { broadcast: true })) { renderMapList(); $('#dMap').close(); }
  }));
}
const mapAllowed = () => { if (S.connected && !S.isHost) { toast('Só o host pode trocar o mapa da sala'); return false; } return true; };
$('#btnMap').onclick = () => { renderMapList(); $('#selRes').value = prefs.res; $('#optSharp').checked = prefs.sharp; $('#dMap').showModal(); };
$('#selRes').onchange = async (e) => { prefs.res = e.target.value; store.set('res', prefs.res); await rebuildBitmap(true); };
$('#optSharp').onchange = async (e) => { prefs.sharp = e.target.checked; store.set('sharp', prefs.sharp); await rebuildBitmap(true); };
$('#btnOpenMap').onclick = async () => {
  if (!mapAllowed()) return;
  const f = await pickFile('image/*'); if (!f) return;
  busy(true, 'Lendo imagem…');
  try {
    const m = await fileToMapData(f);
    const name = f.name.replace(/\.[^.]+$/, '') || 'Mapa personalizado';
    if (await setMap({ id: 'custom-' + uid(), name, data: m.data }, { broadcast: true })) { renderMapList(); $('#dMap').close(); }
  } catch (e) { toast('Erro ao abrir imagem: ' + e.message); } finally { busy(false); }
};

// ---------- ferramentas ----------
const TOOL_KEYS = { b: 'block', r: 'rect', c: 'mark', f: 'mark', v: 'select', h: 'pan', u: 'unit', p: 'draw', l: 'line', a: 'arrow', o: 'circle', t: 'text', e: 'erase', g: 'ping' };
$('#nextLabel').value = S.nextLabel = store.get('nextLabel', '');
$('#nextLabel').oninput = (e) => { S.nextLabel = e.target.value; store.set('nextLabel', S.nextLabel); };
hooks.onUnitPlaced = () => {
  const m = S.nextLabel.match(/^(.*?)(\d+)$/);
  if (m) { S.nextLabel = m[1] + (+m[2] + 1); $('#nextLabel').value = S.nextLabel; store.set('nextLabel', S.nextLabel); }
};
$('#showLabels').checked = S.showLabels = store.get('showLabels', true);
$('#showLabels').onchange = (e) => { S.showLabels = e.target.checked; store.set('showLabels', S.showLabels); redraw(); };
// ---- tempos do apoio de fogo (editáveis) ----
S.timing = store.get('timing', TIMING_DEFAULT);
const timingInputs = { '#tArtyD': ['arty', 'delay'], '#tArtyL': ['arty', 'dur'], '#tAirD': ['air', 'delay'], '#tAirL': ['air', 'dur'] };
for (const [sel, [k, f]] of Object.entries(timingInputs)) {
  $(sel).value = S.timing[k][f];
  $(sel).onchange = () => { S.timing[k][f] = Math.max(f === 'dur' ? 1 : 0, +$(sel).value || 0); $(sel).value = S.timing[k][f]; store.set('timing', S.timing); };
}

// ---- ordens / sinais / apoio ----
function buildOrders() {
  const chip = (id) => `<button class="oc ${S.tool === 'mark' && S.markType === id ? 'on' : ''}" data-m="${id}"><img src="${markIconUrl(id)}" alt=""><span>${esc(MARKS[id].name)}</span></button>`;
  $('#ordGrid').innerHTML = Object.keys(MARKS).filter((k) => MARKS[k].group === 'order').map(chip).join('');
  $('#sigGrid').innerHTML = Object.keys(MARKS).filter((k) => MARKS[k].group === 'signal').map(chip).join('');
  $$('#ordGrid .oc,#sigGrid .oc').forEach((b) => (b.onclick = () => { S.markType = b.dataset.m; setTool('mark'); if (mobile()) $('#panel').classList.add('collapsed'); }));
  $('#callArty').classList.toggle('on', S.tool === 'call' && S.callType === 'arty');
  $('#callAir').classList.toggle('on', S.tool === 'call' && S.callType === 'air');
  $('#callHelp').textContent = 'Marque onde vai cair: aparece a contagem até começar e o tempo restante; some sozinho ao terminar.';
}
$('#callArty').onclick = () => { S.callType = 'arty'; setTool('call'); if (mobile()) $('#panel').classList.add('collapsed'); };
$('#callAir').onclick = () => { S.callType = 'air'; setTool('call'); if (mobile()) $('#panel').classList.add('collapsed'); };
function toolHintText(t) {
  if (t === 'mark') { const d = MARKS[S.markType]; return d ? (d.two ? d.name : 'Toque no mapa: ' + d.name) : ''; }
  if (t === 'call') return S.callType === 'air' ? 'Rajada aérea: arraste da entrada até o fim' : 'Artilharia: toque no alvo (arraste = raio)';
  if (t === 'unit') return 'Toque no mapa para colocar (arraste = direção)';
  if (t === 'pan') return 'Arraste para mover o mapa';
  if (t === 'block') return (S.blockShape === 'rect' ? 'Obstáculo: arraste uma área' : 'Obstáculo: arraste uma parede') + ' — bloqueia o campo de visão dos cones';
  return '';
}
function setTool(t) {
  S.tool = t;
  $$('#tools button').forEach((b) => b.classList.toggle('on', b.dataset.tool === t || (t === 'call' && b.dataset.tool === 'mark')));
  $('#stage').style.cursor = t === 'pan' ? 'grab' : t === 'select' ? 'default' : 'crosshair';
  const h = toolHintText(t); $('#toolHint').hidden = !h; $('#toolHint').textContent = h;
  buildOrders(); updateRO(); closeCtx();
}
S.blockShape = store.get('blockshape', 'wall');
const syncBS = () => $$('[data-bs]').forEach((b) => b.classList.toggle('on', b.dataset.bs === S.blockShape));
$$('[data-bs]').forEach((b) => (b.onclick = () => { S.blockShape = b.dataset.bs; store.set('blockshape', S.blockShape); syncBS(); setTool('block'); }));
syncBS();
$$('#tools button').forEach((b) => (b.onclick = () => {
  const t = b.dataset.tool;
  if (t === 'mark') { if (S.tool !== 'mark' && S.tool !== 'call') showTab('orders'); setTool('mark'); return; }
  setTool(t); if (t === 'unit') showTab('units');
}));
function updateRO() { $('#roBadge').hidden = canEdit(); $('#roBadge').textContent = '👁 Somente leitura — ordens, sinais e chamados continuam liberados'; }

// ---- limpar tudo ----
function clearAll() {
  if (!canEdit()) return toast('Somente leitura: peça ao host para liberar a edição');
  const n = S.objects.size; if (!n) return toast('Não há nada para limpar');
  if (!confirm(`Apagar TODAS as ${n} marcações (unidades, desenhos, ordens e chamados)?${S.connected ? ' Isso vale para todos na sala.' : ''} Dá para desfazer com ↶.`)) return;
  commit([...S.objects.keys()].map((id) => ({ a: 'del', id }))); S.sel = new Set(); renderInspector(true); toast('Tudo limpo (↶ desfaz)');
}
$('#btnClear').onclick = clearAll; $('#btnClear2').onclick = clearAll;

// ---- menu de contexto (clique direito / segurar o dedo) ----
let ctxT = 0;
function closeCtx() { const c = $('#ctx'); if (c) c.hidden = true; }
function ctxBtn(img, text, fn) { const b = document.createElement('button'); b.innerHTML = (img ? `<img src="${img}" alt="">` : '') + `<span>${esc(text)}</span>`; b.onclick = () => { if (performance.now() - ctxT < 450) return; closeCtx(); fn(); }; return b; }
hooks.onContext = (sx, sy, mx, my, hit) => {
  const c = $('#ctx'); c.innerHTML = ''; ctxT = performance.now();
  const add = (el) => c.appendChild(el), head = (t) => { const d = document.createElement('div'); d.className = 'ch'; d.textContent = t; add(d); };
  head('Quadrante ' + gridRef(mx, my));
  if (hit) {
    head('Objeto selecionado');
    if (hit.k === 'unit' && canEdit()) add(ctxBtn('', hit.fov ? 'Desligar campo de visão' : 'Ligar campo de visão', () => { S.sel = new Set([hit.id]); editField(hit.id, { fov: hit.fov ? null : defaultFov(hit, store.get('fovop', 0.25)) }, true); redraw(); renderInspector(true); }));
    add(ctxBtn('', 'Editar', () => { S.sel = new Set([hit.id]); redraw(); renderInspector(true); showTab('obj'); }));
    if (canEdit() || hit.k === 'call' || hit.k === 'mark') add(ctxBtn('', 'Excluir', () => { commit([{ a: 'del', id: hit.id }]); S.sel.delete(hit.id); renderInspector(true); }));
    c.appendChild(document.createElement('hr'));
  }
  head('Ordens (1 min)');
  const g = document.createElement('div'); g.className = 'cgrid';
  for (const id of ['move', 'hold', 'attack', 'fall', 'rally', 'scout']) g.appendChild(ctxBtn(markIconUrl(id), MARKS[id].short[0] + MARKS[id].short.slice(1).toLowerCase(), () => placeMark(id, mx, my)));
  add(g);
  head('Apoio de fogo');
  add(ctxBtn(markIconUrl('req_arty'), 'Pedir artilharia aqui', () => placeMark('req_arty', mx, my)));
  add(ctxBtn(markIconUrl('req_air'), 'Pedir rajada aérea aqui', () => placeMark('req_air', mx, my)));
  add(ctxBtn('', '▸ Chamar artilharia (alvo aqui)', () => placeCall('arty', mx, my, 0, 0, ARTY_R)));
  add(ctxBtn('', '▸ Chamar rajada aérea (arraste)', () => { S.callType = 'air'; setTool('call'); toast('Arraste no mapa: entrada → fim da rajada'); }));
  head('Sinais de inimigo');
  add(ctxBtn(markIconUrl('enemy'), 'Inimigo aqui', () => placeMark('enemy', mx, my)));
  add(ctxBtn(markIconUrl('enemy_from'), 'Inimigos vieram de… (arraste)', () => { S.markType = 'enemy_from'; setTool('mark'); }));
  c.appendChild(document.createElement('hr'));
  add(ctxBtn('', 'Ping neste ponto', () => { addPing(mx, my, S.color, S.me.name); hooks.onPing(mx, my); }));
  if (canEdit()) {
    add(ctxBtn(iconUri(S.icon, S.color), 'Colocar unidade aqui', () => {
      const o = { id: uid(), k: 'unit', x: +mx.toFixed(1), y: +my.toFixed(1), icon: S.icon, color: S.color, size: S.opts.size, rot: null, label: S.nextLabel || '', owner: '', note: '' };
      commit([{ a: 'set', o }]); hooks.onUnitPlaced && hooks.onUnitPlaced(o); S.sel = new Set([o.id]); redraw(); renderInspector(true);
    }));
    add(ctxBtn('', 'Texto aqui…', async () => { const t = await askText('Texto no mapa', ''); if (t) commit([{ a: 'set', o: { id: uid(), k: 'text', x: mx, y: my, text: t, size: S.opts.fontSize, color: S.color } }]); }));
  }
  c.hidden = false;
  const st = $('#stage').getBoundingClientRect(), w = c.offsetWidth, h = c.offsetHeight;
  c.style.left = Math.max(8, Math.min(sx, st.width - w - 8)) + 'px'; c.style.top = Math.max(8, Math.min(sy, st.height - h - 8)) + 'px';
};
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#ctx')) closeCtx(); }, true);

// ---------- painel: abas ----------
const mobile = () => matchMedia('(max-width:760px)').matches;
// escala de ícones/textos do mapa: padrão menor no celular, ajustável em Mapa
const uiDefault = () => (matchMedia('(max-width:760px)').matches || matchMedia('(pointer:coarse)').matches ? 0.7 : 1);
const setUi = (v) => { v = Math.min(1.5, Math.max(0.4, +v || uiDefault())); store.set('uiscale', v); $('#optUi').value = v; $('#optUiNum').value = +v.toFixed(2); setUiScale(v); };
$('#optUi').oninput = (e) => setUi(e.target.value);
$('#optUiNum').onchange = (e) => setUi(e.target.value);
function showTab(name) {
  $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  $$('.tabbody > section').forEach((s) => (s.hidden = s.id !== 'tab-' + name));
  $('#panel').classList.remove('collapsed');
  if (name === 'obj') renderInspector(true);
  if (name === 'list') renderList();
  if (name === 'room') renderRoom();
}
$$('.tabs button').forEach((b) => (b.onclick = () => {
  if (mobile() && b.classList.contains('on')) { $('#panel').classList.toggle('collapsed'); return; }
  showTab(b.dataset.tab);
}));
if (mobile()) $('#panel').classList.add('collapsed');
$('#panelToggle').onclick = () => $('#panel').classList.toggle('collapsed');
const activeTab = () => ($('.tabs button.on') || {}).dataset?.tab;

// ---------- ícones personalizados ----------
const saveIcons = () => store.set('icons', customIcons());
(store.get('icons', []) || []).forEach((i) => { try { registerIcon(i); } catch {} });
let pendingIcon = null;
async function imageToIcon(file) {
  const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  const img = await loadImage(url);
  const w = img.naturalWidth || 128, h = img.naturalHeight || 128, k = Math.min(1, 128 / Math.max(w, h)) * (w < 128 && h < 128 ? 128 / Math.max(w, h) : 1);
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}
function renderIconDialog() {
  const sel = $('#icGroup'), cur = sel.value;
  sel.innerHTML = CATS.map((c, i) => `<option value="${i}">${esc(c)}</option>`).join('') + '<option value="new">➕ Novo grupo…</option>';
  if (cur && [...sel.options].some((o) => o.value === cur)) sel.value = cur;
  $('#icNewWrap').hidden = sel.value !== 'new';
  const mine = customIcons();
  $('#icList').innerHTML = mine.length ? '<hr><div class="hint">Seus ícones</div>' + mine.map((i) => `<div class="user"><img src="${iconUri(i.id, S.color)}" style="width:30px;height:30px" alt=""><span style="flex:1">${esc(i.name)} <small style="color:var(--mut)">· ${esc(i.group)}</small></span><button data-del="${esc(i.id)}" class="danger" style="min-height:30px;padding:2px 8px">🗑</button></div>`).join('') : '';
  $$('#icList [data-del]').forEach((b) => (b.onclick = () => {
    if (!confirm('Remover este ícone? Marcações que o usam passam a aparecer como Fuzileiro neste aparelho.')) return;
    removeIcon(b.dataset.del); saveIcons(); renderIconDialog(); buildPalette(); redraw();
  }));
}
$('#btnAddIcon').onclick = () => { pendingIcon = null; $('#icPrev').style.display = 'none'; $('#icName').value = ''; renderIconDialog(); $('#dIcon').showModal(); };
$('#icGroup').onchange = () => { $('#icNewWrap').hidden = $('#icGroup').value !== 'new'; };
$('#icPick').onclick = async () => {
  const f = await pickFile('image/*'); if (!f) return;
  try { pendingIcon = await imageToIcon(f); $('#icPrev').src = pendingIcon; $('#icPrev').style.display = ''; if (!$('#icName').value) $('#icName').value = f.name.replace(/\.[^.]+$/, '').slice(0, 40); } catch (e) { toast('Imagem inválida: ' + e.message); }
};
$('#icAdd').onclick = () => {
  if (!pendingIcon) return toast('Escolha uma imagem');
  const name = $('#icName').value.trim(); if (!name) return toast('Dê um nome ao ícone');
  let group;
  if ($('#icGroup').value === 'new') { group = $('#icNewGroup').value.trim(); if (!group) return toast('Informe o nome do novo grupo'); }
  else group = CATS[+$('#icGroup').value];
  const ic = { id: 'c-' + uid(), name, group, data: pendingIcon, frame: $('#icFrame').checked };
  registerIcon(ic); saveIcons(); if (net.isOpen) net.send({ t: 'icon', icon: ic });
  S.icon = ic.id; setTool('unit'); buildPalette(); pendingIcon = null; $('#icPrev').style.display = 'none'; $('#icName').value = '';
  renderIconDialog(); toast('Ícone adicionado ao grupo "' + group + '"');
};

// ---------- paleta de ícones / cores ----------
function buildPalette() {
  $('#colorRow').innerHTML = COLORS.map((c) => `<button class="sw ${c.c === S.color ? 'on' : ''}" data-c="${c.c}" title="${c.n}" style="background:${c.c}"></button>`).join('');
  $$('#colorRow .sw').forEach((b) => (b.onclick = () => setColor(b.dataset.c)));
  $('#palette').innerHTML = CATS.map((cat, ci) => `<h4>${cat}</h4><div class="grid">` +
    ICONS.filter((i) => i.cat === ci).map((i) => `<button class="ib ${i.id === S.icon ? 'on' : ''}" data-i="${i.id}" title="${esc(i.name)}"><img src="${iconUri(i.id, S.color)}" alt=""><span>${esc(i.name.replace(/ \(.*\)/, ''))}</span></button>`).join('') + '</div>').join('');
  $$('#palette .ib').forEach((b) => (b.onclick = () => { S.icon = b.dataset.i; setTool('unit'); buildPalette(); if (mobile()) $('#panel').classList.add('collapsed'); }));
}
function setColor(c) {
  S.color = c; store.set('color', c); buildPalette();
  if (S.sel.size && canEdit()) {
    commit([...S.sel].map((id) => ({ a: 'set', o: { ...clone(S.objects.get(id)), color: c } })));
    renderInspector(true);
  }
}
const setUSize = (v) => { v = Math.min(5, Math.max(0.05, +v || 0.35)); S.opts.size = v; store.set('usize', v); $('#optSize').value = v; $('#optSizeNum').value = +v.toFixed(2); };
$('#optSize').oninput = (e) => setUSize(e.target.value);
$('#optSizeNum').onchange = (e) => setUSize(e.target.value);
$('#optWidth').oninput = (e) => { S.opts.width = +e.target.value; };
$('#optDash').onchange = (e) => { S.opts.dash = e.target.checked; };

// ---------- inspetor ----------
let renderedSel = '';
const selKey = () => [...S.sel].sort().join(',');
function selObjs() { return [...S.sel].map((id) => S.objects.get(id)).filter(Boolean); }
let snap = null;
function editField(id, patch, final) {
  const cur = S.objects.get(id); if (!cur || !(canEdit() || cur.k === 'call' || cur.k === 'mark')) return;
  if (!snap || snap.id !== id) snap = { id, before: clone(cur) };
  live([{ a: 'set', o: { ...clone(cur), ...patch } }]);
  if (final) { const after = clone(S.objects.get(id)); pushUndo([{ a: 'set', o: after }], [{ a: 'set', o: snap.before }]); snap = null; }
}
function renderInspector(force) {
  const el = $('#inspector'), key = selKey();
  if (!force && key === renderedSel) return;
  renderedSel = key;
  const objs = selObjs();
  if (!objs.length) { el.innerHTML = '<p class="hint">Nada selecionado. Use a ferramenta ↖ e toque em um ícone, linha ou texto. Duplo clique/toque abre aqui.</p>'; return; }
  const ro = !canEdit();
  let h = '';
  if (objs.length === 1) {
    const o = objs[0];
    if (o.k === 'unit') {
      const players = [...new Set(S.users.map((u) => u.name).concat(S.me.name ? [S.me.name] : []))];
      h += `<div class="field">Ícone<div class="grid" id="inspIcons">${ICONS.map((i) => `<button class="ib ${i.id === o.icon ? 'on' : ''}" data-i="${i.id}" title="${esc(i.name)}" style="padding:1px"><img style="width:30px;height:30px" src="${iconUri(i.id, o.color)}" alt=""></button>`).join('')}</div></div>
      <label class="field">Nome / função (rótulo)<input data-f="label" value="${esc(o.label)}" placeholder="Ex.: Alpha-1"></label>
      <label class="field">Jogador responsável<input data-f="owner" list="plist" value="${esc(o.owner)}" placeholder="Nome do jogador"></label>
      <datalist id="plist">${players.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
      <div class="row"><label>Tamanho<span class="inline"><input type="range" data-f="size" min="0.1" max="2.4" step="0.05" value="${o.size || 1}"><input type="number" data-f="size" min="0.05" max="5" step="0.05" value="${+(o.size || 1).toFixed(2)}" style="width:72px"></span></label></div>
      <div class="row"><label class="chk"><input type="checkbox" id="rotOn" ${o.rot !== null && o.rot !== undefined ? 'checked' : ''}> direção</label><label>Direção (0° = norte)<input type="range" data-f="rot" min="0" max="359" step="1" value="${o.rot || 0}" ${o.rot === null || o.rot === undefined ? 'disabled' : ''}></label></div>
      <div class="row"><label class="chk"><input type="checkbox" id="fovOn" ${o.fov ? 'checked' : ''}> campo de visão (cone)</label></div>
      ${o.fov ? `<div class="row"><label>Opacidade<input type="range" id="fovOp" min="0.05" max="0.7" step="0.05" value="${o.fov.op ?? 0.25}"></label></div>
      <div class="row"><label>Direção do cone<input type="range" id="fovDir" min="0" max="359" step="1" value="${Math.round(fovMid(o.fov) + 90) % 360}"></label></div>
      ${o.fov.broken ? `<div class="row"><button id="fovAdd">＋ ponto</button><button id="fovDel">− ponto</button></div>` : `<div class="row"><label>Alcance<input type="range" id="fovLen" min="20" max="700" step="5" value="${Math.round(o.fov.len)}"></label><label>Abertura<input type="range" id="fovSpan" min="5" max="340" step="1" value="${Math.round(((o.fov.a2 - o.fov.a1) % 360 + 360) % 360 || 360)}"></label></div>`}
      <div class="row"><label class="chk"><input type="checkbox" id="fovBroken" ${o.fov.broken ? 'checked' : ''}> LoS quebrado (cada ponta/ponto independente)</label></div>
      <div class="row"><label class="chk"><input type="checkbox" id="fovOcc" ${o.fov.occl === false ? '' : 'checked'}> bloqueado por obstáculos</label></div>
      <p class="hint">Com a unidade selecionada, arraste as bolinhas brancas. ${o.fov.broken ? 'No LoS quebrado cada ponto é livre (use ＋/− para pôr ou tirar pontos).' : 'As pontas ajustam cada lado; a do meio gira o cone.'}</p>` : ''}
      <label class="field">Observações<textarea data-f="note" rows="2" placeholder="Ordens, rota, frequência de rádio…">${esc(o.note)}</textarea></label>`;
    } else if (o.k === 'call' || o.k === 'mark') {
      const call = o.k === 'call', def = call ? (CALLS[o.type] || CALLS.arty) : MARKS[o.type], n = now(), left = Math.max(0, endTime(o) - n);
      const st = call ? (n - o.t < (o.delay || 0) ? 'chega em ' + fmtAge((o.delay || 0) - (n - o.t)) : 'ativa, faltam ' + fmtAge(left)) : 'some em ' + fmtAge(left);
      h += `<p><b style="color:${def.color || '#fff'}">${esc(call ? def.name : def.name)}</b> · ${gridRef(o.x, o.y)}<br><small class="hint">por ${esc(o.by_name || '—')} · ${st}</small></p>`;
      if (call) h += `<label class="field">Observação<input data-f="note" value="${esc(o.note)}" placeholder="Ex.: confirmar com o líder"></label>`;
      h += `<div class="row">${o.type === 'req_arty' || o.type === 'req_air' ? '<button id="cAtend" class="primary">📡 Atender: chamar agora</button>' : ''}<button id="cDel" class="danger">Remover</button></div>`;
    } else if (o.k === 'block') {
      h += `<p class="hint">Obstáculo de visão (${o.shape === 'rect' ? 'bloco' : 'parede'}): bloqueia o campo de visão dos cones que tiverem “bloqueado por obstáculos” ligado. Arraste a alça branca para ajustar ${o.shape === 'rect' ? 'o tamanho' : 'as pontas'}.</p>
      <div class="row"><label>Espessura ${o.shape === 'rect' ? 'da borda' : 'da parede'}<span class="inline"><input type="range" data-f="th" min="0.5" max="24" step="0.5" value="${o.th ?? (o.shape === 'rect' ? 2 : 5)}"><input type="number" data-f="th" min="0.5" max="60" step="0.5" value="${o.th ?? (o.shape === 'rect' ? 2 : 5)}" style="width:68px"></span></label></div>
      <div class="row"><label>Opacidade (0 = invisível, mas continua bloqueando)<input type="range" data-f="op" min="0" max="1" step="0.05" value="${o.op ?? 1}"></label></div>`;
    } else if (o.k === 'text') {
      h += `<label class="field">Texto<textarea data-f="text" rows="2">${esc(o.text)}</textarea></label><div class="row"><label>Tamanho<input type="range" data-f="size" min="10" max="48" step="1" value="${o.size || 16}"></label></div>`;
    } else if (o.k === 'line') {
      h += `<div class="row"><label>Espessura<input type="range" data-f="w" min="2" max="14" step="1" value="${o.w || 4}"></label></div>
      <div class="row"><label class="chk"><input type="checkbox" data-f="arrow" ${o.arrow ? 'checked' : ''}> ponta de seta</label><label class="chk"><input type="checkbox" data-f="dash" ${o.dash ? 'checked' : ''}> tracejado</label></div>`;
    } else if (o.k === 'area') {
      h += `<label class="field">Rótulo da área<input data-f="label" value="${esc(o.label)}" placeholder="Ex.: Zona de ataque"></label>
      <div class="row"><label class="chk"><input type="checkbox" data-f="dash" ${o.dash ? 'checked' : ''}> tracejado</label></div><p class="hint">Arraste a alça branca para redimensionar a área (círculo: borda; quadrado: canto inferior direito).</p>`;
    }
  } else h += `<p class="hint">${objs.length} objetos selecionados. Arraste para mover todos juntos. Use as cores acima para recolorir.</p>`;
  if (objs.length === 1 && (objs[0].k === 'call' || objs[0].k === 'mark')) h += '';
  else h += `<div class="row"><button id="iDup">⧉ Duplicar</button><button id="iCenter">◎ Centralizar</button><button id="iDel" class="danger">🗑 Excluir</button></div>`;
  el.innerHTML = h;
  if (ro && objs[0].k !== 'call' && objs[0].k !== 'mark') { $$('input,textarea,button', el).forEach((x) => { if (x.id !== 'iCenter') x.disabled = true; }); }

  $$('[data-f]', el).forEach((inp) => {
    const f = inp.dataset.f, id = objs[0].id;
    const val = () => (inp.type === 'checkbox' ? inp.checked : inp.type === 'range' || inp.type === 'number' ? +inp.value : inp.value);
    const sync = () => $$(`[data-f=${f}]`, el).forEach((x) => { if (x !== inp) x.value = inp.value; });
    const remember = () => { if (f === 'size' && objs[0].k === 'unit') setUSize(val()); };   // o tamanho do último ícone editado vira o tamanho dos próximos
    inp.addEventListener('input', () => { sync(); editField(id, { [f]: val() }, inp.type === 'checkbox'); remember(); });
    inp.addEventListener('change', () => { editField(id, { [f]: val() }, true); remember(); });
  });
  const fovEdit = (fn, final) => { const cur = S.objects.get(objs[0].id); if (!cur || !cur.fov) return; editField(cur.id, { fov: fn({ ...cur.fov }) }, final); };
  const fovOn = $('#fovOn', el);
  if (fovOn) fovOn.onchange = () => { editField(objs[0].id, { fov: fovOn.checked ? defaultFov(objs[0], store.get('fovop', 0.25)) : null }, true); renderInspector(true); };
  const fBr = $('#fovBroken', el), fOcc = $('#fovOcc', el), fDir = $('#fovDir', el);
  if (fBr) fBr.onchange = () => { fovEdit((f) => (fBr.checked ? fovToBroken(f) : fovToCone(f)), true); renderInspector(true); };
  if (fOcc) fOcc.onchange = () => fovEdit((f) => ({ ...f, occl: fOcc.checked }), true);
  if (fDir) { fDir.oninput = () => fovEdit((f) => fovRotate(f, (+fDir.value - 90) - fovMid(f)), false); fDir.onchange = () => fovEdit((f) => f, true); }
  if ($('#fovAdd', el)) $('#fovAdd', el).onclick = () => fovEdit((f) => fovAddPoint(f), true);
  if ($('#fovDel', el)) $('#fovDel', el).onclick = () => fovEdit((f) => fovRemovePoint(f), true);
  const fOp = $('#fovOp', el), fLen = $('#fovLen', el), fSpan = $('#fovSpan', el);
  if (fOp) { fOp.oninput = () => { store.set('fovop', +fOp.value); fovEdit((f) => ({ ...f, op: +fOp.value }), false); }; fOp.onchange = () => fovEdit((f) => f, true); }
  if (fLen) { fLen.oninput = () => fovEdit((f) => ({ ...f, len: +fLen.value }), false); fLen.onchange = () => fovEdit((f) => f, true); }
  if (fSpan) { fSpan.oninput = () => fovEdit((f) => { const sp = ((f.a2 - f.a1) % 360 + 360) % 360 || 360, mid = f.a1 + sp / 2, ns = +fSpan.value; return { ...f, a1: (((mid - ns / 2) % 360) + 360) % 360, a2: (((mid + ns / 2) % 360) + 360) % 360 }; }, false); fSpan.onchange = () => fovEdit((f) => f, true); }
  const rot = $('#rotOn', el);
  if (rot) rot.onchange = () => { const r = $('[data-f=rot]', el); r.disabled = !rot.checked; editField(objs[0].id, { rot: rot.checked ? +r.value : null }, true); };
  $$('#inspIcons .ib', el).forEach((b) => (b.onclick = () => { editField(objs[0].id, { icon: b.dataset.i }, true); renderInspector(true); }));
  if ($('#iDel', el)) { $('#iDel', el).onclick = deleteSelection; $('#iDup', el).onclick = duplicateSelection; $('#iCenter', el).onclick = () => centerSel(); }
  if ($('#cDel', el)) $('#cDel', el).onclick = () => { const id = objs[0].id; commit([{ a: 'del', id }]); S.sel = new Set(); renderInspector(true); };
  if ($('#cAtend', el)) $('#cAtend', el).onclick = () => {
    const o = objs[0]; commit([{ a: 'del', id: o.id }]); S.sel = new Set();
    if (o.type === 'req_arty') placeCall('arty', o.x, o.y, 0, 0, ARTY_R); else { S.callType = 'air'; setTool('call'); toast('Arraste no mapa: entrada → fim da rajada'); }
    renderInspector(true);
  };
}
function deleteSelection() {
  if (!canEdit() || !S.sel.size) return;
  commit([...S.sel].map((id) => ({ a: 'del', id }))); S.sel = new Set(); renderInspector(true);
}
function duplicateSelection() {
  if (!canEdit()) return;
  const ids = [];
  const ops = selObjs().map((o) => {
    const c = clone(o); c.id = uid(); ids.push(c.id);
    if (c.k === 'line') c.pts = c.pts.map((p) => [p[0] + 25, p[1] + 25]); else { c.x += 25; c.y += 25; if (c.x2 !== undefined) { c.x2 += 25; c.y2 += 25; } }
    return { a: 'set', o: c };
  });
  commit(ops); S.sel = new Set(ids); redraw(); renderInspector(true);
}
function centerSel() {
  const o = selObjs()[0]; if (!o) return;
  const [x, y] = o.k === 'line' ? o.pts[0] : [o.x, o.y]; centerOn(x, y);
}
hooks.onSelect = (open, placed) => {
  renderInspector();
  if (open) showTab('obj'); else if (placed && !mobile()) { showTab('obj'); }
};

// ---------- lista de posições ----------
let listT;
function renderList() {
  const only = $('#onlyMine').checked, me = S.me.name;
  const n = now();
  const live_ = listObjects().filter((o) => (o.k === 'call' || o.k === 'mark') && !isExpired(o, n)).sort((a, b) => (b.t || 0) - (a.t || 0));
  const callsHtml = live_.length ? '<div class="hint">Ativos agora</div><div class="ulist">' + live_.map((o) => {
    const call = o.k === 'call', d = call ? (CALLS[o.type] || CALLS.arty) : MARKS[o.type], left = endTime(o) - n;
    const st = call ? (n - o.t < (o.delay || 0) ? 'chega em ' + fmtAge((o.delay || 0) - (n - o.t)) : 'faltam ' + fmtAge(left)) : 'some em ' + fmtAge(left);
    return `<div class="it" data-call="${o.id}" style="border-color:${d.color}">${call ? `<div style="font-size:22px;width:32px;text-align:center">${o.type === 'air' ? '✈' : '💥'}</div>` : `<img src="${markIconUrl(o.type)}" alt="">`}<div><b style="color:${d.color}">${esc(d.name)}</b> · ${gridRef(o.x, o.y)}<br><small>${esc(o.by_name || '')} · ${st}</small></div></div>`;
  }).join('') + '</div><hr style="border-color:#2c3727">' : '';
  const units = listObjects().filter((o) => o.k === 'unit' && (!only || (me && o.owner === me)))
    .sort((a, b) => (a.owner || '~').localeCompare(b.owner || '~') || (a.label || '').localeCompare(b.label || ''));
  $('#unitList').innerHTML = callsHtml + (units.length ? '<div class="ulist">' + units.map((o) => {
    const ic = ICON_BY_ID[o.icon] || ICON_BY_ID.rifle;
    return `<div class="it ${me && o.owner === me ? 'mine' : ''}" data-id="${o.id}"><img src="${iconUri(o.icon, o.color)}" alt=""><div><b>${esc(o.label || ic.name)}</b><br><small>${o.owner ? '👤 ' + esc(o.owner) : '— sem jogador —'}${o.note ? ' · ' + esc(o.note.slice(0, 40)) : ''}</small></div></div>`;
  }).join('') + '</div>' : '<p class="hint">Nenhuma posição ainda. Escolha um ícone na aba "Ícones" e toque no mapa.</p>');
  $$('#unitList [data-call]').forEach((el) => (el.onclick = () => { const o = S.objects.get(el.dataset.call); if (!o) return; S.sel = new Set([o.id]); centerOn(o.x, o.y, 1.2); redraw(); renderInspector(); showTab('obj'); }));
  $$('#unitList .it').forEach((el) => (el.onclick = () => {
    const o = S.objects.get(el.dataset.id); if (!o) return;
    S.sel = new Set([o.id]); centerOn(o.x, o.y, 1.2); redraw(); renderInspector();
    if (mobile()) $('#panel').classList.add('collapsed');
  }));
}
$('#onlyMine').onchange = renderList;
on('objects', () => {
  clearTimeout(listT);
  listT = setTimeout(() => { if (activeTab() === 'list') renderList(); if (selKey() !== renderedSel) renderInspector(); }, 120);
});

// ---------- rede / sala ----------
let cfg = null, pendingOps = new Map(), flushT = null;
const net = new Net({ onMessage, onStatus });
const dsk = window.desktop || null;

function onStatus(st, msg) {
  const chip = $('#btnNet');
  S.connected = st === 'open';
  chip.className = 'chip ' + (st === 'open' ? 'on' : st === 'closed' || st === 'error' ? 'off' : 'wait');
  $('#netTxt').textContent = st === 'open' ? `Sala ${S.room} · ${S.users.length}` : st === 'connecting' ? 'Conectando…' : st === 'reconnecting' ? 'Reconectando…' : 'Offline';
  if (st === 'error' && msg) toast(msg);
  if (st !== 'open') { S.isHost = false; }
  updateRO(); renderRoom();
}
let actx;
function beep() { // beep curto e suave (~0.1 s)
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
    o.type = 'sine'; o.frequency.value = 740; o.connect(g); g.connect(actx.destination);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.045, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    o.start(t); o.stop(t + 0.12);
  } catch {}
}
function alertCall(o) {
  const call = o.k === 'call', d = call ? (CALLS[o.type] || CALLS.arty) : MARKS[o.type]; if (!d) return;
  const verb = call ? 'chamou' : o.type.startsWith('enemy') ? 'sinalizou' : 'ordenou';
  toast(`${call ? '📡' : o.type.startsWith('enemy') ? '⚠' : '🚩'} ${o.by_name || 'Alguém'} ${verb}: ${d.name} (${gridRef(o.x2 !== undefined && o.two ? o.x2 : o.x, o.two ? o.y2 : o.y)})`, 5000);
  beep(); try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch {}
  addPing(o.two ? o.x2 : o.x, o.two ? o.y2 : o.y, d.color, '');
}
// contagem regressiva visível + limpeza dos que já expiraram
setInterval(() => {
  const n = now(); let live = false, gone = false;
  for (const [id, o] of S.objects) {
    if (o.k !== 'call' && o.k !== 'mark') continue;
    if (n > endTime(o) + 2000) { S.objects.delete(id); S.sel.delete(id); gone = true; } else live = true;
  }
  if (gone) { emit('objects'); renderInspector(true); }
  if (live || gone) redraw();
  if (!document.hidden && activeTab() === 'list') renderList();
  if (!document.hidden && activeTab() === 'obj' && S.sel.size === 1) { const o = selObjs()[0]; if (o && (o.k === 'call' || o.k === 'mark')) renderInspector(true); }
}, 1000);
hooks.onCallPlaced = () => { if (net.isOpen) toast('Enviado a todos na sala', 1800); };
function sendOps(ops) { if (!net.isOpen) return; net.send({ t: 'ops', ops }); }
on('local-ops', (ops) => {
  if (!net.isOpen) return;
  for (const op of ops) pendingOps.set(op.a === 'set' ? op.o.id : op.id, op);
  if (!flushT) flushT = setTimeout(() => { flushT = null; const o = [...pendingOps.values()]; pendingOps.clear(); sendOps(o); }, 50);
});
let autoT; on('changed', () => { clearTimeout(autoT); autoT = setTimeout(autosave, 600); updateUndo(); });

async function onMessage(m) {
  switch (m.t) {
    case 'welcome': return onWelcome(m);
    case 'icon': registerIcon(m.icon); saveIcons(); buildPalette(); redraw(); break;
    case 'ops': {
      const fresh = m.ops.filter((op) => op.a === 'set' && (op.o.k === 'call' || op.o.k === 'mark') && !S.objects.has(op.o.id) && !S.tomb.has(op.o.id) && now() - (op.o.t || 0) < 15000).map((op) => op.o);
      applyOps(m.ops); redraw(); fresh.forEach(alertCall); break;
    }
    case 'users': S.users = m.users; $('#netTxt').textContent = `Sala ${S.room} · ${S.users.length}`; renderRoom(); if (activeTab() === 'obj') renderInspector(true); break;
    case 'map': if (m.map) await setMap(m.map); break;
    case 'settings': S.guestEdit = m.guestEdit; updateRO(); renderRoom(); toast(S.guestEdit ? 'O host liberou a edição para todos' : 'O host travou a edição (somente leitura)'); break;
    case 'ping': addPing(m.x, m.y, m.color, m.name); break;
    case 'cursor': setCursor(m.id, m.x, m.y, m.name, m.gone); break;
    case 'denied': toast('Você não tem permissão para editar nesta sala'); break;
    case 'kicked': net.close(true); S.users = []; S.room = null; S.joined = false; S.isHost = false; setCursor('*', 0, 0, '', true); onStatus('closed'); renderRoom(); toast('O host removeu você da sala', 5000); break;
    case 'error': net.close(true); onStatus('error', m.msg); $('#dNet').showModal(); break;
  }
}
async function onWelcome(m) {
  const rejoin = S.room === cfg.room && S.joined;
  if (m.now) S.clockOffset = m.now - Date.now();
  S.isHost = m.host; S.guestEdit = m.guestEdit; S.users = m.users; S.connected = true;
  const prevRoom = S.room; S.room = cfg.room; S.joined = true;
  (m.icons || []).forEach((i) => registerIcon(i)); if ((m.icons || []).length) { saveIcons(); buildPalette(); }
  const srv = new Map(m.objects.map((o) => [o.id, o]));
  for (const i of customIcons()) if (!(m.icons || []).some((x) => x.id === i.id)) net.send({ t: 'icon', icon: i });
  if (m.fresh || (m.host && !m.objects.length && !m.tomb.length)) {
    net.send({ t: 'map', map: S.mapRef });
    const all = listObjects().map((o) => ({ a: 'set', o }));
    for (let i = 0; i < all.length; i += 400) net.send({ t: 'ops', ops: all.slice(i, i + 400) });
    toast('Sala criada — você é o host. Compartilhe o servidor e o código com o grupo.', 4500);
  } else if (rejoin && prevRoom === cfg.room) {
    applyOps([...m.tomb.map(([id, rev]) => ({ a: 'del', id, rev })), ...m.objects.map((o) => ({ a: 'set', o }))]);
    const tm = new Map(m.tomb), up = [];
    for (const o of listObjects()) { const s = srv.get(o.id); if (!s || o.rev > s.rev) up.push({ a: 'set', o }); }
    for (const [id, rev] of S.tomb) { const s = srv.get(id); if ((tm.get(id) || 0) < rev && (!s || s.rev <= rev)) up.push({ a: 'del', id, rev }); }
    if (up.length) net.send({ t: 'ops', ops: up });
    if (m.map && S.mapRef && m.map.id !== S.mapRef.id) await setMap(m.map);
  } else {
    backupBeforeJoin();
    replaceLocal(m.objects, m.tomb); resetHistory();
    if (m.map) await setMap(m.map);
    toast('Entrou na sala ' + cfg.room + (m.host ? ' (host)' : ''), 3000);
  }
  store.set('room', cfg.room);
  onStatus('open'); redraw();
}
const originMode = () => !dsk && /^https?:/.test(location.protocol) && !/^(localhost|127\.|capacitor)/.test(location.hostname);
async function connectNow() {
  const name = $('#inName').value.trim(), digits = $('#inRoom').value.replace(/\D/g, '');
  if (!name) return toast('Informe seu nome');
  if (digits.length !== 4) return toast('Digite os 4 números do código da sala');
  const room = 'FM-' + digits; let raw = $('#inUrl').value.trim();   // inUrl só é preenchido pelo "Hospedar neste PC"
  if (!raw && originMode()) raw = location.origin;                   // página aberta pelo link do host: servidor = esta página
  if (!raw) {
    try { toast('Procurando a sala ' + room + '…'); raw = (await resolveCode(room)).url; }
    catch (e) { return toast(e.message, 4000); }
  }
  const url = normalizeUrl(raw);
  S.me.name = name; store.set('name', name); store.set('room', digits);
  if (S.room && S.room !== room) S.joined = false;
  cfg = { url, room, name, id: S.me.id, pass: $('#inPass').value };
  net.connect(cfg); $('#inUrl').value = ''; $('#dNet').close();
}
function openNet() {
  $('#inName').value = S.me.name || store.get('name', '');
  $('#inRoom').value = $('#inRoom').value || String(store.get('room', '')).replace(/\D/g, '').slice(0, 4);
  $('#hostBox').hidden = !dsk;
  $('#dNet').showModal();
}
const roomIn = $('#inRoom');
roomIn.oninput = () => { roomIn.value = roomIn.value.replace(/\D/g, '').slice(0, 4); };
roomIn.onpaste = (e) => { const c = extractCode((e.clipboardData || window.clipboardData).getData('text')); if (c) { e.preventDefault(); roomIn.value = c.slice(3); } };
$('#btnNet').onclick = () => { if (net.wantOpen) { showTab('room'); } else openNet(); };
$('#btnConnect').onclick = connectNow;
$('#btnGenRoom').onclick = () => { $('#inRoom').value = String(Math.floor(Math.random() * 10000)).padStart(4, '0'); };
$('#btnHostPc').onclick = async () => {
  try {
    const r = await dsk.startHost();
    $('#inUrl').value = '127.0.0.1:' + r.port;
    if (!$('#inRoom').value) $('#btnGenRoom').click();
    $('#hostInfo').innerHTML = 'Servidor ativo. Passe aos jogadores um destes endereços (mesma rede/VPN) e o código da sala:<br><b>' + (r.ips.length ? r.ips.map((ip) => ip + ':' + r.port).join('<br>') : 'nenhum IP de rede encontrado') + '</b><br>Também funciona abrir <code>http://ip:' + r.port + '</code> no navegador.';
    $('#btnTunnel').hidden = false;
    store.set('hosting', true);
  } catch (e) { toast('Não foi possível hospedar: ' + e.message); }
};

$('#btnTunnel').onclick = async () => {
  const b = $('#btnTunnel'), info = $('#tunnelInfo'); b.disabled = true; info.textContent = 'Criando túnel… (até ~20 s)';
  try {
    const r = await dsk.startTunnel();
    let code = 'FM-' + ($('#inRoom').value || ''), link = r.url, note = '';
    if (r.code) { code = r.code; $('#inRoom').value = code.slice(3); link = r.link; }
    else { link = r.url + '/?s=' + encodeURIComponent(code); if (r.dirError) note = '<br><small>(diretório de códigos indisponível: ' + esc(r.dirError) + ')</small>'; }
    const text = "General's Map Planner — entre na sala " + code + ':\n' + link;
    info.innerHTML = (r.code ? 'Código da sala:<br><b style="font-size:26px;letter-spacing:2px">' + esc(code) + '</b><br>' : '') + 'Link do convite:<br><b>' + esc(link) + '</b>' + note + '<br><button id="btnCopyTunnel" class="wide">Copiar convite</button><button id="btnShareTunnel" class="wide">Compartilhar (WhatsApp, etc.)</button><br>Os jogadores tocam no link' + (r.code ? ' ou digitam <b>' + esc(code) + '</b> no app' : '') + ' e só informam o nome. Vale enquanto o app estiver aberto.<br><b>Agora toque em Conectar</b> para entrar na sala como host.';
    $('#btnCopyTunnel').onclick = () => { navigator.clipboard.writeText(text).then(() => toast('Convite copiado'), () => toast('Não foi possível copiar')); };
    $('#btnShareTunnel').onclick = () => { if (navigator.share) navigator.share({ text }).catch(() => {}); else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank'); };
  } catch (e) { info.textContent = 'Falhou: ' + e.message; }
  b.disabled = false;
};

function renderRoom() {
  const el = $('#roomInfo'); if (!el) return;
  if (!net.wantOpen) {
    el.innerHTML = `<p class="hint">Você está <b>offline</b> (plano local). Conecte-se a uma sala para ver e editar as posições junto com o grupo.</p><button class="wide primary" id="rConnect">Conectar a uma sala</button>`;
    $('#rConnect').onclick = openNet; return;
  }
  const st = S.connected ? '<span class="badge" style="background:#3fa34d">online</span>' : '<span class="badge">reconectando…</span>';
  el.innerHTML = `<p>Sala <b>${esc(S.room)}</b> ${st} ${S.isHost ? '<span class="badge">HOST</span>' : ''}</p>
    <div>${S.users.map((u) => `<div class="user"><span class="dot"></span>${esc(u.name)} ${u.host ? '<span class="badge">host</span>' : ''} ${u.id === S.me.id ? '<small>(você)</small>' : ''}${S.isHost && u.id !== S.me.id ? ` <button class="kick" data-id="${esc(u.id)}" title="Remover da sala">✕ remover</button>` : ''}</div>`).join('') || '<p class="hint">—</p>'}</div>
    ${S.isHost ? `<hr style="border-color:#374030"><label class="chk"><input type="checkbox" id="rGuest" ${S.guestEdit ? 'checked' : ''}> Convidados podem editar</label>` : ''}
    <div class="row" style="margin-top:12px"><button id="rPing">📣 Chamar atenção</button><button id="rLeave" class="danger">Sair da sala</button></div>
    <p class="hint">Dica: segure <b>Alt</b>+clique (PC) ou use a ferramenta 📣 para marcar um ponto que todos veem por alguns segundos.</p>`;
  el.querySelectorAll('.kick').forEach((b) => { b.onclick = () => { const u = S.users.find((x) => x.id === b.dataset.id); if (u && confirm('Remover ' + u.name + ' da sala? Ele não poderá voltar enquanto a sala existir.')) net.send({ t: 'kick', id: u.id }); }; });
  const g = $('#rGuest'); if (g) g.onchange = () => net.send({ t: 'settings', guestEdit: g.checked });
  $('#rPing').onclick = () => setTool('ping');
  $('#rLeave').onclick = () => { net.close(); S.users = []; S.room = null; S.joined = false; setCursor('*', 0, 0, '', true); renderRoom(); toast('Você saiu da sala. O plano atual continua salvo neste dispositivo.'); };
}

// cursores/pings
let lastCur = 0;
hooks.onCursor = (x, y) => { const t = performance.now(); if (net.isOpen && t - lastCur > 90) { lastCur = t; net.send({ t: 'cursor', x, y }); } };
hooks.onPing = (x, y) => { if (net.isOpen) net.send({ t: 'ping', x, y, color: S.color }); };
hooks.onViewChange = () => {};

// ---------- plano ----------
async function openShare() {
  $('#codeOut').value = 'Gerando…'; $('#dShare').showModal();
  try { $('#codeOut').value = await planToCode(); } catch (e) { $('#codeOut').value = 'Erro: ' + e.message; }
}
$('#btnShare').onclick = openShare;
$('#btnCopy').onclick = async () => {
  const t = $('#codeOut').value;
  try { await navigator.clipboard.writeText(t); toast('Código copiado'); } catch { $('#codeOut').select(); document.execCommand && document.execCommand('copy'); toast('Código selecionado — copie manualmente se necessário'); }
};
$('#btnShareCode').onclick = async () => { try { if (!(await shareText("Plano General's Map Planner", $('#codeOut').value))) toast('Compartilhamento não suportado aqui — use Copiar'); } catch {} };
$('#btnSaveFile').onclick = async () => {
  const name = ((S.mapRef && S.mapRef.name) || 'plano').replace(/[^\w\-]+/g, '_').slice(0, 30);
  try { const r = await saveFile(`${name}-${new Date().toISOString().slice(0, 10)}.mgplan`, JSON.stringify(buildPlan({ embedMap: true }))); toast(r === 'downloaded' ? 'Arquivo .mgplan salvo (pasta Downloads)' : 'Escolha para onde enviar o arquivo'); } catch (e) { toast('Erro ao salvar: ' + e.message); }
};
async function applyPlan(plan) {
  if (!canEdit()) return toast('Sala em modo somente leitura — peça ao host para liberar a edição');
  (plan.icons || []).forEach((i) => { registerIcon(i); if (net.isOpen) net.send({ t: 'icon', icon: i }); }); saveIcons(); buildPalette();
  if (listObjects().length && !confirm('Substituir as marcações atuais pelo plano carregado?')) return;
  if (plan.map && (!S.connected || S.isHost)) await setMap(plan.map, { broadcast: true });
  else if (plan.map && S.mapRef && plan.map.id !== S.mapRef.id) toast('O mapa do plano é diferente do mapa da sala (só o host troca o mapa)');
  const dels = [...S.objects.keys()].map((id) => ({ a: 'del', id }));
  commit([...dels, ...plan.objects.map((o) => ({ a: 'set', o: { ...o } }))]);
  S.sel = new Set(); fitView(); renderInspector(true);
  toast(`Plano carregado: ${plan.objects.length} marcações`); $('#dShare').close();
}
$('#btnLoadCode').onclick = async () => { try { await applyPlan(await codeToPlan($('#codeIn').value)); } catch (e) { toast(e.message); } };
$('#btnLoadFile').onclick = async () => { const f = await pickFile('.mgplan,.json,application/json,text/plain'); if (!f) return; try { await applyPlan(parsePlan(await readText(f))); } catch (e) { toast(e.message); } };
$('#btnClear').onclick = () => { if (!canEdit()) return toast('Somente leitura'); if (confirm('Apagar TODAS as marcações?')) { commit([...S.objects.keys()].map((id) => ({ a: 'del', id }))); $('#dShare').close(); } };

// ---------- topo ----------
function updateUndo() { $('#btnUndo').disabled = !canUndo(); $('#btnRedo').disabled = !canRedo(); }
$('#btnUndo').onclick = () => { if (canEdit()) undo(); };
$('#btnRedo').onclick = () => { if (canEdit()) redo(); };
$('#btnGrid').onclick = () => { S.grid = !S.grid; store.set('grid', S.grid); $('#btnGrid').style.borderColor = S.grid ? 'var(--acc)' : ''; redraw(); };
$('#zIn').onclick = () => zoomAt(1.4); $('#zOut').onclick = () => zoomAt(1 / 1.4); $('#zFit').onclick = fitView;

window.addEventListener('keydown', (e) => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); }
  else if (k === 'delete' || k === 'backspace') deleteSelection();
  else if (k === 'escape') { S.sel = new Set(); setTool('select'); renderInspector(); redraw(); }
  else if (!e.ctrlKey && !e.metaKey && TOOL_KEYS[k]) setTool(TOOL_KEYS[k]);
  else if (k === '+' || k === '=') zoomAt(1.25); else if (k === '-') zoomAt(0.8);
});
// Alt+clique = ping rápido
$('#cv').addEventListener('pointerdown', (e) => {
  if (!e.altKey) return;
  const r = e.target.getBoundingClientRect(); import('./canvas.js').then((c) => { const [x, y] = c.toMap(e.clientX - r.left, e.clientY - r.top); addPing(x, y, S.color, S.me.name); hooks.onPing(x, y); });
}, true);

// ---------- início ----------
(async function init() {
  initCanvas($('#cv'));
  setUi(store.get('uiscale', uiDefault())); setUSize(S.opts.size); buildPalette(); setTool('select'); updateUndo(); renderRoom(); renderInspector(true);
  $('#btnGrid').style.borderColor = S.grid ? 'var(--acc)' : '';
  const saved = loadAutosave();
  await setMap(saved && saved.map ? saved.map : { id: BUNDLED[0].id, name: BUNDLED[0].name });
  if (saved && saved.objects) { replaceLocal(saved.objects); resetHistory(); }
  fitView();
  if ('serviceWorker' in navigator && 0) navigator.serviceWorker.register('sw.js');
  const inv = new URLSearchParams(location.search).get('s');
  if (inv) {
    history.replaceState(null, '', location.pathname);
    openNet(); { const c = extractCode(inv); if (c) $('#inRoom').value = c.slice(3); }
    if (S.me.name || store.get('name', '')) { $('#inName').value = S.me.name || store.get('name', ''); connectNow(); } else { toast('Convite recebido: digite seu nome e toque em Conectar', 5000); $('#inName').focus(); }
  }
  window.__mgp = { S, net, setMap }; // útil para depuração/testes
})();
