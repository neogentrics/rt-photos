'use strict';
// Saving a copy: the open picture is never written over, and a copy is written whole or not at all.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { withEnding, suggested, sameFile, writeCopy } = require('../src/main/save');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-save-'));
const at = (name) => path.join(dir, name);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13]);
fs.writeFileSync(at('photo.png'), 'the original');

test('the name offered is free, beside the original, and has the right ending', async () => {
  assert.strictEqual(await suggested(at('photo.png'), 'png'), at('photo copy.png'));
  fs.writeFileSync(at('photo copy.png'), 'x');
  assert.strictEqual(await suggested(at('photo.png'), 'png'), at('photo copy 2.png'));
  assert.strictEqual(withEnding(at('a.JPEG'), 'jpg'), at('a.JPEG'));
  assert.strictEqual(withEnding(at('a'), 'webp'), at('a.webp'));
  assert.strictEqual(withEnding(at('a.png'), 'jpg'), at('a.png.jpg'));
});

test('the open picture is never written over, however it is named or linked', async () => {
  const original = at('photo.png');
  const names = [original, path.join(dir, '.', 'photo.png')];
  fs.linkSync(original, at('same-file.png'));
  names.push(at('same-file.png'));
  if (process.platform !== 'win32') { fs.symlinkSync(original, at('link.png')); names.push(at('link.png')); }
  for (const name of names) {
    assert.ok(await sameFile(name, original), name);
    await assert.rejects(writeCopy(name, PNG, original, 'png'), /never writes over/, name);
  }
  assert.strictEqual(fs.readFileSync(original, 'utf8'), 'the original');
});

test('a copy is written whole; anything that is not the kind asked for is refused; nothing is left behind', async () => {
  await writeCopy(at('new.png'), PNG, at('photo.png'), 'png');
  assert.deepStrictEqual([...fs.readFileSync(at('new.png'))], [...PNG]);
  await assert.rejects(writeCopy(at('bad.jpg'), PNG, at('photo.png'), 'jpg'), /couldn’t be made/);
  await assert.rejects(writeCopy(at('bad.gif'), PNG, at('photo.png'), 'gif'), /couldn’t be made/);
  await assert.rejects(writeCopy(path.join(dir, 'no-such-folder', 'a.png'), PNG, at('photo.png'), 'png'), /couldn’t be saved/);
  assert.deepStrictEqual(fs.readdirSync(dir).filter((n) => n.endsWith('.part')), []);
});
