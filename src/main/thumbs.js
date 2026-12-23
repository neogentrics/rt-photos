'use strict';
// Small pictures of the folder for the thumbnail strip, made in a window of their own that is never shown: a file that
// breaks a decoder takes that process with it, not the viewer. One at a time, with the same time and memory limits as a
// picture. Kept in memory only; nothing is written to disk.
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');

const PAGE = path.join(__dirname, '..', 'renderer', 'thumbs.html');
const MAX_KEPT = 600;

/** `read(file)` is the viewer's own checked reading of a file; `limits` its safety limits. */
function createThumbs({ read, limits }) {
  let win = null;
  let loaded = null;
  let job = null;          // the one being made: { id, done }
  let last = 0;
  let queue = Promise.resolve();
  const kept = new Map();  // file, size and time of change -> the small picture, or null for one that can't be made

  ipcMain.on('thumb-done', (event, id, bytes) => {
    if (win && event.sender === win.webContents && job?.id === id) job.done(bytes instanceof Uint8Array ? bytes : null);
  });

  function stop() {
    job?.done(null);
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
    loaded = null;
  }

  function start() {
    if (win) return loaded;
    const made = new BrowserWindow({
      show: false,
      webPreferences: { preload: path.join(__dirname, 'preload-thumbs.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
    });
    made.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    made.webContents.on('will-navigate', (event) => event.preventDefault());
    made.webContents.on('render-process-gone', () => { if (win === made) stop(); });
    win = made;
    loaded = made.loadFile(PAGE);
    return loaded;
  }

  async function make(file) {
    const got = await read(file);
    if (got.problem) return null;
    await start();
    const { format, mime } = got.info;
    const target = win;
    return new Promise((resolve) => {
      let timer = null;
      let watch = null;
      const done = (bytes) => { clearTimeout(timer); clearInterval(watch); job = null; resolve(bytes); };
      job = { id: (last += 1), done };
      // Over a limit: the process is ended, and the next picture starts a new one.
      timer = setTimeout(stop, limits.seconds * 1000);
      watch = setInterval(() => {
        const pid = target.isDestroyed() ? 0 : target.webContents.getOSProcessId();
        const used = app.getAppMetrics().find((m) => m.pid === pid)?.memory.workingSetSize / 1024;
        if (used > limits.memoryMB) stop();
      }, 250);
      target.webContents.send('thumb-job', { id: job.id, bytes: got.bytes, format, mime, maxPixels: limits.pixels, platform: process.platform });
    });
  }

  /** The small picture of a file, or null. `stale()` says the folder has been left, so it is no longer wanted. */
  function get(file, stale) {
    const result = queue.then(async () => {
      if (stale()) return null;
      const stat = await fs.promises.stat(file);
      const key = `${file}\n${stat.size}\n${stat.mtimeMs}`;
      if (kept.has(key)) return kept.get(key);
      const bytes = await make(file);
      if (stale()) return null;
      kept.set(key, bytes);
      if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value);
      return bytes;
    }).catch(() => null);
    queue = result;
    return result;
  }

  return { get, stop };
}

module.exports = { createThumbs };
