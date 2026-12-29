"""Build public/topo/wiki.json and public/topo/wiki/*.webp: what the landmark cards on the map say.

    uv run --no-project --with pillow --with requests tools/topo/wiki.py public/topo

The start of each landmark's English Wikipedia article (CC BY-SA 4.0) and its lead picture from Wikimedia Commons, shrunk, with its
author and licence, which the card has to show. Served from the site itself, so visitors' browsers never contact Wikipedia.
Keys are the landmark names in src/scripts/topo.js. Pictures without a free licence are left out."""
import html, io, json, os, re, sys, time
import requests
from PIL import Image

out = sys.argv[1]
T = {n: n for n in ['Golden Gate Bridge', 'Sutro Tower', 'Salesforce Tower', 'Transamerica Pyramid', 'Coit Tower', 'Yerba Buena Island', 'Fort Point',
    'Palace of Fine Arts', 'Oracle Park', 'Chase Center', 'Golden Gate Park', 'Lake Merced', 'San Francisco Bay', 'Pacific Ocean', 'Pier 39', 'Mount Tamalpais', 'Mount Diablo',
    'San Bruno Mountain', 'Montara Mountain', 'Mission Peak', 'Windy Hill', 'Point Bonita Lighthouse', 'Marin County Civic Center',
    'Hoover Tower', 'Apple Park', 'Googleplex', 'SAP Center', 'Cow Palace', 'Muir Woods', 'Lake Merritt', 'San Pablo Bay', 'Suisun Bay', 'USS Hornet',
    'Port of Oakland', 'Oakland City Hall', 'Dumbarton Bridge', 'Ring Mountain', 'Vollmer Peak', 'Grizzly Peak']}
T.update({'Twin Peaks': 'Twin Peaks (San Francisco)', 'Ferry Building': 'San Francisco Ferry Building', 'Bay Bridge': 'San Francisco–Oakland Bay Bridge',
    'Alcatraz': 'Alcatraz Island', 'Treasure Island': 'Treasure Island, San Francisco', 'Mount Davidson': 'Mount Davidson (California)', 'Hawk Hill': 'Hawk Hill (California)',
    'Fort Point': 'Fort Point, San Francisco', 'City Hall': 'San Francisco City Hall', 'Presidio': 'Presidio of San Francisco', 'Ocean Beach': 'Ocean Beach, San Francisco',
    'Lands End': 'Lands End (San Francisco)', 'SFO': 'San Francisco International Airport', 'OAK': 'Oakland International Airport',
    'Richmond–San Rafael Bridge': 'Richmond–San Rafael Bridge', 'San Mateo Bridge': 'San Mateo–Hayward Bridge', 'Angel Island': 'Angel Island (California)',
    'Mission Peak': 'Mission Peak', 'Grizzly Peak': 'Grizzly Peak (Berkeley Hills)', 'Round Top': 'Sibley Volcanic Regional Preserve', 'Las Trampas Peak': 'Las Trampas Regional Wilderness',
    'Black Mountain': 'Black Mountain (near Los Altos, California)', 'Windy Hill': 'Windy Hill Open Space Preserve', 'Big Rock Ridge': 'Big Rock Ridge',
    'San Pedro Mountain': 'San Pedro Mountain (Marin County, California)', 'Barnabe Mountain': 'Barnabe Mountain', 'San Quentin': 'San Quentin Rehabilitation Center',
    'The Campanile': 'Sather Tower', 'Claremont Hotel': 'Claremont Resort', 'Oakland Temple': 'Oakland California Temple', 'Oakland Coliseum': 'Oakland Coliseum',
    'USS Hornet': 'USS Hornet (CV-12)', 'Hangar One': 'Hangar One (Mountain View, California)', 'Levi’s Stadium': "Levi's Stadium", 'SAP Center': 'SAP Center',
    'Taco Bell Cantina': 'Pacifica State Beach', 'Al Zampa Bridge': 'Carquinez Bridge', 'Benicia–Martinez Bridge': 'Benicia–Martinez Bridge', 'Muir Woods': 'Muir Woods National Monument',
    'Dumbarton Bridge': 'Dumbarton Bridge (California)', 'Ring Mountain': 'Ring Mountain (California)',
    'Hunters Point Crane': 'Hunters Point Naval Shipyard'})
LOCAL = {'Lombard Street': 'Lombard Street (San Francisco)', 'Mavericks': 'Mavericks Beach', 'Doggie Diner head': 'Doggie Diner', 'Sign Hill': 'South San Francisco hillside sign',
    'Karl the Fog': 'San Francisco fog', 'The wild parrots': 'The Wild Parrots of Telegraph Hill', 'McCovey Cove': 'McCovey Cove', 'McLaren Park': 'John McLaren Park',
    'Dutch Windmill': 'Golden Gate Park windmills', 'Murphy Windmill': 'Murphy Windmill', 'Portals of the Past': 'Portals of the Past', 'Conservatory of Flowers': 'Conservatory of Flowers',
    'de Young Museum': 'De Young Museum', 'Academy of Sciences': 'California Academy of Sciences', 'Japanese Tea Garden': 'Japanese Tea Garden (San Francisco)', 'Temple of Music': 'Spreckels Temple of Music',
    'Beach Chalet': 'Beach Chalet', 'Kezar Stadium': 'Kezar Stadium', 'Hippie Hill': 'Hippie Hill', 'Botanical Garden': 'San Francisco Botanical Garden', 'McLaren Lodge': 'McLaren Lodge'}
