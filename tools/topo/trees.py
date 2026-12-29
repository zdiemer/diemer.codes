"""Trees for the whole map: public/topo/trees/<i>_<j>.gz, one file per 4 km tile, and public/topo/canopy.gz, how wooded each 50 m is.

    uv run --no-project --with rasterio,numpy,shapely tools/topo/trees.py <dir with chm/*.tif, street.csv> public/topo

Two sources (fetch.sh gets both). Meta and WRI's canopy height map has the height of whatever grows on every metre of ground: the
tallest point of each 10 m square is taken for a tree, unless it is on a building or on the flank of a taller one next to it. San
Francisco's street tree list has the city's own trees, planted one by one, with their species; those win over the canopy near them.

trees/<i>_<j>.gz: u8 cells to a side (400 of 10 m, or 800 of 5 m where there are street trees; stored / 100), a bit per cell, row by
  row (LSB first), then for each tree in that order a byte, height - 2 m in the low six bits and its kind above them (0 broadleaf,
  1 conifer, 2 palm), then for each a nibble, where in its cell it stands (x, z in quarters; low nibble first), then for each a
  nibble, how far its crown can reach before it meets a building: n / 2 m up to 8, then 2 m more each (ROOM). A tree too close to a
  wall is moved to the roomiest spot near it in its cell, or left out if there is none.
canopy.gz: u16 nx, u16 nz, u16 cell (m), u16 tiles, a pair of u8 per tile (i, j), then nx * nz bytes, the share under trees * 255.
"""
import base64, csv, gzip, json, math, os, struct, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np, rasterio, shapely
from rasterio.features import rasterize
from rasterio.transform import Affine
from rasterio.windows import Window
from shapely.geometry import Polygon

src, out = sys.argv[1:3]
R = json.load(open(f'{out}/sfdata.json')); M = R['meta']; G = json.load(open(f'{out}/region.json')); m = G['meta']
LAT0, LON0, MX, MY = M['lat0'], M['lon0'], M['mx'], M['my']; X0, Z0 = m['x0'], m['z0']
TS, NI, NJ = 4000, math.ceil((m['nx'] - 1) * m['cell'] / 4000), math.ceil((m['nz'] - 1) * m['cell'] / 4000)
ROOM = np.array([n / 2 if n <= 8 else 4 + (n - 8) * 2 for n in range(16)])
CC = 50; CN = TS // CC                               # the canopy grid divides a tile evenly
E = 6378137.0; RES = 1.1943285669559032
TIFS = {q: f'{src}/chm/{q}.tif' for q in ('023010203', '023010212', '023010221', '023010230')}
unz = lambda s: np.frombuffer(gzip.decompress(base64.b64decode(s)), np.uint8)
def i16(u): n = len(u) // 2; return (u[:n].astype(np.uint16) | (u[n:].astype(np.uint16) << 8)).astype(np.int16).astype(float)
def grid(g, d):
    D = i16(unz(d)).reshape(g['nz'], g['nx']) / 10
    def f(x, z):
        i, j = np.clip((x - g['x0']) / g['cell'], 0, g['nx'] - 1.01), np.clip((z - g['z0']) / g['cell'], 0, g['nz'] - 1.01); a, b = i % 1, j % 1; i, j = i.astype(int), j.astype(int)
        return D[j, i] * (1 - a) * (1 - b) + D[j, i + 1] * a * (1 - b) + D[j + 1, i] * (1 - a) * b + D[j + 1, i + 1] * a * b
    return f
city, region = grid(M, R['dem']), grid(m, G['dem'])
CX1, CZ1 = M['x0'] + (M['nx'] - 1) * M['cell'], M['z0'] + (M['nz'] - 1) * M['cell']
def elev(x, z): return np.where((x >= M['x0']) & (x <= CX1) & (z >= M['z0']) & (z <= CZ1), city(x, z), region(x, z))

