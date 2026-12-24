import math, os, urllib.request
W,E,S,N=-122.535,-122.345,37.695,37.840
z=14
def tx(lon): return (lon+180)/360*2**z
def ty(lat): r=math.radians(lat); return (1-math.log(math.tan(r)+1/math.cos(r))/math.pi)/2*2**z
x0,x1=int(tx(W)),int(tx(E)); y0,y1=int(ty(N)),int(ty(S))
print(x0,x1,y0,y1,(x1-x0+1)*(y1-y0+1))
for x in range(x0,x1+1):
  for y in range(y0,y1+1):
    p=f"tiles/{z}_{x}_{y}.png"
    if not os.path.exists(p):
      urllib.request.urlretrieve(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",p)
