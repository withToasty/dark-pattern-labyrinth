// Procedurally generated, fully original instrument sounds. Returns raw channels.
import { Channels, biquad, midiToHz, rng } from './dsp';

const TAU = Math.PI * 2;

function mono(n: number, f: (i: number, t: number) => number, sr: number): Float32Array {
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = f(i, i / sr);
  return o;
}

const stereo = (m: Float32Array): Channels => [m, m.slice()];

function noise(n: number, seed: number): Float32Array {
  const r = rng(seed);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = r() * 2 - 1;
  return o;
}

function normalize(x: Float32Array, target = 0.9): Float32Array {
  let p = 0;
  for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i]));
  if (p > 0) for (let i = 0; i < x.length; i++) x[i] *= target / p;
  return x;
}

export function kick(sr: number, tone = 0): Channels {
  const n = Math.floor(sr * 0.55);
  let ph = 0;
  const body = mono(
    n,
    (_i, t) => {
      const f = 46 + tone * 6 + 110 * Math.exp(-t * 28);
      ph += (TAU * f) / sr;
      const amp = Math.exp(-t * 6.5);
      const click = t < 0.004 ? (1 - t / 0.004) * 0.6 : 0;
      return Math.tanh(1.8 * Math.sin(ph) * amp) + click;
    },
    sr,
  );
  return stereo(normalize(body, 0.95));
}

export function snare(sr: number): Channels {
  const n = Math.floor(sr * 0.32);
  const nz = biquad(noise(n, 7), 'hp', 1200, 0.7, sr);
  let ph = 0;
  const out = mono(
    n,
    (i, t) => {
      ph += (TAU * (185 + 40 * Math.exp(-t * 40))) / sr;
      return Math.sin(ph) * Math.exp(-t * 22) * 0.7 + nz[i] * Math.exp(-t * 14) * 0.8;
    },
    sr,
  );
  return stereo(normalize(out, 0.85));
}

export function hat(sr: number): Channels {
  const n = Math.floor(sr * 0.09);
  const nz = biquad(biquad(noise(n, 11), 'hp', 7000, 0.8, sr), 'hp', 7000, 0.8, sr);
  return stereo(normalize(mono(n, (i, t) => nz[i] * Math.exp(-t * 55), sr), 0.6));
}

export function clap(sr: number): Channels {
  const n = Math.floor(sr * 0.35);
  const nz = biquad(noise(n, 23), 'bp', 1400, 1.2, sr);
  const out = mono(
    n,
    (i, t) => {
      let env = Math.exp(-Math.max(0, t - 0.02) * 18) * 0.7;
      for (const o of [0, 0.011, 0.022]) if (t >= o && t < o + 0.01) env = Math.max(env, 1 - (t - o) / 0.012);
      return nz[i] * env;
    },
    sr,
  );
  return stereo(normalize(out, 0.8));
}

/** Round synth bass at the given MIDI note. */
export function bass(sr: number, midi: number): Channels {
  const n = Math.floor(sr * 0.9);
  const f = midiToHz(midi);
  let ph = 0;
  const out = mono(
    n,
    (_i, t) => {
      ph += (TAU * f) / sr;
      const env = Math.min(1, t / 0.004) * Math.exp(-t * 2.6);
      const s = Math.sin(ph) + 0.35 * Math.sin(2 * ph) * Math.exp(-t * 6) + 0.12 * Math.sin(3 * ph) * Math.exp(-t * 10);
      return Math.tanh(1.6 * s * env);
    },
    sr,
  );
  return stereo(normalize(out, 0.85));
}

/** Electric-piano-like chord (two-operator FM per note). */
export function chord(sr: number, midis: number[]): Channels {
  const n = Math.floor(sr * 1.8);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  midis.forEach((m, k) => {
    const f = midiToHz(m);
    const pan = midis.length > 1 ? (k / (midis.length - 1)) * 0.6 - 0.3 : 0;
    const delay = Math.floor(sr * 0.006 * k); // slight strum
    for (let i = 0; i + delay < n; i++) {
      const t = i / sr;
      const modIdx = 1.6 * Math.exp(-t * 7);
      const env = Math.min(1, t / 0.003) * Math.exp(-t * 1.6);
      const trem = 1 + 0.12 * Math.sin(TAU * 4.5 * t);
      const s = Math.sin(TAU * f * t + modIdx * Math.sin(TAU * f * 2 * t)) * env * trem;
      L[i + delay] += s * (0.5 - pan);
      R[i + delay] += s * (0.5 + pan);
    }
  });
  let p = 1e-9;
  for (let i = 0; i < n; i++) p = Math.max(p, Math.abs(L[i]), Math.abs(R[i]));
  for (let i = 0; i < n; i++) {
    L[i] *= 0.8 / p;
    R[i] *= 0.8 / p;
  }
  return [L, R];
}

/** Filtered noise sweep (riser/down-lifter). */
export function sweep(sr: number): Channels {
  const n = Math.floor(sr * 1.4);
  const nz = noise(n, 99);
  const out = new Float32Array(n);
  let lp = 0;
  let bp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f = 300 + 6000 * Math.pow(1 - t / 1.4, 2);
    const g = Math.min(1, (2 * Math.PI * f) / sr);
    lp += g * (nz[i] - lp - bp * 0.3);
    bp += g * (lp - bp);
    out[i] = bp * Math.min(1, t / 0.05) * Math.exp(-t * 2);
  }
  const L = normalize(out, 0.6);
  // simple ping-pong spread
  const R = new Float32Array(n);
  const d = Math.floor(sr * 0.012);
  for (let i = d; i < n; i++) R[i] = L[i - d];
  return [L, R];
}

