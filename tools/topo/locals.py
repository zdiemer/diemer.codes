"""Build public/topo/locals.json: outlines for the small things locals know (src/scripts/locals.js draws them).

    python3 tools/topo/locals.py public/topo

Lombard Street's crooked block with its flower beds and steps, the bison paddock, and a few outlines, all from OpenStreetMap via Overpass.
Coordinates are [lat, lon] pairs, flattened."""
import json, sys, urllib.parse, urllib.request
Q = '''[out:json][timeout:50];(way(402111597);way(161707029);way(30675038);way(287921407);way(287927026);way(1193781040);way(34221099);
way(around:75,37.80210,-122.41882)[leisure=garden];way(around:75,37.80210,-122.41882)[highway=steps];);out geom tags;'''
r = urllib.request.Request('https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': Q}).encode(), {'User-Agent': 'topo-map-build/1.0'})
E = json.load(urllib.request.urlopen(r, timeout=60))['elements']
g = lambda e: [round(v, 7) for p in e['geometry'] for v in (p['lat'], p['lon'])]
N = {402111597: 'lombard', 161707029: 'paddock', 30675038: 'conservatory', 287921407: 'dutch', 287927026: 'murphy', 1193781040: 'portals', 34221099: 'pagoda'}
o = {N[e['id']]: g(e) for e in E if e['id'] in N}
o['beds'] = [g(e) for e in E if e['tags'].get('leisure') == 'garden']
o['steps'] = [g(e) for e in E if e['tags'].get('highway') == 'steps']
assert len(o) == 9 and len(o['beds']) > 8
try: o['deyoung'] = json.load(open(sys.argv[1] + '/locals.json'))['deyoung']      # later.py puts it there
except (OSError, KeyError): pass
json.dump(o, open(sys.argv[1] + '/locals.json', 'w'), separators=(',', ':'))
print({k: len(v) for k, v in o.items()})
