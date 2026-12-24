"""Build public/topo/region.json: the Bay Area around the San Francisco tile, for when the map is zoomed out.

  - terrain + bay bathymetry on a 120 m grid from AWS Terrarium z11 tiles (fetch_tiles11.py)
  - motorway / trunk / primary roads (OSM, rroads.json), clipped out of the SF tile, which has its own
  - buildings 8 m and taller (OSM height or building:levels, rbldg.json) outside the SF tile

    python region.py tiles11 rroads.json rbldg.json region.json
Same local frame as sfdata.json (metres, x east, z south of 37.77 N, 122.44 W). Coordinates are ints in 1 m units,
delta-encoded per line or footprint; the DEM is int16 decimetres split into byte planes, gzip + base64."""
import base64, glob, gzip, json, math, os, re, sys
import numpy as np
from PIL import Image
from shapely.geometry import LineString, Polygon, box

tiles, roads_f, bldg_f, dst = sys.argv[1:5]
LAT0, LON0, MX, MY = 37.77, -122.44, 88069.12459794288, 110993.11567363041
W, E, S, N = -122.80, -121.72, 37.22, 38.14
xy = lambda lon, lat: ((lon - LON0) * MX, -(lat - LAT0) * MY)
INNER = box(-7926.22, -7769.52, -7926.22 + 660 * 24, -7769.52 + 647 * 24)   # the sfdata.json tile

# ---- DEM
z = 11
tx = lambda lon: (lon + 180) / 360 * 2 ** z
ty = lambda lat: (1 - np.log(np.tan(np.radians(lat)) + 1 / np.cos(np.radians(lat))) / np.pi) / 2 * 2 ** z
T = sorted(glob.glob(os.path.join(tiles, f'{z}_*.png')))
xs = sorted({int(p.split('_')[-2]) for p in T}); ys = sorted({int(p.split('_')[-1][:-4]) for p in T})
x0t, y0t = xs[0], ys[0]
mos = np.zeros(((ys[-1] - y0t + 1) * 256, (xs[-1] - x0t + 1) * 256), np.float32)
for p in T:
    x, y = int(p.split('_')[-2]), int(p.split('_')[-1][:-4])
    a = np.asarray(Image.open(p).convert('RGB')).astype(np.float32)
    mos[(y - y0t) * 256:(y - y0t + 1) * 256, (x - x0t) * 256:(x - x0t + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
CELL = 120.0
X0, Z0 = xy(W, N); X1, Z1 = xy(E, S)
NX = int((X1 - X0) / CELL) + 1; NZ = int((Z1 - Z0) / CELL) + 1
GX, GZ = np.meshgrid(X0 + np.arange(NX) * CELL, Z0 + np.arange(NZ) * CELL)
px = (tx(GX / MX + LON0) - x0t) * 256 - .5; py = (ty(-GZ / MY + LAT0) - y0t) * 256 - .5
i = np.floor(px).astype(int); j = np.floor(py).astype(int); fx = px - i; fy = py - j
H = mos[j, i] * (1 - fx) * (1 - fy) + mos[j, i + 1] * fx * (1 - fy) + mos[j + 1, i] * (1 - fx) * fy + mos[j + 1, i + 1] * fx * fy
def hat(x, z):
    fi = min(max((x - X0) / CELL, 0), NX - 1.001); fj = min(max((z - Z0) / CELL, 0), NZ - 1.001)
    a, b = int(fi), int(fj); u, v = fi - a, fj - b
    return H[b, a] * (1 - u) * (1 - v) + H[b, a + 1] * u * (1 - v) + H[b + 1, a] * (1 - u) * v + H[b + 1, a + 1] * u * v
Hq = np.clip(np.round(H * 10), -32000, 32000).astype(np.int16)
pk = lambda b: base64.b64encode(gzip.compress(b, 9)).decode()
dem = pk(np.concatenate([Hq.ravel().view(np.uint8)[0::2], Hq.ravel().view(np.uint8)[1::2]]).tobytes())  # low bytes, then high

def pack(pts):
    out, ax, az = [], 0, 0
    for x, z_ in pts:
        qx, qz = round(x), round(z_); out += [qx - ax, qz - az]; ax, az = qx, qz
    return out

# ---- roads, minus the SF tile
RANK = {'motorway': 0, 'trunk': 1, 'primary': 2}
roads = []
for e in json.load(open(roads_f))['elements']:
    g = LineString([xy(p['lon'], p['lat']) for p in e['geometry']]).simplify(8)
    g = g.difference(INNER)
    for part in getattr(g, 'geoms', [g]):
        if not part.is_empty and part.length > 30: roads.append([RANK[e['tags']['highway']]] + pack(part.coords))

# ---- buildings >= 8 m outside the SF tile
def height(t):
    h = t.get('height')
    if h:
        m = re.match(r"^\s*([0-9.]+)\s*(m|ft|')?", h)
        if m:
            try: v = float(m[1])
            except ValueError: v = 0
            return v * 0.3048 if m[2] in ('ft', "'") else v
    l = t.get('building:levels')
    return int(l) * 3.3 + 1 if l and l.isdigit() else 0
bld = []
for e in json.load(open(bldg_f))['elements']:
    h = height(e['tags'])
    if h < 8 or h > 400 or len(e['geometry']) < 4: continue
    pg = Polygon([xy(p['lon'], p['lat']) for p in e['geometry']])
    if not pg.is_valid or pg.area < 40 or INNER.contains(pg.centroid): continue
    pg = pg.simplify(1.5)
    if pg.is_empty or pg.geom_type != 'Polygon': continue
    ring = list(pg.exterior.coords)[:-1]
    if len(ring) < 3 or len(ring) > 250: continue
    base = max(0.0, min(hat(x, z_) for x, z_ in ring))
    bld.append([round(h * 2) / 2, round(base * 2) / 2] + pack(ring))

out = {'meta': {'x0': X0, 'z0': Z0, 'cell': CELL, 'nx': NX, 'nz': NZ}, 'dem': dem, 'roads': roads, 'bld': bld}
json.dump(out, open(dst, 'w'), separators=(',', ':'))
print(f'grid {NX}x{NZ}, h {H.min():.0f}..{H.max():.0f} m; {len(roads)} road lines; {len(bld)} buildings; {os.path.getsize(dst)/1e6:.2f} MB')
