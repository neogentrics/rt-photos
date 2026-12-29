'use strict';
// Linux desktops tie a running window to its icon by name: the app's desktop name must be its menu entry's.
const test = require('node:test');
const assert = require('node:assert');
const pkg = require('../package.json');

test('the window of each build is known by the name of its menu entry', () => {
  const legacy = require('../build/legacy.config.cjs');
  assert.strictEqual(pkg.desktopName, `${pkg.build.linux.executableName}.desktop`);
  assert.strictEqual(legacy.extraMetadata.desktopName, `${legacy.linux.executableName}.desktop`);
  assert.ok(pkg.build.linux.syncDesktopName && legacy.linux.syncDesktopName);
});

test('Linux gets the icon in sizes a desktop looks for, not only at 1024', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  for (const size of [48, 128, 256, 512]) {
    const png = fs.readFileSync(path.join(__dirname, '..', pkg.build.linux.icon, `${size}x${size}.png`));
    assert.deepStrictEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size]);
  }
});
