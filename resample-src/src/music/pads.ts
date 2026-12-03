export type PadKind = 'slice' | 'drum' | 'tonal' | 'voice';

export interface PadInfo {
  label: string;
  kind: PadKind;
  group: number; // mixer track
  color: 'beige' | 'orange' | 'grey' | 'dark';
}

export const GROUPS = ['SAMPLE', 'DRUMS', 'BASS', 'CHORD', 'FX/VOX'];

export const PAD_INFO: PadInfo[] = [
  { label: 'LOOP A', kind: 'slice', group: 0, color: 'beige' },
  { label: 'LOOP B', kind: 'slice', group: 0, color: 'beige' },
  { label: 'LOOP C', kind: 'slice', group: 0, color: 'beige' },
  { label: 'LOOP D', kind: 'slice', group: 0, color: 'beige' },
  { label: 'CHOP 1', kind: 'slice', group: 0, color: 'beige' },
  { label: 'CHOP 2', kind: 'slice', group: 0, color: 'beige' },
  { label: 'CHOP 3', kind: 'slice', group: 0, color: 'beige' },
  { label: 'CHOP 4', kind: 'slice', group: 0, color: 'beige' },
  { label: 'KICK', kind: 'drum', group: 1, color: 'orange' },
  { label: 'SNARE', kind: 'drum', group: 1, color: 'orange' },
  { label: 'HAT', kind: 'drum', group: 1, color: 'orange' },
  { label: 'CLAP', kind: 'drum', group: 1, color: 'orange' },
  { label: 'BASS', kind: 'tonal', group: 2, color: 'grey' },
  { label: 'CHORD', kind: 'tonal', group: 3, color: 'grey' },
  { label: 'FX', kind: 'drum', group: 4, color: 'grey' },
  { label: 'VOICE', kind: 'voice', group: 4, color: 'grey' },
];

export interface PadSettings {
  start: number; // seconds within the pad's source
  end: number;
  semis: number;
  gain: number; // 0-2
  reverse: boolean;
  loop: boolean;
}

export const defaultPad = (i: number, len = 1): PadSettings => ({
  start: 0,
  end: len,
  semis: 0,
  gain: 1,
  reverse: false,
  loop: i < 4,
});
