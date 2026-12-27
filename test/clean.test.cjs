'use strict';
// The clean copy: the notes go, the picture's own bytes stay as they were, and which way up is kept.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { clean } = require('../src/main/clean.js');

const picture = (name) => fs.readFileSync(path.join(__dirname, 'pictures', name));
const segment = (marker, data) => { const head = Buffer.from([0xff, marker, 0, 0]); head.writeUInt16BE(data.length + 2, 2); return Buffer.concat([head, data]); };
/** Exif with a way-up number, a location pointer and a camera's name. */
const exif = (orientation) => Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 2, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, ...Buffer.from('SecretCam')]);

test('a JPEG loses its notes and keeps its picture, byte for byte, and which way up', () => {
  const original = picture('a.jpg');
  const plain = clean(original).bytes;
  const noted = Buffer.concat([original.subarray(0, 2), segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), exif(6)])),
    segment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x>Secret</x>')), segment(0xed, Buffer.from('Photoshop 3.0\0Secret')),
    segment(0xfe, Buffer.from('Secret')), original.subarray(2), Buffer.from('a short clip with Secret in it')]);
  const got = clean(noted);
  assert.strictEqual(got.kind, 'jpg');
  assert.ok(!got.bytes.includes('Secret'));
  assert.deepStrictEqual(got.removed.sort(), ['camera details and dates', 'captions and keywords', 'comments', 'editing notes', 'extra data after the picture, such as a short clip or a second picture', 'location']);
  const scan = original.subarray(original.indexOf(Buffer.from([0xff, 0xda])));
  assert.ok(got.bytes.includes(scan.subarray(0, scan.length - 2)), 'the picture’s data is as it was');
  assert.ok(got.bytes.includes(Buffer.from([1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6])), 'still on its side');
  assert.ok(!clean(plain).removed.length, 'cleaning twice finds nothing more');
});

test('a PNG loses its text and time and keeps its picture', () => {
  const original = picture('b.png');
  const end = original.length - 12;
  const chunk = (type, data) => { const c = Buffer.alloc(12 + data.length); c.writeUInt32BE(data.length, 0); c.write(type, 4, 'latin1'); Buffer.from(data).copy(c, 8); return c; };
  const got = clean(Buffer.concat([original.subarray(0, end), chunk('tEXt', 'Author\0Secret'), chunk('eXIf', exif(1)), chunk('tIME', '1234567'), original.subarray(end), Buffer.from('Secret')]));
  assert.ok(!got.bytes.includes('Secret'));
  assert.deepStrictEqual(got.bytes, clean(original).bytes);
  assert.ok(got.removed.includes('location') && got.removed.includes('text notes'));
});

test('a WebP loses its Exif and XMP, and the header says so', () => {
  const part = (type, data) => { const head = Buffer.alloc(8); head.write(type, 'latin1'); head.writeUInt32LE(data.length, 4); return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]); };
  const body = Buffer.concat([Buffer.from('WEBP'), part('VP8X', Buffer.from([0x0c, 0, 0, 0, 1, 0, 0, 1, 0, 0])), part('VP8L', Buffer.from('pixels')), part('EXIF', exif(1)), part('XMP ', Buffer.from('Secret'))]);
  const head = Buffer.from('RIFF\0\0\0\0', 'latin1');
  head.writeUInt32LE(body.length, 4);
  const got = clean(Buffer.concat([head, body]));
  assert.ok(!got.bytes.includes('Secret') && !got.bytes.includes('SecretCam'));
  assert.strictEqual(got.bytes[20], 0);
  assert.strictEqual(got.bytes.readUInt32LE(4), got.bytes.length - 8);
  assert.ok(got.bytes.includes('pixels'));
});

test('a damaged file is refused, and another kind is left to Save a Copy', () => {
  assert.throws(() => clean(picture('a.jpg').subarray(0, 40)), /damaged/);
  assert.throws(() => clean(picture('b.png').subarray(0, 30)), /damaged/);
  assert.strictEqual(clean(Buffer.from('GIF89a, not one of these')), null);
});
