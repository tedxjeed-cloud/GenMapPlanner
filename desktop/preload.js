'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', { startHost: () => ipcRenderer.invoke('host:start'), startTunnel: () => ipcRenderer.invoke('tunnel:start'), stopTunnel: () => ipcRenderer.invoke('tunnel:stop'), platform: process.platform });
