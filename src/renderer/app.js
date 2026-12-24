'use strict';
// The viewing window: shows the bytes it is handed as a picture, and nothing else. A picture is only ever an <img>, so an
// SVG's scripts and outside links never run. File names are untrusted text and go in with textContent.
const $ = (id) => document.getElementById(id);
const stage = $('stage');
const view = { img: null, url: null, width: 0, height: 0, scale: 1, x: 0, y: 0, turn: 0, fitted: true, id: 0, source: null, page: 0, pages: 0 };
const MAX_SCALE = 32;

function clear() {
  dropClip();
  view.img?.remove();
  if (view.img?.tagName === 'CANVAS') view.img.width = 0;      // give its memory back now
  if (view.url) URL.revokeObjectURL(view.url);
  Object.assign(view, { img: null, url: null, x: 0, y: 0, turn: 0, fitted: true });
  for (const id of ['facts', 'zoom']) $(id).textContent = '';
  delete document.documentElement.dataset.shown;
}

// A phone photo's short clip, played only when asked for: from inside the photo, or the file beside it (Live Photos).
const motion = { source: null, video: null, url: null, asking: false };
function stopClip() {
  motion.video?.pause();
  motion.video?.remove();
  if (motion.url) URL.revokeObjectURL(motion.url);
  Object.assign(motion, { video: null, url: null });
  stage.classList.remove('playing');
  $('motion').textContent = 'Play clip';
}
function dropClip() {
  stopClip();
  Object.assign(motion, { source: null, asking: false });
  $('motion-box').hidden = true;
}
function offerClip(p) {
  const inside = p.format === 'jpeg' || p.format === 'heic' ? window.Motion.find(p.bytes) : null;
  if (inside) motion.source = async () => p.bytes.subarray(inside.start, inside.end);
  else if (p.clip) motion.source = () => window.photos.clip(p.id);
  $('motion').disabled = false;
  $('motion-box').hidden = !motion.source;
}
function clipFailed() {
  stopClip();
  $('motion').textContent = 'This computer can’t play the clip';
  $('motion').disabled = true;
}
/** Plays the clip over the picture; a second press stops it. */
async function playClip() {
  if (motion.video) { stopClip(); return; }
  if (!motion.source || motion.asking || $('motion').disabled) return;
  const source = motion.source;
  motion.asking = true;
  const bytes = await source();
  if (motion.source !== source) return;                      // another picture by now
  motion.asking = false;
  if (!bytes) { clipFailed(); return; }
  const video = document.createElement('video');
  video.className = 'clip';
  video.setAttribute('aria-label', 'The photo’s clip');
  motion.url = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
  video.src = motion.url;
  video.onended = stopClip;
  video.onclick = stopClip;
  video.onerror = () => { if (motion.video === video) clipFailed(); };
  motion.video = video;
  // turned as the picture has been turned
  const sideways = Math.abs(view.turn) % 180 === 90;
  Object.assign(video.style, { width: `${sideways ? stage.clientHeight : stage.clientWidth}px`, height: `${sideways ? stage.clientWidth : stage.clientHeight}px`, transform: `translate(-50%, -50%) rotate(${view.turn}deg)` });
  stage.classList.add('playing');
  stage.append(video);
  $('motion').textContent = 'Stop';
  video.play().catch(() => { if (motion.video === video) clipFailed(); });
}

/** What the panel shows about the open picture: from the file itself, and what its camera wrote in it. */
let about = null;
let infoWanted = false;
function sizeText(bytes) {
  if (bytes < 1024) return `${bytes} bytes`;
  return bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
}
function showInfo() {
  const rows = [];
  if (about) {
    const { name, label, size, modified, exif } = about;
    rows.push(['Name', name], ['Kind', label]);
    if (view.img && about.format !== 'svg') rows.push(['Dimensions', `${view.width} × ${view.height} pixels`]);
    rows.push(['File size', sizeText(size)], ['File changed', new Date(modified).toLocaleString()]);
    for (const [key, title] of [['taken', 'Taken'], ['camera', 'Camera'], ['lens', 'Lens'], ['settings', 'Settings'], ['location', 'Location'], ['altitude', 'Altitude']]) {
      if (exif[key]) rows.push([title, exif[key]]);
    }
  }
  // Text from the file goes in as text, never as markup
  $('info-list').replaceChildren(...rows.flatMap(([title, value]) => {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = title;
    dd.textContent = value;
    return [dt, dd];
  }));
  $('info').hidden = !about;
  $('info-panel').hidden = !(about && infoWanted);
  $('info').setAttribute('aria-pressed', String(!$('info-panel').hidden));
}
function toggleInfo(on = !infoWanted) { infoWanted = on; showInfo(); }
/** The facts are taken out as the picture arrives, so the file's bytes need not be kept for them. */
function noteAbout(p) {
  about = { name: p.name, format: p.format, label: p.label, size: p.size, modified: p.modified, exif: window.Exif.read(p.bytes, p.format) };
}

