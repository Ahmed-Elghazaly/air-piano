import type { Point2 } from './handAssociator';

export interface CoverTransform {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly drawWidth: number;
  readonly drawHeight: number;
}

/**
 * How a `srcW`×`srcH` video is drawn to fill a `dstW`×`dstH` stage without
 * distortion, like CSS `object-fit: cover` (the overflow is cropped, centred).
 */
export function coverTransform(srcW: number, srcH: number, dstW: number, dstH: number): CoverTransform {
  if (srcW <= 0 || srcH <= 0) return { scale: 1, offsetX: 0, offsetY: 0, drawWidth: dstW, drawHeight: dstH };
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const drawWidth = srcW * scale;
  const drawHeight = srcH * scale;
  return { scale, offsetX: (dstW - drawWidth) / 2, offsetY: (dstH - drawHeight) / 2, drawWidth, drawHeight };
}

/** Maps a point given as 0..1 of the video frame to 0..1 of the stage, through a cover transform. */
export function videoToStage(p: Point2, t: CoverTransform, dstW: number, dstH: number): Point2 {
  return {
    x: (t.offsetX + p.x * t.drawWidth) / dstW,
    y: (t.offsetY + p.y * t.drawHeight) / dstH,
  };
}
