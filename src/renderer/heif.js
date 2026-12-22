'use strict';
// Reads the structure of a HEIF/HEIC file: which pieces of HEVC data make up the picture and how they go together.
// It decodes nothing. It runs in the sandboxed viewing window. Every number comes from the file, so every read is checked
// and every count has a ceiling; anything wrong throws a HeifError whose message is fit to show.
(function (root) {
  const MAX_ITEMS = 8192;
  const MAX_TILES = 1024;

  class HeifError extends Error {}
  const need = (ok, what = 'This HEIC file is damaged.') => { if (!ok) throw new HeifError(what); };

  /** A reading position within [at, end) of the file. */
  function reader(b, at, end) {
    const uint = (n) => {
      need(n >= 0 && n <= 8 && at + n <= end);
      let v = 0;
      for (let i = 0; i < n; i += 1) v = v * 256 + b[at + i];
      at += n;
      need(Number.isSafeInteger(v));
      return v;
    };
    const bytes = (n) => { need(n >= 0 && at + n <= end); at += n; return b.subarray(at - n, at); };
    const text = (n) => String.fromCharCode(...bytes(n));
    return { uint, bytes, text, left: () => end - at, at: () => at, end };
  }

  function boxes(b, from, to) {
    const found = [];
    let at = from;
    while (at + 8 <= to) {
      const r = reader(b, at, to);
      let size = r.uint(4);
      const type = r.text(4);
      if (size === 1) size = r.uint(8);
      if (size === 0) size = to - at;
      need(size >= r.at() - at && found.length < MAX_ITEMS);
      found.push({ type, start: r.at(), end: Math.min(at + size, to) });
      at += size;
    }
    return found;
  }

  const child = (list, type) => list.find((x) => x.type === type);

  /** The codec name WebCodecs wants, from the decoder setup record (ISO 14496-15, annex E). */
  function codecName(hvcC) {
    need(hvcC.length >= 23);
    const space = ['', 'A', 'B', 'C'][hvcC[1] >> 6];
    let compatibility = 0;
    for (let bit = 0; bit < 32; bit += 1) {
      if ((hvcC[2 + (bit >> 3)] >> (7 - (bit & 7))) & 1) compatibility += 2 ** bit;
    }
    const constraints = [...hvcC.subarray(6, 12)];
    while (constraints.length && !constraints[constraints.length - 1]) constraints.pop();
    return [`hvc1.${space}${hvcC[1] & 31}`, compatibility.toString(16).toUpperCase(), `${hvcC[1] & 32 ? 'H' : 'L'}${hvcC[12]}`,
      ...constraints.map((c) => c.toString(16).toUpperCase())].join('.');
  }

  function property(b, box) {
    const r = reader(b, box.start, box.end);
    if (box.type === 'ispe') { r.uint(4); return { type: 'ispe', width: r.uint(4), height: r.uint(4) }; }
    if (box.type === 'hvcC') { const record = r.bytes(r.left()); return { type: 'hvcC', record, codec: codecName(record) }; }
    if (box.type === 'irot') return { type: 'irot', turns: r.uint(1) & 3 };
    if (box.type === 'imir') return { type: 'imir', axis: r.uint(1) & 1 };
    if (box.type === 'clap') {
      const signed = () => { const v = r.uint(4); return v > 0x7fffffff ? v - 2 ** 32 : v; };
      const fraction = () => { const top = signed(); const bottom = signed(); need(bottom !== 0); return top / bottom; };
      return { type: 'clap', width: fraction(), height: fraction(), x: fraction(), y: fraction() };
    }
    if (box.type === 'colr') {
      const kind = r.text(4);
      if (kind === 'prof' || kind === 'rICC') return { type: 'icc', profile: r.bytes(r.left()) };
      if (kind === 'nclx') return { type: 'nclx', primaries: r.uint(2), transfer: r.uint(2), matrix: r.uint(2), fullRange: Boolean(r.uint(1) & 128) };
    }
    return { type: box.type };
  }

  function readMeta(b) {
    const top = boxes(b, 0, b.length);
    const meta = child(top, 'meta');
    need(meta, 'This HEIC file holds no still picture RT Photos can read.');
    const inside = boxes(b, meta.start + 4, meta.end);
    const [pitm, iloc, iinf, iref, iprp, idat] = ['pitm', 'iloc', 'iinf', 'iref', 'iprp', 'idat'].map((t) => child(inside, t));
    need(pitm && iloc && iinf && iprp);

    let r = reader(b, pitm.start, pitm.end);
    const primary = r.uint(r.uint(4) >>> 24 ? 4 : 2);

    const types = new Map();
    r = reader(b, iinf.start, iinf.end);
    const countSize = r.uint(4) >>> 24 ? 4 : 2;
    r.uint(countSize);
    for (const entry of boxes(b, r.at(), iinf.end)) {
      const e = reader(b, entry.start, entry.end);
      const version = e.uint(4) >>> 24;
      if (entry.type !== 'infe' || version < 2) continue;
      const id = e.uint(version === 2 ? 2 : 4);
      e.uint(2);
      types.set(id, e.text(4));
    }

    const places = new Map();
    r = reader(b, iloc.start, iloc.end);
    const version = r.uint(4) >>> 24;
    need(version <= 2);
    const sizes = r.uint(2);
    const [offsetSize, lengthSize, baseSize, indexSize] = [sizes >> 12, (sizes >> 8) & 15, (sizes >> 4) & 15, version ? sizes & 15 : 0];
    const items = r.uint(version === 2 ? 4 : 2);
    need(items <= MAX_ITEMS);
    for (let i = 0; i < items; i += 1) {
      const id = r.uint(version === 2 ? 4 : 2);
      const method = version ? r.uint(2) & 15 : 0;
      r.uint(2);
      const base = r.uint(baseSize);
      const count = r.uint(2);
      need(count <= MAX_ITEMS);
      const extents = [];
      for (let j = 0; j < count; j += 1) {
        r.uint(indexSize);
        extents.push([base + r.uint(offsetSize), r.uint(lengthSize)]);
      }
      places.set(id, { method, extents });
    }

    const references = new Map();
    if (iref) {
      const wide = b[iref.start] ? 4 : 2;
      for (const box of boxes(b, iref.start + 4, iref.end)) {
        const e = reader(b, box.start, box.end);
        const from = e.uint(wide);
        const count = e.uint(2);
        need(count <= MAX_ITEMS);
        const to = [];
        for (let i = 0; i < count; i += 1) to.push(e.uint(wide));
        if (box.type === 'dimg') references.set(from, to);
      }
    }

    const parts = boxes(b, iprp.start, iprp.end);
    const ipco = child(parts, 'ipco');
    need(ipco);
    const properties = boxes(b, ipco.start, ipco.end).map((box) => property(b, box));
    const associations = new Map();
    for (const ipma of parts.filter((x) => x.type === 'ipma')) {
      const e = reader(b, ipma.start, ipma.end);
      const head = e.uint(4);
      const count = e.uint(4);
      need(count <= MAX_ITEMS);
      for (let i = 0; i < count; i += 1) {
        const id = e.uint(head >>> 24 ? 4 : 2);
        const many = e.uint(1);
        const list = associations.get(id) || [];
        for (let j = 0; j < many; j += 1) {
          const value = e.uint(head & 1 ? 2 : 1);
          const index = value & (head & 1 ? 0x7fff : 0x7f);
          if (index) { need(index <= properties.length); list.push(properties[index - 1]); }
        }
        associations.set(id, list);
      }
    }

    let used = 0;
    const data = (id) => {
      const place = places.get(id);
      need(place && place.method <= 1 && (place.method === 0 || idat));
      const [from, to] = place.method ? [idat.start, idat.end] : [0, b.length];
      const pieces = place.extents.map(([offset, length]) => {
        need(from + offset + length <= to);
        used += length;
        // A file can't make us copy more than itself, however often it points at the same bytes.
        need(used <= b.length);
        return b.subarray(from + offset, from + offset + length);
      });
      if (pieces.length === 1) return pieces[0];
      const joined = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
      pieces.reduce((at, p) => { joined.set(p, at); return at + p.length; }, 0);
      return joined;
    };
    return { primary, types, references, data, of: (id) => associations.get(id) || [] };
  }

  /** The main picture: its size before turning, the HEVC tiles in reading order, and what to do with them. */
  function parse(b, maxPixels) {
    const file = readMeta(b);
    const own = file.of(file.primary);
    const find = (list, type) => list.find((p) => p.type === type);
    const type = file.types.get(file.primary);
    let columns = 1;
    let rows = 1;
    let ids = [file.primary];
    let size = find(own, 'ispe');
    if (type === 'grid') {
      const raw = file.data(file.primary);
      const g = reader(raw, 0, raw.length);
      g.uint(1);
      const wide = g.uint(1) & 1 ? 4 : 2;
      rows = g.uint(1) + 1;
      columns = g.uint(1) + 1;
      size = { width: g.uint(wide), height: g.uint(wide) };
      ids = file.references.get(file.primary) || [];
      need(rows * columns <= MAX_TILES && ids.length === rows * columns);
    } else {
      need(type === 'hvc1', 'This HEIC file holds its picture in a form RT Photos can’t read yet.');
    }
    need(size && size.width > 0 && size.height > 0);
    const tooBig = () => `This picture says it is ${size.width} × ${size.height} pixels, which is over the safety limit.`;
    need(size.width * size.height <= maxPixels && size.width <= 65535 && size.height <= 65535, tooBig());

    let tile = null;
    const tiles = ids.map((id) => {
      need(file.types.get(id) === 'hvc1', 'This HEIC file holds its picture in a form RT Photos can’t read yet.');
      const config = find(file.of(id), 'hvcC');
      const one = find(file.of(id), 'ispe');
      need(config && one && one.width > 0 && one.height > 0);
      tile ||= one;
      need(one.width === tile.width && one.height === tile.height);
      return { data: file.data(id), codec: config.codec, description: config.record };
    });
    // The tiles must cover the picture, and can't together be far larger than it.
    need(tile.width * columns >= size.width && tile.height * rows >= size.height);
    need(tile.width * columns < size.width + tile.width && tile.height * rows < size.height + tile.height);
    need(tile.width * tile.height <= maxPixels);

    const colour = own.concat(file.of(ids[0]));
    return {
      width: size.width,
      height: size.height,
      columns,
      rows,
      tileWidth: tile.width,
      tileHeight: tile.height,
      tiles,
      transforms: own.filter((p) => p.type === 'irot' || p.type === 'imir' || p.type === 'clap'),
      icc: find(colour, 'icc')?.profile || null,
      nclx: find(colour, 'nclx') || null,
    };
  }

  const api = { parse, codecName, HeifError };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Heif = api;
}(this));
