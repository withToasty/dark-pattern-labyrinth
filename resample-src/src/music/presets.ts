// Moods ("雰囲気") and feel macros map plain words to real processing settings.

export interface Fx {
  speed: number; // 0.5 - 1.5 playback speed (tempo)
  pitch: number; // semitones, independent of speed
  keepPitch: boolean; // false = tape style (slow = lower)
  lofi: number; // 0-1 band-limit + wow + 12-bit
  vinyl: number; // 0-1 surface noise
  reverb: number; // 0-1
  delay: number; // 0-1
  lpf: number; // 0-1 => 200 Hz .. 20 kHz
  reverse: boolean; // sample pads 01-08 reversed
  drive: number; // 0-1 distortion
  crush: number; // 0-1 bitcrusher
  heavy: number; // 0-1 low-end boost
  stutterRate: number; // ticks (16ths): 1, 2, 4
}

export type Style = 'boombap' | 'citypop' | 'soul' | 'dark' | 'ambient' | 'house';

export interface Groove {
  style: Style;
  swing: number; // 0-1
  density: number; // 0-1
  seed: number;
  halfTime: boolean;
}

export interface Feel {
  relax: number;
  retro: number;
  heavy: number;
  float: number;
  intense: number;
}

export type MoodId = 'chill' | 'city' | 'soul' | 'dark' | 'dream' | 'house';

export interface Mood {
  id: MoodId;
  name: string;
  sub: string;
  tempo: number; // target tempo
  speedRange: [number, number];
  fx: Omit<Fx, 'speed' | 'reverse' | 'stutterRate'>;
  style: Style;
  swing: number;
  density: number;
}

export const MOODS: Mood[] = [
  {
    id: 'chill',
    name: '深夜のチル',
    sub: 'LO-FI HIP HOP',
    tempo: 82,
    speedRange: [0.78, 0.95],
    fx: { pitch: 0, keepPitch: false, lofi: 0.55, vinyl: 0.5, reverb: 0.25, delay: 0.1, lpf: 0.78, drive: 0.15, crush: 0.1, heavy: 0.45 },
    style: 'boombap',
    swing: 0.55,
    density: 0.45,
  },
  {
    id: 'city',
    name: '都会の夜',
    sub: 'CITY POP',
    tempo: 108,
    speedRange: [0.92, 1.1],
    fx: { pitch: 0, keepPitch: true, lofi: 0.1, vinyl: 0, reverb: 0.3, delay: 0.2, lpf: 0.96, drive: 0.05, crush: 0, heavy: 0.35 },
    style: 'citypop',
    swing: 0.15,
    density: 0.55,
  },
  {
    id: 'soul',
    name: '昔のレコード',
    sub: 'VINTAGE SOUL',
    tempo: 92,
    speedRange: [0.85, 1.0],
    fx: { pitch: 0, keepPitch: false, lofi: 0.35, vinyl: 0.75, reverb: 0.2, delay: 0.05, lpf: 0.82, drive: 0.3, crush: 0.05, heavy: 0.4 },
    style: 'soul',
    swing: 0.35,
    density: 0.5,
  },
  {
    id: 'dark',
    name: '重くて暗い',
    sub: 'DARK HIP HOP',
    tempo: 74,
    speedRange: [0.78, 0.92],
    fx: { pitch: -2, keepPitch: false, lofi: 0.2, vinyl: 0.15, reverb: 0.35, delay: 0.12, lpf: 0.7, drive: 0.35, crush: 0.2, heavy: 0.8 },
    style: 'dark',
    swing: 0.05,
    density: 0.5,
  },
  {
    id: 'dream',
    name: '夢の中',
    sub: 'DREAMY AMBIENT',
    tempo: 68,
    speedRange: [0.7, 0.85],
    fx: { pitch: 0, keepPitch: false, lofi: 0.2, vinyl: 0.15, reverb: 0.75, delay: 0.4, lpf: 0.74, drive: 0, crush: 0, heavy: 0.3 },
    style: 'ambient',
    swing: 0.2,
    density: 0.3,
  },
  {
    id: 'house',
    name: '踊れる感じ',
    sub: 'HOUSE',
    tempo: 122,
    speedRange: [0.9, 1.35],
    fx: { pitch: 0, keepPitch: true, lofi: 0, vinyl: 0, reverb: 0.18, delay: 0.15, lpf: 1, drive: 0.1, crush: 0, heavy: 0.5 },
    style: 'house',
    swing: 0.1,
    density: 0.55,
  },
];

export const FEEL_LABELS: { key: keyof Feel; label: string }[] = [
  { key: 'relax', label: 'ゆったり' },
  { key: 'retro', label: 'レトロ' },
  { key: 'heavy', label: '重厚' },
  { key: 'float', label: '浮遊' },
  { key: 'intense', label: '激しさ' },
];

export const NEUTRAL_FEEL: Feel = { relax: 0.5, retro: 0.5, heavy: 0.5, float: 0.5, intense: 0.5 };

export const FLAT_FX: Fx = {
  speed: 1,
  pitch: 0,
  keepPitch: true,
  lofi: 0,
  vinyl: 0,
  reverb: 0,
  delay: 0,
  lpf: 1,
  reverse: false,
  drive: 0,
  crush: 0,
  heavy: 0,
  stutterRate: 2,
};

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** Combine mood + feel into concrete processing settings. */
export function moodSettings(
  mood: Mood,
  feel: Feel,
  sourceBpm: number,
  seed: number,
): { fx: Fx; groove: Groove } {
  const d = (k: keyof Feel) => feel[k] - 0.5;
  let speed = clamp(mood.tempo / sourceBpm, mood.speedRange[0], mood.speedRange[1]);
  speed = clamp(speed * (1 - d('relax') * 0.3), 0.5, 1.5);
  const fx: Fx = {
    ...mood.fx,
    speed: Math.round(speed * 100) / 100,
    reverse: false,
    stutterRate: feel.intense > 0.65 ? 1 : 2,
  };
  fx.lofi = clamp(fx.lofi + d('retro'));
  fx.vinyl = clamp(fx.vinyl + d('retro'));
  fx.lpf = clamp(fx.lpf - d('retro') * 0.3, 0.35, 1);
  fx.crush = clamp(fx.crush + Math.max(0, d('retro')) * 0.4 + Math.max(0, d('intense')) * 0.3);
  fx.heavy = clamp(fx.heavy + d('heavy'));
  fx.pitch = Math.max(-12, Math.min(12, fx.pitch + Math.round(-d('heavy') * 4)));
  fx.drive = clamp(fx.drive + d('heavy') * 0.2 + d('intense') * 0.6);
  fx.reverb = clamp(fx.reverb + d('float'));
  fx.delay = clamp(fx.delay + d('float') * 0.6);
  const tempo = sourceBpm * fx.speed;
  const groove: Groove = {
    style: mood.style,
    swing: clamp(mood.swing + d('relax') * 0.4),
    density: clamp(mood.density - d('relax') * 0.3 + d('intense')),
    seed,
    halfTime: tempo > mood.tempo * 1.45,
  };
  return { fx, groove };
}

export const lpfHz = (v: number) => 200 * Math.pow(100, v);
