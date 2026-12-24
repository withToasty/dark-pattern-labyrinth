"""Render kadomatsu.py to a vertical MP4.
  python3 render.py out.mp4          full video
  python3 render.py out.png 17.0     single frame at t seconds
"""
import subprocess, sys
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from pygments import lex
from pygments.lexers import PythonLexer
from pygments.token import Comment, Keyword, Name, Number, String, Token
import kadomatsu as K

W, H, SH, FPS, DUR = 1080, 1920, 1240, 30, 20
CW, CH = 8, 12
COLS, ROWS = W // CW, SH // CH + 1
MONO = "/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-%s.ttf"
font = lambda s, w="Regular": ImageFont.truetype(MONO % w, s)
JP = subprocess.run(["fc-match", "-f", "%{file}|%{index}", "serif:lang=ja:bold"],
                    capture_output=True, text=True).stdout.split("|")
rng = np.random.default_rng(1)

RAMP = " .:-=+*o#%@"
atlas = np.zeros((len(RAMP), CH, CW), np.float32)
for i, ch in enumerate(RAMP):
    im = Image.new("L", (CW, CH))
    ImageDraw.Draw(im).text((CW / 2, CH / 2), ch, 255, font(12, "Bold"), anchor="mm")
    atlas[i] = np.asarray(im) / 255

SOLID, PINE, PLUM, RIB = K.build()
SOLID_LIFE = 18.5 + rng.uniform(0, 1, len(SOLID[0]))
PINE_FROM = PINE[0] * 1.0 + rng.normal(0, 1.5, PINE[0].shape) + [0, 1.5, 0]
PLUM_FLY = rng.normal(0, 1.8, PLUM[0].shape) + [0, 1.5, 0]
STARS = np.c_[rng.uniform(0, W, 170), rng.uniform(0, SH - 130, 170),
              rng.uniform(.25, 1, 170), rng.uniform(0, 6.28, 170)]
DUST = np.c_[rng.uniform(0, W, 420), rng.uniform(0, SH, 420),
             rng.uniform(18, 70, 420), rng.uniform(0, 6.28, 420)]
SUN, SUN_R = (W / 2, 610), 300


def kanji_points():
    pts = []
    f = ImageFont.truetype(JP[0], 176, index=int(JP[1] or 0))
    for ch, x, y in [("謹", 950, 440), ("賀", 950, 640), ("新", 130, 440), ("年", 130, 640)]:
        im = Image.new("L", (W, SH))
        ImageDraw.Draw(im).text((x, y), ch, 255, f, anchor="mm")
        yy, xx = np.nonzero(np.asarray(im)[::4, ::4] > 110)
        pts.append(np.c_[xx * 4, yy * 4])
    return np.concatenate(pts).astype(float)


KAN = kanji_points()
KAN_FROM = np.c_[rng.uniform(0, W, len(KAN)), rng.uniform(SH * .5, SH, len(KAN))]
KAN_T = 14.8 + rng.uniform(0, 1.1, len(KAN))


def project(P):
    y, z = P[:, 1] - 2.2, P[:, 2]
    c, s = np.cos(.16), np.sin(.16)
    y, z = y * c - z * s, y * s + z * c
    d = 9 - z
    f = 1520 / d
    return W / 2 + P[:, 0] * f, 715 - y * f, d


def splat(img, x, y, col, size):
    x, y = x.astype(int), y.astype(int)
    ok = (x >= 0) & (y >= 0) & (x < W - size) & (y < SH - size)
    x, y, col = x[ok], y[ok], col[ok]
    for j in range(size):
        for i in range(size):
            img[y + j, x + i] = col


