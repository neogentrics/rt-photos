'use strict';
// Choosing the part of a picture to keep, drawn on the picture itself. Nothing is cut until a copy is saved, and the open
// file is never written. The rectangle is kept in the picture's own pixels, as it is turned on screen.
(function (root) {
  const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

  /** `rect` after dragging its `part` ('move', or the edges held: 'n', 'se' and so on) by dx, dy inside a W × H picture. */
  function drag(rect, part, dx, dy, W, H) {
    let { x, y, width, height } = rect;
    if (part === 'move') return { x: clamp(x + dx, 0, W - width), y: clamp(y + dy, 0, H - height), width, height };
    let right = x + width;
    let bottom = y + height;
    if (part.includes('w')) x = clamp(x + dx, 0, right - 1);
    if (part.includes('e')) right = clamp(right + dx, x + 1, W);
    if (part.includes('n')) y = clamp(y + dy, 0, bottom - 1);
    if (part.includes('s')) bottom = clamp(bottom + dy, y + 1, H);
    return { x, y, width: right - x, height: bottom - y };
  }

  /** The rectangle from one dragged point to another. */
  function between(a, b, W, H) {
    const [x, right] = [a.x, b.x].map((v) => clamp(v, 0, W)).sort((m, n) => m - n);
    const [y, bottom] = [a.y, b.y].map((v) => clamp(v, 0, H)).sort((m, n) => m - n);
    return { x: Math.min(x, W - 1), y: Math.min(y, H - 1), width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
  }

  const whole = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.max(1, Math.round(r.width)), height: Math.max(1, Math.round(r.height)) });

  if (typeof module === 'object' && module.exports) { module.exports = { drag, between, whole }; return; }

  const $ = (id) => document.getElementById(id);
  const layer = $('crop-layer');
  const box = $('crop-box');
  const ask = $('crop-drop');
  let rect = null;                     // null: not cropping
  let size = null;                     // { W, H, scale, left, top } of the picture on the stage
  let changed = false;
  let held = null;

  function paint() {
    if (!rect || !size) return;
    const r = whole(rect);
    Object.assign(box.style, { left: `${size.left + rect.x * size.scale}px`, top: `${size.top + rect.y * size.scale}px`, width: `${rect.width * size.scale}px`, height: `${rect.height * size.scale}px` });
    $('crop-size').textContent = `${r.width} × ${r.height}`;
  }

  /** Told by the viewer wherever it puts the picture: its size as turned, its scale and its offset from the middle. */
  function place(W, H, scale, x, y) {
    size = { W, H, scale, left: layer.clientWidth / 2 + x - (W * scale) / 2, top: layer.clientHeight / 2 + y - (H * scale) / 2 };
    paint();
  }

  function start(redraw) {
    rect = null;
    layer.hidden = false;
    $('crop-bar').hidden = false;               // below the picture, so it covers no handle
    changed = false;
    redraw();                                       // calls place()
    rect = { x: size.W * 0.1, y: size.H * 0.1, width: size.W * 0.8, height: size.H * 0.8 };
    paint();
    $('crop-save').focus();
  }

  function stop() {
    rect = null;
    held = null;
    layer.hidden = true;
    $('crop-bar').hidden = true;
    if (ask.open) ask.close();
  }

  /** Esc or Cancel: a rectangle the person has changed is only thrown away when they say so. */
  function leave() { if (changed) ask.showModal(); else stop(); }

  const point = (event) => {
    const at = layer.getBoundingClientRect();
    return { x: (event.clientX - at.left - size.left) / size.scale, y: (event.clientY - at.top - size.top) / size.scale };
  };
  layer.addEventListener('pointerdown', (event) => {
    event.stopPropagation();                        // the picture is not dragged while a part of it is being chosen
    if (event.button !== 0 || !rect) return;
    const part = event.target.dataset.part || (event.target === box ? 'move' : 'new');
    held = { part, from: point(event), rect };
    layer.setPointerCapture(event.pointerId);
  });
  layer.addEventListener('pointermove', (event) => {
    if (!held) return;
    const to = point(event);
    rect = held.part === 'new' ? between(held.from, to, size.W, size.H) : drag(held.rect, held.part, to.x - held.from.x, to.y - held.from.y, size.W, size.H);
    changed = true;
    paint();
  });
  for (const type of ['pointerup', 'pointercancel']) layer.addEventListener(type, () => { held = null; });

  /** Arrows move the rectangle, Shift and arrows size it, Esc leaves. True when the key was ours. */
  function key(event) {
    if (!rect || ask.open) return Boolean(rect);
    if (event.key === 'Escape') { event.preventDefault(); leave(); return true; }
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!by) return false;
    event.preventDefault();
    const step = Math.max(1, Math.round(Math.max(size.W, size.H) / 100));
    rect = drag(rect, event.shiftKey ? 'se' : 'move', by[0] * step, by[1] * step, size.W, size.H);
    changed = true;
    paint();
    return true;
  }

  $('crop-cancel').addEventListener('click', leave);
  $('crop-drop-yes').addEventListener('click', stop);
  $('crop-drop-no').addEventListener('click', () => ask.close());

  root.Crop = { place, start, stop, key, active: () => Boolean(rect), rect: () => (rect ? whole(rect) : null), saved: () => { changed = false; } };
}(this));
