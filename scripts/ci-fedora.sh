#!/bin/bash
# Run inside a clean Fedora container, with the repository at /repo (built: dist/ holds the .rpm and the AppImage).
# Proves that dnf alone brings everything the .rpm needs, that the installed app shows a picture with the sandbox on,
# and that the AppImage mounts itself and does the same with no libfuse2. A container is not a real desktop.
set -euo pipefail
repo=${1:-/repo}
picture="$repo/test/pictures/a.jpg"

dnf install -y "$repo"/dist/RT-Photos-*.rpm
app=/opt/RT-Photos
test -x "$app/rt-photos"
command -v rt-photos
test "$(stat -c %a "$app/chrome-sandbox")" = 4755
for f in LICENSE.txt THIRD_PARTY_NOTICES.md LICENSES.chromium.html LGPL-2.1.txt; do test -f "$app/$f"; done
# Listed under "Open With" for pictures
grep -q '^MimeType=.*image/jpeg;.*image/heic;' /usr/share/applications/rt-photos.desktop
# Asked before anything else is installed, so that nothing added for the test can hide a missing dependency
if ldd "$app/rt-photos" | grep 'not found'; then echo 'the .rpm does not ask for all it needs'; exit 1; fi

# For the test only: a virtual display, and what every Fedora desktop has for mounting an AppImage (fusermount3, not libfuse2)
dnf install -y xorg-x11-server-Xvfb xorg-x11-xauth fuse3
if ls /usr/lib64/libfuse.so.2 2>/dev/null; then echo 'libfuse2 is here, so this would prove nothing'; exit 1; fi
useradd -m person
cp "$picture" /home/person/a.jpg
cp "$repo"/dist/RT-Photos-*.AppImage /home/person/photos.AppImage
chmod 755 /home/person/photos.AppImage && chown -R person /home/person
chmod 666 /dev/fuse 2>/dev/null || true    # a rootless container cannot, and need not
su person -c 'cd ~ && timeout 90 xvfb-run -a rt-photos --smoke ~/a.jpg'
echo 'the .rpm: installed, and showed a picture'
su person -c 'cd ~ && timeout 90 xvfb-run -a ~/photos.AppImage --smoke ~/a.jpg'
echo 'the AppImage: mounted itself without libfuse2, and showed a picture'
dnf remove -y rt-photos
test ! -e "$app/rt-photos"
echo 'the .rpm: removed cleanly'
