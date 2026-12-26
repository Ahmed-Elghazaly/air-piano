import { describe, expect, it } from 'vitest';
import { CAMERA_MESSAGES, classifyCameraError } from '../src/core/cameraErrors';
import { INSTRUMENTS, isInstrumentName } from '../src/core/instrumentInfo';
import { padLayout, pianoLayout } from '../src/core/keyboard';
import { gaussian, mulberry32 } from '../src/core/random';
import { DEFAULT_SETTINGS, loadSettings, parseSettings, saveSettings } from '../src/core/settings';
import { commandForCode, noteForCode } from '../src/core/shortcuts';
import { coverTransform, videoToStage } from '../src/core/viewport';
import { toObservations } from '../src/tracking/convert';

const ok = { secure: true, hasGetUserMedia: true, policyAllows: true };
const err = (name: string) => Object.assign(new Error(name), { name });

describe('camera errors', () => {
  it('classifies getUserMedia failures', () => {
    expect(classifyCameraError(err('NotAllowedError'), ok)).toBe('denied');
    expect(classifyCameraError(err('NotAllowedError'), { ...ok, policyAllows: false })).toBe('blocked-by-page');
    expect(classifyCameraError(err('NotFoundError'), ok)).toBe('no-camera');
    expect(classifyCameraError(err('OverconstrainedError'), ok)).toBe('no-camera');
    expect(classifyCameraError(err('NotReadableError'), ok)).toBe('in-use');
    expect(classifyCameraError(err('TrackerError'), ok)).toBe('tracker-failed');
    expect(classifyCameraError('weird', ok)).toBe('unknown');
    expect(classifyCameraError(err('NotAllowedError'), { ...ok, secure: false })).toBe('insecure');
    expect(classifyCameraError(err('NotAllowedError'), { ...ok, hasGetUserMedia: false })).toBe('unsupported');
  });

  it('has a message for every problem', () => {
    for (const m of Object.values(CAMERA_MESSAGES)) {
      expect(m.title.length).toBeGreaterThan(5);
      expect(m.body.length).toBeGreaterThan(10);
    }
  });
});

describe('settings', () => {
  it('keeps valid values and replaces invalid ones with defaults', () => {
    const s = parseSettings({
      instrument: 'glass',
      layout: 'blues',
      root: 14,
      range: 11,
      lowC: 61,
      sensitivity: 3,
      useThumbs: 'yes',
      reverb: -1,
    });
    expect(s.instrument).toBe('glass');
    expect(s.layout).toBe('blues');
    expect(s.root).toBe(11);
    expect(s.range).toBe(11);
    expect(s.lowC).toBe(60);
    expect(s.sensitivity).toBe(1);
    expect(s.useThumbs).toBe(DEFAULT_SETTINGS.useThumbs);
    expect(s.reverb).toBe(0);
    expect(parseSettings({ instrument: 'banjo', layout: 'x', range: 7 })).toMatchObject({
      instrument: 'grand',
      layout: 'piano',
      range: 'auto',
    });
    expect(parseSettings(null)).toBe(DEFAULT_SETTINGS);
  });

  it('loads and saves through storage, surviving broken storage', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    saveSettings(storage, { ...DEFAULT_SETTINGS, instrument: 'electric' });
    expect(loadSettings(storage).instrument).toBe('electric');
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(loadSettings(broken)).toBe(DEFAULT_SETTINGS);
    expect(() => {
      saveSettings(broken, DEFAULT_SETTINGS);
    }).not.toThrow();
    expect(loadSettings(null)).toBe(DEFAULT_SETTINGS);
    expect(loadSettings({ getItem: () => '{not json' })).toBe(DEFAULT_SETTINGS);
  });

  it('describes the instruments', () => {
    expect(isInstrumentName('grand')).toBe(true);
    expect(isInstrumentName(3)).toBe(false);
    expect(INSTRUMENTS.electric.gmProgram).toBe(4);
  });
});

