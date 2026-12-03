// Pure DSP helpers. No Web Audio dependency so they can be tested in Node.

export type Channels = Float32Array[];

/** In-place iterative radix-2 FFT. re/im length must be a power of two. */
export function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

export function toMono(ch: Channels): Float32Array {
  if (ch.length === 1) return ch[0];
  const n = ch[0].length;
  const out = new Float32Array(n);
  const g = 1 / ch.length;
  for (const c of ch) for (let i = 0; i < n; i++) out[i] += c[i] * g;
  return out;
}

export function rms(x: Float32Array, start = 0, end = x.length): number {
  let s = 0;
  const a = Math.max(0, start | 0);
  const b = Math.min(x.length, end | 0);
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return b > a ? Math.sqrt(s / (b - a)) : 0;
}

export function peak(ch: Channels): number {
  let p = 0;
  for (const c of ch) for (let i = 0; i < c.length; i++) p = Math.max(p, Math.abs(c[i]));
  return p;
}

/** Nearest index to `idx` (within `radius`) where the mono signal crosses zero upward. */
export function nearestZeroCrossing(x: Float32Array, idx: number, radius: number): number {
  idx = Math.round(idx);
  for (let d = 0; d <= radius; d++) {
    for (const s of [idx + d, idx - d]) {
      if (s > 0 && s < x.length && x[s - 1] <= 0 && x[s] > 0) return s;
    }
  }
  return Math.max(0, Math.min(x.length, idx));
}

/** Copy a region and bake short fades so loops / one-shots never click. */
export function extract(
  ch: Channels,
  start: number,
  end: number,
  fadeIn: number,
  fadeOut: number,
  reverse = false,
): Channels {
  const a = Math.max(0, Math.floor(start));
  const b = Math.max(a + 1, Math.min(ch[0].length, Math.floor(end)));
  const n = b - a;
  return ch.map((c) => {
    const o = new Float32Array(n);
    if (reverse) for (let i = 0; i < n; i++) o[i] = c[b - 1 - i];
    else o.set(c.subarray(a, b));
    const fi = Math.min(fadeIn, n >> 1);
    const fo = Math.min(fadeOut, n >> 1);
    for (let i = 0; i < fi; i++) o[i] *= i / fi;
    for (let i = 0; i < fo; i++) o[n - 1 - i] *= i / fo;
    return o;
  });
}

/**
 * WSOLA time stretch. factor > 1 makes the audio longer, pitch unchanged.
 * Used for speed-independent pitch shifting (stretch then resample on playback).
 */
export function timeStretch(ch: Channels, factor: number, sampleRate: number): Channels {
  if (Math.abs(factor - 1) < 0.005) return ch.map((c) => c.slice());
  const inLen = ch[0].length;
  const N = sampleRate > 30000 ? 2048 : 1024;
  const Ha = N >> 1;
  const Hs = Ha / factor;
  const tol = N >> 2;
  const outLen = Math.max(N, Math.round(inLen * factor));
  const out = ch.map(() => new Float32Array(outLen + N));
  const norm = new Float32Array(outLen + N);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const mono = toMono(ch);
  const step = 4;
  let prevPos = 0;
  for (let k = 0; k * Ha < outLen; k++) {
    const outPos = k * Ha;
    const nominal = Math.round(k * Hs);
    let best = nominal;
    if (k > 0) {
      const natural = prevPos + Ha;
      let bestScore = -Infinity;
      for (let d = -tol; d <= tol; d += step) {
        const cand = nominal + d;
        if (cand < 0 || cand + N > inLen) continue;
        let s = 0;
        for (let i = 0; i < N; i += step * 2) {
          const ni = natural + i;
          if (ni >= inLen) break;
          s += mono[ni] * mono[cand + i];
        }
        if (s > bestScore) {
          bestScore = s;
          best = cand;
        }
      }
    }
    best = Math.max(0, Math.min(Math.max(0, inLen - 1), best));
    for (let c = 0; c < ch.length; c++) {
      const src = ch[c];
      const dst = out[c];
      for (let i = 0; i < N; i++) {
        const si = best + i;
        if (si >= inLen) break;
        dst[outPos + i] += src[si] * win[i];
      }
    }
    for (let i = 0; i < N; i++) norm[outPos + i] += win[i];
    prevPos = best;
  }
  return out.map((o) => {
    const r = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) r[i] = norm[i] > 1e-3 ? o[i] / norm[i] : o[i];
    return r;
  });
}

/** 16-bit PCM WAV encoder. */
export function encodeWav(ch: Channels, sampleRate: number): ArrayBuffer {
  const nc = ch.length;
  const n = ch[0].length;
  const buf = new ArrayBuffer(44 + n * nc * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  w(0, 'RIFF');
  v.setUint32(4, 36 + n * nc * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, nc, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * nc * 2, true);
  v.setUint16(32, nc * 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, n * nc * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nc; c++) {
      const s = Math.max(-1, Math.min(1, ch[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return buf;
}

/** Deterministic PRNG so MAGIC results can be reproduced from a seed. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Biquad lowpass/highpass/bandpass (RBJ) applied offline. */
export function biquad(
  x: Float32Array,
  type: 'lp' | 'hp' | 'bp',
  freq: number,
  q: number,
  sr: number,
): Float32Array {
  const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  let b0: number, b1: number, b2: number;
  if (type === 'lp') {
    b0 = (1 - cos) / 2;
    b1 = 1 - cos;
    b2 = b0;
  } else if (type === 'hp') {
    b0 = (1 + cos) / 2;
    b1 = -(1 + cos);
    b2 = b0;
  } else {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  const y = new Float32Array(x.length);
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    const yi = (b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = xi;
    y2 = y1;
    y1 = yi;
    y[i] = yi;
  }
  return y;
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
