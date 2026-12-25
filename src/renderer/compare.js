'use strict';
// Two pictures of the folder side by side, zoomed and dragged together. It only reads; nothing here changes a file.
window.Compare = (() => {
  const $ = (id) => document.getElementById(id);
  const box = $('compare-box');
  // What acts on the one picture behind the comparison, where nothing would be seen to happen.
  const BEHIND = ['page-previous', 'page-next', 'rotate-left', 'rotate-right', 'info'];
  const sides = [0, 1].map((n) => {
    const pane = $(`compare-${n}`);
    return { pane, view: pane.querySelector('.compare-view'), name: pane.querySelector('.compare-name'), facts: pane.querySelector('.compare-facts'), index: -1, made: null, ask: 0 };
  });
  let names = [];
  let platform = 'linux';
  let asked = Promise.resolve();       // one picture is read and put together at a time, each with its own time limit
  const at = { zoom: 1, x: 0, y: 0, actual: false };

  const bytesSaid = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const scaleOf = (s) => (at.actual ? 1 / window.devicePixelRatio : Math.min(s.view.clientWidth / s.made.width, s.view.clientHeight / s.made.height, 1 / window.devicePixelRatio)) * at.zoom;

  function draw() {
    if (box.hidden) return;
    const shown = sides.filter((s) => s.made);
    // Dragged no further than the larger of the two needs.
    const room = (side, size) => Math.max(0, ...shown.map((s) => (s.made[size] * scaleOf(s) - side(s)) / 2));
    const across = room((s) => s.view.clientWidth, 'width');
    const down = room((s) => s.view.clientHeight, 'height');
    at.x = Math.max(-across, Math.min(across, at.x));
    at.y = Math.max(-down, Math.min(down, at.y));
    for (const s of shown) {
      const scale = scaleOf(s);
      s.made.element.style.transform = `translate(-50%, -50%) translate(${at.x}px, ${at.y}px) scale(${scale})`;
      s.made.element.classList.toggle('pixels', scale * window.devicePixelRatio >= 4);
      s.facts.textContent = `${s.said} · shown at ${Math.round(scale * window.devicePixelRatio * 100)}%`;
    }
  }

  function zoom(factor) { at.zoom = Math.max(0.1, Math.min(32, at.zoom * factor)); draw(); }
  function fit() { Object.assign(at, { zoom: 1, x: 0, y: 0, actual: false }); draw(); }
  function actual() { Object.assign(at, { zoom: 1, x: 0, y: 0, actual: true }); draw(); }

  function drop(s) {
    if (!s.made) return;
    s.made.element.remove();
    window.Decode.release(s.made);
    s.made = null;
  }

  async function read(s, index, mine) {
    if (mine !== s.ask) return;
    const p = await window.photos.beside(index);
    if (mine !== s.ask) return;
    let made = null;
    let wrong = p ? p.problem : 'This picture can’t be opened.';
    if (!wrong) {
      try { made = await window.Decode.open(p, { platform, stale: () => mine !== s.ask }); } catch (err) { wrong = err.message; }
      if (mine !== s.ask) { window.Decode.release(made); return; }
      window.photos.besideShown();
    }
    if (wrong) { s.facts.textContent = wrong; return; }
    s.made = made;
    s.said = `${made.width} × ${made.height} · ${bytesSaid(p.size)}`;
    const { element } = made;
    if (element.tagName === 'IMG') Object.assign(element, { width: made.width, height: made.height, alt: p.name, draggable: false });
    else { element.setAttribute('role', 'img'); element.setAttribute('aria-label', p.name); }
    s.view.append(element);
    draw();
  }

  function load(s, index) {
    s.index = index;
    const mine = ++s.ask;
    drop(s);
    s.name.textContent = names[index];
    s.name.title = names[index];
    s.facts.textContent = 'Opening…';
    asked = asked.then(() => read(s, index, mine)).catch(() => { if (mine === s.ask) s.facts.textContent = 'This picture can’t be opened.'; });
  }

  /** The next picture for one side, passing by the one on the other side when there are others to see. */
  function step(s, by) {
    const other = sides.find((o) => o !== s);
    let index = (s.index + by + names.length) % names.length;
    if (index === other.index && names.length > 2) index = (index + by + names.length) % names.length;
    load(s, index);
  }

  function behind(disabled) {
    for (const id of BEHIND) $(id).disabled = disabled;
  }

  /** The open picture on the left and the one after it on the right. */
  function open(files, index, system) {
    if (files.length < 2 || index < 0) return;
    names = files;
    platform = system;
    Object.assign(at, { zoom: 1, x: 0, y: 0, actual: false });
    box.hidden = false;
    $('stage').hidden = true;
    $('compare-button').setAttribute('aria-pressed', 'true');
    $('zoom').textContent = '';
    behind(true);
    window.photos.comparing(true);
    load(sides[0], index);
    load(sides[1], (index + 1) % files.length);
    sides[1].pane.querySelector('.compare-next').focus();
  }

  function close() {
    if (box.hidden) return;
    box.hidden = true;
    $('stage').hidden = false;
    $('compare-button').setAttribute('aria-pressed', 'false');
    behind(false);
    for (const s of sides) { s.ask += 1; s.index = -1; drop(s); }
    window.photos.comparing(false);
  }

  /** A key pressed while the comparison is up. True when it was for the comparison, or must not reach the picture behind it. */
  function key(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      if (['s', 'c', 'w'].includes(event.key.toLowerCase())) close();       // these act on the one open picture: back to it first
      return false;
    }
    if (['f', 'F11', 't', 'T'].includes(event.key)) return false;
    const act = {
      Escape: close, c: close, C: close, ArrowLeft: () => step(sides[1], -1), ArrowRight: () => step(sides[1], 1), PageUp: () => step(sides[1], -1), PageDown: () => step(sides[1], 1),
      '+': () => zoom(1.25), '=': () => zoom(1.25), '-': () => zoom(1 / 1.25), 0: fit, 1: actual,
    }[event.key];
    if (act) { event.preventDefault(); act(); return true; }
    return !['Tab', 'Enter', ' ', '?'].includes(event.key);       // these keep their ordinary work
  }

  for (const s of sides) {
    s.pane.querySelector('.compare-previous').addEventListener('click', () => step(s, -1));
    s.pane.querySelector('.compare-next').addEventListener('click', () => step(s, 1));
    s.pane.querySelector('.compare-open').addEventListener('click', () => { const i = s.index; close(); window.photos.go(i); });
    s.view.addEventListener('wheel', (event) => { event.preventDefault(); zoom(Math.exp(-event.deltaY * 0.002)); }, { passive: false });
    let from = null;
    s.view.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      from = { x: event.clientX - at.x, y: event.clientY - at.y };
      s.view.setPointerCapture(event.pointerId);
    });
    s.view.addEventListener('pointermove', (event) => {
      if (!from) return;
      Object.assign(at, { x: event.clientX - from.x, y: event.clientY - from.y });
      draw();
    });
    for (const type of ['pointerup', 'pointercancel']) s.view.addEventListener(type, () => { from = null; });
  }
  $('compare-close').addEventListener('click', close);
  new ResizeObserver(draw).observe(box);

  return { open, close, key, zoom, fit, actual, step: (by) => step(sides[1], by), isOpen: () => !box.hidden };
})();
