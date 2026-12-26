import type { Take } from '../core/recorder';
import { createMasterChain, releaseVoice, startVoice, type VoiceNodes } from './graph';
import { NoteBank } from './instruments';

/**
 * Renders a recorded take to audio faster than real time with an
 * OfflineAudioContext, through the same graph as live play.
 */
export async function renderTake(
  take: Take,
  reverb: number,
  sampleRate = 44100,
): Promise<{ channels: Float32Array[]; sampleRate: number }> {
  const tail = 3;
  const length = Math.ceil((take.duration / 1000 + tail) * sampleRate);
  const ctx = new OfflineAudioContext(2, length, sampleRate);
  const chain = createMasterChain(ctx, reverb);
  const bank = new NoteBank();
  const buffers = new Map<number, AudioBuffer>();
  const bufferFor = (midi: number): AudioBuffer => {
    let b = buffers.get(midi);
    if (!b) {
      const s = bank.get(take.instrument, midi, sampleRate);
      b = ctx.createBuffer(1, s.length, sampleRate);
      b.copyToChannel(s, 0);
      buffers.set(midi, b);
    }
    return b;
  };

  const open = new Map<number, VoiceNodes>();
  for (const e of [...take.events].sort((a, b) => a.time - b.time)) {
    const when = e.time / 1000;
    const prev = open.get(e.midi);
    if (e.on) {
      if (prev) releaseVoice(prev, take.instrument, e.midi, when, true);
      open.set(e.midi, startVoice(ctx, bufferFor(e.midi), chain.input, take.instrument, e.midi, e.velocity, when));
    } else if (prev) {
      releaseVoice(prev, take.instrument, e.midi, when);
      open.delete(e.midi);
    }
  }
  const rendered = await ctx.startRendering();
  return { channels: [rendered.getChannelData(0), rendered.getChannelData(1)], sampleRate };
}
