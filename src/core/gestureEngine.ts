import { FINGERS, fingerFlexion, fingerTip, palmCentre, type FingerName, type TrackingFrame } from './hand';
import { HandAssociator, type Point2 } from './handAssociator';
import { OneEuroFilter } from './oneEuro';
import { FingerTapDetector, tapParamsFor } from './tapDetector';
import type { Vec3 } from './vec';

export interface GestureOptions {
  /** 0..1: how small a tap still plays. */
  readonly sensitivity: number;
  /** Whether thumbs play notes (they are the noisiest finger to track). */
  readonly useThumbs: boolean;
  /** Ignore a finger that is only being dragged along by its neighbour. */
  readonly suppressCoupled: boolean;
}

export const DEFAULT_GESTURE_OPTIONS: GestureOptions = {
  sensitivity: 0.5,
  useThumbs: false,
  suppressCoupled: true,
};

/** Maps a display-space landmark (0..1 of the video frame) to stage space (0..1 of the canvas). */
export type StageMapper = (p: Vec3) => Point2;

export interface FingerCursor {
  readonly handId: number;
  readonly finger: FingerName;
  /** Smoothed fingertip, stage space. */
  readonly x: number;
  readonly y: number;
  /** 0 at rest, 1 at the press threshold. */
  readonly progress: number;
  readonly down: boolean;
  /** Whether this finger can play (false for thumbs when they are switched off). */
  readonly active: boolean;
}

export type GestureEvent =
  | {
      readonly kind: 'press';
      readonly handId: number;
      readonly finger: FingerName;
      readonly velocity: number;
      readonly x: number;
      readonly y: number;
      readonly time: number;
    }
  | { readonly kind: 'release'; readonly handId: number; readonly finger: FingerName; readonly time: number };

export interface HandPose {
  readonly id: number;
  readonly handedness: string;
  /** All 21 landmarks in stage space. */
  readonly points: readonly Point2[];
}

export interface GestureResult {
  readonly events: GestureEvent[];
  readonly cursors: FingerCursor[];
  readonly hands: HandPose[];
}

interface FingerState {
  readonly detector: FingerTapDetector;
  readonly flexFilter: OneEuroFilter;
  readonly xFilter: OneEuroFilter;
  readonly yFilter: OneEuroFilter;
  /** True while a press that was suppressed is being held: its release is silent too. */
  silent: boolean;
}

interface HandState {
  readonly id: number;
  readonly fingers: Record<FingerName, FingerState>;
  lastSeen: number;
}

/** A neighbour must be at least this much more bent, and moving, to count as the real tap. */
const COUPLING_RATIO = 0.62;
/** Keep a hand that vanished for a frame or two, so one dropped frame doesn't cut a held note. */
const LOST_GRACE_MS = 160;

/**
 * The whole gesture pipeline for one frame: hand ids → per-finger bend →
 * smoothing → tap detection → coupled-finger suppression → events.
 * It knows nothing about keys or sound; the app turns `press.x/y` into notes.
 */
export class GestureEngine {
  private readonly associator = new HandAssociator();
  private hands = new Map<number, HandState>();
  private options: GestureOptions;

  constructor(
    private mapper: StageMapper,
    options: Partial<GestureOptions> = {},
  ) {
    this.options = { ...DEFAULT_GESTURE_OPTIONS, ...options };
  }

  setMapper(mapper: StageMapper): void {
    this.mapper = mapper;
  }

  setOptions(options: Partial<GestureOptions>): void {
    this.options = { ...this.options, ...options };
    for (const hand of this.hands.values()) {
      for (const f of FINGERS) hand.fingers[f].detector.setParams(tapParamsFor(this.options.sensitivity, f));
    }
  }

  get currentOptions(): GestureOptions {
    return this.options;
  }

