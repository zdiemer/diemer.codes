import json, gzip, base64
import numpy as np
from shapely.geometry import shape, Polygon, Point
from shapely.strtree import STRtree
exec(open('process.py').read().split('# buildings')[0])   # reuse DEM/grid setup + helpers
def hv(t,k):
  try: return float(str(t.get(k,'0')).split()[0].replace(',','.'))
  except: return 0.0
osm=json.load(open('tall.json'))['elements']
def rings(e):
  if e['type']=='way':
    g=e.get('geometry') or []
    return [[(q['lon'],q['lat']) for q in g]] if len(g)>=4 else []
  out=[]
  for m in e.get('members',[]):
    if m.get('role')=='outer' and m.get('geometry'): out.append([(q['lon'],q['lat']) for q in m['geometry']])
  return out
def poly_local(r):
  p=Polygon([xy(x,y) for x,y in r])
  return p if p.is_valid else p.buffer(0)
bl=[];pt=[]
for e in osm:
  t=e['tags']
  for r in rings(e):
    if len(r)<4: continue
    p=poly_local(r)
    if p.is_empty or p.geom_type!='Polygon' or p.area<4: continue
    rec=dict(p=p,h=hv(t,'height'),mh=hv(t,'min_height'),roof=t.get('roof:shape',''),name=t.get('name',''),id=e['id'])
    (pt if 'building:part' in t else bl).append(rec)
print('osm bldgs',len(bl),'parts',len(pt))
# SF dataset footprints
raw=json.load(open('bldg.json'))
sf=[]
for f in raw:
  try: h=float(f.get('hgt_median_m') or 0)
  except: continue
  if h<2.5: continue
  try: g=shape(f['shape'])
  except Exception: continue
  for pg in (list(g.geoms) if g.geom_type=='MultiPolygon' else [g]):
    p=Polygon([xy(x,y) for x,y in pg.exterior.coords])
    if not p.is_valid: p=p.buffer(0)
    if p.is_empty or p.geom_type!='Polygon' or p.area<20: continue
    sf.append((p,h))
tree=STRtree([p.representative_point() for p,_ in sf])
drop=set()
blpoly=[b['p'] for b in bl]
for b in bl:
  for i in tree.query(b['p'].buffer(1)):
    if b['p'].buffer(1).contains(sf[int(i)][0].representative_point()): drop.add(int(i))
# parts: assign to parent buildings; standalone parts kept if not already represented
btree=STRtree(blpoly)
tall=[]
used=set()
for k,b in enumerate(bl):
  inside=[q for q in pt if b['p'].buffer(2).contains(q['p'].representative_point())]
  for q in inside: used.add(id(q))
  if inside: tall.extend(inside)
  else: tall.append(b)
sftree=STRtree([p for p,_ in sf])
for q in pt:
  if id(q) in used: continue
  rp=q['p'].representative_point()
  hit=[int(i) for i in sftree.query(rp) if sf[int(i)][0].contains(rp) and int(i) not in drop]
  if hit and q['mh']==0 and q['h']<80: continue
  for i in hit: drop.add(i)
  tall.append(q)
print('dropped sf',len(drop),'tall entries',len(tall))
def ring_xy(p,tol):
  p=p.simplify(tol)
  if p.is_empty or p.geom_type!='Polygon': return None
  ext=p.exterior
  c=list(ext.coords)[:-1]
  if not ext.is_ccw: c=c[::-1]
  return c if len(c)>=3 else None
def enc(polys):
  cnt=[];V=[];H=[];B=[]
  for p,h,base in polys:
    c=ring_xy(p,0.9 if p.area<2000 else 0.5)
    if not c: continue
    if len(c)>255:
      c=ring_xy(p,2.0)
      if not c or len(c)>255: continue
    q=np.round(np.array(c)*2).astype(np.int32)
    d=np.diff(np.vstack([q[:1]*0+0,q]),axis=0) if False else np.vstack([q[:1],np.diff(q,axis=0)])
    cnt.append(len(c)); V.append(d); H.append(h); B.append(base)
  V=np.vstack(V)
  return cnt,V,H,B
def base_of(p): return min(hat(x,z) for x,z in p.exterior.coords)
main=[(p,h,base_of(p)) for i,(p,h) in enumerate(sf) if i not in drop]
cnt,V,BH,B=enc(main)
print('main',len(cnt),'verts',len(V),'delta range',V[1:].min(),V.max())
def pack(b): return base64.b64encode(gzip.compress(b,9)).decode()
def planes(a16):  # split int16 into byte planes for better gzip
  b=a16.astype('<i2').view(np.uint8).reshape(-1,2); return np.concatenate([b[:,0],b[:,1]]).tobytes()
out={'meta':dict(W=W,E=E,S=S,N=N,lat0=LAT0,lon0=LON0,mx=MX,my=MY,cell=CELL,nx=NX,nz=NZ,x0=X0,z0=Z0)}
out['dem']=pack(planes(Hq.ravel()))
out['bc']=pack(np.array(cnt,np.uint8).tobytes())
out['bv']=pack(planes(V.ravel()))
out['bh']=pack(planes(np.round(np.array(BH)*4).astype(np.int16)))
out['bb']=pack(planes(np.round(np.array(B)*4).astype(np.int16)))
T=[]
for q in tall:
  c=ring_xy(q['p'],0.3)
  if not c: continue
  base=base_of(q['p'])
  taper=0.04 if q['roof'] in ('pyramidal',) and q['h']>100 else 1
  T.append(dict(v=[round(v,1) for xy_ in c for v in xy_],h=q['h'],m=q['mh'],b=round(base,1),t=taper,n=q['name']))
out['tall']=T
# roads
from shapely.geometry import LineString
rd=json.load(open('roads.json'))
rc=[];rk=[];rv=[]
K={'motorway':0,'trunk':1,'primary':2,'secondary':3}
for e in rd['elements']:
  g=e.get('geometry')
  if not g or e['tags'].get('bridge') or e['tags'].get('tunnel'): continue
  l=LineString([xy(q['lon'],q['lat']) for q in g]).simplify(3)
  q=np.round(np.array(l.coords)*2).astype(np.int32)
  if len(q)<2: continue
  rc.append(len(q)); rk.append(K[e['tags']['highway']]); rv.append(np.vstack([q[:1],np.diff(q,axis=0)]))
out['rc']=pack(np.array(rc,np.uint16).tobytes()); out['rk']=pack(np.array(rk,np.uint8).tobytes())
out['rv']=pack(planes(np.vstack(rv).ravel()))
# bridges & landmarks in local coords
br=json.load(open('bridges2.json'))['elements']+json.load(open('bridges.json'))['elements']
deck=[]
seen=set()
for e in br:
  t=e.get('tags',{})
  if e['type']!='way' or e['id'] in seen or t.get('highway')!='motorway' or not e.get('geometry'): continue
  seen.add(e['id'])
  bn=t.get('bridge:name') or t.get('name')
  if 'Golden Gate' not in bn and 'Bay Bridge' not in bn: continue
  deck.append(dict(n='gg' if 'Golden' in bn else 'bay',v=[round(c,1) for q in e['geometry'] for c in xy(q['lon'],q['lat'])]))
out['deck']=deck
json.dump(out,open('sfdata2.json','w'),separators=(',',':'))
for k,v in out.items():
  print(k,len(v) if isinstance(v,str) else len(json.dumps(v)))
