// Freeway speeds, for the map: node traffic.mjs <out.json>. Caltrans PeMS publishes every Bay Area sensor's last five
// minutes as text; this keeps the mainline sensors the map knows (public/topo/traffic.json), and of those only the ones that
// were really measured: where a detector is down, PeMS fills in an estimate and says so with "0 % observed".
// Out: { at: when it was published, t: "HH:MM" the five minutes began (Pacific), s: [[sensor id, mph], ...] }
import { readFile, writeFile, rename } from 'node:fs/promises';

const OUT = process.argv[2];
try {
  const known = new Set(JSON.parse(await readFile(new URL('./public/topo/traffic.json', import.meta.url), 'utf8')).flatMap((g) => g.s.map((q) => String(q[0]))));
  const r = await fetch('https://pems.dot.ca.gov/feeds/D4/Data/5min/5minagg_latest.txt', { signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`PeMS answered ${r.status}`);
  const at = Date.parse(r.headers.get('last-modified') ?? ''), [head, ...rows] = (await r.text()).split(/\r?\n/);
  const t = /^\d\d\/\d\d\/\d{4} (\d\d:\d\d):\d\d/.exec(head)?.[1];
  if (!t || !at) throw new Error('not the file it used to be');
  // id, flow, occupancy, mph, vehicle-miles, vehicle-hours, q, travel time, delay, samples, % observed
  const s = [];
  for (const row of rows) {
    const c = row.split(','), mph = Math.round(+c[3]);
    if (known.has(c[0]) && +c[10] > 0 && c[3] && mph > 0 && mph < 100) s.push([+c[0], mph]);
  }
  await writeFile(OUT + '.new', JSON.stringify({ at: Math.round(at / 1000), t, s }));
  await rename(OUT + '.new', OUT);
} catch (e) { console.error('traffic:', e.message); process.exit(1); }
