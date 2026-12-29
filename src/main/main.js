'use strict';
// RT Photos: the window, reading the files, and the guard over the viewing process. The rules kept here:
//  - nothing from the window reaches the network (every request but the app's own local files is cancelled, and no name
//    resolves); the one thing that goes online is the updater (update-feed.js), and only after the person said yes;
//  - the page has no Node, is never given a path, and cannot name one: it opens by the Open button, by a file the person
//    dropped on it, or by stepping to a neighbour;
//  - a picture that hangs or swells the viewing process ends that process, not the app.
const { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, Menu, session, shell } = require('electron');
const save = require('./save');
const { clean } = require('./clean');
const organize = require('./organize');
const wallpaper = require('./wallpaper');
const fs = require('node:fs');
const path = require('node:path');
const { sniff, refusal, LIMITS } = require('./sniff');
const { pictures, clipBeside, OPENS, NOT_YET, SUPPORTED } = require('./folder');
const defaults = require('./defaults');
const { execFile } = require('node:child_process');
const { menuTemplate } = require('./menu');
const { createThumbs } = require('./thumbs');
const { Updater, canSelfUpdate } = require('../renderer/shared-core/updater/updater');
const feed = require('./update-feed');
const { refusePortable } = require('../renderer/shared-core/system-check/system-check');
const migrate = require('./migrate');
const { due } = require('../renderer/shared-core/whats-new-notes/notes');

const PAGE = path.join(__dirname, '..', 'renderer', 'index.html');
const SHARED = path.join(__dirname, '..', 'renderer', 'shared', 'theme');
const { pathToFileURL, fileURLToPath } = require('node:url');
const SMOKE = process.argv.includes('--smoke');

// Nothing resolves, except the few GitHub hosts the updater reaches after the person said yes (update-feed.js).
app.commandLine.appendSwitch('host-resolver-rules', `MAP * ~NOTFOUND, ${feed.HOSTS.map((h) => `EXCLUDE ${h}`).join(', ')}`);

// Tests may make a limit stricter, never looser.
const limits = { ...LIMITS };
try {
  for (const [key, value] of Object.entries(JSON.parse(process.env.RPHOTOS_LIMITS || '{}'))) {
    if (key in limits && value > 0) limits[key] = Math.min(limits[key], value);
  }
} catch { /* not JSON: the usual limits */ }

let win = null;
let ready = false;
let waiting = null;           // a file asked for before the page was ready
let list = { files: [], index: -1 };
let turn = 0;                 // each opening has a number, so a slow one can't replace a later one
let timer = null;
let watch = null;
let lost = null;              // what to say once the page is back after the viewing process ended

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const oldData = () => migrate.oldFolder(app.getPath('appData'), app.getPath('userData'));
function readSettings() {
  return migrate.readSettings(oldData(), app.getPath('userData'));
}
function writeSettings(settings) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings));
}
const themeList = (name) => JSON.parse(fs.readFileSync(path.join(SHARED, `${name}.json`), 'utf8'));

// The recent pictures: full paths, kept only on this computer and never handed to the page, which gets the names and asks
// for one by its place in the list. They have a file of their own, so that looking at a picture never rewrites the
// settings. Turned off, the list is deleted and nothing is added.
const MAX_RECENT = 10;
const keepsRecent = () => readSettings().keepRecent !== false;
const recentFile = () => path.join(app.getPath('userData'), 'recent.json');
// The version last seen, for the What's new window. In its own file, like the recent list: an update must not rewrite the settings.
const seenFile = () => path.join(app.getPath('userData'), 'seen.json');
let fresh = false;              // no settings and nothing seen when the app started: a first run, not an update
function whatsNew(onStart) {
  let changelog = '';
  try { changelog = fs.readFileSync(path.join(app.getAppPath(), 'CHANGELOG.md'), 'utf8'); } catch { /* nothing to show */ }
  let seen = '';
  try { seen = String(JSON.parse(fs.readFileSync(seenFile(), 'utf8')).version || ''); } catch { /* none yet */ }
  const { notes, remember } = due({ changelog, current: app.getVersion(), seen, fresh, onStart });
  if (remember) {
    try {
      fs.mkdirSync(path.dirname(seenFile()), { recursive: true });
      fs.writeFileSync(seenFile(), JSON.stringify({ version: remember }));
    } catch { /* shown again next time */ }
  }
  return { version: app.getVersion(), notes };
}
function recentFiles() {
  if (!keepsRecent()) return [];
  try {
    const recent = JSON.parse(fs.readFileSync(recentFile(), 'utf8'));
    return Array.isArray(recent) ? recent.filter((f) => typeof f === 'string' && f).slice(0, MAX_RECENT) : [];
  } catch { return []; }
}
const recentState = () => ({ keep: keepsRecent(), items: recentFiles().map((f) => ({ name: path.basename(f), folder: path.basename(path.dirname(f)) })) });
function recentChanged() {
  buildMenu();
  win?.webContents.send('recent', recentState());
}
function setRecent(recent, keep = keepsRecent()) {
  if (keep !== keepsRecent()) writeSettings({ ...readSettings(), keepRecent: keep });
  if (recent.length) {
    fs.mkdirSync(path.dirname(recentFile()), { recursive: true });
    fs.writeFileSync(recentFile(), JSON.stringify(recent));
  } else fs.rmSync(recentFile(), { force: true });
  recentChanged();
}
function remember(file) {
  if (SMOKE || !keepsRecent()) return;
  try { if (!fs.statSync(file).isFile()) return; } catch { return; }
  setRecent([file, ...recentFiles().filter((f) => f !== file)].slice(0, MAX_RECENT));
}
const openRecent = (i) => { const file = recentFiles()[i]; return file ? open(file) : null; };
const clearRecent = () => setRecent([]);
const keepRecent = (on) => setRecent(on ? recentFiles() : [], on === true);

