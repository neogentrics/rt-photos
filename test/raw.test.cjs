'use strict';
// LibRaw as we ship it (src/renderer/vendor/libraw), developing little DNG files made here (scripts/make-test-camera.py).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Raw = require('../src/renderer/raw.js');
const LibRaw = require('../src/renderer/vendor/libraw/libraw.js');

const read = (name) => fs.readFileSync(path.join(__dirname, 'previews', name));
const THUMB = { width: 16, height: 12 };
const at = (got, x, y) => [...got.pixels.subarray(4 * (y * got.width + x), 4 * (y * got.width + x) + 4)];
// Developing brightens a picture as it sees fit, so a block is told by which colour leads.
const leads = ([r, g, b]) => (r > 2 * g && r > 2 * b ? 'red' : g > 2 * r && g > 2 * b ? 'green' : b > 2 * r && b > 2 * g ? 'blue' : 'grey');
const corners = (got) => [[1, 1], [3, 1], [1, 3], [3, 3]].map(([x, y]) => leads(at(got, (x * got.width) >> 2, (y * got.height) >> 2)));
const develop = async (bytes, options) => Raw.develop(await LibRaw(), bytes, { maxPixels: 120e6, preview: THUMB, ...options });

test('a photo whose preview is far smaller is developed at full size, in its own colours', async () => {
  const got = await develop(read('camera-small-preview.dng'));
  assert.deepStrictEqual([got.width, got.height, got.pixels.length], [128, 96, 128 * 96 * 4]);
  assert.deepStrictEqual(corners(got), ['red', 'green', 'blue', 'grey']);
  assert.strictEqual(at(got, 1, 1)[3], 255);
});

test('a photo taken on its side comes out the right way up', async () => {
  const got = await develop(read('camera-small-preview-turned.dng'));
  assert.deepStrictEqual([got.width, got.height], [96, 128]);
  assert.deepStrictEqual(corners(got), ['blue', 'red', 'grey', 'green']);
});

test('a preview as large as the photo is kept, and nothing is developed', async () => {
  let started = false;
  for (const preview of [{ width: 128, height: 96 }, { width: 96, height: 128 }, { width: 125, height: 94 }]) {
    assert.deepStrictEqual(await develop(read('camera-small-preview.dng'), { preview, starting: () => { started = true; } }), { keep: true, width: 128, height: 96 });
  }
  assert.strictEqual(started, false);
});

test('a photo over the size limit is not developed', async () => {
  assert.deepStrictEqual(await develop(read('camera-small-preview.dng'), { maxPixels: 1000 }), { failed: 'big', width: 128, height: 96 });
});

test('a file LibRaw doesn’t know says so', async () => {
  for (const bytes of [Buffer.alloc(4096, 7), Buffer.from('not a camera file'), read('camera.nef')]) {
    assert.strictEqual((await develop(bytes)).failed, 'unsupported');
  }
});

test('cut short or scrambled, a file gets an answer and never a wrong-sized picture', async () => {
  const whole = read('camera-small-preview.dng');
  const bad = [];
  for (let cut = 1; cut < whole.length; cut += 397) bad.push(whole.subarray(0, cut));
  for (let i = 8; i < 400; i += 5) {
    const copy = Buffer.from(whole);
    copy[i] ^= 0xff;
    bad.push(copy);
  }
  let module = await LibRaw();
  for (const bytes of bad) {
    let got;
    try { got = Raw.develop(module, bytes, { maxPixels: 1e6, preview: THUMB }); } catch {
      module = await LibRaw();      // a trap ends that copy of LibRaw, as it ends its worker in the app
      continue;
    }
    if (got.pixels) assert.strictEqual(got.pixels.length, got.width * got.height * 4);
    else assert.ok(got.keep || got.failed, JSON.stringify(got));
  }
});
