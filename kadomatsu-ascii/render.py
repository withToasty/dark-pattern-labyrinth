"""Render kadomatsu.py to a vertical MP4.
  python3 render.py out.mp4          full video
  python3 render.py out.png 17.0     single frame at t seconds
Add the soundtrack:
  python3 music.py music.wav
  ffmpeg -i out.mp4 -i music.wav -c:v copy -c:a aac -b:a 256k final.mp4
"""
import subprocess, sys
from datetime import datetime, timedelta
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from pygments import lex
from pygments.lexers import PythonLexer
from pygments.token import Comment, Keyword, Name, Number, String, Token
import brush
import kadomatsu as K

W, H, SH, FPS, DUR = 1080, 1920, 1240, 30, 26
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

SOLID, PINE, PLUM, RIB, OLD = K.build()
MIDNIGHT = K.CAST["slash"][0]
END = 19.6            # the kadomatsu turns to dust, the message appears
SOLID_LIFE = END + rng.uniform(0, 1, len(SOLID[0]))
# the pieces above the blade: shown until midnight, then flung away
FLING = np.where((OLD[0][:, :1] > .1), 1.5, np.where(OLD[0][:, :1] < -.1, -1.5, .35)) * [1, 0, 0] + [0, 1.0, .9]
FLING = np.concatenate([np.zeros_like(SOLID[0]), FLING])
SOLID_LIFE = np.concatenate([SOLID_LIFE, np.full(len(OLD[0]), MIDNIGHT + 1.15)])
SOLID = [np.concatenate(p) for p in zip(SOLID, OLD)]
PINE_FROM = PINE[0] * 1.0 + rng.normal(0, 1.5, PINE[0].shape) + [0, 1.5, 0]
PLUM_FLY = rng.normal(0, 1.8, PLUM[0].shape) + [0, 1.5, 0]
STARS = np.c_[rng.uniform(0, W, 170), rng.uniform(0, SH - 130, 170),
              rng.uniform(.25, 1, 170), rng.uniform(0, 6.28, 170)]
DUST = np.c_[rng.uniform(0, W, 420), rng.uniform(0, SH, 420),
             rng.uniform(18, 70, 420), rng.uniform(0, 6.28, 420)]
SUN, SUN_R = (W / 2, 600), 325

# camera: seconds, zoom, world height in focus, where that sits on screen
SHOTS = np.array([(0, 2.0, .7, 800), (1.6, 2.0, 1.0, 760), (3.0, 1.75, 2.3, 700), (4.3, 1.55, 3.3, 600),
                  (5.4, 1.35, 2.1, 690), (6.8, 1.45, 1.7, 700), (8.4, 1.75, 1.1, 720), (9.4, 1.75, 1.6, 700),
                  (10.6, 1.45, 1.9, 690), (11.6, 1.05, 2.5, 660), (12.5, 1.05, 2.5, 660), (14.2, 1.0, 2.3, 715),
                  (16.4, .90, 2.3, 750), (19.6, .97, 2.3, 735), (26, 1.0, 2.3, 715)])


def camera(t):
    g = np.linspace(-.55, .55, 23); w = np.cos(g / .55 * np.pi / 2) ** 2
    z, fy, sy = (float((np.interp(t + g, SHOTS[:, 0], SHOTS[:, c]) * w).sum() / w.sum()) for c in (1, 2, 3))
    since, sx = t - MIDNIGHT, 0
    if since > 0:                                  # the blow: a punch in and a short shake
        z += .10 * np.exp(-since * 4)
        sx = 13 * np.exp(-since * 7) * np.sin(since * 55); sy += 10 * np.exp(-since * 7) * np.sin(since * 47)
    return z, fy, sy, sx


CAM = camera(0)


def moonlit(P, col, t):
    """Moonlit indigo until midnight; colour then spreads out from the cut."""
    d = np.linalg.norm(P - [0, 3.9, 0], axis=1)
    k = .74 * (1 - K.ease(((t - MIDNIGHT) * 2.6 - d) / .9))[:, None]
    lum = (col @ [.35, .5, .15])[:, None]
    return col * (1 - k) + lum * np.array([.62, .82, 1.38]) * k


