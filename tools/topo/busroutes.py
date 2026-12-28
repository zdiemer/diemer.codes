"""Build public/topo/lines.json: the path and the ends of every transit route in the region, one entry per direction.

    python busroutes.py routes.json lines.json

routes.json   Overpass: route relations (bus, trolleybus, light_rail, tram, train, ferry) in the region, `out geom`

The live feed says which route a vehicle is on, but not where that route goes. With this the client keeps the vehicle on
its route's own streets, names where it is headed, and lights the whole line up when someone follows it.
Output: {agency: {ref: [[from, to, x0, z0, dx, dz, ...], ...]}}, in the sfdata.json frame (metres, delta-encoded ints).
A relation lists its ways in travel order but each way in whichever direction it was drawn, so they are chained here end
to end; where the chain breaks (gaps in the mapping) only pieces of 300 m and up are kept, as separate entries."""
import json, math, re, sys
from collections import defaultdict
from shapely.geometry import LineString

src, dst = sys.argv[1:3]
LAT0, LON0, MX, MY = 37.77, -122.44, 88069.12459794288, 110993.11567363041
xy = lambda p: ((p['lon'] - LON0) * MX, -(p['lat'] - LAT0) * MY)
# OSM network/operator -> 511 agency id
AG = [('Muni', 'SF'), ('San Francisco Municipal', 'SF'), ('AC Transit', 'AC'), ('Alameda-Contra Costa', 'AC'), ('VTA', 'SC'), ('Santa Clara Valley', 'SC'),
      ('SamTrans', 'SM'), ('San Mateo County Transit', 'SM'), ('Caltrain', 'CT'), ('Golden Gate Ferry', 'GF'), ('GGT', 'GG'), ('Golden Gate Transit', 'GG'),
      ('San Francisco Bay Ferry', 'SB'), ('SF Bay Ferry', 'SB'), ('WETA', 'SB'), ('SMART', 'SA'), ('Sonoma-Marin Area Rail', 'SA'), ('Altamont', 'CE'), ('ACE', 'CE'),
      ('Capitol Corridor', 'AM'), ('County Connection', 'CC'), ('Marin Transit', 'MA'), ('WestCAT', 'WC'), ('Sonoma County Transit', 'SO'),
      ('Santa Rosa CityBus', 'SR'), ('UCT', 'UC'), ('Union City Transit', 'UC'), ('Emery Go-Round', 'EM'), ('Wheels', 'WH'), ('Tri Delta', '3D'),
      ('FAST', 'FS'), ('Vacaville City Coach', 'VC'), ('PresidiGo', 'PG'), ('Presidio GO', 'PG'), ('Commute.org', 'MC'), ('MVgo', 'MV'), ('Dumbarton', 'DE'),
      ('Vine', 'VN'), ('SolTrans', 'ST'), ('Petaluma Transit', 'PE')]
def agency(t):
    s = ' | '.join(t.get(k, '') for k in ('network', 'network:short', 'operator', 'operator:short'))
    n = s + ' | ' + t.get('name', '')
    return next((c for k, c in AG if re.search(r'(^|\W)' + re.escape(k) + r'(\W|$)', s)), None) or next((c for k, c in AG if re.search(r'(^|\W)' + re.escape(k) + r'(\W|$)', n)), None)

d2 = lambda a, b: math.hypot(a[0] - b[0], a[1] - b[1])
def chain(ways):
    out, cur = [], []
    for i, w in enumerate(ways):
        if not cur:
            nx = ways[i + 1] if i + 1 < len(ways) else None
            if nx and min(d2(w[0], nx[0]), d2(w[0], nx[-1])) < min(d2(w[-1], nx[0]), d2(w[-1], nx[-1])): w = w[::-1]
            cur = list(w); continue
        a, b = d2(cur[-1], w[0]), d2(cur[-1], w[-1])
        if b < a: w, a = w[::-1], b
        if a > 40:                                    # a gap, or a roundabout/loop mapped as one closed way: join at its nearest point
            k = min(range(len(w)), key=lambda q: d2(cur[-1], w[q]))
            if d2(cur[-1], w[k]) <= 40: w = w[k:] + (w[1:k + 1] if d2(w[0], w[-1]) < 1 else [])
            else: out.append(cur); cur = list(w); continue
        cur += w[1:] if a < .5 else w
    if cur: out.append(cur)
    return out

OUT, seen = defaultdict(lambda: defaultdict(list)), set()
for r in json.load(open(src))['elements']:
    t = r['tags']; a = agency(t); ref = t.get('ref') or t.get('name', '')
    if not a or not ref or t.get('state') == 'proposed': continue
    ways = []
    for m in r.get('members', []):
        if m['type'] != 'way' or m.get('role', '') not in ('', 'forward', 'backward', 'route') or not m.get('geometry'): continue
        g = [xy(p) for p in m['geometry'] if p]
        if len(g) > 1: ways.append(g[::-1] if m.get('role') == 'backward' else g)
    for c in chain(ways):
        if sum(d2(p, q) for p, q in zip(c, c[1:])) < 300: continue
        q = [(round(x), round(z)) for x, z in LineString(c).simplify(2.5).coords]
        q = [p for i, p in enumerate(q) if not i or p != q[i - 1]]
        if tuple(q) in seen: continue
        seen.add(tuple(q)); v = [t.get('from', ''), t.get('to', '')]; px = pz = 0
        for x, z in q: v += [x - px, z - pz]; px, pz = x, z
        OUT[a][ref].append(v)
s = json.dumps(OUT, separators=(',', ':'), ensure_ascii=False); open(dst, 'w').write(s)
print(len(s) // 1024, 'KB;', {a: (len(v), sum(map(len, v.values()))) for a, v in OUT.items()})
