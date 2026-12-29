#!/usr/bin/env python3
"""Freeways for the live traffic layer: public/topo/traffic.json

    python3 -I tools/topo/traffic.py vds_config.xml osm.json public/topo/sfdata.json public/topo/traffic.json

vds_config.xml: https://pems.dot.ca.gov/feeds/vds_config.xml (Caltrans PeMS sensors, public domain)
osm.json:       Overpass, way["highway"="motorway"]["ref"](37.22,-122.80,38.14,-121.72);out geom;

Caltrans places its sensors by freeway, direction and milepost; OpenStreetMap has the shape of each carriageway. Every point
of a carriageway gets the milepost of the nearest stretch between sensors, so the page can read a speed for it from the
sensors either side. Out: a list of {f: freeway, d: N|S|E|W, s: [[sensor id, milepost]...], w: [[x, z, milepost*100, ...]...]},
x and z in metres as in topo.js; the first point of each way is whole, the rest are steps from the one before.
"""
import json, math, re, sys
import xml.etree.ElementTree as ET
from collections import defaultdict

vds, osm, sf, out = sys.argv[1:5]
M = json.load(open(sf))['meta']
xz = lambda lat, lon: ((lon - M['lon0']) * M['mx'], -(lat - M['lat0']) * M['my'])

raw = open(vds, 'rb').read()
if b'<!ENTITY' in raw: sys.exit('unexpected entity in the sensor list')
S = defaultdict(list)
for d in ET.fromstring(raw).iter('district'):
    if d.get('id') != '4': continue
    for v in d.iter('vds'):
        if v.get('type') != 'ML': continue
        try: x, z = xz(float(v.get('latitude')), float(v.get('longitude'))); pm = float(v.get('abs_pm'))
        except (TypeError, ValueError): continue
        S[v.get('freeway_id'), v.get('freeway_dir')].append((pm, x, z, int(v.get('id'))))

# each freeway's line through its sensors, in milepost order (mileposts rise to the north and east)
axis = {}
for f in {k[0] for k in S}:
    p = sorted(q for (g, d), l in S.items() if g == f and d in 'NE' for q in l); a = []
    for q in p:
        if not a or q[0] - a[-1][0] > .2: a.append(q)
    if len(a) > 1: axis[f] = a

def place(f, x, z, hx, hz):
    best = None
    for (p0, x0, z0, _), (p1, x1, z1, _) in zip(axis[f], axis[f][1:]):
        dx, dz = x1 - x0, z1 - z0; L = dx * dx + dz * dz
        if not L: continue
        u = max(0, min(1, ((x - x0) * dx + (z - z0) * dz) / L)); e = math.hypot(x0 + dx * u - x, z0 + dz * u - z)
        if best is None or e < best[0]: best = (e, p0 + (p1 - p0) * u, hx * dx + hz * dz > 0)
    return best

def thin(P, tol=4):
    if len(P) < 3: return P
    (x0, z0), (x1, z1) = P[0], P[-1]; L = math.hypot(x1 - x0, z1 - z0) or 1; k, m = 0, 0
    for i in range(1, len(P) - 1):
        e = abs((P[i][0] - x0) * (z1 - z0) - (P[i][1] - z0) * (x1 - x0)) / L
        if e > m: k, m = i, e
    return [P[0], P[-1]] if m < tol else thin(P[:k + 1], tol)[:-1] + thin(P[k:], tol)

W, lost = defaultdict(list), 0
for w in json.load(open(osm))['elements']:
    t = w['tags']
    if t.get('oneway') != 'yes': continue
    f = next((r for r in re.findall(r'\d+', t['ref']) if r in axis), None)
    if not f or t['highway'] != 'motorway': continue
    P = thin([xz(g['lat'], g['lon']) for g in w['geometry']]); Q = [P[0]]
    for a, b in zip(P, P[1:]):   # no piece longer than 150 m, so it can follow the ground
        n = max(1, math.ceil(math.dist(a, b) / 150)); Q += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1)]
    mid = len(Q) // 2; hx, hz = Q[-1][0] - Q[0][0], Q[-1][1] - Q[0][1]
    c = place(f, *Q[mid], hx, hz)
    if c[0] > 900: lost += 1; continue
    d = next((d for d in ('NE' if c[2] else 'SW') if (f, d) in S), None)
    if not d: lost += 1; continue
    v = [(round(q[0]), round(q[1]), round(place(f, *q, hx, hz)[1] * 100)) for q in Q]
    W[f, d].append([*v[0], *(b[i] - a[i] for a, b in zip(v, v[1:]) for i in range(3))])

R = [{'f': f, 'd': d, 's': [[i, round(pm, 2)] for pm, _, _, i in sorted(S[f, d])], 'w': w} for (f, d), w in sorted(W.items())]
json.dump(R, open(out, 'w'), separators=(',', ':'))
for r in R: print(r['f'], r['d'], len(r['s']), 'sensors', len(r['w']), 'ways', sum(len(q) for q in r['w']) // 3, 'points')
print('left out', lost)
