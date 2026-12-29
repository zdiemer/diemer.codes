// Mavericks: a wave that stands up out of the sea, throws its lip and runs in as white water.
// It is lit the way the sea is (the same ripples, reflections and glitter; see the terrain shader in topo.js), and thins away to nothing where it meets it.
const NS = 90, NP = 64, W = 235;
const sm = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
// the shape, here and in the shader: s along the crest (-1..1), x metres ahead of it; u = how far through its life the wave is
export const lifeOf = (H, u) => H * sm(0, 0.36, u) * (1 - sm(0.74, 1, u));
const broken = (s, u) => Math.min(1, Math.max(0, (u - 0.36) * 3.4 - Math.abs(s + 0.25) * 1.25));
export function surf(H, u, s, x) { const A = lifeOf(H, u) * (1 - sm(0.12, 1, Math.abs(s))), b = broken(s, u), c = 4 * b * (1 - b), f = 30 + (12 - 30) * sm(0.08, 0.4, u), h = Math.exp(-((x / (x < 0 ? 36 : f)) ** 2)); return { x: x + c * 8 * h ** 3 * (A / 14) - 42 * s * s, y: A * h * (1 - 0.5 * b), k: c, b }; }
export { W };

export function makeWave({ gl, prog, COMMON, PATCH }) {
  const P = prog(`#version 300 es
precision highp float;in vec2 q;uniform mat4 PV;uniform sampler2D nz;uniform vec4 at,lf;uniform vec2 si;out vec3 wp,nr;out vec4 k;out vec2 sx;
float brk(float s){return clamp((lf.x-.36)*3.4-abs(s+.25)*1.25,0.,1.);}
vec3 S(float s,float x){float A=lf.y*(1.-smoothstep(.12,1.,abs(s))),b=brk(s),c=4.*b*(1.-b),f=mix(30.,12.,smoothstep(.08,.4,lf.x)),h=exp(-pow(x/(x<0.?36.:f),2.));
  float r=(textureLod(nz,vec2(s*1.9+si.x,x*.011+si.y),0.).b-.5)*b*h*A*.75;   // white water tumbles
  return vec3(x+c*8.*h*h*h*A/14.-42.*s*s,A*h*(1.-.5*b)+r,h);}
vec3 at3(vec3 v,float s){return vec3(at.x+at.z*v.x-at.w*s*${W}.,v.y+.35,at.y+at.w*v.x+at.z*s*${W}.);}
void main(){float s=q.x,g=q.y,x=g<0.?-g*g*125.-(-g)*14.:g*g*42.+g*12.;vec3 v=S(s,x);wp=at3(v,s);
  vec3 a=at3(S(s,x+.6),s)-at3(S(s,x-.6),s),b=at3(S(s+.008,x),s+.008)-at3(S(s-.008,x),s-.008);nr=normalize(cross(a,b));if(nr.y<0.&&v.z<.6)nr=-nr;
  float br=brk(s);k=vec4(br,4.*br*(1.-br),v.z,v.y);sx=vec2(s,x);gl_Position=PV*vec4(wp,1.);gl_Position.z-=.0004*gl_Position.w;}`,
`#version 300 es
precision highp float;precision highp sampler2DArray;in vec3 wp,nr;in vec4 k;in vec2 sx;out vec4 o;uniform vec4 lf,sw,tw,oc;uniform sampler2DArray ow;${COMMON}
const vec3 PATCH=vec3(${PATCH.map((v) => v.toFixed(2)).join()});
void main(){float D=dayF(),Nn=nightF();vec2 p=wp.xz;vec3 V=normalize(cam-wp),L=sunL(),N=normalize(nr);if(dot(N,V)<0.&&k.z>.5)N=-N;
  vec2 dx=dFdx(p),dy=dFdy(p);float pf=max(length(dx),length(dy)),lost=.0006;vec2 sl=vec2(0.);
  float gust=.62+.8*texture(nz,(p-dr.xy*.7)*.00041).r*(.6+.8*texture(nz,(p-dr.xy)*.0023).g),S=oc.z*gust;
  for(int i=0;i<3;i++){float an=float(i)*.62-.5,ca=cos(an),sa=sin(an);mat2 M=mat2(oc.x,-oc.y,oc.y,oc.x)*mat2(ca,-sa,sa,ca);float L=PATCH[i],w=S*(i==0?.55:i==1?.65:.5);
    sl+=textureGrad(ow,vec3(M*p/L,i),M*dx/L,M*dy/L).rg*M*w;lost+=w*w*smoothstep(L*.004,L*.16,pf);}
  {float kk=6.2832/(1.5613*sw.w*sw.w),ph=dot(p-tw.xy,sw.xy)*kk-6.2832/sw.w*tim,aa=1.-smoothstep(.25,.9,fwidth(ph)/6.2832);vec2 d2=vec2(sw.x*.978-sw.y*.208,sw.x*.208+sw.y*.978);
   float ph2=dot(p-tw.xy,d2)*kk*1.37-6.2832/(sw.w*.85)*tim+1.7;sl+=(sw.xy*cos(ph)*aa+d2*cos(ph2)*aa*.6)*.05*min(sw.z,4.)*(.35+1.1*sn(p*.0019+3.));}
  vec3 wn=normalize(N+vec3(-sl.x,0.,-sl.y));float nv=max(dot(wn,V),.02),sg=sqrt(lost),F=.02+.98*pow(1.-nv,5.*exp(-2.69*sg))/(1.+22.7*pow(sg,1.5));
  float up=clamp(abs(reflect(-V,wn).y),0.,1.);vec3 skyc=mix(bg*1.7+vec3(.24,.3,.31)*D,bg*.8+vec3(.03,.08,.11)*D,pow(up,.45));
  vec3 c=mix(vec3(.05,.2,.24),vec3(.025,.12,.16),smoothstep(0.,40.,lf.z))*mix(1.,.38,Nn),sc=sunC()*csh(p);
  float hi=smoothstep(.2,1.,k.z)*smoothstep(2.,12.,k.w);                                                     // thin near the crest, where the light comes through
  c+=vec3(.02,.105,.105)*D*csh(p)*(.35+1.6*clamp(dot(sl,normalize(V.xz+1e-4))*-.9+.12,0.,.8))*(1.-F)+vec3(.03,.2,.17)*hi*D*csh(p)*(1.-F);
  c=mix(c,skyc,F);
  {vec3 h=normalize(L+V);float ndh=max(dot(h,wn),.05),t2=(1.-ndh*ndh)/(ndh*ndh),r2=lost*.5+.0012;c+=sc*D*min(exp(-t2/(2.*r2))/(6.2832*r2*pow(ndh,4.))*(.02+.98*pow(1.-max(dot(h,V),0.),5.))/(4.*nv)*.55,2.2);}
  // white: the lip as it goes, the broken front, and the lace it leaves behind, which stays put on the water as the wave moves on
  float s=sx.x,x=sx.y,ed=1.-smoothstep(.7,1.,abs(s)),ag=lf.w,
    a1=texture(nz,vec2(p.x*.8-p.y*.6,p.x*.6+p.y*.8)*.0171).a,a2=texture(nz,p*.0063).b,a3=texture(nz,p.yx*.071-tim*.004).g,b1=texture(nz,vec2(s*5.2,x*.021-tim*.05)).b,b2=texture(nz,vec2(s*15.,x*.06-tim*.11)).g,
    lace=(a2-.5)*.8+(a1-.5)*.9+(a3-.5)*.6+.5,roll=(b1-.5)*1.2+(b2-.5)*.8+.5;
  float lip=k.y*smoothstep(.72,.97,k.z)*1.2+k.y*smoothstep(-2.,3.,x)*smoothstep(.1,.5,k.z)*.55,front=smoothstep(.25,.75,k.x)*smoothstep(-26.,-4.,x)*smoothstep(.02,.3,k.z)*1.25,
    wake=smoothstep(.1,.6,k.x)*(x<0.?exp(x/60.):smoothstep(.02,.2,k.z))*.85;
  float fm=max(max(smoothstep(.95,.35,roll+.9-lip*1.15),smoothstep(1.,.3,roll+.8-front)),smoothstep(.9,.45,lace+.85-wake));fm*=ed*(1.-smoothstep(.8,1.,lf.x)*.6);fm=clamp(fm,0.,1.);
  vec3 fc=vec3(.86,.93,.93)*(vec3(.42)+.62*D*sunC()*mix(1.,csh(p),.6)*(.55+.45*clamp(dot(N,L)*1.6,0.,1.)))*mix(1.,.3,Nn)*(.82+.3*roll);
  c=mix(c,fc,fm);float al=max(smoothstep(.1,2.6,k.w)*(1.-smoothstep(.82,1.,abs(s))),fm)*edgeA(p)*smoothstep(0.,.06,lf.x);if(al<.01)discard;o=vec4(fogit(c,wp),al);}`,
  ['PV', 'cam', 'bg', 'fogR', 'bnd', 'hit', 'clk', 'foc', 'tim', 'sunD', 'lt', 'wx', 'dr', 'mn', 'EX', 'at', 'lf', 'si', 'sw', 'tw', 'oc', 'ow']);
  const V = [], I = []; for (let j = 0; j <= NP; j++) for (let i = 0; i <= NS; i++) V.push((i / NS) * 2 - 1, (j / NP) * 2 - 1);
  for (let j = 0; j < NP; j++) for (let i = 0; i < NS; i++) { const a = j * (NS + 1) + i, b = a + NS + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW);
  const l = gl.getAttribLocation(P.p, 'q'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(I), gl.STATIC_DRAW); gl.bindVertexArray(null);
  // sets: { cx, cz, fx, fz, u, A, seed }; sea(U) sets the uniforms shared with the sea
  return (sets, depth, setC, sea) => { if (!sets.length) return; gl.useProgram(P.p); setC(P.U); sea(P.U); gl.bindVertexArray(vao); gl.depthMask(true);
    for (const w of sets) { gl.uniform4f(P.U.at, w.cx, w.cz, w.fx, w.fz); gl.uniform4f(P.U.lf, w.u, w.A, depth, 0); gl.uniform2f(P.U.si, w.seed, w.u * 1.7); gl.drawElements(gl.TRIANGLES, I.length, gl.UNSIGNED_SHORT, 0); } gl.depthMask(false); };
}