function closePicture() {
  if (list.index < 0) return;
  turn += 1;       // a file still being read is dropped
  stopGuard();
  list = { files: [], index: -1 };
  lost = null;
  win.setTitle('RT Photos');
  win.webContents.send('folder', []);
  win.webContents.send('closed');
  buildMenu();
}

function buildMenu() {
  const version = app.getVersion();
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate({
    strip: stripOn(),
    wallpaper: wallpaper.desktop(process.platform, process.env) !== null,
    toggleStrip, slideSeconds: slideSeconds(), setSlideSeconds,
    send: (command) => (command === 'check-updates' ? checkForUpdates(true) : command === 'close' ? closePicture() : win?.webContents.send('menu', command)),
    about: () => win?.webContents.send('about', { version, selfUpdates: canSelfUpdate() }),
    version,
    themes: themeList('themes'),
    looks: themeList('looks'),
    settings: readSettings(),
    recent: recentFiles(),
    keep: keepsRecent(),
    hasPicture: list.index >= 0,
    several: list.files.length > 1,
    bin,
    openRecent,
    clearRecent,
    keepRecent,
    mac: process.platform === 'darwin',
  })));
}

function saveSettings(settings) {
  writeSettings({
    ...readSettings(),
    theme: String(settings?.theme).slice(0, 40),
    mode: ['light', 'dark', 'auto'].includes(settings?.mode) ? settings.mode : undefined,
    look: String(settings?.look).slice(0, 20),
    crystal: settings?.crystal === true,
    font: String(settings?.font || 'theme').slice(0, 160),    // 'theme', a family's id, or user:<file name>
  });
  buildMenu();      // the ticks by the chosen theme and look
}

let checked = false;          // once per start, unless the person asks from the Help menu
const updater = new Updater((status) => win?.webContents.send('update', status), {
  owner: feed.OWNER,
  repo: feed.REPO,
  userAgent: 'RTPhotos',
  appName: 'RT Photos',
  disableEnv: ['RPHOTOS_DISABLE_UPDATES'],
  configure: feed.configure(require('../../package.json').updateChannel),
});
async function checkForUpdates(asked) {
  if (!asked && (checked || SMOKE || readSettings().updates !== 'yes')) return;
  checked = true;
  // A test may stand in for GitHub with a made-up answer; only an unpackaged app (never an installed one) listens.
  if (!asked && !app.isPackaged && process.env.RPHOTOS_TEST_UPDATE) {
    try { win?.webContents.send('update', JSON.parse(process.env.RPHOTOS_TEST_UPDATE)); } catch { /* a bad test value shows nothing */ }
    return;
  }
  if (!asked) { updater.start(); return; }        // the first look after 8 seconds, then every 6 hours; nothing when not installed
  const say = (message) => win && dialog.showMessageBox(win, { type: 'info', title: 'Check for Updates', message });
  const status = await updater.check({ silent: false });
  if (status.state === 'unsupported') say(status.message);
  else if (status.state === 'current') say(`RT Photos ${app.getVersion()} is the newest version.`);
  else if (status.state === 'error') say('RT Photos couldn’t reach GitHub to check. Try again later.');
  else if (status.state === 'downloading') say(`Version ${status.version} is downloading. When it is ready, the card at the bottom of the window offers Restart to update.`);
}

