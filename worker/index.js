// MapGen Planner — diretório de códigos (Cloudflare Worker + KV).
// Guarda só "FM-1234 -> https://xxxx.trycloudflare.com" por algumas horas.
// Não recebe nem vê nenhum dado do jogo: o tráfego passa direto pelo PC do host.
const TTL = 6 * 3600;                       // um código vive 6 h (renovado enquanto o host estiver aberto)
const TUNNEL = /^https:\/\/[a-z0-9-]{3,100}\.trycloudflare\.com$/;
const CODE = /^FM-\d{4}$/;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS', 'access-control-allow-headers': 'content-type' };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
const norm = (c) => { const m = String(c || '').toUpperCase().match(/^FM-?(\d{4})$/); return m ? 'FM-' + m[1] : null; };
const cleanUrl = (u) => { u = String(u || '').trim().replace(/\/+$/, ''); return TUNNEL.test(u) ? u : null; };
const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, '') || '/';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const ip = req.headers.get('cf-connecting-ip') || 'x';

    // POST /api/register {url} -> {code, token}
    if (path === '/api/register' && req.method === 'POST') {
      let b; try { b = await req.json(); } catch { return json({ error: 'json inválido' }, 400); }
      const u = cleanUrl(b.url); if (!u) return json({ error: 'só endereços trycloudflare.com' }, 400);
      // limite simples: 30 cadastros por hora por IP
      const rk = 'rl:' + ip + ':' + Math.floor(Date.now() / 3600000), n = +(await env.CODES.get(rk) || 0);
      if (n >= 30) return json({ error: 'muitas tentativas, tente mais tarde' }, 429);
      await env.CODES.put(rk, String(n + 1), { expirationTtl: 3700 });
      for (let i = 0; i < 25; i++) {
        const code = 'FM-' + String(Math.floor(Math.random() * 10000)).padStart(4, '0');
        if (await env.CODES.get('c:' + code)) continue;
        const token = rnd();
        await env.CODES.put('c:' + code, JSON.stringify({ url: u, token }), { expirationTtl: TTL });
        return json({ code, token, ttl: TTL });
      }
      return json({ error: 'sem códigos livres agora' }, 503);
    }

    // PUT /api/register/FM-1234 {token,url} (renova) | DELETE (encerra)
    let m = path.match(/^\/api\/register\/([^/]+)$/);
    if (m && (req.method === 'PUT' || req.method === 'DELETE')) {
      const code = norm(m[1]); if (!code) return json({ error: 'código inválido' }, 400);
      let b = {}; try { b = await req.json(); } catch {}
      const cur = JSON.parse(await env.CODES.get('c:' + code) || 'null');
      if (!cur || cur.token !== b.token) return json({ error: 'não autorizado' }, 403);
      if (req.method === 'DELETE') { await env.CODES.delete('c:' + code); return json({ ok: true }); }
      const u = b.url ? cleanUrl(b.url) : cur.url; if (!u) return json({ error: 'endereço inválido' }, 400);
      await env.CODES.put('c:' + code, JSON.stringify({ url: u, token: cur.token }), { expirationTtl: TTL });
      return json({ ok: true, ttl: TTL });
    }

    // GET /api/resolve/FM-1234 -> {url}
    m = path.match(/^\/api\/resolve\/([^/]+)$/);
    if (m && req.method === 'GET') {
      const code = norm(m[1]); if (!code) return json({ error: 'código inválido' }, 400);
      const rk = 'rr:' + ip + ':' + Math.floor(Date.now() / 60000), n = +(await env.CODES.get(rk) || 0);
      if (n >= 40) return json({ error: 'muitas tentativas' }, 429);
      await env.CODES.put(rk, String(n + 1), { expirationTtl: 120 });
      const cur = JSON.parse(await env.CODES.get('c:' + code) || 'null');
      return cur ? json({ url: cur.url, code }) : json({ error: 'código não encontrado ou expirado' }, 404);
    }

    // GET /FM-1234 -> leva direto para o servidor do host, já com a sala
    m = path.match(/^\/([^/]+)$/);
    if (m && req.method === 'GET' && norm(m[1])) {
      const code = norm(m[1]), cur = JSON.parse(await env.CODES.get('c:' + code) || 'null');
      if (!cur) return new Response(page('Código ' + code + ' não encontrado ou expirado', 'Peça ao host para abrir a sala de novo.'), { status: 404, headers: { 'content-type': 'text/html;charset=utf-8' } });
      return Response.redirect(cur.url + '/?s=' + code, 302);
    }

    if (path === '/' ) return new Response(page('MapGen Planner', 'Diretório de códigos de sala. Abra <b>/FM-1234</b> com o código que o host passou.'), { headers: { 'content-type': 'text/html;charset=utf-8' } });
    return json({ error: 'não encontrado' }, 404);
  },
};
const page = (t, p) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t}</title><body style="font:16px system-ui;background:#12160f;color:#e8ecdf;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center"><div><h2>${t}</h2><p>${p}</p></div>`;
