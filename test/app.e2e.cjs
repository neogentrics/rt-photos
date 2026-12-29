'use strict';
// Drives the real app: every format, stepping, zoom and rotation, drag and drop, the limits, and that nothing goes out.
// Needs a display. Where Electron's sandbox helper is not set up (the devbox), RPHOTOS_TEST_NO_SANDBOX=1 runs the tests
// without the sandbox. Such a run proves nothing about the sandbox. The app and npm start never turn it off.
// RPHOTOS_APP=<path to a built or installed app> runs the same tests against that instead of the source.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const ROOT = path.join(__dirname, '..');
const BUILT = process.env.RPHOTOS_APP;
const NO_SANDBOX = process.env.RPHOTOS_TEST_NO_SANDBOX === '1';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-app-'));
const folder = path.join(tmp, 'pictures');
fs.cpSync(path.join(__dirname, 'pictures'), folder, { recursive: true });
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function launch(t, file, env = {}, wait = true) {
  const clean = { ...process.env, ...env };
  delete clean.ELECTRON_RUN_AS_NODE;
  const sandbox = NO_SANDBOX ? ['--no-sandbox'] : [];
  const app = await _electron.launch({
    executablePath: BUILT || require('electron'),
    args: [...sandbox, `--user-data-dir=${fs.mkdtempSync(path.join(tmp, 'user-'))}`, ...(BUILT ? [] : [ROOT]), ...(file ? [file] : [])],
    env: clean,
    // Without this, Playwright itself adds --no-sandbox on Linux.
    chromiumSandbox: !NO_SANDBOX,
  });
  // An app that will not close fails the test, and is ended so that it can't hang the whole run.
  let closed = false;
  app.on('close', () => { closed = true; });
  t.after(async () => {
    if (closed) return;       // a test that closed the window itself
    const child = app.process();
    let hung = false;
    const stuck = setTimeout(() => { hung = true; child.kill('SIGKILL'); }, 20000);
    await app.close();
    clearTimeout(stuck);
    assert.ok(!hung, 'the app did not close within 20 seconds');
  });
  const page = await app.firstWindow();
  if (wait) await page.waitForSelector('html[data-ready="1"]');
  return { app, page };
}

const state = (page) => page.evaluate(() => ({
  shown: document.documentElement.dataset.shown,
  name: document.getElementById('name').textContent,
  facts: document.getElementById('facts').textContent,
  zoom: document.getElementById('zoom').textContent,
  message: document.getElementById('message').hidden ? '' : document.getElementById('message-text').textContent,
  transform: document.querySelector('#stage img')?.style.transform || '',
}));

async function until(page, name, shown = 'picture', timeout = 30000) {
  await page.waitForFunction(([n, s]) => document.documentElement.dataset.shown === s && document.getElementById('name').textContent === n, [name, shown], { timeout });
  return state(page);
}

test('every format opens, stepping through the folder both ways', async (t) => {
  const { page } = await launch(t, path.join(folder, 'a.jpg'));
  const names = fs.readdirSync(folder).sort();
  for (const [i, name] of names.entries()) {
    if (i) await page.keyboard.press('ArrowRight');
    await until(page, name);
  }
  await page.click('#next');
  await until(page, names[0]);
  await page.click('#previous');
  await until(page, names.at(-1));
});

test('zoom, actual size, fit, rotate and full screen; the file is not changed', async (t) => {
  const file = path.join(folder, 'a.jpg');
  const before = fs.readFileSync(file);
  const { app, page } = await launch(t, file);
  await until(page, 'a.jpg');
  await page.keyboard.press('+');
  assert.strictEqual((await state(page)).zoom, '125%');
  await page.keyboard.press('1');
  assert.strictEqual((await state(page)).zoom, '100%');
  await page.mouse.move(500, 360);
  await page.mouse.wheel(0, -2000);
  await page.waitForFunction(() => parseInt(document.getElementById('zoom').textContent, 10) > 1000);
  await page.mouse.down();
  await page.mouse.move(600, 360);
  await page.mouse.up();
  assert.doesNotMatch((await state(page)).transform, /translate\(0px, 0px\)/);
  await page.keyboard.press('0');
  await page.click('#rotate-right');
  assert.match((await state(page)).transform, /translate\(0px, 0px\) rotate\(90deg\)/);
  const full = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen());
  await page.keyboard.press('f');
  await page.waitForSelector('body.full');
  assert.ok(await full());
  await page.keyboard.press('Escape');
  await page.waitForSelector('body:not(.full)');
  await menuBar(app, true, 'after Esc');
  // Every way in and out: the menu bar goes with full screen and is back afterwards, the second time too (issue #22).
  // The toolbar is hidden in full screen, so its button is only a way in.
  const key = (name) => () => page.keyboard.press(name);
  const ways = {
    F: [key('f'), key('f')],
    F11: [key('F11'), key('F11')],
    'the button': [() => page.click('#full'), key('Escape')],
    'the menu': [() => choose(app, 'full'), () => choose(app, 'full')],
  };
  for (const [name, [enter, leave]] of Object.entries(ways)) {
    await enter();
    await page.waitForSelector('body.full');
    await menuBar(app, false, `in full screen by ${name}`);
    await leave();
    await page.waitForSelector('body:not(.full)');
    await menuBar(app, true, `after ${name}`);
  }
  assert.deepStrictEqual(fs.readFileSync(file), before);
});

test('a dropped file opens, and a second launch’s file would too', async (t) => {
  const { app, page } = await launch(t);
  const cdp = await page.context().newCDPSession(page);
  const data = { items: [], files: [path.join(folder, 'b.png')], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: 300, y: 300, data });
  await until(page, 'b.png');
  await app.evaluate(({ app: a }, [root, file]) => a.emit('second-instance', {}, root ? ['electron', root, file] : ['app', file], root || '.'), [BUILT ? null : ROOT, path.join(folder, 'd.webp')]);
  await until(page, 'd.webp');
});

test('the Open button asks, and opens what was chosen', async (t) => {
  const { app, page } = await launch(t);
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, path.join(folder, 'k.svg'));
  await page.click('#open');
  await until(page, 'k.svg');
});

test('a wrong name still opens; broken and unsupported files say why', async (t) => {
  const bad = fs.mkdtempSync(path.join(tmp, 'bad-'));
  fs.copyFileSync(path.join(folder, 'b.png'), path.join(bad, '1-really-png.jpg'));
  fs.writeFileSync(path.join(bad, '2-text.jpg'), 'not a picture');
  fs.writeFileSync(path.join(bad, '3-cut.png'), fs.readFileSync(path.join(folder, 'b.png')).subarray(0, 40));
  const { page } = await launch(t, path.join(bad, '1-really-png.jpg'));
  assert.match((await until(page, '1-really-png.jpg')).facts, /^PNG/);
  await page.keyboard.press('ArrowRight');
  assert.match((await until(page, '2-text.jpg', 'problem')).message, /doesn’t look like a picture/);
  await page.keyboard.press('ArrowRight');
  assert.match((await until(page, '3-cut.png', 'problem')).message, /damaged/);
});

test('nothing goes out: not from a picture, the page, or the app’s own requests', async (t) => {
  let hits = 0;
  const server = http.createServer((req, res) => { hits += 1; res.end(); });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const svg = path.join(fs.mkdtempSync(path.join(tmp, 'net-')), 'calls-home.svg');
  fs.writeFileSync(svg, `<?xml-stylesheet href="${url}/s.css"?><svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><style>@import url(${url}/i.css);</style><image href="${url}/p.png" width="50" height="50"/><script href="${url}/j.js"/><script>fetch('${url}/f')</script></svg>`);
  const { app, page } = await launch(t, svg);
  await until(page, 'calls-home.svg');
  const tried = await page.evaluate(async (u) => {
    const out = [];
    try { await fetch(`${u}/page`); out.push('fetch'); } catch { /* refused */ }
    await new Promise((done) => { const i = new Image(); i.onload = () => { out.push('img'); done(); }; i.onerror = done; i.src = `${u}/img.png`; });
    return out;
  }, url);
  assert.deepStrictEqual(tried, []);
  // Past the page's own policy: the app's session refuses too.
  const fromSession = await app.evaluate(async ({ session }, u) => session.defaultSession.fetch(`${u}/main`).then(() => 'sent', () => 'refused'), url);
  assert.strictEqual(fromSession, 'refused');
  await page.waitForTimeout(1000);
  assert.strictEqual(hits, 0);
});

// Playwright loses its page when the viewing process ends, so after that the window is asked through the app itself.
async function recovered(app, name, shown, timeout = 40000) {
  const ask = `({ shown: document.documentElement.dataset.shown, name: document.getElementById('name')?.textContent, message: document.getElementById('message-text')?.textContent })`;
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await app.evaluate(async ({ BrowserWindow }, js) => {
      const { webContents } = BrowserWindow.getAllWindows()[0];
      if (webContents.isCrashed() || webContents.isLoading()) return null;
      return Promise.race([webContents.executeJavaScript(js), new Promise((done) => setTimeout(done, 500, null))]);
    }, ask).catch(() => null);     // the window may be between two processes
    if (last?.name === name && last.shown === shown) return last;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`not recovered: ${JSON.stringify(last)}`);
}

test('over the memory limit the picture is stopped and the app carries on', async (t) => {
  const { app } = await launch(t, path.join(folder, 'a.jpg'), { RPHOTOS_LIMITS: '{"memoryMB":1}' }, false);
  assert.match((await recovered(app, 'a.jpg', 'problem')).message, /too much memory/);
});

// Run twice: once with memory held low, once with only the time limit able to fire first.
for (const [which, set, expected] of [['memory', '{"memoryMB":800}', /too much memory/], ['time', '{"seconds":1}', /more than 1 second /]]) test(`a picture that never finishes is stopped by the ${which} limit, and the next one opens`, async (t) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'loop-'));
  // Each layer draws the one before ten times: ten thousand million circles.
  let defs = '<circle id="l0" cx="5" cy="5" r="4"/>';
  for (let i = 1; i <= 10; i += 1) defs += `<g id="l${i}">${`<use href="#l${i - 1}"/>`.repeat(10)}</g>`;
  fs.writeFileSync(path.join(dir, '1-forever.svg'), `<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><defs>${defs}</defs><use href="#l10"/></svg>`);
  fs.copyFileSync(path.join(folder, 'a.jpg'), path.join(dir, '2-fine.jpg'));
  const { app } = await launch(t, path.join(dir, '1-forever.svg'), { RPHOTOS_LIMITS: set }, false);
  const stopped = await recovered(app, '1-forever.svg', 'problem');
  assert.match(stopped.message, expected);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript("document.getElementById('next').click()"));
  await recovered(app, '2-fine.jpg', 'picture');
});

test('a large picture is shrunk to fit; a file over the size limit says so', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'big-'));
  fs.writeFileSync(path.join(dir, 'wide.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="2000"><rect width="3000" height="2000"/></svg>');
  const { page } = await launch(t, path.join(dir, 'wide.svg'));
  assert.ok(parseInt((await until(page, 'wide.svg')).zoom, 10) < 100);
  assert.ok(await page.evaluate(() => {
    const img = document.querySelector('#stage img').getBoundingClientRect();
    const stage = document.getElementById('stage').getBoundingClientRect();
    return img.width <= stage.width + 1 && img.height <= stage.height + 1;
  }));
  const small = await launch(t, path.join(folder, 'a.jpg'), { RPHOTOS_LIMITS: '{"fileBytes":100}' });
  assert.match((await until(small.page, 'a.jpg', 'problem')).message, /larger than the safety limit/);
});

test('the shared themes, light and dark, are picked and remembered', async (t) => {
  const { app, page } = await launch(t);
  const look = () => page.evaluate(() => [document.documentElement.dataset.tone, getComputedStyle(document.body).backgroundColor]);
  const choose = async (theme) => { if (await page.locator('#theme-menu').isHidden()) await page.click('#theme-button'); await page.click(`#theme-menu [data-sec="mode"] [data-value="${theme}"]`); };
  await choose('light');
  const light = await look();
  await choose('dark');
  const dark = await look();
  assert.deepStrictEqual([light[0], dark[0]], ['light', 'dark']);
  assert.notStrictEqual(light[1], dark[1]);
  const user = await app.evaluate(({ app: a }) => a.getPath('userData'));
  await page.waitForTimeout(200);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(user, 'settings.json'), 'utf8')).theme, 'dark');
});