function stopGuard() {
  clearTimeout(timer);
  clearInterval(watch);
}

/** End the viewing process and say why when the page comes back. */
function end(why) {
  stopGuard();
  lost = why;
  win.webContents.forcefullyCrashRenderer();
}

/** The time limit, started (again) for the picture or page being put together. */
function armTimer(name) {
  clearTimeout(timer);
  timer = setTimeout(() => end({ name, message: `This picture took more than ${limits.seconds} ${limits.seconds === 1 ? 'second' : 'seconds'} to show, so it was stopped.` }), limits.seconds * 1000);
}

function guard(name) {
  stopGuard();
  armTimer(name);
  // Two pictures are held while they are compared, so the two get twice the memory of one.
  watch = setInterval(() => {
    const pid = win.webContents.getOSProcessId();
    const used = app.getAppMetrics().find((m) => m.pid === pid)?.memory.workingSetSize / 1024;
    if (used > limits.memoryMB * (comparing ? 2 : 1)) end({ name, message: 'This picture needed too much memory, so it was stopped.' });
  }, 250);
}

async function read(file) {
  // Looked at before it is opened: a pipe or a device would never finish reading.
  const stat = await fs.promises.stat(file);
  if (!stat.isFile()) return { problem: 'This is not an ordinary file.' };
  if (stat.size > limits.fileBytes) return { problem: `This file is larger than the safety limit of ${Math.round(limits.fileBytes / 1048576)} MB.` };
  const bytes = await fs.promises.readFile(file);
  const info = sniff(bytes);
  const problem = refusal(info, limits);
  return problem ? { problem } : { bytes, info, size: stat.size, modified: stat.mtimeMs };
}

// The thumbnail strip: off until asked for, since it reads the other pictures in the folder as well.
const thumbs = createThumbs({ read, limits });
const stripOn = () => readSettings().strip === true;
let gridOpen = false;          // the grid asks for small pictures too, only while it is up
const smallWanted = () => stripOn() || gridOpen;
const folderNames = () => list.files.map((f) => path.basename(f));
function toggleStrip() {
  const on = !stripOn();
  writeSettings({ ...readSettings(), strip: on });
  if (!on && !gridOpen) thumbs.stop();
  buildMenu();
  win?.webContents.send('strip', on);
}

// The clip that belongs to the picture on screen. The page asks for it by the picture's number and never names a file.
let beside = { id: 0, clip: null };
async function readClip(id) {
  if (id !== turn || id !== beside.id || !beside.clip) return null;
  try {
    const stat = await fs.promises.stat(beside.clip);
    if (!stat.isFile() || stat.size > limits.fileBytes) return null;
    return await fs.promises.readFile(beside.clip);
  } catch { return null; }
}

// The offer to be the default viewer: worked out here, and acted on only from its button.
const myOffer = () => defaults.offer({ platform: process.platform, packaged: app.isPackaged, env: process.env, execPath: process.execPath });
async function makeDefault(ids) {
  const { way } = myOffer();
  if (way === 'windows' || way === 'windows-portable') { await shell.openExternal(defaults.windowsPage(way, app.getName())); return true; }
  const args = way === 'linux' && Array.isArray(ids) ? defaults.xdgArgs(ids, process.execPath) : null;
  if (!args) return false;
  return new Promise((done) => execFile('xdg-mime', args, { timeout: 15000 }, (err) => done(!err)));
}

// Save a copy: the page made the bytes, the person chooses the place, and the open picture is never written over.
async function saveCopy(id, kind, bytes) {
  const source = list.files[list.index];
  if (id !== turn || !source || !Object.hasOwn(save.KINDS, kind)) return { cancelled: true };
  const [name, endings] = save.KINDS[kind];
  const picked = await dialog.showSaveDialog(win, {
    title: 'Save a copy', defaultPath: await save.suggested(source, kind), filters: [{ name, extensions: endings }], properties: ['showOverwriteConfirmation'],
  });
  if (picked.canceled || !picked.filePath) return { cancelled: true };
  const target = save.withEnding(picked.filePath, kind);
  try { await save.writeCopy(target, bytes, source, kind); } catch (err) { return { error: err.message }; }
  return { saved: path.basename(target) };
}

