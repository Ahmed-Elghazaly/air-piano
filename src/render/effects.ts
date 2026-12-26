import { mulberry32 } from '../core/random';

/**
 * Light that rises from the keys: a ribbon grows up out of a key while it is
 * held and floats away when it is released (a piano roll running upwards),
 * and every strike throws a few sparks. Pure simulation; Stage draws it.
 */
export interface Ribbon {
  readonly owner: string;
  readonly midi: number;
  readonly hue: number;
  readonly velocity: number;
  /** Key edges, 0..1 of the stage width. */
  readonly x0: number;
  readonly x1: number;
  readonly start: number;
  end: number | null;
}

export interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  readonly maxLife: number;
  readonly hue: number;
  readonly size: number;
}

/** Ribbon rise speed, stage heights per second. */
export const RISE_SPEED = 0.32;
const MAX_SPARKS = 500;

export class Effects {
  ribbons: Ribbon[] = [];
  sparks: Spark[] = [];
  private readonly rand = mulberry32(5);
  private lastUpdate = 0;

  constructor(private readonly reducedMotion = false) {}

  /** `x0..x1` are the key's edges and `y` the keyboard's top edge, all 0..1 of the stage. */
  strike(owner: string, midi: number, hue: number, velocity: number, x0: number, x1: number, y: number, now: number) {
    this.release(owner, now);
    this.ribbons.push({ owner, midi, hue, velocity, x0, x1, start: now, end: null });
    if (this.reducedMotion) return;
    const count = Math.round(6 + velocity * 16);
    for (let i = 0; i < count && this.sparks.length < MAX_SPARKS; i++) {
      const angle = -Math.PI / 2 + (this.rand() - 0.5) * 1.6;
      const speed = (0.15 + this.rand() * 0.55) * (0.5 + velocity);
      this.sparks.push({
        x: x0 + (x1 - x0) * this.rand(),
        y,
        vx: Math.cos(angle) * speed * 0.35,
        vy: Math.sin(angle) * speed,
        life: 0,
        maxLife: 0.5 + this.rand() * 0.7,
        hue: hue + (this.rand() - 0.5) * 30,
        size: 1 + this.rand() * 2.5 * velocity,
      });
    }
  }

  release(owner: string, now: number): void {
    for (const r of this.ribbons) if (r.owner === owner && r.end === null) r.end = now;
  }

  releaseAll(now: number): void {
    for (const r of this.ribbons) if (r.end === null) r.end = now;
  }

  /** Advances sparks and drops ribbons that have floated off the top. `keyTop` is 0..1 of the stage. */
  update(now: number, keyTop: number): void {
    const dt = this.lastUpdate === 0 ? 0 : Math.min(0.1, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;
    for (const s of this.sparks) {
      s.life += dt;
      s.vy += 0.5 * dt; // gentle gravity
      s.vx *= 1 - 1.5 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    this.sparks = this.sparks.filter((s) => s.life < s.maxLife);
    this.ribbons = this.ribbons.filter((r) => r.end === null || ribbonSpan(r, now, keyTop).bottom > -0.05);
  }
}

/** A ribbon's vertical extent (0..1 of the stage height): its top rises from the key, its bottom once released. */
export function ribbonSpan(r: Ribbon, now: number, keyTop: number): { top: number; bottom: number } {
  const top = keyTop - ((now - r.start) / 1000) * RISE_SPEED;
  const bottom = r.end === null ? keyTop : keyTop - ((now - r.end) / 1000) * RISE_SPEED;
  return { top, bottom };
}
