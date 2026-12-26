import type { InstrumentName } from '../core/instrumentInfo';
import { releaseTime, touch } from './instruments';
import { impulseResponse } from './reverb';

/**
 * The Web Audio graph, shared by live play and offline export so both sound
 * the same:
 *
 *   voice: buffer → low-pass (touch) → gain (touch + damper) → pan ─┐
 *                                                                   ├→ dry ───────────┐
 *                                                                   └→ convolver → wet ┴→ limiter → out
 */
export interface MasterChain {
  readonly input: GainNode;
  readonly wet: GainNode;
  readonly dry: GainNode;
  readonly output: AudioNode;
}

export function createMasterChain(ctx: BaseAudioContext, reverb: number): MasterChain {
  const input = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const convolver = ctx.createConvolver();
  const [l, r] = impulseResponse(ctx.sampleRate);
  const ir = ctx.createBuffer(2, l.length, ctx.sampleRate);
  ir.copyToChannel(l, 0);
  ir.copyToChannel(r, 1);
  convolver.normalize = false;
  convolver.buffer = ir;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.2;
  const out = ctx.createGain();
  out.gain.value = 0.9;

  input.connect(dry).connect(limiter);
  input.connect(convolver).connect(wet).connect(limiter);
  limiter.connect(out).connect(ctx.destination);
  setReverb({ input, wet, dry, output: out }, reverb, 0);
  return { input, wet, dry, output: out };
}

export function setReverb(chain: MasterChain, amount: number, when: number): void {
  const a = Math.min(1, Math.max(0, amount));
  chain.wet.gain.setValueAtTime(0.9 * a, when);
  chain.dry.gain.setValueAtTime(1 - 0.35 * a, when);
}

export interface VoiceNodes {
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
  readonly level: number;
}

export function startVoice(
  ctx: BaseAudioContext,
  buffer: AudioBuffer,
  destination: AudioNode,
  instrument: InstrumentName,
  midi: number,
  velocity: number,
  when: number,
): VoiceNodes {
  const { gain: level, cutoff } = touch(instrument, midi, velocity);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  filter.Q.value = 0.4;
  const gain = ctx.createGain();
  gain.gain.value = level;
  const pan = ctx.createStereoPanner();
  // Low notes a little left, high notes a little right: the player's seat.
  pan.pan.value = Math.max(-0.6, Math.min(0.6, (midi - 62) / 40));
  source.connect(filter).connect(gain).connect(pan).connect(destination);
  source.start(when);
  return { source, gain, level };
}

/** The damper falls: an exponential fade, then the source stops. */
export function releaseVoice(
  v: VoiceNodes,
  instrument: InstrumentName,
  midi: number,
  when: number,
  quick = false,
): void {
  const tau = quick ? 0.012 : releaseTime(instrument, midi);
  v.gain.gain.cancelScheduledValues(when);
  v.gain.gain.setValueAtTime(v.gain.gain.value, when);
  v.gain.gain.setTargetAtTime(0, when, tau);
  try {
    v.source.stop(when + tau * 8);
  } catch {
    // Already stopped.
  }
}
