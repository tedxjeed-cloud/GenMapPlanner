'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', { startHost: () => ipcRenderer.invoke('host:start'), platform: process.platform });