def scene(t):
    s = K.sunrise(t)
    # sky
    v = np.linspace(0, 1, SH)[:, None]
    night = np.array([.012, .016, .04]) + v * np.array([.012, .014, .03])
    dawn = np.array([.07, .035, .13]) * (1 - v) + np.array([.50, .13, .07]) * v ** 1.6
    img = np.repeat((night * (1 - s) + dawn * s)[:, None], W, 1).astype(np.float32)
    tw = STARS[:, 2] * (.6 + .4 * np.sin(t * TAU3 + STARS[:, 3])) * (1 - .9 * s)
    k = tw > .15
    splat(img, STARS[k, 0], STARS[k, 1], tw[k][:, None] * [.8, .85, 1], 2)

    # character grid: colour, glyph, depth
    gcol = np.zeros((ROWS, COLS, 3), np.float32)
    lum = np.zeros((ROWS, COLS), np.float32)
    depth = np.full((ROWS, COLS), 99., np.float32)
    fill = np.zeros((ROWS, COLS), np.float32)
    cx = (np.arange(COLS) + .5)[None] * CW
    cy = (np.arange(ROWS) + .5)[:, None] * CH
    # sun + rays
    if s > 0:
        sy = SUN[1] + (1 - s) * 760
        dx, dy = cx - SUN[0], cy - sy
        rr = np.hypot(dx, dy)
        disc = (rr < SUN_R) & (cy < 1010)
        g = np.clip((cy - sy) / SUN_R * .5 + .5, 0, 1)
        gcol = np.where(disc[..., None], np.stack([.98 + 0 * g + 0 * dx, .20 + .38 * g + 0 * dx, .10 + .08 * g + 0 * dx], -1), gcol)
        lum = np.where(disc, .55 + .25 * np.sin(cy * .05 - t * 2), lum)
        fill = np.where(disc, .5, fill)
        ray = (np.sin(np.arctan2(dy, dx) * 16 + t * .5) > .25) & ~disc & (cy < 1010)
        fade = np.clip(1.5 - rr / 620, 0, 1) * s
        gcol = np.where(ray[..., None], np.array([1, .42, .16]) * (fade * .42)[..., None], gcol)
        lum = np.where(ray, .30 * fade, lum)
        # smooth halo
        px, py = np.meshgrid(np.arange(W), np.arange(SH))
        halo = np.exp(-(np.hypot(px - SUN[0], py - sy) / 430) ** 2)[..., None] * s
        img += halo * np.array([.42, .11, .04], np.float32)
    # Mt. Fuji on the horizon
    base, peak = 1010, 770
    ax = np.abs(cx - 235)
    ridge = base - (base - peak) * np.exp(-np.maximum(ax - 28, 0) / 150)
    fuji = (cy > ridge) & (ridge < base - 12) & (cy < base)
    snow = fuji & (cy < peak + 62 + 14 * np.sin(cx * .16))
    tone = .16 + .6 * s
    gcol = np.where(fuji[..., None], np.array([.34, .30, .58]) * tone, gcol)
    gcol = np.where(snow[..., None], np.array([1, .88, .86]) * (.22 + .75 * s), gcol)
    lum = np.where(fuji, .45, lum); lum = np.where(snow, .75, lum)
    fill = np.where(fuji, .45, fill)
    # ground rings
    a = np.tile(np.linspace(0, 6.283, 260, endpoint=False), 13)
    r = np.repeat(np.linspace(1.0, 3.6, 13), 260)
    x, y, d = project(K.spin(np.c_[r * np.sin(a), 0 * a, r * np.cos(a)], t))
    c, q = (x // CW).astype(int), (y // CH).astype(int)
    ok = (c >= 0) & (c < COLS) & (q >= 0) & (q < ROWS) & (y > base + CH)
    pulse = .16 + .16 * np.exp(-((r - (t * 1.1 % 5)) / .3) ** 2) + .3 * s
    gcol[q[ok], c[ok]] = (np.array([.75, .62, .5]) * pulse[:, None])[ok]
    lum[q[ok], c[ok]] = .3; fill[q[ok], c[ok]] = 0

    # solids
    P, N, C, T = SOLID
    live = (t > T) & (t < SOLID_LIFE)
    Pt, Nt = K.spin(P[live], t), K.spin(N[live], t)
    col = K.shade(Nt, C[live])
    col = col * (1 + s * np.array([.35, .08, -.02]))
    glow = np.exp(-(t - T[live]) * 5)[:, None]
    if t > 18.3:
        glow = glow + np.exp(-(SOLID_LIFE[live] - t) * 9)[:, None]
    col = col + glow * np.array([1, .75, .3])
    x, y, d = project(Pt)
    c, q = (x // CW).astype(int), (y // CH).astype(int)
    o = np.argsort(-d); o = o[(c[o] >= 0) & (c[o] < COLS) & (q[o] >= 0) & (q[o] < ROWS)]
    gcol[q[o], c[o]] = col[o]
    lum[q[o], c[o]] = np.clip(col[o].max(1) * .95, .2, 1)
    depth[q[o], c[o]] = d[o]; fill[q[o], c[o]] = .34
    chars = int((depth < 50).sum())

    gi = np.clip((lum * (len(RAMP) - 1)).round().astype(int), 0, len(RAMP) - 1)
    m = atlas[gi].transpose(0, 2, 1, 3).reshape(ROWS * CH, COLS * CW)[:SH, :, None]
    up = lambda z: z.repeat(CH, 0).repeat(CW, 1)[:SH]
    colpx, f = up(gcol), up(fill)[..., None]
    opaque = up((fill > 0).astype(np.float32))[..., None]
    img = img * (1 - opaque) + opaque * colpx * f * .85 + m * colpx * (1 - f * .3)

    # needles and thread: small squares, depth-tested against the characters
    def dots(P, col, size):
        x, y, d = project(P)
        c = np.clip((x // CW).astype(int), 0, COLS - 1)
        q = np.clip((y // CH).astype(int), 0, ROWS - 1)
        o = np.argsort(-d); o = o[d[o] < depth[q[o], c[o]] + .02]
        splat(img, x[o], y[o], np.clip(col[o], 0, 1.4), size)
    P, N, C, T = PINE
    live = t > T
    e = K.ease((t - T[live]) / 1.1)[:, None]
    p = PINE_FROM[live] * (1 - e) + P[live] * e
    out = K.ease((t - 18.5) / 1.4)
    p = p + (PINE_FROM[live] - P[live]) * out * 1.3
    n = K.spin(N[live], t)
    col = K.shade(n, C[live] * 1.25, .06) * (1 + s * np.array([.5, .1, 0]))
    col = (col + (1 - e) * np.array([.35, .3, .1])) * (1 - out)
    if out < 1:
        dots(K.spin(p, t), col, 3)
    P, N, C, T = PLUM
    live = t > T
    if live.any() and out < 1:
        n = K.spin(N[live], t)
        col = C[live] * (.45 + .5 * np.clip(n @ K.LIGHT, 0, 1))[:, None] + np.exp(-(t - T[live]) * 4)[:, None] * .6
        dots(K.spin(P[live] + PLUM_FLY[live] * out, t), col * (1 - out), 3)
    P, _, C, T = RIB
    live = t > T
    if live.any() and out < 1:
        p = K.spin(P[live], t)
        x = np.sin(np.arange(live.sum()) * .02 - t * 6) ** 8
        col = C[live] * (.55 + .28 * p[:, 2:3] + .7 * x[:, None])
        col += np.exp(-(t - T[live]) * 3)[:, None]
        dots(p + [0, out * 2, 0], np.clip(col, .08, 1.4) * (1 - out), 4)
    # gold dust, then kanji
    g = K.ease((t - 14.2) / 1.5) * (1 - out)
    if g > 0:
        x = (DUST[:, 0] + 24 * np.sin(t + DUST[:, 3])) % W
        y = (DUST[:, 1] + DUST[:, 2] * t) % SH
        b = g * (.5 + .5 * np.sin(t * 5 + DUST[:, 3])) ** 2
        k = b > .12
        splat(img, x[k], y[k], b[k][:, None] * np.array([1.2, .85, .35]), 3)
    live = t > KAN_T
    if live.any() and out < 1:
        e = K.ease((t - KAN_T[live]) / 1.1)[:, None]
        p = KAN_FROM[live] * (1 - e) + KAN[live] * e + (KAN[live] - KAN_FROM[live]) * out * [.3, .8]
        sh = 1 + .25 * np.sin(KAN[live][:, 0] * .02 + KAN[live][:, 1] * .02 - t * 4)
        splat(img, p[:, 0], p[:, 1], sh[:, None] * np.array([1.15, .88, .42]) * (.4 + .6 * e) * (1 - out), 3)

    # bloom
    small = Image.fromarray((np.clip(img - .45, 0, 1) * 255).astype(np.uint8)).resize((W // 4, SH // 4), Image.BILINEAR)
    blur = small.filter(ImageFilter.GaussianBlur(5)).resize((W, SH), Image.BILINEAR)
    img += np.asarray(blur, np.float32) / 255 * .75
    return img, chars


TAU3 = 2 * np.pi * .4
SRC = (Path(__file__).parent / "kadomatsu.py").read_text().rstrip().split("\n")
COLORS = [(Comment, "#6b7280"), (Keyword.Constant, "#b48ce8"), (Keyword, "#b48ce8"),
          (Name.Function, "#7aa2f7"), (Name.Builtin, "#7aa2f7"), (Number, "#e8895a"),
          (String, "#9bc58a"), (Token, "#cfd3dc")]
LH, FS = 42, 26


def code_strip():
    im = Image.new("RGB", (W, LH * len(SRC)), "#0c0f16")
    d, f, x, y = ImageDraw.Draw(im), font(FS), 34, 0
    for tok, text in lex("\n".join(SRC), PythonLexer()):
        color = next(c for k, c in COLORS if tok in k)
        if tok in Name and text.isupper() and len(text) > 1: color = "#e6c068"
        for i, part in enumerate(text.split("\n")):
            if i: x, y = 34, y + LH
            d.text((x, y + 3), part, color, f); x += f.getlength(part)
    return im


CODE = code_strip()


def cursor(t):
    """The highlighted line walks through the function being cast."""
    at = lambda n: next(i for i, l in enumerate(SRC) if l.startswith(f"def {n}("))
    keys = [(0, at("komo"))]
    names = ["komo", "bamboo", "pine", "rope", "plum", "ribbon", "sunrise"]
    after = ["bamboo", "pine", "rope", "plum", "ribbon", "sunrise", "shade"]
    for i, (n, m) in enumerate(zip(names, after)):
        a = K.CAST[n][0]
        b = K.CAST[names[i + 1]][0] if i + 1 < len(names) else K.CAST[n][1]
        keys += [(a + .4, at(n)), (b - .1, at(m) - 3)]
    keys += [(16.4, at("build")), (19.2, at("spin") - 3), (20, at("komo"))]
    return float(np.interp(t, *zip(*keys)))


def frame(i):
    t = i / FPS
    img, chars = scene(t)
    dither = np.random.default_rng(i).uniform(-.5, .5, img.shape[:2] + (1,))
    top = Image.fromarray(np.clip(img * 255 + dither, 0, 255).astype(np.uint8))
    im = Image.new("RGB", (W, H), "#0c0f16"); im.paste(top)
    d = ImageDraw.Draw(im)
    spell = "new year" if t > 17 else [n for n, (a, _) in K.CAST.items() if t >= a][-1]
    deg = (360 * (t - 17.8) / 10) % 360
    d.text((34, 1176), f"spell {spell:<10} rotation {deg:06.2f}°   chars {chars:,}", "#c4b8b4", font(23))
    d.rectangle((0, SH, W, SH + 64), "#0a0c12")
    d.line((0, SH, W, SH), "#252a35"); d.line((0, SH + 64, W, SH + 64), "#252a35")
    d.text((34, SH + 32), "kadomatsu.py", "#a9adb8", font(25), anchor="lm")
    d.text((W - 34, SH + 32), "running · 30 fps", "#e0954a", font(25), anchor="rm")
    d.ellipse((W - 324, SH + 25, W - 310, SH + 39), "#e0954a")
    # code
    top_y, cur = SH + 65, cursor(t)
    view = H - top_y
    off = cur * LH - 6 * LH
    pane = Image.new("RGB", (W, view), "#0c0f16"); pane.paste(CODE, (0, -round(off)))
    y = round(round(cur) * LH - off)
    p = np.asarray(pane).copy()
    lo, hi = max(y, 0), min(y + LH, view)
    p[lo:hi] = np.clip(p[lo:hi].astype(int) + [30, 17, 6], 0, 255); p[lo:hi, :6] = (224, 149, 74)
    im.paste(Image.fromarray(p), (0, top_y))
    return im


def raw(i): return frame(i).tobytes()


if __name__ == "__main__":
    if len(sys.argv) > 2:
        frame(round(float(sys.argv[2]) * FPS)).save(sys.argv[1]); sys.exit()
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "veryfast", "-colorspace", "bt709",
        "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", sys.argv[1]], stdin=subprocess.PIPE)
    with Pool() as pool:
        for b in pool.imap(raw, range(FPS * DUR), 4): ff.stdin.write(b)
    ff.stdin.close(); sys.exit(ff.wait())
