'use strict';
// Rename, move and copy the open picture, with its Live Photo clip if it has one. Nothing here ever writes over a file. The
// only file removed is one that a move has just copied to another disk and read back, byte for byte. Deleting is the
// system's Trash (main.js), never here.
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { sameFile } = require('./save');
const { clipBeside } = require('./folder');

/** A refusal or a failure, in words for the person. */
class Refused extends Error {}
const taken = (file) => new Refused(`There is already a file called “${path.basename(file)}” there. Nothing was changed.`);
const PLAIN = {
  EACCES: 'You don’t have permission to change files there.', EPERM: 'You don’t have permission to change files there.', EROFS: 'That disk can only be read.',
  ENOSPC: 'There isn’t enough room on that disk.', ENOENT: 'The file is no longer there.', ENAMETOOLONG: 'That name is too long.', EBUSY: 'Another program is using the file.',
};
const plain = (err) => (err instanceof Refused ? err : new Refused(PLAIN[err.code] || 'That couldn’t be done. Nothing was changed.'));
const exists = async (file) => { try { await fs.lstat(file); return true; } catch (err) { if (err.code === 'ENOENT') return false; throw err; } };

/** Why this can't be a picture's name (without its ending), or null. */
function badName(stem, platform = process.platform) {
  if (typeof stem !== 'string' || !stem.trim()) return 'Type a name.';
  if (/[/\\\u0000-\u001f]/.test(stem)) return 'A name can’t hold / or \\.';
  if (stem.startsWith('.')) return 'A name that starts with a dot would be hidden. Start it with something else.';
  if (platform === 'win32') {
    if (/[<>:"|?*]/.test(stem)) return 'Windows doesn’t allow < > : " | ? * in a name.';
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem)) return 'Windows keeps that name for itself. Choose another.';
    if (/[. ]$/.test(stem)) return 'Windows doesn’t allow a name ending in a dot or a space.';
  }
  return null;
}

/** The clip that goes where the picture goes: none when another picture of the same name shares it. */
async function ownClip(file) {
  const clip = await clipBeside(file);
  if (!clip) return null;
  const stem = (name) => name.slice(0, -path.extname(name).length).toLowerCase();
  const names = await fs.readdir(path.dirname(file)).catch(() => []);
  const shared = names.some((n) => n !== path.basename(file) && /\.(jpe?g|heic|heif)$/i.test(n) && stem(n) === stem(path.basename(file)));
  return shared ? null : clip;
}

async function identical(a, b) {
  const [x, y] = [await fs.open(a, 'r'), await fs.open(b, 'r')];
  try {
    const [one, two] = [Buffer.alloc(1 << 20), Buffer.alloc(1 << 20)];
    for (;;) {
      const [{ bytesRead: n }, { bytesRead: m }] = [await x.read(one, 0, one.length), await y.read(two, 0, two.length)];
      if (n !== m || !one.subarray(0, n).equals(two.subarray(0, m))) return false;
      if (!n) return true;
    }
  } finally { await x.close(); await y.close(); }
}

/** A copy under a name nothing has, keeping the date the file was changed. */
async function copyNew(from, to) {
  try { await fs.copyFile(from, to, constants.COPYFILE_EXCL); } catch (err) { throw err.code === 'EEXIST' ? taken(to) : err; }
  const { atime, mtime } = await fs.stat(from);
  await fs.utimes(to, atime, mtime).catch(() => {});
}

/** To another disk: copy, read both back, and only then take the old one away. */
async function moveAcross(from, to) {
  await copyNew(from, to);
  try {
    if (!(await identical(from, to))) throw new Refused('The copy did not match the file, so nothing was moved.');
    await fs.unlink(from);
  } catch (err) {
    await fs.rm(to, { force: true }).catch(() => {});      // the copy made a moment ago; the file itself is still in its place
    throw err;
  }
}

/** Moves or renames one file without ever replacing another. */
async function moveOne(from, to, fsx = fs) {
  const link = (await fsx.lstat(from)).isSymbolicLink() ? null : fsx.link;
  if (link) {
    try {
      await link(from, to);                                // refuses, in one step, a name that is taken
      try { await fsx.unlink(from); } catch (err) { await fsx.unlink(to).catch(() => {}); throw err; }
      return;
    } catch (err) {
      if (err.code === 'EEXIST') throw taken(to);
      if (err.code === 'EXDEV') { await moveAcross(from, to); return; }
      if (await exists(to)) throw err;
      // this disk has no such links (a memory card, some network folders): a look, then an ordinary rename
    }
  } else if (await exists(to)) throw taken(to);
  try { await fsx.rename(from, to); } catch (err) { if (err.code !== 'EXDEV') throw err; await moveAcross(from, to); }
}

/** The files and where each would go, after checking that every place is free: nothing starts unless all of it can. */
async function places(file, folder, stem) {
  const clip = await ownClip(file);
  const to = (source) => path.join(folder, stem === null ? path.basename(source) : `${stem}${path.extname(source)}`);
  const pairs = [file, clip].filter(Boolean).map((source) => [source, to(source)]);
  for (const [source, target] of pairs) {
    if (source !== target && (await exists(target)) && !(source.toLowerCase() === target.toLowerCase() && await sameFile(source, target))) throw taken(target);
  }
  return pairs;
}

async function relocate(pairs) {
  const done = [];
  try {
    for (const [from, to] of pairs) {
      if (from === to) continue;
      // Only the letters' case differs, and the disk calls them one file: a plain rename.
      if (from.toLowerCase() === to.toLowerCase() && await sameFile(from, to)) await fs.rename(from, to);
      else await moveOne(from, to);
      done.push([from, to]);
    }
  } catch (err) {
    for (const [from, to] of done.reverse()) await moveOne(to, from).catch(() => {});
    throw err;
  }
}

/** A new name for the picture, its ending kept. Gives the new path. */
async function rename(file, stem) {
  const wrong = badName(stem);
  if (wrong) throw new Refused(wrong);
  try {
    const pairs = await places(file, path.dirname(file), stem);
    await relocate(pairs);
    return pairs[0][1];
  } catch (err) { throw plain(err); }
}

/** Into another folder. Gives the new path. */
async function move(file, folder) {
  if (path.resolve(folder) === path.dirname(path.resolve(file))) throw new Refused('The picture is already in that folder.');
  try {
    const pairs = await places(file, folder, null);
    await relocate(pairs);
    return pairs[0][1];
  } catch (err) { throw plain(err); }
}

/** A second copy in another folder. Gives the copy's path. */
async function copy(file, folder) {
  if (path.resolve(folder) === path.dirname(path.resolve(file))) throw new Refused('The picture is already in that folder. Use Save a Copy As to make a second one here.');
  const made = [];
  try {
    const pairs = await places(file, folder, null);
    for (const [from, to] of pairs) { await copyNew(from, to); made.push(to); }
    return pairs[0][1];
  } catch (err) {
    for (const to of made) await fs.rm(to, { force: true }).catch(() => {});     // only copies made just now
    throw plain(err);
  }
}

module.exports = { rename, move, copy, badName, ownClip, moveOne, moveAcross, Refused };
