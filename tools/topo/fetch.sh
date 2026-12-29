#!/usr/bin/env bash
# Download the raw inputs for public/topo/sfdata.json into the current directory (~150 MB; use scratch space).
# Then: python fetch_tiles.py && python process2.py && cp sfdata2.json <repo>/public/topo/sfdata.json
set -euo pipefail
UA="topo-map-research/0.1"   # Overpass refuses requests with no User-Agent
BBOX='37.69,-122.54,37.85,-122.34'
overpass() {  # overpass <out-file> <query>: retry across mirrors, they 502/429 under load
  for i in 1 2 3 4 5 6; do
    for OV in https://overpass-api.de/api/interpreter https://overpass.private.coffee/api/interpreter; do
      curl -s -m 180 -A "$UA" --data-urlencode "data=$2" "$OV" > "$1" && head -c 1 "$1" | grep -q '{' && return 0
    done; sleep $((i * 10))
  done; echo "overpass failed for $1" >&2; return 1
}
mkdir -p tiles
# DataSF building footprints; hgt_median_m is from the 2010 LiDAR survey
curl -sL -m 600 -o bldg.json "https://data.sfgov.org/resource/ynuv-fyni.json?\$select=shape,hgt_median_m,hgt_maxcm,gnd_min_m&\$limit=250000"
# towers and building parts newer than the LiDAR survey
overpass tall.json '[out:json][timeout:120];(way["building"]["height"~"^([4-9][0-9]|[1-9][0-9][0-9])(\\.[0-9]+)?( m)?$"](37.70,-122.53,37.84,-122.35);way["building:part"]["height"~"^([3-9][0-9]|[1-9][0-9][0-9])(\\.[0-9]+)?( m)?$"](37.70,-122.53,37.84,-122.35);relation["building"]["height"~"^([4-9][0-9]|[1-9][0-9][0-9])"](37.70,-122.53,37.84,-122.35););out geom tags;'
overpass roads.json "[out:json][timeout:150];way[\"highway\"~\"^(motorway|trunk|primary|secondary)\$\"]($BBOX);out geom;"
overpass bridges.json "[out:json][timeout:90];way[\"bridge\"][\"name\"~\"Golden Gate Bridge|Bay Bridge|San Francisco.Oakland\"]($BBOX);out geom tags;"
overpass bridges2.json '[out:json][timeout:90];(way["bridge:name"~"Bay Bridge|Golden Gate"](37.78,-122.50,37.84,-122.34);nwr["man_made"~"tower|bridge|pier"](37.805,-122.485,37.835,-122.47);nwr["man_made"~"tower|bridge"](37.78,-122.40,37.83,-122.34););out geom tags;'
# reference only: landmark positions and ferry routes are baked into src/scripts/topo.js
overpass ferry.json '[out:json][timeout:90];way["route"="ferry"](37.70,-122.53,37.84,-122.35);out geom tags;'
# beyond the terrain tile: shoreline and airport runways for the chart layer (python chart.py coast.json runways.json chart.json)
overpass coast.json '[out:json][timeout:150];way["natural"="coastline"](37.52,-122.56,37.90,-122.12);out geom;'
overpass runways.json '[out:json][timeout:90];(way["aeroway"="runway"](37.59,-122.41,37.64,-122.35);way["aeroway"="runway"](37.69,-122.25,37.74,-122.19););out geom tags;'
# flight routes by callsign (python routes.py standing-data <repo>/public/topo/routes)
git clone -q --depth 1 --filter=blob:none --sparse https://github.com/vradarserver/standing-data.git
git -C standing-data sparse-checkout set routes/schema-01 airports/schema-01
# the rest of the Bay Area (fetch_tiles11.py, overture.py, then region.py: see README.md)
overpass rroads.json '[out:json][timeout:240];way["highway"~"^(motorway|trunk|primary)$"](37.22,-122.80,38.14,-121.72);out geom tags;'
overpass coastR.json '[out:json][timeout:240];way["natural"="coastline"](37.15,-122.90,38.20,-121.60);out geom;'
overpass waterR.json '[out:json][timeout:240];(way["natural"="water"](if:length()>900)(37.22,-122.80,38.14,-121.72);relation["natural"="water"](37.22,-122.80,38.14,-121.72);way["landuse"="salt_pond"](37.22,-122.80,38.14,-121.72););out geom;'
overpass aeroR.json '[out:json][timeout:240];way["aeroway"~"^(taxiway|taxilane|runway|apron|parking_position)$"](37.22,-122.80,38.14,-121.72);out geom;'
overpass farbr.json '[out:json][timeout:60];way["highway"="motorway"]["bridge"]["name"~"^(Carquinez|Benicia-Martinez) Bridge$"](37.22,-122.80,38.14,-121.72);out geom;way["bridge"]["name"="Dumbarton Bridge"]["highway"](37.22,-122.80,38.14,-121.72);out geom;'
overpass cranes.json '[out:json][timeout:60];(node["man_made"="crane"](37.77,-122.36,37.83,-122.27);way["man_made"="pier"](37.8075,-122.4125,37.8125,-122.4075););out geom;'
# rail and ferry lines (python transit.py rtransit.json bart/ transit.json); `out geom` without `tags`, or members are dropped
overpass rtransit.json '[out:json][timeout:240];relation["type"="route"]["route"~"^(subway|light_rail|train|tram|ferry|monorail)$"](37.22,-122.80,38.14,-121.72);out geom;'
mkdir -p bart && curl -sL -m 120 -o bart.zip https://www.bart.gov/dev/schedules/google_transit.zip && unzip -qo bart.zip -d bart
# every street in the region, in 4x4 tiles (python streets.py rstreets streets.gz)
mkdir -p rstreets
for i in 0 1 2 3; do for j in 0 1 2 3; do
  s=$(python3 -c "print(f'{37.22+0.23*$i:.4f},{-122.80+0.27*$j:.4f},{37.22+0.23*($i+1):.4f},{-122.80+0.27*($j+1):.4f}')")
  overpass rstreets/$i$j.json "[out:json][timeout:300];way[\"highway\"~\"^(motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|residential|unclassified|living_street)\$\"]($s);out geom qt;"
done; done
# piers, and today's buildings along the city's shore: what really stands over the water (overwater.py)
overpass piers.json '[out:json][timeout:70];(way["man_made"="pier"](37.70,-122.53,37.84,-122.35);relation["man_made"="pier"](37.70,-122.53,37.84,-122.35););out geom;'
overpass shorebld.json '[out:json][timeout:70];way["natural"="coastline"](37.70,-122.52,37.84,-122.35)->.c;(way(around.c:380)["building"](37.70,-122.52,37.84,-122.35);relation(around.c:380)["building"](37.70,-122.52,37.84,-122.35););out geom;'
# trees (trees.py): canopy heights, a metre to the pixel, and San Francisco's own list of street trees
mkdir -p chm && for q in 023010203 023010212 023010221 023010230; do
  [ -s chm/$q.tif ] || curl -sf -o chm/$q.tif "https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/$q.tif"
done
curl -sLg -o street.csv 'https://data.sfgov.org/resource/tkzw-k3nq.csv?$select=species,latitude,longitude,mapdbh,planttype,siteinfo&$limit=300000'
