"""Derive Calm (lavender blue) orb colour layers from the kit's Sad layers by an OKLCh transform.
Per depth d: hue rotated by a common angle; lightness shifted and chroma scaled so that T(core_sad_d) == target_d."""
import json, sys, numpy as np
from PIL import Image
ROOT = sys.argv[1]
P = json.load(open(f"{ROOT}/src/lib/mood/palette.json"))
TARGET = {"1": "#C3C5E6", "2": "#A6A9DA", "3": "#8A8ECD", "4": "#6E72B8"}

def srgb_to_lin(c):
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def lin_to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055) * 255.0
def rgb_to_oklab(rgb):
    r, g, b = [srgb_to_lin(rgb[..., i]) for i in range(3)]
    l = 0.4122214708*r + 0.5363325363*g + 0.0514459929*b
    m = 0.2119034982*r + 0.6806995451*g + 0.1073969566*b
    s = 0.0883024619*r + 0.2817188376*g + 0.6299787005*b
    l, m, s = np.cbrt(l), np.cbrt(m), np.cbrt(s)
    return np.stack([0.2104542553*l + 0.7936177850*m - 0.0040720468*s,
                     1.9779984951*l - 2.4285922050*m + 0.4505937099*s,
                     0.0259040371*l + 0.7827717662*m - 0.8086757660*s], -1)
def oklab_to_rgb(lab):
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    l = (L + 0.3963377774*a + 0.2158037573*b) ** 3
    m = (L - 0.1055613458*a - 0.0638541728*b) ** 3
    s = (L - 0.0894841775*a - 1.2914855480*b) ** 3
    r = 4.0767416621*l - 3.3077115913*m + 0.2309699292*s
    g = -1.2684380046*l + 2.6097574011*m - 0.3413193965*s
    bb = -0.0041960863*l - 0.7034186147*m + 1.7076147010*s
    return np.stack([lin_to_srgb(r), lin_to_srgb(g), lin_to_srgb(bb)], -1)
def hexrgb(h): return np.array([int(h[i:i+2], 16) for i in (1, 3, 5)], float)
def lch(hx):
    L, a, b = rgb_to_oklab(hexrgb(hx)[None])[0]
    return L, np.hypot(a, b), np.arctan2(b, a)
def tohex(rgb): return "#" + "".join(f"{int(round(v)):02X}" for v in np.clip(rgb, 0, 255))

params = {}
for d in "1234":
    Ls, Cs, hs = lch(P["emotions"]["sad"]["depths"][d]["core"])
    Lt, Ct, ht = lch(TARGET[d])
    params[d] = (Lt - Ls, Ct / Cs, ht - hs)

def transform(rgb, d):
    dL, k, dh = params[d]
    lab = rgb_to_oklab(rgb)
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    C, h = np.hypot(a, b), np.arctan2(b, a)
    L2, C2, h2 = np.clip(L + dL, 0, 1), C * k, h + dh
    return oklab_to_rgb(np.stack([L2, C2 * np.cos(h2), C2 * np.sin(h2)], -1))

calm = {"label": "Calm", "figmaBase": "calm-1 (dev-derived, pending designer review)", "depths": {}}
for d in "1234":
    sd = P["emotions"]["sad"]["depths"][d]
    stops = [{"pos": s["pos"], "hex": tohex(transform(hexrgb(s["hex"])[None], d)[0])} for s in sd["stops"]]
    calm["depths"][d] = {"core": TARGET[d], "stops": stops, "file": f"orbs/calm-{d}.png"}
    for tier in ("2048", "1024", "512", "256"):
        im = np.array(Image.open(f"{ROOT}/public/mood/orbs/{tier}/sad-{d}.png").convert("RGBA")).astype(float)
        out = im.copy()
        out[..., :3] = transform(im[..., :3], d)
        Image.fromarray(np.round(out).astype(np.uint8), "RGBA").save(f"{ROOT}/public/mood/orbs/{tier}/calm-{d}.png", optimize=True)
json.dump({"calm": calm}, open(f"{ROOT}/src/lib/mood/palette.calm.json", "w"), indent=2)
print(json.dumps(calm, indent=1))
