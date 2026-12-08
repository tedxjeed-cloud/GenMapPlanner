// Cliente WebSocket com reconexão automática.
export function normalizeUrl(input) {
  let u = (input || '').trim();
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) u = u.replace(/^http/i, 'ws');
  if (!/^wss?:\/\//i.test(u)) u = 'ws://' + u;
  const m = u.match(/^(wss?:\/\/)([^/:]+)(:\d+)?(.*)$/i);
  if (m && !m[3] && m[1].toLowerCase() === 'ws://') u = m[1] + m[2] + ':8765' + m[4];
  return u;
}

export class Net {
  constructor({ onMessage, onStatus }) {
    this.onMessage = onMessage; this.onStatus = onStatus;
    this.ws = null; this.cfg = null; this.wantOpen = false; this.retry = 0; this.timer = null;
  }
  connect(cfg) {
    this.close(true);
    this.cfg = cfg; this.wantOpen = true; this.retry = 0; this._open();
  }
  _open() {
    clearTimeout(this.timer);
    this.onStatus('connecting');
    let ws;
    try { ws = new WebSocket(this.cfg.url); } catch (e) { this.onStatus('error', 'Endereço inválido'); this.wantOpen = false; return; }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      const c = this.cfg;
      ws.send(JSON.stringify({ t: 'join', room: c.room, name: c.name, id: c.id, pass: c.pass || '' }));
    };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'welcome') this.onStatus('open');
      this.onMessage(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.wantOpen) {
        this.onStatus('reconnecting');
        this.timer = setTimeout(() => this._open(), Math.min(1000 * 2 ** this.retry++, 10000));
      } else this.onStatus('closed');
    };
    ws.onerror = () => {};
  }
  get isOpen() { return !!this.ws && this.ws.readyState === 1; }
  send(obj) { if (this.isOpen) this.ws.send(JSON.stringify(obj)); }
  close(silent) {
    this.wantOpen = false; clearTimeout(this.timer);
    const ws = this.ws; this.ws = null;
    if (ws) { try { ws.close(); } catch {} }
    if (!silent) this.onStatus('closed');
  }
}

// Código curto do diretório (ex.: FM-4821). Devolve {url, room} ou lança erro com mensagem amigável.
export const extractCode = (c) => { c = String(c || '').toUpperCase(); const m = c.match(/FM-?(\d{4})/) || c.trim().match(/^(\d{4})$/); return m ? 'FM-' + m[1] : null; };
export const isShortCode = (c) => !!extractCode(c);
export async function resolveCode(code) {
  const cfg = await fetch('config.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}));
  if (!cfg.directory) throw new Error('Este app não tem diretório de códigos configurado');
  const c = extractCode(code);
  const r = await fetch(cfg.directory.replace(/\/+$/, '') + '/api/resolve/' + c, { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'não foi possível achar o código');
  return { url: j.url, room: c };
}
