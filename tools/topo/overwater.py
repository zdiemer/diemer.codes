"""What stands over the water in the city tile. Adds to islands.json:
  wx  DataSF footprints (their index in sfdata.json) to leave out: over water, and OpenStreetMap has no building there today. The
      2010 LiDAR survey behind them also caught ships at their berths, cranes and sheds that have since come down.
  wd  decks for the others to stand on: the OSM pier under them, or failing that a strip around the building. x, z pairs in metres.

    uv run --no-project --with numpy --with shapely tools/topo/overwater.py <dir with piers.json, shorebld.json> public/topo

Outside the city tile the buildings are current (Overture), so topo.js only has to put a deck under those over water."""
import base64, gzip, json, sys
import numpy as np, shapely
from shapely.geometry import LineString, Polygon
from shapely.ops import polygonize, unary_union
from shapely.strtree import STRtree

src, out = sys.argv[1:3]
R = json.load(open(f'{out}/sfdata.json')); M = R['meta']; C, X0, Z0, NX, NZ = M['cell'], M['x0'], M['z0'], M['nx'], M['nz']
unz = lambda s: np.frombuffer(gzip.decompress(base64.b64decode(s)), np.uint8)
def i16(u): n = len(u) // 2; return (u[:n].astype(np.uint16) | (u[n:].astype(np.uint16) << 8)).astype(np.int16).astype(float)
D = i16(unz(R['dem'])).reshape(NZ, NX) / 10; count = unz(R['bc']).astype(int).tolist(); V = i16(unz(R['bv'])) * .5
def elev(x, z):
    fi, fj = np.clip((x - X0) / C, 0, NX - 1.01), np.clip((z - Z0) / C, 0, NZ - 1.01); i, j = fi.astype(int), fj.astype(int); a, b = fi - i, fj - j
    return D[j, i] * (1 - a) * (1 - b) + D[j, i + 1] * a * (1 - b) + D[j + 1, i] * (1 - a) * b + D[j + 1, i + 1] * a * b
xz = lambda g: [((p['lon'] - M['lon0']) * M['mx'], -(p['lat'] - M['lat0']) * M['my']) for p in g]
def area(e):
    if e['type'] == 'way': g = xz(e['geometry']); return Polygon(g).buffer(0) if len(g) > 3 and g[0] == g[-1] else None
    l = [LineString(xz(m['geometry'])) for m in e['members'] if m.get('role') == 'outer' and len(m.get('geometry') or []) > 1]
    return unary_union(list(polygonize(unary_union(l)))) if l else None
load = lambda f, ok: [g for g in (area(e) for e in json.load(open(f'{src}/{f}'))['elements'] if ok(e)) if g is not None and not g.is_empty]
piers = load('piers.json', lambda e: e['tags'].get('man_made') == 'pier'); blds = load('shorebld.json', lambda e: True); tp, tb = STRtree(piers), STRtree(blds)
drop, decks, used, p = [], [], set(), 0
for b, n in enumerate(count):
    v = np.cumsum(V[p * 2:(p + n) * 2].reshape(-1, 2), axis=0); p += n
    if elev(v[:, 0], v[:, 1]).min() >= 0: continue
    g = Polygon(v).buffer(0); x0, z0, x1, z1 = g.bounds; xs, zs = np.meshgrid(np.linspace(x0, x1, 30), np.linspace(z0, z1, 30)); k = shapely.contains_xy(g, xs, zs)
    if g.area < 20 or not k.any(): continue
    wet = (elev(xs[k], zs[k]) < 0).mean(); on = [i for i in tp.query(g) if piers[i].intersection(g).area > .3 * g.area]
    known = unary_union([blds[i].intersection(g) for i in tb.query(g)]).area / g.area
    if known < .3 and wet > .12: drop.append(b)
    if on: used.update(int(i) for i in on)
    elif known >= .3 or wet <= .12: decks.append(g.buffer(7, join_style=2))
for g in list(shapely.get_parts(unary_union([piers[i] for i in used]))) + list(shapely.get_parts(unary_union(decks))):
    q = Polygon(g.exterior).simplify(1.2)
    if len(q.exterior.coords) < 250: used.add(q)
d = json.load(open(f'{out}/islands.json')); d['wx'] = drop
d['wd'] = [[round(v, 1) for c in list(q.exterior.coords)[:-1] for v in c] for q in used if not isinstance(q, int)]
json.dump(d, open(f'{out}/islands.json', 'w'), separators=(',', ':'))
print(len(drop), 'left out,', len(d['wd']), 'decks,', sum(len(w) // 2 for w in d['wd']), 'corners')
