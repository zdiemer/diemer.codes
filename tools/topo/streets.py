"""Build public/topo/streets.gz: every street in the region (motorway down to residential), for the map's road layer.

    python streets.py rstreets/ streets.gz

rstreets/ holds Overpass tiles (fetch.sh): way[highway~motorway..residential|unclassified|living_street], `out geom qt`.
Output is gzip of a little-endian binary, in the sfdata.json frame (x east, z south of 37.77 N, 122.44 W):
  u32 n | u8 rank[n] | pad to 2 | u16 count[n] | i16 coords (2 m units: first point absolute, then deltas)
rank 0 motorway/trunk, 1 primary, 2 secondary/tertiary, 3 residential/unclassified/living street (links take their road's).
Ways crossing tile edges arrive twice; they are deduplicated by id."""
import glob, gzip, json, os, sys
import numpy as np
from shapely.geometry import LineString

src, dst = sys.argv[1:3]
LAT0, LON0, MX, MY = 37.77, -122.44, 88069.12459794288, 110993.11567363041
RANK = {'motorway': 0, 'trunk': 0, 'primary': 1, 'secondary': 2, 'tertiary': 2, 'residential': 3, 'unclassified': 3, 'living_street': 3}
seen, ranks, counts, coords = set(), [], [], []
for f in sorted(glob.glob(os.path.join(src, '*.json'))):
    for e in json.load(open(f))['elements']:
        if e['id'] in seen or not e.get('geometry'): continue
        seen.add(e['id'])
        hw = e['tags']['highway'].removesuffix('_link'); r = RANK.get(hw)
        if r is None: continue
        g = e['geometry']
        l = LineString([((p['lon'] - LON0) * MX, -(p['lat'] - LAT0) * MY) for p in g]).simplify(2.5 if r == 3 else 3)
        q = np.round(np.asarray(l.coords) / 2).astype(np.int32)
        q = q[np.r_[True, np.any(np.diff(q, axis=0) != 0, axis=1)]]
        if len(q) < 2: continue
        for k in range(0, len(q) - 1, 60000):                      # u16 counts
            part = q[k:k + 60001]; d = np.vstack([part[:1], np.diff(part, axis=0)])
            ranks.append(r); counts.append(len(part)); coords.append(d)
n = len(ranks); C = np.concatenate(coords).astype(np.int16)
buf = np.array([n], '<u4').tobytes() + np.array(ranks, 'u1').tobytes() + (b'\0' if n % 2 else b'') + np.array(counts, '<u2').tobytes() + C.astype('<i2').tobytes()
open(dst, 'wb').write(gzip.compress(buf, 9))
print(f'{n} streets, {len(C)} points, ranks {np.bincount(ranks).tolist()}; {len(buf)/1e6:.1f} MB raw, {os.path.getsize(dst)/1e6:.2f} MB gz')