def buildings():
    """footprints by tile, in map metres"""
    B = {}
    def add(p):
        x, z = p.min(0), p.max(0)
        x, z = x - 20, z + 20                       # with those just over the edge, which crowns could still reach
        for i in range(int((x[0] - X0) // TS), int((z[0] - X0) // TS) + 1):
            for j in range(int((x[1] - Z0) // TS), int((z[1] - Z0) // TS) + 1): B.setdefault((i, j), []).append(p)
    V = i16(unz(R['bv'])).reshape(-1, 2) * .5; p = 0
    for n in unz(R['bc']).astype(int): add(np.cumsum(V[p:p + n], 0)); p += n
    I = json.load(open(f'{out}/islands.json'))
    for t in R['tall'] + I['alc'] + I['ti']: add(np.array(t['v'], float).reshape(-1, 2))       # towers newer than the survey, Alcatraz, Treasure Island
    u = open(f'{out}/region-bld.gz', 'rb').read(); u = gzip.decompress(u); nt, = struct.unpack_from('<H', u); T = [struct.unpack_from('<hhHH', u, 2 + 8 * k) for k in range(nt)]
    o = 2 + 8 * nt; nr, no = sum(t[2] for t in T), sum(t[3] for t in T)
    def b8(n): nonlocal o; a = np.frombuffer(u, np.uint8, n, o); o += n; return a.astype(int)
    def b16(n): a = b8(2 * n); return a[:n] | a[n:] << 8
    rx, rz, rl, rw, ra, _ = b16(nr) / 8, b16(nr) / 8, b8(nr) / 4, b8(nr) / 4, b8(nr) * math.pi / 256, b8(nr)
    oc = b8(no); b16(no); od = b16(int(oc.sum()) * 2).astype(np.uint16).astype(np.int16).reshape(-1, 2) / 2; r = q = d = 0
    for i, j, a, b in T:
        O = np.array([X0 + i * TS, Z0 + j * TS])
        for k in range(r, r + a):
            c, s, l, w = math.cos(ra[k]), math.sin(ra[k]), rl[k], rw[k]
            add(np.array([[rx[k] + c * x - s * y, rz[k] + s * x + c * y] for x, y in ((-l, -w), (l, -w), (l, w), (-l, w))]) + O)
        for n in oc[q:q + b]: add(np.cumsum(od[d:d + n], 0) + O); d += n
        r += a; q += b
    return B

CONIFER = ('Pinus', 'Cupressus', 'Hesperocyparis', 'Sequoia', 'Cedrus', 'Abies', 'Picea', 'Araucaria', 'Juniperus', 'Thuja', 'Calocedrus', 'Metasequoia', 'Pseudotsuga', 'Cupressocyparis', 'X Cupressocyparis')
PALM = ('Washingtonia', 'Phoenix', 'Cordyline', 'Syagrus', 'Arecastrum', 'Trachycarpus', 'Chamaerops', 'Brahea', 'Archontophoenix', 'Butia', 'Livistona', 'Rhopalostylis', 'Howea', 'Dracaena', 'Yucca')
def room(tree, x, z):
    """metres from each point to the nearest building, 20 at most, 0 inside one"""
    d = np.full(len(x), 20.0)
    if tree is None or not len(x): return d
    (k, _), v = tree.query_nearest(shapely.points(x, z), max_distance=20, return_distance=True, all_matches=False); d[k] = v
    return d

def street():
    P = {}
    for s, la, lo, dbh, kind, site in list(csv.reader(open(f'{src}/street.csv')))[1:]:
        if not la or kind.lower() != 'tree' or 'lanting' in s[:9] or 'Shrub' in s or not (37.70 < float(la) < 37.84 and -122.52 < float(lo) < -122.35): continue
        x, z = (float(lo) - LON0) * MX, -(float(la) - LAT0) * MY; d = min(float(dbh or 3), 48)
        k = 2 if 'Palm' in s or s.startswith(PALM) else 1 if s.startswith(CONIFER) else 0
        P.setdefault((int((x - X0) // TS), int((z - Z0) // TS)), []).append((x, z, 3.5 + d * (.6 if k == 2 else .42), k))
    return P

def row(j):
    """one row of tiles"""
    z0 = Z0 + j * TS; my = lambda z: E * np.arcsinh(np.tan(np.radians(LAT0 - z / MY)))
    ds = {q: rasterio.open(f) for q, f in TIFS.items()}; W0 = min(d.bounds.left for d in ds.values()); N0 = max(d.bounds.top for d in ds.values())
    r0, r1 = int((N0 - my(z0)) / RES), int((N0 - my(z0 + TS)) / RES) + 1; xm = lambda x: math.radians(LON0 + x / MX) * E
    rz = -(np.degrees(np.arctan(np.sinh((N0 - (np.arange(r0, r1) + .5) * RES) / E))) - LAT0) * MY - z0          # each pixel row's z in the tile
    c0, c1 = int((xm(X0) - W0) / RES), int((xm(X0 + NI * TS) - W0) / RES) + 1
    A = np.zeros((r1 - r0, c1 - c0), np.uint8)
    for d in ds.values():
        a, b = round((N0 - d.bounds.top) / RES), round((d.bounds.left - W0) / RES); y0, y1, x0, x1 = max(r0, a), min(r1, a + d.height), max(c0, b), min(c1, b + d.width)
        if y0 < y1 and x0 < x1: A[y0 - r0:y1 - r0, x0 - c0:x1 - c0] = d.read(1, window=Window(x0 - b, y0 - a, x1 - x0, y1 - y0))
    A[A > 90] = 0
    cx = (np.degrees((W0 + (np.arange(c0, c1) + .5) * RES) / E) - LON0) * MX - X0; can = np.zeros((CN, NI * CN), np.uint8); res = []; rng = np.random.default_rng(j)
    okr = np.flatnonzero((rz >= 0) & (rz < TS)); rz = rz[okr]
    for i in range(NI):
        okc = np.flatnonzero((cx >= i * TS) & (cx < (i + 1) * TS)); px = cx[okc] - i * TS; h = A[okr[0]:okr[-1] + 1, okc[0]:okc[-1] + 1].copy(); ox = X0 + i * TS
        st = STREET.get((i, j), [])
        if not h.any() and not st: continue
        sx, sz = (px[-1] - px[0]) / (len(px) - 1), (rz[-1] - rz[0]) / (len(rz) - 1); T = Affine(sx, 0, px[0] - sx / 2, 0, sz, rz[0] - sz / 2)
        P = [Polygon(p - [ox, z0]).buffer(0) for p in BLD.get((i, j), []) if len(p) > 2]; P = [p for p in P if not p.is_empty]; tree = shapely.STRtree(P) if P else None
        roof = rasterize(P, h.shape, transform=T, dtype=np.uint8) if P else np.zeros(h.shape, np.uint8)
        h[roof > 0] = 0
        cut = lambda v, s: np.flatnonzero(np.r_[True, np.diff((v // s).astype(int)) > 0])
        red = lambda f, a, s: f(f(a, cut(rz, s), axis=0), cut(px, s), axis=1)
        wet = lambda g, s: elev(*np.meshgrid(ox + (np.arange(g.shape[1]) + .5) * s, z0 + (np.arange(g.shape[0]) + .5) * s)) <= .2
        n = red(np.add.reduceat, np.ones(h.shape, np.int32), CC); c = red(np.add.reduceat, (h >= 3).astype(np.int32), CC) / n; c[wet(c, CC)] = 0
        can[:, i * CN:(i + 1) * CN] = np.round(c * 15) * 17      # sixteen steps are plenty for a tint
        # the tallest pixel of each square: height, then a coin toss between equals, then where it is
        v = h.astype(np.uint32) << 20 | rng.integers(0, 1024, h.shape, np.uint32) << 10
        v |= ((rz % 10 / 10 * 32).astype(np.uint32) << 5)[:, None] | (px % 10 / 10 * 32).astype(np.uint32)[None]
        v = red(np.maximum.reduceat, v, 10); H = (v >> 20).astype(int); n = 400
        x, z = (np.arange(n)[None] + ((v & 31) + .5) / 32) * 10, (np.arange(n)[:, None] + ((v >> 5 & 31) + .5) / 32) * 10
        keep = (H >= 3) & ~wet(H, 10); pv = np.pad(v, 1); pvx, pvz = np.pad(x, 1, constant_values=-99), np.pad(z, 1, constant_values=-99)
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                if a or b: s = np.s_[1 + a:n + 1 + a, 1 + b:n + 1 + b]; keep &= ~((pv[s] > v) & (np.hypot(pvx[s] - x, pvz[s] - z) < 6))
        t = [np.c_[x[keep], z[keep], H[keep], np.where(H[keep] >= 24, 1, 0)]]
        if st:
            s = np.array(st) - [ox, z0, 0, 0]; a, b = np.clip(((s[:, 1] - rz[0]) / sz).round().astype(int), 0, h.shape[0] - 1), np.clip(((s[:, 0] - px[0]) / sx).round().astype(int), 0, h.shape[1] - 1)
            s = s[(roof[a, b] == 0) & (elev(s[:, 0] + ox, s[:, 1] + z0) > .2)]; stat = (len(st), len(s))
            near = np.zeros((TS // 5 + 2,) * 2, bool)
            for q in (-6, 0, 6):
                for r in (-6, 0, 6): near[np.clip((s[:, 1] + q) // 5, 0, 799).astype(int), np.clip((s[:, 0] + r) // 5, 0, 799).astype(int)] = True
            t = [t[0][~near[(t[0][:, 1] // 5).astype(int), (t[0][:, 0] // 5).astype(int)]], s]; n = 800
        else: stat = (0, 0)
        t = np.concatenate(t); t = t[(t[:, 0] < TS) & (t[:, 1] < TS)]
        if not len(t): continue
        s = TS / n; ci = (t[:, 1] // s).astype(int) * n + (t[:, 0] // s).astype(int); _, u = np.unique(ci[::-1], return_index=True); u = len(ci) - 1 - u; t, ci = t[u], ci[u]   # one to a cell, a street tree first
        o = np.minimum((t[:, :2] % s / s * 4).astype(int), 3); at = lambda ci, o: np.c_[(ci % n + (o[:, 0] + .5) / 4) * s, (ci // n + (o[:, 1] + .5) / 4) * s]; d = room(tree, *at(ci, o).T)
        w = np.flatnonzero(d < 3.3); best = np.full(len(w), -1e9); o0 = o[w]; p0 = at(ci[w], o0)
        for a in range(16):
            c = np.tile([a & 3, a >> 2], (len(w), 1)); p = at(ci[w], c); e = room(tree, *p.T); f = np.minimum(e, 3.3) - .35 * np.hypot(*(p - p0).T); f[e < 1.3] = -99
            b = f > best; best[b] = f[b]; o[w[b]] = c[b]; d[w[b]] = e[b]
        ok = d >= 1.3; t, ci, o, d = t[ok], ci[ok], o[ok], d[ok]
        if not len(t): continue
        rm = np.searchsorted(ROOM, d - .3, side='right') - 1; nib = lambda a: (lambda a: a[0::2] | a[1::2] << 4)(np.pad(a.astype(np.uint8), (0, len(a) % 2)))
        bits = np.zeros(n * n, np.uint8); bits[ci] = 1; hb = (np.clip(np.round(t[:, 2]) - 2, 0, 63).astype(int) | t[:, 3].astype(int) << 6).astype(np.uint8)
        b = gzip.compress(bytes([n // 100]) + np.packbits(bits, bitorder='little').tobytes() + hb.tobytes() + nib(o[:, 0] | o[:, 1] << 2).tobytes() + nib(rm).tobytes(), 9, mtime=0)
        open(f'{out}/trees/{i}_{j}.gz', 'wb').write(b); res.append((i, j, len(t), len(b), *stat))
    return j, can, res

BLD, STREET = buildings(), street()
if __name__ == '__main__':
    os.makedirs(f'{out}/trees', exist_ok=True)
    for f in os.listdir(f'{out}/trees'): os.remove(f'{out}/trees/{f}')
    can = np.zeros((NJ * CN, NI * CN), np.uint8); L = []
    with ProcessPoolExecutor(3) as ex:
        for j, c, r in ex.map(row, range(NJ)): can[j * CN:(j + 1) * CN] = c; L += r
    b = struct.pack('<4H', NI * CN, NJ * CN, CC, len(L)) + bytes(v for l in L for v in l[:2]) + can.tobytes(); b = gzip.compress(b, 9, mtime=0); open(f'{out}/canopy.gz', 'wb').write(b)
    a = np.array(L); print(f'{len(L)} tiles, {a[:, 2].sum()} trees, {a[:, 3].sum() / 1e6:.1f} MB, largest {a[:, 3].max() / 1e3:.0f} kB; canopy {len(b) / 1e6:.2f} MB; street trees {a[:, 4].sum()}, clear of buildings {a[:, 5].sum()}')
