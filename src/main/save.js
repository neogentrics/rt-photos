'use strict';
// Saving a copy. The page draws the copy and hands over its bytes; where it goes is chosen by the person in the system's own
// Save box. The one rule: the picture that is open is never written over, however its name is spelled or linked.
const fs = require('node:fs/promises');
const path = require('node:path');

// What can be written: the name shown, the endings it may have, and how such a file begins.
const KINDS = {
  jpg: ['JPEG', ['jpg', 'jpeg'], (b) => b[0] === 0xff && b[1] === 0xd8],
  png: ['PNG', ['png'], (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  webp: ['WebP', ['webp'], (b) => Buffer.from(b.subarray(8, 12)).toString('latin1') === 'WEBP'],
};

const endsAs = (file, kind) => KINDS[kind][1].includes(path.extname(file).slice(1).toLowerCase());

/** The chosen name with the right ending: a Save box on Linux adds none. */
const withEnding = (file, kind) => (endsAs(file, kind) ? file : `${file}.${kind}`);

const found = async (file) => { try { return await fs.stat(file, { bigint: true }); } catch { return null; } };

/** "holiday copy.png" beside the original, or "holiday copy 2.png" and so on: a name nothing has yet. */
async function suggested(source, kind) {
  const stem = path.join(path.dirname(source), path.basename(source, path.extname(source)));
  for (let n = 1; n < 100; n += 1) {
    const name = `${stem} copy${n > 1 ? ` ${n}` : ''}.${kind}`;
    if (!(await found(name))) return name;
  }
  return `${stem} copy.${kind}`;
}

/** Whether two names lead to one file: by the disk's own number for it, which sees through links and letter case. */
async function sameFile(a, b) {
  if (path.resolve(a) === path.resolve(b)) return true;
  const [x, y] = [await found(a), await found(b)];
  return Boolean(x && y && x.dev === y.dev && x.ino === y.ino && x.ino !== 0n);
}

/** Writes the copy, whole or not at all. Throws a plain message. */
async function writeCopy(target, bytes, source, kind) {
  if (!KINDS[kind] || !(bytes instanceof Uint8Array) || bytes.length < 12 || !KINDS[kind][2](bytes)) throw new Error('The copy couldn’t be made.');
  if (await sameFile(target, source)) throw new Error('That is the picture you have open. RT Photos never writes over it: choose another name.');
  const part = `${target}.${process.pid}.part`;
  try {
    await fs.writeFile(part, bytes, { flag: 'wx' });
    await fs.rename(part, target);
  } catch (err) {
    await fs.rm(part, { force: true }).catch(() => {});
    throw new Error(err.code === 'EACCES' || err.code === 'EPERM' || err.code === 'EROFS' ? 'You don’t have permission to save there.' : err.code === 'ENOSPC' ? 'There isn’t enough room on that disk.' : 'The copy couldn’t be saved there.');
  }
}

/** A name in `folder` that nothing has yet: "holiday.jpg", then "holiday 2.jpg" and so on. */
async function unused(folder, source, kind) {
  const stem = path.join(folder, path.basename(source, path.extname(source)));
  for (let n = 1; n < 1000; n += 1) {
    const name = `${stem}${n > 1 ? ` ${n}` : ''}.${kind}`;
    if (!(await found(name))) return name;
  }
  throw new Error('There are too many files of that name there.');
}

module.exports = { KINDS, withEnding, suggested, sameFile, unused, writeCopy };
