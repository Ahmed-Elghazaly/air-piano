/**
 * A minimal Standard MIDI File (SMF) writer: format 0, one track.
 * Spec: https://www.midi.org/specifications (Standard MIDI Files 1.0).
 */
export interface MidiNoteEvent {
  /** Milliseconds from the start of the take. */
  readonly time: number;
  readonly midi: number;
  /** 0..1 */
  readonly velocity: number;
  readonly on: boolean;
}

export interface MidiFileOptions {
  readonly bpm?: number;
  readonly ppq?: number;
  readonly trackName?: string;
  /** General MIDI program (0 = Acoustic Grand Piano). */
  readonly program?: number;
}

/** Variable-length quantity: 7 bits per byte, most significant first, high bit set on all but the last. */
export function encodeVlq(value: number): number[] {
  let v = Math.max(0, Math.floor(value));
  const bytes = [v & 0x7f];
  v >>>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  return bytes;
}

const ascii = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0) & 0x7f);
const u32 = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const u16 = (n: number): number[] => [(n >>> 8) & 0xff, n & 0xff];

/** MIDI velocity 1..127 from 0..1 (0 would mean note-off, so the floor is 1). */
export const toMidiVelocity = (v: number): number => Math.min(127, Math.max(1, Math.round(v * 126) + 1));

export function writeMidiFile(
  events: readonly MidiNoteEvent[],
  options: MidiFileOptions = {},
): Uint8Array<ArrayBuffer> {
  const bpm = options.bpm ?? 120;
  const ppq = options.ppq ?? 480;
  const ticksPerMs = (bpm / 60000) * ppq;

  // Sort by time; at the same tick, note-offs go first so a repeated note restarts cleanly.
  const sorted = events
    .map((e, i) => ({ e, i, tick: Math.round(Math.max(0, e.time) * ticksPerMs) }))
    .sort((a, b) => a.tick - b.tick || Number(a.e.on) - Number(b.e.on) || a.i - b.i);

  const track: number[] = [];
  const name = ascii(options.trackName ?? 'Thin Air');
  track.push(0, 0xff, 0x03, ...encodeVlq(name.length), ...name);
  const usPerQuarter = Math.round(60_000_000 / bpm);
  track.push(0, 0xff, 0x51, 0x03, (usPerQuarter >>> 16) & 0xff, (usPerQuarter >>> 8) & 0xff, usPerQuarter & 0xff);
  track.push(0, 0xc0, (options.program ?? 0) & 0x7f);

  let lastTick = 0;
  for (const { e, tick } of sorted) {
    const note = Math.min(127, Math.max(0, Math.round(e.midi)));
    track.push(...encodeVlq(tick - lastTick));
    lastTick = tick;
    if (e.on) track.push(0x90, note, toMidiVelocity(e.velocity));
    else track.push(0x80, note, 0x40);
  }
  track.push(0, 0xff, 0x2f, 0x00);

  return Uint8Array.from([
    ...ascii('MThd'),
    ...u32(6),
    ...u16(0),
    ...u16(1),
    ...u16(ppq),
    ...ascii('MTrk'),
    ...u32(track.length),
    ...track,
  ]);
}
