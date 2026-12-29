# Topo map data

`public/topo/sfdata.json` (~4.5 MB) is everything the home-page map draws, prebuilt so the site build stays offline
and fast. Regenerate it only when the sources change.

| Layer | Source |
| --- | --- |
| Elevation, bay bathymetry | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Terrarium z14: USGS 3DEP, NOAA) |
| ~165k buildings | [DataSF building footprints](https://data.sfgov.org/d/ynuv-fyni) with 2010 LiDAR heights |
| Towers newer than 2010, bridges, roads | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors via Overpass |
| Shoreline + SFO/OAK runways past the tile (`chart.json`, `chart.py`) | © OpenStreetMap contributors via Overpass |
| Rail + ferry lines, BART platforms/track/patterns (`transit.json`, `transit.py`) | © OpenStreetMap contributors; BART GTFS |
| Every transit route's path and ends, per direction (`lines.json`, `busroutes.py`) | © OpenStreetMap contributors via Overpass |
| Live: BART trains (`/bart.pb`, keyless) and other agencies' vehicles (`/transit.pb`, needs `transit.key511`) | BART GTFS-realtime; 511.org open data |
| Every street, motorway to residential, city and region (`streets.gz`, `streets.py`) | © OpenStreetMap contributors |
| Alcatraz (federal land, not in DataSF), Treasure Island's new towers, the Bay Bridge east-span decks, the Richmond–San Rafael and San Mateo bridge lines (`islands.json`, `islands.py`) | © OpenStreetMap contributors via Overpass |
| Rest of the Bay Area (`region.json`, `region.py`): 120 m terrain + bathymetry with OSM's shoreline and ponds; every airfield's runways, taxiways and stands | Terrarium z11 (`fetch_tiles11.py`); © OpenStreetMap contributors |
| ~240k buildings outside the city, 8 m or taller or 350 m² and up (`region-bld.gz`, `region.py`) | [Overture Maps](https://overturemaps.org) buildings (`overture.py`): OpenStreetMap, Microsoft, Esri Community Maps |
| What stands over the water in the city: piers, and which surveyed footprints are gone (added to `islands.json` by `overwater.py`) | © OpenStreetMap contributors via Overpass |
| Landmark panels (`wiki.json`, `wiki/`, `wiki.py`) | Wikipedia, CC BY-SA 4.0; photos from Wikimedia Commons, each with its own licence |
| Oakland's port cranes, Pier 39's deck and docks, the Dumbarton, Carquinez and Benicia bridge lines (added to `islands.json` by `extras.py`) | © OpenStreetMap contributors via Overpass |
| Trees: how wooded each 50 m is (`canopy.gz`), and the trees themselves in 4 km tiles fetched as the camera nears them (`trees/`, `trees.py`) | [Canopy height map](https://registry.opendata.aws/dataforgood-fb-forests/), Meta and World Resources Institute, CC BY 4.0, imagery © 2016 Maxar; the city's own from DataSF's [Street Tree List](https://data.sfgov.org/d/tkzw-k3nq) |
| Live: wildlife sightings (`/wildlife.json`, `wildlife.mjs`, every three hours); photos load from iNaturalist's open data bucket | [iNaturalist](https://www.inaturalist.org), each photo CC0, CC BY or CC BY-NC |
| Chase Center, newer than the survey (added to `sfdata.json` by `arena.py`) | © OpenStreetMap contributors |
| About 425 larger buildings the city's survey lacks (in `sfdata.json`; `later.py`, run last), and the de Young's outline and tower (`locals.json`) | © OpenStreetMap contributors |
| Lombard Street's crooked block, its flower beds and steps, the bison paddock and a few outlines (`locals.json`, `locals.py`; drawn by `src/scripts/locals.js`) | © OpenStreetMap contributors; Sign Hill's letters measured from USGS aerial photographs |
| Stars to magnitude 3.9 (`stars.json`: right ascension × 10, declination × 10, (magnitude + 2) × 10) | [d3-celestial](https://github.com/ofrohn/d3-celestial), BSD |
| Live: rain radar (`/radar.json`, `radar.mjs`, every five minutes) | NOAA/NCEP `conus_bref_qcd` |
| Live: `/city.json` (`city.mjs`, every minute, each part at its own pace): power outages, street events, wildfires, Chase Center and Levi's games, the space station's orbit | Cal OES; DataSF `8x25-yybr`; NIFC WFIGS; ESPN's scoreboard (undocumented, so it may change); wheretheiss.at |
| Live ships (not stored; nginx proxies `/boats.json`) | [Open Waters AIS](https://openwaters.io/ais/), with AISHub: credit on the map, no passing on of the raw data. AIS-catcher's `ships.json` works in its place |
| Flight routes by callsign, one file per airline, Americas + Pacific rim (`routes/`, `routes.py`) | [Virtual Radar Server standing data](https://github.com/vradarserver/standing-data) (CC0, crowd-sourced) |
| Live aircraft (not stored; nginx proxies `/flights.json`) | [adsb.fi](https://adsb.fi) open data, personal non-commercial use |

Grid: 24 m cells, 661 × 648, local metres around 37.77 N, 122.44 W (x east, z south). Buildings are packed as
per-vertex int16 deltas split into byte planes, then gzip + base64; the browser undoes it with `DecompressionStream`.

## Rebuild

```sh
cd "$WORKSPACE_SCRATCH" && mkdir -p sfmap && cd sfmap
python3 -m venv venv && ./venv/bin/pip install numpy pillow shapely
<repo>/tools/topo/fetch.sh
cp <repo>/tools/topo/*.py . && ./venv/bin/python fetch_tiles.py && ./venv/bin/python process2.py
cp sfdata2.json <repo>/public/topo/sfdata.json
# islands.py's Overpass queries are in its docstring; rerun it after sfdata.json changes (it names DataSF indices)
python3 <repo>/tools/topo/islands.py alcatraz.json baybridge.json ti.json <repo>/public/topo/sfdata.json far.json > <repo>/public/topo/islands.json
python3 <repo>/tools/topo/extras.py . <repo>/public/topo/islands.json    # after islands.py: cranes, Pier 39, three more bridges
python3 <repo>/tools/topo/overwater.py . <repo>/public/topo                   # after extras.py and sfdata.json: piers and ghosts
# beyond the city (the queries are in fetch.sh): DuckDB reads Overture's files straight from S3, about a minute
uv run --with duckdb python <repo>/tools/topo/overture.py ov.db
uv run --with duckdb,shapely,numpy,scipy,pillow python <repo>/tools/topo/region.py tiles11 ov.db coastR.json waterR.json aeroR.json <repo>/public/topo/region.json <repo>/public/topo/region-bld.gz
# trees: 1.2 GB of canopy heights in, about ten minutes on four cores; after sfdata.json, region.json and region-bld.gz, whose buildings it keeps clear of
uv run --no-project --with rasterio,numpy,shapely <repo>/tools/topo/trees.py . <repo>/public/topo
# transit routes: relation[type=route][route~"^(bus|trolleybus|light_rail|tram|train|ferry)$"](37.22,-122.80,38.14,-121.72);out geom;
./venv/bin/python <repo>/tools/topo/busroutes.py routes.json <repo>/public/topo/lines.json
./venv/bin/python <repo>/tools/topo/og.py <repo>/public/topo/sfdata.json <repo>/public/og.png Sora.ttf
```

`process2.py` reuses the DEM half of `process.py`. The landmark models (Salesforce, Sutro, Transamerica, Coit, Ferry
Building, the Golden Gate and Bay Bridge towers, cables and decks) are not in the data: OSM's parts render badly, so `src/scripts/topo.js` builds them from
published dimensions and drops the OSM/LiDAR geometry they replace.