// A copy without the hidden information: made here from the file itself, so the picture in it is not re-saved.
async function cleanOf(file) {
  const stat = await fs.promises.stat(file);
  if (!stat.isFile() || stat.size > limits.fileBytes) throw new Error('This file can’t be read.');
  return clean(await fs.promises.readFile(file));
}

async function saveClean(id) {
  const source = list.files[list.index];
  if (id !== turn || !source) return { cancelled: true };
  try {
    const made = await cleanOf(source);
    if (!made) return { error: 'This kind of file can’t be copied that way. Choose JPEG, PNG or WebP.' };
    const [name, endings] = save.KINDS[made.kind];
    const picked = await dialog.showSaveDialog(win, {
      title: 'Save a copy', defaultPath: await save.suggested(source, made.kind), filters: [{ name, extensions: endings }], properties: ['showOverwriteConfirmation'],
    });
    if (picked.canceled || !picked.filePath) return { cancelled: true };
    const target = save.withEnding(picked.filePath, made.kind);
    await save.writeCopy(target, made.bytes, source, made.kind);
    return { saved: path.basename(target), removed: made.removed };
  } catch (err) { return { error: err.message }; }
}

// Copies of the whole folder. The list is taken when the folder to save into is chosen; the page names pictures by number.
let batch = null;
async function batchStart() {
  const files = [...list.files];
  if (!files.length) return { count: 0 };
  const picked = await dialog.showOpenDialog(win, { title: 'Where to save the copies', defaultPath: path.dirname(files[0]), properties: ['openDirectory', 'createDirectory'] });
  if (picked.canceled || !picked.filePaths[0]) return { count: 0 };
  batch = { folder: picked.filePaths[0], files };
  return { count: files.length, names: files.map((f) => path.basename(f)), folder: path.basename(batch.folder) };
}

async function batchWrite(source, kind, bytes) {
  try {
    const target = await save.unused(batch.folder, source, kind);
    await save.writeCopy(target, bytes, source, kind);
    return { saved: path.basename(target) };
  } catch (err) { return { error: err.message }; }
}

async function batchClean(i) {
  const source = batch?.files[i];
  if (!source) return { error: 'No such picture.' };
  try {
    const made = await cleanOf(source);
    return made ? batchWrite(source, made.kind, made.bytes) : { passed: true };
  } catch (err) { return { error: err.message }; }
}

async function batchRead(i) {
  const file = batch?.files[i];
  if (!file) return null;
  const name = path.basename(file);
  let result;
  try { result = await read(file); } catch { return { problem: 'The file can’t be read.' }; }
  if (result.problem) return { problem: result.problem };
  const { format, label, mime, width, height } = result.info;
  guard(name);
  return { name, bytes: result.bytes, format, label, mime, width, height, size: result.size, maxPixels: limits.pixels };
}

/** The system's own print box; a picture wider than tall starts out on a sideways page. */
async function printShown(wide) {
  // On Linux, with no printer set up, the print box never opens at all: say what is missing.
  if (process.platform === 'linux' && !(await win.webContents.getPrintersAsync()).length) return { error: 'No printer is set up on this computer. Add one in your system’s settings, then try again.' };
  return new Promise((done) => win.webContents.print({ landscape: wide }, (success, reason) => done(success || /cancel/i.test(reason) ? {} : { error: 'The picture couldn’t be sent to a printer.' })));
}

/** A copy of what is on screen, kept in the app's own folder, put on the desktop by the system's own command. */
async function setWallpaper(bytes) {
  if (!(bytes instanceof Uint8Array) || !save.KINDS.jpg[2](bytes)) return { error: 'This picture can’t be set as the wallpaper.' };
  const folder = path.join(app.getPath('userData'), 'wallpaper');
  try {
    await fs.promises.mkdir(folder, { recursive: true });
    // Two names, taken in turn: at most two copies are ever kept, and a new name is how some desktops notice a change.
    const [a, b] = ['a', 'b'].map((n) => path.join(folder, `wallpaper-${n}.jpg`));
    const written = (file) => fs.promises.stat(file).then((s) => s.mtimeMs, () => 0);
    const file = (await written(a)) <= (await written(b)) ? a : b;
    await fs.promises.writeFile(file, bytes);
    for (const { run, args, env, may } of wallpaper.commands(process.platform, process.env, file) || []) {
      try { await new Promise((done, fail) => execFile(run, args, { env, timeout: 30000, windowsHide: true }, (error) => (error ? fail(error) : done()))); } catch (error) { if (!may) throw error; }
    }
    return { said: 'Set as your wallpaper. Your system’s settings change it back.' };
  } catch {
    return { error: 'The wallpaper couldn’t be set.' };
  }
}

