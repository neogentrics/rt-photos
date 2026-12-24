'use strict';
// Photoshop PSD and PSB: the flattened picture Photoshop keeps at the end of the file, read from Adobe's published file
// format specification. Layers are not opened. 8 and 16 bits; RGB, grey, duotone (as grey), palette and CMYK.
(function (root) {
  const { PictureError, need, claim, pixels } = typeof module === 'object' && module.exports ? require('./raster.js') : root.Raster;
  const DAMAGED = 'This Photoshop file is damaged.';

  function decode(b, { maxPixels = 120e6 } = {}) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    need(b.length >= 30 && v.getUint32(0) === 0x38425053, DAMAGED);
    const version = v.getUint16(4);
    need(version === 1 || version === 2, DAMAGED);
    const channels = v.getUint16(12);
    const height = v.getUint32(14);
    const width = v.getUint32(18);
    const depth = v.getUint16(22);
    const mode = v.getUint16(24);
    need(channels >= 1 && channels <= 56, DAMAGED);
    need(depth === 8 || depth === 16, 'This Photoshop file uses 1-bit or 32-bit colour, which RT Photos can’t show yet.');
    need([1, 2, 3, 4, 8].includes(mode), 'This Photoshop file uses Lab or multichannel colour, which RT Photos can’t show yet.');
    claim(width, height, maxPixels, 'Photoshop');

    let at = 26;
    const u32 = () => { need(at + 4 <= b.length, DAMAGED); const n = v.getUint32(at); at += 4; return n; };
    const long = () => (version === 2 ? u32() * 4294967296 + u32() : u32());
    const colours = u32();
    const paletteAt = at;
    at += colours;
    need(mode !== 2 || colours >= 768, DAMAGED);

    const resources = u32();
    const after = at + resources;
    need(after <= b.length, DAMAGED);
    let icc = null;
    let clear = -1;
    while (at + 12 <= after && v.getUint32(at) === 0x3842494d) {
      const id = v.getUint16(at + 4);
      const name = (b[at + 6] + 2) & ~1;
      at += 6 + name;
      const size = u32();
      need(at + size <= after, DAMAGED);
      if (id === 1039) icc = b.subarray(at, at + size);
      if (id === 1047 && size >= 2) clear = v.getUint16(at);
      need(!(id === 1057 && size >= 5 && b[at + 4] === 0), 'This Photoshop file was saved without a flattened picture (turn on “Maximize compatibility” when saving).');
      at += size + (size & 1);
    }
    at = after;

    // A negative number of layers says the first extra channel is the see-through part of the flattened picture.
    let seeThrough = false;
    const layers = long();
    const data = at + layers;
    need(data + 2 <= b.length, DAMAGED);
    if (layers >= (version === 2 ? 10 : 6)) {
      const info = long();
      if (info >= 2 && at + 2 <= data) seeThrough = v.getInt16(at) < 0;
    }
    at = data;

    const packing = v.getUint16(at);
    at += 2;
    need(packing === 0 || packing === 1, 'This Photoshop file packs its flattened picture in a way RT Photos can’t read yet.');
    const inks = mode === 3 ? 3 : mode === 4 ? 4 : 1;
    need(channels >= inks, DAMAGED);
    const wanted = inks + (seeThrough && channels > inks ? 1 : 0);
    const bytes = depth / 8;
    const row = width * bytes;

    let counts = null;
    if (packing === 1) {
      const size = version === 2 ? 4 : 2;
      need(at + channels * height * size <= b.length, DAMAGED);
      counts = { at, size };
      at += channels * height * size;
    } else need(at + row * height * wanted <= b.length, DAMAGED);
    // A few bytes can stand for many, but not for more than 64 each.
    need(row * height * wanted <= (b.length - at + 1) * 64, 'This Photoshop file is damaged: it is too short for its size.');

    const out = pixels(width, height);
    const planes = [];
    const line = new Uint8Array(row);
    let count = 0;
    for (let c = 0; c < wanted; c += 1) {
      let plane;
      try { plane = new Uint8Array(width * height); } catch { throw new PictureError('There isn’t enough memory to show this picture.'); }
      for (let y = 0; y < height; y += 1) {
        let source = line;
        if (counts) {
          const length = counts.size === 4 ? v.getUint32(counts.at + count * 4) : v.getUint16(counts.at + count * 2);
          count += 1;
          const end = at + length;
          need(end <= b.length, DAMAGED);
          let o = 0;
          while (at < end && o < row) {
            const n = b[at++];
            if (n < 128) {
              need(at + n + 1 <= end && o + n + 1 <= row, DAMAGED);
              line.set(b.subarray(at, at + n + 1), o);
              at += n + 1; o += n + 1;
            } else if (n > 128) {
              need(at < end && o + 257 - n <= row, DAMAGED);
              line.fill(b[at++], o, o + 257 - n);
              o += 257 - n;
            }
          }
          need(o === row, DAMAGED);
          at = end;
        } else {
          source = b.subarray(at, at + row);
          at += row;
        }
        for (let x = 0; x < width; x += 1) plane[y * width + x] = source[x * bytes];
      }
      planes.push(plane);
    }

    const [p0, p1, p2, p3] = planes;
    const alpha = wanted > inks ? planes[inks] : null;
    for (let i = 0, o = 0; i < width * height; i += 1, o += 4) {
      let r; let g; let bl; let a = 255;
      if (mode === 3) { r = p0[i]; g = p1[i]; bl = p2[i]; }
      else if (mode === 4) { r = (p0[i] * p3[i]) / 255; g = (p1[i] * p3[i]) / 255; bl = (p2[i] * p3[i]) / 255; }      // kept inverted: 255 is no ink
      else if (mode === 2) { const n = p0[i]; r = b[paletteAt + n]; g = b[paletteAt + 256 + n]; bl = b[paletteAt + 512 + n]; if (n === clear) a = 0; }
      else { r = p0[i]; g = r; bl = r; }
      if (alpha) {
        a = alpha[i];
        // Photoshop keeps see-through colours mixed with white: taken out again.
        if (a > 0 && a < 255) { r = ((r - 255 + a) * 255) / a; g = ((g - 255 + a) * 255) / a; bl = ((bl - 255 + a) * 255) / a; }
      }
      out[o] = r; out[o + 1] = g; out[o + 2] = bl; out[o + 3] = a;
    }
    const grey = mode === 1;
    const space = icc && icc.length >= 132 && icc.length <= 4 * 1048576 ? String.fromCharCode(...icc.subarray(16, 20)) : '';
    const fits = (mode === 3 && space === 'RGB ') || (grey && space === 'GRAY');
    return { width, height, rgba: out, orientation: 1, icc: fits ? icc.slice() : null, grey };
  }

  const api = { decode, PictureError };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Psd = api;
}(this));
