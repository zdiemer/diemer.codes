// The things locals know: Lombard's crooked block, the park's windmills and bison, the letters on Sign Hill, the Doggie Diner head,
// the rainbow tunnel, the Seward Street slides, Mavericks when it breaks, the parrots, McCovey Cove's kayaks, and Waymos.
// One mesh holds what stands still, another is made again each frame for what moves. A vertex is x, ground (stretched with the
// terrain), z, height above that ground (not stretched), then its colour and how much it glows by itself.
import { topo } from './data.js';
import { lifeOf, surf, W } from './wave.js';
const F = 8, TAU = Math.PI * 2;
const mix = (a, b, u) => a + (b - a) * u, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), sm = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (i, k = 0) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

// shapes in a model's own metres: x to the right, y up, z forward
function shapes() {
  const T = [];
  const tri = (a, b, c, q, gl = 0) => { for (const p of [a, b, c]) T.push(p[0], p[1], p[2], q[0], q[1], q[2], gl); };
  const quad = (a, b, c, d, q, gl) => { tri(a, b, c, q, gl); tri(a, c, d, q, gl); };
  const box = (x0, x1, y0, y1, z0, z1, q, gl) => {
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], q, gl); quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], q, gl);
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], q, gl); quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], q, gl);
    quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], q, gl);
  };
  // turned on a lathe: [radius, height] pairs, round the point (x, z)
  const lathe = (P, n, q, x = 0, z = 0, gl) => { for (let i = 1; i < P.length; i++) for (let k = 0; k < n; k++) {
    const at = (j, m) => { const a = ((m + 0.5) / n) * TAU; return [x + Math.cos(a) * P[j][0], P[j][1], z + Math.sin(a) * P[j][0]]; };
    quad(at(i - 1, k), at(i - 1, k + 1), at(i, k + 1), at(i, k), typeof q === 'function' ? q(i, k) : q, gl); } };
  const blob = (cx, cy, cz, rx, ry, rz, q, n = 8, gl) => { const m = Math.max(3, n >> 1), at = (i, k) => { const b = (i / m - 0.5) * Math.PI, a = (k / n) * TAU; return [cx + rx * Math.cos(b) * Math.cos(a), cy + ry * Math.sin(b), cz + rz * Math.cos(b) * Math.sin(a)]; };
    for (let i = 0; i < m; i++) for (let k = 0; k < n; k++) quad(at(i, k), at(i, k + 1), at(i + 1, k + 1), at(i + 1, k), q, gl); };
  return { T, tri, quad, box, lathe, blob };
}
const model = (f) => { const s = shapes(); f(s); return new Float32Array(s.T); };

const WHITE = [0.93, 0.93, 0.9], RED = [0.8, 0.12, 0.1], DARK = [0.07, 0.07, 0.08], BRICK = [0.66, 0.33, 0.25], HEDGE = [0.16, 0.42, 0.2];
const BLOOM = [[0.95, 0.42, 0.62], [0.98, 0.75, 0.85], [0.55, 0.45, 0.9], [0.98, 0.96, 0.92], [0.92, 0.25, 0.4]];
const BISON = model(({ box, blob }) => { const c = [0.5, 0.33, 0.2], d = [0.3, 0.19, 0.12];
  blob(0, 1.25, -0.35, 0.55, 0.62, 1.15, c); blob(0, 1.55, 0.45, 0.6, 0.78, 0.8, d); blob(0, 1.0, 1.35, 0.36, 0.5, 0.45, d);
  for (const x of [-0.32, 0.32]) { for (const z of [-1.1, 0.6]) box(x - 0.1, x + 0.1, 0, 0.9, z - 0.1, z + 0.1, d); box(x * 1.25 - 0.05, x * 1.25 + 0.05, 1.3, 1.62, 1.25, 1.35, [0.8, 0.76, 0.66]); } });
const WAYMO = model(({ box, lathe }) => { const w = [0.95, 0.96, 0.97], g = [0.08, 0.11, 0.14];
  for (const x of [-0.95, 0.72]) for (const z of [-1.5, 1.45]) box(x, x + 0.23, 0, 0.72, z - 0.36, z + 0.36, DARK);
  box(-0.95, 0.95, 0.3, 0.98, -2.34, 2.34, w); box(-0.84, 0.84, 0.98, 1.46, -1.75, 0.95, g); box(-0.8, 0.8, 1.46, 1.56, -1.6, 0.6, w);
  lathe([[0.34, 1.56], [0.34, 1.7], [0.22, 1.72], [0.22, 2.02], [0, 2.06]], 10, DARK, 0, -0.35);
  for (const x of [-0.98, 0.86]) box(x, x + 0.12, 0.82, 1.0, 1.35, 1.6, DARK);
  for (const x of [-0.85, 0.5]) { box(x, x + 0.35, 0.68, 0.82, 2.34, 2.38, [1, 0.95, 0.8], 0.9); box(x, x + 0.35, 0.72, 0.86, -2.38, -2.34, [1, 0.12, 0.08], 0.75); } });
const KAYAK = model(({ quad, tri, blob, box }) => { const c = [1, 1, 1];   // tinted when it is put down
  for (const s of [1, -1]) { tri([0, 0.42, 2.2 * s], [0.38, 0.32, 0], [-0.38, 0.32, 0], c); tri([0, 0.42, 2.2 * s], [0.38, 0.32, 0], [0, 0, 0], c); tri([0, 0.42, 2.2 * s], [-0.38, 0.32, 0], [0, 0, 0], c); } });
