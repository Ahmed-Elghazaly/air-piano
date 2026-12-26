import type { InstrumentName } from './instrumentInfo';
import type { MidiNoteEvent } from './midiFile';

export interface Take {
  readonly events: readonly MidiNoteEvent[];
  /** Milliseconds. */
  readonly duration: number;
  readonly instrument: InstrumentName;
}

/**
 * Records what is played as timed note events. Every note-on gets a matching
 * note-off: a note still held when recording stops is closed at that moment,
 * and a note struck again before it was released is closed first.
 */
export class Recorder {
  private startTime: number | null = null;
  private events: MidiNoteEvent[] = [];
  private open = new Map<number, number>();

  get isRecording(): boolean {
    return this.startTime !== null;
  }

  start(now: number): void {
    this.startTime = now;
    this.events = [];
    this.open.clear();
  }

  noteOn(midi: number, velocity: number, now: number): void {
    if (this.startTime === null) return;
    const time = now - this.startTime;
    if ((this.open.get(midi) ?? 0) > 0) {
      this.events.push({ time, midi, velocity: 0, on: false });
      this.open.set(midi, 0);
    }
    this.events.push({ time, midi, velocity, on: true });
    this.open.set(midi, 1);
  }

  noteOff(midi: number, now: number): void {
    if (this.startTime === null || (this.open.get(midi) ?? 0) === 0) return;
    this.events.push({ time: now - this.startTime, midi, velocity: 0, on: false });
    this.open.set(midi, 0);
  }

  /** Stops and returns the take, or null if nothing was played. */
  stop(now: number, instrument: InstrumentName): Take | null {
    if (this.startTime === null) return null;
    const duration = now - this.startTime;
    for (const [midi, count] of this.open) {
      if (count > 0) this.events.push({ time: duration, midi, velocity: 0, on: false });
    }
    this.startTime = null;
    this.open.clear();
    if (!this.events.some((e) => e.on)) return null;
    // Trim leading silence so the take starts on its first note.
    const first = Math.min(...this.events.filter((e) => e.on).map((e) => e.time));
    const lead = Math.max(0, first - 250);
    return {
      events: this.events.map((e) => ({ ...e, time: e.time - lead })),
      duration: duration - lead,
      instrument,
    };
  }
}