  update(frame: TrackingFrame): GestureResult {
    const t = frame.time;
    const events: GestureEvent[] = [];
    const cursors: FingerCursor[] = [];
    const poses: HandPose[] = [];

    const centres = frame.hands.map((h) => this.mapper({ ...palmCentre(h.image), z: 0 }));
    const ids = this.associator.assign(centres, t);
    const seen = new Set<number>();

    frame.hands.forEach((obs, i) => {
      const id = ids[i]!;
      seen.add(id);
      const hand = this.hands.get(id) ?? this.createHand(id);
      hand.lastSeen = t;
      const points = obs.image.map((p) => this.mapper(p));
      poses.push({ id, handedness: obs.handedness, points });

      type Candidate = { finger: FingerName; press: NonNullable<ReturnType<FingerTapDetector['update']>['press']> };
      const candidates: Candidate[] = [];
      for (const finger of FINGERS) {
        const st = hand.fingers[finger];
        const tip = points[fingerTip(finger)]!;
        const x = st.xFilter.filter(tip.x, t);
        const y = st.yFilter.filter(tip.y, t);
        const flex = st.flexFilter.filter(fingerFlexion(obs.world, finger), t);
        const active = finger !== 'thumb' || this.options.useThumbs;
        const upd = st.detector.update(t, flex, { x, y });
        if (upd.release) {
          if (!st.silent) events.push({ kind: 'release', handId: id, finger, time: t });
          st.silent = false;
        }
        if (upd.press) {
          if (active) candidates.push({ finger, press: upd.press });
          else st.silent = true;
        }
        cursors.push({ handId: id, finger, x, y, progress: st.detector.progress, down: st.detector.isDown, active });
      }

      for (const c of candidates) {
        const st = hand.fingers[c.finger];
        if (this.options.suppressCoupled && this.isDraggedAlong(hand, c.finger, c.press.excess, c.press.speed)) {
          st.silent = true;
          continue;
        }
        events.push({
          kind: 'press',
          handId: id,
          finger: c.finger,
          velocity: c.press.velocity,
          x: c.press.aim.x,
          y: c.press.aim.y,
          time: t,
        });
      }
    });

    // Hands that left the frame: release their notes once the grace period is over.
    for (const [id, hand] of this.hands) {
      if (seen.has(id) || t - hand.lastSeen <= LOST_GRACE_MS) continue;
      events.push(...this.dropHand(hand, t));
    }
    return { events, cursors, hands: poses };
  }

  /** Releases every held finger (for example when the camera stops). */
  releaseAll(time: number): GestureEvent[] {
    const events: GestureEvent[] = [];
    for (const hand of this.hands.values()) events.push(...this.dropHand(hand, time));
    this.associator.reset();
    return events;
  }

  private dropHand(hand: HandState, time: number): GestureEvent[] {
    const events: GestureEvent[] = [];
    for (const finger of FINGERS) {
      const st = hand.fingers[finger];
      if (st.detector.reset() && !st.silent) events.push({ kind: 'release', handId: hand.id, finger, time });
      st.silent = false;
    }
    this.hands.delete(hand.id);
    return events;
  }

  /**
   * Fingers share tendons, so a hard tap with the middle finger drags the
   * ring finger part of the way. A candidate is "dragged along" when another
   * finger on the same hand is clearly more bent *and still moving* at a
   * comparable speed. A finger that is merely held down (a chord, or a trill
   * where the first finger has stopped) never suppresses its neighbour.
   */
  private isDraggedAlong(hand: HandState, finger: FingerName, excess: number, speed: number): boolean {
    for (const other of FINGERS) {
      if (other === finger) continue;
      const st = hand.fingers[other];
      if (other === 'thumb' && !this.options.useThumbs) continue;
      if (!st.detector.isDown || st.silent) continue;
      if (st.detector.excess * COUPLING_RATIO > excess && st.detector.speed > speed * 0.5) return true;
    }
    return false;
  }

  private createHand(id: number): HandState {
    const make = (finger: FingerName): FingerState => ({
      detector: new FingerTapDetector(tapParamsFor(this.options.sensitivity, finger)),
      // Bend: light smoothing that opens right up during a fast tap.
      flexFilter: new OneEuroFilter({ minCutoff: 3, beta: 0.04, dCutoff: 1 }),
      // Fingertip position (0..1 units): steady while hovering, quick when the hand jumps.
      xFilter: new OneEuroFilter({ minCutoff: 1.6, beta: 20, dCutoff: 2.5 }),
      yFilter: new OneEuroFilter({ minCutoff: 1.6, beta: 20, dCutoff: 2.5 }),
      silent: false,
    });
    const hand: HandState = {
      id,
      lastSeen: 0,
      fingers: {
        thumb: make('thumb'),
        index: make('index'),
        middle: make('middle'),
        ring: make('ring'),
        pinky: make('pinky'),
      },
    };
    this.hands.set(id, hand);
    return hand;
  }
}
