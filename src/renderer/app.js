'use strict';
// The viewing window: shows the bytes it is handed as a picture, and nothing else. A picture is only ever an <img>, so an
// SVG's scripts and outside links never run. File names are untrusted text and go in with textContent.
const $ = (id) => document.getElementById(id);
const stage = $('stage');
const view = { img: null, url: null, width: 0, height: 0, scale: 1, x: 0, y: 0, turn: 0, fitted: true, id: 0, source: null, page: 0, pages: 0 };
const MAX_SCALE = 32;

function clear() {
  dropClip();
  window.Crop.stop();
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
    b.className = 'strip-tile';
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
function setFolder(names) { window.Grid.close(); window.Compare.close(); $('grid-button').hidden = !names.length; $('compare-button').hidden = names.length < 2; strip.names = names; strip.at = -1; buildStrip(); }
function setStrip(on) { strip.on = on; buildStrip(); }

/** The buttons that turn the pages of a picture that has several, shown only for one that does. */
function pageButtons() {
  for (const id of ['page-previous', 'page-next']) $(id).hidden = !(view.pages > 1);
}

function where(p) {
  view.file = p.id;       // which picture Rename, Move and Trash mean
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
  view.file = 0;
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
  window.Crop.place(sideways() ? view.height : view.width, sideways() ? view.width : view.height, view.scale, view.x, view.y);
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
function rotate(by) { window.Crop.stop(); view.turn = (view.turn + by + 360) % 360; Object.assign(view, { x: 0, y: 0 }); draw(); }

let platform = 'linux';

function factsFor(p, width, height, developed) {
  const label = developed ? 'Camera RAW' : p.label;
  $('facts').textContent = p.format === 'svg' ? label : `${label}, ${width} × ${height}${view.pages > 1 ? `, page ${view.page + 1} of ${view.pages}` : ''}`;
}

/** Puts a finished picture, an <img> or a canvas, on the stage. */
function place(p, element, url, width, height, developed) {
  Object.assign(view, { img: element, url, width, height, picture: p.id });
  if (element.tagName === 'IMG') Object.assign(element, { width, height, alt: p.name, draggable: false });
  else { element.setAttribute('role', 'img'); element.setAttribute('aria-label', p.name); }
  stage.append(element);
  offerClip(p);
  factsFor(p, width, height, developed);
  pageButtons();
  draw();
  showInfo();
  document.documentElement.dataset.shown = 'picture';
  nextSlide();
}

/** Puts the picture `p` together and shows it, unless another has been asked for meanwhile. */
async function render(p, id, page = 0, known = 0) {
  const paged = Boolean(READERS[p.format]);
  let made;
  let stored = null;                         // a camera file's own picture, on screen while the photo is developed
  try {
    made = await window.Decode.open(p, {
      platform, page, stale: () => id !== view.id,
      first: (preview) => {
        if (id !== view.id) return;
        if (!preview) { window.photos.working(p.id); return; }
        stored = preview;
        window.photos.shown(p.id);
        place(p, preview.element, preview.url, preview.width, preview.height);
      },
      developing: () => { if (id === view.id && stored) $('facts').textContent += ' · opening at full size…'; },
      // the panel reads the camera file itself first; its picture's own notes fill in when that found none
      inside: (bytes, mime) => { if (id === view.id && mime === 'image/jpeg' && about && !Object.keys(about.exif).length) { about.exif = window.Exif.read(bytes, 'jpeg'); showInfo(); } },
    });
  } catch (err) {
    if (id !== view.id) return;
    window.photos.shown(p.id);
    problem({ ...p, message: err.message });
    // A page that can't be read leaves the others still reachable.
    if (paged) { Object.assign(view, { source: p, page, pages: err.pages ?? known }); pageButtons(); }
    return;
  }
  if (id !== view.id) { window.Decode.release(made); return; }
  window.photos.shown(p.id);
  if (paged) Object.assign(view, { source: p, page, pages: made.pages });
  if (stored) { develop(p, stored, made); return; }
  place(p, made.element, made.url, made.width, made.height, made.developed);
}

/** The developed photo takes the stored preview's place, turned the same way and looking at the same part. */
function develop(p, stored, made) {
  if (made === stored) { factsFor(p, made.width, made.height); return; }
  const { turn, fitted, scale, x, y } = view;
  clear();
  place(p, made.element, made.url, made.width, made.height, true);
  Object.assign(view, { turn }, fitted ? {} : { fitted, x, y, scale: (scale * stored.width) / made.width });
  draw();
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
  render(keep.source, id, page, keep.pages);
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
  await render(p, id);
}

let isFull = false;
function fullScreen(on) {
  if (!on && isFull) slideshow(false);      // leaving full screen ends it
  isFull = on;
  document.body.classList.toggle('full', on);
  draw();
}

/**
 * The Theme button and its pop-up are recon-theme's own (v0.12.0): colour family, light, dark or auto, look and typeface, and the
 * typefaces a person adds. The lists come from the theme's files (themes.json, looks.json, fonts.json); no theme id is written here.
 */
let chooseLook = () => {};
let themeUi = null;
async function setUpLooks({ themes, looks, fonts }, saved) {
  const [{ applyChoice, cleanChoice, followSystem, replacedTheme }, { mountThemeButton }, { createUserFonts }] = await Promise.all([
    import('./shared/theme/picker.js'), import('./shared/theme/theme-button.js'), import('./shared/theme/fonts-user.js'),
  ]);
  const userFonts = createUserFonts({ storage: window.reconFonts });
  await userFonts.loadAll();                                     // before the first screen
  const known = themes.themes.some((t) => t.id === saved.theme || t.aliases.includes(saved.theme));
  // A name nobody knows, or none at all, follows the computer. A choice saved without a mode keeps its theme's own.
  let choice = cleanChoice({ ...saved, theme: known ? saved.theme : 'auto' }, { themes, looks });
  const apply = () => { choice = { ...choice, ...applyChoice(document.documentElement, choice, { themes, looks }, userFonts) }; };
  const keep = () => window.photos.saveSettings(choice);
  themeUi = mountThemeButton($('theme-button'), {
    themes, looks, fonts, userFonts, choice,
    onChange: (next) => { choice = next; apply(); keep(); },
  });
  themeUi.popup.id = 'theme-menu';
  themeUi.button.title = 'Theme and look';
  chooseLook = (patch) => {
    choice = { ...choice, ...patch };
    if (choice.look !== 'crystal') choice.crystal = false;
    apply();
    themeUi.update(choice);
    keep();
  };
  followSystem(apply);
  apply();
  // Said once, when the colours a person had are no longer on the list: saving the new name is what makes it once.
  const moved = replacedTheme(saved.theme, themes);
  if (moved) {
    const was = String(moved.from).split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    $('theme-moved-text').textContent = `${was} is now ${moved.family.label}. You can change it under Theme.`;
    $('theme-moved').hidden = false;
    $('theme-moved-ok').addEventListener('click', () => { $('theme-moved').hidden = true; });
    keep();
  }
}

const BUTTONS = {
  open: () => window.photos.open(),
  previous: () => (window.Compare.isOpen() ? window.Compare.step(-1) : window.photos.step(-1)),
  next: () => (window.Compare.isOpen() ? window.Compare.step(1) : window.photos.step(1)),
  'page-previous': () => turnPage(-1),
  'page-next': () => turnPage(1),
  'zoom-out': () => (window.Compare.isOpen() ? window.Compare.zoom(1 / 1.25) : zoom(1 / 1.25)),
  'zoom-in': () => (window.Compare.isOpen() ? window.Compare.zoom(1.25) : zoom(1.25)),
  fit: () => (window.Compare.isOpen() ? window.Compare.fit() : fit()),
  actual: () => (window.Compare.isOpen() ? window.Compare.actual() : actual()),
  'rotate-left': () => rotate(-90),
  'rotate-right': () => rotate(90),
  full: () => window.photos.fullScreen(!isFull),
  info: () => toggleInfo(),
  motion: () => playClip(),
  'save-copy': () => openSave(),
  crop: () => startCrop(),
  batch: () => { if (view.img) { slideshow(false); window.Crop.stop(); window.Batch.open(platform); } },
  copy: () => copyShown(),
  print: () => printShown(),
  wallpaper: () => wallpaperShown(),
  slideshow: () => slideshow(!slides.on),
  grid: () => { window.Compare.close(); window.Grid.toggle(); },
  compare: () => toggleCompare(),
  rename: () => openRename(),
  move: () => onFile((id) => window.photos.move(id)),
  'copy-to': () => onFile((id) => window.photos.copyTo(id)),
  trash: () => onFile((id) => window.photos.trash(id)),
};
$('info-close').addEventListener('click', () => toggleInfo(false));
// Some of these are menu and keyboard commands only, with no button on the bar.
for (const [id, act] of Object.entries(BUTTONS)) $(id)?.addEventListener('click', act);
$('grid-button').addEventListener('click', BUTTONS.grid);       // its id is not its command: "grid" is the view itself
$('compare-button').addEventListener('click', BUTTONS.compare);

function toggleCompare() {
  if (window.Compare.isOpen()) { window.Compare.close(); return; }
  if (strip.names.length < 2 || strip.at < 0) { if (view.file) note('There is only one picture in this folder.'); return; }
  slideshow(false);
  stopClip();
  window.Grid.close();
  window.Compare.open(strip.names, strip.at, platform);
}

/** A few words about what was just done, or why it wasn't. */
let noteTimer = 0;
function note(text, wrong = false) {
  clearTimeout(noteTimer);
  $('note').textContent = text;
  $('note').hidden = false;
  noteTimer = setTimeout(() => { $('note').hidden = true; }, wrong ? 12000 : 5000);
}
$('note').addEventListener('click', () => { $('note').hidden = true; });
const told = (done) => { if (done?.said) note(done.said); else if (done?.error) note(done.error, true); };

/** Move, Copy to and Trash: the main process asks what it needs to and does it. */
async function onFile(run) {
  if (!view.file) return;
  slideshow(false);
  told(await run(view.file));
}

// Rename: the name without its ending, which stays as it is.
const renameBox = $('rename-box');
const renaming = { id: 0, was: '' };
function openRename() {
  if (!view.file) return;
  slideshow(false);
  const name = $('name').textContent;
  const dot = name.lastIndexOf('.');
  renaming.id = view.file;
  renaming.was = dot > 0 ? name.slice(0, dot) : name;
  $('rename-name').value = renaming.was;
  $('rename-ending').textContent = dot > 0 ? name.slice(dot) : '';
  $('rename-result').textContent = '';
  askLeave(false);
  if (!renameBox.open) renameBox.showModal();
  $('rename-name').select();
}
function askLeave(on) {
  $('rename-leave').hidden = !on;
  $('rename-buttons').hidden = on;
}
/** Cancel, Esc and a click outside: a new name that was typed is not thrown away unasked. */
function leaveRename() {
  if ($('rename-name').value === renaming.was) { renameBox.close(); return; }
  askLeave(true);
  $('rename-keep').focus();
}
$('rename-cancel').addEventListener('click', leaveRename);
$('rename-discard').addEventListener('click', () => renameBox.close());
$('rename-keep').addEventListener('click', () => { askLeave(false); $('rename-name').focus(); });
renameBox.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); leaveRename(); } });
$('rename-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const stem = $('rename-name').value;
  if (stem === renaming.was) { renameBox.close(); return; }
  if (renaming.id !== view.file) { $('rename-result').textContent = 'That picture is no longer on screen.'; return; }
  $('rename-go').disabled = true;
  const done = await window.photos.rename(renaming.id, stem);
  $('rename-go').disabled = false;
  if (done?.error) { $('rename-result').textContent = done.error; return; }
  renameBox.close();
  told(done);
});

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
$('about-patreon').addEventListener('click', () => window.photos.openPatreon());
window.photos.onAbout(({ version, selfUpdates }) => {
  for (const box of document.querySelectorAll('dialog[open]')) box.close();
  themeUi?.close();
  $('about-version').textContent = `Version ${version}`;
  $('about-updates').hidden = selfUpdates;
  aboutBox.showModal();
});
// A click outside a box (on what is dimmed behind it) closes it: Help, Save a Copy and the default viewer offer alike.
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (event) => {
    const box = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)) (dialog === renameBox ? leaveRename() : dialog.close());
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
  // The same file without its notes is offered for the three kinds that can be copied that way, and never for a part.
  const clean = $('save-format').querySelector('[value=clean]');
  clean.hidden = clean.disabled = window.Crop.active() || !['jpeg', 'png', 'webp'].includes(about?.format);
  if (clean.disabled && $('save-format').value === 'clean') $('save-format').value = 'jpg';
  $('save-crop').hidden = window.Crop.active();
  saveChoices();
  if (!saveBox.open) saveBox.showModal();
}
function saveChoices() {
  const same = $('save-format').value === 'clean';
  $('save-size').disabled = same;
  $('save-quality').disabled = same || $('save-format').value === 'png';
  $('save-note').textContent = same
    ? 'The picture itself is not re-saved, so nothing is lost. Camera, date, location and other notes are left out; the colour profile and which way up stay, as the file has them.'
    : `${window.Crop.active() ? 'The copy is the part you chose' : 'The copy is turned as you see it'}. It carries no camera, date or location notes. An animation is saved as one still picture.`;
}
function startCrop() {
  if (!view.img || window.Compare.isOpen() || window.Grid.isOpen()) return;
  slideshow(false);
  stopClip();
  if (saveBox.open) saveBox.close();
  window.Crop.start(draw);
}
$('save-crop').addEventListener('click', startCrop);
$('crop-save').addEventListener('click', openSave);
$('save-format').addEventListener('change', saveChoices);
$('save-close').addEventListener('click', () => saveBox.close());
$('save-go').addEventListener('click', async () => {
  const shown = shownNow();
  if (!shown) { saveBox.close(); return; }
  const id = view.picture;
  const kind = $('save-format').value;
  $('save-go').disabled = true;
  $('save-result').textContent = '';
  try {
    const done = kind === 'clean' ? await window.photos.saveClean(id)
      : await window.photos.saveCopy(id, kind, await window.Output.encode(shown, kind, { longest: Number($('save-size').value), quality: Number($('save-quality').value), crop: window.Crop.rect() }));
    if (done.saved) {
      window.Crop.saved();
      $('save-result').textContent = `Saved as ${done.saved}${done.removed ? `. ${done.removed.length ? `Left out: ${done.removed.join(', ')}.` : 'It had no hidden information.'}` : ''}`;
    }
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

// Print and wallpaper: what is on screen, turned as it is shown, or the part chosen while cropping.
let printing = false;
async function printShown() {
  const shown = shownNow();
  if (!shown || printing || window.Grid.isOpen() || window.Compare.isOpen()) return;
  printing = true;
  slideshow(false);
  const sheet = $('print-sheet');
  try {
    const bytes = await window.Output.encode(shown, 'jpg', { quality: 0.95, crop: window.Crop.rect() });
    sheet.src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    await sheet.decode();
    told(await window.photos.print(sheet.naturalWidth > sheet.naturalHeight));
  } catch {
    note('This picture can’t be printed.', true);
  }
  URL.revokeObjectURL(sheet.src);
  sheet.removeAttribute('src');
  printing = false;
}
async function wallpaperShown() {
  const shown = shownNow();
  if (!shown || window.Grid.isOpen() || window.Compare.isOpen()) return;
  slideshow(false);
  try {
    told(await window.photos.setWallpaper(await window.Output.encode(shown, 'jpg', { longest: 8192, quality: 0.95, crop: window.Crop.rect() })));
  } catch {
    note('This picture can’t be set as the wallpaper.', true);
  }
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
  onBuilt: (box) => { box.classList.add('popover'); box.classList.add('popover'); for (const button of box.querySelectorAll('button')) button.classList.add('tb-btn'); },      // as ours are styled, so the looks reach it too
});
async function showWhatsNew(onStart) {
  const got = await window.photos.whatsNew(onStart);
  if (got && (got.notes || !onStart)) news.show({ heading: `What’s new in RT Photos ${got.version}`, entries: got.notes?.entries ?? [] });
}

/** A menu command: the same as its button. */
const ON_TILE = ['rename', 'move', 'copy-to', 'trash'];       // in the grid these mean the picture the pointer or keys are on
const TOPICS = { help: 'start', keys: 'keys', types: 'types' };
function onMenu(command) {
  if (TOPICS[command]) { openHelp(TOPICS[command]); return; }
  help.close();
  aboutBox.close();
  if (renameBox.open) { leaveRename(); if (renameBox.open) return; }
  if (command === 'default') { openDefault(); return; }
  if (command === 'whatsnew') { showWhatsNew(false); return; }
  defaultBox.close();
  saveBox.close();
  document.getElementById('whatsNew')?.close();
  const [what, value] = command.split(':');
  if (value) { chooseLook({ [what]: value }); return; }
  // A command for the picture leaves the grid and the comparison first, so that what it does is seen.
  if (window.Grid.isOpen() && ON_TILE.includes(command)) { window.Grid.act(BUTTONS[command]); return; }
  if (!['grid', 'open', 'full', 'check-updates'].includes(command)) window.Grid.close();
  if (!['compare', 'grid', 'open', 'full', 'check-updates', 'zoom-in', 'zoom-out', 'fit', 'actual', 'previous', 'next'].includes(command)) window.Compare.close();
  BUTTONS[command]?.();
}

const KEYS = {
  '[': 'page-previous', ']': 'page-next', ArrowLeft: 'previous', ArrowRight: 'next', PageUp: 'previous', PageDown: 'next', '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out',
  0: 'fit', 1: 'actual', g: 'grid', G: 'grid', c: 'compare', C: 'compare', F2: 'rename', Delete: 'trash', i: 'info', s: 'slideshow', S: 'slideshow', p: 'motion', P: 'motion', x: 'crop', X: 'crop', r: 'rotate-right', R: 'rotate-left', f: 'full', F11: 'full',
};
document.addEventListener('keydown', (event) => {
  if (event.key === 'F1') { event.preventDefault(); onMenu('help'); return; }
  if (event.target.tagName === 'SELECT' || event.target.closest?.('.rt-themepop') || help.open || aboutBox.open || defaultBox.open || saveBox.open || renameBox.open || window.Batch.isOpen() || $('crop-drop').open || document.getElementById('whatsNew')?.open) return;
  if (window.Grid.isOpen() && !((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o')) {
    const onTile = { F2: 'rename', Delete: 'trash' }[event.key];
    if (onTile && event.target.closest?.('#grid-list')) { event.preventDefault(); window.Grid.act(BUTTONS[onTile]); return; }
    if (window.Grid.key(event)) return;
  }
  if (window.Compare.isOpen()) {
    if (['Delete', 'F2'].includes(event.key)) { event.preventDefault(); note('Press Open on one of the two first, then rename it or move it.'); return; }
    if (window.Compare.key(event)) return;
  }
  // While cropping, the arrows and Esc are the rectangle's; zooming still works, and nothing else acts.
  if (window.Crop.active()) {
    if (window.Crop.key(event)) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); openSave(); return; }
    if (['+', '=', '-', '0', '1'].includes(event.key) && !event.ctrlKey && !event.metaKey) { event.preventDefault(); BUTTONS[KEYS[event.key]](); }
    return;
  }
  if (platform === 'darwin' && event.metaKey && event.key === 'Backspace') { event.preventDefault(); BUTTONS.trash(); return; }
  if (event.key === '?') { event.preventDefault(); onMenu('keys'); return; }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') { event.preventDefault(); BUTTONS.open(); return; }
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'w') { event.preventDefault(); window.photos.close(); return; }
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 's') { event.preventDefault(); openSave(); return; }
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'p') { event.preventDefault(); printShown(); return; }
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
window.photos.onPicture((p) => { window.Grid.close(); window.Compare.close(); picture(p); });
window.photos.onProblem(problem);
window.photos.onFullScreen(fullScreen);
window.photos.onMenu(onMenu);
window.photos.onClosed(() => { slideshow(false); closed(); });
// What the folder and the recent list were told can overtake the answer to ready(), which was put together before them.
const toldSince = { folder: false, recent: false };
window.photos.onRecent((list) => { toldSince.recent = true; setRecent(list); });
window.photos.onFolder((names) => { toldSince.folder = true; setFolder(names); });
window.photos.onStrip(setStrip);
window.photos.ready().then(async ({ themes, looks, fonts, settings, fullScreen: on, types, platform: system, askUpdates, recent: before, strip: stripOn, folder, slideSeconds }) => {
  strip.on = stripOn;
  slides.seconds = slideSeconds;
  if (!toldSince.folder) setFolder(folder);
  if (!toldSince.recent) setRecent(before);
  $('ask-updates').hidden = !askUpdates;
  if (!askUpdates) showWhatsNew(true);       // never over the first question
  platform = system;
  setUpTypes(types);
  try { await setUpLooks({ themes, looks, fonts }, settings); } catch (err) { console.error('The theme could not be set up:', err); }
  fullScreen(on);
  document.documentElement.dataset.ready = '1';
});
