// What is wrong on the highways, for the map: node roads.mjs <out.json>. Two public feeds, cut down to road conditions:
//   CHP's incident log: only the kinds in KIND, only on state highways, and of each only the kind, the road and the time. The
//     log also carries addresses, injuries and officers' notes; none of that leaves this file.
//   Caltrans lane closures: only those marked in place (code 1097), not since picked up (1098) or cancelled (1022).
// Out: { at, i: [[lat, lon, what, road, "h:MM PM"], ...], c: [[lat, lon, what, road, why], ...] }
import { writeFile, rename } from 'node:fs/promises';

const OUT = process.argv[2], BOX = (la, lo) => la > 37.22 && la < 38.14 && lo > -122.8 && lo < -121.72;
const KIND = [[/^(1179|118[0-3])-|^SPINOUT/, 'Collision'], [/^1125|^ANIMAL/, 'Hazard on the road'], [/^FLOOD/, 'Flooding'], [/^CFIRE/, 'Vehicle fire'], [/^SLIDE/, 'Slide'], [/^CLOSURE/, 'Road closed']];
const WAY = { N: 'north', S: 'south', E: 'east', W: 'west' };
const road = (type, n, dir) => `${/^I/i.test(type) ? 'I-' : /^U/i.test(type) ? 'US ' : 'CA '}${n}${WAY[dir?.[0]?.toUpperCase()] ? ' ' + WAY[dir[0].toUpperCase()] : ''}`;
const get = async (u) => {
  const r = await fetch(u, { signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`${new URL(u).host} answered ${r.status}`);
  return r;
};

async function incidents() {
  const x = await (await get('https://media.chp.ca.gov/sa_xml/sa.xml')).text(), res = [];
  if (!x.includes('<Log ID')) throw new Error('the CHP log is not what it used to be');
  // the log's clock is Pacific and names no zone, so compare it with a Pacific clock read the same way
  const now = Date.parse(new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }) + ' UTC');
  for (const [, b] of x.matchAll(/<Log ID ?= ?"[^"]*">([\s\S]*?)<\/Log>/g)) {
    const f = (t) => new RegExp(`<${t}>"([^"]*)"</${t}>`).exec(b)?.[1] ?? '';
    const what = KIND.find(([k]) => k.test(f('LogType')))?.[1], r = /\b(US|I|SR)[ -]?(\d{1,3})\b(?: ([NSEW])\b)?/i.exec(f('Location'));
    const p = /^(\d{8,9}):(\d{8,9})$/.exec(f('LATLON')), t = /^(\w{3} \d+ \d{4})\s+(\d+:\d\d)([AP]M)$/.exec(f('LogTime').trim());
    if (!what || !r || !p || !t) continue;
    const kind = what === 'Road closed' && /\b(ofr|onr|con)\b/i.test(f('Location')) ? 'Ramp closed' : what;
    const la = p[1] / 1e6, lo = -p[2] / 1e6, age = (now - Date.parse(`${t[1]} ${t[2]} ${t[3]} UTC`)) / 36e5;
    if (BOX(la, lo) && age > -0.5 && age < (what === 'Road closed' || what === 'Flooding' ? 24 : 3)) res.push([+la.toFixed(5), +lo.toFixed(5), kind, road(r[1], r[2], r[3]), `${t[2]} ${t[3]}`]);
  }
  return res;
}

async function closures() {
  const now = Date.now() / 1000, res = [], seen = new Set();
  for (const { lcs: q } of (await (await get('https://cwwp2.dot.ca.gov/data/d4/lcs/lcsStatusD04.json')).json()).data) {
    const k = q.closure, t = k.closureTimestamp, b = q.location.begin, on = (c) => k[`code${c}`]?.[`isCode${c}`] === 'true';
    if (!on(1097) || on(1098) || on(1022) || +t.closureStartEpoch > now || (+t.closureEndEpoch < now && t.isClosureEndIndefinite !== 'true')) continue;
    const la = +b.beginLatitude, lo = +b.beginLongitude, r = /^(US|I|SR)-(\d+)/.exec(b.beginRoute), ramp = /ramp|connector/i.test(k.facility);
    if (!BOX(la, lo) || !r || !(ramp || /mainline|conventional/i.test(k.facility))) continue;
    const lanes = String(k.lanesClosed).split(',').filter((l) => /^\s*\d+\s*$/.test(l)).length;   // lanes by number: "1, 2"
    const what = k.typeOfClosure === 'Full' ? (ramp ? k.facility.toLowerCase().replace(' ramp', '-ramp').replace(/^./, (c) => c.toUpperCase()) + ' closed' : 'Road closed')
      : /one-way/i.test(k.typeOfClosure) ? 'One lane, alternating directions' : lanes ? `${lanes} lane${lanes > 1 ? 's' : ''} closed` : 'Shoulder closed';
    const row = [+la.toFixed(5), +lo.toFixed(5), what, road(r[1], r[2], / \/ |N\/A/.test(q.location.travelFlowDirection) ? '' : q.location.travelFlowDirection), /misc/i.test(k.typeOfWork) ? 'roadwork' : String(k.typeOfWork).toLowerCase()];
    const id = row.join(); if (!seen.has(id)) { seen.add(id); res.push(row); }
  }
  return res;
}

const [i, c] = await Promise.allSettled([incidents(), closures()]);
for (const q of [i, c]) if (q.status === 'rejected') console.error('roads:', q.reason.message);
if (i.status === 'rejected' && c.status === 'rejected') process.exit(1);
await writeFile(OUT + '.new', JSON.stringify({ at: Math.round(Date.now() / 1000), i: i.value ?? [], c: c.value ?? [] }));
await rename(OUT + '.new', OUT);
