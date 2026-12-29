// Things that happen on the map only sometimes: holidays, fireworks, Giants games, earthquakes, weather alerts, bad air.
// topo.js owns the drawing; this module decides what is on and hands it points, lines and labels.
const TZ = 'America/Los_Angeles';
const PARTS = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
export const sfNow = (ms) => { const o = {}; for (const p of PARTS.formatToParts(new Date(ms))) o[p.type] = +p.value; return o; };

// ?show opens a row of buttons for seeing these out of season; ?show=giants (or any other id here) starts on that one
export const SHOWN = [['', 'Today'], ['newyear', 'New Year’s'], ['lunar', 'Lunar New Year'], ['420', '4/20'], ['breakers', 'Bay to Breakers'], ['pride', 'Pride'], ['july4', 'Fourth of July'], ['fleet', 'Fleet Week'], ['halloween', 'Halloween'], ['christmas', 'Christmas'], ['giants', 'Giants game'], ['quakes', 'Earthquakes'], ['smoke', 'Wildfire smoke'], ['radar', 'Rain radar'], ['fire', 'Wildfire'], ['outage', 'Power cut'], ['fair', 'Street fair'], ['games', 'Chase Center'], ['moon', 'Moon on the bay'], ['sky', 'Space station'], ['whales', 'Whales'], ['karl', 'Karl'], ['parrots', 'Parrots'], ['mavericks', 'Mavericks'], ['siren', 'Noon siren']];
const asked = new URLSearchParams(location.search).get('show');
export const PREVIEW = asked !== null;
export let FORCE = SHOWN.some(([k]) => k && k === asked) ? asked : null;
export const setShow = (k) => { FORCE = k || null; };

// Lunar New Year's Day. A table, because browsers' own Chinese calendar is a day out when the new moon falls near midnight in
// Beijing, as in 2027 and 2030.
const LUNAR = { 2027: [2, 6], 2028: [1, 26], 2029: [2, 13], 2030: [2, 3], 2031: [1, 23], 2032: [2, 11], 2033: [1, 31], 2034: [2, 19], 2035: [2, 8], 2036: [1, 28] };

export function holiday(ms) {
  const d = sfNow(ms), min = d.hour * 60 + d.minute;
  const xmas = FORCE === 'christmas' || (!FORCE && (d.month === 12 || (d.month === 1 && d.day === 1)));
  // fireworks: a few all evening, and the full show when the city has its own
  let show = null, k = 0;
  if (FORCE === 'newyear') { show = 'newyear'; k = 1; } else if (FORCE === 'july4') { show = 'july4'; k = 1; }
  else if (!FORCE) {
    if (d.month === 12 && d.day === 31 && d.hour >= 12) { show = 'newyear'; k = 0.3; }
    else if (d.month === 1 && d.day === 1 && d.hour < 2) { show = 'newyear'; k = min < 20 ? 1 : 0.3; }
    else if (d.month === 7 && d.day === 4 && d.hour >= 12) { show = 'july4'; k = min >= 21 * 60 + 30 && min < 21 * 60 + 55 ? 1 : 0.3; }
  }
  const on = (id, when) => FORCE === id || (!FORCE && when);
  // the fifteen days to the Lantern Festival
  const L = LUNAR[d.year], since = L ? Math.round((Date.UTC(d.year, d.month - 1, d.day) - Date.UTC(d.year, L[0] - 1, L[1])) / 864e5) : -1;
  const lunar = on('lunar', since >= 0 && since < 15);
  const pride = on('pride', d.month === 6);
  const halloween = on('halloween', d.month === 10 && d.day >= 25);
  // the air show: noon to four, Friday to Sunday before October's second Monday
  const mon2 = 14 - ((new Date(Date.UTC(d.year, 9, 1)).getUTCDay() + 5) % 7);
  const fleet = on('fleet', d.month === 10 && d.day >= mon2 - 3 && d.day < mon2 && d.hour >= 12 && d.hour < 16);
  // Bay to Breakers: the third Sunday in May, first wave at 8; minutes since the start, or -1
  const sun3 = 15 + ((7 - new Date(Date.UTC(d.year, 4, 1)).getUTCDay()) % 7);
  const race = FORCE === 'breakers' ? 75 : !FORCE && d.month === 5 && d.day === sun3 && min >= 480 && min < 750 ? min - 480 : -1;
  // thickest at 4:20
  const haze = FORCE === '420' ? 1 : !FORCE && d.month === 4 && d.day === 20 ? 0.45 + 0.55 * Math.exp(-(((min - 980) / 75) ** 2)) : 0;
  return { xmas, show, k, lunar, pride, halloween, fleet, haze, race, mode: xmas ? 1 : pride ? 2 : lunar ? 3 : halloween ? 4 : 0 };
}

