/**
 * Demo pieces for the ghost hands. Both are long out of copyright
 * (Beethoven, 1824; Petzold, c. 1725) and simplified to one note per hand
 * at a time, because the ghost plays like someone new to an air piano.
 */
export interface ScoreNote {
  /** Seconds from the start. */
  readonly time: number;
  readonly midi: number;
  /** Seconds the key is held. */
  readonly duration: number;
  readonly hand: 'L' | 'R';
}

export interface Score {
  readonly id: string;
  readonly title: string;
  readonly composer: string;
  /** The keyboard it is written for: white keys from `lowMidi`. */
  readonly lowMidi: number;
  readonly whiteCount: number;
  readonly notes: readonly ScoreNote[];
  /** Seconds, including the final note's ring. */
  readonly length: number;
}

const NAME = /^([A-G])(#?)(-?\d)$/;
const SEMITONES: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "C4" → 60, "F#5" → 78. */
export function parseNote(name: string): number {
  const m = NAME.exec(name);
  if (!m) throw new Error(`Bad note name: ${name}`);
  return (Number(m[3]) + 1) * 12 + SEMITONES[m[1]!]! + (m[2] ? 1 : 0);
}

/**
 * Parses "E4 E4:0.5 r:1 | G4:2" into notes: each token is a note (or "r" for
 * a rest) with an optional length in beats (default 1). Bar lines are ignored.
 */
export function parseLine(line: string, hand: 'L' | 'R', bpm: number, legato: number): ScoreNote[] {
  const beat = 60 / bpm;
  const notes: ScoreNote[] = [];
  let t = 0;
  for (const token of line.split(/\s+/)) {
    if (!token || token === '|') continue;
    const [name, len] = token.split(':');
    const beats = len ? Number(len) : 1;
    if (!Number.isFinite(beats) || beats <= 0) throw new Error(`Bad length in ${token}`);
    if (name !== 'r') {
      notes.push({ time: t * beat, midi: parseNote(name!), duration: beats * beat * legato, hand });
    }
    t += beats;
  }
  return notes;
}

const lead = 1.2; // seconds before the first note, so the hands appear first

function makeScore(meta: Omit<Score, 'notes' | 'length'>, bpm: number, right: string, left: string): Score {
  const notes = [...parseLine(right, 'R', bpm, 0.78), ...parseLine(left, 'L', bpm, 0.85)]
    .map((n) => ({ ...n, time: n.time + lead }))
    .sort((a, b) => a.time - b.time);
  const end = Math.max(...notes.map((n) => n.time + n.duration));
  return { ...meta, notes, length: end + 1.5 };
}

const odeA1 = 'E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4:1.5 D4:0.5 D4:2';
const odeA2 = 'E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4:1.5 C4:0.5 C4:2';
const odeB = 'D4 D4 E4 C4 | D4 E4:0.5 F4:0.5 E4 C4 | D4 E4:0.5 F4:0.5 E4 D4 | C4 D4 G3:2';
const odeLeftA1 = 'C3:2 G3:2 | G3:2 D3:2 | C3:2 E3:2 | G3:2 D3:2';
const odeLeftA2 = 'C3:2 G3:2 | G3:2 D3:2 | C3:2 E3:2 | G3:2 C3:2';
const odeLeftB = 'G3:2 C3:2 | G3:2 C3:2 | G3:2 C3:2 | C3:2 r:2';

export const ODE_TO_JOY = makeScore(
  { id: 'ode', title: 'Ode to Joy', composer: 'Beethoven', lowMidi: 48, whiteCount: 15 },
  112,
  [odeA1, odeA2, odeB, odeA2].join(' | '),
  [odeLeftA1, odeLeftA2, odeLeftB, odeLeftA2].join(' | '),
);

export const MINUET_IN_G = makeScore(
  { id: 'minuet', title: 'Minuet in G', composer: 'Petzold', lowMidi: 55, whiteCount: 15 },
  104,
  [
    'D5 G4:0.5 A4:0.5 B4:0.5 C5:0.5 | D5 G4 G4',
    'E5 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 | G5 G4 G4',
    'C5 D5:0.5 C5:0.5 B4:0.5 A4:0.5 | B4 C5:0.5 B4:0.5 A4:0.5 G4:0.5',
    'F#4 G4:0.5 A4:0.5 B4:0.5 G4:0.5 | A4:3',
  ].join(' | '),
  'G3:3 | B3:3 | C4:3 | B3:3 | A3:3 | G3:3 | B3:3 | D4:3',
);

export const SCORES: readonly Score[] = [ODE_TO_JOY, MINUET_IN_G];
