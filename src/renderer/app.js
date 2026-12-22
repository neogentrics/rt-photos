'use strict';
// The viewing window: shows the bytes it is handed as a picture, and nothing else. A picture is only ever an <img>, so an
// SVG's scripts and outside links never run. File names are untrusted text and go in with textContent.
const $ = (id) => document.getElementById(id);
const stage = $('stage');
const view = { img: null, url: null, width: 0, height: 0, scale: 1, x: 0, y: 0, turn: 0, fitted: true, id: 0, source: null, page: 0, pages: 0 };
const MAX_SCALE = 32;

function clear() {
  view.img?.remove();
  if (view.img?.tagName === 'CANVAS') view.img.width = 0;      // give its memory back now
  if (view.url) URL.revokeObjectURL(view.url);
  Object.assign(view, { img: null, url: null, x: 0, y: 0, turn: 0, fitted: true });
  for (const id of ['facts', 'zoom']) $(id).textContent = '';
  delete document.documentElement.dataset.shown;
}

/** The buttons that turn the pages of a picture that has several, shown only for one that does. */
function pageButtons() {
  for (const id of ['page-previous', 'page-next']) $(id).hidden = !(view.pages > 1);
}

function where(p) {
  $('name').textContent = p.name;
  $('position').textContent = p.count > 0 ? `${p.index + 1} of ${p.count}` : '';
}

function say(title, text) {
  $('message-title').textContent = title;
  $('message-text').textContent = text;
  $('message-types').hidden = true;
  $('message').hidden = false;
}

function problem(p) {
  view.id += 1;
  clear();
  where(p);
  say('This picture can’t be opened', p.message);
  document.documentElement.dataset.shown = 'problem';
}

const sideways = () => view.turn % 180 !== 0;

/** The scale that shows the whole picture, never making a small one bigger than actual size. */
function fitScale() {
  const w = sideways() ? view.height : view.width;
  const h = sideways() ? view.width : view.height;
  return Math.min(stage.clientWidth / w, stage.clientHeight / h, 1 / window.devicePixelRatio);
}

function draw() {
  if (!view.img) return;
  if (view.fitted) Object.assign(view, { scale: fitScale(), x: 0, y: 0 });
  // The picture can't be dragged out of sight.
  const w = (sideways() ? view.height : view.width) * view.scale;
  const h = (sideways() ? view.width : view.height) * view.scale;
  const room = (size, space) => Math.max(0, (size - space) / 2);
  view.x = Math.max(-room(w, stage.clientWidth), Math.min(room(w, stage.clientWidth), view.x));
  view.y = Math.max(-room(h, stage.clientHeight), Math.min(room(h, stage.clientHeight), view.y));
  view.img.style.transform = `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) rotate(${view.turn}deg) scale(${view.scale})`;
  view.img.classList.toggle('pixels', view.scale * window.devicePixelRatio >= 4);
  stage.classList.toggle('movable', w > stage.clientWidth || h > stage.clientHeight);
  $('zoom').textContent = `${Math.round(view.scale * window.devicePixelRatio * 100)}%`;
}

/** Zoom by a factor, keeping the point under (px, py), measured from the middle of the stage, where it is. */
function zoom(factor, px = 0, py = 0) {
  if (!view.img) return;
  const next = Math.max(Math.min(fitScale(), 0.05), Math.min(MAX_SCALE, view.scale * factor));
  const ratio = next / view.scale;
  Object.assign(view, { x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio, scale: next, fitted: false });
  draw();
}

function fit() { view.fitted = true; draw(); }
function actual() { Object.assign(view, { scale: 1 / window.devicePixelRatio, x: 0, y: 0, fitted: false }); draw(); }
function rotate(by) { view.turn = (view.turn + by + 360) % 360; Object.assign(view, { x: 0, y: 0 }); draw(); }

let platform = 'linux';

/** Puts a finished picture, an <img> or a canvas, on the stage. */
function place(p, element, url, width, height) {
  Object.assign(view, { img: element, url, width, height });
  if (element.tagName === 'IMG') Object.assign(element, { width, height, alt: p.name, draggable: false });
  else { element.setAttribute('role', 'img'); element.setAttribute('aria-label', p.name); }
  stage.append(element);
  $('facts').textContent = p.format === 'svg' ? p.label : `${p.label}, ${width} × ${height}${view.pages > 1 ? `, page ${view.page + 1} of ${view.pages}` : ''}`;
  pageButtons();
  draw();
  document.documentElement.dataset.shown = 'picture';
}

