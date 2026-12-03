// 16-step drum/bass/chord patterns. Grid rows are pad indexes (0-15).
import { rng } from '../audio/dsp';
import { Groove, Style } from './presets';

export interface Pattern {
  grid: number[][]; // [pad][step] velocity 0-1 (0 = off)
  bassNote: number[]; // semitone offset per step for the bass pad
}

export const KICK = 8;
export const SNARE = 9;
export const HAT = 10;
export const CLAP = 11;
export const BASS = 12;
export const CHORD = 13;

type Rows = Partial<Record<'k' | 's' | 'h' | 'c' | 'b' | 'ch', string>>;

const BASE: Record<Style, Rows> = {
  boombap: { k: 'x......x..x.....', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.', b: 'x......x..x.....' },
  citypop: {
    k: 'x.....x.x.......',
    s: '....x.......x...',
    h: 'xxxxxxxxxxxxxxxx',
    c: '....x.......x...',
    b: 'x..x..x...x.x..x',
    ch: '......x.......x.',
  },
  soul: { k: 'x.......x.x.....', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.', b: 'x.......x.x.....' },
  dark: { k: 'x.........x.....', s: '........x.......', h: 'x.x.x.x.xxx.x.xx', c: '........x.......', b: 'x.........x.....' },
  ambient: { k: 'x...............', h: '....x.......x...', b: 'x...............', ch: 'x.......x.......' },
  house: {
    k: 'x...x...x...x...',
    h: '..x...x...x...x.',
    c: '....x.......x...',
    b: '..x...x...x...x.',
    ch: '...x......x.....',
  },
};

export function emptyPattern(): Pattern {
  return { grid: Array.from({ length: 16 }, () => new Array(16).fill(0)), bassNote: new Array(16).fill(0) };
}

export function clonePattern(p: Pattern): Pattern {
  return { grid: p.grid.map((r) => r.slice()), bassNote: p.bassNote.slice() };
}

/** Generate a pattern from a style, adding constrained variation from density + seed. */
export function generatePattern(g: Groove): Pattern {
  const p = emptyPattern();
  const r = rng(g.seed * 7919 + 13);
  const rows = BASE[g.style];
  const put = (pad: number, s?: string) => {
    if (!s) return;
    for (let i = 0; i < 16; i++) if (s[i] === 'x') p.grid[pad][i] = 1;
  };
  put(KICK, rows.k);
  put(SNARE, rows.s);
  put(HAT, rows.h);
  put(CLAP, rows.c);
  put(BASS, rows.b);
  put(CHORD, rows.ch);
  const dens = g.density;
  // Hat dynamics: accent on beats, softer off-beats.
  for (let i = 0; i < 16; i++) if (p.grid[HAT][i]) p.grid[HAT][i] = i % 4 === 0 ? 0.85 : i % 2 === 0 ? 0.6 : 0.4;
  // Thin out when calm, fill when intense.
  if (dens < 0.35) for (let i = 1; i < 16; i += 2) if (r() < 0.7) p.grid[HAT][i] = 0;
  if (dens > 0.6) {
    for (let i = 1; i < 16; i += 2) if (!p.grid[HAT][i] && r() < (dens - 0.5) * 0.9) p.grid[HAT][i] = 0.35;
  }
  // Extra kicks on weak 8ths (never on snare hits).
  for (let i = 2; i < 16; i += 2) {
    if (!p.grid[KICK][i] && !p.grid[SNARE][i] && i % 4 !== 0 && r() < dens * 0.18) p.grid[KICK][i] = 0.75;
  }
  // Ghost snares.
  if (g.style !== 'house' && g.style !== 'ambient') {
    for (let i = 1; i < 16; i++) {
      if (!p.grid[SNARE][i] && !p.grid[KICK][i] && r() < dens * 0.12) p.grid[SNARE][i] = 0.28;
    }
  }
  // Bass follows the groove; some notes jump an octave or fifth.
  for (let i = 0; i < 16; i++) {
    if (!p.grid[BASS][i]) continue;
    p.grid[BASS][i] = i === 0 ? 1 : 0.8;
    if (i > 0) {
      const x = r();
      p.bassNote[i] = x < 0.18 ? 12 : x < 0.3 ? 7 : 0;
    }
  }
  if (g.style === 'dark') p.bassNote.fill(0);
  return p;
}