test('a typeface is picked from the picker and remembered, and a font file the person adds is kept on this computer', async (t) => {
  const { app, page } = await launch(t);
  const user = await app.evaluate(({ app: a }) => a.getPath('userData'));
  await page.click('#theme-button');
  await page.click('#theme-menu [data-sec="fonts"] [data-value="lexend"]');
  assert.strictEqual(await page.evaluate(() => document.documentElement.dataset.font), 'lexend');
  // the bundled files load from the app itself (the page's security policy allows no other place)
  assert.ok(await page.evaluate(async () => (await document.fonts.load('16px Lexend')).length > 0), 'Lexend did not load');
  // a font the person adds goes in through the picker's own file chooser and is kept in the app's data folder
  const mine = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rp-font-')), 'My Test Face.woff2');
  fs.copyFileSync(path.join(ROOT, 'src', 'renderer', 'shared', 'theme', 'fonts', 'lexend', 'lexend-latin-wght-normal.woff2'), mine);
  await page.setInputFiles('#theme-menu .rt-file', mine);
  await page.waitForFunction(() => document.documentElement.dataset.font === 'user');
  await page.waitForTimeout(300);
  const kept = fs.existsSync(path.join(user, 'fonts')) ? fs.readdirSync(path.join(user, 'fonts')) : [];
  assert.ok(kept.some((f) => /woff2$/i.test(f)), `the added font is not in the data folder: ${kept}`);
  const saved = JSON.parse(fs.readFileSync(path.join(user, 'settings.json'), 'utf8'));
  assert.match(saved.font, /^user:/);
});

// Owner finding, 12 December: a look has to change every surface, not only the toolbar. Each surface of this app, in each theme,
// is read from its computed style under Solid and under each other look, and must differ in some way a look can paint
// (picture, light and shade, fill or edge). The main area, where the picture sits, stays flat on purpose and is not listed.
test('every look reaches every surface: bar, status bar, card, dialog, theme pop-up and its list', async (t) => {
  const { page } = await launch(t, path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  // A computer may ask for less see-through (the macOS test machines do), and then Glass stays flat on purpose. So the test
  // says what is asked, the same on every system, and checks both: the looks as drawn, and Glass giving way when asked.
  const cdp = await page.context().newCDPSession(page);
  const transparency = async (value) => {
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value }, { name: 'prefers-contrast', value: 'no-preference' }, { name: 'forced-colors', value: 'none' }] });
    assert.ok(await page.evaluate((v) => matchMedia(`(prefers-reduced-transparency: ${v})`).matches, value), 'the preference was not taken');
  };
  await transparency('no-preference');
  await page.click('#theme-button');
  await page.evaluate(() => { document.getElementById('message').hidden = false; document.getElementById('help').show(); document.getElementById('ask-updates').hidden = false; document.getElementById('info-panel').hidden = false; });
  const surfaces = {
    'toolbar': '.toolbar:not(.status)', 'status bar': '.toolbar.status', 'empty-state card': '#message',
    'help': '#help', 'update question': '#ask-updates', 'information panel': '#info-panel', 'theme pop-up': '#theme-menu',   // what is inside the pop-up is recon-theme's own picker, whose looks recon-theme tests
  };
  const read = (theme, look) => page.evaluate(([th, l, sels]) => {
    const r = document.documentElement; r.dataset.theme = th.id; r.dataset.tone = th.tone; r.dataset.surface = l;
    return Object.fromEntries(Object.entries(sels).map(([name, sel]) => {
      const e = document.querySelector(sel); if (!e) return [name, 'missing'];
      const c = getComputedStyle(e);
      return [name, [c.backgroundImage, c.boxShadow, c.backgroundColor, c.borderTopColor].join('|')];
    }));
  }, [theme, look, surfaces]);
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'shared', 'theme', 'themes.json'), 'utf8'));
  const unchanged = [];
  for (const theme of list.themes.filter((x) => !x.flat)) {
    const solid = await read(theme, 'solid');
    for (const look of ['metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon']) {
      const got = await read(theme, look);
      for (const name of Object.keys(surfaces)) {
        if (got[name] === 'missing') unchanged.push(`${theme.id}/${look}: ${name} is not there`);
        else if (got[name] === solid[name]) unchanged.push(`${theme.id}/${look}: ${name}`);
      }
    }
  }
  // One plain wrapped list: under the pop-up's title its body may scroll when the window is short, but nothing else is a scroll box
  const nested = await page.evaluate(() => [...document.querySelectorAll('#theme-menu *')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) || /auto|scroll/.test(getComputedStyle(e).overflowX)).map((e) => e.className || e.tagName));
  assert.deepStrictEqual(nested.filter((name) => name !== 'rt-themepop-body'), [], 'a scroll box inside the theme pop-up');
  t.diagnostic(`${list.themes.filter((x) => !x.flat).length} themes x 8 looks x ${Object.keys(surfaces).length} surfaces read`);
  assert.deepStrictEqual(unchanged, [], 'surfaces a look left as Solid has them');
  await transparency('reduce');
  const [night] = list.themes.filter((x) => x.id === 'dark');
  const panes = (look) => read(night, look);
  assert.deepStrictEqual(await panes('glass'), await panes('solid'), 'with less see-through asked for, the panes stay as Solid has them');
});

// Asked of the system and of Electron, not of our own settings. Linux: the viewing process is under a seccomp filter.
// Windows and macOS: Electron reports each process as sandboxed or not, and on Windows its integrity level.
test('the viewing process is in the sandbox', { skip: NO_SANDBOX && 'run without the sandbox' }, async (t) => {
  const { app, page } = await launch(t, path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  const seen = await app.evaluate(({ app: a, BrowserWindow }) => {
    const pid = BrowserWindow.getAllWindows()[0].webContents.getOSProcessId();
    const m = a.getAppMetrics().find((x) => x.pid === pid);
    return { pid, type: m.type, sandboxed: m.sandboxed, integrityLevel: m.integrityLevel, switchedOff: a.commandLine.hasSwitch('no-sandbox') };
  });
  if (process.platform === 'linux') seen.seccomp = /^Seccomp:\s*(\d)/m.exec(fs.readFileSync(`/proc/${seen.pid}/status`, 'utf8'))[1];
  t.diagnostic(`sandbox on ${process.platform}${BUILT ? ' (installed app)' : ''}: ${JSON.stringify({ ...seen, pid: undefined })}`);
  assert.strictEqual(seen.switchedOff, false);
  if (process.platform === 'linux') assert.strictEqual(seen.seccomp, '2');
  else assert.strictEqual(seen.sandboxed, true);
  if (process.platform === 'win32') assert.ok(['untrusted', 'low'].includes(seen.integrityLevel), seen.integrityLevel);
});

// A crash made on purpose: no real picture that crashes the engine is in the test set.
test('after the viewing process crashes the app says so and opens the next picture', async (t) => {
  const { app, page } = await launch(t, path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer());
  assert.match((await recovered(app, 'a.jpg', 'problem')).message, /made the viewer stop/);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript("document.getElementById('next').click()"));
  await recovered(app, 'b.png', 'picture');
});

// The memory watch once outlived the window and threw while the app was quitting, which left it running behind an error box.
test('closing the window with a picture open leaves nothing running that touches it', async (t) => {
  const { app, page } = await launch(t, path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  const errors = await app.evaluate(async ({ app: a, BrowserWindow }) => {
    const seen = [];
    const note = (err) => seen.push(err.message);
    process.on('uncaughtException', note);
    a.removeAllListeners('window-all-closed');     // stay up, to see what happens after the window has gone
    a.on('window-all-closed', () => {});
    BrowserWindow.getAllWindows()[0].destroy();
    await new Promise((done) => setTimeout(done, 1000));
    process.off('uncaughtException', note);
    return seen;
  });
  assert.deepStrictEqual(errors, []);
});

/** Waits for the menu bar to be shown or not. A Mac's menu bar is the system's own, so there is nothing to ask there. */
async function menuBar(app, wanted, when) {
  if (process.platform === 'darwin') return;
  const shown = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMenuBarVisible());
  for (let tries = 0; tries < 100 && (await shown()) !== wanted; tries += 1) await new Promise((done) => setTimeout(done, 50));
  // Once more after a moment: what hides it may run after the page has heard of the change.
  await new Promise((done) => setTimeout(done, 300));
  assert.strictEqual(await shown(), wanted, `menu bar ${wanted ? 'missing' : 'showing'} ${when}`);
}

const choose = (app, id) => app.evaluate(({ Menu }, item) => Menu.getApplicationMenu().getMenuItemById(item).click(), id);

test('the menu bar is there, and its commands do what the buttons do', async (t) => {
  const { app, page } = await launch(t, path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  const menu = await app.evaluate(({ Menu, BrowserWindow }) => ({
    top: Menu.getApplicationMenu().items.map((i) => i.label.replace('&', '')),
    visible: BrowserWindow.getAllWindows()[0].isMenuBarVisible(),
  }));
  const mac = process.platform === 'darwin';
  assert.deepStrictEqual(menu.top, [...(mac ? ['RT Photos'] : []), 'File', 'View', 'Go', 'Help']);
  if (!mac) assert.ok(menu.visible);
  await choose(app, 'zoom-in');
  await page.waitForFunction(() => document.getElementById('zoom').textContent === '125%');
  await choose(app, 'rotate-right');
  await page.waitForFunction(() => document.querySelector('#stage img').style.transform.includes('rotate(90deg)'));
  await choose(app, 'next');
  await until(page, 'b.png');
  await choose(app, 'previous');
  await until(page, 'a.jpg');
  // One press, one step: the menu shows the key but does not act on it a second time.
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(500);
  assert.strictEqual((await state(page)).name, 'b.png');
  await choose(app, 'full');
  await page.waitForSelector('body.full');
  if (!mac) assert.strictEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMenuBarVisible()), false);
  await choose(app, 'full');
  await page.waitForSelector('body:not(.full)');
});

test('Help lists the file types, and About gives the version', async (t) => {
  const { app, page } = await launch(t);
  assert.match(await page.textContent('#message-types'), /^Opens JPEG, PNG, .*SVG, HEIC, TIFF, QOI, TGA, PNM, Camera RAW, Photoshop, .*DDS\.$/);
  await choose(app, 'types');
  await page.waitForSelector('#help[open] [data-page="types"]:not([hidden])');
  const listed = await page.textContent('#help [data-page="types"]');
  for (const name of fs.readdirSync(folder)) assert.ok(listed.includes(path.extname(name)), `${name} is not listed`);
  assert.match(listed, /\.heic.*\.tiff.*\.qoi.*\.tga.*\.pam.*Not yet.*BigTIFF.*\.pfm/s);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#help:not([open])', { state: 'attached' });
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('about').click());
  await page.waitForSelector('#about[open]');
  assert.strictEqual(await page.textContent('#about-version'), `Version ${require('../package.json').version}`);
  assert.match(await page.textContent('#about'), /By Recon Towers Software\./);
  // The settings folder is named for the app's name (the tests choose another place for theirs), so this is the new folder's name
  // (the build that updates an old install in place keeps the old name here, on purpose: CI says which it is testing)
  assert.strictEqual(await app.evaluate(({ app: a }) => a.getName()), process.env.RPHOTOS_EXPECT_NAME || 'RT Photos');
});

// The settings folder is named after the product, which changed. On the first start the old settings are copied across; the old
// folder is never touched (a copy of the old app may be installed beside this one).
test('the first start brings the old settings across and leaves the old folder exactly as it was', async (t) => {
  const old = fs.mkdtempSync(path.join(tmp, 'old-data-'));
  fs.writeFileSync(path.join(old, 'settings.json'), JSON.stringify({ theme: 'light', look: 'crystal' }));
  const before = fs.readFileSync(path.join(old, 'settings.json'));
  const { app, page } = await launch(t, null, { RPHOTOS_OLD_DATA: old });
  assert.deepStrictEqual(await page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.surface]), ['light', 'crystal']);
  const user = await app.evaluate(({ app: a }) => a.getPath('userData'));
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(user, 'settings.json'), 'utf8')), { theme: 'light', look: 'crystal' });
  // a change made in the new app stays in the new folder
  await page.click('#theme-button');
  await page.click('#theme-menu [data-sec="mode"] [data-value="dark"]');
  await page.waitForTimeout(300);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(user, 'settings.json'), 'utf8')).theme, 'dark');
  assert.deepStrictEqual(fs.readFileSync(path.join(old, 'settings.json')), before);
});

