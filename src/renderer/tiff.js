'use strict';
// TIFF, with any number of pages: strips or tiles; 1, 2, 4, 8 or 16 bits; black-and-white, grey, palette, RGB and RGB with
// alpha; stored plain, with PackBits, LZW, Deflate or JPEG; with or without the horizontal predictor; either byte order.
// Written from the TIFF 6.0 specification and Adobe's notes on Deflate (Technical Note 2). Not read yet: BigTIFF, CMYK, Lab,
// floating-point samples, CCITT fax, and the old JPEG scheme; each says so. A colour profile is handed back with the
// numbers, untouched and unread beyond its first 20 bytes; the window's engine applies it (profile.js).
// Every number in the file is untrusted: counts and sizes are checked against the file and against the limits before any
// memory is taken, a compressed block can only grow to the size its place in the picture gives it, and nothing loops without
// moving forward. A page is only decoded when it is asked for.
(function (root) {
  const { PictureError, need, claim, pixels } = typeof module === 'object' && module.exports ? require('./raster.js') : root.Raster;
  const DAMAGED = 'This TIFF file is damaged.';
  const MAX_PAGES = 10001;               // one over the limit on frames, so that a file over it can be refused
  const MAX_VALUES = 1 << 20;
  const MAX_PROFILE = 4 << 20;           // a larger colour profile is not applied
  const MAX_BLOCK = 600e6;               // the most one strip or tile may unpack to (a whole 120-million-pixel picture of 8-bit colour fits)
  const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];     // bytes in each field type
  const NAMES = { 2: 'CCITT fax compression', 3: 'CCITT fax compression', 4: 'CCITT fax compression', 6: 'the old JPEG scheme', 34712: 'JPEG 2000', 34925: 'LZMA', 50000: 'Zstandard', 50001: 'WebP', 34661: 'JBIG' };
  const COLOURS = { 4: 'a transparency mask', 5: 'CMYK colours', 6: 'YCbCr colours without JPEG', 8: 'CIE Lab colours', 9: 'CIE Lab colours', 10: 'CIE Lab colours', 32803: 'a colour filter array (a camera’s raw data)', 34892: 'linear raw camera data' };
  // The most a compressed block can grow, so that a few bytes cannot claim a whole picture.
  const GROWTH = { 1: 1, 32773: 65, 5: 3000, 8: 1100, 32946: 1100 };

  const unsupported = (what) => new PictureError(`This TIFF uses ${what}, which RT Photos can’t open yet.`);

  /** The file's header, and the places where each of its pages' field lists start. */
  function open(b) {
    need(b.length >= 8, DAMAGED);
    const little = b[0] === 0x49 && b[1] === 0x49;
    need(little || (b[0] === 0x4d && b[1] === 0x4d), DAMAGED);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const magic = dv.getUint16(2, little);
    if (magic === 43) throw unsupported('the BigTIFF form');
    need(magic === 42, DAMAGED);

    /** { tag: {type, count, at} } for the field list at `start`, and where the next list is. */
    function list(start) {
      need(start >= 8 && start + 2 <= b.length, DAMAGED);
      const n = dv.getUint16(start, little);
      need(n > 0 && start + 2 + n * 12 + 4 <= b.length, DAMAGED);
      const tags = new Map();
      for (let i = 0; i < n; i += 1) {
        const e = start + 2 + i * 12;
        const type = dv.getUint16(e + 2, little);
        const count = dv.getUint32(e + 4, little);
        if (!SIZE[type]) continue;
        const bytes = SIZE[type] * count;
        const at = bytes <= 4 ? e + 8 : dv.getUint32(e + 8, little);
        tags.set(dv.getUint16(e, little), { type, count, at, bytes });
      }
      return { tags, next: dv.getUint32(start + 2 + n * 12, little) };
    }

    /** The numbers of a field (integers only): [] when it is not there. */
    function values(tags, tag) {
      const f = tags.get(tag);
      if (!f) return [];
      need(f.count <= MAX_VALUES && f.at + f.bytes <= b.length, DAMAGED);
      const out = new Array(f.count);
      for (let i = 0; i < f.count; i += 1) {
        const at = f.at + i * SIZE[f.type];
        if (f.type === 3) out[i] = dv.getUint16(at, little);
        else if (f.type === 4 || f.type === 13) out[i] = dv.getUint32(at, little);
        else if (f.type === 1 || f.type === 7) out[i] = b[at];
        else return [];                                    // not a whole number: treated as absent
      }
      return out;
    }

    // The pages: every list in the chain, except a transparency mask. A chain that comes back on itself ends there.
    const pages = [];
    const seen = new Set();
    for (let at = dv.getUint32(4, little); at && !seen.has(at) && pages.length < MAX_PAGES; ) {
      seen.add(at);
      let found;
      try { found = list(at); } catch (err) { if (!pages.length) throw err; break; }
      if (!((values(found.tags, 254)[0] || 0) & 4)) pages.push({ tags: found.tags });
      at = found.next;
    }
    need(pages.length > 0, DAMAGED);
    return { little, dv, pages, values };
  }

  /** The page's colour profile, if it is one that fits the picture: 'GRAY' for grey pictures, 'RGB ' for the rest. */
  function profile(b, tags, kind) {
    const f = tags.get(34675);
    if (!f || (f.type !== 1 && f.type !== 7) || f.bytes < 132 || f.bytes > MAX_PROFILE || f.at + f.bytes > b.length) return null;
    return String.fromCharCode(...b.subarray(f.at + 16, f.at + 20)) === kind ? b.slice(f.at, f.at + f.bytes) : null;
  }

  /** How many pages the file has. */
  const count = (b) => open(b).pages.length;

  // ---- unpacking one strip or tile ----

  function packbits(src, size) {
    const out = new Uint8Array(size);
    let o = 0;
    for (let i = 0; o < size && i < src.length;) {
      const n = src[i++] << 24 >> 24;                      // signed
      if (n >= 0) {
        const run = Math.min(n + 1, size - o, src.length - i);
        out.set(src.subarray(i, i + run), o);
        i += n + 1; o += run;
      } else if (n !== -128) {
        need(i < src.length, DAMAGED);
        const stop = Math.min(size, o + 1 - n);
        out.fill(src[i++], o, stop);
        o = stop;
      }
    }
    need(o === size, 'This TIFF file is damaged: a block ends early.');
    return out;
  }

  /** LZW as TIFF 6.0 has it: codes of 9 to 12 bits, high bit first, switching to wider codes one code early. */
  function lzw(src, size) {
    need(!(src.length > 1 && src[0] === 0 && (src[1] & 1)), 'This TIFF uses the old form of LZW, which RT Photos can’t open.');
    const out = new Uint8Array(size + 4100);               // room for the last string, which may run past the end
    const prefix = new Uint16Array(4096);
    const suffix = new Uint8Array(4096);
    const length = new Uint16Array(4096);
    const first = new Uint8Array(4096);
    for (let i = 0; i < 256; i += 1) { suffix[i] = i; length[i] = 1; first[i] = i; }
    let o = 0; let width = 9; let next = 258; let previous = -1;
    let bits = 0; let have = 0;
    for (let i = 0; o < size;) {
      while (have < width && i < src.length) { bits = ((bits << 8) | src[i++]) >>> 0; have += 8; }
      if (have < width) break;
      const code = (bits >>> (have - width)) & ((1 << width) - 1);
      have -= width;
      bits &= (1 << have) - 1;
      if (code === 257) break;
      if (code === 256) { width = 9; next = 258; previous = -1; continue; }
      let start;
      if (previous < 0) {
        need(code < 256, DAMAGED);
        out[o++] = code; previous = code;
        continue;
      }
      need(code <= next && !(code === next && next >= 4096), DAMAGED);
      const text = code < next ? code : previous;            // the unknown code is the last string and its own first byte
      const total = code < next ? length[code] : length[previous] + 1;
      start = o;
      for (let c = text, at = start + length[text] - 1; ; c = prefix[c]) { out[at--] = suffix[c]; if (length[c] === 1) break; }
      if (code === next) out[start + total - 1] = first[previous];
      o += total;
      if (next < 4096) {
        prefix[next] = previous; suffix[next] = out[start]; length[next] = length[previous] + 1; first[next] = first[previous];
        next += 1;
        if (next === (1 << width) - 1 && width < 12) width += 1;
      }
      previous = code;
    }
    need(o >= size, 'This TIFF file is damaged: a block ends early.');
    return out.subarray(0, size);
  }

  /** Deflate (the zlib kind), by the window's own decompressor, stopped at the size the block can have. */
  async function inflate(src, size) {
    const stream = new DecompressionStream('deflate');
    const writer = stream.writable.getWriter();
    writer.write(src).catch(() => {});
    writer.close().catch(() => {});
    const reader = stream.readable.getReader();
    const out = new Uint8Array(size);
    let n = 0;
    try {
      while (n < size) {
        const { done, value } = await reader.read();
        if (done) break;
        const take = Math.min(value.length, size - n);
        out.set(value.subarray(0, take), n);
        n += take;
      }
    } catch { throw new PictureError('This TIFF file is damaged: a block can’t be unpacked.'); } finally { reader.cancel().catch(() => {}); }
    need(n === size, 'This TIFF file is damaged: a block ends early.');
    return out;
  }

  /** The size a JPEG says it is. */
  function jpegSize(d) {
    for (let at = 2; at + 9 <= d.length;) {
      if (d[at] !== 0xff) { at += 1; continue; }
      const m = d[at + 1];
      if (m === 0xff) { at += 1; continue; }
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) { at += 2; continue; }
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { height: (d[at + 5] << 8) | d[at + 6], width: (d[at + 7] << 8) | d[at + 8] };
      at += 2 + ((d[at + 2] << 8) | d[at + 3]);
    }
    return null;
  }

  /** A JPEG strip or tile, by the window's own JPEG decoder, as { data } of red, green, blue, alpha. */
  async function jpeg(strip, tables, width, height) {
    need(strip.length > 4 && strip[0] === 0xff && strip[1] === 0xd8, DAMAGED);
    const size = jpegSize(strip);
    need(size && size.width === width && size.height === height, 'This TIFF file is damaged: a JPEG block is not the size its place gives it.');
    if (typeof createImageBitmap !== 'function') throw new PictureError('This TIFF holds JPEG pictures, which only the viewing window can read.');
    let parts = [strip];
    if (tables) {
      const end = tables[tables.length - 2] === 0xff && tables[tables.length - 1] === 0xd9 ? tables.length - 2 : tables.length;
      parts = [tables.subarray(0, end), strip.subarray(2)];
    }
    let bitmap;
    try { bitmap = await createImageBitmap(new Blob(parts, { type: 'image/jpeg' })); } catch { throw new PictureError('This TIFF file is damaged: a JPEG block can’t be decoded.'); }
    try {
      const c = document.createElement('canvas');
      c.width = width; c.height = height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(bitmap, 0, 0);
      const { data } = g.getImageData(0, 0, width, height);
      c.width = 0;
      return data;
    } finally { bitmap.close(); }
  }

  /** The picture of one page, as { width, height, rgba, orientation, page, pages }. */
  async function decode(b, { page = 0, maxPixels = 120e6 } = {}) {
    const file = open(b);
    need(Number.isInteger(page) && page >= 0 && page < file.pages.length, 'There is no such page in this TIFF.');
    const { little, dv, values } = file;
    const { tags } = file.pages[page];
    const many = (tag) => values(tags, tag);
    const one = (tag, fallback) => { const v = many(tag); return v.length ? v[0] : fallback; };

    const width = one(256); const height = one(257);
    claim(width, height, maxPixels, 'TIFF');
    const spp = one(277, 1);
    need(spp >= 1 && spp <= 16, DAMAGED);
    const bitsList = many(258);
    const bits = bitsList.length ? bitsList[0] : 1;
    if (bitsList.some((x) => x !== bits)) throw unsupported('different sizes for its colours');
    if (![1, 2, 4, 8, 16].includes(bits)) throw unsupported(`${bits}-bit samples`);
    if (many(339).some((x) => x !== 1)) throw unsupported('decimal or signed samples');
    const compression = one(259, 1);
    const isJpeg = compression === 7;
    if (!isJpeg && !(compression in GROWTH)) throw unsupported(NAMES[compression] || `compression number ${compression}`);
    const photometric = many(262).length ? one(262) : null;
    need(photometric !== null, DAMAGED);
    if (one(266, 1) !== 1) throw unsupported('a reversed bit order');
    const planar = one(284, 1);
    need(planar === 1 || planar === 2, DAMAGED);
    const predictor = one(317, 1);
    if (predictor !== 1 && predictor !== 2) throw unsupported('this form of prediction');
    if (predictor === 2 && bits !== 8 && bits !== 16) throw unsupported('prediction on these samples');
    const orientation = one(274, 1) >= 1 && one(274, 1) <= 8 ? one(274, 1) : 1;
    const extra = many(338);

    let colours;
    if (isJpeg) {
      need(bits === 8 && (spp === 1 || spp === 3) && [1, 2, 6].includes(photometric), DAMAGED);
      if (planar !== 1) throw unsupported('separate colour planes with JPEG');
    } else if (photometric === 0 || photometric === 1 || photometric === 3) colours = 1;
    else if (photometric === 2) colours = 3;
    else throw unsupported(COLOURS[photometric] || `colour type ${photometric}`);
    if (planar === 2 && (photometric !== 2 || isJpeg)) throw unsupported('separate colour planes in this form');
    let map = null;
    if (photometric === 3) {
      need(bits <= 8, DAMAGED);
      map = many(320);
      need(map.length === 3 << bits, DAMAGED);
    }
    if (!isJpeg) need(spp >= colours, DAMAGED);
    const alphaAt = !isJpeg && spp > colours && (extra[0] === 1 || extra[0] === 2) ? colours : -1;
    const premultiplied = extra[0] === 1;

    // Strips or tiles, and where each one is.
    const tiled = tags.has(322);
    let across; let down; let blockW; let blockH;
    if (tiled) {
      blockW = one(322); blockH = one(323);
      need(blockW > 0 && blockH > 0 && blockW <= 65535 && blockH <= 65535, DAMAGED);
      across = Math.ceil(width / blockW); down = Math.ceil(height / blockH);
    } else {
      blockW = width;
      blockH = Math.min(one(278, height) || height, height);
      across = 1; down = Math.ceil(height / blockH);
    }
    const planes = planar === 2 ? spp : 1;
    const perPlane = across * down;
    const offsets = many(tiled ? 324 : 273);
    const counts = many(tiled ? 325 : 279);
    need(offsets.length >= perPlane * planes, DAMAGED);
    const inBlock = planar === 2 ? 1 : spp;
    const rowBytes = Math.ceil((blockW * inBlock * bits) / 8);
    const sizes = [];                                        // what each block unpacks to
    let rawTotal = 0; let packedTotal = 0;
    for (let i = 0; i < perPlane * planes; i += 1) {
      const j = i % perPlane;
      const rows = tiled ? blockH : Math.min(blockH, height - j * blockH);
      const size = isJpeg ? 0 : rowBytes * rows;
      need(size <= MAX_BLOCK && (!isJpeg || blockW * rows <= 1e8), 'This TIFF holds a block too large to unpack at once.');
      const length = counts.length > i ? counts[i] : compression === 1 ? size : -1;
      need(length >= 0 && offsets[i] + length <= b.length && (compression !== 1 || length >= size), DAMAGED);
      sizes.push({ size, rows, length });
      rawTotal += size; packedTotal += length;
    }
    // A few bytes cannot be a whole picture: refused before the picture's memory is taken.
    if (!isJpeg) need(rawTotal <= GROWTH[compression] * packedTotal + 1024, 'This TIFF file is damaged: it is too short for its size.');
    const tables = isJpeg && tags.has(347) ? b.subarray(tags.get(347).at, tags.get(347).at + tags.get(347).count) : null;
    if (tables) need(tags.get(347).at + tags.get(347).count <= b.length, DAMAGED);

    const out = pixels(width, height);
    if (planar === 2) out.fill(255);
    // How a stored number becomes a number from 0 to 255.
    const levels = (1 << Math.min(bits, 8)) - 1;
    const lut = Uint8Array.from({ length: levels + 1 }, (_, v) => {
      const s = Math.round((v * 255) / levels);
      return photometric === 0 ? 255 - s : s;
    });

    for (let i = 0; i < perPlane * planes; i += 1) {
      const plane = Math.floor(i / perPlane);
      const j = i % perPlane;
      const x0 = (j % across) * blockW;
      const y0 = Math.floor(j / across) * blockH;
      const { size, rows, length } = sizes[i];
      const src = b.subarray(offsets[i], offsets[i] + length);
      const showW = Math.min(blockW, width - x0);
      const showH = Math.min(rows, height - y0);

      if (isJpeg) {
        const data = await jpeg(src, tables, blockW, rows);
        for (let y = 0; y < showH; y += 1) {
          for (let x = 0; x < showW; x += 1) {
            const from = (y * blockW + x) * 4;
            const o = ((y0 + y) * width + x0 + x) * 4;
            out[o] = data[from]; out[o + 1] = data[from + 1]; out[o + 2] = data[from + 2]; out[o + 3] = 255;
          }
        }
        continue;
      }

      let raw;
      if (compression === 1) raw = src.subarray(0, size);
      else if (compression === 32773) raw = packbits(src, size);
      else if (compression === 5) raw = lzw(src, size);
      else raw = await inflate(src, size);

      if (predictor === 2) {
        const per = inBlock;
        if (compression === 1) raw = raw.slice();            // never changes the file's own bytes
        const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
        for (let y = 0; y < rows; y += 1) {
          const row = y * rowBytes;
          if (bits === 8) for (let k = per; k < blockW * per; k += 1) raw[row + k] = (raw[row + k] + raw[row + k - per]) & 255;
          else for (let k = per; k < blockW * per; k += 1) v.setUint16(row + 2 * k, (v.getUint16(row + 2 * k, little) + v.getUint16(row + 2 * (k - per), little)) & 65535, little);
        }
      }

      // One stored sample: row `row`, number `k` in that row, as 0 to 255 before the lookup.
      const sample = bits === 8 ? (row, k) => raw[row + k]
        : bits === 16 ? (little ? (row, k) => raw[row + 2 * k + 1] : (row, k) => raw[row + 2 * k])
          : (row, k) => (raw[row + ((k * bits) >> 3)] >> (8 - bits - ((k * bits) & 7))) & levels;
      const mapped = (v) => lut[v];                         // 16-bit samples come here as their high byte
      const un = (c, a) => (premultiplied ? (a ? Math.min(255, Math.round((c * 255) / a)) : 0) : c);

      for (let y = 0; y < showH; y += 1) {
        const row = y * rowBytes;
        let o = ((y0 + y) * width + x0) * 4;
        for (let x = 0; x < showW; x += 1, o += 4) {
          if (planar === 2) {
            const v = sample(row, x);
            if (plane < 3) out[o + plane] = v;
            else if (alphaAt >= 0 && plane === 3) out[o + 3] = v;
          } else if (colours === 3) {
            const a = alphaAt >= 0 ? sample(row, x * spp + 3) : 255;
            out[o] = un(mapped(sample(row, x * spp)), a); out[o + 1] = un(mapped(sample(row, x * spp + 1)), a); out[o + 2] = un(mapped(sample(row, x * spp + 2)), a);
            out[o + 3] = a;
          } else if (map) {
            const v = sample(row, x * spp);
            const a = alphaAt >= 0 ? sample(row, x * spp + 1) : 255;
            out[o] = map[v] >> 8; out[o + 1] = map[(1 << bits) + v] >> 8; out[o + 2] = map[(2 << bits) + v] >> 8; out[o + 3] = a;
          } else {
            const a = alphaAt >= 0 ? sample(row, x * spp + 1) : 255;
            const g = un(mapped(sample(row, x * spp)), a);
            out[o] = out[o + 1] = out[o + 2] = g; out[o + 3] = a;
          }
        }
      }
    }
    const grey = photometric === 0 || photometric === 1;
    const icc = profile(b, tags, grey ? 'GRAY' : 'RGB ');
    return { width, height, rgba: out, orientation, page, pages: file.pages.length, ...(icc && { icc, grey }) };
  }

  const api = { decode, count, PictureError };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Tiff = api;
}(this));