async function copyPicture(bytes) {
  if (!(bytes instanceof Uint8Array) || !save.KINDS.png[2](bytes)) return false;
  try { await clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]); } catch { return false; }
  return true;
}

const slideSeconds = () => ([3, 5, 10].includes(readSettings().slideSeconds) ? readSettings().slideSeconds : 5);
function setSlideSeconds(seconds) {
  writeSettings({ ...readSettings(), slideSeconds: seconds });
  buildMenu();
  win?.webContents.send('slide-seconds', seconds);
}

// Rename, Move, Copy to and Trash act on the picture on screen, told by its number: the page never names a path. The Trash
// is asked about here, in the system's own box, so that nothing the page does can throw a picture away by itself.
const bin = process.platform === 'win32' ? 'Recycle Bin' : 'Trash';
let organising = false;
async function onShown(id, act) {
  const file = list.files[list.index];
  if (id !== turn || !file || organising) return {};
  organising = true;
  try { return await act(file); } catch (err) { return { error: err instanceof organize.Refused ? err.message : 'That couldn’t be done. Nothing was changed.' }; } finally { organising = false; }
}
const stillShown = (file) => list.files[list.index] === file;
const forget = (file) => { if (keepsRecent() && recentFiles().includes(file)) setRecent(recentFiles().filter((f) => f !== file)); };

/** The picture has left the folder: on to the one that took its place. */
async function leave(file) {
  forget(file);
  const at = list.files.indexOf(file);
  if (at < 0) return;
  const files = list.files.filter((f) => f !== file);
  if (!files.length) { closePicture(); return; }
  list = { files, index: Math.min(at, files.length - 1) };
  win.webContents.send('folder', folderNames());
  buildMenu();
  await show();
}

const renameShown = (id, stem) => onShown(id, async (file) => {
  const to = await organize.rename(file, stem);
  if (to === file) return {};
  forget(file);
  if (stillShown(file)) await open(to);       // the folder is read again, for its new order
  return { said: `Renamed to ${path.basename(to)}` };
});

let lastFolder = null;
async function pickFolder(title, button, file) {
  const picked = await dialog.showOpenDialog(win, { title, buttonLabel: button, defaultPath: lastFolder || path.dirname(file), properties: ['openDirectory', 'createDirectory'] });
  if (picked.canceled || !picked.filePaths[0] || !stillShown(file)) return null;
  lastFolder = picked.filePaths[0];
  return lastFolder;
}
const moveShown = (id) => onShown(id, async (file) => {
  const folder = await pickFolder('Move to a folder', 'Move here', file);
  if (!folder) return {};
  await organize.move(file, folder);
  await leave(file);
  return { said: `Moved ${path.basename(file)} to ${path.basename(folder) || folder}` };
});
const copyToShown = (id) => onShown(id, async (file) => {
  const folder = await pickFolder('Copy to a folder', 'Copy here', file);
  if (!folder) return {};
  await organize.copy(file, folder);
  return { said: `Copied ${path.basename(file)} to ${path.basename(folder) || folder}` };
});

const trashShown = (id) => onShown(id, async (file) => {
  const clip = await organize.ownClip(file);
  const name = path.basename(file);
  const { response } = await dialog.showMessageBox(win, {
    type: 'question', title: `Move to ${bin}`, message: `Move “${name}” to the ${bin}?`,
    detail: clip ? `Its clip, ${path.basename(clip)}, goes too. Both can be brought back from the ${bin}.` : `It can be brought back from the ${bin}.`,
    buttons: [`Move to ${bin}`, 'Cancel'], defaultId: 0, cancelId: 1, noLink: true,
  });
  if (response !== 0 || !stillShown(file)) return {};
  // trashItem fails rather than delete for good where there is no Trash; nothing here removes a file any other way.
  try { await shell.trashItem(file); } catch { return { error: `${name} couldn’t be moved to the ${bin}, so it was left where it is. Some network and removable disks have no ${bin}.` }; }
  let left = '';
  if (clip) await shell.trashItem(clip).catch(() => { left = ` Its clip, ${path.basename(clip)}, couldn’t be moved and is still there.`; });
  await leave(file);
  return { said: `Moved ${name} to the ${bin}.${left}` };
});

