"""Build public/topo/routes.json: scheduled routes (by ADS-B callsign) that touch a Bay Area airport, plus the airports
they name, from the Virtual Radar Server standing data (CC0, crowd-sourced, so treat a route as "usually flies").

    git clone --depth 1 --filter=blob:none --sparse https://github.com/vradarserver/standing-data.git
    git -C standing-data sparse-checkout set routes/schema-01 airports/schema-01
    python routes.py standing-data routes.json
Overflights between other cities are left out to keep the file small; the hover readout simply shows no route for them."""
import csv, glob, io, json, os, sys

src, dst = sys.argv[1:3]
BAY = {'KSFO', 'KOAK', 'KSJC'}
rows = lambda pat: (r for f in sorted(glob.glob(os.path.join(src, pat))) for r in csv.DictReader(io.open(f, encoding='utf-8-sig')))

routes = {}
for r in rows('routes/schema-01/*/*.csv'):
    stops = r['AirportCodes'].split('-')
    if BAY & set(stops): routes[r['Callsign']] = r['AirportCodes']
need = {s for v in routes.values() for s in v.split('-')}
airports = {}
for a in rows('airports/schema-01/*/*.csv'):
    if a['Code'] in need:
        city = (a['Location'] or a['Name']).split(',')[0].strip()
        airports[a['Code']] = [a['IATA'] or a['Code'], city]
json.dump({'src': 'Virtual Radar Server standing data (CC0)', 'a': airports, 'r': routes}, open(dst, 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(routes), 'routes,', len(airports), 'airports;', len(need - set(airports)), 'codes without an airport row')
