'use strict';
// Shell desktop (Windows/Linux/macOS) do General's Map Planner.
const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { startRelay, lanAddresses } = require('./server/relay');

let ui = null, hostRelay = null;

async function createWindow() {
  // servidor local (somente 127.0.0.1) que entrega o app para a janela
  ui = await startRelay({ port: 0, host: '127.0.0.1', webRoot: path.join(__dirname, 'www') });
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 720, minHeight: 520, backgroundColor: '#cdd0bf', title: "General's Map Planner",
    icon: path.join(__dirname, 'www', 'icon-512.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },   // a batalha não desacelera com a janela escondida
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.loadURL('http://127.0.0.1:' + ui.port + '/');
}

ipcMain.handle('host:start', async () => {
  if (!hostRelay) {
    let lastErr;
    for (const port of [8765, 8766, 8767, 0]) {
      try { hostRelay = await startRelay({ port, host: '0.0.0.0', webRoot: path.join(__dirname, 'www') }); break; } catch (e) { lastErr = e; }
    }
    if (!hostRelay) throw lastErr;
  }
  return { port: hostRelay.port, ips: lanAddresses() };
});

let tunnel = null;
function cfPath() {
  const exe = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
  for (const p of [path.join(process.resourcesPath || '', 'bin', exe), path.join(__dirname, 'bin', exe)]) if (fs.existsSync(p)) return p;
  return null;
}
let reg = null, hb = null;
function dirUrl() { try { return (JSON.parse(fs.readFileSync(path.join(__dirname, 'www', 'config.json'), 'utf8')).directory || '').replace(/\/+$/, ''); } catch (e) { return ''; } }
async function unregister() {
  if (hb) { clearInterval(hb); hb = null; }
  const r = reg; reg = null;
  if (r) { try { await fetch(r.dir + '/api/register/' + r.code, { method: 'DELETE', body: JSON.stringify({ token: r.token }) }); } catch (e) {} }
}
async function register(url) {
  const dir = dirUrl(); if (!dir) return null;
  const res = await fetch(dir + '/api/register', { method: 'POST', body: JSON.stringify({ url }), signal: AbortSignal.timeout(10000) });
  const j = await res.json(); if (!res.ok) throw new Error(j.error || 'diretório indisponível');
  reg = { dir, code: j.code, token: j.token, url };
  hb = setInterval(() => { fetch(dir + '/api/register/' + j.code, { method: 'PUT', body: JSON.stringify({ token: j.token, url }) }).catch(() => {}); }, 20 * 60 * 1000);
  return { code: j.code, link: dir + '/' + j.code };
}
function stopTunnel() { unregister(); if (tunnel) { try { tunnel.kill(); } catch (e) {} tunnel = null; } }
// Túnel Cloudflare: gera um endereço https público que leva ao servidor deste PC
ipcMain.handle('tunnel:start', async () => {
  if (!hostRelay) throw new Error('inicie o servidor primeiro');
  const bin = cfPath();
  if (!bin) throw new Error('cloudflared não encontrado (use o zip completo do Windows)');
  stopTunnel();
  return await new Promise((resolve, reject) => {
    const child = spawn(bin, ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:' + hostRelay.port], { windowsHide: true });
    tunnel = child; let done = false, log = '';
    const timer = setTimeout(() => { if (!done) { done = true; stopTunnel(); reject(new Error('tempo esgotado ao criar o túnel (sem internet?)')); } }, 45000);
    const onData = (d) => {
      log += d.toString(); if (log.length > 20000) log = log.slice(-10000);
      const m = log.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (m && !done) { done = true; clearTimeout(timer); register(m[0]).then((d) => resolve({ url: m[0], ...(d || {}) }), (e) => resolve({ url: m[0], dirError: e.message })); }
    };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    child.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); reject(e); } });
    child.on('exit', () => { if (tunnel === child) tunnel = null; if (!done) { done = true; clearTimeout(timer); reject(new Error('o túnel fechou: ' + log.split('\n').slice(-3).join(' ').slice(0, 200))); } });
  });
});
ipcMain.handle('tunnel:stop', () => { stopTunnel(); return true; });
app.on('before-quit', stopTunnel);

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { app.quit(); });
