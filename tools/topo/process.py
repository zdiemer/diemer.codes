import json, math, glob, gzip, base64, struct
import numpy as np
from PIL import Image
from shapely.geometry import shape, Polygon
W,E,S,N=-122.530,-122.350,37.700,37.840
LAT0,LON0=(S+N)/2,(W+E)/2
MY=111132.9-559.8*math.cos(2*math.radians(LAT0))
MX=111412.8*math.cos(math.radians(LAT0))
def xy(lon,lat): return ((lon-LON0)*MX, -(lat-LAT0)*MY)   # x east, z south
z=14
def tx(lon): return (lon+180)/360*2**z
def ty(lat): r=np.radians(lat); return (1-np.log(np.tan(r)+1/np.cos(r))/np.pi)/2*2**z
x0,y0=2615,6329
mos=np.zeros((9*256,9*256),np.float32)
for p in glob.glob('tiles/14_*.png'):
  _,x,y=p[:-4].split('/')[-1].split('_'); x=int(x);y=int(y)
  a=np.asarray(Image.open(p).convert('RGB')).astype(np.float32)
  mos[(y-y0)*256:(y-y0+1)*256,(x-x0)*256:(x-x0+1)*256]=a[...,0]*256+a[...,1]+a[...,2]/256-32768
def dem(lon,lat):
  px=(tx(lon)-x0)*256-.5; py=(ty(lat)-y0)*256-.5
  i=np.floor(px).astype(int); j=np.floor(py).astype(int); fx=px-i; fy=py-j
  return (mos[j,i]*(1-fx)*(1-fy)+mos[j,i+1]*fx*(1-fy)+mos[j+1,i]*(1-fx)*fy+mos[j+1,i+1]*fx*fy)
CELL=24.0
X0,Z0=xy(W,N); X1,Z1=xy(E,S)
NX=int((X1-X0)/CELL)+1; NZ=int((Z1-Z0)/CELL)+1
gx=X0+np.arange(NX)*CELL; gz=Z0+np.arange(NZ)*CELL
GX,GZ=np.meshgrid(gx,gz)
lon=GX/MX+LON0; lat=-GZ/MY+LAT0
H=dem(lon,lat)
print('grid',NX,NZ,'h',H.min(),H.max())
def hat(x,zz):
  i=(x-X0)/CELL; j=(zz-Z0)/CELL; i0=int(i); j0=int(j); fx=i-i0; fy=j-j0
  i0=min(max(i0,0),NX-2); j0=min(max(j0,0),NZ-2)
  return H[j0,i0]*(1-fx)*(1-fy)+H[j0,i0+1]*fx*(1-fy)+H[j0+1,i0]*(1-fx)*fy+H[j0+1,i0+1]*fx*fy
Hq=np.clip(np.round(H*10),-32000,32000).astype('<i2')
out={'meta':dict(W=W,E=E,S=S,N=N,lat0=LAT0,lon0=LON0,mx=MX,my=MY,cell=CELL,nx=NX,nz=NZ,x0=X0,z0=Z0)}
def pack(b): return base64.b64encode(gzip.compress(b,9)).decode()
out['dem']=pack(Hq.tobytes())
# buildings
raw=json.load(open('bldg.json'))
verts=[];counts=[];heights=[];bases=[]
nb=0;tot=0
for f in raw:
  try: h=float(f.get('hgt_median_m') or 0)
  except: continue
  if h<2.5: continue
  try: g=shape(f['shape'])
  except Exception: continue
  polys=list(g.geoms) if g.geom_type=='MultiPolygon' else [g]
  for pg in polys:
    ring=[xy(x,y) for x,y in pg.exterior.coords]
    p=Polygon(ring)
    if p.area<20: continue
    p=p.simplify(0.9 if p.area<2000 else 0.6)
    if p.is_empty or p.geom_type!='Polygon': continue
    p=p.buffer(0) if not p.is_valid else p
    if p.geom_type!='Polygon': continue
    p=p.exterior
    if not p.is_ccw: p=Polygon(p.coords[::-1]).exterior  # normalize winding (CCW in x,z)
    c=list(p.coords)[:-1]
    if len(c)<3: continue
    cx=sum(q[0] for q in c)/len(c); cz=sum(q[1] for q in c)/len(c)
    base=min(hat(q[0],q[1]) for q in c)
    counts.append(len(c)); heights.append(h); bases.append(base)
    verts.extend(c); nb+=1
V=np.round(np.array(verts)*2).astype('<i2')          # 0.5 m units
print('buildings',nb,'verts',len(verts),'max h',max(heights))
out['bc']=pack(np.array(counts,'<u1' if max(counts)<256 else '<u2').tobytes()); out['bcw']=1 if max(counts)<256 else 2
out['bv']=pack(V.tobytes())
out['bh']=pack(np.round(np.array(heights)*4).astype('<u2').tobytes())   # 0.25 m
out['bb']=pack(np.round(np.array(bases)*4).astype('<i2').tobytes())
# roads
rd=json.load(open('roads.json'))
rv=[];rc=[];rk=[]
K={'motorway':0,'trunk':1,'primary':2,'secondary':3}
for e in rd['elements']:
  g=e.get('geometry')
  if not g: continue
  if e['tags'].get('bridge') or e['tags'].get('tunnel'): continue
  ls=Polygon  # unused
  pts=[xy(q['lon'],q['lat']) for q in g]
  from shapely.geometry import LineString
  l=LineString(pts).simplify(3)
  pts=list(l.coords)
  if len(pts)<2: continue
  rc.append(len(pts)); rk.append(K[e['tags']['highway']]); rv.extend(pts)
print('roads',len(rc),len(rv))
out['rc']=pack(np.array(rc,'<u2').tobytes()); out['rk']=pack(np.array(rk,'<u1').tobytes())
out['rv']=pack(np.round(np.array(rv)*2).astype('<i2').tobytes())
json.dump(out,open('sfdata.json','w'))
for k,v in out.items():
  if isinstance(v,str): print(k,len(v))
# sanity: elevations of known points
for nm,lo,la in [('Twin Peaks',-122.44759,37.75241),('Mt Davidson',-122.4533,37.73826),('Sutro base',-122.4529,37.75524),('Bay mid',-122.42,37.815),('Ocean',-122.525,37.76),('Alcatraz',-122.423,37.8267),('Hawk Hill',-122.49877,37.82855)]:
  x,zz=xy(lo,la); print(nm,round(float(hat(x,zz)),1),'xz',round(x),round(zz))
