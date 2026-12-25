"""kadomatsu.py - a new year's pine, made of characters"""
import numpy as np

rng = np.random.default_rng(2027)
TAU = 2 * np.pi
LIGHT = np.array([-0.48, 0.55, 0.68])
HALF = np.array([-0.27, 0.31, 0.91])

STRAW, GREEN = (0.80, 0.62, 0.34), (0.36, 0.72, 0.30)
CREAM, RED = (0.98, 0.92, 0.70), (0.93, 0.16, 0.16)
WHITE, GOLD = (1.00, 0.95, 0.90), (1.00, 0.76, 0.28)

# when each spell is cast, in seconds
CAST = dict(komo=(0.5, 2.1), bamboo=(1.4, 4.2),
            pine=(3.8, 6.8), rope=(6.4, 8.4),
            plum=(8.0, 10.6), ribbon=(10.2, 12.4),
            slash=(12.4, 12.8), sunrise=(12.8, 16.0), kinpun=(14.6, 17.0))


def ease(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def when(name, u):
    a, b = CAST[name]
    return a + (b - a - 0.5) * np.asarray(u)


def paint(color, n, vary=0.0):
    v = 1 + vary * rng.uniform(-1, 1, (n, 1))
    return np.array(color) * v


def komo(n=70000):
    # the straw mat wrapped around the base
    a, h = rng.uniform(0, TAU, n), rng.uniform(0, 1, n)
    r = 0.86 + 0.16 * (1 - h) ** 3 + 0.02 * np.sin(a * 46)
    P = np.c_[r * np.sin(a), h * 1.35, r * np.cos(a)]
    N = np.c_[np.sin(a), 0 * a, np.cos(a)]
    C = paint(STRAW, n) * (0.8 + 0.3 * np.sin(a * 46))[:, None]
    return P, N, C, when("komo", h)


def bamboo(x, z, top, old=False, n=60000):
    # three stalks; "old" is what the blade will take
    r, slant = 0.23, 2.3
    a, y = rng.uniform(0, TAU, n), rng.uniform(1, top + 0.53, n)
    s, c = np.sin(a), np.cos(a)
    keep = (y > top - slant * r * c) == old
    s, c, y = s[keep], c[keep], y[keep]
    node = np.abs((y - top) % 0.62 - 0.31) < 0.035
    R = r * np.where(node, 1.10, 1.0)
    P = np.c_[x + R * s, y, z + R * c]
    N = np.c_[s, 0 * s, c]
    C = paint(GREEN, len(y)) * np.where(node, 1.6, 1.0)[:, None]
    return P, N, C, when("bamboo", (y - 1) / 4.1)


def cap(x, z, top, n=4000, r=0.23, slant=2.3):
    # still uncut: a flat top, waiting for midnight
    a, q = rng.uniform(0, TAU, n), np.sqrt(rng.uniform(0, 1, n))
    y = np.full(n, top + slant * r)
    P = np.c_[x + r * q * np.sin(a), y, z + r * q * np.cos(a)]
    N = np.tile([0, 0.9, 0.4], (n, 1))
    C = paint(GREEN, n) * 1.3
    return P, N, C, when("bamboo", (y - 1) / 4.1)


def pine(tufts=95, needles=40, dots=9):
    # needles burst outward from every twig
    a = np.arange(tufts) * 2.39996
    h = rng.uniform(0, 1, tufts)
    r = 0.50 + 0.52 * np.sin(np.pi * (0.25 + 0.6 * h))
    r = r * rng.uniform(0.72, 1.12, tufts)
    root = np.c_[r * np.sin(a), 1.25 + 0.95 * h, r * np.cos(a)]
    way = np.c_[np.sin(a), 0.35 + 0.9 * h, np.cos(a)]
    d = way[:, None] + rng.normal(0, 0.62, (tufts, needles, 3))
    d /= np.linalg.norm(d, axis=2, keepdims=True)
    u = np.linspace(0.05, 1, dots)[None, None, :, None]
    P = (root[:, None, None] + d[:, :, None] * u * 0.40)
    N = np.broadcast_to(d[:, :, None], P.shape)
    C = np.array([0.09, 0.36, 0.17]) * (0.25 + 1.1 * u)
    C = np.broadcast_to(C, P.shape) * rng.uniform(
        0.4, 1.7, (tufts, needles, 1, 1))
    T = np.broadcast_to(h[:, None, None], P.shape[:3])
    P, N, C = (m.reshape(-1, 3) for m in (P, N, C))
    return P, N, C, when("pine", T.ravel())


def rope(y, turns, n=16000, r=0.10):
    # three bands of twisted straw rope
    a, b = rng.uniform(0, TAU, n), rng.uniform(0, TAU, n)
    k = rng.integers(0, turns, n)
    R = 0.90 + r * np.cos(b)
    P = np.c_[R * np.sin(a), y + k * r * 1.8 + r * np.sin(b),
              R * np.cos(a)]
    N = np.c_[np.cos(b) * np.sin(a), np.sin(b),
              np.cos(b) * np.cos(a)]
    twist = 0.72 + 0.28 * np.sin(a * 14 + b)
    C = paint(CREAM, n) * twist[:, None]
    return P, N, C, when("rope", a / TAU)


def plum(a, y, r, color, i, n=4200, size=0.25):
    # five petals and a golden heart
    t, q = rng.uniform(0, TAU, n), np.sqrt(rng.uniform(0, 1, n))
    q = q * (0.62 + 0.38 * np.abs(np.cos(2.5 * t)))
    out = np.array([np.sin(a), 0.25, np.cos(a)])
    side = np.array([np.cos(a), 0, -np.sin(a)])
    P = np.outer(q * np.cos(t), side) * size
    P += np.outer(q * np.sin(t), [0, 1, 0]) * size
    P += out * r + [0, y - 0.25 * r, 0]
    P += np.outer(q * q, out) * 0.07
    N = np.tile(out, (n, 1))
    C = np.array(color) * (0.55 + 0.55 * q[:, None])
    C = np.where(q[:, None] < 0.2, GOLD, C)
    return P, N, C, when("plum", np.full(n, i))


def ribbon(n=5200, turns=4.0):
    # one thread of light, climbing
    u = np.sort(rng.uniform(0, 1, n))
    a, r = u * turns * TAU, 1.62 - 1.02 * u
    P = np.c_[r * np.sin(a), 0.25 + 4.3 * u, r * np.cos(a)]
    P += rng.normal(0, 0.012, (n, 3))
    C = paint(GOLD, n, 0.35) * 1.25
    return P, 0 * P, C, when("ribbon", u)


def slash(x, z, top, n=9000, r=0.23, slant=2.3):
    # one stroke, and the old year falls away
    a, q = rng.uniform(0, TAU, n), np.sqrt(rng.uniform(0, 1, n))
    s, c = r * q * np.sin(a), r * q * np.cos(a)
    P = np.c_[x + s, top - slant * c, z + c]
    N = np.tile([0, 0.40, 0.92], (n, 1))
    C = paint(CREAM, n) * np.where(q < 0.7, 0.42, 0.85)[:, None]
    return P, N, C, np.full(n, CAST["slash"][0])


def sunrise(t):
    # 0 is midnight, 1 is the first morning
    a, b = CAST["sunrise"]
    return ease((t - a) / (b - a)) * ease((25.8 - t) / 1.2)


def shade(N, base, shine=0.10):
    diff = np.clip(N @ LIGHT, 0, None)
    spec = np.clip(N @ HALF, 0, None) ** 24 * shine
    return base * (0.24 + 0.92 * diff)[:, None] + spec[:, None]


def build():
    stalks = [(0, -0.22, 4.55), (-0.33, 0.2, 3.7),
              (0.33, 0.2, 3.1)]
    solid = [komo()]
    solid += [bamboo(*s) for s in stalks]
    solid += [slash(*s) for s in stalks]
    solid += [rope(y, 1) for y in (0.32, 0.72, 1.12)]
    bloom = []
    for i in range(17):
        a, y = i * 2.39996, 1.35 + 0.85 * ((i * 0.618) % 1)
        color = [RED, WHITE, (1.0, 0.45, 0.58)][i % 3]
        r = 1.2 + i % 5 * 0.04
        bloom.append(plum(a, y, r, color, i / 17))
    join = lambda parts: [np.concatenate(p) for p in zip(*parts)]
    old = [bamboo(*s, old=True) for s in stalks]
    old += [cap(*s) for s in stalks]
    return [join(solid), pine(), join(bloom), ribbon(),
            join(old)]


def turn(t):
    # slow to a stop for midnight, then one proud turn
    if t < 12.3:
        return TAU / 10 * (0.5 - np.hypot(12.3 - t, 0.5))
    return TAU * ease((t - 12.9) / 5.7) + 0.12 * max(t - 18.6, 0)


def spin(P, t):
    c, s = np.cos(turn(t)), np.sin(turn(t))
    return P @ np.array([[c, 0, -s], [0, 1, 0], [s, 0, c]])
