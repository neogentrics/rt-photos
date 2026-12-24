'use strict';
// The app was renamed from Recon Photos to RT Photos on 18 December 2026 (owner's decision). The old product name must not
// be left in anything that ships or any live text. Where it may appear on purpose:
//  - the settings migration (src/main/migrate.js and its test), which has to name the old settings folder
//  - the second build, which keeps an old install updating in place, and CI's test of it: they name the old id, folder and files
//    on purpose (build/legacy.config.cjs, build/linux-after-install-legacy.sh, scripts/ci-upgrade-*, scripts/ci-check-settings.cjs)
//  - the release notes (they must name the old app to say what carries over) and the decision record of choices made under the old name (history, not edited)
//  - dated lines in ROADMAP.md's change log, and the item about phasing out the old install folder
// "Recon Towers" (the company) and recon-core / recon-theme (the shared parts) keep their names.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OLD = /Recon[ -]?Photos|recon[-_]?photos|ReconPhotos|recontowers\.photos/i;
const ALLOWED = [/^build\/legacy\.config\.cjs$/, /^build\/linux-after-install-legacy\.sh$/, /^test\/legacy-config\.test\.cjs$/, /^scripts\/ci-(upgrade-\w+\.(ps1|sh)|check-settings\.cjs)$/, /^docs\/releases\/v(0\.2\.0-alpha\.\d+|1\.\d+\.\d+(-alpha\.\d+)?)\.md$/, /^src\/main\/migrate\.js$/, /^test\/migrate\.test\.cjs$/, /^docs\/releases\/v0\.1\.0-alpha\.\d+\.md$/, /^docs\/decisions\.md$/, /^test\/names\.test\.cjs$/];
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist']);
const TEXT = /\.(js|cjs|mjs|json|html|css|md|svg|yml|yaml|nsh|sh|py|txt)$|^LICENSE$/;

function* files(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (TEXT.test(entry.name)) yield path.relative(ROOT, full).split(path.sep).join('/');
  }
}

test('the old product name is left in no shipped string, doc or workflow', () => {
  const found = [];
  let read = 0;
  for (const file of files(ROOT)) {
    if (ALLOWED.some((re) => re.test(file))) continue;
    read += 1;
    fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n').forEach((line, i) => {
      if (file === 'ROADMAP.md' && /^- 20\d\d-\d\d-\d\d:|^- \[.\] Phase the old/.test(line)) return;
      if (OLD.test(line)) found.push(`${file}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.ok(read > 40, 'the scan found too few files to mean anything');
  assert.deepStrictEqual(found, []);
});

test('the new names are the ones the build uses', () => {
  const pkg = require('../package.json');
  assert.strictEqual(pkg.name, 'rt-photos');
  assert.strictEqual(pkg.productName, 'RT Photos');
  assert.strictEqual(pkg.build.productName, 'RT Photos');
  assert.strictEqual(pkg.build.appId, 'com.recontowers.rtphotos');
  assert.match(pkg.repository.url, /neogentrics\/rt-photos/);
  assert.match(pkg.scripts['dist:linux'], /productName=RT-Photos/);
  assert.strictEqual(pkg.build.nsis.include, undefined, 'no installer page that tells people to uninstall the old app');
  // The one thing added to the installer is the shared system check: still no page of its own.
  const nsh = fs.readFileSync(path.join(ROOT, 'build', 'installer.nsh'), 'utf8');
  assert.match(nsh, /reconSystemCheck/);
  assert.doesNotMatch(nsh, /MUI_PAGE|customWelcomePage|customUnWelcomePage|MessageBox/);
  assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'releases', `v${pkg.version}.md`)), 'release notes for this version');
});

test('the update check and the About screen name the new repository and product', () => {
  const feed = fs.readFileSync(path.join(ROOT, 'src', 'main', 'update-feed.js'), 'utf8');
  assert.match(feed, /const OWNER = 'neogentrics'/);
  assert.match(feed, /const REPO = 'rt-photos'/);
  assert.match(feed, /github\.com\/\$\{OWNER\}\/\$\{REPO\}\/releases/);
});
