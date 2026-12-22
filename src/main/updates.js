'use strict';
// The only part of the app that goes online, and only after the person has said yes (docs/decisions.md, 6). One GET to
// GitHub for the list of releases; nothing about the person or their pictures is sent. It never downloads or installs
// anything: a newer version is shown on the shared card, whose button opens the download page in the browser.
const http = require('node:http');
const https = require('node:https');

const RELEASES_PAGE = 'https://github.com/neogentrics/rt-photos/releases';
const FEED = 'https://api.github.com/repos/neogentrics/rt-photos/releases?per_page=30';

function parse(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v ?? ''));
  return m ? { nums: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] } : null;
}

function compare(a, b) {
  const x = parse(a); const y = parse(b);
  for (let i = 0; i < 3; i += 1) if (x.nums[i] !== y.nums[i]) return x.nums[i] < y.nums[i] ? -1 : 1;
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i += 1) {
    const [p, q] = [x.pre[i], y.pre[i]];
    if (p === q) continue;
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    if (/^\d+$/.test(p) && /^\d+$/.test(q)) return +p < +q ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

/** The newest published version above `current`, or ''. A test version hears of test versions; a normal one does not. */
function newest(releases, current) {
  let best = '';
  for (const r of Array.isArray(releases) ? releases : []) {
    const v = parse(r?.tag_name);
    if (!v || r.draft || (v.pre.length && !parse(current).pre.length)) continue;
    const name = String(r.tag_name).replace(/^v/, '');
    if (compare(name, current) > 0 && (!best || compare(name, best) > 0)) best = name;
  }
  return best;
}

/** A test may point the check at a server on this computer, and nowhere else. */
function feedFor(env) {
  return /^http:\/\/127\.0\.0\.1:\d+\//.test(env.RPHOTOS_UPDATE_FEED || '') ? env.RPHOTOS_UPDATE_FEED : FEED;
}

/** Where a redirect may go: GitHub's own API (a renamed repository answers with one), or the same place the request went. */
function mayFollow(from, to) {
  const a = new URL(from); const b = new URL(to);
  return (b.protocol === 'https:' && b.hostname === 'api.github.com') || (b.protocol === a.protocol && b.host === a.host);
}

function getJson(url, hops = 0) {
  return new Promise((done, fail) => {
    const req = (url.startsWith('https:') ? https : http).get(url, { headers: { 'User-Agent': 'RTPhotos', Accept: 'application/vnd.github+json' }, timeout: 15000 }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && hops < 3) {
        res.resume();
        let next;
        try { next = new URL(res.headers.location, url).href; } catch { fail(new Error('bad redirect')); return; }
        if (!mayFollow(url, next)) { fail(new Error('redirect elsewhere')); return; }
        getJson(next, hops + 1).then(done, fail);
        return;
      }
      if (res.statusCode !== 200) { res.resume(); fail(new Error(`status ${res.statusCode}`)); return; }
      const parts = []; let size = 0;
      res.on('data', (d) => { size += d.length; if (size > 5e6) req.destroy(new Error('too large')); else parts.push(d); });
      res.on('end', () => { try { done(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch (err) { fail(err); } });
      res.on('error', fail);
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', fail);
  });
}

const check = async (current, env = process.env) => newest(await getJson(feedFor(env)), current);

/** A loose copy that was never installed: the Windows portable file, or the Linux AppImage. */
const isPortable = (env, platform) => (platform === 'win32' && Boolean(env.PORTABLE_EXECUTABLE_DIR)) || (platform === 'linux' && Boolean(env.APPIMAGE));

module.exports = { check, newest, compare, feedFor, isPortable, getJson, mayFollow, RELEASES_PAGE, FEED };
