/// <reference lib="webworker" />
import { isInstrumentName } from '../core/instrumentInfo';
import { renderNote } from './instruments';

/** Renders notes off the main thread so warming up the sound never stutters the camera loop. */
export interface RenderRequest {
  readonly instrument: string;
  readonly midi: number;
  readonly sampleRate: number;
}

export interface RenderReply extends RenderRequest {
  readonly samples: Float32Array<ArrayBuffer>;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<RenderRequest>) => {
  const { instrument, midi, sampleRate } = e.data;
  if (!isInstrumentName(instrument)) return;
  const samples = renderNote(instrument, midi, sampleRate);
  const reply: RenderReply = { instrument, midi, sampleRate, samples };
  scope.postMessage(reply, [samples.buffer]);
};
