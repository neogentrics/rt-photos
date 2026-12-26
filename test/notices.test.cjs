'use strict';
// Every picture decoder that ships has its licence in THIRD_PARTY_NOTICES.md, and nothing there is GPL or AGPL.
// The decoders inside Chromium are checked against the licence file that comes with Electron (the one every build ships).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const notices = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');

// [name as Chromium's file titles it, the name the notices use]
const CHROMIUM_DECODERS = [['libjpeg-turbo', 'libjpeg-turbo'], ['zune-jpeg', 'zune-jpeg'], ['png', 'png (the Rust crate)'], ['GifPlayer Animated GIF Library', 'GifPlayer'],
  ['WebP image encoder/decoder', 'libwebp'], ['CrabbyAvif - Library for decoding AVIF files.', 'CrabbyAvif'], ['dav1d is an AV1 decoder :)', 'dav1d'], ['libgav1', 'libgav1'],
  ['jxl', 'jxl'], ['Skia', 'Skia'], ['zlib', 'zlib'], ['libyuv', 'libyuv'], ['Brotli', 'Brotli']];

test('each decoder Chromium carries for our picture types is in Electron’s own licence file, and named in the notices', () => {
  const file = path.join(ROOT, 'node_modules', 'electron', 'dist', 'LICENSES.chromium.html');
  assert.ok(fs.existsSync(file), 'Electron is installed (npm ci)');
  const titles = new Set([...fs.readFileSync(file, 'utf8').matchAll(/<span class="title">([^<]+)<\/span>/g)].map((m) => m[1].replaceAll('&amp;', '&')));
  for (const [title, name] of CHROMIUM_DECODERS) {
    assert.ok(titles.has(title), `${title} is no longer in Chromium's licence file: the notices need a look`);
    assert.ok(notices.includes(name), `${name} is missing from THIRD_PARTY_NOTICES.md`);
  }
});

test('each reader we wrote is named in the notices', () => {
  const readers = fs.readdirSync(path.join(ROOT, 'src', 'renderer')).filter((f) => /^(tiff|qoi|tga|pnm|heif|heic|raster|psd|dds|hdr|embedded)\.js$/.test(f));
  assert.ok(readers.length >= 6);
  for (const f of readers.filter((x) => x !== 'raster.js' && x !== 'heic.js')) assert.ok(notices.includes(f), `${f} is missing from THIRD_PARTY_NOTICES.md`);
});

test('the notices say nothing here is GPL or AGPL, and no table row names one as used', () => {
  assert.match(notices, /Nothing here is GPL or AGPL/);
  for (const line of notices.split('\n').filter((l) => l.startsWith('|'))) {
    const licence = (line.split('|')[3] || '');
    assert.doesNotMatch(licence.replace(/LGPL/g, ''), /\b(A?GPL)\b/, `a GPL licence in: ${line.slice(0, 80)}`);
  }
});

test('LibRaw ships with its licence texts beside it, and the notices name it', () => {
  const dir = path.join(ROOT, 'src', 'renderer', 'vendor', 'libraw');
  for (const f of ['libraw.js', 'LICENSE.CDDL', 'COPYRIGHT', 'LICENSE.emscripten', 'LICENSE.musl', 'LICENSE.libcxx', 'VERSION']) assert.ok(fs.statSync(path.join(dir, f)).size > 0, f);
  const version = /^LibRaw (\S+)$/m.exec(fs.readFileSync(path.join(dir, 'VERSION'), 'utf8'))[1];
  assert.ok(notices.includes(`LibRaw ${version}, built to WebAssembly`), version);
});
