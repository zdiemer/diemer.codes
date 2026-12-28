"""Build public/topo/region.json and region-bld.gz: the Bay Area around the San Francisco tile.

    python overture.py ov.db                                   (all building footprints with heights, Overture Maps)
    python region.py tiles11 ov.db coastR.json waterR.json aeroR.json region.json region-bld.gz

  - region.json: terrain + bay bathymetry on a 120 m grid from AWS Terrarium z11 tiles (fetch_tiles11.py), its shoreline
    corrected with OSM's coastline and big ponds; the airfields (taxiways, aprons, stands with the way the nose points)
  - region-bld.gz: buildings outside the SF tile that are 8 m or taller, or cover 350 m2 (200 m2 in Marin)
Same local frame as sfdata.json (metres, x east, z south of 37.77 N, 122.44 W). The DEM is int16 decimetres split into
byte planes, gzip + base64. The building file is described at the end of this script."""
import base64, glob, gzip, json, math, os, struct, sys
import numpy as np
from PIL import Image
import time
import duckdb, shapely
from scipy.ndimage import gaussian_filter
from shapely import wkb
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import linemerge, polygonize, unary_union

tiles, db, coast_f, water_f, aero_f, dst, dst_b = sys.argv[1:8]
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

print(f'{time.process_time():.0f} s', flush=True)
# ---- shoreline: the tiles are vague along the bay, so near OSM's coastline the height becomes a gentle ramp through zero
# at the line itself, and everything inland of it is dry unless OSM maps a big pond there
geo = lambda e: [xy(p['lon'], p['lat']) for p in e['geometry']]
BB = box(X0 - 3000, Z0 - 3000, X1 + 3000, Z1 + 3000)
cl = [LineString(geo(e)) for e in json.load(open(coast_f))['elements'] if len(e['geometry']) > 1]
cu = unary_union(cl)
faces = list(polygonize(unary_union([cu, BB.boundary]).geoms))
segs = [(a, b) for l in cl for a, b in zip(l.coords, l.coords[1:]) if a != b]
tree = shapely.STRtree(faces); vote = np.zeros(len(faces))
for a, b in segs[::3]:                       # OSM coastline keeps land on its left (z points south here, so left is (dz, -dx))
    dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz); mx, mz = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    for s in (1, -1):
        for f in tree.query(Point(mx + s * dz / L * .5, mz - s * dx / L * .5), 'within'): vote[f] += s * L
land = unary_union([f for f, v in zip(faces, vote) if v > 0]); shapely.prepare(land)
ponds = []
for e in json.load(open(water_f))['elements']:
    if e['type'] == 'way': rings, holes = [geo(e)], []
    else:
        ls = lambda role: [Polygon(p.exterior) for p in polygonize(unary_union([LineString(geo(m)) for m in e['members'] if m['type'] == 'way' and m['role'] == role and len(m.get('geometry') or []) > 1]))] if any(m['role'] == role and m.get('geometry') for m in e['members']) else []
        o, i = ls('outer'), ls('inner')
        if o: ponds.append(unary_union(o).difference(unary_union(i)) if i else unary_union(o))
        continue
    if len(rings[0]) > 3: ponds.append(Polygon(rings[0]).buffer(0))
print(f'{time.process_time():.0f} s: {len(faces)} faces', flush=True)
ponds = unary_union([p for p in ponds if p.area > 40000]); shapely.prepare(ponds)
P = shapely.points(GX.ravel(), GZ.ravel())
def dist(g, m, lim):                         # distance to the lines of g where m holds and it is under lim, else 1e9
    q = np.concatenate([np.stack([c[:-1], c[1:]], 1) for c in (shapely.get_coordinates(l) for l in shapely.get_parts(g)) if len(c) > 1])
    out = np.full(P.shape, 1e9); ix = np.flatnonzero(m)
    (a, _), d = shapely.STRtree(shapely.linestrings(q)).query_nearest(P[ix], max_distance=lim, return_distance=True, all_matches=False)
    out[ix[a]] = d
    return out