BRUSH = Path(__file__).parent / "fonts/YujiSyuku-subset.ttf"
_ink = [brush.write(ch, xy, 212, BRUSH, a, b) for ch, xy, a, b in [
    ("謹", (946, 425), 14.0, 15.1), ("賀", (946, 655), 15.15, 16.0),
    ("新", (134, 425), 16.1, 16.95), ("年", (134, 655), 17.0, 17.5)]]
KAN, KAN_T, TIP, TIP_T = (np.concatenate(c) for c in zip(*_ink))
KAN_FROM = np.c_[rng.uniform(0, W, len(KAN)), rng.uniform(0, SH, len(KAN))]
LEAF = rng.uniform(.78, 1.12, len(KAN))            # uneven gold leaf


def text_points(text, xy, f, step):
    im = Image.new("L", (W, SH))
    ImageDraw.Draw(im).text(xy, text, 255, f, anchor="mm")
    yy, xx = np.nonzero(np.asarray(im)[::step, ::step] > 110)
    return np.c_[xx * step, yy * step].astype(float)


# the old year / the new year, either side of the bamboo
YF = font(190, "Bold")
Y20 = text_points("20", (134, 540), YF, 4)
Y2 = text_points("2 ", (946, 540), YF, 4)
Y6, Y7 = (text_points(c, (946, 540), YF, 4) for c in (" 6", " 7"))
Y27 = np.concatenate([Y2, Y7])
SPARK = np.c_[rng.normal(0, 1, (700, 2)), rng.uniform(.5, 1.6, 700)]
SPARK[:, :2] /= np.linalg.norm(SPARK[:, :2], axis=1, keepdims=True)

# closing card
JPF = lambda s: ImageFont.truetype(JP[0], s, index=int(JP[1] or 0))
BF = lambda s: ImageFont.truetype(str(BRUSH), s)
CARD = [("2027", (W / 2, 300), font(230, "Bold"), (255, 214, 120), 4),
        ("「あけましておめでとう」を", (W / 2, 515), BF(74), (255, 246, 230), 3),
        ("いちばんに伝えたい人へ。", (W / 2, 625), BF(74), (255, 246, 230), 3),
        ("この動画を送って、新年のごあいさつに", (W / 2 - 36, 775), BF(46), (255, 214, 120), 3)]
CARD_P = [text_points(x, xy, f, st) for x, xy, f, _, st in CARD]
CARD_C = np.concatenate([np.tile(np.array(c[3]) / 255, (len(p), 1)) for c, p in zip(CARD, CARD_P)])
CARD_P = np.concatenate(CARD_P)
CARD_FROM = np.c_[rng.normal(W / 2, 260, len(CARD_P)), rng.normal(700, 260, len(CARD_P))]
CARD_T = END + .1 + rng.uniform(0, .5, len(CARD_P)) + CARD_P[:, 1] / 1600
CARD_IM = Image.new("RGBA", (W, SH))
for x, xy, f, c, _ in CARD:
    ImageDraw.Draw(CARD_IM).text(xy, x, c + (255,), f, anchor="mm", stroke_width=1 if f.size < 100 else 0)
CARD_IM = np.asarray(CARD_IM, np.float32) / 255
CARD_OUT = 24.7