const PADDLER = model(({ blob, box }) => { box(-0.24, 0.24, 0.3, 0.95, -0.2, 0.14, [0.96, 0.45, 0.12]); blob(0, 1.15, 0, 0.16, 0.18, 0.16, [0.75, 0.55, 0.42], 6); box(-0.19, 0.19, 1.2, 1.32, -0.17, 0.26, DARK); });
const RIDER = model(({ box, blob, quad }) => { quad([-0.3, 0.05, -1.4], [0.3, 0.05, -1.4], [0.3, 0.12, 1.1], [-0.3, 0.12, 1.1], [0.98, 0.95, 0.7], 0.25); quad([-0.3, 0.12, 1.1], [0.3, 0.12, 1.1], [0, 0.25, 1.7], [0, 0.25, 1.7], [0.98, 0.95, 0.7], 0.25);
  for (const z of [-0.35, 0.35]) box(-0.1, 0.1, 0.1, 0.6, z - 0.1, z + 0.1, DARK); box(-0.18, 0.18, 0.55, 1.1, -0.28, 0.28, DARK); box(-0.07, 0.07, 0.9, 1.02, -0.95, 0.95, DARK); blob(0, 1.28, 0.05, 0.14, 0.16, 0.14, [0.72, 0.52, 0.4], 6); });
const KID = model(({ box, blob }) => { box(-0.34, 0.34, 0.03, 0.09, -0.45, 0.45, [0.72, 0.55, 0.34]); box(-0.2, 0.2, 0.09, 0.62, -0.32, 0, [0.95, 0.75, 0.15]); box(-0.18, 0.18, 0.09, 0.26, 0, 0.6, [0.2, 0.35, 0.75]); blob(0, 0.8, -0.14, 0.15, 0.17, 0.15, [0.6, 0.42, 0.3], 6); });
const SAILS = model(({ box, quad }) => { const wood = [0.88, 0.87, 0.82];   // four sails, reaching one metre out: scaled to the mill
  for (let k = 0; k < 4; k++) { const a = (k * TAU) / 4, R = (x, y, z) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z], q = (x0, x1, y0, y1, z) => quad(R(x0, y0, z), R(x1, y0, z), R(x1, y1, z), R(x0, y1, z), wood);
    q(-0.013, 0.013, 0, 1, 0.012); q(0.115, 0.125, 0.2, 0.98, 0); q(-0.05, -0.043, 0.2, 0.98, 0); for (let i = 0; i <= 13; i++) q(-0.05, 0.125, 0.2 + i * 0.06, 0.2 + i * 0.06 + 0.014, 0.004); } });

// a face of strokes for the letters on Sign Hill, on a grid 4 wide and 6 tall
const GLYPH = { S: [[4, 5, 3, 6, 1, 6, 0, 5, 0, 4, 1, 3, 3, 3, 4, 2, 4, 1, 3, 0, 1, 0, 0, 1]], O: [[1, 0, 0, 1, 0, 5, 1, 6, 3, 6, 4, 5, 4, 1, 3, 0, 1, 0]], U: [[0, 6, 0, 1, 1, 0, 3, 0, 4, 1, 4, 6]], T: [[0, 6, 4, 6], [2, 6, 2, 0]], H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]],
  A: [[0, 0, 2, 6, 4, 0], [0.8, 2, 3.2, 2]], N: [[0, 0, 0, 6, 4, 0, 4, 6]], F: [[0, 0, 0, 6, 4, 6], [0, 3, 3, 3]], R: [[0, 0, 0, 6, 3, 6, 4, 5, 4, 4, 3, 3, 0, 3], [2, 3, 4, 0]], C: [[4, 5, 3, 6, 1, 6, 0, 5, 0, 1, 1, 0, 3, 0, 4, 1]], I: [[2, 0, 2, 6]], D: [[0, 0, 0, 6, 2.6, 6, 4, 4.6, 4, 1.4, 2.6, 0, 0, 0]], E: [[4, 6, 0, 6, 0, 0, 4, 0], [0, 3, 3, 3]], L: [[0, 6, 0, 0, 4, 0]], Y: [[0, 6, 2, 3, 4, 6], [2, 3, 2, 0]] };
// where each line sits and how long it is, measured from USGS aerial photographs: 166, 484 and 628 feet
const SIGN = [['SOUTH', 37.66373, -122.41804, 51], ['SAN FRANCISCO', 37.66353, -122.41804, 148], ['THE INDUSTRIAL CITY', 37.66327, -122.41806, 192]];

export const SPOT = { chase: [37.76803, -122.38772], lombard: [37.80210, -122.41882], dutch: [37.77044, -122.509406], murphy: [37.765003, -122.508697], portals: [37.770776, -122.482503], conservatory: [37.772615, -122.460224], pagoda: [37.770111, -122.4704],
  dog: [37.735461, -122.502969], paddock: [37.76965, -122.49825], sign: [37.66345, -122.41805], tunnel: [37.84322, -122.48574], slides: [37.757785, -122.43991], deyoung: [37.771498, -122.46872], mavericks: [37.49149, -122.508338], cove: [37.7768, -122.3868], parrots: [37.8026, -122.4040] };
// footprints in the building survey that are modelled here instead: centre and radius
export const GONE = [['dutch', 13], ['murphy', 15], ['portals', 9], ['conservatory', 42], ['pagoda', 9]];