// Comparing: the page asks for two of the folder's pictures by their places in it. Each is read and timed as the open one is.
let comparing = false;
async function readBeside(i) {
  const file = list.files[i];
  if (!file) return null;
  const name = path.basename(file);
  let result;
  try { result = await read(file); } catch { result = { problem: 'The file can’t be read.' }; }
  if (result.problem) return { name, problem: result.problem };
  const { format, label, mime, width, height } = result.info;
  guard(name);
  return { name, bytes: result.bytes, format, label, mime, width, height, size: result.size, maxPixels: limits.pixels };
}

async function show() {
  const mine = ++turn;
  const file = list.files[list.index];
  const name = path.basename(file);
  const where = { name, index: list.index, count: list.files.length, id: mine };
  stopGuard();
  let result;
  try { result = await read(file); } catch (err) {
    result = { problem: err.code === 'ENOENT' ? 'The file is no longer there.' : err.code === 'EACCES' || err.code === 'EPERM' ? 'You don’t have permission to read this file.' : 'The file can’t be read.' };
  }
  if (mine !== turn || !win) return;
  win.setTitle(`${name} – RT Photos`);
  if (result.problem) {
    win.webContents.send('problem', { ...where, message: result.problem });
    return;
  }
  const { format, label, mime, width, height } = result.info;
  const clip = await clipBeside(file);
  if (mine !== turn || !win) return;
  beside = { id: mine, clip };
  guard(name);
  win.webContents.send('picture', { ...where, id: mine, bytes: result.bytes, format, label, mime, width, height, size: result.size, modified: result.modified, maxPixels: limits.pixels, clip: clip !== null });
}

async function open(file) {
  if (!ready) { waiting = file; return; }
  const mine = ++turn;
  const full = path.resolve(file);
  const found = await pictures(full);
  if (mine !== turn) return;
  list = found;
  win.webContents.send('folder', folderNames());
  remember(full);
  buildMenu();      // Close Picture can be chosen now
  await show();
}

/** The picture named on the command line, which is how a double-click arrives on Windows and Linux. */
function fileArgument(argv, cwd) {
  const args = argv.slice(1).filter((a) => !a.startsWith('-'));
  if (!app.isPackaged) args.shift();     // the app's own folder
  if (!args[0]) return null;
  if (!/^file:/i.test(args[0])) return path.resolve(cwd, args[0]);
  try { return fileURLToPath(args[0]); } catch { return null; }
}

async function choose() {
  // The Open box starts beside the picture on screen.
  const here = list.files[list.index];
  const picked = await dialog.showOpenDialog(win, {
    ...(here ? { defaultPath: path.dirname(here) } : {}),
    properties: ['openFile'],
    filters: [{ name: 'Pictures', extensions: SUPPORTED }, { name: 'All files', extensions: ['*'] }],
  });
  if (!picked.canceled && picked.filePaths[0]) await open(picked.filePaths[0]);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1040,
    height: 720,
    minWidth: 420,
    minHeight: 360,
    title: 'RT Photos',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.on('page-title-updated', (event) => event.preventDefault());
  // Nothing may still be watching a window that has gone: touching it throws, and the app would not quit.
  win.on('closed', () => {
    stopGuard();
    thumbs.stop();       // its window must not keep the app running
    turn += 1;       // a file still being read is dropped
    ready = false;
    win = null;
  });
  // Electron takes the menu bar away in full screen and puts it back afterwards (a Mac does the same itself). Leave it to
  // that: hiding it here as well made Windows remember "hidden" as how it was, and the bar never came back (issue #22).
  for (const [event, on] of [['enter-full-screen', true], ['leave-full-screen', false]]) {
    win.on(event, () => win.webContents.send('full-screen', on));
  }
  win.webContents.on('render-process-gone', () => {
    stopGuard();
    comparing = false;
    ready = false;
    lost ||= { name: path.basename(list.files[list.index] || ''), message: 'This picture made the viewer stop. The rest of the app is fine.' };
    setImmediate(() => win?.loadFile(PAGE));
  });
  win.loadFile(PAGE);
  if (SMOKE) smoke();
}

