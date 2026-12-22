#!/bin/bash
# CI only. An old install updated in place, on Linux. The previous version (0.1.0-alpha.2, built here from its own source: that
# release was never published) is installed from its .deb and given settings; the new "legacy" .deb (same package name, same
# folder, new code) is installed over it with apt, as a person's update would be; then the RT Photos .deb beside it.
# Proves: one package, upgraded in place, in the same folder, with the sandbox helper still set up, the settings untouched, the
# new code running under the old names, the full app tests passing on it with the sandbox on, and both builds side by side.
# Does NOT prove: menu entries or "Open with" on a real desktop, or an update of a package a person installed in another way.
# usage: scripts/ci-upgrade-linux.sh <new version> <old commit>
set -euo pipefail
version="$1"; oldref="$2"
picture="$PWD/test/pictures/a.jpg"
work="$RUNNER_TEMP/old-build"

# a clean start: the earlier steps of the job installed the new build
sudo apt-get remove -y rt-photos
rm -rf "$HOME/.config/RT Photos" "$HOME/.config/Recon Photos"

git worktree add "$work" "$oldref"
( cd "$work" && npm ci && npm run dist:linux )
olddeb=$(ls "$work"/dist/Recon-Photos-*-linux-amd64.deb | head -1)
sudo apt-get install -y "$olddeb"
test -x "/opt/Recon-Photos/recon-photos" || { echo "the old package did not install where expected"; ls /opt; exit 1; }
oldver=$(dpkg-query -W -f='${Version}' recon-photos)
echo "old install: recon-photos $oldver in /opt/Recon-Photos"
xvfb-run -a /opt/Recon-Photos/recon-photos --smoke "$picture"

mkdir -p "$HOME/.config/Recon Photos"
settings="$HOME/.config/Recon Photos/settings.json"
printf '%s' '{"theme":"light","look":"crystal","updates":"no"}' > "$settings"
hash=$(sha256sum "$settings" | cut -d' ' -f1)

# the update
sudo apt-get install -y ./dist-legacy/Recon-Photos-*-linux-amd64.deb
newver=$(dpkg-query -W -f='${Version}' recon-photos)
expected=$(echo "$version" | sed "s/-/~/")
[ "$newver" = "$expected" ] || { echo "recon-photos is $newver, expected $expected"; exit 1; }
[ "$(dpkg -l | grep -c '^ii  recon-photos ')" = 1 ] || { echo "more than one recon-photos entry"; exit 1; }
[ ! -e /opt/RT-Photos ] || { echo "an RT-Photos folder appeared: it was not an update in place"; exit 1; }
test "$(stat -c %a /opt/Recon-Photos/chrome-sandbox)" = 4755 || { echo "the sandbox helper lost its setup"; exit 1; }
test -x /usr/bin/recon-photos
for f in LICENSE.txt THIRD_PARTY_NOTICES.md LICENSES.chromium.html LGPL-2.1.txt; do test -f "/opt/Recon-Photos/$f" || { echo "$f is missing"; exit 1; }; done
[ "$(sha256sum "$settings" | cut -d' ' -f1)" = "$hash" ] || { echo "the settings file changed"; exit 1; }
echo "updated in place: recon-photos $oldver -> $newver"

export RPHOTOS_APP=/opt/Recon-Photos/recon-photos
xvfb-run -a node scripts/ci-check-settings.cjs "$picture" "Recon Photos" light crystal
[ "$(sha256sum "$settings" | cut -d' ' -f1)" = "$hash" ] || { echo "the settings file changed when the updated app started"; exit 1; }
# the tests make their own settings folders; the seeded old one must not leak into them
RPHOTOS_OLD_DATA="$RUNNER_TEMP/no-old-settings" RPHOTOS_EXPECT_NAME="Recon Photos" xvfb-run -a npm run test:app

# a fresh install of the new build beside it
sudo apt-get install -y ./dist/RT-Photos-*-linux-amd64.deb
test -x /opt/RT-Photos/rt-photos
[ "$(dpkg -l | grep -cE '^ii  (recon-photos|rt-photos) ')" = 2 ] || { echo "expected both packages"; exit 1; }
test "$(stat -c %a /opt/RT-Photos/chrome-sandbox)" = 4755
xvfb-run -a /opt/Recon-Photos/recon-photos --smoke "$picture"
xvfb-run -a /opt/RT-Photos/rt-photos --smoke "$picture"
RPHOTOS_APP=/opt/RT-Photos/rt-photos xvfb-run -a node scripts/ci-check-settings.cjs "$picture" "RT Photos" light crystal
[ "$(sha256sum "$settings" | cut -d' ' -f1)" = "$hash" ] || { echo "the old settings changed when RT Photos started"; exit 1; }
cmp "$settings" "$HOME/.config/RT Photos/settings.json"
echo "both builds installed side by side, each starts, the old settings are kept and copied"
