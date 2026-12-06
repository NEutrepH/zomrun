"""Icônes de ZomRun : le point bleu du joueur, des zombies rouges qui arrivent par les rues.
Usage : python3 tools/make_icons.py  → public/icons/"""
import math
import os
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'icons')
os.makedirs(OUT, exist_ok=True)
BG = (11, 12, 11, 255)
RED = (255, 45, 45, 255)
BLUE = (47, 140, 255, 255)
STREET = (40, 44, 42, 255)

# rues (angle en degrés, longueur relative) et zombies (rue, position 0..1 depuis le bord)
STREETS = [(-90, 1.0), (-28, 0.95), (18, 1.0), (72, 0.9), (128, 1.0), (172, 0.95), (228, 0.9)]
ZOMBIES = [(0, 0.45), (1, 0.62), (2, 0.38), (4, 0.55), (5, 0.3), (6, 0.66)]


def draw(size: int, safe: float) -> Image.Image:
    s = size * 4  # dessin en grand puis réduction, pour l'anticrénelage
    img = Image.new('RGBA', (s, s), BG)
    d = ImageDraw.Draw(img)
    c = s / 2
    R = s / 2 * safe
    for ang, ln in STREETS:
        a = math.radians(ang)
        d.line([(c, c), (c + math.cos(a) * R * ln, c + math.sin(a) * R * ln)], fill=STREET, width=int(s * 0.035))
    glow = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    g = ImageDraw.Draw(glow)
    zr = s * 0.045
    pts = []
    for si, t in ZOMBIES:
        ang, ln = STREETS[si]
        a = math.radians(ang)
        r = R * ln * (1 - t * 0.75)
        pts.append((c + math.cos(a) * r, c + math.sin(a) * r))
    for x, y in pts:
        g.ellipse([x - zr * 2.4, y - zr * 2.4, x + zr * 2.4, y + zr * 2.4], fill=(255, 30, 30, 120))
    g.ellipse([c - s * 0.16, c - s * 0.16, c + s * 0.16, c + s * 0.16], fill=(47, 140, 255, 110))
    glow = glow.filter(ImageFilter.GaussianBlur(s * 0.03))
    img.alpha_composite(glow)
    d = ImageDraw.Draw(img)
    for x, y in pts:
        d.ellipse([x - zr, y - zr, x + zr, y + zr], fill=RED)
    pr = s * 0.075
    d.ellipse([c - pr - s * 0.022, c - pr - s * 0.022, c + pr + s * 0.022, c + pr + s * 0.022], fill=(255, 255, 255, 255))
    d.ellipse([c - pr, c - pr, c + pr, c + pr], fill=BLUE)
    return img.resize((size, size), Image.LANCZOS)


for name, size, safe in [('icon-192.png', 192, 0.92), ('icon-512.png', 512, 0.92), ('maskable-512.png', 512, 0.72), ('apple-touch-icon.png', 180, 0.86)]:
    im = draw(size, safe)
    if name == 'apple-touch-icon.png':
        im = im.convert('RGB')
    im.save(os.path.join(OUT, name))
    print(name)

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#0b0c0b"/>
<g stroke="#2c302e" stroke-width="2.4" stroke-linecap="round">''' + ''.join(
    f'<line x1="32" y1="32" x2="{32 + math.cos(math.radians(a)) * 28 * l:.1f}" y2="{32 + math.sin(math.radians(a)) * 28 * l:.1f}"/>' for a, l in STREETS
) + '</g>' + ''.join(
    f'<circle cx="{32 + math.cos(math.radians(STREETS[i][0])) * 28 * STREETS[i][1] * (1 - t * 0.75):.1f}" cy="{32 + math.sin(math.radians(STREETS[i][0])) * 28 * STREETS[i][1] * (1 - t * 0.75):.1f}" r="3" fill="#ff2d2d"/>' for i, t in ZOMBIES
) + '<circle cx="32" cy="32" r="6.4" fill="#fff"/><circle cx="32" cy="32" r="5" fill="#2f8cff"/></svg>'
open(os.path.join(OUT, 'icon.svg'), 'w').write(svg)
print('icon.svg')
