// Bike share docks, for the map: node bikes.mjs <out.json>. The public GBFS feed is about 500 KB in two files, most of it
// fields the map has no use for; this keeps each dock's place and counts, about a twentieth of that, so a phone can load it.
// Out: { at, docks: [[lat, lon, bikes, of them electric, name], ...] }. On any failure the last file stays.
import { readFile, writeFile, rename, stat } from 'node:fs/promises';

const OUT = process.argv[2], INFO = '/tmp/bike-stations.json', BASE = 'https://gbfs.lyft.com/gbfs/2.3/bay/en/';
const get = async (f) => {
  const r = await fetch(BASE + f, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`${f} ${r.status}`);
  return r.json();
};

try {
  // docks rarely move: their places are asked for every six hours
  let info = null;
  try { if (Date.now() - (await stat(INFO)).mtimeMs < 216e5) info = JSON.parse(await readFile(INFO, 'utf8')); } catch { /* first round */ }
  if (!info) { info = (await get('station_information.json')).data.stations; await writeFile(INFO, JSON.stringify(info)); }
  const { data, last_updated: at } = await get('station_status.json');
  const now = new Map(data.stations.map((s) => [s.station_id, s])), docks = [];
  for (const s of info) {
    const q = now.get(s.station_id);
    if (!q?.is_installed || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
    docks.push([+s.lat.toFixed(5), +s.lon.toFixed(5), q.num_bikes_available | 0, q.num_ebikes_available | 0, String(s.name)]);
  }
  if (docks.length < 100) throw new Error(`only ${docks.length} docks`);
  await writeFile(OUT + '.new', JSON.stringify({ at, docks }));
  await rename(OUT + '.new', OUT);
} catch (e) { console.error('bikes:', e.message); process.exit(1); }
