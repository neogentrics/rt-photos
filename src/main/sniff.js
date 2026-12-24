'use strict';
// What a file is, told from its contents and never its name, and how big its picture says it is. Only headers are read:
// nothing is decoded here. Every offset comes from the file, so every read is bounds-checked and every loop moves forward.

const LIMITS = {
  fileBytes: 256 * 1024 * 1024,
  pixels: 120e6,               // about 480 MB once decoded
  side: 65535,
  frames: 10000,
  seconds: 20,                 // from handing the picture to the window until it must be on screen
  memoryMB: 2048,              // the viewing process, watched while a picture is open
};

const FORMATS = {
  jpeg: ['JPEG', 'image/jpeg'], png: ['PNG', 'image/png'], apng: ['Animated PNG', 'image/png'], gif: ['GIF', 'image/gif'],
  webp: ['WebP', 'image/webp'], avif: ['AVIF', 'image/avif'], jxl: ['JPEG XL', 'image/jxl'], bmp: ['BMP', 'image/bmp'],
  ico: ['Icon (ICO)', 'image/x-icon'], cur: ['Cursor (CUR)', 'image/x-icon'], svg: ['SVG', 'image/svg+xml'],
  // HEIC is put together in the window, with the computer's own HEVC decoder (renderer/heic.js).
  heic: ['HEIC', 'image/heic'],
  // These are read by the window's own readers (renderer/raster.js and the files beside it), not by Chromium.
  tiff: ['TIFF', 'image/tiff'], qoi: ['QOI', 'image/qoi'], tga: ['TGA', 'image/x-tga'], pnm: ['PNM', 'image/x-portable-anymap'],
  psd: ['Photoshop', 'image/vnd.adobe.photoshop'], dds: ['DDS', 'image/vnd-ms.dds'], hdr: ['Radiance HDR', 'image/vnd.radiance'], exr: ['OpenEXR', 'image/x-exr'],
  // These carry a ready-made picture, which is taken out and shown (renderer/embedded.js).
  raw: ['Camera RAW preview', 'image/x-dcraw'], ora: ['OpenRaster', 'image/openraster'], kra: ['Krita', 'application/x-krita'],
  sketch: ['Sketch preview', 'application/zip'], procreate: ['Procreate preview', 'application/zip'], icns: ['Mac icon', 'image/x-icns'],
  // Recognised so the message can say what they are. No MIME type: they are not opened.
  bigtiff: ['BigTIFF'], pfm: ['PFM (floating-point PNM)'], svgz: ['Compressed SVG'],
};

const { header: tgaHeader } = require('../renderer/tga.js');
const { zipKind } = require('../renderer/embedded.js');

const ascii = (b, at, length) => b.toString('latin1', at, at + length);

function png(b) {
  if (b.length < 24 || ascii(b, 12, 4) !== 'IHDR') return {};
  const out = { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  for (let at = 8; at + 12 <= b.length; at += 12 + b.readUInt32BE(at)) {
    const type = ascii(b, at + 4, 4);
    if (type === 'IDAT') break;
    if (type === 'acTL') return { ...out, format: 'apng', frames: b.readUInt32BE(at + 8) };
  }
  return out;
}

function gif(b) {
  if (b.length < 13) return {};
  let width = b.readUInt16LE(6);
  let height = b.readUInt16LE(8);
  let frames = 0;
  const table = (flags) => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0);
  let at = 13 + table(b[10]);
  const skipBlocks = () => { while (at < b.length && b[at] !== 0) at += b[at] + 1; at += 1; };
  while (at < b.length) {
    if (b[at] === 0x21) { at += 2; skipBlocks(); } else if (b[at] === 0x2c && at + 10 <= b.length) {
      width = Math.max(width, b.readUInt16LE(at + 1) + b.readUInt16LE(at + 5));
      height = Math.max(height, b.readUInt16LE(at + 3) + b.readUInt16LE(at + 7));
      frames += 1;
      at += 10 + table(b[at + 9]) + 1;
      skipBlocks();
    } else break;
  }
  return { width, height, frames };
}