// ---------- fireworks: every shell is a pure function of time, so nothing is stored ----------
const hash = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const HUES = [[1, 0.42, 0.29], [1, 0.82, 0.45], [0.95, 0.97, 1], [0.45, 0.85, 0.9], [0.95, 0.45, 0.75], [0.55, 0.9, 0.5]];
const RISE = 1.5, LIFE = 2.8, SLOT = 1.15;
export const SPARKS = 56, SHELL_PTS = SPARKS * 2 + 3;
const DIR = Array.from({ length: SPARKS }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / SPARKS, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [r * Math.cos(a), y, r * Math.sin(a)]; });
// put(x, y, z, size, r, g, b, a); y is multiplied by EX when drawn, so heights are divided by it to keep shells round.
// Returns early once `room` points have been written.
export function fireworks(t, sites, k, put, EX, dist, room) {
  let used = 0;
  const big = Math.max(1, Math.min(3.2, dist / 3200));   // true to scale up close, larger from far off, or they would be specks
  sites.forEach(([sx, sz], s) => {
    const off = s * 0.83, now = Math.floor((t + off) / SLOT);
    for (let n = now - 4; n <= now; n++) {
      if (hash(n, s + 1) > k || used + SHELL_PTS > room) continue;
      const age = t + off - n * SLOT - hash(n, s + 9) * 0.7;
      if (age < 0 || age > RISE + LIFE) continue;
      const x = sx + (hash(n, s + 2) - 0.5) * 220, z = sz + (hash(n, s + 3) - 0.5) * 220, top = (210 + hash(n, s + 4) * 150) * (1 + (big - 1) * 0.7);
      const c = HUES[Math.floor(hash(n, s + 5) * HUES.length)], c2 = hash(n, s + 6) > 0.6 ? HUES[Math.floor(hash(n, s + 7) * HUES.length)] : c;
      const px = Math.max(3.1, Math.min(6, 11000 / dist));
      if (age < RISE) {
        const u = age / RISE, y = top * (1 - (1 - u) * (1 - u));
        put(x, y / EX, z, -px * 0.9, 1, 0.85, 0.6, 0.8); put(x, (y - 14) / EX, z, -px * 0.7, 1, 0.7, 0.4, 0.4); used += 2; continue;
      }
      const b = age - RISE, R = (120 + hash(n, s + 8) * 60) * big, fade = Math.max(0, 1 - b / LIFE);
      const at = (q) => [R * (1 - Math.exp(-2.4 * q)), 11 * big * q * q];
      const [r1, g1] = at(b), [r0, g0] = at(Math.max(0, b - 0.09));
      for (let i = 0; i < SPARKS; i++) {
        const [dx, dy, dz] = DIR[i], h = i & 1 ? c2 : c, w = 0.82 + 0.18 * hash(i, n), tw = b > 1.3 ? 0.55 + 0.45 * hash(i, Math.floor(t * 14)) : 1, a = Math.pow(fade, 1.2) * tw * (1 + 0.7 * (big - 1));   // the haze of distance dims points; make up for it
        put(x + dx * r1 * w, (top + dy * r1 * w - g1) / EX, z + dz * r1 * w, -px, h[0], h[1], h[2], a);
        put(x + dx * r0 * w, (top + dy * r0 * w - g0) / EX, z + dz * r0 * w, -px * 0.8, h[0], h[1], h[2], a * 0.4);
      }
      // the glow in the air, and the same light on the water below
      const gl = Math.exp(-b * 2.2), glow = Math.min(170, (900000 * big) / dist);
      put(x, top / EX, z, -glow, c[0], c[1], c[2], 0.11 * gl); put(x, 2, z, -glow * 0.9, c[0], c[1], c[2], 0.08 * gl);
      used += SHELL_PTS;
    }
  });
}

const get = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const ago = (ms) => { const m = Math.max(0, Math.round((Date.now() - ms) / 60000)); return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

// ---------- earthquakes: USGS, the last week within 75 km ----------
export async function fetchQuakes() {
  const d = await get('/quakes.json');
  if (!d || !Array.isArray(d.features)) return null;
  return d.features.filter((f) => f.properties?.type === 'earthquake' && f.properties.mag >= 1 && Date.now() - f.properties.time < 6048e5)
    .map((f) => ({ id: f.id, mag: f.properties.mag, at: f.properties.time, place: String(f.properties.place || '').replace(/, CA$/, ''), lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], km: f.geometry.coordinates[2] }));
}
export const quakeText = (q) => ({ mag: `M ${q.mag.toFixed(1)}`, when: ago(q.at), place: q.place });

