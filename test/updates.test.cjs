'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { newest, feedFor, isPortable, FEED } = require('../src/main/updates');

test('the shared update card is the copy core.lock describes', async () => {
  const { verify } = await import(pathToFileURL(path.join(__dirname, '..', 'scripts', 'core-sync.mjs')));
  assert.deepStrictEqual(verify(path.join(__dirname, '..')), []);
});

test('the newest published version above this one is found; drafts and odd tags are not', () => {
  const list = [{ tag_name: 'v0.1.0-alpha.1' }, { tag_name: 'v0.1.0-alpha.10' }, { tag_name: 'v0.1.0-alpha.2' }, { tag_name: 'v9.9.9', draft: true }, { tag_name: 'nightly' }];
  assert.strictEqual(newest(list, '0.1.0-alpha.2'), '0.1.0-alpha.10');
  assert.strictEqual(newest(list, '0.1.0-alpha.10'), '');
  assert.strictEqual(newest([{ tag_name: 'v0.1.0' }], '0.1.0-alpha.2'), '0.1.0');
  assert.strictEqual(newest([{ tag_name: 'v0.2.0-alpha.1' }], '0.1.0'), '', 'a normal version is not offered a test one');
  assert.strictEqual(newest({ message: 'rate limited' }, '0.1.0'), '');
});

test('the check can only be pointed at this computer', () => {
  assert.strictEqual(feedFor({}), FEED);
  assert.strictEqual(feedFor({ RPHOTOS_UPDATE_FEED: 'https://example.com/x' }), FEED);
  assert.strictEqual(feedFor({ RPHOTOS_UPDATE_FEED: 'http://127.0.0.1.example.com:80/x' }), FEED);
  assert.strictEqual(feedFor({ RPHOTOS_UPDATE_FEED: 'http://127.0.0.1:4567/x' }), 'http://127.0.0.1:4567/x');
});

test('a portable copy is known by what its wrapper sets', () => {
  assert.ok(isPortable({ PORTABLE_EXECUTABLE_DIR: 'D:\\tools' }, 'win32'));
  assert.ok(isPortable({ APPIMAGE: '/home/a/Recon.AppImage' }, 'linux'));
  assert.ok(!isPortable({}, 'win32'));
  assert.ok(!isPortable({}, 'linux'));
  assert.ok(!isPortable({ PORTABLE_EXECUTABLE_DIR: '/x' }, 'darwin'));
});

test('a feed that has moved (a renamed repository answers with a redirect) is followed, to GitHub or the same place only', async () => {
  const http = require('node:http');
  const { getJson, mayFollow } = require('../src/main/updates');
  const server = http.createServer((req, res) => {
    if (req.url === '/old') { res.writeHead(301, { Location: '/new' }); res.end(); }
    else if (req.url === '/away') { res.writeHead(301, { Location: 'http://example.com/x' }); res.end(); }
    else if (req.url === '/loop') { res.writeHead(301, { Location: '/loop' }); res.end(); }
    else { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('[{"tag_name":"v9.0.0"}]'); }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.deepStrictEqual(await getJson(`${base}/old`), [{ tag_name: 'v9.0.0' }]);
    await assert.rejects(getJson(`${base}/away`), /redirect elsewhere/);
    await assert.rejects(getJson(`${base}/loop`));
  } finally { server.close(); }
  assert.ok(mayFollow('https://api.github.com/repos/a/b/releases', 'https://api.github.com/repositories/1/releases'));
  assert.ok(!mayFollow('https://api.github.com/x', 'https://example.com/x'));
  assert.ok(!mayFollow('https://api.github.com/x', 'http://api.github.com/x'));
});