isl = shapely.contains(land, P); pond = shapely.contains(ponds, P)
lowp = H.ravel() < 4; sd = dist(cu, np.ones(P.shape, bool), 1500); sp = dist(ponds.boundary, lowp & isl, 200)
H1 = H.ravel().copy()
h0 = H1.copy(); # open ocean with no soundings reads as nought: exactly 0 tells the map to make it deep
nodata = (h0 == 0) | (~isl & (h0 > -.5) & (sd > 1400) & (GX.ravel() < -8000)); H1[nodata] = 0
dry = isl & ~(pond & lowp)
H1 = np.where(dry, np.maximum(h0, 1.6), H1)
RAMP, REACH = .04, 170               # straight ramps on both sides, or the grid turns the line into saw teeth
ds = np.minimum(sd, sp); c = dry & (h0 < 9) & (ds < REACH); H1[c] = RAMP * ds[c].clip(2)
wet = ~isl & ~nodata; H1[wet] = np.where(sd[wet] < REACH, -RAMP * sd[wet], np.minimum(h0[wet], -.5))
c = isl & pond & lowp; H1[c] = -np.minimum(RAMP * ds[c], 4)

print(f'{time.process_time():.0f} s', flush=True)
# ---- airfields: level ground, and the lines painted on it
aero, field = [], []
KIND = {'taxiway': 0, 'taxilane': 0, 'runway': 1, 'apron': 2}
def pack(pts):
    out, ax, az = [], 0, 0
    for x, z_ in pts:
        qx, qz = round(x), round(z_); out += [qx - ax, qz - az]; ax, az = qx, qz
    return out
el = json.load(open(aero_f))['elements']
for e in el:
    k = e['tags']['aeroway']; g = LineString(geo(e))
    if k == 'parking_position': continue
    field.append(g.buffer(150)); aero.append([KIND[k]] + pack(g.simplify(1.2).coords))
field = unary_union(field); shapely.prepare(field)
inf = shapely.contains(field, P) & dry; w = (inf).astype(float).reshape(H.shape)
sm = gaussian_filter(np.where(w > 0, H1.reshape(H.shape), 0), 2.5) / np.maximum(gaussian_filter(w, 2.5), 1e-6)
c = inf & (ds > REACH); H1[c] = np.maximum(sm.ravel()[c], 2)
H = H1.reshape(H.shape)

Hq = np.clip(np.round(H * 10), -32000, 32000).astype(np.int16)
pk = lambda b: base64.b64encode(gzip.compress(b, 9)).decode()
dem = pk(np.concatenate([Hq.ravel().view(np.uint8)[0::2], Hq.ravel().view(np.uint8)[1::2]]).tobytes())  # low bytes, then high

print(f'{time.process_time():.0f} s', flush=True)
# ---- buildings outside the SF tile
con = duckdb.connect(db, read_only=True)
bl = []
for h, f, g in con.execute('select height, num_floors, g from b').fetchall():
    g = wkb.loads(bytes(g))
    for pg in (g.geoms if isinstance(g, MultiPolygon) else [g]):
        ll = shapely.get_coordinates(pg.exterior); lon, lat = ll[:, 0].mean(), ll[:, 1].mean()
        if not (W < lon < E and S < lat < N): continue
        a = pg.area * MX * MY; h_ = h or (f * 3.3 + 1 if f else 0)
        if h_ > 400 or a < 40 or not (h_ >= 8 or a >= (200 if lat > 37.83 and lon < -122.43 else 350)): continue
        pg = Polygon(np.c_[(ll[:, 0] - LON0) * MX, -(ll[:, 1] - LAT0) * MY])
        if not pg.is_valid or INNER.contains(Point(pg.centroid)): continue
        bl.append((h_ or 5, pg))
print(f'{time.process_time():.0f} s', flush=True)
# which way a plane parks: along the stand's line, nose to the nearest building
bt = shapely.STRtree([p for _, p in bl]); stands = []
for e in el:
    if e['tags']['aeroway'] != 'parking_position' or len(e['geometry']) < 2: continue
    a, b = geo(e)[0], geo(e)[-1]
    da, dbb = (bt.query_nearest(Point(p), return_distance=True)[1][0] for p in (a, b))
    if da < dbb: a, b = b, a
    q = geo(e) if da >= dbb else geo(e)[::-1]; a = q[-2]
    if math.dist(a, b) > .5: stands.append([round(b[0], 1), round(b[1], 1), round(math.degrees(math.atan2(b[0] - a[0], a[1] - b[1])) % 360)])

