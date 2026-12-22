#!/bin/bash
# CI only. An old install updated in place, on macOS (Apple silicon runner). The previous version (0.1.0-alpha.2, built here
# from its own source: that release was never published) is put in Applications from its disk image, as a person does it, and
# given settings; the new "legacy" disk image's app (same name, same bundle id, new code) then replaces it, as dragging it over
# would; then the RT Photos app beside it.
# Proves: the same app in the same place with the same bundle id and the new version, the settings untouched, the new code
# running under the old names, the full app tests passing on it with the sandbox on, and both builds side by side.
# Does NOT prove: Gatekeeper's behaviour for a downloaded copy (none of these are signed), the Dock, or "Open with" on a real desktop.
# usage: scripts/ci-upgrade-mac.sh <new version> <old commit>
set -euo pipefail
version="$1"; oldref="$2"
picture="$PWD/test/pictures/a.jpg"
work="$RUNNER_TEMP/old-build"
data="$HOME/Library/Application Support"

# a clean start: the earlier steps of the job installed the new build
rm -rf "/Applications/RT Photos.app" "$data/RT Photos" "$data/Recon Photos"

put() {   # put <dmg> <app name>: opened and dragged to Applications, replacing what is there
  hdiutil attach "$1" -mountpoint /Volumes/rp-disk -nobrowse -quiet
  rm -rf "/Applications/$2.app"
  cp -R "/Volumes/rp-disk/$2.app" /Applications/
  hdiutil detach /Volumes/rp-disk -quiet
}
plist() { /usr/libexec/PlistBuddy -c "Print :$2" "/Applications/$1.app/Contents/Info.plist"; }

git worktree add "$work" "$oldref"
( cd "$work" && npm ci && npx electron-builder --mac dmg --arm64 --publish never )
olddmg=$(ls "$work"/dist/Recon-Photos-*-mac-arm64.dmg | head -1)
put "$olddmg" "Recon Photos"
oldver=$(plist "Recon Photos" CFBundleShortVersionString)
oldid=$(plist "Recon Photos" CFBundleIdentifier)
echo "old install: Recon Photos $oldver, $oldid"
"/Applications/Recon Photos.app/Contents/MacOS/Recon Photos" --smoke "$picture"

mkdir -p "$data/Recon Photos"
settings="$data/Recon Photos/settings.json"
printf '%s' '{"theme":"light","look":"crystal","updates":"no"}' > "$settings"
hash=$(shasum -a 256 "$settings" | cut -d' ' -f1)

# the update
put dist-legacy/Recon-Photos-*-mac-arm64.dmg "Recon Photos"
[ "$(plist "Recon Photos" CFBundleIdentifier)" = "$oldid" ] || { echo "the bundle id changed"; exit 1; }
[ "$(plist "Recon Photos" CFBundleShortVersionString)" = "$version" ] || { echo "the version is $(plist "Recon Photos" CFBundleShortVersionString), not $version"; exit 1; }
[ ! -e "/Applications/RT Photos.app" ] || { echo "an RT Photos app appeared: it was not an update in place"; exit 1; }
for f in LICENSE.txt THIRD_PARTY_NOTICES.md LGPL-2.1.txt Resources/LICENSES.chromium.html Resources/LICENSE.electron.txt; do test -f "/Applications/Recon Photos.app/Contents/$f" || { echo "$f is missing"; exit 1; }; done
[ "$(shasum -a 256 "$settings" | cut -d' ' -f1)" = "$hash" ] || { echo "the settings file changed"; exit 1; }
echo "updated in place: Recon Photos $oldver -> $version"

export RPHOTOS_APP="/Applications/Recon Photos.app/Contents/MacOS/Recon Photos"
node scripts/ci-check-settings.cjs "$picture" "Recon Photos" light crystal
[ "$(shasum -a 256 "$settings" | cut -d' ' -f1)" = "$hash" ] || { echo "the settings file changed when the updated app started"; exit 1; }
# the tests make their own settings folders; the seeded old one must not leak into them
RPHOTOS_OLD_DATA="$RUNNER_TEMP/no-old-settings" RPHOTOS_EXPECT_NAME="Recon Photos" npm run test:app

# a fresh install of the new build beside it
put dist/RT-Photos-*-mac-arm64.dmg "RT Photos"
[ "$(plist "RT Photos" CFBundleIdentifier)" = "com.recontowers.rtphotos" ]
"/Applications/Recon Photos.app/Contents/MacOS/Recon Photos" --smoke "$picture"
"/Applications/RT Photos.app/Contents/MacOS/RT Photos" --smoke "$picture"
RPHOTOS_APP="/Applications/RT Photos.app/Contents/MacOS/RT Photos" node scripts/ci-check-settings.cjs "$picture" "RT Photos" light crystal
[ "$(shasum -a 256 "$settings" | cut -d' ' -f1)" = "$hash" ] || { echo "the old settings changed when RT Photos started"; exit 1; }
cmp "$settings" "$data/RT Photos/settings.json"
echo "both builds installed side by side, each starts, the old settings are kept and copied"
