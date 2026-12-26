import { FINGERS, LANDMARK_COUNT, type FingerName, type HandObservation } from '../core/hand';
import { add, rotateZ, scale, vec3, type Vec3 } from '../core/vec';

/**
 * A simple kinematic hand that produces the same 21 landmarks MediaPipe
 * does. The demo "plays" by animating this hand, and the landmarks go
 * through exactly the same gesture pipeline as a real camera's, so the demo
 * is a live test of the detector rather than a recording of notes.
 *
 * Axes match MediaPipe's world landmarks: x right, y down, z away from the
 * camera; units are metres. The palm faces the camera with fingers up.
 */

export type HandSide = 'Left' | 'Right';

interface FingerGeometry {
  /** Knuckle position relative to the wrist, for a right hand (thumb towards -x). */
  readonly base: Vec3;
  /** Sideways fan of the finger, degrees (positive leans towards +x). */
  readonly splay: number;
  readonly lengths: readonly [number, number, number];
  /** Resting bend at each joint, degrees. */
  readonly rest: readonly [number, number, number];
}

const GEOMETRY: Readonly<Record<Exclude<FingerName, 'thumb'>, FingerGeometry>> = {
  index: { base: vec3(-0.03, -0.085, 0), splay: -7, lengths: [0.04, 0.024, 0.02], rest: [8, 12, 6] },
  middle: { base: vec3(-0.009, -0.089, 0), splay: -1, lengths: [0.045, 0.028, 0.021], rest: [7, 12, 6] },
  ring: { base: vec3(0.011, -0.083, 0), splay: 5, lengths: [0.042, 0.026, 0.02], rest: [8, 13, 6] },
  pinky: { base: vec3(0.029, -0.072, 0), splay: 12, lengths: [0.032, 0.019, 0.018], rest: [9, 13, 7] },
};

/** How an extra bend is shared out between the knuckle, middle and end joints. */
const BEND_SHARE = [0.5, 0.35, 0.15] as const;

export interface HandPoseParams {
  readonly side: HandSide;
  /** Wrist position in display space (0..1 across and down the stage). */
  readonly x: number;
  readonly y: number;
  /** Display-height units per metre (how big the hand looks). */
  readonly scale: number;
  /** Stage width ÷ height, so the hand isn't stretched. */
  readonly aspect: number;
  /** Tilt of the whole hand in radians (positive leans the fingers towards +x). */
  readonly roll?: number;
  /** Extra bend per finger on top of the resting pose, degrees. */
  readonly flex?: Partial<Record<FingerName, number>>;
}

const rad = (deg: number): number => (deg * Math.PI) / 180;

/** Direction of a finger segment fanned by `splay` and bent by `bend` towards the camera. */
const segmentDir = (splay: number, bend: number): Vec3 => {
  const s = rad(splay);
  const b = rad(bend);
  return vec3(Math.sin(s) * Math.cos(b), -Math.cos(s) * Math.cos(b), -Math.sin(b));
};

/** World landmarks (metres, relative to the wrist) for a right hand. Mirrored afterwards for a left one. */
function rightHandWorld(flex: Partial<Record<FingerName, number>>): Vec3[] {
  const pts: Vec3[] = new Array<Vec3>(LANDMARK_COUNT).fill(vec3(0, 0, 0));
  pts[0] = vec3(0, 0, 0);

  for (const finger of FINGERS) {
    const extra = flex[finger] ?? 0;
    if (finger === 'thumb') {
      // The thumb leans out sideways and curls across the palm.
      const cmc = vec3(-0.024, -0.022, -0.008);
      let dir = segmentDir(-48, 20);
      const mcp = add(cmc, scale(dir, 0.034));
      const bend1 = 10 + extra * 0.55;
      const bend2 = 8 + extra * 0.45;
      dir = segmentDir(-48 + bend1 * 0.6, 20 + bend1);
      const ip = add(mcp, scale(dir, 0.03));
      dir = segmentDir(-48 + (bend1 + bend2) * 0.6, 20 + bend1 + bend2);
      const tip = add(ip, scale(dir, 0.024));
      pts[1] = cmc;
      pts[2] = mcp;
      pts[3] = ip;
      pts[4] = tip;
      continue;
    }
    const g = GEOMETRY[finger];
    const first = finger === 'index' ? 5 : finger === 'middle' ? 9 : finger === 'ring' ? 13 : 17;
    let p = g.base;
    pts[first] = p;
    let bend = 0;
    for (let j = 0; j < 3; j++) {
      bend += g.rest[j]! + extra * BEND_SHARE[j]!;
      p = add(p, scale(segmentDir(g.splay, bend), g.lengths[j]!));
      pts[first + j + 1] = p;
    }
  }
  return pts;
}

/** Builds one hand observation: image landmarks in display space plus world landmarks. */
export function buildHand(params: HandPoseParams): HandObservation {
  const mirror = params.side === 'Left' ? -1 : 1;
  const roll = params.roll ?? 0;
  const local = rightHandWorld(params.flex ?? {}).map((p) => rotateZ(vec3(p.x * mirror, p.y, p.z), roll));

  // MediaPipe's world landmarks are centred on the hand, not the wrist.
  const centre = scale(
    local.reduce((a, b) => add(a, b), vec3(0, 0, 0)),
    1 / local.length,
  );
  const world = local.map((p) => vec3(p.x - centre.x, p.y - centre.y, p.z - centre.z));
  const image = local.map((p) =>
    vec3(params.x + (p.x * params.scale) / params.aspect, params.y + p.y * params.scale, p.z * params.scale),
  );
  return { image, world, handedness: params.side, score: 1 };
}
