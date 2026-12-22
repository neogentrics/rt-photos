'use strict';
// The menu bar, laid out as in the other Recon Towers apps. The page does the work: a command is sent to it by the name
// of the button it matches. The keys are only shown here (registerAccelerator: false); the page acts on them itself.

/** `send(command)` tells the page; `about()` shows the About box. */
function menuTemplate({ send, about, version, mac = false }) {
  const item = (id, label, accelerator) => ({ id, label, ...(accelerator ? { accelerator, registerAccelerator: false } : {}), click: () => send(id) });
  const aboutItem = { id: 'about', label: `About RT Photos ${version}`, click: about };
  const line = { type: 'separator' };
  return [
    ...(mac ? [{ label: 'RT Photos', submenu: [aboutItem, line, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, line, { role: 'quit' }] }] : []),
    { label: '&File', submenu: [item('open', 'Open…', 'CmdOrCtrl+O'), line, mac ? { role: 'close' } : { role: 'quit', label: 'Exit' }] },
    {
      label: '&View',
      submenu: [
        item('zoom-in', 'Zoom In', 'Plus'), item('zoom-out', 'Zoom Out', '-'), item('fit', 'Fit to Window', '0'), item('actual', 'Actual Size', '1'), line,
        item('rotate-right', 'Rotate Right', 'R'), item('rotate-left', 'Rotate Left', 'Shift+R'), line,
        item('full', 'Full Screen', 'F'),
      ],
    },
    { label: '&Go', submenu: [item('previous', 'Previous Picture', 'Left'), item('next', 'Next Picture', 'Right'), line, item('page-previous', 'Previous Page', '['), item('page-next', 'Next Page', ']')] },
    { label: '&Help', submenu: [item('keys', 'Keyboard Shortcuts', '?'), item('types', 'Supported File Types', 'F1'), line, item('check-updates', 'Check for Updates…'), ...(mac ? [] : [line, aboutItem])] },
  ];
}

module.exports = { menuTemplate };
