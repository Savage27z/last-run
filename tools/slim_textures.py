"""Downscales material textures over 1024 px to 1024 and re-encodes the heavy ones as WebP."""
import glob, os
from PIL import Image

for f in sorted(glob.glob(os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'textures', '*.webp'))):
    im = Image.open(f)
    w, h = im.size
    if max(w, h) > 1024:
        s = 1024 / max(w, h)
        im.resize((round(w * s), round(h * s)), Image.LANCZOS).save(f, 'WEBP', quality=78)
    elif os.path.getsize(f) > 250000:
        im.save(f, 'WEBP', quality=80)
