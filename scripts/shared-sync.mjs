// Takes a shared Recon Towers module into this app at a tag. The method is the one RT Audio Studio and RT Markdown Reader
// use (their scripts/core-sync.mjs), kept here as it is except that this app takes only the theme, so the recon-core
// settings are gone. scripts/theme-sync.mjs is the command to run.
//
// The copies and theme.lock are committed, so building and testing the app (and CI) never reach for the other repository:
// test/theme.test.cjs recomputes the hashes from the files here and fails if one was edited, removed or added to. It
// clones with the Git login already on this computer; no token is read, written down or printed.
//
// Never edit a file under src/renderer/shared/. Change it in recon-theme, tag it there, and run theme-sync with the new tag.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/** Every file (or anything else that isn't a folder) under `dir`, as sorted paths with forward slashes. */
function filesUnder(dir, prefix = '') {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? filesUnder(path.join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]))
    .sort();
}

/** One hash for the lot: each file's path and hash, in order. */
export function combinedHash(hashes) {
  return sha256(Object.keys(hashes).sort().map((name) => `${name} ${hashes[name]}\n`).join(''));
}

/** Where a piece's files sit under `into` (and in the clone): its own name, unless the module says every piece shares one folder. */
const folderOf = (module, piece) => (module.folder ? module.folder(piece) : piece);

/** What's wrong with the shared files in the app at `root`, in words; an empty list when they are what the lock says. */
export function verify(root, module) {
  const { repository: REPOSITORY, pieces: PIECES, into: INTO, lock: LOCK } = module;
  let lock;
  try { lock = JSON.parse(fs.readFileSync(path.join(root, LOCK), 'utf8')); } catch (err) { return [`${LOCK} can’t be read: ${err.message}`]; }
  const problems = [];
  const listed = {};
  for (const [piece, entry] of Object.entries(lock.pieces || {})) {
    for (const [name, hash] of Object.entries(entry.files || {})) listed[`${folderOf(module, piece)}/${name}`] = hash;
  }
  for (const piece of PIECES) if (!lock.pieces?.[piece]) problems.push(`${LOCK} doesn’t list ${piece}`);
  const here = {};
  for (const name of filesUnder(path.join(root, INTO))) {
    const file = path.join(root, INTO, name);
    if (!fs.lstatSync(file).isFile()) { problems.push(`${INTO}/${name} isn’t an ordinary file`); continue; }
    here[name] = sha256(fs.readFileSync(file));
    if (!listed[name]) problems.push(`${INTO}/${name} isn’t in ${LOCK}`);
  }
  for (const [name, hash] of Object.entries(listed)) {
    if (!here[name]) problems.push(`${INTO}/${name} is missing`);
    else if (here[name] !== hash) problems.push(`${INTO}/${name} was changed here: change it in ${REPOSITORY} instead`);
  }
  if (combinedHash(here) !== lock.hash) problems.push(`the hash of ${INTO} doesn’t match ${LOCK}`);
  // The packages the shared code needs are the app's to install (as build packages too: Reader bundles them in).
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const dependencies = { ...pkg.devDependencies, ...pkg.dependencies };
  for (const [piece, entry] of Object.entries(lock.pieces || {})) {
    for (const [name, range] of Object.entries(entry.dependencies || {})) {
      if (dependencies[name] !== range) problems.push(`${piece} needs ${name} ${range}; package.json has ${dependencies[name] || 'none'}`);
    }
  }
  return problems;
}

const hideLogins = (text) => String(text).replace(/\/\/[^/@\s]+@/g, '//***@');

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
  } catch (err) {
    throw new Error(`git ${args.find((a) => !a.startsWith('-') && !a.includes('=')) || ''} failed: ${hideLogins(err.stderr || err.message).trim()}`);
  }
}