/** Formant "ah" vocal chop: an original voice-like synth sound. */
export function voice(sr: number, midi: number): Channels {
  const n = Math.floor(sr * 0.7);
  const f0 = midiToHz(midi);
  let ph = 0;
  const src = mono(
    n,
    (_i, t) => {
      const vib = 1 + 0.008 * Math.sin(TAU * 5.5 * t) * Math.min(1, t * 4);
      ph += (f0 * vib) / sr;
      ph -= Math.floor(ph);
      return 2 * ph - 1;
    },
    sr,
  );
  const f1 = biquad(src, 'bp', 750, 8, sr);
  const f2 = biquad(src, 'bp', 1150, 9, sr);
  const f3 = biquad(src, 'bp', 2600, 10, sr);
  const out = mono(
    n,
    (i, t) => {
      const env = Math.min(1, t / 0.03) * (t > 0.45 ? Math.max(0, 1 - (t - 0.45) / 0.25) : 1);
      return (f1[i] + 0.6 * f2[i] + 0.25 * f3[i]) * env;
    },
    sr,
  );
  return stereo(normalize(out, 0.7));
}

/** Seamless vinyl surface noise loop: hiss + crackle + low rumble. */
export function vinylNoise(sr: number): Channels {
  const n = Math.floor(sr * 4);
  const r = rng(5);
  const hiss = biquad(noise(n, 3), 'bp', 3000, 0.5, sr);
  return [0, 1].map((c) => {
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) o[i] = hiss[i] * 0.12 + Math.sin((TAU * 30 * i) / sr) * 0.03;
    const pops = 70 + c * 5;
    for (let k = 0; k < pops; k++) {
      const p = Math.floor(r() * (n - 200));
      const a = (r() * 0.7 + 0.2) * (r() < 0.1 ? 1.6 : 0.6);
      const len = 8 + Math.floor(r() * 40);
      for (let j = 0; j < len; j++) o[p + j] += a * (r() * 2 - 1) * (1 - j / len);
    }
    for (let i = 0; i < 400; i++) {
      // crossfade the ends for a seamless loop
      const g = i / 400;
      o[i] = o[i] * g + o[n - 400 + i] * (1 - g);
    }
    return o.subarray(0, n - 400);
  });
}

export function reverbIR(sr: number, seconds = 2.8): Channels {
  const n = Math.floor(sr * seconds);
  return [1, 2].map((s) => {
    const nz = noise(n, 1000 + s);
    let lp = 0;
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const damp = 0.6 * Math.exp(-t * 1.2) + 0.05;
      lp += damp * (nz[i] - lp);
      o[i] = lp * Math.exp((-t * 6.9) / seconds) * (t < 0.01 ? t / 0.01 : 1);
    }
    return normalize(o, 0.5);
  });
}

/**
 * Original demo loop (no third-party material): mellow chords, bass, drums.
 * 86 BPM, D minor, 8 bars.
 */
export function demoSong(sr: number): Channels {
  const bpm = 86;
  const beat = 60 / bpm;
  const bars = 8;
  const n = Math.floor(sr * beat * 4 * bars + sr * 1.5);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const add = (ch: Channels, t: number, g: number) => {
    const o = Math.floor(t * sr);
    for (let i = 0; i < ch[0].length && o + i < n; i++) {
      L[o + i] += ch[0][i] * g;
      R[o + i] += ch[1][i] * g;
    }
  };
  const prog = [
    { bass: 38, notes: [50, 53, 57, 60, 64] }, // Dm9
    { bass: 43, notes: [50, 53, 55, 58, 62] }, // Gm9 (voicing)
    { bass: 46, notes: [50, 53, 57, 58, 62] }, // Bbmaj7
    { bass: 45, notes: [49, 52, 55, 57, 61] }, // A7
  ];
  const K = kick(sr);
  const S = snare(sr);
  const H = hat(sr);
  const melody = [69, 67, 65, 64, 62, 64, 65, 67];
  for (let b = 0; b < bars; b++) {
    const t0 = b * beat * 4;
    const c = prog[b % 4];
    add(chord(sr, c.notes), t0, 0.5);
    add(chord(sr, c.notes.slice(1, 4)), t0 + beat * 2.5, 0.3);
    add(bass(sr, c.bass), t0, 0.7);
    add(bass(sr, c.bass), t0 + beat * 1.5, 0.45);
    add(bass(sr, c.bass + 7), t0 + beat * 3, 0.4);
    for (const k of [0, 2.5]) add(K, t0 + k * beat, 0.8);
    for (const s of [1, 3]) add(S, t0 + s * beat, 0.5);
    for (let h = 0; h < 8; h++) add(H, t0 + h * beat * 0.5 + (h % 2 ? beat * 0.08 : 0), h % 2 ? 0.2 : 0.3);
    if (b >= 4) add(voice(sr, melody[b] ?? 69), t0 + beat * (b % 2 ? 1 : 0.5), 0.25);
  }
  normalize(L, 0.85);
  normalize(R, 0.85);
  return [L, R];
}
