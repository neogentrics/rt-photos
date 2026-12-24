'use strict';
// DDS, the picture files games use: the largest image in the file, in the DXT1 to DXT5 (BC1 to BC3), BC4 and BC5 packings
// or plain colour. Read from Microsoft's published layout; no outside code. BC6H and BC7 are not read yet.
(function (root) {
  const { PictureError, need, claim, pixels } = typeof module === 'object' && module.exports ? require('./raster.js') : root.Raster;
  const DAMAGED = 'This DDS file is damaged.';
  const NOT_YET = 'This DDS file uses a packing RT Photos can’t read yet.';
  const FOURCC = { DXT1: 'bc1', DXT2: 'bc2', DXT3: 'bc2', DXT4: 'bc3', DXT5: 'bc3', ATI1: 'bc4', BC4U: 'bc4', ATI2: 'bc5', BC5U: 'bc5' };
  // The numbers of the newer header (DXGI), for the same packings.
  const DXGI = { 71: 'bc1', 72: 'bc1', 74: 'bc2', 75: 'bc2', 77: 'bc3', 78: 'bc3', 80: 'bc4', 83: 'bc5', 28: 'rgba', 29: 'rgba', 87: 'bgra', 88: 'bgrx', 91: 'bgra', 93: 'bgrx' };
  const PLAIN = { rgba: [32, 0xff, 0xff00, 0xff0000, 0xff000000], bgra: [32, 0xff0000, 0xff00, 0xff, 0xff000000], bgrx: [32, 0xff0000, 0xff00, 0xff, 0] };

  const wide = (n) => [((n >> 11) * 527 + 23) >> 6, (((n >> 5) & 63) * 259 + 33) >> 6, ((n & 31) * 527 + 23) >> 6];

  /** The 4×4 colours of a BC1 block into `block` (16 pixels of 4 numbers). */
  function colour(b, at, block, always4) {
    const c0 = b[at] | (b[at + 1] << 8);
    const c1 = b[at + 2] | (b[at + 3] << 8);
    const a = wide(c0); const z = wide(c1);
    const four = always4 || c0 > c1;
    const table = [[...a, 255], [...z, 255],
      four ? [...a.map((v, i) => ((2 * v + z[i]) / 3) | 0), 255] : [...a.map((v, i) => (v + z[i]) >> 1), 255],
      four ? [...a.map((v, i) => ((v + 2 * z[i]) / 3) | 0), 255] : [0, 0, 0, 0]];
    for (let i = 0; i < 16; i += 1) block.set(table[(b[at + 4 + (i >> 2)] >> ((i & 3) * 2)) & 3], i * 4);
  }

  /** The 16 values of a BC4-style block into channel `c` of `block`. */
  function ramp(b, at, block, c) {
    const a = b[at]; const z = b[at + 1];
    const table = [a, z];
    if (a > z) for (let i = 1; i < 7; i += 1) table.push((((7 - i) * a + i * z) / 7) | 0);
    else { for (let i = 1; i < 5; i += 1) table.push((((5 - i) * a + i * z) / 5) | 0); table.push(0, 255); }
    let bits = 0; let have = 0; let p = at + 2;
    for (let i = 0; i < 16; i += 1) {
      if (have < 3) { bits |= b[p++] << have; have += 8; }
      block[i * 4 + c] = table[bits & 7];
      bits >>= 3; have -= 3;
    }
  }

  function decode(b, { maxPixels = 120e6 } = {}) {
    need(b.length >= 128, DAMAGED);
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    need(v.getUint32(0, true) === 0x20534444 && v.getUint32(4, true) === 124, DAMAGED);
    const height = v.getUint32(12, true);
    const width = v.getUint32(16, true);
    claim(width, height, maxPixels, 'DDS');
    const flags = v.getUint32(80, true);
    let data = 128;
    let kind = null;
    let masks = null;
    if (flags & 4) {
      const code = String.fromCharCode(...b.subarray(84, 88));
      if (code === 'DX10') {
        need(b.length >= 148, DAMAGED);
        kind = DXGI[v.getUint32(128, true)];
        data = 148;
      } else kind = FOURCC[code];
      need(kind, NOT_YET);
      if (PLAIN[kind]) { masks = PLAIN[kind]; kind = null; }
    } else {
      masks = [v.getUint32(88, true), v.getUint32(92, true), v.getUint32(96, true), v.getUint32(100, true), flags & 1 ? v.getUint32(104, true) : 0];
      need([8, 16, 24, 32].includes(masks[0]) && (flags & (0x40 | 0x20000)), NOT_YET);
      if (flags & 0x20000) masks = [masks[0], masks[1], masks[1], masks[1], masks[4]];      // brightness only
    }

    if (kind) {
      const size = kind === 'bc1' || kind === 'bc4' ? 8 : 16;
      need(data + Math.ceil(width / 4) * Math.ceil(height / 4) * size <= b.length, 'This DDS file is damaged: it is too short for its size.');
      const out = pixels(width, height);
      const block = new Uint8Array(64);
      for (let y = 0; y < height; y += 4) {
        for (let x = 0; x < width; x += 4, data += size) {
          if (kind === 'bc1') colour(b, data, block, false);
          else if (kind === 'bc2') {
            colour(b, data + 8, block, true);
            for (let i = 0; i < 16; i += 1) block[i * 4 + 3] = ((b[data + (i >> 1)] >> ((i & 1) * 4)) & 15) * 17;
          } else if (kind === 'bc3') { colour(b, data + 8, block, true); ramp(b, data, block, 3); }
          else if (kind === 'bc4') { ramp(b, data, block, 0); for (let i = 0; i < 16; i += 1) block.set([block[i * 4], block[i * 4], 255], i * 4 + 1); }
          else { for (let i = 0; i < 16; i += 1) block.set([0, 0, 0, 255], i * 4); ramp(b, data, block, 0); ramp(b, data + 8, block, 1); }
          const across = Math.min(4, width - x) * 4;
          for (let row = 0; row < 4 && y + row < height; row += 1) out.set(block.subarray(row * 16, row * 16 + across), ((y + row) * width + x) * 4);
        }
      }
      return { width, height, rgba: out, orientation: 1 };
    }

    const [bits, ...parts] = masks;
    const step = bits / 8;
    const pitch = width * step;
    need(data + pitch * height <= b.length, 'This DDS file is damaged: it is too short for its size.');
    const read = parts.map((mask) => {
      if (!mask) return null;
      let shift = 0;
      while (!((mask >>> shift) & 1)) shift += 1;
      const max = mask >>> shift;
      return (n) => Math.round((((n & mask) >>> shift) * 255) / max);
    });
    const out = pixels(width, height);
    for (let i = 0, o = 0; i < width * height; i += 1, o += 4) {
      const at = data + i * step;
      let n = 0;
      for (let k = step - 1; k >= 0; k -= 1) n = n * 256 + b[at + k];
      for (let c = 0; c < 4; c += 1) out[o + c] = read[c] ? read[c](n) : c === 3 ? 255 : 0;
    }
    return { width, height, rgba: out, orientation: 1 };
  }

  const api = { decode, PictureError };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Dds = api;
}(this));
