#!/bin/sh
# Publishes posts without a deploy. Runs beside nginx: watches the posts repo, and when a push lands, rebuilds the site
# with the new Markdown and swaps it in. The site baked into the image is what serves until then, and whenever a build
# fails or GitHub is away, whatever is already up stays up.
set -u
REPO=git@ssh.github.com:zdiemer/diemer-codes-posts.git
SITE=${SITE:-/site}; EVERY=${EVERY:-30}; cur=""; bad=""
export GIT_SSH_COMMAND="ssh -p 443 -i /run/deploy-key/id -o IdentitiesOnly=yes -o UserKnownHostsFile=/src/known_hosts -o StrictHostKeyChecking=yes -o ConnectTimeout=10"
export ASTRO_TELEMETRY_DISABLED=1
log() { echo "$(date -u +%FT%TZ) posts-sync: $*"; }
cd /src || exit 1

publish() {   # $1 = commit
  out="$SITE/$1"; rm -rf /tmp/posts "$out"
  git clone -q --depth 1 "$REPO" /tmp/posts || return 1
  [ "$(git -C /tmp/posts rev-parse HEAD)" = "$1" ] || return 1   # another push landed in between: next round has it
  rm -rf /tmp/posts/.git content/posts; mkdir -p content; cp -r /tmp/posts content/posts
  npx astro build --outDir "$out" >/tmp/build.log 2>&1 || { tail -n 25 /tmp/build.log; rm -rf "$out"; bad=$1; return 1; }
  # the same essentials the Dockerfile insists on: never swap in half a site, or one with no writing
  if [ ! -s "$out/index.html" ] || [ ! -s "$out/rss.xml" ] || [ ! -s "$out/topo/sfdata.json" ] || [ -z "$(find "$out/writing" -name index.html -size +0c 2>/dev/null | head -1)" ]; then
    log "$1 built an incomplete site; keeping the current one"; rm -rf "$out"; bad=$1; return 1
  fi
  ln -sfn "$1" "$SITE/next" && mv -Tf "$SITE/next" "$SITE/current"
}

mkdir -p "$SITE/data"; n=0
while :; do
  # when each project was last pushed to: every 15 minutes
  if [ $((n % (900 / EVERY))) -eq 0 ]; then node updated.mjs "$SITE/data/updated.json" /run/deploy-key/github-token || { log 'no update times this round'; n=$((900 / EVERY - 10)); }; fi   # refused: again in five minutes
  # bike share docks: every two minutes
  if [ $((n % (120 / EVERY))) -eq 0 ]; then node bikes.mjs "$SITE/data/bikes.json" || true; fi
  # wildlife sightings: every three hours, and not waited for, since it asks one page a second at most
  if [ $((n % (10800 / EVERY))) -eq 0 ]; then node wildlife.mjs "$SITE/data/wildlife.json" & fi
  # power outages, street events, wildfires, games, the space station: every minute (each part keeps its own pace); rain radar every five
  if [ $((n % (60 / EVERY))) -eq 0 ]; then node city.mjs "$SITE/data/city.json" || true; fi
  if [ $((n % (300 / EVERY))) -eq 0 ]; then node radar.mjs "$SITE/data/radar.json" || true; fi
  # freeway speeds, incidents and closures: Caltrans has a new five minutes every five minutes
  if [ $((n % (300 / EVERY))) -eq 0 ]; then node traffic.mjs "$SITE/data/traffic.json" || true; node roads.mjs "$SITE/data/roads.json" || true; fi
  n=$((n + 1))
  sha=$(git ls-remote "$REPO" refs/heads/main 2>/tmp/ls.err | cut -f1)
  if [ -z "$sha" ]; then log "cannot reach the posts repo: $(tail -n1 /tmp/ls.err)"
  elif [ "$sha" != "$cur" ] && [ "$sha" != "$bad" ]; then
    if publish "$sha"; then
      log "now serving posts at $sha"; old=$cur; cur=$sha
      # keep the one just replaced (a page may be mid-load) and the baked copy
      for d in "$SITE"/*/; do b=$(basename "$d"); case "$b" in current|baked|data|"$cur"|"$old") ;; *) rm -rf "${SITE:?}/$b" ;; esac; done
    else log "could not publish $sha"; fi
  fi
  sleep "$EVERY" & wait $!
done
