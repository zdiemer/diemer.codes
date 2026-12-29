# syntax=docker/dockerfile:1

# diemer.codes — Astro static build served by nginx.
#
# Normal shape for this cluster (see selfhosted README): the app repo owns its
# source, chart, and this Dockerfile, and is submodule'd into selfhosted at
# web/diemer-codes. Build context is the repo root.
#
# The posts live in content/posts, a PRIVATE submodule (zdiemer/diemer-codes-posts).
# docker/buildctl only sees the checked-out files, so the submodule must be
# inited in the context before building — build.sh asserts this. No token ever
# enters the image; the Markdown is read at build time and only the rendered
# HTML ships.

# ---------------------------------------------------------------- build stage
FROM node:22-alpine AS build

WORKDIR /src

# Manifests first so source edits don't re-run the install.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY astro.config.mjs tsconfig.json ./
COPY public/ ./public/
COPY src/ ./src/
COPY content/ ./content/

RUN npm run build

# Fail HERE, loudly, rather than in production, silently.
#   index + a writing page      -> the content collection actually found posts
#                                  (an empty submodule builds a site with no
#                                  writing and nothing else complains)
#   fonts                       -> the faces the whole design rides on shipped
#   topo/sfdata.json            -> the map's terrain and buildings (an LFS pointer or
#                                  truncated copy would be a few hundred bytes)
#   rss/sitemap/robots/og       -> the SEO surface is really there
RUN set -eux; \
    test -s dist/index.html; \
    test -s dist/projects/index.html; \
    test -s dist/cv/index.html; \
    test -n "$(find dist/writing -name 'index.html' -size +0c | head -1)"; \
    test -s dist/fonts/Sora-Variable.woff2; \
    test -s dist/fonts/JetBrainsMono-Medium.woff2; \
    test "$(stat -c %s dist/topo/sfdata.json)" -gt 4000000; \
    grep -qr "flights.json" dist/_astro/; \
    test -s dist/topo/chart.json; \
    test "$(stat -c %s dist/topo/region.json)" -gt 900000; \
    test "$(stat -c %s dist/topo/region-bld.gz)" -gt 1500000; \
    grep -qr "boats.json" dist/_astro/; \
    test "$(stat -c %s dist/topo/canopy.gz)" -gt 100000; \
    test "$(ls dist/topo/trees | wc -l)" -gt 300; \
    test "$(stat -c %s dist/topo/transit.json)" -gt 50000; \
    test "$(stat -c %s dist/topo/streets.gz)" -gt 1000000; \
    test -s dist/topo/routes/index.json; \
    test -s dist/topo/routes/UAL.json; \
    test -s dist/rss.xml; \
    test -s dist/sitemap-index.xml; \
    test -s dist/robots.txt; \
    test -s dist/og.png; \
    grep -qr 'Sora-Variable.woff2' dist/index.html dist/_astro/; \
    grep -qr 'topo/sfdata.json' dist/index.html dist/_astro/; \
    grep -q 'og:image' dist/index.html

# ---------------------------------------------------------------- posts stage
# Runs beside nginx (posts-sync.sh): the same source and dependencies, rebuilding when the posts repo changes. Pushed as
# <tag>-posts. It holds no credential; the chart mounts a read-only deploy key.
FROM build AS posts
RUN apk add --no-cache git openssh-client && rm -rf dist content/posts && chown -R node:node /src
COPY posts-sync.sh updated.mjs bikes.mjs wildlife.mjs traffic.mjs roads.mjs city.mjs radar.mjs known_hosts ./
USER 1000
CMD ["/src/posts-sync.sh"]

# -------------------------------------------------------------- runtime stage
# Same base as web/old-diemer-codes and web/kelsey-green: uid 101, binds 8080,
# proven on this cluster under readOnlyRootFilesystem.
FROM nginx/nginx-unprivileged:1.31.9-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY wx-proxy.inc /etc/nginx/conf.d/wx-proxy.inc
# A config nginx refuses would crash-loop the new pods: refuse it here instead.
RUN nginx -t -q

# Root-owned on purpose: nginx runs as 101 and only ever reads.
COPY --from=build /src/dist/ /usr/share/nginx/html/

EXPOSE 8080
