#!/bin/bash
# Run by the .deb after it is unpacked. electron-builder's own script turns on Electron's setuid sandbox helper only
# when the computer cannot make a user namespace; but Ubuntu 24.04 and later let root do that and refuse it to ordinary
# programs, so the helper was left without the setuid bit and the app could not start its sandbox for a person.
# (The folder name has no space: Chromium starts the helper by a path it splits at spaces, so "/opt/RT Photos"
# could not start the sandbox at all. dist:linux names the product RT-Photos for that; the window still says RT Photos.)
# Here the helper is always set up, so the sandbox is on for everyone, with no --no-sandbox anywhere.
set -e
APP='/opt/RT-Photos'
if type update-alternatives >/dev/null 2>&1; then
  if [ -L /usr/bin/rt-photos ] && [ -e /usr/bin/rt-photos ] && [ "$(readlink /usr/bin/rt-photos)" != /etc/alternatives/rt-photos ]; then
    rm -f /usr/bin/rt-photos
  fi
  update-alternatives --install /usr/bin/rt-photos rt-photos "$APP/rt-photos" 100 || ln -sf "$APP/rt-photos" /usr/bin/rt-photos
else
  ln -sf "$APP/rt-photos" /usr/bin/rt-photos
fi
chown root:root "$APP/chrome-sandbox"
chmod 4755 "$APP/chrome-sandbox"
if hash update-mime-database 2>/dev/null; then update-mime-database /usr/share/mime || true; fi
if hash update-desktop-database 2>/dev/null; then update-desktop-database /usr/share/applications || true; fi