/**
 * The thumbnail strip: the folder's pictures along the bottom. A small picture is asked for only when its place comes
 * near the screen; the main process has it made in a window of its own.
 */
const strip = { on: false, names: [], made: 0, at: -1 };
const near = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    near.unobserve(entry.target);
    small(entry.target, strip.made);
  }
}, { root: $('strip'), rootMargin: '0px 300px' });

async function small(button, made) {
  const bytes = await window.photos.thumb(Number(button.dataset.index));
  if (!bytes || made !== strip.made) return;
  const img = document.createElement('img');
  img.alt = '';
  img.src = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  button.firstChild.replaceWith(img);
}

function buildStrip() {
  strip.made += 1;
  near.disconnect();
  for (const img of $('strip-list').querySelectorAll('img')) URL.revokeObjectURL(img.src);
  const shown = strip.on && strip.names.length > 0;
  $('strip').hidden = !shown;
  $('strip-list').replaceChildren(...(shown ? strip.names : []).map((name, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tb-btn';
    b.dataset.index = String(i);
    b.title = name;
    b.setAttribute('aria-label', name);
    const kind = document.createElement('span');
    kind.textContent = name.includes('.') ? name.split('.').pop().toUpperCase().slice(0, 5) : '?';
    b.append(kind);
    b.addEventListener('click', () => window.photos.go(i));
    li.append(b);
    return li;
  }));
  for (const b of $('strip-list').querySelectorAll('button')) near.observe(b);
  markStrip(strip.at);
  draw();       // the stage is taller or shorter now
}

function markStrip(index) {
  strip.at = index;
  for (const b of $('strip-list').querySelectorAll('button')) {
    const here = Number(b.dataset.index) === index;
    if (here) { b.setAttribute('aria-current', 'true'); b.scrollIntoView({ block: 'nearest', inline: 'center' }); } else b.removeAttribute('aria-current');
  }
}
$('strip').addEventListener('wheel', (event) => { $('strip').scrollLeft += event.deltaY; }, { passive: true });
function setFolder(names) { window.Grid.close(); $('grid-button').hidden = !names.length; strip.names = names; strip.at = -1; buildStrip(); }
function setStrip(on) { strip.on = on; buildStrip(); }

/** The buttons that turn the pages of a picture that has several, shown only for one that does. */
function pageButtons() {
  for (const id of ['page-previous', 'page-next']) $(id).hidden = !(view.pages > 1);
}

function where(p) {
  markStrip(p.index);
  $('name').textContent = p.name;
  $('position').textContent = p.count > 0 ? `${p.index + 1} of ${p.count}` : '';
}

function say(title, text) {
  $('message-title').textContent = title;
  $('message-text').textContent = text;
  $('message-types').hidden = true;
  $('recent').hidden = true;
  $('message').hidden = false;
}

/** The window with no picture: how to open one, and the recent ones. */
let recent = { keep: true, items: [] };
let empty = true;
function showStart() {
  $('message-title').textContent = 'No picture open';
  $('message-text').textContent = 'Press Open, or drop a picture on this window.';
  $('message-types').hidden = false;
  $('recent').hidden = !recent.items.length;
  $('message').hidden = false;
}

function setRecent(next) {
  recent = next;
  $('recent-list').replaceChildren(...recent.items.map(({ name, folder }, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tb-btn';
    const file = document.createElement('span');
    const place = document.createElement('small');
    file.textContent = name;
    place.textContent = folder;
    b.append(file, place);
    b.addEventListener('click', () => window.photos.recentOpen(i));
    li.append(b);
    return li;
  }));
  $('recent').hidden = !(empty && recent.items.length);
}

function closed() {
  view.id += 1;
  clear();
  Object.assign(view, { source: null, page: 0, pages: 0 });
  pageButtons();
  $('name').textContent = '';
  $('position').textContent = '';
  empty = true;
  about = null;
  showInfo();
  showStart();
  document.documentElement.dataset.shown = 'nothing';
}