// ---- HEIC. The pictures in test/heic/ are four blocks: red, green over blue, white (scripts/make-test-heic.py).
const heic = (name) => path.join(__dirname, 'heic', name);
const BLOCKS = { red: [220, 30, 30], green: [30, 180, 30], blue: [30, 30, 220], white: [240, 240, 240] };

/** The colour block seen near each corner of what is on screen, read as sRGB numbers, and the size. */
const corners = (page) => page.evaluate((blocks) => {
  const shown = document.querySelector('#stage img, #stage canvas');
  const width = shown.naturalWidth || shown.width;
  const height = shown.naturalHeight || shown.height;
  const copy = document.createElement('canvas');
  copy.width = width;
  copy.height = height;
  const g = copy.getContext('2d');
  g.drawImage(shown, 0, 0, width, height);
  const name = (x, y) => {
    const [r, gr, b] = g.getImageData(x, y, 1, 1).data;
    const far = ([R, G, B]) => Math.abs(r - R) + Math.abs(gr - G) + Math.abs(b - B);
    return Object.entries(blocks).sort((a, z) => far(a[1]) - far(z[1]))[0][0];
  };
  return { size: `${width}x${height}`, tag: shown.tagName, corners: [name(8, 8), name(width - 8, 8), name(8, height - 8), name(width - 8, height - 8)] };
}, BLOCKS);

// A STAND-IN for the computer's decoder, so that placing, cropping, turning and colour can be checked where there is no
// HEVC decoder. It proves nothing about decoding. Tile i of the grid is painted the colour that belongs at that place.
async function standIn(page) {
  await page.evaluate((blocks) => {
    const colours = Object.values(blocks);
    window.VideoDecoder = class {
      static async isConfigSupported() { return { supported: true }; }
      constructor({ output }) { this.output = output; this.state = 'unconfigured'; }
      configure() { this.state = 'configured'; }
      decode(chunk) {
        // 256-pixel tiles over a 480 x 400 picture whose blocks meet at 240, 200: each tile holds the block boundary.
        const c = new OffscreenCanvas(256, 256);
        const g = c.getContext('2d');
        const column = chunk.timestamp % 2;
        const row = Math.floor(chunk.timestamp / 2);
        colours.forEach((colour, i) => {
          g.fillStyle = `rgb(${colour})`;
          g.fillRect((i % 2) * 240 - column * 256, Math.floor(i / 2) * 200 - row * 256, 240, 200);
        });
        this.output(new VideoFrame(c, { timestamp: chunk.timestamp }));
      }
      async flush() {}
      close() { this.state = 'closed'; }
    };
  }, BLOCKS);
}

async function openByButton(app, page, file) {
  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file);
  await page.click('#open');
}

test('HEIC with a stand-in decoder: tiles are placed, cropped, turned and coloured', async (t) => {
  const { app, page } = await launch(t);
  await standIn(page);
  const shown = async (name) => {
    await openByButton(app, page, heic(name));
    await until(page, name);
    return corners(page);
  };
  assert.deepStrictEqual(await shown('grid.heic'), { size: '480x400', tag: 'CANVAS', corners: ['red', 'green', 'blue', 'white'] });
  // A quarter turn anticlockwise brings the right-hand side to the top.
  assert.deepStrictEqual(await shown('turned.heic'), { size: '400x480', tag: 'CANVAS', corners: ['green', 'white', 'red', 'blue'] });
  await page.keyboard.press('ArrowLeft');       // and it can be stepped away from
  // Display P3, as phones save: the numbers are kept and labelled, not converted twice.
  await shown('display-p3.heic');
  const p3 = await page.evaluate(() => {
    const g = document.querySelector('#stage canvas').getContext('2d');
    return { space: g.getContextAttributes().colorSpace, red: [...g.getImageData(8, 8, 1, 1, { colorSpace: 'display-p3' }).data].slice(0, 3) };
  });
  assert.strictEqual(p3.space, 'display-p3');
  p3.red.forEach((v, i) => assert.ok(Math.abs(v - BLOCKS.red[i]) <= 3, `P3 numbers changed: ${p3.red}`));
  // Any other profile is applied by the engine. This one exchanges red and green, which can't be mistaken.
  const swapped = await shown('swapped-profile.heic');
  assert.strictEqual(swapped.tag, 'IMG');
  assert.deepStrictEqual(swapped.corners.slice(0, 2), ['green', 'red']);
});

// The computer's own decoder, whatever it is. Where there is one the real picture must come out right; where there is
// none the app must say so. The line printed says which happened: only "DECODED" is proof of decoding.
test('HEIC with this computer’s own decoder', async (t) => {
  const { page } = await launch(t, heic('grid.heic'));
  await page.waitForFunction(() => ['picture', 'problem'].includes(document.documentElement.dataset.shown), null, { timeout: 60000 });
  const seen = await state(page);
  if (seen.shown === 'picture') {
    assert.deepStrictEqual(await corners(page), { size: '480x400', tag: 'CANVAS', corners: ['red', 'green', 'blue', 'white'] });
    t.diagnostic(`HEIC on ${process.platform}: DECODED by this computer`);
  } else {
    assert.match(seen.message, /needs an HEVC decoder, and this computer offers RT Photos none/);
    t.diagnostic(`HEIC on ${process.platform}: NOT decoded, no HEVC decoder here`);
  }
});

test('a damaged HEIC says so', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'heic-'));
  fs.writeFileSync(path.join(dir, 'cut.heic'), fs.readFileSync(heic('grid.heic')).subarray(0, 200));
  const { page } = await launch(t, path.join(dir, 'cut.heic'));
  assert.match((await until(page, 'cut.heic', 'problem')).message, /damaged|can’t read/);
});

test('a decoder that never answers is stopped by the time limit', async (t) => {
  const { app, page } = await launch(t, null, { RPHOTOS_LIMITS: '{"seconds":2}' });
  await standIn(page);
  await page.evaluate(() => { window.VideoDecoder.prototype.flush = () => new Promise(() => {}); });
  await openByButton(app, page, heic('grid.heic'));
  assert.match((await recovered(app, 'grid.heic', 'problem')).message, /more than 2 seconds/);
});

// recon-theme 0.5.0: buttons that stand apart, and the Crystal look. Measured from a picture of the real window, in every theme
// and every look: each toolbar button against the bar behind it (3:1), and its words (taken from its style) against its fill.
// Since 0.12.0 some looks mark a button with a lit ring and not with its fill, so the best of the edge and just inside it counts,
// as in recon-theme's own measure.
// The main button (Open) keeps the theme's accent, which the theme only ringed; its words are measured, its edge is not.
// High Contrast takes no finish and no coloured buttons: its words are measured and nothing else.
test('every theme and look: buttons stand apart from the bar, and their words can be read', async (t) => {
  const MARGIN = Number(process.env.LOOKS_MARGIN ?? 0.2);
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'shared', 'theme', 'themes.json'), 'utf8'));
  const { page } = await launch(t, path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  // The page buttons are hidden until a picture has pages: show them here, so they are measured like the rest
  await page.evaluate(() => document.querySelectorAll('.toolbar .tb-btn[hidden]').forEach((b) => { b.hidden = false; }));
  await page.evaluate(() => { window.__pixels = async (b64, points) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0);
    return points.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3)));
  }; });
  const lum = (c) => { const f = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const median = (cs) => [0, 1, 2].map((i) => cs.map((c) => c[i]).sort((x, y) => x - y)[cs.length >> 1]);
  const failures = [];
  let measured = 0;
  for (const theme of list.themes) {
    for (const surface of ['solid', 'metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon']) {
      await page.evaluate(([th, s]) => { const r = document.documentElement; r.dataset.theme = th.id; r.dataset.tone = th.tone; r.dataset.surface = th.flat ? 'solid' : s; }, [theme, surface]);
      const buttons = await page.evaluate(() => [...document.querySelectorAll('.toolbar:not(.status) .tb-btn')].map((b) => {
        const r = b.getBoundingClientRect();
        // Chromium may give the colour as oklch(): a canvas turns any colour into red, green and blue
        const c = document.createElement('canvas'); c.width = c.height = 1;
        const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.fillStyle = getComputedStyle(b).color; ctx.fillRect(0, 0, 1, 1);
        return { id: b.id, primary: b.classList.contains('tb-primary'), x: r.left, y: r.top, w: r.width, h: r.height, ink: Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)) };
      }));
      const shot = (await page.screenshot({ clip: { x: 0, y: 0, width: 1280, height: Math.ceil(Math.max(...buttons.map((b) => b.y + b.h))) + 12 } })).toString('base64');
      const dpr = await page.evaluate(() => devicePixelRatio);
      for (const b of buttons) {
        const px = (x, y) => [Math.round(x * dpr), Math.round(y * dpr)];
        const fillPoints = [0.3, 0.4, 0.5, 0.6, 0.7].map((f) => px(b.x + 5, b.y + b.h * f));
        const behindPoints = [2, 3, 4, 5].flatMap((d) => [0.3, 0.5, 0.7].map((f) => px(b.x - d, b.y + b.h * f)));
        const edges = [0, 0.5, 1, 1.5, 4, 5].flatMap((d) => [0.4, 0.5, 0.6].map((f) => px(b.x + d, b.y + b.h * f)));
        const got = await page.evaluate(([s, pts]) => window.__pixels(s, pts), [shot, [...fillPoints, ...behindPoints, ...edges]]);
        const fill = median(got.slice(0, 5));
        const behind = median(got.slice(5, 17));
        const ring = [0, 1, 2, 3, 4, 5].map((i) => median(got.slice(17 + i * 3, 20 + i * 3)));
        const ink = b.ink;
        const where = `${theme.id}/${surface} ${b.id}`;
        measured++;
        const words = ratio(ink, fill);
        if (words < 4.5 + MARGIN) failures.push(`${where}: words ${words.toFixed(2)}:1`);
        const apart = Math.max(...ring.map((c) => ratio(c, behind)));
        if (!b.primary && !theme.flat && apart < 3) failures.push(`${where}: against the bar ${apart.toFixed(2)}:1`);
      }
    }
  }
  t.diagnostic(`${measured} buttons measured, ${failures.length} under the line`);
  assert.deepStrictEqual(failures, []);
});

// ---- Broken and hostile files for the decoders we did not write (Chromium's). Each one in turn must end with a picture or a
// message, within the limits, and a good picture must open afterwards. A decoder may make something of a damaged file, so
// which of the two is not asked, except where the file claims to be far too big.
test('broken and hostile files of every kind the engine decodes end in a picture or a message, and the app carries on', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'hostile-engine-'));
  const files = require('./hostile-engine.cjs').make();
  // Numbered, so the folder is stepped through in this order
  const names = files.map(([name, bytes], i) => { const n = `${String(i + 1).padStart(3, '0')}-${name}`; fs.writeFileSync(path.join(dir, n), bytes); return n; });
  fs.copyFileSync(path.join(folder, 'a.jpg'), path.join(dir, '999-fine.jpg'));
  const { app } = await launch(t, path.join(dir, names[0]), {}, false);
  const window = (js) => app.evaluate(async ({ BrowserWindow }, code) => {
    const { webContents } = BrowserWindow.getAllWindows()[0];
    if (webContents.isCrashed() || webContents.isLoading()) return null;
    return Promise.race([webContents.executeJavaScript(code), new Promise((done) => setTimeout(done, 500, null))]);
  }, js).catch(() => null);
  const settled = async (name) => {
    const end = Date.now() + 40000;
    let last;
    while (Date.now() < end) {
      last = await window(`({ shown: document.documentElement.dataset.shown, name: document.getElementById('name')?.textContent, message: document.getElementById('message-text')?.textContent })`);
      if (last?.name === name && ['picture', 'problem'].includes(last.shown)) return last;
      await new Promise((done) => setTimeout(done, 100));
    }
    throw new Error(`${name} neither showed nor gave a message: ${JSON.stringify(last)}`);
  };
  const tally = { picture: 0, problem: 0 };
  const stopped = [];
  for (const [i, name] of [...names, '999-fine.jpg'].entries()) {
    if (i) await window("document.getElementById('next').click()");
    const got = await settled(name);
    tally[got.shown] += 1;
    if (got.shown === 'problem') assert.ok(got.message.length > 10, `${name}: a message with nothing in it`);
    if (/claims-huge/.test(name)) assert.match(got.message, /safety limit/, name);
    if (/made the viewer stop|too much memory|took more than/.test(got.shown === 'problem' ? got.message : '')) stopped.push(`${name}: ${got.message}`);
  }
  assert.strictEqual((await settled('999-fine.jpg')).shown, 'picture');
  t.diagnostic(`${names.length} hostile files: ${tally.picture - 1} shown, ${tally.problem} said why; stopped by a limit or a crash: ${stopped.length ? stopped.join('; ') : 'none'}`);
});

