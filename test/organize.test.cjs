'use strict';
// Rename, move and copy: nothing is ever written over, and nothing is lost when something goes wrong.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const organize = require('../src/main/organize');

async function folder(t, files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rtphotos-organize-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, 'other'));
  for (const [name, text] of Object.entries(files)) await fs.writeFile(path.join(dir, name), text);
  return dir;
}
const list = async (dir) => (await fs.readdir(dir, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name).sort();
const text = (...parts) => fs.readFile(path.join(...parts), 'utf8');

test('rename keeps the ending and the contents, and a Live Photo clip goes along', async (t) => {
  const dir = await folder(t, { 'a.jpg': 'picture', 'a.mov': 'clip', 'b.png': 'other' });
  assert.strictEqual(await organize.rename(path.join(dir, 'a.jpg'), 'beach'), path.join(dir, 'beach.jpg'));
  assert.deepStrictEqual(await list(dir), ['b.png', 'beach.jpg', 'beach.mov']);
  assert.strictEqual(await text(dir, 'beach.jpg'), 'picture');
  await organize.rename(path.join(dir, 'beach.jpg'), 'Beach');
  assert.deepStrictEqual(await list(dir), ['Beach.jpg', 'Beach.mov', 'b.png'], 'only the case changed');
});

test('a taken name stops everything, the clip’s too, and nothing changes', async (t) => {
  const dir = await folder(t, { 'a.jpg': 'picture', 'a.mov': 'clip', 'b.jpg': 'keep me', 'c.mov': 'keep me too' });
  for (const name of ['b', 'c']) await assert.rejects(organize.rename(path.join(dir, 'a.jpg'), name), /already a file called/);
  assert.deepStrictEqual(await list(dir), ['a.jpg', 'a.mov', 'b.jpg', 'c.mov']);
  assert.strictEqual(await text(dir, 'b.jpg'), 'keep me');
  assert.strictEqual(await text(dir, 'c.mov'), 'keep me too');
});

test('a clip two pictures share stays where it is', async (t) => {
  const dir = await folder(t, { 'a.jpg': '1', 'a.heic': '2', 'a.mov': 'clip' });
  await organize.rename(path.join(dir, 'a.jpg'), 'z');
  assert.deepStrictEqual(await list(dir), ['a.heic', 'a.mov', 'z.jpg']);
});

test('names that would lose or hide the file are refused', () => {
  for (const bad of ['', '   ', '../up', 'a/b', 'a\\b', '.hidden', 'x\u0000y']) assert.ok(organize.badName(bad, 'linux'), JSON.stringify(bad));
  for (const bad of ['a:b', 'what?', 'CON', 'nul.backup', 'dot.', 'space ']) assert.ok(organize.badName(bad, 'win32'), bad);
  for (const good of ['beach', 'Été 2026', 'a.b', '(1)']) assert.strictEqual(organize.badName(good, 'win32'), null, good);
});

test('move and copy go to another folder and never replace what is there', async (t) => {
  const dir = await folder(t, { 'a.jpg': 'picture', 'a.mov': 'clip', 'b.jpg': 'b' });
  const other = path.join(dir, 'other');
  await organize.copy(path.join(dir, 'a.jpg'), other);
  assert.deepStrictEqual(await list(other), ['a.jpg', 'a.mov']);
  await assert.rejects(organize.copy(path.join(dir, 'a.jpg'), other), /already a file called/);
  await assert.rejects(organize.move(path.join(dir, 'a.jpg'), other), /already a file called/);
  await assert.rejects(organize.copy(path.join(dir, 'a.jpg'), dir), /already in that folder/);
  await assert.rejects(organize.move(path.join(dir, 'a.jpg'), dir), /already in that folder/);
  assert.deepStrictEqual(await list(dir), ['a.jpg', 'a.mov', 'b.jpg'], 'nothing moved');
  await organize.move(path.join(dir, 'b.jpg'), other);
  assert.deepStrictEqual(await list(dir), ['a.jpg', 'a.mov']);
  assert.strictEqual(await text(other, 'b.jpg'), 'b');
});

test('a disk without links still renames, and still never replaces', async (t) => {
  const dir = await folder(t, { 'a.jpg': 'picture', 'b.jpg': 'keep me' });
  const noLinks = { ...fs, link: async () => { throw Object.assign(new Error('no links here'), { code: 'EPERM' }); } };
  await organize.moveOne(path.join(dir, 'a.jpg'), path.join(dir, 'c.jpg'), noLinks);
  assert.deepStrictEqual(await list(dir), ['b.jpg', 'c.jpg']);
  await assert.rejects(organize.moveOne(path.join(dir, 'c.jpg'), path.join(dir, 'b.jpg'), noLinks));
  assert.strictEqual(await text(dir, 'b.jpg'), 'keep me');
  assert.strictEqual(await text(dir, 'c.jpg'), 'picture');
});

test('a move to another disk takes the old file away only after the copy reads back the same', async (t) => {
  const dir = await folder(t, { 'a.jpg': 'x'.repeat(3 << 20), 'b.jpg': 'keep me' });
  await organize.moveAcross(path.join(dir, 'a.jpg'), path.join(dir, 'other', 'a.jpg'));
  assert.deepStrictEqual(await list(dir), ['b.jpg']);
  assert.strictEqual((await fs.stat(path.join(dir, 'other', 'a.jpg'))).size, 3 << 20);
  await assert.rejects(organize.moveAcross(path.join(dir, 'b.jpg'), path.join(dir, 'other', 'a.jpg')), /already a file called/);
  assert.strictEqual(await text(dir, 'b.jpg'), 'keep me');
});

test('nothing in the app removes a picture except the system’s Trash', async () => {
  const main = await fs.readFile(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  assert.match(main, /shell\.trashItem/);
  assert.doesNotMatch(main, /unlink|rmSync\((?!recentFile)|fs\.promises\.rm\(/);
});
