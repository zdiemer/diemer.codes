// When each project was last pushed to, for /projects: GitHub's list of repos, reduced to {project id: date} for the
// projects on that page and nothing else. Run by posts-sync.sh. Without a token only public repos are known.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
const [, , out, tokenFile] = process.argv;
// projects whose repo is private, or not linked on the page
const NAMED = { evergreen: 'money', 'whatnow.gg': 'whatnowgg', 'kelsey.green': 'kelsey-dot-green', 'rachelfreeman.art': 'rachelfreeman' };
let token = '';
try { token = readFileSync(tokenFile, 'utf8').trim(); } catch {}
const url = token ? 'https://api.github.com/user/repos?affiliation=owner&per_page=100&page=' : 'https://api.github.com/users/zdiemer/repos?per_page=100&page=';
const pushed = new Map();
for (let page = 1; page < 10; page++) {
  const r = await fetch(url + page, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'diemer-codes/1.0', ...(token && { authorization: `Bearer ${token}` }) }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) { console.error(`GitHub answered ${r.status}`); process.exit(1); }
  const list = await r.json();
  for (const q of list) pushed.set(q.name.toLowerCase(), q.pushed_at);
  if (list.length < 100) break;
}
const res = {};
for (const p of JSON.parse(readFileSync(new URL('./src/data/projects.json', import.meta.url), 'utf8'))) {
  const name = p.repo?.match(/^https:\/\/github\.com\/zdiemer\/([^/]+)/)?.[1] ?? NAMED[p.id] ?? (p.private ? p.id : null);
  const at = name && pushed.get(name.toLowerCase());
  if (at) res[p.id] = at;
}
writeFileSync(out + '.tmp', JSON.stringify(res)); renameSync(out + '.tmp', out);