async function heic(p, id) {
  let made = null;
  let wrong = null;
  try {
    made = await window.Heic.open(p.bytes, { maxPixels: p.maxPixels, platform, stale: () => id !== view.id });
  } catch (err) {
    wrong = err instanceof window.Heif.HeifError ? err.message : 'This HEIC file is damaged, or uses something this computer’s decoder can’t read.';
  }
  if (id !== view.id) { if (made?.url) URL.revokeObjectURL(made.url); return; }
  window.photos.shown(p.id);
  if (wrong) problem({ ...p, message: wrong });
  else place(p, made.element, made.url, made.width, made.height);
}

// The kinds the window reads itself, plain picture formats, each giving { width, height, rgba, orientation }.
const READERS = { qoi: (b, o) => window.Qoi.decode(b, o), tga: (b, o) => window.Tga.decode(b, o), pnm: (b, o) => window.Pnm.decode(b, o), tiff: (b, o) => window.Tiff.decode(b, o) };

/** How each way-up number (as a camera or a TIFF gives it) draws the picture: the matrix for the canvas, given the size read. */
const WAY_UP = {
  2: (w) => [-1, 0, 0, 1, w, 0], 3: (w, h) => [-1, 0, 0, -1, w, h], 4: (w, h) => [1, 0, 0, -1, 0, h], 5: () => [0, 1, 1, 0, 0, 0],
  6: (w, h) => [0, 1, -1, 0, h, 0], 7: (w, h) => [0, -1, -1, 0, h, w], 8: (w) => [0, -1, 1, 0, 0, w],
};

/** A canvas holding the numbers, turned the right way up. */
function canvasOf({ width, height, rgba, orientation }) {
  const make = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    if (!g) throw new window.Raster.PictureError('There isn’t enough memory to show this picture.');
    return [c, g];
  };
  const [flat, g] = make(width, height);
  g.putImageData(new ImageData(rgba, width, height), 0, 0);
  if (!WAY_UP[orientation]) return flat;
  const [turned, t] = make(orientation >= 5 ? height : width, orientation >= 5 ? width : height);
  t.transform(...WAY_UP[orientation](width, height));
  t.drawImage(flat, 0, 0);
  flat.width = 0;                     // give its memory back now
  return turned;
}

async function raster(p, id, page = 0, known = 0) {
  let made = null;
  let wrong = null;
  let pages = known;
  try {
    const got = await READERS[p.format](p.bytes, { maxPixels: p.maxPixels, page });
    pages = got.pages || 0;
    made = canvasOf(got);
  } catch (err) {
    wrong = err instanceof window.Raster.PictureError ? err.message : `This ${p.label} file is damaged, or uses something RT Photos can’t read.`;
  }
  if (id !== view.id) { if (made) made.width = 0; return; }
  window.photos.shown(p.id);
  // A page that can't be read leaves the others still reachable.
  if (wrong) { problem({ ...p, message: wrong }); Object.assign(view, { source: p, page, pages: known }); pageButtons(); return; }
  Object.assign(view, { source: p, page, pages });
  place(p, made, null, made.width, made.height);
}

/** Show another page of the open picture. The time limit starts again for it. */
function turnPage(by) {
  if (!(view.pages > 1) || !view.source) return;
  const id = ++view.id;
  const page = (view.page + by + view.pages) % view.pages;
  const keep = { source: view.source, pages: view.pages };
  clear();
  Object.assign(view, keep, { page });
  $('message').hidden = true;
  window.photos.working(keep.source.id);
  raster(keep.source, id, page, keep.pages);
}

async function picture(p) {
  const id = ++view.id;
  clear();
  Object.assign(view, { source: null, page: 0, pages: 0 });
  pageButtons();
  where(p);
  $('message').hidden = true;
  if (p.format === 'heic') { await heic(p, id); return; }
  if (READERS[p.format]) { await raster(p, id); return; }
  const img = new Image();
  const url = URL.createObjectURL(new Blob([p.bytes], { type: p.mime }));
  let wrong = null;
  try {
    await new Promise((done, failed) => { img.onload = done; img.onerror = failed; img.src = url; });
    // Checked again with the size the engine found, before the whole picture is decoded.
    if (img.naturalWidth * img.naturalHeight > p.maxPixels) wrong = `This picture is ${img.naturalWidth} × ${img.naturalHeight} pixels, which is over the safety limit.`;
    else await img.decode();
  } catch {
    wrong = `This ${p.label} file is damaged, or uses something this computer can’t decode.`;
  }
  if (id !== view.id) { URL.revokeObjectURL(url); return; }
  window.photos.shown(p.id);
  if (wrong) { URL.revokeObjectURL(url); problem({ ...p, message: wrong }); return; }
  // An SVG may give no size of its own.
  place(p, img, url, img.naturalWidth || 800, img.naturalHeight || 600);
}

