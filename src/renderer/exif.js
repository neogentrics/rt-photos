'use strict';
// What a camera wrote into a picture (Exif): when it was taken, with what, how, and where. Read from JPEG, TIFF, PNG,
// WebP, HEIC and AVIF files for the information panel, and never changed. Written from the Exif 2.32 and TIFF 6.0 tables.
// Every number in the file is untrusted: each is checked against the file before it is used, only the three directories
// named here are read, each once, and a damaged block just gives fewer facts. Nothing here throws.
(function (root) {
  const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];     // bytes in each field type
  const MAX_ENTRIES = 512;
  const MAX_TEXT = 200;
  const IMAGE = { 0x010f: 'make', 0x0110: 'model', 0x0132: 'changed', 0x8769: 'exifAt', 0x8825: 'gpsAt' };
  const SHOT = { 0x829a: 'exposure', 0x829d: 'aperture', 0x8827: 'iso', 0x9003: 'taken', 0x920a: 'focal', 0xa434: 'lens' };
  const PLACE = { 1: 'latRef', 2: 'lat', 3: 'lonRef', 4: 'lon', 5: 'altRef', 6: 'alt' };

  const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));

  /** The fields named in `wanted` from the directory at `at` of a TIFF block; text, a number or a list of numbers. */
  function directory(t, little, at, wanted) {
    const found = {};
    const view = new DataView(t.buffer, t.byteOffset, t.byteLength);
    if (!(at >= 8) || at + 2 > t.length) return found;
    const count = Math.min(view.getUint16(at, little), MAX_ENTRIES);
    for (let i = 0; i < count; i += 1) {
      const entry = at + 2 + i * 12;
      if (entry + 12 > t.length) break;
      const name = wanted[view.getUint16(entry, little)];
      if (!name) continue;
      const type = view.getUint16(entry + 2, little);
      const n = view.getUint32(entry + 4, little);
      const size = SIZE[type] || 0;
      if (!size || !n || n > t.length) continue;
      const from = size * n <= 4 ? entry + 8 : view.getUint32(entry + 8, little);
      if (from + size * n > t.length) continue;
      if (type === 2) {
        // Text: up to its first zero, without control characters
        const raw = t.subarray(from, from + Math.min(n, MAX_TEXT));
        const end = raw.indexOf(0);
        const text = new TextDecoder().decode(end < 0 ? raw : raw.subarray(0, end)).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
        if (text) found[name] = text;
        continue;
      }
      const one = (p) => {
        if (type === 1 || type === 7) return view.getUint8(p);
        if (type === 3) return view.getUint16(p, little);
        if (type === 4) return view.getUint32(p, little);
        if (type === 5) return view.getUint32(p, little) / view.getUint32(p + 4, little);
        if (type === 10) return view.getInt32(p, little) / view.getInt32(p + 4, little);
        return NaN;
      };
      const values = [];
      for (let k = 0; k < Math.min(n, 4); k += 1) values.push(one(from + k * size));
      if (values.every(Number.isFinite)) found[name] = values.length === 1 ? values[0] : values;
    }
    return found;
  }

  /** The fields named in `wanted` from the first directory of a TIFF block, and the block's byte order. */
  function first(t, wanted) {
    const none = { little: false, found: {} };
    if (!t || t.length < 14) return none;
    const little = t[0] === 0x49 && t[1] === 0x49;
    if (!little && !(t[0] === 0x4d && t[1] === 0x4d)) return none;
    const view = new DataView(t.buffer, t.byteOffset, t.byteLength);
    if (view.getUint16(2, little) !== 42) return none;
    return { little, found: directory(t, little, view.getUint32(4, little), wanted) };
  }

  /** The facts in a TIFF block (which is what Exif is). */
  function fromTiff(t) {
    const { little, found: image } = first(t, IMAGE);
    const shot = typeof image.exifAt === 'number' ? directory(t, little, image.exifAt, SHOT) : {};
    const place = typeof image.gpsAt === 'number' ? directory(t, little, image.gpsAt, PLACE) : {};
    return facts(image, shot, place);
  }

  const number = (v) => { const x = Array.isArray(v) ? v[0] : v; return typeof x === 'number' && x > 0 ? x : 0; };
  const round = (x, places) => Number(x.toFixed(places));
  const when = (text) => {
    const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/.exec(typeof text === 'string' ? text : '');
    return m && m[1] !== '0000' ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` : '';
  };
  /** Degrees, minutes and seconds with a compass letter, as degrees; null when it is not a place on the earth. */
  function degrees(list, ref, negative, limit) {
    if (!Array.isArray(list) || list.length < 3) return null;
    const d = list[0] + list[1] / 60 + list[2] / 3600;
    if (!(d >= 0 && d <= limit) || typeof ref !== 'string') return null;
    return ref.toUpperCase().startsWith(negative) ? -d : d;
  }

  /** What to show, as [label, value] lines, only for what the file says. */
  function facts(image, shot, place) {
    const out = {};
    const taken = when(shot.taken) || when(image.changed);
    if (taken) out.taken = taken;
    const make = typeof image.make === 'string' ? image.make : '';
    const model = typeof image.model === 'string' ? image.model : '';
    // Many cameras put the maker's name in the model too: say it once
    const camera = model && make && model.toLowerCase().startsWith(make.split(' ')[0].toLowerCase()) ? model : [make, model].filter(Boolean).join(' ');
    if (camera) out.camera = camera;
    if (typeof shot.lens === 'string') out.lens = shot.lens;
    const settings = [];
    const exposure = number(shot.exposure);
    if (exposure) settings.push(exposure < 1 ? `1/${Math.round(1 / exposure)} s` : `${round(exposure, 1)} s`);
    if (number(shot.aperture)) settings.push(`f/${round(number(shot.aperture), 1)}`);
    if (number(shot.iso)) settings.push(`ISO ${Math.round(number(shot.iso))}`);
    if (number(shot.focal)) settings.push(`${round(number(shot.focal), 1)} mm`);
    if (settings.length) out.settings = settings.join(', ');
    const lat = degrees(place.lat, place.latRef, 'S', 90);
    const lon = degrees(place.lon, place.lonRef, 'W', 180);
    if (lat !== null && lon !== null && (lat !== 0 || lon !== 0)) {
      out.location = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
      const alt = number(place.alt);
      if (alt) out.altitude = `${place.altRef === 1 ? '−' : ''}${Math.round(alt)} m`;
    }
    return out;
  }

  /** A Canon CR3 keeps the same lists apart, each a TIFF block in a box of its own: the camera (CMT1), the shot (CMT2)
   *  and the place (CMT4). The boxes sit near the start of the file. */
  function fromCr3(b) {
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const head = b.subarray(0, 1048576);
    const list = (name, wanted) => {
      for (let at = head.indexOf(0x43, 4); at >= 0 && at + 4 <= head.length; at = head.indexOf(0x43, at + 1)) {
        if (ascii(head, at, 4) !== name) continue;
        const end = at - 4 + view.getUint32(at - 4);             // the box's length stands before its name
        if (end > at + 4 && end <= b.length) return first(b.subarray(at + 4, end), wanted).found;
      }
      return {};
    };
    return facts(list('CMT1', IMAGE), list('CMT2', SHOT), list('CMT4', PLACE));
  }

  const startsExif = (b, at) => ascii(b, at, 4) === 'Exif' && b[at + 4] === 0 && b[at + 5] === 0;

  /** The TIFF block holding the Exif in a file of the given kind, or null. */
  function block(b, format) {
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (format === 'tiff' || (format === 'raw' && b[0] === b[1] && (b[0] === 0x49 || b[0] === 0x4d))) return b;
    if (format === 'jpeg') {
      // Segment by segment up to the picture data
      for (let at = 2; at + 4 <= b.length && b[at] === 0xff;) {
        const marker = b[at + 1];
        if (marker === 0xff) { at += 1; continue; }
        if (marker === 0xda || marker === 0xd9) break;
        const length = view.getUint16(at + 2);
        if (length < 2) break;
        if (marker === 0xe1 && length >= 8 && at + 10 <= b.length && startsExif(b, at + 4)) return b.subarray(at + 10, at + 2 + length);
        at += 2 + length;
      }
      return null;
    }
    if (format === 'png' || format === 'apng') {
      for (let at = 8; at + 12 <= b.length;) {
        const length = view.getUint32(at);
        const type = ascii(b, at + 4, 4);
        if (type === 'eXIf') return b.subarray(at + 8, at + 8 + length);
        if (type === 'IEND') break;
        at += 12 + length;
      }
      return null;
    }
    if (format === 'webp') {
      for (let at = 12; at + 8 <= b.length;) {
        const length = view.getUint32(at + 4, true);
        if (ascii(b, at, 4) === 'EXIF') {
          const from = at + 8 + (length >= 6 && at + 14 <= b.length && startsExif(b, at + 8) ? 6 : 0);
          return b.subarray(from, at + 8 + length);
        }
        at += 8 + length + (length % 2);
      }
      return null;
    }
    if (format === 'heic' || format === 'avif') {
      // The Exif is one item among the file's data: found by its own opening, "Exif", two zeros and a TIFF header
      for (let at = 0; at + 14 <= b.length; at += 1) {
        if (b[at] !== 0x45 || !startsExif(b, at)) continue;
        const head = ascii(b, at + 6, 2);
        if (head === 'II' || head === 'MM') return b.subarray(at + 6, Math.min(b.length, at + 6 + 262144));
      }
    }
    return null;
  }

  /** read(bytes, format) → { taken, camera, lens, settings, location, altitude }, each only if the file says it. */
  function read(bytes, format) {
    try {
      const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      if (format === 'raw' && ascii(b, 4, 8) === 'ftypcrx ') return fromCr3(b);
      return fromTiff(block(b, format));
    } catch {
      return {};
    }
  }

  const api = { read };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Exif = api;
}(this));