def sheep(img, t):
    """The animal of 2027 hops in after sunrise and stays for the message."""
    t0 = 16.2
    if t < t0 or t > 25.6: return
    hops = min((t - t0) / .55, 5)
    x = -130 + 57 * hops + (0 if t < END else 350 * K.ease((t - END - .6) / 1.6))
    going = hops < 5 or END + .6 < t < END + 2.2
    y = 1068 - 48 * abs(np.sin(np.pi * (hops if hops < 5 else (t - END - .6) / .533))) * going
    if 23.6 < t < 24.2: y -= 90 * np.sin(np.pi * (t - 23.6) / .6)
    g = 5
    yy, xx = np.mgrid[-95:95:g, -115:150:g]
    puffs = [(0, 0, 42), (-28, 4, 38), (28, 4, 38)]
    puffs += [(64 * np.cos(k * .698), 36 * np.sin(k * .698), 25) for k in range(9)]
    puffs += [(78, -52, 17)]                       # a tuft on the head
    wool, tone = np.zeros(xx.shape, bool), np.zeros(xx.shape)
    for i, (px, py, pr) in enumerate(puffs):       # each puff lit from the upper left
        q = np.hypot(xx - px, yy - py) / pr
        lit = .98 - .30 * q ** 3 - .10 * ((xx - px) + (yy - py)) / pr
        tone = np.where(q < 1, lit, tone); wool |= q < 1
    legs = (yy > 48) & (yy < 86) & ((abs(xx + 42) < 7) | (abs(xx + 18) < 7) | (abs(xx - 22) < 7) | (abs(xx - 46) < 7))
    legs &= ~wool
    head = np.hypot((xx - 88) / 26, (yy + 22) / 31) < 1
    ear = np.hypot((xx - 54) / 17, (yy + 30) / 8) < 1
    eye = np.hypot(xx - 96, yy + 27) < 5
    cheek = np.hypot(xx - 88, yy + 11) < 6
    tuft = np.hypot(xx - 78, yy + 52) < 17
    col = np.where(wool[..., None], np.array([1, .95, .86]) * tone[..., None], 0.)
    col = np.where(legs[..., None], [.72, .50, .42], col)
    col = np.where(head[..., None], [.96, .76, .62], col)
    col = np.where(ear[..., None], [.84, .58, .48], col)
    col = np.where(cheek[..., None], [1, .48, .45], col)
    col = np.where(tuft[..., None], np.array([1, .95, .86]) * tone[..., None], col)
    col = np.where(eye[..., None], [.12, .08, .10], col)
    horn = ear
    m = wool | legs | head | horn
    fade = K.ease((25.6 - t) / .8)
    if fade < 1: m &= np.random.default_rng(5).uniform(0, 1, m.shape) < fade
    px, py = x + xx[m], y + yy[m]
    ok = px >= 0
    splat(img, px[ok], py[ok], col[m][ok], g - 1)


def plane(img, t):
    """Paper plane: waits beside the message, then takes off."""
    a = K.ease((t - END - 1.5) / .5)
    if a <= 0 or t > 25.4: return
    q = max(t - 23.9, 0)
    x, y = 958 + 240 * q ** 2, 775 - 620 * q ** 1.7
    d = Image.new("L", (W, SH)); D = ImageDraw.Draw(d)
    r = 1.0
    tri = [(-26, -4), (28, -26), (6, 28), (-3, 7)]
    D.polygon([(x + r * i, y + r * j) for i, j in tri], outline=255, width=4)
    D.line((x - 3, y + 7, x + 28, y - 26), 255, 4)
    img += np.asarray(d, np.float32)[..., None] / 255 * np.array([1, .9, .65], np.float32) * a
    if q > 0:
        u = np.linspace(0, q, 160); u = u[u > q - .7]
        tx, ty = 958 + 240 * u ** 2 - 20, 775 - 620 * u ** 1.7 + 14
        j = np.random.default_rng(3).normal(0, 5, (len(u), 2))
        splat(img, np.clip(tx + j[:, 0], 0, W + 9), ty + j[:, 1], np.linspace(.2, 1, len(u))[:, None] * [1.2, .85, .35], 3)




def project(P):
    zoom, fy, sy, sx = CAM
    y, z = P[:, 1] - fy, P[:, 2]
    c, s = np.cos(.16), np.sin(.16)
    y, z = y * c - z * s, y * s + z * c
    d = np.maximum(9 / zoom - z, .5)
    f = 1520 / d
    return W / 2 + sx + P[:, 0] * f, sy - y * f, d


def splat(img, x, y, col, size, glow=False):
    x, y = x.astype(int), y.astype(int)
    ok = (x >= 0) & (y >= 0) & (x < W - size) & (y < SH - size)
    x, y, col = x[ok], y[ok], col[ok]
    for j in range(size):
        for i in range(size):
            img[y + j, x + i] = np.maximum(img[y + j, x + i], col) if glow else col


