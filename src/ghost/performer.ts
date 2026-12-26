import { FINGERS, fingerTip, type FingerName, type HandObservation, type TrackingFrame } from '../core/hand';
import { smoothstep } from '../core/vec';
import { buildHand, type HandSide } from './handModel';
import type { Score, ScoreNote } from './scores';

/** Where a note's key is, in stage space. */
export interface KeyTarget {
  /** Centre and half-width of the key's air target (0..1 across the stage). */
  readonly x: number;
  readonly halfWidth: number;
  /** True when the fingertip must be in the upper "sharps" zone. */
  readonly sharpZone: boolean;
}

export interface StageInfo {
  /** Stage width ÷ height. */
  readonly aspect: number;
  /** Top of the sharps zone's lower edge, as 0..1 down the stage. */
  readonly splitY: number;
  /** Width of one white key, 0..1 of the stage. */
  readonly keyWidth: number;
  readonly target: (midi: number) => KeyTarget | null;
}

const PLAYING_FINGERS: readonly FingerName[] = ['index', 'middle', 'ring', 'pinky'];

/** Tap shape: how far, and how fast, the ghost's fingers move. */
const TAP_DEPTH = 52; // degrees of extra bend
const DESCEND = 0.075; // seconds to go down
const LIFT = 0.09; // seconds to come back up

interface PlannedNote {
  readonly note: ScoreNote;
  readonly finger: FingerName;
  /** Seconds when the finger starts to move down and when it starts to lift. */
  readonly down: number;
  up: number;
  /** Wrist position to hold while this note is aimed and played. */
  readonly handX: number;
  readonly handY: number;
  /** The hand glides from the previous position between these times. */
  readonly moveFrom: number;
  readonly moveTo: number;
}

interface HandPlan {
  readonly side: HandSide;
  readonly restX: number;
  readonly restY: number;
  readonly notes: readonly PlannedNote[];
  /** Each finger's tip offset from the wrist at rest, in stage units. */
  readonly tipOffset: Readonly<Record<FingerName, number>>;
  readonly tipRise: number;
}

/**
 * Plans and animates two hands playing a {@link Score}. The plan picks, for
 * each note, a finger that is already over the key if there is one (so the
 * hand stays still, like a real player), and otherwise slides the hand so the
 * nearest finger lands on it, finishing the move before the finger starts down.
 */
export class GhostPerformer {
  private readonly plans: HandPlan[];
  readonly handScale: number;

  constructor(
    readonly score: Score,
    private readonly stage: StageInfo,
  ) {
    // Size the hand so index-to-pinky spans about a key, but never so big it covers the keyboard.
    this.handScale = Math.min(2.2, Math.max(0.9, (1.05 * stage.keyWidth * stage.aspect) / 0.062));
    this.plans = (['Left', 'Right'] as const).map((side) => this.planHand(side));
  }

  /** The planned finger for each note, in score order (exposed for tests and captions). */
  get plannedFingers(): { note: ScoreNote; finger: FingerName }[] {
    return this.plans
      .flatMap((p) => p.notes.map((n) => ({ note: n.note, finger: n.finger })))
      .sort((a, b) => a.note.time - b.note.time);
  }

  /** The two hands at `seconds` into the piece. `timeMs` is stamped on the frame. */
  frameAt(seconds: number, timeMs = seconds * 1000): TrackingFrame {
    return { time: timeMs, hands: this.plans.map((p) => this.handAt(p, seconds)) };
  }

  private handAt(plan: HandPlan, t: number): HandObservation {
    let x = plan.restX;
    let y = plan.restY;
    for (const n of plan.notes) {
      if (t < n.moveFrom) break;
      const k = smoothstep(n.moveFrom, n.moveTo, t);
      x += (n.handX - x) * k;
      y += (n.handY - y) * k;
    }
    const sway = 0.0025 * Math.sin(t * 1.9 + (plan.side === 'Left' ? 0 : 2));
    const flex: Partial<Record<FingerName, number>> = {};
    for (const f of FINGERS) {
      // A little life in idle fingers, far below any tap threshold.
      flex[f] = 3 * Math.sin(t * 2.3 + f.length * 1.7 + (plan.side === 'Left' ? 1 : 0));
    }
    for (const n of plan.notes) {
      const amount = smoothstep(n.down, n.down + DESCEND, t) - smoothstep(n.up, n.up + LIFT, t);
      if (amount > 0) flex[n.finger] = (flex[n.finger] ?? 0) + TAP_DEPTH * amount;
    }
    return buildHand({
      side: plan.side,
      x: x + sway,
      y,
      scale: this.handScale,
      aspect: this.stage.aspect,
      roll: plan.side === 'Left' ? -0.08 : 0.08,
      flex,
    });
  }

  private planHand(side: HandSide): HandPlan {
    const { aspect, splitY } = this.stage;
    const probe = buildHand({ side, x: 0, y: 0, scale: this.handScale, aspect, roll: side === 'Left' ? -0.08 : 0.08 });
    const tipOffset = Object.fromEntries(FINGERS.map((f) => [f, probe.image[fingerTip(f)]!.x])) as Record<
      FingerName,
      number
    >;
    // How far above the wrist the fingertips sit (the middle finger's, as a reference).
    const tipRise = probe.image[fingerTip('middle')]!.y;
    // Fingertips just below the dotted line for white keys, well above it for black ones.
    const lowTipY = splitY + 0.06;
    const highTipY = Math.max(0.1, splitY - 0.15);

    const restX = side === 'Left' ? 0.27 : 0.71;
    const restY = lowTipY - tipRise;
    const notes: PlannedNote[] = [];
    let handX = restX;
    let handY = restY;
    let free = 0; // when the hand is next free to move

    const mine = this.score.notes.filter((n) => n.hand === side[0]);
    for (const note of mine) {
      const target = this.stage.target(note.midi);
      if (!target) continue;
      const down = note.time - DESCEND * 0.55;
      const up = note.time + note.duration;
      const wantY = (target.sharpZone ? highTipY : lowTipY) - tipRise;

      let finger: FingerName | null = null;
      let best = Infinity;
      if (Math.abs(wantY - handY) < 0.02) {
        for (const f of PLAYING_FINGERS) {
          const d = Math.abs(handX + tipOffset[f] - target.x);
          if (d < target.halfWidth * 0.5 && d < best) {
            best = d;
            finger = f;
          }
        }
      }
      let newX = handX;
      if (!finger) {
        best = Infinity;
        for (const f of PLAYING_FINGERS) {
          // Prefer the middle fingers when the distances are close.
          const d = Math.abs(target.x - (handX + tipOffset[f])) + (f === 'middle' || f === 'index' ? 0 : 0.01);
          if (d < best) {
            best = d;
            finger = f;
          }
        }
        newX = target.x - tipOffset[finger!];
      }
      newX = Math.min(0.95, Math.max(0.05, newX));

      const moveTo = down - 0.07;
      const moveFrom = Math.min(Math.max(free, moveTo - 0.4), moveTo - 0.06);
      // A finger striking the same key again must be fully up first, so shorten the earlier note.
      const prev = notes.at(-1);
      if (prev && prev.finger === finger && prev.up + LIFT > down - 0.015) {
        prev.up = Math.max(prev.down + DESCEND + 0.02, down - LIFT - 0.015);
      }
      notes.push({ note, finger: finger!, down, up, handX: newX, handY: wantY, moveFrom, moveTo });
      handX = newX;
      handY = wantY;
      free = up + LIFT * 0.6;
    }
    return { side, restX, restY, notes, tipOffset, tipRise };
  }
}
