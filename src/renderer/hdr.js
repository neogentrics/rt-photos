'use strict';
// Radiance HDR (.hdr) and OpenEXR (.exr): pictures with more light in them than a screen can show, brought into the
// screen's range (see Raster.shade). Read from the published descriptions of both formats; no outside code.
// EXR: one-part scanline files, unpacked, RLE or ZIP. Not yet, and said so: tiled, deep, multi-part, PIZ and the lossy kinds.
(function (root) {
  const node = typeof module === 'object' && module.exports;
  const { PictureError, need, claim, pixels, shade, inflate } = node ? require('./raster.js') : root.Raster;

  const RADIANCE = 'This HDR file is damaged.';
  function hdr(b, { maxPixels = 120e6 } = {}) {
    let at = 0;
    const line = () => {
      const end = b.indexOf(10, at);
      need(end >= 0 && end - at < 2048, RADIANCE);
      const found = String.fromCharCode(...b.subarray(at, end));
      at = end + 1;
      return found;
    };
    need(line().startsWith('#?'), RADIANCE);
    for (let i = 0, l = line(); l !== ''; i += 1, l = line()) {
      need(i < 1000, RADIANCE);
      need(!l.startsWith('FORMAT=') || l === 'FORMAT=32-bit_rle_rgbe', 'This HDR file holds XYZ colour, which RT Photos can’t show yet.');
    }
    const size = /^([-+])Y (\d+) \+X (\d+)$/.exec(line());
    need(size, 'This HDR file is stored turned or mirrored, which RT Photos can’t show yet.');
    const height = Number(size[2]);
    const width = Number(size[3]);
    claim(width, height, maxPixels, 'HDR');
    // Every row of a file takes at least eight bytes: a few bytes can't claim a tall picture.
    need(height * 8 <= b.length - at, 'This HDR file is damaged: it is too short for its size.');
    const out = pixels(width, height);
    const row = new Uint8Array(width * 4);
    for (let y = 0; y < height; y += 1) {
      need(at + 4 <= b.length, RADIANCE);
      if (width >= 8 && width < 32768 && b[at] === 2 && b[at + 1] === 2 && ((b[at + 2] << 8) | b[at + 3]) === width) {
        at += 4;
        for (let c = 0; c < 4; c += 1) {
          for (let x = 0; x < width;) {
            need(at + 2 <= b.length, RADIANCE);
            let n = b[at++];
            if (n > 128) {
              n -= 128;
              need(x + n <= width, RADIANCE);
              const value = b[at++];
              for (; n; n -= 1, x += 1) row[x * 4 + c] = value;
            } else {
              need(n > 0 && x + n <= width && at + n <= b.length, RADIANCE);
              for (; n; n -= 1, x += 1) row[x * 4 + c] = b[at++];
            }
          }
        }
      } else {
        for (let x = 0, shift = 0; x < width;) {
          need(at + 4 <= b.length, RADIANCE);
          if (b[at] === 1 && b[at + 1] === 1 && b[at + 2] === 1) {       // the old way of saying "the last pixel again"
            let n = b[at + 3] << shift;
            need(x > 0 && shift <= 24 && x + n <= width, RADIANCE);
            for (; n > 0; n -= 1, x += 1) row.copyWithin(x * 4, x * 4 - 4, x * 4);
            shift += 8;
          } else {
            row.set(b.subarray(at, at + 4), x * 4);
            x += 1;
            shift = 0;
          }
          at += 4;
        }
      }
      const to = (size[1] === '-' ? y : height - 1 - y) * width * 4;
      for (let x = 0; x < width; x += 1) {
        const e = row[x * 4 + 3];
        const f = e ? 2 ** (e - 136) : 0;
        for (let c = 0; c < 3; c += 1) out[to + x * 4 + c] = shade(e ? (row[x * 4 + c] + 0.5) * f : 0);
        out[to + x * 4 + 3] = 255;
      }
    }
    return { width, height, rgba: out, orientation: 1 };
  }

  const DAMAGED = 'This EXR file is damaged.';
  const half = (n) => {
    const e = (n >> 10) & 31;
    const m = n & 1023;
    const x = e === 0 ? m * 2 ** -24 : e === 31 ? (m ? NaN : Infinity) : (1 + m / 1024) * 2 ** (e - 15);
    return n & 0x8000 ? -x : x;
  };

  /** RLE as EXR uses it: a signed count, then either one byte repeated or that many bytes as they are. */
  function unrle(from, size) {
    const out = new Uint8Array(size);
    let at = 0; let o = 0;
    while (at < from.length) {
      const n = (from[at++] << 24) >> 24;
      if (n < 0) {
        need(at - n <= from.length && o - n <= size, DAMAGED);
        out.set(from.subarray(at, at - n), o);
        at -= n; o -= n;
      } else {
        need(at < from.length && o + n + 1 <= size, DAMAGED);
        out.fill(from[at++], o, o + n + 1);
        o += n + 1;
      }
    }
    need(o === size, DAMAGED);
    return out;
  }

  /** Both packings store differences, with the odd and even bytes apart: put back. */
  function undo(t) {
    for (let i = 1; i < t.length; i += 1) t[i] = (t[i - 1] + t[i] - 128) & 255;
    const out = new Uint8Array(t.length);
    const second = (t.length + 1) >> 1;
    for (let i = 0; i < t.length; i += 1) out[i] = t[(i >> 1) + (i & 1 ? second : 0)];
    return out;
  }

  async function exr(b, { maxPixels = 120e6 } = {}) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    need(b.length > 12 && v.getUint32(0, true) === 20000630, DAMAGED);
    const flags = v.getUint32(4, true);
    need((flags & 0xff) === 2 && !(flags & 0x1a00), 'This EXR file is tiled, deep or in several parts, which RT Photos can’t show yet.');
    let at = 8;
    const word = () => {
      const end = b.indexOf(0, at);
      need(end >= 0 && end - at < 256, DAMAGED);
      const found = String.fromCharCode(...b.subarray(at, end));
      at = end + 1;
      return found;
    };
    const channels = [];
    let packing = -1;
    let box = null;
    for (let i = 0, name = word(); name; i += 1, name = word()) {
      need(i < 1000, DAMAGED);
      word();
      need(at + 4 <= b.length, DAMAGED);
      const length = v.getUint32(at, true);
      at += 4;
      const next = at + length;
      need(next <= b.length, DAMAGED);
      if (name === 'compression') packing = b[at];
      if (name === 'dataWindow' && length >= 16) box = [0, 4, 8, 12].map((n) => v.getInt32(at + n, true));
      if (name === 'channels') {
        while (at < next && b[at]) {
          const channel = word();
          need(at + 16 <= next && channels.length < 64, DAMAGED);
          const type = v.getUint32(at, true);
          need(type <= 2, DAMAGED);
          need(v.getUint32(at + 8, true) === 1 && v.getUint32(at + 12, true) === 1, 'This EXR file stores some colours at a lower resolution, which RT Photos can’t show yet.');
          channels.push({ name: channel, type, bytes: type === 1 ? 2 : 4 });
          at += 16;
        }
      }
      at = next;
    }
    need(box && channels.length && packing >= 0, DAMAGED);
    need(packing <= 3, 'This EXR file is packed with PIZ or a lossy method, which RT Photos can’t read yet.');
    const width = box[2] - box[0] + 1;
    const height = box[3] - box[1] + 1;
    claim(width, height, maxPixels, 'EXR');
    const find = (letter) => channels.find((c) => c.name === letter) || channels.find((c) => c.name.endsWith(`.${letter}`));
    const red = find('R') || find('Y');
    need(red, 'This EXR file holds no colour or brightness channel RT Photos knows.');
    const picks = [red, find('G') || red, find('B') || red, find('A')];
    let offset = 0;
    for (const c of channels) { c.at = offset; offset += c.bytes * width; }
    const rowBytes = offset;
    const lines = packing === 3 ? 16 : 1;
    const chunks = Math.ceil(height / lines);
    need(at + chunks * 8 <= b.length, DAMAGED);
    // Deflate can't pack more than about 1032 to 1, nor RLE more than 64 to 1.
    need(rowBytes * height <= b.length * 1032, 'This EXR file is damaged: it is too short for its size.');
    need(rowBytes <= 64 * 1048576, DAMAGED);
    const out = pixels(width, height);
    for (let n = 0; n < chunks; n += 1) {
      const where = Number(v.getBigUint64(at + n * 8, true));
      need(where + 8 <= b.length, DAMAGED);
      const top = v.getInt32(where, true) - box[1];
      const length = v.getUint32(where + 4, true);
      need(top >= 0 && top < height && where + 8 + length <= b.length, DAMAGED);
      const rows = Math.min(lines, height - top);
      const size = rows * rowBytes;
      let data = b.subarray(where + 8, where + 8 + length);
      if (length !== size) {                  // a part that didn't shrink is stored as it is
        need(packing !== 0, DAMAGED);
        const unpacked = packing === 1 ? unrle(data, size) : await inflate(data, size, 'deflate').catch(() => { throw new PictureError(DAMAGED); });
        need(unpacked.length === size, DAMAGED);
        data = undo(unpacked);
      }
      const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
      for (let y = 0; y < rows; y += 1) {
        const value = (c, x) => {
          const p = y * rowBytes + c.at + x * c.bytes;
          return c.type === 1 ? half(d.getUint16(p, true)) : c.type === 2 ? d.getFloat32(p, true) : d.getUint32(p, true);
        };
        for (let x = 0; x < width; x += 1) {
          const o = ((top + y) * width + x) * 4;
          const a = picks[3] ? Math.min(1, Math.max(0, value(picks[3], x) || 0)) : 1;
          // Colours in an EXR are already multiplied by how solid the pixel is.
          for (let c = 0; c < 3; c += 1) out[o + c] = shade(a > 0 ? value(picks[c], x) / a : 0);
          out[o + 3] = Math.round(a * 255);
        }
      }
    }
    return { width, height, rgba: out, orientation: 1 };
  }

  const api = { hdr, exr, PictureError };
  if (node) module.exports = api;
  else root.Hdr = api;
}(this));
