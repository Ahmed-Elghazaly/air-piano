import { angleBetween, sub, type Vec3 } from './vec';

/**
 * The 21 hand landmarks, in the order MediaPipe Hands returns them.
 * https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker
 */
export const LM = {
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_DIP: 7,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_DIP: 11,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_PIP: 14,
  RING_DIP: 15,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_DIP: 19,
  PINKY_TIP: 20,
} as const;

export const LANDMARK_COUNT = 21;

export type FingerName = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
export const FINGERS: readonly FingerName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];

/** Each finger's joints from its base to its tip. */
export const FINGER_JOINTS: Readonly<Record<FingerName, readonly [number, number, number, number]>> = {
  thumb: [LM.THUMB_CMC, LM.THUMB_MCP, LM.THUMB_IP, LM.THUMB_TIP],
  index: [LM.INDEX_MCP, LM.INDEX_PIP, LM.INDEX_DIP, LM.INDEX_TIP],
  middle: [LM.MIDDLE_MCP, LM.MIDDLE_PIP, LM.MIDDLE_DIP, LM.MIDDLE_TIP],
  ring: [LM.RING_MCP, LM.RING_PIP, LM.RING_DIP, LM.RING_TIP],
  pinky: [LM.PINKY_MCP, LM.PINKY_PIP, LM.PINKY_DIP, LM.PINKY_TIP],
};

export const fingerTip = (finger: FingerName): number => FINGER_JOINTS[finger][3];

/** Bones to draw for the skeleton overlay. */
export const HAND_CONNECTIONS: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
]; // prettier-ignore

/** One tracked hand in one video frame. */
export interface HandObservation {
  /**
   * Landmarks in display space: x and y run 0..1 across the (already mirrored)
   * video frame, y downwards. z is MediaPipe's relative depth and is unused.
   */
  readonly image: readonly Vec3[];
  /** Landmarks in metres around the hand's centre. Rotation-invariant maths uses these. */
  readonly world: readonly Vec3[];
  /** MediaPipe's handedness guess ("Left" | "Right"), as the person sees themselves. */
  readonly handedness: string;
  readonly score: number;
}

export interface TrackingFrame {
  /** Milliseconds, monotonic (performance.now() or a simulated clock). */
  readonly time: number;
  readonly hands: readonly HandObservation[];
}

/**
 * How bent a finger is, in degrees: 0 for a straight finger, about 180–250 for
 * a tight fist. It sums the bend at each joint, measured on the metric world
 * landmarks, so it does not depend on where the hand is or which way it faces.
 *
 * For the four fingers the first segment is measured against the wrist→knuckle
 * line, so bending at the knuckle counts. For the thumb, whose base moves with
 * the palm, only the two outer joints count.
 */
export function fingerFlexion(world: readonly Vec3[], finger: FingerName): number {
  const [a, b, c, d] = FINGER_JOINTS[finger];
  const pa = world[a]!;
  const pb = world[b]!;
  const pc = world[c]!;
  const pd = world[d]!;
  const bc = sub(pc, pb);
  const cd = sub(pd, pc);
  if (finger === 'thumb') {
    return angleBetween(sub(pb, pa), bc) + angleBetween(bc, cd);
  }
  const wrist = world[LM.WRIST]!;
  const ab = sub(pb, pa);
  return angleBetween(sub(pa, wrist), ab) + angleBetween(ab, bc) + angleBetween(bc, cd);
}

/** Centre of the palm in image space: the mean of the wrist and the four knuckles. */
export function palmCentre(image: readonly Vec3[]): { x: number; y: number } {
  const ids = [LM.WRIST, LM.INDEX_MCP, LM.MIDDLE_MCP, LM.RING_MCP, LM.PINKY_MCP];
  let x = 0;
  let y = 0;
  for (const i of ids) {
    x += image[i]!.x;
    y += image[i]!.y;
  }
  return { x: x / ids.length, y: y / ids.length };
}