// ---- QOI, TGA, PNM and TIFF. The pictures in test/formats/ are made by scripts/make-test-formats.py; their numbers are
// the same formulas as in test/formats.test.cjs, which compares every pixel. Here the real window shows them.
const formats = (name) => path.join(__dirname, 'formats', name);
const zlib = require('node:zlib');
const { make: hostile, tiff: makeTiff } = require('./hostile-files.cjs');

const pixel = (page, x, y) => page.evaluate(([px, py]) => Array.from(document.querySelector('#stage canvas').getContext('2d').getImageData(px, py, 1, 1).data), [x, y]);
const near = (got, want, by = 0) => got.every((v, i) => Math.abs(v - want[i]) <= by);

test('QOI, TGA, PNM and TIFF open in the window, with the right colours', async (t) => {
  const RED = [220, 30, 30, 255]; const GREEN = [30, 180, 30, 255]; const BLUE = [30, 30, 220, 255]; const YELLOW = [240, 220, 30, 255];
  for (const file of ['rgb.qoi', 'rgba-rle.tga', 'rgb-topdown.tga', 'rgb-ascii.ppm', 'rgb16.ppm', 'rgb-lzw-predictor.tif', 'rgb-deflate-predictor.tif', 'rgb-tiles.tif', 'rgb-planar.tif', 'rgb16-predictor.tif']) {
    const { page } = await launch(t, formats(file));
    const shown = await until(page, file);
    assert.match(shown.facts, new RegExp(`^(QOI|TGA|PNM|TIFF), 64 × 48`), file);
    // inside each block, away from the gradient band and the corner marks
    const seen = [await pixel(page, 10, 10), await pixel(page, 50, 10), await pixel(page, 10, 40), await pixel(page, 50, 40)];
    // a canvas keeps colours with alpha multiplied in, so a see-through one comes back a few steps off
    if (file === 'rgba-rle.tga') [RED, [30, 180, 30, 80], BLUE, [240, 220, 30, 200]].forEach((want, i) => assert.ok(near(seen[i], want, 8), `${file} ${i}: ${seen[i]}`));
    else assert.deepStrictEqual(seen, [RED, GREEN, BLUE, YELLOW], file);
  }
});

test('a TIFF with a colour profile is shown in the profile’s colours', async (t) => {
  const seen = async (file) => {
    const { page } = await launch(t, formats(file));
    assert.match((await until(page, file)).facts, /^TIFF, 64 × 48/, file);
    return page.evaluate(() => {
      const shown = document.querySelector('#stage img, #stage canvas');
      const copy = document.createElement('canvas');
      copy.width = 64; copy.height = 48;
      const g = copy.getContext('2d');
      g.drawImage(shown, 0, 0);
      const at = (x, y) => [...g.getImageData(x, y, 1, 1).data];
      return { tag: shown.tagName, block: at(10, 10), other: at(50, 10) };
    });
  };
  // this profile exchanges red and green, so it can't be mistaken for having been left out
  const swapped = await seen('profile-swapped.tif');
  assert.strictEqual(swapped.tag, 'IMG');
  assert.ok(swapped.block[1] > 150 && swapped.block[0] < 90 && swapped.other[0] > 150 && swapped.other[1] < 90, `${swapped.block} ${swapped.other}`);
  // see-through parts stay see-through
  const alpha = await seen('profile-alpha.tif');
  assert.ok(near([alpha.block[3]], [128], 3) && alpha.block[1] > alpha.block[0], `${alpha.block}`);
  // grey measured as light: 128 comes out much lighter
  const grey = await seen('profile-grey-linear.tif');
  assert.ok(near(grey.block.slice(0, 3), [188, 188, 188], 4), `${grey.block}`);
  // sRGB is what the screen is told anyway, and a profile the engine can't use leaves the picture as it was read
  for (const file of ['profile-srgb.tif', 'profile-damaged.tif']) {
    const plain = await seen(file);
    assert.ok(near(plain.block, [220, 30, 30, 255], 3), `${file} ${plain.block}`);
  }
});

test('a phone photo’s clip is offered, plays only when asked, and stops', async (t) => {
  const motion = (name) => path.join(__dirname, 'motion', name);
  for (const file of ['motion.jpg', 'IMG_0001.JPG']) {
    const { page } = await launch(t, motion(file));
    await until(page, file);
    assert.ok(await page.locator('#motion').isVisible(), file);
    assert.strictEqual(await page.locator('#stage video').count(), 0, 'nothing plays by itself');
    await page.keyboard.press('p');
    // the picture is red and the clip is blue: what the player shows says the clip is really being decoded
    // Read in the same step as the wait: the clip is short, and on a slow computer it is gone by the next one.
    const colour = await (await page.waitForFunction(() => {
      const video = document.querySelector('#stage video');
      if (!(video?.currentTime > 0.2)) return null;
      const c = document.createElement('canvas');
      c.width = 8; c.height = 8;
      const g = c.getContext('2d');
      g.drawImage(video, 0, 0, 8, 8);
      return [...g.getImageData(4, 4, 1, 1).data];
    })).jsonValue();
    assert.ok(colour[2] > 150 && colour[0] < 90, `${file} ${colour}`);
    await page.waitForSelector('#stage video', { state: 'detached' });           // it ends by itself
    await page.click('#motion');
    await page.waitForSelector('#stage video', { state: 'attached' });
    await page.keyboard.press('Escape');
    assert.strictEqual(await page.locator('#stage video').count(), 0);
  }
  const { page } = await launch(t, motion('still.jpg'));
  await until(page, 'still.jpg');
  assert.ok(await page.locator('#motion').isHidden());
});

test('the offer to be the default viewer opens from the menu, says what can be done, and changes nothing by itself', async (t) => {
  const { app, page } = await launch(t);
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('default').click());
  await page.waitForSelector('#default[open]');
  const text = await page.textContent('#default-text');
  // An installed .deb or .rpm can set it itself, and ticks the kinds; a run from the source says why it can't.
  const kinds = await page.locator('#default-kinds input').count();
  assert.match(text, { win32: /Windows/, darwin: /Finder/, linux: kinds ? /Tick the kinds/ : /desktop/ }[process.platform]);
  assert.strictEqual(await page.locator('#default-go').isVisible(), process.platform === 'win32' || kinds > 0);
  await page.click('#default-close');
  assert.ok(await page.locator('#default').isHidden());
});

test('TIFF with JPEG inside is read by the window’s own decoder', async (t) => {
  for (const file of ['rgb-jpeg.tif', 'rgb-jpeg-tiles.tif']) {
    const { page } = await launch(t, formats(file));
    assert.match((await until(page, file)).facts, /^TIFF, 64 × 48/);
    const seen = [await pixel(page, 10, 10), await pixel(page, 50, 10), await pixel(page, 10, 40), await pixel(page, 50, 40)];
    [[220, 30, 30], [30, 180, 30], [30, 30, 220], [240, 220, 30]].forEach((want, i) => assert.ok(near(seen[i].slice(0, 3), want, 40), `${file} ${i}: ${seen[i]}`));
  }
});

test('a picture’s own way-up tag is applied to a TIFF', async (t) => {
  const six = await launch(t, formats('orientation-6.tif'));
  assert.match((await until(six.page, 'orientation-6.tif')).facts, /48 × 64/);
  assert.deepStrictEqual(await pixel(six.page, 0, 0), [30, 30, 220, 255]);               // the bottom left of the file, turned a quarter
  const three = await launch(t, formats('rgb-orientation-3.tif'));
  assert.match((await until(three.page, 'rgb-orientation-3.tif')).facts, /64 × 48/);
  assert.deepStrictEqual(await pixel(three.page, 0, 0), [0, 0, 0, 255]);                 // the far corner, turned right round
});

test('a TIFF with pages shows page buttons, which turn the pages by button, key and menu', async (t) => {
  const { app, page } = await launch(t, formats('pages-3.tif'));
  assert.match((await until(page, 'pages-3.tif')).facts, /^TIFF, 64 × 48, page 1 of 3$/);
  assert.strictEqual(await page.isVisible('#page-next'), true);
  const facts = () => page.textContent('#facts');
  const wait = (text) => page.waitForFunction((x) => document.getElementById('facts').textContent.includes(x) && document.documentElement.dataset.shown === 'picture', text);
  await page.click('#page-next');
  await wait('page 2 of 3');
  assert.deepStrictEqual(await pixel(page, 4, 4), [255, 0, 0, 255]);                       // the flat squares
  await page.keyboard.press(']');
  await wait('32 × 24, page 3 of 3');
  await choose(app, 'page-next');
  await wait('64 × 48, page 1 of 3');
  await page.keyboard.press('[');
  await wait('page 3 of 3');
  await choose(app, 'page-previous');
  await wait('page 2 of 3');
  assert.match(await facts(), /^TIFF, 64 × 48, page 2 of 3$/);
  // a picture with one page has no page buttons, and the picture arrows still step through the folder
  const one = await launch(t, formats('rgb-plain.tif'));
  await until(one.page, 'rgb-plain.tif');
  assert.strictEqual(await one.page.isVisible('#page-next'), false);
});

test('a page that can’t be read says so, and the other pages can still be reached', async (t) => {
  const good = { fields: [[256, 4, [2]], [257, 4, [2]], [258, 3, [8]], [259, 3, [1]], [262, 3, [1]], [277, 3, [1]]], data: Buffer.alloc(4, 90) };
  const odd = { ...good, fields: good.fields.map((f) => (f[0] === 259 ? [259, 3, [34712]] : f)) };       // JPEG 2000
  const file = path.join(tmp, 'second-page-bad.tif');
  fs.writeFileSync(file, makeTiff([good, odd, good]));
  const { page } = await launch(t, file);
  await until(page, 'second-page-bad.tif');
  await page.click('#page-next');
  await page.waitForFunction(() => document.documentElement.dataset.shown === 'problem');
  assert.match(await page.textContent('#message-text'), /JPEG 2000, which RT Photos can’t open yet/);
  assert.strictEqual(await page.isVisible('#page-next'), true);
  await page.click('#page-next');
  await page.waitForFunction(() => document.documentElement.dataset.shown === 'picture' && document.getElementById('facts').textContent.includes('page 3 of 3'));
});

test('kinds that do not open yet say what they are, and broken ones say they are broken', async (t) => {
  for (const [file, text] of [['cmyk.tif', /CMYK colours, which RT Photos can’t open yet/], ['fax-group4.tif', /CCITT fax/], ['bigtiff.tif', /BigTIFF/]]) {
    const { page } = await launch(t, formats(file));
    assert.match((await until(page, file, 'problem')).message, text, file);
  }
  const cut = path.join(tmp, 'cut.tif');
  fs.writeFileSync(cut, fs.readFileSync(formats('rgb-lzw.tif')).subarray(0, 300));
  const { page } = await launch(t, cut);
  assert.match((await until(page, 'cut.tif', 'problem')).message, /damaged/);
});

test('every hostile file is refused in words, and the app carries on', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'hostile-'));
  const files = hostile();
  for (const name of Object.keys(files)) fs.writeFileSync(path.join(dir, name), files[name]);
  fs.copyFileSync(path.join(folder, 'a.jpg'), path.join(dir, 'zz-ordinary.jpg'));
  const shownOk = new Set(['tiff-chain-loops-back.tif', 'tiff-odd-way-up.tif', 'tiff-16-samples-of-16-bits.tif', 'zz-ordinary.jpg']);
  const everyone = [...Object.keys(files), 'zz-ordinary.jpg'];
  const { app, page } = await launch(t, path.join(dir, Object.keys(files)[0]));
  const seen = new Set();
  // Stepped through in whatever order the system sorts names; each is judged by its own name.
  for (let i = 0; i < everyone.length; i += 1) {
    if (i) await page.keyboard.press('ArrowRight');
    await page.waitForFunction(([seenNames]) => {
      const name = document.getElementById('name').textContent;
      return name && !seenNames.includes(name) && ['picture', 'problem'].includes(document.documentElement.dataset.shown);
    }, [[...seen]], { timeout: 60000 });
    const got = await state(page);
    assert.ok(everyone.includes(got.name), got.name);
    seen.add(got.name);
    assert.strictEqual(got.shown, shownOk.has(got.name) ? 'picture' : 'problem', got.name);
    if (!shownOk.has(got.name)) assert.ok(got.message.length > 10, `${got.name} said nothing`);
  }
  assert.strictEqual(seen.size, everyone.length);
  assert.strictEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
});

