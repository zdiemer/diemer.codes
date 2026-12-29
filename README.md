# diemer.codes

Personal site and blog. Topo edition: the home page flies over a 3D contour
map of San Francisco as you scroll (real terrain, bathymetry and ~165k LiDAR
building heights), under the city's real sun and weather. Set in Sora and JetBrains Mono.

## Layout

- `src/` — the site (Astro 5). The only client JS is the home-page map,
  `src/scripts/topo.js`: hand-written WebGL2, plus earcut for roof polygons.
  Each `<section>` in `src/pages/index.astro` is a waypoint; its camera lives
  in the `SHOT` table in that script, so add or reorder both together.
  `src/scripts/ocean.js` makes the water: an FFT wave simulation, uploaded as slope textures.
- `src/assets/me.jpg` — the photo in "Say hi" (or `.png`/`.webp`). Without one the section simply has none.
- `public/topo/sfdata.json` — the map's terrain and buildings, prebuilt by
  `tools/topo/` (see its README for sources and how to rebuild)
- `content/posts/` — **private submodule** (`zdiemer/diemer-codes-posts`);
  every non-underscore `*.md` there becomes a post at `/writing/<slug>`
- `public/fonts/` — Sora (variable) and JetBrains Mono 500, self-hosted woff2 (OFL)

## Develop

```sh
git clone --recurse-submodules git@github.com:zdiemer/diemer.codes.git
npm install
npm run dev
```

For live transit, weather and tides in dev, borrow a running copy's feeds:
`kubectl -n web port-forward svc/diemer-codes 18080:80`, then `LIVE_ORIGIN=http://localhost:18080 npm run dev`.

The posts submodule is private; cloning it needs a GitHub identity with
access (CI needs a token with `repo` read on `zdiemer/diemer-codes-posts`).

## Publish a post

Write in the posts repo, push, then bump the submodule here:

```sh
git -C content/posts pull origin main
git add content/posts && git commit -m "posts: bump content" && git push
```
