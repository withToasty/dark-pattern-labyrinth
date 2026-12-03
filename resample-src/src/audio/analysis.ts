// Offline music analysis: tempo, beat grid, downbeat, key, sample candidates.
import { Channels, NOTE_NAMES, fft, rms, toMono } from './dsp';

export interface KeyInfo {
  root: number; // pitch class 0-11
  minor: boolean;
  name: string;
  confidence: number;
}

export interface Analysis {
  duration: number;
  bpm: number;
  firstBeat: number; // seconds of the first beat in the grid
  downbeatPhase: number; // index (0-3) of the beat that starts a bar
  beatDur: number;
  barDur: number;
  key: KeyInfo;
  confidence: number; // tempo confidence 0-1
  onset: Float32Array; // onset strength envelope
  fps: number;
}

const HOP = 512;

function onsetEnvelope(mono: Float32Array, sr: number) {
  // Three-band energy flux using cheap one-pole filters.
  const frames = Math.floor(mono.length / HOP);
  const low = new Float32Array(frames);
  const high = new Float32Array(frames);
  const aLow = Math.exp((-2 * Math.PI * 150) / sr);
  let lp = 0;
  let prev = 0;
  for (let f = 0; f < frames; f++) {
    let el = 0;
    let eh = 0;
    const base = f * HOP;
    for (let i = 0; i < HOP; i++) {
      const x = mono[base + i];
      lp = (1 - aLow) * x + aLow * lp;
      const d = x - prev;
      prev = x;
      el += lp * lp;
      eh += d * d;
    }
    low[f] = Math.log(1 + 1000 * el);
    high[f] = Math.log(1 + 1000 * eh);
  }
  const env = new Float32Array(frames);
  const lowFlux = new Float32Array(frames);
  for (let f = 1; f < frames; f++) {
    const dl = Math.max(0, low[f] - low[f - 1]);
    const dh = Math.max(0, high[f] - high[f - 1]);
    lowFlux[f] = dl;
    env[f] = dl + dh;
  }
  // Remove slowly varying mean so sustained loud parts don't dominate.
  const w = Math.round((0.4 * sr) / HOP);
  const out = new Float32Array(frames);
  let acc = 0;
  for (let f = 0; f < frames; f++) {
    acc += env[f];
    if (f >= 2 * w) acc -= env[f - 2 * w];
    const c = f - w;
    if (c >= 0) out[c] = Math.max(0, env[c] - acc / (2 * w));
  }
  return { env: out, lowFlux, fps: sr / HOP };
}

function sampleAt(env: Float32Array, pos: number): number {
  const i = Math.floor(pos);
  if (i < 0 || i + 1 >= env.length) return 0;
  const t = pos - i;
  // take the max of the neighbourhood so slight drift still counts
  const a = env[i] * (1 - t) + env[i + 1] * t;
  return Math.max(a, env[i], env[i + 1]);
}

function gridScore(env: Float32Array, period: number, phase: number): number {
  let s = 0;
  let n = 0;
  for (let p = phase; p < env.length; p += period) {
    s += sampleAt(env, p);
    // off-beat (8th) contributes a little: real grooves have energy there too
    s += 0.25 * sampleAt(env, p + period / 2);
    n++;
  }
  return n ? s / n : 0;
}

