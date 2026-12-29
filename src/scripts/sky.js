// The night sky over the bay: where the moon, the bright stars and the space station are, seen from San Francisco.
// Directions are map vectors: x east, y up, z south.
const R = Math.PI / 180, LAT = 37.7749, LON = -122.4194;
const days = (ms) => ms / 864e5 - 10957.5;   // since J2000
const gmst = (ms) => (280.46061837 + 360.98564736629 * days(ms)) * R;
const dir = (el, az) => [Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)];
function eqToDir(ra, de, ms) {
  const H = gmst(ms) + LON * R - ra, la = LAT * R;
  return dir(Math.asin(Math.sin(la) * Math.sin(de) + Math.cos(la) * Math.cos(de) * Math.cos(H)), Math.atan2(-Math.sin(H), Math.tan(de) * Math.cos(la) - Math.sin(la) * Math.cos(H)));
}
function sunEq(ms) {
  const d = days(ms), g = (357.529 + 0.98560028 * d) * R, l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R, e = 23.439 * R;
  return [Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), Math.asin(Math.sin(e) * Math.sin(l)), l];
}
// The moon to about a third of a degree: the largest terms of its motion, and the parallax of standing on the surface
export function moon(ms) {
  const d = days(ms), L = 218.316 + 13.176396 * d, M = (134.963 + 13.064993 * d) * R, F = (93.272 + 13.22935 * d) * R, D = (297.85 + 12.190749 * d) * R, S = (357.529 + 0.98560028 * d) * R, e = 23.439 * R;
  const l = (L + 6.289 * Math.sin(M) + 1.274 * Math.sin(2 * D - M) + 0.658 * Math.sin(2 * D) + 0.214 * Math.sin(2 * M) - 0.186 * Math.sin(S) - 0.114 * Math.sin(2 * F)) * R;
  const b = (5.128 * Math.sin(F) + 0.281 * Math.sin(M + F) + 0.278 * Math.sin(M - F) + 0.173 * Math.sin(2 * D - F)) * R;
  const ra = Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l)), de = Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
  const v = eqToDir(ra, de, ms), el = Math.asin(v[1]), p = 0.95 * R * Math.cos(el);
  return { v: dir(el - p, Math.atan2(v[0], -v[2])), el: el - p, lit: (1 - Math.cos(b) * Math.cos(l - sunEq(ms)[2])) / 2 };
}
export const starDirs = (S, ms) => { const o = []; for (let i = 0; i < S.length; i += 3) { const v = eqToDir(S[i] / 10 * R, S[i + 1] / 10 * R, ms); if (v[1] > 0.01) o.push([v, S[i + 2] / 10 - 2]); } return o; };

// The space station, from its two-line elements: a Kepler orbit whose plane and long axis turn with the Earth's bulge. Good to a
// degree or two in the sky for some days
const MU = 398600.4418, RE = 6378.137, J2 = 1.08262668e-3;
export function orbit([a, b]) {
  const f = (s, i, j) => parseFloat(s.slice(i, j)), y = f(a, 18, 20), n = f(b, 52, 63) * 2 * Math.PI, e = +`0.${b.slice(26, 33).trim()}`, i = f(b, 8, 16) * R, nd = f(a, 33, 43) * 2 * Math.PI;
  const A = Math.cbrt(MU / (n / 86400) ** 2), q = 1.5 * J2 * (RE / (A * (1 - e * e))) ** 2 * n;
  return { t0: Date.UTC(2000 + y, 0, 1) + (f(a, 20, 32) - 1) * 864e5, n, e, i, nd, A, node: f(b, 17, 25) * R, peri: f(b, 34, 42) * R, M: f(b, 43, 51) * R, dn: -q * Math.cos(i), dp: q * (2 - 2.5 * Math.sin(i) ** 2) };
}
export function station(o, ms) {
  const d = (ms - o.t0) / 864e5, M = o.M + o.n * d + o.nd * d * d; let E = M; for (let k = 0; k < 5; k++) E = M + o.e * Math.sin(E);
  const u = 2 * Math.atan2(Math.sqrt(1 + o.e) * Math.sin(E / 2), Math.sqrt(1 - o.e) * Math.cos(E / 2)) + o.peri + o.dp * d, r = o.A * (1 - o.e * Math.cos(E)), N = o.node + o.dn * d;
  const p = [r * (Math.cos(N) * Math.cos(u) - Math.sin(N) * Math.sin(u) * Math.cos(o.i)), r * (Math.sin(N) * Math.cos(u) + Math.cos(N) * Math.sin(u) * Math.cos(o.i)), r * Math.sin(u) * Math.sin(o.i)];
  const [sr, sd] = sunEq(ms), s = [Math.cos(sd) * Math.cos(sr), Math.cos(sd) * Math.sin(sr), Math.sin(sd)], k = p[0] * s[0] + p[1] * s[1] + p[2] * s[2];
  const g = gmst(ms), x = p[0] * Math.cos(g) + p[1] * Math.sin(g), y = -p[0] * Math.sin(g) + p[1] * Math.cos(g), la = LAT * R, lo = LON * R, c = RE / Math.sqrt(1 - 0.00669438 * Math.sin(la) ** 2);
  const X = x - c * Math.cos(la) * Math.cos(lo), Y = y - c * Math.cos(la) * Math.sin(lo), Z = p[2] - c * (1 - 0.00669438) * Math.sin(la);
  const ea = -Math.sin(lo) * X + Math.cos(lo) * Y, no = -Math.sin(la) * Math.cos(lo) * X - Math.sin(la) * Math.sin(lo) * Y + Math.cos(la) * Z, up = Math.cos(la) * Math.cos(lo) * X + Math.cos(la) * Math.sin(lo) * Y + Math.sin(la) * Z, w = Math.hypot(ea, no, up);
  return { v: [ea / w, up / w, -no / w], el: Math.asin(up / w), km: w, sun: k > 0 || Math.hypot(p[0] - s[0] * k, p[1] - s[1] * k, p[2] - s[2] * k) > RE, lat: Math.asin(p[2] / r) / R, lon: Math.atan2(y, x) / R };
}
const sunEl = (ms) => { const [ra, de] = sunEq(ms); return Math.asin(eqToDir(ra, de, ms)[1]) / R; };
// the next time it can be seen: well up, in sunlight, with the city in the dark
export function nextPass(o, from, span = 5 * 864e5) {
  let hit = null;
  for (let t = from; t < from + span; t += 20000) {
    const s = station(o, t), ok = s.el > 20 * R && s.sun && sunEl(t) < -5;
    if (ok) { if (!hit) hit = { from: t, to: t, el: s.el }; hit.to = t; hit.el = Math.max(hit.el, s.el); } else if (hit) return hit;
    else if (s.el < -0.35) t += 240000;   // far below the horizon
  }
  return hit;
}
