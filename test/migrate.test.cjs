'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { oldFolder, copyOldSettings, readSettings } = require('../src/main/migrate');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rp-migrate-'));
const put = (dir, text) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'settings.json'), text); };

test('the old settings are copied once, and the old folder is left exactly as it was', () => {
  const root = temp();
  const old = path.join(root, 'Recon Photos');
  const fresh = path.join(root, 'RT Photos');
  put(old, '{"theme":"light","look":"crystal","updates":"yes"}');
  const before = fs.readFileSync(path.join(old, 'settings.json'));
  assert.strictEqual(copyOldSettings(old, fresh), 'copied');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(fresh, 'settings.json'), 'utf8')), { theme: 'light', look: 'crystal', updates: 'yes' });
  assert.deepStrictEqual(fs.readFileSync(path.join(old, 'settings.json')), before);
  // The person changes a setting in the new app; the next start does not bring the old one back
  put(fresh, '{"theme":"dark"}');
  assert.strictEqual(copyOldSettings(old, fresh), 'already there');
  assert.deepStrictEqual(readSettings(old, fresh), { theme: 'dark' });
  assert.deepStrictEqual(fs.readFileSync(path.join(old, 'settings.json')), before);
});

test('nothing old, a damaged old file, or the same folder: nothing is made up and nothing fails', () => {
  const root = temp();
  const old = path.join(root, 'Recon Photos');
  const fresh = path.join(root, 'RT Photos');
  assert.strictEqual(copyOldSettings(old, fresh), 'nothing to copy');
  assert.deepStrictEqual(readSettings(old, fresh), {});
  put(old, '{ not json');
  assert.strictEqual(copyOldSettings(old, fresh), 'could not copy');
  assert.strictEqual(fs.existsSync(path.join(fresh, 'settings.json')), false);
  assert.deepStrictEqual(readSettings(old, fresh), {});
  assert.strictEqual(copyOldSettings('', fresh), 'same folder');
});

test('if the copy could not be made, the old settings are read as a fallback', () => {
  const root = temp();
  const old = path.join(root, 'Recon Photos');
  put(old, '{"theme":"sepia"}');
  assert.deepStrictEqual(readSettings(old, path.join(root, 'RT Photos')), { theme: 'sepia' });
});

test('the old folder is named from the old product, and an app that is the old one has none', () => {
  assert.strictEqual(oldFolder('/data', '/data/RT Photos', {}), path.join('/data', 'Recon Photos'));
  assert.strictEqual(oldFolder('/data', '/data/Recon Photos', {}), '');
  assert.strictEqual(oldFolder('/data', '/data/RT Photos', { RPHOTOS_OLD_DATA: '/elsewhere' }), '/elsewhere');
});
