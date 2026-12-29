// Rain on the radar, for the map: node radar.mjs <out.json>. NOAA's quality-controlled national mosaic comes as a picture; this turns
// its colours back into how strong the echo is, over the map's own rectangle.
// Out: { at, n, b: base64 of n × n bytes, 0 = dry .. 255 = a downpour, rows from the north }. On any failure the last file stays.
import { writeFile, rename } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

const OUT = process.argv[2], N = 96, K = 2, S = N * K, BOX = '-122.80,37.22,-121.72,38.14';
// the layer's own colour key, every 2 dBZ from 0 to 70
const KEY = '7c89af687aaa5a6fa64d66a24666a45186b75ca6cb5bbac256cab04cd69430d65b15d6230ebf130ca0110b840f0a730c0a630a538607b6bb03fdde05f5cb17edb82af1b321f9b20ef60202d10809ac0f10a70c0cad0506fdf2fff1bafee682fdec75fdf775ffa400f88300e7'
  .match(/.{6}/g).map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)));
const memo = new Map();
// between two entries of the key, wherever the colour lies closest
function dbz(r, g, b) {
  const id = r << 16 | g << 8 | b; if (memo.has(id)) return memo.get(id);
  let best = 1e9, v = 0;
  for (let i = 0; i + 1 < KEY.length; i++) {
    const a = KEY[i], d = KEY[i + 1].map((q, k) => q - a[k]), p = [r - a[0], g - a[1], b - a[2]];
    const u = Math.max(0, Math.min(1, (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1)));
    const e = p.reduce((s, q, k) => s + (q - d[k] * u) ** 2, 0); if (e < best) { best = e; v = 2 * (i + u); }
  }
  // the tans and greys under 0 dBZ are not in the key: clear air, insects, noise
  if (best > 900) v = 0;
  memo.set(id, v); return v;
}
function png(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a picture');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), idat = [];
  if (buf[24] !== 8 || buf[25] !== 6 || buf[28]) throw new Error('not the kind of picture it used to be');
  for (let p = 8; p < buf.length;) { const n = buf.readUInt32BE(p); if (buf.toString('latin1', p + 4, p + 8) === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + n)); p += n + 12; }
  const raw = inflateSync(Buffer.concat(idat)), L = w * 4, o = Buffer.alloc(L * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (L + 1)];
    for (let x = 0; x < L; x++) {
      const a = x > 3 ? o[y * L + x - 4] : 0, b = y ? o[(y - 1) * L + x] : 0, c = x > 3 && y ? o[(y - 1) * L + x - 4] : 0, q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
      o[y * L + x] = raw[y * (L + 1) + 1 + x] + (f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0);
    }
  }
  return { w, h, o };
}
try {
  const r = await fetch('https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows?service=WMS&version=1.1.1&request=GetMap&layers=conus_bref_qcd&styles=&srs=EPSG:4326'
    + `&bbox=${BOX}&width=${S}&height=${S}&format=image/png&transparent=true`, { headers: { 'User-Agent': 'topo-weather-map/1.0' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok || !/image\/png/.test(r.headers.get('content-type') || '')) throw new Error(`NOAA answered ${r.status}`);
  const { w, h, o } = png(Buffer.from(await r.arrayBuffer())), out = Buffer.alloc(N * N);
  if (w !== S || h !== S) throw new Error(`${w} x ${h}`);
  // under about 15 dBZ little reaches the ground; 50 is a downpour
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let s = 0;
    for (let y = 0; y < K; y++) for (let x = 0; x < K; x++) { const p = ((j * K + y) * S + i * K + x) * 4; if (o[p + 3] > 100) s += Math.max(0, Math.min(1, (dbz(o[p], o[p + 1], o[p + 2]) - 13) / 34)); }
    out[j * N + i] = Math.round(s / K / K * 255);
  }
  await writeFile(OUT + '.new', JSON.stringify({ at: Math.round(Date.now() / 1000), n: N, b: out.toString('base64') }));
  await rename(OUT + '.new', OUT);
} catch (e) { console.error('radar:', e.message); process.exit(1); }
