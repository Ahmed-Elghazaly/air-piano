import type { MidiNoteEvent } from '../core/midiFile';
import type { Take } from '../core/recorder';

/** Plays a take back by handing out its events as their time comes. Pure: the caller supplies the clock. */
export class Replayer {
  private startAt = 0;
  private next = 0;
  private readonly events: readonly MidiNoteEvent[];

  constructor(readonly take: Take) {
    this.events = [...take.events].sort((a, b) => a.time - b.time || Number(a.on) - Number(b.on));
  }

  start(now: number): void {
    this.startAt = now;
    this.next = 0;
  }

  /** Events due by `now`, and whether the take has finished. */
  due(now: number): { events: MidiNoteEvent[]; done: boolean } {
    const elapsed = now - this.startAt;
    const out: MidiNoteEvent[] = [];
    while (this.next < this.events.length && this.events[this.next]!.time <= elapsed) {
      out.push(this.events[this.next]!);
      this.next++;
    }
    return { events: out, done: this.next >= this.events.length && elapsed >= this.take.duration };
  }

  /** 0..1 through the take. */
  progress(now: number): number {
    return this.take.duration > 0 ? Math.min(1, (now - this.startAt) / this.take.duration) : 1;
  }
}
