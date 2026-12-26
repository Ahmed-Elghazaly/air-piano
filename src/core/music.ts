/** Pitch helpers. MIDI note 60 is middle C (C4); 69 is A4 = 440 Hz. */

const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const;
const ASCII_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export const pitchClass = (midi: number): number => ((Math.round(midi) % 12) + 12) % 12;
export const octaveOf = (midi: number): number => Math.floor(Math.round(midi) / 12) - 1;

/** "C♯4" (for display) or "C#4" with `ascii`. */
export function noteName(midi: number, ascii = false): string {
  const names = ascii ? ASCII_NAMES : SHARP_NAMES;
  return `${names[pitchClass(midi)]!}${octaveOf(midi)}`;
}

/** Name of a pitch class with no octave, e.g. "F♯". */
export const pitchClassName = (pc: number): string => SHARP_NAMES[((pc % 12) + 12) % 12]!;

export const midiToFrequency = (midi: number, a4 = 440): number => a4 * Math.pow(2, (midi - 69) / 12);

export const isBlackKey = (midi: number): boolean => [1, 3, 6, 8, 10].includes(pitchClass(midi));

/**
 * A colour for each pitch class, walking the circle of fifths, so notes that
 * sound good together (C, G, D…) sit next to each other on the colour wheel.
 */
export const pitchHue = (midi: number): number => ((pitchClass(midi) * 7) % 12) * 30;

export const SCALES = {
  major: { label: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  pentatonic: { label: 'Pentatonic', steps: [0, 2, 4, 7, 9] },
  minorPentatonic: { label: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
  blues: { label: 'Blues', steps: [0, 3, 5, 6, 7, 10] },
} as const satisfies Record<string, { label: string; steps: readonly number[] }>;

export type ScaleName = keyof typeof SCALES;

export const isScaleName = (v: unknown): v is ScaleName => typeof v === 'string' && v in SCALES;

/** `count` ascending notes of `scale` on `root` (a pitch class), starting at or above `fromMidi`. */
export function scaleNotes(root: number, scale: ScaleName, fromMidi: number, count: number): number[] {
  const steps = new Set(SCALES[scale].steps.map((s) => (s + root) % 12));
  const out: number[] = [];
  for (let m = fromMidi; out.length < count && m < fromMidi + 12 * 12; m++) {
    if (steps.has(pitchClass(m))) out.push(m);
  }
  return out;
}