describe('computer-keyboard shortcuts', () => {
  it('plays a piano by physical key', () => {
    const l = pianoLayout(48, 15);
    expect(noteForCode('KeyA', l)).toBe(48);
    expect(noteForCode('KeyW', l)).toBe(49);
    expect(noteForCode('KeyK', l)).toBe(60);
    expect(noteForCode('KeyQ', l)).toBeNull();
    expect(noteForCode('Quote', pianoLayout(48, 8))).toBeNull(); // off the end of a short keyboard
  });

  it('plays pads in order along two rows', () => {
    const l = padLayout([60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 86]);
    expect(noteForCode('KeyA', l)).toBe(60);
    expect(noteForCode('Quote', l)).toBe(84);
    expect(noteForCode('KeyQ', l)).toBe(86);
    expect(noteForCode('KeyW', l)).toBeNull();
  });

  it('maps commands, keeping R for notes on pads', () => {
    const piano = pianoLayout(48, 15);
    const pads = padLayout([60, 62]);
    expect(commandForCode('Space', piano)).toBe('sustain');
    expect(commandForCode('KeyZ', piano)).toBe('octaveDown');
    expect(commandForCode('ArrowRight', piano)).toBe('octaveUp');
    expect(commandForCode('KeyR', piano)).toBe('record');
    expect(commandForCode('KeyR', pads)).toBeNull();
    expect(commandForCode('Slash', piano)).toBe('help');
    expect(commandForCode('Backquote', piano)).toBe('diagnostics');
    expect(commandForCode('Escape', piano)).toBe('close');
    expect(commandForCode('KeyA', piano)).toBeNull();
  });
});

describe('viewport', () => {
  it('covers a 16:9 video onto a portrait phone, cropping the sides', () => {
    const t = coverTransform(1280, 720, 400, 800);
    expect(t.drawHeight).toBe(800);
    expect(t.drawWidth).toBeCloseTo(1422.2, 1);
    expect(t.offsetX).toBeLessThan(0);
    const centre = videoToStage({ x: 0.5, y: 0.5 }, t, 400, 800);
    expect(centre.x).toBeCloseTo(0.5);
    expect(centre.y).toBeCloseTo(0.5);
    const edge = videoToStage({ x: 0, y: 0 }, t, 400, 800);
    expect(edge.x).toBeLessThan(0); // off screen
  });

  it('copes with a video that has no size yet', () => {
    expect(coverTransform(0, 0, 100, 50)).toMatchObject({ scale: 1, drawWidth: 100 });
  });
});

describe('random', () => {
  it('is repeatable and roughly normal', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect(a()).toBe(b());
    const r = mulberry32(1);
    let sum = 0;
    let sq = 0;
    for (let i = 0; i < 5000; i++) {
      const g = gaussian(r);
      sum += g;
      sq += g * g;
    }
    expect(Math.abs(sum / 5000)).toBeLessThan(0.06);
    expect(Math.sqrt(sq / 5000)).toBeCloseTo(1, 1);
  });
});

describe('MediaPipe result conversion', () => {
  it('mirrors x and swaps handedness for the selfie view', () => {
    const lm = Array.from({ length: 21 }, (_, i) => ({ x: 0.2, y: i / 21, z: 0, visibility: 1 }));
    const obs = toObservations({
      landmarks: [lm],
      worldLandmarks: [lm.map((p) => ({ ...p, x: 0.01 }))],
      handedness: [[{ categoryName: 'Left', displayName: 'Left', score: 0.9, index: 0 }]],
    });
    expect(obs[0]!.image[0]!.x).toBeCloseTo(0.8);
    expect(obs[0]!.world[0]!.x).toBeCloseTo(-0.01);
    expect(obs[0]!.handedness).toBe('Right');
    expect(obs[0]!.score).toBe(0.9);
    const none = toObservations({ landmarks: [lm], worldLandmarks: [], handedness: [] });
    expect(none[0]!.handedness).toBe('Unknown');
    expect(none[0]!.score).toBe(0);
  });
});
