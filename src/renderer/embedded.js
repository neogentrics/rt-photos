'use strict';
// Files that carry a ready-made picture inside them: a camera's RAW file (the JPEG preview it stored), Krita and OpenRaster
// (the flattened picture), Sketch and Procreate (the preview they save) and Mac icons (their PNG). That picture is taken out
// and shown; nothing is developed or drawn again. Written from the published layouts; every offset comes from the file.
(function (root) {
  const node = typeof module === 'object' && module.exports;
  const { PictureError, need } = node ? require('./raster.js') : root.Raster;

  const MOST = 256 * 1048576;                // the largest picture taken out of a package
  const KINDS = new Set(['raw', 'ora', 'kra', 'sketch', 'procreate', 'icns']);
  const WANTED = {
    ora: ['mergedimage.png', 'Thumbnails/thumbnail.png'], kra: ['mergedimage.png', 'preview.png'],
    sketch: ['previews/preview.png'], procreate: ['QuickLook/Thumbnail.png'],
  };
  const text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
  const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const isPng = (b, at = 0) => b.length >= at + 24 && text(b, at, 4) === '\x89PNG';

  /** The ordinary JPEG starting at `from`, or null. Lossless data (a camera's sensor data) is not a picture. */
  function jpegAt(b, from, state) {
    let at = from + 2;
    let width = 0; let height = 0; let exif = false;
    while (at + 4 <= b.length) {
      if (b[at] !== 0xff) return null;
      const marker = b[at + 1];
      if (marker === 0xff) { at += 1; continue; }
      const length = (b[at + 2] << 8) | b[at + 3];
      if (marker === 0xd9 || length < 2 || at + 2 + length > b.length) return null;
      if (marker >= 0xc0 && marker <= 0xc2 && length >= 7) {
        height = (b[at + 5] << 8) | b[at + 6];
        width = (b[at + 7] << 8) | b[at + 8];
      } else if (marker >= 0xc3 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xcc) return null;
      else if (marker === 0xe1 && text(b, at + 4, 4) === 'Exif') exif = true;
      at += 2 + length;
      if (marker !== 0xda) continue;
      if (!width || !height) return null;
      // The packed data runs to the next marker that is not a stuffed zero or a restart.
      for (;;) {
        at = b.indexOf(0xff, at);
        if (at < 0 || at + 1 >= b.length) { state.noEnd = true; return null; }
        const next = b[at + 1];
        if (next === 0xd9) return { from, end: at + 2, width, height, exif };
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) at += 2;
        else if (next === 0xff) at += 1;
        else break;                            // another part (a progressive JPEG), read above
      }
    }
    return null;
  }

  /** The largest ordinary JPEG anywhere in the file: every maker keeps the preview in a different place. */
  function largestJpeg(b) {
    let best = null;
    const state = {};
    let tries = 0;
    for (let at = b.indexOf(0xff); at >= 0 && at + 3 < b.length && !state.noEnd && tries < 2000; at = b.indexOf(0xff, at + 1)) {
      if (b[at + 1] !== 0xd8 || b[at + 2] !== 0xff) continue;
      tries += 1;
      const found = jpegAt(b, at, state);
      if (!found) continue;
      if (!best || found.width * found.height > best.width * best.height) best = found;
      at = found.end - 1;
    }
    return best;
  }

  /** The way-up number (tag 274) in the first list of a TIFF block, or 1. */
  function orientationIn(b) {
    if (b.length < 8 || !((b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4d && b[1] === 0x4d))) return 1;
    const little = b[0] === 0x49;
    const v = view(b);
    const at = v.getUint32(4, little);
    if (at + 2 > b.length) return 1;
    const n = v.getUint16(at, little);
    for (let i = 0, e = at + 2; i < n && e + 12 <= b.length; i += 1, e += 12) {
      if (v.getUint16(e, little) !== 274) continue;
      const o = v.getUint16(e + 8, little);
      return o >= 1 && o <= 8 ? o : 1;
    }
    return 1;
  }

  /** A Canon CR3 keeps the same list in a box named CMT1. */
  function cr3Orientation(b) {
    const head = b.subarray(0, 1048576);
    for (let at = head.indexOf(0x43); at >= 0 && at + 12 < head.length; at = head.indexOf(0x43, at + 1)) {
      if (text(head, at, 4) === 'CMT1') return orientationIn(head.subarray(at + 4));
    }
    return 1;
  }

  /** The JPEG with a few bytes added saying which way up it goes, for a preview that doesn't say. */
  function turned(jpeg, orientation) {
    const note = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0];
    const out = new Uint8Array(jpeg.length + note.length);
    out.set(jpeg.subarray(0, 2), 0);
    out.set(note, 2);
    out.set(jpeg.subarray(2), 2 + note.length);
    return out;
  }

  function raw(b) {
    const found = largestJpeg(b);
    need(found, 'This camera file carries no preview RT Photos can read. It shows only the camera’s stored preview for now.');
    const jpeg = b.subarray(found.from, found.end);
    const orientation = found.exif ? 1 : text(b, 4, 8) === 'ftypcrx ' ? cr3Orientation(b) : orientationIn(b);
    return { bytes: orientation > 1 ? turned(jpeg, orientation) : jpeg, mime: 'image/jpeg' };
  }

  /** The list at the end of a zip: name → where the file is and how it is packed. */
  function zipList(b) {
    let end = b.length - 22;
    const low = Math.max(0, b.length - 65557);
    while (end >= low && !(b[end] === 0x50 && b[end + 1] === 0x4b && b[end + 2] === 5 && b[end + 3] === 6)) end -= 1;
    const found = new Map();
    if (end < low) return found;
    const v = view(b);
    const count = v.getUint16(end + 10, true);
    let at = v.getUint32(end + 16, true);
    for (let i = 0; i < count && at + 46 <= b.length && v.getUint32(at, true) === 0x02014b50; i += 1) {
      const name = v.getUint16(at + 28, true);
      if (at + 46 + name > b.length) break;
      found.set(text(b, at + 46, Math.min(name, 200)), {
        method: v.getUint16(at + 10, true), packed: v.getUint32(at + 20, true), size: v.getUint32(at + 24, true), at: v.getUint32(at + 42, true),
      });
      at += 46 + name + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    }
    return found;
  }

  /** Which kind of picture a zip is, from the files in it; null for any other zip. */
  function zipKind(b) {
    if (b.length > 54 && text(b, 30, 8) === 'mimetype') {
      if (text(b, 38, 16) === 'image/openraster') return 'ora';
      if (text(b, 38, 19) === 'application/x-krita') return 'kra';
    }
    const list = zipList(b);
    if (list.has('document.json') && list.has('previews/preview.png')) return 'sketch';
    if (list.has('Document.archive') && list.has('QuickLook/Thumbnail.png')) return 'procreate';
    return null;
  }

  async function zipPicture(b, format) {
    const damaged = 'This file is damaged: the picture inside it can’t be read.';
    const list = zipList(b);
    const entry = WANTED[format].map((name) => list.get(name)).find(Boolean);
    need(entry, 'This file was saved without a flattened picture, so there is nothing to show.');
    need(entry.size <= MOST && entry.at + 30 <= b.length, damaged);
    const v = view(b);
    const from = entry.at + 30 + v.getUint16(entry.at + 26, true) + v.getUint16(entry.at + 28, true);
    need(from + entry.packed <= b.length, damaged);
    const packed = b.subarray(from, from + entry.packed);
    need(entry.method === 0 || entry.method === 8, damaged);
    const { inflate } = node ? require('./raster.js') : root.Raster;
    const out = entry.method === 0 ? packed : await inflate(packed, entry.size, 'deflate-raw').catch(() => { throw new PictureError(damaged); });
    need(isPng(out), damaged);
    return { bytes: out, mime: 'image/png' };
  }

  function icns(b) {
    let best = null;
    const v = view(b);
    for (let at = 8, i = 0; at + 8 <= b.length && i < 200; i += 1) {
      const length = v.getUint32(at + 4);
      if (length < 8 || at + length > b.length) break;
      if (isPng(b, at + 8) && length >= 32) {
        const side = v.getUint32(at + 24) * v.getUint32(at + 28);
        if (!best || side > best.side) best = { side, bytes: b.subarray(at + 8, at + length) };
      }
      at += length;
    }
    need(best, 'This icon file holds only the old kinds of icon, which RT Photos can’t show yet.');
    return { bytes: best.bytes, mime: 'image/png' };
  }

  /** The picture inside a file of one of these kinds: { bytes, mime }. */
  async function open(b, format) {
    if (format === 'raw') return raw(b);
    if (format === 'icns') return icns(b);
    return zipPicture(b, format);
  }

  const api = { open, zipKind, largestJpeg, orientationIn, KINDS };
  if (node) module.exports = api;
  else root.Embedded = api;
}(this));