T.update(LOCAL)
T.update({n: f'{n}, California' for n in ['Oakland', 'Berkeley', 'San Jose', 'Richmond', 'Alameda', 'Hayward', 'Fremont', 'Walnut Creek', 'Concord', 'Vallejo', 'San Rafael',
    'Sausalito', 'Tiburon', 'Mill Valley', 'Novato', 'Palo Alto', 'Redwood City', 'San Mateo', 'Mountain View', 'Sunnyvale', 'Half Moon Bay', 'Pacifica', 'San Leandro',
    'Livermore', 'Martinez', 'Stinson Beach']})
s = requests.Session(); s.headers['User-Agent'] = 'topo-map-build/1.0 (offline data script)'
def get(url, **kw):
    for k in range(5):
        r = s.get(url, timeout=30, **kw)
        if r.status_code == 429 or r.status_code >= 500: time.sleep(int(r.headers.get('retry-after') or 2 ** k)); continue
        r.raise_for_status(); return r
    raise SystemExit(f'gave up on {url}')
def api(host, **p): return get(f'https://{host}/w/api.php', params={'action': 'query', 'format': 'json', 'formatversion': 2, **p}).json()['query']
chunks = lambda l, n: [l[i:i + n] for i in range(0, len(l), n)]

def unbracket(t):   # drop brackets that are empty or hold only how the name is said
    o, k = '', 0
    while k < len(t):
        if t[k] != '(': o += t[k]; k += 1; continue
        d, e = 1, k + 1
        while e < len(t) and d: d += (t[e] == '(') - (t[e] == ')'); e += 1
        g = t[k + 1:e - 1]
        if re.search('[ˈˌəɛɪʊʃʒʎⓘ]|Spanish|pronounced', g) or not re.search(r'\w', g): o = o.rstrip()
        else: o += t[k:e]
        k = e
    return o

def trim(t):   # whole sentences, about 340 characters
    p = t.split('\n')[0]; t = unbracket((p if len(p) > 150 else t).replace('\n', ' '))
    t = re.sub(r'\(KOYT;\s*', '(', re.sub(r'\(soo-SOON\);\s*', '(', t))
    t = re.sub(r'\s+', ' ', t).replace(' ,', ',').replace('( ', '(').strip(); o = ''
    for q in re.split(r'(?<=[.!?])(?<!St\.)(?<!Mt\.)(?<!U\.S\.)(?<!Dr\.)(?<!Jr\.)(?<!No\.)(?<!\b[A-Z]\.)\s+(?=[A-Z0-9“"])', t):
        if o and len(o) + len(q) > 340: break
        o = (o + ' ' + q).strip()
    return o

P = {}
for c in chunks(sorted(set(T.values())), 20):
    q = api('en.wikipedia.org', prop='extracts|pageimages|info|pageprops', titles='|'.join(c), redirects=1, exintro=1, explaintext=1, exlimit=20, piprop='name', pilimit=50, inprop='url')
    back = {}
    for r in q.get('normalized', []) + q.get('redirects', []): back[r['from']] = r['to']
    by = {p['title']: p for p in q['pages']}
    for t in c:
        u = t
        while u in back: u = back[u]
        P[t] = by.get(u, {'missing': True})
files = sorted({'File:' + p['pageimage'] for p in P.values() if p.get('pageimage')}); I = {}
for c in chunks(files, 40):
    q = api('commons.wikimedia.org', prop='imageinfo', titles='|'.join(c), iiprop='url|extmetadata', iiurlwidth=640, iiextmetadatafilter='Artist|LicenseShortName|LicenseUrl')
    back = {r['to']: r['from'] for r in q.get('normalized', [])}
    for p in q['pages']:
        if p.get('imageinfo'): I[back.get(p['title'], p['title'])] = p['imageinfo'][0]
os.makedirs(f'{out}/wiki', exist_ok=True); W = {}; keep = set()
for n, t in T.items():
    p = P[t]
    if p.get('missing') or 'disambiguation' in p.get('pageprops', {}): print('NO ARTICLE', n, '->', t); continue
    w = {'n': p['title'], 't': trim(p['extract']), 'u': p['fullurl']}
    i = I.get('File:' + (p.get('pageimage') or ''))
    if i:
        m = {k: re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', v['value']))).strip() for k, v in i['extmetadata'].items()}
        lic, who = m.get('LicenseShortName', ''), m.get('Artist', '')
        if re.match(r'CC|Public domain|PD|No restrictions|FAL|Attribution', lic) and 'logo' not in p['pageimage'].lower() and not p['pageimage'].endswith('.svg'):
            f = re.sub(r'[^a-z0-9]+', '-', n.lower()).strip('-') + '.webp'
            im = Image.open(io.BytesIO(get(i['thumburl']).content)).convert('RGB'); a = 16 / 9; W0, H0 = im.size
            if W0 / H0 > a: d = (W0 - H0 * a) / 2; im = im.crop((int(d), 0, int(W0 - d), H0))
            else: h = W0 / a; y = (H0 - h) * .35; im = im.crop((0, int(y), W0, int(y + h)))
            im.resize((520, 292), Image.LANCZOS).save(f'{out}/wiki/{f}', quality=72, method=6); keep.add(f)
            w.update(i=f, by=(who[:60] or 'unknown author'), l=lic, s=i['descriptionurl']); time.sleep(.3)
    W[n] = w
for f in os.listdir(f'{out}/wiki'):
    if f not in keep: os.remove(f'{out}/wiki/{f}')
json.dump(W, open(f'{out}/wiki.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(W), 'cards,', len(keep), 'pictures')
