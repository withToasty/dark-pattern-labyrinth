"""Stroke order for the brushed 謹賀新年, as centre lines on a 100 x 100 em box.
Traced by hand over Yuji Syuku (SIL Open Font License 1.1, see fonts/OFL.txt)."""
import numpy as np
from PIL import Image, ImageDraw, ImageFont

STROKES = {
    "謹": """25,16 35,18 34,28|3,33 14,36 42,31|17,48 39,45|16,60 39,57|13,74 19,79 20,98|13,73 36,69 44,71 37,93|22,95 38,92
           44,29 93,26|52,17 58,23 58,36|74,13 78,20 76,34|45,42 50,47 51,62|46,42 80,38 92,41 83,48 82,58|52,59 85,58
           50,70 85,69|50,80 85,79|66,41 66,88|43,91 54,93 95,91""",
    "賀": """11,24 45,24 48,28 42,40 33,50 23,49|31,11 32,20 25,33 17,44 8,51|55,24 58,30 57,40 60,46|57,24 85,23 90,26 82,43|60,43 83,42
           38,53 39,60 37,73 41,79|38,53 62,51 72,54 68,60 68,85|42,63 60,63|42,73 60,72|25,83 68,81|44,86 40,92 27,100|58,87 68,92 79,102""",
    "新": """26,17 36,18 36,27|10,32 53,29|20,37 25,49|46,33 41,48|12,53 49,51|5,67 52,65|34,54 35,93 33,99 22,87|28,71 8,88|40,70 50,82
           70,16 78,21 66,34 53,41|52,41 58,50 58,75 49,96|60,52 97,51|79,53 79,100""",
    "年": """24,15 32,18 25,31 14,43|30,30 81,29|20,48 81,49|26,57 36,69|6,73 14,77 95,76|49,33 52,40 52,104""",
}


def paths(ch):
    out = []
    for s in STROKES[ch].replace("\n", "|").split("|"):
        p = np.array([[float(v) for v in q.split(",")] for q in s.split()])
        seg = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        u = np.linspace(0, seg[-1], max(int(seg[-1] / 1.2), 4))
        out.append(np.c_[np.interp(u, seg, p[:, 0]), np.interp(u, seg, p[:, 1])])
    return out


def write(ch, centre, size, font_file, t0, t1, step=3):
    """Pixels of the glyph with the moment the brush reaches each, and the brush path."""
    canvas = int(size * 1.3); o = canvas / 2
    im = Image.new("L", (canvas, canvas))
    ImageDraw.Draw(im).text((o, o), ch, 255, ImageFont.truetype(str(font_file), size), anchor="mm")
    yy, xx = np.nonzero(np.asarray(im)[::step, ::step] > 110)
    px = np.c_[xx, yy] * step
    em = (px - o) / size * 100 + 50
    ps = paths(ch)
    cost = np.array([len(p) + 14 for p in ps]); start = np.r_[0, np.cumsum(cost)][:-1]
    dist = np.stack([np.hypot(*(em[:, None] - p[None]).transpose(2, 0, 1)).min(1) for p in ps], 1)
    near = dist < 4.6                              # ink is laid by the first stroke that covers it
    which = np.where(near.any(1), near.argmax(1), dist.argmin(1))
    along = np.array([np.hypot(*(ps[w] - e).T).argmin() for w, e in zip(which, em)])
    clock = lambda n: t0 + (t1 - t0) * n / cost.sum()
    tip_t = np.concatenate([clock(s + np.arange(len(p))) for s, p in zip(start, ps)])
    tip = np.concatenate(ps) / 100 * size - size / 2 + np.array(centre)
    return px - o + np.array(centre), clock(start[which] + along), tip, tip_t
