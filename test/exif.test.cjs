'use strict';
// The camera's notes, read from each kind of file that carries them, and from damaged ones without failing.
const test = require('node:test');
const assert = require('node:assert');
const { read } = require('../src/renderer/exif.js');
const { tiff, intoJpeg } = require('./exif-block.cjs');

const EXPECTED = { taken: '2025-06-01 12:34', camera: 'Testcam One', settings: '1/125 s, f/2.8, ISO 200, 35 mm', location: '29.42410, -98.49360' };

const png = (block) => {
  const chunk = (type, data) => { const h = Buffer.alloc(8); h.writeUInt32BE(data.length, 0); h.write(type, 4); return Buffer.concat([h, data, Buffer.alloc(4)]); };
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', Buffer.alloc(13)), chunk('eXIf', block), chunk('IEND', Buffer.alloc(0))]);
};
const webp = (block, prefix = '') => {
  const data = Buffer.concat([Buffer.from(prefix), block]);
  const h = Buffer.alloc(8); h.write('EXIF', 0); h.writeUInt32LE(data.length, 4);
  return Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP'), h, data]);
};
const heic = (block) => Buffer.concat([Buffer.from('\0\0\0\x18ftypheic\0\0\0\0'), Buffer.alloc(40, 7), Buffer.from('\0\0\0\x06Exif\0\0'), block, Buffer.alloc(20)]);

test('each kind of file that carries Exif gives the same facts, in either byte order', () => {
  for (const little of [true, false]) {
    const block = tiff(little);
    for (const [format, bytes] of [['jpeg', intoJpeg(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), block)], ['tiff', block], ['png', png(block)], ['webp', webp(block)], ['webp', webp(block, 'Exif\0\0')], ['heic', heic(block)], ['avif', heic(block)]]) {
      assert.deepStrictEqual(read(bytes, format), EXPECTED, `${format}, ${little ? 'little' : 'big'}-endian`);
    }
  }
});

test('a Canon CR3, which keeps the three lists in boxes of their own, gives the same facts', () => {
  const box = (name, data) => { const h = Buffer.alloc(8); h.writeUInt32BE(data.length + 8, 0); h.write(name, 4); return Buffer.concat([h, data]); };
  const from = (block, at) => { const b = Buffer.from(block); if (b[0] === 0x49) b.writeUInt32LE(at, 4); else b.writeUInt32BE(at, 4); return b; };
  for (const little of [true, false]) {
    const block = tiff(little);
    const cr3 = Buffer.concat([box('ftyp', Buffer.from('crx \0\0\0\x01')), box('CMT1', block), box('CMT2', from(block, 80)), box('CMT4', from(block, 180)), Buffer.alloc(16)]);
    assert.deepStrictEqual(read(cr3, 'raw'), EXPECTED);
    for (let cut = 0; cut < cr3.length; cut += 11) assert.strictEqual(typeof read(cr3.subarray(0, cut), 'raw'), 'object');
    const lying = Buffer.from(cr3);
    lying.writeUInt32BE(0xfffffff0, lying.indexOf('CMT1') - 4);
    assert.strictEqual(read(lying, 'raw').camera, undefined);
  }
});

test('a file with nothing to say, or a kind without Exif, gives nothing', () => {
  assert.deepStrictEqual(read(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'jpeg'), {});
  assert.deepStrictEqual(read(tiff(), 'gif'), {});
  assert.deepStrictEqual(read(Buffer.alloc(0), 'tiff'), {});
});

test('damaged and lying blocks give fewer facts, never an error', () => {
  const block = tiff();
  for (const format of ['jpeg', 'png', 'webp', 'heic']) {
    const whole = { jpeg: intoJpeg(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), block), png: png(block), webp: webp(block), heic: heic(block) }[format];
    for (let cut = 0; cut < whole.length; cut += 7) assert.strictEqual(typeof read(whole.subarray(0, cut), format), 'object');
  }
  // Numbers changed at random (the same ones every run), and directories that point at themselves
  let seed = 1;
  const next = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (let i = 0; i < 4000; i += 1) {
    const bad = Buffer.from(block);
    for (let k = 0; k <= next(6); k += 1) bad.writeUInt32LE(next(2) ? 0xffffffff : next(700), next(bad.length - 4));
    const got = read(bad, 'tiff');
    for (const value of Object.values(got)) assert.ok(typeof value === 'string' && value.length <= 450, String(value).slice(0, 50));
  }
  const loop = Buffer.from(block);
  loop.writeUInt32LE(8, 4);
  loop.writeUInt16LE(0xffff, 8);
  assert.strictEqual(typeof read(loop, 'tiff'), 'object');
});

test('text from a file loses its control and direction characters', () => {
  const block = Buffer.from(tiff());
  const at = block.indexOf('Testcam One');
  block.write('a\u0001b\u202ec', at, 'utf8');
  assert.doesNotMatch(read(block, 'tiff').camera, /[\u0000-\u001f\u202a-\u202e]/);
});
