"""
Generates all Fujin app icons from one geometric definition.

    python3 scripts/generate-icons.py [--preview out.png]

Mark: one taiko drum from the spinning drum ring on raijinhub.com (Raijin's
drums), in Fujin purple: a ring, a dotted inner ring and three tomoe
(mitsudomoe). The site draws it in assets/js/site.js (r 26, tomoe = head
circle r 9 plus tail, placed with rotate(k*120) translate(0 -7) scale(0.55));
the same geometry is scaled here to a 100x100 box. PNG icons, mark.svg and the
in-app BrandMark (src/components/brand-mark-paths.ts, generated) share it.

Outputs (assets/images/): icon.png, android-icon-foreground.png,
android-icon-background.png, android-icon-monochrome.png, splash-icon.png,
favicon.png, notification-icon.png, mark.svg.

Requires Pillow.
"""
import math
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SS = 4

BG = (10, 6, 20)          # #0A0614
FACE = (22, 13, 40)       # #160D28 drum skin
PURPLE = (155, 77, 255)   # #9B4DFF ring + tomoe
LILAC = (196, 160, 255)   # #C4A0FF dotted ring
WHITE = (255, 255, 255)

# The site uses scale(0.55) translate(0 -7); at icon size the heads then merge
# into one blob, so the icon spreads them a little further apart.
TOMOE_SCALE = 0.55
TOMOE_OFFSET = 9.5

R_SITE = 26               # drum radius on the site
R = 44                    # drum radius in the 100 box
K = R / R_SITE            # site units -> box units


def circle(cx, cy, r, n=96):
    return [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def bezier(p0, p1, p2, p3, n=24):
    out = []
    for i in range(1, n + 1):
        t = i / n
        u = 1 - t
        out.append(tuple(u**3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t**3 * d for a, b, c, d in zip(p0, p1, p2, p3)))
    return out


def tomoe(k):
    """One tomoe as polygons in box units: head circle and tail (site geometry)."""
    head = circle(0, 0, 9, 64)
    tail = [(0, -9)] + bezier((0, -9), (-14, -9), (-19, 6), (-12, 16)) + bezier((-12, 16), (-16, 4), (-10, -6), (0, -9))
    a = math.radians(k * 120)

    def place(p):
        x, y = p[0] * TOMOE_SCALE, p[1] * TOMOE_SCALE - TOMOE_OFFSET
        x, y = x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a)  # rotate(k*120)
        return 50 + x * K, 50 + y * K

    return [[place(p) for p in head], [place(p) for p in tail]]


def ring(r_out, r_in, n=128):
    """Annulus as two circles; drawn with the even-odd rule."""
    return [circle(50, 50, r_out, n), circle(50, 50, r_in, n)]


