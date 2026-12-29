// Topographic San Francisco: a WebGL2 flight over real terrain, bathymetry and ~165k LiDAR-height buildings,
// driven by scroll. Data comes from /topo/sfdata.json (built by tools/topo); no rendering library, just earcut for roofs.
// Sections in <main> are the waypoints, in order; SHOT below holds one camera per section.
import {FORCE,PREVIEW,SHOWN,setShow,holiday,fireworks,fetchQuakes,quakeText,fetchGame,fetchAlerts,fetchAir,demoCity} from './events.js';
import {moon,orbit,station,nextPass,starDirs} from './sky.js';
import {makeLocals,GONE,SPOT} from './locals.js';
import {makeWave} from './wave.js';
import {topo} from './data.js';
import earcut from 'earcut';
import {makeOcean,makeNoise,PATCH} from './ocean.js';

export async function startTopo(){

const cv=document.getElementById('gl'),loadEl=document.getElementById('load');
const gl=cv.getContext('webgl2',{antialias:true,powerPreference:'high-performance'});
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches,coarse=matchMedia('(pointer: coarse)').matches;
if(!gl||typeof DecompressionStream==='undefined'){cv.remove();loadEl.textContent='This map needs WebGL 2.';return}

// ---------- data ----------
const ISP=fetch(topo('islands.json')).then(r=>r.ok?r.json():null).catch(()=>null);   // Alcatraz, new TI towers, east-span decks (tools/topo/islands.py)
// a .gz data file: unpacked here, unless the server labelled it gzip and the browser already has (astro dev does)
const gunz=async r=>{const u=new Uint8Array(await r.arrayBuffer());return u[0]===31&&u[1]===139?new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()):u};
const RBP=fetch(topo('region-bld.gz')).then(r=>r.ok?gunz(r):null).catch(()=>null);
const RGP=fetch(topo('region.json')).then(r=>r.ok?r.json():null).catch(()=>null);   // Bay Area around the tile (tools/topo/region.py)
let regionDone;const regionReady=new Promise(r=>regionDone=r);
let R;try{R=await (await (window.sfdata||fetch(topo('sfdata.json')))).json()}catch(e){loadEl.textContent='Map data could not load.';return}
const M=R.meta,CELL=M.cell,NX=M.nx,NZ=M.nz,X0=M.x0,Z0=M.z0,X1=X0+(NX-1)*CELL,Z1=Z0+(NZ-1)*CELL;
async function unz(b64){const s=atob(b64),n=s.length,u=new Uint8Array(n);for(let i=0;i<n;i++)u[i]=s.charCodeAt(i);
  return new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())}
function i16(u){const n=u.length>>1,o=new Int16Array(n);for(let i=0;i<n;i++)o[i]=(u[i]|(u[n+i]<<8))<<16>>16;return o}
const toXZ=(lat,lon)=>[(lon-M.lon0)*M.mx,-(lat-M.lat0)*M.my];
const toLL=(x,z)=>[M.lat0-z/M.my,M.lon0+x/M.mx];

const dq=i16(await unz(R.dem));const DEM=new Float32Array(NX*NZ);for(let i=0;i<DEM.length;i++)DEM[i]=dq[i]/10;
function elev(x,z){let fi=(x-X0)/CELL,fj=(z-Z0)/CELL;fi=Math.max(0,Math.min(NX-1.001,fi));fj=Math.max(0,Math.min(NZ-1.001,fj));
  const i=fi|0,j=fj|0,a=fi-i,b=fj-j,k=j*NX+i;return DEM[k]*(1-a)*(1-b)+DEM[k+1]*a*(1-b)+DEM[k+NX]*(1-a)*b+DEM[k+NX+1]*a*b}
// outside the 24 m city tile, heights come from the 120 m region grid once it has loaded
let RG=null;
const inTile=(x,z)=>x>=X0&&x<=X1&&z>=Z0&&z<=Z1;
function elevR(x,z){const g=RG;let fi=(x-g.x0)/g.cell,fj=(z-g.z0)/g.cell;if(fi<0||fj<0||fi>g.nx-1.001||fj>g.nz-1.001)return 0;
  const i=fi|0,j=fj|0,a=fi-i,b=fj-j,k=j*g.nx+i,D=g.D;return D[k]*(1-a)*(1-b)+D[k+1]*a*(1-b)+D[k+g.nx]*(1-a)*b+D[k+g.nx+1]*a*b}
const elevA=(x,z)=>inTile(x,z)||!RG?elev(x,z):elevR(x,z);
const land=(x,z)=>Math.max(0,elevA(x,z));

// ---------- GL helpers ----------
function sh(t,s){const x=gl.createShader(t);gl.shaderSource(x,s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))console.error(gl.getShaderInfoLog(x));return x}
function prog(v,f,names){const p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,v));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,f));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))console.error(gl.getProgramInfoLog(p));const U={};names.forEach(n=>U[n]=gl.getUniformLocation(p,n));const nz=gl.getUniformLocation(p,'nz');if(nz){gl.useProgram(p);gl.uniform1i(nz,3)}return{p,U}}
makeNoise(gl,3);   // unit 3, for good
const COMMON=`uniform sampler2D nz;uniform mat4 PV;uniform vec3 cam;uniform vec3 bg;uniform vec2 fogR;uniform vec4 bnd;uniform vec4 hit;uniform vec4 clk;uniform vec4 foc;uniform float tim;uniform vec3 sunD;uniform vec4 lt,wx,mn;uniform vec3 dr;   // mn = where the moon is, and how much light it gives
vec3 sunL(){return normalize(vec3(sunD.x,max(sunD.y,.12),sunD.z));}
float dayF(){return lt.x;}
float nightF(){return lt.y;}
vec3 sunC(){return mix(vec3(1.),vec3(1.,.68,.45),lt.z)*lt.w;}
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1.,0.)),u.x),mix(h21(i+vec2(0.,1.)),h21(i+1.),u.x),u.y);}
float sn(vec2 q){return clamp((texture(nz,q*.25).r-.5)*1.7+.5,0.,1.);}   // smooth noise at vnoise's scale and range, without its square cells
float csh(vec2 p){if(wx.x<.03||dr.z<=0.)return 1.;vec2 q=p+dr.xy*1.5;   // cloud shadows, drifting with the wind, as many as the sky is covered
  float n=(texture(nz,q*.00007).r-.5)*1.1+(texture(nz,q*.00031+.37).g-.5)*.5+.5;return 1.-.8*dr.z*smoothstep(1.02-wx.x,1.14-wx.x,n);}   // dr.z fades them in; easing the cover instead would sweep their outlines over the ground
// the data is a rectangle, but the map should not end like one: it dissolves over its outer fifth, rounded and ragged like mist
float edgeA(vec2 p){vec2 h=(bnd.zw-bnd.xy)*.5,q=abs(p-bnd.xy-h)/h;q*=q;float r=sqrt(sqrt(dot(q,q)));if(r<.6)return 1.;
  r+=(texture(nz,p*.0000117).r-.5)*.34+(texture(nz,p*.00006).g-.5)*.1;return 1.-smoothstep(.74,.985,r);}
vec3 fogit(vec3 c,vec3 w){float f=smoothstep(fogR.x,fogR.y,distance(w,cam));return mix(c,bg,f*.9);}
float spot(vec2 p){float d=distance(p,hit.xy)/hit.z;return exp(-d*d)*hit.w;}
float ripple(vec2 p){if(clk.z<0.)return 0.;float r=clk.z*clk.w,d=distance(p,clk.xy);return exp(-abs(d-r)/(clk.w*.06))*exp(-clk.z*1.1);}
float focus(vec2 p){return (1.-smoothstep(foc.z*.5,foc.z,distance(p,foc.xy)))*foc.w;}
const vec3 INK=vec3(.95,.99,.98),ACC=vec3(1.,.42,.29);`;
const CLOUD=`uniform sampler2D ft;
// the weather field is a 1.5 km grid: cubic B-spline filtering, or its cells show as facets
float field(vec2 u){vec2 S=vec2(textureSize(ft,0)),x=u*S-.5,f=fract(x);x-=f;vec2 f2=f*f,f3=f2*f,w0=(1.-f)*(1.-f)*(1.-f)/6.,w1=(4.-6.*f2+3.*f3)/6.,w3=f3/6.,w2=1.-w0-w1-w3,
  a=w0+w1,b=w2+w3,p0=(x-.5+w1/a)/S,p1=(x+1.5+w3/b)/S;
  return (texture(ft,p0).r*a.x+texture(ft,vec2(p1.x,p0.y)).r*b.x)*a.y+(texture(ft,vec2(p0.x,p1.y)).r*a.x+texture(ft,p1).r*b.x)*b.y;}
float bank(vec2 w,vec2 u,float lay){float f=field(u);if(f<.02)return 0.;vec2 p=w-dr.xy;
  p+=(texture(nz,p*.00013+tim*.0002).rg-.5)*1500.+(texture(nz,p*.0009-tim*.0006).ba-.5)*190.;   // stirred, so banks curl and fray
  float n=((texture(nz,p*.0000931+lay*.13).r-.5)*.62+(texture(nz,p*.00047+lay*.29).g-.5)*.4+(texture(nz,p*.0031+lay*.41).b-.5)*.2+(texture(nz,p*.017).a-.5)*.08)*1.15+.5,th=1.08-f*.95;
  return smoothstep(th-.14,th+.13,n);}`;

// terrain: positions come from gl_VertexID, so the attribute is just elevation + gradient
const T=prog(`#version 300 es
in float e;in vec2 g;uniform mat4 PV;uniform ivec2 N;uniform vec2 O;uniform float C,EX;uniform sampler2D wt;uniform vec4 rb;out vec3 wp;out float el,wv;out vec3 nr;
void main(){int i=gl_VertexID%N.x,j=gl_VertexID/N.x;vec2 xz=O+vec2(float(i),float(j))*C;wv=texture(wt,(xz-rb.xy)/(rb.zw-rb.xy)).r;float y=e<0.?max(e,wv):e;
  wp=vec3(xz.x,y*EX,xz.y);el=e;nr=normalize(vec3(-g.x*EX,1.,-g.y*EX));gl_Position=PV*vec4(wp,1.);}`,
`#version 300 es
precision highp float;in vec3 wp;in float el,wv;in vec3 nr;out vec4 o;uniform vec4 hole,tw,sw,pk;uniform vec2 pd;uniform vec4 oc;uniform sampler2D ca;uniform vec4 cb,st;uniform sampler2D rt;uniform vec4 rb;uniform float rk;precision highp sampler2DArray;uniform sampler2DArray ow;${COMMON}
const vec3 PATCH=vec3(${PATCH.map(v=>v.toFixed(2)).join()});
// tidal current (m/s, + floods into the bay): along the Gate's axis in the strait, spreading out radially beyond it; tw = gate x, z, speed, axis angle
vec2 tflow(vec2 p){vec2 gp=p-tw.xy,ax=vec2(sin(tw.w),-cos(tw.w));float r=max(length(gp),1.);vec2 rad=dot(gp,ax)>0.?gp/r:-gp/r;
  return normalize(mix(ax,rad,smoothstep(1200.,5000.,r)))*tw.z*pow(clamp(2400./max(r,700.),0.,1.),.85);}
float ln(float v,float w){float f=max(fwidth(v),1e-5);return (1.-min(abs(fract(v-.5)-.5)/f/w,1.))*(1.-smoothstep(.22,.55,f));}
void main(){
  if(hole.z>hole.x&&wp.x>hole.x&&wp.x<hole.z&&wp.z>hole.y&&wp.z<hole.w)discard;
  vec3 L=sunL();float sh=clamp(dot(nr,L),0.,1.),D=dayF(),Nn=nightF();
  vec3 lc=mix(vec3(.07,.27,.31),vec3(.15,.45,.47),smoothstep(0.,260.,el))*(vec3(.62)+.6*sh*D*sunC()*csh(wp.xz))*mix(1.,.3,Nn);
  // woods: how much of the ground here is under trees (canopy.gz), darker and greener; from close by, the trees themselves stand on it
  {vec2 q=(wp.xz-cb.xy)*cb.zw;float w=el>.2&&q.x>0.&&q.y>0.&&q.x<1.&&q.y<1.?texture(ca,q).r:0.;
   w=smoothstep(.04,.85,w)*(.86+.28*sn(wp.xz*.012));vec3 gc=mix(vec3(.05,.23,.16),vec3(.1,.33,.2),smoothstep(0.,260.,el))*(vec3(.6)+.62*sh*D*sunC()*csh(wp.xz))*mix(1.,.3,Nn);lc=mix(lc,gc,clamp(w,0.,.9));}
  lc+=lc*vec3(.75,.95,1.25)*mn.w*1.5*clamp(dot(nr,mn.xyz),0.,1.);
  float d=el<0.?el-wv:el;      // height above the water as it stands now: low water uncovers the shoals; high water stops at the mapped shore (levees)
  {float wet=(1.-smoothstep(0.,.9,d))*step(0.,d),flat_=step(el,0.)*step(0.,d);   // the wet band at the waterline; mudflats the tide has uncovered
   vec3 fc=vec3(.17,.29,.29)*(vec3(.68)+.4*sh*D*sunC())+sunC()*csh(wp.xz)*pow(max(dot(reflect(-sunL(),nr),normalize(cam-wp)),0.),18.)*.22*D;
   lc=mix(lc*(1.-.28*wet),fc*mix(1.,.35,Nn),flat_*.85);}
  vec3 wc=mix(vec3(.05,.2,.24),vec3(.025,.12,.16),smoothstep(0.,40.,-el))*mix(1.,.38,Nn);
  float foam=0.;
  {vec3 V=normalize(cam-wp);vec2 p=wp.xz,fl=tflow(p),wd=wx.yz;float ws=length(wd),cs=length(fl);
   // ripples carried by the current: two copies of the pattern, half a cycle apart, crossfaded so it can flow without stretching
   float P=14.,f1=fract(tim/P),f2=fract(tim/P+.5),w1=1.-abs(2.*f1-1.);
   vec2 sl=vec2(0.),q1=p-fl*f1*P-wd*f1*P*.6,q2=p-fl*f2*P-wd*f2*P*.6+vec2(37.,91.);
   float n1=mix(sn(q2*.011),sn(q1*.011),w1),n2=mix(sn(q2*.043),sn(q1*.043),w1);
   // swell off the coast (sw = travel direction, height m, period s) at its deep-water wavelength; surf where it breaks
   float om=smoothstep(tw.x+600.,tw.x-2600.,p.x),H=sw.z;
   if(om*H>.01){float k=6.2832/(1.5613*sw.w*sw.w),ph=dot(p-tw.xy,sw.xy)*k-6.2832/sw.w*tim,aa=1.-smoothstep(.25,.9,fwidth(ph)/6.2832);
     vec2 d2=vec2(sw.x*.978-sw.y*.208,sw.x*.208+sw.y*.978);float ph2=dot(p-tw.xy,d2)*k*1.37-6.2832/(sw.w*.85)*tim+1.7,
       a2=1.-smoothstep(.25,.9,fwidth(ph2)/6.2832),br=.35+1.1*sn(p*.0019+3.);   // a second, crossing train, and crests broken into sets
     sl+=(sw.xy*cos(ph)*aa+d2*cos(ph2)*a2*.6)*.05*min(H,4.)*om*br;
     float sz=smoothstep(11.,1.,-el)*step(el,0.),al=dot(p,vec2(-sw.y,sw.x)),wb=ph+(sn(p*.006)-.5)*1.7+(sn(p*.031)-.5)*.35,cr=fract(wb/6.2832+.75);   // cr: 0 at the crest, rising behind it
     float set=smoothstep(.42,.72,sn(vec2(al*.0036,floor(wb/6.2832+.75)*1.37)-vec2(0.,tim*.01)));   // which stretch of which wave is breaking
     foam+=sz*om*min(1.,H/2.)*(set*aa*(smoothstep(0.,.03,cr)*exp(-cr*13.))*1.25+.45*smoothstep(2.5,.3,-d));}
   // tide rips where the current runs hard, streaked along the flow; whitecaps in a strong wind
   {vec2 ax=vec2(sin(tw.w),-cos(tw.w)),px=vec2(-ax.y,ax.x),r1=q1-tw.xy,r2=q2-tw.xy;
    float st=mix(sn(vec2(dot(r2,ax)*.0045,dot(r2,px)*.024)),sn(vec2(dot(r1,ax)*.0045,dot(r1,px)*.024)),w1)
            *mix(sn(r2*.0011+7.),sn(r1*.0011+7.),w1);
    foam+=smoothstep(.36,.6,st)*smoothstep(.6,2.2,cs)*.45*(1.-smoothstep(.3,.9,fwidth(dot(p,px)*.024)));}
   foam+=smoothstep(.8,.93,n2)*smoothstep(6.,13.,ws)*.5;
   // wind waves: three patches of the simulated sea (ocean.js), turned to the wind (oc = its cos, sin, rms slope) and each a
   // little off it, carried by the current. lost = slope variance too fine for a pixel here, which roughens the surface instead
   vec2 dx=dFdx(p),dy=dFdy(p);float pf=max(length(dx),length(dy)),lost=.0006,big=0.;
   float gust=.62+.8*texture(nz,(p-dr.xy*.7)*.00041).r*(.6+.8*texture(nz,(p-dr.xy)*.0023).g),S=oc.z*gust*mix(.45,1.,smoothstep(0.,-3.,d));   // cat's paws; calmer in the shallows
   for(int i=0;i<3;i++){float an=float(i)*.62-.5,ca=cos(an),sa=sin(an);mat2 M=mat2(oc.x,-oc.y,oc.y,oc.x)*mat2(ca,-sa,sa,ca);   // world -> patch
     float L=PATCH[i],w=S*(i==0?.55:i==1?.65:.5);vec2 q=p-fl*f1*P,r=p-fl*f2*P,s1=textureGrad(ow,vec3(M*q/L,i),M*dx/L,M*dy/L).rg,s2=textureGrad(ow,vec3(M*r/L+.5,i),M*dx/L,M*dy/L).rg;
     vec2 v=cs>.02?mix(s2,s1,w1)/sqrt(w1*w1+(1.-w1)*(1.-w1)):s1;
     sl+=v*M*w;if(i==0)big=dot(v,vec2(-1.,0.));lost+=w*w*smoothstep(L*.004,L*.16,pf);}
   vec3 wn=normalize(vec3(-sl.x,1.,-sl.y));float nv=max(dot(wn,V),.02),sg=sqrt(lost);
   float F=.02+.98*pow(1.-nv,5.*exp(-2.69*sg))/(1.+22.7*pow(sg,1.5));
   vec3 rd=reflect(-V,wn);float up=clamp(abs(rd.y),0.,1.);
   vec3 skyc=mix(bg*1.7+vec3(.24,.3,.31)*D,bg*.8+vec3(.03,.08,.11)*D,pow(up,.45));                    // bright at the horizon, deeper overhead
   wc+=vec3(.02,.105,.105)*D*csh(p)*(.35+1.6*clamp(dot(sl,normalize(V.xz+1e-4))*-.9+.12,0.,.8))*(1.-F);   // light through the faces turned to us
   wc=mix(wc,skyc,F);
   vec3 h=normalize(L+V);float hy=dot(h,vec3(0.,1.,0.)),ndh=max(dot(h,wn),.05),t2=(1.-ndh*ndh)/(ndh*ndh),r2=lost*.5+.0012;
   wc+=sunC()*csh(p)*D*min(exp(-t2/(2.*r2))/(6.2832*r2*pow(ndh,4.))*(.02+.98*pow(1.-max(dot(h,V),0.),5.))/(4.*nv)*.55,2.2);        // sun glitter
   // the moon's road on the water, and the space station's glint: from above, the bay is where the sky can be seen
   if(mn.w>.001){vec3 mh=normalize(mn.xyz+V);float q=max(dot(mh,wn),.05),k2=(1.-q*q)/(q*q),m2=lost*.6+.0016;
     wc+=vec3(.78,.88,1.)*mn.w*(1.-exp(-1.2*exp(-k2/(2.*m2))/(6.2832*m2*pow(q,4.))*(.02+.98*pow(1.-max(dot(mh,V),0.),5.))/(4.*nv)))*.95;}
   if(st.w>.001){vec3 mh=normalize(st.xyz+V);float q=max(dot(normalize(mix(vec3(0.,1.,0.),wn,.35)),mh),.05);wc+=vec3(1.,.93,.75)*st.w*exp(-(1.-q*q)/(q*q)/.00022);}
   // foam is streaks and bubbles up close, not a flat tint
   vec2 fr=vec2(p.x*.8-p.y*.6,p.x*.6+p.y*.8);float ft=(texture(nz,p*.0063).b-.5)*.8+(texture(nz,fr*.0271+n1*.06).a-.5)*.8+(texture(nz,p.yx*.117-tim*.004).g-.5)*.5+.53;
   foam+=smoothstep(7.,14.,ws)*smoothstep(.9,2.4,big+n2)*.8*(1.-smoothstep(2.,30.,pf));
   foam*=mix(smoothstep(.4,.68,ft)*1.5,1.,smoothstep(1.5,14.,pf));
   foam+=smoothstep(1.3,.1,-d)*smoothstep(.45,.75,ft+.18*sin(tim*.8+n1*9.))*(1.-smoothstep(2.,8.,pf));      // lapping at the shore, close up
   wc=mix(wc,vec3(.86,.93,.93)*(vec3(.45)+.6*D*sunC())*mix(1.,.3,Nn),clamp(foam,0.,1.)*smoothstep(0.,-.4,d));}
  float fw=max(fwidth(el),1e-3);float lm=smoothstep(-fw,fw,d);
  vec3 c=mix(wc,lc,lm);
  float s=spot(wp.xz),r=ripple(wp.xz),fo=focus(wp.xz);
  float minor=ln(el/10.,1.),major=ln(el/50.,1.4),coast=(1.-min(abs(d)/fw/1.3,1.))*smoothstep(1e-4,1e-3,fwidth(el));
  float a=lm*(minor*(.22+.25*s+.12*fo)+major*(.55+.3*s))+(1.-lm)*ln(el/10.,1.)*.16*smoothstep(1e-5,1e-4,fwidth(el))+coast*.85;   // dead-flat seabed at a contour's own depth is not a line
  a=min(a+r*.7*(minor+major+coast*.5),1.);
  vec3 col=mix(mix(INK,vec3(.4,.66,.7),Nn),ACC,clamp(s*1.2+r,0.,1.));
  c=mix(c,col,a*(1.-.4*Nn*(1.-s)));
  if(pk.z>0.){vec2 v=wp.xz-pk.xy;float dn=dot(v,pd)+40.,ac=abs(dot(v,vec2(-pd.y,pd.x))),e=min(min(dn,80.-dn),(64.*(1.-dn/80.)-ac)*.78);   // the Pink Triangle, point downhill; about twice its size, to show
    c=mix(c,vec3(1.,.3,.62)*mix(.95,1.1,pk.w),smoothstep(0.,max(fwidth(e)*1.2,.01),e));}
  // rain as the radar has it: a veil over the ground, seen from high up; from close by there are the falling streaks
  if(rk>0.){vec2 q=wp.xz+(texture(nz,wp.xz*.00021+tim*.0004).rg-.5)*2600.;float rn=texture(rt,(q-rb.xy)/(rb.zw-rb.xy)).r*rk,u=.62+.76*texture(nz,vec2(wp.x*.00035+wp.z*.00012,wp.z*.00007)+tim*vec2(.0012,.004)).g;
    c=mix(c,mix(vec3(.2,.4,.56),vec3(.62,.8,.92),smoothstep(.1,.7,rn))*mix(1.,.42,Nn),clamp(smoothstep(.03,.5,rn)*u,0.,1.)*.74*smoothstep(2500.,14000.,distance(wp,cam)));}
  c=fogit(c,wp);o=vec4(mix(bg,c,edgeA(wp.xz)),1.);}`,
['PV','cam','bg','fogR','bnd','hit','clk','foc','tim','sunD','lt','wx','dr','mn','st','rt','rk','N','O','C','EX','hole','pk','pd','wt','rb','tw','sw','oc','ow','ca','cb']);

// buildings: Int16 x4 = x*2, z*2, base*4, height*4 (0 on the bottom ring)
// No `flat` varyings anywhere: on Apple's Metal, WebGL rewrites a copy of the index buffer for every draw that has one, which crashed iPhones.
// up = how far the roof's ground is above the base, and the roof's height (the same on every vertex of a building)
const CH0=toXZ(37.77928,-122.41923);
const B=prog(`#version 300 es
in vec4 a;in vec2 up;uniform mat4 PV;uniform float EX,grow,rig;uniform vec2 go;out vec3 wp;out float hy;out float hb;out float ht;
uniform float xs;uniform vec2 org;
void main(){vec2 xz=org+a.xy*xs;float d=floor(distance(xz,go)/160.)*160.;float g=clamp(grow*1.4-d/7000.,0.,1.);g=g*g*(3.-2.*g);
  float y=(a.z+a.w*g)*.25;hy=y;hb=a.w*g*.25;ht=up.y*g*.25;wp=vec3(xz.x,(a.z+up.x)*.25*mix(EX,1.,rig)+hb-up.x*.25,xz.y);gl_Position=PV*vec4(wp,1.);}`,
`#version 300 es
precision highp float;in vec3 wp;in float hy;in float hb;in float ht;out vec4 o;uniform float coral,fe;uniform vec4 bcol;uniform vec3 po[8];${COMMON}
// fe: 0 an ordinary day, 1 Christmas, 2 Pride, 3 Lunar New Year, 4 Halloween
vec3 flag(float i){return i<1.?vec3(.55,.16,.75):i<2.?vec3(.12,.35,1.):i<3.?vec3(.05,.72,.28):i<4.?vec3(1.,.86,.1):i<5.?vec3(1.,.48,.05):vec3(1.,.1,.12);}
void main(){
  float cat=floor(coral+.5),co=float(cat==1.),crown=float(cat==2.),su=float(cat==3.),lk=float(cat==4.);
  vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));if(dot(n,cam-wp)<0.)n=-n;
  vec3 L=sunL();float sh=clamp(dot(n,L),0.,1.),D=dayF(),Nn=nightF();float roof=step(.7,n.y);
  vec3 base=mix(vec3(.34,.62,.62),vec3(.6,.84,.81),roof);if(ht>1.9&&ht<2.2&&coral<.5)base*=.62;   // pier decks, darker than what stands on them
  vec3 c=base*(vec3(.5)+.62*sh*D*sunC()*csh(wp.xz))*mix(1.,.2,Nn);
  float f=max(fwidth(hy/10.),1e-5);float band=(1.-min(abs(fract(hy/10.-.5)-.5)/f,1.))*(1.-roof)*(1.-smoothstep(.2,.5,f));
  c=mix(c,vec3(.08,.3,.34)*mix(1.,.3,Nn),band*.45);
  if(Nn>0.){vec2 tg=normalize(vec2(-n.z,n.x)+1e-4);vec2 q=vec2(dot(wp.xz,tg)/3.2,hb/3.6),ce=floor(q),fr=fract(q);
    float seed=h21(ce+floor(n.xz*9.)*17.3);float on=step(seed,.34+.25*h21(floor(wp.xz/90.)))*step(.6,q.y);
    float win=step(.2,fr.x)*step(fr.x,.8)*step(.3,fr.y)*step(fr.y,.75);vec2 fq=fwidth(q);float far=smoothstep(.3,.9,max(fq.x,fq.y));
    vec3 wcol=mix(vec3(1.,.76,.44),vec3(.82,.9,1.),step(.86,h21(ce+3.7)));
    if(lk>0.)c=vec3(.9,.89,.84)*(vec3(.5)+.6*sh*D*sunC())*mix(1.,.5,Nn)+vec3(.26,.2,.12)*Nn*(1.-roof*.4);  // pale stone, floodlit after dark
    c+=base*vec3(.5,.7,1.)*.32*mn.w*clamp(dot(n,mn.xyz),0.,1.);
    float pw=1.;for(int i=0;i<8;i++)if(po[i].z>0.)pw=min(pw,smoothstep(po[i].z*.9,po[i].z,distance(wp.xz,po[i].xy)));   // no lights where the power is out
    c+=pw*wcol*mix(win*on,.14,far)*(1.-roof)*Nn*1.15*(1.-co)*(1.-crown)*(1.-su)*(1.-lk*.4)*step(17.,distance(wp.xz,vec2(3009.,-3593.5)));}   // no rooms in Coit Tower, so no lit windows: floodlight only
  else if(lk>0.)c=vec3(.9,.89,.84)*(vec3(.5)+.6*sh*D*sunC());
  // December: strings of coloured bulbs along the eaves of about half of the houses (ht is the roof)
  bool xm=abs(fe-1.)<.5,hw=abs(fe-4.)<.5;
  if((xm||hw)&&Nn>0.&&coral<.5&&roof<.5&&ht>3.&&ht<17.){float id=h21(vec2(floor(ht*4.+.5),dot(floor(wp.xz/45.),vec2(1.,7.))));
    if(id<.5){float px=max(fwidth(hb),1e-4),w=max(.42,px*.75),ln=1.-smoothstep(w*.6,w,abs(ht-.5-hb));vec2 tg=normalize(vec2(-n.z,n.x)+1e-4);float u=dot(wp.xz,tg)/1.5,ce=floor(u),fw=fwidth(u);
      float ps=mix(h21(vec2(ce,id*91.)),fract(id*37.),smoothstep(.25,.8,fw));
      vec3 b=ps<.22?vec3(1.,.2,.14):ps<.44?vec3(.2,.95,.36):ps<.64?vec3(1.,.72,.22):ps<.82?vec3(.3,.55,1.):vec3(1.,.4,.75);if(id<.16)b=vec3(1.,.82,.5);if(hw)b=ps<.5?vec3(1.,.42,.04):ps<.8?vec3(.62,.22,1.):vec3(.35,.95,.2);
      float bulb=mix(smoothstep(.5,.16,abs(fract(u)-.5)),.55,smoothstep(.25,.8,fw))*(.72+.28*sin(tim*1.7+ce*2.4));
      c+=b*ln*bulb*1.5*min(1.,.6/w)*Nn;}}
  vec2 cv=wp.xz-vec2(${CH0[0].toFixed(1)},${CH0[1].toFixed(1)});
  if(lk>0.&&max(abs(cv.x),abs(cv.y))<78.){   // City Hall: granite, slate-grey roofs, windows between the columns, and a lead-grey dome with gilded ribs
    float lit=.5+.6*sh*D,wall=1.-roof;vec3 li=(vec3(.62)+.55*sh*D*sunC())*mix(1.,.5,Nn);vec3 al=vec3(.9,.89,.85);
    if(hb<40.)al=mix(al,vec3(.5,.56,.58),step(.35,n.y)*step(26.6,hb));
    float w=0.;
    if(hb<24.){vec2 tg=normalize(vec2(-n.z,n.x)+1e-4);float u=dot(cv,tg)/5.2,x=abs(fract(u+.5)-.5)*5.2,fx=max(fwidth(u)*5.2,.02),fy=max(fwidth(hb),.02);
      float row=max(max(smoothstep(-fy,fy,min(hb-9.5,16.2-hb)),smoothstep(-fy,fy,min(hb-17.6,22.-hb))),smoothstep(-fy,fy,min(hb-1.5,6.2-hb)));
      w=mix(smoothstep(-fx,fx,1.15-x)*row,.26,smoothstep(1.2,3.5,max(fx,fy)))*wall;}
    else if(hb>46.&&hb<56.&&length(cv)<13.5)w=.55*wall;   // the drum behind its columns
    al=mix(al,vec3(.2,.29,.33),w*.8);
    if(hb>60.){float rad=length(cv),rb=abs(sin(8.*atan(cv.y,cv.x)))/8.*rad,fr=max(fwidth(rb),.02),gd=1.-smoothstep(.34,.34+fr*1.5,rb);
      gd=max(gd,max(1.-smoothstep(.8,1.1,hb-60.),step(74.,hb)*.9));al=mix(vec3(.4,.52,.55),vec3(1.,.78,.3),clamp(gd,0.,1.));}
    c=al*li+al*vec3(.42,.34,.2)*Nn*mix(1.,.45,roof)+vec3(1.,.72,.38)*w*Nn*.55;
    if(abs(fe-2.)<.5)c=mix(c,flag(hb>40.?5.-floor(clamp((hb-40.)/50.,0.,.999)*6.):floor(clamp(dot(cv,vec2(.1599,.9871))/126.+.5,0.,.999)*6.))*(lit+.35*Nn)*(1.-w*.4),mix(.3,.8,Nn));}   // in the colours of the flag
  float s=spot(wp.xz),r=ripple(wp.xz),fo=focus(wp.xz);
  if(su>0.){vec3 sc=mod(floor(hb/(298./7.)),2.)<.5?ACC:vec3(.95,.95,.92);c=sc*(vec3(.52)+.6*sh*D*sunC())*mix(1.,.32,Nn);}
  if(crown>0.){ // Salesforce Tower crown: perforated aluminium scrim, Jim Campbell's LED piece after dark
    vec2 tg=normalize(vec2(-n.z,n.x)+1e-4);vec2 q=vec2(dot(wp.xz,tg)/2.4,hy/2.4);vec2 g=abs(fract(q)-.5)/max(fwidth(q),1e-4);
    float lat=(1.-min(min(g.x,g.y)/1.2,1.))*(1.-smoothstep(.25,.6,max(fwidth(q).x,fwidth(q).y)));
    c=mix(c*1.25+.04,INK*mix(1.,.35,Nn),lat*.45);
    float led=.35+.65*vnoise(vec2(q.x*.18+tim*.15,q.y*.25-tim*.5));
    vec3 lc=vec3(.86,.93,1.);float st=fract(hy/22.+tim*.03);
    if(xm)lc=mix(vec3(1.,.16,.12),vec3(.12,.85,.32),step(.5,st));
    else if(abs(fe-2.)<.5)lc=flag(floor(fract(hy/46.+tim*.02)*6.))*1.2;
    else if(abs(fe-3.)<.5)lc=mix(vec3(1.,.1,.06),vec3(1.,.72,.15),step(.6,st));
    else if(hw){   // the Eye, as the real tower shows every 31 October
      vec2 e=vec2(dot(wp.xz-vec2(3793.4,-2195.),tg)/19.,(hb-303.)/13.);float rr=length(e),fl=vnoise(vec2(atan(e.y,e.x)*4.,rr*5.-tim*1.4));
      lc=mix(vec3(1.,.8,.2),vec3(1.,.2,.02),clamp(rr*1.1+fl*.3-.15,0.,1.))*smoothstep(1.15,.75,rr+fl*.25)*1.7*smoothstep(.08,.17,abs(e.x)+e.y*e.y*.13);led=1.;}
    c+=lc*led*Nn*.95;}
  vec3 cc=(ACC*(.62+.5*sh*D)+roof*.08)*mix(1.,1.15,Nn);
  if(co>0.)c=(bcol.rgb*(.62+.5*sh*D*sunC())+roof*.06)*mix(1.,bcol.a,Nn);   // bridge paint; .a = how lit it is at night
  c=mix(c,cc,clamp(s*.85+r*.6+fo*.18,0.,1.));
  c=fogit(c,wp);o=vec4(mix(bg,c,edgeA(wp.xz)),1.);}`,
['PV','cam','bg','fogR','bnd','hit','clk','foc','tim','sunD','lt','wx','dr','mn','EX','rig','grow','go','coral','xs','org','bcol','fe','po']);

// lines: roads + bridge cables. vec4 = x, y(m above sea), z, alpha
const LN=prog(`#version 300 es
in vec4 a;uniform mat4 PV;uniform vec3 cam;uniform float EX,lift;out vec3 wp;out float al;
void main(){wp=vec3(a.x,a.y*EX+lift,a.z);al=a.w;gl_Position=PV*vec4(wp+(cam-wp)*.003,1.);}`,
`#version 300 es
precision highp float;in vec3 wp;in float al;out vec4 o;uniform vec3 col;uniform float am,ef,fd,bl;uniform vec3 po[8];${COMMON}
void main(){vec3 c=col;
  if(bl>0.){float Nn=nightF(),u=dot(wp.xz,vec2(.7333,.6799));  // the Bay Lights: LEDs on the west span's cables after dark, slow drifting patterns
    float tw=vnoise(vec2(u/9.-tim*1.3,wp.y/24.+tim*.2))*.7+vnoise(vec2(u/37.+tim*.4,wp.y/60.))*.6;c=mix(c,vec3(1.,.97,.9)*(.25+1.3*tw*tw),Nn);}
  if(nightF()>0.)for(int i=0;i<8;i++)if(po[i].z>0.)c*=mix(1.,.16,nightF()*(1.-smoothstep(po[i].z*.92,po[i].z,distance(wp.xz,po[i].xy))));   // street lights out with the power
  c=mix(c,ACC,clamp(spot(wp.xz)*.9,0.,1.));float dc=distance(wp,cam),f=smoothstep(fogR.x,fogR.y,dc),e=edgeA(wp.xz);
  o=vec4(c,min(1.,al*am)*(1.-f*.85)*(ef>.5?e:ef<-.5?1.-e:1.)*(fd>0.?1.-smoothstep(fd*.45,fd,dc):1.));}`,
['PV','cam','bg','fogR','bnd','hit','clk','foc','tim','sunD','lt','wx','dr','mn','EX','lift','col','am','ef','fd','bl','po']);
// points: cars, ferries, aviation lights. a = x, y(m), z, size px; c = rgba
const PT=prog(`#version 300 es
in vec4 a;in vec4 c;uniform mat4 PV;uniform vec3 cam;uniform float EX,ps;out vec4 col;out vec3 wp;
out float ne;
void main(){wp=vec3(a.x,a.y*EX,a.z);gl_Position=PV*vec4(wp+(cam-wp)*.002,1.);gl_PointSize=abs(a.w)*ps;col=c;ne=a.w<0.?1.:0.;}`,
`#version 300 es
precision highp float;in vec4 col;in vec3 wp;in float ne;out vec4 o;${COMMON}
void main(){vec2 d=gl_PointCoord*2.-1.;float r=dot(d,d);if(r>1.)discard;float f=smoothstep(fogR.x,fogR.y,distance(wp,cam));o=vec4(col.rgb,col.a*(1.-r)*(1.-f*.8)*max(ne,edgeA(wp.xz)));}`,
['PV','cam','bg','fogR','bnd','hit','clk','foc','tim','sunD','lt','wx','dr','mn','EX','ps']);
// aircraft: a low-poly airliner, instanced. p = model vertex (length 1, nose +z); ia = x, y(m), z, scale; ib = heading, pitch, roll, alpha
const PL=prog(`#version 300 es
in vec3 p;in vec4 ia;in vec4 ib;uniform mat4 PV;uniform float EX;out vec3 wp,lp;out float al;
void main(){lp=p;float h=ib.x,pi=ib.y,ro=ib.z;al=ib.w;vec3 q=p;
  q=vec3(q.x*cos(ro)+q.y*sin(ro),-q.x*sin(ro)+q.y*cos(ro),q.z);            // bank: right wing down for a right turn
  q=vec3(q.x,q.y*cos(pi)+q.z*sin(pi),-q.y*sin(pi)+q.z*cos(pi));            // pitch: nose up when climbing
  vec3 w=vec3(q.x*cos(h)+q.z*sin(h),q.y,q.x*sin(h)-q.z*cos(h));             // heading: +z to the track (x east, z south)
  wp=vec3(ia.x,ia.y*EX,ia.z)+w*ia.w;gl_Position=PV*vec4(wp,1.);}`,
`#version 300 es
precision highp float;in vec3 wp,lp;in float al;out vec4 o;uniform float ba;${COMMON}
void main(){vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));if(dot(n,cam-wp)<0.)n=-n;
  float sh=clamp(dot(n,sunL()),0.,1.),D=dayF(),Nn=nightF();
  vec3 c=mix(vec3(.95,.96,.95),abs(lp.x)>.3||lp.y>.15?vec3(1.,.78,.08):vec3(.09,.27,.82),ba)*(vec3(.42)+.68*sh*D*sunC())*mix(1.,.34,Nn)+vec3(.05,.04,.03)*Nn*step(.5,n.y);
  o=vec4(fogit(c,wp),al);}`,
['PV','cam','bg','fogR','bnd','hit','clk','foc','tim','sunD','lt','wx','dr','mn','EX','ba']);
// transit vehicles: an instanced box. p = unit box (x, z in -.5..5, y 0..1, length along +z); ia = x, y, z, heading; ib = length, width, height, alpha; ic = colour
const VH=prog(`#version 300 es
in vec4 p;in vec4 ia;in vec4 ib;in vec4 ic;in vec4 id;uniform mat4 PV;uniform float EX;out vec3 wp;out float al,fl;out vec3 cl,ca;out float pt;
void main(){float h=ia.w,pc=cos(ic.w),ps=sin(ic.w);vec3 q=p.xyz*vec3(ib.y,ib.z,ib.x);q=vec3(q.x,q.y*pc+q.z*ps,q.z*pc-q.y*ps);
  al=ib.w;cl=ic.rgb;ca=id.rgb;fl=id.w;pt=p.w;
  vec3 w=vec3(q.x*cos(h)+q.z*sin(h),q.y,q.x*sin(h)-q.z*cos(h));wp=vec3(ia.x,ia.y*EX,ia.z)+w;gl_Position=PV*vec4(wp,1.);}`,
`#version 300 es
precision highp float;in vec3 wp;in float al,fl;in vec3 cl,ca;in float pt;out vec4 o;uniform vec4 rb;uniform vec3 vl;${COMMON}
${CLOUD}
// how much cloud lies between here and the eye (vl = its base and top, and how thick a layer is). The cloud drawn later is thin enough to see the ground
// through, and dark hulls, drawn large from far off, would show through it as though they sailed on top
float veil(){if(vl.z<.01||cam.y<vl.x)return 0.;float t=1.;for(int i=0;i<4;i++){float l=float(i)/3.,y=mix(vl.x,vl.y,l);if(cam.y<=y||wp.y>=y)continue;
  vec2 q=mix(cam.xz,wp.xz,(cam.y-y)/(cam.y-wp.y));t*=1.-bank(q,(q-rb.xy)/(rb.zw-rb.xy),l)*vl.z;}return smoothstep(.02,.28,1.-t);}
// parts: 0 livery, 1 glass, 2 roof, 3 running gear, 4 accent, 5 white, 6 head lights + sign (lead car), 7 tail lights (last car), 8 shingle, 9 grey trim, 10 weathered (silvered) livery
void main(){vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));if(dot(n,cam-wp)<0.)n=-n;
  vec3 V=normalize(cam-wp),L=sunL();float sh=clamp(dot(n,L),0.,1.),D=dayF(),Nn=nightF();int k=int(pt+.5);
  if(k==6&&mod(fl,2.)<.5)k=0;if(k==7&&fl<1.5)k=0;
  vec3 b=k==2?mix(cl,vec3(.78,.8,.8),.55):k==3?vec3(.05,.055,.06):k==4?ca:k==5?vec3(.86,.88,.88):k==8?vec3(.36,.38,.34):k==9?vec3(.47,.48,.48):k==10?mix(cl,vec3(.62,.6,.56),.5):cl;
  vec3 c=b*(vec3(.5)+.6*sh*D*sunC()*csh(wp.xz))*mix(1.,.45,Nn);
  if(k==1){float F=.06+.94*pow(1.-max(dot(n,V),0.),5.);
    c=mix(vec3(.035,.06,.075),bg*1.15+.04,F*.75+.12)+sunC()*pow(max(dot(reflect(-L,n),V),0.),80.)*D*.9;
    c=mix(c,vec3(1.,.84,.58)*.85,Nn*.85);}                                   // cabins lit at night
  if(k==6)c=mix(vec3(1.,.8,.5)*.75,vec3(1.,.93,.72)*1.5,Nn);
  if(k==7)c=mix(vec3(.55,.07,.05),vec3(1.,.14,.08)*1.3,Nn);
  float vA=al*edgeA(wp.xz)*(1.-veil());if(vA<.02)discard;o=vec4(fogit(c,wp),vA);}`,
['PV','cam','bg','fogR','bnd','hit','clk','foc','tim','sunD','lt','wx','dr','mn','EX','rb','vl','ft']);
// trees: one low-poly shape, instanced, that each kind bends to its own outline. p = angle (turns), step up the outline (0-1 trunk, 2.. crown);
// ia = x, z in the tile (0..1), ground (1/4 m); ib = height (1/4 m), kind (0 broadleaf, 1 conifer, 2 palm), a random number, how far the crown can
// reach before it meets a building (1/8 m)
const TR=prog(`#version 300 es
in vec2 p;in vec2 ia;in float ig;in vec4 ib;uniform mat4 PV;uniform float EX,keep,rise;uniform vec2 org;out vec3 wp,cl;out float up;
void main(){int s=int(p.y+.5),k=int(ib.y*255.+.5);float r=ib.z,H=ib.x*63.75*(.94+.12*fract(r*7.3)),W=min(H*.44,3.3+H*.16)*(.85+.3*fract(r*13.7)),C=ib.w*31.875;vec2 o;if(k!=2)H=min(H,4.+C*4.5);   // o: out from the trunk, up it
  if(k==2){W=min(3.2,1.2+H*.16);float m=min(1.,.25*H)/H;o=s==0?vec2(.09,0.):s==1?vec2(.07,1.-m):s==2?vec2(.12,1.-1.5*m):s==3?vec2(1.,1.-1.7*m):s==4?vec2(.7,1.-.35*m):vec2(0.,1.);}
  else if(k==1){W*=.78;o=s==0?vec2(.1,0.):s==1?vec2(.1,.2):s==2?vec2(.5,.1):s==3?vec2(1.,.2):s==4?vec2(.55,.58):vec2(0.,1.);}
  else o=s==0?vec2(.09,0.):s==1?vec2(.07,.4):s==2?vec2(.55,.24):s==3?vec2(1.,.5):s==4?vec2(.72,.86):vec2(0.,1.);
  float a=6.2832*(p.x+r),q=smoothstep(0.,.25,keep-fract(r*91.7))*rise;   // thinned with distance: each tree has its turn to shrink away
  if(k==2&&s>1&&s<5)o.x*=mod(floor(p.x*6.+.5),2.)>.5?.3:1.3;   // fronds
  if(s>1&&s<5)o.x*=.86+.28*fract(r*31.+p.x*2.7);
  o.x=min(o.x*W,C);up=s<2?-1.:o.y;vec2 xz=org+ia*4000.;
  vec3 gn=k==1?vec3(.075,.27,.2):k==2?vec3(.25,.42,.25):mix(vec3(.1,.33,.23),vec3(.21,.41,.26),fract(r*5.1));cl=s<2?vec3(.24,.24,.2):gn*(.84+.32*fract(r*17.9));
  wp=vec3(xz.x+cos(a)*o.x*q,ig*.25*EX+(o.y*H-(s==0?1.5:0.))*q,xz.y+sin(a)*o.x*q);gl_Position=q<.01?vec4(2.,2.,2.,1.):PV*vec4(wp,1.);}`,
`#version 300 es
precision highp float;in vec3 wp,cl;in float up;out vec4 o;${COMMON}
void main(){vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));if(dot(n,cam-wp)<0.)n=-n;
  float sh=clamp(dot(n,sunL()),0.,1.),D=dayF(),Nn=nightF();
  vec3 c=cl*(vec3(.62)+.3*n.y+.85*sh*D*sunC()*csh(wp.xz))*mix(.72,1.06,smoothstep(0.,1.,up))*mix(1.,.3,Nn);
  c=mix(c,ACC,clamp(spot(wp.xz)*.35+ripple(wp.xz)*.5,0.,1.));
  o=vec4(mix(bg,fogit(c,wp),edgeA(wp.xz)),1.);}`,
['PV','cam','bg','fogR','bnd','hit','clk','foc','tim','sunD','lt','wx','dr','mn','EX','keep','rise','org']);
// bike share signs: a badge that keeps its size on screen, standing over its dock on a thin post. a = x, ground, z, how full (0-1)
const BS=prog(`#version 300 es
in vec4 a;uniform mat4 PV;uniform vec3 cam;uniform float EX,px,far;out float al,fu;out vec3 wp;
void main(){wp=vec3(a.x,a.y*EX+11.,a.z);float d=distance(wp,cam);al=1.-smoothstep(far*.55,far,d);fu=a.w;gl_Position=PV*vec4(wp+(cam-wp)*mix(.85,min(.4,45./d),smoothstep(300.,900.,d)),1.);   // brought toward the eye, or the roofs next to it would cut it in half; close in, nothing hides it
  gl_PointSize=px*mix(1.,.62,smoothstep(far*.12,far*.8,d));}`,
`#version 300 es
precision highp float;in float al,fu;in vec3 wp;out vec4 o;uniform sampler2D ic;${COMMON}
void main(){vec4 t=texture(ic,gl_PointCoord);if(t.a*al<.02)discard;float f=smoothstep(fogR.x,fogR.y,distance(wp,cam));o=vec4(t.rgb/max(t.a,.01)*mix(1.,.82,nightF()),t.a*al*(1.-f*.8)*(fu>0.?1.:.45));}`,
['PV','cam','bg','fogR','bnd','hit','clk','foc','tim','sunD','lt','wx','dr','mn','EX','px','far','ic']);
// fog: camera-facing soft puffs, instanced. a = x, y, z, size; b = alpha, seed
const FG=prog(`#version 300 es
in vec2 q;in vec4 a;in vec3 b;uniform mat4 PV;uniform vec3 cR,cU;uniform float EX;out vec2 uv;out float al,sd,gy;out vec3 wp;
void main(){uv=q;al=b.x;sd=b.y;gy=b.z*EX;vec3 c=vec3(a.x,a.y*EX,a.z);wp=c+(cR*q.x+cU*q.y*.34)*a.w;gl_Position=PV*vec4(wp,1.);}`,
`#version 300 es
precision highp float;in vec2 uv;in float al,sd,gy;in vec3 wp;out vec4 o;uniform vec3 fcol;${COMMON}
void main(){float r=length(uv);if(r>1.)discard;vec2 q=uv*vec2(.2,.1)+sd*vec2(7.3,3.1);q+=(texture(nz,q*.6+tim*.0015).rg-.5)*.16;   // stirred, so it curls
  float n=texture(nz,q+tim*.002).b*.68+texture(nz,q*3.7-tim*.004).a*.32;
  float m=smoothstep(1.,.1,r)*smoothstep(.36,.68,n)*smoothstep(gy,gy+45.,wp.y);o=vec4(fcol,m*al*edgeA(wp.xz));}`,
['PV','cam','bg','fogR','bnd','hit','clk','foc','tim','sunD','lt','wx','dr','mn','EX','cR','cU','fcol']);

// fog deck: one sheet per layer across the region; the depth test lets hills and towers taller than the deck stand out of it
const SH=prog(`#version 300 es
in vec2 q;uniform mat4 PV;uniform vec4 rb;uniform float hy,EX;out vec3 wp;out vec2 uv;
void main(){uv=q*.5+.5;wp=vec3(mix(rb.x,rb.z,uv.x),hy*EX,mix(rb.y,rb.w,uv.y));gl_Position=PV*vec4(wp,1.);}`,
`#version 300 es
precision highp float;in vec3 wp;in vec2 uv;out vec4 o;uniform vec3 fcol;uniform float lay,la;${COMMON}
${CLOUD}
void main(){float a=bank(wp.xz,uv,lay)*la*edgeA(wp.xz);if(a<.004)discard;
  vec3 c=fcol*mix(.8,1.04,lay)+vec3(.24,.15,.07)*nightF()*(1.-lay*.5);    // brighter on top; city light glowing up through it at night
  o=vec4(fogit(c,wp),a);}`,
['PV','cam','bg','fogR','bnd','hit','clk','foc','tim','sunD','lt','wx','dr','mn','EX','rb','hy','ft','fcol','lay','la']);
// the night sky: a = direction, size px; b = brightness, kind (0 star, 1 moon, 2 space station)
const SK=prog(`#version 300 es
in vec4 a;in vec2 b;uniform mat4 PV;uniform vec3 cam,rgt,upv,sun;uniform float R,ps;out float br,kd;out vec3 sl;
void main(){gl_Position=PV*vec4(cam+a.xyz*R,1.);gl_PointSize=a.w*ps;br=b.x;kd=b.y;sl=vec3(dot(sun,rgt),dot(sun,upv),-dot(sun,a.xyz));}`,
`#version 300 es
precision highp float;in float br,kd;in vec3 sl;out vec4 o;uniform sampler2D nz;
void main(){vec2 d=vec2(gl_PointCoord.x*2.-1.,1.-gl_PointCoord.y*2.);float r=length(d);if(r>1.)discard;
  if(kd<.5){o=vec4(.88,.94,1.,br*(1.-r*r));return;}
  if(kd>1.5){o=vec4(1.,.95,.8,br*(exp(-r*r*22.)+.35*exp(-r*r*4.)*(1.-r)));return;}
  float R=.34,q=r/R;if(q<1.){vec3 n=vec3(d/R,sqrt(1.-q*q));float lit=smoothstep(-.04,.12,dot(n,sl)),mr=texture(nz,d*.32+.21).g*.6+texture(nz,d*.9).b*.4;
    o=vec4(vec3(.98,.96,.88)*mix(1.,.66,smoothstep(.45,.62,mr))*(.07+.95*lit),br*smoothstep(1.,.94,q));}
  else o=vec4(.8,.88,1.,br*.16*pow(1.-(r-R)/(1.-R),3.));}`,
['PV','cam','rgt','upv','sun','R','ps','nz']);
const shVao=gl.createVertexArray();gl.bindVertexArray(shVao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
{const l=gl.getAttribLocation(SH.p,'q');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,2,gl.FLOAT,false,0,0)}

// ---------- terrain mesh ----------
const STEP=coarse?2:1;
const tAttr=new Float32Array(NX*NZ*3);
for(let j=0;j<NZ;j++)for(let i=0;i<NX;i++){const k=j*NX+i,h=v=>Math.max(0,v);
  const l=DEM[j*NX+Math.max(0,i-STEP)],r=DEM[j*NX+Math.min(NX-1,i+STEP)],u=DEM[Math.max(0,j-STEP)*NX+i],d=DEM[Math.min(NZ-1,j+STEP)*NX+i];
  tAttr[k*3]=DEM[k];tAttr[k*3+1]=(h(r)-h(l))/(2*STEP*CELL);tAttr[k*3+2]=(h(d)-h(u))/(2*STEP*CELL)}
const tIdx=[];for(let j=0;j+STEP<NZ;j+=STEP)for(let i=0;i+STEP<NX;i+=STEP){const a=j*NX+i,b=a+STEP,c=a+STEP*NX,d=c+STEP;tIdx.push(a,c,b,b,c,d)}
const tI=new Uint32Array(tIdx);
// the same land at a quarter of the detail, for when the whole city is a thumbnail; its last row and column stay where the full mesh ends
const tFar=(()=>{const ax=n=>{const o=[],e=Math.floor((n-1)/STEP)*STEP;for(let i=0;i<e;i+=STEP*4)o.push(i);o.push(e);return o},I=ax(NX),J=ax(NZ),o=[];
  for(let j=0;j+1<J.length;j++)for(let i=0;i+1<I.length;i++){const a=J[j]*NX+I[i],b=J[j]*NX+I[i+1],c=J[j+1]*NX+I[i],d=J[j+1]*NX+I[i+1];o.push(a,c,b,b,c,d)}return new Uint32Array(o)})();
const tVao=gl.createVertexArray();gl.bindVertexArray(tVao);
gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,tAttr,gl.STATIC_DRAW);
let loc=gl.getAttribLocation(T.p,'e');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,1,gl.FLOAT,false,12,0);
loc=gl.getAttribLocation(T.p,'g');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,12,4);
gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());{const a=new Uint32Array(tI.length+tFar.length);a.set(tI);a.set(tFar,tI.length);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,a,gl.STATIC_DRAW)}

// ---------- landmarks (positions from OpenStreetMap) ----------
const GG_S=[[37.8140578,-122.477758],[37.8140348,-122.4780687]],GG_N=[[37.825546,-122.4791003],[37.825523,-122.479411]];
const YBP=[[6489,-4327],[6604,-4461]];   // Yerba Buena Tunnel's portals (OSM)
const BAYT=[[37.7908052,-122.3859886],[37.7956457,-122.3807966],[37.8008518,-122.3752397],[37.8056881,-122.3700471]],SAS=[37.8153174,-122.3584169];
const SUTRO=toXZ(37.75524,-122.4529);
const LM=[
 {n:'Golden Gate Bridge',ll:[37.8199,-122.4786],h:227,cap:'towers 227 m',r:50000,t:1,hot:'about'},
 {n:'Sutro Tower',ll:[37.75524,-122.4529],h:298,cap:'298 m',r:50000,t:1,hot:'writing'},
 {n:'Twin Peaks',ll:[37.75241,-122.44759],peak:1,r:50000,t:1,hot:'writing'},
 {n:'Salesforce Tower',ll:[37.78978,-122.39691],h:326,cap:'326 m',r:50000,t:1,hot:'projects'},
 {n:'Transamerica Pyramid',ll:[37.79517,-122.40279],h:260,cap:'260 m',t:2,hot:'projects'},
 {n:'Coit Tower',ll:[37.80238,-122.40583],h:64,cap:'Telegraph Hill',t:2,hot:'projects'},
 {n:'Ferry Building',ll:[37.79549,-122.39428],h:75,cap:'clock tower',r:50000,t:1,hot:'projects'},
 {n:'Bay Bridge',ll:[37.7983,-122.3781],h:160,cap:'west span',r:50000,t:1,hot:'projects'},
 {n:'Alcatraz',ll:[37.82673,-122.423],h:40,r:50000,t:1},
 {n:'Yerba Buena Island',ll:[37.8112,-122.36588],peak:1,t:2},
 {n:'Treasure Island',ll:[37.82376,-122.37099],t:2},
 {n:'Mount Davidson',ll:[37.73826,-122.4533],peak:1,t:2},
 {n:'Hawk Hill',ll:[37.82855,-122.49877],peak:1,t:2,hot:'about'},
 {n:'Fort Point',ll:[37.81051,-122.4771],t:2,hot:'about'},
 {n:'Palace of Fine Arts',ll:[37.80292,-122.44839],h:48,t:2},
 {n:'City Hall',ll:[37.77928,-122.41923],h:94,t:2},
 {n:'Chase Center',ll:[37.76803,-122.38772],h:38,cap:'Warriors and Valkyries',t:2},
 {n:'Oracle Park',ll:[37.77865,-122.38958],h:30,t:2},
 {n:'Golden Gate Park',ll:[37.7694,-122.48202],area:1,r:34000,t:1},
 {n:'Presidio',ll:[37.79892,-122.46618],area:1,r:34000,t:1},
 {n:'Ocean Beach',ll:[37.75616,-122.51049],area:1,r:34000,t:1},
 {n:'Lands End',ll:[37.78800,-122.50556],cap:'Coastal Trail',r:16000,t:1},
 {n:'Lake Merced',ll:[37.7197,-122.4937],area:1,t:2},
 {n:'San Francisco Bay',ll:[37.812,-122.405],area:1,t:1},
 {n:'Pacific Ocean',ll:[37.79,-122.521],area:1,t:1},
 {n:'Hunters Point Crane',ll:[M.lat0-5574/M.my,M.lon0+6930/M.mx],h:54,cap:'1947',r:7000,t:2},
 {n:'Pier 39',ll:[37.80925,-122.41015],h:14,cap:'sea lions on K-Dock',r:12000,t:1,hot:'projects'},
 {n:'SFO',ll:[37.6155,-122.3830],h:10,cap:'San Francisco Intl',t:1,off:1,hot:'contact'},
 {n:'OAK',ll:[37.7175,-122.2230],h:10,cap:'Oakland Intl',mx:60000,t:1,off:1,hot:'contact'},
 {n:'Richmond–San Rafael Bridge',ll:[37.93508,-122.44486],h:100,cap:'main channel 56 m',t:2,off:1},
 {n:'San Mateo Bridge',ll:[37.58338,-122.25164],h:52,cap:'11.3 km',t:2,off:1},
 {n:'Lombard Street',ll:[37.80210,-122.41882],h:9,cap:'the crooked block',r:9000,t:1},
 {n:'San Francisco',ll:[37.7600,-122.4400],area:1,t:1,mn:34000,pr:30},
 {n:'McLaren Park',ll:[37.7190,-122.4193],area:1,r:12000,t:1},
 // Golden Gate Park close up, and other things to come across: only while exploring
 ...[['Dutch Windmill',37.77044,-122.509406,38,'1903',5200,1],['Murphy Windmill',37.765003,-122.508697,45,'1908',5200,1],['Portals of the Past',37.770776,-122.482503,11,'a Nob Hill porch, 1906',3000,1],['Bison Paddock',37.76965,-122.49825,8,'since the 1890s',3800,1],
  ['Conservatory of Flowers',37.772615,-122.460224,23,'1879',4500,1],['de Young Museum',37.771498,-122.46872,44,'',3600,2],['Academy of Sciences',37.769827,-122.466092,14,'living roof',3400,2],['Japanese Tea Garden',37.770111,-122.4704,18,'1894',2800,2],['Temple of Music',37.769876,-122.468569,14,'the bandshell, 1900',2200,2],
  ['Blue Heron Lake',37.76870,-122.47540,42,'Strawberry Hill',3400,2],['Botanical Garden',37.767369,-122.471632,6,'',2800,2],['Hippie Hill',37.769855,-122.457878,5,'',2400,2],['McLaren Lodge',37.771859,-122.45474,14,'1896',2200,2],['Kezar Stadium',37.766888,-122.45601,10,'',2800,2],['Beach Chalet',37.7694735,-122.5102178,12,'1925',2800,2],['Spreckels Lake',37.770997,-122.493995,3,'model yachts',2400,2],
  ['Doggie Diner head',37.735461,-122.502969,15,'Sloat Boulevard',4200,1],['Seward Street Slides',37.757785,-122.43991,4,'bring cardboard',2400,1],['Sign Hill',37.66405,-122.41804,12,'since the 1920s',9000,1],['Rainbow Tunnel',37.84322,-122.48574,18,'Robin Williams Tunnel',7000,1],
  ['Mavericks',37.49149,-122.508338,22,'',12000,1],['McCovey Cove',37.7768,-122.3868,4,'',2600,2]].map(([n,a,o,h,cap,r,t])=>({n,ll:[a,o],h,cap,r,t,off:1})),
 // these come and go, and move about
 {n:'Karl the Fog',ll:[37.8199,-122.4786],h:200,cap:'rolling in',t:1,hide:1,pr:30},{n:'The wild parrots',ll:[37.8026,-122.4040],h:60,cap:'of Telegraph Hill',r:3200,t:1,off:1,hide:1,pr:10},
 {n:'This is a test',ll:[37.7694,-122.4300],h:170,cap:'Tuesday noon siren, silent since 2019',t:1,hide:1,pr:40},
 // the rest of the bay (only while exploring): r = how far off the label still shows, in metres; peaks are snapped to the
 // terrain's own summit, with the surveyed height in the caption
 ...[['Mount Tamalpais',37.92904,-122.57772,'784 m',150000,1],['Mount Diablo',37.8817,-121.91415,'1,173 m',160000,1],['Angel Island',37.86153,-122.43095,'Mt Livermore, 240 m',26000,1],
  ['San Bruno Mountain',37.68741,-122.43553,'401 m',26000,1],['Montara Mountain',37.56138,-122.47769,'579 m',34000,1],['Mission Peak',37.51255,-121.88091,'767 m',40000,1],['Grizzly Peak',37.8821,-122.2336,'535 m',22000,1],
  ['Round Top',37.85015,-122.19261,'Sibley, 537 m',20000,1],['Vollmer Peak',37.88351,-122.22182,'581 m',14000,1],['Las Trampas Peak',37.83332,-122.06454,'557 m',22000,1],['Black Mountain',37.31737,-122.1479,'857 m',34000,1],
  ['Windy Hill',37.36489,-122.2463,'585 m',22000,1],['Big Rock Ridge',38.05919,-122.60429,'575 m',26000,1],['Ring Mountain',37.90993,-122.48581,'185 m',10000,1],['San Pedro Mountain',37.99305,-122.50107,'326 m',14000,1],['Barnabe Mountain',38.02678,-122.71653,'447 m',20000,1],
 ].map(([n,a,o,cap,r,peak])=>({n,ll:[a,o],cap,r,peak,t:r>=26000?1:2,off:1})),
 ...[['Point Bonita Lighthouse',37.81556,-122.52951,12,'1855',9000],['San Quentin',37.93984,-122.48918,14,'prison since 1852',12000],['Marin County Civic Center',37.99792,-122.53096,25,'Frank Lloyd Wright',12000],
  ['The Campanile',37.87211,-122.25781,94,'UC Berkeley, 94 m',18000],['Claremont Hotel',37.85895,-122.24205,40,'1915',9000],['Oakland Temple',37.80782,-122.1991,52,'52 m',12000],['Oakland City Hall',37.80531,-122.27257,98,'98 m',8000],
  ['Oakland Coliseum',37.7516,-122.2005,30,'1966',12000],['USS Hornet',37.77275,-122.30285,30,'Alameda Point',9000],['Port of Oakland',37.7952,-122.2985,60,'35 ship-to-shore cranes',16000],
  ['Hoover Tower',37.42762,-122.16699,87,'Stanford, 87 m',18000],['Apple Park',37.33484,-122.00902,24,'Cupertino',16000],['Googleplex',37.422,-122.0841,16,'Mountain View',10000],['Hangar One',37.41275,-122.0545,60,'Moffett Field',18000],
  ['Levi’s Stadium',37.40317,-121.96983,59,'Santa Clara',14000],['SAP Center',37.33285,-121.90132,34,'San Jose',9000],['Cow Palace',37.70676,-122.4188,30,'Daly City',8000],['Taco Bell Cantina',37.597185,-122.50375,9,'on the beach, Pacifica',16000],
  ['Al Zampa Bridge',38.0605,-122.2261,125,'Carquinez Strait',22000],['Benicia–Martinez Bridge',38.0415,-122.1255,50,'2.7 km',18000],['Dumbarton Bridge',37.5068,-122.1185,32,'2.6 km',18000],
 ].map(([n,a,o,h,cap,r])=>({n,ll:[a,o],h,cap,r,t:r>=16000?1:2,off:1})),
 ...[['Oakland',37.8088,-122.2620,180000],['Berkeley',37.8680,-122.2790,60000],['San Jose',37.3362,-121.8906,200000],['Richmond',37.9358,-122.3478,60000],['Alameda',37.7652,-122.2416,20000],['Hayward',37.6688,-122.0808,60000],['Fremont',37.5483,-121.9886,150000],
  ['Walnut Creek',37.9021,-122.0619,60000],['Concord',37.9769,-122.0336,130000],['Vallejo',38.1041,-122.2566,130000],['San Rafael',37.9748,-122.5317,130000],['Sausalito',37.8590,-122.4855,12000],['Tiburon',37.8775,-122.4608,12000],['Mill Valley',37.9060,-122.5450,12000],
  ['Novato',38.1062,-122.5681,18000],['Palo Alto',37.4443,-122.1599,150000],['Redwood City',37.4863,-122.2325,20000],['San Mateo',37.5630,-122.3253,80000],['Mountain View',37.3894,-122.0832,18000],['Sunnyvale',37.3688,-122.0364,16000],['Half Moon Bay',37.4636,-122.4286,130000],['Pacifica',37.5980,-122.4995,14000],
  ['San Leandro',37.7249,-122.1561,14000],['Livermore',37.6821,-121.7681,130000],['Martinez',38.0139,-122.1339,12000],['Stinson Beach',37.9010,-122.6440,12000],['Muir Woods',37.8955,-122.5812,10000],['Lake Merritt',37.8046,-122.2564,7000],['San Pablo Bay',38.0500,-122.4200,40000],['Suisun Bay',38.0750,-122.0500,26000],['South Bay',37.5450,-122.1950,30000],
 ].map(([n,a,o,r])=>({n,ll:[a,o],r,area:1,t:1,off:1})),
];
const labEl=document.getElementById('labels');
LM.forEach(L=>{let[x,z]=toXZ(...L.ll);
  if(L.peak&&!L.off){let best=-1e9,bx=x,bz=z;for(let dz=-300;dz<=300;dz+=12)for(let dx=-300;dx<=300;dx+=12){if(dx*dx+dz*dz>90000)continue;const e=elev(x+dx,z+dz);if(e>best){best=e;bx=x+dx;bz=z+dz}}x=bx;z=bz;L.cap=Math.round(best)+' m elev'}
  L.hm=L.h;L.x=x;L.z=z;L.g=L.off?0:land(x,z);
  const d=document.createElement('div');d.className='lm'+(L.area?' area':'')+(L.t>1?' minor':'');
  d.innerHTML=L.area?`<span>${L.n}</span>`:`<i></i><span>${L.n}${L.cap?`<small>${L.cap}</small>`:''}</span>`;labEl.appendChild(d);L.el=d;L.vis=0;L.occ=0});

// ---------- roads + bridges as lines ----------
const lineV=[];   // x,y,z,alpha pairs (GL_LINES)
const LANES=[];   // traffic lanes: p = x,z,y triplets, c = cumulative metres, fixed y for bridge decks
function mkLane(pts,yf,w){const p=new Float32Array(pts.length*3),c=new Float32Array(pts.length);let L=0;
  pts.forEach((q,i)=>{if(i)L+=Math.hypot(q[0]-pts[i-1][0],q[1]-pts[i-1][1]);p[i*3]=q[0];p[i*3+1]=q[1];p[i*3+2]=yf?yf(q[0],q[1]):0;c[i]=L});
  if(L>60)LANES.push({p,c,len:L,y:!!yf,w:L*w})}
{const rc=new Uint16Array((await unz(R.rc)).buffer),rk=await unz(R.rk),rv=i16(await unz(R.rv));const AL=[.42,.34,.26,.15];
 let p=0;for(let r=0;r<rc.length;r++){const n=rc[r],al=AL[rk[r]];let x=0,z=0,px,pz;const lp=[];
  for(let k=0;k<n;k++){x+=rv[(p+k)*2]*.5;z+=rv[(p+k)*2+1]*.5;lp.push([x,z]);
    if(k){const L=Math.hypot(x-px,z-pz),s=Math.max(1,Math.ceil(L/22));for(let q=0;q<s;q++){const ax=px+(x-px)*q/s,az=pz+(z-pz)*q/s,bx=px+(x-px)*(q+1)/s,bz=pz+(z-pz)*(q+1)/s;lineV.push(ax,land(ax,az)+2,az,al,bx,land(bx,bz)+2,bz,al)}}
    px=x;pz=z}
  if(rk[r]<3)mkLane(lp,null,[1,.7,.32][rk[r]]);p+=n}}
const roadCount=lineV.length/4;
// bridge geometry (positions from OSM; deck heights approximate)
const bridgeV=[];const prisms=[];let bvW=0,eY=()=>58,EAST=null;const ISL=(await ISP)||{alc:[],bbe:[],ti:[]};  // prisms: {ring:[[x,z]..], base:[..per vertex], h, coral}
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]],add=(a,b)=>[a[0]+b[0],a[1]+b[1]],mul=(a,s)=>[a[0]*s,a[1]*s],nrm=a=>{const l=Math.hypot(a[0],a[1]);return[a[0]/l,a[1]/l]},mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
function cable(pts){for(let i=0;i+1<pts.length;i++)bridgeV.push(...pts[i],.9,...pts[i+1],.9)}
function span(A,B,yA,yB,sag,n,deckY,susp){const out=[];for(let i=0;i<=n;i++){const u=i/n,x=A[0]+(B[0]-A[0])*u,z=A[1]+(B[1]-A[1])*u,y=yA+(yB-yA)*u-sag*4*u*(1-u);out.push([x,y,z]);
  if(susp&&i>0&&i<n){bridgeV.push(x,y,z,.45,x,deckY(x,z),z,.45)}}cable(out)}
// colour groups: 1 Golden Gate (International Orange), 2 Bay Bridge west span (grey steel), 3 east span (white tower, concrete decks)
function deck(path,yf,w,th,g=1){for(let i=0;i+1<path.length;i++){const a=path[i],b=path[i+1],d=nrm(sub(b,a)),q=[-d[1]*w/2,d[0]*w/2];
  const ring=[add(a,q),sub(a,q),sub(b,q),add(b,q)];prisms.push({ring,base:ring.map(p=>yf(p[0],p[1])-th),h:th,coral:g})}}
function densify(P,step){const o=[P[0]];for(let i=1;i<P.length;i++){const a=P[i-1],b=P[i],n=Math.max(1,Math.ceil(Math.hypot(...sub(b,a))/step));for(let k=1;k<=n;k++)o.push(add(a,mul(sub(b,a),k/n)))}return o}
function line(A,B,n){const o=[];for(let i=0;i<=n;i++)o.push(add(A,mul(sub(B,A),i/n)));return o}
{ // Golden Gate: cables hang between the OSM tower legs
  const S=GG_S.map(p=>toXZ(...p)),N=GG_N.map(p=>toXZ(...p));const ax=nrm(sub(mid(...N),mid(...S)));
  const sC=mid(...S),nC=mid(...N),spanL=Math.hypot(...sub(nC,sC));
  const dY=(x,z)=>{const u=((x-sC[0])*ax[0]+(z-sC[1])*ax[1])/spanL;const b=u>0&&u<1?Math.sin(Math.PI*u)*5:0;return Math.max(land(x,z)+1,63+b)};
  for(let s=0;s<2;s++){const a=S[s],b=N[s],aA=sub(a,mul(ax,343)),bA=add(b,mul(ax,343));
    span(aA,a,dY(...aA)+1,224,10,24,dY,1);span(a,b,224,224,154,90,dY,1);span(b,bA,224,dY(...bA)+1,10,24,dY,1)}
  // the deck follows OSM's carriageways: dead straight along the tower axis, curving off it at the toll plaza and toward
  // Waldo (offsets from the south tower: metres along the axis, across it)
  const pp=[-ax[1],ax[0]],at=(a,c)=>add(add(sC,mul(ax,a)),mul(pp,c));
  const P=[[-670,60],[-630,37],[-590,20],[-550,8],[-510,3],[-463,0]].map(q=>at(...q));for(let a=-430;a<1880;a+=30)P.push(at(a,0));
  for(const q of[[1893,-.5],[1922,-4],[1951,-11],[1974,-19],[1994,-28],[2019,-42],[2043,-58]])P.push(at(...q));
  deck(P,dY,27,7);mkLane(P,(x,z)=>dY(x,z)+1.5,3)}
const bvGG=bridgeV.length/4;
{ // Bay Bridge west span: two suspension bridges sharing a centre anchorage
  const Tt=BAYT.map(p=>toXZ(...p)),ax=nrm(sub(Tt[3],Tt[0])),pp=[-ax[1],ax[0]];
  const st=toXZ(37.78558,-122.39158),en=toXZ(37.80806,-122.36726),A=mid(Tt[1],Tt[2]);
  const dY=(x,z)=>{const s=(x-st[0])*ax[0]+(z-st[1])*ax[1];const t=Math.min(1,Math.max(0,s/650));return Math.max(land(x,z)+2,(land(...st)+14)*(1-t*t*(3-2*t))+62*(t*t*(3-2*t)))};
  for(const sd of[-12,12]){const o=mul(pp,sd),T_=Tt.map(t=>add(t,o)),a0=add(sub(Tt[0],mul(ax,354)),o),a1=add(A,o),a2=add(add(Tt[3],mul(ax,354)),o);
    span(a0,T_[0],dY(...a0)+2,156,8,18,dY,1);span(T_[0],T_[1],156,156,88,50,dY,1);span(T_[1],a1,156,dY(...a1)+4,8,18,dY,1);
    span(a1,T_[2],dY(...a1)+4,156,8,18,dY,1);span(T_[2],T_[3],156,156,88,50,dY,1);span(T_[3],a2,156,dY(...a2)+2,8,18,dY,1)}
  prisms.push({ring:[[-14,-10],[14,-10],[14,10],[-14,10]].map(p=>add(A,[p[0]*ax[0]-p[1]*ax[1],p[0]*ax[1]+p[1]*ax[0]])),base:[0,0,0,0],h:66,coral:2});
  {const P=line(st,en,60);for(const q of line(en,YBP[0],4).slice(1))P.push(q);const y=(x,z)=>x>en[0]-60?Math.min(dY(x,z),64):dY(x,z);deck(P,y,30,9,2);mkLane(P,(x,z)=>y(x,z)+1.5,3)}
  // the tunnel through Yerba Buena Island: a concrete portal at each end, the hill in between
  for(const[k,q]of YBP.entries()){const d=mul(nrm(sub(YBP[1],YBP[0])),k?1:-1),n=[-d[1],d[0]],bx=(a0,a1,w0,w1,y0,y1)=>prisms.push({ring:[[a0,w0],[a1,w0],[a1,w1],[a0,w1]].map(([a,w])=>add(q,add(mul(d,a),mul(n,w)))),base:[y0,y0,y0,y0],h:y1-y0,coral:2});
    bx(-14,5,-21,-15.5,44,80);bx(-14,5,15.5,21,44,80);bx(-14,5,-21,21,74,83);bx(-14,-11,-16,16,50,75)}bvW=bridgeV.length/4;
  // east span (2013): two parallel decks off Yerba Buena (the OSM I-80 centrelines), the white self-anchored suspension span
  // (one 160 m tower, 180 m west and 385 m east of it, the single main cable looping under the west end), then the
  // concrete skyway falling 2.1 km on 160 m spans to the Oakland touchdown. Deck about 58 m up over the water.
  const sT=toXZ(...SAS),e0=toXZ(37.8143878,-122.3604463),e1=toXZ(37.8221892,-122.327757),ea=nrm(sub(e1,e0)),ep=[-ea[1],ea[0]];
  const sAx=(x,z)=>(x-sT[0])*ea[0]+(z-sT[1])*ea[1],S0=-180,S1=385,K0=S1+40;
  const decks=ISL.bbe.length?ISL.bbe.map(v=>{const o=[];for(let i=0;i<v.length;i+=2)o.push([v[i],v[i+1]]);return densify(o,40)}):[line(e0,e1,80)];
  // OSM's skyway ways start part-way across the island: lead both roadways back to the tunnel, the westbound one on top
  const YBW=[[6604,-4461],[6652,-4519],[6697,-4573],[6733,-4619],[6807,-4722],[6842,-4767],[6888,-4821],[6930,-4863],[6971,-4899]];
  if(ISL.bbe.length>1){decks[0]=densify([YBP[1],[6633,-4490],[6662,-4525],[6690,-4558]],20).concat(decks[0]);decks[1]=decks[1].concat(densify(YBW.slice().reverse(),20))}
  const upY=(x,z)=>{const u=Math.min(1,Math.max(0,(x-6800)/210));return eY(x,z)+7*(1-u*u*(3-2*u))};
  const SE=Math.max(...decks.map(P=>Math.max(sAx(...P[0]),sAx(...P[P.length-1]))));
  eY=(x,z)=>{const s=sAx(x,z);if(s<=K0)return inTile(x,z)?Math.max(land(x,z)+1,58):58;const u=Math.min(1,(s-K0)/(SE-K0)),sm=u*u*(3-2*u);return 58-55*(.55*u+.45*sm)};
  for(const[k,P]of decks.entries()){const y=k?upY:eY;deck(P,y,k?25:24,k?3:5,3);mkLane(P,(x,z)=>y(x,z)+1.5,2)}
  // the suspension span lies along its own straight stretch of roadway, 36 degrees north of east; only past it do the decks bend
  // round toward Oakland, so the average line ea is no guide here
  const ua=nrm([466.5,-336]),up=[-ua[1],ua[0]],uAx=(x,z)=>(x-sT[0])*ua[0]+(z-sT[1])*ua[1];
  EAST={sT,ua,up,S0,S1,K0,SE,decks,sAx,uAx};
  // the cable: one plane along each deck's outer edge, pulled in to the tower's saddles
  for(const P of decks){let off=0,n=0;for(const q of P){const s=uAx(...q);if(s>S0&&s<S1){off+=(q[0]-sT[0])*up[0]+(q[1]-sT[1])*up[1];n++}}if(!n)continue;off/=n;
    const sg=Math.sign(off),o=off+sg*11,A=add(add(sT,mul(ua,S0)),mul(up,o)),T=add(sT,mul(up,sg*4)),B=add(add(sT,mul(ua,S1)),mul(up,o));
    span(A,T,eY(...A)+2,158,10,24,eY,1);span(T,B,158,eY(...B)+2,24,48,eY,1)}}
const bridgeCount=bridgeV.length/4;
// paint: Golden Gate International Orange (the site accent), the west span's grey, the east span's white; .a = night lighting
const BC=[[1,.42,.29,1.15],[.6,.64,.67,.5],[.9,.91,.9,.85]];
function lanePos(L,s){let lo=0,hi=L.c.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(L.c[m]<=s)lo=m;else hi=m}
  const u=Math.min(1,Math.max(0,(s-L.c[lo])/Math.max(1e-6,L.c[hi]-L.c[lo]))),x=L.p[lo*3]+(L.p[hi*3]-L.p[lo*3])*u,z=L.p[lo*3+1]+(L.p[hi*3+1]-L.p[lo*3+1])*u;
  return[x,L.y?L.p[lo*3+2]+(L.p[hi*3+2]-L.p[lo*3+2])*u:land(x,z)+2.5,z]}
let laneW=LANES.reduce((a,l)=>a+l.w,0);const rnd=Math.random;
function pickLane(){let r=rnd()*laneW;for(const l of LANES){r-=l.w;if(r<=0)return l}return LANES[0]}
const CARS=[...Array(coarse?500:1500)].map((_,i)=>{const l=pickLane();return{l,s:rnd()*l.len,d:rnd()<.5?1:-1,v:45+rnd()*40,i,o:1}});
// Closer in, the cars gather on the streets around the view, every street and not only the main roads, at everyday speeds, and
// turn from one street into the next. WAYS: each street's rank (0 freeway .. 3 residential), points and bounding box.
let WAYS=null,near=null;
function gather(){const R=Math.max(700,Math.min(9000,camS.d*1.25)),x=camS.tx,z=camS.tz;if(near&&Math.hypot(near.x-x,near.z-z)<near.R*.2&&Math.abs(near.R-R)<near.R*.2)return;
  const B=WAYS.bb,l=[],w=[],ends=new Map(),rmax=R>5000?1:R>2600?2:3;let W=0;
  for(let i=0;i<WAYS.n;i++){if(WAYS.rk[i]>rmax||B[i*4]>x+R||B[i*4+2]<x-R||B[i*4+1]>z+R||B[i*4+3]<z-R)continue;l.push(i);W+=WAYS.len[i]*[1.6,1,.55,.16][WAYS.rk[i]];w.push(W);
    const a=WAYS.at[i]*2,b=(WAYS.at[i+1]-1)*2,V=WAYS.xz;for(const[k,d]of[[V[a]+','+V[a+1],1],[V[b]+','+V[b+1],-1]]){let e=ends.get(k);if(!e)ends.set(k,e=[]);e.push([i,d])}}
  for(const L of LANES)if(L.y&&Math.hypot(L.p[0]-x,L.p[1]-z)<R+L.len){l.push(L);W+=L.len*2.5;w.push(W)}
  near={x,z,R,l,w,W,ends,want:Math.min(CARS.length,W/55|0),L:new Map()}}
function wayLane(i){let L=near.L.get(i);if(L)return L;const a=WAYS.at[i],n=WAYS.at[i+1]-a,p=new Float32Array(n*3),c=new Float32Array(n);
  for(let k=0;k<n;k++){p[k*3]=WAYS.xz[(a+k)*2];p[k*3+1]=WAYS.xz[(a+k)*2+1];if(k)c[k]=c[k-1]+Math.hypot(p[k*3]-p[k*3-3],p[k*3+1]-p[k*3-2])}
  L={p,c,len:c[n-1],st:1,rk:WAYS.rk[i],i};near.L.set(i,L);return L}
const VEL=[27,15,12,8];
function place(c){const r=rnd()*near.W;let lo=0,hi=near.w.length-1;while(lo<hi){const m=lo+hi>>1;if(near.w[m]<r)lo=m+1;else hi=m}const q=near.l[lo];if(q==null)return;
  c.l=typeof q==='number'?wayLane(q):q;c.s=rnd()*c.l.len;c.d=c.l.rk===0||rnd()<.5?1:-1;c.v=(VEL[c.l.rk??0])*(.8+rnd()*.4);c.o=0;c.st=1}
// at the end of a street: on into another that starts there, if there is one
function turn(c){const L=c.l;if(!L.st||!near)return false;const n=L.c.length-1,k=c.d>0?n:0,e=near.ends.get(L.p[k*3]+','+L.p[k*3+1]);if(!e)return false;
  const o=e.filter(q=>q[0]!==L.i&&!(q[1]<0&&WAYS.rk[q[0]]===0));if(!o.length)return false;const q=o[rnd()*o.length|0];c.l=wayLane(q[0]);c.d=q[1];c.s=q[1]>0?0:c.l.len;c.v=VEL[c.l.rk]*(.8+rnd()*.4);return true}
const FERRY=[["Sausalito - San Francisco Pier 41",[-3310,-9558,-3309,-9541,-3301,-9522,-3286,-9506,-440,-7143,351,-6395,746,-6020,1932,-4897,2186,-4661,2276,-4549,2308,-4512,2337,-4472,2423,-4379,2425,-4374,2425,-4370,2422,-4366]],["Alcatraz - Pier 33 Alcatraz Landing",[3156,-4103,3165,-4105,3173,-4111,3187,-4130,3209,-4176,3220,-4227,3223,-4264,3221,-4302,3219,-4338,3212,-4375,3203,-4407,3182,-4454,3140,-4531,3093,-4603,3037,-4677,2878,-4856,1949,-6063,1866,-6179,1797,-6242,1732,-6282,1711,-6291,1702,-6291,1693,-6290,1690,-6289]],["Larkspur - San Francisco Ferry Building",[-6024,-19394,-6019,-19398,-6014,-19401,-6006,-19401,-5999,-19401,-5992,-19398,-5929,-19316,-5861,-19260,-5648,-19166,-5444,-19096,-5198,-18963,-5030,-18760,-4981,-18724,-4695,-18632,-4453,-18476,-4339,-18449,-4085,-18505,-3810,-18483,-3590,-18435,-3353,-18365,-2945,-18194,-2442,-17876,-1880,-17315,1933,-12521,1992,-12443,2041,-12366,2061,-12316,2075,-12265,3956,-5850,3971,-5777,3987,-5713,4534,-3958,4542,-3919,4539,-3882,4478,-3474,4464,-3421,4445,-3369,4196,-2966,4178,-2952,4155,-2950,4133,-2959,4126,-2977]],["Angel Island - San Francisco Ferry Building",[414,-10955,394,-10958,381,-10959,367,-10960,284,-10977,264,-11002,244,-11041,245,-11082,256,-11126,312,-11208,436,-11376,661,-11513,927,-11552,1256,-11525,1516,-11474,1809,-11346,2093,-11086,2421,-10747,2557,-10502,2603,-10424,3943,-5848,3952,-5741,3965,-5706,4510,-3952,4517,-3916,4516,-3882,4456,-3485,4448,-3435,4440,-3415,4179,-2980,4168,-2969,4154,-2967,4139,-2967,4126,-2977]],["Tiburon - San Francisco Ferry Building",[-1361,-11403,-1366,-11399,-1366,-11397,-1366,-11394,-1364,-11392,-1354,-11385,-1298,-11349,-1269,-11316,-1250,-11276,-1224,-11213,-961,-10106,-946,-10041,-924,-9979,-454,-8850,-390,-8697,-303,-8538,-205,-8400,-99,-8276,55,-8165,3858,-5855,3897,-5824,3931,-5789,3960,-5750,3981,-5711,4522,-3956,4529,-3919,4529,-3882,4465,-3476,4451,-3424,4426,-3378,4183,-2976,4169,-2965,4154,-2962,4138,-2964,4126,-2977]],["Sausalito - San Francisco Ferry Building",[-3310,-9558,-3302,-9542,-3288,-9528,-3268,-9518,-29,-8201,52,-8160,3855,-5851,3893,-5821,3927,-5786,3956,-5747,3976,-5709,4528,-3957,4534,-3919,4534,-3882,4472,-3474,4459,-3421,4438,-3371,4192,-2970,4175,-2956,4155,-2954,4135,-2960,4126,-2977]],["Vallejo - San Francisco Ferry Building",[15576,-36622,15560,-36623,15544,-36620,15529,-36615,15507,-36601,15480,-36567,15465,-36516,15461,-36471,15484,-36411,15546,-36319,15657,-36176,16035,-35756,16413,-35201,17204,-34087,17293,-33899,17306,-33691,17242,-33493,17108,-33332,16925,-33231,14278,-32155,10039,-31341,9373,-31070,5945,-28926,5279,-28375,-75,-21729,-253,-21396,-331,-21028,-301,-20652,-87,-20176,962,-18685,1148,-18217,2070,-12263,3950,-5849,3957,-5775,3970,-5707,4516,-3953,4523,-3918,4522,-3882,4460,-3477,4434,-3315,4403,-3210,4306,-2852,4304,-2846,4300,-2837,4298,-2833,4288,-2823,4272,-2810,4270,-2807,4269,-2804,4269,-2800]],["Richmond - San Francisco Ferry Building",[4269,-2800,4270,-2804,4272,-2807,4303,-2829,4308,-2834,4312,-2843,4484,-3473,4545,-3882,4548,-3920,4540,-3960,3992,-5716,3976,-5779,3962,-5851,2081,-12266,2072,-12318,2073,-12375,2086,-12431,3413,-14712,3492,-14867,3609,-14996,3756,-15091,3923,-15143,4097,-15151,6656,-14740,6708,-14737,6821,-14755,6921,-14806,7001,-14884,7054,-14982,7075,-15092,7091,-15431]],["San Francisco Pier 41 - San Francisco Ferry Building",[4300,-2760,4299,-2773,4301,-2785,4305,-2796,4311,-2816,4451,-3329,4455,-3348,4456,-3373,4441,-3429,4421,-3473,4204,-3909,4031,-4093,3869,-4259,3710,-4398,3571,-4510,3397,-4643,3257,-4737,3040,-4832,2762,-4876,2715,-4881,2666,-4883,2601,-4868,2541,-4846,2479,-4818,2421,-4782,2386,-4743,2362,-4703,2342,-4653,2338,-4623,2339,-4600,2342,-4560,2358,-4502,2369,-4483,2447,-4404,2452,-4398,2454,-4390,2450,-4384]],["Alameda Main Street - San Francisco Ferry Building",[4330,-2720,4333,-2731,4338,-2741,4348,-2749,4387,-2763,4423,-2770,4467,-2769,4505,-2760,4973,-2570,5043,-2551,5115,-2540,5185,-2537,5266,-2543,5345,-2556,8448,-3358,8651,-3400,8857,-3398,9029,-3362,11829,-2486,11906,-2479,12702,-2479,12736,-2471,12765,-2454,12790,-2430,12806,-2399,12814,-2344]],["Harbor Bay - San Francisco Ferry Building",[4300,-2760,4301,-2772,4304,-2784,4318,-2798,4344,-2808,4372,-2812,4397,-2811,4425,-2804,4511,-2776,4980,-2587,5277,-2465,5345,-2431,16070,3735,16078,3741]],["Oakland Jack London Square - San Francisco Ferry Building",[4330,-2720,4328,-2731,4334,-2744,4345,-2753,4385,-2769,4423,-2775,4467,-2774,4507,-2765,4975,-2576,5044,-2557,5116,-2546,5183,-2543,5264,-2550,5344,-2563,8446,-3365,8651,-3406,8858,-3404,9030,-3369,11830,-2492,11907,-2486,12702,-2486,12780,-2487,12843,-2490,12872,-2492,12987,-2503,13924,-2676,13970,-2691,14023,-2718,14053,-2726,14074,-2721]],["Alameda Seaplane - San Francisco Ferry Building",[12398,-794,12396,-787,12384,-776,12355,-768,11969,-791,11908,-781,11821,-728,11520,-480,11377,-436,11208,-429,9712,-652,5365,-2473,5108,-2625,4587,-2843,4450,-2864,4393,-2831,4359,-2828,4329,-2817,4312,-2802,4303,-2785,4300,-2773,4300,-2760]],["Treasure Island - San Francisco Ferry Building",[4126,-2977,4136,-2962,4154,-2957,4172,-2960,4188,-2973,4431,-3375,4441,-3389,5847,-5114,5858,-5126,5871,-5129,5883,-5123]]];
const BOATS=FERRY.map(([n,v],i)=>{const pts=[];for(let k=0;k<v.length;k+=2)pts.push([v[k],v[k+1]]);const before=LANES.length;mkLane(pts,()=>1.2,0);const l=LANES.pop();return{l,s:rnd()*l.len,d:i%2?1:-1,v:38+rnd()*12}});
const AVL=[[13,15.1,298],[13.1,-15.5,298],[-13.6,-.2,298],[13,15.1,232],[13.1,-15.5,232],[-13.5,-.1,232]].map(([a,b,h])=>[SUTRO[0]+a,SUTRO[1]+b,h]).concat([...GG_S.concat(GG_N).map(q=>[...toXZ(...q),227]),...BAYT.map(q=>[...toXZ(...q),160]),[...toXZ(37.78978,-122.39691),326],[...toXZ(37.79517,-122.40279),260],[...toXZ(37.78955,-122.39545),244],[...toXZ(...SAS),160]]).map(([x,z,h],i)=>({x,z,g:i>5&&i<14||i===17?0:land(x,z),h:h+2+(i>5&&i<14||i===17?land(x,z):0),i}));
// Alcatraz light: the lantern atop the 1909 tower, white, one flash every 5 s
const LH=ISL.alc.filter(t=>t.k==='light').map(t=>{const n=t.v.length/2;let x=0,z=0;for(let k=0;k<n;k++){x+=t.v[k*2]/n;z+=t.v[k*2+1]/n}return{x,z,g:land(x,z),h:t.h}});
const FLMAX=120,FLTR=45;   // live aircraft: at most 120 shown, 45 trail samples (90 s) each
// airliner mesh: fuselage and engine tubes, swept wings, tailplane, fin (unit length, nose +z, y up, x to the right wing)
const PLM=(()=>{const T=[],quad=(a,b,c,d)=>T.push(...a,...b,...c,...a,...c,...d);
  const tube=(cx,cy,R,N)=>{const ring=([z,r,y])=>[...Array(N)].map((_,k)=>{const a=k/N*Math.PI*2;return[cx+Math.cos(a)*r,cy+y+Math.sin(a)*r*.95,z]});
    for(let i=0;i+1<R.length;i++){const A=ring(R[i]),B=ring(R[i+1]);for(let k=0;k<N;k++){const k2=(k+1)%N;quad(A[k],A[k2],B[k2],B[k])}}};
  tube(0,0,[[.5,.002,-.008],[.494,.013,-.007],[.478,.025,-.006],[.45,.037,-.004],[.41,.046,-.001],[.36,.05,0],[-.2,.05,0],[-.3,.044,.006],[-.4,.029,.018],[-.47,.013,.028],[-.5,.005,.032]],14);
  for(const s of[1,-1]){
    for(const y of[.006,-.006])quad([s*.03,-.016+y,.12],[s*.47,.018+y*.3,-.15],[s*.47,.018+y*.3,-.195],[s*.03,-.016+y,-.1]);
    quad([s*.47,.018,-.15],[s*.5,.06,-.19],[s*.5,.06,-.212],[s*.47,.018,-.195]);      // wing, swept back
    quad([s*.03,.018,-.36],[s*.19,.03,-.45],[s*.19,.03,-.5],[s*.03,.018,-.47]);     // tailplane
    tube(s*.17,-.045,[[.092,.018,0],[.096,.024,0],[.08,.027,0],[.02,.027,0],[-.03,.02,0],[-.05,.011,0],[-.065,.002,0]],10)}     // engine pod
  quad([0,.04,-.3],[0,.21,-.44],[0,.21,-.5],[0,.03,-.48]);                          // fin
  return new Float32Array(T)})();
const PLN=PLM.length/3,plI=new Float32Array(FLMAX*8),plVao=gl.createVertexArray();gl.bindVertexArray(plVao);
gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,PLM,gl.STATIC_DRAW);
{let l=gl.getAttribLocation(PL.p,'p');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,3,gl.FLOAT,false,0,0)}
const plBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,plBuf);gl.bufferData(gl.ARRAY_BUFFER,plI.byteLength,gl.DYNAMIC_DRAW);
for(const[nm,off]of[['ia',0],['ib',16]]){const l=gl.getAttribLocation(PL.p,nm);gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,32,off);gl.vertexAttribDivisor(l,1)}
const PLEN={A1:10,A2:18,A3:38,A4:47,A5:66,A6:20,A7:14};   // ADS-B emitter category -> rough length in metres
// an F/A-18 for Fleet Week: slab fuselage under a pointed nose, swept wings with squared tips, twin canted fins
const JTM=(()=>{const T=[],q=(a,b,c,d)=>T.push(...a,...b,...c,...a,...c,...d),R=[[.5,.004,.004,0],[.4,.022,.022,0],[.26,.036,.045,.008],[.12,.055,.04,.004],[-.15,.065,.036,0],[-.44,.055,.032,0],[-.5,.045,.026,0]];
  const ring=([z,w,h,y])=>[[w,y],[w*.6,y+h],[-w*.6,y+h],[-w,y],[-w*.6,y-h*.7],[w*.6,y-h*.7]].map(v=>[v[0],v[1],z]);
  for(let i=0;i+1<R.length;i++){const A=ring(R[i]),B=ring(R[i+1]);for(let k=0;k<6;k++)q(A[k],A[(k+1)%6],B[(k+1)%6],B[k])}
  for(const s of[1,-1]){q([s*.03,.006,.3],[s*.09,.004,.06],[s*.09,.004,-.2],[s*.03,.006,-.2]);q([s*.06,.004,.08],[s*.35,0,-.1],[s*.35,0,-.21],[s*.06,.004,-.22]);
    q([s*.05,0,-.36],[s*.2,0,-.47],[s*.2,0,-.55],[s*.05,0,-.5]);q([s*.05,.03,-.24],[s*.1,.2,-.38],[s*.1,.2,-.46],[s*.05,.03,-.42])}
  return new Float32Array(T)})();
const jtVao=gl.createVertexArray(),jtBuf=gl.createBuffer(),jtI=new Float32Array(6*8);gl.bindVertexArray(jtVao);
gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,JTM,gl.STATIC_DRAW);{const l=gl.getAttribLocation(PL.p,'p');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,3,gl.FLOAT,false,0,0)}
gl.bindBuffer(gl.ARRAY_BUFFER,jtBuf);gl.bufferData(gl.ARRAY_BUFFER,jtI.byteLength,gl.DYNAMIC_DRAW);
for(const[nm,off]of[['ia',0],['ib',16]]){const l=gl.getAttribLocation(PL.p,nm);gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,32,off);gl.vertexAttribDivisor(l,1)}
const EVP=coarse?700:1500,NP=CARS.length*2+BOATS.length+AVL.length+LH.length+FLMAX*2+EVP,pArr=new Float32Array(NP*8);
const pVao=gl.createVertexArray();gl.bindVertexArray(pVao);const pBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,pBuf);gl.bufferData(gl.ARRAY_BUFFER,pArr.byteLength,gl.DYNAMIC_DRAW);
loc=gl.getAttribLocation(PT.p,'a');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,4,gl.FLOAT,false,32,0);
loc=gl.getAttribLocation(PT.p,'c');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,4,gl.FLOAT,false,32,16);
const WK=14,wArr=new Float32Array(Math.max(BOATS.length,110*3)*WK*8);const wVao=gl.createVertexArray();gl.bindVertexArray(wVao);const wBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,wBuf);gl.bufferData(gl.ARRAY_BUFFER,wArr.byteLength,gl.DYNAMIC_DRAW);
loc=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,4,gl.FLOAT,false,0,0);
// fog: one stream pours through the Golden Gate into the bay, a second bank drifts over the Sunset
const GGX=toXZ(37.8198,-122.4786)[0];
const FOG=[...Array(coarse?130:280)].map((_,i)=>({g:i%3===2?1:0,ph:rnd(),lat:rnd()*2-1,alt:rnd(),sz:420+rnd()*420,sd:rnd()}));
const fArr=new Float32Array(FOG.length*7);const fVao=gl.createVertexArray();gl.bindVertexArray(fVao);
gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
loc=gl.getAttribLocation(FG.p,'q');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
const fBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,fBuf);gl.bufferData(gl.ARRAY_BUFFER,fArr.byteLength,gl.DYNAMIC_DRAW);
loc=gl.getAttribLocation(FG.p,'a');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,4,gl.FLOAT,false,28,0);gl.vertexAttribDivisor(loc,1);
loc=gl.getAttribLocation(FG.p,'b');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,3,gl.FLOAT,false,28,16);gl.vertexAttribDivisor(loc,1);
const PUF=coarse?160:330,pfA=new Float32Array(PUF*7),pfVao=gl.createVertexArray(),pfBuf=gl.createBuffer();gl.bindVertexArray(pfVao);
gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
{const l=gl.getAttribLocation(FG.p,'q');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,2,gl.FLOAT,false,0,0)}
gl.bindBuffer(gl.ARRAY_BUFFER,pfBuf);gl.bufferData(gl.ARRAY_BUFFER,pfA.byteLength,gl.DYNAMIC_DRAW);
for(const[nm,n,of]of[['a',4,0],['b',3,16]]){const l=gl.getAttribLocation(FG.p,nm);gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,n,gl.FLOAT,false,28,of);gl.vertexAttribDivisor(l,1)}
function fogPos(f){if(f.g===0){const x=-8300+f.ph*11100,w=x<GGX?650+(GGX-x)/4600*550:650+(x-GGX)/6000*950;
    return[x,-5520-Math.max(0,x-GGX)*.03+f.lat*w,(x<GGX?40+f.alt*130:25+f.alt*85),sm(0,.07,f.ph)*(1-sm(.72,1,f.ph))]}
  const x=-8300+f.ph*5900;return[x,1250+f.lat*2700,30+f.alt*90,sm(0,.1,f.ph)*(1-sm(.5,1,f.ph))*.85]}
const sm=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};
let sunAt=null;   // null: the real sun and weather. The event previews put the sun at a height of their own (degrees), under a clear sky
// ---------- sky: the real sun over the city, and the weather observed around the bay ----------
// sun position (low-precision solar ephemeris, good to a fraction of a degree): elevation and azimuth (from north, clockwise), radians
function sunPos(ms){const r=Math.PI/180,d=ms/864e5-10957.5,g=(357.529+.98560028*d)*r,q=280.459+.98564736*d,
  L=(q+1.915*Math.sin(g)+.02*Math.sin(2*g))*r,e=(23.439-3.6e-7*d)*r,ra=Math.atan2(Math.cos(e)*Math.sin(L),Math.cos(L)),de=Math.asin(Math.sin(e)*Math.sin(L)),
  H=(((18.697374558+24.06570982441908*d)%24)*15+M.lon0)*r-ra,la=M.lat0*r;
  return{el:Math.asin(Math.sin(la)*Math.sin(de)+Math.cos(la)*Math.cos(de)*Math.cos(H)),az:Math.atan2(-Math.sin(H),Math.tan(de)*Math.cos(la)-Math.sin(la)*Math.cos(H))}}
const BGE=[[-16,[.02,.042,.07]],[-6,[.065,.1,.16]],[1,[.13,.2,.235]],[8,[.1,.215,.25]],[20,[.055,.227,.267]]];
const bgEl=el=>{if(el<=BGE[0][0])return BGE[0][1];for(let i=1;i<BGE.length;i++){const[a,A]=BGE[i-1],[b,B]=BGE[i];if(el<=b){const u=(el-a)/(b-a);return A.map((v,k)=>v+(B[k]-v)*u)}}return BGE[BGE.length-1][1]};
// weather: METARs from the airports around the bay, plus NOAA's visibility sensors on the bay (/wx/*, cached by nginx)
const WX={ok:0,cover:0,wu:3,wv:0,ws:3,rain:0,base:280,top:560,hz:0,sk:0,label:'',temp:null};
const RB=[...toXZ(38.14,-122.80),...toXZ(37.22,-121.72)],FTN=64,ftex=gl.createTexture(),FF=new Float32Array(FTN*FTN);let ffOk=0;
gl.bindTexture(gl.TEXTURE_2D,ftex);gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,1,1,0,gl.RED,gl.UNSIGNED_BYTE,new Uint8Array([0]));
gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
const fogAt=(x,z)=>{if(!ffOk)return 0;const u=Math.min(FTN-1.001,Math.max(0,(x-RB[0])/(RB[2]-RB[0])*FTN-.5)),v=Math.min(FTN-1.001,Math.max(0,(z-RB[1])/(RB[3]-RB[1])*FTN-.5)),
  i=u|0,j=v|0,a=u-i,b=v-j,k=j*FTN+i;return FF[k]*(1-a)*(1-b)+FF[k+1]*a*(1-b)+FF[k+FTN]*(1-a)*b+FF[k+FTN+1]*a*b};
// what is drawn follows what was observed: it fades in once the land under it has loaded, and glides from one report to the next
const SW={k:0,cover:0,rain:0,hz:0,sk:0,wu:.5,wv:0,ws:4,base:280,top:560,dx:0,dz:0,pc:0,a:0,sea:1},FNEW=new Float32Array(FTN*FTN);let ftGo=0,ftAt=0,wxT0=0,wxGo=0;
const ftUp=()=>{gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,ftex);gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,FTN,FTN,0,gl.RED,gl.UNSIGNED_BYTE,Uint8Array.from(FF,v=>Math.round(Math.min(1,v)*255)))};
// the rain radar (radar.mjs): how hard it is raining, place by place. It decides where the streaks fall and tints the ground from above
const rdTex=gl.createTexture();let RDN=0,RDB=null,rdK=0,rdAt=0;gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,rdTex);gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,1,1,0,gl.RED,gl.UNSIGNED_BYTE,new Uint8Array([0]));
for(const[k,v]of[[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);gl.activeTexture(gl.TEXTURE0);
const rainAt=(x,z)=>{if(!RDB)return 0;const i=Math.floor((x-RB[0])/(RB[2]-RB[0])*RDN),j=Math.floor((z-RB[1])/(RB[3]-RB[1])*RDN);return i<0||j<0||i>=RDN||j>=RDN?0:RDB[j*RDN+i]/255};
const radarOk=()=>RDB&&(FORCE==='radar'||Date.now()/1000-rdAt<1500);
async function pollRadar(){if(document.hidden&&RDB)return;let d=null;
  if(FORCE==='radar'){const n=96,b=new Uint8Array(n*n);for(let j=0;j<n;j++)for(let i=0;i<n;i++){const u=(i*.8+j*.6)/n*9+Math.sin(j*.13)*1.1+Math.sin(i*.21+j*.09)*.5;b[j*n+i]=255*Math.pow(Math.max(0,Math.sin(u)),2.2)*(.45+.55*Math.abs(Math.sin(i*.11-j*.17)))}d={at:Date.now()/1000,n,b}}
  else try{const r=await fetch('/radar.json');if(r.ok){d=await r.json();d.b=Uint8Array.from(atob(d.b),c=>c.charCodeAt(0))}}catch(e){}
  if(!d||d.b.length!==d.n*d.n)return;rdAt=d.at;RDN=d.n;RDB=d.b;gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,rdTex);gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,RDN,RDN,0,gl.RED,gl.UNSIGNED_BYTE,RDB);gl.activeTexture(gl.TEXTURE0)}
pollRadar();setInterval(pollRadar,300000);
function stepWx(t,dt,ready){const W=sunAt==null&&WX.ok;if(W&&!wxT0)wxT0=t;const on=W&&(ready||t-wxT0>20),e=reduce?1:1-Math.exp(-dt/1.4);
  if(SW.k<.004){SW.base=WX.base;SW.top=WX.top;SW.pc=WX.cover}else if(on)SW.pc+=(WX.cover-SW.pc)*(1-Math.exp(-dt/20));
  SW.k=reduce?+on:Math.max(0,Math.min(1,SW.k+(on?dt/3:-dt/1.2)));
  const g=on?{...WX}:{cover:0,rain:0,hz:0,sk:FORCE==='smoke'?WX.sk:0,wu:.5,wv:0,ws:4};rdK+=((on&&radarOk()?1:0)-rdK)*e;if(rdK<.002)rdK=0;
  if(on&&radarOk()&&camS){let m=0;for(const[a,b]of[[0,0],[.4,0],[-.4,0],[0,.4],[0,-.4]])m=Math.max(m,rainAt(camS.tx+a*camS.d,camS.tz+b*camS.d));g.rain=Math.min(1,m*1.5);if(FORCE==='radar')g.cover=.8}   // around here, not at the airport
  for(const q of['cover','rain','hz','sk','wu','wv','ws'])SW[q]+=(g[q]-SW[q])*e;
  if(on){SW.base+=(WX.base-SW.base)*e;SW.top+=(WX.top-SW.top)*e}
  // the wind-wave patches are turned to the wind about the map's origin, so turning them slowly would sling the whole sea around:
  // flatten it, turn, and let it rise again
  if(W){const a=Math.atan2(WX.wv,WX.wu),df=Math.abs(((a-SW.a)*180/Math.PI+540)%360-180);
    if(reduce||SW.turn){SW.sea=reduce?0:SW.sea-dt/.8;if(SW.sea<=0){SW.sea=reduce?1:0;SW.a=a;SW.turn=0}}else{if(df>15&&Math.hypot(WX.wu,WX.wv)>.5)SW.turn=1;SW.sea=Math.min(1,SW.sea+dt/1.5)}}
  SW.dx+=SW.wu*dt;SW.dz+=SW.wv*dt;
  if(ftGo&&t-ftAt>.1){const u=reduce?1:1-Math.exp(-(t-ftAt)/1.4);ftAt=t;let m=0;for(let i=0;i<FF.length;i++){const d=FNEW[i]-FF[i];m=Math.max(m,Math.abs(d));FF[i]+=d*u}if(m<.004||u===1){FF.set(FNEW);ftGo=0}ftUp()}}
const COVER={FEW:.2,SCT:.45,BKN:.75,OVC:1,VV:1};
async function pollWx(){const get=u=>fetch(u).then(r=>r.ok?r.json():null).catch(()=>null);
  const[ms,p1,p2]=await Promise.all([get('/wx/metar.json'),get('/wx/ports/9414296.json'),get('/wx/ports/9414797.json')]);
  if(!Array.isArray(ms)||!ms.length)return;
  const pts=[],by={};let hi=0,nh=0,ux=0,uz=0,nw=0,rain=0,bases=[],ground=0,haze=0;
  for(const m of ms){if(typeof m.lat!=='number')continue;const[x,z]=toXZ(m.lat,m.lon),w=m.wxString||'',vis=m.visib==null?10:parseFloat(String(m.visib))||10;
    let low=0,lb=null,up=0;for(const c of m.clouds||[]){const fr=COVER[c.cover]||0,b=c.cover==='VV'?0:c.base;if(b==null)continue;if(b<=2500){if(fr>low){low=fr;lb=b}}else up=Math.max(up,fr)}
    const fv=1-sm(.25,6,vis),stratus=low*(1-sm(1200,2600,lb??9999))*(low>=.75?1:.55);
    const f=Math.min(1,Math.max(/FG/.test(w)?1:0,fv*(/FG|BR/.test(w)||vis<3?1:.55),stratus));
    pts.push([x,z,f]);by[m.icaoId]=f;if(lb!=null&&low>=.45)bases.push(lb*.3048);if(fv>.55&&!/HZ|FU/.test(w))ground=Math.max(ground,fv);if(/HZ|FU/.test(w))haze=Math.max(haze,fv+.25);
    hi+=Math.max(up,low*.6);nh++;
    if(typeof m.wspd==='number'&&typeof m.wdir==='number'){const sp=m.wspd*.5144,a=m.wdir*Math.PI/180;ux-=Math.sin(a)*sp;uz+=Math.cos(a)*sp;nw++}   // blows toward wdir + 180
    if(/(RA|DZ|SH|TS)/.test(w))rain=Math.max(rain,/\+/.test(w)?1:/-/.test(w)?.35:.65);
    if(m.icaoId==='KSFO'&&typeof m.temp==='number')WX.temp=m.temp}
  for(const p of[p1,p2]){const v=p&&p.data&&p.data[0]&&parseFloat(p.data[0].v);if(!(v>=0))continue;const[x,z]=toXZ(+p.metadata.lat,+p.metadata.lon),f=1-sm(.3,5,v*1.15);
    pts.push([x,z,f]);by[p.metadata.id]=f}
  // no station on the city's ocean side or in the Gate, where the marine layer comes in thickest: take the foggiest coastal reading for it
  const sea=Math.max(by.KHAF||0,by.KSFO||0,by['9414296']||0);
  for(const[la,lo,k]of[[37.76,-122.512,1],[37.81,-122.478,.95],[37.818,-122.53,1],[37.62,-122.495,1],[37.75,-122.66,1],[37.52,-122.6,1],[37.95,-122.72,1],[37.86,-122.6,.9]]){const[x,z]=toXZ(la,lo);pts.push([x,z,sea*k])}
  for(let j=0;j<FTN;j++)for(let i=0;i<FTN;i++){const x=RB[0]+(i+.5)/FTN*(RB[2]-RB[0]),z=RB[1]+(j+.5)/FTN*(RB[3]-RB[1]);let sw=0,sv=0;
    for(const[px,pz,f]of pts){const w=1/((x-px)**2+(z-pz)**2+9e6);sw+=w;sv+=w*f}FNEW[j*FTN+i]=sv/sw}
  if(ffOk)ftGo=1;else{ffOk=1;FF.set(FNEW);ftUp()}
  bases.sort((a,b)=>a-b);const base=ground>.5?0:bases.length?bases[bases.length>>1]:300;
  Object.assign(WX,{ok:1,cover:Math.min(1,hi/Math.max(1,nh)),rain,base,top:base+(ground>.5?160:300),hz:Math.max(haze,ground*.8),
    wu:nw?ux/nw:3,wv:nw?uz/nw:0,ws:nw?Math.hypot(ux,uz)/nw:3});
  const city=Math.max(by.KSFO||0,by['9414296']||0,sea*.8);
  WX.label=rain?(rain<.5?'Drizzle':'Rain'):city>.75&&ground>.5?'Fog':city>.55?'Marine layer':haze>.4?'Haze':WX.cover>.8?'Overcast':WX.cover>.5?'Cloudy':WX.cover>.2?'Partly cloudy':'Clear';
  skyEl&&(skyEl.textContent=WX.label+(WX.temp!=null?` · ${Math.round(WX.temp*9/5+32)}°F`:''))}
const skyEl=document.getElementById('sky');
pollWx();setInterval(pollWx,300000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollWx()});
// ---------- water: tides, the Golden Gate current, ocean swell (NOAA CO-OPS + NDBC, via nginx /water/*) ----------
// msl: mean sea level above NAVD88 at each station (CO-OPS datums); the map's shoreline is taken as mean sea level
const TST=[['9414290',37.8063,-122.4659,.969],['9414750',37.7717,-122.3,.981],['9414523',37.5068,-122.2119,.982],['9414863',37.9283,-122.4,.996],['9415020',37.9962,-122.9767,.938]]
  .map(([id,la,lo,msl])=>({id,x:toXZ(la,lo)[0],z:toXZ(la,lo)[1],msl,pr:null,obs:null}));
const GATE=toXZ(37.8125,-122.477),WTN=32,wtex=gl.createTexture(),WF=new Float32Array(WTN*WTN);
const WA={cur:[],ax:61*Math.PI/180,sw:{h:0,t:12,dir:270},ok:0};
gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,wtex);gl.texImage2D(gl.TEXTURE_2D,0,gl.R16F,1,1,0,gl.RED,gl.FLOAT,new Float32Array([0]));
for(const[k,v]of[[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);
gl.activeTexture(gl.TEXTURE0);
const utc=s=>Date.parse(s.replace(' ','T')+':00Z');
function lerpT(a,t){if(!a||!a.length)return null;if(t<=a[0][0])return a[0][1];for(let i=1;i<a.length;i++)if(t<=a[i][0]){const[t0,v0]=a[i-1],[t1,v1]=a[i];return v0+(v1-v0)*(t-t0)/(t1-t0)}return a[a.length-1][1]}
// level at a station: the prediction, plus the surge the latest observation shows over it
function tideAt(st,t){const p=lerpT(st.pr,t);if(p==null)return null;let sg=0;if(st.obs){const po=lerpT(st.pr,st.obs[0]);if(po!=null)sg=Math.max(-.8,Math.min(.8,st.obs[1]-po))}return p+sg}
// current at the bay entrance, m/s (+ flood): eased between NOAA's predicted slacks and maxima
function curAt(t){const c=WA.cur;if(c.length<2)return 0;for(let i=1;i<c.length;i++)if(t<=c[i][0]){const[t0,v0]=c[i-1],[t1,v1]=c[i];if(t<t0)return 0;const u=(t-t0)/(t1-t0);return (v0+(v1-v0)*(1-Math.cos(Math.PI*u))/2)/100}return 0}
async function pollTides(){const get=u=>fetch(u).then(r=>r.ok?r.json():null).catch(()=>null);
  await Promise.all(TST.map(async st=>{const d=await get(`/water/tide/${st.id}.json`);if(d&&d.predictions)st.pr=d.predictions.map(q=>[utc(q.t),+q.v])}));
  const c=await get('/water/current.json'),cp=c&&c.current_predictions&&c.current_predictions.cp;
  if(cp&&cp.length){WA.cur=cp.map(q=>[utc(q.Time),+q.Velocity_Major]);if(cp[0].meanFloodDir!=null)WA.ax=cp[0].meanFloodDir*Math.PI/180}}
const CMP={N:0,NNE:22.5,NE:45,ENE:67.5,E:90,ESE:112.5,SE:135,SSE:157.5,S:180,SSW:202.5,SW:225,WSW:247.5,W:270,WNW:292.5,NW:315,NNW:337.5};
async function pollWater(){const get=u=>fetch(u).then(r=>r.ok?r.json():null).catch(()=>null);
  await Promise.all(TST.map(async st=>{const d=await get(`/water/level/${st.id}.json`),q=d&&d.data&&d.data[0];if(q&&q.v!=='')st.obs=[utc(q.t),+q.v]}));
  try{const r=await fetch('/water/swell.txt');if(r.ok){const tx=await r.text(),h=/Swell:\s*([\d.]+)\s*ft/.exec(tx),pe=/Swell:[\s\S]*?Period:\s*([\d.]+)/.exec(tx),dr=/Swell:[\s\S]*?Direction:\s*([A-Z]+)/.exec(tx);
    if(h)WA.sw={h:+h[1]*.3048,t:pe?+pe[1]:12,dir:dr&&CMP[dr[1]]!=null?CMP[dr[1]]:270}}}catch(e){}
  WA.ok=1}
const OCN=makeOcean(gl,2,coarse?64:128);let ocK=0;   // unit 2
let wtT=0;const tideEl=document.getElementById('tide');
function stepWater(now){if(now-wtT<3000)return;wtT=now;const t=Date.now(),pts=[];
  for(const st of TST){const v=tideAt(st,t);if(v!=null)pts.push([st.x,st.z,v-st.msl])}if(!pts.length)return;
  for(let j=0;j<WTN;j++)for(let i=0;i<WTN;i++){const x=RB[0]+(i+.5)/WTN*(RB[2]-RB[0]),z=RB[1]+(j+.5)/WTN*(RB[3]-RB[1]);let sw=0,sv=0;
    for(const[px,pz,v]of pts){const w=1/((x-px)**2+(z-pz)**2+4e6);sw+=w;sv+=w*v}WF[j*WTN+i]=sv/sw}
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,wtex);gl.texImage2D(gl.TEXTURE_2D,0,gl.R16F,WTN,WTN,0,gl.RED,gl.FLOAT,WF);gl.activeTexture(gl.TEXTURE0);
  const sf=TST[0],a=tideAt(sf,t),b=tideAt(sf,t+6e5);
  if(tideEl&&a!=null){const c=curAt(t),kt=Math.abs(c)*1.944;
    tideEl.textContent=`${((a-.018)*3.2808).toFixed(1)} ft ${b>a+.005?'↑':b<a-.005?'↓':'·'} · ${kt<.25?'slack':(c>0?'flood ':'ebb ')+kt.toFixed(1)+' kt'}`}}
const waterAt=(x,z)=>{if(!WA.ok)return null;const u=Math.min(WTN-1.001,Math.max(0,(x-RB[0])/(RB[2]-RB[0])*WTN-.5)),v=Math.min(WTN-1.001,Math.max(0,(z-RB[1])/(RB[3]-RB[1])*WTN-.5)),
  i=u|0,j=v|0,a=u-i,b=v-j,k=j*WTN+i;return WF[k]*(1-a)*(1-b)+WF[k+1]*a*(1-b)+WF[k+WTN]*(1-a)*b+WF[k+WTN+1]*a*b};
pollTides().then(pollWater);setInterval(pollTides,1800000);setInterval(pollWater,360000);
const SFT=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit',hourCycle:'h23'});
// rain: streaks in a box around the view, sized to the zoom so they read at any distance
const RNN=coarse?350:900,rnA=new Float32Array(RNN*8),RNS=[...Array(RNN)].map(()=>[rnd(),rnd(),rnd(),.5+rnd()*.5]);
const rnVao=gl.createVertexArray();gl.bindVertexArray(rnVao);const rnBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,rnBuf);gl.bufferData(gl.ARRAY_BUFFER,rnA.byteLength,gl.DYNAMIC_DRAW);
{const l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0)}
const BGK=[[0,[.055,.227,.267]],[.33,[.13,.2,.235]],[.6,[.065,.1,.16]],[1,[.02,.042,.07]]];
const bgAt=t=>{for(let i=0;i<BGK.length-1;i++){const[a,A]=BGK[i],[b,B]=BGK[i+1];if(t<=b){const u=(t-a)/(b-a);return A.map((v,k)=>v+(B[k]-v)*u)}}return BGK[BGK.length-1][1]};
const lineArr=new Float32Array(lineV.length+bridgeV.length);lineArr.set(lineV);lineArr.set(bridgeV,lineV.length);
const lVao=gl.createVertexArray();gl.bindVertexArray(lVao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,lineArr,gl.STATIC_DRAW);
loc=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,4,gl.FLOAT,false,0,0);

// ---------- camera ----------
// shots: target (lat,lon,height m), heading (deg, 0 = looking north), pitch below horizon, distance (m)
const SHOT=[
 {ll:[37.7765,-122.4385],y:0,hd:38,pt:32,d:13200,f:null},                                  // hero: from over the Pacific, looking NE
 {ll:[37.8199,-122.4786],y:90,hd:286,pt:13,d:3300,f:{ll:[37.8199,-122.4786],r:1500}},     // Golden Gate, from the bay side
 {ll:[37.7935,-122.3905],y:90,hd:305,pt:17,d:4300,f:{ll:[37.7935,-122.3930],r:1300},      // Bay Bridge across the foreground, Ferry Building and skyline behind
  m:{ll:[37.792,-122.393],y:90,hd:236,pt:22,d:6000}},                                        // phones: look down the bridge toward the city
 {ll:[37.7552,-122.4529],y:380,hd:250,pt:11,d:2700,f:{ll:[37.7545,-122.4515],r:900},      // Sutro Tower close, Twin Peaks below, ocean beyond
  m:{ll:[37.7542,-122.4495],y:330,hd:262,pt:13,d:3900}},
 {ll:[37.726,-122.368],y:0,hd:352,pt:58,d:44000,f:null,                                    // overview: the city with SFO and OAK, live traffic between
  m:{ll:[37.70,-122.362],y:0,hd:0,pt:66,d:88000}},
];
SHOT.forEach(s=>{s.t=toXZ(...s.ll);if(s.f)s.f.xz=toXZ(...s.f.ll)});
const SHOTM=SHOT.map(s=>{if(!s.m)return s;const o={...s,...s.m};o.t=toXZ(...o.ll);return o});
const secs=[...document.querySelectorAll('main section')],cols=[...document.querySelectorAll('main .col')],hudEl=document.querySelector('.hud'),navEl=document.querySelector('nav.top'),navA=[...document.querySelectorAll('nav.top ul a')];
const ring=document.getElementById('ring'),rl=ring.querySelector('span'),hudLL=document.getElementById('ll'),hudAlt=document.getElementById('alt'),hudHdg=document.getElementById('hdg'),exEl=document.getElementById('ex');
let EX=2,exT=2;   // vertical exaggeration of the land: 1, 2, 4 or 7. Buildings stand on it at their true height, bridges keep their true size.
// Heights handed to the shaders are multiplied by EX, so a height above the ground is divided by it first: ground + h/EX
exEl.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;exT=+b.value;exEl.querySelectorAll('button').forEach(q=>q.setAttribute('aria-pressed',String(q===b)))});
let W,Hh,asp,dpr,retro=false;function size(){dpr=retro?200/Math.min(innerWidth,innerHeight):Math.min(devicePixelRatio||1,coarse?1.5:1.75);W=innerWidth;Hh=innerHeight;cv.width=W*dpr|0;cv.height=Hh*dpr|0;gl.viewport(0,0,cv.width,cv.height);asp=W/Hh}
size();addEventListener('resize',size);
// up up down down left right left right b a: the map as a handheld would have drawn it (200 px across, four shades). Again to leave.
{const KC=['arrowup','arrowup','arrowdown','arrowdown','arrowleft','arrowright','arrowleft','arrowright','b','a'];let ki=0;
 addEventListener('keydown',e=>{const k=e.key.toLowerCase();ki=k===KC[ki]?ki+1:k===KC[0]?(ki===2?2:1):0;
   if(ki===KC.length){ki=0;retro=!retro;document.documentElement.classList.toggle('retro',retro);size()}})}
const FOV=.78;
function persp(f,a,n,fa,lx,ly){const t=1/Math.tan(f/2);return[t/a,0,0,0,0,t,0,0,-lx,-ly,(fa+n)/(n-fa),-1,0,0,2*fa*n/(n-fa),0]}
function mm(a,b){const o=new Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o}
const ms={x:0,y:0,sx:0,sy:0,on:0},cs={x:0,y:0};let azOff=0,drag=null,clk=[0,0,-1,1],clkT=-99,hit=[0,0],pres=0,cur=null;
// explore: full screen, page text hidden, camera under the visitor's control (drag pans, right/shift-drag turns and tilts,
// wheel or pinch zooms, two-finger twist turns). `free` replaces the scroll-driven shot while it is set.
let free=null,fol=null;   // fol: what the camera follows in explore mode: {p: hex} a plane, {v: key} a transit vehicle
const PTR=new Map(),xBtn=document.getElementById('explore'),xLbl=xBtn?.querySelector('span');
const clampF=()=>{free.d=Math.max(70,Math.min(105000,free.d));free.pt=Math.max(8,Math.min(88,free.pt));
  free.tx=Math.max(bnd[0]-6000,Math.min(bnd[2]+6000,free.tx));free.tz=Math.max(bnd[1]-6000,Math.min(bnd[3]+6000,free.tz))};
const folPos=()=>{if(!fol)return null;if(fol.p){const o=FL.get(fol.p);return o&&[o.dx,o.my??o.dy,o.dz]}if(fol.b){const b=SHIPS.get(fol.b);return b&&b.dx!=null?[b.dx,b.H*.3/EX,b.dz]:null}const v=TV.get(fol.v);return v&&v.cx!=null?[v.cx,v.cy+2,v.cz]:null};
function follow(f){fol=f;const q=folPos();if(!q){fol=null;return}fol.at=0;free.up=0;
  {const b=f.b&&SHIPS.get(f.b);free.d=Math.min(free.d,b?Math.max(160,Math.min(1500,b.L*4.2)):f.p?900:700);free.pt=b?Math.min(free.pt,24):f.p?Math.min(free.pt,28):Math.max(free.pt,55)}
  // the flight there: zoom, tilt and travel share one clock, and the thing clicked slides from where it was on screen to the middle
  fol.fl={u:0,o:[camS.tx-q[0],camS.ty-q[1],camS.tz-q[2]],d:camS.d,pt:camS.pt,T:Math.min(2.8,1.2+.35*Math.abs(Math.log(camS.d/free.d)))};card()}   // for a bus, looking down into its street
// letting go leaves the camera exactly where it is. What it looks at was the plane, up in the air; from here on it is the ground behind
// that, on the same line of sight, so dragging and zooming work on the ground. Where that line leaves the map first, or runs very far,
// the rest of the height is kept in free.up, and goes as the visitor zooms in.
const groundAt=(x,z,d)=>inTile(x,z)?land(x,z):land(x,z)*(1-sm(5000,16000,d));   // beyond the city, only once close in: from afar the hills passing under would heave the view
function unfollow(){if(!fol)return;fol=null;if(free){const h=camS.hd*Math.PI/180,p=camS.pt*Math.PI/180,f=[Math.sin(h)*Math.cos(p),-Math.sin(p),-Math.cos(h)*Math.cos(p)],at=e=>[camS.tx+f[0]*e,camS.ty*EX+f[1]*e,camS.tz+f[2]*e];
    const gap=e=>{const q=at(e);return q[1]-groundAt(q[0],q[2],camS.d+e)*EX};let e=0;
    for(let i=0;i<60;i++){const g=gap(e);if(g<1)break;const n=e+g/-f[1]*.8,q=at(n);if(camS.d+n>Math.min(40000,camS.d*45)||q[0]<bnd[0]||q[0]>bnd[2]||q[2]<bnd[1]||q[2]>bnd[3])break;e=n}
    const q=at(e),up=gap(e)/EX;camS.tx=q[0];camS.ty=q[1]/EX;camS.tz=q[2];camS.d+=e;Object.assign(free,{tx:q[0],ty:camS.ty,tz:q[2],d:camS.d,hd:camS.hd,pt:camS.pt,up,pd:camS.d})}
  hlN=0;card()}
// the card: what the followed thing is and where it is going
let lmk=null,WIKI=null;   // the landmark whose card is open; what the cards say (tools/topo/wiki.py)
const cardEl=document.getElementById('card'),OCC=['','Many seats','A few seats','Standing room','Packed','Full'];let hlN=0;
if(cardEl)cardEl.querySelector('button').onclick=()=>{lmk=null;fol?unfollow():card()};
fetch(topo('wiki.json')).then(r=>r.ok?r.json():null).then(d=>{WIKI=d}).catch(()=>{});
const NOTE={'Bison Paddock':['American bison have lived in Golden Gate Park since the 1890s. The herd has been all female since the 1990s, and the San Francisco Zoo’s keepers look after it.','https://www.kqed.org/news/11495697/whats-with-the-bison-in-golden-gate-park','KQED'],
  'Seward Street Slides':['Two concrete slides, opened in 1973. Kim Clark, who was 14 and lived nearby, won a competition with the design. A piece of cardboard makes them a lot faster.','https://foundsf.org/Corwin_Community_Garden_and_Seward_Mini-Park','FoundSF'],
  'Rainbow Tunnel':['The arches at the south end were painted as rainbows around 1970, an idea of Robert Halligan’s at Caltrans. The tunnel has been named for Robin Williams since 2015.','https://kqed.org/news/11629112/why-are-there-rainbows-on-the-tunnel-between-s-f-and-marin-plus-bonus-anniversary-questions','KQED'],
  'Blue Heron Lake':['Stow Lake until January 2024. Strawberry Hill rises from the middle of it, with Huntington Falls running down the side.','https://www.ktvu.com/news/san-franciscos-stow-lake-to-be-renamed-blue-heron-lake','KTVU'],
  'This is a test':['Every Tuesday at noon the city’s sirens sounded, and a voice said it was only a test. They have been silent since December 2019, except here.','https://www.kqed.org/news/11696153/7-things-to-know-about-san-franciscos-tuesday-noon-siren','KQED']};
const landmarkAt=(x,y)=>{if(!free)return null;const w=wildAt(x,y);if(w||!WIKI)return w;   // landmark cards open only while exploring the whole map
  const p=coarse?9:3;return LM.find(L=>L.vis&&L.r_&&(WIKI[L.n]||NOTE[L.n])&&x>L.r_[0]-p&&x<L.r_[2]+p&&y>L.r_[1]-p&&y<L.r_[3]+p)||null};
function openLandmark(L){if(fol)unfollow();lmk=L;card()}
// on a wide screen a landmark's or animal's card opens beside what was clicked and goes along with it as the map moves, on the side
// with room, and never off the screen or over the readouts. (On a phone it is a sheet at the bottom; what is followed keeps the corner.)
let cdS=0,cdFor=null,cdW=0,cdH=0,cdHud=0;
if(cardEl)new ResizeObserver(()=>{cdW=cardEl.offsetWidth;cdH=cardEl.offsetHeight}).observe(cardEl);
function placeCard(proj,placed){if(!lmk||!cardEl||cardEl.hidden||innerWidth<=760){if(cdFor){cdFor=null;cardEl.style.cssText=''}return}
  const L=lmk,p=proj(L.x,L.wild?L.g*EX:L.g*EX+(L.area?20:(L.hm||0)+6),L.z);
  if(cdFor!==L){cdW=cardEl.offsetWidth;cdH=cardEl.offsetHeight;cdS=0;cdHud=hudEl.getBoundingClientRect().top}
  if(p){const hw=(L.wild?36:(L.w||0)/2)+16,cy=p[1]-(L.wild?62:L.area?0:24+(L.h||0)/2),fits=s=>s>0?p[0]+hw+cdW<=W-16:p[0]-hw-cdW>=16;
    if(!cdS||!fits(cdS))cdS=fits(1)?1:fits(-1)?-1:cdS||1;
    const lo=cdHud-12-cdH>=16?cdHud-12-cdH:Hh-16-cdH,x=Math.max(16,Math.min(W-16-cdW,cdS>0?p[0]+hw:p[0]-hw-cdW)),y=Math.max(16,Math.min(lo,cy-cdH*.4));
    cardEl.style.cssText=`left:0;top:0;right:auto;transform:translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;cdR=[x,y,x+cdW,y+cdH]}
  cdFor=L;if(cdR)placed.push(cdR)}   // labels make way for it
let cdR=null;
function landmarkCard(){if(lmk.wild){wildCard(lmk);return}const w=WIKI[lmk.n],nt=NOTE[lmk.n];hlN=0;document.body.classList.add('following');
  if(nt){cardEl.querySelector('div').innerHTML=`<b>${esc(lmk.n)}</b><p>${esc(nt[0])}</p><small><a href="${esc(nt[1])}" target="_blank" rel="noopener">More at ${esc(nt[2])}</a></small>`;cardEl.hidden=false;cardEl.scrollTop=0;return}
  cardEl.querySelector('div').innerHTML=`${w.i?`<img src="/topo/wiki/${esc(w.i)}" width="520" height="292" alt="">`:''}<b>${esc(lmk.n)}</b><p>${esc(w.t)}</p><small><a href="${esc(w.u)}" target="_blank" rel="noopener">${esc(w.n)} on Wikipedia</a> (CC BY-SA 4.0)${w.i?`<br>Photo: <a href="${esc(w.s)}" target="_blank" rel="noopener">${esc(w.by)}</a>, ${esc(w.l)}`:''}</small>`;
  cardEl.hidden=false;cardEl.scrollTop=0}
function card(){if(!cardEl)return;if(fol)lmk=null;if(lmk){landmarkCard();return}let h='',o=fol&&(fol.p?FL.get(fol.p):fol.b?SHIPS.get(fol.b):TV.get(fol.v));document.body.classList.toggle('following',!!o);if(!o){cardEl.hidden=true;return}
  const row=(k,v)=>v?`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`:'';
  if(fol.p){const f=o.fix,rt=route(f.cs);h=`<b>${esc(f.cs)}</b>${rt?`<p>${esc(rt.cities)}</p>`:''}<dl>${row('route',rt&&rt.codes)}${row('aircraft',f.desc||f.type)}${row('operator',f.op)}${row('altitude',f.gnd?'on the ground':f.ft.toLocaleString('en-US')+' ft'+(f.vy>1.5?' ↑':f.vy<-1.5?' ↓':''))}${row('speed',f.kt+' kt')}${row('tail',f.reg)}</dl>`}
  else if(fol.b){const s=Math.max(0,Math.round(Date.now()/1000-o.at));h=`<b>${esc(boatName(o))}</b><p>${esc(typeName(o.type))}</p><dl>${row('destination',o.dest)}${row('speed',o.v?Math.round(o.sog*10)/10+' kt':'stopped')}${row('status',o.nav||o.v?NAV[o.nav]:'')}${row('size',o.len?Math.round(o.len)+' × '+Math.round(o.bm)+' m':'')}${row('flag',o.flag)}${row('last heard',s<90?s+' s ago':Math.round(s/60)+' min ago')}</dl>`}
  else if(o.u){const now=Date.now()/1000+o.off,nx=o.u.filter(q=>q[2]>=now).slice(0,4);h=`<i style="background:rgb(${o.c.map(c=>Math.round(c*255))})"></i><b>${esc(o.name)}</b><p>to ${esc(o.dest)}</p><dl>${nx.map(q=>{const m=Math.round((q[1]-now)/60);return row(q[1]<=now?'at':m?m+' min':'now',BT.st[q[0]][2])}).join('')}</dl>`}
  else{const l=o.line,n=[...TV.values()].filter(v=>v.ag===o.ag&&v.route===o.route&&!v.gone).length,s=Math.max(0,Math.round(Date.now()/1000-skew-o.ts));
    h=`<i style="background:rgb(${o.c.map(c=>Math.round(c*255))})"></i><b>${esc(o.name)}</b>${l&&l.to?`<p>to ${esc(l.to)}</p>`:''}<dl>${row('from',l&&l.from)}${row('speed',o.sp>.5?Math.round(o.sp*2.237)+' mph':'stopped')}${row('on board',OCC[o.occ])}${row('vehicle',o.vid)}${o.route?row('running',n+' on this route'):''}${row('last heard',s<90?s+' s ago':Math.round(s/60)+' min ago')}</dl>`}
  cardEl.querySelector('div').innerHTML=h;cardEl.hidden=false;highlight(o)}
// the followed vehicle's whole route, lit up on the map
const hlVao=gl.createVertexArray(),hlBuf=gl.createBuffer();let hlKey=null,hlCol=[1,1,1];
{gl.bindVertexArray(hlVao);gl.bindBuffer(gl.ARRAY_BUFFER,hlBuf);const l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0)}
function highlight(v){if(fol.p||fol.b){hlN=0;return}const pt=v.u&&v.pat&&v.pat.p,k=fol.v+'|'+(pt?pt.n:v.route)+'|'+(v.line?v.line.to:'')+'|'+exT;if(k===hlKey&&hlN)return;hlKey=k;const gs=[];
  if(pt)for(let i=1;i<pt.q.length;i++){const g=BT.seg[pt.q[i-1]+'>'+pt.q[i]];if(g)gs.push([g,.95])}
  else{const Ls=linesOf(v.ag,v.route)||[];for(const l of Ls)gs.push([l.g,v.line&&l.to===v.line.to?.95:.3])}
  const V=[];for(const[g,al]of gs)for(let q=1;q<g.P.length;q++){const[ax,az]=g.P[q-1],[bx,bz]=g.P[q],n=Math.max(1,Math.ceil(Math.hypot(bx-ax,bz-az)/30));
    for(let e=0;e<n;e++)for(const u of[e/n,(e+1)/n]){const x=ax+(bx-ax)*u,z=az+(bz-az)*u;V.push(x,(v.ferry?wtr(x,z):deckAt(x,z)!=null?deckAt(x,z)/exT:land(x,z))+4,z,al)}}
  hlN=V.length/4;hlCol=v.c.map(c=>Math.min(1,c*1.1+.08));gl.bindBuffer(gl.ARRAY_BUFFER,hlBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(V),gl.DYNAMIC_DRAW)}
function panF(dx,dy){unfollow();const u=free.d*2*Math.tan(FOV/2)/Hh,h=free.hd*Math.PI/180,s=1/Math.max(Math.sin(free.pt*Math.PI/180),.45);
  free.tx+=(-Math.cos(h)*dx+Math.sin(h)*dy*s)*u;free.tz+=(-Math.sin(h)*dx-Math.cos(h)*dy*s)*u;clampF()}
function enterExplore(){if(free||!camS)return;if(lmk){lmk=null;card()}free={tx:camS.tx,tz:camS.tz,ty:camS.ty,hd:camS.hd+azOff,pt:camS.pt,d:camS.d,fo:null};azOff=0;
  document.body.classList.add('explore');dispatchEvent(new Event('scroll'));xBtn.setAttribute('aria-pressed','true');xLbl.textContent='Back to the page';
  const el=document.documentElement;if(el.requestFullscreen&&!document.fullscreenElement)el.requestFullscreen({navigationUI:'hide'}).catch(()=>{})}
function exitExplore(){if(!free)return;lmk=null;fol?unfollow():card();free=null;PTR.clear();document.body.classList.remove('explore');dispatchEvent(new Event('scroll'));xBtn.setAttribute('aria-pressed','false');xLbl.textContent='Explore the map';
  if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})}
if(import.meta.env.DEV)window.__topo={xz:toXZ,get ROADS(){return ROADS},traffic:v=>{trHide=!v},get slow(){return trK.length},get carF(){return CARS.filter(c=>c.f<1).length},chxz:CH0,bikes:v=>{bkHide=!v},trees:v=>{trHid=!v},get WILD(){return WILD},get trN(){return[trDrawn,[...TRT.values()].filter(T=>T.vao).length,TRT.size,trBusy]},get BIKES(){return BIKES},WX,land,rb:()=>[rbN,rbT.length,!!stVao],goto:o=>{if(!free)enterExplore();Object.assign(free,{up:0},o);Object.assign(camS,o)},unfollow:()=>unfollow(),get eye(){return dbgEye},get free(){return{...free}},get bnd(){return bnd},sun:v=>{sunAt=v},get TV(){return TV},get FL(){return FL},get SHIPS(){return SHIPS},hits:b=>hits(b.dx,b.dz,b.dh,b.L,b.W),get near(){return near},get CARS(){return CARS},follow:f=>follow(f),get cam(){return{...camS}},get QK(){return QK},get ECB(){return ECB},folPos:()=>folPos()};   // dev only: put the camera somewhere for a screenshot
if(xBtn){xBtn.hidden=false;xBtn.onclick=()=>free?exitExplore():enterExplore()}
document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement&&free)exitExplore()});
addEventListener('keydown',e=>{if(!free)return;const k=e.key,st=e.shiftKey?240:90;
  if(k==='Escape'){if(lmk){lmk=null;card()}else fol?unfollow():exitExplore();e.preventDefault();return}if(k==='ArrowLeft')panF(st,0);else if(k==='ArrowRight')panF(-st,0);else if(k==='ArrowUp')panF(0,st);else if(k==='ArrowDown')panF(0,-st);
  else if(k==='+'||k==='=')free.d*=.8;else if(k==='-'||k==='_')free.d*=1.25;else if(k==='q'||k==='Q')free.hd-=8;else if(k==='e'||k==='E')free.hd+=8;else return;
  clampF();e.preventDefault()});
cv.addEventListener('wheel',e=>{if(!free)return;e.preventDefault();free.d*=Math.exp(Math.max(-60,Math.min(60,e.deltaY))*.004);clampF()},{passive:false});
cv.addEventListener('contextmenu',e=>{if(free)e.preventDefault()});
const pair=()=>{const[a,b]=[...PTR.values()];return{d:Math.hypot(b.x-a.x,b.y-a.y),a:Math.atan2(b.y-a.y,b.x-a.x),x:(a.x+b.x)/2,y:(a.y+b.y)/2}};
cv.addEventListener('pointerdown',e=>{
  if(free){PTR.set(e.pointerId,{x:e.clientX,y:e.clientY,turn:e.button===2||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey});cv.setPointerCapture?.(e.pointerId);
    drag={x:e.clientX,y:e.clientY,a:0,moved:0};if(PTR.size===2)drag.pr=pair();cv.classList.add('drag');return}
  drag={x:e.clientX,y:e.clientY,a:azOff,moved:0};});
addEventListener('pointermove',e=>{ms.sx=e.clientX;ms.sy=e.clientY;ms.x=e.clientX/W*2-1;ms.y=-(e.clientY/Hh*2-1);ms.on=e.pointerType!=='touch';ms.ui=!!e.target.closest?.('.hud,#shows,nav.top,#explore,#card');
  if(free&&PTR.has(e.pointerId)){const P=PTR.get(e.pointerId),dx=e.clientX-P.x,dy=e.clientY-P.y;P.x=e.clientX;P.y=e.clientY;
    if(Math.abs(e.clientX-drag.x)+Math.abs(e.clientY-drag.y)>4)drag.moved=1;
    if(PTR.size===1){if(P.turn){free.hd-=dx*.3;free.pt+=dy*.2;clampF()}else panF(dx,dy)}
    else if(PTR.size===2){const q=pair(),o=drag.pr||q;free.d*=o.d/Math.max(q.d,1);free.hd-=((q.a-o.a+3*Math.PI)%(2*Math.PI)-Math.PI)*180/Math.PI;panF(q.x-o.x,q.y-o.y);drag.pr=q}
    return}
  if(drag&&e.pointerType!=='touch'){const dx=e.clientX-drag.x;if(Math.abs(dx)>4){drag.moved=1;cv.classList.add('drag')}azOff=drag.a-dx*.25}});
addEventListener('pointercancel',e=>{PTR.delete(e.pointerId)});
addEventListener('pointerup',e=>{if(free){PTR.delete(e.pointerId);if(PTR.size===2&&drag)drag.pr=pair();if(PTR.size)return;if(drag&&!drag.moved&&e.button===0){const lm=landmarkAt(e.clientX,e.clientY);if(lm){openLandmark(lm);drag=null;cv.classList.remove('drag');return}if(lmk){lmk=null;card()}
    const o=planeAt(e.clientX,e.clientY),v=o?null:transitAt(e.clientX,e.clientY),b=o||v?null:boatAt(e.clientX,e.clientY);
    if(o||v||b){follow(o?{p:[...FL].find(q=>q[1]===o)[0]}:v?{v:v.k}:{b:b.id});drag=null;cv.classList.remove('drag');return}}}
  if(drag&&!drag.moved&&pres>.3){clk=[hit[0],hit[1],0,cur?cur.d*.35:1000];clkT=performance.now()/1000}drag=null;cv.classList.remove('drag')});
document.addEventListener('pointerleave',()=>ms.on=0);
const footEl=document.querySelector('.foot'),onMap=()=>ms.on&&!ms.ui&&(free||!footEl||ms.sy<footEl.getBoundingClientRect().top);   // the footer is a page, not the map
let lastScroll=scrollY;addEventListener('scroll',()=>{lastScroll=scrollY},{passive:true});
{const atop=()=>document.body.classList.toggle('atop',scrollY<innerHeight*.35);atop();addEventListener('scroll',atop,{passive:true})}
function shotAt(){ // fractional shot index from section centres
  const c=secs.map(s=>s.offsetTop+s.offsetHeight/2-Hh/2);const y=scrollY;
  if(y<=c[0])return 0;for(let i=0;i<c.length-1;i++)if(y<c[i+1]){const u=(y-c[i])/(c[i+1]-c[i]);const e=Math.min(1,Math.max(0,(u-.12)/.76));return i+e*e*(3-2*e)}return c.length-1}
function lerpShot(f){const SL=asp<.85?SHOTM:SHOT,i=Math.min(SL.length-2,Math.floor(f)),u=f-i,a=SL[i],b=SL[i+1];
  let dh=((b.hd-a.hd+540)%360)-180;
  const fo=(a.f||b.f)?{xz:[(a.f||b.f).xz[0]*(1-u)+(b.f||a.f).xz[0]*u,(a.f||b.f).xz[1]*(1-u)+(b.f||a.f).xz[1]*u],r:((a.f||b.f).r*(1-u)+(b.f||a.f).r*u),w:(a.f?1-u:0)+(b.f?u:0)}:null;
  // fly up between close shots so long moves read as a flight, not a slide
  const hop=Math.sin(Math.PI*u)*Math.min(.9,Math.hypot(b.t[0]-a.t[0],b.t[1]-a.t[1])/6000);
  return{tx:a.t[0]+(b.t[0]-a.t[0])*u,tz:a.t[1]+(b.t[1]-a.t[1])*u,ty:a.y+(b.y-a.y)*u,hd:a.hd+dh*u,pt:a.pt+(b.pt-a.pt)*u+hop*14,d:Math.exp(Math.log(a.d)*(1-u)+Math.log(b.d)*u)*(1+hop),fo}}
// surface for picking: terrain plus a coarse raster of roof heights
let ROOF=null,RR=null;const roofA=(x,z)=>{let s=land(x,z);if(ROOF&&inTile(x,z)){const i=Math.round((x-X0)/CELL),j=Math.round((z-Z0)/CELL);if(i>=0&&j>=0&&i<NX&&j<NZ)s=Math.max(s,ROOF[j*NX+i])}
  else if(RR){const i=Math.floor((x-RG.x0)/RG.cell),j=Math.floor((z-RG.z0)/RG.cell);if(i>=0&&j>=0&&i<RG.nx&&j<RG.nz)s=Math.max(s,RR[j*RG.nx+i])}return s},
  surf=(x,z)=>{const g=land(x,z);return g*EX+roofA(x,z)-g};   // as drawn

// ---------- events: holidays, fireworks, Giants, earthquakes, alerts, air (what is on is decided in events.js) ----------
let HOL=holiday(Date.now());setInterval(()=>HOL=holiday(Date.now()),15000);
// the preview row (?show): each button turns one event on and takes the camera to where it is best seen; no reload
const SEE={christmas:[37.7958,-122.3975,322,13,1900],newyear:[37.7975,-122.3890,285,9,2700],july4:[37.8115,-122.4180,195,7,3000],giants:[37.7781,-122.3880,300,17,1300],quakes:[37.7800,-121.9650,20,48,24000],
 lunar:[37.7940,-122.4063,342,40,620],420:[37.7598,-122.4266,18,24,1150],pride:[37.7683,-122.4309,221,24,4000],fleet:[37.8125,-122.4240,200,8,2300],breakers:[37.7758,-122.4310,258,46,1300],halloween:[37.7935,-122.4006,322,22,1150],eye:[37.7580,-122.4480,58,10,1900],
 radar:[37.78,-122.40,20,46,42000],fire:[37.868,-121.925,60,24,8000],outage:[37.7625,-122.4870,60,34,3600],fair:[37.7646,-122.4657,20,36,620],games:[37.7690,-122.3880,330,24,1500],moon:[37.8080,-122.4080,84,24,5200],sky:[37.8010,-122.3890,118,7,5200],whales:[37.6420,-122.5060,120,30,4200],karl:[37.8190,-122.4760,250,16,6500],parrots:[37.8026,-122.4040,320,24,1500],mavericks:[37.4915,-122.5080,226,10,400],siren:[37.7680,-122.4350,20,42,11000]};
function preview(k){setShow(k);const night=['christmas','newyear','july4','giants','lunar','pride','halloween','moon','sky','outage','games'].includes(k),noon=['fleet','420','breakers','fair','fire','whales','karl','parrots','mavericks'].includes(k);if(k==='fleet')jtS=true;if(k==='halloween')[SEE.halloween,SEE.eye]=[SEE.eye,SEE.halloween];sunAt=night?-15:noon?34:null;pollRadar();setTimeout(pollNow,0);skT=0;
  HOL=holiday(Date.now());HRT=-99;pollGame().then(()=>{if(k==='giants')HRT=performance.now()/1000+1});pollCity();
  const v=SEE[k];if(v){if(!free)enterExplore();if(free){unfollow();const[tx,tz]=toXZ(v[0],v[1]);Object.assign(free,{tx,tz,hd:v[2],pt:v[3],d:v[4],up:0})}}else if(free)exitExplore();
  document.querySelectorAll('#shows button').forEach(b=>b.setAttribute('aria-pressed',String(b.value===k)))}
if(PREVIEW){const n=document.createElement('nav');n.id='shows';n.setAttribute('aria-label','Preview map events');for(const[k,l]of SHOWN){const b=document.createElement('button');b.type='button';b.value=k;b.textContent=l;b.onclick=()=>preview(k);n.append(b)}document.body.append(n)}
const EC=[[37.79462,-122.39975],[37.79495,-122.39815],[37.79518,-122.39668],[37.79545,-122.39590]].map(q=>toXZ(...q)),ECB=[];
const SHOWS={newyear:[[37.7988,-122.3893],[37.7915,-122.3852],[37.8035,-122.3965]],july4:[[37.8112,-122.4262],[37.8128,-122.4098],[37.8125,-122.4180]],cove:[[37.7768,-122.3868]]};
for(const k in SHOWS)SHOWS[k]=SHOWS[k].map(q=>toXZ(...q));
const PARK=LM.find(L=>L.n==='Oracle Park'),PARK_=PARK,VEN=[['chase','Chase Center',75],['levis','Levi’s Stadium',130]].map(([id,n,R])=>({id,R,on:0,L:LM.find(L=>L.n===n)})),TREES=[[37.78795,-122.40752,25],[37.80865,-122.40985,18]].map(([a,o,h])=>{const[x,z]=toXZ(a,o);return{x,z,h,y:Math.max(0,land(x,z))}});
let gameT=0,GAME=null,HRT=-99,QK=[],qkN=0,ecN=0;const qkVao=gl.createVertexArray(),qkBuf=gl.createBuffer(),ecVao=gl.createVertexArray(),ecBuf=gl.createBuffer(),pqVao=gl.createVertexArray(),pqBuf=gl.createBuffer();
for(const[v,b]of[[qkVao,qkBuf],[ecVao,ecBuf],[pqVao,pqBuf]]){gl.bindVertexArray(v);gl.bindBuffer(gl.ARRAY_BUFFER,b);const l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0)}
function stepEvents(t,put,Nn,eye,room){const dTo=(x,z)=>Math.max(200,Math.hypot(x-eye[0],eye[1],z-eye[2]));
  if(HOL.show&&Nn>.35&&!reduce){const S=coarse?SHOWS[HOL.show].slice(0,1):SHOWS[HOL.show];fireworks(t,S,HOL.k,put,EX,dTo(...S[0]),room())}
  if(t>HRT&&t-HRT<16&&!reduce)fireworks(t,SHOWS.cove,1,put,EX,dTo(...SHOWS.cove[0]),room());
  for(const[PARK,R]of[[GAME&&GAME.state==='Live'&&PARK_,105],...VEN.map(v=>[v.on&&v.L,v.R])])if(PARK&&Nn>.05&&room()>9){const d=dTo(PARK.x,PARK.z),g=Math.min(130,150000/d);   // the light towers, and the lit field between them
    if(R<90){for(let k=0;k<36&&room()>2;k++){const a=k/36*6.2832,tw=reduce?1:.7+.3*Math.sin(t*2-k*.7);put(PARK.x+Math.cos(a)*78,PARK.g+39/EX,PARK.z+Math.sin(a)*74,Math.max(2.4,Math.min(9,9000/d)),...(k%3?[1,.78,.2]:[.3,.5,1]),.95*Nn*tw)}put(PARK.x,PARK.g+42/EX,PARK.z,g*1.3,1,.8,.35,.22*Nn);continue}
    for(let k=0;k<7;k++){const a=k/7*6.2832+.4;put(PARK.x+Math.cos(a)*R,PARK.g+44/EX,PARK.z+Math.sin(a)*R,Math.max(3.4,Math.min(26,26000/d)),.95,.98,1,.95*Nn)}
    put(PARK.x,PARK.g+20/EX,PARK.z,g*1.5,.8,1,.86,.3*Nn)}
  if(HOL.xmas&&Nn>.05)for(const T of TREES){const d=dTo(T.x,T.z);if(d>9000||room()<80)continue;const n=70,z=Math.max(1.6,Math.min(5,2600/d));
    for(let k=0;k<n;k++){const u=k/n,a=k*2.4,r=(1-u)*T.h*.3,tw=reduce?1:.65+.35*Math.sin(t*2+k*1.9),c=[[1,.25,.18],[1,.8,.4],[.35,.95,.45],[.45,.7,1]][k%4];put(T.x+Math.cos(a)*r,T.y+1+u*T.h/EX,T.z+Math.sin(a)*r,z,...c,.9*tw*Nn)}
    put(T.x,T.y+2+T.h/EX,T.z,z*2.4,1,.92,.6,Nn)}}
// the Pink Triangle hangs on Twin Peaks' slope toward the Castro and Market Street: the steepest ground there that faces north-east
const PINK=(()=>{const[cx,cz]=toXZ(37.7551,-122.4460),D=.7071,f=(x,z)=>((land(x-14,z+14)-land(x+14,z-14))/39.6);let b={s:-1,x:cx,z:cz,dx:D,dz:-D};
  // the whole triangle has to lie on the slope, so a spot is as good as its worst corner
  for(let j=-90;j<=90;j+=15)for(let i=-90;i<=90;i+=15){const x=cx+i,z=cz+j;let m=9;for(const[a,c]of[[-34,-55],[-34,0],[-34,55],[0,-28],[0,28],[36,0]])m=Math.min(m,f(x+D*a+D*c,z-D*a+D*c));if(m>b.s)b={s:m,x,z,dx:D,dz:-D}}return b})();
const way=(P,step)=>{const o=[];for(let i=1;i<P.length;i++){const a=toXZ(...P[i-1]),b=toXZ(...P[i]),n=Math.max(1,Math.round(Math.hypot(b[0]-a[0],b[1]-a[1])/step));for(let k=0;k<n;k++)o.push([a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n])}return o};
const GRANT=way([[37.79062,-122.40557],[37.79787,-122.40703]],24),MARKET=way([[37.7943,-122.3951],[37.7638,-122.4331],[37.7626,-122.4350]],46),FLAG=[[1,.1,.12],[1,.48,.05],[1,.86,.1],[.05,.8,.3],[.15,.4,1],[.62,.2,.85]];
// Bay to Breakers, along the streets and through the park as OpenStreetMap has them: Howard, 9th, the Hayes Street hill, Fell, JFK, the beach
const COURSE=(()=>{const P=[[37.78975,-122.3945],[37.78737,-122.39751],[37.78267,-122.40346],[37.77842,-122.40882],[37.77499,-122.41317],[37.77735,-122.4161],[37.7773,-122.41972],[37.77653,-122.42581],[37.77575,-122.43195],[37.77517,-122.43654],[37.775,-122.43786],[37.77407,-122.43768],[37.77374,-122.44019],[37.773,-122.44592],[37.77229,-122.45152],[37.7719,-122.45355],[37.77094,-122.45541],[37.77097,-122.45641],[37.77117,-122.45819],[37.77135,-122.45942],[37.7717,-122.46156],[37.77199,-122.46289],[37.77244,-122.46463],[37.77258,-122.46606],[37.77251,-122.46805],[37.77215,-122.46932],[37.7711,-122.47104],[37.77076,-122.47228],[37.77134,-122.47418],[37.77168,-122.47568],[37.77143,-122.47732],[37.77075,-122.47922],[37.77034,-122.48041],[37.77004,-122.48201],[37.77015,-122.48372],[37.77015,-122.48529],[37.77081,-122.48689],[37.77078,-122.48859],[37.77092,-122.49017],[37.77083,-122.49176],[37.77028,-122.49376],[37.76982,-122.4951],[37.76926,-122.49649],[37.76888,-122.49812],[37.76833,-122.49994],[37.76788,-122.50139],[37.76754,-122.50253],[37.76698,-122.50499],[37.76696,-122.50649],[37.76855,-122.50775],[37.76997,-122.50946],[37.7704,-122.51054],[37.77045,-122.51104],[37.769,-122.51069],[37.76762,-122.51039],[37.76644,-122.51038],[37.76455,-122.51032]].map(q=>toXZ(...q)),c=[0];for(let i=1;i<P.length;i++)c.push(c[i-1]+Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]));return{P,c,len:c[c.length-1]}})();
const RUN=[...Array(coarse?170:420)].map((_,i)=>{const q=rnd();return{at:rnd()*rnd()*55,T:i<6?35+i*.6:48+q*150,o:(rnd()-.5)*13,c:[[1,.12,0],[1,.6,0],[0,.55,1],[1,.05,.6],[1,1,1],[.2,1,0]][i%6],up:i>5&&i%24===7,p:rnd()*6}});
const DOL=toXZ(37.7596,-122.4269),SHOWC=toXZ(37.8135,-122.4260);
let pfN=0,jtN=0,btN=0,jtO=0,jtS=false;const PFR=[...Array(PUF)].map(()=>[rnd(),rnd(),rnd(),rnd()]),BATS=coarse?40:80,btA=new Float32Array(BATS*32),btVao=gl.createVertexArray(),btBuf=gl.createBuffer();
gl.bindVertexArray(btVao);gl.bindBuffer(gl.ARRAY_BUFFER,btBuf);gl.bufferData(gl.ARRAY_BUFFER,btA.byteLength,gl.DYNAMIC_DRAW);{const l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0)}
// the Blue Angels' racetrack off the waterfront: a long loop that climbs and dives, about 70 s round
const loopAt=t=>{const a=t*.092+jtO,x=Math.cos(a)*2500,z=Math.sin(a)*820;return[SHOWC[0]+x*.97+z*.24,430+190*Math.sin(a*2+.8),SHOWC[1]+x*.24*-1+z*.97]};
function stepScenes(t0,put,Nn,eye,room){pfN=jtN=btN=0;const t=reduce?20:t0,dTo=(x,z)=>Math.max(150,Math.hypot(x-eye[0],eye[1],z-eye[2])),kpx=2*Math.tan(FOV/2)/Hh;
  if(HOL.pride){const d=dTo(...MARKET[MARKET.length>>1]);if(d<16000&&room()>MARKET.length){const z=Math.max(2.2,Math.min(9,16000/d));for(let i=0;i<MARKET.length;i++){const[x,y]=MARKET[i],c=FLAG[(i>>1)%6];put(x,land(x,y)+9/EX,y,z,...c,(.35+.6*Nn)*(reduce?1:.8+.2*Math.sin(t*2-i*.5)))}}}
  if(HOL.lunar){const d=dTo(...GRANT[GRANT.length>>1]);if(d<9000&&room()>GRANT.length*3+60){const z=Math.max(1.8,Math.min(15,7000/d));
    // lanterns strung across Grant Avenue
    GRANT.forEach(([x,y],i)=>{const g=land(x,y);for(let k=-1;k<=1;k++){const f=.82+.18*Math.sin(t*1.6+i*1.7+k*2.1),gold=(i+k)%4===0;put(x+k*5.5,g+(12-(k?0:1.6))/EX,y,z,1,gold?.68:.2,gold?.2:.08,(.45+.5*Nn)*f)}});
    // and a golden dragon that winds up the street and starts again
    const n=GRANT.length-1,L=46;for(let k=0;k<L;k++){const s=((t*.42)%(n+5))-k*.09;if(s<0||s>=n)continue;const i=s|0,u=s-i,x=GRANT[i][0]+(GRANT[i+1][0]-GRANT[i][0])*u+Math.sin(s*5.2)*3.6,y=GRANT[i][1]+(GRANT[i+1][1]-GRANT[i][1])*u;
      put(x,land(x,y)+(4+Math.sin(s*7-t*3)*1.3)/EX,y,z*(k?1.15-k/L*.6:1.9),1,k%3?.78:.25,k%3?.18:.08,.95)}}}
  if(HOL.race>=0){const m=HOL.race+(FORCE==='breakers'?t/60:Date.now()/6e4%1),d=dTo(...COURSE.P[8]),z=Math.max(2.2,Math.min(9,11000/d));if(d<15000)for(const r of RUN){if(room()<2)break;
      // everyone at their own pace, in waves; the salmon run it backwards, as they always have
      let u=(m-r.at)/r.T;if(u<0||u>1)continue;if(r.up)u=1-u;const s=u*COURSE.len;let lo=0,hi=COURSE.c.length-1;while(hi-lo>1){const k=(lo+hi)>>1;if(COURSE.c[k]<=s)lo=k;else hi=k}
      const A=COURSE.P[lo],B=COURSE.P[hi],L=COURSE.c[hi]-COURSE.c[lo]||1,f=(s-COURSE.c[lo])/L,nx=-(B[1]-A[1])/L,nz=(B[0]-A[0])/L,x=A[0]+(B[0]-A[0])*f+nx*r.o,y=A[1]+(B[1]-A[1])*f+nz*r.o;
      put(x,land(x,y)+(2.4+Math.abs(Math.sin(t*7+r.p))*.9)/EX,y,r.up?z*1.35:z,...(r.up?[1,.25,.15]:r.c),.8)}}
  if(HOL.halloween){const g=land(...SUTRO)*EX,d=dTo(...SUTRO);if(d<14000){const w=Math.max(5,d*kpx*5);let q=0;for(let i=0;i<BATS;i++){const[r0,r1,r2,r3]=PFR[i],dir=r3<.8?1:-1,a=(r0*6.283+t*(.22+r1*.3))*dir,R=45+r1*230+18*Math.sin(t*.9+i),h=g+90+r2*260+16*Math.sin(t*1.3+i*2.1);
      const x=SUTRO[0]+Math.cos(a)*R,z=SUTRO[1]+Math.sin(a)*R,fx=-Math.sin(a)*dir,fz=Math.cos(a)*dir,f=Math.sin(t*(9+r2*5)+i*1.9)*.55,al=.9;
      const P=(s,m,y)=>[x+fz*w*s-fx*w*m,(h+w*y)/EX,z-fx*w*s-fz*w*m,al],A=P(-1,.25,f),B=P(-.45,-.1,.28+f*.3),C=P(0,.12,0),D=P(.45,-.1,.28+f*.3),E=P(1,.25,f);
      for(const v of[A,B,B,C,C,D,D,E]){btA.set(v,q);q+=4}}btN=q/4}}
  if(HOL.fleet){if(jtS){jtS=false;jtO=(reduce?1.5:.95)-t*.092}   // pressing the button brings them past a few seconds later
    const c=loopAt(t),n=loopAt(t+.1),m=loopAt(t+.8),ds=Math.hypot(c[0]-eye[0],c[1]-eye[1],c[2]-eye[2]),sc=Math.max(26,ds*kpx*46),hd=Math.atan2(n[0]-c[0],-(n[2]-c[2])),h2=Math.atan2(m[0]-loopAt(t+.7)[0],-(m[2]-loopAt(t+.7)[2]));
    const ro=Math.max(-1.2,Math.min(1.2,angd(h2-hd)*7)),pi=Math.atan2(n[1]-c[1],Math.hypot(n[0]-c[0],n[2]-c[2])),SL=[[0,0],[-.62,-.75],[.62,-.75],[0,-1.5],[-1.24,-1.5],[1.24,-1.5]];
    SL.forEach(([a,b],i)=>{const X=a*sc,Z=b*sc,y=c[1]-Math.sin(ro)*X+Math.sin(pi)*Z;jtI.set([c[0]+Math.cos(hd)*X*Math.cos(ro)+Math.sin(hd)*Z,y/EX,c[2]+Math.sin(hd)*X*Math.cos(ro)-Math.cos(hd)*Z,sc,hd,pi,ro,1],i*8)});jtN=6;
    // each trails smoke that spreads, sinks a little and thins
    const K=PUF/6|0,gap=coarse?.42:.26;for(let i=0;i<6;i++)for(let k=0;k<K;k++){const back=((t/gap)%1+k)*gap,p=loopAt(t-back),p2=loopAt(t-back+.1),h=Math.atan2(p2[0]-p[0],-(p2[2]-p[2])),X=SL[i][0]*sc,Z=(SL[i][1]-.6)*sc,u=(k+(t/gap)%1)/K,sd=PFR[(i*K+k-Math.floor(t/gap)%K+K)%PUF][0];
      pfA.set([p[0]+Math.cos(h)*X+Math.sin(h)*Z,(p[1]-u*22)/EX,p[2]+Math.sin(h)*X-Math.cos(h)*Z,sc*(.5+u*1.5)+22,.85*(1-u)*(1-u)*Math.min(1,u*14),sd,-60/EX],pfN*7);pfN++}}
  else if(HOL.haze){const n=coarse?44:80,ws=Math.min(5,Math.max(1.2,SW.ws)),wl=Math.hypot(SW.wu,SW.wv)||1,wx=SW.wu/wl,wz=SW.wv/wl;for(let i=0;i<n;i++){const[r0,r1,r2,r3]=PFR[i],u=(r0+t/(34+r1*22))%1,x=DOL[0]+(r2-.5)*150+wx*u*ws*62,z=DOL[1]+(r3-.5)*270+wz*u*ws*62,g=land(x,z);
      pfA.set([x,g+(6+u*115+r1*20)/EX,z,38+u*105,.2*HOL.haze*Math.sin(Math.PI*Math.min(1,u*1.05))*(1-u*.4),r1,g-60/EX],pfN*7);pfN++}}}
function drawBats(Nn,setC){if(!btN)return;gl.useProgram(LN.p);setC(LN.U);gl.bindVertexArray(btVao);gl.bindBuffer(gl.ARRAY_BUFFER,btBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,btA,0,btN*4);
  gl.uniform1f(LN.U.lift,0);gl.uniform1f(LN.U.ef,0);gl.uniform1f(LN.U.fd,0);gl.uniform1f(LN.U.bl,0);gl.uniform3f(LN.U.col,.03+.75*Nn,.02+.5*Nn,.06+.94*Nn);gl.uniform1f(LN.U.am,1);gl.drawArrays(gl.LINES,0,btN)}
// bike share docks: a badge with a bicycle on it over each, and close in the bikes themselves, as many as are there, side by side at
// the kerb. Only while exploring, only close in, and nothing is asked for until then.
const BKD=coarse?2600:3800,BKN=700;let bkHide=false,BIKES=[],bkN=0,bkEX=0,bkAt=0,bkBusy=false,bkX=0,bkZ=0,bkL=0;const bkVao=gl.createVertexArray(),bkBuf=gl.createBuffer(),bsVao=gl.createVertexArray(),bsBuf=gl.createBuffer(),bsTex=gl.createTexture();
for(const[v,b,p]of[[bkVao,bkBuf,LN.p],[bsVao,bsBuf,BS.p]]){gl.bindVertexArray(v);gl.bindBuffer(gl.ARRAY_BUFFER,b);const l=gl.getAttribLocation(p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0)}
{const c=document.createElement('canvas'),g=c.getContext('2d');c.width=c.height=128;   // the badge: a white bicycle on blue, as on the signs for bike routes
  g.fillStyle='#fff';g.beginPath();g.arc(64,64,61,0,7);g.fill();g.fillStyle='#1667c9';g.beginPath();g.arc(64,64,54,0,7);g.fill();
  g.strokeStyle='#fff';g.lineWidth=6.5;g.lineCap=g.lineJoin='round';const l=(...q)=>{g.beginPath();q.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.stroke()};
  for(const x of[38,90]){g.beginPath();g.arc(x,77,16.5,0,7);g.stroke()}
  l([38,77],[52,51],[81,51],[62,77],[38,77]);l([62,77],[49,43]);l([42,43],[56,43]);l([90,77],[78,39],[88,37]);
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,bsTex);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,c);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
  gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)}
// a bicycle in lines, 1.8 m long: along it, up; drawn a little over life size, or it would be lost
const BKM=(()=>{const o=[],l=(...q)=>{for(let i=1;i<q.length;i++)o.push([...q[i-1],...q[i]])},w=x=>l(...[...Array(11)].map((_,i)=>[x+.34*Math.cos(i*.6283),.34+.34*Math.sin(i*.6283)]));w(-.55);w(.55);
  l([-.55,.34],[-.25,.82],[.36,.82],[-.05,.34],[-.55,.34]);l([-.05,.34],[-.31,1]);l([-.44,1],[-.18,1]);l([.55,.34],[.32,1.08],[.5,1.1]);return o})();
const bikesOn=()=>!!free&&camS.d<BKD;
// which way the street runs at a dock, so the bikes stand across it
const kerb=b=>{if(b.a!=null||!WAYS)return b.a||0;let bd=45,a=0;const B=WAYS.bb,V=WAYS.xz;for(let i=0;i<WAYS.n;i++){if(b.x<B[i*4]-45||b.x>B[i*4+2]+45||b.z<B[i*4+1]-45||b.z>B[i*4+3]+45)continue;
  for(let k=WAYS.at[i];k+1<WAYS.at[i+1];k++){const x=V[k*2],z=V[k*2+1],dx=V[k*2+2]-x,dz=V[k*2+3]-z,u=Math.max(0,Math.min(1,((b.x-x)*dx+(b.z-z)*dz)/(dx*dx+dz*dz||1))),d=Math.hypot(x+dx*u-b.x,z+dz*u-b.z);if(d<bd){bd=d;a=Math.atan2(dz,dx)}}}return b.a=a};
async function pollBikes(){if(bkBusy||document.hidden||!bikesOn()||Date.now()-bkAt<(coarse?300000:120000))return;bkBusy=true;bkAt=Date.now();
  try{const r=await fetch('/bikes.json');if(r.ok){const d=await r.json();BIKES=Date.now()/1000-d.at<3600?d.docks.map(([la,lo,n,e,name])=>{const[x,z]=toXZ(la,lo);return{x,z,n,e,name,g:Math.max(0,land(x,z))}}):[];bkL=0;
    const S=new Float32Array(BIKES.flatMap(b=>[b.x,b.g,b.z,Math.min(1,b.n/20)]));gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,bsBuf);gl.bufferData(gl.ARRAY_BUFFER,S,gl.STATIC_DRAW)}}catch(e){}bkBusy=false}
function drawBikes(Nn,setC){if(bkHide||!BIKES.length||!bikesOn())return;const near=camS.d<BKN*1.4;
  if(!bkL||Math.abs(EX-bkEX)>.002||near&&Math.hypot(camS.tx-bkX,camS.tz-bkZ)>150){bkEX=EX;bkX=camS.tx;bkZ=camS.tz;bkL=1;const V=[];
    for(const b of BIKES){const y=b.g;V.push(b.x,y,b.z,.9,b.x,y+9/EX,b.z,.9);if(!b.n||!near||Math.hypot(b.x-bkX,b.z-bkZ)>BKN)continue;
      const a=kerb(b),c=Math.cos(a),q=Math.sin(a),n=Math.min(b.n,30),K=1.35;for(let i=0;i<n;i++){const o=(i-(n-1)/2)*1.15,x=b.x+c*o,z=b.z+q*o;for(const[u0,h0,u1,h1]of BKM)V.push(x-q*u0*K,y+(.15+h0*K)/EX,z+c*u0*K,1,x-q*u1*K,y+(.15+h1*K)/EX,z+c*u1*K,1)}}
    bkN=V.length/4;gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,bkBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(V),gl.DYNAMIC_DRAW)}
  gl.useProgram(LN.p);setC(LN.U);gl.bindVertexArray(bkVao);gl.uniform1f(LN.U.lift,0);gl.uniform1f(LN.U.ef,0);gl.uniform1f(LN.U.bl,0);gl.uniform1f(LN.U.fd,BKD);
  gl.uniform3f(LN.U.col,.8,.92,1);gl.uniform1f(LN.U.am,1-.25*Nn);gl.drawArrays(gl.LINES,0,bkN);gl.uniform1f(LN.U.fd,0);
  gl.useProgram(BS.p);setC(BS.U);gl.uniform1f(BS.U.px,(coarse?23:25)*dpr);gl.uniform1f(BS.U.far,BKD);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,bsTex);gl.uniform1i(BS.U.ic,0);gl.bindVertexArray(bsVao);gl.drawArrays(gl.POINTS,0,BIKES.length);gl.useProgram(LN.p)}
// the dock whose badge is under the pointer (its place on screen is worked out only then), or the one standing where it points
const bikeAt=(x,z,M)=>{if(!bikesOn()||bkHide)return'';let b=null,bd=18;
  for(const q of BIKES){const y=q.g*EX+11,w=M[3]*q.x+M[7]*y+M[11]*q.z+M[15];if(w<=0||w>BKD)continue;const d=Math.hypot(((M[0]*q.x+M[4]*y+M[8]*q.z+M[12])/w+1)/2*W-ms.sx,(1-(M[1]*q.x+M[5]*y+M[9]*q.z+M[13])/w)/2*Hh-ms.sy);if(d<bd){b=q;bd=d}}
  if(!b){bd=14;for(const q of BIKES){const d=Math.hypot(q.x-x,q.z-z);if(d<bd){b=q;bd=d}}}
  return b?`<br>Bike share · <b>${b.n||'no'}</b> bike${b.n===1?'':'s'}${b.e?`, ${b.e} electric`:''}<br><small>${esc(b.name)}</small>`:''};
// wildlife: recent sightings from iNaturalist (wildlife.mjs), the way old simulation games showed what was going on: the patch of ground
// lit up as map tiles, as wide as the sighting's place is uncertain, with a framed picture of the animal over it. Only while exploring
// and close in; as many as fit, one of a kind to a view, and a click tells the rest.
const WLD=coarse?3000:4500,WLN=coarse?5:12;let WILD=[],wlAt=0,wlBusy=false,wlN=0,wlT=0,wlKey='';const wlVao=gl.createVertexArray(),wlBuf=gl.createBuffer();
gl.bindVertexArray(wlVao);gl.bindBuffer(gl.ARRAY_BUFFER,wlBuf);{const l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0)}
const wildOn=()=>!!free&&camS.d<WLD*4&&!fol,   // whales and dolphins show from further off than what lives on land
 wildPic=(w,s)=>`https://inaturalist-open-data.s3.amazonaws.com/photos/${+w.ph}/${s}.${esc(w.ext)}`;
const wildWhen=s=>{const d=Math.round((Date.parse(new Date().toLocaleDateString('en-CA',{timeZone:'America/Los_Angeles'}))-Date.parse(s))/864e5);return d<1?'today':d<2?'yesterday':d<14?d+' days ago':new Date(s+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})};
async function pollWild(){if(wlBusy||document.hidden||!wildOn()||Date.now()-wlAt<(WILD.length?36e5:12e4))return;wlBusy=true;wlAt=Date.now();
  try{const r=await fetch('/wildlife.json');if(r.ok){const d=await r.json();for(const w of WILD)w.el?.remove();if(Date.now()/1000-d.at<3*86400)WILD=d.w.map(([la,lo,r,n,sci,gr,on,ph,ext,by,lic,id,alive])=>{const[x,z]=toXZ(la,lo);
    const sea=gr==='Cetacea';return{wild:1,sea,x,z,r:Math.max(28,Math.min(sea?420:150,r)),n,sci,on,ph,ext,by,lic,id,g:Math.max(0,land(x,z)),pr:(sea?12:gr==='Aves'?0:6)+Math.max(0,6-(Date.now()-Date.parse(on))/864e5*(sea?.05:.4)),vis:0,want:0,
      bad:sea&&!alive&&[[0,0],[10,0],[-10,0],[0,10],[0,-10]].some(([a,b])=>land(x+a,z+b)>.3)?1:0}});   // a whale on land is a dead one, unless someone says otherwise
    else WILD=[]}}catch(e){}wlBusy=false}
// which to show: called once the map's own labels have their places, with what tells whether a box is free
let wlUi=[],wlUt=0;
function placeWild(proj,free_,placed){const on=wildOn(),Q=[],kinds=new Set();if(!on&&!wlKey)return;
  if(on){const n=performance.now();if(n-wlUt>500){wlUt=n;wlUi=[hudEl,xBtn,innerWidth<=760&&lmk&&cardEl].filter(Boolean).map(e=>{const b=e.getBoundingClientRect();return[b.left,b.top,b.right,b.bottom]}).filter(b=>b[2]>b[0])}placed.push(...wlUi)}   // nor under the readouts, the button or an open card
  for(const w of WILD){w.want=0;const R=w.sea?WLD*8:WLD*2;if(!on||w.bad||!w.sea&&camS.d>=WLD||Math.abs(w.x-camS.tx)>R||Math.abs(w.z-camS.tz)>R)continue;const p=proj(w.x,w.g*EX,w.z);if(!p||p[0]<40||p[0]>W-40||p[1]<120||p[1]>Hh-20)continue;
    Q.push([w.pr+(w.vis?9:0)+(lmk===w?99:0)-Math.hypot(w.x-camS.tx,w.z-camS.tz)/camS.d*4,w,p])}
  Q.sort((a,b)=>b[0]-a[0]);let n=0;for(const[,w,p]of Q){if(n>=WLN)break;if(kinds.has(w.n))continue;const r=[p[0]-36,p[1]-114,p[0]+36,p[1]-12];if(!free_([r[0]-5,r[1]-4,r[2]+5,r[3]+4]))continue;placed.push(r);kinds.add(w.n);n++;w.want=1;w.r_=r;
    if(!w.el){const e=w.el=document.createElement('div');e.className='wl';e.innerHTML=`<span><img width="58" height="58" alt=""><small>${esc(w.n)}</small></span>`;const g=e.querySelector('img');g.onerror=()=>{w.bad=1};g.src=wildPic(w,'small');labEl.appendChild(e);e.offsetWidth}
    w.el.style.transform=`translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`}
  let key=EX.toFixed(3);for(const w of WILD){if(w.want!==w.vis){w.vis=w.want;w.el.style.opacity=w.want;if(!w.want){const e=w.el;w.el=null;setTimeout(()=>e.remove(),400)}}if(w.vis)key+=w.id+(lmk===w?'!':'')+','}
  if(!on)key='';if(key===wlKey)return;wlKey=key;const V=[],Ls=[];   // the lit tiles, draped over the ground
  for(const w of WILD)if(w.vis){const N=6,s=w.r*2/N,k=lmk===w?1.5:1,q=(i,j,al)=>{const x=w.x-w.r+i*s,z=w.z-w.r+j*s;return[x,Math.max(0,land(x,z))+(w.sea?4:coarse?5:2.5)/EX,z,al]};
    for(let i=0;i<N;i++)for(let j=0;j<N;j++){const al=((i+j)&1?.2:.34)*k,a=q(i,j,al),b=q(i+1,j,al),c=q(i,j+1,al),d=q(i+1,j+1,al);V.push(...a,...c,...b,...b,...c,...d)}
    for(let i=0;i<N;i++)for(const[a,b]of[[q(i,0,1),q(i+1,0,1)],[q(i,N,1),q(i+1,N,1)],[q(0,i,1),q(0,i+1,1)],[q(N,i,1),q(N,i+1,1)]])Ls.push(...a,...b)}
  wlT=V.length/4;for(const v of Ls)V.push(v);wlN=V.length/4;gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,wlBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(V),gl.DYNAMIC_DRAW)}
function drawWild(t,Nn,setC){if(!wlN||!wildOn())return;gl.useProgram(LN.p);setC(LN.U);gl.bindVertexArray(wlVao);gl.uniform1f(LN.U.lift,0);gl.uniform1f(LN.U.ef,0);gl.uniform1f(LN.U.bl,0);gl.uniform1f(LN.U.fd,0);
  gl.uniform3f(LN.U.col,1,.86,.3);gl.uniform1f(LN.U.am,reduce?1:.88+.12*Math.sin(t*2.6));gl.drawArrays(gl.TRIANGLES,0,wlT);gl.uniform1f(LN.U.am,1);gl.drawArrays(gl.LINES,wlT,wlN-wlT)}
const wildAt=(x,y)=>WILD.find(w=>w.vis&&w.r_&&x>w.r_[0]&&x<w.r_[2]&&y>w.r_[1]&&y<w.r_[3]+10)||null;
function wildCard(w){document.body.classList.add('following');hlN=0;const u='https://www.inaturalist.org/observations/'+ +w.id;
  cardEl.querySelector('div').innerHTML=`<img class="wild" src="${wildPic(w,'medium')}" alt="${esc(w.n)}"><b>${esc(w.n)}</b>${w.sci!==w.n?`<p><em>${esc(w.sci)}</em></p>`:''}<p>Seen ${wildWhen(w.on)}</p><small><a href="${u}" target="_blank" rel="noopener">This sighting on iNaturalist</a><br>Photo: ${esc(w.by)}, ${esc(w.lic)}</small>`;
  cardEl.hidden=false;cardEl.scrollTop=0}
// what is going on in the city (city.mjs): the power out, streets closed for a market or a run, wildfires, games, and the space station
let NOW={},nwKey='',nwEX=0,NWR=[],OUTS=[],EVS=[],FIRES=[],CROWD=[],DARK=new Float32Array(24),DARK0=new Float32Array(24),ORB=null,PASS=null,psAt=0;const nwVao=gl.createVertexArray(),nwBuf=gl.createBuffer();
gl.bindVertexArray(nwVao);gl.bindBuffer(gl.ARRAY_BUFFER,nwBuf);{const l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0)}
const inside=(P,x,z)=>{let c=false;for(let i=0,j=P.length-1;i<P.length;j=i++)if((P[i][1]>z)!==(P[j][1]>z)&&x<(P[j][0]-P[i][0])*(z-P[i][1])/(P[j][1]-P[i][1])+P[i][0])c=!c;return c};
const xzs=a=>{const o=[];for(let i=0;i+1<a.length;i+=2)o.push(toXZ(a[i+1],a[i]));return o};
const clockAt=s=>new Date(s*1000).toLocaleTimeString('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'}).replace(':00','');
async function pollNow(){if(document.hidden&&nwKey)return;let d=null;try{const r=await fetch('/city.json');if(r.ok)d=await r.json()}catch(e){}
  if(d)NOW=d;setNow(PREVIEW?demoCity(NOW):NOW)}
function setNow(D){const now=Date.now()/1000,ok=(k,age)=>D[k]&&now-D[k].at<age?D[k].d:[];   // too old to be news: gone
  for(const v of VEN){const g=ok('game',7200).filter(q=>q[0]===v.id).sort((a,b)=>(b[2]==='in')-(a[2]==='in')||(b[2]==='pre')-(a[2]==='pre'))[0],L=v.L,cap=g?g[3]:L.cap;v.on=g&&g[2]==='in';
    if(v.cap!==cap){v.cap=cap;L.el.querySelector('span').innerHTML=esc(L.n)+`<small>${esc(cap)}</small>`;L.w=0}L.t=v.on?1:2;L.el.classList.toggle('minor',L.t>1)}
  const iss=D.iss&&now-D.iss.at<6*86400&&D.iss.d;if(iss&&iss.length===2&&(!ORB||ORB.k!==iss[0]))ORB={...orbit(iss),k:iss[0]},psAt=0;
  if(ORB&&Date.now()>psAt){PASS=nextPass(ORB,Date.now()-60000);psAt=PASS?PASS.to+60000:Date.now()+36e5}
  const wr=document.getElementById('issw');if(wr){wr.hidden=!PASS;if(PASS)document.getElementById('iss').textContent=PASS.from<=Date.now()?'overhead now':(new Date(PASS.from).toLocaleDateString('en-US',{timeZone:'America/Los_Angeles'})===new Date().toLocaleDateString('en-US',{timeZone:'America/Los_Angeles'})?'':new Date(PASS.from).toLocaleDateString('en-US',{timeZone:'America/Los_Angeles',weekday:'short'})+' ')+clockAt(PASS.from/1000)}
  const ev=ok('ev',129600).filter(q=>q[2]<=now&&q[3]>now),out=ok('out',3600),fire=ok('fire',21600),key=JSON.stringify([ev,out,fire]);if(key===nwKey)return;nwKey=key;
  OUTS=out.map(([n,back,pl,a])=>{const P=xzs(a);let A=0,cx=0,cz=0;P.forEach(([x,z],i)=>{const[u,v]=P[(i+1)%P.length],k=x*v-u*z;A+=k;cx+=(x+u)*k;cz+=(z+v)*k});if(Math.abs(A)<1)return null;cx/=3*A;cz/=3*A;
    const xs=P.map(p=>p[0]),zs=P.map(p=>p[1]);return{n,back,pl,P,x:cx,z:cz,r:Math.sqrt(Math.abs(A)/2/Math.PI),b:[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)]}}).filter(Boolean);
  EVS=ev.map(([n,k,a,b,L])=>{const S=L.map(xzs).filter(l=>l.length>1),pts=S.flat(),long=b-a>72000;return pts.length?{n,k,a,b,S,long,x:pts.reduce((s,p)=>s+p[0],0)/pts.length,z:pts.reduce((s,p)=>s+p[1],0)/pts.length}:null}).filter(Boolean);
  // a label belongs on the street, not in the middle of the block
  for(const e of EVS){let bd=1e9,m=null;for(const l of e.S)for(let i=1;i<l.length;i++){const x=(l[i][0]+l[i-1][0])/2,z=(l[i][1]+l[i-1][1])/2,d=Math.hypot(x-e.x,z-e.z);if(d<bd){bd=d;m=[x,z]}}[e.x,e.z]=m}
  FIRES=fire.map(([n,ac,ct,at,la,lo,G])=>{const[x,z]=toXZ(la,lo);const g=G.map(xzs),r=Math.sqrt(ac*4047/Math.PI),E=[];for(const P of g.slice(0,4)){let c=0;const st=Math.max(60,r*.075);P.forEach((a,i)=>{const b=P[(i+1)%P.length],L=Math.hypot(b[0]-a[0],b[1]-a[1]);for(;c<L;c+=st)E.push([a[0]+(b[0]-a[0])*c/L,a[1]+(b[1]-a[1])*c/L]);c-=L})}return{n,ac,ct,at,x,z,G:g,E,r}});
  // the crowd: each person strolls up and down a stretch of the closed street, or runs along it
  CROWD=[];for(const e of EVS){if(e.long)continue;for(const l of e.S)for(let i=1;i<l.length;i++){const[x0,z0]=l[i-1],dx=l[i][0]-x0,dz=l[i][1]-z0,L=Math.hypot(dx,dz);if(L<4)continue;const n=Math.min(60,Math.round(L/(e.k==='street'?9:e.k==='block'?6:3.4)));
    for(let k=0;k<n;k++)CROWD.push({x0,z0,dx:dx/L,dz:dz/L,L,s:rnd()*L*2,v:e.k==='run'?3.1:.35+rnd()*.8,o:(rnd()-.5)*(e.k==='market'?4:9),run:e.k==='run',c:[[1,.45,.3],[1,.85,.4],[.95,.97,1],[.45,.8,1],[1,.6,.8],[.6,.95,.6]][rnd()*6|0],p:rnd()*6})}}
  nwEX=0;for(let i=LM.length;i--;)if(LM[i].now){LM[i].el.remove();LM.splice(i,1)}
  const mark=(n,sub,x,z,r,t,cl='')=>{const el=document.createElement('div');el.className='lm now '+cl;el.innerHTML=`<i></i><span>${esc(n)}<small>${esc(sub)}</small></span>`;labEl.appendChild(el);LM.push({n:'~'+n,x,z,g:land(x,z),r,t,off:1,now:1,el,vis:0,occ:0})};
  for(const f of FIRES)mark(f.n+(/fire|complex/i.test(f.n)?'':' Fire'),`${f.ac.toLocaleString('en-US')} acres${f.ct!=null?` · ${f.ct}% contained`:''}`,f.x,f.z,120000,1,'fire');
  for(const o of OUTS.slice(0,12))mark(o.pl?'Planned power cut':'Power out',outText(o),o.x,o.z,o.n>=1000?60000:o.n>=200?26000:9000,1);
  for(const e of EVS)mark(e.n,(e.long?'street closed until ':'until ')+(e.b-now>72000?new Date(e.b*1000).toLocaleDateString('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric'}):clockAt(e.b)),e.x,e.z,e.k==='street'||e.long?3200:9000,1)}
const outText=o=>{const now=Date.now()/1000;return`${o.n.toLocaleString('en-US')} customers${o.back>now?` · back ~${o.back-now>72000?new Date(o.back*1000).toLocaleDateString('en-US',{timeZone:'America/Los_Angeles',weekday:'short'})+' ':''}${clockAt(o.back)}`:''}`};
// the eight outages nearest the view, as circles, for the buildings to go dark in
function darkSpots(){if(OUTS.length&&camS)[...OUTS].sort((a,b)=>Math.hypot(a.x-camS.tx,a.z-camS.tz)-Math.hypot(b.x-camS.tx,b.z-camS.tz)).slice(0,8).forEach((o,i)=>DARK.set([o.x,o.z,o.r*1.08],i*3));for(let i=Math.min(8,OUTS.length);i<8;i++)DARK[i*3+2]=0;return DARK}
function buildNow(){nwEX=EX;NWR=[];const V=[],Y=(x,z,h)=>land(x,z)+h/EX,line=(P,h,al,close)=>{const n=P.length-(close?0:1);for(let i=0;i<n;i++){const[ax,az]=P[i],[bx,bz]=P[(i+1)%P.length],k=Math.max(1,Math.ceil(Math.hypot(bx-ax,bz-az)/40));
    for(let e=0;e<k;e++)for(const u of[e/k,(e+1)/k]){const x=ax+(bx-ax)*u,z=az+(bz-az)*u;V.push(x,Y(x,z,h),z,al)}}},end=(mode,c,am,o={})=>{const s=NWR.length?NWR[NWR.length-1].e:0,e=V.length/4;if(e>s)NWR.push({s,e,mode,c,am,...o})};
  // a shape filled in, row by row, lying on the ground
  const fill=(P,rows,h,al)=>{const zs=P.map(p=>p[1]),z0=Math.min(...zs),st=(Math.max(...zs)-z0)/rows;for(let j=0;j<rows;j++){const a=z0+j*st,b=a+st,m=a+st/2,X=[];for(let i=0;i<P.length;i++){const[x1,y1]=P[i],[x2,y2]=P[(i+1)%P.length];if((y1>m)!==(y2>m))X.push(x1+(x2-x1)*(m-y1)/(y2-y1))}X.sort((p,q)=>p-q);
    for(let i=0;i+1<X.length;i+=2){const n=Math.max(1,Math.ceil((X[i+1]-X[i])/Math.max(30,st)));for(let k=0;k<n;k++){const x=X[i]+(X[i+1]-X[i])*k/n,u=X[i]+(X[i+1]-X[i])*(k+1)/n,p=[x,Y(x,a,h),a,al],q=[u,Y(u,a,h),a,al],r=[x,Y(x,b,h),b,al],s=[u,Y(u,b,h),b,al];V.push(...p,...r,...q,...q,...r,...s)}}}};
  for(const f of FIRES)for(const g of f.G)fill(g,60,4,.62);end(gl.TRIANGLES,[.13,.07,.05],1);
  for(const o of OUTS)fill(o.P,o.r>300?40:16,3,1);end(gl.TRIANGLES,[.01,.02,.03],1,{night:1});
  // no power: the outline, and hatching across what it covers
  for(const o of OUTS){line(o.P,5,.95,true);const st=Math.max(16,o.r/9),[x0,z0,x1,z1]=o.b;for(let c=x0-(z1-z0);c<x1;c+=st){let a=null;const n=Math.ceil((z1-z0)/st*2);for(let i=0;i<=n;i++){const z=z0+(z1-z0)*i/n,x=c+(z-z0),q=inside(o.P,x,z);if(q&&a)V.push(a[0],Y(a[0],a[1],5),a[1],.42,x,Y(x,z,5),z,.42);a=q?[x,z]:null}}}
  end(gl.LINES,[1,.72,.2],1,{pulse:1});
  for(const e of EVS)for(const l of e.S)for(const o of[-4.6,4.6])line(l.map(([x,z],i)=>{const[ax,az]=l[Math.max(0,i-1)],[bx,bz]=l[Math.min(l.length-1,i+1)],L=Math.hypot(bx-ax,bz-az)||1;return[x-(bz-az)/L*o,z+(bx-ax)/L*o]}),1.2,.95);
  end(gl.LINES,[1,.8,.42],1,{fd:14000});
  // stalls down both sides of a market or a fair
  const tents=[[],[]];let nT=0;for(const e of EVS)if(!e.long&&(e.k==='market'||e.k==='fair'))for(const l of e.S)for(let i=1;i<l.length;i++){const[ax,az]=l[i-1],dx=l[i][0]-ax,dz=l[i][1]-az,L=Math.hypot(dx,dz),ux=dx/L,uz=dz/L;for(let s=5;s<L-4&&nT<(coarse?120:320);s+=5.6)for(const q of[-1,1]){nT++;tents[(nT>>1)%2].push([ax+ux*s-uz*q*4.4,az+uz*s+ux*q*4.4,ux,uz])}}
  tents.forEach((T,i)=>{for(const[x,z,ux,uz]of T){const y=land(x,z),w=2,c=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>[x+ux*w*a-uz*w*b,z+uz*w*a+ux*w*b]);c.forEach(([px,pz],k)=>{const[qx,qz]=c[(k+1)%4],al=[.98,.8,.9,.7][k];V.push(px,y+2.7/EX,pz,al,qx,y+2.7/EX,qz,al,x,y+4.6/EX,z,al)})}
    end(gl.TRIANGLES,i?[.98,.97,.93]:[1,.45,.32],1,{fd:7000,lit:1})});
  for(const f of FIRES)for(const g of f.G)for(const h of[6,10,15,21])line(g,h,1.15-h/30,true);end(gl.LINES,[1,.36,.1],1,{pulse:1});
  gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,nwBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(V),gl.DYNAMIC_DRAW)}
function drawCity(t,Nn,setC){if(!nwKey||!(OUTS.length+EVS.length+FIRES.length))return;if(Math.abs(EX-nwEX)>.002)buildNow();if(!NWR.length)return;
  gl.useProgram(LN.p);setC(LN.U);gl.bindVertexArray(nwVao);gl.uniform1f(LN.U.lift,0);gl.uniform1f(LN.U.ef,1);gl.uniform1f(LN.U.bl,0);
  for(const q of NWR){const k=q.lit?1-.45*Nn:1;gl.uniform1f(LN.U.fd,q.fd||0);gl.uniform3f(LN.U.col,...q.c.map(v=>v*k));gl.uniform1f(LN.U.am,q.night?.12+.5*Nn:q.pulse&&!reduce?.82+.18*Math.sin(t*2.2):q.am);if(q.lit)gl.depthMask(true);gl.drawArrays(q.mode,q.s,q.e-q.s);if(q.lit)gl.depthMask(false)}gl.uniform1f(LN.U.fd,0)}
function stepCity(t0,put,Nn,eye,room){const t=reduce?20:t0;
  if(CROWD.length&&camS.d<7000){const far=5200;let n=0;for(const q of CROWD){if(n>(coarse?260:800)||room()<60)break;const u=(q.s+t*q.v)%(q.L*2),s=u>q.L?2*q.L-u:u,x=q.x0+q.dx*s-q.dz*q.o,z=q.z0+q.dz*s+q.dx*q.o,d=Math.hypot(x-eye[0],eye[1],z-eye[2]);if(d>far)continue;n++;
      put(x,land(x,z)+(1.3+(q.run?Math.abs(Math.sin(t*7+q.p))*.6:0))/EX,z,Math.max(2.2,Math.min(9,2300/d)),...q.c,(.9-.25*Nn)*(1-sm(far*.7,far,d)))}}
  FIRES.forEach((f,i)=>{const d=Math.hypot(f.x-eye[0],eye[1],f.z-eye[2]);if(d>90000)return;const P=f.E.length?f.E:null,n=P?Math.min(P.length,coarse?60:150):1,z=Math.max(6,Math.min(46,150000/d));
    for(let k=0;k<n&&room()>4;k++){const[x,y]=P?P[Math.floor(k*P.length/n)]:[f.x,f.z],fl=reduce?.7:.6+.4*Math.sin(t*(4+k%5)+k*2.4);put(x,land(x,y)+(8+z*.1)/EX,y,z*(.6+.55*fl)*(.7+.6*((k*7)%5)/5),1,.24+.2*fl,.02,.9*fl);if(k%2)put(x,land(x,y)+10/EX,y,z*.4,1,.75,.3,.9*fl)}
    // smoke, leaning with the wind
    const R=Math.max(160,f.r),ws=Math.max(1.5,SW.ws),wl=Math.hypot(SW.wu,SW.wv)||1,K=i<3?(coarse?40:110):0;for(let k=0;k<K&&pfN<PUF;k++){const[r0,r1,r2,r3]=PFR[(k+i*61)%PUF],u=(r0+t/(46+r1*30))%1,x=f.x+(r2-.5)*R*1.3+SW.wu/wl*u*ws*420,y=f.z+(r3-.5)*R*1.3+SW.wv/wl*u*ws*420,g=land(x,y);
      pfA.set([x,g+(30+u*(900+r1*600))/EX,y,R*.3+u*R*.8+110,.62*Math.sin(Math.PI*Math.min(1,u*1.05))*(1-u*.35),r1,g-60/EX],pfN*7);pfN++}});
  // whales blow now and then
  if(WILD.length&&wildOn())for(const w of WILD)if(w.vis&&/whale/i.test(w.n)&&!w.g&&room()>14){const d=Math.hypot(w.x-eye[0],eye[1],w.z-eye[2]),u=reduce?.35:((t+(w.id%50)*.3)%6.5)/2.6;if(u<1)for(let k=0;k<12;k++){const h=k/11,a=k*2.4;put(w.x+Math.cos(a)*(2+h*9)*(.5+u),(3+h*34*Math.sin(Math.min(1,u*1.6)*1.57))/EX,w.z+Math.sin(a)*(2+h*9)*(.5+u),Math.max(3,Math.min(20,(5200+h*7000)/d)),.92,.97,1,.75*(1-u))}}}
// what the locals know (locals.js)
const drawWave=makeWave({gl,prog,COMMON,PATCH}),LC=makeLocals({gl,prog,COMMON,toXZ,land,coarse,earcut}),lmOf=n=>LM.find(L=>L.n===n),KARL=lmOf('Karl the Fog'),FLK=lmOf('The wild parrots'),SRN=lmOf('This is a test'),MAV=lmOf('Mavericks'),WHQ=[];
const capOf=(L,c)=>{if(L.cap===c)return;L.cap=c;L.el.querySelector('span').innerHTML=esc(L.n)+(c?`<small>${esc(c)}</small>`:'');L.w=0};
const KSP=[[37.8155,-122.4830],[37.7880,-122.5110],[37.7600,-122.5080],[37.7560,-122.4620]].map(q=>toXZ(...q)),SRNS=[[37.8023,-122.4058],[37.7925,-122.4160],[37.7793,-122.4193],[37.7544,-122.4477],[37.7599,-122.4269],[37.7694,-122.4862],[37.7430,-122.4860],[37.7390,-122.4165],[37.7780,-122.4960],[37.7195,-122.4400]].map(q=>toXZ(...q));
let lcT=0,srnA=-1,srN=0;const srA=new Float32Array(SRNS.length*3*48*24),srVao=gl.createVertexArray(),srBuf=gl.createBuffer();
gl.bindVertexArray(srVao);gl.bindBuffer(gl.ARRAY_BUFFER,srBuf);gl.bufferData(gl.ARRAY_BUFFER,srA.byteLength,gl.DYNAMIC_DRAW);{const l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0)}
function stepLocals(t0,dt,put,Nn,eye,room){const t=reduce?17:t0,sea=FORCE==='mavericks'?{h:4.6,t:17,dir:290}:WA.sw,big=sea.h>=2.7&&sea.t>=13&&sea.dir>=250&&sea.dir<=325;
  if(t0-lcT>1||t0<lcT){lcT=t0;
    // Karl: only real fog counts, and the label sits on the thickest of it. Not when it rains
    let b=0,at=null;for(const q of KSP){const f=fogAt(...q);if(f>b+.04){b=f;at=q}}const real=sunAt==null&&SW.k>.5&&b>.5&&SW.rain<.2,on=FORCE==='karl'||real;KARL.hide=!on;
    if(on){if(!real)at=KSP[0];if(KARL.x!==at[0]){KARL.x=at[0];KARL.z=at[1]}KARL.g=0;KARL.hm=real?Math.max(120,SW.top*.8):190;const h=+new Date().toLocaleString('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',hourCycle:'h23'});capOf(KARL,h>=5&&h<11?'sleeping in':h<15?'not leaving':h<21?'rolling in':'tucking the city in')}
    MAV.r=big?16000:12000;capOf(MAV,big?`breaking · ${(sea.h/.3048).toFixed(0)} ft swell, ${Math.round(sea.t)} s${FORCE==='mavericks'?' (demo)':''}`:WA.sw.h?`${(WA.sw.h/.3048).toFixed(0)} ft swell · quiet`:'big-wave break');
    // Tuesday, noon
    const n=new Date(new Date().toLocaleString('en-US',{timeZone:'America/Los_Angeles'})),sec=n.getHours()===12&&n.getDay()===2?n.getMinutes()*60+n.getSeconds():-1;srnA=FORCE==='siren'?t0%60:sec>=0&&sec<90?sec:-1;SRN.hide=srnA<0}
  LC.cars.length=0;for(const q of WHQ)LC.cars.push(q);WHQ.length=0;
  LC.step({t,dt:reduce?0:dt,eye,night:Nn,ws:SW.ws,sea,breaking:big,depth:-elevA(...LC.XZ.mavericks),game:GAME&&GAME.state==='Live',homer:t0-HRT,put,room,px:2*Math.tan(FOV/2)/Hh,EX});
  FLK.hide=!LC.flock;if(LC.flock){FLK.x=LC.flock.x;FLK.z=LC.flock.z;FLK.g=LC.flock.g;FLK.hm=LC.flock.h}
  // the siren: rings going out over the city from ten hills
  srN=0;if(srnA>=0&&!reduce){let k=0;for(const[x,z]of SRNS)for(let r=0;r<3;r++){const u=((t0/4.2+r/3)%1),R=60+u*1500,al=.9*(1-u)*(1-u);const w=Math.max(9,camS.d*.0032),Q=[];for(let i=0;i<48;i++){const a=i/48*6.2832,px=x+Math.cos(a)*R,pz=z+Math.sin(a)*R,y=land(px,pz)+34/EX;Q.push([px,y,pz,px+Math.cos(a)*w,pz+Math.sin(a)*w])}
      for(let i=0;i<48;i++){const a=Q[i],b=Q[(i+1)%48];for(const v of[[a[0],a[1],a[2],0],[a[3],a[1],a[4],al],[b[3],b[1],b[4],al],[a[0],a[1],a[2],0],[b[3],b[1],b[4],al],[b[0],b[1],b[2],0]]){srA.set(v,k);k+=4}}}srN=k/4}}
function drawSiren(setC){if(!srN)return;gl.useProgram(LN.p);setC(LN.U);gl.bindVertexArray(srVao);gl.bindBuffer(gl.ARRAY_BUFFER,srBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,srA,0,srN*4);gl.uniform1f(LN.U.lift,0);gl.uniform1f(LN.U.ef,0);gl.uniform1f(LN.U.fd,0);gl.uniform1f(LN.U.bl,0);gl.uniform3f(LN.U.col,1,.8,.4);gl.uniform1f(LN.U.am,1);gl.drawArrays(gl.TRIANGLES,0,srN)}
const waymoAt=(x,z)=>LC.cars.some(c=>Math.hypot(c[0]-x,c[1]-z)<9)?'<br>Waymo · <b>nobody</b> at the wheel':'';
const cityAt=(x,z)=>{for(const o of OUTS)if(x>o.b[0]&&x<o.b[2]&&z>o.b[1]&&z<o.b[3]&&inside(o.P,x,z))return`<br><b>${o.pl?'Planned power cut':'Power out'}</b><br><small>${esc(outText(o))}</small>`;
  let b=null,bd=Math.max(12,camS.d*.006);for(const e of EVS)for(const l of e.S)for(let i=1;i<l.length;i++){const[ax,az]=l[i-1],dx=l[i][0]-ax,dz=l[i][1]-az,u=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1))),d=Math.hypot(ax+dx*u-x,az+dz*u-z);if(d<bd){bd=d;b=e}}
  return b?`<br><b>${esc(b.n)}</b><br><small>street closed until ${clockAt(b.b)}</small>`:''};
// the night sky (sky.js). The camera mostly looks down, so the sky itself shows only from low angles; the rest of the time the moon
// lights the land and lays its road across the water, and the station's glint crosses the bay when it passes over
let STARS=null,skT=0,skN=0,skNight=0;const NSK={v:[0,1,0],w:0,s:[0,1,0],sw:0,sun:[0,1,0],lit:0},skVao=gl.createVertexArray(),skBuf=gl.createBuffer();
gl.bindVertexArray(skVao);gl.bindBuffer(gl.ARRAY_BUFFER,skBuf);for(const[n,c,o]of[['a',4,0],['b',2,16]]){const l=gl.getAttribLocation(SK.p,n);gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,c,gl.FLOAT,false,24,o)}
fetch(topo('stars.json')).then(r=>r.ok?r.json():null).then(d=>{STARS=d;skT=0}).catch(()=>{});
const vec=(el,az)=>[Math.cos(el)*Math.sin(az),Math.sin(el),-Math.cos(el)*Math.cos(az)];
function stepSky(t,cov,Nn){const ms=Date.now(),clear=1-.9*cov,demo=sunAt!=null;
  const m=FORCE==='moon'?{v:vec(.42,1.47),el:.42,lit:1}:FORCE==='sky'?{v:vec(.21,1.86),el:.21,lit:.6}:moon(ms),up=sm(-.01,.08,m.el);NSK.v=m.v;NSK.lit=m.lit;NSK.up=up;
  NSK.w=up*Nn*clear*(.12+.88*m.lit*m.lit)*(demo&&FORCE!=='moon'&&FORCE!=='sky'?0:1);
  let s=null;if(FORCE==='sky'||FORCE==='moon'){const u=(t%26)/26,a=-.9+u*1.9;s={v:vec(FORCE==='moon'?.32+.25*Math.sin(u*3.14):.08+.17*Math.sin(u*3.14),(FORCE==='moon'?1.47:2.06)+a*(FORCE==='moon'?1:.7)),el:.3,sun:true}}else if(ORB&&!demo)s=station(ORB,ms);
  NSK.sw=s&&s.sun&&s.el>.03?sm(.03,.15,s.el)*Nn*clear:0;if(NSK.sw)NSK.s=s.v;
  if(t-skT>20||!skT){skT=t;NSK.st=STARS&&(!demo||Nn>.5)?starDirs(STARS,ms):[]}
  NSK.clear=clear;const sp=sunPos(ms);NSK.sun=FORCE==='moon'?vec(-.42,1.47+3.14):FORCE==='sky'?vec(-.6,3.9):vec(sp.el,sp.az);return NSK}
function drawSky(S,xA,yA,Nn,PV,eye){if(Nn<.02&&S.up<.02)return;const V=[];
  if(Nn>.02)for(const[v,m]of S.st||[])V.push(...v,Math.max(2.2,5.4-m*.8),Math.min(1,1.3-m*.17)*Nn*S.clear*Math.min(1,v[1]*6),0);
  if(S.up>.01)V.push(...S.v,coarse?74:92,S.up*(.3+.7*Nn)*S.clear,1);
  if(S.sw>.01)V.push(...S.s,26,S.sw,2);skN=V.length/6;if(!skN)return;
  gl.useProgram(SK.p);gl.uniformMatrix4fv(SK.U.PV,false,PV);gl.uniform3f(SK.U.cam,...eye);gl.uniform3f(SK.U.rgt,...xA);gl.uniform3f(SK.U.upv,...yA);gl.uniform3f(SK.U.sun,...S.sun);gl.uniform1f(SK.U.R,camS.d*2+15000);gl.uniform1f(SK.U.ps,dpr);gl.uniform1i(SK.U.nz,3);
  gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.bindVertexArray(skVao);gl.bindBuffer(gl.ARRAY_BUFFER,skBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(V),gl.DYNAMIC_DRAW);gl.drawArrays(gl.POINTS,0,skN);gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST)}
// freeway traffic: Caltrans sensors' measured speeds, about a quarter of an hour old. A freeway that is moving looks as it always
// has; below 50 mph it turns orange, below 35 red, and the cars there slow down to match (tools/topo/traffic.py, traffic.mjs)
let trHide=false,TRF=null,TRt='',trQ=[[0,0],[0,0]],trK=[],trEX=0;const SLOW=new Map(),tfVao=gl.createVertexArray(),tfBuf=gl.createBuffer();
gl.bindVertexArray(tfVao);gl.bindBuffer(gl.ARRAY_BUFFER,tfBuf);{const l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0)}
async function pollTraffic(){if(document.hidden)return;try{
    if(!TRF)TRF=(await(await fetch(topo('traffic.json'))).json()).map(g=>({...g,w:g.w.map(q=>{for(let i=3;i<q.length;i++)q[i]+=q[i-3];return q})}));
    const r=await fetch('/traffic.json');if(!r.ok)return;const d=await r.json(),mph=new Map(d.s),old=Date.now()/1000-d.at>3600;TRt=d.t;SLOW.clear();trK=[];
    for(const g of TRF){const o=old?[]:g.s.filter(q=>mph.has(q[0])).map(q=>[q[1]*100,mph.get(q[0])]);
      // the speed at a milepost, between the sensors either side; nothing where the nearest working one is over 1.2 miles away
      const at=m=>{let lo=null,hi=null;for(const q of o){if(q[0]<=m)lo=q;else{hi=q;break}}const a=lo?m-lo[0]:1e9,b=hi?hi[0]-m:1e9;if(Math.min(a,b)>120)return 0;return a>240?hi[1]:b>240?lo[1]:(lo[1]*b+hi[1]*a)/(a+b||1)};
      g.v=g.w.map(q=>{const v=new Float32Array(q.length/3);if(o.length)for(let i=0;i<v.length;i++)v[i]=at(q[i*3+2]);return v});
      g.w.forEach((q,j)=>{const v=g.v[j];for(let i=0;i+1<v.length;i++){const m=(v[i]+v[i+1])/2;if(!v[i]||!v[i+1]||m>=50)continue;const k=i*3,ax=q[k],az=q[k+1],bx=q[k+3],bz=q[k+4],L=Math.hypot(bx-ax,bz-az);if(L<1)continue;
        trK.push([ax,az,bx,bz,v[i],v[i+1],m]);
        for(let s=0;s<=L;s+=45){const x=ax+(bx-ax)*s/L,z=az+(bz-az)*s/L,c=Math.floor(x/60)*100003+Math.floor(z/60);if(!SLOW.has(c))SLOW.set(c,[]);SLOW.get(c).push(x,z,(bx-ax)/L,(bz-az)/L,m)}}})}
    trEX=0}catch(e){}}
const slowAt=(x,z,hx,hz)=>{let b=0,bd=45;const i=Math.floor(x/60),j=Math.floor(z/60);for(let a=-1;a<2;a++)for(let c=-1;c<2;c++){const l=SLOW.get((i+a)*100003+j+c);if(l)for(let k=0;k<l.length;k+=5)if(l[k+2]*hx+l[k+3]*hz>0){const d=Math.hypot(l[k]-x,l[k+1]-z);if(d<bd){bd=d;b=l[k+4]}}}return b?Math.max(.1,b/65):1};
function drawTraffic(Nn,setC){if(trHide||!trK.length)return;
  if(Math.abs(EX-trEX)>.002){trEX=EX;const V=[];trQ=[1,0].map(red=>{const Ls=[],s=V.length/4;
      for(const[ax,az,bx,bz,v0,v1,m]of trK){if((m<35?1:0)!==red)continue;const L=Math.hypot(bx-ax,bz-az),nx=-(bz-az)/L*9,nz=(bx-ax)/L*9,al=v=>red?.95:Math.max(.25,Math.min(.9,(56-v)/20)),y=(x,z)=>{const d=deckAt(x,z);return d!=null?(d+2.5)/EX:land(x,z)+3/EX},p=[ax,y(ax,az),az,al(v0)],q=[bx,y(bx,bz),bz,al(v1)],
        f=(r,k)=>V.push(r[0]+nx*k,r[1],r[2]+nz*k,r[3]);f(p,-1);f(p,1);f(q,1);f(p,-1);f(q,1);f(q,-1);Ls.push(...p,...q)}
      const n=V.length/4-s;for(const v of Ls)V.push(v);return[s,n,Ls.length/4]});gl.bindBuffer(gl.ARRAY_BUFFER,tfBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(V),gl.DYNAMIC_DRAW)}
  gl.useProgram(LN.p);setC(LN.U);gl.bindVertexArray(tfVao);gl.uniform1f(LN.U.lift,0);gl.uniform1f(LN.U.ef,0);gl.uniform1f(LN.U.bl,0);gl.uniform1f(LN.U.fd,0);gl.uniform1f(LN.U.am,.95);
  trQ.forEach(([s,n,l],i)=>{gl.uniform3f(LN.U.col,...(i?[1,.47,.1]:[1,.13,.16]));if(n)gl.drawArrays(gl.TRIANGLES,s,n);if(l)gl.drawArrays(gl.LINES,s+n,l)})}
const trafAt=(x,z)=>{if(!TRF)return'';let b=null,bd=Math.max(28,camS.d*.01);for(const g of TRF)if(g.v)g.w.forEach((q,j)=>{for(let i=0;i+1<g.v[j].length;i++){if(!g.v[j][i])continue;const k=i*3,dx=q[k+3]-q[k],dz=q[k+4]-q[k+1],u=Math.max(0,Math.min(1,((x-q[k])*dx+(z-q[k+1])*dz)/(dx*dx+dz*dz||1))),d=Math.hypot(q[k]+dx*u-x,q[k+1]+dz*u-z);if(d<bd){bd=d;b=[g,g.v[j][i]]}}});
  if(!b)return'';const[g,v]=b,[h,m]=TRt.split(':').map(Number);return`<br>${g.f==='101'?'US 101':['80','280','380','580','680','780','880','980','238'].includes(g.f)?'I-'+g.f:'CA '+g.f} ${{N:'north',S:'south',E:'east',W:'west'}[g.d]} · <b>${Math.round(v)}</b> mph<br><small>measured at ${h%12||12}:${String(m).padStart(2,'0')} ${h<12?'AM':'PM'}</small>`};
// trouble on the highways: a coral dot that pulses is an incident, a steady amber one a closure (roads.mjs). While exploring only
let ROADS=[];const roadsOn=()=>!!free&&camS.d<45000&&ROADS.length;
async function pollRoads(){if(document.hidden||!free)return;try{const r=await fetch('/roads.json');if(!r.ok)return;const d=await r.json();
    ROADS=Date.now()/1000-d.at>2400?[]:[...d.c.map(q=>[0,q]),...d.i.map(q=>[1,q])].map(([now,[la,lo,what,road,more]])=>{const[x,z]=toXZ(la,lo),dk=deckAt(x,z);return{x,z,now,what,road,more,y:dk,g:land(x,z)}})}catch(e){}}
function stepRoads(t,put,Nn,room){if(!roadsOn()||room()<ROADS.length*2)return;const f=Math.min(1,(45000-camS.d)/15000);
  ROADS.forEach((q,i)=>{const y=q.y!=null?(q.y+6)/EX:q.g+7/EX;if(q.now){const u=reduce?.35:(t*.55+i*.37)%1;put(q.x,y,q.z,11+15*u,1,.25,.16,.5*(1-u)*f);put(q.x,y,q.z,9.5,1,.3,.2,.95*f)}else put(q.x,y,q.z,8,1,.7,.12,.85*f)})}
const roadAt=(x,z)=>{if(!roadsOn())return'';let b=null,bd=Math.max(20,camS.d*.016);for(const q of ROADS){const d=Math.hypot(q.x-x,q.z-z)-(q.now?1:0);if(d<bd){b=q;bd=d}}return b?`<br><b>${esc(b.what)}</b> · ${esc(b.road)}<br><small>${b.now?'reported '+esc(b.more):esc(b.more)}</small>`:''};
function drawEvents(t,Nn,setC){const ec=HOL.xmas&&ecN&&Nn>.05;if(!ec&&!qkN)return;
  gl.useProgram(LN.p);setC(LN.U);gl.uniform1f(LN.U.lift,0);gl.uniform1f(LN.U.ef,1);gl.uniform1f(LN.U.fd,0);gl.uniform1f(LN.U.bl,0);
  if(ec){if(Math.abs(EX-ecEX)>.002)outlineEC();gl.bindVertexArray(ecVao);gl.uniform3f(LN.U.col,1,.86,.58);gl.uniform1f(LN.U.am,Nn);gl.drawArrays(gl.LINES,0,ecN)}
  if(qkN){gl.uniform3f(LN.U.col,1,.42,.29);gl.uniform1f(LN.U.am,1);gl.bindVertexArray(qkVao);gl.drawArrays(gl.LINES,0,qkN);
    if(!reduce&&QK.length){const V=[],now=Date.now();   // the last day's quakes, and always the latest one, send rings out; a quake minutes old sends them far
      QK.filter((q,i)=>!i||q.big&&now-q.at<864e5).slice(0,8).forEach((q,i)=>{const new_=now-q.at<18e5,R=q.r*(new_?9:3.2);for(let w=0;w<2;w++){const u=(t/(new_?3.2:5)+w*.5+i*.31)%1,r=q.r*.4+u*R,al=(1-u)*(1-u)*(new_?1:.75);
        for(let k=0;k<56;k++)for(const e of[k,k+1]){const a=e/56*6.28319,x=q.x+Math.cos(a)*r,z=q.z+Math.sin(a)*r;V.push(x,Math.max(0,land(x,z))+14,z,al)}}});
      gl.bindVertexArray(pqVao);gl.bindBuffer(gl.ARRAY_BUFFER,pqBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(V),gl.DYNAMIC_DRAW);gl.drawArrays(gl.LINES,0,V.length/4)}}}
let ecEX=0;function outlineEC(){const V=[];ecEX=EX;for(const[p,b,h]of ECB){const n=p.length/2;for(let k=0;k<n;k++){const x=p[k*2],z=p[k*2+1],j=(k+1)%n,k0=(k+n-1)%n,x2=p[j*2],z2=p[j*2+1],
    ax=x-p[k0*2],az=z-p[k0*2+1],bx=x2-x,bz=z2-z,turn=Math.abs(ax*bz-az*bx)/(Math.hypot(ax,az)*Math.hypot(bx,bz)+1e-6);
    const y=b+h/EX;V.push(x,y,z,1,x2,y,z2,1);if(turn>.3)V.push(x,b+3/EX,z,.9,x,y,z,.9)}}
  ecN=V.length/4;gl.bindBuffer(gl.ARRAY_BUFFER,ecBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(V),gl.STATIC_DRAW)}
const quakeAt=(x,z)=>{let b=null,bd=1e9;for(const q of QK){const d=Math.hypot(q.x-x,q.z-z);if(d<Math.max(q.r*1.2,camS.d*.02)&&d<bd){b=q;bd=d}}if(!b)return'';const s=quakeText(b);return`<br><b>${s.mag}</b> earthquake · ${esc(s.when)}<br><small>${esc(s.place)} · ${b.km.toFixed(0)} km deep</small>`};
async function pollQuakes(){if(document.hidden)return;const d=await fetchQuakes();if(!d)return;
  QK=d.map(q=>{const[x,z]=toXZ(q.lat,q.lon);return{...q,x,z,r:150*Math.pow(1.9,q.mag)}}).sort((a,b)=>b.at-a.at);const V=[];
  // in a swarm only the strongest draw full rings; the rest are small marks, or a hundred of them would be a scribble
  const big=[];for(const q of[...QK].sort((a,b)=>b.mag-a.mag))if(big.every(p=>Math.hypot(p.x-q.x,p.z-q.z)>Math.max(900,p.r*.8)))big.push(q);
  for(const q of QK){const B=big.includes(q),al=(B?.3:.12)+(B?.6:.25)*Math.max(0,1-(Date.now()-q.at)/6048e5);if(!B)q.r=Math.min(q.r,170);q.big=B;for(const s of B?[1,.86]:[1])for(let k=0;k<40;k++)for(const e of[k,k+1]){const a=e/40*6.28319,x=q.x+Math.cos(a)*q.r*s,z=q.z+Math.sin(a)*q.r*s;V.push(x,Math.max(0,land(x,z))+12,z,al*(s<1?.45:1))}}
  qkN=V.length/4;gl.bindBuffer(gl.ARRAY_BUFFER,qkBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(V),gl.DYNAMIC_DRAW);
  // name the strongest few, one to a swarm (labels show while exploring)
  for(let i=LM.length;i--;)if(LM[i].quake){LM[i].el.remove();LM.splice(i,1)}
  const pick=[];for(const q of[...QK].sort((a,b)=>b.mag-a.mag)){if(pick.length>=5)break;if(q.mag>=2&&pick.every(p=>Math.hypot(p.x-q.x,p.z-q.z)>9000))pick.push(q)}
  for(const q of pick){const s=quakeText(q),el=document.createElement('div');el.className='lm quake';el.innerHTML=`<i></i><span>${s.mag}<small>${esc(s.when)}</small></span>`;labEl.appendChild(el);
    LM.push({n:s.mag,x:q.x,z:q.z,g:Math.max(0,land(q.x,q.z)),r:70000,t:1,off:1,quake:1,el,vis:0,occ:0})}}
async function pollGame(){let wait=18e5;if(!document.hidden){const g=await fetchGame();if(g!==undefined){if(g&&GAME&&g.state==='Live'&&g.hr>GAME.hr)HRT=performance.now()/1000;GAME=g;
      const sp=PARK.el.querySelector('span'),sm=g?`<small>${esc(performance.now()/1000-HRT<16?'home run!':g.cap)}</small>`:'';if(PARK.cap!==sm){PARK.cap=sm;sp.innerHTML=PARK.n+sm;PARK.w=0}PARK.t=g&&g.state==='Live'?1:2;PARK.hot=g&&g.state==='Live'?'projects':PARK.hot0;}
    if(GAME)wait=FORCE==='giants'?4000:GAME.state==='Live'?30000:GAME.state==='Preview'?3e5:18e5}else wait=60000;clearTimeout(gameT);gameT=setTimeout(pollGame,wait)}
async function pollCity(){if(document.hidden)return;const[al,air]=await Promise.all([fetchAlerts(),fetchAir()]);
  const a=document.getElementById('alert');if(a&&al){a.hidden=!al.length;a.innerHTML=esc(al[0]||'').replace(/ (?:from|until|through) .*$/,'<span class="xd">$&</span>');a.title=al.length>1?'Also: '+al.slice(1).join(', '):'Forecast and details at weather.gov'}
  if(air){WX.sk=sm(90,260,air.aqi);const e=document.getElementById('aqi');if(e)e.textContent=air.label}}
regionReady.then(()=>{setTimeout(pollTraffic,coarse?6000:2500);setInterval(pollTraffic,300000);let rdAt=0;setInterval(()=>{if(free&&!document.hidden&&Date.now()-rdAt>300000){rdAt=Date.now();pollRoads()}},2000);setInterval(pollBikes,2000);setInterval(pollWild,2000);pollNow();setInterval(pollNow,60000);pollQuakes();setInterval(pollQuakes,120000);pollGame();pollCity();setInterval(pollCity,300000)});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){pollQuakes();pollCity()}});
// ---------- buildings ----------
// ---------- the rest of the Bay Area: terrain, main roads, buildings 8 m and up ----------
let rVao=null,rN=0,rlVao=null,rlN=0,rbVao=null,rbN=0;
// buildings beyond the city, from region-bld.gz (tools/topo/region.py): 4 km tiles, each its own origin and range of one buffer,
// the ones that show from afar first, so distant tiles can be drawn in part
let rbT=[],aeVao=null,aeN=0,STANDS=[];const TAXI=[];
async function buildRegionBld(){const u=await RBP;if(!u||!RG)return;
  const dv=new DataView(u.buffer),nt=dv.getUint16(0,true),TT=[];let o=2,nr=0,no=0;
  for(let i=0;i<nt;i++,o+=8){const t={i:dv.getInt16(o,true),j:dv.getInt16(o+2,true),r:dv.getUint16(o+4,true),o:dv.getUint16(o+6,true)};nr+=t.r;no+=t.o;TT.push(t)}
  const u8=n=>{const a=u.subarray(o,o+n);o+=n;return a},u16=n=>{const a=u8(n*2),b=new Uint16Array(n);for(let i=0;i<n;i++)b[i]=a[i]|a[i+n]<<8;return b};
  const rx=u16(nr),rz=u16(nr),rl=u8(nr),rw=u8(nr),ra=u8(nr),rh=u8(nr),oc=u8(no),oh=u16(no);let nc=0;for(const c of oc)nc+=c;const od=new Int16Array(u16(nc*2).buffer);
  const DK=12000,V=new Int16Array((nr*8+nc*2+DK)*4),UP=new Int16Array((nr*8+nc*2+DK)*2),I=new Uint32Array(nr*30+nc*9+DK*5),ec=typeof earcut==='function'?earcut:(f=>{const q=[];for(let k=1;k<f.length/2-1;k++)q.push(0,k,k+1);return q}),fl=new Float64Array(512),TS=4000;
  let v=0,ii=0,kr=0,ko=0,kd=0,dk=0,last=performance.now();
  for(const t of TT){const ox=RG.x0+t.i*TS,oz=RG.z0+t.j*TS,T={x:ox,z:oz,s:ii,big:0,n:0,h:0,y:0};let gm=0,hm=0;
    const put=(n,h,deck)=>{let wet=deck?1:0,bs=1e9,hi=0,x0=1e9,x1=-1e9,z0=1e9,z1=-1e9;for(let k=0;k<n;k++){const x=ox+fl[k*2],z=oz+fl[k*2+1];{const e=elevA(x,z),g=Math.max(0,e);if(e<0&&!wet)wet=2;bs=Math.min(bs,g);hi=Math.max(hi,g)}x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z)}
      if(Math.hypot((x0+x1)/2-TACO[0],(z0+z1)/2-TACO[1])<14)return;   // modelled by hand
      if(wet&&!deck&&Math.hypot((x0+x1)/2-HORNET[0],(z0+z1)/2-HORNET[1])<70){h=17;wet=0}   // the aircraft carrier: from the waterline to the flight deck
      if(wet===2&&dk+n*2<=DK){dk+=n*2;const f0=fl.slice(0,n*2),cx=(x0+x1)/2-ox,cz=(z0+z1)/2-oz;   // over water: a low deck, six metres wider all round, for it to stand on
        for(let k=0;k<n;k++){const dx=fl[k*2]-cx,dz=fl[k*2+1]-cz,L=Math.hypot(dx,dz)||1;fl[k*2]+=dx/L*7;fl[k*2+1]+=dz/L*7}put(n,2.1,1);fl.set(f0)}
      hi=Math.min(hi,bs+h*.7);gm=Math.max(gm,bs);hm=Math.max(hm,bs+h);const v0=v;
      for(let j=Math.max(0,Math.floor((z0-RG.z0)/RG.cell));j<=Math.min(RG.nz-1,Math.floor((z1-RG.z0)/RG.cell));j++)for(let i=Math.max(0,Math.floor((x0-RG.x0)/RG.cell));i<=Math.min(RG.nx-1,Math.floor((x1-RG.x0)/RG.cell));i++)RR[j*RG.nx+i]=Math.max(RR[j*RG.nx+i],bs+h);   // roof grid, so the explore camera stays above these too
      for(const hh of[0,h])for(let k=0;k<n;k++){V[v*4]=Math.round(fl[k*2]*5);V[v*4+1]=Math.round(fl[k*2+1]*5);V[v*4+2]=Math.round(bs*4)-(hh?0:4);V[v*4+3]=Math.round(hh*4);UP[v*2+1]=Math.round(h*4);if(hh)UP[v*2]=Math.round((hi-bs)*4);v++}
      for(let k=0;k<n;k++){const k2=(k+1)%n;I[ii++]=v0+k;I[ii++]=v0+k2;I[ii++]=v0+n+k2;I[ii++]=v0+k;I[ii++]=v0+n+k2;I[ii++]=v0+n+k}
      if(n===4){for(const q of[0,1,2,0,2,3])I[ii++]=v0+n+q}else{const tr=ec(fl.subarray(0,n*2));for(let k=0;k<tr.length;k++)I[ii++]=v0+n+tr[k]}};
    for(let q=0;q<t.o;q++){const n=oc[ko],h=oh[ko++]/2;let x=0,z=0;for(let k=0;k<n;k++){x+=od[kd++];z+=od[kd++];fl[k*2]=x/2;fl[k*2+1]=z/2}put(n,h)}
    for(let pass=0;pass<2;pass++){for(let q=0;q<t.r;q++){const e=kr+q,big=rl[e]*rw[e]>3200||rh[e]>24;if(big===!!pass)continue;
        const a=ra[e]*Math.PI/256,c=Math.cos(a),s=Math.sin(a),L=rl[e]/4,W=rw[e]/4,x=rx[e]/8,z=rz[e]/8;
        for(const[k,p,r]of[[0,-L,-W],[1,L,-W],[2,L,W],[3,-L,W]]){fl[k*2]=x+c*p-s*r;fl[k*2+1]=z+s*p+c*r}put(4,rh[e]/2)}
      if(!pass)T.big=ii-T.s}
    kr+=t.r;T.n=ii-T.s;T.y=gm;T.h=hm;rbT.push(T);
    if(performance.now()-last>14){await new Promise(r=>setTimeout(r));last=performance.now()}}
  const vao=gl.createVertexArray();gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,V.subarray(0,v*4),gl.STATIC_DRAW);
  const l=gl.getAttribLocation(B.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.SHORT,false,0,0);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,UP.subarray(0,v*2),gl.STATIC_DRAW);{const u=gl.getAttribLocation(B.p,'up');gl.enableVertexAttribArray(u);gl.vertexAttribPointer(u,2,gl.SHORT,false,0,0)}
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,I.subarray(0,ii),gl.STATIC_DRAW);rbVao=vao;rbN=ii}
async function buildRegion(){const d=await RGP;if(!d)return;const m=d.meta,q=i16(await unz(d.dem)),nx=m.nx,nz=m.nz,D=new Float32Array(nx*nz);
  for(let i=0;i<D.length;i++)D[i]=q[i]/10;
  {const st=[(nz-1)*nx];D[st[0]]=-60;while(st.length){const k=st.pop(),i=k%nx;for(const n of [k-nx,k+nx,i>0?k-1:-1,i<nx-1?k+1:-1])if(n>=0&&n<D.length&&q[n]===0&&D[n]===0){D[n]=-60;st.push(n)}}}
  const S=coarse?2:1,A=new Float32Array(nx*nz*3),h=v=>Math.max(0,v);
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const k=j*nx+i,l=D[j*nx+Math.max(0,i-S)],r=D[j*nx+Math.min(nx-1,i+S)],u=D[Math.max(0,j-S)*nx+i],dn=D[Math.min(nz-1,j+S)*nx+i];
    A[k*3]=D[k];A[k*3+1]=(h(r)-h(l))/(2*S*m.cell);A[k*3+2]=(h(dn)-h(u))/(2*S*m.cell)}
  const idx=[];for(let j=0;j+S<nz;j+=S)for(let i=0;i+S<nx;i+=S){const x=m.x0+i*m.cell,z=m.z0+j*m.cell;
    if(x>=X0&&x+S*m.cell<=X1&&z>=Z0&&z+S*m.cell<=Z1)continue;                 // wholly inside the city tile
    const a=j*nx+i,b=a+S,c=a+S*nx,e=c+S;idx.push(a,c,b,b,c,e)}
  rVao=gl.createVertexArray();gl.bindVertexArray(rVao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,A,gl.STATIC_DRAW);
  let l=gl.getAttribLocation(T.p,'e');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,1,gl.FLOAT,false,12,0);
  l=gl.getAttribLocation(T.p,'g');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,2,gl.FLOAT,false,12,4);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(idx),gl.STATIC_DRAW);rN=idx.length;
  RG={x0:m.x0,z0:m.z0,cell:m.cell,nx,nz,D};RR=new Float32Array(nx*nz);
  // roads, draped on the terrain every ~100 m
  const AL=[.42,.34,.2],lv=[];
  for(const rd of d.roads||[]){const al=AL[rd[0]];let x=0,z=0,px=0,pz=0;for(let k=1;k<rd.length;k+=2){x+=rd[k];z+=rd[k+1];
    if(k>1){const s=Math.max(1,Math.ceil(Math.hypot(x-px,z-pz)/100));for(let u=0;u<s;u++){const ax=px+(x-px)*u/s,az=pz+(z-pz)*u/s,bx=px+(x-px)*(u+1)/s,bz=pz+(z-pz)*(u+1)/s;
      lv.push(ax,land(ax,az)+3,az,al,bx,land(bx,bz)+3,bz,al)}}px=x;pz=z}}
  rlVao=gl.createVertexArray();gl.bindVertexArray(rlVao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(lv),gl.STATIC_DRAW);
  l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0);rlN=lv.length/4;
  // the airfields: taxiways and aprons as thin lines, runways as a pair of edges and a centreline (SFO's and OAK's come with the chart)
  {const v=[];for(const l of d.aero||[]){const k=l[0],P=[];let x=0,z=0;for(let i=1;i<l.length;i+=2){x+=l[i];z+=l[i+1];P.push([x,z]);if(!k&&i>1)TAXI.push([x-l[i],z-l[i+1],x,z])}
    if(k===1&&(Math.hypot(P[0][0]-5020,P[0][1]-17150)<4500||Math.hypot(P[0][0]-19200,P[0][1]-5800)<4500))continue;
    const D=densify(P,60),al=k===1?.85:k?.2:.34,n=nrm(sub(P[P.length-1],P[0]));
    for(const o of k===1?[-14,0,14]:[0])for(let i=1;i<D.length;i++){const a=[D[i-1][0]-n[1]*o,D[i-1][1]+n[0]*o],b=[D[i][0]-n[1]*o,D[i][1]+n[0]*o];v.push(a[0],land(...a)+.6,a[1],al,b[0],land(...b)+.6,b[1],al)}}
   aeN=v.length/4;aeVao=gl.createVertexArray();gl.bindVertexArray(aeVao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(v),gl.STATIC_DRAW);
   l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0)}
  STANDS=d.stands||[];
  // the outlying labels now have ground to stand on, and the peaks a summit to find
  for(const L of LM)if(L.off){if(L.peak){let best=-1e9,bx=L.x,bz=L.z;for(let a=-360;a<=360;a+=40)for(let b=-360;b<=360;b+=40){const e=land(L.x+a,L.z+b);if(e>best){best=e;bx=L.x+a;bz=L.z+b}}L.x=bx;L.z=bz}L.g=land(L.x,L.z)}
  buildFar();
  // from here on the map fades out at the region's edge, not the city's
  bnd[0]=m.x0;bnd[1]=m.z0;bnd[2]=m.x0+(nx-1)*m.cell;bnd[3]=m.z0+(nz-1)*m.cell}
// ---------- the far bridges: Richmond–San Rafael and San Mateo–Hayward ----------
// Past the city buffer's int16 reach, so they get their own buffer in region units (2 m), built once the terrain is in.
// Lines along OSM's centrelines (tools/topo/islands.py); spans and clearances from Caltrans / the bridges' published figures.
let fbVao=null,fbR=[],fbLVao=null,fbLR=[];
function buildFar(){
  if(!ISL.rsr||!ISL.smb)return;
  const V=[],G={steel:[],conc:[]},L={steel:[],conc:[]};let v=0;
  const prism=(ring,base,h0,h1,g)=>{const v0=v;for(const hh of[h0,h1])ring.forEach((q,k)=>{V.push(Math.round(q[0]/2),Math.round(q[1]/2),Math.round((Array.isArray(base)?base[k]:base)*4),Math.round(hh*4));v++});
    const I=G[g];for(let k=0;k<4;k++){const k2=(k+1)%4;I.push(v0+k,v0+k2,v0+4+k2,v0+k,v0+4+k2,v0+4+k)}I.push(v0+4,v0+5,v0+6,v0+4,v0+6,v0+7);
    for(const q of ring){const i=Math.floor((q[0]-RG.x0)/RG.cell),j=Math.floor((q[1]-RG.z0)/RG.cell);if(i>=0&&j>=0&&i<RG.nx&&j<RG.nz){const k=j*RG.nx+i;RR[k]=Math.max(RR[k],(Array.isArray(base)?base[0]:base)+h1)}}};
  const box=(c,d,al,ac,h0,h1,g)=>{const p=[-d[1],d[0]];prism([[1,1],[-1,1],[-1,-1],[1,-1]].map(([i,j])=>[c[0]+d[0]*al*i+p[0]*ac*j,c[1]+d[1]*al*i+p[1]*ac*j]),0,h0,h1,g)};
  const ln=(g,a,ya,b,yb)=>L[g].push(a[0],ya,a[1],.75,b[0],yb,b[1],.75);
  const poly=v=>{const P=[];for(let i=0;i<v.length;i+=2)P.push([v[i],v[i+1]]);const c=[0];for(let i=1;i<P.length;i++)c.push(c[i-1]+Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]));return{P,c,len:c[c.length-1]}};
  const at=(q,s)=>{s=Math.max(0,Math.min(q.len,s));let i=1;while(i<q.c.length-1&&q.c[i]<s)i++;const a=q.P[i-1],b=q.P[i],u=(s-q.c[i-1])/Math.max(1e-6,q.c[i]-q.c[i-1]),d=nrm(sub(b,a));return{p:add(a,mul(sub(b,a),u)),d}};
  const kf=K=>s=>{if(s<=K[0][0])return K[0][1];for(let i=1;i<K.length;i++)if(s<=K[i][0]){const u=(s-K[i-1][0])/(K[i][0]-K[i-1][0]);return K[i-1][1]+(K[i][1]-K[i-1][1])*u*u*(3-2*u)}return K[K.length-1][1]};
  const deckAlong=(q,s0,s1,yf,w,th,g)=>{for(let s=s0;s<s1-.1;s+=30){const e=Math.min(s1,s+30),A=at(q,s),B=at(q,e),pa=[-A.d[1]*w/2,A.d[0]*w/2],pb=[-B.d[1]*w/2,B.d[0]*w/2];
    prism([add(A.p,pa),sub(A.p,pa),sub(B.p,pb),add(B.p,pb)],[yf(s)-th,yf(s)-th,yf(e)-th,yf(e)-th],0,th,g)}};
  const lane=(q,yf,w)=>{const pts=[];for(let s=0;s<=q.len;s+=30)pts.push(at(q,s).p);pts.push(at(q,q.len).p);
    const ys=pts.map((_,i)=>yf(Math.min(q.len,i*30)));let i=0;mkLane(pts,()=>ys[i++],w)};
  { // Richmond–San Rafael (1956), Point San Quentin to Castro Point: double deck, westbound on top. From the Marin end:
    // 867 m trestle, 100 ft girders, 292 ft deck trusses, the western cantilever (main channel, 56 m clear), ten centre
    // trusses, the eastern cantilever (41 m), more trusses and girders into Richmond. The deck rides over each pier in the
    // humps that give it its roller-coaster look.
    const q=poly(ISL.rsr[0]),E=q.len,C1=2704,C2=4258,CL=654;
    const yU=kf([[0,7],[867,11],[1446,19],[C1,60],[C1+327,66],[C1+CL,60],[3807,50],[C2,49],[C2+327,51],[C2+CL,47],[5980,18],[E,9]]);
    const hump=s=>{let h=0;const sp=s<867?0:s<1446?30.5:s<C1?89:s<C1+CL?0:s<C2?90:s<C2+CL?0:s<5980?89:30.5;if(sp>0){const base=s<867?0:s<1446?867:s<C1?1446:s<C2?C1+CL:s<5980?C2+CL:5980,u=((s-base)%sp)/sp;h=Math.sin(Math.PI*u)*(sp>80?1.6:.5)}return h};
    const y=s=>yU(s)+hump(s);
    deckAlong(q,0,867,y,13,4,'conc');deckAlong(q,867,E,y,13,10,'steel');
    // piers: trestle bents, girder and truss piers, the cantilevers' main piers
    const piers=[];for(let s=15;s<867;s+=15)piers.push([s,.6,6,'conc']);for(let s=867;s<1446;s+=30.5)piers.push([s,1.5,7,'conc']);
    for(let s=1446;s<C1;s+=89.8)piers.push([s,3,8,'conc']);for(let s=C1+CL+90;s<C2;s+=90)piers.push([s,3,8,'conc']);for(let s=C2+CL;s<5980;s+=89)piers.push([s,3,8,'conc']);
    for(let s=5980;s<E;s+=30.5)piers.push([s,1.5,7,'conc']);for(const c of[C1,C2])for(const u of[0,162,492,CL])piers.push([c+u,u%CL?7:4,u%CL?12:9,'conc']);
    for(const[s,al,ac,g]of piers){const A=at(q,s),top=(s<867?y(s)-4:y(s)-10);if(top>1)box(A.p,A.d,al,ac,-2,top,g)}
    // trusses: Warren webs in the sides of the double deck, and the cantilevers' through trusses above it
    for(let s=867;s<E-15;s+=15){const A=at(q,s),B=at(q,s+15);for(const sd of[-6.5,6.5]){const pa=add(A.p,mul([-A.d[1],A.d[0]],sd)),pb=add(B.p,mul([-B.d[1],B.d[0]],sd));
      const up=Math.round(s/15)%2===0;ln('steel',pa,up?y(s)-10:y(s),pb,up?y(s+15):y(s+15)-10);ln('steel',pa,y(s),pb,y(s+15));ln('steel',pa,y(s)-10,pb,y(s+15)-10)}}
    const tH=kf([[0,3],[162,34],[327,12],[492,34],[CL,3]]);
    for(const c of[C1,C2])for(let u=0;u<CL-.1;u+=27.25){const A=at(q,c+u),B=at(q,c+u+27.25);for(const sd of[-6.5,6.5]){const pa=add(A.p,mul([-A.d[1],A.d[0]],sd)),pb=add(B.p,mul([-B.d[1],B.d[0]],sd));
      const ya=y(c+u)+tH(u),yb=y(c+u+27.25)+tH(u+27.25);ln('steel',pa,ya,pb,yb);ln('steel',pa,y(c+u),pa,ya);ln('steel',pa,Math.round(u/27.25)%2?y(c+u):ya,pb,Math.round(u/27.25)%2?yb:y(c+u+27.25))}
      if(Math.round(u/27.25)%3===0){const pl=add(A.p,mul([-A.d[1],A.d[0]],-6.5)),pr=add(A.p,mul([-A.d[1],A.d[0]],6.5));ln('steel',pl,y(c+u)+tH(u),pr,y(c+u)+tH(u))}}
    lane(q,s=>y(s)+1.5,2);lane(q,s=>y(s)-7.5,2)}
  { // San Mateo–Hayward (1967): the 3.1 km steel high-rise at the San Mateo end, two box girders side by side, 750 ft main
    // span with 41 m clearance; then 8.2 km of low concrete trestle to Hayward (a second, parallel trestle since 2002)
    for(const v of ISL.smb){const q=poly(v),E=q.len,H0=120,HL=2874,H1=H0+HL,MC=H0+1422;
      const y=s=>s<H0?4+5*s/H0:s<H1?9+37*(1-Math.pow(Math.abs(s-MC)/(s<MC?MC-H0:H1-MC),1.7)):s>E-300?4+4*(E-s)/300:8;
      deckAlong(q,0,H0,y,13,1.5,'conc');deckAlong(q,H0,H1,y,12.5,5,'steel');
      deckAlong(q,H1,E,y,14,1.3,'conc');
      const sp=[...Array(9).fill(63.4),...Array(7).fill(89),114.3,228.6,114.3,...Array(7).fill(89),...Array(10).fill(60)];
      let s=H0;box(at(q,s).p,at(q,s).d,2,5.5,-1,y(s)-4,'conc');for(const l of sp){s+=l;const A=at(q,s);box(A.p,A.d,l>100?4:2,5.5,-1,y(s)-(l>100?7:4),'conc')}
      for(let t=H1+28;t<E-10;t+=28){const A=at(q,t);box(A.p,A.d,.6,6,-1,y(t)-1.3,'conc')}
      lane(q,s=>y(s)+1.5,3)}}
  if(ISL.far){const pt=(A,o)=>add(A.p,mul([-A.d[1],A.d[0]],o));
    // Dumbarton (1982): twin concrete roadways on close piers, rising to 26 m of clearance over the channel
    for(const v of ISL.far.dum){const q=poly(v),E=q.len,y=s=>4+25*Math.pow(Math.max(0,1-Math.abs(s-E/2)/(E*.42)),1.3);
      deckAlong(q,0,E,y,14,2.4,'conc');for(let s=25;s<E-10;s+=Math.abs(s-E/2)<330?76:46){const A=at(q,s);if(y(s)>4.5)box(A.p,A.d,1.4,5,-2,y(s)-2.4,'conc')}lane(q,s=>y(s)+1.5,2)}
    // Benicia–Martinez: the 1962 deck truss and the 2007 concrete box girder beside it, 42 m clear
    for(const v of ISL.far.ben){const q=poly(v),E=q.len,g0=land(...at(q,0).p),g1=land(...at(q,E).p),K=kf([[0,g0+3],[Math.min(700,E*.3),46],[E-Math.min(700,E*.3),46],[E,g1+3]]),y=s=>Math.max(K(s),land(...at(q,s).p)+1.5);
      deckAlong(q,0,E,y,18,7,'conc');for(let s=60;s<E;s+=160){const A=at(q,s),g=land(...A.p);if(y(s)-g>12)box(A.p,A.d,3.5,7,g-3,y(s)-7,'conc')}lane(q,s=>y(s)+1.5,2)}
    // Carquinez Strait: the Al Zampa suspension bridge (2003, 125 m towers, 728 m main span) and the 1958 cantilever next to it
    ISL.far.car.forEach((v,w)=>{const q=poly(v),E=q.len,y0=s=>46-8*Math.pow(Math.abs(s/E*2-1),3),y=s=>Math.max(y0(s),land(...at(q,s).p)+1.5);
      deckAlong(q,0,E,y,w?16:25,w?4:3,'steel');lane(q,s=>y(s)+1.5,3);
      const nz=s=>at(q,s).p[1],find=z=>{let b=0,bd=1e9;for(let s=0;s<=E;s+=4){const e=Math.abs(nz(s)-z);if(e<bd){bd=e;b=s}}return b};
      if(!w){const a=find(-32848),b=find(-31793),sg=Math.sign(b-a),t0=a+sg*181,t1=t0+sg*728;
        for(const t of[t0,t1]){const A=at(q,t);for(const o of[-13.5,13.5])box(pt(A,o),A.d,3,2.4,-2,125,'conc');box(A.p,A.d,2.4,15,-2,5,'conc');box(A.p,A.d,1.8,13.5,36,41,'conc');box(A.p,A.d,1.8,13.5,117,123,'conc')}
        for(const o of[-13.5,13.5])for(const[s0,s1,h0,h1,sag]of[[a,t0,y(a)+2,124,14],[t0,t1,124,124,75],[t1,b,124,y(b)+2,10]]){const n=Math.max(8,Math.round(Math.abs(s1-s0)/18));let pp=null,ph=0;
          for(let k=0;k<=n;k++){const u=k/n,A=at(q,s0+(s1-s0)*u),P=pt(A,o),h=Math.max(y(s0+(s1-s0)*u)+1,h0+(h1-h0)*u-sag*4*u*(1-u));if(pp)ln('steel',pp,ph,P,h);if(k%n)ln('steel',P,y(s0+(s1-s0)*u),P,h);pp=P;ph=h}}}
      else{const a=find(-31800),b=find(-32800),sg=Math.sign(b-a),L=Math.abs(b-a),M=[.07,.45,.55,.93];
        for(const m of M){const A=at(q,a+sg*L*m);box(A.p,A.d,3,9,-2,y(a+sg*L*m)-4,'conc')}
        const tH=u=>10+26*Math.max(...M.map(m=>Math.pow(Math.max(0,1-Math.abs(u-m)/.19),1.4)));
        for(let k=0;k<L/16-1;k++){const u0=k*16/L,u1=(k+1)*16/L,A=at(q,a+sg*L*u0),B=at(q,a+sg*L*u1),ya=y(a+sg*L*u0),yb=y(a+sg*L*u1);for(const o of[-8,8]){const pa=pt(A,o),pb=pt(B,o);
          ln('steel',pa,ya+tH(u0),pb,yb+tH(u1));ln('steel',pa,ya,pa,ya+tH(u0));ln('steel',pa,k%2?ya:ya+tH(u0),pb,k%2?yb+tH(u1):yb)}}}})}
  laneW=LANES.reduce((a,l)=>a+l.w,0);
  const all=new Int16Array(V);fbVao=gl.createVertexArray();gl.bindVertexArray(fbVao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,all,gl.STATIC_DRAW);
  let l=gl.getAttribLocation(B.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.SHORT,false,0,0);
  const I=new Uint32Array(G.steel.length+G.conc.length);I.set(G.steel);I.set(G.conc,G.steel.length);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,I,gl.STATIC_DRAW);
  fbR=[[G.steel.length,0,[.6,.64,.67,.5]],[G.conc.length,G.steel.length,[.8,.8,.77,.45]]];
  const LV=new Float32Array(L.steel.length+L.conc.length);LV.set(L.steel);LV.set(L.conc,L.steel.length);
  fbLVao=gl.createVertexArray();gl.bindVertexArray(fbLVao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,LV,gl.STATIC_DRAW);
  l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0);
  fbLR=[[0,L.steel.length/4,[.78,.82,.85]],[L.steel.length/4,L.conc.length/4,[.9,.9,.87]]]}
// ---------- trees (tools/topo/trees.py) ----------
// canopy.gz is how wooded each 50 m of the whole map is, and tints the ground; it also lists the 4 km tiles that have trees of their own,
// which are fetched as the camera comes near and let go when it has left. In a tile the trees are kept by 500 m block, so blocks out of
// view cost nothing and far ones can be thinned.
const caTex=gl.createTexture();let CAN=[0,0,0,0];gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,caTex);gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,1,1,0,gl.RED,gl.UNSIGNED_BYTE,new Uint8Array(1));
for(const[k,v]of[[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);gl.activeTexture(gl.TEXTURE0);
const TRD=coarse?3200:6500,TRF0=coarse?700:1700,TRT=new Map();let trBusy=false,trHid=false,trDrawn=0;   // how far trees are drawn, and how far off thinning begins
const trMesh=(()=>{const a=[],ring=(n,s0,s1)=>{for(let i=0;i<n;i++){const u=i/n,v=(i+1)/n;if(s1===5)a.push(u,s0,v,s0,u,5);else a.push(u,s0,v,s0,v,s1,u,s0,v,s1,u,s1)}};
  ring(3,0,1);for(const s of[2,3,4])ring(6,s,s+1);const n=a.length/2;ring(4,2,3);ring(4,3,5);const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(a),gl.STATIC_DRAW);return{b,n,far:a.length/2-n}})();
const trL=['p','ia','ig','ib'].map(n=>gl.getAttribLocation(TR.p,n));
async function buildCanopy(){const r=await fetch(topo('canopy.gz'));if(!r.ok)return;const u=await gunz(r),[nx,nz,c,n]=new Uint16Array(u.buffer.slice(u.byteOffset,u.byteOffset+8));
  for(let k=0;k<n;k++)TRT.set(u[8+k*2]+'_'+u[9+k*2],{x:RG.x0+u[8+k*2]*4000,z:RG.z0+u[9+k*2]*4000,vao:null,busy:false});
  gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,caTex);gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,nx,nz,0,gl.RED,gl.UNSIGNED_BYTE,u.subarray(8+n*2));gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);gl.activeTexture(gl.TEXTURE0);
  CAN=[RG.x0,RG.z0,1/(nx*c),1/(nz*c)]}
// ?2: the files' format, so a copy cached from before a change is not read as the new one
async function loadTrees(k,T){trBusy=true;T.busy=true;try{const r=await fetch('/topo/trees/'+k+'.gz?2');if(!r.ok)throw 0;
    const u=await gunz(r),n=u[0]*100,s=4000/n,nb=n*n>>3,BL=[...Array(64)].map(()=>[]);let q=0;for(let i=1;i<=nb;i++){let b=u[i];while(b){q++;b&=b-1}}
    const hp=1+nb,op=hp+q,rp=op+(q+1>>1),X=new Uint16Array(q),Z=new Uint16Array(q);let e=0;
    for(let i=0;i<nb;i++){const b=u[i+1];if(b)for(let m=0;m<8;m++)if(b>>m&1){const c=i*8+m,o=u[op+(e>>1)]>>((e&1)*4)&15,x=(c%n+((o&3)+.5)/4)*s,z=((c/n|0)+((o>>2)+.5)/4)*s;X[e]=x*16.383;Z[e]=z*16.383;BL[(z/500|0)*8+(x/500|0)].push(e++)}}
    const D=new DataView(new ArrayBuffer(q*10));T.b=[];let w=0,last=performance.now();
    for(let j=0;j<64;j++){const L=BL[j];if(!L.length)continue;let lo=1e9,hi=0;const B={s:w,n:L.length,x:T.x+(j&7)*500,z:T.z+(j>>3)*500};
      for(const i of L){const g=land(T.x+X[i]/16.383,T.z+Z[i]/16.383),h=u[hp+i],a=w++*10;lo=Math.min(lo,g);hi=Math.max(hi,g);D.setUint16(a,X[i],true);D.setUint16(a+2,Z[i],true);D.setInt16(a+4,Math.round(g*4),true);D.setUint8(a+6,Math.min(255,((h&63)+2)*4));D.setUint8(a+7,h>>6);D.setUint8(a+8,(Math.imul(X[i]*7919+Z[i],2654435761)>>>24));const m=(u[rp+(i>>1)]??255)>>((i&1)*4)&15;D.setUint8(a+9,8*(m>8?m*2-12:m/2))}
      B.lo=lo;B.hi=hi;T.b.push(B);if(performance.now()-last>8){await new Promise(r=>setTimeout(r));last=performance.now()}}
    T.buf=gl.createBuffer();T.vao=gl.createVertexArray();gl.bindVertexArray(T.vao);gl.bindBuffer(gl.ARRAY_BUFFER,trMesh.b);gl.enableVertexAttribArray(trL[0]);gl.vertexAttribPointer(trL[0],2,gl.FLOAT,false,0,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,T.buf);gl.bufferData(gl.ARRAY_BUFFER,D.buffer,gl.STATIC_DRAW);for(const l of trL.slice(1)){gl.enableVertexAttribArray(l);gl.vertexAttribDivisor(l,1)}T.t0=performance.now()/1000}
  catch(e){T.bad=(T.bad||0)+1}T.busy=false;trBusy=false}
const trGap=(T,s,x,z)=>Math.hypot(Math.max(T.x-x,0,x-T.x-s),Math.max(T.z-z,0,z-T.z-s));
function stepTrees(eye){let best=null,bd=TRD+300;for(const[k,T]of TRT){const d=Math.hypot(trGap(T,4000,eye[0],eye[2]),eye[1]*.7);if(T.vao){if(d>TRD+5000){gl.deleteVertexArray(T.vao);gl.deleteBuffer(T.buf);T.vao=null;T.b=null}}else if(!T.busy&&!(T.bad>2)&&d<bd){bd=d;best=[k,T]}}if(best&&!trBusy)loadTrees(...best)}
function drawTrees(t,eye,setC,off){stepTrees(eye);trDrawn=0;if(trHid)return;let on=false;
  for(const T of TRT.values()){if(!T.vao||trGap(T,4000,eye[0],eye[2])>TRD)continue;if(!on){on=true;gl.useProgram(TR.p);setC(TR.U)}
    gl.bindVertexArray(T.vao);gl.bindBuffer(gl.ARRAY_BUFFER,T.buf);gl.uniform2f(TR.U.org,T.x,T.z);gl.uniform1f(TR.U.rise,reduce?1:sm(0,1.2,t-T.t0));
    for(const B of T.b){const d=Math.hypot(trGap(B,500,eye[0],eye[2]),Math.max(0,eye[1]-B.hi*EX));if(d>TRD||off(B.x-15,B.z-15,530,B.hi*EX+60))continue;
      const o=B.s*10;gl.vertexAttribPointer(trL[1],2,gl.UNSIGNED_SHORT,true,10,o);gl.vertexAttribPointer(trL[2],1,gl.SHORT,false,10,o+4);gl.vertexAttribPointer(trL[3],4,gl.UNSIGNED_BYTE,true,10,o+6);
      gl.uniform1f(TR.U.keep,1.25*Math.min(1,Math.pow(TRF0/Math.max(d,1),1.1))*(1-sm(TRD*.7,TRD,d)));const far=d>(coarse?350:900);gl.drawArraysInstanced(gl.TRIANGLES,far?trMesh.n:0,far?trMesh.far:trMesh.n,B.n);trDrawn+=B.n}}}
// ---------- streets: every road in the region, motorway to residential (tools/topo/streets.py) ----------
// line strips with primitive restart, one vertex per point (long segments split so they follow the terrain); a = x, y, z, alpha
let stVao=null,stR=[];
const BH=new Map();
// height of the modelled bridge deck over the water at a point, or null
function deckAt(x,z){if(elevA(x,z)>.5)return null;const sg=BH.get(Math.floor(x/200)*100003+Math.floor(z/200));if(!sg)return null;
  for(let i=0;i<sg.length;i+=6){const ax=sg[i],az=sg[i+1],dx=sg[i+2]-ax,dz=sg[i+3]-az,t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz+1e-9)));
    if(Math.hypot(ax+dx*t-x,az+dz*t-z)<30)return sg[i+4]+(sg[i+5]-sg[i+4])*t}return null}
async function buildStreets(){let u;try{const r=await fetch(topo('streets.gz'));if(!r.ok)return;
    u=await gunz(r)}catch(e){return}
  const n=new DataView(u.buffer).getUint32(0,true),rk=u.subarray(4,4+n),o2=4+n+(n%2),cnt=new Uint16Array(u.buffer,o2,n),cd=new Int16Array(u.buffer,o2+n*2);
  {const at=new Uint32Array(n+1),xz=new Int32Array(cd.length),bb=new Float32Array(n*4),len=new Float32Array(n);let q=0;   // the same streets, for the cars
    for(let w=0;w<n;w++){at[w]=q/2;let x=0,z=0,a=1e9,b=1e9,e=-1e9,f=-1e9,L=0;for(let k=0;k<cnt[w];k++){const dx=cd[q]*2,dz=cd[q+1]*2;x+=dx;z+=dz;if(k)L+=Math.hypot(dx,dz);xz[q++]=x;xz[q++]=z;a=Math.min(a,x);b=Math.min(b,z);e=Math.max(e,x);f=Math.max(f,z)}bb.set([a,b,e,f],w*4);len[w]=L}
    at[n]=q/2;WAYS={n,rk,at,xz,bb,len}}
  const LV=[.5,.4,.3,.2],nr=coarse?3:4,P=[[],[],[],[]],I=[[],[],[],[]],nv=[0,0,0,0];let c=0;
  // the modelled bridge decks (fixed-height lanes), hashed on a 200 m grid: street lines over water along them are hidden,
  // or they would lie on the water under each bridge
  for(const Ln of LANES){if(!Ln.y)continue;for(let i=0;i+1<Ln.c.length;i++){const ax=Ln.p[i*3],az=Ln.p[i*3+1],bx=Ln.p[i*3+3],bz=Ln.p[i*3+4];
    for(let gx=Math.floor((Math.min(ax,bx)-40)/200);gx<=Math.floor((Math.max(ax,bx)+40)/200);gx++)for(let gz=Math.floor((Math.min(az,bz)-40)/200);gz<=Math.floor((Math.max(az,bz)+40)/200);gz++){const k=gx*100003+gz;if(!BH.has(k))BH.set(k,[]);BH.get(k).push(ax,az,bx,bz,Ln.p[i*3+2],Ln.p[i*3+5])}}}
  const onDeck=(x,z)=>deckAt(x,z)!=null;
  for(let w=0;w<n;w++){const r=rk[w],m=cnt[w];if(r>=nr){c+=m*2;continue}const p=P[r],ix=I[r],al=LV[r];let x=0,z=0,px=0,pz=0;
    for(let k=0;k<m;k++){x+=cd[c++]*2;z+=cd[c++]*2;
      if(k){const L=Math.hypot(x-px,z-pz),step=inTile(x,z)?30:90,sub=Math.ceil(L/step);for(let q=1;q<sub;q++){const ax=px+(x-px)*q/sub,az=pz+(z-pz)*q/sub;p.push(ax,land(ax,az)+2.5,az,onDeck(ax,az)?0:al);ix.push(nv[r]++)}}
      p.push(x,land(x,z)+2.5,z,onDeck(x,z)?0:al);ix.push(nv[r]++);px=x;pz=z}
    ix.push(0xFFFFFFFF)}
  {let np=0;for(let w=0;w<n;w++)if(rk[w]<nr)np+=cnt[w];const X=new Float32Array(np),Z=new Float32Array(np),E=new Uint8Array(np);let q=0,c2=0;
    for(let w=0;w<n;w++){const m=cnt[w];if(rk[w]>=nr){c2+=m*2;continue}let x=0,z=0;for(let k=0;k<m;k++){x+=cd[c2++]*2;z+=cd[c2++]*2;X[q]=x;Z[q]=z;E[q]=k===m-1?1:0;q++}}
    SIX=mkIndex(X,Z,E)}
  const tot=P.reduce((a,b)=>a+b.length,0),V=new Float32Array(tot),IX=new Uint32Array(I.reduce((a,b)=>a+b.length,0));let vo=0,io=0;stR=[];
  for(let r=0;r<4;r++){const base=vo/4;V.set(P[r],vo);for(let k=0;k<I[r].length;k++)IX[io+k]=I[r][k]===0xFFFFFFFF?0xFFFFFFFF:I[r][k]+base;
    stR.push([r,io,I[r].length]);vo+=P[r].length;io+=I[r].length}
  stVao=gl.createVertexArray();gl.bindVertexArray(stVao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,V,gl.STATIC_DRAW);
  const l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,IX,gl.STATIC_DRAW)}
// ---------- transit: rail + ferry lines (OSM), BART trains from BART's GTFS-realtime, everyone else's GPS from 511 ----------
// a minimal protobuf reader: field number -> values (varints as numbers, length-delimited as [start, end], fixed as offsets)
function pb(u,s=0,e=u.length){const f={};let i=s;const vi=()=>{let x=0,m=1,b;do{b=u[i++];x+=(b&127)*m;m*=128}while(b&128&&i<e);return x};
  while(i<e){const k=vi(),no=Math.floor(k/8),wt=k%8;let v;
    if(wt===0)v=vi();else if(wt===2){const n=vi();v=[i,i+n];i+=n}else if(wt===5){v=i;i+=4}else if(wt===1){v=i;i+=8}else break;
    (f[no]||(f[no]=[])).push(v)}return f}
const TD=new TextDecoder(),pbS=(u,f,n)=>f[n]?TD.decode(u.subarray(f[n][0][0],f[n][0][1])):'',pbM=(u,f,n)=>f[n]?pb(u,...f[n][0]):null,
  pbF=(u,f,n)=>f[n]?new DataView(u.buffer,u.byteOffset+f[n][0],4).getFloat32(0,true):null;
const TV=new Map(),trnEl=document.getElementById('trn');let TS=null,BT=null,trVao=null,trR=[],tvN=0;
// vehicle instances, one array per model (0 bus, 1 light rail, 2 BART, 3 bilevel, 4 ferry, 5 cable car):
// x y z heading | length width height alpha | livery rgb, pitch | accent rgb, flags (1 lead car, 2 last car)
const VC=[2600,700,800,320,160,160,80,80,80,160,160,260,60,1],VI=VC.map(c=>new Float32Array(c*16)),VN=VC.map(()=>0);let liveF=0;
function vput(m,x,y,z,h,L,W,H,a,c1,pt,c2,fl){if(VN[m]>=VC[m])return;const o=VN[m]++*16,A=VI[m];
  A[o]=x;A[o+1]=y;A[o+2]=z;A[o+3]=h;A[o+4]=L;A[o+5]=W;A[o+6]=H;A[o+7]=a;A[o+8]=c1[0];A[o+9]=c1[1];A[o+10]=c1[2];A[o+11]=pt;A[o+12]=c2[0];A[o+13]=c2[1];A[o+14]=c2[2];A[o+15]=fl}
const SILVER=[.8,.83,.85],BUSC={m:0,n:1,cl:12,gap:0,W:2.55,H:3.2},FERRYC={m:4,n:1,cl:40,gap:0,W:11,H:9,c1:[.95,.97,.97],c2:[.16,.3,.42]},
  CABLEC={m:5,n:1,cl:8.5,gap:0,W:2.5,H:3.4,c1:[.5,.13,.1],c2:[.92,.86,.68],sys:[3]};
// ---------- snapping: a spatial index over line segments (150 m cells, CSR lists of segment start points) ----------
const GX0=-36000,GZ0=-45000,GS=150,GW=700,GH=740;let SIX=null,RIX=null,RL=[],RID=null;
function mkIndex(X,Z,E){const n=X.length,o=new Uint32Array(GW*GH+1);
  const cells=(k,f)=>{const i0=Math.max(0,Math.floor((Math.min(X[k],X[k+1])-GX0)/GS)),i1=Math.min(GW-1,Math.floor((Math.max(X[k],X[k+1])-GX0)/GS)),
    j0=Math.max(0,Math.floor((Math.min(Z[k],Z[k+1])-GZ0)/GS)),j1=Math.min(GH-1,Math.floor((Math.max(Z[k],Z[k+1])-GZ0)/GS));
    if(i1-i0>20||j1-j0>20)return;for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++)f(j*GW+i)};
  for(let k=0;k<n-1;k++)if(!E[k])cells(k,c=>o[c+1]++);
  for(let c=0;c<GW*GH;c++)o[c+1]+=o[c];const fill=o.slice(0,GW*GH),L=new Uint32Array(o[GW*GH]);
  for(let k=0;k<n-1;k++)if(!E[k])cells(k,c=>{L[fill[c]++]=k});return{X,Z,E,o,L}}
function nearSeg(ix,x,z,R,hd,ok){const i0=Math.max(0,Math.floor((x-R-GX0)/GS)),i1=Math.min(GW-1,Math.floor((x+R-GX0)/GS)),
    j0=Math.max(0,Math.floor((z-R-GZ0)/GS)),j1=Math.min(GH-1,Math.floor((z+R-GZ0)/GS)),{X,Z,o,L}=ix;
  let best=-1,bs=1e9,bx=0,bz=0,bu=0;
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){const c=j*GW+i;for(let q=o[c];q<o[c+1];q++){const k=L[q];if(ok&&!ok(k))continue;
    const ax=X[k],az=Z[k],dx=X[k+1]-ax,dz=Z[k+1]-az,l2=dx*dx+dz*dz;if(!l2)continue;let u=((x-ax)*dx+(z-az)*dz)/l2;u=u<0?0:u>1?1:u;
    const px=ax+dx*u,pz=az+dz*u,d=Math.hypot(x-px,z-pz);if(d>R)continue;
    const sc=hd==null?d:d+(1-Math.abs(Math.sin(hd)*dx-Math.cos(hd)*dz)/Math.sqrt(l2))*R*.7;
    if(sc<bs){bs=sc;best=k;bx=px;bz=pz;bu=u}}}
  return best<0?null:{k:best,x:bx,z:bz,u:bu}}
// Vehicles report every half minute or so, 10-30 s late. Between reports one keeps moving, but only ever along a path: its
// route's own line where we have it (lines.json), else the street or track it is on, followed way to way.
const hdOf=(dx,dz)=>Math.atan2(dx,-dz);
// the way that best carries on from the end of another: within 6 m of p, turning less than ~70 degrees
function nextWay(ix,x,z,hx,hz,ok){const{X,Z,o,L}=ix,i=Math.floor((x-GX0)/GS),j=Math.floor((z-GZ0)/GS);if(i<0||j<0||i>=GW||j>=GH)return null;let best=null,bs=.35;
  const c=j*GW+i;for(let q=o[c];q<o[c+1];q++){const k=L[q];if(ok&&!ok(k))continue;const ax=X[k],az=Z[k],dx=X[k+1]-ax,dz=Z[k+1]-az,l=Math.hypot(dx,dz);if(!l)continue;
    const u=((x-ax)*dx+(z-az)*dz)/(l*l),v=Math.max(0,Math.min(1,u)),d=Math.hypot(ax+dx*v-x,az+dz*v-z);if(d>6)continue;const dt=(dx*hx+dz*hz)/l;
    if(dt-d*.02>bs&&(1-v)*l>1){bs=dt-d*.02;best={i:k+1,dir:1}}if(-dt-d*.02>bs&&v*l>1){bs=-dt-d*.02;best={i:k,dir:-1}}}
  return best}
function walk(ix,k,x,z,dir,dist,ok){const{X,Z,E}=ix,P=[];let i=dir>0?k+1:k,px=x,pz=z,L=0,hx=(X[k+1]-X[k])*dir,hz=(Z[k+1]-Z[k])*dir;{const l=Math.hypot(hx,hz)||1;hx/=l;hz/=l}
  for(let n=0;n<300;n++){const nx=X[i],nz=Z[i],d=Math.hypot(nx-px,nz-pz);
    if(d>.5){if(L+d>=dist){const u=(dist-L)/d;P.push([px+(nx-px)*u,pz+(nz-pz)*u]);return P}P.push([nx,nz]);hx=(nx-px)/d;hz=(nz-pz)/d;L+=d;px=nx;pz=nz}
    if(dir>0?!E[i]:i>0&&!E[i-1]){i+=dir;continue}
    const c=nextWay(ix,px,pz,hx,hz,ok);if(!c)return P;i=c.i;dir=c.dir}
  return P}
const mkPath=P=>{const L=[0];for(let k=1;k<P.length;k++)L.push(L[k-1]+Math.hypot(P[k][0]-P[k-1][0],P[k][1]-P[k-1][1]));return{P,L,len:L[L.length-1]}};
// nearest point on a path: s = metres along it, d = metres off it; with a heading, only stretches running that way
function onPath(g,x,z,R,hd){let best=null,bs=1e9;const P=g.P;for(let k=1;k<P.length;k++){const[ax,az]=P[k-1],dx=P[k][0]-ax,dz=P[k][1]-az,l=Math.hypot(dx,dz);if(!l)continue;
    if(Math.min(ax,ax+dx)-R>x||Math.max(ax,ax+dx)+R<x||Math.min(az,az+dz)-R>z||Math.max(az,az+dz)+R<z)continue;
    const u=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(l*l))),d=Math.hypot(ax+dx*u-x,az+dz*u-z);if(d>R)continue;
    const c=hd==null?1:(Math.sin(hd)*dx-Math.cos(hd)*dz)/l;if(c<.3)continue;const sc=d+(1-c)*25;if(sc<bs){bs=sc;best={s:g.L[k-1]+u*l,d,sc}}}
  return best}
let LNS=null;const lineCache=new Map();
function linesOf(ag,route){const A=LNS&&LNS[ag];if(!A||!route)return null;const k=ag+':'+route;let r=lineCache.get(k);if(r!==undefined)return r;
  const only=Object.keys(A).length===1?Object.keys(A)[0]:null,nm=route.toUpperCase(),key=[route,nm,nm.replace(/^0+/,''),route.replace(/ Line$/,'')].find(q=>A[q])||Object.keys(A).find(q=>q.toUpperCase()===nm)||only;
  r=key?A[key].map(v=>({from:v[0],to:v[1],g:poly(v,2)})):null;lineCache.set(k,r);return r}
// the path for a fresh report: {g, s, line}, or null when it is on no street we know (a yard, a car park): then it stays where it says
function matchPath(v,x,z,hd,reach){const C=v.cons,bus=C.m===0,Ls=linesOf(v.ag,v.route);let b=null;
  if(Ls)for(const l of Ls){const r=onPath(l.g,x,z,bus?45:90,hd);if(!r)continue;const sc=r.sc-(v.line===l?12:0);if(!b||sc<b.sc)b={g:l.g,s:r.s,line:l,sc}}
  if(b)return b;
  const ix=bus?SIX:C.sys&&RIX;if(!ix)return null;const ok=bus?null:k=>C.sys.includes(RL[RID[k]].sys),r=nearSeg(ix,x,z,bus?45:90,hd,ok);if(!r)return null;
  const h=hdOf(ix.X[r.k+1]-ix.X[r.k],ix.Z[r.k+1]-ix.Z[r.k]),ref=hd??v.dh,dir=ref!=null&&Math.cos(h-ref)<0?-1:1;
  const back=walk(ix,r.k,r.x,r.z,-dir,250,ok).reverse(),g=mkPath([...back,[r.x,r.z],...walk(ix,r.k,r.x,r.z,dir,reach+120,ok)]);return{g,s:g.L[back.length],line:null}}
// distance covered e seconds after a report at speed v: it eases off, since a bus rarely keeps its speed for long
const coast=(v,e,T)=>v*T*(1-Math.exp(-e/T));
function report(v,x,z,hd,sp,t0){const T=v.cons.m===0?28:55,m=matchPath(v,x,z,hd,sp*T),had=v.fx!=null;Object.assign(v,{fx:x,fz:z,sp,t0});
  const to=m&&{g:m.g,s0:m.s,line:m.line,T};if(!had){Object.assign(v,to||{g:null});if(m)v.ps=m.s;return}
  if(!to){if(v.g||Math.hypot(x-v.cx,z-v.cz)>15)v.jump={g:null};return}
  if(!v.g||v.cx==null){v.jump=to;return}
  if(to.g===v.g){if(to.s0<v.ps-250||to.s0>v.ps+900)v.jump=to;else Object.assign(v,to);return}
  const a=polyAt(v.g,v.ps),on=onPath(to.g,a[0],a[1],22,null);                                // where it's drawn is on the new path: carry on along it
  if(on&&on.s>to.s0-900&&on.s<to.s0+250){Object.assign(v,to,{ps:on.s});return}
  const f=polyAt(to.g,to.s0),nw=onPath(v.g,f[0],f[1],22,null);                                // the report lies ahead on the old path: finish that, then turn
  if(nw&&nw.s>v.ps-5&&nw.s<v.ps+900){const cutP=(g,a,b)=>g.P.filter((_,i)=>g.L[i]>a&&g.L[i]<b),old=[...cutP(v.g,v.ps-200,nw.s)],st=polyAt(v.g,Math.max(0,v.ps-200)),
    P=[[st[0],st[1]],...old,[f[0],f[1]],...cutP(to.g,to.s0,to.s0+3000)],g=mkPath(P);Object.assign(v,{g,s0:g.L[old.length+1],line:to.line,T,ps:v.ps-Math.max(0,v.ps-200)});return}
  v.jump=to}
// a point s metres along a polyline (straight on past either end), and the heading there
function polyAt(g,s){const P=g.P,Ls=g.L,n=P.length;if(n<2)return[P[0][0],P[0][1],0];let k;
  if(s<=0)k=1;else if(s>=g.len)k=n-1;else{let lo=1,hi=n-1;while(lo<hi){const m=(lo+hi)>>1;if(Ls[m]<s)lo=m+1;else hi=m}k=lo}
  const a=P[k-1],b=P[k],sl=Ls[k]-Ls[k-1]||1,u=(s-Ls[k-1])/sl;return[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u,Math.atan2(b[0]-a[0],-(b[1]-a[1]))]}
const wtr=(x,z)=>{const v=waterAt(x,z);return v==null?0:v};
// 511 operator ids -> name, colour, kind (b bus, r rail, f ferry); anything else is drawn grey as a bus
const AG={SF:['Muni','#f0a030','b'],AC:['AC Transit','#57b86f','b'],SC:['VTA','#5b86e5','b'],SM:['SamTrans','#d46fb5','b'],CT:['Caltrain','#e5484d','r'],
  GG:['Golden Gate Transit','#c75b52','b'],GF:['Golden Gate Ferry','#f2fafa','f'],SB:['SF Bay Ferry','#f2fafa','f'],AF:['Angel Island Ferry','#f2fafa','f'],
  TF:['Treasure Island Ferry','#f2fafa','f'],SA:['SMART','#72c04e','r'],CE:['ACE','#a77ddb','r'],AM:['Capitol Corridor','#93a9c9','r'],
  SI:['SFO shuttle','#c3cbcf','b'],CC:['County Connection','#b9c6c6','b'],MA:['Marin Transit','#b9c6c6','b'],WC:['WestCAT','#b9c6c6','b'],
  SO:['Sonoma County Transit','#b9c6c6','b'],SR:['Santa Rosa CityBus','#b9c6c6','b'],UC:['Union City Transit','#b9c6c6','b'],EM:['Emery Go-Round','#b9c6c6','b'],
  WH:['Wheels','#b9c6c6','b'],'3D':['Tri Delta Transit','#b9c6c6','b'],FS:['FAST','#b9c6c6','b'],VC:['Vacaville City Coach','#b9c6c6','b'],
  PG:['Presidio GO','#b9c6c6','b'],MC:['Commute.org','#b9c6c6','b'],DE:['Dumbarton Express','#b9c6c6','b'],VN:['Vine','#b9c6c6','b'],ST:['SolTrans','#b9c6c6','b'],
  MV:['MVgo','#b9c6c6','b'],PE:['Petaluma Transit','#b9c6c6','b']};
const MUNIRAIL=/^(J|K|L|M|N|T|S|KT|F|E|PM|PH|C)$/;
const hex=c=>[parseInt(c.slice(1,3),16)/255,parseInt(c.slice(3,5),16)/255,parseInt(c.slice(5,7),16)/255];
function poly(a,k0){const P=[];let x=0,z=0;for(let k=k0;k<a.length;k+=2){x+=a[k];z+=a[k+1];P.push([x,z])}
  const L=[0];for(let k=1;k<P.length;k++)L.push(L[k-1]+Math.hypot(P[k][0]-P[k-1][0],P[k][1]-P[k-1][1]));return{P,L,len:L[L.length-1]}}
function along(g,f){const s=f*g.len;let k=1;while(k<g.P.length-1&&g.L[k]<s)k++;const a=g.P[k-1],b=g.P[k],u=g.L[k]>g.L[k-1]?(s-g.L[k-1])/(g.L[k]-g.L[k-1]):0;
  return[a[0]+(b[0]-a[0])*Math.min(1,Math.max(0,u)),a[1]+(b[1]-a[1])*Math.min(1,Math.max(0,u)),Math.atan2(b[0]-a[0],-(b[1]-a[1]))]}
async function buildTransit(){let d;try{d=await (await fetch(topo('transit.json'))).json()}catch(e){return}
  LNS=await fetch(topo('lines.json')).then(r=>r.ok?r.json():null).catch(()=>null);   // every route's path and ends (tools/topo/busroutes.py)
  TS=d.sys.map(s=>({n:s.n,c:hex(s.c)}));
  const by=TS.map(()=>[]),rx=[],rz=[],re=[],ri=[];for(const ln of d.lines){const g=poly(ln,1),v=by[ln[0]];
    if(ln[0]!==0&&TS[ln[0]].n!=='Ferries'&&g.P.length>1){const id=RL.length;RL.push({sys:ln[0],g,base:rx.length});for(let q=0;q<g.P.length;q++){rx.push(g.P[q][0]);rz.push(g.P[q][1]);re.push(q===g.P.length-1?1:0);ri.push(id)}}
    for(let k=1;k<g.P.length;k++){const[ax,az]=g.P[k-1],[bx,bz]=g.P[k],n=Math.max(1,Math.ceil(Math.hypot(bx-ax,bz-az)/60));
      for(let q=0;q<n;q++){const x0=ax+(bx-ax)*q/n,z0=az+(bz-az)*q/n,x1=ax+(bx-ax)*(q+1)/n,z1=az+(bz-az)*(q+1)/n;v.push(x0,land(x0,z0)+4,z0,.62,x1,land(x1,z1)+4,z1,.62)}}}
  RID=Int32Array.from(ri);RIX=mkIndex(Float32Array.from(rx),Float32Array.from(rz),Uint8Array.from(re));
  const all=[];trR=by.map((v,i)=>{const r=[i,all.length/4,v.length/4];for(const x of v)all.push(x);return r}).filter(r=>r[2]);
  trVao=gl.createVertexArray();gl.bindVertexArray(trVao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(all),gl.STATIC_DRAW);
  const l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0);
  const b=d.bart,seg={};for(const k in b.seg)seg[k]={run:b.seg[k][0],...poly(b.seg[k],1)};
  BT={pid:b.pid,st:b.st,seg,pat:b.pat.map(([c,n,sn,q])=>({c:hex(c),n,line:sn.split('-')[0],q}))};
  pollBart();setInterval(pollBart,15000);pollTransit();setInterval(pollTransit,60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){pollBart();pollTransit()}})}
// BART trains: placed from predicted times, between the platform before the first one listed and that platform
function bartPat(u){let best=null,bs=-1;for(const p of BT.pat){const i=p.q.indexOf(u[0][0]);if(i<0)continue;let sc=0;
    for(let k=1;k<Math.min(u.length,4);k++)if(p.q[i+k]===u[k][0])sc+=2;else break;if(p.q[p.q.length-1]===u[u.length-1][0])sc++;if(p.q.lastIndexOf(u[u.length-1][0])>=i)sc+=8;if(i>0)sc+=.5;
    if(sc>bs){bs=sc;best={p,i}}}return best}
function bartPos(v,now){const u=v.u,st=BT.st,at=(s,nx)=>{const g=nx!=null&&BT.seg[s+'>'+nx];return[st[s][0],st[s][1],g?along(g,0)[2]:v.h??0,s,g||null,0]};
  for(let k=0;k<u.length;k++){const[s,ar,dp]=u[k];
    if(now<ar){const pr=k?u[k-1][0]:v.pat&&v.pat.i>0?v.pat.p.q[v.pat.i-1]:null,g=pr!=null&&BT.seg[pr+'>'+s];if(!g)return at(s,u[k+1]?.[0]);
      const t0=k?u[k-1][2]:ar-g.run,f=Math.min(1,Math.max(0,(now-t0)/Math.max(1,ar-t0))),r=along(g,f);return[r[0],r[1],r[2],s,g,f*g.len]}
    if(now<=dp)return at(s,u[k+1]?.[0])}
  const s=u[u.length-1][0];return at(s,null)}
async function pollBart(){let u;try{const r=await fetch('/bart.pb');if(!r.ok)throw 0;u=new Uint8Array(await r.arrayBuffer())}catch(e){return}
  const F=pb(u),H=pbM(u,F,1),ts=H&&H[3]?H[3][0]:Date.now()/1000,off=ts-Date.now()/1000,seen=new Set();
  for(const er of F[2]||[]){const E=pb(u,...er),T=pbM(u,E,3);if(!T)continue;const u2=[];
    for(const sr of T[2]||[]){const S=pb(u,...sr),p=BT.pid[pbS(u,S,4)];if(p==null)continue;const A=pbM(u,S,2),D=pbM(u,S,3),ar=A&&A[2]?A[2][0]:null,dp=D&&D[2]?D[2][0]:null;
      if(ar==null&&dp==null)continue;u2.push([p,ar??dp,dp??ar])}
    if(!u2.length)continue;const key='B'+pbS(u,E,1);seen.add(key);let v=TV.get(key);
    if(!v){v={k:key,ag:'BA',a:0,x:NaN,z:0,h:0};TV.set(key,v)}
    v.u=u2;v.off=off;v.pat=bartPat(u2);v.seen=performance.now();const pt=v.pat?.p;
    v.c=pt?pt.c:[.25,.69,.9];v.cons={m:2,n:8,cl:21.3,gap:.9,W:3.2,H:3.3,c1:SILVER,c2:v.c};v.name=pt?`BART · ${pt.line} line`:'BART';v.dest=BT.st[pt&&pt.q.lastIndexOf(u2[u2.length-1][0])>=v.pat.i?pt.q[pt.q.length-1]:u2[u2.length-1][0]][2]}   // the feed lists only the next stops
  for(const[k,v]of TV)if(k[0]==='B'&&!seen.has(k))v.gone=1;countTransit()}
// everyone else: 511's regional GTFS-realtime vehicle positions, via /transit.pb (204 until a 511 key is configured)
let skew=0;
async function pollTransit(){let u,pollAge=0;try{const r=await fetch('/transit.pb');if(r.status!==200)return;u=new Uint8Array(await r.arrayBuffer())}catch(e){return}
  const F=pb(u),H=pbM(u,F,1),hts=H&&H[3]?H[3][0]:Date.now()/1000,now=performance.now(),seen=new Set();
  // how old the cached copy is, by our clock, unless that is plainly wrong
  {const g=Date.now()/1000-hts;skew=Math.abs(g)<300?0:g;pollAge=Math.max(0,g-skew)}
  if(hts<(pollTransit.ts||0))return;pollTransit.ts=hts;                                        // the other pod's older copy
  for(const er of F[2]||[]){const E=pb(u,...er),V=pbM(u,E,4);if(!V)continue;const P=pbM(u,V,2);if(!P)continue;
    const la=pbF(u,P,1),lo=pbF(u,P,2);if(!la||!lo)continue;const T=pbM(u,V,1),D=pbM(u,V,8),id=pbS(u,E,1);
    const trip=T?pbS(u,T,1):'',rid=T?pbS(u,T,5):'',vid=D?pbS(u,D,1)||pbS(u,D,2):'';
    const pre=[id,trip,rid,vid].map(x=>(/^([A-Z0-9]{2}):/.exec(x)||[])[1]).find(Boolean)||'',ag=AG[pre],route=rid.replace(/^[A-Z0-9]{2}:/,'');
    if(!pre||pre==='BA')continue;                             // BART comes from its own feed; no route = out of service, agency unknown
    const[x,z]=toXZ(la,lo),key='V'+(id||vid);seen.add(key);let v=TV.get(key);
    if(!v){v={k:key,a:0,f:1,x,z,h:0};TV.set(key,v)}
    const vlr=pre==='SC'&&/ Line$/.test(route),kind=ag?ag[2]:'b',rail=kind==='r'||vlr||pre==='SF'&&MUNIRAIL.test(route),bg=pbF(u,P,3);
    const col=hex(ag?ag[1]:'#b9c6c6'),c=kind==='b'&&!rail?col.map(x=>x*.72+.2):col;
    const cons=kind==='f'?FERRYC:vlr?{m:1,n:2,cl:27.4,gap:.6,W:2.65,H:3.6,c1:[.9,.92,.92],c2:col,sys:[4]}:
      pre==='CT'?{m:3,n:7,cl:26,gap:.8,W:3.1,H:4.9,c1:SILVER,c2:[.85,.16,.18],sys:[1]}:
      pre==='CE'||pre==='AM'?{m:3,n:5,cl:26,gap:.8,W:3.1,H:4.9,c1:SILVER,c2:col,sys:[pre==='CE'?6:7]}:
      pre==='SA'?{m:1,n:2,cl:26,gap:.8,W:3,H:4,c1:[.84,.86,.86],c2:col,sys:[5]}:
      pre==='SF'&&/^(PM|PH|C)$/.test(route)?CABLEC:
      pre==='SF'&&/^(F|E)$/.test(route)?{m:1,n:1,cl:15,gap:0,W:2.6,H:3.3,c1:col,c2:[.93,.88,.72],sys:[2,3]}:
      rail?{m:1,n:2,cl:22.9,gap:.6,W:2.65,H:3.5,c1:SILVER,c2:[.8,.18,.16],sys:pre==='SF'?[2,3]:null}:{...BUSC,c1:c,c2:c};
    Object.assign(v,{ag:pre,br:bg||(pbF(u,P,5)>1?bg:null),seen:now,gone:0,route,vid:vid.replace(/^[A-Z0-9]{2}:/,''),c,cons,occ:V[9]?V[9][0]:0,
      name:`${ag?ag[0]:pre||'Transit'}${route&&route!==(ag&&ag[0])?' · '+route:''}`,ferry:kind==='f'});
    // the same fix sent again changes nothing; a new one is dated by when the vehicle sent it, not by when we heard
    const ts=V[5]?V[5][0]:hts;if(ts===v.ts)continue;v.ts=ts;const sp=pbF(u,P,5)||0,t0=now-Math.max(0,Math.min(120,hts-ts+pollAge))*1000;
    if(kind==='f')Object.assign(v,{fx:x,fz:z,t0:Math.max(t0,now-60000),sp});else report(v,x,z,v.br!=null?v.br*Math.PI/180:null,sp,t0)}
  for(const[k,v]of TV)if(k[0]==='V'&&!seen.has(k))v.gone=1;countTransit()}
function countTransit(){if(trnEl){let n=0;for(const v of TV.values())if(!v.gone)n++;trnEl.textContent=String(n)}}
function stepTransit(t,dt,eye,PV,W,Hh){tvN=0;VN.fill(0);if(!BT)return;const kpx=2*Math.tan(FOV/2)/Hh,k=reduce?1:1-Math.exp(-dt*2),wall=Date.now()/1000,now=performance.now();let nf=0;
  const fv=fol&&fol.v?TV.get(fol.v):null;
  for(const[key,v]of TV){let path=null,ps=0,cx,cz,ch;const pd=1;
    v.a+=((v.gone?0:1)-v.a)*Math.min(1,dt*1.5);if(v.gone&&v.a<.02){TV.delete(key);continue}
    const C=v.cons||BUSC,bus=C.m===0,fer=C.m===4;if(fer&&!v.gone)nf++;
    if(v.u){const r=bartPos(v,wall+v.off);v.at=r[3];if(r[4]!==v.g){v.g=r[4];v.gd=r[5]}else v.gd+=(r[5]-v.gd)*k;
      if(v.g){path=v.g;ps=v.gd}else{cx=r[0];cz=r[1];ch=r[2]??0}}
    else if(fer){const e=Math.min(60,(now-v.t0)/1000),br=v.br!=null?v.br*Math.PI/180:null;let x=v.fx+(br!=null?Math.sin(br)*v.sp*e:0),z=v.fz-(br!=null?Math.cos(br)*v.sp*e:0);
      if(elevA(x,z)>1){x=v.fx;z=v.fz}                                                      // never ashore
      if(Math.hypot(x-v.x,z-v.z)>3000){v.x=x;v.z=z}else{v.x+=(x-v.x)*k*.5;v.z+=(z-v.z)*k*.5}cx=v.x;cz=v.z;ch=br??v.dh??0}
    else{if(v.jump){v.f-=dt*3;if(v.f<=0||reduce){v.f=0;Object.assign(v,v.jump);if(v.g)v.ps=Math.min(v.g.len,v.s0+coast(v.sp,(now-v.t0)/1000,v.T));else{v.x=v.fx;v.z=v.fz}v.jump=null;v.dh=null}}
      else v.f=Math.min(1,v.f+dt*2);
      if(v.g){const to=Math.min(v.g.len,v.s0+coast(v.sp,(now-v.t0)/1000,v.T));if(to>v.ps)v.ps+=reduce?to-v.ps:Math.min((to-v.ps)*(1-Math.exp(-dt*.6)),Math.max(16,v.sp*1.8)*dt);path=v.g;ps=v.ps}   // ahead of a late report it waits; it never backs up
      else{cx=v.x=v.fx;cz=v.z=v.fz;ch=v.br!=null?v.br*Math.PI/180:v.dh??0}}
    if(!v.u&&now-v.seen>600000)v.gone=1;
    if(path){const h=Math.min(C.cl*.35,8),a=polyAt(path,ps-h),b=polyAt(path,ps+h),c=polyAt(path,ps);cx=c[0];cz=c[1];ch=hdOf(b[0]-a[0],b[1]-a[1]);if(bus){cx+=Math.cos(ch)*1.7;cz+=Math.sin(ch)*1.7}}   // buses keep to the right-hand lane
    v.x=cx;v.z=cz;const me=v===fv,mate=fv&&!me&&fv.ag===v.ag&&(fv.u?fv.name===v.name:fv.route===v.route);
    const gy=fer?wtr(cx,cz):bus&&deckAt(cx,cz)/EX||land(cx,cz),ds=Math.hypot(cx-eye[0],gy*EX-eye[1],cz-eye[2]),big=me?2.6:mate?1.6:1,mp=bus?[4.5*big,2*big]:fer?[6,2.6]:[8*big,2.6*big],
      fa=(bus&&!me&&!mate?1-sm(6000,15000,ds):1)*(v.u||fer?1:v.f)*(fv&&!me&&!mate?.35:1);
    if(fa<.02){v.vis=0;v.cx=cx;v.cz=cz;v.cy=gy;continue}
    v.dh=v.dh==null?ch:v.dh+((((ch-v.dh)*180/Math.PI+540)%360-180)*Math.PI/180)*Math.min(1,dt*5);
    const hh=path?ch:v.dh,cy=gy;v.cx=cx;v.cz=cz;v.cy=cy;
    const w=PV[3]*cx+PV[7]*cy*EX+PV[11]*cz+PV[15];v.vis=0;
    if(w>0){v.sx=((PV[0]*cx+PV[4]*cy*EX+PV[8]*cz+PV[12])/w*.5+.5)*W;v.sy=(-(PV[1]*cx+PV[5]*cy*EX+PV[9]*cz+PV[13])/w*.5+.5)*Hh;v.vis=v.sx>0&&v.sx<W&&v.sy>0&&v.sy<Hh&&v.a>.3}
    if(bus)v.vis=v.vis&&fa>.3;
    const tot=C.n*C.cl+(C.n-1)*C.gap,Lp=ds*kpx*mp[0]*(coarse?1.25:1),Wp=ds*kpx*mp[1],al=v.a*fa,c1=C.c1||v.c,c2=C.c2||v.c;
    if(Lp>tot*.8){const fk=fer?sized(v,cx,cz,Lp/tot,tot,t):0,L=fer?tot*fk:Math.max(tot,Lp),Wd=fer?Math.max(C.W,Math.min(Wp,C.W*fk)):Math.max(C.W,Wp);   // far off: one body, stretched to stay legible
      vput(C.m,cx,fer?cy-.9/EX:cy+1.2,cz,hh,L,Wd,C.H*Wd/C.W,al,c1,0,c2,3);continue}
    const sp=C.cl+C.gap;
    for(let i=0;i<C.n;i++){const o=((C.n-1)/2-i)*sp,fl=(i===0?1:0)+(i===C.n-1?2:0);let x1,z1,h1;
      if(path){const f=polyAt(path,ps+o+C.cl*.35),r=polyAt(path,ps+o-C.cl*.35);h1=hdOf(f[0]-r[0],f[1]-r[1]);x1=(f[0]+r[0])/2;z1=(f[1]+r[1])/2;if(bus){x1=cx;z1=cz}}   // each car on its own stretch of the curve
      else{x1=cx+Math.sin(hh)*o;z1=cz-Math.cos(hh)*o;h1=hh}
      if(fer){vput(4,x1,wtr(x1,z1)-.9/EX,z1,h1,C.cl,C.W,C.H,al,c1,Math.sin(t*.7+(v.fx||0)*.01)*.012,c2,fl);continue}
      const fx=Math.sin(h1)*C.cl*.45,fz=-Math.cos(h1)*C.cl*.45,dk=bus&&deckAt(x1,z1)!=null?deckAt(x1,z1)/EX:null,yf=dk??land(x1+fx,z1+fz),yb=dk??land(x1-fx,z1-fz);
      vput(C.m,x1,(yf+yb)/2+.12,z1,h1,C.cl,C.W,C.H,al,c1,Math.atan2((yf-yb)*EX,C.cl*.9),c2,fl)}}
  liveF=nf;
  if(!liveF)for(const bt of BOATS){const[x,,z]=lanePos(bt.l,bt.s),[x2,,z2]=lanePos(bt.l,bt.s+bt.d*12),h=Math.atan2(x2-x,-(z2-z)),ds=Math.hypot(x-eye[0],eye[1],z-eye[2]),F=FERRYC,
    L=Math.max(F.cl,ds*kpx*6),Wd=Math.max(F.W,ds*kpx*2.6);vput(4,x,wtr(x,z)-.9/EX,z,h,L,Wd,F.H*Wd/F.W,1,F.c1,0,F.c2,3)}   // no live ferries: the timetable boats
  tvN=VN.reduce((a,b)=>a+b,0)}
// live ferries under way leave a wake: a centre line and two arms at the Kelvin angle
function ferryWakes(wq){if(!liveF)return wq;for(const v of TV.values()){if(!v.ferry||v.gone||v.a<.3||v.sp<1.5||v.cx==null)continue;
    const fx=Math.sin(v.dh),fz=-Math.cos(v.dh),rx=Math.cos(v.dh),rz=Math.sin(v.dh),sx=v.cx-fx*20,sz=v.cz-fz*20,y=wtr(v.cx,v.cz)+.3;
    for(let k=0;k<WK&&wq+24<=wArr.length;k++){const a=k*16,b=(k+1)*16,al=.5*(1-k/WK)*v.a;wArr.set([sx-fx*a,y,sz-fz*a,al,sx-fx*b,y,sz-fz*b,al*.8],wq);wq+=8;
      for(const q of[1,-1]){wArr.set([sx-fx*a+rx*q*a*.36,y,sz-fz*a+rz*q*a*.36,al*.7,sx-fx*b+rx*q*b*.36,y,sz-fz*b+rz*q*b*.36,al*.55],wq);wq+=8}}}
  return wq}
// ---------- live ships ----------
// /boats.json is nginx's 30-second copy of the AIS positions around the bay. fixesOf() turns whatever the source sends into
// plain fixes, so the source can change (Open Waters' GeoJSON today, a receiver's AIS-catcher ships.json as well) without
// the map noticing. AIS reports are often minutes old, so a moving ship is carried along its course until it would run aground.
const SHIPS=new Map(),btEl=document.getElementById('bts');
const TYPES={30:'Fishing',31:'Towing',32:'Towing',33:'Dredger',34:'Diving support',35:'Naval',36:'Sailing',37:'Pleasure craft',50:'Pilot',51:'Search and rescue',52:'Tug',53:'Port tender',54:'Pollution control',55:'Law enforcement',57:'Work barge',58:'Medical'};
const typeName=t=>TYPES[t]||(t>=40&&t<50?'High-speed craft':t>=60&&t<70?'Passenger':t>=70&&t<80?'Cargo':t>=80&&t<90?'Tanker':'Vessel');
const NAV={0:'under way',1:'at anchor',2:'not under command',3:'restricted in maneuvering',4:'constrained by draught',5:'moored',6:'aground',7:'fishing',8:'under sail'};
// looks: model, the length and beam it was built at (its height follows), livery and trim choices
const LOOK={box:[6,300,43,62],tank:[7,240,42,44],bulk:[8,190,32,40],tug:[9,28,10,14],sail:[10,13,4,17],small:[11,14,4.4,5.6],cruise:[12,290,36,58],ferry:[4,40,11,9]};
const RUST=[.5,.16,.13],HULLS=[[.1,.17,.28],[.13,.2,.2],[.42,.13,.12],[.12,.3,.42],[.2,.21,.24],[.08,.33,.3]],TRIM=[[.75,.3,.16],[.16,.42,.62],[.8,.6,.2],[.2,.5,.36]];
function lookOf(b){const t=/^ALCATRAZ (CLIPPER|FLYER|CITY|LEGACY)|^HORNBLOWER HYBRID/.test(b.name)?60:b.type,L=b.len,h=(b.id*2654435761>>>0)%997,H=HULLS[h%6],A=TRIM[h%4];
  if(t>=80&&t<90)return['tank',H,RUST,183];if(t>=70&&t<80)return L>=205?['box',H,A,300]:['bulk',H,RUST,180];
  if(t===36)return['sail',[.95,.96,.96],[.2,.3,.4],13];if(t>=60&&t<70)return L>130?['cruise',[.95,.96,.97],[.1,.24,.42],290]:['ferry',[.95,.97,.97],[.16,.3,.42],30];
  if(t>=40&&t<50)return['ferry',[.95,.97,.97],[.16,.3,.42],30];if(t===55||t===51||t===35)return[L>34?'tug':'small',t===35?[.55,.6,.64]:[.95,.95,.94],t===35?[.3,.34,.38]:[.92,.28,.12],14];
  if(t===31||t===32||t===52||t===33||t===57||t===53||t===54||t===50||t===30&&L>18)return L>90?['bulk',H,RUST,120]:['tug',H,t===50?[.95,.6,.1]:A,28];
  return L>60?['bulk',H,RUST,100]:['small',[.93,.94,.94],H,12]}
const num=v=>v==null||v===''||!isFinite(+v)?null:+v;
function fixesOf(d){const out=[],now=Date.now()/1000,push=(m,lat,lon,p,at)=>{const id=+m;if(!(id>=2e8&&id<8e8)||lat==null||lon==null||!isFinite(at))return;   // ships only: buoys and shore stations use other numbers
    const n=q=>num(q)||0,bow=n(p.to_bow),st=n(p.to_stern),po=n(p.to_port),sb=n(p.to_starboard);let len=num(p.length)??bow+st,bm=num(p.beam)??po+sb;const ty=num(p.type)||0;
    // many transponders were never set up and send nonsense: 0 m to the bow and 254 to the stern, a 254 m fireboat. Not believed
    const ok=len>=4&&len<=400&&bm>=1.5&&bm<=65&&len/bm>1.4&&len/bm<13&&!(bow===0&&st>=200)&&!(len>70&&(ty===30||ty>=34&&ty<=37||ty>=50&&ty<=55&&ty!==51||ty===58))&&!/UNCREWED/.test(p.name||'');if(!ok)len=bm=0;
    let hd=num(p.heading),cog=num(p.cog),sog=num(p.sog);if(hd==null||hd>=360)hd=null;if(cog==null||cog>=360)cog=null;if(sog==null||sog>60)sog=0;
    out.push({id,lat:+lat,lon:+lon,at,sog,cog,hd,type:num(p.type)||0,len,bm,ox:ok&&bow+st?(bow-st)/2:0,oy:ok&&po+sb?(sb-po)/2:0,
      name:String(p.name||'').replace(/[@;]+/g,' ').trim(),dest:String(p.destination||'').replace(/@+/g,' ').trim(),flag:p.flag||'',nav:num(p.nav_status)})};
  if(Array.isArray(d&&d.features))for(const f of d.features){const p=f.properties||{},c=f.geometry&&f.geometry.coordinates;if(c&&(p.kind||'vessel')==='vessel')push(p.mmsi??f.id,c[1],c[0],p,Date.parse(p.position_at)/1000)}
  else if(Array.isArray(d&&d.ships))for(const p of d.ships)push(p.mmsi,p.lat,p.lon,{...p,name:p.shipname,type:p.shiptype,sog:p.speed,nav_status:p.status,flag:p.country},now-(num(p.last_signal)??0));   // AIS-catcher
  return out}
async function pollBoats(){if(document.hidden)return;let d;try{const r=await fetch('/boats.json');if(!r.ok)throw 0;d=await r.json()}catch(e){for(const b of SHIPS.values())if(Date.now()/1000-b.at>1800)b.gone=1;if(btEl&&!SHIPS.size)btEl.textContent='none';return}
  const now=Date.now()/1000,pn=performance.now()/1000,seen=new Set();
  for(const f of fixesOf(d)){const age=now-f.at,mv=f.sog>.7;if(age>(mv?1500:10800)||age<-120)continue;   // under way and silent for 25 minutes: no telling where it is
    let b=SHIPS.get(f.id);seen.add(f.id);if(b&&b.at>=f.at){b.gone=0;continue}
    const old=b,h=(f.hd??(mv?f.cog:null)??(b?b.hdg:null)??f.cog??0)*Math.PI/180,c=(f.cog??f.hd??0)*Math.PI/180,v=mv?f.sog*KT:0;
    let[x,z]=toXZ(f.lat,f.lon);x+=Math.sin(h)*f.ox+Math.cos(h)*f.oy;z+=-Math.cos(h)*f.ox+Math.sin(h)*f.oy;   // the fix is the antenna's: shift to the middle of the ship
    if(x<bnd[0]||x>bnd[2]||z<bnd[1]||z>bnd[3])continue;
    b=b||{a:0,dx:null};Object.assign(b,f,{hdg:h*180/Math.PI,h,fx:x,fz:z,vx:Math.sin(c)*v,vz:-Math.cos(c)*v,v,t0:pn-age,gone:0});
    const[k,c1,c2,dl]=lookOf(b),M=LOOK[k];b.m=M[0];b.L=f.len||old&&old.L||dl;b.W=f.bm||b.L*M[2]/M[1];b.H=M[3]*Math.min(b.W/M[2],b.L/M[1]*1.4);b.c1=c1;b.c2=c2;
    // how far it can run on before it meets land
    b.run=0;if(v){const lim=v*900;const nose=b.L*.5+80;while(b.run<lim&&elevA(x+Math.sin(c)*(b.run+nose),z-Math.cos(c)*(b.run+nose))<0)b.run+=60}
    b.nk=null;
    SHIPS.set(f.id,b)}
  for(const[id,b]of SHIPS)if(!seen.has(id))b.gone=1;
  if(btEl)btEl.textContent=String([...SHIPS.values()].filter(b=>!b.gone).length)}
regionReady.then(()=>{pollBoats();setInterval(pollBoats,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollBoats()})});
// keep hulls off the land: open water means below sea level, with no pier shed over it
const wetAt=(x,z)=>{if(elevA(x,z)>=0)return false;if(!ROOF||!inTile(x,z))return true;const r=ROOF[Math.round((z-Z0)/CELL)*NX+Math.round((x-X0)/CELL)];return!(r>0&&r<45)};   // (what stands higher over water is a bridge)
const hits=(x,z,h,L,W)=>{let n=0;const s=Math.sin(h),c=Math.cos(h);for(let i=-3;i<=3;i++)for(let j=-1;j<2;j++){const a=i/6*L,b=j/2*W;if(!wetAt(x+s*a+c*b,z-c*a+s*b))n++}return n};
// how far to move a ship so that none of it is ashore (positions are some metres out, and so is the shoreline): the shortest way that works
function offShore(x,z,h,L,W){let n0=hits(x,z,h,L,W),o=[0,0];if(!n0)return o;const far=Math.max(90,Math.min(200,L));
  for(let r=6;r<=far;r+=r<40?6:14)for(let k=0;k<16;k++){const a=k*Math.PI/8,dx=Math.cos(a)*r,dz=Math.sin(a)*r,n=hits(x+dx,z+dz,h,L,W);if(n<n0){n0=n;o=[dx,dz];if(!n)return o}}return o}
// open water around a point, up to 240 m: how large a far-off boat may be drawn before it would touch the shore or a bridge
function roomAt(x,z){for(const r of[12,24,40,60,90,130,180,240])for(let k=0;k<8;k++){const a=k*Math.PI/4,px=x+Math.cos(a)*r,pz=z+Math.sin(a)*r;if(!wetAt(px,pz)||deckAt(px,pz)!=null)return r*.8}return 240}
function sized(b,x,z,f,L,t){if(f<=1)return 1;if(b.rm==null||t>b.rt){const r=roomAt(x,z);b.rt=t+1+Math.random();b.rm=b.rm==null?r:b.rm+(r-b.rm)*.5}return Math.max(1,Math.min(f,b.rm*2/L))}
const fkey=n=>String(n||'').toUpperCase().replace(/[^A-Z]/g,'');
const shA=()=>SW.k*SW.k*(3-2*SW.k)*.42*(.22+.78*sm(700,7000,camS.d));   // one layer of the cloud sheet
function stepBoats(t,dt,eye,PV,W,Hh){if(!SHIPS.size)return;let nudge=4;const kpx=2*Math.tan(FOV/2)/Hh,k=reduce?1:1-Math.exp(-dt*.7),fb=fol&&fol.b?SHIPS.get(fol.b):null;
  // the ferries 511 already tracks (fresher there) are not drawn twice
  const dup=new Set(),fp=[];for(const v of TV.values())if(v.ferry&&!v.gone&&v.cx!=null){dup.add(fkey(v.vid));fp.push(v)}dup.delete('');
  for(const[id,b]of SHIPS){const fer=b.type>=40&&b.type<50||b.type>=60&&b.type<70,twin=fer&&b!==fb&&(dup.has(fkey(b.name))||fp.some(v=>Math.hypot(v.cx-b.fx,v.cz-b.fz)<120));
    b.a+=((b.gone||twin?0:1)-b.a)*Math.min(1,dt*1.5);b.vis=0;if(b.gone&&b.a<.02){SHIPS.delete(id);continue}if(b.a<.02)continue;
    const nk=b.at+(bVao?'r':'');if(b.nk!==nk&&nudge-->0){b.nk=nk;[b.ox2,b.oz2]=offShore(b.fx,b.fz,b.h,b.L,b.W)}
    if(b.ox2==null)continue;   // not shown until it has been checked
    const e=Math.max(0,t-b.t0),run=b.v?Math.min(b.run,b.v*Math.min(e,900)):0,x=b.fx+(b.ox2||0)+(b.v?b.vx/b.v*run:0),z=b.fz+(b.oz2||0)+(b.v?b.vz/b.v*run:0);
    if(b.dx==null||Math.hypot(x-b.dx,z-b.dz)>4000){b.dx=x;b.dz=z;b.dh=b.h}else{b.dx+=(x-b.dx)*k;b.dz+=(z-b.dz)*k;b.dh+=angd(b.h-b.dh)*Math.min(1,dt*.5)}
    b.mv=b.v>0&&run<b.run;
    const y=wtr(b.dx,b.dz),ds=Math.hypot(b.dx-eye[0],y*EX-eye[1],b.dz-eye[2]),me=b===fb,small=b.L<40;
    const fa=b.a*(me?1:(small?1-sm(b.v?14000:5000,b.v?24000:9000,ds):1));if(fa<.02)continue;
    const w=PV[3]*b.dx+PV[7]*y*EX+PV[11]*b.dz+PV[15];if(w<=0)continue;
    b.sx=((PV[0]*b.dx+PV[4]*y*EX+PV[8]*b.dz+PV[12])/w*.5+.5)*W;b.sy=(-(PV[1]*b.dx+PV[5]*y*EX+PV[9]*b.dz+PV[13])/w*.5+.5)*Hh;b.vis=b.sx>0&&b.sx<W&&b.sy>0&&b.sy<Hh&&fa>.3;
    // true size, but never so small that it cannot be made out (nor, when enlarged, so tall that it pokes through a bridge)
    const f=sized(b,b.dx,b.dz,Math.max(1,ds*kpx*(b.v?small?6:10:small?3.5:7)/b.L),b.L,t),roll=small?Math.sin(t*.9+b.id%7)*.014:0;
    vput(b.m,b.dx,y,b.dz,b.dh,b.L*f,b.W*f,Math.min(b.H*f,Math.max(b.H,55)),fa,b.c1,roll,b.c2,3)}
  tvN=VN.reduce((a,b)=>a+b,0)}
const TACO=toXZ(37.597185,-122.50375),HORNET=toXZ(37.7727,-122.3029);
function stepTaco(eye){if(!RG||Math.hypot(TACO[0]-eye[0],eye[1],TACO[1]-eye[2])>9000)return;vput(13,TACO[0],land(...TACO),TACO[1],27.5*Math.PI/180,30,24,11,1,[.5,.37,.26],0,[.86,.2,.56],3);tvN++}
// wakes, longer behind a faster ship and wider behind a bigger one
function boatWakes(wq){for(const b of SHIPS.values()){if(b.dx==null||!b.mv||b.a<.3||b.v<1.5||!b.vis&&b.sx==null)continue;const fx=Math.sin(b.dh),fz=-Math.cos(b.dh),y=wtr(b.dx,b.dz)+.3,st=Math.max(9,b.v*2.6+b.L*.07),sx=b.dx-fx*b.L*.48,sz=b.dz-fz*b.L*.48,hw=b.W*.3;
    for(let k=0;k<WK&&wq+24<=wArr.length;k++){const a=k*st,c=(k+1)*st,al=.45*(1-k/WK)*b.a;
      for(const q of[0,1,-1]){const o0=q*(hw+a*.3),o1=q*(hw+c*.3);wArr.set([sx-fx*a-fz*o0,y,sz-fz*a+fx*o0,al*(q?.7:1),sx-fx*c-fz*o1,y,sz-fz*c+fx*o1,al*(q?.55:.8)],wq);wq+=8}}}
  return wq}
function boatAt(sx,sy){let best=null,bd=coarse?30:18;for(const b of SHIPS.values()){if(!b.vis)continue;const d=Math.hypot(b.sx-sx,b.sy-sy);if(d<bd){bd=d;best=b}}return best}
const boatName=b=>titleCase(b.name)||'Unnamed vessel';
const boatInfo=b=>`<b>${esc(boatName(b))}</b><br>${esc(typeName(b.type))}${b.len?` · ${b.len} m`:''}<br>${b.v?Math.round(b.sog*10)/10+' kt':esc(NAV[b.nav]&&b.nav?NAV[b.nav]:'stopped')}`;
function transitAt(sx,sy){let best=null,bd=coarse?30:18;for(const v of TV.values()){if(!v.vis||v.a<.3)continue;const d=Math.hypot(v.sx-sx,v.sy-sy);if(d<bd){bd=d;best=v}}return best}
function transitInfo(v){if(v.u){const now=Date.now()/1000+v.off,nx=v.u.find(q=>q[2]>=now)||v.u[v.u.length-1],m=Math.max(0,Math.round((nx[1]-now)/60)),here=nx[1]<=now;
    return `<b>${esc(v.name)}</b><br>to ${esc(v.dest)}<br>${here?'at '+esc(BT.st[nx[0]][2]):'next '+esc(BT.st[nx[0]][2])+' · '+(m?m+' min':'arriving')}`}
  return `<b>${esc(v.name)}</b>${v.line&&v.line.to?'<br>to '+esc(v.line.to):''}${v.vid?'<br>vehicle '+esc(v.vid):''}${v.sp>.5?'<br>'+Math.round(v.sp*2.237)+' mph':''}`}
// vehicle models, built in metres then normalised to unit length/width/height (front +z, base y=0); x y z part per vertex
const VMOD=(()=>{const T=[],R=[];
  const tri=(a,b,c,p)=>T.push(a[0],a[1],a[2],p,b[0],b[1],b[2],p,c[0],c[1],c[2],p),quad=(a,b,c,d,p)=>{tri(a,b,c,p);tri(a,c,d,p)};
  const box=(x0,x1,y0,y1,z0,z1,p,pt)=>{quad([x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1],p);quad([x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0],p);
    quad([x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0],p);quad([x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1],p);
    quad([x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0],pt??p);quad([x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1],3)};
  const prZ=(sc,z0,z1,p)=>{const n=sc.length;for(let i=0;i<n;i++){const a=sc[i],b=sc[(i+1)%n];quad([a[0],a[1],z0],[b[0],b[1],z0],[b[0],b[1],z1],[a[0],a[1],z1],p)}
    for(let i=1;i<n-1;i++){tri([sc[0][0],sc[0][1],z1],[sc[i][0],sc[i][1],z1],[sc[i+1][0],sc[i+1][1],z1],p);tri([sc[0][0],sc[0][1],z0],[sc[i+1][0],sc[i+1][1],z0],[sc[i][0],sc[i][1],z0],p)}};
  const prY=(pl,y0,y1,p,pt)=>{const n=pl.length;for(let i=0;i<n;i++){const a=pl[i],b=pl[(i+1)%n];quad([a[0],y0,a[1]],[b[0],y0,b[1]],[b[0],y1,b[1]],[a[0],y1,a[1]],p)}
    for(let i=1;i<n-1;i++){tri([pl[0][0],y1,pl[0][1]],[pl[i][0],y1,pl[i][1]],[pl[i+1][0],y1,pl[i+1][1]],pt??p);tri([pl[0][0],y0,pl[0][1]],[pl[i+1][0],y0,pl[i+1][1]],[pl[i][0],y0,pl[i][1]],3)}};
  const model=(L,W,H,f)=>{const s=T.length;f();for(let i=s;i<T.length;i+=4){T[i]/=W;T[i+1]/=H;T[i+2]/=L}R.push([s/4,(T.length-s)/4])};
  // 0 bus: 12 m low-floor
  model(12,2.55,3.2,()=>{const hw=1.275;
    for(const z of[3.7,-2.6])for(const q of[-1,1])box(q>0?.95:-1.25,q>0?1.25:-.95,0,1,z-.5,z+.5,3);
    box(-hw,hw,.32,1.18,-6,6,0);box(-hw+.01,hw-.01,1.18,2.62,-5.9,5.8,1);
    for(const z of[-5.95,-3.1,-.4,2.4,5.68])box(-hw,hw,1.18,2.62,z,z+.32,0);
    box(-hw,hw,2.62,2.95,-6,6,0);prZ([[-hw,2.95],[hw,2.95],[1.08,3.12],[-1.08,3.12]],-5.97,5.97,2);box(-.75,.75,3.12,3.34,-1.4,2.6,5);
    box(-1.18,1.18,.95,2.88,5.98,6.04,1);box(-.95,.95,2.66,2.9,6.02,6.07,6);box(-1.24,1.24,.32,.5,5.98,6.08,3);
    for(const q of[-1,1]){box(q>0?.78:-1.12,q>0?1.12:-.78,.52,.74,6,6.07,6);box(q>0?.85:-1.15,q>0?1.15:-.85,.55,1,-6.06,-6,7)}});
  const rail=(L,W,H,o)=>model(L,W,H,()=>{const hw=W/2,hl=L/2,f=o.fl;
    for(const z of[hl-3.6,3.6-hl])box(-hw*.82,hw*.82,.1,f,z-1.4,z+1.4,3);
    box(-hw,hw,f,f+.75,-hl,hl,0);if(o.st)box(-hw-.012,hw+.012,f+.35,f+.6,-hl+.05,hl-.05,4);
    let y=f+.75;for(const[b0,b1]of o.bi?[[f+.75,f+1.65],[f+2.45,f+3.35]]:[[f+.75,f+1.85]]){if(b0>y)box(-hw,hw,y,b0,-hl,hl,0);box(-hw+.01,hw-.01,b0,b1,-hl,hl,1);
      for(let z=-hl+.2;z<hl-.4;z+=2.6)box(-hw,hw,b0,b1,z,z+.28,0);y=b1}
    const top=H-.32;box(-hw,hw,y,top,-hl,hl,0);prZ([[-hw,top],[hw,top],[hw*.72,H-.05],[-hw*.72,H-.05]],-hl+.02,hl-.02,2);
    if(o.pan){box(-.07,.07,H-.05,H+.42,hl*.35,hl*.35+.14,3);box(-.6,.6,H+.38,H+.46,hl*.35-.1,hl*.35+.24,3)}else box(-hw*.4,hw*.4,H-.05,H+.12,-hl*.4,hl*.4,3);
    for(const q of[1,-1]){box(-hw*.85,hw*.85,f+.75,y-.12,q>0?hl-.01:-hl-.05,q>0?hl+.05:-hl+.01,1);
      for(const xs of[-1,1])box(xs>0?hw*.45:-hw*.75,xs>0?hw*.75:-hw*.45,f+.28,f+.52,q>0?hl:-hl-.06,q>0?hl+.06:-hl,q>0?6:7)}});
  rail(23,2.65,3.5,{fl:.95,st:1,pan:1});     // 1 light rail (Muni Metro, VTA, F-line, SMART)
  rail(21.3,3.2,3.3,{fl:1,st:1});            // 2 BART
  rail(26,3.1,4.9,{fl:.6,st:1,bi:1});        // 3 bilevel (Caltrain, ACE, Capitol Corridor)
  // 4 ferry: pointed hull, two cabin decks, wheelhouse
  model(40,11,9,()=>{const hull=[[-5.5,-20],[5.5,-20],[5.5,6],[4.2,13],[1.6,18.5],[0,20],[-1.6,18.5],[-4.2,13],[-5.5,6]];
    prY(hull,0,.95,3,3);prY(hull,.95,2.3,0,2);box(-5.52,5.52,1.7,2,-20.02,6,4);
    box(-4.9,4.9,2.3,4.7,-18,8,0);box(-4.92,4.92,3,4.2,-17.6,7.6,1);box(-4.1,4.1,4.7,6.8,-14,3,0);box(-4.12,4.12,5.25,6.35,-13.6,2.6,1);
    box(-4.6,4.6,6.8,7,-15,4,2);box(-2.2,2.2,7,8.4,-1,2.6,0);box(-2.22,2.22,7.4,8.15,-.8,2.62,1);box(-2.4,2.4,8.4,8.55,-1.2,2.8,2);
    box(-.12,.12,8.55,10.2,0,.3,3);box(-.3,.3,9.8,10,0,.3,6)});
  // 5 cable car: open sides, cream posts, clerestory roof, running boards
  model(8.5,2.5,3.4,()=>{const hw=1.25;box(-1,1,.15,.75,-3,3,3);box(-hw,hw,.75,1.45,-3.2,3.2,0);box(-hw+.02,hw-.02,1.45,2.6,-3.2,3.2,1);
    for(let z=-3.2;z<3.1;z+=.8)box(-hw,hw,1.45,2.6,z,z+.12,4);box(-hw,hw,2.6,2.85,-3.4,3.4,4);
    prZ([[-hw-.08,2.85],[hw+.08,2.85],[.7,3.15],[-.7,3.15]],-3.5,3.5,2);box(-.55,.55,3.15,3.4,-2.6,2.6,4);
    for(const q of[1,-1])box(-hw,hw,.75,1.05,q>0?3.2:-4.25,q>0?4.25:-3.2,0)});
  // ships, from the waterline up (hulls start 1.5 m under it): 0 is the hull, 4 its boot-top or stack colour, 5 white superstructure
  const hull=(L,W,f,st=.86)=>{const h=W/2,b=L/2;return[[-h*st,-b],[h*st,-b],[h,-b+L*.05],[h,b-f],[h*.72,b-f*.5],[h*.3,b-f*.14],[0,b],[-h*.3,b-f*.14],[-h*.72,b-f*.5],[-h,b-f],[-h,-b+L*.05]]};
  const ship=(L,W,dk,f)=>{const q=hull(L,W,f);prY(q,-1.5,1.2,4,4);prY(q,1.2,dk,0,2)};
  const house=(w,y0,y1,z0,z1,n)=>{const h=(y1-y0)/n;for(let i=0;i<n;i++){box(-w,w,y0+i*h,y0+(i+.45)*h,z0,z1,5);box(-w+.15,w-.15,y0+(i+.45)*h,y0+(i+.8)*h,z0+.2,z1-.1,1);box(-w,w,y0+(i+.8)*h,y0+(i+1)*h,z0,z1,5)}};
  // 6 container ship (300 x 43 m): bays of boxes in mixed colours, bridge a third back from the bow, funnel aft
  model(300,43,62,()=>{ship(300,43,16,46);const C=[4,0,5,2,4,3,0,5,4,2];let k=0;
    for(let b=0;b<17;b++){const z=-136+b*14.6;if(b===4||b===11)continue;const hi=b>14?2:b>12?4:b<1?4:6-(b*7%3===0?1:0);
      for(let c=0;c<4;c++){const x=-20.4+c*10.2;for(let t=0;t<hi;t+=2){const y=17+t*2.6;box(x+.15,x+10.05,y,y+Math.min(2,hi-t-((c+b)%5===0?1:0))*2.6,z,z+13,C[k++*7%10])}}}
    house(17,16,48,24.5,36,9);box(-21.5,21.5,43.5,46.5,28,34,5);box(-21.4,21.4,44.2,46,27.9,34.1,1);box(-.6,.6,48,60,30,31,5);
    box(-8,8,16,42,-77,-66,5);box(-4.5,4.5,42,49,-76,-68,4);box(-.4,.4,16,30,138,139,5)});
  // 7 tanker (240 x 42 m): long low deck with pipes and the manifold crane, house and funnel at the stern
  model(240,42,44,()=>{ship(240,42,12,34);box(-1.8,1.8,12,14.5,-78,98,4);box(-6,-4.6,12,13.6,-78,90,5);box(4.6,6,12,13.6,-78,90,5);box(-18,18,12,13.8,-2,1,5);box(-18,18,12,13.8,5,8,5);
    for(const x of[-9,9]){box(x-.7,x+.7,12,25,2,3.4,5);box(x-.5,x+.5,24,25.2,-13,3,5)}for(let z=-70;z<95;z+=27)box(-19,19,12,12.7,z,z+1.2,4);
    house(15,12,33,-104,-88,6);box(-21,21,29.5,32.5,-94,-88.5,5);box(-20.8,20.8,30.2,32,-94,-88.3,1);box(-5,5,12,38,-115,-106,4);box(-.5,.5,33,42,-94,-93,5)});
  // 8 bulk / general cargo (190 x 32 m): hatches with cranes between, house aft
  model(190,32,40,()=>{ship(190,32,11,28);for(let i=0;i<5;i++){const z=-58+i*27;box(-10,10,11,13.6,z,z+19,2);if(i<4){box(-1.4,1.4,11,28,z+21.3,z+24,5);box(-.7,.7,26,27.6,z+4,z+23,4)}}
    house(12,11,31,-85,-71,6);box(-16,16,27,30,-76,-71,5);box(-15.8,15.8,27.8,29.5,-76,-70.8,1);box(-3.5,3.5,11,35,-92,-86,4);box(-.4,.4,31,39,-78,-77,5)});
  // 9 tug or workboat (28 x 10 m): high bow, house forward, twin stacks, open working deck
  model(28,10,14,()=>{const q=hull(28,10,9,.9);prY(q,-1,1.1,3,3);prY(q,1.1,2.1,0,2);prY(q.filter(v=>v[1]>3).concat([[-4.9,3]]).concat([[4.9,3]]).sort((a,b)=>Math.atan2(a[0],a[1]-6)-Math.atan2(b[0],b[1]-6)),2.1,3.4,0,2);
    box(-3.5,3.5,2.1,4.9,-3,7.5,5);box(-3.52,3.52,3.3,4.2,-2.4,7.52,1);box(-2.4,2.4,4.9,7.7,.5,5,5);box(-2.45,2.45,5.9,7.2,.45,5.05,1);box(-2.7,2.7,7.7,8,.2,5.3,4);
    for(const x of[-2.6,2.6])box(x-.55,x+.55,4.9,7.6,-2.8,-1.4,4);box(-.12,.12,8,13,1.8,2.1,5);box(-.3,.3,12.4,12.7,1.8,2.1,6);box(-1,1,2.1,3.3,-7,-5,3)});
  // 10 sailing boat (13 x 4 m): jib and main as thin plates
  model(13,4,17,()=>{const q=hull(13,4,6.5,.7);prY(q,-.4,1.1,5,2);box(-1,1,1.1,1.75,-3,1.6,5);box(-1.02,1.02,1.25,1.55,-2.6,1.4,1);box(-.09,.09,1.1,17,1,1.2,3);
    for(const q of[-1,1]){tri([.03*q,2.2,.95],[.55*q,2.2,-5.2],[.03*q,16.6,.95],5);tri([.03*q,1.5,6.3],[.7*q,1.6,1.4],[.03*q,14.5,1.15],5)}});
  // 11 small powerboat, fishing or pilot boat (14 x 4.4 m)
  model(14,4.4,5.6,()=>{const q=hull(14,4.4,6,.92);prY(q,-.5,.45,4,4);prY(q,.45,1.5,0,5);box(-1.6,1.6,1.5,3.1,-3,2.6,5);box(-1.63,1.63,2,2.75,-2.4,2.65,1);box(-1.75,1.75,3.1,3.25,-3.6,2.7,5);box(-.05,.05,3.25,5.5,-1,-.9,3);box(-.2,.2,5.2,5.4,-1,-.8,6)});
  // 12 cruise ship (290 x 36 m)
  model(290,36,58,()=>{const q=hull(290,36,50);prY(q,-1.5,1.2,4,4);prY(q,1.2,14,0,5);house(17.6,14,36,-128,88,7);house(15.5,36,44,-110,70,3);box(-17.9,17.9,36,38.8,74,86,1);box(-5,5,44,56,-72,-56,4);box(-11,11,44,45,-40,30,2);box(-.6,.6,44,57,60,61,5);
    for(const x of[-18,18])for(let z=-105;z<60;z+=18)box(x-.7,x+.7,17,19.6,z,z+11,4)});
  // 13 the Taco Bell Cantina on Pacifica State Beach, from the OSM outline and photos. Model z runs up the coast (27.5°), -x faces the sea.
  // Cedar siding (livery) under a shingled roof (8) that falls to the sea, hipped at the north end; the sign tower is silvered vertical
  // boards (10) with the bell (accent) on its street and south faces; white pipe posts (5) on timber outriggers stand around the walls
  // and step up the rakes; grey-railed (9) decks on the sea, north and street sides
  model(30,24,11,()=>{
    const ry=x=>3.3+(x+9.9)*4.9/11.1;   // the roof's west slope: eave at the sea wall, ridge at x 1.2
    // walls: the dining room on the sea side (its west wall leans 8° off the coast) and the main block
    prY([[-9.2,-9.8],[-4.8,-9.8],[-4.8,11],[-7.4,11],[-9.3,-3.5]],-1.5,3.3,0);box(-4.8,6.4,-1.5,3.3,-11,15.2,0);
    // the roof, as one shell: west slope, NW and N hips, short east slope behind the street parapet
    {const W0=[-9.9,3.3,-10.4],W1=[-9.9,3.3,11.6],R0=[1.2,8.2,-10.4],R1=[1.2,8.2,9.4],E0=[5.9,6.4,-10.4],E1=[5.9,6.4,11.6],NW=[-5.3,4.3,15.8],NE=[6.9,4.3,15.8];
      quad(W0,W1,R1,R0,8);tri(W1,NW,R1,8);tri(R1,NW,NE,8);quad(R0,R1,E1,E0,8);tri(E1,R1,NE,8);box(1,1.4,8.1,8.4,-10.4,9.4,9)}
    tri([-9.3,3.3,-9.85],[1.2,8.15,-9.85],[1.2,3.3,-9.85],0);   // the south gable
    // street side: lower wing in front of the sign tower, the tower, the entry bay, the tall wall and its parapet, the rake down to the north
    box(1,6.4,3.3,4.5,-11,-2.6,0,9);box(.4,5,4.5,9,-10.8,-3.6,10);box(.3,5.1,9,9.2,-10.9,-3.5,9);
    box(4,6.4,3.3,4.4,-2.6,2,0,9);box(5.5,6.4,3.3,6.6,-3.6,11.6,0);box(5.4,6.5,6.6,6.75,-3.6,11.6,10);box(2.4,5.8,6.6,8.7,1.4,3.4,10);
    quad([6.4,3.3,11.6],[6.4,6.6,11.6],[6.4,4.5,15.2],[6.4,3.3,15.2],0);
    box(6.4,8.3,3,3.45,-3,1.9,9);box(6.4,6.47,0,2.5,-1.4,.6,3);box(6.4,6.46,.15,2.3,-1.3,.5,1);   // entry canopy and doors
    box(6.4,6.46,.9,2.7,4.2,8.2,1);box(6.4,6.46,1,2.4,-2.3,-1.7,1);box(6.4,6.46,1.6,2.6,11.5,14,1);
    // the bell on the tower: east face and south face
    const bell=(f,c,y0)=>{for(const[u,v0,v1]of[[1.05,0,.25],[.9,.25,.6],[.75,.6,1.2],[.6,1.2,1.55],[.35,1.55,1.8]])f(c-u,c+u,y0+v0,y0+v1,4);
      f(c-.45,c-.05,y0+.32,y0+.62,6);f(c-1.5,c+1.5,y0-.55,y0-.22,4)};
    bell((a,b,y0,y1,p)=>box(5,5.12,y0,y1,a,b,p),-7.2,6.9);bell((a,b,y0,y1,p)=>box(a,b,y0,y1,-10.92,-10.8,p),2.7,6.9);
    // sea side glass, in panes between cedar mullions; the panes stand just proud of the wall
    const glass=(ax,az,bx,bz,n,ox,oz,y0=.9,y1=2.9)=>{for(let i=0;i<n;i++){const u0=(i+.06)/n,u1=(i+.94)/n,P=u=>[ax+(bx-ax)*u+ox,az+(bz-az)*u+oz];
      const[p,q]=[P(u0),P(u1)];quad([p[0],y0,p[1]],[q[0],y0,q[1]],[q[0],y1,q[1]],[p[0],y1,p[1]],1)}};
    glass(-9.2,-9.2,-9.3,-4,3,-.06,0);glass(-9.25,-2.5,-7.5,10.4,7,-.06,0);glass(-7.2,11.06,-5.1,11.06,2,0,0);glass(-4.4,15.26,5.6,15.26,4,0,0,1,2.8);
    glass(-8.6,-9.86,-5.4,-9.86,2,0,0);
    // decks: the sea side, the north end and the street front either side of the entry, with a boardwalk to the street
    box(-12.6,-9.1,-1,.55,-12.5,11,10);prY([[-9.15,-2],[-7.4,11],[-7.4,12.5],[-9.15,12.5]],-1,.55,10);box(-12.6,-4.8,-1,.55,11,15.2,10);box(-12.6,6.4,-1,.55,15.2,18.2,10);
    box(6.4,9,-1,.5,-9,9,10);box(9,13,-1,.22,-2.4,1.4,10);
    const rail=(ax,az,bx,bz,y=.55)=>{const L=Math.hypot(bx-ax,bz-az),n=Math.max(1,Math.round(L/.6)),d=.05;const P=u=>[ax+(bx-ax)*u,az+(bz-az)*u];
      const bar=(p,q,y0,y1,w)=>box(Math.min(p[0],q[0])-w,Math.max(p[0],q[0])+w,y0,y1,Math.min(p[1],q[1])-w,Math.max(p[1],q[1])+w,9);
      bar(P(0),P(1),y+.98,y+1.08,.06);bar(P(0),P(1),y+.12,y+.18,.04);for(let i=0;i<=n;i++){const p=P(i/n),w=i%4===0?.08:d;bar(p,p,y,y+1,w)}};
    rail(-12.6,-12.5,-12.6,18.2);rail(-12.6,18.2,6.4,18.2);rail(-12.6,-12.5,-9.2,-12.5);rail(6.4,15.2,6.4,18.2);
    rail(9,-9,9,-2.4,.5);rail(9,1.4,9,9,.5);rail(6.4,-9,9,-9,.5);rail(6.4,9,9,9,.5);
    // white pipe posts on timber outriggers, standing a metre off the wall and stepping up with the roof
    const post=(x,z,top,wx,wz)=>{box(x-.17,x+.17,-1,top,z-.17,z+.17,5);const y=top-1.5;
      box(Math.min(x,wx)-.2,Math.max(x,wx)+.2,y-.32,y,Math.min(z,wz)-.16,Math.max(z,wz)+.16,10)};
    for(const[z,t]of[[-8.6,6.1],[-3.3,8],[2.3,9.8],[7,9.8],[12.6,7.6]])post(7.35,z,t,6.2,z);         // street side
    for(const x of[-8,-4.6,-1.3])post(x,-11,ry(x)+1.4,x,-9.8);                                    // south gable
    for(const x of[-3.6,.8,5])post(x,16.15,6,x,15);                                                // north end
    for(const z of[-7,-.5,5.5])post(-10.35,z,5,-9,z);                                              // sea side
    box(.1,5,-1.5,2.5,-14.2,-11,0,10);   // the store shed off the south wall
  });
  return{V:new Float32Array(T),R}})();
const vhVao=gl.createVertexArray();gl.bindVertexArray(vhVao);
gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,VMOD.V,gl.STATIC_DRAW);
{const l=gl.getAttribLocation(VH.p,'p');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0)}
const vhBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vhBuf);gl.bufferData(gl.ARRAY_BUFFER,Math.max(...VC)*64,gl.DYNAMIC_DRAW);
for(const[nm,of]of[['ia',0],['ib',16],['ic',32],['id',48]]){const l=gl.getAttribLocation(VH.p,nm);gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,64,of);gl.vertexAttribDivisor(l,1)}
let bVao=null,bMain=0,bCoral=0,bCoralOff=0,bBW=0,bBE=0,bCrn=0,bCrown=0,bCrownOff=0,bSutro=0,bSutroOff=0,bLk=0,bLkOff=0,grow0=-1,cT=[],cRest=0;
const TAC=toXZ(37.79517,-122.40279),COIT=[3009,-3593.5],FB=[4101,-2834],FBT=[4086,-2824],HPC=[6930,5574];  // centres from the OSM outlines
const GN=GONE.map(([k,r])=>[...toXZ(...SPOT[k]),r]);
async function buildCity(){
  const bc=await unz(R.bc),bv=i16(await unz(R.bv)),bh=i16(await unz(R.bh)),bb=i16(await unz(R.bb));
  const nB=bc.length;let nv=0,ni=0;for(let i=0;i<nB;i++){nv+=bc[i]*2;ni+=bc[i]*6+(bc[i]-2)*3}
  for(const t of R.tall){const n=t.v.length/2;nv+=n*2;ni+=n*6+(n-2)*3}for(const p of prisms){nv+=8;ni+=24+6}nv+=9000;ni+=36000;
  for(const t of ISL.alc.concat(ISL.ti)){const n=t.v.length/2;nv+=n*2+16;ni+=n*6+(n-2)*3+60}nv+=2400+14000;ni+=9000+36000;  // islands; bridge towers and piers
  for(const q of ISL.wd||[]){nv+=q.length;ni+=q.length*4.5}
  const SKIP=new Set(ISL.ti.flatMap(t=>t.x||[]).concat(ISL.wx||[]));  // DataSF footprints the new Treasure Island towers replace
  const V=new Int16Array(nv*4),UP=new Int16Array(nv*2),I=new Uint32Array(ni),IC=[],IBW=[],IBE=[],GRP=[null,IC,IBW,IBE];ROOF=new Float32Array(NX*NZ);
  let v=0,ii=0;const flat=new Float64Array(Math.max(256,...R.tall.map(t=>t.v.length/2))*2+8),tri=[];
  const ec=typeof earcut==='function'?earcut:(f=>{const o=[];for(let k=1;k<f.length/2-1;k++)o.push(0,k,k+1);return o});
  function emit(pts,n,base,hb,ht,top,target,hi=null){ // hi: the highest ground under it, which carries the roof, so a stretched slope does not bury it
    // pts: Float64Array x,z (m); base: per-vertex metres or scalar
    const v0=v;for(let k=0;k<n;k++){const bs=typeof base==='number'?base:base[k];
      V[v*4]=Math.round(pts[k*2]*2);V[v*4+1]=Math.round(pts[k*2+1]*2);V[v*4+2]=Math.round(bs*4);V[v*4+3]=Math.round(hb*4);UP[v*2+1]=Math.round(ht*4);v++}
    for(let k=0;k<n;k++){const bs=typeof base==='number'?base:base[k],tx=top?top[k*2]:pts[k*2],tz=top?top[k*2+1]:pts[k*2+1];
      V[v*4]=Math.round(tx*2);V[v*4+1]=Math.round(tz*2);V[v*4+2]=Math.round(bs*4);V[v*4+3]=Math.round(ht*4);UP[v*2+1]=V[v*4+3];if(hi!=null)UP[v*2]=Math.round(Math.max(0,Math.min(hi-bs,ht*.7))*4);v++;
      const ci=Math.round((tx-X0)/CELL),cj=Math.round((tz-Z0)/CELL);if(ci>=0&&cj>=0&&ci<NX&&cj<NZ){const q=cj*NX+ci;ROOF[q]=Math.max(ROOF[q],bs+ht)}}
    const push=target?(...a)=>target.push(...a):(...a)=>{for(const x of a)I[ii++]=x};
    for(let k=0;k<n;k++){const k2=(k+1)%n;push(v0+k,v0+k2,v0+n+k2,v0+k,v0+n+k2,v0+n+k)}
    const tr=n===3?[0,1,2]:ec(top?top.subarray(0,n*2):pts.subarray(0,n*2));for(let k=0;k<tr.length;k++)push(v0+n+tr[k])}
  // in 1 km tiles, tallest first within each: only the tiles on screen are drawn, and from afar only their taller buildings
  const off=new Uint32Array(nB),ky=new Float64Array(nB),ord=new Uint32Array(nB);{let q=0;for(let b=0;b<nB;b++){off[b]=q;ord[b]=b;const i=Math.floor((bv[q*2]*.5-X0)/1000),j=Math.floor((bv[q*2+1]*.5-Z0)/1000);ky[b]=(j*1000+i)*2+(bh[b]*.25>=22?0:1);q+=bc[b]}}
  ord.sort((a,b)=>ky[a]-ky[b]);cT=[];let tk=-1,T=null;
  let p=0,t0=performance.now();
  for(let o=0;o<nB;o++){const b=ord[o],n=bc[b],k0=Math.floor(ky[b]/2);p=off[b];let x=0,z=0,sx=0,sz=0;
    if(k0!==tk){tk=k0;T={x:X0+(k0%1000)*1000,z:Z0+Math.floor(k0/1000)*1000,s:ii,big:0,n:0,h:0,g:0};cT.push(T)}
    for(let k=0;k<n;k++){x+=bv[(p+k)*2]*.5;z+=bv[(p+k)*2+1]*.5;flat[k*2]=x;flat[k*2+1]=z;sx+=x;sz+=z}
    if(SKIP.has(b))continue;const h=bh[b]*.25,base=Math.max(0,bb[b]*.25);
    if(Math.hypot(sx/n-FB[0],sz/n-FB[1])<40&&h>10)continue; // Ferry Building's LiDAR slab: modelled below
    if(Math.hypot(sx/n-CH0[0],sz/n-CH0[1])<60)continue; // City Hall: modelled below
    if(GN.some(q=>Math.hypot(sx/n-q[0],sz/n-q[1])<q[2]))continue; // the windmills and such: modelled in locals.js
    if(Math.hypot(sx/n-HPC[0],sz/n-HPC[1])<30&&h>40)continue; // the Hunters Point gantry crane: modelled below
    if(coarse&&h<9){continue}
    let hi=0;for(let k=0;k<n;k++)hi=Math.max(hi,land(flat[k*2],flat[k*2+1]));
    emit(flat,n,base,0,h,null,null,hi);T.n=ii-T.s;if(h>=22)T.big=T.n;T.h=Math.max(T.h,h);T.g=Math.max(T.g,base,hi);
    if((o&1023)===0&&performance.now()-t0>30){await new Promise(r=>setTimeout(r));t0=performance.now()}}
  cRest=ii;
  const isCoral=(cx,cz,t)=>{const g=GG_S.concat(GG_N).map(q=>toXZ(...q));if(g.some(q=>Math.hypot(q[0]-cx,q[1]-cz)<60))return 1;
    if(BAYT.concat([SAS]).some(q=>{const r=toXZ(...q);return Math.hypot(r[0]-cx,r[1]-cz)<45}))return -1;  // Bay Bridge towers: modelled below
    {const a=toXZ(...BAYT[1]),b=toXZ(...BAYT[2]);if(Math.hypot((a[0]+b[0])/2-cx,(a[1]+b[1])/2-cz)<40)return -1}  // its centre anchorage too
    if(Math.hypot(SUTRO[0]-cx,SUTRO[1]-cz)<80&&(t.h>60||t.m>0))return 1;return 0};
  const SFC=[3793.4,-2195.0],SFA=-40.2*Math.PI/180,IS=[];
  for(const t of R.tall){const n=t.v.length/2;let cx=0,cz=0;for(let k=0;k<n;k++){flat[k*2]=t.v[k*2];flat[k*2+1]=t.v[k*2+1];cx+=t.v[k*2]/n;cz+=t.v[k*2+1]/n}
    if(t.h>300&&Math.hypot(cx-SFC[0],cz-SFC[1])<45)continue; // Salesforce Tower: modelled below
    if(Math.hypot(SUTRO[0]-cx,SUTRO[1]-cz)<80&&(t.h>60||t.m>0))continue; // Sutro Tower: modelled below
    if(Math.hypot(cx-TAC[0],cz-TAC[1])<45||Math.hypot(cx-COIT[0],cz-COIT[1])<20)continue; // Transamerica, Coit: modelled below
    if(Math.hypot(cx-CH0[0],cz-CH0[1])<60||t.n==='Chase Center')continue; // City Hall: modelled below; the arena in locals.js
    const c=isCoral(cx,cz,t);if(c<0)continue;let mh=t.m;if(c&&mh>20&&mh<22)mh=0; // Golden Gate legs: OSM starts them at the deck pier
    let top=null;if(t.t<1){top=new Float64Array(n*2);for(let k=0;k<n;k++){top[k*2]=cx+(flat[k*2]-cx)*t.t;top[k*2+1]=cz+(flat[k*2+1]-cz)*t.t}}
    if(t.h>100&&EC.some(q=>Math.hypot(q[0]-cx,q[1]-cz)<48))ECB.push([Array.from(flat.subarray(0,n*2)),Math.max(0,t.b),t.h]);   // outlined in lights in December
    if(t.l){let lo=1e9,hi=0;for(let k=0;k<n;k++){const y=land(flat[k*2],flat[k*2+1]);lo=Math.min(lo,y);hi=Math.max(hi,y)}if(!(coarse&&t.h<9))emit(flat,n,lo,0,t.h,null,null,hi);continue}
    emit(flat,n,Math.max(0,t.b),mh,t.h,top,c?IC:null)}
  for(const q of prisms){q.ring.forEach((r,k)=>{flat[k*2]=r[0];flat[k*2+1]=r[1]});emit(flat,4,q.base,0,q.h,null,GRP[q.coral])}
  const A4=new Float64Array(8),B4=new Float64Array(8);
  // oriented box: centre c, axis ax; half-sizes along/across at the bottom (al,ac) and top (al1,ac1); from h0 to h1 above base
  const obox=(c,ax,al,ac,base,h0,h1,al1,ac1,tg)=>{const pp=[-ax[1],ax[0]],rg=(a,b,o)=>[[1,1],[-1,1],[-1,-1],[1,-1]].forEach(([i,j],k)=>{o[k*2]=c[0]+ax[0]*a*i+pp[0]*b*j;o[k*2+1]=c[1]+ax[1]*a*i+pp[1]*b*j});
    rg(al,ac,A4);rg(al1??al,ac1??ac,B4);emit(A4,4,base,h0,h1,B4,tg)};
  { // Bay Bridge west span towers (1936, grey steel): two riveted legs either side of the deck, portal struts, on concrete caissons
    const Tt=BAYT.map(q=>toXZ(...q)),ax=nrm(sub(Tt[3],Tt[0])),pp=[-ax[1],ax[0]];
    for(const c of Tt){obox(c,ax,14,19,0,-2,9,null,null,IBW);
      for(const sd of[-12,12])obox(add(c,mul(pp,sd)),ax,5,2.6,0,9,159,3.2,2,IBW);
      for(const h of[30,88,122,148])obox(c,ax,2.2,11,0,h,h+(h>140?6:3.5),null,null,IBW)}}
  { // Hunters Point gantry crane (1947): two 225 m truss girders 52 m up, reaching out over the water on both sides of the pier
    const ax=nrm([133,-181]),pp=[-ax[1],ax[0]],g=land(...HPC),at=(a,b)=>add(HPC,add(mul(ax,a),mul(pp,b))),A=new Float64Array(8),Bt=new Float64Array(8);
    const sq=(c,w,o)=>[[w,w],[-w,w],[-w,-w],[w,-w]].forEach(([i,j],k)=>{const q=add(c,add(mul(ax,i),mul(pp,j)));o[k*2]=q[0];o[k*2+1]=q[1]});
    const bar=(a0,b0,h0,a1,b1,h1,w)=>{sq(at(a0,b0),w,A);sq(at(a1,b1),w,Bt);emit(A,4,g,h0,h1,Bt,IBW)};   // a post, or a brace leaning from one point to another
    for(const s of[-1,1]){const b=s*14;
      for(const h of[37,48.5])obox(at(0,b),ax,112,1.3,g,h,h+2,null,null,IBW);
      for(let k=0;k<14;k++){const a=-112+k*16;bar(a,b,39,a+(k%2?0:16),b,48.5,.6);bar(a+16,b,39,a+(k%2?0:16),b,48.5,.6)}
      for(const e of[-1,1]){for(const d of[-11,11])bar(e*46+d*1.3,b*1.25,-3,e*46+d,b,37,1.5);
        for(const h of[12,25])obox(at(e*46,b*1.12),ax,13,.8,g,h,h+1.5,null,null,IBW);bar(e*46-12,b*1.18,0,e*46+12,b*1.1,25,.7);bar(e*46+12,b*1.18,0,e*46-12,b*1.1,25,.7)}}
    for(const a of[-111,-57,-35,35,57,111])obox(at(a,0),ax,1.2,14,g,48.5,50.5,null,null,IBW);
    obox(at(24,0),ax,8,16,g,50.5,54,null,null,IBW)}
  if(EAST){ // east span: the four-legged white tower with its shear links, the big deck piers, and the skyway's columns
    const{sT,ua,up,S1,K0,SE,decks,sAx,uAx}=EAST;
    obox(sT,ua,13,13,0,-2,6,null,null,IBE);
    for(const i of[-1,1])for(const j of[-1,1])obox(add(sT,add(mul(ua,i*4.6),mul(up,j*4.6))),ua,2.6,2.6,0,6,160,1.9,1.9,IBE);
    for(let h=24;h<156;h+=19){obox(sT,ua,.7,6.6,0,h,h+1.4,null,null,IBE);obox(sT,ua,6.6,.7,0,h,h+1.4,null,null,IBE)}
    obox(sT,ua,6.8,6.8,0,154,160.5,null,null,IBE);
    const at=(P,s,f=sAx)=>{for(let i=1;i<P.length;i++){const a=f(...P[i-1]),b=f(...P[i]);if((a-s)*(b-s)<=0&&a!==b){const q=add(P[i-1],mul(sub(P[i],P[i-1]),(s-a)/(b-a)));q.d=nrm(sub(P[i],P[i-1]));return q}}return null};   // .d: the way the deck runs there, for a column square to it
    for(const P of decks){const e=at(P,S1,uAx);if(e)obox(e,e.d,5,11,0,-2,eY(...e)-5,null,null,IBE);
      for(let s=-640;s<-190;s+=74){const q=at(P,s);if(!q)continue;const g=land(...q),y=eY(...q)-4.5;if(y-g>6)obox(q,q.d,1.8,5,g-3,0,y-g+3,null,null,IBE)}
      for(let s=K0+120;s<SE-60;s+=160){const q=at(P,s);if(!q)continue;const y=eY(...q)-5;if(y<4)break;obox(q,q.d,2.4,6,0,-1,y,null,null,IBE)}}}
  { // Salesforce Tower (Pelli Clarke Pelli): 54 m rounded-square base from the OSM outline, curved glass corners,
    // a gentle obelisk taper to the 296 m roof, then the open crown to 326 m
    const wAt=y=>y<=280?54.3-10.5*Math.pow(y/280,1.7):43.8-10.8*Math.pow((y-280)/46,1.3);
    const ring=(w,out)=>{const r=Math.min(w/2-.5,18*w/54.3),h=w/2-r,N=6,ca=Math.cos(SFA),sa=Math.sin(SFA);let k=0;
      for(let qd=0;qd<4;qd++){const ox=[h,-h,-h,h][qd],oz=[h,h,-h,-h][qd];for(let i=0;i<=N;i++){const a=(qd*90+i*90/N)*Math.PI/180,lx=ox+Math.cos(a)*r,lz=oz+Math.sin(a)*r;
        out[k*2]=SFC[0]+lx*ca-lz*sa;out[k*2+1]=SFC[1]+lx*sa+lz*ca;k++}}return k};
    const g=land(...SFC),HS=[0,30,70,110,150,190,230,262,280,290,300,310,318,326],A=new Float64Array(64),Bt=new Float64Array(64);
    for(let i=0;i+1<HS.length;i++){const n=ring(wAt(HS[i]),A);ring(wAt(HS[i+1]),Bt);emit(A,n,g,HS[i],HS[i+1],Bt,HS[i]>=280?IS:null)}}
  { // Sutro Tower: leg centrelines from the OSM parts (offsets from the tower point, metres), which match the published
    // 45.7 m base / 18.3 m waist / 30.5 m antenna triangles; platform at 232 m, masts to 297.8 m; aviation orange and white
    const LEGS=[[[0,18.2,23.9],[39,16.1,20.4],[65,14.7,18.1],[91,13.4,15.8],[117,12.1,13.5],[143,10.8,11.2],[169,9.5,9.0],[195,11.2,12.0],[220,13.0,15.0],[232,13.0,15.1],[298,13.0,15.1]],
      [[0,18.1,-24.1],[39,16.0,-20.6],[65,14.7,-18.4],[91,13.5,-16.2],[117,12.1,-13.8],[143,10.8,-11.5],[169,9.5,-9.3],[195,11.2,-12.3],[220,13.0,-15.3],[232,13.1,-15.5],[298,13.1,-15.5]],
      [[0,-23.0,-.2],[32.5,-19.6,-.2],[58.5,-17.0,-.1],[84.5,-14.4,-.2],[110.5,-11.7,-.1],[136.5,-9.0,-.2],[169,-6.4,-.1],[188.5,-9.4,-.2],[214.5,-11.5,-.1],[232,-13.5,-.1],[298,-13.6,-.2]]];
    const at=(L,h)=>{for(let i=0;i+1<L.length;i++)if(h<=L[i+1][0]){const u=(h-L[i][0])/(L[i+1][0]-L[i][0]);return[SUTRO[0]+L[i][1]+(L[i+1][1]-L[i][1])*u,SUTRO[1]+L[i][2]+(L[i+1][2]-L[i][2])*u]}const l=L[L.length-1];return[SUTRO[0]+l[1],SUTRO[1]+l[2]]};
    const g=land(...SUTRO),A=new Float64Array(16),Bt=new Float64Array(16),ST=[];
    const sq=(c,w,out)=>{const h=w/2;[[h,h],[-h,h],[-h,-h],[h,-h]].forEach(([a,b],k)=>{out[k*2]=c[0]+a;out[k*2+1]=c[1]+b})};
    for(const L of LEGS){const hs=[0,13,26,39,52,65,78,91,104,117,130,143,156,169,182,195,208,220,232];
      for(let i=0;i+1<hs.length;i++){sq(at(L,hs[i]),4.4-hs[i]*.004,A);sq(at(L,hs[i+1]),4.4-hs[i+1]*.004,Bt);emit(A,4,g,hs[i],hs[i+1],Bt,ST)}
      sq(at(L,232),2,A);emit(A,4,g,232,298,null,ST)}                         // antenna masts
    const beam=(h,t,w)=>{for(let i=0;i<3;i++){const a=at(LEGS[i],h),b=at(LEGS[(i+1)%3],h),d=[b[0]-a[0],b[1]-a[1]],l=Math.hypot(...d),q=[-d[1]/l*w/2,d[0]/l*w/2];
      [[a[0]+q[0],a[1]+q[1]],[a[0]-q[0],a[1]-q[1]],[b[0]-q[0],b[1]-q[1]],[b[0]+q[0],b[1]+q[1]]].forEach((p,k)=>{A[k*2]=p[0];A[k*2+1]=p[1]});emit(A,4,g,h-t/2,h+t/2,null,ST)}};
    for(const h of[26,52,78,104,130,156])beam(h,1.6,1.6);                    // horizontal bracing between the legs
    beam(169,4,3);beam(229,6,4.5);beam(204,2,2);                              // waist frame, 232 m platform, upper bracing
  bSutroOff=0;IS.sutro=ST}
  { // stone landmarks, from published dimensions + OSM outlines/orientations
    const LK=[],A=new Float64Array(80),Bt=new Float64Array(80);
    const rect=(c,w,d,ang,out)=>{const ca=Math.cos(ang),sa=Math.sin(ang);[[w,d],[-w,d],[-w,-d],[w,-d]].forEach(([a,b],k)=>{out[k*2]=c[0]+(a*ca-b*sa)/2;out[k*2+1]=c[1]+(a*sa+b*ca)/2});return 4};
    const seg=(c,w0,d0,w1,d1,ang,base,h0,h1)=>{rect(c,w0,d0,ang,A);rect(c,w1,d1,ang,Bt);emit(A,4,base,h0,h1,Bt,LK)};
    // Transamerica Pyramid: 53.3 m (175 ft) square base, straight taper to the 260 m apex (top 64.6 m is the spire);
    // elevator (east) and stair (west) wings rise vertically from the 29th floor where the faces would pinch them
    {const g=Math.max(0,land(...TAC)),ang=-9.1*Math.PI/180,w=y=>Math.max(.6,53.3*(1-y/262)),H=[0,40,80,120,160,195,225,248,260];
     for(let i=0;i+1<H.length;i++)seg(TAC,w(H[i]),w(H[i]),w(H[i+1]),w(H[i+1]),ang,g,H[i],H[i+1]);
     seg(TAC,27.2,6.5,27.2,6.5,ang,g,0,204);seg(TAC,27.2,6.5,14,6.5,ang,g,204,214)}
    // Coit Tower: 64 m (210 ft) on Telegraph Hill; fluted shaft tapering over ~55 m (180 ft) to an arched observation crown
    {const g=land(...COIT),ang=165.6*Math.PI/180,flute=(r0,out)=>{const N=32;for(let k=0;k<N;k++){const a=k/N*Math.PI*2,r=r0*(k%2?.92:1);out[k*2]=COIT[0]+Math.cos(a)*r;out[k*2+1]=COIT[1]+Math.sin(a)*r}return N};
     seg(COIT,22.3,22.3,22.3,22.3,ang,g,0,5);seg(COIT,13,13,13,13,ang,g,5,12);
     const HS=[12,24,36,48,55];for(let i=0;i+1<HS.length;i++){const n=flute(5.9-(HS[i]-12)*.016,A);flute(5.9-(HS[i+1]-12)*.016,Bt);emit(A,n,g,HS[i],HS[i+1],Bt,LK)}
     let n=flute(5.6,A);flute(5.6,Bt);emit(A,n,g,55,61.5,Bt,LK);n=flute(4.9,A);flute(3.6,Bt);emit(A,n,g,61.5,64,Bt,LK)}
    // Ferry Building: 659 ft (201 m) along the Embarcadero, three storeys under a long gabled nave; 245 ft (75 m) clock tower,
    // tiers from the OSM parts, modelled on Seville's Giralda
    {const ang=-126.3*Math.PI/180,g=Math.max(1.5,land(...FB));
     seg(FB,201.5,56.2,201.5,56.2,ang,g,0,16);seg(FB,201.5,24,201.5,4,ang,g,16,21);
     const T=[[0,43.5,12.1],[43.5,50.5,11.1],[50.5,54.2,8.3],[54.2,60.5,6.4],[60.5,64.5,4.9],[64.5,68.2,4],[68.2,72,2.5]];
     for(const[h0,h1,w]of T)seg(FBT,w,w,w,w,ang,g,h0,h1);seg(FBT,2.5,2.5,.4,.4,ang,g,72,75)}
    // City Hall (Bakewell & Brown, 1915): 82 x 124 m around two light courts, a giant order on a rusticated base, pedimented
    // porticoes to Polk and Van Ness, and the dome, 93.7 m (307.5 ft) to the tip. Heights and radii of the dome from the OSM parts
    {const g=land(...CH0),ang=-9.2*Math.PI/180,ca=Math.cos(ang),sa=Math.sin(ang),P=(a,b)=>[CH0[0]+a*ca-b*sa,CH0[1]+a*sa+b*ca];   // a: toward Polk, b: along it
     const bx=(a,b,w,d,h0,h1,w1=w,d1=d)=>seg(P(a,b),w,d,w1,d1,ang,g,h0,h1);
     for(const[a,b,w,d]of[[0,49.5,82,25],[0,-49.5,82,25],[30.5,0,21,76],[-30.5,0,21,76],[0,0,82,38]]){bx(a,b,w+2,d+2,0,8);bx(a,b,w,d,8,24);bx(a,b,w+3,d+3,24,26.5);bx(a,b,w-3,d-3,26.5,30)}
     const col=(a,b)=>bx(a,b,1.5,1.5,8,24);
     for(let k=0;k<12;k++)for(const i of[-1,1])for(const j of[-1,1]){const u=(k+.5)*5.2;if(u>15)col(41.6*i,u*j);if(u<40)col(u*i,62.6*j)}
     bx(0,0,95,32,0,8);bx(0,0,95,32,24,27);bx(0,0,96,33,27,33.5,96,1);                              // porticoes and their pediments
     for(const i of[-1,1])for(let k=0;k<3;k++)for(const j of[-1,1])col(46*i,(k+.5)*5.2*j);
     bx(0,0,70,36,30,35);bx(0,0,70,36,35,38,70,8);bx(0,0,38,38,30,38);bx(0,0,35,35,38,40);          // the crossing, and the square the drum stands on
     const N=coarse?24:36,cyl=(r0,r1,h0,h1)=>{for(let k=0;k<N;k++){const t=k/N*Math.PI*2,c=Math.cos(t),z=Math.sin(t);A[k*2]=CH0[0]+c*r0;A[k*2+1]=CH0[1]+z*r0;Bt[k*2]=CH0[0]+c*r1;Bt[k*2+1]=CH0[1]+z*r1}emit(A,N,g,h0,h1,Bt,LK)};
     cyl(17.2,17.2,40,45);cyl(17.8,17.8,45,46);cyl(12.4,12.4,46,56);cyl(16.4,16.4,56,57.5);cyl(14.4,14.2,57.5,60);
     for(let k=0;k<24;k++){const t=(k+.5)/24*Math.PI*2;rect([CH0[0]+Math.cos(t)*15,CH0[1]+Math.sin(t)*15],1.5,1.5,t,A);emit(A,4,g,46,56,null,LK)}
     const dr=y=>13.8*Math.sqrt(1-((y-60)/16.2)**2),DH=[60,62.5,65,67.25,69.25,71,72.5,73.75,75];for(let i=0;i+1<DH.length;i++)cyl(dr(DH[i]),dr(DH[i+1]),DH[i],DH[i+1]);
     cyl(5.6,5.6,75,76);cyl(3.2,3.2,76,83);for(let k=0;k<8;k++){const t=(k+.5)/8*Math.PI*2;rect([CH0[0]+Math.cos(t)*4.2,CH0[1]+Math.sin(t)*4.2],1,1,t,A);emit(A,4,g,76,83,null,LK)}
     cyl(4.8,4.8,83,84);cyl(3.8,1.4,84,88);cyl(1.4,.5,88,93.75)}
    IS.lk=LK}
  { // Alcatraz (no DataSF footprints: it is federal land): OSM outlines, heights from the buildings; pale concrete, floodlit at night
    const ring=t=>{const n=t.v.length/2;let cx=0,cz=0;for(let k=0;k<n;k++){flat[k*2]=t.v[k*2];flat[k*2+1]=t.v[k*2+1];cx+=t.v[k*2]/n;cz+=t.v[k*2+1]/n}return[n,cx,cz]};
    const baseOf=(t,n,cx,cz)=>{let m=1e9;for(let k=0;k<n;k++)m=Math.min(m,land(flat[k*2],flat[k*2+1]));return Math.max(m,land(cx,cz)-5)};
    for(const t of ISL.alc){const[n,cx,cz]=ring(t);if(n<3)continue;
      if(t.k==='pier'){emit(flat,n,0,0,t.h,null,null);continue}
      const b=baseOf(t,n,cx,cz);let top=null;
      if(t.t){top=new Float64Array(n*2);for(let k=0;k<n;k++){top[k*2]=cx+(flat[k*2]-cx)*t.t;top[k*2+1]=cz+(flat[k*2+1]-cz)*t.t}}
      emit(flat,n,b,t.m||0,t.h,top,IS.lk);
      if(t.k==='tank'){let r=0;for(let k=0;k<n;k++)r=Math.max(r,Math.hypot(flat[k*2]-cx,flat[k*2+1]-cz));
        for(const a of[.785,2.356,3.927,5.498])obox([cx+Math.cos(a)*r*.8,cz+Math.sin(a)*r*.8],[1,0],.45,.45,b,0,t.m,null,null,IS.lk)}}
    // Treasure Island and Yerba Buena: what has gone up since DataSF's survey (Isle House, Star View Court, Hawkins, The Bristol...)
    for(const t of ISL.ti){const[n,cx,cz]=ring(t);if(n<3)continue;emit(flat,n,land(cx,cz),0,t.h,null,null)}}
  // Port of Oakland: the ship-to-shore cranes, where OSM maps them, booms out over the berths (booms up on every third)
  const beN=IBE.length;(ISL.crn||[]).forEach(([x,z,ax,az],i)=>{const d=[ax,az],pp=[-az,ax],c=add([x,z],mul(d,-6)),P=(a,b)=>add(c,add(mul(d,a),mul(pp,b))),g=Math.max(2,land(x,z)),up=i%3===2;
    for(const a of[-15,15])for(const b of[-9,9])obox(P(a,b),d,1.1,1.1,g,0,46,null,null,IBE);
    for(const b of[-9,9]){obox(P(0,b),d,15,.8,g,14,16.5,null,null,IBE);obox(P(0,b),d,15,.8,g,44,46.5,null,null,IBE)}
    for(const a of[-15,15]){obox(P(a,0),d,.8,9,g,14,16.5,null,null,IBE);obox(P(a,0),d,.8,9,g,44,46.5,null,null,IBE)}
    obox(P(-8,0),d,27,2.6,g,46.5,49.5,null,null,IBE);obox(P(-24,0),d,7,4,g,49.5,55,null,null,IBE);
    obox(P(13,0),d,1.1,6,g,46.5,72,1,1.4,IBE);
    if(up)for(let k=0;k<6;k++)obox(P(20+k*4.4,0),d,2.6,2,g,49+k*9.2,59+k*9.2,null,null,IBE);
    else{obox(P(47,0),d,28,2.2,g,46.5,49,null,null,IBE);for(let k=0;k<5;k++)obox(P(17+k*7,0),d,3.6,.5,g,70-k*4.4,71.2-k*4.4,null,null,IBE)}});
  // Pier 39: the pier's own deck under its shops, the marina's floating docks either side, and K-Dock's sea lion floats
  // (they stand clear of the highest tide, about 1.3 m over mean sea level, as these models do not rise with it)
  for(const q of ISL.wd||[]){const n=q.length/2;for(let k=0;k<n*2;k++)flat[k]=q[k];emit(flat,n,0,-2,2.1,null,null)}   // the piers under what stands over the water (tools/topo/overwater.py)
  if(ISL.p39){const q=ISL.p39.pier,n=q.length/2;for(let k=0;k<n*2;k++)flat[k]=q[k];emit(flat,n,0,-1,3.2,null,IS.lk);
    for(const l of ISL.p39.docks)for(let k=0;k+3<l.length;k+=2){const a=[l[k],l[k+1]],b=[l[k+2],l[k+3]],L=Math.hypot(b[0]-a[0],b[1]-a[1]);if(L>1)obox(mid(a,b),nrm(sub(b,a)),L/2,L>40?1.4:.7,0,-.5,2,null,null,IS.lk)}
    const k0=toXZ(37.8106359,-122.41158);for(let i=0;i<3;i++)for(let j=0;j<4;j++)obox([k0[0]-9+i*9,k0[1]-12+j*8],[1,0],3.4,2.6,0,-.4,2.1,null,null,IS.lk)}
  bMain=ii;bCoralOff=ii;for(const x of IC)I[ii++]=x;bCoral=IC.length;for(const x of IBW)I[ii++]=x;bBW=IBW.length;for(const x of IBE)I[ii++]=x;bBE=IBE.length;bCrn=bBE-beN;bCrownOff=ii;for(const x of IS)I[ii++]=x;bCrown=IS.length;bSutroOff=ii;for(const x of IS.sutro)I[ii++]=x;bSutro=IS.sutro.length;bLkOff=ii;for(const x of IS.lk)I[ii++]=x;bLk=IS.lk.length;
  bVao=gl.createVertexArray();gl.bindVertexArray(bVao);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,V.subarray(0,v*4),gl.STATIC_DRAW);
  const l=gl.getAttribLocation(B.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.SHORT,false,0,0);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,UP.subarray(0,v*2),gl.STATIC_DRAW);{const u=gl.getAttribLocation(B.p,'up');gl.enableVertexAttribArray(u);gl.vertexAttribPointer(u,2,gl.SHORT,false,0,0)}
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,I.subarray(0,ii),gl.STATIC_DRAW);
  grow0=performance.now()/1000;
}

// ---------- frame ----------
const bnd=[X0,Z0,X1,Z1],GO=toXZ(37.7895,-122.3985),clockEl=document.getElementById('clock');
// ---------- chart beyond the terrain: bay shoreline + SFO/OAK runways (tools/topo/chart.py) ----------
let chVao=null,chCoast=0,chRw=0;
regionReady.then(()=>fetch(topo('chart.json'))).then(r=>r.json()).then(C=>{const v=[];
  const add=(list,y,al)=>{for(const l of list){let x=0,z=0,px=0,pz=0;for(let k=0;k<l.length;k+=2){x+=l[k]*C.unit;z+=l[k+1]*C.unit;if(k)v.push(px,y(px,pz),pz,al,x,y(x,z),z,al);px=x;pz=z}}return v.length/4};
  chCoast=add(C.coast,()=>0,.62);chRw=add(C.runways,(x,z)=>land(x,z)+1.5,.9)-chCoast;
  chVao=gl.createVertexArray();gl.bindVertexArray(chVao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(v),gl.STATIC_DRAW);
  const l=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,4,gl.FLOAT,false,0,0)}).catch(()=>{});
// ---------- live aircraft ----------
// /flights.json is nginx's 5-second cache of adsb.fi's open ADS-B feed around the city (see nginx.conf), so every visitor
// shares one upstream request. Between polls each plane is dead-reckoned from its ground speed, track and climb rate.
// the HUD and the explore button are fixed to the bottom of the window: when the footer scrolls in, lift them above the credits
{const fx=[document.querySelector('.hud'),document.getElementById('explore')].filter(Boolean),ft=document.querySelector('.foot');
 if(fx.length&&ft){const lift=()=>{const o=document.body.classList.contains('explore')?0:Math.max(0,innerHeight-ft.getBoundingClientRect().top);
    for(const e of fx)e.style.transform=o&&e.offsetTop>innerHeight/2?`translateY(${-o}px)`:''};   // only what sits at the bottom (on phones the button is at the top)
  addEventListener('scroll',lift,{passive:true});addEventListener('resize',lift);lift()}}
const FL=new Map(),KT=.514444,FPM=.00508,FT=.3048,airEl=document.getElementById('air');
const flArr=new Float32Array(FLMAX*(FLTR+1)*8);const flVao=gl.createVertexArray();gl.bindVertexArray(flVao);const flBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,flBuf);gl.bufferData(gl.ARRAY_BUFFER,flArr.byteLength,gl.DYNAMIC_DRAW);
loc=gl.getAttribLocation(LN.p,'a');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,4,gl.FLOAT,false,0,0);
const esc=v=>String(v??'').replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`);
const titleCase=v=>String(v||'').toLowerCase().replace(/\b[a-z]/g,c=>c.toUpperCase()).replace(/\s+/g,' ').trim();
let flT=0;   // when the planes were last drawn
let flSkew=1e9;   // the smallest gap seen between the feed's clock and ours: what is left over is the copy's age
async function pollFlights(){
  if(document.hidden)return;
  let d;try{const r=await fetch('/flights.json');if(!r.ok)throw 0;d=await r.json()}catch(e){if(airEl)airEl.textContent='offline';return}
  let aloft=0;const tn=performance.now()/1000,gap=d.now?Date.now()/1000-d.now/(d.now>1e11?1000:1):0;flSkew=Math.min(flSkew,gap);const age=Math.min(15,gap-flSkew),seen=new Set();
  // ground traffic is kept (it sits on the SFO/OAK runways and gates), but not service vehicles (category C*)
  const list=(d.ac||d.aircraft||[]).filter(a=>a.lat!=null&&a.lon!=null&&(a.seen_pos??0)<(a.alt_baro==='ground'?90:30)&&!/^C/.test(a.category||'')&&(a.t||a.alt_baro!=='ground'));
  for(const a of list.slice(0,FLMAX)){
    const[x,z]=toXZ(a.lat,a.lon);
    // alt_geom is height above the WGS84 ellipsoid; the geoid sits ~32 m below it here, so add that back for height above sea level
    const o=FL.get(a.hex),t0=tn-(a.seen_pos||0)-age,gnd=a.alt_baro==='ground',v=(a.gs||0)*KT*(gnd&&(a.gs||0)<3?0:1);
    // a plane that stops sending one height (or its track) for a moment must not leap to another: remember how the two differ
    if(o&&a.alt_geom!=null&&typeof a.alt_baro==='number')o.gd=a.alt_geom-a.alt_baro;
    const y=gnd?0:a.alt_geom!=null?Math.max(3,a.alt_geom*FT+32):((+a.alt_baro||0)+(o?.gd||0))*FT+(o?.gd!=null?32:0),
      deg=gnd?(a.true_heading??(v>2?a.track:null)):(a.track??a.true_heading),trk=deg!=null?deg*Math.PI/180:o?o.fix.trk:0;
    let gx=0,gz=0,gh=null;
    if(gnd){const p=o&&o.fix,q=p?t0-p.t0:0,mx=p?x-p.x:0,mz=p?z-p.z:0,m=Math.hypot(mx,mz);
      // taxiing: a transponder on the ground sends its nose, not its course, and a pushback goes tail first. So move the way it has been moving
      if(v>0&&p&&q>.4&&q<40&&m>3){gx=mx/m*v;gz=mz/m*v}else if(v>0&&p&&q<=.4){gx=p.vx;gz=p.vz}
      if(deg==null&&!(p&&p.gnd&&p.hs))gh=standHd(x,z)}    // no heading sent: it stands the way its stand or taxiway runs
    const f={x,y,z,trk:gh??trk,hs:gnd&&(deg!=null||gh!=null||o&&o.fix.hs),cat:a.category||'',sq:a.squawk||'',vx:gnd?gx:Math.sin(trk)*v,vz:gnd?gz:-Math.cos(trk)*v,vy:gnd?0:(a.geom_rate??a.baro_rate??0)*FPM,gnd,t0:tn-(a.seen_pos||0)-age,
      cs:(a.flight||'').trim()||a.r||a.hex,type:a.t||'',desc:titleCase(a.desc),op:titleCase(a.ownOp),reg:a.r||'',ft:Math.round((typeof a.alt_baro==='number'?a.alt_baro:a.alt_geom??0)/25)*25,kt:Math.round(a.gs||0)};
    seen.add(a.hex);if(!gnd)aloft++;wantRoutes(f.cs);
    if(o){const p=o.fix,dtf=t0-p.t0;
      if(dtf<.4){Object.assign(p,{cs:f.cs,type:f.type,desc:f.desc,op:f.op,reg:f.reg});continue}           // the same fix again, or an older one from the other pod's cache
      // turn rate: the plane's own if it sends it, else from the track; smoothed, and none for mere wobble
      let w=a.track_rate!=null?a.track_rate*Math.PI/180:dtf>1.5?angd(f.trk-p.trk)/dtf:p.w||0;w=Math.max(-.06,Math.min(.06,w));w=(p.w||0)*.45+w*.55;f.w=gnd||Math.abs(w)<.003?0:w;
      f.bank=gnd?0:Math.max(-.55,Math.min(.55,Math.atan(v*f.w/9.81)));
      // the new course rarely passes through where the plane is drawn: start from there, at the speed it is drawn moving, and ease over
      const n=flyTo(f,flT||tn);o.ex=o.dx-n[0];o.ey=o.dy-n[1];o.ez=o.dz-n[2];o.evx=(o.vx||0)-n[3];o.evy=(o.vy||0)-n[4];o.evz=(o.vz||0)-n[5];o.fix=f}
    else FL.set(a.hex,{fix:{...f,bank:0,w:0},ex:0,ey:0,ez:0,evx:0,evy:0,evz:0,dx:x,dy:y,dz:z,hd:f.trk,pi:0,ro:0,a:0,tr:[],lastTr:0,el:null,sx:-1e4,sy:-1e4,vis:0})}
  for(const[k,o]of FL)if(!seen.has(k))o.gone=(o.gone||0)+1;else o.gone=0;
  if(airEl)airEl.textContent=String(aloft)}
// scheduled routes by callsign (tools/topo/routes.py): one file per airline code, fetched the first time that airline
// shows up. A callsign is the airline code plus a flight number (UAL2229 -> routes/UAL.json, "2229").
const RS=new Map();let RIDX=null;
const ridx=fetch('/topo/routes/index.json').then(r=>r.json()).then(l=>{RIDX=new Set(l)}).catch(()=>{});
const splitCs=cs=>{const m=/^([A-Z]{2,3})(\d[0-9A-Z]*)$/.exec(cs||'');return m?[m[1],m[2]]:null};
function wantRoutes(cs){const p=splitCs(cs);if(!p||RS.has(p[0])||!RIDX?.has(p[0]))return;
  RS.set(p[0],null);fetch(`/topo/routes/${p[0]}.json`).then(r=>r.ok?r.json():null).then(d=>{if(d)RS.set(p[0],d)}).catch(()=>{})}
function route(cs){const p=splitCs(cs),S=p&&RS.get(p[0]),r=S?.r[p[1]];if(!r)return null;const st=r.split('-').map(c=>S.a[c]||[c,c]);
  return{codes:st.map(a=>a[0]).join(' → '),cities:st.map(a=>a[1]).join(' → '),short:st.map(a=>a[0]).join('→')}}
ridx.then(pollFlights);setInterval(pollFlights,6000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollFlights()});
let plN=0;
// a plane keeps its true altitude, except that near the ground it keeps its height over the stretched land, so none flies through a hill
const aloft=(x,y,z)=>{const g=land(x,z);return Math.max(y,g*EX+Math.min(60,y-g),0)/EX};
function stepFlights(t,dt,put,Nn,eye){
  dt=flT?Math.min(.25,t-flT):dt;flT=t;                              // real time, even when frames are slow
  let fq=0,n=0;plN=0;const kpx=2*Math.tan(FOV/2)/Hh;const k=reduce?1:1-Math.exp(-dt*2.2);
  for(const[h,o]of FL){const f=o.fix,pr=flyTo(f,t),W0=.9;
    if(reduce||Math.hypot(o.ex,o.ez)>2500)o.ex=o.ey=o.ez=o.evx=o.evy=o.evz=0;
    // what is left of the last correction dies away like a critically damped spring: no jump in place, speed or heading
    for(const q of['x','y','z']){const E='e'+q,V='ev'+q;o[V]+=(-W0*W0*o[E]-2*W0*o[V])*dt;o[E]+=o[V]*dt}
    if(Math.hypot(pr[0]+o.ex-o.dx,pr[2]+o.ez-o.dz)>2500)o.tr=[];
    o.dx=pr[0]+o.ex;o.dy=Math.max(pr[1]+o.ey,0);o.dz=pr[2]+o.ez;o.vx=pr[3]+o.evx;o.vy=pr[4]+o.evy;o.vz=pr[5]+o.evz;
    const stale=o.gone>1||t-f.t0>(f.gnd?150:45);o.a+=((stale?0:1)-o.a)*Math.min(1,dt*1.5);
    if(stale&&o.a<.02){o.el?.remove();FL.delete(h);continue}
    if(!f.gnd&&t-o.lastTr>2){o.tr.push([o.dx,o.dy,o.dz]);if(o.tr.length>FLTR)o.tr.shift();o.lastTr=t}
    const A=o.a,pts=o.tr.concat([[o.dx,o.dy,o.dz]]);let y1=o.my=aloft(o.dx,o.dy,o.dz);
    for(let i=pts.length-1;i>0&&fq+16<=flArr.length;i--){const u=(pts.length-1-i)/FLTR,al=.5*(1-u)*A,y0=aloft(...pts[i-1]);
      flArr.set([pts[i][0],y1,pts[i][2],al,pts[i-1][0],y0,pts[i-1][2],al*.92],fq);fq+=8;y1=y0}
    const inT=o.dx>X0&&o.dx<X1&&o.dz>Z0&&o.dz<Z1;
    if(!f.gnd&&fq+8<=flArr.length){const g=land(o.dx,o.dz);flArr.set([o.dx,o.my,o.dz,.2*A,o.dx,g,o.dz,0],fq);fq+=8}
    // model: real length up close, else at least ~15 px far away growing to ~48 (9 to 16 on the ground)
    {const ds=Math.hypot(o.dx-eye[0],o.my*EX-eye[1],o.dz-eye[2]),L=/^(E17|E75|CRJ|E19)/.test(f.type)?32:PLEN[f.cat]||36,lz=1-sm(Math.log(2500),Math.log(26000),Math.log(ds)),px=(f.gnd?5:coarse?17:15)*(1+lz*(f.gnd?.4:2.2)),sc=Math.max(f.gnd?L:L*1.4,ds*kpx*px);   // and larger as you come closer
     const v=Math.hypot(o.vx,o.vz),pi=f.gnd?0:Math.max(-.35,Math.min(.35,Math.atan2(o.vy,Math.max(v,40)))),ke=Math.min(1,dt*1.6);
     {const mx=(f.gnd?40:7)*Math.PI/180*dt,dh=angd(pr[6]-o.hd)*Math.min(1,dt*1.8);o.hd+=Math.abs(angd(pr[6]-o.hd))>1.2?angd(pr[6]-o.hd):Math.max(-mx,Math.min(mx,dh))}   // along its course, never swinging faster than an airliner turns
     o.pi+=(pi-o.pi)*ke;o.ro+=((f.bank||0)-o.ro)*ke;
     o.my=Math.max(o.my,land(o.dx,o.dz)+(.078*sc+.4)/EX);   // on its wheels: the engines hang .072 of a length below the middle
     if(plN<FLMAX){plI.set([o.dx,o.my,o.dz,sc,o.hd,o.pi,o.ro,A],plN*8);plN++}}
    if(f.gnd){n++;continue}
    if(Nn>.05)put(o.dx,o.my,o.dz,-3.2,1,.93,.72,.55*A*Nn);
    // night: a red beacon on the fuselage and a white strobe, at real-ish rates
    const ph=(t+(h.charCodeAt(0)+h.charCodeAt(5))*.13)%1.3;
    if(Nn>.05&&!reduce)ph<.08?put(o.dx,o.my,o.dz,-10,1,1,1,.95*A*Nn):(ph>.6&&ph<.75)&&put(o.dx,o.my,o.dz,-8,1,.12,.08,.9*A*Nn);
    n++}
  return fq}
// which way a plane that does not say is pointing: along the nearest stand (nose in), else along the taxiway under it
function standHd(x,z){let b=null,bd=45;for(const q of STANDS){const d=Math.hypot(q[0]-x,q[1]-z);if(d<bd){bd=d;b=q}}if(b)return b[2]*Math.PI/180;
  bd=30;let h=null;for(const g of TAXI){const dx=g[2]-g[0],dz=g[3]-g[1],u=Math.max(0,Math.min(1,((x-g[0])*dx+(z-g[1])*dz)/(dx*dx+dz*dz||1))),d=Math.hypot(g[0]+dx*u-x,g[1]+dz*u-z);if(d<bd){bd=d;h=Math.atan2(dx,-dz)}}return h}
const angd=a=>((a*180/Math.PI+540)%360+360)%360*Math.PI/180-Math.PI;
// where a fix says the plane is at time t (and its velocity): round its turn for up to 12 s, then straight on
function flyTo(f,t){const e=Math.min(30,Math.max(0,t-f.t0));if(f.gnd){const q=Math.min(e,9),go=e<9;return[f.x+f.vx*q,0,f.z+f.vz*q,go?f.vx:0,0,go?f.vz:0,f.trk]}
  const v=Math.hypot(f.vx,f.vz),w=f.w||0,a=Math.min(e,12),h=f.trk+w*a;let x=f.x,z=f.z;
  if(Math.abs(w)>1e-4){x+=v/w*(Math.cos(f.trk)-Math.cos(h));z-=v/w*(Math.sin(h)-Math.sin(f.trk))}else{x+=Math.sin(h)*v*a;z-=Math.cos(h)*v*a}
  const sx=Math.sin(h)*v,sz=-Math.cos(h)*v;return[x+sx*(e-a),Math.max(f.y+f.vy*Math.min(e,20),0),z+sz*(e-a),sx,f.vy,sz,h]}
function planeAt(sx,sy){let best=null,bd=26;for(const o of FL.values()){if(!o.vis)continue;const d=Math.hypot(o.sx-sx,o.sy-sy);if(d<bd){bd=d;best=o}}return best}
let dbgEye=null,camS=null,fogD=0,lastOcc=0,on=-1,lastBg='',pf=0,elS=null,azS=0,sky={day:1,night:0,warm:0,k:1};
function frame(now){
  const t=now/1000,dt=Math.min(.05,pf?(now-pf)/1000:.016);pf=now;EX+=(exT-EX)*.08;
  const sf=shotAt();{const q=folPos();if(fol&&!q)unfollow();if(free){if(free.up&&free.d<free.pd)free.up*=free.d/free.pd;free.pd=free.d;free.ty=groundAt(free.tx,free.tz,free.d)+(free.up||0)}if(q){free.tx=q[0];free.ty=q[1];free.tz=q[2];if(now-(fol.at||0)>1000){fol.at=now;card()}}}
  const target=free||lerpShot(sf);
  // the sun as it is now, or where a preview has put it; eased so a switch between them glides
  let el,az;if(sunAt==null){const sp=sunPos(Date.now());el=sp.el*180/Math.PI;az=sp.az}else{el=sunAt;az=250*Math.PI/180}
  if(elS==null||reduce){elS=el;azS=az}else{elS+=(el-elS)*.05;azS+=(((az-azS)*180/Math.PI+540)%360-180)*Math.PI/180*.05}
  stepWx(t,dt,wxGo&&t>wxGo&&t-grow0>2.5);const cov=SW.cover,rain=SW.rain<.01?0:SW.rain;
  sky={day:sm(-4,8,elS),night:1-sm(-10,3,elS),warm:(1-sm(3,22,elS))*sm(-7,0,elS),k:1-.62*cov-.15*rain};
  const sunD=[Math.cos(elS*Math.PI/180)*Math.sin(azS),Math.sin(elS*Math.PI/180),-Math.cos(elS*Math.PI/180)*Math.cos(azS)];
  let bg=bgEl(elS);{const g=(bg[0]+bg[1]+bg[2])/3,o=Math.min(.75,cov*.45+rain*.3+SW.hz*.3);bg=bg.map((v,k)=>(v+(g*[.96,1,1.04][k]-v)*o)*(1-.22*rain));
    if(SW.sk>.01){const m=SW.sk*.85,l=.35+.65*sky.day;bg=bg.map((v,k)=>v+([.36,.25,.16][k]*l-v)*m)}}   // smoke: the sky and the distance go brown
  const Nn=sky.night;const NS=stepSky(t,cov,Nn);
  {const k=bg.map(v=>Math.round(v*255)).join(',');if(k!==lastBg){lastBg=k;document.documentElement.style.setProperty('--sc',bg.map(v=>Math.round(v*255*.78)).join(','));document.body.style.background=`rgb(${k})`}}
  if(!drag)azOff*=Math.abs(scrollY-(frame.ly??scrollY))>0?.95:.998;frame.ly=scrollY;
  cs.x+=((ms.on?ms.x:0)-cs.x)*.04;cs.y+=((ms.on?ms.y:0)-cs.y)*.04;
  const k=reduce||!camS?1:free?.3:.07;if(!camS)camS={...target};
  for(const key of['tx','tz','ty','pt','d'])camS[key]+=(target[key]-camS[key])*(key==='ty'&&free?Math.min(k,.08):k);
  camS.hd+=((((target.hd-camS.hd)+540)%360)-180)*k;camS.fo=target.fo;
  if(fol){const F=fol.fl;F.u=reduce?1:Math.min(1,F.u+dt/F.T);const u=F.u,e=u*u*u*(u*(u*6-15)+10);
    if(u<1){camS.d=Math.exp(Math.log(F.d)+(Math.log(free.d)-Math.log(F.d))*e);camS.pt=F.pt+(free.pt-F.pt)*e}
    const m=(1-e)*camS.d/F.d;camS.tx=free.tx+F.o[0]*m;camS.ty=free.ty+F.o[1]*m;camS.tz=free.tz+F.o[2]*m}
  const mob=asp<.85,hd=(camS.hd+(free?0:azOff+cs.x*3+(reduce?0:Math.sin(t*.07)*1.5)))*Math.PI/180,pt=Math.max(5,Math.min(88.5,camS.pt-(free?0:cs.y*2)))*Math.PI/180;
  const fwd=[Math.sin(hd)*Math.cos(pt),-Math.sin(pt),-Math.cos(hd)*Math.cos(pt)];
  const tgt=[camS.tx,camS.ty*EX,camS.tz];let eye=[tgt[0]-fwd[0]*camS.d,tgt[1]-fwd[1]*camS.d,tgt[2]-fwd[2]*camS.d];
  eye[1]=Math.max(eye[1],free?surf(eye[0],eye[2])+18:land(eye[0],eye[2])*EX+60);   // exploring: stay above the roofs, not just the ground
  cur={d:camS.d};if(import.meta.env.DEV)dbgEye=[...eye,camS.hd,camS.pt];
  // view basis
  let zA=[-fwd[0],-fwd[1],-fwd[2]];const up=Math.abs(fwd[1])>.995?[Math.sin(hd),0,-Math.cos(hd)]:[0,1,0];
  let xA=[up[1]*zA[2]-up[2]*zA[1],up[2]*zA[0]-up[0]*zA[2],up[0]*zA[1]-up[1]*zA[0]];let l=Math.hypot(...xA);xA=xA.map(v=>v/l);
  const yA=[zA[1]*xA[2]-zA[2]*xA[1],zA[2]*xA[0]-zA[0]*xA[2],zA[0]*xA[1]-zA[1]*xA[0]];
  const Vm=[xA[0],yA[0],zA[0],0,xA[1],yA[1],zA[1],0,xA[2],yA[2],zA[2],0,-(xA[0]*eye[0]+xA[1]*eye[1]+xA[2]*eye[2]),-(yA[0]*eye[0]+yA[1]*eye[1]+yA[2]*eye[2]),-(zA[0]*eye[0]+zA[1]*eye[1]+zA[2]*eye[2]),1];
  const lx=free||mob?0:.38,ly=free?0:mob?.3:0;
  const Pm=persp(FOV,asp,Math.max(2.5,camS.d*.02),camS.d*3+26000,lx,ly),PV=mm(Pm,Vm);
  // cursor: march the view ray over terrain + roofs
  if(onMap()&&!drag){const tn=Math.tan(FOV/2),nx=(ms.x-lx)*tn*asp,ny=(ms.y-ly)*tn;
    const dir=[-zA[0]+xA[0]*nx+yA[0]*ny,-zA[1]+xA[1]*nx+yA[1]*ny,-zA[2]+xA[2]*nx+yA[2]*ny];l=Math.hypot(...dir);for(let i=0;i<3;i++)dir[i]/=l;
    let s=10,prev=0,found=false,tmax=camS.d*3+20000;
    for(let it=0;it<1800&&s<tmax;it++){const px=eye[0]+dir[0]*s,py=eye[1]+dir[1]*s,pz=eye[2]+dir[2]*s;
      if(px>bnd[0]&&px<bnd[2]&&pz>bnd[1]&&pz<bnd[3]&&py<surf(px,pz)){let a=prev,b=s;for(let q=0;q<8;q++){const m=(a+b)/2;const mx=eye[0]+dir[0]*m,my=eye[1]+dir[1]*m,mz=eye[2]+dir[2]*m;if(my<surf(mx,mz))b=m;else a=m}
        hit=[eye[0]+dir[0]*b,eye[2]+dir[2]*b];found=true;break}
      prev=s;s+=Math.max(6,s*.006)}
    pres+=((found?1:0)-pres)*.12;
    cv.style.cursor='';const hp=coarse?null:planeAt(ms.sx,ms.sy),hv=hp||coarse?null:transitAt(ms.sx,ms.sy);
    const hb=hp||hv||coarse?null:boatAt(ms.sx,ms.sy);
    const hl=coarse?null:landmarkAt(ms.sx,ms.sy);if(hl!==frame.hl){frame.hl?.el?.classList.remove('over');hl?.el?.classList.add('over');frame.hl=hl}
    if(hl){cv.style.cursor='pointer';ring.style.opacity=0}
    else if(hb){cv.style.cursor=free?'pointer':'';rl.innerHTML=boatInfo(hb);ring.style.opacity=1;ring.style.transform=`translate(${hb.sx}px,${hb.sy}px)`}
    else if(hv){cv.style.cursor=free?'pointer':'';rl.innerHTML=transitInfo(hv);ring.style.opacity=1;ring.style.transform=`translate(${hv.sx}px,${hv.sy}px)`}
    else if(hp){if(free)cv.style.cursor='pointer';const f=hp.fix,rt=route(f.cs);rl.innerHTML=`<b>${esc(f.cs)}</b>${f.type?` · ${esc(f.type)}`:''}<br>${rt?`<b>${esc(rt.codes)}</b><br><small>${esc(rt.cities)}</small><br>`:''}${f.desc?esc(f.desc)+'<br>':''}${f.op?esc(f.op)+'<br>':''}${f.gnd?'on the ground':f.ft.toLocaleString('en-US')+' ft'} · ${f.kt} kt${f.reg&&f.reg!==f.cs?' · '+esc(f.reg):''}`;
      ring.style.opacity=1;ring.style.transform=`translate(${hp.sx}px,${hp.sy}px)`}
    else if(found&&!coarse){const[la,lo]=toLL(...hit),g=elevA(...hit),r=roofA(...hit)-Math.max(0,g);
      const wv=waterAt(...hit);
      rl.innerHTML=`${la.toFixed(4)}° N · ${(-lo).toFixed(4)}° W<br>${g<Math.min(wv||0,0)?'depth '+Math.round(-g)+' m':'elev '+Math.round(g)+' m'}${r>2?' · roof +'+Math.round(r)+' m':''}${g<Math.min(wv||0,0)&&wv!=null?`<br>tide ${wv>=0?'+':''}${wv.toFixed(2)} m on mean sea level`:''}${quakeAt(...hit)}${waymoAt(...hit)}${cityAt(...hit)}${roadAt(...hit)||trafAt(...hit)}${bikeAt(...hit,PV)}`;
      ring.style.opacity=1;ring.style.transform=`translate(${ms.sx}px,${ms.sy}px)`}else ring.style.opacity=0;
  }else{pres+=(0-pres)*.08;ring.style.opacity=0}
  // draw
  gl.clearColor(...bg,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
  fogD=reduce||!fogD?camS.d:Math.exp(Math.log(fogD)+Math.log(camS.d/fogD)*.12);   // eased, as letting go of a plane changes the distance at once
  const hzK=Math.min(.7,SW.hz),skK=SW.sk*.6,fogR=[fogD*(1.05-.45*hzK)*(1-skK),(fogD*2.9+3000)*(1-.55*hzK)*(1-skK*.75)],ct=t-clkT,fo=camS.fo;
  const setC=(U)=>{gl.uniformMatrix4fv(U.PV,false,PV);gl.uniform3f(U.cam,...eye);gl.uniform3f(U.bg,...bg);gl.uniform2f(U.fogR,...fogR);gl.uniform4f(U.bnd,...bnd);
    gl.uniform4f(U.hit,hit[0],hit[1],camS.d*.035,pres);gl.uniform4f(U.clk,clk[0],clk[1],reduce||ct>4?-1:ct,clk[3]);
    gl.uniform4f(U.foc,fo?fo.xz[0]:0,fo?fo.xz[1]:0,fo?fo.r:1,fo?fo.w:0);gl.uniform1f(U.EX,EX);gl.uniform1f(U.tim,reduce?0:t);
    gl.uniform3f(U.sunD,...sunD);gl.uniform4f(U.lt,sky.day,sky.night,sky.warm,sky.k);gl.uniform4f(U.wx,SW.pc,SW.wu,SW.wv,rain);gl.uniform4f(U.mn,...NS.v,NS.w);gl.uniform3f(U.dr,reduce?0:SW.dx,reduce?0:SW.dz,SW.k)};
  drawSky(NS,xA,yA,Nn,PV,eye);stepWater(now);
  gl.useProgram(B.p);gl.uniform1f(B.U.fe,HOL.mode);
  gl.useProgram(T.p);setC(T.U);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,wtex);gl.activeTexture(gl.TEXTURE0);gl.uniform1i(T.U.wt,1);gl.uniform4f(T.U.rb,...RB);gl.uniform1i(T.U.ca,4);gl.uniform1i(T.U.rt,5);gl.uniform1f(T.U.rk,rdK);gl.uniform4f(T.U.st,...NS.s,NS.sw);gl.uniform4f(T.U.cb,...CAN);
  const seaU=U=>{const sb=WA.sw.dir*Math.PI/180;gl.uniform4f(U.tw,GATE[0],GATE[1],reduce?0:curAt(Date.now()),WA.ax);gl.uniform4f(U.sw,-Math.sin(sb),Math.cos(sb),WA.sw.h,Math.max(4,WA.sw.t));
    const w=Math.min(SW.ws,14);gl.uniform4f(U.oc,Math.cos(SW.a),Math.sin(SW.a),Math.sqrt(.01+.0058*w)*SW.sea,0);gl.uniform1i(U.ow,2)};   // rms slope: Cox & Munk
  seaU(T.U);{
    // the small fast waves every other frame, the longer ones less often; from high up, where none can be made out, rarely
    if(!reduce){const f=ocK++;if(camS.d<9000)OCN.update([2,1,2,0][f&3],t);else if(f%10===0)OCN.update(f/10%3,t)}}
  gl.uniform2i(T.U.N,NX,NZ);gl.uniform2f(T.U.O,X0,Z0);gl.uniform1f(T.U.C,CELL);
  gl.uniform4f(T.U.pk,PINK.x,PINK.z,HOL.pride?1:0,Nn);gl.uniform2f(T.U.pd,PINK.dx,PINK.dz);gl.uniform4f(T.U.hole,0,0,0,0);gl.bindVertexArray(tVao);const tf=camS.d>(coarse?30000:60000);gl.drawElements(gl.TRIANGLES,tf?tFar.length:tI.length,gl.UNSIGNED_INT,tf?tI.length*4:0);
  if(rVao){gl.uniform4f(T.U.hole,X0,Z0,X1,Z1);gl.uniform2i(T.U.N,RG.nx,RG.nz);gl.uniform2f(T.U.O,RG.x0,RG.z0);gl.uniform1f(T.U.C,RG.cell);
    gl.bindVertexArray(rVao);gl.drawElements(gl.TRIANGLES,rN,gl.UNSIGNED_INT,0)}
  // every corner of a tile's box outside the same edge of the view
  const offScreen=(x0,z0,w0,h)=>{let o1=0,o2=0,o3=0,o4=0,o5=0;for(let k=0;k<8;k++){const x=x0+(k&1)*w0,y=k&2?h:0,z=z0+(k&4?w0:0),X=PV[0]*x+PV[4]*y+PV[8]*z+PV[12],Y=PV[1]*x+PV[5]*y+PV[9]*z+PV[13],w=PV[3]*x+PV[7]*y+PV[11]*z+PV[15];o1+=X<-w;o2+=X>w;o3+=Y<-w;o4+=Y>w;o5+=w<0}
    return o1===8||o2===8||o3===8||o4===8||o5===8};
  gl.useProgram(B.p);gl.uniform3fv(B.U.po,darkSpots());
  if(rbVao){gl.useProgram(B.p);setC(B.U);gl.uniform1f(B.U.xs,2);gl.uniform1f(B.U.grow,9);gl.uniform2f(B.U.go,...GO);gl.uniform1f(B.U.coral,0);
    gl.bindVertexArray(rbVao);gl.uniform1f(B.U.xs,.2);
    const far=Math.min(fogR[1],coarse?30000:60000);
    for(const T of rbT){if(!T.n)continue;const cx=T.x+2000,cz=T.z+2000,dx=cx-eye[0],dz=cz-eye[2],ds=Math.max(0,Math.hypot(dx,dz)-2900);if(ds>far)continue;
      if(offScreen(T.x-100,T.z-100,4200,T.h*EX))continue;
      gl.uniform2f(B.U.org,T.x,T.z);gl.drawElements(gl.TRIANGLES,Math.hypot(ds,eye[1])>(coarse?6000:15000)?T.big:T.n,gl.UNSIGNED_INT,T.s*4)}
    gl.uniform2f(B.U.org,0,0);gl.uniform1f(B.U.xs,2);
  }
  if(fbVao){gl.useProgram(B.p);setC(B.U);gl.uniform1f(B.U.xs,2);gl.uniform1f(B.U.grow,9);gl.uniform2f(B.U.go,...GO);gl.bindVertexArray(fbVao);gl.uniform1f(B.U.rig,1);gl.uniform1f(B.U.coral,1);for(const[n,o,c]of fbR){if(!n)continue;gl.uniform4f(B.U.bcol,...c);gl.drawElements(gl.TRIANGLES,n,gl.UNSIGNED_INT,o*4)}gl.uniform1f(B.U.coral,0);gl.uniform1f(B.U.rig,0)}
  if(bVao){gl.useProgram(B.p);setC(B.U);gl.uniform1f(B.U.xs,.5);gl.uniform1f(B.U.grow,reduce?9:t-grow0);gl.uniform2f(B.U.go,...GO);gl.bindVertexArray(bVao);
    gl.uniform1f(B.U.coral,0);
    {const near=coarse?16000:22000,far=coarse?26000:60000;for(const T of cT){if(!T.n)continue;const ds=Math.hypot(T.x+500-eye[0],eye[1],T.z+500-eye[2]);if(ds>far||offScreen(T.x-150,T.z-150,1300,T.g*EX+T.h))continue;const n=ds>near?T.big:T.n;if(n)gl.drawElements(gl.TRIANGLES,n,gl.UNSIGNED_INT,T.s*4)}}
    gl.drawElements(gl.TRIANGLES,bMain-cRest,gl.UNSIGNED_INT,cRest*4);
    gl.uniform1f(B.U.coral,1);for(const[n,o,c,rg=1]of[[bCoral,bCoralOff,BC[0]],[bBW,bCoralOff+bCoral,BC[1]],[bBE-bCrn,bCoralOff+bCoral+bBW,BC[2]],[bCrn,bCoralOff+bCoral+bBW+bBE-bCrn,BC[2],0]]){gl.uniform1f(B.U.rig,rg);gl.uniform4f(B.U.bcol,...c);gl.drawElements(gl.TRIANGLES,n,gl.UNSIGNED_INT,o*4)}
    gl.uniform1f(B.U.rig,0);gl.uniform1f(B.U.coral,2);gl.drawElements(gl.TRIANGLES,bCrown,gl.UNSIGNED_INT,bCrownOff*4);
    gl.uniform1f(B.U.coral,3);gl.drawElements(gl.TRIANGLES,bSutro,gl.UNSIGNED_INT,bSutroOff*4);
    gl.uniform1f(B.U.coral,4);gl.drawElements(gl.TRIANGLES,bLk,gl.UNSIGNED_INT,bLkOff*4)}
  drawTrees(t,eye,setC,offScreen);LC.draw(setC,eye);
  gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
  if(LC.wave)drawWave(LC.wave.sets,LC.wave.depth,setC,seaU);
  gl.useProgram(LN.p);setC(LN.U);gl.bindVertexArray(lVao);gl.uniform1f(LN.U.lift,0);gl.uniform1f(LN.U.ef,1);
  gl.uniform3f(LN.U.col,.95+.05*Nn,.99-.24*Nn,.98-.54*Nn);gl.uniform1f(LN.U.am,1+.9*Nn);if(!stVao)gl.drawArrays(gl.LINES,0,roadCount);
  // bridge decks and cables leave no depth behind, so they are drawn after the ships and trains: what is behind a cable stays behind it
  const drawBridges=()=>{gl.useProgram(LN.p);setC(LN.U);gl.uniform1f(LN.U.EX,1);gl.bindVertexArray(lVao);gl.uniform1f(LN.U.lift,0);gl.uniform1f(LN.U.ef,1);gl.uniform1f(LN.U.fd,0);
  gl.uniform1f(LN.U.am,1+.3*Nn);for(const[i0,i1,c,b]of[[0,bvGG,[1,.42,.29],0],[bvGG,bvW,[.8,.84,.87],1],[bvW,bridgeCount,[.96,.97,.96],0]]){gl.uniform3f(LN.U.col,...c);gl.uniform1f(LN.U.bl,b);gl.drawArrays(gl.LINES,roadCount+i0,i1-i0)}gl.uniform1f(LN.U.bl,0);
  if(fbLVao){gl.bindVertexArray(fbLVao);gl.uniform1f(LN.U.ef,1);for(const[i0,n,c]of fbLR){if(!n)continue;gl.uniform3f(LN.U.col,...c);gl.drawArrays(gl.LINES,i0,n)}gl.uniform1f(LN.U.ef,1);gl.bindVertexArray(lVao)}
  gl.uniform1f(LN.U.EX,EX)};
  gl.uniform3fv(LN.U.po,DARK);
  if(stVao){gl.bindVertexArray(stVao);gl.uniform3f(LN.U.col,.95+.05*Nn,.99-.24*Nn,.98-.54*Nn);for(const[r,i0,n]of stR){if(!n)continue;gl.uniform1f(LN.U.fd,r===3?22000:r===2?60000:0);
      gl.uniform1f(LN.U.am,(r<2?1+.9*Nn:1+.6*Nn));gl.drawElements(gl.LINE_STRIP,n,gl.UNSIGNED_INT,i0*4)}gl.uniform1f(LN.U.fd,0)}
  else if(rlVao){gl.bindVertexArray(rlVao);gl.uniform3f(LN.U.col,.95+.05*Nn,.99-.24*Nn,.98-.54*Nn);gl.uniform1f(LN.U.am,1+.9*Nn);gl.drawArrays(gl.LINES,0,rlN)}
  gl.uniform3fv(LN.U.po,DARK0);
  if(trVao){gl.bindVertexArray(trVao);gl.uniform1f(LN.U.am,1+.5*Nn);for(const[i,s0,n]of trR){gl.uniform3f(LN.U.col,...TS[i].c);gl.uniform1f(LN.U.am,(TS[i].n==='Ferries'?.3:1)*(1+.5*Nn));gl.drawArrays(gl.LINES,s0,n)}}
  // traffic + ferries + aviation lights
  const mv=reduce?0:dt;let q=0;const fx=fwd[0],fz=fwd[2];
  const kpxC=2*Math.tan(FOV/2)/Hh;
  const put=(x,y,z,sz,r,g,b,a)=>{const o=q++*8;pArr[o]=x;pArr[o+1]=y;pArr[o+2]=z;pArr[o+3]=sz;pArr[o+4]=r;pArr[o+5]=g;pArr[o+6]=b;pArr[o+7]=a};
  const close=WAYS&&camS.d<9000;if(close)gather();else near=null;
  for(const c of CARS){if(close){if(!c.st)place(c);else if(c.i<near.want&&(c.i+ocK)%15===0){const k=(c.kl===c.l?c.k:0)*3,P=c.l.p;if(Math.hypot(P[k]-near.x,P[k+1]-near.z)>near.R*1.3+(c.l.y?c.l.len:0))place(c)}if(c.i>=near.want)continue}
    else if(c.st){const l=pickLane();c.l=l;c.s=rnd()*l.len;c.v=45+rnd()*40;c.st=0;c.o=0}
    c.s+=c.d*c.v*mv*(c.f??1);if(c.s<0||c.s>c.l.len){if(close){if(!turn(c))place(c)}else{const l=pickLane();c.l=l;c.s=c.d>0?0:l.len}}
    c.o=reduce?1:Math.min(1,c.o+dt*1.5);
    // the segment it is on, found from where it was a frame ago; everything else follows from that
    const L=c.l,C=L.c,P=L.p,hi=C.length-2;let k=c.kl===L?c.k:0;if(c.kl!==L){let a=0,b=hi;while(a<b){const m=a+b+1>>1;if(C[m]<=c.s)a=m;else b=m-1}k=a;c.kl=L;c.n=0}
    while(k<hi&&C[k+1]<c.s)k++;while(k>0&&C[k]>c.s)k--;c.k=k;
    const k3=k*3,sl=C[k+1]-C[k]||1,u=(c.s-C[k])/sl,hx=(P[k3+3]-P[k3])/sl*c.d,hz=(P[k3+4]-P[k3+1])/sl*c.d;let x=P[k3]+(P[k3+3]-P[k3])*u,z=P[k3+1]+(P[k3+4]-P[k3+1])*u;
    const gy=c.y??0,w=PV[3]*x+PV[7]*gy+PV[11]*z+PV[15];if(w<=0||Math.abs(PV[0]*x+PV[4]*gy+PV[8]*z+PV[12])>w*1.1||Math.abs(PV[1]*x+PV[5]*gy+PV[9]*z+PV[13])>w*1.2){if(c.y==null)c.y=land(x,z)*EX;continue}
    if(!(c.n=((c.n??(rnd()*40|0))+1)%40)||c.n===1){c.f=SLOW.size?slowAt(x,z,hx,hz):1;c.dk=L.st&&deckAt(x,z)!=null}
    if(c.dk)continue;const y=L.y?(P[k3+2]+(P[k3+5]-P[k3+2])*u)/EX:land(x,z)+2.5;c.y=y*EX;
    if(L.st&&L.rk){x-=hz*2.6;z+=hx*2.6}   // the bridges have lanes of their own; on a street, keep right
    if(c.st&&L.st&&L.rk&&c.i%9===5&&x>X0&&x<X1&&z>Z0&&z<Z1){const e=Math.hypot(x-eye[0],y*EX-eye[1],z-eye[2]);if(e<2600){WHQ.push([x,z,Math.atan2(hx,-hz)]);continue}}
    const px=c.st?Math.max(2.2,Math.min(7,3.4/(kpxC*Math.hypot(x-eye[0],y*EX-eye[1],z-eye[2])))):0,toward=hx*fx+hz*fz<0;
    if(Nn>.05)toward?put(x,y,z,px||2.4,1,.9,.72,.85*Nn*c.o):put(x,y,z,px||2.2,1,.22,.14,.75*Nn*c.o);if(Nn<.95)put(x,y,z,px||1.7,.95,.99,.98,(c.st?.85:.4)*(1-Nn)*c.o)}
  let wq=0;for(const bt of BOATS){bt.s+=bt.d*bt.v*mv;if(bt.s<0){bt.s=0;bt.d=1}if(bt.s>bt.l.len){bt.s=bt.l.len;bt.d=-1}
    if(liveF)continue;
    for(let k=0;k<WK;k++){const a=lanePos(bt.l,bt.s-bt.d*k*22),b=lanePos(bt.l,bt.s-bt.d*(k+1)*22),al=.55*(1-k/WK);wArr.set([a[0],1,a[2],al,b[0],1,b[2],al*.8],wq);wq+=8}}
  for(const L of AVL){const bl=(t*.75+L.i*.37)%1<.5?1:.15;put(L.x,L.g+L.h/EX,L.z,3.4,1,.16,.1,(.25+.75*Nn)*bl*(reduce?1:1))}
  for(const L of LH){const ph=(t/5)%1,fl=reduce?1:Math.exp(-Math.pow((ph-.1)/.035,2));put(L.x,L.g+L.h/EX,L.z,3+6*fl,1,.96,.85,(.3+.7*Nn)*(.2+.8*fl))}
  const flq=stepFlights(t,dt,put,Nn,eye);stepEvents(t,put,Nn,eye,()=>NP-q);stepScenes(t,put,Nn,eye,()=>NP-q);stepCity(t,put,Nn,eye,()=>NP-q);stepRoads(t,put,Nn,()=>NP-q);stepTransit(t,dt,eye,PV,W,Hh);stepBoats(t,dt,eye,PV,W,Hh);stepTaco(eye);stepLocals(t,dt,put,Nn,eye,()=>NP-q);
  wq=boatWakes(ferryWakes(wq));
  if(tvN){gl.depthMask(true);gl.useProgram(VH.p);setC(VH.U);gl.uniform4f(VH.U.rb,...RB);gl.uniform3f(VH.U.vl,SW.base,SW.top,ffOk?shA():0);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,ftex);gl.uniform1i(VH.U.ft,0);gl.bindVertexArray(vhVao);gl.bindBuffer(gl.ARRAY_BUFFER,vhBuf);
    for(let m=0;m<VI.length;m++)if(VN[m]){gl.bufferSubData(gl.ARRAY_BUFFER,0,VI[m],0,VN[m]*16);gl.drawArraysInstanced(gl.TRIANGLES,VMOD.R[m][0],VMOD.R[m][1],VN[m])}
    gl.depthMask(false);gl.useProgram(LN.p);setC(LN.U)}
  if(plN){gl.depthMask(true);gl.useProgram(PL.p);setC(PL.U);gl.bindVertexArray(plVao);gl.bindBuffer(gl.ARRAY_BUFFER,plBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,plI,0,plN*8);
    gl.drawArraysInstanced(gl.TRIANGLES,0,PLN,plN);gl.depthMask(false);gl.useProgram(LN.p);setC(LN.U)}
  if(jtN){gl.depthMask(true);gl.useProgram(PL.p);setC(PL.U);gl.uniform1f(PL.U.ba,1);gl.bindVertexArray(jtVao);gl.bindBuffer(gl.ARRAY_BUFFER,jtBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,jtI);
    gl.drawArraysInstanced(gl.TRIANGLES,0,JTM.length/3,jtN);gl.uniform1f(PL.U.ba,0);gl.depthMask(false);gl.useProgram(LN.p);setC(LN.U)}
  drawBridges();
  gl.bindVertexArray(wVao);gl.bindBuffer(gl.ARRAY_BUFFER,wBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,wArr,0,Math.max(8,wq));
  gl.uniform3f(LN.U.col,.95,.99,.98);gl.uniform1f(LN.U.am,1);gl.drawArrays(gl.LINES,0,wq/4);
  if(chVao){gl.bindVertexArray(chVao);gl.uniform1f(LN.U.ef,-1);
    gl.uniform3f(LN.U.col,.61,.78,.78);gl.uniform1f(LN.U.am,1);gl.drawArrays(gl.LINES,0,chCoast);
    gl.uniform1f(LN.U.ef,RG?1:-1);gl.uniform3f(LN.U.col,.95,.99,.98);gl.drawArrays(gl.LINES,chCoast,chRw)}
  if(aeN){gl.bindVertexArray(aeVao);gl.uniform1f(LN.U.ef,1);gl.uniform1f(LN.U.fd,30000);gl.uniform3f(LN.U.col,.85,.93,.9);gl.uniform1f(LN.U.am,1);gl.drawArrays(gl.LINES,0,aeN);gl.uniform1f(LN.U.fd,0)}
  gl.uniform1f(LN.U.ef,0);
  drawEvents(t,Nn,setC);drawCity(t,Nn,setC);drawBats(Nn,setC);drawSiren(setC);drawTraffic(Nn,setC);drawWild(t,Nn,setC);drawBikes(Nn,setC);
  if(hlN&&fol){gl.useProgram(LN.p);setC(LN.U);gl.bindVertexArray(hlVao);gl.uniform1f(LN.U.lift,0);gl.uniform1f(LN.U.ef,0);gl.uniform1f(LN.U.fd,0);gl.uniform1f(LN.U.bl,0);gl.uniform3f(LN.U.col,...hlCol);gl.uniform1f(LN.U.am,.8);
    // lines are one pixel wide in WebGL: draw it a few times, each a pixel over
    for(const[ox,oy]of[[0,0],[1,0],[-1,0],[0,1],[0,-1]]){const M=PV.slice(),kx=ox*2/cv.width*1.2,ky=oy*2/cv.height*1.2;for(let c=0;c<4;c++){M[c*4]+=kx*M[c*4+3];M[c*4+1]+=ky*M[c*4+3]}gl.uniformMatrix4fv(LN.U.PV,false,M);gl.drawArrays(gl.LINES,0,hlN)}
    gl.uniformMatrix4fv(LN.U.PV,false,PV)}
  if(flq){gl.bindVertexArray(flVao);gl.bindBuffer(gl.ARRAY_BUFFER,flBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,flArr,0,flq);
    gl.uniform3f(LN.U.col,1,.86,.5);gl.uniform1f(LN.U.am,1+.4*Nn);gl.drawArrays(gl.LINES,0,flq/4)}
  gl.uniform1f(LN.U.ef,1);
  gl.blendFunc(gl.SRC_ALPHA,gl.ONE);gl.useProgram(PT.p);setC(PT.U);gl.uniform1f(PT.U.ps,dpr);gl.bindVertexArray(pVao);gl.bindBuffer(gl.ARRAY_BUFFER,pBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,pArr,0,Math.max(8,q*8));gl.drawArrays(gl.POINTS,0,q);
  // fog, drawn last so it veils what sits inside it
  gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  const LW=sunAt==null,ws=LW?Math.max(1.5,SW.ws)/5:1,dTop=LW?SW.top:210,fk=LW?SW.k:1-SW.k;
  FOG.forEach((f,i)=>{f.ph+=mv*ws*(f.g?22:55)/(f.g?5900:11100);if(f.ph>1){f.ph-=1;f.lat=rnd()*2-1;f.alt=rnd()}
    let[x,z,y,a]=fogPos(f);const g=land(x,z);if(LW)y=SW.base*.5+f.alt*(SW.top-SW.base*.5);y=Math.max(y/EX,g+18/EX);a*=1-sm(dTop-100,dTop,g*EX);
    fArr.set([x,y,z,f.sz,a*.11*(.3+.7*sm(700,7000,camS.d))*fk*(LW?Math.min(1,fogAt(x,z)*1.3):FORCE==='karl'?1.7:.6),f.sd,g],i*7)});
  gl.useProgram(FG.p);setC(FG.U);gl.uniform3f(FG.U.cR,...xA);gl.uniform3f(FG.U.cU,...yA);
  const fcol=[.93,.97,.97].map((v,k)=>{const w=v+([1,.87,.78][k]-v)*sky.warm;return (w+([.4,.47,.56][k]-w)*sky.night)*(1-.18*cov)});
  gl.uniform3f(FG.U.fcol,...fcol);
  gl.bindVertexArray(fVao);gl.bindBuffer(gl.ARRAY_BUFFER,fBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,fArr);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,FOG.length);
  if(pfN){const v=1-.6*Nn;gl.uniform3f(FG.U.fcol,...(HOL.fleet?[.97*v,.98*v,v]:[.84*v,.9*v,.82*v]));gl.bindVertexArray(pfVao);gl.bindBuffer(gl.ARRAY_BUFFER,pfBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,pfA,0,pfN*7);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,pfN)}
  if(SW.k>.004&&ffOk){gl.useProgram(SH.p);setC(SH.U);gl.uniform4f(SH.U.rb,...RB);gl.uniform3f(SH.U.fcol,...fcol);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,ftex);gl.uniform1i(SH.U.ft,0);
    gl.bindVertexArray(shVao);for(let k=0;k<4;k++){gl.uniform1f(SH.U.hy,(SW.base+(SW.top-SW.base)*k/3)/EX);gl.uniform1f(SH.U.lay,k/3);gl.uniform1f(SH.U.la,shA());gl.drawArrays(gl.TRIANGLE_STRIP,0,4)}}
  if(rain>.02){const B=camS.d*.7,Hr=camS.d*.45,len=Hr*.05,sp=t*(.9+rain*.4),g0=land(camS.tx,camS.tz),sx=SW.wu*.03*len,sz=SW.wv*.03*len;
    for(let k=0;k<RNN;k++){const r=RNS[k],y=g0+((r[1]-sp*r[3])%1+1)%1*Hr,x=camS.tx+(r[0]-.5)*2*B,z=camS.tz+(r[2]-.5)*2*B,al=.26*r[3]*(rdK>.5?Math.min(1,rainAt(x,z)*2.4)*rdK:rain);
      rnA.set([x,y,z,al,x+sx,y-len,z+sz,0],k*8)}
    gl.useProgram(LN.p);setC(LN.U);gl.uniform1f(LN.U.ef,0);gl.uniform1f(LN.U.fd,0);gl.uniform3f(LN.U.col,.8,.87,.92);gl.uniform1f(LN.U.am,1);
    gl.bindVertexArray(rnVao);gl.bindBuffer(gl.ARRAY_BUFFER,rnBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,rnA);gl.drawArrays(gl.LINES,0,RNN*2)}
  gl.depthMask(true);
  // labels: each landmark and plane says whether it wants to show at this zoom, then they are placed in priority order
  // and any that would overlap one already placed waits (last frame's labels get a bonus so nothing flickers)
  const occ=now-lastOcc>120;if(occ)lastOcc=now;const sec=free?null:secs[Math.max(0,on)]?.id,D=camS.d,PQ=[];
  if(frame.fw!==document.fonts?.status){frame.fw=document.fonts?.status;for(const L of LM)L.w=0;for(const o of FL.values())o.lt=''}  // re-measure once the web fonts land
  const proj=(x,y,z)=>{const w=PV[3]*x+PV[7]*y+PV[11]*z+PV[15];if(w<=0)return null;return[((PV[0]*x+PV[4]*y+PV[8]*z+PV[12])/w*.5+.5)*W,(-(PV[1]*x+PV[5]*y+PV[9]*z+PV[13])/w*.5+.5)*Hh]};
  for(const L of LM){const y=L.g*EX+(L.area?20:(L.hm||0)+6),p=proj(L.x,y,L.z);let vis=!!p&&(bVao||L.area)&&!L.hide;
    if(vis&&(p[0]<-80||p[0]>W+80||p[1]<-40||p[1]>Hh+40))vis=false;
    if(L.r&&vis&&(free||!L.hot)&&Math.hypot(L.x-eye[0],eye[1]-L.g*EX,L.z-eye[2])>L.r)vis=false;   // height counts: from far up, nothing is near
    if(L.mx&&free&&D>L.mx)vis=false;                          // gives way to the city's own name
    if(L.t>1&&!L.area&&!L.r&&D>9000)vis=false;                // minor places only up close
    if(L.area&&(L.t>1?D<4500||D>16000:D<(L.mn||2500)))vis=false;      // minor areas at mid range, big areas once off the ground
    if(L.off&&!free&&(L.r||sec!=='contact'))vis=false;
    if(vis&&occ&&!L.area){let blocked=0;for(let q=1;q<24;q++){const u=q/24,px=eye[0]+(L.x-eye[0])*u,py=eye[1]+(y-eye[1])*u,pz=eye[2]+(L.z-eye[2])*u;if(px>X0&&px<X1&&pz>Z0&&pz<Z1&&surf(px,pz)>py+8){blocked=1;break}}L.occ=blocked}
    if(L.occ&&!L.area)vis=false;
    const hot=L.hot===sec;if(hot!==L.h_){L.el.classList.toggle('hot',hot);L.h_=hot}
    L.want=0;if(vis){if(!L.w){const sp=L.el.querySelector('span');L.w=sp.offsetWidth;L.h=sp.offsetHeight}
      if(L.w)PQ.push({L,x:p[0],y:p[1],pr:(hot?100:0)+(L.pr||0)+(L.area?(L.t>1?20:42):(L.t>1?30:50))+(L.vis?8:0)})}}
  const lvl=D>20000?0:D>9000?1:2;   // plane label detail: callsign / + route / + altitude
  for(const o of FL.values()){o.vis=0;o.want=0;const p=proj(o.dx,o.my*EX,o.dz);if(!p||p[0]<0||p[0]>W||p[1]<0||p[1]>Hh)continue;
    o.sx=p[0];o.sy=p[1];o.vis=1;if(o.fix.gnd||o.a<.3||fol&&fol.p&&FL.get(fol.p)===o)continue;   // the card names the one being followed

    const ds=Math.hypot(o.dx-eye[0],o.my*EX-eye[1],o.dz-eye[2]);PQ.push({o,x:p[0],y:p[1],pr:60-Math.min(25,ds/D*6)+(o.lv?8:0)})}
  PQ.sort((a,b)=>b.pr-a.pr);
  const placed=[],cap=coarse?5:lvl?12:8;let nP=0;
  let under=false;if(!free){const h=hudEl.getBoundingClientRect();for(const c of cols){const b=c.getBoundingClientRect();if(b.bottom>0&&b.top<Hh)placed.push([b.left,b.top,b.right,b.bottom]);if(b.bottom>h.top&&b.top<h.bottom)under=true}}
  if(under!==frame.un)document.body.classList.toggle('under',frame.un=under);   // never under the page's own text
  placeCard(proj,placed);
  // phones: nor under the bar, the readouts or the explore button at the top, which the map runs behind
  if(W<=760){if(now-(frame.ut||-1e9)>250){frame.ut=now;const b=document.body.classList;
      frame.ui=[!free&&navEl,(free||b.contains('atop'))&&hudEl,xBtn].filter(Boolean).map(e=>{const q=e.getBoundingClientRect();return[q.left,q.top,q.right,q.bottom]}).filter(q=>q[2]>q[0])}
    placed.push(...frame.ui)}
  const free_=(r)=>placed.every(q=>r[2]<q[0]||r[0]>q[2]||r[3]<q[1]||r[1]>q[3]);
  for(const c of PQ){let r;
    if(c.L){const L=c.L;r=L.area?[c.x-L.w/2,c.y+6-L.h,c.x+L.w/2,c.y+6]:[c.x-L.w/2,c.y-24-L.h,c.x+L.w/2,c.y-24]}
    else{if(nP>=cap)continue;const o=c.o,rt=route(o.fix.cs),al=o.fix.ft>=18000?'FL'+Math.round(o.fix.ft/100):o.fix.ft.toLocaleString('en-US')+' ft';
      const sub=lvl===2?al+(rt?' · '+rt.short:''):lvl===1?(rt?rt.short:al):'',tx=o.fix.cs+'|'+sub;
      if(!o.el){o.el=document.createElement('div');o.el.className='fl';labEl.appendChild(o.el)}
      if(tx!==o.lt){o.el.innerHTML=esc(o.fix.cs)+(sub?`<small>${esc(sub)}</small>`:'');o.lt=tx;o.w=o.el.offsetWidth;o.h=o.el.offsetHeight}
      r=[c.x,c.y-16,c.x+o.w,c.y-16+o.h]}
    const pad=[r[0]-4,r[1]-3,r[2]+4,r[3]+3];if(!free_(pad))continue;placed.push(pad);
    if(c.L){c.L.want=1;c.L.r_=r;c.L.el.style.transform=`translate(${c.x.toFixed(1)}px,${c.y.toFixed(1)}px)`}else{nP++;c.o.want=1;c.o.el.style.transform=`translate(${c.x.toFixed(1)}px,${c.y.toFixed(1)}px)`}}
  for(const L of LM)if(L.want!==L.vis){L.el.style.opacity=L.want;L.vis=L.want}
  for(const o of FL.values())if(o.el&&o.want!==o.lv){o.el.style.opacity=o.want;o.lv=o.want}
  placeWild(proj,free_,placed);
  // hud
  const[la,lo]=toLL(camS.tx,camS.tz);hudLL.textContent=`${la.toFixed(4)}° N · ${(-lo).toFixed(4)}° W`;hudAlt.textContent=(eye[1]/1000).toFixed(1)+' km';
  {const s2=sunAt==null?SFT.format(new Date()):sunAt<0?'night':'midday';if(clockEl.textContent!==s2)clockEl.textContent=s2}
  hudHdg.textContent=String(Math.round(((hd*180/Math.PI)%360+360)%360)).padStart(3,'0')+'°';
  const yy=scrollY+Hh*.5;let o=0;secs.forEach((s,i)=>{if(s.offsetTop<=yy)o=i});
  if(scrollY+Hh>=document.documentElement.scrollHeight-4)o=secs.length-1;   // the short last section never reaches mid-screen
  if(o!==on){navA.forEach(a=>a.classList.toggle('on',a.hash==='#'+secs[o].id));on=o}   // by target: sections without a nav link light none
  requestAnimationFrame(frame)}
requestAnimationFrame(frame);
loadEl.textContent='raising 165,000 buildings…';
await buildCity();outlineEC();
if(PREVIEW)regionReady.then(()=>preview(FORCE||''));
buildRegion().catch(e=>console.error(e)).finally(()=>regionDone());
// the weather waits for the last of the land, buildings and streets, so nothing pops up through a cloud that is fading in
Promise.all([regionReady.then(buildRegionBld).catch(e=>console.error(e)),regionReady.then(buildStreets).then(buildTransit).catch(e=>console.error(e)),regionReady.then(LC.load),regionReady.then(buildCanopy).catch(e=>console.error(e))]).then(()=>{wxGo=performance.now()/1000+.3});
loadEl.style.opacity=0;setTimeout(()=>loadEl.remove(),700);
}
