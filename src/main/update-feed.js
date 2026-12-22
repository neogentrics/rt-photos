'use strict';
// Where this app finds new versions, and the one part of it that is ours: which update file the build reads.
// The shared updater (src/renderer/shared-core/updater) does the checking, the background download and Restart to update.
// Nothing here runs until the person has said yes (docs/decisions.md, 6).
const OWNER = 'neogentrics';
const REPO = 'rt-photos';
const RELEASES_PAGE = `https://github.com/${OWNER}/${REPO}/releases`;

// The only places the app may reach, and only the updater reaches them: GitHub's list of releases, the page that
// redirects to a file, and the two hosts that serve release files.
const HOSTS = ['api.github.com', 'github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];

/** May this request leave the computer? Only one the main process makes (the updater), only to GitHub, only over https. */
function mayFetch(details) {
  if (details.webContentsId != null) return false;          // a page asked: never
  try {
    const url = new URL(details.url);
    return url.protocol === 'https:' && HOSTS.includes(url.hostname);
  } catch { return false; }
}

// Two builds of this app are published together (build/legacy.config.cjs). electron-updater reads one update file per
// release (alpha.yml, latest.yml), and two builds cannot share it: the one for people who already have the first test
// builds installed would be offered the new build's installer, which installs next to the old app instead of over it. So the legacy
// build reads legacy.yml (legacy-linux.yml, legacy-mac.yml), whatever the release is called.
function legacyProvider() {
  const { GitHubProvider } = require('electron-updater/out/providers/GitHubProvider');
  return class LegacyFeedProvider extends GitHubProvider {
    getCustomChannelName() { return super.getCustomChannelName('legacy'); }
  };
}

/** The Updater's `configure` option: the legacy build points electron-updater at its own update file; the new build keeps the default. */
function configure(channel) {
  return (autoUpdater) => {
    if (channel === 'legacy') autoUpdater.setFeedURL({ provider: 'custom', updateProvider: legacyProvider(), owner: OWNER, repo: REPO });
  };
}

module.exports = { OWNER, REPO, RELEASES_PAGE, HOSTS, mayFetch, legacyProvider, configure };
