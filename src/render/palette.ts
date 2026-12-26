/** Colours used on the canvas, as functions of a hue in degrees. */
export const hsla = (h: number, s: number, l: number, a = 1): string =>
  `hsla(${Math.round(((h % 360) + 360) % 360)}, ${s}%, ${l}%, ${a})`;

export const keyLit = (hue: number): string => hsla(hue, 85, 66);
export const keyLitDark = (hue: number): string => hsla(hue, 75, 46);
export const glow = (hue: number, alpha: number): string => hsla(hue, 95, 62, alpha);

export const INK = '#06070f';
export const GHOST_HUE = 188;
