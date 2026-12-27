'use strict';
// A copy of a JPEG, PNG or WebP file without its hidden information. The picture itself is copied byte for byte, never
// re-saved. Only what is needed to show it the same stays: the colour profile and which way up it is.

const bad = () => new Error('This file is damaged, so a clean copy can’t be made of it.');
const starts = (b, text) => b.length >= text.length && b.toString('latin1', 0, text.length) === text;

/** The way-up number and whether a location is recorded, from Exif's TIFF block. */
function readExif(t) {
  const found = { orientation: 1, location: false };
  if (t.length < 8) return found;
  const little = t[0] === 0x49;
  const u16 = (at) => (little ? t.readUInt16LE(at) : t.readUInt16BE(at));
  const u32 = (at) => (little ? t.readUInt32LE(at) : t.readUInt32BE(at));
  const ifd = u32(4);
  if (ifd + 2 > t.length) return found;
  for (let i = 0, at = ifd + 2; i < u16(ifd) && at + 12 <= t.length; i += 1, at += 12) {
    const tag = u16(at);
    if (tag === 0x0112 && u16(at + 8) >= 1 && u16(at + 8) <= 8) found.orientation = u16(at + 8);
    if (tag === 0x8825) found.location = true;
  }
  return found;
}

/** An Exif block that says which way up the picture is, and nothing else. */
const wayUp = (orientation) => Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);

function exifRemoved(removed, exif) {
  removed.add('camera details and dates');
  if (exif.location) removed.add('location');
}

function jpeg(b) {
  const keep = [];
  const removed = new Set();
  let orientation = 1;
  let at = 2;
  let ended = false;
  while (at + 2 <= b.length) {
    if (b[at] !== 0xff) throw bad();
    const marker = b[at + 1];
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0xd9) { at += 2; ended = true; break; }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { keep.push(b.subarray(at, at + 2)); at += 2; continue; }
    if (at + 4 > b.length) throw bad();
    const length = b.readUInt16BE(at + 2);
    let end = at + 2 + length;
    if (length < 2 || end > b.length) throw bad();
    const whole = b.subarray(at, end);
    const data = b.subarray(at + 4, end);
    if (marker === 0xda) {
      // The picture's own data runs to the next real marker.
      while (end + 1 < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && b[end + 1] !== 0xff && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))) end += 1;
      if (end + 1 >= b.length) end = b.length;
      keep.push(b.subarray(at, end));
    } else if (marker === 0xfe) removed.add('comments');
    else if (marker < 0xe0 || marker > 0xef) keep.push(whole);
    else if (marker === 0xe0 && starts(data, 'JFIF\0') && data.length >= 14) {
      const small = Buffer.concat([Buffer.from([0xff, 0xe0, 0, 16]), data.subarray(0, 12), Buffer.from([0, 0])]);
      if (data[12] || data[13]) removed.add('a small preview picture');
      keep.push(small);
    } else if (marker === 0xe2 && starts(data, 'ICC_PROFILE\0')) keep.push(whole);
    else if (marker === 0xee && starts(data, 'Adobe')) keep.push(whole);
    else if (marker === 0xe1 && starts(data, 'Exif\0\0')) {
      const exif = readExif(data.subarray(6));
      orientation = exif.orientation;
      exifRemoved(removed, exif);
    } else if (marker === 0xe1) removed.add('editing notes');
    else if (marker === 0xed) removed.add('captions and keywords');
    else removed.add('other notes');
    at = end;
  }
  if (!keep.some((s) => s[1] === 0xda)) throw bad();
  if (ended && at < b.length) removed.add('extra data after the picture, such as a short clip or a second picture');
  if (orientation !== 1) {
    const block = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), wayUp(orientation)]);
    const head = Buffer.from([0xff, 0xe1, 0, 0]);
    head.writeUInt16BE(block.length + 2, 2);
    keep.splice(keep[0]?.[1] === 0xe0 ? 1 : 0, 0, Buffer.concat([head, block]));
  }
  return { bytes: Buffer.concat([b.subarray(0, 2), ...keep, Buffer.from([0xff, 0xd9])]), removed };
}

