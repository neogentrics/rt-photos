'use strict';
// CI only. Starts an installed app the way a person does, with its own settings folder (no --user-data-dir), and says which
// folder that is and what the app read from it. Run with RPHOTOS_APP=<the installed program>, and the sandbox on.
//   node scripts/ci-check-settings.cjs <picture> <expected settings folder name> <expected theme> <expected look>
const { _electron } = require('playwright-core');
const path = require('node:path');

(async () => {
  const [picture, folderName, theme, look] = process.argv.slice(2);
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ executablePath: process.env.RPHOTOS_APP, args: [picture], env });
  try {
    const page = await app.firstWindow();
    await page.waitForSelector('html[data-ready="1"]', { timeout: 60000 });
    const got = await page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.surface]);
    const user = await app.evaluate(({ app: a }) => a.getPath('userData'));
    console.log(`settings folder ${user}; the app showed theme ${got[0]}, look ${got[1]}`);
    if (path.basename(user) !== folderName) throw new Error(`its settings folder is ${path.basename(user)}, not ${folderName}`);
    if (got[0] !== theme || got[1] !== look) throw new Error(`it showed ${got}, not ${[theme, look]}: the old settings were not carried`);
  } finally { await app.close(); }
})().catch((err) => { console.error(err.message); process.exit(1); });
