import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

const live = process.env.LIVE_ORIGIN;

export default defineConfig({
  site: 'https://diemer.codes',
  trailingSlash: 'never',
  integrations: [sitemap()],
  // `npm run dev` has no nginx in front of it. The aircraft feed is proxied straight to its source; the rest (511 needs a
  // key) come from a running copy of the site: LIVE_ORIGIN=http://localhost:18080 npm run dev, with
  // `kubectl -n web port-forward svc/diemer-codes 18080:80` alongside.
  vite: {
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
      '/counts/repos.json': { target: 'https://api.github.com', changeOrigin: true, rewrite: () => '/users/zdiemer' },
      }, live
        ? Object.fromEntries(['/flights.json', '/bart.pb', '/transit.pb', '/wx', '/water'].map((p) => [p, live]))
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
