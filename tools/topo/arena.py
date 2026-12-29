"""Add Chase Center (opened 2019, after the city's building survey) to sfdata.json, from its OpenStreetMap outline (way 579646390).

    python3 tools/topo/arena.py public/topo/sfdata.json      # safe to run again"""
import json, sys, urllib.parse, urllib.request
p = sys.argv[1]; R = json.load(open(p)); M = R['meta']; N = 'Chase Center'
q = urllib.request.Request('https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': '[out:json];way(579646390);out geom tags;'}).encode(), {'User-Agent': 'topo-map-build/1.0'})
e = json.load(urllib.request.urlopen(q, timeout=60))['elements'][0]; g = e['geometry'][:-1]
v = [round(c, 1) for a in g for c in ((a['lon'] - M['lon0']) * M['mx'], -(a['lat'] - M['lat0']) * M['my'])]
R['tall'] = [t for t in R['tall'] if t['n'] != N] + [{'v': v, 'h': float(e['tags']['height']), 'm': 0.0, 'b': 3.0, 't': 1, 'n': N}]
json.dump(R, open(p, 'w'), separators=(',', ':')); print(len(g), 'corners,', len(R['tall']), 'tall')
