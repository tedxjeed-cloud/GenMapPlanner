'use strict';
// Shell desktop (Windows/Linux/macOS) do MapGen Planner.
const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const { startRelay, lanAddresses } = require('./server/relay');

let ui = null, hostRelay = null;

async function createWindow() {
  // servidor local (somente 127.0.0.1) que entrega o app para a janela
  ui = await startRelay({ port: 0, host: '127.0.0.1', webRoot: path.join(__dirname, 'www') });
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 720, minHeight: 520, backgroundColor: '#12160f', title: 'MapGen Planner',
    icon: path.join(__dirname, 'www', 'icon-512.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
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

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { app.quit(); });