function problem(p) {
  view.id += 1;
  empty = false;
  clear();
  about = null;
  showInfo();
  where(p);
  say('This picture can’t be opened', p.message);
  document.documentElement.dataset.shown = 'problem';
  nextSlide();      // a slideshow passes it by
}

const sideways = () => view.turn % 180 !== 0;

/** The scale that shows the whole picture, never making a small one bigger than actual size. */
function fitScale() {
  const w = sideways() ? view.height : view.width;
  const h = sideways() ? view.width : view.height;
  return Math.min(stage.clientWidth / w, stage.clientHeight / h, 1 / window.devicePixelRatio);
}

function draw() {
  if (!view.img || stage.hidden) return;       // no size to fit while the grid has its place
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
  Object.assign(view, { img: element, url, width, height, picture: p.id });
  if (element.tagName === 'IMG') Object.assign(element, { width, height, alt: p.name, draggable: false });
  else { element.setAttribute('role', 'img'); element.setAttribute('aria-label', p.name); }
  stage.append(element);
  offerClip(p);
  $('facts').textContent = p.format === 'svg' ? p.label : `${p.label}, ${width} × ${height}${view.pages > 1 ? `, page ${view.page + 1} of ${view.pages}` : ''}`;
  pageButtons();
  draw();
  showInfo();
  document.documentElement.dataset.shown = 'picture';
  nextSlide();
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

async function raster(p, id, page = 0, known = 0) {
  let made = null;
  let wrong = null;
  let pages = known;
  let size = null;
  try {
    const got = await READERS[p.format](p.bytes, { maxPixels: p.maxPixels, page });
    pages = got.pages || 0;
    const canvas = canvasOf(got);
    size = { width: canvas.width, height: canvas.height };
    made = await window.Profile.shown(canvas, got);
  } catch (err) {
    wrong = err instanceof window.Raster.PictureError ? err.message : `This ${p.label} file is damaged, or uses something RT Photos can’t read.`;
  }
  if (id !== view.id) {
    if (made?.url) URL.revokeObjectURL(made.url);
    else if (made) made.element.width = 0;
    return;
  }
  window.photos.shown(p.id);
  // A page that can't be read leaves the others still reachable.
  if (wrong) { problem({ ...p, message: wrong }); Object.assign(view, { source: p, page, pages: known }); pageButtons(); return; }
  Object.assign(view, { source: p, page, pages });
  place(p, made.element, made.url, size.width, size.height);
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
  empty = false;
  clear();
  Object.assign(view, { source: null, page: 0, pages: 0 });
  noteAbout(p);
  pageButtons();
  where(p);
  $('message').hidden = true;
  if (p.format === 'heic') { await heic(p, id); return; }
  if (READERS[p.format]) { await raster(p, id); return; }
  let { bytes, mime } = p;
  // A camera file or a package: the picture it carries is what is shown. The panel still reads the file itself first.
  if (window.Embedded.KINDS.has(p.format)) {
    try { ({ bytes, mime } = await window.Embedded.open(p.bytes, p.format)); } catch (err) {
      if (id !== view.id) return;
      window.photos.shown(p.id);
      problem({ ...p, message: err instanceof window.Raster.PictureError ? err.message : `This ${p.label} file is damaged.` });
      return;
    }
    if (id !== view.id) return;
    if (mime === 'image/jpeg' && about && !Object.keys(about.exif).length) { about.exif = window.Exif.read(bytes, 'jpeg'); showInfo(); }
  }
  const img = new Image();
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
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
  if (!on && isFull) slideshow(false);      // leaving full screen ends it
  isFull = on;
  document.body.classList.toggle('full', on);
  draw();
}

/**
 * The theme pop-up is recon-theme's own picker (v0.7.0): colours, look and typeface, each chosen on its own, and the typefaces a
 * person adds. The lists come from the theme's files (themes.json, looks.json, fonts.json); no theme id is written here.
 */
let chooseLook = () => {};
async function setUpLooks({ themes, looks, fonts }, saved) {
  const button = $('theme-button');
  const menu = $('theme-menu');
  const [{ mountPicker, applyChoice }, { createUserFonts }] = await Promise.all([import('./shared/theme/picker.js'), import('./shared/theme/fonts-user.js')]);
  const userFonts = createUserFonts({ storage: window.reconFonts });
  await userFonts.loadAll();                                     // before the first screen
  const known = themes.themes.find((t) => t.id === saved.theme || t.aliases.includes(saved.theme));
  let choice = {
    theme: known ? known.id : 'auto',
    look: looks.looks.some((l) => l.id === saved.look) ? saved.look : 'solid',
    crystal: saved.crystal === true,
    font: typeof saved.font === 'string' && saved.font ? saved.font : 'theme',
  };
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const apply = () => {
    // Auto is the first theme of the tone the computer asks for
    const theme = choice.theme === 'auto' ? themes.themes.find((t) => t.tone === (dark.matches ? 'dark' : 'light')) : { id: choice.theme };
    applyChoice(document.documentElement, { ...choice, theme: theme.id }, { themes, looks }, userFonts);
  };
  const picker = mountPicker(menu, {
    themes, looks, fonts, userFonts, choice, auto: { id: 'auto', label: 'Auto' },
    onChange: (next) => { choice = next; apply(); window.photos.saveSettings(choice); },
  });
  chooseLook = (patch) => {
    choice = { ...choice, ...patch };
    if (choice.look !== 'crystal') choice.crystal = false;
    apply();
    picker.update(choice);
    window.photos.saveSettings(choice);
  };
  const open = (on) => {
    menu.hidden = !on;
    button.setAttribute('aria-expanded', String(on));
    if (on) menu.querySelector('[role="radio"][aria-checked="true"]')?.focus();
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
  info: () => toggleInfo(),
  motion: () => playClip(),
  'save-copy': () => openSave(),
  copy: () => copyShown(),
  slideshow: () => slideshow(!slides.on),
  grid: () => window.Grid.toggle(),
};
$('info-close').addEventListener('click', () => toggleInfo(false));
// Some of these are menu and keyboard commands only, with no button on the bar.
for (const [id, act] of Object.entries(BUTTONS)) $(id)?.addEventListener('click', act);
$('grid-button').addEventListener('click', BUTTONS.grid);       // its id is not its command: "grid" is the view itself

/** The list of kinds, from the app's own table, and a line of it on the empty window. */
function setUpTypes({ opens, notYet }) {
  for (const [id, list] of [['types-opens', opens], ['types-not-yet', notYet]]) {
    $(id).replaceChildren(...list.map(([name, extensions]) => {
      const row = document.createElement('tr');
      const kind = document.createElement('th');
      kind.scope = 'row';
      kind.textContent = name;
      const ends = document.createElement('td');
      ends.textContent = extensions.map((x) => `.${x}`).join(' ');
      row.append(kind, ends);
      return row;
    }));
  }
  $('message-types').textContent = `Opens ${opens.map(([name]) => name.split(/[,:]/)[0]).join(', ')}.`;
}

/** The help, one topic at a time. */
const help = $('help');
function showTopic(topic) {
  for (const button of help.querySelectorAll('[data-topic]')) {
    const on = button.dataset.topic === topic;
    button.classList.toggle('tb-primary', on);
    if (on) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  }
  for (const page of help.querySelectorAll('[data-page]')) page.hidden = page.dataset.page !== topic;
  $('help-pages').scrollTop = 0;
}
function openHelp(topic) {
  showTopic(topic);
  if (!help.open) help.showModal();
}
for (const button of help.querySelectorAll('[data-topic]')) button.addEventListener('click', () => showTopic(button.dataset.topic));
$('help-close').addEventListener('click', () => help.close());
const aboutBox = $('about');
$('about-close').addEventListener('click', () => aboutBox.close());
window.photos.onAbout(({ version, selfUpdates }) => {
  for (const box of document.querySelectorAll('dialog[open]')) box.close();
  $('theme-menu').hidden = true;
  $('theme-button').setAttribute('aria-expanded', 'false');
  $('about-version').textContent = `Version ${version}`;
  $('about-updates').hidden = selfUpdates;
  aboutBox.showModal();
});
// A click outside a box (on what is dimmed behind it) closes it: Help, Save a Copy and the default viewer offer alike.
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (event) => {
    const box = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)) dialog.close();
  });
}

