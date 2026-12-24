'use strict';
// "Open with": every kind the app opens is named to each system, and no system is told to make the app its default.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { SUPPORTED } = require('../src/main/folder');
const pkg = require('../package.json');

const nsh = fs.readFileSync(path.join(__dirname, '..', 'build', 'installer.nsh'), 'utf8');

test('Windows is told every kind, under Open with only', () => {
  const told = [...nsh.matchAll(/!insertmacro \$\{_rtEach\} "(\w+)"/g)].map((x) => x[1]);
  assert.deepStrictEqual(told.sort(), [...SUPPORTED].sort());
  // A kind's own value is what makes a program the default: never written
  assert.doesNotMatch(nsh, /WriteRegStr \S+ "Software\\Classes\\\.\$\{EXT\}" ""/);
  assert.strictEqual(pkg.build.win.fileAssociations, undefined);
  assert.strictEqual(pkg.build.fileAssociations, undefined);
});

test('a Mac is offered every kind without taking it over; Linux is told the kinds', () => {
  const [kind] = pkg.build.mac.fileAssociations;
  assert.deepStrictEqual([...kind.ext].sort(), [...SUPPORTED].sort());
  assert.strictEqual(kind.rank, 'Alternate');
  for (const type of ['image/jpeg', 'image/png', 'image/heic', 'image/tiff']) assert.ok(pkg.build.linux.mimeTypes.includes(type), type);
});
