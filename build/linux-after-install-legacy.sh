#!/bin/bash
# Run by the .deb after it is unpacked. electron-builder's own script turns on Electron's setuid sandbox helper only
# when the computer cannot make a user namespace; but Ubuntu 24.04 and later let root do that and refuse it to ordinary
# programs, so the helper was left without the setuid bit and the app could not start its sandbox for a person.
# (The folder name has no space: Chromium starts the helper by a path it splits at spaces, so "/opt/Recon Photos"
# could not start the sandbox at all. dist:linux names the product Recon-Photos for that; the window still says Recon Photos.)
# Here the helper is always set up, so the sandbox is on for everyone, with no --no-sandbox anywhere.
set -e
APP='/opt/Recon-Photos'
if type update-alternatives >/dev/null 2>&1; then
  if [ -L /usr/bin/recon-photos ] && [ -e /usr/bin/recon-photos ] && [ "$(readlink /usr/bin/recon-photos)" != /etc/alternatives/recon-photos ]; then
    rm -f /usr/bin/recon-photos
  fi
  update-alternatives --install /usr/bin/recon-photos recon-photos "$APP/recon-photos" 100 || ln -sf "$APP/recon-photos" /usr/bin/recon-photos
else
  ln -sf "$APP/recon-photos" /usr/bin/recon-photos
fi
chown root:root "$APP/chrome-sandbox"
chmod 4755 "$APP/chrome-sandbox"
if hash update-mime-database 2>/dev/null; then update-mime-database /usr/share/mime || true; fi
if hash update-desktop-database 2>/dev/null; then update-desktop-database /usr/share/applications || true; fi
