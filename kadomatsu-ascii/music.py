"""Original wafu soundtrack for render.py, synthesised from scratch.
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
    for _ in range(int(3 - 2 * bright)): ex = (ex + np.roll(ex, 1)) / 2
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
    x[:60] *= np.linspace(0, 1, 60)
    x *= np.minimum(1, (dur - t) / .15)
    return x / np.abs(x).max()


def shaku(m, dur, scoop=1.0):
    t = np.arange(int(dur * SR)) / SR
    vib = .28 * np.clip((t - .35) / .6, 0, 1) * np.sin(2 * np.pi * 5.1 * t)
    ph = 2 * np.pi * np.cumsum(hz(m + vib - scoop * np.exp(-t / .07))) / SR
    env = np.minimum(1, t / .11) * np.minimum(1, (dur - t) / .22) * (1 + .12 * np.sin(2 * np.pi * 5.1 * t))
    tone = np.sin(ph) + .34 * np.sin(2 * ph) + .16 * np.sin(3 * ph) + .05 * np.sin(4 * ph)
    F = np.fft.rfft(rng.normal(0, 1, len(t))); fr = np.fft.rfftfreq(len(t), 1 / SR)
    air = np.fft.irfft(F * np.exp(-((fr - 2.1 * hz(m)) / (1.1 * hz(m))) ** 2), len(t))
    air /= np.abs(air).max()
    return (tone * .6 + air * (.16 + .6 * np.exp(-t / .06))) * env


def taiko(f=62, dur=1.5, hard=1.0):
    t = np.arange(int(dur * SR)) / SR
    ph = 2 * np.pi * np.cumsum(f * (1 + .9 * np.exp(-t / .028))) / SR
    skin = np.sin(ph) * np.exp(-t / .38) + .45 * np.sin(1.59 * ph) * np.exp(-t / .16) + .25 * np.sin(2.3 * ph) * np.exp(-t / .09)
    slap = np.convolve(rng.normal(0, 1, len(t)), np.ones(14) / 14, "same") * np.exp(-t / .014)
    return np.tanh((skin + slap * 1.6 * hard) * 1.3)


def rim():
    t = np.arange(int(.16 * SR)) / SR
    return (np.sin(2 * np.pi * 1150 * t) + .6 * np.sin(2 * np.pi * 1790 * t)) * np.exp(-t / .018)


def bell(f=98, dur=8):
    """Temple bell: inharmonic partials, each pair slightly detuned so it beats."""
    t = np.arange(int(dur * SR)) / SR; x = 0 * t
    for r, a, d in [(1, 1, 4.5), (2.0, .75, 3.2), (2.74, .5, 2.0), (3.76, .38, 1.3), (5.4, .25, .8), (6.9, .15, .4)]:
        x += a * np.exp(-t / d) * (np.sin(2 * np.pi * f * r * t) + .6 * np.sin(2 * np.pi * (f * r + .9) * t))
    return x * np.minimum(1, t / .004) * np.minimum(1, (dur - t) / .5) / 3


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


# D miyako-bushi for the old year, D major pentatonic for the new one
MIYAKO = [m + o for o in (50, 62, 74) for m in (0, 1, 5, 7, 8)]
BRIGHT = [m + o for o in (50, 62, 74) for m in (0, 2, 4, 7, 9)]

# --- 31 December: bell, sparse koto, a distant flute
put(bell(), .15, .55, 0, .5)
phrase([(-20, 62), (-18.5, 69), (-18, 70, 2.6, 1.0), (-17, 69), (-16, 67), (-15.5, 63), (-15, 62),
        (-14, 74), (-13.5, 70), (-13, 69), (-12, 67), (-11.5, 69), (-11, 70, 2.6, 1.0), (-10, 69), (-9.5, 67),
        (-9, 63), (-8, 62), (-7.5, 63), (-7, 67), (-6.5, 69), (-6, 70), (-5.5, 74), (-5, 75, 2.4, 1.0)], koto, .34, -.2)
phrase([(-20, 50), (-16, 55), (-12, 50), (-8, 46), (-6, 51), (-4, 57)], lambda m: koto(m, 3.6, bright=.2), .34, .15)
phrase([(-16, 81, 1.5), (-13.2, 82, .5, .3), (-12.2, 81, 1.9), (-8, 79, .9), (-6.3, 82, .55, .3), (-5.3, 81, 2.0)], shaku, .13, .35, .6)
for b in (-20, -16, -12, -8): put(taiko(55, hard=.4), at(b), .30, 0, .35)
for b in (-18, -14, -10, -8.5): put(rim(), at(b), .10, .4, .5)
# drum roll that tightens, then a breath of silence before midnight
b, gap = -6.0, 1.0
while b < -.75:
    put(taiko(70 + 2 * (b + 6), .7, .6), at(b), .14 + .34 * ((b + 6) / 5.3) ** 1.5, .15 * np.sin(b * 9), .25)
    b += gap; gap = max(gap * .84, .115)
gliss(-2.4, -.7, MIYAKO, .20)

# --- midnight
put(bell(73.4), at(0), .60, 0, .5); put(taiko(50, 2.2), at(0), .95, 0, .4); put(suzu(1.0), at(0), .22, .3, .5)
for m in (50, 57, 62, 66, 69, 74): put(koto(m, 3.5, bright=.9), at(0) + (m - 50) * .0025, .26, (m - 62) / 24, .4)

# --- 1 January: a tune over running koto
arp = {0: (62, 69, 74, 69), 4: (59, 66, 71, 66), 8: (55, 62, 71, 62), 12: (57, 64)}
for b0, ns in arp.items():
    for k in range(8 if b0 < 12 else 2):
        put(koto(ns[k % len(ns)], 1.4, bright=.35), at(b0 + k / 2), .17, .35, .3)
phrase([(0, 38), (2, 45), (4, 47), (6, 42), (8, 43), (10, 38), (12, 45)], lambda m: koto(m + 12, 2.5, bright=.2), .36, 0)
tune = [(1, 78), (1.5, 81), (2, 83), (3, 81), (3.5, 78), (4, 76), (4.5, 78), (5, 81), (6, 78), (6.5, 76),
        (7, 74), (7.5, 76), (8, 78), (9, 83), (9.5, 81), (10, 86), (11, 83), (11.5, 81), (12, 81), (12.5, 83)]
phrase(tune, lambda m: koto(m, 2.2, bright=.8), .30, -.25)
phrase([(1, 78, .75), (2, 83, .95), (3, 81, .5), (4, 76, .5), (5, 81, 1.0, .5), (7, 74, .5), (8, 78, 1.0),
        (10, 86, 1.0, .6), (11, 83, .5), (12, 81, 1.0)], shaku, .13, .3, .5)
for b in range(1, 13):
    put(taiko(58, 1.1, .8), at(b), .52 if b % 4 == 0 else .30 if b % 2 == 0 else .0, 0, .25)
    put(taiko(120, .35, 1.0), at(b + .5), .15, .3, .2)
    if b % 4 == 3: put(taiko(120, .35), at(b + .75), .13, .3, .2)
for b in range(7, 13): put(suzu(), at(b), .15, -.5 + (b - 7) * .1, .4)      # the sheep

# --- scatter, message, paper plane
put(taiko(50, 2.0), at(13), .75, 0, .45); put(suzu(1.0), at(13), .18, 0, .5)
gliss(13, 14.6, BRIGHT[::-1], .20)
phrase([(15, 74), (15.5, 78), (16, 81), (17, 83, 2.6, 0), (18, 81), (18.5, 78), (19, 76), (20, 78), (20.5, 81)],
       lambda m, d=3.0, b=0: koto(m, d, b, .6), .30, -.2, .45)
phrase([(15, 50), (17, 55), (19, 57)], lambda m: koto(m, 3.5, bright=.2), .36, .1, .4)
phrase([(16, 81, 1.0), (18, 78, .5), (19, 76, 1.05, .5)], shaku, .12, .3, .6)
gliss(21, 22.3, BRIGHT[5:] + [86], .20); put(suzu(1.2), at(21), .2, .5, .6)
for m in (50, 57, 62, 66, 69, 74, 86): put(koto(m, 3.0, bright=.6), at(22.6) + (m - 50) * .004, .24, (m - 64) / 24, .5)
put(taiko(50, 1.8, .4), at(22.6), .45, 0, .5); put(bell(146.8, 4), at(22.6), .12, 0, .5)

# --- hall reverb and mix
L = int(2.4 * SR); tt = np.arange(L) / SR
ir = rng.normal(0, 1, (L, 2)) * np.exp(-tt / .5)[:, None]
k = np.ones(6) / 6
ir = np.stack([np.convolve(ir[:, c], k, "same") for c in (0, 1)], 1)
ir[:int(.018 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum(0))
n = 2 ** int(np.ceil(np.log2(len(wet) + L)))
rev = np.fft.irfft(np.fft.rfft(wet, n, 0) * np.fft.rfft(ir, n, 0), n, 0)[:N]
mix = dry[:N] + rev * .9
F = np.fft.rfft(mix, axis=0); fr = np.fft.rfftfreq(N, 1 / SR)
mix = np.fft.irfft(F * (fr ** 4 / (fr ** 4 + 32 ** 4))[:, None], N, 0)
t = np.arange(N) / SR
# hold the breath just before midnight; lift the quiet closing message
mix *= np.interp(t, [0, 12.02, 12.2, 12.385, 12.395, 20.2, 21.0, 24.6, 25], [1, 1, .1, .06, 1, 1, 1.5, 1.5, 1.2])[:, None]
mix *= np.clip((DUR - .03 - t) / 1.1, 0, 1)[:, None] ** 1.5
mix = np.tanh(mix / np.abs(mix).max() * 1.7) * .84

if __name__ == "__main__":
    with wave.open(sys.argv[1], "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((mix * 32767).astype("<i2").tobytes())
