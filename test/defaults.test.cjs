'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const pkg = require('../package.json');
const { KINDS, offer, windowsPage, xdgArgs } = require('../src/main/defaults.js');

test('the kinds offered are exactly the ones the installers register', () => {
  assert.deepStrictEqual(KINDS.flatMap(([, , mimes]) => mimes).sort(), [...pkg.build.linux.mimeTypes].sort());
});

test('each system, and each way of having the app, gets the offer that can work', () => {
  const way = (platform, more = {}) => offer({ platform, packaged: true, env: {}, execPath: '/opt/RT-Photos/rt-photos', ...more }).way;
  assert.strictEqual(way('win32'), 'windows');
  assert.strictEqual(way('win32', { env: { PORTABLE_EXECUTABLE_FILE: 'x' } }), 'windows-portable');
  assert.strictEqual(way('darwin'), 'finder');
  assert.strictEqual(way('linux'), 'linux');
  assert.strictEqual(way('linux', { env: { APPIMAGE: '/home/a/RT.AppImage' } }), 'linux-none');
  assert.strictEqual(way('linux', { packaged: false }), 'linux-none');
});

test('only our own kinds reach xdg-mime, named for the build that asked', () => {
  assert.deepStrictEqual(xdgArgs(['png', 'heic', '; rm', 'text/html'], '/opt/Other Name/other-name'),
    ['default', 'other-name.desktop', 'image/png', 'image/heic', 'image/heif']);
  assert.strictEqual(xdgArgs(['nothing'], '/opt/RT-Photos/rt-photos'), null);
  assert.strictEqual(windowsPage('windows', 'RT Photos'), 'ms-settings:defaultapps?registeredAppUser=RT%20Photos');
  assert.strictEqual(windowsPage('windows-portable', 'RT Photos'), 'ms-settings:defaultapps');
});
