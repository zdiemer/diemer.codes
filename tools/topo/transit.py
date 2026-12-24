"""Build public/topo/transit.json: Bay Area rail and ferry lines, plus what the client needs to place BART trains.

    python transit.py rtransit.json bart_gtfs_dir transit.json

rtransit.json   Overpass: route relations (subway, light_rail, train, tram, ferry, monorail) in the region, `out geom tags`
bart_gtfs_dir   BART's static GTFS (https://www.bart.gov/dev/schedules/google_transit.zip), unzipped

BART publishes no GPS. Its GTFS-realtime trip updates (api.bart.gov/gtfsrt/tripupdate.aspx) list each train's
remaining platforms with predicted times, so the client puts a train on the track between the platform before the
first one listed and that platform. For that it needs, per platform pair, the track between them and the usual
running time (`seg`), and the stop patterns (`pat`) to find the platform before. The realtime trip ids do not match
the static ones, so patterns are matched by their stops, not by id.
Coordinates are in the sfdata.json frame (metres, x east, z south of 37.77 N, 122.44 W), delta-encoded ints."""
import csv, json, os, statistics, sys
from collections import defaultdict
from shapely.geometry import LineString, Point, box
from shapely.ops import substring

src, gdir, dst = sys.argv[1:4]
LAT0, LON0, MX, MY = 37.77, -122.44, 88069.12459794288, 110993.11567363041
xy = lambda lon, lat: ((lon - LON0) * MX, -(lat - LAT0) * MY)
REGION = box(*xy(-122.80, 38.14), *xy(-121.72, 37.22))

def pack(pts):
    out, ax, az = [], 0, 0
    for x, z in pts:
        qx, qz = round(x), round(z); out += [qx - ax, qz - az]; ax, az = qx, qz
    return out

# ---- lines, one colour per system, each OSM way drawn once
SYS = [('BART', '#3fb0e6'), ('Caltrain', '#e5484d'), ('Muni Metro', '#f0a030'), ('Muni streetcars & cable cars', '#c98d5e'),
       ('VTA light rail', '#5b86e5'), ('SMART', '#72c04e'), ('ACE', '#a77ddb'), ('Amtrak', '#93a9c9'),
       ('Ferries', '#dff1f1'), ('AirTrain', '#c3cbcf')]
def system(t):
    r, n = t.get('route'), (t.get('network') or t.get('operator') or '') + ' ' + t.get('name', '')
    if 'BART' in n: return 0
    if 'Caltrain' in n: return 1
    if 'Muni' in n: return 2 if r == 'light_rail' else 3
    if 'VTA' in n: return 4
    if 'SMART' in n: return 5
    if 'ACE' in n or 'Altamont' in n: return 6
    if 'Amtrak' in n or 'Capitol Corridor' in n or 'San Joaquin' in n: return 7
    if r == 'ferry': return 8
    if 'AirTrain' in n: return 9
    return None
ways = {}
for rel in json.load(open(src))['elements']:
    s = system(rel['tags'])
    if s is None: continue
    for m in rel.get('members', []):
        if m['type'] == 'way' and m.get('geometry') and m['ref'] not in ways: ways[m['ref']] = (s, m['geometry'])
lines = []
for s, g in ways.values():
    if len(g) < 2: continue
    ln = LineString([xy(p['lon'], p['lat']) for p in g]).simplify(3).intersection(REGION)
    for part in getattr(ln, 'geoms', [ln]):
        if part.geom_type == 'LineString' and part.length > 5: lines.append([s] + pack(part.coords))

# ---- BART
rd = lambda f: list(csv.DictReader(open(os.path.join(gdir, f), encoding='utf-8-sig')))
stops = {r['stop_id']: r for r in rd('stops.txt') if r['location_type'] in ('', '0')}
routes = {r['route_id']: r for r in rd('routes.txt')}
trips = {r['trip_id']: r for r in rd('trips.txt') if r['route_id'] in routes and not r['route_id'].startswith('BB')}
shapes = defaultdict(list)
for r in rd('shapes.txt'): shapes[r['shape_id']].append((int(r['shape_pt_sequence']), float(r['shape_pt_lon']), float(r['shape_pt_lat'])))
shapes = {k: LineString([xy(lo, la) for _, lo, la in sorted(v)]) for k, v in shapes.items()}
st = defaultdict(list)
for r in rd('stop_times.txt'):
    if r['trip_id'] in trips: st[r['trip_id']].append(r)
sec = lambda t: (lambda h, m, s: h * 3600 + m * 60 + s)(*map(int, t.split(':')))
pid = {}; plat = []
def P(sid):
    if sid not in pid:
        s = stops[sid]; x, z = xy(float(s['stop_lon']), float(s['stop_lat'])); pid[sid] = len(plat); plat.append([round(x), round(z), s['stop_name']])
    return pid[sid]
pats, run, segshape = {}, defaultdict(list), {}
for tid, rows in st.items():
    rows.sort(key=lambda r: int(r['stop_sequence'])); t = trips[tid]; seq = tuple(P(r['stop_id']) for r in rows)
    rt = routes[t['route_id']]
    pats.setdefault(seq, ('#' + rt['route_color'], rt['route_long_name'], rt['route_short_name']))
    for a, b in zip(rows, rows[1:]):
        k = (pid[a['stop_id']], pid[b['stop_id']]); run[k].append(sec(b['arrival_time']) - sec(a['departure_time']))
        if k not in segshape and t['shape_id'] in shapes: segshape[k] = t['shape_id']
seg = {}
for (a, b), sh in segshape.items():
    L = shapes[sh]; da, db = L.project(Point(plat[a][:2])), L.project(Point(plat[b][:2]))
    piece = substring(L, da, db) if db > da else LineString([plat[a][:2], plat[b][:2]])
    coords = list(piece.coords) if piece.geom_type == 'LineString' and len(piece.coords) > 1 else [plat[a][:2], plat[b][:2]]
    seg[f'{a}>{b}'] = [max(30, round(statistics.median(run[(a, b)])))] + pack(LineString(coords).simplify(4).coords)
bart = {'pid': pid, 'st': plat, 'pat': [[c, n, sn, list(s)] for s, (c, n, sn) in pats.items()], 'seg': seg}
json.dump({'sys': [{'n': n, 'c': c} for n, c in SYS], 'lines': lines, 'bart': bart}, open(dst, 'w'), separators=(',', ':'))
print(f'{len(lines)} line pieces from {len(ways)} ways; BART {len(plat)} platforms, {len(pats)} patterns, {len(seg)} segments; '
      f'{os.path.getsize(dst)/1e3:.0f} KB')
