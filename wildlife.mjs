// Recent wildlife, for the map: node wildlife.mjs <out.json>. iNaturalist sightings of vertebrates in the Bay Area that others have
// confirmed ("research grade"), with a photo free to show here. Left out: anything whose place iNaturalist or the observer hides
// (rare species, private spots), places not known to 300 m, pets, the dead, and tracks or droppings. Of one species, one sighting to
// each half kilometre or so, the newest. Whales, dolphins and porpoises are asked for on their own, further back and with looser places: they
// are seen from boats and cliffs, and a good fix on one is rare.
// Out: { at, w: [[lat, lon, radius m, name, scientific name, group, "YYYY-MM-DD", photo id, extension, photo credit, licence, observation id, 1 if it is a
// whale or the like that somebody confirmed was alive], ...] }
// On any failure the last file stays.
import { writeFile, rename } from 'node:fs/promises';

const OUT = process.argv[2], DAY = 864e5;
const SEA = 152871, GROUPS = [['Cetacea', 120, 2], ['Mammalia', 45, 6], ['Amphibia', 45, 5], ['Reptilia', 60, 3], ['Actinopterygii', 60, 2], ['Aves', 7, 10]];   // days back, pages at most
const OK = { cc0: 'CC0', 'cc-by': 'CC BY', 'cc-by-nc': 'CC BY-NC' }, PET = /^(Homo sapiens|Felis catus|Canis (lupus )?familiaris)/;
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), res = [], seen = new Set();

// marked as dead or as a trace, or said to be by anyone who wrote about it
const GONE = /\b(dead|deceased|carcass|corpse|stranded|beached|washed (up|ashore)|necropsy|road ?kill|skull|skeleton|remains of)\b/i;
const dead = (o) => GONE.test([o.description, ...(o.tags || []), ...(o.comments || []).map((c) => c.body), ...(o.identifications || []).map((c) => c.body)].join(' ')) || (o.annotations || []).some((a) => (a.controlled_attribute_id === 17 && a.controlled_value_id === 19) || (a.controlled_attribute_id === 22 && a.controlled_value_id !== 24));
try {
  for (const [g, days, pages] of GROUPS) for (let page = 1; page <= pages; page++) {
    const q = new URLSearchParams({ swlat: 37.23, swlng: -122.78, nelat: 38.12, nelng: -121.74, quality_grade: 'research', photos: true, photo_license: Object.keys(OK).join(), captive: false,
      ...(g === 'Cetacea' ? { acc_below: 3000, taxon_id: SEA } : { acc_below: 300, iconic_taxa: g }), d1: new Date(Date.now() - days * DAY).toISOString().slice(0, 10), order_by: 'observed_on', order: 'desc', per_page: 200, page });
    const r = await fetch('https://api.inaturalist.org/v1/observations?' + q, { headers: { 'User-Agent': 'topo-wildlife-map/1.0' }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`iNaturalist answered ${r.status}`);
    const { results } = await r.json();
    for (const o of results) {
      const [la, lo] = (o.location || '').split(',').map(Number), t = o.taxon, open = (v) => !v || v === 'open';
      const p = (o.photos || []).find((p) => OK[p.license_code] && !p.hidden && !p.flags?.length), u = /^https:\/\/inaturalist-open-data\.s3\.amazonaws\.com\/photos\/(\d+)\/square\.(jpe?g|png)/i.exec(p?.url || '');
      if (o.obscured !== false || !open(o.geoprivacy) || !open(o.taxon_geoprivacy) || !u || !t || PET.test(t.name) || t.rank_level > (g === 'Cetacea' ? 30 : 10) || dead(o) || !(la && lo) || !(o.positional_accuracy > 0)) continue;
      const k = `${t.name}|${Math.round(la * 220)}|${Math.round(lo * 175)}`; if (seen.has(k)) continue; seen.add(k);
      const name = t.preferred_common_name || t.name;
      res.push([+la.toFixed(4), +lo.toFixed(4), Math.round(o.positional_accuracy), name[0].toUpperCase() + name.slice(1), t.name, g, o.observed_on, +u[1], u[2], o.user?.name || o.user?.login || '', OK[p.license_code], o.id,
        ...(g === 'Cetacea' && (o.annotations || []).some((a) => a.controlled_attribute_id === 17 && a.controlled_value_id === 18) ? [1] : [])]);
    }
    await wait(1100);   // they ask for no more than one a second
    if (results.length < 200) break;
  }
  if (res.length < 50) throw new Error(`only ${res.length} sightings`);
  await writeFile(OUT + '.new', JSON.stringify({ at: Math.round(Date.now() / 1000), w: res }));
  await rename(OUT + '.new', OUT);
} catch (e) { console.error('wildlife:', e.message); process.exit(1); }
