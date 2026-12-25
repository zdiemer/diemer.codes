#!/usr/bin/env python3
"""Alcatraz structures and the Bay Bridge east-span decks, from OpenStreetMap, for topo.js.

DataSF's building footprints stop at the city's own land: Alcatraz (National Park Service) has none, so its
buildings come from OSM. OSM tags few heights there, so they are set here from the real buildings.
The east span's two decks (eastbound, westbound) are the I-80 centrelines on the self-anchored span and skyway.

  overpass alcatraz.json  '[out:json];(way["building"](37.8235,-122.4280,37.8300,-122.4190);way["man_made"](...);node["man_made"](...););out geom tags;'
  overpass baybridge.json '[out:json];(way["bridge"]["highway"](37.780,-122.395,37.830,-122.290););out geom tags;'
  overpass ti.json        '[out:json];way["building"](37.8040,-122.3800,37.8325,-122.3560);out geom tags;'
  overpass far.json       '[out:json];(way["bridge"]["highway"~"motorway"](37.915,-122.51,37.95,-122.39);way["bridge"]["highway"~"motorway"](37.57,-122.28,37.63,-122.10););out geom tags;'
  python3 islands.py alcatraz.json baybridge.json ti.json ../../public/topo/sfdata.json far.json > ../../public/topo/islands.json

far.json gives the Richmond-San Rafael (I-580, double deck: one centreline, Marin -> Richmond) and San Mateo-Hayward
(SR-92: the two carriageways, San Mateo -> Hayward) bridge lines; topo.js builds their structure along them.

Treasure Island and Yerba Buena are in DataSF, but its footprints predate the new towers there (Isle House, Star View
Court, Hawkins, The Bristol...): any OSM building whose centre falls in no DataSF footprint is added.
"""
import base64
import zlib
import json
import math
import sys

LAT0, LON0, MX, MY = 37.77, -122.44, 88069.12459794288, 110993.11567363041


def xz(p):
    return [round((p['lon'] - LON0) * MX, 1), round(-(p['lat'] - LAT0) * MY, 1)]


# name -> (height m, min height m, top taper 0..1 or None); heights from the buildings themselves
H = {
    'Main Prison': (14, 0, None),                 # the cellhouse, three tiers of cells
    'Administration Block': (13, 0, None),
    'Dining Hall': (12, 0, None),
    'Building 64': (14, 0, None),                 # 1905 barracks over the dock
    'Powerhouse': (9, 0, None),
    'Model Industries Building': (9, 0, None),
    'New Industries Building': (9, 0, None),
    'Quartermaster': (8, 0, None),
    "Post Exchange & Officers' Club": (5, 0, None),   # ruins
    "Warden's House": (6, 0, None),                    # ruins
    'Sally Port': (7, 0, None),
    'Electric Shop': (5, 0, None),
    'Morgue': (4, 0, None),
    'Restrooms': (4, 0, None),
    'Former Military Chapel': (9, 0, None),
    'Guard Tower': (11, 0, None),
    'Alcatraz Island Lighthouse': (26, 0, .62),   # 84 ft, tapering
    'Water Tower': (27, 17, None),                # the tank; legs are added in topo.js
    'Cistern': (2, 0, None),
}