/** --smoke, for the build tests: leave with 0 once the page is up and any picture named has been shown, 1 if not. */
function smoke() {
  const wanted = waiting ? 'picture' : '';
  win.webContents.once('did-finish-load', async () => {
    const ok = await win.webContents.executeJavaScript(`new Promise((done) => {
      const root = document.documentElement.dataset;
      const check = () => (root.ready === '1' && (root.shown || '') === '${wanted}' ? done(true) : setTimeout(check, 50));
      check();
      setTimeout(() => done(false), 30000);
    })`);
    app.exit(ok ? 0 : 1);
  });
}

function start() {
  migrate.copyOldSettings(oldData(), app.getPath('userData'));
  fresh = !fs.existsSync(settingsFile()) && !fs.existsSync(seenFile());
  session.defaultSession.webRequest.onBeforeRequest((details, done) => {
    // file:/// only: a file address with a server name would go out to that server.
    done({ cancel: !(/^(file:\/\/\/(?!\/)|blob:|data:|devtools:)/i.test(details.url) || feed.mayFetch(details)) });
  });
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setPermissionRequestHandler((contents, permission, done) => done(false));
  buildMenu();

  ipcMain.handle('whats-new', (event, onStart) => (event.sender === win?.webContents ? whatsNew(onStart === true) : null));
  ipcMain.handle('ready', () => {
    ready = true;
    const state = { strip: stripOn(), folder: folderNames(), themes: themeList('themes'), looks: themeList('looks'), fonts: themeList('fonts'), recent: recentState(), settings: readSettings(), fullScreen: win.isFullScreen(), types: { opens: OPENS, notYet: NOT_YET }, platform: process.platform, slideSeconds: slideSeconds(), askUpdates: !SMOKE && !['yes', 'no'].includes(readSettings().updates) };
    setImmediate(() => {
      if (lost) {
        win.webContents.send('problem', { ...lost, index: list.index, count: list.files.length, id: turn });
        lost = null;
      } else if (waiting) {
        const file = waiting;
        waiting = null;
        open(file);
      } else if (list.index >= 0) show();
      checkForUpdates(false);
    });
    return state;
  });
  // The fonts a person adds: plain files in one folder of this app's own data folder, checked again here, never uploaded.
  // The four handlers and createFolderStorage are the theme's (theme/README.md, section 8); the page is not trusted to have checked.
  const fonts = import(pathToFileURL(path.join(SHARED, 'fonts-folder.mjs')).href)
    .then((m) => m.createFolderStorage(path.join(app.getPath('userData'), 'fonts')));
  ipcMain.handle('fonts:list', async () => (await fonts).list());
  ipcMain.handle('fonts:read', async (event, id) => (await fonts).read(id));
  ipcMain.handle('fonts:write', async (event, meta, bytes) => (await fonts).write(meta, new Uint8Array(bytes)));
  ipcMain.handle('fonts:remove', async (event, id) => (await fonts).remove(id));

  ipcMain.handle('open-dialog', () => choose());
  ipcMain.handle('close-picture', () => closePicture());
  ipcMain.handle('recent-open', (event, i) => (Number.isInteger(i) ? openRecent(i) : null));
  ipcMain.handle('recent-clear', () => clearRecent());
  ipcMain.handle('recent-keep', (event, on) => keepRecent(on === true));
  ipcMain.handle('open-dropped', (event, file) => (typeof file === 'string' && file ? open(file) : null));
  ipcMain.handle('step', (event, by) => {
    if (list.files.length < 2) return null;
    list.index = (list.index + (by < 0 ? -1 : 1) + list.files.length) % list.files.length;
    return show();
  });
  ipcMain.on('shown', (event, id) => { if (id === turn) clearTimeout(timer); });
  // The window is about to put together another page of the same picture: the time limit starts again.
  ipcMain.on('working', (event, id) => { if (id === turn && list.files[list.index]) armTimer(path.basename(list.files[list.index])); });
  ipcMain.handle('clip', (event, id) => (event.sender === win?.webContents && Number.isInteger(id) ? readClip(id) : null));
  ipcMain.handle('default-offer', () => myOffer());
  ipcMain.handle('default-set', (event, ids) => (event.sender === win?.webContents ? makeDefault(ids) : false));
  ipcMain.handle('strip', () => toggleStrip());
  ipcMain.handle('save-copy', (event, id, kind, bytes) => (event.sender === win?.webContents && Number.isInteger(id) ? saveCopy(id, kind, bytes) : { cancelled: true }));
  ipcMain.handle('save-clean', (event, id) => (ours(event) && Number.isInteger(id) ? saveClean(id) : { cancelled: true }));
  ipcMain.handle('batch-start', (event) => (ours(event) ? batchStart() : { count: 0 }));
  ipcMain.handle('batch-clean', (event, i) => (ours(event) && Number.isInteger(i) ? batchClean(i) : { error: 'No such picture.' }));
  ipcMain.handle('batch-read', (event, i) => (ours(event) && Number.isInteger(i) ? batchRead(i) : null));
  ipcMain.handle('batch-save', (event, i, kind, bytes) => (ours(event) && batch?.files[i] && Object.hasOwn(save.KINDS, kind) ? batchWrite(batch.files[i], kind, bytes) : { error: 'No such picture.' }));
  ipcMain.handle('batch-end', (event) => { if (ours(event)) batch = null; });
  ipcMain.handle('print', (event, wide) => (event.sender === win?.webContents ? printShown(wide === true) : {}));
  ipcMain.handle('wallpaper', (event, bytes) => (event.sender === win?.webContents ? setWallpaper(bytes) : {}));
  ipcMain.handle('copy-picture', (event, bytes) => event.sender === win?.webContents && copyPicture(bytes));
  ipcMain.handle('thumb', (event, i) => {
    const { files } = list;
    return event.sender === win?.webContents && smallWanted() && Number.isInteger(i) && files[i] ? thumbs.get(files[i], () => list.files !== files || !smallWanted()) : null;
  });
  // Names, sizes and dates of the folder's pictures, for the grid. Paths stay here.
  ipcMain.handle('grid', async (event, on) => {
    if (event.sender !== win?.webContents) return null;
    gridOpen = on === true;
    if (!gridOpen) { if (!stripOn()) thumbs.stop(); return null; }
    const { files, index } = list;
    if (!files.length) { gridOpen = false; return null; }
    const found = await Promise.all(files.map(async (file) => {
      const stat = await fs.promises.stat(file).catch(() => null);
      return { name: path.basename(file), size: stat?.size || 0, modified: stat?.mtimeMs || 0 };
    }));
    return list.files === files ? { files: found, index } : null;
  });
  ipcMain.handle('go', (event, i) => {
    if (!Number.isInteger(i) || i < 0 || i >= list.files.length) return null;
    list.index = i;
    return show();
  });
  const ours = (event) => event.sender === win?.webContents;
  ipcMain.handle('rename', (event, id, stem) => (ours(event) ? renameShown(id, String(stem).slice(0, 300)) : {}));
  ipcMain.handle('move', (event, id) => (ours(event) ? moveShown(id) : {}));
  ipcMain.handle('copy-to', (event, id) => (ours(event) ? copyToShown(id) : {}));
  ipcMain.handle('trash', (event, id) => (ours(event) ? trashShown(id) : {}));
  ipcMain.handle('beside', (event, i) => (ours(event) && Number.isInteger(i) ? readBeside(i) : null));
  ipcMain.on('beside-shown', (event) => { if (ours(event)) clearTimeout(timer); });
  ipcMain.on('comparing', (event, on) => { if (ours(event)) comparing = on === true; });
  ipcMain.handle('full-screen', (event, on) => win.setFullScreen(Boolean(on)));
  ipcMain.handle('save-settings', (event, settings) => saveSettings(settings));
  ipcMain.handle('updates-choice', (event, yes) => {
    writeSettings({ ...readSettings(), updates: yes === true ? 'yes' : 'no' });
    return checkForUpdates(false);
  });
  // Always this one page: the window cannot name an address.
  ipcMain.handle('open-releases', () => shell.openExternal(feed.RELEASES_PAGE));
  ipcMain.handle('open-patreon', () => shell.openExternal('https://www.patreon.com/ReconTowersSoftware'));
  // Restart to update: the updater quits the app first, then runs the installer it already downloaded and checked.
  ipcMain.handle('update-restart', () => updater.installNow());

  createWindow();
}

// macOS sends a double-clicked file this way, sometimes before the app is ready.
app.on('open-file', (event, file) => {
  event.preventDefault();
  if (win) open(file); else waiting = file;
});

// A portable file on an unsupported Windows says why and closes; an installed copy is never stopped at start.
if (refusePortable({ app, dialog, name: 'RT Photos' })) {
  // closing
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  waiting = fileArgument(process.argv, process.cwd());
  app.whenReady().then(start);
  app.on('second-instance', (event, argv, cwd) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const file = fileArgument(argv, cwd);
    if (file) open(file);
  });
  app.on('window-all-closed', () => app.quit());
}
