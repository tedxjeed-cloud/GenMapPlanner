// Estado compartilhado, operações (LWW por objeto) e desfazer/refazer.
const listeners = {};
export const on = (e, f) => (listeners[e] ??= []).push(f);
export const emit = (e, ...a) => (listeners[e] || []).forEach((f) => f(...a));

export const S = {
  map: null, // {id,name,w,h}
  mapRef: null, // {id,name,data?} para salvar/compartilhar
  objects: new Map(),
  tomb: new Map(),
  me: { id: '', name: '' },
  users: [],
  room: null,
  connected: false,
  isHost: false,
  guestEdit: true,
  sel: new Set(),
  tool: 'select',
  icon: 'rifle',
  color: '#2f7de1',
  opts: { arrow: true, dash: false, width: 4, size: 1, fontSize: 16 },
  grid: false,
  callType: 'arty',
  markType: 'move',
  clockOffset: 0,
  timing: { arty: { delay: 15, dur: 30 }, air: { delay: 10, dur: 15 } },
  nextLabel: '',
  showLabels: true,
};

let lastRev = 0;
export const now = () => Date.now() + S.clockOffset;
export const nextRev = () => (lastRev = Math.max(Date.now(), lastRev + 1));
export const uid = () => (S.me.id || 'x').slice(0, 4) + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
const clone = (o) => JSON.parse(JSON.stringify(o));
const newer = (a, b) => a.rev > b.rev || (a.rev === b.rev && (a.by || '') > (b.by || ''));

export function canEdit() { return !S.connected || S.isHost || S.guestEdit; }

/** Aplica operações (locais ou remotas) com resolução "último escreve vence". */
export function applyOps(ops) {
  let changed = false;
  for (const op of ops) {
    if (op.a === 'set') {
      const o = op.o, cur = S.objects.get(o.id), t = S.tomb.get(o.id);
      if (t !== undefined && t >= o.rev) continue;
      if (cur && !newer(o, cur)) continue;
      S.objects.set(o.id, o); S.tomb.delete(o.id); changed = true;
    } else if (op.a === 'del') {
      const cur = S.objects.get(op.id);
      if (cur && cur.rev > op.rev) continue;
      if (cur) { S.objects.delete(op.id); changed = true; }
      S.tomb.set(op.id, Math.max(op.rev, S.tomb.get(op.id) || 0));
      S.sel.delete(op.id);
    }
  }
  if (changed) { for (const id of [...S.sel]) if (!S.objects.has(id)) S.sel.delete(id); }
  emit('objects');
  return changed;
}

const undoStack = [], redoStack = [];
const stamp = (ops) => ops.map((op) => {
  if (op.a === 'set') { op.o.rev = nextRev(); op.o.by = S.me.id; }
  else op.rev = nextRev();
  return op;
});

/** Alteração local: aplica, envia pela rede e registra para desfazer. */
export function commit(ops, { record = true } = {}) {
  ops = ops.filter((op) => op.a === 'set' || S.objects.has(op.id));
  if (!ops.length) return;
  const inv = [];
  for (const op of ops) {
    const id = op.a === 'set' ? op.o.id : op.id, prev = S.objects.get(id);
    inv.unshift(prev ? { a: 'set', o: clone(prev) } : { a: 'del', id });
  }
  stamp(ops);
  applyOps(ops);
  emit('local-ops', ops);
  if (record) {
    undoStack.push({ fwd: clone(ops), inv }); if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
  }
  emit('changed');
}
/** Alteração intermediária (arrastar): aplica e envia sem registrar. */
export function live(ops) { stamp(ops); applyOps(ops); emit('local-ops', ops); }
export function pushUndo(fwd, inv) {
  undoStack.push({ fwd: clone(fwd), inv: clone(inv) }); redoStack.length = 0; emit('changed');
}
export function undo() {
  const e = undoStack.pop(); if (!e) return;
  commit(clone(e.inv), { record: false }); redoStack.push(e); emit('changed');   // atualiza o botão Refazer
}
export function redo() {
  const e = redoStack.pop(); if (!e) return;
  commit(clone(e.fwd), { record: false }); undoStack.push(e); emit('changed');
}
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;
export function resetHistory() { undoStack.length = 0; redoStack.length = 0; }

/** Substitui tudo pelo conteúdo de uma lista de objetos (sem rede). */
export function replaceLocal(list, tomb = []) {
  S.objects.clear(); S.tomb.clear(); S.sel.clear();
  for (const t of tomb) S.tomb.set(t[0], t[1]);
  for (const o of list) S.objects.set(o.id, o);
  emit('objects'); emit('changed');
}
export const listObjects = () => [...S.objects.values()];
export { clone };
