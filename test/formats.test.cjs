'use strict';
// QOI, TGA, PNM and TIFF: every sample file is read and every number compared with the picture it was made from (the formulas
// are the ones in scripts/make-test-formats.py). Then each is told apart by contents, and refused or shown as it should be.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Qoi, Tga, Pnm, Tiff, decoders } = require('./decoders.cjs');
const { sniff, refusal } = require('../src/main/sniff');

const dir = path.join(__dirname, 'formats');
const read = (name) => new Uint8Array(fs.readFileSync(path.join(dir, name)));
const W = 64; const H = 48;

const pic = (x, y) => {
  let c = y < 24 ? (x >= 32 ? [30, 180, 30] : [220, 30, 30]) : (x >= 32 ? [240, 220, 30] : [30, 30, 220]);
  if (y >= 20 && y < 28) c = [x * 4, 255 - x * 4, 128];
  if (x === 0 && y === 0) c = [255, 255, 255];
  if (y === 47 && x >= 62) c = [0, 0, 0];
  return c;
};
const alpha = (x, y) => (x < 32 ? 255 : 40 + y * 4);
const grey = (x, y) => (x === 0 && y === 0 ? 255 : (x * 4 + y * 3) & 255);
const PALETTE = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]];
const flat = (x, y) => PALETTE[((x >> 3) + (y >> 3)) % 4];
const bilevel = (x, y) => (((x >> 3) + (y >> 3)) & 1) || (x === 0 && y === 0) ? [0, 0, 0] : [255, 255, 255];
const opaque = (f) => (x, y) => [...f(x, y), 255];
const withAlpha = (x, y) => [...pic(x, y), alpha(x, y)];
const g3 = (f) => (x, y) => { const v = f(x, y); return [v, v, v, 255]; };
const five = (v) => { const q = v >> 3; return (q << 3) | (q >> 2); };

/** Compares a decoded picture with a function giving the expected [r, g, b, a] at each place. */
function same(got, expect, w = W, h = H, tolerance = 0) {
  assert.deepStrictEqual([got.width, got.height], [w, h]);
  assert.strictEqual(got.rgba.length, w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const want = expect(x, y);
      const have = Array.from(got.rgba.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));
      const off = have.some((v, i) => Math.abs(v - want[i]) > tolerance);
      if (off) assert.fail(`at ${x},${y}: got ${have} but wanted ${want}`);
    }
  }
}

const SAMPLES = {
  // [file, expected picture, tolerance]
  tiff: [
    ['rgb-plain.tif', opaque(pic)], ['rgb-lzw.tif', opaque(pic)], ['rgb-lzw-predictor.tif', opaque(pic)], ['rgb-deflate.tif', opaque(pic)],
    ['rgb-deflate-predictor.tif', opaque(pic)], ['rgb-packbits.tif', opaque(pic)], ['rgb-bigendian.tif', opaque(pic)],
    ['rgb-bigendian-plain.tif', opaque(pic)], ['rgb-strips.tif', opaque(pic)], ['rgb-tiles.tif', opaque(pic)],
    ['rgb-tiles-deflate-predictor.tif', opaque(pic)], ['rgb-planar.tif', opaque(pic)], ['rgb16-plain.tif', opaque(pic)],
    ['rgb16-predictor.tif', opaque(pic)], ['rgb16-bigendian.tif', opaque(pic)], ['rgba.tif', withAlpha], ['rgba-associated.tif', withAlpha, 3],
    ['grey8.tif', g3(grey)], ['grey8-packbits.tif', g3(grey)], ['grey8-white-is-zero.tif', g3(grey)],
    ['palette.tif', opaque(flat)], ['bilevel.tif', opaque(bilevel)], ['bilevel-packbits.tif', opaque(bilevel)],
  ],
  qoi: [['rgb.qoi', opaque(pic)], ['rgba.qoi', withAlpha]],
  tga: [
    ['rgb-plain.tga', opaque(pic)], ['rgb-rle.tga', opaque(pic)], ['rgba-plain.tga', withAlpha], ['rgba-rle.tga', withAlpha],
    ['grey.tga', g3(grey)], ['palette.tga', opaque(flat), 40], ['palette-rle.tga', opaque(flat), 40], ['rgb-topdown.tga', opaque(pic)],
    ['rgb-rightleft.tga', opaque(pic)], ['rgb-rle-across-rows.tga', opaque(pic)], ['palette-start-5.tga', opaque(flat)],
    ['with-id.tga', opaque(pic)],
    ['rgb16.tga', (x, y) => [...pic(x, y).map((v) => five(v)), 255]],
  ],
  pnm: [
    ['rgb.ppm', opaque(pic)], ['rgb16.ppm', opaque(pic)], ['grey.pgm', g3(grey)], ['rgba.pam', withAlpha], ['rgb-ascii.ppm', opaque(pic)],
    ['grey-ascii.pgm', g3(grey)], ['bilevel.pbm', opaque(bilevel)], ['bilevel-ascii.pbm', opaque(bilevel)], ['comments.ppm', opaque(pic)],
  ],
};