out = {'meta': {'x0': X0, 'z0': Z0, 'cell': CELL, 'nx': NX, 'nz': NZ}, 'dem': dem, 'aero': aero, 'stands': stands}
json.dump(out, open(dst, 'w'), separators=(',', ':'))
print(f'grid {NX}x{NZ}, h {H.min():.0f}..{H.max():.0f} m; {len(aero)} airfield lines, {len(stands)} stands; {os.path.getsize(dst)/1e6:.2f} MB')

print(f'{time.process_time():.0f} s', flush=True)
# region-bld.gz: per 4 km tile (row-major from the grid's corner), so that the map can skip the ones out of view.
#   u16 tiles; per tile: i16 tile x, i16 tile z, u16 rectangles, u16 outlines
#   then one stream per field, each over every building in tile order:
#   rectangles: u16 x, u16 z (centre in the tile, 1/8 m), u8 length, u8 width (1/2 m), u8 angle (180/256 degrees), u8 height (1/2 m)
#   outlines:   u8 corners, u16 height (1/2 m); then i16 dx, dz (1/2 m) per corner, the first from the tile's corner
TS = 4000.0
tl = {}
for h, pg in bl:
    pg = pg.simplify(1.2 if pg.area < 5000 else 2.5)
    if pg.geom_type != 'Polygon' or pg.is_empty: continue
    c = pg.centroid; t = tl.setdefault((int((c.x - X0) // TS), int((c.y - Z0) // TS)), ([], []))
    ox, oz = X0 + (c.x - X0) // TS * TS, Z0 + (c.y - Z0) // TS * TS
    r = pg.minimum_rotated_rectangle
    if r.geom_type == 'Polygon':
        q = list(r.exterior.coords); l1, l2 = math.dist(q[0], q[1]), math.dist(q[1], q[2]); i = 0 if l1 >= l2 else 1
        l, w_ = max(l1, l2), min(l1, l2)
        if l <= 127 and h <= 127 and (pg.area > .82 * r.area or pg.area < 700):
            s = math.sqrt(pg.area / r.area); an = math.atan2(q[i + 1][1] - q[i][1], q[i + 1][0] - q[i][0]) % math.pi
            t[0].append((round((c.x - ox) * 8), round((c.y - oz) * 8), max(2, round(l * s * 2)), max(2, round(w_ * s * 2)), round(an / math.pi * 256) % 256, round(h * 2))); continue
    p = list(pg.exterior.coords)[:-1]
    if 3 <= len(p) <= 250:
        d, px_, pz_ = [], 0, 0
        for x, z_ in p:
            qx, qz = round((x - ox) * 2), round((z_ - oz) * 2); d += [qx - px_, qz - pz_]; px_, pz_ = qx, qz
        t[1].append((len(p), round(h * 2), d))
ks = sorted(tl, key=lambda k: (k[1], k[0])); R = [r for k in ks for r in sorted(tl[k][0])]; O = [o for k in ks for o in tl[k][1]]
b = struct.pack('<H', len(ks)) + b''.join(struct.pack('<hhHH', *k, len(tl[k][0]), len(tl[k][1])) for k in ks)
ra = np.array(R)
for i, ty_ in enumerate(('<u2', '<u2', 'u1', 'u1', 'u1', 'u1')):
    a = ra[:, i].astype(ty_).tobytes(); b += a[0::2] + a[1::2] if ty_ == '<u2' else a       # 16-bit fields as low bytes, then high bytes
b += bytes(o[0] for o in O); a = np.array([o[1] for o in O], '<u2').tobytes(); b += a[0::2] + a[1::2]
a = np.array([v for o in O for v in o[2]], '<i2').tobytes(); b += a[0::2] + a[1::2]
open(dst_b, 'wb').write(gzip.compress(b, 9))
print(f'{len(R)} rectangles, {len(O)} outlines in {len(ks)} tiles; {os.path.getsize(dst_b)/1e6:.2f} MB')
