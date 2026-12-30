"""The sales page's photos (send-22): the two originals in gfx/sales-v3/ as responsive WebP and AVIF.

    python tools/sales/make_images.py

Never enlarged: 1280 wide at most (the originals' own size).
"""

import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'apps', 'web', 'public', 'marketing')

for src, name, widths in [('hero-young-couple-lookout.png', 'sales-hero', (640, 960, 1280)), ('stationery-flowers-strip.png', 'sales-stationery', (640, 960, 1280))]:
    im = Image.open(os.path.join(ROOT, 'gfx', 'sales-v3', src)).convert('RGB')
    for w in widths:
        if w > im.width:
            continue
        r = im if w == im.width else im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
        r.save(os.path.join(OUT, f'{name}-{w}.webp'), 'WEBP', quality=80, method=6)
        r.save(os.path.join(OUT, f'{name}-{w}.avif'), 'AVIF', quality=55)
    if name != 'sales-hero':
        print(name, im.size)
        continue
    # The phone's hero: the couple's side (they stand on the right), 720 tall, as the original's own pixels.
    crop = im.crop((im.width - 520, 0, im.width - 130, im.height))  # 390 x 720
    for s in (1,):
        crop.save(os.path.join(OUT, f'{name}-phone-390.webp'), 'WEBP', quality=80, method=6)
        crop.save(os.path.join(OUT, f'{name}-phone-390.avif'), 'AVIF', quality=55)
    print(name, im.size)
