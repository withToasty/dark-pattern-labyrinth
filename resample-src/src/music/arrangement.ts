import { Analysis, bassRoot, pickSlices } from '../audio/analysis';
import { rng } from '../audio/dsp';
import { Fx, Feel, Groove, MOODS, MoodId, moodSettings } from './presets';
import { Pattern, clonePattern, generatePattern } from './patterns';
import { PadSettings } from './pads';

export interface Arrangement {
  pads: PadSettings[];
  fx: Fx;
  groove: Groove;
  pattern: Pattern;
  mood: MoodId;
  feel: Feel;
}

export function cloneArr(a: Arrangement): Arrangement {
  return {
    pads: a.pads.map((p) => ({ ...p })),
    fx: { ...a.fx },
    groove: { ...a.groove },
    pattern: clonePattern(a.pattern),
    mood: a.mood,
    feel: { ...a.feel },
  };
}

export const moodOf = (id: MoodId) => MOODS.find((m) => m.id === id) || MOODS[0];

/** Fill pads 01-08 from auto-detected regions. */
export function slicePads(pads: PadSettings[], a: Analysis, mono: Float32Array, sr: number, rand?: () => number, jitter = 0) {
  const spots = pickSlices(a, mono, sr, rand, jitter);
  return pads.map((p, i) =>
    i < 8 ? { ...p, start: spots[i].start, end: spots[i].end, loop: spots[i].kind === 'loop', reverse: false, semis: 0 } : p,
  );
}

export function sliceRoots(pads: PadSettings[], mono: Float32Array, sr: number): (number | null)[] {
  return pads.slice(0, 8).map((p) => bassRoot(mono, sr, p.start * sr, p.end * sr));
}

/**
 * MAGIC: a new arrangement within musical rules.
 * Changes regions, tempo, pitch, drums, effects and the pad order, but keeps the mood.
 */
export function magic(cur: Arrangement, a: Analysis, mono: Float32Array, sr: number, seed: number): { arr: Arrangement; note: string } {
  const r = rng(seed * 2654435761);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const mood = moodOf(cur.mood);
  const feel: Feel = { ...cur.feel };
  for (const k of Object.keys(feel) as (keyof Feel)[]) {
    feel[k] = Math.max(0.15, Math.min(0.85, 0.5 + (r() - 0.5) * 0.6));
  }
  const { fx, groove } = moodSettings(mood, feel, a.bpm, Math.floor(r() * 1e6));
  // tempo within the mood's range, pitch in small musical steps
  const [lo, hi] = mood.speedRange;
  fx.speed = Math.round((lo + r() * (hi - lo)) * 100) / 100;
  fx.pitch = fx.keepPitch ? pick([-2, -1, 0, 0, 0, 1, 2]) : pick([-1, 0, 0, 0]);
  fx.stutterRate = cur.fx.stutterRate;
  groove.halfTime = a.bpm * fx.speed > mood.tempo * 1.45;
  let pads = slicePads(cur.pads, a, mono, sr, r, 1);
  // shuffle order within loops and within chops
  const shuffle = (from: number, to: number) => {
    for (let i = to - 1; i > from; i--) {
      const j = from + Math.floor(r() * (i - from + 1));
      const t = pads[i];
      pads[i] = pads[j];
      pads[j] = t;
    }
  };
  shuffle(0, 4);
  shuffle(4, 8);
  pads = pads.map((p, i) => {
    if (i < 4 || i >= 8) return { ...p };
    // chops: vary length (half beat / one beat / two beats) and maybe reverse one
    const len = pick([0.5, 1, 1, 2]) * a.beatDur;
    return { ...p, end: Math.min(a.duration, p.start + len), reverse: r() < 0.12, semis: pick([0, 0, 0, 5, -5, 7, -12]) };
  });
  const pattern: Pattern = generatePattern(groove);
  const tempo = Math.round(a.bpm * fx.speed);
  const note = `MAGIC: ${tempo}BPM ${fx.pitch > 0 ? '+' : ''}${fx.pitch}  ${groove.halfTime ? 'HALF-TIME ' : ''}${mood.sub}`;
  return { arr: { pads, fx, groove, pattern, mood: cur.mood, feel }, note };
}
