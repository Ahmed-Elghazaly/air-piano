import type { InstrumentName } from '../core/instrumentInfo';
import { createMasterChain, releaseVoice, setReverb, startVoice, type MasterChain, type VoiceNodes } from './graph';
import { NoteBank } from './instruments';
import type { RenderReply, RenderRequest } from './renderWorker';

interface Voice {
  /** Who is holding the key: a finger, a computer key, a pointer, the replay… */
  readonly owner: string;
  readonly midi: number;
  readonly instrument: InstrumentName;
  readonly nodes: VoiceNodes;
  readonly started: number;
  held: boolean;
  ended: boolean;
}

const MAX_VOICES = 40;

/**
 * Live playback. Notes are pre-rendered (see instruments.ts) in a worker and
 * cached as AudioBuffers; a key press only starts a buffer through a filter
 * and a gain, so the time from gesture to sound is the audio hardware's own.
 */
export class AudioEngine {
  readonly ctx: AudioContext;
  private readonly chain: MasterChain;
  private readonly bank = new NoteBank();
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly pending = new Set<string>();
  private worker: Worker | null = null;
  private voices: Voice[] = [];
  private sustain = false;
  private instrumentName: InstrumentName;

  private constructor(ctx: AudioContext, instrument: InstrumentName, reverb: number) {
    this.ctx = ctx;
    this.instrumentName = instrument;
    this.chain = createMasterChain(ctx, reverb);
    try {
      this.worker = new Worker(new URL('./renderWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<RenderReply>) => {
        this.adopt(e.data);
      };
      this.worker.onerror = () => {
        this.worker = null;
      };
    } catch {
      this.worker = null; // Workers blocked (some sandboxes): render on the main thread instead.
    }
  }

  /** Null if this browser has no Web Audio. */
  static create(instrument: InstrumentName, reverb: number): AudioEngine | null {
    const Ctor = window.AudioContext as typeof AudioContext | undefined;
    if (!Ctor) return null;
    return new AudioEngine(new Ctor({ latencyHint: 'interactive' }), instrument, reverb);
  }

  /** Browsers start audio suspended until a user gesture; call this from one. */
  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  get instrument(): InstrumentName {
    return this.instrumentName;
  }

  setInstrument(name: InstrumentName): void {
    this.instrumentName = name;
  }

  setReverb(amount: number): void {
    setReverb(this.chain, amount, this.ctx.currentTime);
  }

  /** Output latency in milliseconds, where the browser reports it. */
  get latencyMs(): number {
    // Not every browser reports outputLatency (older Safari reports undefined).
    const out = (this.ctx as { outputLatency?: number }).outputLatency ?? 0;
    return (this.ctx.baseLatency + out) * 1000;
  }

  get activeVoices(): number {
    return this.voices.filter((v) => !v.ended).length;
  }

  /** Renders the given notes in the background so the first press of each is instant. */
  warm(midis: readonly number[], instrument = this.instrumentName): void {
    const sr = this.ctx.sampleRate;
    for (const midi of midis) {
      const key = `${instrument}:${midi}:${sr}`;
      if (this.buffers.has(key) || this.pending.has(key)) continue;
      if (this.worker) {
        this.pending.add(key);
        const req: RenderRequest = { instrument, midi, sampleRate: sr };
        this.worker.postMessage(req);
      }
    }
  }

  noteOn(owner: string, midi: number, velocity: number): void {
    const now = this.ctx.currentTime;
    // One voice per owner; and a key struck again restarts its string.
    for (const v of this.voices) {
      if (!v.ended && (v.owner === owner || (v.midi === midi && v.instrument === this.instrumentName))) {
        this.end(v, now, true);
      }
    }
    if (this.voices.filter((v) => !v.ended).length >= MAX_VOICES) {
      const victim = this.voices.find((v) => !v.ended && !v.held) ?? this.voices.find((v) => !v.ended);
      if (victim) this.end(victim, now, true);
    }
    const buffer = this.bufferFor(this.instrumentName, midi);
    const nodes = startVoice(this.ctx, buffer, this.chain.input, this.instrumentName, midi, velocity, now);
    const voice: Voice = {
      owner,
      midi,
      instrument: this.instrumentName,
      nodes,
      started: now,
      held: true,
      ended: false,
    };
    nodes.source.onended = () => {
      voice.ended = true;
      nodes.gain.disconnect();
      this.voices = this.voices.filter((v) => v !== voice);
    };
    this.voices.push(voice);
  }

  noteOff(owner: string): void {
    const now = this.ctx.currentTime;
    for (const v of this.voices) {
      if (v.owner !== owner || !v.held) continue;
      v.held = false;
      if (!this.sustain) this.end(v, now, false);
    }
  }

  setSustain(on: boolean): void {
    this.sustain = on;
    if (on) return;
    const now = this.ctx.currentTime;
    for (const v of this.voices) if (!v.held && !v.ended) this.end(v, now, false);
  }

  get sustainOn(): boolean {
    return this.sustain;
  }

  /** Silences everything at once (e.g. when the page is hidden). */
  panic(): void {
    const now = this.ctx.currentTime;
    for (const v of this.voices) if (!v.ended) this.end(v, now, true);
  }

  private end(v: Voice, when: number, quick: boolean): void {
    if (v.ended) return;
    releaseVoice(v.nodes, v.instrument, v.midi, when, quick);
    if (quick) v.ended = true;
    v.held = false;
  }

  private bufferFor(instrument: InstrumentName, midi: number): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const key = `${instrument}:${midi}:${sr}`;
    let buf = this.buffers.get(key);
    if (!buf) {
      // Not warmed yet: render now. Costs a few tens of milliseconds, once.
      buf = this.toBuffer(this.bank.get(instrument, midi, sr));
      this.buffers.set(key, buf);
    }
    return buf;
  }

  private adopt(reply: RenderReply): void {
    const key = `${reply.instrument}:${reply.midi}:${reply.sampleRate}`;
    this.pending.delete(key);
    if (!this.buffers.has(key)) this.buffers.set(key, this.toBuffer(reply.samples));
  }

  private toBuffer(samples: Float32Array<ArrayBuffer>): AudioBuffer {
    const buf = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate);
    buf.copyToChannel(samples, 0);
    return buf;
  }
}
