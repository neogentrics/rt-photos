'use strict';
// The app's settings used to live in a folder named after the old product (Recon Photos). The folder follows the product's
// name, so RT Photos keeps its own. On the first start the old settings are COPIED across, and the old folder is never changed
// or deleted: a copy of the old app may still be installed and in use beside this one (docs/design-note.md). If the copy cannot
// be made, the old file is read instead.
const fs = require('node:fs');
const path = require('node:path');

const OLD_NAME = 'Recon Photos';
const FILE = 'settings.json';

/** Where the old settings are, or '' when this app already is the old one. A test may name the place; nothing else may. */
function oldFolder(appData, userData, env = process.env) {
  const folder = env.RPHOTOS_OLD_DATA || path.join(appData, OLD_NAME);
  return path.resolve(folder) === path.resolve(userData) ? '' : folder;
}

/** Copies the old settings to the new folder if the new one has none yet. Returns what happened, for tests and for nothing else. */
function copyOldSettings(old, userData) {
  if (!old) return 'same folder';
  const from = path.join(old, FILE);
  const to = path.join(userData, FILE);
  if (fs.existsSync(to)) return 'already there';
  if (!fs.existsSync(from)) return 'nothing to copy';
  try {
    const text = fs.readFileSync(from, 'utf8');
    JSON.parse(text);                                  // only a file that reads is carried over
    fs.mkdirSync(userData, { recursive: true });
    fs.writeFileSync(to, text, { flag: 'wx' });        // never over a file that is there
    return 'copied';
  } catch {
    return 'could not copy';
  }
}

/** The settings: the new folder's, else the old folder's (read only), else none. */
function readSettings(old, userData) {
  for (const dir of [userData, old]) {
    if (!dir) continue;
    try { return JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8')); } catch { /* try the next */ }
  }
  return {};
}

module.exports = { oldFolder, copyOldSettings, readSettings, OLD_NAME, FILE };
