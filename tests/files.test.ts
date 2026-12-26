import { describe, expect, it } from 'vitest';
import { formatClock, takeFileName } from '../src/app/files';
import { Replayer } from '../src/app/replayer';
import { encodeVlq, toMidiVelocity, writeMidiFile } from '../src/core/midiFile';
import { Recorder } from '../src/core/recorder';
import { encodeWav } from '../src/core/wav';

describe('MIDI files', () => {
  it('encodes variable-length quantities like the spec examples', () => {
    expect(encodeVlq(0)).toEqual([0x00]);
    expect(encodeVlq(0x40)).toEqual([0x40]);
    expect(encodeVlq(0x7f)).toEqual([0x7f]);
    expect(encodeVlq(0x80)).toEqual([0x81, 0x00]);
    expect(encodeVlq(0x2000)).toEqual([0xc0, 0x00]);
    expect(encodeVlq(0x0fffffff)).toEqual([0xff, 0xff, 0xff, 0x7f]);
    expect(encodeVlq(-5)).toEqual([0]);
  });

  it('maps velocity to 1..127', () => {
    expect(toMidiVelocity(0)).toBe(1);
    expect(toMidiVelocity(1)).toBe(127);
    expect(toMidiVelocity(2)).toBe(127);
  });

  it('writes a valid format-0 file with notes in time order', () => {
    const bytes = writeMidiFile(
      [
        { time: 500, midi: 62, velocity: 0.5, on: true },
        { time: 0, midi: 60, velocity: 1, on: true },
        { time: 500, midi: 60, velocity: 0, on: false },
        { time: 1000, midi: 62, velocity: 0, on: false },
      ],
      { bpm: 120, ppq: 480, program: 4, trackName: 'Test' },
    );
    const text = (a: number, n: number) => String.fromCharCode(...bytes.slice(a, a + n));
    expect(text(0, 4)).toBe('MThd');
    expect([...bytes.slice(8, 14)]).toEqual([0, 0, 0, 1, 0x01, 0xe0]);
    expect(text(14, 4)).toBe('MTrk');
    const len = (bytes[18]! << 24) | (bytes[19]! << 16) | (bytes[20]! << 8) | bytes[21]!;
    expect(bytes.length).toBe(22 + len);
    const track = [...bytes.slice(22)];
    // Tempo 500 000 µs per quarter (120 bpm).
    expect(track.join(',')).toContain([0xff, 0x51, 0x03, 0x07, 0xa1, 0x20].join(','));
    expect(track.join(',')).toContain([0xc0, 4].join(','));
    // At 500 ms (480 ticks = 0x83 0x60): note-off for C before note-on for D.
    expect(track.join(',')).toContain([0x83, 0x60, 0x80, 60, 0x40, 0x00, 0x90, 62].join(','));
    expect(track.slice(-4)).toEqual([0x00, 0xff, 0x2f, 0x00]);
  });
});

describe('WAV encoding', () => {
  it('writes a 16-bit PCM header and clips', () => {
    const buf = encodeWav([Float32Array.of(0, 1, -1, 2), Float32Array.of(0.5, -0.5, 0, -2)], 48000);
    const v = new DataView(buf);
    const s = (o: number) =>
      String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
    expect(s(0)).toBe('RIFF');
    expect(s(8)).toBe('WAVE');
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(48000);
    expect(v.getUint32(40, true)).toBe(16);
    expect(buf.byteLength).toBe(44 + 16);
    expect(v.getInt16(44 + 4 * 3, true)).toBe(32767); // clipped +2
    expect(v.getInt16(44 + 4 * 3 + 2, true)).toBe(-32768); // clipped -2
    expect(() => encodeWav([], 44100)).toThrow();
  });
});

describe('Recorder and Replayer', () => {
  it('records pairs of events, trims the lead-in and closes held notes', () => {
    const r = new Recorder();
    r.noteOn(60, 1, 0); // ignored: not recording
    r.start(1000);
    expect(r.isRecording).toBe(true);
    r.noteOn(60, 0.8, 3000);
    r.noteOn(60, 0.6, 3200); // restruck before release: closed first
    r.noteOff(60, 3400);
    r.noteOff(60, 3500); // already off: ignored
    r.noteOn(64, 0.7, 3600);
    const take = r.stop(4000, 'electric')!;
    expect(take.instrument).toBe('electric');
    expect(take.events.map((e) => `${e.on ? 'on' : 'off'}${e.midi}@${e.time}`)).toEqual([
      'on60@250',
      'off60@450',
      'on60@450',
      'off60@650',
      'on64@850',
      'off64@1250',
    ]);
    expect(take.duration).toBe(1250);
    expect(r.stop(5000, 'grand')).toBeNull();
  });

  it('returns no take when nothing was played', () => {
    const r = new Recorder();
    r.start(0);
    r.noteOff(60, 10);
    expect(r.stop(100, 'grand')).toBeNull();
  });

  it('replays events as their time comes', () => {
    const take = {
      instrument: 'grand' as const,
      duration: 1000,
      events: [
        { time: 500, midi: 62, velocity: 1, on: true },
        { time: 0, midi: 60, velocity: 1, on: true },
        { time: 900, midi: 60, velocity: 0, on: false },
      ],
    };
    const p = new Replayer(take);
    p.start(10_000);
    expect(p.due(10_000).events.map((e) => e.midi)).toEqual([60]);
    expect(p.due(10_600).events.map((e) => e.midi)).toEqual([62]);
    expect(p.progress(10_500)).toBe(0.5);
    const end = p.due(11_000);
    expect(end.events).toHaveLength(1);
    expect(end.done).toBe(true);
    expect(new Replayer({ ...take, duration: 0 }).progress(0)).toBe(1);
  });
});

describe('file helpers', () => {
  it('names takes by date and formats clocks', () => {
    expect(takeFileName(new Date(2026, 11, 20, 9, 5), 'mid')).toBe('thin-air-2026-12-20-0905.mid');
    expect(formatClock(65_400)).toBe('1:05');
    expect(formatClock(-3)).toBe('0:00');
  });
});