def scene(t):
    global CAM
    CAM = camera(t); zoom = CAM[0]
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
    fuji = (cy > ridge) & (ridge < base - 30) & (cy < base)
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
    Pw, s0 = P[live], max(t - MIDNIGHT, 0)
    if 0 < s0 < 1.2:
        Pw = Pw + FLING[live] * s0 - (FLING[live][:, 1:2] > 0) * np.array([0, 4.6, 0]) * s0 ** 2
    Pt, Nt = K.spin(Pw, t), K.spin(N[live], t)
    col = moonlit(P[live], K.shade(Nt, C[live]), t)
    col = col * (1 + s * np.array([.35, .08, -.02]))
    glow = np.exp(-(t - T[live]) * 5)[:, None]
    if t > END - .2:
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
        splat(img, x[o], y[o], np.clip(col[o], 0, 1.4), size, glow=out > 0)
    P, N, C, T = PINE
    live = t > T
    e = K.ease((t - T[live]) / 1.1)[:, None]
    p = PINE_FROM[live] * (1 - e) + P[live] * e
    out = K.ease((t - END) / 1.4)
    p = p + (PINE_FROM[live] - P[live]) * out * 1.3
    n = K.spin(N[live], t)
    col = moonlit(P[live], K.shade(n, C[live] * 1.25, .06), t) * (1 + s * np.array([.5, .1, 0]))
    col = (col + (1 - e) * np.array([.35, .3, .1])) * (1 - out)
    if out < 1:
        dots(K.spin(p, t), col, round(3 * max(zoom, 1)))
    P, N, C, T = PLUM
    live = t > T
    if live.any() and out < 1:
        n = K.spin(N[live], t)
        col = C[live] * (.45 + .5 * np.clip(n @ K.LIGHT, 0, 1))[:, None]
        col = moonlit(P[live], col, t) + np.exp(-(t - T[live]) * 4)[:, None] * .3
        dots(K.spin(P[live] + PLUM_FLY[live] * out, t), col * (1 - out), round(3 * max(zoom, 1)))
    P, _, C, T = RIB
    live = t > T
    if live.any() and out < 1:
        p = K.spin(P[live], t)
        x = np.sin(np.arange(live.sum()) * .02 - t * 6) ** 8
        col = C[live] * (.55 + .28 * p[:, 2:3] + .7 * x[:, None])
        col += np.exp(-(t - T[live]) * 3)[:, None]
        dots(p + [0, out * 2, 0], np.clip(col, .08, 1.4) * (1 - out), round(4 * max(zoom, 1)))
    # new year's eve: 20|26 becomes 20|27 on the stroke of midnight
    since = t - MIDNIGHT
    if 9.9 < t < 16.2:
        beat = np.exp(-(since % 1) * 5) if since < 0 else np.exp(-since * 1.5)
        lit = K.ease((t - 9.9) / 1.2) * (.42 + (.35 if since > -5 else .12) * beat + (.35 if since > 0 else 0))
        gold = np.array([1.15, .82, .36])
        keep = lambda p: p[np.random.default_rng(9).uniform(0, 1, len(p)) >= K.ease((t - (13.7 if p[0, 0] > W / 2 else 15.5)) / .6)]
        for p in (keep(Y20), keep(Y2)):
            splat(img, p[:, 0], p[:, 1], np.tile(gold * lit, (len(p), 1)), 3)
        if since < .9:
            e = np.clip(since / .9, 0, 1)
            v = np.random.default_rng(4).normal(0, 1, Y6.shape)
            p = Y6 + v * 90 * e + [0, 260 * e * e]
            splat(img, p[:, 0], p[:, 1], np.tile(gold * lit * (1 - e), (len(p), 1)) if e == 0 else
                  np.tile(gold * (1 - e), (len(p), 1)), 3, glow=True)
        if since > 0:
            e = K.ease(since / .5)
            p = keep(Y7); v = np.random.default_rng(6).normal(0, 1, p.shape)
            p = p + v * 150 * (1 - e)
            splat(img, p[:, 0], p[:, 1], np.tile(gold * (lit + .5 * np.exp(-since * 2)) , (len(p), 1)), 3)
    if -.07 < since < .3:   # the blade
        u = np.clip((since + .07) / .09, 0, 1); f = np.clip(1 - since / .3, 0, 1)
        cut = Image.new("L", (W, SH)); (x0, y0), (x1, y1) = (930, 130), (150, 660)
        xe, ye = x0 + (x1 - x0) * u, y0 + (y1 - y0) * u
        ImageDraw.Draw(cut).polygon([(x0, y0), ((x0 + xe) / 2 - 6 * f, (y0 + ye) / 2 - 8 * f), (xe, ye),
                                     ((x0 + xe) / 2 + 6 * f, (y0 + ye) / 2 + 8 * f)], 255)
        img += np.asarray(cut, np.float32)[..., None] / 255 * np.array([1.5, 1.4, 1.2], np.float32) * f
    if 0 < since < 2.6:   # midnight burst from the bamboo
        r = 520 * SPARK[:, 2] * (1 - np.exp(-since * 2.2))
        x, y = W / 2 + SPARK[:, 0] * r, 330 + SPARK[:, 1] * r + 90 * since ** 2
        b = np.clip(1.3 - since / 2, 0, 1) * (.6 + .4 * np.sin(since * 30 + np.arange(700)))
        splat(img, x, y, b[:, None] * np.array([1.4, 1.0, .5]), 4, glow=True)
        img += np.float32(.22 * np.exp(-since * 5)) * np.array([1, .7, .35], np.float32)
    # gold dust, then kanji
    g = K.ease((t - 14.2) / 1.5) * (1 - out)
    if g > 0:
        x = (DUST[:, 0] + 24 * np.sin(t + DUST[:, 3])) % W
        y = (DUST[:, 1] + DUST[:, 2] * t) % SH
        b = g * (.5 + .5 * np.sin(t * 5 + DUST[:, 3])) ** 2
        k = b > .12
        splat(img, x[k], y[k], b[k][:, None] * np.array([1.2, .85, .35]), 3, glow=True)
    live = t > KAN_T
    if live.any() and out < 1:                     # the brush: white-hot at the tip, cooling to gold
        p = KAN[live] + (KAN[live] - KAN_FROM[live]) * out * [.3, .8]
        sh = LEAF[live] * (.92 + .22 * np.sin(KAN[live] @ [.02, .02] - t * 4))
        hot = np.exp(-(t - KAN_T[live]) * 6)[:, None]
        col = sh[:, None] * np.array([1.12, .82, .34]) * (1 - hot) + np.array([1.4, 1.3, 1.05]) * hot
        splat(img, p[:, 0], p[:, 1], col * (1 - out), 3, glow=out > 0)
        k = (TIP_T > t - .5) & (TIP_T <= t)        # flecks shaken off the brush
        if k.any():
            age = t - TIP_T[k]; v = np.random.default_rng(11).normal(0, 1, TIP.shape)[k]
            q = TIP[k] + v * [70, 45] * age[:, None] + np.c_[0 * age, 190 * age ** 2]
            splat(img, q[:, 0], q[:, 1], (1 - age / .5)[:, None] * np.array([1.3, .95, .45]), 3, glow=True)
            splat(img, TIP[k][-1:, 0] - 4, TIP[k][-1:, 1] - 4, np.array([[1.6, 1.5, 1.2]]), 9, glow=True)

    # closing card
    if t > END:
        dim = K.ease((t - END - .3) / 1.0) * K.ease((25.8 - t) / .9)
        img *= 1 - .55 * dim
    sheep(img, t)
    if t > END:
        live = t > CARD_T
        gone = K.ease((t - CARD_OUT) / 1.1)
        e = K.ease((t - CARD_T[live]) / .8)[:, None]
        p = CARD_FROM[live] * (1 - e) + CARD_P[live] * e
        p = p + (CARD_P[live] - CARD_FROM[live]) * gone * [.7, .9] - [0, 160 * gone]
        crisp = K.ease((t - END - 1.5) / .5) * (t < CARD_OUT)
        if live.any() and crisp < 1 and gone < 1:
            k = np.random.default_rng(8).uniform(0, 1, live.sum()) >= gone
            splat(img, p[k][:, 0], p[k][:, 1], CARD_C[live][k] * (.35 + .65 * e[k]) * (1 - gone), 3, glow=True)
        if crisp > 0:
            al = CARD_IM[..., 3:] * crisp
            img = img * (1 - al) + CARD_IM[..., :3] * al
        plane(img, t)

    # bloom
    small = Image.fromarray((np.clip(img - .45, 0, 1) * 255).astype(np.uint8)).resize((W // 4, SH // 4), Image.BILINEAR)
    blur = small.filter(ImageFilter.GaussianBlur(5)).resize((W, SH), Image.BILINEAR)
    img += np.asarray(blur, np.float32) / 255 * .75
    return img, chars


TAU3 = np.pi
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
    names = ["komo", "bamboo", "pine", "rope", "plum", "ribbon", "slash", "sunrise"]
    after = ["bamboo", "pine", "rope", "plum", "ribbon", "slash", "sunrise", "shade"]
    for i, (n, m) in enumerate(zip(names, after)):
        a = K.CAST[n][0]
        b = K.CAST[names[i + 1]][0] if i + 1 < len(names) else K.CAST[n][1]
        keys += [(a + min(.4, (b - a) / 3), at(n)), (b - .1, at(m) - 3)]
    keys += [(16.4, at("build")), (END + .6, at("spin") - 3), (DUR, at("spin"))]
    return float(np.interp(t, *zip(*keys)))


HOOK, BACK = .55, .95


def frame(i):
    """Open on the finished kadomatsu, then rewind to New Year's Eve."""
    t = i / FPS
    if t < HOOK: return compose(i, 17.75 + t)
    if t >= BACK: return compose(i, t)
    u = (t - HOOK) / (BACK - HOOK)
    a = np.asarray(compose(i, float(18.3 + (BACK - 18.3) * K.ease(u)))).copy()
    r, y = np.random.default_rng(i), 0             # tape-rewind tearing
    while y < SH:
        h = int(r.integers(14, 110)); s = int(r.normal(0, 46 * np.sin(np.pi * u)))
        a[y:y + h] = np.roll(a[y:y + h], s, 1); a[y:y + h, :, 0] = np.roll(a[y:y + h, :, 0], 7, 1); y += h
    return Image.fromarray(a)


def compose(i, t):
    img, chars = scene(t)
    dither = np.random.default_rng(i).uniform(-.5, .5, img.shape[:2] + (1,))
    top = Image.fromarray(np.clip(img * 255 + dither, 0, 255).astype(np.uint8))
    px = np.asarray(top).copy()                    # quiet strip so the status line stays readable
    px[1140:SH] = (px[1140:SH] * np.linspace(1, .35, SH - 1140)[:, None, None] ** .8).astype(np.uint8)
    im = Image.new("RGB", (W, H), "#0c0f16"); im.paste(Image.fromarray(px))
    d = ImageDraw.Draw(im)
    spell = "hitsuji" if t > 17 else [n for n, (a, _) in K.CAST.items() if t >= a][-1]
    clock = datetime(2027, 1, 1) + timedelta(seconds=t - MIDNIGHT)
    d.text((34, 1186), f"{clock:%Y-%m-%d %H:%M:%S}   spell {spell:<9} {f'chars {chars:,}' if chars else ""}", "#e2d8d2", font(23), stroke_width=3, stroke_fill="#0c0c14")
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
    if t > END + .9:
        p = np.asarray(prompt(t - END - .9, view))
    im.paste(Image.fromarray(p), (0, top_y))
    return im


REPL = [(">>> year += 1", .0), ("2027", .6),
        ('>>> wish = "あけましておめでとう"', .8), ('>>> share(wish, to="大切な人")', 1.9)]


def prompt(t, view):
    """The code pane ends as a Python prompt, typing the wish."""
    im = Image.new("RGB", (W, view), "#0c0f16")
    d, y = ImageDraw.Draw(im), 40
    for line, t0 in REPL:
        if t < t0: break
        n = int((t - t0) * 30) if line[0] == ">" else 99
        x, quoted = 34, False
        for j, ch in enumerate(line[:max(n, 4)]):
            quoted ^= ch == '"'
            c = "#e0954a" if j < 3 and line[0] == ">" else "#9bc58a" if quoted or ch == '"' else "#e8895a" if ch.isdigit() else "#cfd3dc"
            f = JPF(36) if ord(ch) > 0x2000 else font(36)
            d.text((x, y + 38), ch, c, f, anchor="ls"); x += f.getlength(ch)
        cur = (x + 4, y + 6, x + 22, y + 46)
        y += 68
    if t * 2 % 1 < .6: d.rectangle(cur, "#e0954a")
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