$('recent-clear').addEventListener('click', () => window.photos.recentClear());
$('recent-off').addEventListener('click', () => window.photos.recentKeep(false));

// New versions: nothing is checked until the person says yes, and a newer one is only shown, on the suite's one card.
const notice = window.UpdateNotice.createUpdateNotice({ onRestart: () => window.photos.restartForUpdate(), onDownload: () => window.photos.openReleases() });
window.photos.onUpdate((status) => notice.update(status));
for (const [id, yes] of [['ask-yes', true], ['ask-no', false]]) {
  $(id).addEventListener('click', () => { $('ask-updates').hidden = true; window.photos.updatesChoice(yes); });
}

/** The offer to be the default viewer, in words that fit this computer. Nothing changes until its button is pressed. */
const DEFAULTS = {
  windows: ['Windows keeps this choice to itself: its Default apps page opens on RT Photos, and you choose it for each file type there.', 'Open Default apps'],
  'windows-portable': ['The portable copy isn’t registered with Windows. Install RT Photos first, then choose it on the Default apps page.', 'Open Default apps'],
  finder: ['In Finder, select a picture, press Command and I, choose RT Photos under “Open with”, then press Change All. Do this once for each kind of file.', ''],
  'linux-none': ['This copy has no entry in your desktop’s list of programs (an AppImage has none). Install the .deb or .rpm, then come back here.', ''],
  linux: ['Tick the kinds of picture that should open in RT Photos.', 'Use RT Photos for these'],
};
const defaultBox = $('default');
async function openDefault() {
  const { way, kinds = [] } = await window.photos.defaultOffer();
  const [text, button] = DEFAULTS[way];
  $('default-text').textContent = text;
  $('default-go').textContent = button;
  $('default-go').hidden = !button;
  $('default-result').textContent = '';
  $('default-kinds').replaceChildren(...kinds.map(({ id, label, ticked }) => {
    const row = document.createElement('label');
    const box = document.createElement('input');
    Object.assign(box, { type: 'checkbox', value: id, checked: ticked });
    row.append(box, ` ${label}`);
    return row;
  }));
  if (!defaultBox.open) defaultBox.showModal();
}
$('default-close').addEventListener('click', () => defaultBox.close());
$('default-go').addEventListener('click', async () => {
  const ids = [...defaultBox.querySelectorAll('input:checked')].map((box) => box.value);
  const done = await window.photos.defaultSet(ids);
  const linux = Boolean(defaultBox.querySelector('input'));
  if (linux) $('default-result').textContent = done ? 'Done. Those kinds now open in RT Photos.' : ids.length ? 'The system didn’t take the change.' : 'Tick at least one kind.';
});

