/** The built-in sounds. The synthesis lives in src/audio/instruments.ts; this is the shared metadata. */
export const INSTRUMENTS = {
  grand: { label: 'Grand piano', gmProgram: 0 },
  electric: { label: 'Electric piano', gmProgram: 4 },
  glass: { label: 'Glass celesta', gmProgram: 8 },
} as const satisfies Record<string, { label: string; gmProgram: number }>;

export type InstrumentName = keyof typeof INSTRUMENTS;

export const isInstrumentName = (v: unknown): v is InstrumentName => typeof v === 'string' && v in INSTRUMENTS;
