// What is going on around the bay, for the map: node city.mjs <out.json>, once a minute; each part is asked for only as often as it
// changes, and one that fails keeps what it last had, with the time it had it, so the map can tell when that is too old.
// Out, each { at, d }:
//   out   power outages: [customers, back at (s) or 0, planned 0/1, [lon, lat, ...] outline]
//   ev    San Francisco's street closures for events, today's: [name, kind, start (s), end (s), [[lon, lat, ...] street, ...]]
//         kind: market | fair | run | block | street (a street given over to people for the day)
//   fire  wildfires: [name, acres, % contained or null, discovered (s), lat, lon, [[lon, lat, ...] outline, ...]]
//   game  today's home games at Chase Center and Levi's Stadium: [venue, team, pre | in | post, caption]
//   iss   the space station's orbit: [line 1, line 2]
import { readFile, writeFile, rename } from 'node:fs/promises';

const OUT = process.argv[2], now = Date.now(), W = -122.80, S = 37.22, E = -121.72, N = 38.14;
let had = {}; try { had = JSON.parse(await readFile(OUT, 'utf8')); } catch { /* first round */ }
const get = async (u) => {
  const r = await fetch(u, { headers: { 'User-Agent': 'topo-city-map/1.0' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${new URL(u).host} answered ${r.status}`);
  const d = await r.json(); if (d.error) throw new Error(`${new URL(u).host}: ${d.error.message || 'error'}`); return d;
};
// fewer points, none of them more than `tol` degrees out of place (Douglas-Peucker)
function thin(P, tol) {
  if (P.length < 3) return P;
  const keep = new Uint8Array(P.length), st = [[0, P.length - 1]]; keep[0] = keep[P.length - 1] = 1;
  while (st.length) {
    const [a, b] = st.pop(), [ax, ay] = P[a], dx = P[b][0] - ax, dy = P[b][1] - ay, L = dx * dx + dy * dy; let m = tol, k = -1;
    for (let i = a + 1; i < b; i++) { const u = L ? Math.max(0, Math.min(1, ((P[i][0] - ax) * dx + (P[i][1] - ay) * dy) / L)) : 0, d = Math.hypot(P[i][0] - ax - dx * u, P[i][1] - ay - dy * u); if (d > m) { m = d; k = i; } }
    if (k > 0) { keep[k] = 1; st.push([a, k], [k, b]); }
  }
  return P.filter((_, i) => keep[i]);
}
const flat = (P) => P.flatMap(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]);
const rings = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((q) => q[0]) : []);
const area = (R) => Math.abs(R.reduce((s, [x, y], i) => { const [a, b] = R[(i + 1) % R.length]; return s + x * b - a * y; }, 0));
const box = `geometry=${W},${S},${E},${N}&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&f=geojson`;

const PARTS = {
  // Cal OES gathers these from the utilities. One household without power is nobody else's business: ten customers or more
  out: [300, async () => (await get(`https://services.arcgis.com/BLN4oKB0N1YSgvY8/arcgis/rest/services/Power_Outages_(View)/FeatureServer/1/query?where=ImpactedCustomers%3E%3D10&outFields=ImpactedCustomers,EstimatedRestoreDate,OutageType,OutageStatus&${box}`)).features
    .filter((f) => f.properties.OutageStatus === 'Active' && f.geometry).sort((a, b) => b.properties.ImpactedCustomers - a.properties.ImpactedCustomers).slice(0, 60)
    .map(({ properties: p, geometry }) => [p.ImpactedCustomers, Math.round((p.EstimatedRestoreDate || 0) / 1000), p.OutageType === 'Planned' ? 1 : 0, flat(thin(rings(geometry).sort((a, b) => area(b) - area(a))[0], 0.00008))]).filter((q) => q[3].length > 5)],
  ev: [1800, async () => {
    const iso = (ms) => new Date(ms).toISOString().slice(0, 19), G = new Map();
    const q = new URLSearchParams({ $select: 'case_name,type,start_utc,end_utc,shape', $limit: 3000,
      $where: `status='Permitted' AND veh_imp!='all-lanes-open' AND type in('Special Event','Roadway Shared Spaces') AND end_utc>'${iso(now)}' AND start_utc<'${iso(now + 648e5)}'` });
    for (const r of await get('https://data.sf.gov/resource/8x25-yybr.json?' + q)) {
      const a = Date.parse(r.start_utc + 'Z') / 1000, b = Date.parse(r.end_utc + 'Z') / 1000, L = r.shape?.type === 'LineString' ? [r.shape.coordinates] : r.shape?.type === 'MultiLineString' ? r.shape.coordinates : [];
      if (!(b > a) || !L.length) continue;
      // names as people would say them: no permit years, and nobody's birthday
      let n = String(r.case_name || '').replace(/[\s(–-]*\b20\d\d(\s*[-–]\s*\d\d(\d\d)?)?\b\)?/g, '').trim();
      const kind = /market/i.test(n) ? 'market' : /marathon|\brun\b|\b\d+k\b|race/i.test(n) ? 'run' : r.type !== 'Special Event' ? 'street' : /block party|birthday|wedding|memorial|funeral|neighbo/i.test(n) ? 'block' : 'fair';
      if (kind === 'block' || !n) n = 'Block party';
      const k = `${n}|${a}|${b}`; if (!G.has(k)) G.set(k, [n.slice(0, 60), kind, a, b, []]);
      for (const l of L) G.get(k)[4].push(flat(thin(l, 0.00002)));
    }
    return [...G.values()];
  }],
  // wildfires only: the same feeds list every planned burn
  fire: [600, async () => {
    const A = 'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/', F = new Map();
    const [pt, pe] = await Promise.all([get(`${A}WFIGS_Incident_Locations_Current/FeatureServer/0/query?where=IncidentTypeCategory%3D%27WF%27&outFields=IncidentName,IncidentSize,PercentContained,FireDiscoveryDateTime,FireOutDateTime,IrwinID&${box}`),
      get(`${A}WFIGS_Interagency_Perimeters_Current/FeatureServer/0/query?where=attr_IncidentTypeCategory%3D%27WF%27&outFields=attr_IrwinID,attr_FireOutDateTime&${box}`)]);
    for (const { properties: p, geometry: g } of pt.features) if (!p.FireOutDateTime && (p.IncidentSize || 0) >= 5 && g) F.set(p.IrwinID, [String(p.IncidentName).trim(), Math.round(p.IncidentSize), p.PercentContained ?? null, Math.round(p.FireDiscoveryDateTime / 1000), +g.coordinates[1].toFixed(5), +g.coordinates[0].toFixed(5), []]);
    for (const { properties: p, geometry: g } of pe.features) F.get(p.attr_IrwinID)?.[6].push(...rings(g).filter((r) => area(r) > 1e-6).sort((a, b) => area(b) - area(a)).slice(0, 12).map((r) => flat(thin(r, 0.0003))));
    return [...F.values()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  }],
  // every minute while one is on or about to be; the rest of the day, now and then
  game: [(had.game?.d || []).some((g) => g[2] === 'in' || (g[2] === 'pre' && g[4] - now / 1000 < 1200)) ? 55 : 1800, async () => {
    const day = new Date(now - 108e5).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }).replace(/-/g, ''), res = [];   // until 3 am it is still last night's game
    for (const [lg, ab, venue, id] of [['basketball/nba', 'GS', /^Chase Center/, 'chase'], ['basketball/wnba', 'GS', /^Chase Center/, 'chase'], ['football/nfl', 'SF', /^Levi/, 'levis']]) {
      for (const e of (await get(`https://site.api.espn.com/apis/site/v2/sports/${lg}/scoreboard?dates=${day}`)).events || []) {
        const c = e.competitions?.[0], h = c?.competitors?.find((q) => q.homeAway === 'home'), a = c?.competitors?.find((q) => q.homeAway === 'away'), st = e.status?.type;
        if (!h || !a || !st || h.team.abbreviation !== ab || !venue.test(c.venue?.fullName || '')) continue;
        const us = h.team.name, them = a.team.name || a.team.displayName, x = +h.score || 0, y = +a.score || 0, at = Date.parse(e.date) / 1000;
        const cap = /POSTPONED|CANCELED/.test(st.name) ? `${them}: ${st.description.toLowerCase()}` : st.state === 'in' ? `${them} ${y}, ${us} ${x} · ${st.shortDetail}`
          : st.state === 'post' ? `Final: ${x > y ? `${us} ${x}, ${them} ${y}` : `${them} ${y}, ${us} ${x}`}` : `${them}, ${new Date(e.date).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' })}`;
        res.push([id, us, /POSTPONED|CANCELED/.test(st.name) ? 'off' : st.state, cap, at]);
      }
    }
    return res;
  }],
  iss: [28800, async () => { const d = await get('https://api.wheretheiss.at/v1/satellites/25544/tles'); if (!/^1 25544/.test(d.line1) || !/^2 25544/.test(d.line2)) throw new Error('not an orbit'); return [d.line1, d.line2]; }],
};

let bad = 0;
await Promise.all(Object.entries(PARTS).map(async ([k, [every, f]]) => {
  const h = had[k]; if (h && now / 1000 - h.at < every - 5) return;
  if (h?.no && now / 1000 - h.no < Math.min(every, 240)) return;   // it failed a moment ago: do not hammer it
  try { had[k] = { at: Math.round(now / 1000), d: await f() }; } catch (e) { bad = 1; console.error(`city ${k}:`, e.message); had[k] = { ...(h || { at: 0, d: [] }), no: Math.round(now / 1000) }; }
}));
await writeFile(OUT + '.new', JSON.stringify(had));
await rename(OUT + '.new', OUT);
process.exit(bad);