let isFull = false;
function fullScreen(on) {
  isFull = on;
  document.body.classList.toggle('full', on);
  draw();
}

const LOOKS = [['solid', 'Solid'], ['metallic', 'Metallic'], ['glass', 'Glass'], ['crystal', 'Crystal'], ['neon', 'Neon Glow'], ['matte', 'Matte'], ['retro', 'Retro CRT'], ['holographic', 'Holographic'], ['carbon', 'Carbon']];

/** The theme picker: one pop-up with the look row and one plain wrapped list of themes, grouped under their names. */
function setUpLooks(list, saved) {
  const button = $('theme-button');
  const menu = $('theme-menu');
  const known = list.themes.find((t) => t.id === saved.theme || t.aliases.includes(saved.theme));
  const choice = { theme: known ? known.id : 'auto', look: LOOKS.some(([id]) => id === saved.look) ? saved.look : 'solid' };
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const make = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text) e.textContent = text; return e; };
  const row = (key, className) => { const r = make('div', `seg ${className}`.trim()); r.dataset.key = key; return r; };
  const pick = (key, value, label, theme) => {
    const b = make('button'); b.type = 'button'; b.dataset.value = value;
    if (theme) { const sw = make('span', 'theme-sw'); sw.setAttribute('aria-hidden', 'true'); for (const [k, v] of Object.entries({ desk: theme.swatch.desk, page: theme.swatch.page, accent: theme.swatch.accent })) sw.style.setProperty(`--sw-${k}`, v); b.append(sw); }
    b.append(make('span', '', label));
    return b;
  };
  const lookRow = row('look', 'looks');
  for (const [id, label] of LOOKS) lookRow.append(pick('look', id, label));
  menu.append(make('div', 'pop-label', 'Look'), lookRow);
  const autoRow = row('theme', 'seg-themes'); autoRow.append(pick('theme', 'auto', 'Auto'));
  menu.append(make('div', 'pop-label', 'Theme'), autoRow);
  for (const group of list.groups) {
    const themes = list.themes.filter((x) => x.group === group.id);
    const r = row('theme', 'seg-themes');
    for (const t of themes) r.append(pick('theme', t.id, t.label, t));
    if (themes.some((t) => t.label.length > 14)) r.style.gridTemplateColumns = '1fr';   // long names get a row each, so none is cut short
    if (group.id === 'shared') autoRow.append(...r.children); else menu.append(make('div', 'pop-label', group.label), r);
  }
  const mark = () => {
    for (const b of menu.querySelectorAll('.seg button')) { const on = b.dataset.value === choice[b.parentElement.dataset.key]; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }
  };
  const apply = () => {
    const theme = list.themes.find((t) => (choice.theme === 'auto' ? t.tone === (dark.matches ? 'dark' : 'light') : t.id === choice.theme));
    const root = document.documentElement;
    root.dataset.theme = theme.id;
    root.dataset.tone = theme.tone;
    root.dataset.surface = theme.flat ? 'solid' : choice.look;
    mark();
  };
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('.seg button');
    if (!b) return;
    choice[b.parentElement.dataset.key] = b.dataset.value;
    apply();
    window.photos.saveSettings({ theme: choice.theme, look: choice.look });
  });
  const open = (on) => {
    menu.hidden = !on;
    button.setAttribute('aria-expanded', String(on));
    if (on) menu.querySelector('.seg button.active')?.focus();
  };
  button.addEventListener('click', () => open(menu.hidden));
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target) && !button.contains(e.target)) open(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { open(false); button.focus(); } });
  dark.addEventListener('change', apply);
  apply();
}

