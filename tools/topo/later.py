"""Add to sfdata.json the larger buildings that the city's footprint survey lacks: most of what went up since (Mission Bay, the hospitals),
and some it left out (the Legion of Honor), from OpenStreetMap via Overpass. Needs Pillow.

    python3 tools/topo/later.py public/topo      # safe to run again; run it after process2.py and islands.py

A building is added when less than 35% of its outline is covered by what is already there. Heights are OpenStreetMap's own, or its number of
floors, or else a guess by type. The de Young's outline and tower go to locals.json: src/scripts/locals.js draws it, in copper."""
import array, base64, gzip, hashlib, json, math, os, re, sys, urllib.parse, urllib.request
from PIL import Image, ImageDraw
D = sys.argv[1]; P = D + '/sfdata.json'; R = json.load(open(P)); M = R['meta']; S = 3
def ask(q):
    f = os.environ.get('OSM_CACHE'); f = f and f'{f}/{hashlib.md5(q.encode()).hexdigest()}.json'
    if f and os.path.exists(f): return json.load(open(f))['elements']
    r = urllib.request.Request('https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': q}).encode(), {'User-Agent': 'topo-map-build/1.0'})
    b = urllib.request.urlopen(r, timeout=110).read()
    if f: open(f, 'wb').write(b)
    return json.loads(b)['elements']
xz = lambda a: ((a['lon'] - M['lon0']) * M['mx'], -(a['lat'] - M['lat0']) * M['my'])
def i16(k):
    b = gzip.decompress(base64.b64decode(R[k])); n = len(b) // 2; r = bytearray(2 * n); r[0::2] = b[:n]; r[1::2] = b[n:]; a = array.array('h'); a.frombytes(bytes(r)); return a
area = lambda p: sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) / 2
box = '(37.703,-122.516,37.834,-122.355)'
E = ask(f'[out:json][timeout:90];way[building]{box}(if:length()>95);out geom;') + ask(f'[out:json][timeout:60];relation[building]{box};out geom;')
DY = 1652482; dy = [e for e in E if e['id'] == DY and e['type'] == 'relation'][0]
tw = ask('[out:json][timeout:40];way(around:110,37.7715,-122.4687)["building:part"][min_height];out geom;')

# the de Young: its ring, its courts, and its tower floor by floor
ll = lambda g: [round(v, 6) for a in g[:-1] for v in (a['lat'], a['lon'])]
L = json.load(open(D + '/locals.json'))
def rings(e, role):
    segs = [m['geometry'][:] for m in e['members'] if m.get('role') == role and m.get('geometry')]; out = []
    while segs:
        c = segs.pop(0)
        while c[0] != c[-1]:
            for i, s in enumerate(segs):
                if s[0] == c[-1]: c += s[1:]; break
                if s[-1] == c[-1]: c += s[::-1][1:]; break
            else: break
            segs.pop(i)
        if len(c) > 3 and c[0] == c[-1]: out.append(c)
    return out
L['deyoung'] = {'o': [ll(g) for g in rings(dy, 'outer')], 'i': [ll(g) for g in rings(dy, 'inner')],
                't': sorted([float(e['tags']['min_height']), float(e['tags']['height']), ll(e['geometry'])] for e in tw)}
json.dump(L, open(D + '/locals.json', 'w'), separators=(',', ':'))
dc = [xz(a) for e in tw for a in e['geometry']]; dc = (sum(p[0] for p in dc) / len(dc), sum(p[1] for p in dc) / len(dc))

