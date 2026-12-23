'use strict';
// All the thumbnail window can do: take a file's bytes and give a small picture back.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('maker', {
  onJob: (listener) => ipcRenderer.on('thumb-job', (event, job) => listener(job)),
  done: (id, bytes) => ipcRenderer.send('thumb-done', id, bytes),
});
