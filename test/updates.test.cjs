'use strict';
// Updates: the shared updater (recon-core, taken in by core-sync) does the work; these tests cover what is ours: that the
// copy is the one core.lock describes, that the two builds read their own update files, and where the app may reach.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const feed = require('../src/main/update-feed');

const ROOT = path.join(__dirname, '..');

test('the shared update card and updater are the copies core.lock describes', async () => {
  const { verify } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'core-sync.mjs')));
  assert.deepStrictEqual(verify(ROOT), []);
});

// ---- Which update file each build reads. electron-updater is asked for the newest release, with GitHub stood in for.
async function askedFor(Provider, version) {
  const SemVer = require('semver').SemVer;
  const requested = [];
  const entry = `<entry><id>tag:github.com,2008:Repository/1/v${version}</id><link rel="alternate" type="text/html" href="https://github.com/neogentrics/rt-photos/releases/tag/v${version}"/><title>RT Photos ${version}</title><content type="html">notes</content></entry>`;
  const atom = `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom">${entry}</feed>`;
  const executor = {
    request: async (options) => {
      requested.push(options.path);
      if (options.path.endsWith('.atom')) return atom;
      const file = /\/legacy[-\w]*\.yml$/.test(options.path) ? `Old-Setup-${version}.exe` : `New-Setup-${version}.exe`;
      return `version: ${version}\nfiles:\n  - url: ${file}\n    sha512: AAAA\n    size: 1\npath: ${file}\nsha512: AAAA\nreleaseDate: '2026-12-22T00:00:00.000Z'\n`;
    },
  };
  const updater = { allowPrerelease: true, channel: null, currentVersion: new SemVer('0.2.0-alpha.1'), fullChangelog: false };
  const provider = new Provider({ provider: 'custom', owner: feed.OWNER, repo: feed.REPO }, updater, { executor, platform: process.platform, isUseMultipleRangeRequest: false });
  const info = await provider.getLatestVersion();
  return { requested, info };
}

test('a new install reads the usual update file of a test release; the build for old installs reads legacy.yml and gets its own installer', async () => {
  const { GitHubProvider } = require('electron-updater/out/providers/GitHubProvider');
  const prefix = { win32: '', linux: '-linux', darwin: '-mac' }[process.platform];
  const normal = await askedFor(GitHubProvider, '0.2.0-alpha.2');
  assert.ok(normal.requested.some((p) => p.endsWith(`/v0.2.0-alpha.2/alpha${prefix}.yml`)), normal.requested.join(' '));
  assert.match(normal.info.path, /^New-Setup-/);

  const legacy = await askedFor(feed.legacyProvider(), '0.2.0-alpha.2');
  assert.ok(legacy.requested.some((p) => p.endsWith(`/v0.2.0-alpha.2/legacy${prefix}.yml`)), legacy.requested.join(' '));
  assert.ok(!legacy.requested.some((p) => /\/alpha(-\w+)?\.yml$|\/latest(-\w+)?\.yml$/.test(p)), 'the old-install build never asks for the new build’s file');
  assert.match(legacy.info.path, /^Old-Setup-/);

  const stable = await askedFor(feed.legacyProvider(), '1.0.0');
  assert.ok(stable.requested.some((p) => p.endsWith(`/v1.0.0/legacy${prefix}.yml`)));
});

test('the old-install build is the only one that sets the update file; the new build keeps the default', () => {
  const calls = [];
  feed.configure(undefined)({ setFeedURL: (o) => calls.push(o) });
  assert.deepStrictEqual(calls, []);
  feed.configure('legacy')({ setFeedURL: (o) => calls.push(o) });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].provider, 'custom');
  assert.strictEqual(calls[0].owner, 'neogentrics');
  assert.strictEqual(calls[0].repo, 'rt-photos');
});

test('the builds publish their own update files: the new one by version, the old-install one as legacy', () => {
  const pkg = require('../package.json');
  assert.deepStrictEqual(pkg.build.publish, [{ provider: 'github', owner: 'neogentrics', repo: 'rt-photos' }]);
  assert.ok(pkg.dependencies['electron-updater'], 'electron-updater is shipped, so it is a dependency and not a dev one');
  assert.strictEqual(pkg.updateChannel, undefined, 'the new build is not on a channel');
  const legacy = require('../build/legacy.config.cjs');
  assert.deepStrictEqual(legacy.publish, [{ provider: 'github', owner: 'neogentrics', repo: 'rt-photos', channel: 'legacy' }]);
  assert.strictEqual(legacy.extraMetadata.updateChannel, 'legacy');
  assert.notStrictEqual(legacy.appId, pkg.build.appId, 'the old id, so the update installs over the old copy (legacy-config.test.cjs says which)');
});

test('both builds’ update files go into the release', () => {
  const release = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  const ci = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.match(release, /dist\/alpha\*\.yml/);
  assert.match(release, /dist\/legacy\*\.yml/);
  assert.match(release, /dist\/\*\.blockmap/);
  assert.match(ci, /dist-legacy\/legacy\*\.yml/);
  assert.match(ci, /dist\/alpha\*\.yml/);
  assert.match(ci, /dist\/alpha\*-linux\.yml/);
});

// ---- Where the app may reach
test('a page can never reach the network; the updater can reach GitHub over https and nothing else', () => {
  assert.strictEqual(feed.mayFetch({ url: 'https://api.github.com/repos/neogentrics/rt-photos/releases' }), true);
  assert.strictEqual(feed.mayFetch({ url: 'https://github.com/neogentrics/rt-photos/releases/download/v1/a.exe', webContentsId: undefined }), true);
  assert.strictEqual(feed.mayFetch({ url: 'https://release-assets.githubusercontent.com/x', webContentsId: null }), true);
  assert.strictEqual(feed.mayFetch({ url: 'https://api.github.com/x', webContentsId: 3 }), false, 'a page asked');
  assert.strictEqual(feed.mayFetch({ url: 'http://api.github.com/x' }), false, 'not over https');
  assert.strictEqual(feed.mayFetch({ url: 'https://api.github.com.example.com/x' }), false);
  assert.strictEqual(feed.mayFetch({ url: 'https://example.com/x' }), false);
  assert.strictEqual(feed.mayFetch({ url: 'not a url' }), false);
});

test('the main process starts the updater only after the person said yes, and never runs the installer itself', () => {
  const main = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.js'), 'utf8');
  assert.strictEqual((main.match(/updater\.start\(\)/g) || []).length, 1, 'one place starts it');
  assert.match(main, /readSettings\(\)\.updates !== 'yes'\)\) return;\s*\n\s*checked = true;[\s\S]*updater\.start\(\)/);
  assert.doesNotMatch(main, /quitAndInstall/);
  assert.match(main, /host-resolver-rules', `MAP \* ~NOTFOUND, /);
});