// ---------- Giants: today's game at Oracle Park ----------
const HOME = 137, ORACLE = 2395;
export async function fetchGame() {
  if (FORCE === 'giants') return { state: 'Live', cap: 'demo · Rockies 2, Giants 3 · Bot 7th', hr: Math.floor(Date.now() / 20000) };
  const d = sfNow(Date.now()), p = (v) => String(v).padStart(2, '0');
  const day = await get(`/giants/${d.year}-${p(d.month)}-${p(d.day)}.json`);
  if (!day) return undefined;   // no answer: keep what we had
  const games = (day.dates || []).flatMap((x) => x.games || []).filter((g) => g.venue?.id === ORACLE && g.teams?.home?.team?.id === HOME);
  const by = (s) => games.filter((g) => g.status.abstractGameState === s);
  const g = by('Live')[0] || by('Preview')[0] || by('Final').pop();
  if (!g) return null;
  const st = g.status.abstractGameState, them = g.teams.away.team.teamName || g.teams.away.team.name, a = g.teams.away.score ?? 0, h = g.teams.home.score ?? 0;
  const off = /Postponed|Cancelled|Suspended/.exec(g.status.detailedState || ''), l = g.linescore || {};
  const when = new Date(g.gameDate).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
  const cap = off ? `${them}: ${off[0].toLowerCase()}` : st === 'Live' ? `${them} ${a}, Giants ${h}${l.currentInningOrdinal ? ` · ${l.inningState || ''} ${l.currentInningOrdinal}` : ''}`
    : st === 'Final' ? `Final: ${h > a ? `Giants ${h}, ${them} ${a}` : `${them} ${a}, Giants ${h}`}` : `${them}, ${when}`;
  return { state: off ? 'Off' : st, cap, hr: (g.scoringPlays || []).filter((q) => q.result?.event === 'Home Run' && q.about?.halfInning === 'bottom').length };
}

// ---------- the city feed (city.mjs), made up for the previews ----------
export function demoCity(real) {
  const now = Math.round(Date.now() / 1000), P = (d) => ({ at: now, d }), D = { ...real };
  const blob = (la, lo, r, k) => Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * 6.2832, q = r * (0.75 + 0.2 * Math.sin(a * 3 + k) + 0.12 * Math.sin(a * 7 + k * 2)); return [lo + (q * Math.cos(a)) / 88000, la + (q * Math.sin(a)) / 111000]; }).flat();
  if (FORCE === 'fire') D.fire = P([['Demo Fire', 1840, 15, now - 30000, 37.872, -121.935, [blob(37.872, -121.935, 1900, 1)]]]);
  if (FORCE === 'outage') D.out = P([[4210, now + 9000, 0, [-122.4945, 37.7535, -122.4770, 37.7543, -122.4764, 37.7480, -122.4940, 37.7472]], [320, 0, 0, blob(37.7785, -122.4620, 330, 2)]]);
  if (FORCE === 'fair') D.ev = P([['Demo Street Fair', 'market', now - 7200, now + 9000, [[-122.4662, 37.7637, -122.4664, 37.7655], [-122.4662, 37.7637, -122.4651, 37.7638], [-122.4673, 37.7637, -122.4662, 37.7637]]]]);
  if (FORCE === 'games') D.game = P([['chase', 'Warriors', 'in', 'demo · Suns 98, Warriors 104 · 4th', now]]);
  return D;
}

// ---------- weather alerts for the city: the most serious one, in effect or coming ----------
const SEV = { Extreme: 4, Severe: 3, Moderate: 2, Minor: 1 };
export async function fetchAlerts() {
  const d = await get('/wx/alerts.json');
  if (!d || !Array.isArray(d.features)) return undefined;
  const now = Date.now(), seen = new Map();
  for (const { properties: p } of d.features) {
    if (!p || p.status !== 'Actual' || p.messageType === 'Cancel' || Date.parse(p.ends || p.expires) < now) continue;
    const kind = /Warning$/.test(p.event) ? 3 : /Watch$/.test(p.event) ? 2 : /Advisory$/.test(p.event) ? 1 : 0;
    const a = { event: p.event, from: Date.parse(p.onset || p.effective), rank: (SEV[p.severity] || 0) + kind * 10 };
    const o = seen.get(p.event); if (!o || a.from < o.from) seen.set(p.event, a);
  }
  const L = [...seen.values()].sort((a, b) => b.rank - a.rank || a.from - b.from);
  const say = (a) => a.event + (a.from > now ? ` from ${new Date(a.from).toLocaleString('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric' })}` : '');
  return L.map(say);
}

// ---------- air quality: Open-Meteo (Copernicus CAMS), hourly at five places around the bay ----------
const BAND = [[50, 'good'], [100, 'moderate'], [150, 'poor for some'], [200, 'unhealthy'], [300, 'very unhealthy'], [1e9, 'hazardous']];
export async function fetchAir() {
  if (FORCE === 'smoke') return { aqi: 185, label: '185 · unhealthy (demo)' };
  const d = await get('/wx/air.json');
  if (!Array.isArray(d)) return undefined;
  const v = d.map((q) => q.current?.us_aqi).filter((x) => typeof x === 'number');
  if (!v.length) return undefined;
  const city = d[0].current?.us_aqi ?? v[0];
  return { aqi: v.reduce((a, b) => a + b, 0) / v.length, label: `${Math.round(city)} · ${BAND.find((b) => city <= b[0])[1]}` };
}