ctr = lambda t: (sum(t['v'][::2]) / (len(t['v']) // 2), sum(t['v'][1::2]) / (len(t['v']) // 2))
R['tall'] = [t for t in R['tall'] if not t.get('l') and math.dist(ctr(t), dc) > 25]
# everything already on the map, as a picture
X0, Z0 = -7930, -7770; W = 16000 // S; im = Image.new('1', (W, W)); dr = ImageDraw.Draw(im); px = lambda p: [((x - X0) / S, (z - Z0) / S) for x, z in p]
bc = gzip.decompress(base64.b64decode(R['bc'])); bv = i16('bv'); p = 0
for n in bc:
    x = z = 0; g = []
    for k in range(n): x += bv[(p + k) * 2] * .5; z += bv[(p + k) * 2 + 1] * .5; g.append((x, z))
    p += n
    if n > 2: dr.polygon(px(g), fill=1)
isl = json.load(open(D + '/islands.json')) if os.path.exists(D + '/islands.json') else {}
old = [list(zip(t['v'][::2], t['v'][1::2])) for t in R['tall'] + isl.get('alc', []) + isl.get('ti', [])]
for g in old: dr.polygon(px(g), fill=1)
hts = [(*ctr(t), t['h']) for t in R['tall']]
SKIP = {DY, 7261820, 579646390}                       # modelled: the de Young, City Hall, Chase Center
KNOWN = {288533921: 69}                                # CPMC Van Ness hospital: 226 ft; OpenStreetMap has no height for it
num = lambda s: float(re.match(r'[\d.]+', s)[0]) if s and re.match(r'[\d.]+', s) else 0
GUESS = {'apartments': 17, 'residential': 14, 'hospital': 24, 'office': 22, 'hotel': 24, 'garage': 6, 'garages': 4, 'carport': 3, 'house': 8, 'industrial': 9, 'warehouse': 9, 'retail': 8, 'school': 10, 'church': 13, 'museum': 14, 'roof': 5}
new = []
for e in E:
    T = e['tags']
    if e['id'] in SKIP or T.get('location') == 'underground' or num(T.get('layer', '').lstrip('-')) and T['layer'][0] == '-' or T.get('building') in ('train_station', 'construction', 'ruins', 'bridge', 'no', 'tent') or 'nchorage' in T.get('name', '') or 'Anchor' in T.get('name', '') or 'eservoir' in T.get('name', '') + T.get('man_made', ''): continue
    for o in ([e['geometry']] if e['type'] == 'way' else rings(e, 'outer')):
        if len(o) < 4 or o[0] != o[-1]: continue
        g = [xz(a) for a in o[:-1]]; A = abs(area(g)); q = px(g)
        if A < 420 or min(min(a) for a in q) < 0 or max(max(a) for a in q) > W: continue
        bx = [int(min(a for a, _ in q)), int(min(b for _, b in q)), int(max(a for a, _ in q)) + 2, int(max(b for _, b in q)) + 2]
        m = Image.new('1', (bx[2] - bx[0], bx[3] - bx[1])); ImageDraw.Draw(m).polygon([(a - bx[0], b - bx[1]) for a, b in q], fill=1)
        a = list(m.getdata()); b = list(im.crop(bx).getdata()); n = sum(1 for v in a if v); c = sum(1 for v, w in zip(a, b) if v and w) / max(n, 1)
        if c >= .35: continue
        h = num(T.get('height')) or KNOWN.get(e['id'], 0); lv = num(T.get('building:levels')); h = h if h > 3 else lv * 3.4 + 1.5 if lv else GUESS.get(T.get('building'), 10 if A < 1500 else 13)
        inside = max([t for x, z, t in hts if min(v[0] for v in g) < x < max(v[0] for v in g) and min(v[1] for v in g) < z < max(v[1] for v in g)], default=0)
        if inside >= .6 * h and h > 24: h = 16       # its tower is there already: this is what it stands on
        # courtyards: cut the ring open to reach them
        ho = [[xz(a) for a in r[:-1]] for r in (rings(e, 'inner') if e['type'] == 'relation' else [])]
        for r in ho:
            if abs(area(r)) < 120 or not (min(v[0] for v in g) < r[0][0] < max(v[0] for v in g) and min(v[1] for v in g) < r[0][1] < max(v[1] for v in g)): continue
            if (area(r) > 0) == (area(g) > 0): r = r[::-1]
            i, j = min(((i, j) for i in range(len(g)) for j in range(len(r))), key=lambda t: math.dist(g[t[0]], r[t[1]])); g = g[:i + 1] + r[j:] + r[:j + 1] + g[i:]
        v = [round(u, 1) for a in g for u in a]; new.append({'v': v, 'h': round(h, 1), 'm': 0.0, 'b': -1, 't': 1, 'n': T.get('name', ''), 'l': 1}); dr.polygon(q, fill=1); new[-1]['A'] = round(A)
new.sort(key=lambda t: -t['A'])
print(len(new), 'buildings,', sum(t['A'] for t in new) // 10000, 'ha,', len(json.dumps(new)) // 1024, 'KB'); [print('  ', t['A'], t['h'], t['n'], [round(x) for x in ctr(t)]) for t in new[:45]]; print('floors of 30 m or more:', sorted([(t['h'], t['n']) for t in new if t['h'] >= 40], reverse=True)[:25])
for t in new: del t['A']; t['n'] or t.pop('n')
R['tall'] += new; json.dump(R, open(P, 'w'), separators=(',', ':'))