test('turning to a page that never finishes is stopped by the time limit, and the app carries on', async (t) => {
  // Page 2 is packed with Deflate. Once page 1 is up, the window's decompressor is replaced by one that never answers, so
  // page 2 can't finish however fast the computer is. The page turn must start the time limit again, as a new picture does.
  const small = { fields: [[256, 4, [2]], [257, 4, [2]], [258, 3, [8]], [259, 3, [1]], [262, 3, [1]], [277, 3, [1]]], data: Buffer.alloc(4, 90) };
  const packed = { ...small, fields: small.fields.map((f) => (f[0] === 259 ? [259, 3, [8]] : f)), data: zlib.deflateSync(Buffer.alloc(4, 90)) };
  const file = path.join(tmp, 'stuck-page.tif');
  fs.writeFileSync(file, makeTiff([small, packed]));
  const { app, page } = await launch(t, file, { RPHOTOS_LIMITS: '{"seconds":1}' });
  await until(page, 'stuck-page.tif');
  await page.waitForTimeout(1500);                       // longer than the limit: page 1's own limit is over, and it did not stop it
  assert.strictEqual((await state(page)).shown, 'picture');
  await page.evaluate(() => { window.DecompressionStream = function () { return { writable: new WritableStream(), readable: new ReadableStream({ pull: () => new Promise(() => {}) }) }; }; });
  await page.click('#page-next').catch(() => {});       // the window's process is ended while the click is being reported
  const stopped = await recovered(app, 'stuck-page.tif', 'problem');
  assert.match(stopped.message, /took more than 1 second to show, so it was stopped/);
});

// ---- New versions. The updater itself is tested in recon-core and test/updates.test.cjs; here a made-up answer stands in for it
// (an unpackaged app listens to RPHOTOS_TEST_UPDATE, only after the person has said yes).
const NEWER = { RPHOTOS_TEST_UPDATE: JSON.stringify({ state: 'available', version: '99.0.0' }) };

test('nothing is shown before the person answers, and after No nothing is shown either', async (t) => {
  const { page } = await launch(t, path.join(folder, 'a.jpg'), NEWER);
  await page.waitForSelector('#ask-updates', { state: 'visible' });
  await page.waitForTimeout(1500);
  assert.strictEqual(await page.isVisible('.rt-update-notice'), false);
  await page.click('#ask-no');
  await page.waitForTimeout(1500);
  assert.strictEqual(await page.isVisible('#ask-updates'), false);
  assert.strictEqual(await page.isVisible('.rt-update-notice'), false);
});

test('after Yes, a newer version is shown on the update card, and Later puts it away', { skip: BUILT ? 'an installed app never listens to a made-up answer' : false }, async (t) => {
  const { app, page } = await launch(t, path.join(folder, 'a.jpg'), NEWER);
  await app.evaluate(({ shell }) => { global.__opened = []; shell.openExternal = async (url) => { global.__opened.push(url); }; });
  await page.click('#ask-yes');
  await page.waitForSelector('.rt-update-notice', { state: 'visible' });
  assert.match(await page.textContent('.rt-update-notice'), /Version 99\.0\.0 is available/);
  await page.click('.rt-update-primary');
  await page.waitForTimeout(300);
  assert.deepStrictEqual(await app.evaluate(() => global.__opened), ['https://github.com/neogentrics/rt-photos/releases']);
  await page.click('.rt-update-later');
  assert.strictEqual(await page.isVisible('.rt-update-notice'), false);
});

test('a downloaded update shows Restart to update, which asks the app to restart', { skip: BUILT ? 'an installed app never listens to a made-up answer' : false }, async (t) => {
  const ready = { RPHOTOS_TEST_UPDATE: JSON.stringify({ state: 'ready', version: '99.0.0' }) };
  const { page } = await launch(t, path.join(folder, 'a.jpg'), ready);
  await page.click('#ask-yes');
  await page.waitForSelector('.rt-update-notice', { state: 'visible' });
  assert.match(await page.textContent('.rt-update-notice'), /Restart to update/);
  assert.strictEqual(await page.evaluate(() => typeof window.photos.restartForUpdate), 'function');
});

test('Help has the keyboard shortcuts, and every button has a name', async (t) => {
  const { page } = await launch(t);
  await page.keyboard.press('?');
  await page.waitForSelector('#help[open] [data-page="keys"]:not([hidden])');
  assert.match(await page.textContent('#help [data-page="keys"]'), /Ctrl\+O/);
  await page.click('#help-close');
  const nameless = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => !b.closest('[hidden]') && !(b.getAttribute('aria-label') || b.textContent).trim()).map((b) => b.id || b.outerHTML));
  assert.deepStrictEqual(nameless, []);
});

// Issue #23: one help, a topic at a time, sized to the window, and closed by its button, Escape or a click outside.
test('the help shows one topic at a time, fits a small window, and closes three ways', async (t) => {
  const { app, page } = await launch(t);
  const open = () => page.evaluate(() => document.getElementById('help').open);
  await page.keyboard.press('F1');
  await page.waitForSelector('#help[open]');
  const shown = () => page.evaluate(() => [...document.querySelectorAll('#help [data-page]')].filter((p) => !p.hidden).map((p) => p.dataset.page));
  assert.deepStrictEqual(await shown(), ['start']);
  for (const topic of ['keys', 'types', 'looks', 'privacy', 'trouble']) {
    await page.click(`#help [data-topic="${topic}"]`);
    assert.deepStrictEqual(await shown(), [topic]);
  }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(420, 360));
  await page.waitForFunction(() => window.innerWidth <= 440);
  const inside = () => page.evaluate(() => ['help', 'help-close'].every((id) => {
    const r = document.getElementById(id).getBoundingClientRect();
    return r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight + 1 && r.right <= window.innerWidth + 1;
  }));
  assert.ok(await inside(), 'the help or its Close button is outside a small window');
  await page.click('#help-close');
  assert.strictEqual(await open(), false);
  await page.keyboard.press('?');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.getElementById('help').open);
  await page.keyboard.press('?');
  await page.mouse.click(4, 4);
  await page.waitForFunction(() => !document.getElementById('help').open);
});

// Issue #26: Close Picture, recent pictures (clearable, and able to be turned off), and Theme and Look in the menus.
test('a picture can be closed, is remembered, and the list can be cleared or turned off', async (t) => {
  const { app, page } = await launch(t, path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  const user = await app.evaluate(({ app: a }) => a.getPath('userData'));
  const recent = () => (fs.existsSync(path.join(user, 'recent.json')) ? JSON.parse(fs.readFileSync(path.join(user, 'recent.json'), 'utf8')) : []);
  const saved = () => JSON.parse(fs.readFileSync(path.join(user, 'settings.json'), 'utf8'));
  const enabled = (id) => app.evaluate(({ Menu }, i) => Menu.getApplicationMenu().getMenuItemById(i).enabled, id);
  assert.ok(await enabled('close'));
  await page.keyboard.press('Control+w');
  await page.waitForFunction(() => document.documentElement.dataset.shown === 'nothing');
  assert.strictEqual(await page.locator('#stage img').count(), 0);
  assert.strictEqual(await enabled('close'), false);
  assert.strictEqual(await page.locator('#recent-list li').count(), 1);
  assert.deepStrictEqual(recent(), [path.join(folder, 'a.jpg')]);
  // Looking at a picture never writes the settings
  assert.ok(!fs.existsSync(path.join(user, 'settings.json')));
  // The page is given names, never a path
  assert.ok(!(await page.textContent('#recent')).includes(folder));
  await page.click('#recent-list button');
  await until(page, 'a.jpg');
  await choose(app, 'close');
  await page.waitForFunction(() => document.documentElement.dataset.shown === 'nothing');
  await choose(app, 'recent:0');
  await until(page, 'a.jpg');
  await choose(app, 'close');
  await page.click('#recent-clear');
  await page.waitForSelector('#recent', { state: 'hidden' });
  assert.deepStrictEqual(recent(), []);
  await choose(app, 'recent-keep');       // off
  for (let i = 0; i < 100 && saved().keepRecent !== false; i += 1) await page.waitForTimeout(50);
  await page.evaluate(() => window.photos.recentOpen(0));
  await app.evaluate(({ app: a }, file) => a.emit('open-file', { preventDefault() {} }, file), path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  assert.deepStrictEqual(recent(), []);
  assert.strictEqual(saved().keepRecent, false);
});

test('a theme and a look chosen in the View menu are applied, ticked and remembered', async (t) => {
  const { app, page } = await launch(t);
  const ticked = (id) => app.evaluate(({ Menu }, i) => Menu.getApplicationMenu().getMenuItemById(i).checked, id);
  await choose(app, 'theme:light');
  await choose(app, 'mode:light');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light' && document.documentElement.dataset.mode === 'light');
  await choose(app, 'look:glass');
  await page.waitForFunction(() => document.documentElement.dataset.surface === 'glass');
  await page.waitForTimeout(200);
  assert.ok(await ticked('theme:light'));
  assert.ok(await ticked('mode:light'));
  assert.ok(await ticked('look:glass'));
  const user = await app.evaluate(({ app: a }) => a.getPath('userData'));
  const saved = JSON.parse(fs.readFileSync(path.join(user, 'settings.json'), 'utf8'));
  assert.deepStrictEqual([saved.theme, saved.mode, saved.look], ['light', 'light', 'glass']);
  // Dark keeps the family, and the family stays ticked
  await choose(app, 'mode:dark');
  await page.waitForFunction(() => document.documentElement.dataset.tone === 'dark');
  await page.waitForTimeout(200);
  assert.ok(await ticked('theme:light'));
  assert.ok(await ticked('mode:dark'));
});

test('the information panel shows what the file and its camera say, and follows the picture', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'exif-'));
  const jpeg = fs.readFileSync(path.join(folder, 'a.jpg'));
  fs.writeFileSync(path.join(dir, '1-camera.jpg'), require('./exif-block.cjs').intoJpeg(jpeg));
  fs.copyFileSync(path.join(folder, 'b.png'), path.join(dir, '2-plain.png'));
  const { app, page } = await launch(t, path.join(dir, '1-camera.jpg'));
  await until(page, '1-camera.jpg');
  assert.ok(await page.locator('#info-panel').isHidden());
  await page.keyboard.press('i');
  const panel = () => page.textContent('#info-list');
  for (const fact of ['1-camera.jpg', '64 × 48 pixels', '2025-06-01 12:34', 'Testcam One', '1/125 s, f/2.8, ISO 200, 35 mm', '29.42410, -98.49360']) assert.ok((await panel()).includes(fact), fact);
  await page.keyboard.press('ArrowRight');
  await until(page, '2-plain.png');
  assert.ok((await panel()).includes('2-plain.png'));
  assert.ok(!(await panel()).includes('Testcam'));
  await choose(app, 'info');
  await page.waitForSelector('#info-panel', { state: 'hidden' });
  await page.click('#info');
  await page.waitForSelector('#info-panel', { state: 'visible' });
  await choose(app, 'close');
  await page.waitForSelector('#info-panel', { state: 'hidden' });
  assert.ok(await page.locator('#info').isHidden());
});