const BUTTONS = {
  open: () => window.photos.open(),
  previous: () => window.photos.step(-1),
  next: () => window.photos.step(1),
  'page-previous': () => turnPage(-1),
  'page-next': () => turnPage(1),
  'zoom-out': () => zoom(1 / 1.25),
  'zoom-in': () => zoom(1.25),
  fit,
  actual,
  'rotate-left': () => rotate(-90),
  'rotate-right': () => rotate(90),
  full: () => window.photos.fullScreen(!isFull),
};
for (const [id, act] of Object.entries(BUTTONS)) $(id).addEventListener('click', act);

/** The list of kinds, from the app's own table, and a line of it on the empty window. */
function setUpTypes({ opens, notYet }) {
  for (const [id, list] of [['types-opens', opens], ['types-not-yet', notYet]]) {
    $(id).replaceChildren(...list.map(([name, extensions]) => {
      const li = document.createElement('li');
      li.textContent = `${name}: ${extensions.map((x) => `.${x}`).join(' ')}`;
      return li;
    }));
  }
  $('message-types').textContent = `Opens ${opens.map(([name]) => name.split(',')[0]).join(', ')}.`;
}
$('types-close').addEventListener('click', () => $('types').close());
$('keys-close').addEventListener('click', () => $('keys').close());

// New versions: nothing is checked until the person says yes, and a newer one is only shown, on the suite's one card.
const notice = window.UpdateNotice.createUpdateNotice({ onRestart: () => window.photos.restartForUpdate(), onDownload: () => window.photos.openReleases() });
window.photos.onUpdate((status) => notice.update(status));
for (const [id, yes] of [['ask-yes', true], ['ask-no', false]]) {
  $(id).addEventListener('click', () => { $('ask-updates').hidden = true; window.photos.updatesChoice(yes); });
}

/** A menu command: the same as its button. */
function onMenu(command) {
  if (command === 'types' || command === 'keys') {
    $(command === 'types' ? 'keys' : 'types').close();
    if (!$(command).open) $(command).showModal();
    return;
  }
  $('types').close();
  $('keys').close();
  BUTTONS[command]?.();
}

const KEYS = {
  '[': 'page-previous', ']': 'page-next', ArrowLeft: 'previous', ArrowRight: 'next', PageUp: 'previous', PageDown: 'next', '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out',
  0: 'fit', 1: 'actual', r: 'rotate-right', R: 'rotate-left', f: 'full', F11: 'full',
};
document.addEventListener('keydown', (event) => {
  if (event.key === 'F1') { event.preventDefault(); onMenu('types'); return; }
  if (event.target.tagName === 'SELECT' || $('types').open || $('keys').open) return;
  if (event.key === '?') { event.preventDefault(); onMenu('keys'); return; }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') { event.preventDefault(); BUTTONS.open(); return; }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Escape' && isFull) { window.photos.fullScreen(false); return; }
  const act = KEYS[event.key];
  if (act) { event.preventDefault(); BUTTONS[act](); }
});

stage.addEventListener('wheel', (event) => {
  event.preventDefault();
  const box = stage.getBoundingClientRect();
  zoom(Math.exp(-event.deltaY * 0.002), event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2);
}, { passive: false });

let from = null;
stage.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !view.img || event.target.closest('.ask')) return;
  from = { x: event.clientX - view.x, y: event.clientY - view.y };
  stage.setPointerCapture(event.pointerId);
});
stage.addEventListener('pointermove', (event) => {
  if (!from) return;
  Object.assign(view, { x: event.clientX - from.x, y: event.clientY - from.y, fitted: false });
  draw();
});
for (const type of ['pointerup', 'pointercancel']) stage.addEventListener(type, () => { from = null; });

// A dropped file must be handled here: left alone, the window would try to go to it.
document.addEventListener('dragover', (event) => event.preventDefault());
document.addEventListener('drop', (event) => {
  event.preventDefault();
  const [file] = event.dataTransfer.files;
  if (file) window.photos.drop(file);
});

new ResizeObserver(draw).observe(stage);
window.photos.onPicture(picture);
window.photos.onProblem(problem);
window.photos.onFullScreen(fullScreen);
window.photos.onMenu(onMenu);
window.photos.ready().then(({ themes, settings, fullScreen: on, types, platform: system, askUpdates }) => {
  $('ask-updates').hidden = !askUpdates;
  platform = system;
  setUpTypes(types);
  setUpLooks(themes, settings);
  fullScreen(on);
  document.documentElement.dataset.ready = '1';
});