def dots(r, dash, gap, width):
    """Dashed circle (the site's 'stroke-dasharray 1.5 3.5') as small quads."""
    circ = 2 * math.pi * r
    n = int(circ // (dash + gap))
    step = 2 * math.pi / n
    span = dash / r
    quads = []
    for i in range(n):
        a0, a1 = i * step, i * step + span
        ro, ri = r + width / 2, r - width / 2
        quads.append([(50 + ro * math.cos(a0), 50 + ro * math.sin(a0)), (50 + ro * math.cos(a1), 50 + ro * math.sin(a1)),
                      (50 + ri * math.cos(a1), 50 + ri * math.sin(a1)), (50 + ri * math.cos(a0), 50 + ri * math.sin(a0))])
    return quads


# (polygons, color, role) in drawing order; role "face" is left out of the white variants.
LAYERS = [
    ([circle(50, 50, R)], FACE, "face"),
    (ring(R, R - 2 * K), PURPLE, "ring"),                      # stroke-width 2 on the site
    (dots(21 * K, 1.5 * K, 3.5 * K, 0.8 * K), LILAC, "line"),    # dotted inner ring
    ([poly for k in range(3) for poly in tomoe(k)], PURPLE, "line"),
]


def draw_mark(size, scale=1.0, bg=None, glow=True, mono=None):
    S = size * SS

    def p(x, y):
        return ((x / 100 - 0.5) * scale + 0.5) * S, ((y / 100 - 0.5) * scale + 0.5) * S

    def mask(polys, evenodd=False):
        m = Image.new("L", (S, S), 0)
        for poly in polys:
            c = Image.new("L", (S, S), 0)
            ImageDraw.Draw(c).polygon([p(x, y) for x, y in poly], fill=255)
            m = ImageChops.logical_xor(m.convert("1"), c.convert("1")).convert("L") if evenodd else ImageChops.lighter(m, c)
        return m

    img = Image.new("RGBA", (S, S), (bg + (255,)) if bg else (0, 0, 0, 0))
    if glow:
        halo = Image.new("RGBA", (S, S), PURPLE + (0,))
        halo.putalpha(mask([circle(50, 50, R)]).point(lambda v: v * 120 // 255).filter(ImageFilter.GaussianBlur(S * 0.04 * scale)))
        img.alpha_composite(halo)
    for polys, color, role in LAYERS:
        if mono and role == "face":
            continue
        img.paste(Image.new("RGBA", (S, S), (mono or color) + (255,)), mask=mask(polys, evenodd=role == "ring"))
    return img.resize((size, size), Image.LANCZOS)


def hexc(c):
    return "#%02X%02X%02X" % c


def path_d(polys):
    num = lambda v: f"{v:.2f}".rstrip("0").rstrip(".")
    return " ".join("M" + " L".join(f"{num(x)} {num(y)}" for x, y in poly) + " Z" for poly in polys)


def write_svg(path):
    body = "".join(f'<path d="{path_d(polys)}" fill="{hexc(c)}" fill-rule="evenodd"/>' for polys, c, _ in LAYERS)
    path.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">{body}</svg>\n')


def write_ts(path):
    items = "\n".join(f"  {{ d: '{path_d(polys)}', color: '{hexc(c)}', face: {str(role == 'face').lower()} }},"
                      for polys, c, role in LAYERS)
    path.write_text(
        "/**\n * The Fujin mark (a taiko drum with three tomoe, from the raijinhub.com drum\n"
        " * ring) in a 100x100 box, drawn in order with fill-rule evenodd.\n"
        " * GENERATED by scripts/generate-icons.py, do not edit by hand.\n */\n"
        f"export const MARK_LAYERS: {{ d: string; color: string; face: boolean }}[] = [\n{items}\n];\n")


def generate():
    out = ROOT / "assets" / "images"
    out.mkdir(parents=True, exist_ok=True)
    draw_mark(1024, scale=0.92, bg=BG).convert("RGB").save(out / "icon.png")
    draw_mark(1024, scale=0.62).save(out / "android-icon-foreground.png")
    Image.new("RGBA", (1024, 1024), BG + (255,)).save(out / "android-icon-background.png")
    draw_mark(1024, scale=0.62, glow=False, mono=WHITE).save(out / "android-icon-monochrome.png")
    draw_mark(512).save(out / "splash-icon.png")
    draw_mark(48, scale=1.05, bg=BG).save(out / "favicon.png")
    draw_mark(96, scale=1.05, glow=False, mono=WHITE).save(out / "notification-icon.png")
    write_svg(out / "mark.svg")
    write_ts(ROOT / "src" / "components" / "brand-mark-paths.ts")
    print(f"wrote icons to {out.relative_to(ROOT)}")


def preview(path):
    sheet = Image.new("RGB", (1400, 520), BG)
    sheet.paste(draw_mark(480, scale=0.92, bg=BG).convert("RGB"), (20, 20))
    fg = Image.new("RGBA", (480, 480), BG + (255,))
    fg.alpha_composite(draw_mark(480, scale=0.62))
    circ = Image.new("L", (480, 480), 0)
    ImageDraw.Draw(circ).ellipse([80, 80, 400, 400], fill=255)
    sheet.paste(fg.convert("RGB"), (520, 20), circ)
    x = 1030
    for s in (192, 96, 48):
        sheet.paste(draw_mark(s, scale=1.05, bg=BG).convert("RGB"), (x, 40))
        x += s + 20
    mono = draw_mark(160, glow=False, mono=WHITE)
    sheet.paste(mono, (1040, 300), mono)
    sheet.save(path)


if __name__ == "__main__":
    if "--preview" in sys.argv:
        preview(sys.argv[sys.argv.index("--preview") + 1])
    else:
        generate()