// Thumbnail strip: off until asked for; made in a process of its own, so one that dies does not touch the viewer.
test('the thumbnail strip shows the folder, goes to a picture, and survives its maker dying', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'strip-'));
  fs.copyFileSync(path.join(folder, 'a.jpg'), path.join(dir, '1.jpg'));
  fs.copyFileSync(path.join(folder, 'b.png'), path.join(dir, '2.png'));
  fs.writeFileSync(path.join(dir, '3.png'), fs.readFileSync(path.join(folder, 'b.png')).subarray(0, 40));       // damaged
  fs.writeFileSync(path.join(dir, '4.qoi'), Buffer.from([0x71, 0x6f, 0x69, 0x66, 0, 0, 0, 1, 0, 0, 0, 1, 4, 0, 0xff, 10, 20, 30, 255, 0, 0, 0, 0, 0, 0, 0, 1]));
  const { app, page } = await launch(t, path.join(dir, '1.jpg'));
  await until(page, '1.jpg');
  const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  assert.ok(await page.locator('#strip').isHidden());
  assert.strictEqual(await windows(), 1);
  await page.keyboard.press('t');
  const pictured = (n) => page.waitForFunction((count) => document.querySelectorAll('#strip img').length === count, n);
  await pictured(3);
  assert.strictEqual(await page.locator('#strip-list button').count(), 4);
  assert.strictEqual(await page.locator('#strip-list button[aria-current]').getAttribute('title'), '1.jpg');
  assert.strictEqual(await page.textContent('#strip-list li:nth-child(3) span'), 'PNG');
  await page.click('#strip-list li:nth-child(2) button');
  await until(page, '2.png');
  assert.strictEqual(await page.locator('#strip-list button[aria-current]').getAttribute('title'), '2.png');

  // The maker dies; the viewer carries on, and another is made when one is wanted
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => !w.isVisible()).webContents.forcefullyCrashRenderer());
  await new Promise((done) => setTimeout(done, 500));
  assert.strictEqual(await windows(), 1);
  await until(page, '2.png');
  const other = fs.mkdtempSync(path.join(tmp, 'strip-other-'));
  fs.copyFileSync(path.join(folder, 'a.jpg'), path.join(other, 'x.jpg'));
  await app.evaluate(({ app: a }, file) => a.emit('open-file', { preventDefault() {} }, file), path.join(other, 'x.jpg'));
  await until(page, 'x.jpg');
  await pictured(1);

  await choose(app, 'close');
  await page.waitForSelector('#strip', { state: 'hidden' });
  await choose(app, 'strip');
  const user = await app.evaluate(({ app: a }) => a.getPath('userData'));
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(user, 'settings.json'), 'utf8')).strip, false);
  assert.strictEqual(await windows(), 1);

  // With the hidden window still there, closing the viewer must still end the app (a Mac app stays, as is its way)
  if (process.platform !== 'darwin') {
    await choose(app, 'strip');
    // A file not seen before, so that the maker is needed again
    fs.copyFileSync(path.join(folder, 'b.png'), path.join(other, 'y.png'));
    fs.rmSync(path.join(other, 'x.jpg'));
    await app.evaluate(({ app: a }, file) => a.emit('open-file', { preventDefault() {} }, file), path.join(other, 'y.png'));
    await pictured(1);
    assert.strictEqual(await windows(), 2);
    const gone = app.waitForEvent('close', { timeout: 15000 });
    await app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows().find((w) => w.isVisible()).close(), 50); });
    await gone;
  }
});

test('What’s new opens once after an update, and from Help at any time', async (t) => {
  const { app, page } = await launch(t);
  const isOpen = () => page.evaluate(() => Boolean(document.getElementById('whatsNew')?.open));
  assert.strictEqual(await isOpen(), false, 'nothing on a first run');
  await page.click('#ask-no');
  // as if the copy run last had been 1.0.0
  const data = await app.evaluate(({ app: a }) => a.getPath('userData'));
  fs.writeFileSync(path.join(data, 'seen.json'), JSON.stringify({ version: '1.0.0' }));
  const settings = fs.readFileSync(path.join(data, 'settings.json'), 'utf8');
  await page.reload();
  await page.waitForSelector('#whatsNew[open]');
  const text = await page.textContent('#whatsNew');
  assert.match(text, new RegExp(`What’s new in RT Photos ${require('../package.json').version}`));
  const released = [...fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8').matchAll(/^## \[(\d[^\]]*)\]/gm)].map((m) => m[1]);
  for (const v of released.slice(0, 4)) assert.ok(text.includes(`Version ${v}`), `the notes of ${v}`);
  assert.ok(!text.includes(`Version ${released[4]}`), 'four releases at most');
  assert.doesNotMatch(text, /The first release/);
  assert.strictEqual(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'), settings, 'the settings are not rewritten');
  await page.keyboard.press('Escape');
  assert.strictEqual(await isOpen(), false);
  await page.reload();
  await page.waitForSelector('html[data-ready="1"]');
  assert.strictEqual(await isOpen(), false, 'only once');
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('whatsnew').click());
  await page.waitForSelector('#whatsNew[open]');
});

// ---- Camera and artist files (test/previews/, made by scripts/make-test-camera.py): the real window shows them.
const previews = (name) => path.join(__dirname, 'previews', name);

test('camera and artist files open in the window, and get thumbnails', async (t) => {
  const BLOCKS = { red: [220, 40, 40], green: [40, 180, 40], blue: [40, 40, 220] };
  // what is at the top left and the top right of the picture on screen
  const corners = (page) => page.evaluate(() => {
    const shown = document.querySelector('#stage img, #stage canvas');
    const w = shown.naturalWidth || shown.width;
    const h = shown.naturalHeight || shown.height;
    const copy = document.createElement('canvas');
    copy.width = w; copy.height = h;
    const g = copy.getContext('2d');
    g.drawImage(shown, 0, 0, w, h);
    return [[w / 4, h / 4], [(3 * w) / 4, h / 4]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3));
  });
  const names = ['camera.nef', 'camera.raf', 'camera-turned.cr2', 'drawing.ora', 'painting.kra', 'layout.sketch', 'art.procreate', 'app.icns', 'rgb.psd', 'dxt5.dds', 'light.hdr', 'zip.exr'];
  const labels = ['Camera RAW preview', 'Camera RAW preview', 'Camera RAW preview', 'OpenRaster', 'Krita', 'Sketch preview', 'Procreate preview', 'Mac icon', 'Photoshop', 'DDS', 'Radiance HDR', 'OpenEXR'];
  for (const [i, file] of names.entries()) {
    const { page } = await launch(t, previews(file));
    const shown = await until(page, file);
    const turned = file.includes('turned');
    assert.ok(shown.facts.startsWith(`${labels[i]}, ${turned ? '48 × 64' : '64 × 48'}`), `${file}: ${shown.facts}`);
    // turned a quarter to the right, the bottom left (blue) comes to the top left
    const want = turned ? [BLOCKS.blue, BLOCKS.red] : [BLOCKS.red, BLOCKS.green];
    const seen = await corners(page);
    assert.ok(seen.every((got, k) => near(got, want[k], 8)), `${file}: ${seen.join(' | ')}`);
  }
  // A preview far smaller than the photo: LibRaw develops the photo itself (the blocks, told by the colour that leads).
  const leads = ([r, g, b]) => (r > 2 * g && r > 2 * b ? 'red' : g > 2 * r && g > 2 * b ? 'green' : b > 2 * r && b > 2 * g ? 'blue' : 'grey');
  for (const [file, size, want] of [['camera-small-preview.dng', '128 × 96', ['red', 'green']], ['camera-small-preview-turned.dng', '96 × 128', ['blue', 'red']]]) {
    const { page } = await launch(t, previews(file));
    await until(page, file);
    await page.waitForFunction((text) => document.getElementById('facts').textContent === text, `Camera RAW, ${size}`);
    assert.deepStrictEqual((await corners(page)).map(leads), want, file);
  }
  const dir = fs.mkdtempSync(path.join(tmp, 'previews-'));
  for (const file of ['camera.nef', 'drawing.ora', 'rgb.psd', 'zip.exr']) fs.copyFileSync(previews(file), path.join(dir, file));
  const { page } = await launch(t, path.join(dir, 'camera.nef'));
  await until(page, 'camera.nef');
  await page.keyboard.press('t');
  await page.waitForFunction(() => document.querySelectorAll('#strip img').length === 4);
});

// ---- Save a copy, Copy Picture and the slideshow.
test('a copy is saved in the chosen kind and size, turned as shown, and the original is never written', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'save-'));
  const original = path.join(dir, 'picture.tif');
  fs.copyFileSync(formats('rgb-plain.tif'), original);
  const before = fs.readFileSync(original);
  const { app, page } = await launch(t, original);
  await until(page, 'picture.tif');
  // The system's Save box, answered by the test: it remembers what it was offered
  const answer = (name) => app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async (win, options) => { globalThis.offered = options.defaultPath; return file ? { canceled: false, filePath: file } : { canceled: true }; };
  }, name);
  const save = async (kind, size = '0') => {
    await page.selectOption('#save-format', kind);
    await page.selectOption('#save-size', size);
    await page.evaluate(() => { document.getElementById('save-result').textContent = ''; });
    await page.click('#save-go');
    await page.waitForFunction(() => !document.getElementById('save-go').disabled);
    return page.textContent('#save-result');
  };
  await choose(app, 'save-copy');
  await page.waitForSelector('#save[open]');
  await answer(path.join(dir, 'out.png'));
  assert.strictEqual(await save('png'), 'Saved as out.png');
  assert.strictEqual(await app.evaluate(() => globalThis.offered), path.join(dir, 'picture copy.png'));
  const png = fs.readFileSync(path.join(dir, 'out.png'));
  assert.deepStrictEqual([png.toString('latin1', 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)], ['PNG', 64, 48]);
  // no ending typed: the right one is added
  await answer(path.join(dir, 'smaller'));
  assert.strictEqual(await save('jpg'), 'Saved as smaller.jpg');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'smaller.jpg')).readUInt16BE(0), 0xffd8);
  await answer(path.join(dir, 'web.webp'));
  assert.strictEqual(await save('webp'), 'Saved as web.webp');
  // the open picture itself is refused, and a cancelled box writes nothing
  await answer(original);
  assert.match(await save('png'), /^Saved as picture\.tif\.png$/);
  await answer(null);
  assert.strictEqual(await save('jpg'), '');
  assert.deepStrictEqual(fs.readFileSync(original), before);
  await page.click('#save-close');
  // turned a quarter, the copy is taller than it is wide
  await page.keyboard.press('r');
  await choose(app, 'save-copy');
  await answer(path.join(dir, 'turned.png'));
  assert.strictEqual(await save('png'), 'Saved as turned.png');
  const turned = fs.readFileSync(path.join(dir, 'turned.png'));
  assert.deepStrictEqual([turned.readUInt32BE(16), turned.readUInt32BE(20)], [48, 64]);
  await page.click('#save-close');
  // and the clipboard gets what is on screen
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await choose(app, 'copy');
  const copied = () => app.evaluate(async ({ clipboard }) => {
    const item = (await clipboard.read()).find((one) => one.types.includes('image/png'));
    if (!item) return null;
    const bytes = Buffer.from(await (await item.getType('image/png')).arrayBuffer());
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  });
  let size = null;
  for (let i = 0; i < 50 && !size; i += 1) {
    await new Promise((done) => setTimeout(done, 100));
    size = await copied();
  }
  assert.deepStrictEqual(size, [48, 64]);
});

test('a copy without hidden information, a cropped copy, and copies of the whole folder', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'tidy-'));
  const out = fs.mkdtempSync(path.join(tmp, 'tidy-out-'));
  const jpg = fs.readFileSync(path.join(folder, 'a.jpg'));
  const comment = Buffer.from('SecretPlace');
  const noted = Buffer.concat([jpg.subarray(0, 2), Buffer.from([0xff, 0xfe, 0, comment.length + 2]), comment, jpg.subarray(2)]);
  const originals = { '1.jpg': noted, '2.png': fs.readFileSync(path.join(folder, 'b.png')), '3.gif': fs.readFileSync(path.join(folder, 'c.gif')) };
  for (const [name, bytes] of Object.entries(originals)) fs.writeFileSync(path.join(dir, name), bytes);
  const { app, page } = await launch(t, path.join(dir, '1.jpg'));
  await until(page, '1.jpg');
  await app.evaluate(({ dialog }, [file, folderOut]) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folderOut] });
  }, [path.join(dir, 'clean.jpg'), out]);
  const saved = async () => {
    await page.evaluate(() => { document.getElementById('save-result').textContent = ''; });
    await page.click('#save-go');
    await page.waitForFunction(() => document.getElementById('save-result').textContent && !document.getElementById('save-go').disabled);
    return page.textContent('#save-result');
  };

  await choose(app, 'save-copy');
  await page.selectOption('#save-format', 'clean');
  assert.ok(await page.isDisabled('#save-size'));
  assert.strictEqual(await saved(), 'Saved as clean.jpg. Left out: comments.');
  assert.ok(!fs.readFileSync(path.join(dir, 'clean.jpg')).includes('SecretPlace'));
  await page.click('#save-close');

  // Cropping: nothing is asked while the rectangle is as it came; once it is changed, Esc asks first.
  await choose(app, 'crop');
  await page.waitForSelector('#crop-layer', { state: 'visible' });
  await page.keyboard.press('Escape');
  await page.waitForSelector('#crop-layer', { state: 'hidden' });
  await choose(app, 'crop');
  const before = await page.textContent('#crop-size');
  await page.keyboard.press('Shift+ArrowLeft');
  const after = await page.textContent('#crop-size');
  assert.notStrictEqual(after, before);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#crop-drop[open]');
  await page.click('#crop-drop-no');
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, path.join(dir, 'part.png'));
  await page.click('#crop-save');
  assert.ok(await page.$eval('#save-format [value=clean]', (e) => e.disabled), 'a part is never the same file');
  await page.selectOption('#save-format', 'png');
  assert.strictEqual(await saved(), 'Saved as part.png');
  const part = fs.readFileSync(path.join(dir, 'part.png'));
  assert.strictEqual(`${part.readUInt32BE(16)} × ${part.readUInt32BE(20)}`, after);
  await page.click('#save-close');
  await page.keyboard.press('Escape');                      // saved, so nothing to lose
  await page.waitForSelector('#crop-layer', { state: 'hidden' });
  fs.rmSync(path.join(dir, 'clean.jpg'));
  fs.rmSync(path.join(dir, 'part.png'));

  const run = async (format) => {
    await page.selectOption('#batch-format', format);
    await page.evaluate(() => { document.getElementById('batch-result').textContent = ''; });
    await page.click('#batch-go');
    await page.waitForFunction(() => /saved in/.test(document.getElementById('batch-result').textContent), null, { timeout: 60000 });
    return page.textContent('#batch-result');
  };
  await choose(app, 'batch');
  await page.waitForSelector('#batch-box[open]');
  assert.match(await run('clean'), /^2 copies saved in .*1 passed by/);
  assert.ok(!fs.readFileSync(path.join(out, '1.jpg')).includes('SecretPlace'));
  assert.match(await run('jpg'), /^3 copies saved in /);
  assert.deepStrictEqual(fs.readdirSync(out).sort(), ['1 2.jpg', '1.jpg', '2.jpg', '2.png', '3.jpg']);
  for (const [name, bytes] of Object.entries(originals)) assert.deepStrictEqual(fs.readFileSync(path.join(dir, name)), bytes, `${name} is as it was`);
});

