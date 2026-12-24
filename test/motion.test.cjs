'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Motion = require('../src/renderer/motion.js');
const { clipBeside } = require('../src/main/folder.js');

const file = (name) => path.join(__dirname, 'motion', name);
const read = (name) => fs.readFileSync(file(name));

test('the video inside a motion photo is found, in each of the three ways phones mark it', () => {
  for (const name of ['motion.jpg', 'microvideo.jpg', 'samsung.jpg']) {
    const bytes = read(name);
    const found = Motion.find(bytes);
    assert.ok(found, name);
    assert.strictEqual(bytes.subarray(found.start + 4, found.start + 8).toString(), 'ftyp', name);
    assert.strictEqual(found.end, bytes.length, name);
  }
});

test('a photo with no video, or with notes that point outside the file or at nothing, gives none', () => {
  assert.strictEqual(Motion.find(read('still.jpg')), null);
  assert.strictEqual(Motion.find(read('lying.jpg')), null);
  const cut = read('motion.jpg');
  assert.strictEqual(Motion.find(cut.subarray(0, cut.length - 10)), null);
  assert.strictEqual(Motion.find(Buffer.from('MotionPhoto_Data')), null);
  assert.strictEqual(Motion.find(Buffer.alloc(0)), null);
});

test('a Live Photo is a picture and a short film of one name', async () => {
  assert.strictEqual(await clipBeside(file('IMG_0001.JPG')), file('IMG_0001.MOV'));
  assert.strictEqual(await clipBeside(file('still.jpg')), null);
  assert.strictEqual(await clipBeside(file('IMG_0001.MOV')), null);
  assert.strictEqual(await clipBeside(file('IMG_0001.JPG'), 10), null);       // too large to be a Live Photo's clip
});
