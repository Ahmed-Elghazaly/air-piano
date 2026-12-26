import type { FingerCursor, HandPose } from '../core/gestureEngine';
import { HAND_CONNECTIONS } from '../core/hand';
import { BLACK_KEY_LENGTH, type KeyboardLayout } from '../core/keyboard';
import { pitchHue } from '../core/music';
import { coverTransform } from '../core/viewport';
import { ribbonSpan, type Effects } from './effects';
import { airRect, keyRect, stageGeometry, type StageGeometry } from './layoutGeometry';
import { GHOST_HUE, glow, hsla, INK, keyLit, keyLitDark } from './palette';

export interface CursorView extends FingerCursor {
  /** The key this fingertip is aiming at, if any. */
  readonly midi: number | null;
}

export interface SceneState {
  readonly now: number;
  readonly layout: KeyboardLayout;
  /** Lit keys: MIDI note → when it was struck and how hard. */
  readonly lit: ReadonlyMap<number, { readonly since: number; readonly velocity: number }>;
  readonly hands: readonly HandPose[];
  readonly cursors: readonly CursorView[];
  readonly video: HTMLVideoElement | null;
  readonly showCamera: boolean;
  readonly showSkeleton: boolean;
  readonly showLabels: boolean;
  /** Ghost hands are drawn as a cyan hologram. */
  readonly ghost: boolean;
  /** Dim the whole scene (behind the intro card). */
  readonly dimmed: boolean;
}

/**
 * Everything on the canvas: camera, air guides, light ribbons, keyboard,
 * sparks and hands. Plain Canvas 2D, so it runs on any phone; glows come from
 * additive blending rather than shadowBlur, which is slow on mobile GPUs.
 */