const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'mDCv', 'cLLi', 'bKGD', 'pHYs', 'sPLT', 'hIST', 'acTL', 'fcTL', 'fdAT']);
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  let c = 0xffffffff;
  for (const byte of out.subarray(4, 8 + data.length)) c = CRC[(c ^ byte) & 255] ^ (c >>> 8);
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + data.length);
  return out;
}

function png(b) {
  const keep = [];
  const removed = new Set();
  let orientation = 1;
  let at = 8;
  let ended = false;
  while (!ended) {
    if (at + 12 > b.length) throw bad();
    const end = at + 12 + b.readUInt32BE(at);
    if (end > b.length) throw bad();
    const type = b.toString('latin1', at + 4, at + 8);
    // A chunk whose name starts with a capital is part of the picture, known to us or not.
    if (PNG_KEEP.has(type) || /^[A-Z]/.test(type)) keep.push(b.subarray(at, end));
    else if (type === 'eXIf') {
      const exif = readExif(b.subarray(at + 8, end - 4));
      orientation = exif.orientation;
      exifRemoved(removed, exif);
    } else if (type === 'tIME') removed.add('camera details and dates');
    else if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') removed.add('text notes');
    else removed.add('other notes');
    ended = type === 'IEND';
    at = end;
  }
  if (at < b.length) removed.add('extra data after the picture');
  if (orientation !== 1) keep.splice(1, 0, chunk('eXIf', wayUp(orientation)));
  return { bytes: Buffer.concat([b.subarray(0, 8), ...keep]), removed };
}

const WEBP_KEEP = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);
function webp(b) {
  const keep = [];
  const removed = new Set();
  let orientation = 1;
  const total = 8 + b.readUInt32LE(4);
  if (total > b.length) throw bad();
  for (let at = 12; at + 8 <= total;) {
    const size = b.readUInt32LE(at + 4);
    const end = at + 8 + size + (size % 2);
    if (at + 8 + size > total) throw bad();
    const type = b.toString('latin1', at, at + 4);
    if (WEBP_KEEP.has(type)) keep.push(Buffer.from(b.subarray(at, Math.min(end, total))));
    else if (type === 'EXIF') {
      const data = b.subarray(at + 8, at + 8 + size);
      const exif = readExif(starts(data, 'Exif\0\0') ? data.subarray(6) : data);
      orientation = exif.orientation;
      exifRemoved(removed, exif);
    } else if (type === 'XMP ') removed.add('editing notes');
    else removed.add('other notes');
    at = end;
  }
  if (total < b.length) removed.add('extra data after the picture');
  const header = keep.find((c) => c.toString('latin1', 0, 4) === 'VP8X');
  if (header) header[8] = (header[8] & ~0x0c) | (orientation !== 1 ? 0x08 : 0);
  if (header && orientation !== 1) {
    const block = wayUp(orientation);
    const head = Buffer.from('EXIF\0\0\0\0', 'latin1');
    head.writeUInt32LE(block.length, 4);
    keep.push(Buffer.concat([head, block]));
  }
  const body = Buffer.concat(keep);
  const head = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  return { bytes: Buffer.concat([head, body]), removed };
}

/** What kind of clean copy `b` can have: 'jpg', 'png', 'webp' or null. */
function kindOf(b) {
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (b.length > 8 && starts(b, '\x89PNG\r\n\x1a\n')) return 'png';
  if (b.length > 12 && starts(b, 'RIFF') && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** `{ kind, bytes, removed: [what was taken out] }`, or null for a kind this can't do. Throws for a damaged file. */
function clean(b) {
  const kind = kindOf(b);
  if (!kind) return null;
  const made = { jpg: jpeg, png, webp }[kind](b);
  return { kind, bytes: made.bytes, removed: [...made.removed] };
}

module.exports = { clean, kindOf };
