import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://diemer.codes',
  trailingSlash: 'never',
  integrations: [sitemap()],
  // `npm run dev` has no nginx in front of it: proxy the live-aircraft feed the same way (nginx.conf does it in production)
  vite: {
    server: {
      proxy: {
        '/flights.json': {
          target: 'https://opendata.adsb.fi',
          changeOrigin: true,
          rewrite: () => '/api/v3/lat/37.77/lon/-122.44/dist/12',
        },
      },
    },
  },
  markdown: {
    shikiConfig: {
      // amber-friendly code theme; overridden further in prose CSS
      theme: 'vitesse-black',
    },
  },
});