export function estimateTempo(env: Float32Array, fps: number) {
  // Autocorrelation over plausible beat periods with a perceptual tempo prior.
  const minBpm = 60;
  const maxBpm = 180;
  const minLag = Math.floor((60 / maxBpm) * fps);
  const maxLag = Math.ceil((60 / minBpm) * fps);
  const acf = new Float32Array(maxLag * 4 + 2);
  for (let lag = minLag; lag <= Math.min(maxLag * 4, env.length - 1); lag++) {
    let s = 0;
    for (let i = 0; i + lag < env.length; i++) s += env[i] * env[i + lag];
    acf[lag] = s / (env.length - lag);
  }
  let best = 0;
  let bestLag = Math.round((60 / 100) * fps);
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * fps) / lag;
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 105) / 0.6, 2));
    const s = (acf[lag] + 0.5 * (acf[lag * 2] || 0) + 0.25 * (acf[lag * 4] || 0)) * prior;
    if (s > best) {
      best = s;
      bestLag = lag;
    }
  }
  // Refine with a full-track comb search around the coarse estimate.
  const coarse = (60 * fps) / bestLag;
  let bestBpm = coarse;
  let bestPhase = 0;
  let bestScore = -1;
  for (let bpm = coarse * 0.96; bpm <= coarse * 1.04; bpm += 0.05) {
    const period = (60 * fps) / bpm;
    for (let ph = 0; ph < period; ph += 1) {
      const s = gridScore(env, period, ph);
      if (s > bestScore) {
        bestScore = s;
        bestBpm = bpm;
        bestPhase = ph;
      }
    }
  }
  // Most produced music sits on integer BPM: snap if close and not worse.
  const rounded = Math.round(bestBpm);
  if (Math.abs(rounded - bestBpm) < 0.35) {
    const period = (60 * fps) / rounded;
    let s2 = -1;
    let ph2 = 0;
    for (let ph = 0; ph < period; ph += 0.5) {
      const s = gridScore(env, period, ph);
      if (s > s2) {
        s2 = s;
        ph2 = ph;
      }
    }
    if (s2 > bestScore * 0.97) {
      bestBpm = rounded;
      bestPhase = ph2;
      bestScore = s2;
    }
  }
  let mean = 0;
  for (let i = 0; i < env.length; i++) mean += env[i];
  mean /= Math.max(1, env.length);
  const confidence = Math.max(0, Math.min(1, (bestScore / (mean * 1.25 + 1e-9) - 1) / 2));
  return { bpm: bestBpm, phaseFrames: bestPhase, confidence };
}

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function corr(a: number[], b: number[]): number {
  const ma = a.reduce((x, y) => x + y) / 12;
  const mb = b.reduce((x, y) => x + y) / 12;
  let n = 0,
    da = 0,
    db = 0;
  for (let i = 0; i < 12; i++) {
    n += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return n / Math.sqrt(da * db + 1e-12);
}

/** Pitch-class profile of a region using a downsampled FFT. */
export function chroma(
  mono: Float32Array,
  sr: number,
  start: number,
  end: number,
  fmin = 55,
  fmax = 2000,
  maxFrames = 80,
): number[] {
  const ds = Math.max(1, Math.round(sr / 11025));
  const dsr = sr / ds;
  const N = 4096;
  const span = N * ds;
  const a = Math.max(0, Math.floor(start));
  const b = Math.min(mono.length, Math.floor(end));
  const out = new Array(12).fill(0);
  if (b - a < span / 2) return out;
  const count = Math.max(1, Math.min(maxFrames, Math.floor((b - a) / span) * 2));
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const binMap: number[] = [];
  for (let k = 1; k < N / 2; k++) {
    const f = (k * dsr) / N;
    binMap[k] = f >= fmin && f <= fmax ? (Math.round(69 + 12 * Math.log2(f / 440)) % 12 + 12) % 12 : -1;
  }
  for (let fi = 0; fi < count; fi++) {
    const pos = a + Math.floor(((b - a - span) * fi) / Math.max(1, count - 1));
    for (let i = 0; i < N; i++) {
      let s = 0;
      const p = pos + i * ds;
      for (let j = 0; j < ds; j++) s += mono[p + j] || 0;
      re[i] = (s / ds) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 1; k < N / 2; k++) {
      const pc = binMap[k];
      if (pc >= 0) out[pc] += Math.sqrt(Math.hypot(re[k], im[k]));
    }
  }
  return out;
}

export function estimateKey(ch: number[]): KeyInfo {
  let best = -2;
  let root = 0;
  let minor = true;
  const scores: number[] = [];
  for (let r = 0; r < 12; r++) {
    const rot = ch.map((_, i) => ch[(i + r) % 12]);
    const cm = corr(rot, MAJOR);
    const cn = corr(rot, MINOR);
    scores.push(cm, cn);
    if (cm > best) {
      best = cm;
      root = r;
      minor = false;
    }
    if (cn > best) {
      best = cn;
      root = r;
      minor = true;
    }
  }
  scores.sort((x, y) => y - x);
  return {
    root,
    minor,
    name: `${NOTE_NAMES[root]}${minor ? 'm' : ''}`,
    confidence: Math.max(0, Math.min(1, (scores[0] - scores[1]) * 8 + scores[0] * 0.3)),
  };
}

/** Most prominent bass pitch class of a region (used to keep bass/chord pads in tune). */
export function bassRoot(mono: Float32Array, sr: number, start: number, end: number): number | null {
  const c = chroma(mono, sr, start, end, 40, 260, 12);
  const total = c.reduce((x, y) => x + y, 0);
  if (total <= 0) return null;
  let bi = 0;
  for (let i = 1; i < 12; i++) if (c[i] > c[bi]) bi = i;
  return c[bi] / total > 0.13 ? bi : null;
}

export function analyze(ch: Channels, sr: number): Analysis {
  const mono = toMono(ch);
  const maxLen = Math.min(mono.length, Math.floor(sr * 150));
  const part = mono.subarray(0, maxLen);
  const { env, lowFlux, fps } = onsetEnvelope(part, sr);
  let bpm = 90;
  let phaseFrames = 0;
  let confidence = 0;
  if (env.length > fps * 4) {
    const t = estimateTempo(env, fps);
    bpm = t.bpm;
    phaseFrames = t.phaseFrames;
    confidence = t.confidence;
  }
  // Fold into a comfortable range for sampling.
  while (bpm < 70) bpm *= 2;
  while (bpm > 160) bpm /= 2;
  const beatDur = 60 / bpm;
  const firstBeat = phaseFrames / fps;
  // Downbeat: which of the 4 beat phases carries the most low-end attack (kick).
  const period = beatDur * fps;
  let downbeatPhase = 0;
  let bestLow = -1;
  for (let s = 0; s < 4; s++) {
    let sum = 0;
    for (let p = phaseFrames + s * period; p < lowFlux.length; p += 4 * period) {
      sum += sampleAt(lowFlux, p);
    }
    if (sum > bestLow) {
      bestLow = sum;
      downbeatPhase = s;
    }
  }
  const key = estimateKey(chroma(mono, sr, 0, mono.length));
  return {
    duration: mono.length / sr,
    bpm,
    firstBeat,
    downbeatPhase,
    beatDur,
    barDur: beatDur * 4,
    key,
    confidence,
    onset: env,
    fps,
  };
}

export interface SliceSpot {
  start: number; // seconds
  end: number;
  kind: 'loop' | 'chop';
}

/** All bar start times. */
export function barStarts(a: Analysis): number[] {
  const out: number[] = [];
  let t = a.firstBeat + a.downbeatPhase * a.beatDur;
  while (t - a.barDur >= 0) t -= a.barDur;
  for (; t < a.duration; t += a.barDur) if (t >= 0) out.push(t);
  return out;
}

export function loopBars(a: Analysis): number {
  return a.barDur < 2.2 ? 2 : 1;
}

/**
 * Choose 4 loop regions (bar-aligned) and 4 one-shot chops (beat-aligned).
 * `rand` lets MAGIC pick different but still musical regions.
 */
export function pickSlices(
  a: Analysis,
  mono: Float32Array,
  sr: number,
  rand: () => number = () => 0.5,
  jitter = 0,
): SliceSpot[] {
  const bars = barStarts(a);
  const lb = loopBars(a);
  const loopLen = a.barDur * lb;
  const cands = bars
    .filter((t) => t + loopLen <= a.duration - 0.05)
    .map((t) => ({ t, e: rms(mono, t * sr, (t + loopLen) * sr) }));
  const spots: SliceSpot[] = [];
  if (cands.length) {
    const sorted = [...cands].map((c) => c.e).sort((x, y) => x - y);
    const median = sorted[sorted.length >> 1] || 0;
    const scored = cands
      .filter((c) => c.e > median * 0.45)
      .map((c) => ({ ...c, s: c.e / (median + 1e-9) + jitter * rand() * 1.5 }))
      .sort((x, y) => y.s - x.s);
    const chosen: number[] = [];
    // Spread choices through the song: different parts give different moods.
    const minGap = Math.min(loopLen * 2, a.duration / 6);
    for (const c of scored) {
      if (chosen.length >= 4) break;
      if (chosen.every((t) => Math.abs(t - c.t) >= minGap)) chosen.push(c.t);
    }
    for (const c of scored) {
      if (chosen.length >= 4) break;
      if (!chosen.includes(c.t)) chosen.push(c.t);
    }
    chosen.sort((x, y) => x - y);
    for (const t of chosen) spots.push({ start: t, end: t + loopLen, kind: 'loop' });
  }
  while (spots.length < 4) {
    const t = (spots.length * a.duration) / 4;
    spots.push({ start: t, end: Math.min(a.duration, t + loopLen), kind: 'loop' });
  }
  // Chops: strong beat onsets, one beat long.
  const beats: { t: number; s: number }[] = [];
  for (let t = a.firstBeat; t + a.beatDur < a.duration; t += a.beatDur) {
    const f = t * a.fps;
    const strength = sampleAt(a.onset, f) + 0.5 * sampleAt(a.onset, f + 1);
    beats.push({ t, s: strength * (1 + jitter * rand()) });
  }
  beats.sort((x, y) => y.s - x.s);
  const chops: number[] = [];
  const gap = Math.max(a.beatDur * 4, a.duration / 12);
  for (const b of beats) {
    if (chops.length >= 4) break;
    if (chops.every((t) => Math.abs(t - b.t) >= gap)) chops.push(b.t);
  }
  for (const b of beats) {
    if (chops.length >= 4) break;
    if (!chops.includes(b.t)) chops.push(b.t);
  }
  while (chops.length < 4) chops.push(((chops.length + 0.5) * a.duration) / 5);
  chops.sort((x, y) => x - y);
  for (const t of chops) {
    spots.push({ start: Math.max(0, t - 0.005), end: Math.min(a.duration, t + a.beatDur), kind: 'chop' });
  }
  return spots;
}
