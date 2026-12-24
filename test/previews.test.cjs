'use strict';
// Camera and artist files. PSD, PSB, DDS, HDR and EXR in test/previews/ were written by ImageMagick, so those readers are
// checked against files they did not write; the camera and package files are put together by scripts/make-test-camera.py.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Embedded, Raster, decoders } = require('./decoders.cjs');
const { sniff, refusal } = require('../src/main/sniff');

const dir = path.join(__dirname, 'previews');
const read = (name) => new Uint8Array(fs.readFileSync(path.join(dir, name)));
const file = (name) => fs.readFileSync(path.join(dir, name));
const W = 64; const H = 48;
const BLOCKS = [[220, 40, 40], [40, 180, 40], [40, 40, 220], [128, 128, 128]];
const AT = [[16, 12], [48, 12], [16, 36], [48, 36]];                 // the middle of each block
const pixel = (got, [x, y]) => Array.from(got.rgba.subarray((y * got.width + x) * 4, (y * got.width + x) * 4 + 4));
const near = (have, want, by, what) => assert.ok(want.every((v, i) => Math.abs(have[i] - v) <= by), `${what}: got ${have}, wanted ${want}`);

function blocks(got, by, name, alpha = () => 255) {
  assert.deepStrictEqual([got.width, got.height], [W, H], name);
  AT.forEach((at, i) => near(pixel(got, at), [...BLOCKS[i], alpha(at[0])], by, `${name} block ${i}`));
}

test('Photoshop: the flattened picture, as ImageMagick wrote it', async () => {
  for (const name of ['rgb.psd', 'rgb-raw.psd', 'rgb16.psd', 'rgb.psb']) {
    assert.strictEqual(sniff(file(name)).format, 'psd', name);
    blocks(await decoders.psd(read(name)), 1, name);
  }
  blocks(await decoders.psd(read('see-through.psd')), 2, 'see-through.psd', (x) => (x < W / 2 ? 255 : 128));
  blocks(await decoders.psd(read('cmyk.psd')), 6, 'cmyk.psd');
  const grey = await decoders.psd(read('grey.psd'));
  for (const at of AT) { const [r, g, b] = pixel(grey, at); assert.ok(r === g && g === b && r > 20 && r < 200, `grey: ${r},${g},${b}`); }
});

test('DDS: DXT1, DXT5 and plain colour', async () => {
  blocks(await decoders.dds(read('dxt1.dds')), 8, 'dxt1');
  blocks(await decoders.dds(read('dxt5.dds')), 8, 'dxt5', (x) => (x < W / 2 ? 255 : 128));
  blocks(await decoders.dds(read('plain.dds')), 0, 'plain', (x) => (x < W / 2 ? 255 : 128));
});

test('Radiance HDR and OpenEXR come back to the colours they were made from', async () => {
  blocks(await decoders.hdr(read('light.hdr')), 3, 'hdr');
  for (const name of ['zip.exr', 'zips.exr', 'rle.exr', 'raw.exr']) blocks(await decoders.exr(read(name)), 2, name);
  await assert.rejects(decoders.exr(read('piz.exr')), /PIZ/);
});

test('a camera file shows the largest ordinary JPEG in it, never the sensor data', async () => {
  for (const name of ['camera.nef', 'camera.arw', 'camera.dng', 'camera-turned.cr2', 'camera.orf', 'camera.rw2', 'camera.raf', 'camera-turned.cr3']) {
    assert.strictEqual(sniff(file(name)).format, 'raw', name);
    const got = await Embedded.open(read(name), 'raw');
    assert.strictEqual(got.mime, 'image/jpeg');
    const jpeg = Embedded.largestJpeg(got.bytes);
    assert.deepStrictEqual([jpeg.width, jpeg.height], [W, H], name);
  }
  // Canon's two kinds say which way up outside the preview: it is written onto the preview.
  for (const name of ['camera-turned.cr2', 'camera-turned.cr3']) {
    const { bytes } = await Embedded.open(read(name), 'raw');
    assert.strictEqual(String.fromCharCode(...bytes.subarray(6, 10)), 'Exif', name);
    assert.strictEqual(Embedded.orientationIn(bytes.subarray(12)), name.endsWith('cr2') ? 6 : 8, name);
  }
  assert.strictEqual(sniff(file('camera-no-preview.dng')).format, 'raw');
  await assert.rejects(Embedded.open(read('camera-no-preview.dng'), 'raw'), /no preview/);
});

test('packages and Mac icons give up the picture inside', async () => {
  for (const [name, format] of [['drawing.ora', 'ora'], ['painting.kra', 'kra'], ['layout.sketch', 'sketch'], ['art.procreate', 'procreate'], ['app.icns', 'icns']]) {
    assert.strictEqual(sniff(file(name)).format, format, name);
    const got = await Embedded.open(read(name), format);
    const head = Buffer.from(got.bytes);
    assert.deepStrictEqual([got.mime, head.readUInt32BE(16), head.readUInt32BE(20)], ['image/png', W, H], name);
  }
  await assert.rejects(Embedded.open(read('empty.ora'), 'ora'), /without a flattened picture/);
  // Any other zip is not a picture.
  assert.strictEqual(sniff(Buffer.from('PK\x03\x04' + '\0'.repeat(60))).format, null);
});

// Each file cut short at many places, and with bytes changed: always a plain refusal or a picture, never a crash or a hang.
test('damaged camera and artist files are refused plainly', async () => {
  let seed = 7;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const started = Date.now();
  let tried = 0;
  for (const name of fs.readdirSync(dir)) {
    const whole = read(name);
    const format = sniff(Buffer.from(whole)).format;
    const open = Embedded.KINDS.has(format) ? (b) => Embedded.open(b, format) : (b) => decoders[format](b, { maxPixels: 1e6 });
    const hurt = [];
    for (let i = 1; i < 40; i += 1) hurt.push(whole.slice(0, Math.floor((whole.length * i) / 40)));
    for (let i = 0; i < 200; i += 1) {
      const copy = whole.slice();
      for (let k = 1 + random(6); k; k -= 1) copy[random(Math.min(copy.length, k % 2 ? 200 : copy.length))] = random(256);
      hurt.push(copy);
    }
    for (const bytes of hurt) {
      tried += 1;
      try { sniff(Buffer.from(bytes)); refusal(sniff(Buffer.from(bytes))); await open(bytes); } catch (err) {
        assert.ok(err instanceof Raster.PictureError || /damaged|invalid|incorrect/i.test(err.message), `${name}: ${err.constructor.name}: ${err.message}\n${err.stack}`);
      }
    }
  }
  assert.ok(tried > 4000, String(tried));
  assert.ok(Date.now() - started < 60000);
});
