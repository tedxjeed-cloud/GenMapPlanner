// Interface: ferramentas, painéis, mapas, sala (rede) e planos.
import { S, on, applyOps, commit, live, pushUndo, undo, redo, canUndo, canRedo, canEdit, uid, clone, replaceLocal, resetHistory, listObjects } from './state.js';
import { ICONS, CATS, COLORS, ICON_BY_ID, iconUri, registerIcon, removeIcon, customIcons } from './icons.js';
import { initCanvas, hooks, setMapBitmap, fitView, zoomAt, centerOn, redraw, addPing, setCursor, gridRef, CALLS, fmtAge } from './canvas.js';
import { BUNDLED, loadImage, buildMapBitmap, fileToMapData, maxFactor } from './maps.js';
import { Net, normalizeUrl } from './net.js';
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
  const b = BUNDLED.find((x) => x.id === ref.id);
  const src = ref.data || (b && b.src);
  if (!src) { toast('Mapa "' + (ref.name || ref.id) + '" não está disponível neste dispositivo'); return false; }
  busy(true, 'Carregando mapa…');
  try {
    const img = await loadImage(src);
    if (tk !== mapToken) return false;
    baseImg = img;
    S.mapRef = { id: ref.id, name: ref.name || (b && b.name) || 'Mapa personalizado', ...(ref.data ? { data: ref.data } : {}) };
    S.map = { id: ref.id, name: S.mapRef.name, w: img.naturalWidth, h: img.naturalHeight };
    $('#mapName').textContent = S.mapRef.name;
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
  setMapBitmap(r.source, baseImg.naturalWidth, baseImg.naturalHeight, keepView);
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
const TOOL_KEYS = { r: 'rect', c: 'call', v: 'select', h: 'pan', u: 'unit', p: 'draw', l: 'line', a: 'arrow', o: 'circle', t: 'text', e: 'erase', g: 'ping' };
$('#nextLabel').value = S.nextLabel = store.get('nextLabel', '');
$('#nextLabel').oninput = (e) => { S.nextLabel = e.target.value; store.set('nextLabel', S.nextLabel); };
hooks.onUnitPlaced = () => {
  const m = S.nextLabel.match(/^(.*?)(\d+)$/);
  if (m) { S.nextLabel = m[1] + (+m[2] + 1); $('#nextLabel').value = S.nextLabel; store.set('nextLabel', S.nextLabel); }
};
$('#showLabels').checked = S.showLabels = store.get('showLabels', true);
$('#showLabels').onchange = (e) => { S.showLabels = e.target.checked; store.set('showLabels', S.showLabels); redraw(); };
function updateCallUI() {
  $('#callArty').classList.toggle('on', S.tool === 'call' && S.callType === 'arty');
  $('#callAir').classList.toggle('on', S.tool === 'call' && S.callType === 'air');
  $('#callHelp').textContent = S.tool !== 'call' ? 'Escolha o tipo e marque no mapa. Todos na sala são avisados na hora.' : S.callType === 'air' ? 'Arraste no mapa: do ponto de entrada até o fim da rajada.' : 'Toque no alvo (arraste para definir o raio).';
}
$('#callArty').onclick = () => { S.callType = 'arty'; setTool('call'); };
$('#callAir').onclick = () => { S.callType = 'air'; setTool('call'); };
function setTool(t) {
  S.tool = t; updateCallUI();
  $$('#tools button').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  $('#stage').style.cursor = t === 'pan' ? 'grab' : t === 'select' ? 'default' : 'crosshair';
  updateRO();
}
$$('#tools button').forEach((b) => (b.onclick = () => { setTool(b.dataset.tool); if (b.dataset.tool === 'unit') showTab('icons'); }));
function updateRO() { $('#roBadge').hidden = canEdit(); $('#roBadge').textContent = '👁 Somente leitura (chamados 📡 liberados)'; }

// ---------- painel: abas ----------
const mobile = () => matchMedia('(max-width:760px)').matches;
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
  const cur = S.objects.get(id); if (!cur || !(canEdit() || cur.k === 'call')) return;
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
      <label class="field">Observações<textarea data-f="note" rows="2" placeholder="Ordens, rota, frequência de rádio…">${esc(o.note)}</textarea></label>`;
    } else if (o.k === 'call') {
      const def = CALLS[o.type] || CALLS.arty;
      h += `<p><b style="color:${def.color}">${def.name}</b> · ${gridRef(o.x, o.y)}<br><small class="hint">por ${esc(o.by_name || '—')} · ${o.status === 'done' ? 'executado' : 'há ' + fmtAge(Date.now() - (o.t || Date.now()))}</small></p>
      <label class="field">Observação<input data-f="note" value="${esc(o.note)}" placeholder="Ex.: confirmar com o líder"></label>
      <div class="row"><button id="cDone">${o.status === 'done' ? '↺ Reativar' : '✔ Marcar como executado'}</button><button id="cDel" class="danger">Cancelar chamado</button></div>`;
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
  if (objs.length === 1 && objs[0].k === 'call') h += '';
  else h += `<div class="row"><button id="iDup">⧉ Duplicar</button><button id="iCenter">◎ Centralizar</button><button id="iDel" class="danger">🗑 Excluir</button></div>`;
  el.innerHTML = h;
  if (ro && objs[0].k !== 'call') { $$('input,textarea,button', el).forEach((x) => { if (x.id !== 'iCenter') x.disabled = true; }); }

  $$('[data-f]', el).forEach((inp) => {
    const f = inp.dataset.f, id = objs[0].id;
    const val = () => (inp.type === 'checkbox' ? inp.checked : inp.type === 'range' || inp.type === 'number' ? +inp.value : inp.value);
    const sync = () => $$(`[data-f=${f}]`, el).forEach((x) => { if (x !== inp) x.value = inp.value; });
    inp.addEventListener('input', () => { sync(); editField(id, { [f]: val() }, inp.type === 'checkbox'); });
    inp.addEventListener('change', () => editField(id, { [f]: val() }, true));
  });
  const rot = $('#rotOn', el);
  if (rot) rot.onchange = () => { const r = $('[data-f=rot]', el); r.disabled = !rot.checked; editField(objs[0].id, { rot: rot.checked ? +r.value : null }, true); };
  $$('#inspIcons .ib', el).forEach((b) => (b.onclick = () => { editField(objs[0].id, { icon: b.dataset.i }, true); renderInspector(true); }));
  if ($('#iDel', el)) { $('#iDel', el).onclick = deleteSelection; $('#iDup', el).onclick = duplicateSelection; $('#iCenter', el).onclick = () => centerSel(); }
  if ($('#cDel', el)) $('#cDel', el).onclick = () => { const id = objs[0].id; commit([{ a: 'del', id }]); S.sel = new Set(); renderInspector(true); };
  if ($('#cDone', el)) $('#cDone', el).onclick = () => { const o = clone(objs[0]); o.status = o.status === 'done' ? 'active' : 'done'; commit([{ a: 'set', o }]); renderInspector(true); };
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
    if (c.k === 'line') c.pts = c.pts.map((p) => [p[0] + 25, p[1] + 25]); else { c.x += 25; c.y += 25; }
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
  const calls = listObjects().filter((o) => o.k === 'call').sort((a, b) => (b.t || 0) - (a.t || 0));
  const callsHtml = calls.length ? '<div class="hint">📡 Chamados</div><div class="ulist">' + calls.map((o) => { const d = CALLS[o.type] || CALLS.arty; return `<div class="it" data-call="${o.id}" style="border-color:${d.color}"><div style="font-size:22px">${o.type === 'air' ? '✈' : '💥'}</div><div><b style="color:${d.color}">${d.name}</b> · ${gridRef(o.x, o.y)}<br><small>${esc(o.by_name || '')} · ${o.status === 'done' ? 'executado' : 'há ' + fmtAge(Date.now() - (o.t || Date.now()))}</small></div></div>`; }).join('') + '</div><hr style="border-color:#374030">' : '';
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
function beep() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); const o = actx.createOscillator(), g = actx.createGain(); o.connect(g); g.connect(actx.destination); o.type = 'square'; o.frequency.value = 880; g.gain.value = 0.08; o.start(); o.frequency.setValueAtTime(660, actx.currentTime + 0.12); o.stop(actx.currentTime + 0.26); } catch {} }
function alertCall(o) {
  const d = CALLS[o.type] || CALLS.arty;
  toast(`📡 ${o.by_name || 'Alguém'} chamou ${d.name} em ${gridRef(o.x, o.y)}`, 5000);
  beep(); try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch {}
  addPing(o.x, o.y, d.color, '');
}
setInterval(() => { if (document.hidden) return; if (activeTab() === 'list') renderList(); }, 1000);
hooks.onCallPlaced = () => { if (net.isOpen) toast('Chamado enviado a todos na sala', 2500); };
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
      const fresh = m.ops.filter((op) => op.a === 'set' && op.o.k === 'call' && !S.objects.has(op.o.id) && !S.tomb.has(op.o.id) && Date.now() - (op.o.t || 0) < 30000).map((op) => op.o);
      applyOps(m.ops); redraw(); fresh.forEach(alertCall); break;
    }
    case 'users': S.users = m.users; $('#netTxt').textContent = `Sala ${S.room} · ${S.users.length}`; renderRoom(); if (activeTab() === 'obj') renderInspector(true); break;
    case 'map': if (m.map) await setMap(m.map); break;
    case 'settings': S.guestEdit = m.guestEdit; updateRO(); renderRoom(); toast(S.guestEdit ? 'O host liberou a edição para todos' : 'O host travou a edição (somente leitura)'); break;
    case 'ping': addPing(m.x, m.y, m.color, m.name); break;
    case 'cursor': setCursor(m.id, m.x, m.y, m.name, m.gone); break;
    case 'denied': toast('Você não tem permissão para editar nesta sala'); break;
    case 'error': net.close(true); onStatus('error', m.msg); $('#dNet').showModal(); break;
  }
}
async function onWelcome(m) {
  const rejoin = S.room === cfg.room && S.joined;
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
function connectNow() {
  const name = $('#inName').value.trim(), room = $('#inRoom').value.trim().toUpperCase(), url = normalizeUrl($('#inUrl').value);
  if (!name) return toast('Informe seu nome');
  if (!room) return toast('Informe o código da sala');
  if (!url) return toast('Informe o endereço do servidor');
  S.me.name = name; store.set('name', name); store.set('url', $('#inUrl').value.trim());
  if (S.room && S.room !== room) S.joined = false;
  cfg = { url, room, name, id: S.me.id, pass: $('#inPass').value };
  net.connect(cfg); $('#dNet').close();
}
function openNet() {
  $('#inName').value = S.me.name || store.get('name', '');
  $('#inRoom').value = $('#inRoom').value || store.get('room', '');
  let u = store.get('url', '');
  if (!u && !dsk && !/^(localhost|127\.|capacitor)/.test(location.hostname) && /^https?:/.test(location.protocol)) u = location.host;
  $('#inUrl').value = $('#inUrl').value || u;
  $('#hostBox').hidden = !dsk;
  $('#dNet').showModal();
}
$('#btnNet').onclick = () => { if (net.wantOpen) { showTab('room'); } else openNet(); };
$('#btnConnect').onclick = connectNow;
$('#btnGenRoom').onclick = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; $('#inRoom').value = Array.from({ length: 5 }, () => a[Math.floor(Math.random() * a.length)]).join(''); };
$('#btnHostPc').onclick = async () => {
  try {
    const r = await dsk.startHost();
    $('#inUrl').value = '127.0.0.1:' + r.port;
    if (!$('#inRoom').value) $('#btnGenRoom').click();
    $('#hostInfo').innerHTML = 'Servidor ativo. Passe aos jogadores um destes endereços (mesma rede/VPN) e o código da sala:<br><b>' + (r.ips.length ? r.ips.map((ip) => ip + ':' + r.port).join('<br>') : 'nenhum IP de rede encontrado') + '</b><br>Também funciona abrir <code>http://ip:' + r.port + '</code> no navegador.';
    store.set('hosting', true);
  } catch (e) { toast('Não foi possível hospedar: ' + e.message); }
};

function renderRoom() {
  const el = $('#roomInfo'); if (!el) return;
  if (!net.wantOpen) {
    el.innerHTML = `<p class="hint">Você está <b>offline</b> (plano local). Conecte-se a uma sala para ver e editar as posições junto com o grupo.</p><button class="wide primary" id="rConnect">Conectar a uma sala</button>`;
    $('#rConnect').onclick = openNet; return;
  }
  const st = S.connected ? '<span class="badge" style="background:#3fa34d">online</span>' : '<span class="badge">reconectando…</span>';
  el.innerHTML = `<p>Sala <b>${esc(S.room)}</b> ${st} ${S.isHost ? '<span class="badge">HOST</span>' : ''}</p>
    <div>${S.users.map((u) => `<div class="user"><span class="dot"></span>${esc(u.name)} ${u.host ? '<span class="badge">host</span>' : ''} ${u.id === S.me.id ? '<small>(você)</small>' : ''}</div>`).join('') || '<p class="hint">—</p>'}</div>
    ${S.isHost ? `<hr style="border-color:#374030"><label class="chk"><input type="checkbox" id="rGuest" ${S.guestEdit ? 'checked' : ''}> Convidados podem editar</label>` : ''}
    <div class="row" style="margin-top:12px"><button id="rPing">📣 Chamar atenção</button><button id="rLeave" class="danger">Sair da sala</button></div>
    <p class="hint">Dica: segure <b>Alt</b>+clique (PC) ou use a ferramenta 📣 para marcar um ponto que todos veem por alguns segundos.</p>`;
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
$('#btnShareCode').onclick = async () => { try { if (!(await shareText('Plano MapGen Planner', $('#codeOut').value))) toast('Compartilhamento não suportado aqui — use Copiar'); } catch {} };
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
  setUSize(S.opts.size); buildPalette(); setTool('select'); updateUndo(); renderRoom(); renderInspector(true);
  $('#btnGrid').style.borderColor = S.grid ? 'var(--acc)' : '';
  const saved = loadAutosave();
  await setMap(saved && saved.map ? saved.map : { id: BUNDLED[0].id, name: BUNDLED[0].name });
  if (saved && saved.objects) { replaceLocal(saved.objects); resetHistory(); }
  fitView();
  if ('serviceWorker' in navigator && 0) navigator.serviceWorker.register('sw.js');
  window.__mgp = { S, net, setMap }; // útil para depuração/testes
})();