for (const [kind, list] of Object.entries(SAMPLES)) {
  for (const [file, expect, tolerance] of list) {
    test(`${file} is read exactly`, async () => {
      same(await decoders[kind](read(file), {}), expect, W, H, tolerance || 0);
    });
  }
}

test('small pictures of the odd kinds', async () => {
  const one = async (kind, file, opts) => Array.from((await decoders[kind](read(file), opts)).rgba);
  assert.deepStrictEqual(await one('pnm', 'pam-grey-alpha.pam'), [10, 10, 10, 255, 200, 200, 200, 128]);
  assert.deepStrictEqual(await one('pnm', 'pam-bw.pam'), [255, 255, 255, 255, 0, 0, 0, 255]);
  assert.deepStrictEqual(await one('pnm', 'rgb-maxval-100.ppm'), [255, 128, 0, 255, 0, 255, 64, 255]);
  // P1, "10100101": four across and two down, and 1 is black
  assert.deepStrictEqual(await one('pnm', 'bilevel-nospaces.pbm'), [0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255]);
  // an extra sample that the file does not call alpha is left out
  assert.deepStrictEqual(await one('tiff', 'rgb-extra-unspecified.tif'), [10, 20, 30, 255, 40, 50, 60, 255]);
  const grey4 = await decoders.tiff(read('grey4.tif'), {});
  same(grey4, (x, y) => { const v = (grey(x, y) >> 4) * 17; return [v, v, v, 255]; });
  const grey2 = await decoders.tiff(read('grey2.tif'), {});
  same(grey2, (x, y) => { const v = (grey(x, y) >> 6) * 85; return [v, v, v, 255]; });
  const p4 = await decoders.tiff(read('palette4.tif'), {});
  assert.deepStrictEqual(Array.from(p4.rgba.subarray(0, 16)), [...PALETTE[0], 255, ...PALETTE[1], 255, ...PALETTE[2], 255, ...PALETTE[3], 255]);
});

test('a TIFF’s way-up tag is reported, and the file’s pages are counted and read one at a time', async () => {
  assert.strictEqual((await Tiff.decode(read('orientation-6.tif'), {})).orientation, 6);
  assert.strictEqual((await Tiff.decode(read('rgb-orientation-3.tif'), {})).orientation, 3);
  assert.strictEqual((await Tiff.decode(read('rgb-plain.tif'), {})).orientation, 1);
  assert.strictEqual(Tiff.count(read('pages-3.tif')), 3);
  const [one, two, three] = [0, 1, 2].map((page) => Tiff.decode(read('pages-3.tif'), { page }));
  same(await one, opaque(pic));
  same(await two, opaque(flat));
  const small = await three;
  assert.deepStrictEqual([small.width, small.height, small.page, small.pages], [32, 24, 2, 3]);
  const plain = [0, 1, 2].map((page) => Tiff.decode(read('pages-plain.tif'), { page }));
  assert.deepStrictEqual((await Promise.all(plain)).map((p) => p.rgba[0]), [10, 120, 240]);
  await assert.rejects(Tiff.decode(read('pages-3.tif'), { page: 3 }), /no such page/);
});