export class Stage {
  private readonly ctx: CanvasRenderingContext2D;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private bottomInset = 0;
  geometry: StageGeometry = stageGeometry(1, 1);

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly effects: Effects,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
  }

  /** Call on resize. Returns true if the size changed. */
  resize(cssW: number, cssH: number, bottomInset: number): boolean {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cssW === this.w && cssH === this.h && dpr === this.dpr && bottomInset === this.bottomInset) return false;
    this.w = cssW;
    this.h = cssH;
    this.dpr = dpr;
    this.bottomInset = bottomInset;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.geometry = stageGeometry(cssW, cssH, bottomInset);
    return true;
  }

  get size(): { width: number; height: number } {
    return { width: this.w, height: this.h };
  }

  draw(s: SceneState): void {
    const { ctx, w, h } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    this.drawBackground(s);
    this.drawGuides(s);
    this.effects.update(s.now, this.geometry.top);
    ctx.globalCompositeOperation = 'lighter';
    this.drawRibbons(s);
    this.drawBeams(s);
    ctx.globalCompositeOperation = 'source-over';
    this.drawKeyboard(s);
    ctx.globalCompositeOperation = 'lighter';
    this.drawSparks();
    ctx.globalCompositeOperation = 'source-over';
    if (s.showSkeleton) this.drawHands(s);
    this.drawCursors(s);
    if (s.dimmed) {
      ctx.fillStyle = 'rgba(4, 5, 12, 0.45)';
      ctx.fillRect(0, 0, w, h);
    }
  }

  private drawBackground(s: SceneState): void {
    const { ctx, w, h } = this;
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, w, h);
    const v = s.video;
    if (v && s.showCamera && v.readyState >= 2 && v.videoWidth > 0) {
      const t = coverTransform(v.videoWidth, v.videoHeight, w, h);
      ctx.save();
      ctx.globalAlpha = 0.5;
      // Mirror, so moving your right hand moves the hand on the right.
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(v, t.offsetX, t.offsetY, t.drawWidth, t.drawHeight);
      ctx.restore();
    }
    // A deep, slowly breathing glow behind everything.
    const breathe = 0.5 + 0.5 * Math.sin(s.now / 2400);
    const g = ctx.createRadialGradient(w * 0.5, h * 0.95, 0, w * 0.5, h * 0.95, Math.max(w, h) * 0.9);
    g.addColorStop(0, `rgba(70, 40, 140, ${0.32 + 0.08 * breathe})`);
    g.addColorStop(0.45, 'rgba(20, 30, 80, 0.22)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const vignette = ctx.createLinearGradient(0, 0, 0, h);
    vignette.addColorStop(0, 'rgba(4, 5, 12, 0.55)');
    vignette.addColorStop(0.5, 'rgba(4, 5, 12, 0.05)');
    vignette.addColorStop(1, 'rgba(4, 5, 12, 0.6)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
  }

  /** Faint lanes above each key, so you can see where to hold your hand. */
  private drawGuides(s: SceneState): void {
    const { ctx, w, h } = this;
    const g = this.geometry;
    const top = g.top * h;
    const lane = ctx.createLinearGradient(0, top, 0, g.splitY * h * 0.4);
    lane.addColorStop(0, 'rgba(255,255,255,0.07)');
    lane.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = lane;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const k of s.layout.keys) {
      if (k.black) continue;
      const x = keyRect(g, k).x0 * w;
      ctx.moveTo(x, top);
      ctx.lineTo(x, 0);
    }
    ctx.moveTo(g.width * w + g.left * w, top);
    ctx.lineTo(g.width * w + g.left * w, 0);
    ctx.stroke();

    if (s.layout.kind !== 'piano') return;
    // The sharps zone: black-key columns above the dashed line.
    const split = g.splitY * h;
    for (const k of s.layout.keys) {
      if (!k.black) continue;
      const r = airRect(g, s.layout, k);
      const col = ctx.createLinearGradient(0, split, 0, split * 0.25);
      col.addColorStop(0, 'rgba(160, 170, 255, 0.10)');
      col.addColorStop(1, 'rgba(160, 170, 255, 0)');
      ctx.fillStyle = col;
      ctx.fillRect(r.x0 * w + 1, split * 0.25, (r.x1 - r.x0) * w - 2, split * 0.75);
    }
    ctx.save();
    ctx.setLineDash([6, 8]);
    ctx.strokeStyle = 'rgba(190, 200, 255, 0.28)';
    ctx.beginPath();
    ctx.moveTo(g.left * w, split);
    ctx.lineTo((g.left + g.width) * w, split);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(200, 210, 255, 0.5)';
    ctx.font = '500 12px "Outfit Variable", system-ui, sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.fillText('♯ raise a hand above this line for black keys', g.left * w + 4, split - 6);
  }

  private drawRibbons(s: SceneState): void {
    const { ctx, w, h } = this;
    const top = this.geometry.top;
    for (const r of this.effects.ribbons) {
      const span = ribbonSpan(r, s.now, top);
      const y0 = Math.max(0, span.top) * h;
      const y1 = span.bottom * h;
      if (y1 <= y0) continue;
      const x0 = r.x0 * w + 3;
      const x1 = r.x1 * w - 3;
      const grad = ctx.createLinearGradient(0, y1, 0, 0);
      const a = 0.25 + 0.5 * r.velocity;
      grad.addColorStop(0, glow(r.hue, a));
      grad.addColorStop(1, glow(r.hue, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      // A brighter core down the middle.
      const cx = (x0 + x1) / 2;
      const core = Math.max(2, (x1 - x0) * 0.18);
      ctx.fillStyle = grad;
      ctx.fillRect(cx - core / 2, y0, core, y1 - y0);
    }
  }

  /** A beam from each aiming fingertip down to its key, brighter as the finger bends. */
  private drawBeams(s: SceneState): void {
    const { ctx, w, h } = this;
    const g = this.geometry;
    for (const c of s.cursors) {
      if (c.midi === null || !c.active) continue;
      const key = s.layout.keys.find((k) => k.midi === c.midi);
      if (!key) continue;
      const r = keyRect(g, key);
      const hue = pitchHue(c.midi);
      const yTop = c.y * h;
      const yBot = g.top * h;
      if (yBot <= yTop) continue;
      const a = 0.05 + 0.22 * c.progress;
      const grad = ctx.createLinearGradient(0, yTop, 0, yBot);
      grad.addColorStop(0, glow(hue, 0));
      grad.addColorStop(1, glow(hue, a));
      ctx.fillStyle = grad;
      ctx.fillRect(r.x0 * w + 2, yTop, (r.x1 - r.x0) * w - 4, yBot - yTop);
    }
  }

  private drawKeyboard(s: SceneState): void {
    const { ctx, w, h } = this;
    const g = this.geometry;
    const top = g.top * h;
    const bottom = g.bottom * h;
    const kh = bottom - top;
    // Keys a fingertip is aiming at, with how far that finger has bent towards a press.
    const aiming = new Map<number, number>();
    for (const c of s.cursors) {
      if (!c.active || c.midi === null || c.down) continue;
      aiming.set(c.midi, Math.max(aiming.get(c.midi) ?? 0, c.progress));
    }

    // Shadow under the keyboard.
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(ctx, g.left * w - 4, top - 4, g.width * w + 8, kh + 8, 10);
    ctx.fill();

    for (const k of s.layout.keys) {
      if (k.black) continue;
      const r = keyRect(g, k);
      const x = r.x0 * w + 1;
      const kw = (r.x1 - r.x0) * w - 2;
      const lit = s.lit.get(k.midi);
      const hue = pitchHue(k.midi);
      const press = lit ? Math.max(0, 1 - (s.now - lit.since) / 120) : 0;
      const dy = lit ? 3 - press : 0;
      if (s.layout.kind === 'pads') {
        ctx.fillStyle = lit ? keyLit(hue) : hsla(hue, 45, 18, 0.92);
        roundRect(ctx, x + 2, top + dy, kw - 4, kh - dy, 12);
        ctx.fill();
        const aim = aiming.get(k.midi);
        ctx.strokeStyle = aim !== undefined ? glow(hue, 0.45 + 0.5 * aim) : hsla(hue, 70, 60, 0.35);
        ctx.lineWidth = aim !== undefined ? 2.5 : 1;
        ctx.stroke();
      } else {
        const grad = ctx.createLinearGradient(0, top, 0, bottom);
        if (lit) {
          grad.addColorStop(0, keyLit(hue));
          grad.addColorStop(1, hsla(hue, 70, 82));
        } else {
          grad.addColorStop(0, '#d9d5cc');
          grad.addColorStop(0.15, '#f3f0e9');
          grad.addColorStop(1, '#e7e3da');
        }
        ctx.fillStyle = grad;
        roundRect(ctx, x, top + dy, kw, kh - dy, 6, true);
        ctx.fill();
        const aim = aiming.get(k.midi);
        if (aim !== undefined && !lit) {
          ctx.fillStyle = glow(hue, 0.07 + 0.3 * aim);
          roundRect(ctx, x, top, kw, kh, 6, true);
          ctx.fill();
        }
      }
      if (s.showLabels || (k.label.startsWith('C') && !k.label.startsWith('C♯'))) {
        ctx.fillStyle = s.layout.kind === 'pads' ? 'rgba(255,255,255,0.85)' : 'rgba(20,20,30,0.55)';
        ctx.font = `600 ${Math.max(10, Math.min(14, kw * 0.22))}px "Outfit Variable", system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(k.label, x + kw / 2, bottom - 8);
      }
    }

    for (const k of s.layout.keys) {
      if (!k.black) continue;
      const r = keyRect(g, k);
      const x = r.x0 * w;
      const kw = (r.x1 - r.x0) * w;
      const bh = kh * BLACK_KEY_LENGTH;
      const lit = s.lit.get(k.midi);
      const hue = pitchHue(k.midi);
      const grad = ctx.createLinearGradient(0, top, 0, top + bh);
      if (lit) {
        grad.addColorStop(0, keyLitDark(hue));
        grad.addColorStop(1, keyLit(hue));
      } else {
        grad.addColorStop(0, '#0d0d14');
        grad.addColorStop(0.85, '#24242e');
        grad.addColorStop(1, '#3a3a46');
      }
      ctx.fillStyle = grad;
      roundRect(ctx, x, top, kw, bh, 4, true);
      ctx.fill();
      if (aiming.has(k.midi) && !lit) {
        ctx.strokeStyle = glow(hue, 0.4 + 0.55 * aiming.get(k.midi)!);
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    ctx.textAlign = 'start';
  }

  private drawSparks(): void {
    const { ctx, w, h } = this;
    for (const p of this.effects.sparks) {
      const a = 1 - p.life / p.maxLife;
      ctx.fillStyle = glow(p.hue, a * 0.9);
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, p.size * (0.6 + a * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawHands(s: SceneState): void {
    const { ctx, w, h } = this;
    for (const hand of s.hands) {
      const pts = hand.points;
      const colour = s.ghost ? hsla(GHOST_HUE, 90, 70, 0.75) : 'rgba(235, 240, 255, 0.7)';
      ctx.lineCap = 'round';
      // A faint palm, so the hand reads as a hand and not a wire frame.
      ctx.fillStyle = s.ghost ? hsla(GHOST_HUE, 90, 60, 0.1) : 'rgba(170, 185, 255, 0.08)';
      ctx.beginPath();
      for (const [i, idx] of [0, 1, 5, 9, 13, 17].entries()) {
        const p = pts[idx]!;
        if (i === 0) ctx.moveTo(p.x * w, p.y * h);
        else ctx.lineTo(p.x * w, p.y * h);
      }
      ctx.closePath();
      ctx.fill();
      // Two passes: a wide faint stroke (glow), then the bone itself.
      for (const pass of [0, 1]) {
        ctx.strokeStyle = pass === 0 ? (s.ghost ? hsla(GHOST_HUE, 90, 60, 0.16) : 'rgba(150,170,255,0.14)') : colour;
        ctx.lineWidth = pass === 0 ? 9 : 2.2;
        ctx.beginPath();
        for (const [a, b] of HAND_CONNECTIONS) {
          ctx.moveTo(pts[a]!.x * w, pts[a]!.y * h);
          ctx.lineTo(pts[b]!.x * w, pts[b]!.y * h);
        }
        ctx.stroke();
      }
      ctx.fillStyle = colour;
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** A ring at each fingertip that fills as the finger bends towards a press. */
  private drawCursors(s: SceneState): void {
    const { ctx, w, h } = this;
    for (const c of s.cursors) {
      const x = c.x * w;
      const y = c.y * h;
      const hue = c.midi === null ? 220 : pitchHue(c.midi);
      const r = 11;
      if (!c.active) {
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.6, 0, Math.PI * 2);
        ctx.stroke();
        continue;
      }
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      if (c.down) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = glow(hue, 0.35);
        ctx.beginPath();
        ctx.arc(x, y, r * 2.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = keyLit(hue);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      } else if (c.progress > 0.12) {
        ctx.strokeStyle = keyLit(hue);
        ctx.beginPath();
        ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + c.progress * Math.PI * 2);
        ctx.stroke();
      }
    }
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  bottomOnly = false,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (bottomOnly) {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.closePath();
    return;
  }
  ctx.roundRect(x, y, w, h, rr);
}
