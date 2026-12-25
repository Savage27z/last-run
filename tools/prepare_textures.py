"""Turns the Rocketbox TGA maps into the colour, normal and roughness images the GLBs embed."""
import os, sys
from PIL import Image, ImageChops, ImageOps

ART = sys.argv[1]
CAST = {
    'gambler': ('Male_Adult_03', 'm004'),
    'widow': ('Business_Female_03', 'f016'),
    'kid': ('Male_Adult_20', 'm027'),
    'player': ('Business_Male_01', 'm005'),
}

def mourning(img):
    """Dyes the brown suit black and leaves the skin alone."""
    r, g, b = img.split()
    skin = r.point(lambda v: 0 if v < 168 else 255 if v > 196 else int((v - 168) * 255 / 28))
    w, h = img.size
    hands = Image.new('L', img.size, 0)
    for box in [(0, 0, .32, .30), (.68, 0, 1, .30), (0, .70, .36, 1), (.64, .70, 1, 1), (.42, .42, .58, .62)]:
        hands.paste(255, tuple(int(v * s) for v, s in zip(box, (w, h, w, h))))
    keep = ImageChops.multiply(skin, hands)
    grey = ImageOps.grayscale(img).point(lambda v: int(v * .2 + 3))
    dyed = Image.merge('RGB', (grey, grey, grey.point(lambda v: int(v * 1.08))))
    return Image.composite(img, dyed, keep)

for role, (folder, prefix) in CAST.items():
    src = f'{ART}/rb/{folder}/{prefix}_'
    out = f'{ART}/tex/{role}'
    os.makedirs(out, exist_ok=True)
    for part in ('head', 'body'):
        color = Image.open(src + part + '_color.tga').convert('RGB')
        if role == 'widow' and part == 'body':
            color = mourning(color)
        size = 2048 if part == 'head' or role == 'player' else 1024
        color.resize((size, size), Image.LANCZOS).save(f'{out}/{part}_color.png')
        r, g, b = Image.open(src + part + '_normal.tga').convert('RGB').split()
        Image.merge('RGB', (r, g, b)).resize((1024, 1024), Image.LANCZOS).save(f'{out}/{part}_normal.png')
        spec = Image.open(src + part + '_specular.tga').convert('L').resize((1024, 1024), Image.LANCZOS)
        base, gain = (178, .95) if part == 'head' else (225, .8)
        rough = spec.point(lambda v: max(70, int(base - v * gain)))
        zero = Image.new('L', rough.size, 0)
        Image.merge('RGB', (Image.new('L', rough.size, 255), rough, zero)).save(f'{out}/{part}_rough.png')
    if os.path.exists(src + 'opacity_color.tga'):
        Image.open(src + 'opacity_color.tga').convert('RGBA').resize((1024, 1024), Image.LANCZOS).save(f'{out}/opacity_color.png')
