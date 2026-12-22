// Builds index.html (the online roadmap page) from ROADMAP.md. Run: node docs/roadmap-page/build.mjs
import fs from 'node:fs';

const here = (p) => new URL(p, import.meta.url);
const md = fs.readFileSync(here('../../ROADMAP.md'), 'utf8').replace(/\r/g, '');
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]).replace(/`([^`]*)`/g, '<code>$1</code>');
const marks = { '?': ['proposed', 'Proposed'], ' ': ['todo', 'Planned'], '~': ['doing', 'Being built'], x: ['done', 'Done'] };

const sections = md.split(/^## /m).slice(1).map((block) => {
  const [title, ...lines] = block.split('\n');
  const [version, name] = title.includes('|') ? title.split('|').map((s) => s.trim()) : [null, title.trim()];
  const field = (k) => (lines.find((l) => l.startsWith(`${k}: `)) || '').slice(k.length + 2);
  return {
    version, name, lines, status: field('Status'), goal: field('Goal'),
    items: lines.map((l) => l.match(/^- \[([ ~x?])\] (.*)/)).filter(Boolean).map((m) => ({ state: marks[m[1]], text: m[2] })),
  };
});

const releases = sections.filter((s) => s.version);
const named = (n) => sections.find((s) => s.name === n);
const all = releases.flatMap((r) => r.items);
const done = all.filter((i) => i.state[0] === 'done').length;
const list = (items) => `<ul class="features">${items.map((i) => `<li data-state="${i.state[0]}"><span class="mark">${i.state[1]}</span><span>${esc(i.text)}</span></li>`).join('')}</ul>`;
const bullets = (s) => `<ul class="plain">${s.lines.filter((l) => l.startsWith('- ')).map((l) => `<li>${esc(l.slice(2))}</li>`).join('')}</ul>`;
const rows = named('Formats').lines.filter((l) => l.startsWith('|')).filter((l) => !l.startsWith('|---')).map((l) => l.split('|').slice(1, -1).map((c) => esc(c.trim())));
const id = (v) => v.replace('.', '-');
const updated = (named('Changes to this roadmap').lines.filter((l) => l.startsWith('- ')).pop() || '').slice(2, 12);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>RT Photos Roadmap</title>
<meta name="claude:search" content="Roadmap for RT Photos, a picture viewer for Windows, macOS and Linux. Lists every planned and proposed version with its features and their status, which picture formats arrive when, later ideas and what is not planned. Has search and a filter by status.">
<style>
/* layout: header, strip of versions like film frames, one block per version, formats table, notes */
:root{--bg:#f4f3fa;--card:#fff;--ink:#1c1838;--soft:#5a557a;--line:#d8d5ea;--gold:#8a5a00;--accent:#4a3a9c;--done:#1f6b3a;color-scheme:light}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0e0c20;--card:#181533;--ink:#eceafa;--soft:#aaa5cc;--line:#322c5c;--gold:#ffcf66;--accent:#b4a8ff;--done:#7fdc9d;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#0e0c20;--card:#181533;--ink:#eceafa;--soft:#aaa5cc;--line:#322c5c;--gold:#ffcf66;--accent:#b4a8ff;--done:#7fdc9d;color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,"Segoe UI",sans-serif}
main{max-width:860px;margin:0 auto;padding:32px 16px 64px}
h1,h2{font-family:Georgia,"Times New Roman",serif;text-wrap:balance;line-height:1.2}
h1{margin:0 0 4px;font-size:2rem}h2{margin:0;font-size:1.3rem}
p{margin:0}.soft{color:var(--soft)}
nav{display:flex;flex-wrap:wrap;gap:6px;margin:24px 0 16px}
nav a{flex:0 0 auto;min-width:78px;padding:8px 10px;border:1px solid var(--line);border-top:5px solid var(--accent);border-radius:6px;background:var(--card);color:var(--ink);text-decoration:none;font-variant-numeric:tabular-nums}
nav small{display:block;color:var(--soft)}
.tools{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:24px}
input,select{font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:6px;padding:8px 10px}
input{flex:1 1 220px}
section{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:18px;margin-bottom:14px;scroll-margin-top:12px}
.head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px}
.v{color:var(--gold);margin-right:8px;font-variant-numeric:tabular-nums}
.count{color:var(--soft);font-size:.9rem;font-variant-numeric:tabular-nums}
ul{margin:12px 0 0;padding:0}
.features{list-style:none}
.features li{display:flex;gap:12px;padding:7px 0;border-top:1px solid var(--line)}
.mark{flex:0 0 86px;font-size:.8rem;color:var(--soft);padding-top:2px}
li[data-state="doing"] .mark{color:var(--gold);font-weight:600}
li[data-state="done"] .mark{color:var(--done);font-weight:600}
.plain{padding-left:18px}
.wide{overflow-x:auto}
table{border-collapse:collapse;width:100%;min-width:560px;margin-top:12px;font-size:.92rem}
th,td{text-align:left;vertical-align:top;padding:7px 10px 7px 0;border-top:1px solid var(--line)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
[hidden]{display:none!important}
</style>
</head>
<body>
<main>
<h1>RT Photos roadmap</h1>
<p class="soft">One safe picture viewer for Windows, macOS and Linux. Planning stage, no app yet. ${done} of ${all.length} features done. Updated ${esc(updated)}. No dates are promised, and versions can change.</p>
<nav aria-label="Versions">${releases.map((r) => `<a href="#${id(r.version)}">${esc(r.version)}<small>${r.items.filter((i) => i.state[0] === 'done').length}/${r.items.length}</small></a>`).join('')}</nav>
<div class="tools">
<input id="q" type="search" placeholder="Find a feature" aria-label="Find a feature">
<select id="s" aria-label="Show status"><option value="">All features</option><option value="todo">Planned</option><option value="doing">Being built</option><option value="done">Done</option><option value="proposed">Proposed</option></select>
</div>
${releases.map((r) => `<section class="release" id="${id(r.version)}"><div class="head"><h2><span class="v">${esc(r.version)}</span>${esc(r.name)}</h2><span class="count">${r.items.length} features, ${esc(r.status)}</span></div><p class="soft">${esc(r.goal)}</p>${list(r.items)}</section>`).join('\n')}
<p id="none" class="soft" hidden>No feature matches. Clear the search or choose All features.</p>
<section id="formats"><h2>When each format arrives</h2><div class="wide"><table>${rows.map((c, i) => `<tr>${c.map((x) => (i ? `<td>${x}</td>` : `<th>${x}</th>`)).join('')}</tr>`).join('')}</table></div></section>
<section class="release" id="later"><h2>Later ideas</h2>${list(named('Later ideas').items)}</section>
<section><h2>Not planned</h2>${bullets(named('Not planned'))}</section>
<section><h2>Changes to this roadmap</h2>${bullets(named('Changes to this roadmap'))}</section>
</main>
<script>
const q = document.getElementById('q'), s = document.getElementById('s');
function filter() {
  const text = q.value.trim().toLowerCase();
  let shown = 0;
  for (const sec of document.querySelectorAll('.release')) {
    const title = sec.querySelector('h2').textContent.toLowerCase();
    let n = 0;
    for (const li of sec.querySelectorAll('li')) {
      const ok = (!s.value || li.dataset.state === s.value) && (li.textContent.toLowerCase().includes(text) || title.includes(text));
      li.hidden = !ok; if (ok) n++;
    }
    sec.hidden = !n; shown += n;
  }
  document.getElementById('none').hidden = shown > 0;
}
q.addEventListener('input', filter); s.addEventListener('change', filter);
</script>
</body>
</html>
`;
fs.writeFileSync(here('index.html'), html);
console.log(`${releases.length} releases, ${all.length} features, ${rows.length - 1} format rows`);
