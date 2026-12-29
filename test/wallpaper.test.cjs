'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { desktop, commands } = require('../src/main/wallpaper');

test('a desktop it does not know gets no command, so the menu item is left out', () => {
  assert.strictEqual(commands('linux', { XDG_CURRENT_DESKTOP: 'XFCE' }, '/a.jpg'), null);
  assert.strictEqual(commands('linux', {}, '/a.jpg'), null);
  assert.strictEqual(desktop('linux', { XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }), 'gnome');
  assert.strictEqual(desktop('linux', { XDG_CURRENT_DESKTOP: 'X-Cinnamon' }), 'cinnamon');
  assert.strictEqual(desktop('linux', { XDG_CURRENT_DESKTOP: 'KDE' }), 'kde');
});

test('a path with quotes and dollar signs is passed as it is, never inside a script', () => {
  const file = '/home/x/it\'s "$(whoami)".jpg';
  for (const [platform, env] of [['win32', {}], ['darwin', {}], ['linux', { XDG_CURRENT_DESKTOP: 'GNOME' }], ['linux', { XDG_CURRENT_DESKTOP: 'MATE' }], ['linux', { XDG_CURRENT_DESKTOP: 'KDE' }]]) {
    for (const c of commands(platform, env, file)) {
      const carried = c.env.RT_WALLPAPER === file || c.args.at(-1) === file || c.args.at(-1).startsWith('file:///home/x/');
      assert.ok(carried, `${platform} ${c.run}`);
      assert.ok(!c.args.slice(0, -1).some((a) => a.includes('whoami')));
    }
  }
});

test('from an AppImage the system tools get the system’s libraries and settings lists', () => {
  const [first] = commands('linux', { XDG_CURRENT_DESKTOP: 'GNOME', APPIMAGE: '/x.AppImage', LD_LIBRARY_PATH: '/tmp/a', GSETTINGS_SCHEMA_DIR: '/tmp/b', HOME: '/h' }, '/a.jpg');
  assert.deepStrictEqual([first.env.LD_LIBRARY_PATH, first.env.GSETTINGS_SCHEMA_DIR, first.env.HOME], [undefined, undefined, '/h']);
});