test('printing sends one page with the picture on it, and the wallpaper is a copy set by the desktop’s own command', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'show-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  // A stand-in for gsettings, which writes down what it was told
  fs.writeFileSync(path.join(bin, 'gsettings'), '#!/bin/sh\necho "$@" >> "$(dirname "$0")/told"\n', { mode: 0o755 });
  const original = path.join(dir, 'a.jpg');
  fs.copyFileSync(path.join(folder, 'a.jpg'), original);
  const before = fs.readFileSync(original);
  const { app, page } = await launch(t, original, { XDG_CURRENT_DESKTOP: 'GNOME', PATH: `${bin}:${process.env.PATH}` });
  await until(page, 'a.jpg');
  await app.evaluate(({ BrowserWindow }) => {
    const web = BrowserWindow.getAllWindows()[0].webContents;
    web.getPrintersAsync = async () => globalThis.printers || [];
    web.print = (options, done) => {
      web.printToPDF({ landscape: options.landscape, preferCSSPageSize: true }).then((pdf) => { globalThis.printed = { options, pdf: pdf.toString('latin1') }; done(true, ''); }, (e) => done(false, e.message));
    };
  });
  if (process.platform === 'linux') {
    await choose(app, 'print');
    await page.waitForSelector('#note:not([hidden])');
    assert.match(await page.textContent('#note'), /^No printer is set up/);
    await page.click('#note');
  }
  await app.evaluate(() => { globalThis.printers = [{ name: 'Paper' }]; });
  await choose(app, 'print');
  await page.waitForFunction(() => !document.getElementById('print-sheet').hasAttribute('src'));
  let printed = null;
  for (let i = 0; i < 100 && !printed; i += 1) { printed = await app.evaluate(() => globalThis.printed || null); await page.waitForTimeout(100); }
  assert.strictEqual(printed.pdf.match(/\/Type\s*\/Page\b/g).length, 1, 'one page');
  assert.ok(printed.pdf.includes('/Image'), 'with the picture on it');
  assert.ok(await page.isHidden('#note'), 'and nothing to report');

  if (process.platform !== 'linux') return;
  await choose(app, 'wallpaper');
  await page.waitForSelector('#note:not([hidden])');
  assert.match(await page.textContent('#note'), /^Set as your wallpaper/);
  const told = fs.readFileSync(path.join(bin, 'told'), 'utf8').trim().split('\n');
  assert.strictEqual(told.length, 2);
  assert.match(told[0], /^set org\.gnome\.desktop\.background picture-uri file:\/\/.+\/wallpaper\/wallpaper-a\.jpg$/);
  for (const next of ['b', 'a']) {
    await page.evaluate(() => { document.getElementById('note').hidden = true; });
    await page.waitForTimeout(20);
    await choose(app, 'wallpaper');
    await page.waitForSelector('#note:not([hidden])');
    assert.ok(fs.readFileSync(path.join(bin, 'told'), 'utf8').trim().endsWith(`wallpaper-${next}.jpg`));
  }
  const user = await app.evaluate(({ app: a }) => a.getPath('userData'));
  assert.deepStrictEqual(fs.readdirSync(path.join(user, 'wallpaper')).sort(), ['wallpaper-a.jpg', 'wallpaper-b.jpg']);
  assert.deepStrictEqual(fs.readFileSync(original), before);
});

test('a slideshow moves through the folder, passes a damaged picture, and ends with Esc', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'slides-'));
  fs.copyFileSync(path.join(folder, 'a.jpg'), path.join(dir, '1.jpg'));
  fs.writeFileSync(path.join(dir, '2.png'), fs.readFileSync(path.join(folder, 'b.png')).subarray(0, 40));
  fs.copyFileSync(path.join(folder, 'b.png'), path.join(dir, '3.png'));
  const { app, page } = await launch(t, path.join(dir, '1.jpg'));
  await until(page, '1.jpg');
  await choose(app, 'speed-3');
  const user = await app.evaluate(({ app: a }) => a.getPath('userData'));
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(user, 'settings.json'), 'utf8')).slideSeconds, 3);
  await page.keyboard.press('s');
  assert.strictEqual(await page.evaluate(() => document.documentElement.dataset.slideshow), 'on');
  await until(page, '2.png', 'problem');
  await until(page, '3.png');
  await page.keyboard.press('Escape');
  assert.strictEqual(await page.evaluate(() => document.documentElement.dataset.slideshow), 'off');
  await new Promise((done) => setTimeout(done, 3500));
  assert.strictEqual(await page.textContent('#name'), '3.png');
});

test('the Open box starts beside the picture on screen, and every box closes on a click outside it', async (t) => {
  const { app, page } = await launch(t, path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  await app.evaluate(({ dialog }) => { dialog.showOpenDialog = async (win, options) => { globalThis.asked = options.defaultPath; return { canceled: true, filePaths: [] }; }; });
  await page.click('#open');
  await page.waitForTimeout(200);
  assert.strictEqual(await app.evaluate(() => globalThis.asked), folder);
  for (const id of ['help', 'save', 'default']) {
    await page.evaluate((i) => document.getElementById(i).showModal(), id);
    await page.mouse.click(3, 3);
    await page.waitForFunction((i) => !document.getElementById(i).open, id, { timeout: 5000 });
  }
});

test('every button on screen changes when the pointer is over it', async (t) => {
  const { page } = await launch(t, path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  await page.keyboard.press('t');
  await page.waitForSelector('#strip-list button');
  const look = (el) => { const c = getComputedStyle(el); return [c.backgroundColor, c.backgroundImage, c.boxShadow, c.borderColor, c.color, c.filter, c.transform, c.opacity, c.outlineStyle].join('|'); };
  const flat = [];
  for (const button of await page.locator('button:visible').all()) {
    await page.mouse.move(500, 300);
    await page.waitForTimeout(250);
    const before = await button.evaluate(look);
    await button.hover();
    await page.waitForTimeout(250);
    if (before === await button.evaluate(look)) flat.push(await button.evaluate((el) => el.id || el.className || el.textContent));
  }
  assert.deepStrictEqual(flat, []);
});

test('About has a Support us on Patreon button that opens the page in the browser, by mouse or keyboard', async (t) => {
  const { app, page } = await launch(t, path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  await app.evaluate(({ shell }) => { global.__opened = []; shell.openExternal = async (url) => { global.__opened.push(url); }; });
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('about').click());
  await page.waitForSelector('#about[open]');
  assert.strictEqual(await page.textContent('#about-patreon'), 'Support us on Patreon');
  assert.deepStrictEqual(await app.evaluate(() => global.__opened), [], 'nothing opens by itself');
  await page.click('#about-patreon');
  await page.focus('#about-patreon');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const address = 'https://www.patreon.com/ReconTowersSoftware';
  assert.deepStrictEqual(await app.evaluate(() => global.__opened), [address, address]);
  assert.strictEqual(page.url().endsWith('index.html'), true, 'the app itself went nowhere');
});

test('Help, Theme and About are one size, taken from the window', async (t) => {
  const { app, page } = await launch(t, path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  const sizes = async () => {
    const got = [];
    for (const [open, box, shut] of [['help', '#help[open]', 'Escape'], ['about', '#about[open]', 'Escape'], [null, '#theme-menu:not([hidden])', 'Escape']]) {
      if (open) await app.evaluate(({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).click(), open);
      else await page.click('#theme-button');
      await page.waitForSelector(box);
      got.push(await page.$eval(box, (e) => [Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height), innerWidth, innerHeight]));
      await page.keyboard.press(shut);                // the Theme window can lie over its own button
      await page.waitForSelector(box, { state: 'hidden' }).catch(() => {});
    }
    return got;
  };
  const resize = async (w, h) => {
    await app.evaluate(({ BrowserWindow }, [a, b]) => BrowserWindow.getAllWindows()[0].setContentSize(a, b), [w, h]);
    await page.waitForFunction((a) => Math.abs(innerWidth - a) < 4, w);
  };
  const check = (got) => {
    for (const [w, h, vw, vh] of got) {
      assert.ok(Math.abs(w - got[0][0]) <= 2 && Math.abs(h - got[0][1]) <= 3, `the boxes differ: ${JSON.stringify(got)}`);
      assert.ok(w <= vw && h <= vh, `a box is larger than the window: ${JSON.stringify(got)}`);
    }
  };
  await resize(800, 600);
  const small = await sizes();
  check(small);
  await resize(1600, 1000);
  const large = await sizes();
  check(large);
  // A short CI screen (the macOS runners') cannot give the window the height asked for: judge the height by what it got.
  const taller = large[0][3] / small[0][3];
  const grewDown = taller > 1.3 ? large[0][1] > small[0][1] * 1.3 : large[0][1] >= small[0][1];
  assert.ok(large[0][0] > small[0][0] * 1.5 && grewDown, `the boxes did not grow: ${JSON.stringify([small, large])}`);
});

// The grid: asked for, sorted, filtered, and gone again, with no file touched.
test('the grid shows the folder, sorts and filters it, opens a picture and changes nothing', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'grid-'));
  const make = (name, from, age) => { fs.copyFileSync(path.join(folder, from), path.join(dir, name)); const when = new Date(Date.now() - age * 86400000); fs.utimesSync(path.join(dir, name), when, when); };
  make('1-old.jpg', 'a.jpg', 30);
  make('2-new.png', 'b.png', 1);
  make('3-mid.bmp', 'e.bmp', 10);
  const before = fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n)).toString('base64'), fs.statSync(path.join(dir, n)).mtimeMs]);
  const { page } = await launch(t, path.join(dir, '1-old.jpg'));
  await until(page, '1-old.jpg');
  const names = () => page.$$eval('#grid-list button', (all) => all.map((b) => b.title));
  await page.keyboard.press('g');
  await page.waitForFunction(() => document.querySelectorAll('#grid-list img').length === 3);
  // Each small picture sits inside its own tile: none is piled on another.
  assert.ok(await page.$$eval('#grid-list button', (all) => all.every((b) => { const t = b.getBoundingClientRect(); const i = b.querySelector('img').getBoundingClientRect(); return i.left >= t.left && i.right <= t.right && i.top >= t.top && i.bottom <= t.bottom; })));
  assert.deepStrictEqual(await names(), ['1-old.jpg', '2-new.png', '3-mid.bmp']);
  assert.ok(await page.locator('#next').isDisabled());
  await page.selectOption('#grid-sort', 'date');
  assert.deepStrictEqual(await names(), ['2-new.png', '3-mid.bmp', '1-old.jpg']);
  await page.click('#grid-reverse');
  assert.deepStrictEqual(await names(), ['1-old.jpg', '3-mid.bmp', '2-new.png']);
  await page.click('#grid-reverse');
  await page.selectOption('#grid-sort', 'size');
  assert.strictEqual((await names())[0], '3-mid.bmp');
  await page.selectOption('#grid-sort', 'type');
  assert.deepStrictEqual(await names(), ['3-mid.bmp', '1-old.jpg', '2-new.png']);
  await page.fill('#grid-filter', 'NEW');
  assert.deepStrictEqual(await names(), ['2-new.png']);
  assert.strictEqual(await page.textContent('#grid-count'), '1 of 3 pictures');
  await page.fill('#grid-filter', 'nothing like it');
  assert.match(await page.textContent('#grid-count'), /No picture name holds/);
  await page.press('#grid-filter', 'Escape');       // first Escape empties the box, the next closes the grid
  assert.strictEqual((await names()).length, 3);
  await page.press('#grid-filter', 'Escape');
  await page.waitForSelector('#grid-view', { state: 'hidden' });
  assert.ok(await page.locator('#next').isEnabled());
  await page.click('#grid-button');
  await page.waitForSelector('#grid-list button');
  await page.click('#grid-list button[title="3-mid.bmp"]');
  await until(page, '3-mid.bmp');
  assert.ok(await page.locator('#grid-view').isHidden());
  // Arrow keys move between the tiles, Enter opens one, and the viewer's own keys do not reach the picture behind.
  await page.keyboard.press('g');
  await page.waitForFunction(() => document.activeElement?.title === '3-mid.bmp');
  await page.keyboard.press('r');
  await page.keyboard.press('Home');       // the sort chosen before still holds: by type, bmp, jpg, png
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  const after = await until(page, '2-new.png');
  assert.doesNotMatch(after.transform, /rotate\(90deg\)/);
  assert.deepStrictEqual(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n)).toString('base64'), fs.statSync(path.join(dir, n)).mtimeMs]), before);
});

