"""Pictures for the screenshot demo (scripts/demo): avatars and photos drawn
with PIL, so the screenshots show no real people or other people's art.
Usage: python3 gen-images.py <out-dir>"""
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
random.seed(21)


def gradient(w, h, top, bottom):
    im = Image.new('RGB', (w, h))
    d = ImageDraw.Draw(im)
    for y in range(h):
        t = y / (h - 1)
        d.line([(0, y), (w, y)], fill=tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    return im


def font(size):
    for f in ('/usr/share/fonts/google-noto-vf/NotoSans[wght].ttf', '/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf'):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default()


# Avatars: a soft gradient, a simple face-like shape or symbol, an initial.
PEOPLE = {
    'mika': ((255, 140, 90), (160, 60, 200), 'M'),
    'lena': ((90, 200, 170), (30, 90, 140), 'L'),
    'kenji': ((70, 90, 160), (20, 20, 60), 'K'),
    'sofia': ((250, 200, 120), (190, 90, 60), 'S'),
    'noah': ((120, 200, 90), (30, 100, 60), 'N'),
    'aiko': ((255, 120, 170), (120, 60, 200), 'A'),
    'tomas': ((90, 170, 255), (30, 60, 160), 'T'),
    'ruth': ((200, 160, 255), (90, 50, 150), 'R'),
    'basti': ((255, 210, 60), (230, 120, 30), 'B'),
    'jules': ((150, 150, 150), (70, 70, 80), 'J'),
}
for name, (a, b, letter) in PEOPLE.items():
    s = 400
    im = gradient(s, s, a, b)
    d = ImageDraw.Draw(im)
    # A few soft circles for depth.
    for _ in range(5):
        r = random.randint(60, 160)
        x, y = random.randint(0, s), random.randint(0, s)
        d.ellipse([x - r, y - r, x + r, y + r], fill=tuple(min(255, c + 25) for c in a))
    im = im.filter(ImageFilter.GaussianBlur(30))
    d = ImageDraw.Draw(im)
    f = font(210)
    box = d.textbbox((0, 0), letter, font=f)
    d.text(((s - box[2] - box[0]) / 2, (s - box[3] - box[1]) / 2 - 10), letter, font=f, fill=(255, 255, 255))
    im.save(OUT / f'av-{name}.png')

# Mountain sunrise above the clouds.
w, h = 1200, 900
im = gradient(w, h, (255, 170, 110), (120, 80, 170))
d = ImageDraw.Draw(im)
d.ellipse([760, 250, 900, 390], fill=(255, 235, 180))
for layer, (col, base) in enumerate([((90, 70, 140), 560), ((60, 50, 110), 650), ((40, 35, 80), 740)]):
    pts = [(0, h)]
    x = 0
    while x <= w:
        pts.append((x, base - random.randint(40, 220) * (1 if (x // 150) % 2 else 0.4)))
        x += 75
    pts.append((w, h))
    d.polygon(pts, fill=col)
clouds = Image.new('RGBA', (w, h), (0, 0, 0, 0))
cd = ImageDraw.Draw(clouds)
for _ in range(40):
    x, y = random.randint(-100, w), random.randint(600, 820)
    r = random.randint(60, 140)
    cd.ellipse([x - r, y - r // 2, x + r, y + r // 2], fill=(255, 230, 240, 150))
im = Image.alpha_composite(im.convert('RGBA'), clouds.filter(ImageFilter.GaussianBlur(18))).convert('RGB')
im.save(OUT / 'photo-mountain.jpg', quality=88)

# Coffee cup from above on a wooden table.
im = gradient(w, h, (150, 100, 60), (90, 55, 30))
d = ImageDraw.Draw(im)
for y in range(0, h, 38):
    d.line([(0, y + random.randint(-4, 4)), (w, y + random.randint(-4, 4))], fill=(120, 75, 40), width=3)
d.ellipse([360, 190, 840, 670], fill=(245, 240, 232))
d.ellipse([410, 240, 790, 620], fill=(110, 60, 30))
d.ellipse([470, 300, 730, 560], fill=(170, 110, 60))
# Latte art: a heart.
d.ellipse([530, 360, 610, 440], fill=(240, 220, 190))
d.ellipse([590, 360, 670, 440], fill=(240, 220, 190))
d.polygon([(536, 418), (664, 418), (600, 500)], fill=(240, 220, 190))
d.rounded_rectangle([820, 380, 900, 460], radius=30, outline=(245, 240, 232), width=26)
# A lightning sticker.
d.polygon([(180, 120), (240, 120), (215, 190), (260, 190), (170, 300), (195, 215), (150, 215)], fill=(255, 205, 40))
im.save(OUT / 'photo-coffee.jpg', quality=88)

# Pixel art: storm over the bay (64 x 64, scaled up).
p = Image.new('RGB', (64, 64))
pd = ImageDraw.Draw(p)
for y in range(64):
    pd.line([(0, y), (64, y)], fill=(30 + y, 30 + y // 2, 70 + y))
pd.rectangle([0, 44, 64, 64], fill=(20, 60, 110))
for x in range(0, 64, 4):
    pd.point((x + (x // 4) % 3, 46 + (x // 4) % 2), fill=(120, 170, 220))
for cx, cy, r in [(12, 12, 9), (24, 9, 10), (38, 12, 9), (50, 10, 8)]:
    pd.ellipse([cx - r, cy - r // 1.4, cx + r, cy + r // 1.4], fill=(70, 70, 100))
pd.line([(30, 18), (26, 28), (32, 28), (27, 42)], fill=(255, 230, 80), width=2)
pd.rectangle([46, 36, 54, 44], fill=(60, 40, 40))
pd.polygon([(45, 36), (50, 31), (55, 36)], fill=(150, 60, 60))
pd.point((50, 40), fill=(255, 220, 120))
p.resize((960, 960), Image.NEAREST).save(OUT / 'pixel-storm.png')

# Article cover: a page and a quill on indigo.
im = gradient(1200, 630, (40, 30, 90), (110, 60, 160))
d = ImageDraw.Draw(im)
d.rounded_rectangle([420, 90, 780, 560], radius=20, fill=(248, 244, 236))
for i in range(9):
    d.line([(460, 160 + i * 42), (740 - (i % 3) * 40, 160 + i * 42)], fill=(170, 160, 150), width=8)
d.polygon([(830, 120), (900, 100), (700, 470), (690, 500), (700, 460)], fill=(255, 205, 80))
im.save(OUT / 'article-cover.jpg', quality=88)

# Profile banner: night sky with a wind swirl.
im = gradient(1500, 500, (25, 20, 70), (90, 50, 150))
d = ImageDraw.Draw(im)
for _ in range(120):
    x, y = random.randint(0, 1500), random.randint(0, 500)
    d.point((x, y), fill=(255, 255, 255))
for k in range(5):
    pts = [(200 + t * 6, 250 + math.sin(t / 12 + k) * (60 + k * 18)) for t in range(190)]
    d.line(pts, fill=(200, 170, 255), width=4)
im.filter(ImageFilter.GaussianBlur(1)).save(OUT / 'banner-mika.jpg', quality=88)
print('ok', len(list(OUT.iterdir())))