// Save a copy, and copy the picture: both from what is on screen (output.js). The main process asks where.
const saveBox = $('save');
const shownNow = () => (view.img ? { element: view.img, width: view.width, height: view.height, turn: view.turn } : null);
function openSave() {
  if (!view.img) return;
  slideshow(false);
  $('save-result').textContent = '';
  $('save-quality').disabled = $('save-format').value === 'png';
  if (!saveBox.open) saveBox.showModal();
}
$('save-format').addEventListener('change', () => { $('save-quality').disabled = $('save-format').value === 'png'; });
$('save-close').addEventListener('click', () => saveBox.close());
$('save-go').addEventListener('click', async () => {
  const shown = shownNow();
  if (!shown) { saveBox.close(); return; }
  const id = view.picture;
  const kind = $('save-format').value;
  $('save-go').disabled = true;
  $('save-result').textContent = '';
  try {
    const bytes = await window.Output.encode(shown, kind, { longest: Number($('save-size').value), quality: Number($('save-quality').value) });
    const done = await window.photos.saveCopy(id, kind, bytes);
    if (done.saved) $('save-result').textContent = `Saved as ${done.saved}`;
    else if (done.error) $('save-result').textContent = done.error;
  } catch {
    $('save-result').textContent = 'This picture can’t be saved as a copy.';
  }
  $('save-go').disabled = false;
});
async function copyShown() {
  const shown = shownNow();
  if (!shown) return;
  try { await window.photos.copyPicture(await window.Output.encode(shown, 'png')); } catch { /* nothing is put on the clipboard */ }
}

// A slideshow: full screen, moving on through the folder until Esc. A picture that can't open is passed by.
const slides = { on: false, seconds: 5, timer: 0 };
function nextSlide() {
  clearTimeout(slides.timer);
  if (slides.on) slides.timer = setTimeout(() => window.photos.step(1), slides.seconds * 1000);
}
function slideshow(on) {
  if (on === slides.on || (on && !view.img)) return;
  slides.on = on;
  document.documentElement.dataset.slideshow = on ? 'on' : 'off';
  window.photos.fullScreen(on);
  nextSlide();
}
window.photos.onSlideSeconds((seconds) => { slides.seconds = seconds; nextSlide(); });

// What changed: once after an update, and from Help at any time. The window is the suite's one (recon-core).
const news = window.RTWhatsNew.create({
  openOnline: () => window.photos.openReleases(),
  onBuilt: (box) => { for (const button of box.querySelectorAll('button')) button.classList.add('tb-btn'); },      // as ours are styled
});
async function showWhatsNew(onStart) {
  const got = await window.photos.whatsNew(onStart);
  if (got && (got.notes || !onStart)) news.show({ heading: `What’s new in RT Photos ${got.version}`, entries: got.notes?.entries ?? [] });
}

