"""Build public/topo/routes/: scheduled routes by ADS-B callsign, one file per airline code (UAL.json, ...), from the
Virtual Radar Server standing data (CC0, crowd-sourced, so read a route as "this flight number usually flies").

    git clone --depth 1 --filter=blob:none --sparse https://github.com/vradarserver/standing-data.git
    git -C standing-data sparse-checkout set routes/schema-01 airports/schema-01
    python routes.py standing-data public/topo/routes
The page fetches an airline's file the first time one of its flights shows up. Routes with no stop in the Americas
(lon <= -50) or the far Pacific rim (lon >= 120) can't cross San Francisco and are left out (~460k of ~630k)."""
import csv, glob, io, json, os, shutil, sys
from collections import defaultdict

src, dst = sys.argv[1:3]
rows = lambda pat: (r for f in sorted(glob.glob(os.path.join(src, pat))) for r in csv.DictReader(io.open(f, encoding='utf-8-sig')))

airports = {}
for a in rows('airports/schema-01/*/*.csv'):
    try: lon = float(a['Longitude'])
    except ValueError: continue
    airports[a['Code']] = (lon, [a['IATA'] or a['Code'], (a['Location'] or a['Name']).split(',')[0].strip()])

shards = defaultdict(dict)
for r in rows('routes/schema-01/*/*.csv'):
    stops = r['AirportCodes'].split('-')
    if any(c in airports and (airports[c][0] <= -50 or airports[c][0] >= 120) for c in stops):
        shards[r['Code']][r['Number']] = r['AirportCodes']

shutil.rmtree(dst, ignore_errors=True); os.makedirs(dst)
for code, routes in shards.items():
    need = {s for v in routes.values() for s in v.split('-')}
    a = {c: airports[c][1] for c in sorted(need) if c in airports}
    json.dump({'a': a, 'r': routes}, open(os.path.join(dst, f'{code}.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
json.dump(sorted(shards), open(os.path.join(dst, 'index.json'), 'w'), separators=(',', ':'))
print(len(shards), 'airlines,', sum(len(v) for v in shards.values()), 'routes')
