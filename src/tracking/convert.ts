import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';
import type { HandObservation } from '../core/hand';
import { vec3 } from '../core/vec';

/**
 * MediaPipe's coordinates are for the raw camera image. The player sees a
 * mirror, so flip x. MediaPipe also labels handedness as if the image were
 * already mirrored; a raw front-camera image is not, so swap the labels.
 */
export function toObservations(
  result: Pick<HandLandmarkerResult, 'landmarks' | 'worldLandmarks' | 'handedness'>,
): HandObservation[] {
  return result.landmarks.map((lm, i) => {
    const world = result.worldLandmarks[i] ?? lm;
    const label = result.handedness[i]?.[0];
    const name = label?.categoryName === 'Left' ? 'Right' : label?.categoryName === 'Right' ? 'Left' : 'Unknown';
    return {
      image: lm.map((p) => vec3(1 - p.x, p.y, p.z)),
      world: world.map((p) => vec3(-p.x, p.y, p.z)),
      handedness: name,
      score: label?.score ?? 0,
    };
  });
}