/** A menu command: the same as its button. */
const TOPICS = { help: 'start', keys: 'keys', types: 'types' };
function onMenu(command) {
  if (TOPICS[command]) { openHelp(TOPICS[command]); return; }
  help.close();
  aboutBox.close();
  if (command === 'default') { openDefault(); return; }
  if (command === 'whatsnew') { showWhatsNew(false); return; }
  defaultBox.close();
  saveBox.close();
  document.getElementById('whatsNew')?.close();
  const [what, value] = command.split(':');
  if (value) { chooseLook({ [what]: value }); return; }
  // A command for the picture leaves the grid first, so that what it does is seen.
  if (!['grid', 'open', 'full', 'check-updates'].includes(command)) window.Grid.close();
  BUTTONS[command]?.();
}

const KEYS = {
  '[': 'page-previous', ']': 'page-next', ArrowLeft: 'previous', ArrowRight: 'next', PageUp: 'previous', PageDown: 'next', '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out',
  0: 'fit', 1: 'actual', g: 'grid', G: 'grid', i: 'info', s: 'slideshow', S: 'slideshow', p: 'motion', P: 'motion', r: 'rotate-right', R: 'rotate-left', f: 'full', F11: 'full',
};
document.addEventListener('keydown', (event) => {
  if (event.key === 'F1') { event.preventDefault(); onMenu('help'); return; }
  if (event.target.tagName === 'SELECT' || help.open || aboutBox.open || defaultBox.open || saveBox.open || document.getElementById('whatsNew')?.open) return;
  if (window.Grid.isOpen() && !((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') && window.Grid.key(event)) return;
  if (event.key === '?') { event.preventDefault(); onMenu('keys'); return; }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') { event.preventDefault(); BUTTONS.open(); return; }
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'w') { event.preventDefault(); window.photos.close(); return; }
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 's') { event.preventDefault(); openSave(); return; }
  // With words selected, Ctrl+C copies the words, as everywhere.
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'c' && !String(window.getSelection())) { event.preventDefault(); copyShown(); return; }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Escape' && slides.on) { slideshow(false); return; }
  if (event.key === 'Escape' && motion.video) { stopClip(); return; }
  if (event.key === 'Escape' && isFull) { window.photos.fullScreen(false); return; }
  if (event.key === 't' || event.key === 'T') { event.preventDefault(); window.photos.toggleStrip(); return; }
  const act = KEYS[event.key];
  if (act) { event.preventDefault(); BUTTONS[act](); }
});

stage.addEventListener('wheel', (event) => {
  if (event.target.closest('.info-panel, .message')) return;     // these scroll themselves
  event.preventDefault();
  const box = stage.getBoundingClientRect();
  zoom(Math.exp(-event.deltaY * 0.002), event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2);
}, { passive: false });

let from = null;
stage.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !view.img || event.target.closest('.ask, .info-panel, .motion, video')) return;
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
// A narrow window wraps the toolbar onto two lines; the theme menu hangs below it, never over its own button.
const bar = document.querySelector('header.toolbar');
new ResizeObserver(() => document.documentElement.style.setProperty('--bar-h', `${bar.offsetHeight}px`)).observe(bar);
window.photos.onPicture((p) => { window.Grid.close(); picture(p); });
window.photos.onProblem(problem);
window.photos.onFullScreen(fullScreen);
window.photos.onMenu(onMenu);
window.photos.onClosed(() => { slideshow(false); closed(); });
window.photos.onRecent(setRecent);
window.photos.onFolder(setFolder);
window.photos.onStrip(setStrip);
window.photos.ready().then(async ({ themes, looks, fonts, settings, fullScreen: on, types, platform: system, askUpdates, recent: before, strip: stripOn, folder, slideSeconds }) => {
  strip.on = stripOn;
  slides.seconds = slideSeconds;
  setFolder(folder);
  setRecent(before);
  $('ask-updates').hidden = !askUpdates;
  if (!askUpdates) showWhatsNew(true);       // never over the first question
  platform = system;
  setUpTypes(types);
  try { await setUpLooks({ themes, looks, fonts }, settings); } catch (err) { console.error('The theme could not be set up:', err); }
  fullScreen(on);
  document.documentElement.dataset.ready = '1';
});
