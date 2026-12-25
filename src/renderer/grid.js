'use strict';
// The grid: every picture in the folder at once, sorted and filtered. It only reads; nothing here changes a file.
window.Grid = (() => {
  const $ = (id) => document.getElementById(id);
  const box = $('grid-view');
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const kind = (name) => (name.includes('.') ? name.split('.').pop().toUpperCase().slice(0, 5) : '?');
  // Newest and largest come first; Reverse turns any of them round.
  const SORTS = {
    name: () => 0,
    date: (a, b) => b.modified - a.modified,
    size: (a, b) => b.size - a.size,
    type: (a, b) => collator.compare(kind(a.name), kind(b.name)),
  };
  // What would act on the picture behind the grid, where nothing would be seen to happen.
  const BEHIND = ['previous', 'next', 'page-previous', 'page-next', 'zoom-out', 'zoom-in', 'fit', 'actual', 'rotate-left', 'rotate-right', 'info'];
  let files = [];
  let current = -1;
  let made = 0;          // goes up whenever the grid is filled or closed, so a late small picture is dropped
  let asked = 0;
  const small = new Map();     // place in the folder -> its small picture's address
  const near = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      near.unobserve(entry.target);
      picture(entry.target, made);
    }
  }, { root: $('grid-scroll'), rootMargin: '300px 0px' });

  const tiles = () => [...$('grid-list').querySelectorAll('button')];

  function show(button, url) {
    const img = document.createElement('img');
    img.alt = '';
    img.src = url;
    button.firstChild.replaceWith(img);
  }

  async function picture(button, mine) {
    const i = Number(button.dataset.index);
    const bytes = await window.photos.thumb(i);
    if (!bytes || mine !== made) return;
    if (!small.has(i)) small.set(i, URL.createObjectURL(new Blob([bytes], { type: 'image/png' })));
    show(button, small.get(i));
  }

  function fill() {
    made += 1;
    near.disconnect();
    const want = $('grid-filter').value.trim().toLocaleLowerCase();
    const by = SORTS[$('grid-sort').value] || SORTS.name;
    const shown = files.filter((f) => f.name.toLocaleLowerCase().includes(want))
      .sort((a, b) => by(a, b) || collator.compare(a.name, b.name));
    if ($('grid-reverse').getAttribute('aria-pressed') === 'true') shown.reverse();
    $('grid-list').replaceChildren(...shown.map((f) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'grid-tile';
      b.dataset.index = String(f.index);
      b.title = f.name;
      if (f.index === current) b.setAttribute('aria-current', 'true');
      const stand = document.createElement('span');
      stand.className = 'grid-kind';
      stand.textContent = kind(f.name);
      const name = document.createElement('span');
      name.className = 'grid-name';
      name.textContent = f.name;
      b.append(stand, name);
      b.addEventListener('click', () => { close(); window.photos.go(f.index); });
      li.append(b);
      return li;
    }));
    for (const b of tiles()) {
      const url = small.get(Number(b.dataset.index));
      if (url) show(b, url); else near.observe(b);
    }
    $('grid-count').textContent = !shown.length ? `No picture name holds “${$('grid-filter').value.trim()}”.`
      : shown.length === files.length ? `${files.length} ${files.length === 1 ? 'picture' : 'pictures'}` : `${shown.length} of ${files.length} pictures`;
  }

  function behind(disabled) {
    for (const id of BEHIND) $(id).disabled = disabled;
  }

  async function open() {
    const mine = ++asked;
    const got = await window.photos.grid(true);
    if (!got || mine !== asked) return;
    files = got.files.map((f, index) => ({ ...f, index }));
    current = got.index;
    $('grid-filter').value = '';
    box.hidden = false;
    $('stage').hidden = true;       // the grid takes the picture's place
    $('grid-button').setAttribute('aria-pressed', 'true');
    behind(true);
    fill();
    const here = tiles().find((b) => b.hasAttribute('aria-current')) || tiles()[0];
    here?.focus();
  }

  function close() {
    asked += 1;
    if (box.hidden) return;
    box.hidden = true;
    $('stage').hidden = false;
    $('grid-button').setAttribute('aria-pressed', 'false');
    behind(false);
    made += 1;
    near.disconnect();
    $('grid-list').replaceChildren();
    for (const url of small.values()) URL.revokeObjectURL(url);
    small.clear();
    window.photos.grid(false);
  }

  /** Opens the picture of the tile the keys are on (or the open one) and then does `what` to it. */
  async function act(what) {
    const tile = document.activeElement?.closest('#grid-list button') || tiles().find((b) => b.hasAttribute('aria-current'));
    const i = tile ? Number(tile.dataset.index) : current;
    close();
    await window.photos.go(i);
    what();
  }

  /** A key pressed while the grid is up. True when it was for the grid, or must not reach the picture behind it. */
  function key(event) {
    const typing = event.target === $('grid-filter');
    if (event.key === 'Escape') {
      event.preventDefault();
      if (typing && $('grid-filter').value) { $('grid-filter').value = ''; fill(); } else close();
      return true;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return true;       // Ctrl+A and the like stay the box's own
    if (typing) {
      if (event.key === 'Enter') { event.preventDefault(); tiles()[0]?.click(); }
      if (event.key === 'ArrowDown') { event.preventDefault(); tiles()[0]?.focus(); }
      return true;
    }
    if (event.key === 'g' || event.key === 'G') { event.preventDefault(); close(); return true; }
    if (event.key === 'f' || event.key === 'F11' || event.key === 't' || event.key === 'T') return false;
    const all = tiles();
    const at = all.indexOf(document.activeElement);
    const across = all.filter((b) => b.offsetTop === all[0]?.offsetTop).length || 1;
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - across, ArrowDown: at + across, Home: 0, End: all.length - 1 }[event.key];
    if (to !== undefined && (at >= 0 || event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      all[Math.max(0, Math.min(all.length - 1, to))]?.focus();
    }
    return true;       // Tab, Enter and Space keep their ordinary work
  }

  $('grid-sort').addEventListener('change', fill);
  $('grid-filter').addEventListener('input', fill);
  $('grid-reverse').addEventListener('click', () => {
    $('grid-reverse').setAttribute('aria-pressed', String($('grid-reverse').getAttribute('aria-pressed') !== 'true'));
    fill();
  });
  $('grid-close').addEventListener('click', close);

  return { open, close, key, act, isOpen: () => !box.hidden, toggle: () => (box.hidden ? open() : close()) };
})();
