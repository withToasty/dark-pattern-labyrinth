"""Original, cheerful wafu soundtrack for render.py, synthesised from scratch.
  python3 music.py out.wav
Beat 0 is midnight (12.4 s). One beat is 0.55 s, so the sheep lands on beats
7-12, the kadomatsu scatters on 13 and the paper plane leaves on 21.
"""
import sys, wave
import numpy as np

SR, DUR, MID, BEAT = 48000, 26.0, 12.4, 0.55
rng = np.random.default_rng(2027)
N = int(SR * DUR)
dry, wet = np.zeros((N + SR * 8, 2)), np.zeros((N + SR * 8, 2))
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
at = lambda beat: MID + beat * BEAT


def put(x, t, gain=1.0, pan=0.0, send=0.3):
    i = int(t * SR)
    if i < 0 or i >= N: return
    a = (pan + 1) * np.pi / 4
    st = x[:, None] * gain * np.array([np.cos(a), np.sin(a)])
    dry[i:i + len(x)] += st[:len(dry) - i]
    wet[i:i + len(x)] += st[:len(dry) - i] * send


def koto(m, dur=2.6, bend=0.0, bright=0.5):
    """Plucked string (Karplus-Strong), resampled to exact pitch."""
    f = hz(m); p = int(SR / f)
    n = int(dur * SR * 1.1)
    ex = rng.uniform(-1, 1, p)
    for _ in range(int(16 - 13 * bright)): ex = (ex + np.roll(ex, 1)) / 2
    ex -= np.roll(ex, max(int(p * .13), 1)) * .9          # pluck near the bridge
    ex -= ex.mean()
    y = np.zeros(n + 2 * p); y[:p] = ex
    loss = .5 ** (1 / (f * (.55 + 60 / f)))
    for i in range(p, n, p):
        a = y[i - p:i]; b = np.r_[y[i - p - 1] if i > p else a[-1], a[:-1]]
        y[i:i + p] = loss * (.62 * a + .38 * b)
    t = np.arange(int(dur * SR)) / SR
    ratio = f * (p + .38) / SR * 2 ** (bend * np.exp(-((t - .28) / .13) ** 2) / 12)
    x = np.interp(np.cumsum(ratio), np.arange(len(y)), y)
    x[:240] *= np.sin(np.linspace(0, np.pi / 2, 240)) ** 2
    x *= np.minimum(1, (dur - t) / .15)
    x = np.tanh(x / np.abs(x).max() * 1.6)               # round off the attack
    return x / np.abs(x).max() * .85


def taiko(f=62, dur=1.5, hard=1.0):
    t = np.arange(int(dur * SR)) / SR
    ph = 2 * np.pi * np.cumsum(f * (1 + .9 * np.exp(-t / .028))) / SR
    skin = np.sin(ph) * np.exp(-t / .38) + .45 * np.sin(1.59 * ph) * np.exp(-t / .16) + .25 * np.sin(2.3 * ph) * np.exp(-t / .09)
    slap = np.convolve(rng.normal(0, 1, len(t)), np.ones(14) / 14, "same") * np.exp(-t / .014)
    return np.tanh((skin + slap * 1.6 * hard) * 1.3)


def rim():
    t = np.arange(int(.16 * SR)) / SR
    return (np.sin(2 * np.pi * 1150 * t) + .6 * np.sin(2 * np.pi * 1790 * t)) * np.exp(-t / .018)


def suzu(dur=.7):
    t = np.arange(int(dur * SR)) / SR; x = 0 * t
    for _ in range(16):
        o = rng.uniform(0, .10); f = rng.uniform(4200, 9500); u = np.clip(t - o, 0, None)
        x += (t > o) * np.sin(2 * np.pi * f * u) * np.exp(-u / rng.uniform(.05, .2))
    return x / 8


def phrase(notes, fn, gain, pan, send=.3):
    for beat, m, *rest in notes: put(fn(m, *rest), at(beat), gain * rng.uniform(.88, 1.05), pan, send)


def gliss(b0, b1, scale, gain):
    for k, m in enumerate(scale):
        u = k / (len(scale) - 1)
        put(koto(m, 2.0, bright=.8), at(b0 + (b1 - b0) * u), gain * (.55 + .45 * u), -.5 + u, .4)


def fue(m, dur, scoop=.5):
    """Festival flute: bright, little breath, quick light vibrato."""
    t = np.arange(int(dur * SR)) / SR
    vib = .16 * np.clip((t - .15) / .3, 0, 1) * np.sin(2 * np.pi * 6 * t)
    ph = 2 * np.pi * np.cumsum(hz(m + vib - scoop * np.exp(-t / .025))) / SR
    env = np.minimum(1, t / .025) * np.minimum(1, (dur - t) / .07)
    air = rng.normal(0, 1, len(t)) * (.02 + .16 * np.exp(-t / .02))
    return (np.sin(ph) + .28 * np.sin(2 * ph) + .10 * np.sin(3 * ph) + air) * env