test('kinds of TIFF that don’t open yet say what they are', async () => {
  await assert.rejects(Tiff.decode(read('cmyk.tif'), {}), /CMYK colours, which RT Photos can’t open yet/);
  await assert.rejects(Tiff.decode(read('fax-group4.tif'), {}), /CCITT fax compression, which RT Photos can’t open yet/);
  await assert.rejects(Tiff.decode(read('bigtiff.tif'), {}), /BigTIFF/);
});

test('the file’s own bytes are never changed while it is read', async () => {
  for (const file of ['rgb-lzw-predictor.tif', 'rgb-plain.tif', 'rgb16-predictor.tif', 'rgb-planar.tif']) {
    const bytes = read(file);
    const before = Buffer.from(bytes);
    await Tiff.decode(bytes, {});
    assert.ok(Buffer.from(bytes).equals(before), file);
  }
});

test('every sample is told by its contents, with its size and page count', () => {
  const all = { tiff: 'TIFF', qoi: 'QOI', tga: 'TGA', pnm: 'PNM' };
  for (const [kind, list] of Object.entries(SAMPLES)) {
    for (const [file] of list) {
      const info = sniff(Buffer.from(read(file)));
      assert.strictEqual(info.label, all[kind], file);
      assert.deepStrictEqual([info.width, info.height], [W, H], file);
      assert.strictEqual(refusal(info), null, file);
    }
  }
  assert.strictEqual(sniff(Buffer.from(read('pages-3.tif'))).frames, 3);
  assert.strictEqual(sniff(Buffer.from(read('rgb-jpeg-tiles.tif'))).label, 'TIFF');
  // a TIFF with pages of different sizes counts the largest
  assert.deepStrictEqual([sniff(Buffer.from(read('pages-3.tif'))).width, sniff(Buffer.from(read('pages-3.tif'))).height], [W, H]);
  assert.match(refusal(sniff(Buffer.from(read('bigtiff.tif')))), /BigTIFF/);
  for (const file of ['cmyk.tif', 'fax-group4.tif']) assert.strictEqual(refusal(sniff(Buffer.from(read(file)))), null, 'said when it is opened');
});

test('a file named for one kind but holding another is told by what is inside', () => {
  assert.strictEqual(sniff(Buffer.from(read('rgb.qoi'))).label, 'QOI');
  assert.strictEqual(sniff(Buffer.from(read('rgb-plain.tga'))).label, 'TGA');
  assert.strictEqual(sniff(Buffer.from(read('rgb.ppm'))).label, 'PNM');
  // not a TGA: right-looking first bytes are not enough
  assert.strictEqual(sniff(Buffer.from('hello, I am not a picture, only some text of about this length')).format, null);
  assert.strictEqual(sniff(Buffer.alloc(100)).format, null);
});

test('a TIFF\u2019s colour profile is handed back only when it fits the picture', async () => {
  const swapped = await Tiff.decode(read('profile-swapped.tif'), {});
  assert.deepStrictEqual([swapped.grey, String.fromCharCode(...swapped.icc.subarray(16, 20))], [false, 'RGB ']);
  const grey = await Tiff.decode(read('profile-grey-linear.tif'), {});
  assert.deepStrictEqual([grey.grey, String.fromCharCode(...grey.icc.subarray(16, 20))], [true, 'GRAY']);
  assert.strictEqual((await Tiff.decode(read('profile-damaged.tif'), {})).icc.length, 220);   // the engine is left to refuse it
  assert.strictEqual((await Tiff.decode(read('rgb-lzw.tif'), {})).icc, undefined);
});
