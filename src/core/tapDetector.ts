import { clamp } from './vec';

/**
 * Tuning for one finger's tap detector. Angles are in degrees of
 * {@link fingerFlexion}; times in milliseconds.
 */
export interface TapParams {
  /** How far past its resting bend a finger must go to count as pressed. */
  readonly pressDelta: number;
  /** Below this fraction of `pressDelta` (above rest) a pressed finger is released. */
  readonly releaseRatio: number;
  /** Lifting this many degrees back from the deepest point also releases, so fast repeats work. */
  readonly releaseFromPeak: number;
  /** After a release, a new press must rise this fraction of `pressDelta` above the lowest point since. */
  readonly rearmRatio: number;
  /** The bend must have happened at least this fast (degrees per second). Slow curls never play. */
  readonly minSpeed: number;
  /** Speed that maps to full velocity. */
  readonly fullSpeed: number;
  /** How far back to look for the start of the movement. */
  readonly onsetWindowMs: number;
  /** Time constant for the resting pose to follow a finger that drifts more bent. */
  readonly baselineRiseMs: number;
  /** Time constant for the resting pose to follow a finger that straightens. */
  readonly baselineFallMs: number;
  /** Minimum time between two presses of the same finger. */
  readonly refractoryMs: number;
}

export const DEFAULT_TAP_PARAMS: TapParams = {
  pressDelta: 28,
  releaseRatio: 0.5,
  releaseFromPeak: 18,
  rearmRatio: 0.6,
  minSpeed: 185,
  fullSpeed: 900,
  onsetWindowMs: 180,
  baselineRiseMs: 1200,
  baselineFallMs: 240,
  refractoryMs: 60,
};

export interface AimPoint {
  readonly x: number;
  readonly y: number;
}

export interface PressInfo {
  /** 0..1, from how fast the finger moved. */
  readonly velocity: number;
  /** Where the fingertip was just before it started to move: what the player aimed at. */
  readonly aim: AimPoint;
  /** Bend above rest at the moment of the press, in degrees. */
  readonly excess: number;
  /** Bend speed at the moment of the press, in degrees per second. */
  readonly speed: number;
}

export interface FingerUpdate {
  readonly press: PressInfo | null;
  readonly release: boolean;
}

interface Sample {
  readonly t: number;
  readonly flex: number;
  readonly aim: AimPoint;
}

/**
 * Turns a stream of finger bends into presses and releases.
 *
 * A press is a quick bend (like tapping a table) that goes `pressDelta` past
 * the finger's own resting bend. The resting bend adapts: it follows a finger
 * that straightens almost at once, and one that drifts more bent only slowly,
 * so a relaxed, half-curled hand works and slowly closing your hand never plays.
 * Release uses hysteresis so jitter around the threshold can't stutter.
 */
export class FingerTapDetector {
  private down = false;
  private baseline: number | null = null;
  private peak = 0;
  /** Least bend since the last release: a new press must rise well clear of it. */
  private rearmLow = Infinity;
  private lastPress = -Infinity;
  private history: Sample[] = [];
  private lastFlex = 0;
  private lastTime = 0;
  private speedNow = 0;

  constructor(private params: TapParams = DEFAULT_TAP_PARAMS) {}

  setParams(params: TapParams): void {
    this.params = params;
  }

  get isDown(): boolean {
    return this.down;
  }

  /** Bend above the resting pose, in degrees (0 until the first sample). */
  get excess(): number {
    return this.baseline === null ? 0 : this.lastFlex - this.baseline;
  }

  /** Bend speed over roughly the last 50 ms, degrees per second (positive = bending). */
  get speed(): number {
    return this.speedNow;
  }

  /** 0 at rest, 1 at the press threshold (and while pressed). Drives the on-screen ring. */
  get progress(): number {
    if (this.down) return 1;
    return clamp(this.excess / this.params.pressDelta, 0, 1);
  }

