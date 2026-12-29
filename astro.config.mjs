import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const live = process.env.LIVE_ORIGIN;
// a mark of each map file's contents, for its address (src/scripts/data.js)
const dir = new URL('./public/topo/', import.meta.url);
const marks = Object.fromEntries(readdirSync(dir, { withFileTypes: true }).filter((f) => f.isFile())
  .map((f) => [f.name, createHash('sha256').update(readFileSync(new URL(f.name, dir))).digest('hex').slice(0, 8)]));

export default defineConfig({
  site: 'https://zach.diemer.codes',
  trailingSlash: 'never',
  integrations: [sitemap()],
  // `npm run dev` has no nginx in front of it. The aircraft feed is proxied straight to its source; the rest (511 needs a
  // key) come from a running copy of the site: LIVE_ORIGIN=http://localhost:18080 npm run dev, with
  // `kubectl -n web port-forward svc/diemer-codes 18080:80` alongside.
  vite: {
    define: { __TOPO__: JSON.stringify(marks) },
    server: {
      // ships go straight to the source too: AIS positions from Open Waters, which asks callers to say who they are
      proxy: Object.assign({ '/boats.json': {
        target: 'https://ais.openwaters.io',
        changeOrigin: true,
        headers: { 'User-Agent': 'topo-ship-map/1.0 (+https://diemer.codes)' },
        rewrite: () => '/v1/vessels?bbox=37.22,-122.80,38.14,-121.72',
      },
      // the two live numbers in "About"
      '/counts/games.json': { target: 'https://games.diemer.codes', changeOrigin: true, rewrite: () => '/api/counts' },
      // events: the same upstreams nginx.conf names
      '/quakes.json': { target: 'https://earthquake.usgs.gov', changeOrigin: true, rewrite: () => '/fdsnws/event/1/query?format=geojson&latitude=37.77&longitude=-122.35&maxradiuskm=75&minmagnitude=1&limit=300&orderby=time' },
      '/wx/alerts.json': { target: 'https://api.weather.gov', changeOrigin: true, headers: { 'User-Agent': 'topo-weather-map/1.0' }, rewrite: () => '/alerts/active?point=37.77,-122.44' },
      '/wx/air.json': { target: 'https://air-quality-api.open-meteo.com', changeOrigin: true, rewrite: () => '/v1/air-quality?latitude=37.77,37.8,37.45,37.97,37.34&longitude=-122.44,-122.27,-122.16,-122.52,-121.89&current=us_aqi' },
      '/giants': { target: 'https://statsapi.mlb.com', changeOrigin: true, rewrite: (p) => `/api/v1/schedule?sportId=1&teamId=137&date=${p.slice(8, 18)}&hydrate=team,linescore,scoringplays` },
      '/counts/repos.json': { target: 'https://api.github.com', changeOrigin: true, rewrite: () => '/users/zdiemer' },
      }, live
        ? Object.fromEntries(['/flights.json', '/bart.pb', '/transit.pb', '/wx', '/water', '/bikes.json', '/wildlife.json', '/traffic.json', '/roads.json', '/city.json', '/radar.json'].map((p) => [p, live]))
        : {
            '/flights.json': {
              target: 'https://opendata.adsb.fi',
              changeOrigin: true,
              rewrite: () => '/api/v3/lat/37.77/lon/-122.44/dist/20',
            },
          }),
    },
  },
  markdown: {
    shikiConfig: {
      // amber-friendly code theme; overridden further in prose CSS
      theme: 'vitesse-black',
    },
  },
});
