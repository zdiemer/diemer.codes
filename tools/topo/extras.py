"""Add to islands.json: crn (port cranes: x, z, and the direction of the water), p39 (Pier 39's deck and docks), far (the
Dumbarton, Carquinez and Benicia bridges' centrelines). Inputs from fetch.sh: coastR.json, cranes.json, farbr.json.

    python extras.py <dir with the inputs> <repo>/public/topo/islands.json"""
import json,math,sys
import shapely
from shapely.geometry import LineString,Point
g,dst=sys.argv[1]+'/',sys.argv[2]
LAT0,LON0,MX,MY=37.77,-122.44,88069.12459794288,110993.11567363041
xz=lambda p:((p['lon']-LON0)*MX,-(p['lat']-LAT0)*MY)
d=json.load(open(dst))
cl=shapely.unary_union([LineString([xz(p) for p in e['geometry']]) for e in json.load(open(g+'coastR.json'))['elements'] if len(e['geometry'])>1])
C=json.load(open(g+'cranes.json'))['elements'];d['crn']=[]
for e in C:
    if e['type']=='node' and e['tags'].get('man_made')=='crane':
        c=xz(e);q=shapely.shortest_line(Point(c),cl);b=q.coords[1];L=math.dist(c,b);
        if 1<L<90:d['crn'].append([round(c[0],1),round(c[1],1),round((b[0]-c[0])/L,3),round((b[1]-c[1])/L,3)])
print(len(d['crn']))
d['p39']={'pier':None,'docks':[]}
for e in C:
    t=e['tags']
    if e['type']!='way' or t.get('man_made')!='pier':continue
    p=[round(v,1) for q in e['geometry'] for v in xz(q)]
    if t.get('name')=='Pier 39':d['p39']['pier']=p[:-2]
    else:d['p39']['docks'].append(p)
W=json.load(open(g+'farbr.json'))['elements'];d['far']={}
for k,sel in {'dum':lambda e:e['tags'].get('name')=='Dumbarton Bridge','car':lambda e:e['tags'].get('name')=='Carquinez Bridge','ben':lambda e:e['tags'].get('name')=='Benicia-Martinez Bridge'}.items():
    ls=[LineString([xz(p) for p in e['geometry']]) for e in W if sel(e)]
    m=shapely.line_merge(shapely.unary_union(ls));ps=[m] if m.geom_type=='LineString' else list(m.geoms)
    d['far'][k]=[[round(v) for q in l.simplify(1).coords for v in q] for l in ps if l.length>400]
    print(k,[(round(l.length),l.coords[0],l.coords[-1]) for l in ps])
json.dump(d,open(dst,'w'),separators=(',',':'))
