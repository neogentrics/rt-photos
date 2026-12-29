'use strict';
// The second build keeps the names an old install is found by, so that an update lands on top of it (build/legacy.config.cjs).
// What the 0.1.0 alphas used is written out here, and the new build must differ from it everywhere a fresh install should.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const pkg = require('../package.json');
const legacy = require('../build/legacy.config.cjs');

test('the legacy build has exactly the old id and names, and the new build none of them', () => {
  assert.strictEqual(legacy.appId, 'com.recontowers.photos');
  assert.strictEqual(legacy.productName, 'Recon Photos');                       // Linux: Recon-Photos, below
  assert.deepStrictEqual(legacy.extraMetadata, { name: 'recon-photos', productName: 'Recon Photos', desktopName: 'recon-photos.desktop', updateChannel: 'legacy' });
  assert.strictEqual(legacy.nsis.artifactName, 'Recon-Photos-Setup-${version}.${ext}');
  assert.strictEqual(legacy.mac.artifactName, 'Recon-Photos-${version}-mac-${arch}.${ext}');
  assert.strictEqual(legacy.linux.artifactName, 'Recon-Photos-${version}-linux-${arch}.${ext}');
  assert.strictEqual(legacy.linux.executableName, 'recon-photos');
  assert.strictEqual(legacy.deb.packageName, 'recon-photos');
  assert.notStrictEqual(pkg.build.appId, legacy.appId);
  assert.strictEqual(pkg.build.appId, 'com.recontowers.rtphotos');
  assert.strictEqual(pkg.build.deb.packageName, 'rt-photos');
  assert.strictEqual(pkg.build.linux.executableName, 'rt-photos');
});

test('the legacy build is only what updates an old install: no portable file, no AppImage, its own folder, the same everything else', () => {
  assert.deepStrictEqual(legacy.win.target, ['nsis']);
  assert.deepStrictEqual(legacy.linux.target, ['deb']);
  assert.strictEqual(legacy.portable, undefined);
  assert.notStrictEqual(legacy.directories.output, pkg.build.directories.output);
  for (const key of ['files', 'extraFiles', 'electronLanguages']) assert.deepStrictEqual(legacy[key], pkg.build[key], `${key} must be the same in both builds`);
  // same install behaviour as the 0.1.0 installer: for this user only, no administrator rights, settings kept on uninstall
  for (const key of ['oneClick', 'perMachine', 'deleteAppDataOnUninstall', 'allowElevation']) assert.strictEqual(legacy.nsis[key], pkg.build.nsis[key]);
  assert.strictEqual(legacy.nsis.perMachine, false);
});

test('the scripts that build and test it are wired in, and both after-install scripts set up the sandbox helper', () => {
  for (const os of ['win', 'linux', 'mac']) assert.match(pkg.scripts[`dist:${os}:legacy`], /--config build\/legacy\.config\.cjs/);
  const fs = require('node:fs');
  for (const f of ['linux-after-install.sh', 'linux-after-install-legacy.sh']) assert.match(fs.readFileSync(path.join(__dirname, '..', 'build', f), 'utf8'), /chmod 4755/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'build', 'linux-after-install-legacy.sh'), 'utf8'), /APP='\/opt\/Recon-Photos'/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'build', 'linux-after-install.sh'), 'utf8'), /APP='\/opt\/RT-Photos'/);
});