export function makeLocals({ gl, prog, COMMON, toXZ, land, coarse, earcut }) {
  const P = prog(`#version 300 es
in vec4 p;in vec4 c;uniform mat4 PV;uniform float EX;out vec3 wp;out vec4 cl;void main(){wp=vec3(p.x,p.y*EX+p.w,p.z);cl=c;gl_Position=PV*vec4(wp,1.);}`,
`#version 300 es
precision highp float;in vec3 wp;in vec4 cl;out vec4 o;${COMMON}
void main(){vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));if(dot(n,cam-wp)<0.)n=-n;float D=dayF(),Nn=nightF();
  vec3 c=cl.rgb*(vec3(.5)+.6*clamp(dot(n,sunL()),0.,1.)*D*sunC()*csh(wp.xz))*mix(1.,.45,Nn);
  c=mix(c,cl.rgb*mix(.85,1.25,Nn),cl.a*mix(.35,1.,Nn));o=vec4(fogit(c,wp),edgeA(wp.xz));}`,
  ['PV', 'cam', 'bg', 'fogR', 'bnd', 'hit', 'clk', 'foc', 'tim', 'sunD', 'lt', 'wx', 'dr', 'mn', 'EX']);
  const XZ = {}; for (const k in SPOT) XZ[k] = toXZ(...SPOT[k]);
  const vaos = [0, 1].map(() => { const v = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    for (const [n, o] of [['p', 0], ['c', 16]]) { const l = gl.getAttribLocation(P.p, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, F * 4, o); } return { v, b }; });
  gl.bindVertexArray(null);
  let parts = [], D = null, dyn = new Float32Array(60000 * F), dn = 0, lombard = null, slide = null, herd = [], wind = 0;
  const E = { XZ, cars: [], on: {}, flock: null, wave: null };

  // put a model on the map: heading a, scale s, lift up, an optional tint, and a roll about its forward axis
  function stamp(M, x, z, a, s, { up = 0, tint, roll = 0, g = land(x, z), flat = 0 } = {}, out) {
    const ca = Math.cos(a), sa = Math.sin(a), cr = Math.cos(roll), sr = Math.sin(roll), n = M.length / 7;
    if (!out && (dn + n) * F > dyn.length) return;
    for (let i = 0; i < n; i++) { const k = i * 7, X = (M[k] * cr - M[k + 1] * sr) * s, Y = (M[k] * sr + M[k + 1] * cr) * s, Z = M[k + 2] * s * (flat || 1);
      const q = [x + X * ca + Z * sa, g, z + X * sa - Z * ca, Y + up, M[k + 3] * (tint ? tint[0] : 1), M[k + 4] * (tint ? tint[1] : 1), M[k + 5] * (tint ? tint[2] : 1), M[k + 6]];
      if (out) for (const v of q) out.push(v); else { dyn.set(q, dn * F); dn++; } }
  }
  const pairs = (a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push(toXZ(a[i], a[i + 1])); return o; };

  function build(d) {
    const V = []; parts = [];
    const v = (x, z, h, q, gw = 0) => V.push(x, land(x, z), z, h, q[0], q[1], q[2], gw);
    const part = (k, far, f) => { const s = V.length / F; f(); parts.push({ x: XZ[k][0], z: XZ[k][1], far, s, n: V.length / F - s }); };
    // a strip laid along a line on the ground, w wide, its top at h, with sides that reach down into the slope
    const strip = (L, w, h, q, side) => { const n = L.length, R = L.map((p, i) => { const a = L[Math.max(0, i - 1)], b = L[Math.min(n - 1, i + 1)], m = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / m) * w / 2, nz = ((b[0] - a[0]) / m) * w / 2; return [[p[0] + nx, p[1] + nz], [p[0] - nx, p[1] - nz]]; });
      for (let i = 1; i < n; i++) { const [a, b] = R[i - 1], [c, e] = R[i], Q = typeof q === 'function' ? q(i) : q;
        for (const p of [a, b, e, a, e, c]) v(p[0], p[1], h, Q);
        for (const [m, o] of [[a, c], [b, e]]) { v(...m, h, side); v(...o, h, side); v(...o, -2, side); v(...m, h, side); v(...o, -2, side); v(...m, -2, side); } } };
    const walk = (L, st) => { const o = [L[0]]; for (let i = 1; i < L.length; i++) { const [ax, az] = L[i - 1], [bx, bz] = L[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / st)); for (let k = 1; k <= n; k++) o.push([mix(ax, bx, k / n), mix(az, bz, k / n)]); } return o; };

    part('lombard', 9000, () => {
      const L = walk(pairs(d.lombard), 2.5), c = [0]; for (let i = 1; i < L.length; i++) c.push(c[i - 1] + Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]));
      lombard = { P: L, c, len: c[c.length - 1] };
      strip(L, 6.4, 0.75, [0.8, 0.78, 0.73], [0.6, 0.58, 0.54]); strip(L, 5.4, 0.95, (i) => BRICK.map((q) => q * (0.9 + 0.2 * hash(i))), BRICK);
      for (const s of d.steps) strip(walk(pairs(s), 1.2), 1.7, 0.8, (i) => (i & 1 ? [0.72, 0.68, 0.62] : [0.58, 0.54, 0.49]), [0.5, 0.47, 0.43]);
      d.beds.forEach((b, j) => { const B = pairs(b); if (B.length > 3 && B[0][0] === B[B.length - 1][0]) B.pop(); const I = earcut(B.flat()), h = 1.9;
        for (const i of I) v(B[i][0], B[i][1], h, HEDGE.map((q) => q * 1.15));
        B.forEach((a, i) => { const e = B[(i + 1) % B.length]; for (const [p, y] of [[a, h], [e, h], [e, -2], [a, h], [e, -2], [a, -2]]) v(...p, y, HEDGE); });
        // hydrangeas: scattered over the bed, each a small tuft
        for (let t = 0; t < I.length; t += 3) { const [p, q, r] = [B[I[t]], B[I[t + 1]], B[I[t + 2]]], A = Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])) / 2;
          for (let k = 0, m = Math.max(1, Math.round(A * 0.9)); k < m; k++) { let a = hash(t + k * 7, j), e = hash(t + k * 13, j + 40); if (a + e > 1) { a = 1 - a; e = 1 - e; } const x = p[0] + (q[0] - p[0]) * a + (r[0] - p[0]) * e, z = p[1] + (q[1] - p[1]) * a + (r[1] - p[1]) * e, w = 0.45 + hash(k, t) * 0.35, C = BLOOM[(j + (hash(k, t + 3) * 2.2 | 0)) % 5];
            for (let m2 = 0; m2 < 4; m2++) { const u = (m2 * TAU) / 4, y = ((m2 + 1) * TAU) / 4; v(x + Math.cos(u) * w, z + Math.sin(u) * w, h, C); v(x + Math.cos(y) * w, z + Math.sin(y) * w, h, C); v(x, z, h + 0.75, C); } } } });
    });

    part('sign', 60000, () => { for (const [text, la, lo, W] of SIGN) { const [cx, cz] = toXZ(la, lo), cell = W / ([...text].reduce((s, ch) => s + (ch === ' ' ? 0.55 : ch === 'I' ? 0.62 : 1), 0) - 0.25), lw = cell * 0.75, H = 16.5; let x = cx - W / 2;
      for (const ch of text) { if (ch === ' ') { x += cell * 0.55; continue; } const nar = ch === 'I' ? 0.19 * cell : 0;
        for (const S of GLYPH[ch]) for (let i = 2; i < S.length; i += 2) { const q = (j) => [x + (S[j] / 4) * lw - nar, cz + H / 2 - (S[j + 1] / 6) * H], a = q(i - 2), b = q(i), m = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / m, uz = (b[1] - a[1]) / m, e = 1.25;
          const n = Math.max(1, Math.ceil(m / 6)), at = (u, s) => [a[0] + ux * mix(-e, m + e, u) - uz * s * e, a[1] + uz * mix(-e, m + e, u) + ux * s * e];
          for (let k = 0; k < n; k++) { const A = at(k / n, -1), B = at(k / n, 1), C = at((k + 1) / n, 1), G = at((k + 1) / n, -1); for (const p of [A, B, C, A, C, G]) v(...p, 1.6, WHITE, 0.22); } }
        x += cell * (ch === 'I' ? 0.62 : 1); } } });

    const mill = (k, H, r0, r1, wall, cap) => part(k, 14000, () => stamp(model(({ lathe, box, blob }) => {
      lathe([[r0 + 1.6, -2], [r0 + 1.6, 1.2], [r0 + 0.3, 1.3]], 8, [0.8, 0.79, 0.75]); lathe([[r0, 1], [mix(r0, r1, 0.5), H * 0.5], [r1, H - 2]], 8, (i, q) => wall.map((c) => c * (q & 1 ? 0.92 : 1)));
      lathe([[r0 * 0.98 + 1.4, H * 0.3], [r0 * 0.98 + 1.4, H * 0.3 + 0.35], [r1, H * 0.3 + 0.4]], 8, WHITE);   // the gallery
      lathe([[r1 + 0.6, H - 2.2], [r1 + 0.6, H - 1.4], [r1 * 0.9, H + 0.8], [r1 * 0.5, H + 2.3], [0, H + 2.9]], 10, cap);
      box(-0.4, 0.4, H - 0.8, H, 0, r1 + 2.2, [0.3, 0.26, 0.22]); box(-0.9, 0.9, 1.2, 3.6, r0 - 0.4, r0 + 0.25, [0.32, 0.2, 0.13]);
      for (const y of [0.36, 0.6]) for (const s of [0, 1, 2, 3]) { const a = (s * TAU) / 4, R = mix(r0, r1, y) * 0.93; blob(Math.cos(a) * R, H * y + 1, Math.sin(a) * R, 0.55, 0.8, 0.55, [1, 0.85, 0.55], 4, 0.5); } }), ...XZ[k], -Math.PI / 2, 1, {}, V));
    mill('dutch', 21, 5.2, 3.1, [0.5, 0.42, 0.33], [0.2, 0.42, 0.34]); mill('murphy', 26, 6.4, 3.7, [0.42, 0.31, 0.24], [0.62, 0.36, 0.24]);

    part('portals', 5000, () => stamp(model(({ box, lathe, quad }) => { const m = [0.93, 0.92, 0.88], n = [0.8, 0.79, 0.75];
      for (const [e, y] of [[0.9, 0.35], [0.55, 0.7], [0.2, 1.05]]) box(-3.4 - e, 3.4 + e, y - (y < 0.4 ? 1.6 : 0.35), y, -1.7 - e, 1.7 + e, n);
      for (const x of [-3, -2.1, 2.1, 3]) lathe([[0.34, 1.05], [0.34, 1.25], [0.25, 1.3], [0.22, 4.7], [0.36, 4.9], [0.36, 5.05]], 8, m, x, -1.3); for (const x of [-3, 3]) lathe([[0.3, 1.05], [0.25, 1.3], [0.22, 4.7], [0.36, 5.05]], 8, m, x, 1.2);
      box(-3.5, 3.5, 5.05, 5.65, -1.75, 1.75, m); box(-3.75, 3.75, 5.65, 5.95, -2, 2, m); box(-3.5, -1.2, 1.05, 5.05, 1.35, 1.6, n); box(1.2, 3.5, 1.05, 5.05, 1.35, 1.6, n); box(-1.2, 1.2, 4.2, 5.05, 1.35, 1.6, n); }), ...XZ.portals, -0.663, 1.5, {}, V));

    part('conservatory', 14000, () => stamp(model(({ box, lathe, quad }) => { const w = [0.92, 0.95, 0.94], gls = [0.74, 0.86, 0.86], rib = (i, k) => (k & 1 ? w : gls), G = 0.34;
      const vault = (x0, x1, z0, z1, h, r) => { const n = Math.round(Math.abs(x1 - x0) / 2.6), sg = Math.sign(x1 - x0), M = 6, zc = (z0 + z1) / 2, R = (z1 - z0) / 2; box(Math.min(x0, x1), Math.max(x0, x1), -2, 1.2, z0, z1, w);
        for (let i = 0; i < n; i++) for (let k = 0; k < M; k++) { const at = (j, u) => { const a = Math.PI * (j / M); return [x0 + sg * u * 2.6, h + Math.sin(a) * r, zc - Math.cos(a) * R]; }; quad(at(k, i), at(k, i + 1), at(k + 1, i + 1), at(k + 1, i), i & 1 ? w : gls, G); }
        for (const x of [x0, x1]) box(x - 0.15, x + 0.15, 1.2, h + r * 0.75, z0 + 0.6, z1 - 0.6, w); box(Math.min(x0, x1), Math.max(x0, x1), 1.2, h, z0, z1, gls, G); };
      vault(-9, -36, -3.6, 4, 3.4, 3.2); vault(9, 36, -3.6, 4, 3.4, 3.2);
      for (const x of [-31.5, 31.5]) { box(x - 5, x + 5, -2, 3.8, -15, 9, gls, G); lathe([[6.2, 3.8], [5.6, 6], [3.6, 7.8], [1.4, 8.6], [1.4, 9.6], [0, 10.4]], 12, rib, x, -3, G); }
      box(-7, 7, -2, 5, -13.5, 9, gls, G); lathe([[9.6, -1], [9.6, 6.6], [9.2, 7.2]], 16, rib, 0, 0, G); lathe([[9.2, 7.2], [9, 10], [7.6, 13], [5, 15.2], [2.4, 16.2], [2.4, 17.8], [1.6, 18.8], [0, 19.6]], 16, rib, 0, 0, G); lathe([[0.12, 19.4], [0.1, 22]], 4, w); }), ...XZ.conservatory, -0.105, 1, {}, V));
    // Chase Center: a drum of white bands over glass, a low domed roof, and the big screen on the plaza side
    // the de Young: perforated copper, courts cut into it, and a tower that turns to line up with the streets as it goes up
    if (d.deyoung) part('deyoung', 30000, () => { const Y = d.deyoung, C = [0.6, 0.4, 0.29], C2 = [0.46, 0.33, 0.26], G = [0.42, 0.45, 0.36];
      const all = pairs(Y.o.flat()), g = Math.max(...all.map((p) => land(...p))), lo = Math.min(...all.map((p) => land(...p)));
      const at = (p, y, q, gw = 0) => V.push(p[0], g, p[1], y, q[0], q[1], q[2], gw);
      const wall = (R, y0, y1, f) => R.forEach((a, i) => { const b = R[(i + 1) % R.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
        for (let k = 0; k < n; k++) { const p = [mix(a[0], b[0], k / n), mix(a[1], b[1], k / n)], e = [mix(a[0], b[0], (k + 1) / n), mix(a[1], b[1], (k + 1) / n)], q = f(i, k); for (const [m, y] of [[p, y0], [e, y0], [e, y1], [p, y0], [e, y1], [p, y1]]) at(m, y, q); } });
      const panel = (i, k) => { const m = 0.86 + 0.26 * hash(k, i); return C.map((c, j) => mix(c, G[j], hash(i, k + 9) * 0.45) * m); }, H = 13, inn = Y.i.map(pairs);
      for (const o of Y.o) { const O = pairs(o), F2 = O.flat(), h = []; for (const r of inn) { h.push(F2.length / 2); F2.push(...r.flat()); } wall(O, (lo - g) * 3 - 2, H, panel); for (const i of earcut(F2, h)) at([F2[i * 2], F2[i * 2 + 1]], H, C2); }
      for (const r of inn) wall(r, -2, H, (i, k) => (k & 1 ? [0.3, 0.42, 0.42] : [0.36, 0.48, 0.47]));
      Y.t.forEach(([y0, y1, c], j) => { const T = pairs(c); wall(T, j ? y0 : 0, y1, panel); if (j === Y.t.length - 2) wall(T, y1 - 1.5, y1 + 0.02, () => [0.5, 0.66, 0.68]); for (const i of earcut(T.flat())) at(T[i], y1, C2); });
    });

    part('chase', 30000, () => stamp(model(({ lathe, box }) => { const w = [0.94, 0.95, 0.95], g = [0.2, 0.3, 0.36], n = 40, S = 78;
      lathe([[S - 5, -2], [S - 5, 7]], n, (i, k) => (k % 3 ? g : [0.5, 0.53, 0.54]), 0, 0, 0.55);
      for (const [y, r] of [[7, 0], [14.5, 2], [22, 3]]) { lathe([[S - 4 + r, y], [S + r, y + 0.6], [S + 1 + r, y + 4.6], [S - 3 + r, y + 5.2]], n, w); lathe([[S - 3 + r, y + 5], [S - 2 + r, y + 7.6]], n, g, 0, 0, 0.6); }
      lathe([[S - 1, 29.4], [S, 30.2], [S, 32.6], [S - 4, 33.4], [58, 36], [30, 37.8], [0, 38.4]], n, (i, k) => (i < 4 ? w : i === 4 ? [0.8, 0.82, 0.83] : [0.74, 0.77, 0.78]));
      lathe([[24, 38], [22.5, 38.7], [0, 38.9]], 24, [0.12, 0.27, 0.58], 0, 0, 0.25); lathe([[17, 38.8], [0, 39.3]], 24, [0.98, 0.76, 0.18], 0, 0, 0.35);
      box(-88, -80, 0, 22, -16, 16, [0.32, 0.35, 0.38]); box(-88.4, -88, 7, 20, -13, 13, [0.45, 0.62, 0.95], 0.8); }), ...XZ.chase, 0, 1, {}, V));
    part('pagoda', 4000, () => stamp(model(({ box, lathe }) => { const r = [0.8, 0.2, 0.12]; box(-3.2, 3.2, -1.5, 0.5, -3.2, 3.2, [0.6, 0.6, 0.57]);
      for (let i = 0; i < 5; i++) { const w = 2.1 - i * 0.26, y = 0.5 + i * 2.5; box(-w, w, y, y + 1.9, -w, w, r); lathe([[w * 2.15, y + 1.75], [w * 1.15, y + 2.55]], 4, [0.24, 0.3, 0.29]); } lathe([[0.16, 13], [0.1, 16.6]], 5, [0.75, 0.6, 0.25]); }), ...XZ.pagoda, 0.42, 1, {}, V));

    // the Doggie Diner head: a dachshund in a chef's hat and bow tie, drawn a good deal over life size
    part('dog', 9000, () => stamp(model(({ box, blob, lathe }) => { const b = [0.72, 0.4, 0.17], e = [0.45, 0.22, 0.1];
      lathe([[0.3, -1], [0.3, 4.2]], 8, [0.55, 0.57, 0.58]); blob(0, 5.9, 0, 1.35, 1.5, 1.35, b, 10); blob(0, 5.45, 1.5, 0.75, 0.62, 1.55, b, 10); blob(0, 5.7, 3, 0.34, 0.3, 0.3, DARK, 8); box(-0.5, 0.5, 5, 5.08, 1.6, 2.75, RED);
      for (const s of [-1, 1]) { blob(s * 1.45, 5.35, -0.1, 0.36, 1.35, 0.8, e, 8); blob(s * 0.52, 6.35, 1.08, 0.3, 0.36, 0.22, WHITE, 8); blob(s * 0.52, 6.33, 1.26, 0.15, 0.2, 0.12, DARK, 6); blob(s * 0.75, 4.25, 0.95, 0.72, 0.42, 0.26, RED, 6); }
      blob(0, 4.25, 1.05, 0.24, 0.26, 0.26, [0.95, 0.8, 0.2], 6); lathe([[1.12, 6.95], [1.12, 8.1]], 12, WHITE); blob(0, 8.5, 0, 1.6, 0.85, 1.6, WHITE, 10); }), ...XZ.dog, Math.PI * 0.97, 1.35, {}, V));

    // the rainbow round both mouths of the tunnel at its south end
    part('tunnel', 16000, () => { const C = [[0.86, 0.13, 0.15], [0.96, 0.45, 0.1], [0.98, 0.82, 0.15], [0.2, 0.65, 0.3], [0.15, 0.4, 0.85], [0.42, 0.22, 0.65]];
      for (const [la, lo] of [[37.8431913, -122.4859251], [37.843251, -122.4855546]]) { const [x, z] = toXZ(la, lo), a = -0.203, M = model(({ quad, box }) => { const n = 18, at = (r, k) => { const t = (k / n) * Math.PI; return [Math.cos(t) * r, 2 + Math.sin(t) * r, -0.5]; };
          for (let k = 0; k < n; k++) { quad([0, 2, -0.4], at(8, k), at(8, k + 1), [0, 2, -0.4], [0.03, 0.035, 0.04]); C.forEach((c, i) => quad(at(8 + i * 0.75, k), at(8 + i * 0.75, k + 1), at(8.75 + i * 0.75, k + 1), at(8.75 + i * 0.75, k), C[5 - i], 0.3)); }
          box(-8, 8, -16, 2, -0.5, 2, [0.2, 0.21, 0.22]); for (const s of [-1, 1]) box(Math.min(s * 8, s * 12.5), Math.max(s * 8, s * 12.5), -16, 2, -0.5, 6, [0.62, 0.6, 0.56]); });
        const sx = x + Math.sin(a) * -9, sz = z + Math.cos(a) * 9; stamp(M, sx, sz, a, 1, { g: land(sx, sz) }, V); } });

    // two concrete chutes down the hillside
    part('slides', 4000, () => { const L = pairs([37.757846, -122.439873, 37.757808, -122.439914, 37.757791, -122.439921, 37.757756, -122.439919, 37.757741, -122.439924, 37.757718, -122.439948]); let S = walk(L, 1.2); if (land(...S[0]) < land(...S[S.length - 1])) S = S.reverse();
      const c = [0]; for (let i = 1; i < S.length; i++) c.push(c[i - 1] + Math.hypot(S[i][0] - S[i - 1][0], S[i][1] - S[i - 1][1])); slide = { P: S, c, len: c[c.length - 1] };
      strip(S, 5.2, 1.25, [0.68, 0.67, 0.63], [0.52, 0.51, 0.48]); const off = (s) => S.map((p, i) => { const a = S[Math.max(0, i - 1)], b = S[Math.min(S.length - 1, i + 1)], m = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0] - ((b[1] - a[1]) / m) * s, p[1] + ((b[0] - a[0]) / m) * s]; });
      for (const s of [-1.2, 1.2]) strip(off(s), 1.6, 1.4, [0.86, 0.85, 0.8], [0.5, 0.49, 0.46]); for (const s of [-2.4, 0, 2.4]) strip(off(s), 0.4, 1.9, [0.6, 0.59, 0.55], [0.5, 0.49, 0.46]); });

    // a fence round the bison, and where each one likes to stand
    part('paddock', 5000, () => { const B = pairs(d.paddock); for (let i = 1; i < B.length; i++) { const L = walk([B[i - 1], B[i]], 7); for (let k = 1; k < L.length; k++) { const [a, b] = [L[k - 1], L[k]]; for (const y of [0.8, 1.6]) { v(...a, y, WHITE); v(...b, y, WHITE); v(...b, y + 0.16, WHITE); v(...a, y, WHITE); v(...b, y + 0.16, WHITE); v(...a, y + 0.16, WHITE); } } }
      const inside = (x, z) => { let c = false; for (let i = 0, j = B.length - 1; i < B.length; j = i++) if (B[i][1] > z !== B[j][1] > z && x < ((B[j][0] - B[i][0]) * (z - B[i][1])) / (B[j][1] - B[i][1]) + B[i][0]) c = !c; return c; };
      herd = []; for (let i = 0; herd.length < 9 && i < 900; i++) { const x = XZ.paddock[0] + (hash(i, 1) - 0.5) * 190, z = XZ.paddock[1] + (hash(i, 2) - 0.5) * 110; if ([[0, 0], [16, 0], [-16, 0], [0, 16], [0, -16]].every(([a, b]) => inside(x + a, z + b)) && herd.every((h) => Math.hypot(h.x - x, h.z - z) > 13)) herd.push({ x, z, p: hash(i, 3) * TAU, s: 1.45 + hash(i, 4) * 0.5 }); } });

    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, vaos[0].b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW); D = d;
  }
  const along = (L, s) => { let lo = 0, hi = L.c.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L.c[m] <= s) lo = m; else hi = m; } const u = (s - L.c[lo]) / (L.c[hi] - L.c[lo] || 1), a = L.P[lo], b = L.P[hi]; return [mix(a[0], b[0], u), mix(a[1], b[1], u), Math.atan2(b[0] - a[0], -(b[1] - a[1]))]; };

  // o: t, dt, eye, night, wind {ws}, sea {h, t, dir}, breaking, game, homer (seconds since), put, room, px (world size of a pixel at 1 m)
  E.step = (o) => {
    dn = 0; if (!D) return; const { t, eye, night } = o, far = (k) => Math.hypot(XZ[k][0] - eye[0], eye[1], XZ[k][1] - eye[2]);
    wind += o.dt * Math.min(1.5, 0.12 + o.ws * 0.1);
    for (const [k, H, r1, R] of [['dutch', 21, 3.1, 15.5], ['murphy', 26, 3.7, 17.4]]) if (far(k) < 14000) spin(k, H, r1, R);
    if (far('lombard') < 2600) for (let i = 0; i < 5; i++) { const s = ((t * 2.6 + i * 41) % (lombard.len + 14)) - 4; if (s > 0 && s < lombard.len) { const [x, z, a] = along(lombard, s); stamp(WAYMO, x, z, a, 0.86, { up: 0.95, tint: [[0.8, 0.2, 0.18], [0.95, 0.8, 0.3], [0.3, 0.5, 0.8], [0.85, 0.87, 0.9], [0.35, 0.6, 0.45]][i] }); } }
    if (far('slides') < 1800 && night < 0.6) for (let i = 0; i < 2; i++) { const u = (t / 5 + i * 0.45) % 1.5; if (u < 1) { const [x, z, a] = along(slide, Math.min(slide.len - 0.1, u * u * slide.len)), q = i ? 1.2 : -1.2; stamp(KID, x + Math.cos(a) * q, z + Math.sin(a) * q, a, 1.5, { up: 1.45 }); } }
    if (far('paddock') < 3600) for (const b of herd) { const w = t * 0.045 + b.p, x = b.x + Math.sin(w) * 5 + Math.sin(w * 2.7) * 1.6, z = b.z + Math.cos(w * 0.8) * 4, a = b.p + Math.sin(w * 0.7) * 1.1; stamp(BISON, x, z, a, b.s); }
    for (const c of E.cars) stamp(WAYMO, c[0], c[1], c[2], 1.25, { up: 0.6 }); 
    // kayaks wait for a ball in the water, and all go for it when one is hit
    if (o.game && far('cove') < 6000) for (let i = 0; i < 16; i++) { const a0 = hash(i, 5) * TAU, r0 = 14 + hash(i, 6) * 58, hx = XZ.cove[0] + Math.cos(a0) * r0 + Math.sin(t * 0.13 + i) * 5, hz = XZ.cove[1] + Math.sin(a0) * r0 * 0.7 + Math.cos(t * 0.11 + i * 2) * 5, go = o.homer >= 0 && o.homer < 22 ? sm(0.5, 6, o.homer) * (1 - sm(13, 22, o.homer)) : 0, A = i * 2.4, x = mix(hx, XZ.cove[0] + Math.cos(A) * (4 + i * 0.9), go), z = mix(hz, XZ.cove[1] + Math.sin(A) * (4 + i * 0.9), go), rush = go > 0.02 && o.homer < 13;
      if (land(x, z) > 0.3) continue; const a = rush ? Math.atan2(XZ.cove[0] - hx, -(XZ.cove[1] - hz)) : hash(i, 7) * TAU + Math.sin(t * 0.1 + i) * 0.7, roll = Math.sin(t * (rush ? 7 : 1.6) + i) * (rush ? 0.16 : 0.06), up = 0.35 + Math.sin(t * 1.3 + i * 1.7) * 0.15;
      stamp(KAYAK, x, z, a, 3, { up, roll, tint: [[1, 0.45, 0.1], [0.95, 0.85, 0.15], [0.2, 0.75, 0.45], [0.9, 0.2, 0.25], [0.25, 0.55, 0.95]][i % 5] }); stamp(PADDLER, x, z, a, 3, { up, roll }); if (night > 0.05 && o.room() > 8) o.put(x, (up + 4.5) / o.EX, z, clamp(9000 / far('cove'), 2.5, 14), 1, 0.74, 0.36, 0.85 * night); }
    // the parrots go round Telegraph Hill by day
    E.flock = null; if (night < 0.5) { const at = (q) => { const a = q * 0.105; return [XZ.parrots[0] + Math.sin(a) * 330 + Math.sin(a * 2.3) * 90, XZ.parrots[1] + Math.cos(a) * 300 + Math.sin(a * 1.7) * 80, 62 + Math.sin(a * 3.1) * 16]; };
      const c = at(t), n = at(t + 0.4), hd = Math.atan2(n[0] - c[0], -(n[1] - c[1])), g = land(c[0], c[1]), d = Math.hypot(c[0] - eye[0], eye[1], c[1] - eye[2]); E.flock = { x: c[0], z: c[1], g, h: c[2] + 10 };
      if (d < 7000) { const s = clamp(d * o.px * 11, 0.7, 13); for (let i = 0; i < (coarse ? 18 : 34); i++) { const p = at(t - hash(i, 8) * 3.4), x = p[0] + (hash(i, 9) - 0.5) * s * 9 + Math.sin(t * 1.1 + i) * s, z = p[1] + (hash(i, 10) - 0.5) * s * 9 + Math.cos(t * 0.9 + i * 2) * s, y = p[2] + (hash(i, 11) - 0.5) * s * 4 + Math.sin(t * 1.7 + i * 3) * s * 0.5, f = Math.sin(t * 17 + i * 2.1) * 0.75, a = hd + Math.sin(t * 0.8 + i) * 0.2; stamp(bird(f), x, z, a, s, { up: y, g }); } } }
    // Mavericks: a wall of water that stands up, throws its lip and runs out into white water, with a few people on it
    E.wave = null; if (o.breaking) { const [mx, mz] = XZ.mavericks, d = far('mavericks'); if (d < 40000) { const br = (o.sea.dir * Math.PI) / 180, fx = -Math.sin(br), fz = Math.cos(br), H = clamp(o.sea.h * 4.2, 11, 22), a = Math.atan2(fx, -fz);
      E.wave = { sets: [], depth: o.depth };
      for (let w = 0; w < 2; w++) { const T = 30, u = (t / T + w * 0.5) % 1, A = lifeOf(H, u), go = mix(-250, 170, u), cx = mx + fx * go, cz = mz + fz * go; if (A < 0.2) continue; E.wave.sets.push({ cx, cz, fx, fz, u, A, seed: w * 0.37 + (Math.floor(t / T + w * 0.5) % 9) * 0.113 });
        const at = (s, x) => { const q = surf(H, u, s, x); return { ...q, X: cx + fx * q.x - fz * s * W, Z: cz + fz * q.x + fx * s * W }; };
        // spray torn off the lip, and blown back over the top
        const n = Math.min(coarse ? 50 : 110, o.room() - 40), ps = clamp(9000 / d, 1.6, 9); for (let i = 0; i < n; i++) { const s = (hash(i, 12 + w) - 0.5) * 1.8, q = at(s, 1); if (q.k < 0.12) continue; const p = (t * (0.5 + hash(i, 13) * 0.4) + hash(i, 14)) % 1, bk = -p * (10 + hash(i, 15) * 16);
          o.put(q.X + fx * bk, (q.y + Math.sin(p * 2.6) * H * (0.1 + 0.22 * hash(i, 16))) / o.EX, q.Z + fz * bk, ps * (0.6 + p * 1.3), 0.82, 0.92, 0.95, 0.2 * q.k * (1 - p) * (1 - 0.7 * night)); }
        if (night < 0.5 && u > 0.29 && u < 0.72) for (let i = 0; i < 3; i++) { const v = (u - 0.29) / 0.43, sg = i === 1 ? -1 : 1, s = -0.25 + sg * (0.14 + 0.09 * i + v * 0.44), q = at(s, 8 + 3 * Math.sin(v * 11 + i * 2)); if (q.y < 1.6) continue; stamp(RIDER, q.X, q.Z, a + sg * 1.05, 2.6, { up: q.y + 0.5, g: 0, roll: -sg * 0.4 }); } }
    } }
  };
  // a mill's sails turn about the axis they face along
  function spin(k, H, r1, R) { stamp(SAILS, XZ[k][0] - (r1 + 2.2), XZ[k][1], -Math.PI / 2, R, { up: H - 0.4, roll: wind * (k === 'dutch' ? 1 : 0.86) }); }
  const BIRDS = Array.from({ length: 9 }, (_, i) => model(({ tri, quad }) => { const f = (i / 8) * 1.5 - 0.75, g = [0.35, 0.95, 0.2], y = [0.72, 1, 0.3]; tri([0, 0.05, 0.75], [0.14, 0, -0.2], [-0.14, 0, -0.2], g, 1.6); tri([0, 0.12, 0.85], [0.11, 0.03, 0.5], [-0.11, 0.03, 0.5], [0.95, 0.12, 0.1], 1.6); tri([0, 0, -0.1], [0.07, 0, -1.05], [-0.07, 0, -1.05], g, 1.6); for (const s of [-1, 1]) { tri([0, 0.03, 0.4], [0, 0.03, -0.1], [s * 0.95, f * 0.8, -0.05], s > 0 ? g : y, 1.6); } }));
  const bird = (f) => BIRDS[Math.round((f + 0.75) / 1.5 * 8)];

  E.draw = (setC, eye) => { if (!D) return; gl.useProgram(P.p); setC(P.U); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1.5, -2); gl.bindVertexArray(vaos[0].v);
    for (const q of parts) if (q.n && Math.hypot(q.x - eye[0], eye[1], q.z - eye[2]) < q.far) gl.drawArrays(gl.TRIANGLES, q.s, q.n);
    if (dn) { gl.bindVertexArray(vaos[1].v); gl.bindBuffer(gl.ARRAY_BUFFER, vaos[1].b); gl.bufferData(gl.ARRAY_BUFFER, dyn.subarray(0, dn * F), gl.DYNAMIC_DRAW); gl.drawArrays(gl.TRIANGLES, 0, dn); } gl.disable(gl.POLYGON_OFFSET_FILL); };
  E.load = async () => { try { const r = await fetch(topo('locals.json')); if (r.ok) build(await r.json()); } catch (e) { console.error(e); } };
  return E;
}
