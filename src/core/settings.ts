import { isInstrumentName, type InstrumentName } from './instrumentInfo';
import { isScaleName, type ScaleName } from './music';
import { clamp } from './vec';

/** "piano" shows a real keyboard; a scale name shows equal pads for just that scale's notes. */
export type LayoutChoice = 'piano' | ScaleName;
export type RangeChoice = 'auto' | 8 | 11 | 15 | 22;

export interface Settings {
  readonly instrument: InstrumentName;
  readonly layout: LayoutChoice;
  /** Pitch class of the scale's root (0 = C). */
  readonly root: number;
  /** How many keys (white keys or pads) across the screen. */
  readonly range: RangeChoice;
  /** MIDI note of the lowest C shown. */
  readonly lowC: number;
  readonly sensitivity: number;
  readonly useThumbs: boolean;
  readonly showCamera: boolean;
  readonly showSkeleton: boolean;
  readonly showLabels: boolean;
  /** Reverb send, 0..1. */
  readonly reverb: number;
}

export const DEFAULT_SETTINGS: Settings = {
  instrument: 'grand',
  layout: 'piano',
  root: 0,
  range: 'auto',
  lowC: 48,
  sensitivity: 0.5,
  useThumbs: false,
  showCamera: true,
  showSkeleton: true,
  showLabels: true,
  reverb: 0.35,
};

const RANGES: readonly RangeChoice[] = ['auto', 8, 11, 15, 22];
export const LOWEST_C = 24;
export const HIGHEST_C = 84;

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

/** Validates untrusted saved settings field by field, keeping defaults for anything missing or wrong. */
export function parseSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  if (typeof raw !== 'object' || raw === null) return d;
  const r = raw as Record<string, unknown>;
  const lowC = Math.round(num(r.lowC, d.lowC) / 12) * 12;
  return {
    instrument: isInstrumentName(r.instrument) ? r.instrument : d.instrument,
    layout: r.layout === 'piano' || isScaleName(r.layout) ? r.layout : d.layout,
    root: clamp(Math.round(num(r.root, d.root)), 0, 11),
    range: RANGES.includes(r.range as RangeChoice) ? (r.range as RangeChoice) : d.range,
    lowC: clamp(lowC, LOWEST_C, HIGHEST_C),
    sensitivity: clamp(num(r.sensitivity, d.sensitivity), 0, 1),
    useThumbs: bool(r.useThumbs, d.useThumbs),
    showCamera: bool(r.showCamera, d.showCamera),
    showSkeleton: bool(r.showSkeleton, d.showSkeleton),
    showLabels: bool(r.showLabels, d.showLabels),
    reverb: clamp(num(r.reverb, d.reverb), 0, 1),
  };
}

const KEY = 'thin-air:settings:v1';

/** Loads settings; storage can be missing or throw (private mode, sandboxed frames). */
export function loadSettings(storage: Pick<Storage, 'getItem'> | null): Settings {
  try {
    const text = storage?.getItem(KEY);
    return text ? parseSettings(JSON.parse(text)) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(storage: Pick<Storage, 'setItem'> | null, settings: Settings): void {
  try {
    storage?.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage full or blocked: settings simply won't persist.
  }
}
