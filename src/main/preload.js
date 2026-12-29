'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (listener) => ipcRenderer.on(channel, (event, value) => listener(value));

// All the page can ask for. It never names a path: a dropped file is turned into one here, from the file object itself.
// The fonts a person adds (recon-theme, section 8): the page asks, the main process keeps them in its own folder and checks every file again.
contextBridge.exposeInMainWorld('reconFonts', {
  list: () => ipcRenderer.invoke('fonts:list'),
  read: (id) => ipcRenderer.invoke('fonts:read', id),
  write: (meta, bytes) => ipcRenderer.invoke('fonts:write', meta, bytes),
  remove: (id) => ipcRenderer.invoke('fonts:remove', id),
});

contextBridge.exposeInMainWorld('photos', {
  ready: () => ipcRenderer.invoke('ready'),
  whatsNew: (onStart) => ipcRenderer.invoke('whats-new', onStart),
  open: () => ipcRenderer.invoke('open-dialog'),
  close: () => ipcRenderer.invoke('close-picture'),
  recentOpen: (i) => ipcRenderer.invoke('recent-open', i),
  recentClear: () => ipcRenderer.invoke('recent-clear'),
  recentKeep: (on_) => ipcRenderer.invoke('recent-keep', on_),
  clip: (id) => ipcRenderer.invoke('clip', id),
  defaultOffer: () => ipcRenderer.invoke('default-offer'),
  defaultSet: (ids) => ipcRenderer.invoke('default-set', ids),
  toggleStrip: () => ipcRenderer.invoke('strip'),
  saveCopy: (id, kind, bytes) => ipcRenderer.invoke('save-copy', id, kind, bytes),
  saveClean: (id) => ipcRenderer.invoke('save-clean', id),
  print: (wide) => ipcRenderer.invoke('print', wide),
  setWallpaper: (bytes) => ipcRenderer.invoke('wallpaper', bytes),
  batchStart: () => ipcRenderer.invoke('batch-start'),
  batchClean: (i) => ipcRenderer.invoke('batch-clean', i),
  batchRead: (i) => ipcRenderer.invoke('batch-read', i),
  batchSave: (i, kind, bytes) => ipcRenderer.invoke('batch-save', i, kind, bytes),
  batchEnd: () => ipcRenderer.invoke('batch-end'),
  copyPicture: (bytes) => ipcRenderer.invoke('copy-picture', bytes),
  onSlideSeconds: on('slide-seconds'),
  thumb: (i) => ipcRenderer.invoke('thumb', i),
  go: (i) => ipcRenderer.invoke('go', i),
  grid: (on_) => ipcRenderer.invoke('grid', on_),
  onFolder: on('folder'),
  onStrip: on('strip'),
  onClosed: on('closed'),
  onRecent: on('recent'),
  drop: (file) => ipcRenderer.invoke('open-dropped', webUtils.getPathForFile(file)),
  step: (by) => ipcRenderer.invoke('step', by),
  shown: (id) => ipcRenderer.send('shown', id),
  working: (id) => ipcRenderer.send('working', id),
  fullScreen: (on_) => ipcRenderer.invoke('full-screen', on_),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  updatesChoice: (yes) => ipcRenderer.invoke('updates-choice', yes),
  restartForUpdate: () => ipcRenderer.invoke('update-restart'),
  openReleases: () => ipcRenderer.invoke('open-releases'),
  openPatreon: () => ipcRenderer.invoke('open-patreon'),
  // These act on the picture on screen, by its number.
  rename: (id, stem) => ipcRenderer.invoke('rename', id, stem),
  move: (id) => ipcRenderer.invoke('move', id),
  copyTo: (id) => ipcRenderer.invoke('copy-to', id),
  trash: (id) => ipcRenderer.invoke('trash', id),
  beside: (i) => ipcRenderer.invoke('beside', i),
  besideShown: () => ipcRenderer.send('beside-shown'),
  comparing: (on_) => ipcRenderer.send('comparing', on_),
  onUpdate: on('update'),
  onPicture: on('picture'),
  onProblem: on('problem'),
  onFullScreen: on('full-screen'),
  onMenu: on('menu'),
  onAbout: on('about'),
});