def kane(open_=True):
    """Small hand gong of the matsuri band: chan / chiki."""
    t = np.arange(int(.5 * SR)) / SR
    x = sum(a * np.sin(2 * np.pi * f * t) for f, a in [(2093, 1), (3310, .7), (4870, .5), (6700, .3)])
    return x * np.exp(-t / (.13 if open_ else .025)) / 2


def clap():
    t = np.arange(int(.2 * SR)) / SR
    e = sum(np.where(t >= o, np.exp(-np.clip(t - o, 0, 1) / d), 0) for o, d in [(0, .006), (.011, .006), (.021, .045)])
    n = rng.normal(0, 1, len(t))
    return (n - np.convolve(n, np.ones(24) / 24, "same")) * e / 2.5


def groove(b0, b1, level):
    """don, doko-don: taiko and bass drum with kane chatter and claps."""
    for b in range(b0, b1):
        put(taiko(66, .8, .9), at(b), (.62 if b % 2 == 0 else .34) * level, 0, .15)
        for o, g in ((.5, .25), (.75, .19)): put(taiko(150, .25), at(b + o), g * level, .3, .15)
        put(kane(), at(b), .055 * level, .45, .2)
        for o in (.5, .75): put(kane(False), at(b + o), .06 * level, .45, .2)
        if b % 2: put(clap(), at(b), .26 * level, -.25, .25)


def comp(b0, b1, chord, gain):
    """Bouncing koto: bass on the beat, chord on the off-beat."""
    b = b0
    while b < b1:
        put(koto(chord[0] + (0 if int(b - b0) % 2 == 0 else 7), .9, bright=.4), at(b), gain * 1.5, 0, .15)
        for k, m in enumerate(chord[1:]):
            put(koto(m, .7, bright=.6), at(b + .5) + k * .006, gain * .62, .35, .2)
        b += 1


pluck = lambda m, d=1.5: koto(m, d, bright=.9)

# major pentatonic all the way: D for the old year, up to E for the new one
SCALE_D = [m + o for o in (62, 74) for m in (0, 2, 4, 7, 9)] + [86]
SCALE_E = [m + 2 for m in SCALE_D]

# --- 31 December: a light, skipping tune that keeps adding players
for b0, b1, c in [(-22, -18, (50, 66, 69, 74)), (-18, -14, (47, 66, 71, 74)), (-14, -10, (55, 67, 71, 74)),
                  (-10, -6, (45, 64, 69, 73)), (-6, -3, (55, 67, 71, 74)), (-3, -1, (47, 63, 66, 71))]:
    comp(b0, b1, c, .24)
tune_a = [(-22, 81), (-21.5, 78), (-21, 81), (-20.5, 83), (-20, 86), (-19, 83), (-18.5, 81),
          (-18, 83), (-17.5, 81), (-17, 78), (-16.5, 81), (-16, 83), (-15, 78), (-14.5, 76),
          (-14, 83), (-13.5, 86), (-13, 83), (-12.5, 81), (-12, 83), (-11.5, 86), (-11, 90), (-10.5, 88),
          (-10, 88), (-9.5, 85), (-9, 81), (-8.5, 85), (-8, 88), (-7.5, 90), (-7, 88), (-6.5, 85),
          (-6, 86), (-5.5, 83), (-5, 86), (-4.5, 90), (-4, 91), (-3.5, 90)]
phrase(tune_a[:7], lambda m: koto(m, 1.6, bright=.3), .27, -.2, .35)      # come in gently
phrase(tune_a[7:], lambda m: koto(m, 1.5, bright=.6), .34, -.2, .25)
phrase([(-14, 83, .5), (-13, 83, .25), (-12.5, 81, .25), (-12, 83, .25), (-11.5, 86, .25), (-11, 90, .5),
        (-10, 88, .5), (-9, 81, .25), (-8.5, 85, .25), (-8, 88, .25), (-7.5, 90, .25), (-7, 88, .5),
        (-6, 86, .5), (-5, 86, .25), (-4.5, 90, .25), (-4, 91, .7)], fue, .10, .3, .35)
for b in range(-21, -14):                           # soft taiko from the start
    put(taiko(66, .9, .25), at(b), (.34 if b % 2 == 0 else .20) * min(1, .55 + (b + 21) * .1), 0, .2)
    if b % 2: put(taiko(130, .3, .3), at(b + .5), .13, .3, .2)
for b in range(-22, -14): put(rim(), at(b + .5), .07, .4, .3)
for b in range(-18, -14): put(clap(), at(b), .16 if b % 2 else 0, -.25, .25)
groove(-14, -6, .8); groove(-6, -3, .95)
b, gap = -3.0, .25                                  # quick roll, then a tiny breath
while b < -.7:
    put(taiko(90 + 14 * (b + 3), .4, .9), at(b), .28 + .13 * (b + 3), .2 * np.sin(b * 9), .15)
    b += gap; gap = max(gap * .95, .125)
gliss(-2.4, -.7, SCALE_E, .30)

