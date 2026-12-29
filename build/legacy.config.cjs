'use strict';
// The second build of the same app, for people who already have Recon Photos (the 0.1.0 alphas) installed.
//
// An installed copy is found by its app id and its names, so this build keeps the old ones: the same id, the same install
// folder and shortcut names, the same package name, the same settings folder. Installing it over an old copy replaces that copy
// in place (a Windows installer with an id it already knows installs into the folder it was in; a .deb with the same package name
// upgrades it; a disk image's app replaces the old app of the same name). The code inside is the new code, so the window, About
// and menus say RT Photos; only the names the computer keeps things under stay old. `npm run dist:win:legacy` and its Linux and
// macOS twins use it; everything not named here is the new build's (package.json, "build").
//
// A fresh install takes the other build (RT-Photos-… files, id com.recontowers.rtphotos). Both can be installed together.
// Phasing the old names out is a later release (ROADMAP.md).
const base = require('../package.json').build;

const linux = process.argv.includes('--linux');
// Linux: no space in the folder name (Chromium cannot start its sandbox helper from one), as in the new build.
const product = linux ? 'Recon-Photos' : 'Recon Photos';

module.exports = {
  ...base,
  appId: 'com.recontowers.photos',
  productName: product,
  directories: { ...base.directories, output: 'dist-legacy' },
  // What the packaged app reports as its own name: the settings folder is named after it, so this keeps the old one.
  // updateChannel: src/main/update-feed.js reads it, so this build looks for legacy.yml and not the new build's update file.
  extraMetadata: { name: 'recon-photos', productName: 'Recon Photos', desktopName: 'recon-photos.desktop', updateChannel: 'legacy' },
  publish: [{ ...base.publish[0], channel: 'legacy' }],
  win: { ...base.win, target: ['nsis'] },
  nsis: { ...base.nsis, artifactName: 'Recon-Photos-Setup-${version}.${ext}' },
  portable: undefined,
  linux: { ...base.linux, target: ['deb'], executableName: 'recon-photos', artifactName: 'Recon-Photos-${version}-linux-${arch}.${ext}' },
  mac: { ...base.mac, artifactName: 'Recon-Photos-${version}-mac-${arch}.${ext}' },
  deb: { packageName: 'recon-photos', afterInstall: 'build/linux-after-install-legacy.sh' },
};
