'use strict';
// Servidor de salas (relay) do MapGen Planner.
// - WebSocket: sincroniza o plano entre todos os participantes da sala.
// - HTTP: serve o app web (pasta www) para quem quiser abrir direto no navegador.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  return out;
}

const newer = (a, b) => a.rev > b.rev || (a.rev === b.rev && (a.by || '') > (b.by || ''));

function startRelay({ port = 8765, host = '0.0.0.0', webRoot = path.join(__dirname, '..', 'www'), log = () => {} } = {}) {
  const rooms = new Map();

  const server = http.createServer((req, res) => {
    let p = decodeURIComponent((req.url || '/').split('?')[0]);
    if (p === '/api/info') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ app: 'mapgen-planner', rooms: rooms.size }));
    }
    if (p === '/') p = '/index.html';
    const file = path.normalize(path.join(webRoot, p));
    if (!file.startsWith(path.normalize(webRoot))) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(buf);
    });
  });

  const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 * 1024, perMessageDeflate: { threshold: 1024 } });

  const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  const usersOf = (r) => [...r.clients.values()].map((c) => ({ id: c.id, name: c.name, host: c.id === r.hostId }));
  const broadcast = (r, m, except) => { for (const ws of r.clients.keys()) if (ws !== except) send(ws, m); };

  wss.on('connection', (ws) => {
    let room = null, me = null;
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw.toString()); } catch { return; }

      if (m.t === 'join') {
        const code = String(m.room || '').trim().toUpperCase().slice(0, 32);
        if (!code) return send(ws, { t: 'error', code: 'room', msg: 'Informe o código da sala' });
        let r = rooms.get(code), fresh = false;
        if (!r) {
          r = { code, pass: m.pass || '', hostId: String(m.id), guestEdit: true, banned: new Set(), map: null, icons: new Map(), objects: new Map(), tomb: new Map(), clients: new Map(), last: Date.now() };
          rooms.set(code, r); fresh = true; log('sala criada ' + code);
        } else if (r.pass && r.pass !== (m.pass || '')) {
          return send(ws, { t: 'error', code: 'pass', msg: 'Senha da sala incorreta' });
        }
        if (r.banned && r.banned.has(String(m.id))) return send(ws, { t: 'error', code: 'kicked', msg: 'O host removeu você desta sala' });
        room = r;
        me = { id: String(m.id), name: String(m.name || 'Jogador').slice(0, 24) };
        for (const [w2, c] of r.clients) if (c.id === me.id) { r.clients.delete(w2); try { w2.close(); } catch {} }
        r.clients.set(ws, me);
        send(ws, {
          t: 'welcome', now: Date.now(), fresh, host: me.id === r.hostId, guestEdit: r.guestEdit, map: r.map,
          icons: [...r.icons.values()], objects: [...r.objects.values()], tomb: [...r.tomb.entries()], users: usersOf(r),
        });
        broadcast(r, { t: 'users', users: usersOf(r) }, ws);
        return;
      }
      if (!room || !me) return;
      room.last = Date.now();
      const isHost = me.id === room.hostId;

      switch (m.t) {
        case 'ops': {
          if (!Array.isArray(m.ops)) return;
          if (!isHost && !room.guestEdit) {
            const callOnly = m.ops.every((op) => (op.a === 'set' && op.o && (op.o.k === 'call' || op.o.k === 'mark')) || (op.a === 'del' && room.objects.get(op.id) && ['call', 'mark'].includes(room.objects.get(op.id).k)));
            if (!callOnly) return send(ws, { t: 'denied' });
          }
          for (const op of m.ops) {
            if (op.a === 'set' && op.o && op.o.id) {
              const cur = room.objects.get(op.o.id), t = room.tomb.get(op.o.id);
              if (t !== undefined && t >= op.o.rev) continue;
              if (cur && !newer(op.o, cur)) continue;
              room.objects.set(op.o.id, op.o); room.tomb.delete(op.o.id);
            } else if (op.a === 'del' && op.id) {
              const cur = room.objects.get(op.id);
              if (cur && cur.rev > op.rev) continue;
              room.objects.delete(op.id); room.tomb.set(op.id, Math.max(op.rev, room.tomb.get(op.id) || 0));
            }
          }
          broadcast(room, { t: 'ops', ops: m.ops, from: me.id }, ws);
          break;
        }
        case 'map':
          if (!isHost) return;
          room.map = m.map || null;
          broadcast(room, { t: 'map', map: room.map }, ws);
          break;
        case 'settings':
          if (!isHost) return;
          if (typeof m.guestEdit === 'boolean') room.guestEdit = m.guestEdit;
          broadcast(room, { t: 'settings', guestEdit: room.guestEdit });
          break;
        case 'icon': {
          const ic = m.icon;
          if (!ic || typeof ic.id !== 'string' || typeof ic.data !== 'string' || ic.data.length > 300000) return;
          if (!isHost && !room.guestEdit) return;
          room.icons.set(ic.id, { id: ic.id.slice(0, 40), name: String(ic.name || '').slice(0, 60), group: String(ic.group || '').slice(0, 40), data: ic.data, frame: ic.frame !== false });
          broadcast(room, { t: 'icon', icon: room.icons.get(ic.id) }, ws);
          break;
        }
        case 'kick': {
          if (!isHost || !m.id || String(m.id) === me.id) return;
          room.banned.add(String(m.id));
          for (const [w2, c] of room.clients) if (c.id === String(m.id)) { send(w2, { t: 'kicked' }); room.clients.delete(w2); setTimeout(() => { try { w2.close(); } catch {} }, 100); }
          broadcast(room, { t: 'users', users: usersOf(room) });
          broadcast(room, { t: 'cursor', id: String(m.id), gone: true });
          break;
        }
        case 'sim': {
          // batalha simulada: o anfitrião e os convidados trocam mensagens; o servidor só repassa
          const out = { ...m, from: me.id, name: me.name }, to = Array.isArray(m.to) ? new Set(m.to.map(String)) : null;
          delete out.to;
          for (const [w2, c] of room.clients) if (w2 !== ws && (!to || to.has(c.id))) send(w2, out);
          if (m.k === 'lobby') send(ws, { t: 'sim', k: 'ack' });
          break;
        }
        case 'ping':
          broadcast(room, { t: 'ping', x: +m.x, y: +m.y, from: me.id, name: me.name, color: m.color }, ws);
          break;
        case 'cursor':
          broadcast(room, { t: 'cursor', id: me.id, name: me.name, x: +m.x, y: +m.y }, ws);
          break;
      }
    });

    ws.on('close', () => {
      if (!room) return;
      if (room.clients.get(ws) === me) {
        room.clients.delete(ws);
        broadcast(room, { t: 'users', users: usersOf(room) });
        broadcast(room, { t: 'cursor', id: me.id, gone: true });
      }
    });
  });

  const hb = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); }
    const now = Date.now();
    for (const r of rooms.values()) for (const [id, o] of r.objects) if ((o.k === 'call' || o.k === 'mark') && now > (o.t || 0) + (o.ttl || 60000) + (o.delay || 0) + (o.dur || 0) + 300000) { r.objects.delete(id); r.tomb.set(id, o.rev || 0); }
    for (const [code, r] of rooms) if (!r.clients.size && now - r.last > 6 * 3600e3) rooms.delete(code);
  }, 30000);

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const actual = server.address().port;
      resolve({
        port: actual, rooms, addresses: lanAddresses,
        close: () => new Promise((r) => { clearInterval(hb); for (const ws of wss.clients) ws.terminate(); wss.close(); server.close(() => r()); }),
      });
    });
  });
}

module.exports = { startRelay, lanAddresses };