# --- midnight, one step brighter
put(taiko(60, 1.6), at(0), 1.25, 0, .25); put(taiko(95, .9), at(0), .5, .2, .25); put(suzu(1.0), at(0), .30, .3, .4); put(kane(), at(0), .16, -.3, .4)
for m in (52, 59, 64, 68, 71, 76, 80, 83, 88): put(koto(m, 2.5, bright=1), at(0) + (m - 52) * .0015, .24, (m - 70) / 30, .3)
for b0, b1, c in [(0, 4, (52, 68, 71, 76)), (4, 6, (47, 66, 71, 75)), (6, 8, (49, 68, 73, 76)),
                  (8, 10, (57, 69, 73, 76)), (10, 12, (47, 66, 71, 75)), (12, 13, (52, 68, 71, 76))]:
    comp(b0, b1, c, .26)
tune_b = [(.5, 80), (1, 83), (1.5, 85), (2, 88), (2.5, 85), (3, 83), (3.5, 85),
          (4, 83), (4.5, 80), (5, 78), (5.5, 80), (6, 85), (6.5, 83), (7, 80), (7.5, 83),
          (8, 85), (8.5, 88), (9, 90), (9.5, 88), (10, 90), (10.5, 92), (11, 90), (11.5, 87),
          (12, 88), (12.5, 92)]
phrase(tune_b, pluck, .36, -.2, .25)
phrase([(b, m, .26 if b != 2 else .28) for b, m in tune_b], fue, .115, .3, .35)
groove(1, 13, 1.0)
for b in range(7, 13): put(suzu(), at(b), .20, -.5 + (b - 7) * .1, .3)      # the sheep

# --- scatter, message (still skipping, just lighter), paper plane
put(taiko(60, 1.4), at(13), .70, 0, .3); put(suzu(1.0), at(13), .24, 0, .4)
gliss(13, 14, SCALE_E[::-1], .26)
for b0, b1, c in [(14, 16, (57, 69, 73, 76)), (16, 18, (52, 68, 71, 76)), (18, 20, (57, 69, 73, 76)), (20, 22, (47, 66, 71, 75))]:
    comp(b0, b1, c, .24)
tune_c = [(14, 85), (14.5, 83), (15, 85), (15.5, 88), (16, 83), (17, 80), (17.5, 83),
          (18, 85), (18.5, 83), (19, 85), (19.5, 88), (20, 90), (20.5, 87), (21, 90)]
phrase(tune_c, pluck, .36, -.2, .3)
phrase([(b, m, .45 if b in (16, 21) else .26) for b, m in tune_c], fue, .09, .3, .4)
groove(14, 21, .7)
gliss(21, 22.2, SCALE_E, .28); put(suzu(1.0), at(21), .24, .5, .4)
for m in (52, 59, 64, 68, 71, 76, 83, 88): put(koto(m, 2.4, bright=.9), at(22.5) + (m - 52) * .002, .28, (m - 70) / 30, .35)
put(taiko(60, 1.2), at(22.5), .6, 0, .3); put(suzu(1.0), at(22.5), .24, -.2, .4); put(kane(), at(22.5), .12, .3, .4)

# --- the blade: a short airy swish, then a soft ring
t = np.arange(int(.22 * SR)) / SR
air = np.convolve(rng.normal(0, 1, len(t)), np.ones(5) / 5, "same")
put(air * np.sin(np.pi * t / .22) ** 2, at(0) - .05, .22, .2, .3)
t = np.arange(int(1.2 * SR)) / SR
ring = sum(np.sin(2 * np.pi * f * t) * np.exp(-t / d) for f, d in [(2637, .35), (3951, .22), (5274, .14)])
put(ring * np.minimum(1, t / .006), at(0), .05, .2, .5)

# --- hall reverb and mix
L = int(2.4 * SR); tt = np.arange(L) / SR
ir = rng.normal(0, 1, (L, 2)) * np.exp(-tt / .28)[:, None]
k = np.ones(6) / 6
ir = np.stack([np.convolve(ir[:, c], k, "same") for c in (0, 1)], 1)
ir[:int(.018 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum(0))
n = 2 ** int(np.ceil(np.log2(len(wet) + L)))
rev = np.fft.irfft(np.fft.rfft(wet, n, 0) * np.fft.rfft(ir, n, 0), n, 0)[:N]
mix = dry[:N] + rev * .9
F = np.fft.rfft(mix, axis=0); fr = np.fft.rfftfreq(N, 1 / SR)
mix = np.fft.irfft(F * (fr ** 4 / (fr ** 4 + 32 ** 4))[:, None], N, 0)
t = np.arange(N) / SR
# hold the breath just before midnight; lift the closing message a little
mix *= np.interp(t, [0, .25, 2.6], [.45, .5, 1])[:, None]       # ease in
mix *= np.interp(t, [0, 12.02, 12.2, 12.385, 12.395, 19.6, 20.4], [1, 1, .1, .06, 1, 1, 1.15])[:, None]
mix *= np.clip((DUR - .03 - t) / 1.1, 0, 1)[:, None] ** 1.5
mix = np.tanh(mix / np.abs(mix).max() * 2.7) * .74

if __name__ == "__main__":
    with wave.open(sys.argv[1], "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((mix * 32767).astype("<i2").tobytes())
