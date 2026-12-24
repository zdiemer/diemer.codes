"""Build public/topo/chart.json: the bay shoreline and the SFO/OAK runways beyond the 3D terrain tile, drawn as thin
chart lines so aircraft out to the airports have context.  Inputs (Overpass, see fetch.sh): coast.json, runways.json.

    python chart.py coast.json runways.json chart.json
Coordinates are the map's local metres (x east, z south from 37.77 N, 122.44 W) in 2 m units, delta-encoded per line."""
import json, math, sys
from shapely.geometry import LineString

coast, runways, dst = sys.argv[1:4]
LAT0, LON0, MX, MY = 37.77, -122.44, 88069.12459794288, 110993.11567363041
xy = lambda p: ((p['lon'] - LON0) * MX, -(p['lat'] - LAT0) * MY)

def pack(pts):
    out, px, pz = [], 0, 0
    for x, z in pts:
        qx, qz = round(x / 2), round(z / 2)
        out += [qx - px, qz - pz]; px, pz = qx, qz
    return out

lines = []
for e in json.load(open(coast))['elements']:
    ls = LineString([xy(p) for p in e['geometry']]).simplify(10)
    if ls.length > 60: lines.append(pack(ls.coords))

rw = []  # runway edges: centreline offset by half the width either side
for e in json.load(open(runways))['elements']:
    w = float(e['tags'].get('width', 45)); c = LineString([xy(p) for p in e['geometry']])
    for s in (-1, 1):
        o = c.offset_curve(s * w / 2)
        for g in getattr(o, 'geoms', [o]):
            if not g.is_empty: rw.append(pack(g.coords))
    rw.append(pack(c.coords))

json.dump({'unit': 2, 'coast': lines, 'runways': rw}, open(dst, 'w'), separators=(',', ':'))
print(len(lines), 'coast lines', sum(len(l) // 2 for l in lines), 'pts;', len(rw), 'runway lines')
