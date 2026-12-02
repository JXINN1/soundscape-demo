"""Compare app renders (outDir) with the kit's reference images. Prints mean absolute error and PSNR."""
import math, os, sys
from PIL import Image, ImageChops, ImageStat

kit, out = sys.argv[1], sys.argv[2]
pairs = [(f"review/orbs-on-{t}.webp", f"orbs-on-{t}.png") for t in ("day", "night")]
for t in ("day", "night"):
    for ex in (1, 2, 3):
        for f in ("cover-1x1", "card-9x16", "banner-16x9"):
            pairs.append((f"album/{f}-ex{ex}-{t}.webp", f"{f}-ex{ex}-{t}.png"))
worst = 0.0
print(f"{'image':34s} {'size':>11s}  {'MAE':>6s}  {'PSNR':>6s}")
for ref, mine in pairs:
    a = Image.open(os.path.join(kit, ref)).convert("RGB")
    b = Image.open(os.path.join(out, mine)).convert("RGB")
    if a.size != b.size:
        print(f"{mine:34s} size mismatch {a.size} vs {b.size}")
        worst = max(worst, 99)
        continue
    d = ImageChops.difference(a, b)
    mae = sum(ImageStat.Stat(d).mean) / 3
    mse = sum(v for v in ImageStat.Stat(d.point(lambda x: x * x)).mean) / 3
    psnr = 99.0 if mse == 0 else 10 * math.log10(255 * 255 / mse)
    worst = max(worst, mae)
    print(f"{mine:34s} {a.size[0]:>5d}x{a.size[1]:<5d}  {mae:6.2f}  {psnr:6.1f}")
print(f"worst MAE {worst:.2f} (0 = identical, < 2 is visually indistinguishable on these images)")