/** The tag's files, read from a fresh clone: { commit, pieces: { name: { dependencies, files: { name: bytes } } } }. */
function fetchTag(tag, source, module) {
  const { repository: REPOSITORY, pieces: PIECES } = module;
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`“${tag}” isn’t a tag like v1.2.3. Shared code is only taken in at a tag.`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-sync-'));
  try {
    git(['-c', 'core.autocrlf=false', '-c', 'advice.detachedHead=false', 'clone', '--quiet', '--depth', '1', '--branch', tag, source, dir]);
    const commit = git(['-C', dir, 'rev-parse', 'HEAD']);
    // --branch takes a branch's name too, so make sure this really is the tag.
    let tagged = '';
    try { tagged = git(['-C', dir, 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`]); } catch { /* not a tag */ }
    if (tagged !== commit) throw new Error(`${tag} isn’t a tag in ${REPOSITORY}`);
    const modules = JSON.parse(fs.readFileSync(path.join(dir, 'modules.json'), 'utf8'));
    const pieces = {};
    for (const piece of PIECES) {
      const entry = modules[piece];
      if (!entry?.files?.length) throw new Error(`${tag} has no ${piece}`);
      const files = {};
      for (const name of [...entry.files].sort()) {
        // Sub-folders are allowed (a typeface's files), but every part of the path is a plain name: no "..", no leading dot.
        if (!name.split('/').every((part) => /^[A-Za-z0-9][\w.-]*$/.test(part))) throw new Error(`${piece}: “${name}” isn’t a plain file name`);
        const file = path.join(dir, folderOf(module, piece), name);
        if (!fs.lstatSync(file).isFile()) throw new Error(`${piece}/${name} isn’t an ordinary file`);
        files[name] = fs.readFileSync(file);
      }
      pieces[piece] = { dependencies: entry.dependencies || {}, files };
    }
    return { commit, pieces };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function lockFor(tag, { commit, pieces }, module) {
  const { repository, into } = module;
  const all = {};
  const out = {};
  for (const [piece, { dependencies, files }] of Object.entries(pieces)) {
    const hashes = Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha256(bytes)]));
    for (const [name, hash] of Object.entries(hashes)) all[`${folderOf(module, piece)}/${name}`] = hash;
    out[piece] = { dependencies, files: hashes };
  }
  return { source: repository, tag, commit, into, pieces: out, hash: combinedHash(all) };
}

/** Copy the tag into the app at `root` (or with `check`, only compare). Returns { lock, problems }. */
export function sync({ root, tag, source, check = false, module }) {
  const { into: INTO, lock: LOCK } = module;
  const got = fetchTag(tag, source || `https://github.com/${module.repository}.git`, module);
  const lock = lockFor(tag, got, module);
  let before = null;
  try { before = JSON.parse(fs.readFileSync(path.join(root, LOCK), 'utf8')); } catch { /* the first time */ }
  if (before?.tag === tag && before.commit !== got.commit) {
    throw new Error(`The tag ${tag} has moved: ${LOCK} has commit ${before.commit}, and the tag now points to ${got.commit}. Make a new tag instead.`);
  }
  if (check) {
    const problems = verify(root, module);
    if (JSON.stringify(before) !== JSON.stringify(lock)) problems.push(`${LOCK} isn’t what ${tag} gives`);
    return { lock, problems };
  }
  // Pieces that share a folder are cleared once, together, then written; a file in a sub-folder makes its folder.
  for (const folder of new Set(Object.keys(got.pieces).map((piece) => folderOf(module, piece)))) fs.rmSync(path.join(root, INTO, folder), { recursive: true, force: true });
  for (const [piece, { files }] of Object.entries(got.pieces)) {
    const to = path.join(root, INTO, folderOf(module, piece));
    for (const [name, bytes] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(to, name)), { recursive: true });
      fs.writeFileSync(path.join(to, name), bytes);
    }
  }
  fs.writeFileSync(path.join(root, LOCK), `${JSON.stringify(lock, null, 2)}\n`);
  return { lock, problems: verify(root, module) };
}

/** The command line, for whichever shared repository: `<script> <tag> [--check] [--source <url or folder>]`. */
export function run(module) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--source');
  const source = at === -1 ? undefined : args.splice(at, 2)[1];
  const check = args.includes('--check');
  const [tag] = args.filter((a) => a !== '--check');
  if (!tag) {
    console.error(`Usage: node ${module.script} <tag> [--check] [--source <url or folder>]`);
    process.exit(2);
  }
  try {
    const { lock, problems } = sync({ root: path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), tag, check, source, module });
    if (problems.length) {
      console.error(problems.map((p) => `✖ ${p}`).join('\n'));
      process.exit(1);
    }
    console.log(`${check ? 'Matches' : 'Took in'} ${module.repository} ${lock.tag} (${lock.commit.slice(0, 7)}): ${Object.keys(lock.pieces).join(', ')}`);
  } catch (err) {
    console.error(`✖ ${hideLogins(err.message)}`);
    process.exit(1);
  }
}