function jpeg(b) {
  for (let at = 2; at + 4 <= b.length;) {
    if (b[at] !== 0xff) { at += 1; continue; }
    const marker = b[at + 1];
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) { at += 2; continue; }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return at + 9 <= b.length ? { height: b.readUInt16BE(at + 5), width: b.readUInt16BE(at + 7) } : {};
    }
    at += 2 + b.readUInt16BE(at + 2);
  }
  return {};
}

function webp(b) {
  let size = {};
  let frames = 0;
  for (let at = 12; at + 8 <= b.length;) {
    const type = ascii(b, at, 4);
    const length = b.readUInt32LE(at + 4);
    const d = at + 8;
    if (type === 'ANMF') frames += 1;
    if (!size.width && d + 10 <= b.length) {
      if (type === 'VP8X') size = { width: b.readUIntLE(d + 4, 3) + 1, height: b.readUIntLE(d + 7, 3) + 1 };
      if (type === 'VP8 ') size = { width: b.readUInt16LE(d + 6) & 0x3fff, height: b.readUInt16LE(d + 8) & 0x3fff };
      if (type === 'VP8L') {
        const bits = b.readUInt32LE(d + 1);
        size = { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
      }
    }
    at = d + length + (length & 1);
  }
  return { ...size, frames };
}

function bmp(b) {
  if (b.length < 26) return {};
  if (b.readUInt32LE(14) === 12) return { width: b.readUInt16LE(18), height: b.readUInt16LE(20) };
  return { width: Math.abs(b.readInt32LE(18)), height: Math.abs(b.readInt32LE(22)) };
}

/** An icon holds several pictures, each a PNG or a bitmap with its own size: the largest counts. */
function ico(b) {
  const count = b.readUInt16LE(4);
  if (!count || 6 + count * 16 > b.length) return {};
  let best = {};
  for (let i = 0; i < count; i += 1) {
    const at = b.readUInt32LE(6 + i * 16 + 12);
    if (at + 24 > b.length) return {};
    const one = b.readUInt32BE(at) === 0x89504e47
      ? { width: b.readUInt32BE(at + 16), height: b.readUInt32BE(at + 20) }
      : { width: Math.abs(b.readInt32LE(at + 4)), height: Math.abs(b.readInt32LE(at + 8)) / 2 };
    if (!best.width || one.width * one.height > best.width * best.height) best = one;
  }
  return best;
}

/** The boxes of an ISO base media file (AVIF, HEIF and the JPEG XL container) between two offsets. */
function* boxes(b, from, to) {
  for (let at = from; at + 8 <= to;) {
    let length = b.readUInt32BE(at);
    let header = 8;
    if (length === 1 && at + 16 <= to) { length = Number(b.readBigUInt64BE(at + 8)); header = 16; }
    if (length === 0) length = to - at;
    if (length < header) return;
    yield { type: ascii(b, at + 4, 4), start: at + header, end: Math.min(at + length, to) };
    at += length;
  }
}

function avifSize(b) {
  let best = {};
  const walk = (from, to, depth) => {
    for (const box of boxes(b, from, to)) {
      if (depth < 3 && ['meta', 'iprp', 'ipco'].includes(box.type)) walk(box.start + (box.type === 'meta' ? 4 : 0), box.end, depth + 1);
      if (box.type === 'ispe' && box.start + 12 <= box.end) {
        const one = { width: b.readUInt32BE(box.start + 4), height: b.readUInt32BE(box.start + 8) };
        if (!best.width || one.width * one.height > best.width * best.height) best = one;
      }
    }
  };
  walk(0, b.length, 0);
  return best;
}

/** The size at the start of a JPEG XL codestream, packed bit by bit, lowest bit first. */
function jxlSize(code) {
  if (code.length < 4 || code[0] !== 0xff || code[1] !== 0x0a) return {};
  let bit = 16;
  const read = (n) => {
    let value = 0;
    for (let i = 0; i < n; i += 1, bit += 1) value += (((code[bit >> 3] || 0) >> (bit & 7)) & 1) * 2 ** i;
    return value;
  };
  const small = read(1);
  const side = () => (small ? (read(5) + 1) * 8 : read([9, 13, 18, 30][read(2)]) + 1);
  const height = side();
  const ratio = read(3);
  const shapes = [null, [1, 1], [12, 10], [4, 3], [3, 2], [16, 9], [5, 4], [2, 1]];
  const width = ratio ? Math.floor((height * shapes[ratio][0]) / shapes[ratio][1]) : side();
  return { width, height };
}

function jxlContainerSize(b) {
  for (const box of boxes(b, 0, b.length)) {
    if (box.type === 'jxlc') return jxlSize(b.subarray(box.start, box.end));
    if (box.type === 'jxlp') return jxlSize(b.subarray(box.start + 4, box.end));
  }
  return {};
}

function qoi(b) {
  return b.length >= 14 ? { width: b.readUInt32BE(4), height: b.readUInt32BE(8) } : {};
}

/** The size at the top of a PNM: in the numbers after the P, or in a PAM's WIDTH and HEIGHT lines. */
function pnm(b) {
  const head = b.toString('latin1', 0, Math.min(b.length, 4096));
  if (b[1] === 0x37) {
    const end = head.indexOf('ENDHDR');
    const width = /^WIDTH[ \t]+(\d+)[ \t]*$/m.exec(head.slice(0, end < 0 ? 0 : end));
    const height = /^HEIGHT[ \t]+(\d+)[ \t]*$/m.exec(head.slice(0, end < 0 ? 0 : end));
    return width && height ? { width: Number(width[1]), height: Number(height[1]) } : {};
  }
  const found = /^P\d(?:\s|#[^\n\r]*[\n\r])+(\d+)(?:\s|#[^\n\r]*[\n\r])+(\d+)(?=\s|#|$)/.exec(head);
  return found ? { width: Number(found[1]), height: Number(found[2]) } : {};
}

/** A TGA has no magic number: it counts only when the header is exactly right and the file is as long as it says. */
function isTga(b) {
  const h = tgaHeader(b);
  if (!h || b.length < h.data) return false;
  const bytes = Math.ceil(h.depth / 8);
  const body = b.length - h.data;
  return h.rle ? body >= Math.ceil((h.width * h.height) / 128) * (1 + bytes) : body >= h.width * h.height * bytes;
}

const tga = (b) => ({ width: tgaHeader(b).width, height: tgaHeader(b).height });

/** A TIFF's pages (every list of fields in the chain but a transparency mask) and the largest page's size. */
function tiff(b) {
  if (b.length < 8) return {};
  const little = b[0] === 0x49;
  const u16 = (at) => (little ? b.readUInt16LE(at) : b.readUInt16BE(at));
  const u32 = (at) => (little ? b.readUInt32LE(at) : b.readUInt32BE(at));
  const seen = new Set();
  let best = {};
  let frames = 0;
  for (let at = u32(4); at && !seen.has(at) && frames <= LIMITS.frames; at = u32(at + 2 + u16(at) * 12)) {
    seen.add(at);
    if (at + 2 > b.length) break;
    const n = u16(at);
    if (!n || at + 2 + n * 12 + 4 > b.length) break;
    const one = {};
    let kind = 0;
    for (let i = 0; i < n; i += 1) {
      const e = at + 2 + i * 12;
      const tag = u16(e);
      const type = u16(e + 2);
      const value = type === 3 ? u16(e + 8) : type === 4 ? u32(e + 8) : 0;
      if (tag === 256) one.width = value;
      if (tag === 257) one.height = value;
      if (tag === 254) kind = value;
    }
    if (kind & 4) continue;
    frames += 1;
    if (one.width > 0 && one.height > 0 && (!best.width || one.width * one.height > best.width * best.height)) best = one;
  }
  return { ...best, frames: Math.max(frames, 1) };
}

const psd = (b) => ({ width: b.readUInt32BE(18), height: b.readUInt32BE(14) });
const dds = (b) => ({ width: b.readUInt32LE(16), height: b.readUInt32LE(12) });

/** A TIFF-shaped camera file (NEF, ARW, DNG, PEF, SRW): it says so in its own lists of fields, or in those beneath them. */
function isRawTiff(b) {
  if (b.length < 8) return false;
  const little = b[0] === 0x49;
  const u16 = (at) => (little ? b.readUInt16LE(at) : b.readUInt16BE(at));
  const u32 = (at) => (little ? b.readUInt32LE(at) : b.readUInt32BE(at));
  const seen = new Set();
  const todo = [u32(4)];
  while (todo.length && seen.size < 32) {
    const at = todo.pop();
    if (!at || seen.has(at) || at + 2 > b.length) continue;
    seen.add(at);
    const n = u16(at);
    if (at + 2 + n * 12 + 4 > b.length) continue;
    for (let i = 0; i < n; i += 1) {
      const e = at + 2 + i * 12;
      const tag = u16(e);
      const value = u16(e + 2) === 3 ? u16(e + 8) : u32(e + 8);
      // DNGVersion; sensor data (CFA or linear raw); the makers' own packings; the lists beneath.
      if (tag === 50706 || (tag === 262 && (value === 32803 || value === 34892)) || (tag === 259 && [32767, 34713, 65535].includes(value))) return true;
      if (tag === 330) {
        const count = u32(e + 4);
        if (count === 1) todo.push(value);
        else for (let k = 0; k < Math.min(count, 8) && value + 4 * k + 4 <= b.length; k += 1) todo.push(u32(value + 4 * k));
      }
    }
    todo.push(u32(at + 2 + n * 12));
  }
  return false;
}

/** True when the first thing in the text, after any prologue and comments, is an <svg> element. */
function isSvg(b) {
  const head = b.subarray(0, 64 * 1024);
  const utf16 = head[0] === 0xff && head[1] === 0xfe;
  let text = head.toString(utf16 ? 'utf16le' : 'utf8').replace(/^﻿/, '');
  for (;;) {
    text = text.trimStart();
    const end = [['<?', '?>'], ['<!--', '-->'], ['<!DOCTYPE', '>']].find(([open]) => text.startsWith(open));
    if (!end) break;
    // A DOCTYPE may carry its own list in [ ], which has > inside it.
    const from = end[0] === '<!DOCTYPE' && /^<!DOCTYPE[^>[]*\[/.test(text) ? text.indexOf(']') : 0;
    const at = from < 0 ? -1 : text.indexOf(end[1], from);
    if (at < 0) return false;
    text = text.slice(at + end[1].length);
  }
  return /^<(?:[A-Za-z_][\w.-]*:)?svg[\s/>]/.test(text);
}

function identify(b) {
  const start = (hex) => b.subarray(0, hex.length / 2).toString('hex') === hex;
  if (start('ffd8ff')) return ['jpeg', jpeg];
  if (start('89504e470d0a1a0a')) return ['png', png];
  if (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a') return ['gif', gif];
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return ['webp', webp];
  if (start('ff0a')) return ['jxl', jxlSize];
  if (start('0000000c4a584c200d0a870a')) return ['jxl', jxlContainerSize];
  if (ascii(b, 4, 4) === 'ftyp' && b.length >= 16) {
    const end = Math.min(b.readUInt32BE(0), b.length, 256);
    const brands = [ascii(b, 8, 4)];
    for (let at = 16; at + 4 <= end; at += 4) brands.push(ascii(b, at, 4));
    if (brands.includes('crx ')) return ['raw'];
    if (brands.some((x) => x === 'avif' || x === 'avis')) return ['avif', avifSize];
    if (brands.some((x) => ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(x))) return ['heic', avifSize];
    return [null];
  }
  if (ascii(b, 0, 2) === 'BM') return ['bmp', bmp];
  // An icon says how many pictures it holds. A plain true-colour TGA begins with the same four bytes as a cursor, and says none there.
  if (b.length >= 6 && start('00000100') && b.readUInt16LE(4) > 0) return ['ico', ico];
  if (b.length >= 6 && start('00000200') && b.readUInt16LE(4) > 0) return ['cur', ico];
  // Camera files. Canon's, Olympus's, Panasonic's and Fuji's begin in their own way; the others look like a TIFF inside.
  if (start('49492a00') && ascii(b, 8, 2) === 'CR') return ['raw'];
  if (['IIRO', 'IIRS', 'MMOR', 'IIU\0'].includes(ascii(b, 0, 4)) || ascii(b, 0, 15) === 'FUJIFILMCCD-RAW') return ['raw'];
  if ((start('49492a00') || start('4d4d002a')) && isRawTiff(b)) return ['raw'];
  if (start('49492a00') || start('4d4d002a')) return ['tiff', tiff];
  if (start('49492b00') || start('4d4d002b')) return ['bigtiff'];
  if (ascii(b, 0, 4) === 'qoif') return ['qoi', qoi];
  if (/^P[1-7][\s#]/.test(ascii(b, 0, 3))) return ['pnm', pnm];
  if (/^P[fF][\s#]/.test(ascii(b, 0, 3))) return ['pfm'];
  if (ascii(b, 0, 4) === '8BPS') return ['psd', psd];
  if (ascii(b, 0, 4) === 'DDS ') return ['dds', dds];
  if (ascii(b, 0, 10) === '#?RADIANCE' || ascii(b, 0, 6) === '#?RGBE') return ['hdr'];
  if (start('762f3101')) return ['exr'];
  if (ascii(b, 0, 4) === 'icns') return ['icns'];
  if (start('504b0304')) return [zipKind(b)];
  if (start('1f8b')) return ['svgz'];
  if (isSvg(b)) return ['svg'];
  if (isTga(b)) return ['tga', tga];
  return [null];
}

/** { format, label, mime, width, height, frames }; format is null when the contents are no picture we know. */
function sniff(b) {
  const [format, measure] = identify(b);
  if (!format) return { format: null };
  // Every offset in a header comes from the file; a read past the end must read as "no size", never as an error.
  let found = {};
  try { found = measure ? measure(b) : {}; } catch { found = {}; }
  const [label, mime] = FORMATS[found.format || format];
  return { format, frames: 1, ...found, label, mime, measured: Boolean(measure) };
}

/** Why this picture will not be opened, in plain words; null when it may be. */
function refusal(info, limits = LIMITS) {
  if (!info.format) return 'This doesn’t look like a picture. Its contents are not a kind RT Photos knows, whatever its name says.';
  if (info.format === 'svgz') return 'This is a compressed file, possibly a compressed SVG. RT Photos can’t open those yet.';
  if (!info.mime) return `This is a ${info.label} picture. RT Photos can’t open that kind yet.`;
  // AVIF, JPEG XL and HEIC without a readable size are left to the window, which checks the size before showing.
  if (info.measured && !(info.width > 0 && info.height > 0)) {
    if (!['avif', 'jxl', 'heic'].includes(info.format)) return `This ${info.label} file is damaged: its size can’t be read.`;
  }
  if (info.width > limits.side || info.height > limits.side || info.width * info.height > limits.pixels) {
    return `This picture says it is ${info.width} × ${info.height} pixels, which is over the safety limit of ${limits.pixels / 1e6} million pixels.`;
  }
  if (info.frames > limits.frames) return `This animation has more than ${limits.frames} frames, which is over the safety limit.`;
  return null;
}

module.exports = { sniff, refusal, LIMITS };