def datasf_rings(sfdata, box):
    """DataSF footprints (decoded from sfdata.json) whose first vertex lies in box (x0, z0, x1, z1): (index, ring, height)."""
    d = json.load(open(sfdata))
    u = lambda k: zlib.decompress(base64.b64decode(d[k]), 47)
    bc = u('bc')
    rh = u('bh')
    bh = [(((rh[i] | rh[len(rh) // 2 + i] << 8) ^ 0x8000) - 0x8000) * .25 for i in range(len(rh) // 2)]
    raw = u('bv')
    n = len(raw) // 2
    bv = [((raw[i] | raw[n + i] << 8) ^ 0x8000) - 0x8000 for i in range(n)]
    rings, p = [], 0
    for b, c in enumerate(bc):
        x = z = 0
        r = []
        for k in range(c):
            x += bv[(p + k) * 2] * .5
            z += bv[(p + k) * 2 + 1] * .5
            r.append((x, z))
        p += c
        if box[0] < r[0][0] < box[2] and box[1] < r[0][1] < box[3]:
            rings.append((b, r, bh[b]))
    return rings


def inside(pt, ring):
    x, z = pt
    c = False
    for (x0, z0), (x1, z1) in zip(ring, ring[1:] + ring[:1]):
        if (z0 > z) != (z1 > z) and x < x0 + (z - z0) * (x1 - x0) / (z1 - z0):
            c = not c
    return c


def main(alc, bb, ti, sfdata, far):
    out = {'alc': [], 'bbe': [], 'ti': [], 'rsr': [], 'smb': []}
    for e in json.load(open(alc))['elements']:
        t, g = e.get('tags', {}), e.get('geometry') or []
        if e['type'] != 'way' or len(g) < 4:
            continue
        name = t.get('name', '')
        if t.get('man_made') == 'pier':
            h, mh, tp, kind = 2.5, 0, None, 'pier'
        elif t.get('man_made') == 'chimney':
            h, mh, tp, kind = 30, 0, .55, 'chimney'
        elif 'building' in t or t.get('man_made') in ('reservoir_covered', 'water_tower', 'lighthouse', 'tower'):
            if name in H:
                h, mh, tp = H[name]
            elif t.get('height'):
                h, mh, tp = float(t['height']), 0, None
            else:
                h, mh, tp = (3 if t.get('building') == 'ruins' else 5), 0, None
            kind = {'Water Tower': 'tank', 'Alcatraz Island Lighthouse': 'light'}.get(name, 'bldg')
        else:
            continue
        pts = [xz(p) for p in g]
        if pts[0] == pts[-1]:
            pts = pts[:-1]
        out['alc'].append({'n': name, 'k': kind, 'h': h, 'm': mh, 't': tp, 'v': [c for p in pts for c in p]})
    # east span decks: the two I-80 centrelines on the self-anchored span + skyway (layer 2, five lanes each)
    els = {e['id']: e for e in json.load(open(bb))['elements']}
    for wid in (237731428, 236348361):
        g = els[wid]['geometry']
        pts = [xz(p) for p in g]
        keep = [pts[0]]                                   # thin to ~25 m spacing
        for p in pts[1:-1]:
            if math.hypot(p[0] - keep[-1][0], p[1] - keep[-1][1]) >= 25:
                keep.append(p)
        keep.append(pts[-1])
        out['bbe'].append([c for p in keep for c in p])
    x0, z1 = xz({'lat': 37.8040, 'lon': -122.3800})
    x1, z0 = xz({'lat': 37.8325, 'lon': -122.3560})
    have = datasf_rings(sfdata, (x0 - 300, z0 - 300, x1 + 300, z1 + 300))
    for e in json.load(open(ti))['elements']:
        t, g = e.get('tags', {}), e.get('geometry') or []
        if len(g) < 4 or t.get('building') in ('tower', 'construction', 'roof', 'ruins'):
            continue                                  # the bridge towers are modelled in topo.js
        pts = [xz(p) for p in g]
        if pts[0] == pts[-1]:
            pts = pts[:-1]
        c = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
        try:
            h = float(t['height']) if 'height' in t else float(t['building:levels']) * 3.1 + 1.5 if 'building:levels' in t else 7
        except ValueError:
            h = 7
        hit = [(b, bh) for b, r, bh in have if inside(c, r) or any(inside(p, r) for p in pts)]
        if hit and not ('height' in t or 'building:levels' in t) or hit and max(x[1] for x in hit) > h - 6:
            continue                                  # DataSF already has it, at about the right height
        # new construction DataSF predates: replace whatever stood there ('x' = DataSF building indices to drop)
        out['ti'].append({'n': t.get('name', ''), 'h': h, 'x': [b for b, _ in hit], 'v': [c for p in pts for c in p]})
    els = {e['id']: e for e in json.load(open(far))['elements']}
    def line(wid, rev=False, step=40):
        pts = [xz(p) for p in els[wid]['geometry']]
        pts = pts[::-1] if rev else pts
        keep = [pts[0]]
        for p in pts[1:-1]:
            if math.hypot(p[0] - keep[-1][0], p[1] - keep[-1][1]) >= step:
                keep.append(p)
        return [c for p in keep + [pts[-1]] for c in p]
    out['rsr'] = [line(24315544)]                        # lower (eastbound) deck, Point San Quentin -> Castro Point
    out['smb'] = [line(42248740), line(156047241, True)]  # both carriageways, Foster City -> Hayward
    json.dump(out, sys.stdout, separators=(',', ':'))


if __name__ == '__main__':
    main(*sys.argv[1:6])
