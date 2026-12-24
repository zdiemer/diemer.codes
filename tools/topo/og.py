"""Render public/og.png (1200x630): contour lines of the real San Francisco DEM from public/topo/sfdata.json.

    python tools/topo/og.py public/topo/sfdata.json public/og.png FONT.ttf|.woff2
Needs numpy + pillow (with FreeType). Lines are every 20 m on land and every 5 m of depth in the bay."""
import base64, gzip, json, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

src, dst, font = sys.argv[1:4]
D = json.load(open(src)); M = D['meta']
a = np.frombuffer(gzip.decompress(base64.b64decode(D['dem'])), np.uint8); n = len(a) // 2
H = (a[:n].astype(np.uint16) | (a[n:].astype(np.uint16) << 8)).view(np.int16).reshape(M['nz'], M['nx']) / 10.0

W, Hh, S = 1200, 630, 3                        # supersample, then downscale for smooth lines
# frame: the city's middle, a little north so the Golden Gate and the bay both show
z0 = int(M['nz'] * 0.10); rows = int(M['nz'] * 0.80); cols = int(rows * W / Hh); x0 = max(0, (M['nx'] - cols) // 2 + 40)
G = H[z0:z0 + rows, x0:x0 + cols]
img = Image.fromarray(G.astype(np.float32)).resize((W * S, Hh * S), Image.BICUBIC)
g = np.asarray(img)
land = np.where(g > 0, np.floor(g / 20), 0); sea = np.where(g <= 0, np.floor(g / 5), 0)
edge = lambda b: (np.diff(b, axis=0, prepend=b[:1]) != 0) | (np.diff(b, axis=1, prepend=b[:, :1]) != 0)
el, es = edge(land), edge(sea)
shore = edge((g > 0).astype(np.int8))

rgb = np.zeros((Hh * S, W * S, 3), np.float32)
rgb[:] = (14, 58, 68)                                         # --bg
rgb[g <= 0] = (10, 43, 51)                                    # --deep for water
def ink(mask, col, a):
    m = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))) / 255.0 * a
    for c in range(3): rgb[..., c] = rgb[..., c] * (1 - m) + col[c] * m
ink(es, (156, 199, 198), 0.22); ink(el, (156, 199, 198), 0.55); ink(shore, (242, 251, 250), 0.9)
out = Image.fromarray(rgb.clip(0, 255).astype(np.uint8)).resize((W, Hh), Image.LANCZOS)

# left scrim + type, as on the site
sc = np.asarray(out).astype(np.float32); ramp = np.clip(1 - np.arange(W) / (W * 0.55), 0, 1)[None, :, None] * 0.85
sc = sc * (1 - ramp) + np.array([10, 43, 51]) * ramp
out = Image.fromarray(sc.astype(np.uint8)); d = ImageDraw.Draw(out)
big = ImageFont.truetype(font, 92); big.set_variation_by_axes([800])
small = ImageFont.truetype(font, 30); small.set_variation_by_axes([400])
d.text((72, 210), 'diemer', font=big, fill=(242, 251, 250)); w = d.textlength('diemer', font=big)
d.text((72 + w, 210), '.', font=big, fill=(255, 107, 74)); d.text((72 + w + d.textlength('.', font=big), 210), 'codes', font=big, fill=(242, 251, 250))
d.text((76, 330), 'Software engineer. Recreational sysadmin.', font=small, fill=(156, 199, 198))
d.ellipse((76, 420, 100, 444), outline=(255, 107, 74), width=4)
d.text((114, 418), '37.7700° N · 122.4400° W', font=small, fill=(255, 107, 74))
out.save(dst, optimize=True)