// recon-theme 0.12.0: nine themes were taken out. A person who had one is told once which colours they have now.
test('a theme that was taken out is replaced by its family, and said once', async (t) => {
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'shared', 'theme', 'themes.json'), 'utf8'));
  const gone = list.themes.find((x) => x.replaces?.length);
  const family = list.families.find((f) => f.id === gone.family);
  const old = fs.mkdtempSync(path.join(tmp, 'gone-data-'));
  fs.writeFileSync(path.join(old, 'settings.json'), JSON.stringify({ theme: gone.replaces[0], look: 'solid' }));
  const { app, page } = await launch(t, null, { RPHOTOS_OLD_DATA: old });
  await page.locator('#theme-moved').waitFor({ state: 'visible' });
  assert.match(await page.textContent('#theme-moved-text'), new RegExp(`is now ${family.label}\\.`));
  assert.ok([family.light, family.dark].includes(await page.evaluate(() => document.documentElement.dataset.theme)));
  const user = await app.evaluate(({ app: a }) => a.getPath('userData'));
  await page.waitForTimeout(300);
  assert.ok([family.light, family.dark].includes(JSON.parse(fs.readFileSync(path.join(user, 'settings.json'), 'utf8')).theme), 'the new name is saved');
  await page.click('#theme-moved-ok');
  assert.ok(await page.locator('#theme-moved').isHidden());
});

test('every look reaches every part, by the theme’s own check', async (t) => {
  const { page } = await launch(t, path.join(folder, 'a.jpg'));
  await until(page, 'a.jpg');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-contrast', value: 'no-preference' }, { name: 'prefers-reduced-transparency', value: 'no-preference' }] });
  const plain = async (where) => {
    const found = await page.evaluate(async () => (await import('./shared/theme/look-check.js')).checkLooks());
    assert.deepStrictEqual(found, [], where);
  };
  await plain('the picture');
  await page.click('#theme-button');
  await plain('with the Theme pop-up');
  await page.keyboard.press('Escape');
  await page.click('#grid-button');
  await page.locator('#grid-view').waitFor({ state: 'visible' });
  await plain('the grid');
});

// Rename, Move, Copy to, Trash and Compare. Each uses a folder of its own.
function ownFolder(files = ['a.jpg', 'b.png', 'c.gif']) {
  const dir = fs.mkdtempSync(path.join(tmp, 'own-'));
  for (const name of files) fs.copyFileSync(path.join(__dirname, 'pictures', name), path.join(dir, name));
  return dir;
}
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort();
const noteSays = (page, pattern) => page.waitForFunction((source) => !document.getElementById('note').hidden && new RegExp(source).test(document.getElementById('note').textContent), pattern.source);

test('Rename from the menu and F2: the ending stays, a taken name is refused, a typed name is not dropped unasked', async (t) => {
  const dir = ownFolder();
  const before = fs.readFileSync(path.join(dir, 'a.jpg'));
  const { app, page } = await launch(t, path.join(dir, 'a.jpg'));
  await until(page, 'a.jpg');
  await choose(app, 'rename');
  await page.waitForSelector('#rename-box[open]');
  assert.strictEqual(await page.inputValue('#rename-name'), 'a');
  assert.strictEqual(await page.textContent('#rename-ending'), '.jpg');
  await page.fill('#rename-name', 'zebra');
  await page.press('#rename-name', 'Escape');
  assert.ok(await page.isVisible('#rename-leave'), 'asks before the typed name is lost');
  await page.click('#rename-keep');
  await page.fill('#rename-name', '.hidden');
  await page.press('#rename-name', 'Enter');
  await page.waitForFunction(() => /hidden/.test(document.getElementById('rename-result').textContent));
  await page.fill('#rename-name', 'zebra');
  await page.press('#rename-name', 'Enter');
  await until(page, 'zebra.jpg');
  assert.deepStrictEqual(files(dir), ['b.png', 'c.gif', 'zebra.jpg']);
  assert.deepStrictEqual(fs.readFileSync(path.join(dir, 'zebra.jpg')), before);
  assert.strictEqual(await page.textContent('#position'), '3 of 3', 'the folder is in its new order');
  fs.copyFileSync(path.join(dir, 'b.png'), path.join(dir, 'taken.jpg'));
  await page.keyboard.press('F2');
  await page.fill('#rename-name', 'taken');
  await page.press('#rename-name', 'Enter');
  await page.waitForFunction(() => /already a file/.test(document.getElementById('rename-result').textContent));
  assert.deepStrictEqual(files(dir), ['b.png', 'c.gif', 'taken.jpg', 'zebra.jpg']);
  await page.click('#rename-cancel');
  await page.click('#rename-discard');
  assert.strictEqual(await page.isVisible('#rename-box'), false);
});

test('Move to Folder and Copy to Folder go where the folder box says, and never replace a file', async (t) => {
  const dir = ownFolder();
  const other = fs.mkdtempSync(path.join(tmp, 'other-'));
  const { app, page } = await launch(t, path.join(dir, 'a.jpg'));
  await until(page, 'a.jpg');
  await app.evaluate(({ dialog }, to) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [to] }); }, other);
  await choose(app, 'copy-to');
  await noteSays(page, /^Copied a\.jpg/);
  assert.deepStrictEqual(files(other), ['a.jpg']);
  await choose(app, 'move');
  await noteSays(page, /already a file called/);
  assert.deepStrictEqual(files(dir), ['a.jpg', 'b.png', 'c.gif']);
  fs.rmSync(path.join(other, 'a.jpg'));
  await choose(app, 'move');
  await until(page, 'b.png');
  await noteSays(page, /^Moved a\.jpg/);
  assert.deepStrictEqual(files(dir), ['b.png', 'c.gif']);
  assert.deepStrictEqual(files(other), ['a.jpg']);
  assert.strictEqual(await page.textContent('#position'), '1 of 2');
});

test('Trash asks first, takes a clip with it, and leaves the file when there is no Trash', async (t) => {
  const dir = ownFolder();
  fs.writeFileSync(path.join(dir, 'a.mov'), 'clip');
  const bin = fs.mkdtempSync(path.join(tmp, 'bin-'));
  const { app, page } = await launch(t, path.join(dir, 'a.jpg'));
  await until(page, 'a.jpg');
  // the question and the Trash are stood in for; the real Trash is tried on the built app
  await app.evaluate(({ dialog, shell }, to) => {
    const node = process.mainModule.require;
    global.__asked = [];
    global.__answer = 1;
    global.__full = false;
    dialog.showMessageBox = async (window, box) => { global.__asked.push(box); return { response: global.__answer }; };
    shell.trashItem = async (file) => { if (global.__full) throw new Error('no trash'); node('node:fs').renameSync(file, node('node:path').join(to, node('node:path').basename(file))); };
  }, bin);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(500);
  assert.deepStrictEqual(files(dir), ['a.jpg', 'a.mov', 'b.png', 'c.gif'], 'Cancel keeps it');
  const [asked] = await app.evaluate(() => global.__asked);
  assert.match(asked.message, /Move “a\.jpg” to the (Recycle Bin|Trash)\?/);
  assert.match(asked.detail, /a\.mov/);
  await app.evaluate(() => { global.__answer = 0; global.__full = true; });
  await page.keyboard.press('Delete');
  await noteSays(page, /left where it is/);
  assert.deepStrictEqual(files(dir), ['a.jpg', 'a.mov', 'b.png', 'c.gif']);
  await app.evaluate(() => { global.__full = false; });
  await choose(app, 'trash');
  await until(page, 'b.png');
  assert.deepStrictEqual(files(dir), ['b.png', 'c.gif']);
  assert.deepStrictEqual(files(bin), ['a.jpg', 'a.mov']);
  // from the grid: the tile the keys are on, not the picture behind
  await page.keyboard.press('g');
  await page.focus('#grid-list button[title="c.gif"]');
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => document.getElementById('position').textContent === '1 of 1');
  assert.deepStrictEqual(files(dir), ['b.png']);
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => document.documentElement.dataset.shown === 'nothing');
  assert.deepStrictEqual(files(dir), []);
});

test('Compare shows two pictures, steps each side, zooms them together and opens either', async (t) => {
  const dir = ownFolder(['a.jpg', 'b.png', 'c.gif']);
  fs.writeFileSync(path.join(dir, 'd.png'), 'not a picture');
  const { app, page } = await launch(t, path.join(dir, 'a.jpg'));
  await until(page, 'a.jpg');
  const names = () => page.$$eval('.compare-name', (all) => all.map((e) => e.textContent));
  const facts = () => page.$$eval('.compare-facts', (all) => all.map((e) => e.textContent));
  const both = () => page.waitForFunction(() => [0, 1].every((n) => document.querySelector(`#compare-${n} .compare-view`).firstElementChild));
  await page.click('#compare-button');
  await both();
  assert.deepStrictEqual(await names(), ['a.jpg', 'b.png']);
  assert.match((await facts())[0], /^64 × 48 · \d+ KB · shown at 100%$/);
  await page.keyboard.press('+');
  assert.match((await facts())[0], /shown at 125%/);
  assert.match((await facts())[1], /shown at 125%/);
  await page.click('#actual');
  assert.match((await facts())[1], /shown at 100%/);
  await page.keyboard.press('ArrowRight');
  await both();
  assert.deepStrictEqual(await names(), ['a.jpg', 'c.gif']);
  await page.click('#compare-1 .compare-next');
  await page.waitForFunction(() => /./.test(document.querySelector('#compare-1 .compare-facts').textContent) && document.querySelector('#compare-1 .compare-facts').textContent !== 'Opening…');
  assert.deepStrictEqual(await names(), ['a.jpg', 'd.png']);
  assert.doesNotMatch((await facts())[1], /shown at/, 'a file that is no picture says why instead');
  await page.click('#compare-0 .compare-next');
  await both().catch(() => {});
  assert.deepStrictEqual(await names(), ['b.png', 'd.png']);
  await page.click('#compare-0 .compare-open');
  await until(page, 'b.png');
  assert.strictEqual(await page.isVisible('#compare-box'), false);
  await page.keyboard.press('c');
  await page.waitForSelector('#compare-box', { state: 'visible' });
  await page.keyboard.press('Escape');
  await page.waitForSelector('#compare-box', { state: 'hidden' });
  await until(page, 'b.png');
  await choose(app, 'compare');
  await page.waitForSelector('#compare-box', { state: 'visible' });
  await choose(app, 'grid');
  await page.waitForSelector('#grid-view', { state: 'visible' });
  assert.strictEqual(await page.isVisible('#compare-box'), false);
});
