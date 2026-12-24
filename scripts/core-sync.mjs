// Takes the shared update card (neogentrics/recon-core, piece update-notice) into this app at a tag, the same way
// theme-sync.mjs takes the theme. Never edit a file under src/renderer/shared-core/.
//
//   node scripts/core-sync.mjs v0.6.0            copy the files and write core.lock
//   node scripts/core-sync.mjs v0.6.0 --check    compare the copies here with that tag
import { pathToFileURL } from 'node:url';
import { run, verify as verifyShared } from './shared-sync.mjs';

export const CORE = {
  repository: 'neogentrics/recon-core',
  pieces: ["update-notice", "updater", "system-check", "whats-new", "whats-new-notes"],
  into: 'src/renderer/shared-core',
  lock: 'core.lock',
  script: 'scripts/core-sync.mjs',
};

export const verify = (root) => verifyShared(root, CORE);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run(CORE);