  update(t: number, flex: number, aim: AimPoint): FingerUpdate {
    const p = this.params;
    const dtMs = this.baseline === null ? 0 : t - this.lastTime;
    this.lastFlex = flex;
    this.lastTime = t;
    this.history.push({ t, flex, aim });
    while (this.history.length > 2 && this.history[0]!.t < t - p.onsetWindowMs) this.history.shift();
    this.speedNow = this.computeSpeed(t);

    if (this.baseline === null) {
      this.baseline = flex;
      return { press: null, release: false };
    }

    if (this.down) {
      this.peak = Math.max(this.peak, flex);
      const excess = flex - this.baseline;
      if (excess < p.pressDelta * p.releaseRatio || flex <= this.peak - p.releaseFromPeak) {
        this.down = false;
        this.rearmLow = flex;
        return { press: null, release: true };
      }
      return { press: null, release: false };
    }

    // Resting pose: fast to follow straightening, slow to follow bending.
    if (dtMs > 0) {
      const tau = flex < this.baseline ? p.baselineFallMs : p.baselineRiseMs;
      this.baseline += (flex - this.baseline) * (1 - Math.exp(-dtMs / tau));
    }

    this.rearmLow = Math.min(this.rearmLow, flex);
    const excess = flex - this.baseline;
    if (excess < p.pressDelta || t - this.lastPress < p.refractoryMs) {
      return { press: null, release: false };
    }
    // After a partial lift (a fast repeat), the finger must come back down
    // decisively; tracking jitter while a key is held can't fake a second note.
    if (flex - this.rearmLow < p.pressDelta * p.rearmRatio) return { press: null, release: false };

    // Where did the movement start? The latest sample still close to the
    // least-bent one in the window: the instant before the finger set off.
    // Its position is what the player aimed at, and timing from it gives speed.
    let low = this.history[0]!;
    for (const s of this.history) if (s.flex < low.flex) low = s;
    const startLevel = low.flex + 0.2 * (flex - low.flex);
    let onset = low;
    for (const s of this.history) if (s.t >= low.t && s.t < t && s.flex <= startLevel) onset = s;
    const elapsed = (t - onset.t) / 1000;
    const speed = elapsed > 0 ? (flex - onset.flex) / elapsed : 0;
    if (speed < p.minSpeed) return { press: null, release: false };

    this.down = true;
    this.peak = flex;
    this.lastPress = t;
    const v = clamp((speed - p.minSpeed) / (p.fullSpeed - p.minSpeed), 0, 1);
    return {
      press: { velocity: 0.3 + 0.7 * Math.pow(v, 0.7), aim: onset.aim, excess, speed },
      release: false,
    };
  }

  /** Forgets everything (for example when the hand is lost). Returns true if it was pressed. */
  reset(): boolean {
    const wasDown = this.down;
    this.down = false;
    this.baseline = null;
    this.rearmLow = Infinity;
    this.history = [];
    this.speedNow = 0;
    return wasDown;
  }

  private computeSpeed(t: number): number {
    let ref: Sample | undefined;
    for (let i = this.history.length - 2; i >= 0; i--) {
      ref = this.history[i];
      if (t - ref!.t >= 45) break;
    }
    if (!ref || ref.t >= t) return 0;
    return ((this.lastFlex - ref.flex) * 1000) / (t - ref.t);
  }
}

/**
 * Tap parameters for a sensitivity from 0 (needs big, fast taps) to 1 (the
 * lightest twitch plays). Thumbs and ring fingers get a little more travel:
 * the thumb is noisier to track and the ring finger moves with its neighbours.
 */
export function tapParamsFor(sensitivity: number, finger: string): TapParams {
  const s = clamp(sensitivity, 0, 1);
  const fingerScale = finger === 'ring' ? 1.12 : finger === 'thumb' ? 1.05 : 1;
  const pressDelta = (40 - 24 * s) * fingerScale;
  const minSpeed = 260 - 150 * s;
  return {
    ...DEFAULT_TAP_PARAMS,
    pressDelta,
    releaseFromPeak: Math.max(12, pressDelta * 0.65),
    minSpeed,
    fullSpeed: minSpeed * 5,
  };
}
