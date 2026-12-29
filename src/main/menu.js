'use strict';
// The menu bar, laid out as in the other Recon Towers apps. The page does the work: a command is sent to it by the name
// of the button it matches. The keys are only shown here (registerAccelerator: false); the page acts on them itself.
// The themes and looks come from the shared themes.json and looks.json (passed in by main.js), so none is named here.

const path = require('node:path');

// A menu reads "&" as the mark of its shortcut letter; in a file's name it is just a character.
const plain = (text) => String(text).replace(/&/g, '&&');

/**
 * `send(command)` tells the page; `about()` shows the About box. `settings` ticks the chosen theme and look; `recent` is
 * the list of recent pictures' paths, `keep` whether one is kept, and `hasPicture` whether there is one to close.
 */
function menuTemplate({ send, about, version, themes, looks, settings = {}, recent = [], keep = true, hasPicture = false, openRecent, clearRecent, keepRecent, several = false, bin = 'Trash', strip = false, toggleStrip, slideSeconds = 5, setSlideSeconds, mac = false, wallpaper = false }) {
  const item = (id, label, accelerator, extra = {}) => ({ id, label, ...(accelerator ? { accelerator, registerAccelerator: false } : {}), click: () => send(id), ...extra });
  const aboutItem = { id: 'about', label: `About RT Photos ${version}`, click: about };
  const line = { type: 'separator' };

  const recentMenu = [
    ...recent.map((file, i) => ({ id: `recent:${i}`, label: plain(`${path.basename(file)} — ${path.basename(path.dirname(file))}`), click: () => openRecent(i) })),
    ...(recent.length ? [line] : []),
    { id: 'recent-clear', label: 'Clear Recent Pictures', enabled: recent.length > 0, click: clearRecent },
    { id: 'recent-keep', label: 'Keep a List of Recent Pictures', type: 'checkbox', checked: keep, click: () => keepRecent(!keep) },
  ];

  // Ticks, not radio buttons, for the colours: Electron ticks the first of any run of radio buttons that has none, which
  // would show a family chosen in every group. A family is sent as one of its two themes; the mode picks which is shown.
  const family = (f) => ({ id: `theme:${f.light}`, label: f.label, type: 'checkbox', checked: [f.light, f.dark].includes(settings.theme), click: () => send(`theme:${f.light}`) });
  const groups = themes.groups
    .map((g) => ({ label: g.label, submenu: themes.families.filter((f) => f.group === g.id).map(family) }))
    .filter((g) => g.submenu.length);
  const saved = settings.theme && settings.theme !== 'auto';
  const mode = ['light', 'dark', 'auto'].includes(settings.mode) ? settings.mode : saved ? (themes.themes.find((t) => t.id === settings.theme)?.tone || 'auto') : 'auto';
  const modes = [['auto', 'Auto (system)'], ['light', 'Light'], ['dark', 'Dark']]
    .map(([id, label]) => ({ id: `mode:${id}`, label, type: 'radio', checked: mode === id, click: () => send(`mode:${id}`) }));
  const lookItems = looks.looks.map(({ id, label }) => ({ id: `look:${id}`, label, type: 'radio', checked: (settings.look || 'solid') === id, click: () => send(`look:${id}`) }));

  return [
    ...(mac ? [{ label: 'RT Photos', submenu: [aboutItem, line, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, line, { role: 'quit' }] }] : []),
    {
      label: '&File',
      submenu: [
        item('open', 'Open…', 'CmdOrCtrl+O'),
        { id: 'open-recent', label: 'Open Recent', submenu: recentMenu },
        item('close', 'Close Picture', 'CmdOrCtrl+W', { enabled: hasPicture }),
        line,
        item('save-copy', 'Save a Copy As…', 'CmdOrCtrl+S', { enabled: hasPicture }),
        item('crop', 'Crop and Save a Copy…', 'X', { enabled: hasPicture }),
        item('batch', 'Save Copies of the Folder…', null, { enabled: hasPicture }),
        item('copy', 'Copy Picture', 'CmdOrCtrl+C', { enabled: hasPicture }),
        item('print', 'Print…', 'CmdOrCtrl+P', { enabled: hasPicture }),
        ...(wallpaper ? [item('wallpaper', 'Set as Wallpaper', null, { enabled: hasPicture })] : []),
        line,
        item('rename', 'Rename…', 'F2', { enabled: hasPicture }),
        item('move', 'Move to Folder…', null, { enabled: hasPicture }),
        item('copy-to', 'Copy to Folder…', null, { enabled: hasPicture }),
        item('trash', `Move to ${bin}`, mac ? 'Cmd+Backspace' : 'Delete', { enabled: hasPicture }),
        line,
        item('default', 'Make Default Viewer…'),
        line,
        mac ? { role: 'close', label: 'Close Window', accelerator: 'Shift+CmdOrCtrl+W' } : { role: 'quit', label: 'Exit' },
      ],
    },
    {
      label: '&View',
      submenu: [
        item('zoom-in', 'Zoom In', 'Plus'), item('zoom-out', 'Zoom Out', '-'), item('fit', 'Fit to Window', '0'), item('actual', 'Actual Size', '1'), line,
        item('rotate-right', 'Rotate Right', 'R'), item('rotate-left', 'Rotate Left', 'Shift+R'), line,
        { id: 'theme', label: 'Theme', submenu: [...modes, line, ...groups] },
        { id: 'look', label: 'Look', submenu: lookItems },
        line,
        item('info', 'Picture Information', 'I', { enabled: hasPicture }),
        item('motion', 'Play Clip', 'P', { enabled: hasPicture }),
        item('grid', 'All Pictures in Folder', 'G', { enabled: hasPicture }),
        item('compare', 'Compare Side by Side', 'C', { enabled: several }),
        { id: 'strip', label: 'Thumbnail Strip', type: 'checkbox', checked: strip, accelerator: 'T', registerAccelerator: false, click: toggleStrip },
        item('full', 'Full Screen', 'F'),
        line,
        item('slideshow', 'Slideshow', 'S', { enabled: hasPicture }),
        { id: 'slide-speed', label: 'Slideshow Speed', submenu: [3, 5, 10].map((n) => ({ id: `speed-${n}`, label: `${n} seconds each`, type: 'radio', checked: slideSeconds === n, click: () => setSlideSeconds(n) })) },
      ],
    },
    { label: '&Go', submenu: [item('previous', 'Previous Picture', 'Left'), item('next', 'Next Picture', 'Right'), line, item('page-previous', 'Previous Page', '['), item('page-next', 'Next Page', ']')] },
    { label: '&Help', submenu: [item('help', 'RT Photos Help', 'F1'), item('keys', 'Keyboard Shortcuts', '?'), item('types', 'Supported File Types'), item('whatsnew', 'What’s New'), line, item('check-updates', 'Check for Updates…'), ...(mac ? [] : [line, aboutItem])] },
  ];
}

module.exports = { menuTemplate };
