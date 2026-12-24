'use strict';
// Retakes the pictures on the README, from the real app, on the virtual display (docs: see README). Every picture shown in
// them is drawn for this page (scripts/screenshots/scene.jpg and the test files), never anyone's photo.
//   DISPLAY=:99 node scripts/make-screenshots.cjs         (RPHOTOS_TEST_NO_SANDBOX=1 where the sandbox helper is not set up)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const SCENE = path.join(__dirname, 'screenshots', 'scene.jpg');
const NO_SANDBOX = process.env.RPHOTOS_TEST_NO_SANDBOX === '1';

async function run(file, shoot) {
  const user = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-shots-'));
  fs.writeFileSync(path.join(user, 'settings.json'), '{"updates":"no"}');        // the first-start question is answered, so its card is not in the picture
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [...(NO_SANDBOX ? ['--no-sandbox'] : []), `--user-data-dir=${user}`, ROOT, ...(file ? [file] : [])],
    env, chromiumSandbox: !NO_SANDBOX,
  });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setContentSize(1100, 700); w.center(); });
    await page.waitForSelector('html[data-ready="1"]');
    await page.waitForFunction(() => document.documentElement.dataset.shown, null, { timeout: 30000 });
    await page.waitForTimeout(400);
    if (await page.locator('#whatsNew[open]').count()) await page.keyboard.press('Escape');      // not part of any picture
    await shoot(page);
  } finally { await app.close(); fs.rmSync(user, { recursive: true, force: true }); }
}

const look = (page, theme, surface) => page.evaluate(([t, s]) => {
  const root = document.documentElement;
  root.dataset.theme = t; root.dataset.tone = ['light', 'sepia', 'mist'].includes(t) ? 'light' : 'dark'; root.dataset.surface = s;
}, [theme, surface]);
const save = (page, name) => page.screenshot({ path: path.join(OUT, name) });

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await run(SCENE, async (page) => { await look(page, 'dark', 'solid'); await page.waitForTimeout(200); await save(page, 'viewer-dark.png'); });
  await run(SCENE, async (page) => { await look(page, 'light', 'solid'); await page.waitForTimeout(200); await save(page, 'viewer-light.png'); });
  await run(SCENE, async (page) => { await look(page, 'blue', 'crystal'); await page.waitForTimeout(200); await save(page, 'crystal-blue.png'); });
  await run(SCENE, async (page) => {
    await look(page, 'dark', 'metallic');
    await page.click('#theme-button');
    await page.waitForTimeout(300);
    await save(page, 'theme-picker.png');
  });
  const alone = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-shots-file-'));
  fs.copyFileSync(path.join(ROOT, 'test', 'formats', 'cmyk.tif'), path.join(alone, 'cmyk.tif'));
  await run(path.join(alone, 'cmyk.tif'), async (page) => { await look(page, 'dark', 'solid'); await page.waitForTimeout(200); await save(page, 'cannot-open.png'); });
  console.log('screenshots written to docs/screenshots');
})().catch((err) => { console.error(err); process.exit(1); });
