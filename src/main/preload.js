'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (listener) => ipcRenderer.on(channel, (event, value) => listener(value));

// All the page can ask for. It never names a path: a dropped file is turned into one here, from the file object itself.
contextBridge.exposeInMainWorld('photos', {
  ready: () => ipcRenderer.invoke('ready'),
  open: () => ipcRenderer.invoke('open-dialog'),
  drop: (file) => ipcRenderer.invoke('open-dropped', webUtils.getPathForFile(file)),
  step: (by) => ipcRenderer.invoke('step', by),
  shown: (id) => ipcRenderer.send('shown', id),
  working: (id) => ipcRenderer.send('working', id),
  fullScreen: (on_) => ipcRenderer.invoke('full-screen', on_),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  updatesChoice: (yes) => ipcRenderer.invoke('updates-choice', yes),
  restartForUpdate: () => ipcRenderer.invoke('update-restart'),
  openReleases: () => ipcRenderer.invoke('open-releases'),
  onUpdate: on('update'),
  onPicture: on('picture'),
  onProblem: on('problem'),
  onFullScreen: on('full-screen'),
  onMenu: on('menu'),
});
