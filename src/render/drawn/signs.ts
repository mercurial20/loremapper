import type { DrawnPlace, PlaceSign } from '../../model/drawn/types';

/*
 * The signs a map has for places, as an atlas prints them: small figures of the pen, told apart
 * at a glance and as large on the screen at any scale.
 */

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** The sign of a place: its own, or the one its kind has. */
export function signOf(p: Pick<DrawnPlace, 'what' | 'size' | 'sign' | 'settlement'>): PlaceSign {
  if (p.sign) return p.sign;
  if (p.settlement?.role === 'capital') return 'star';
  if (p.settlement?.role === 'seaport' || p.settlement?.role === 'riverport') return 'anchor';
  if (p.what === 'town') return p.size === 'town' ? 'ring' : p.size === 'city' ? 'target' : 'star';
  return ({ castle: 'keep', fort: 'square', monastery: 'cross', aul: 'triangle', orda: 'triangle', camp: 'triangle', village: 'dot', farm: 'dot' } as const)[p.what];
}

/** Half a sign's breadth, css pixels. */
const HALF: Record<PlaceSign, number> = { dot: 3.4, ring: 5, target: 6, square: 4.4, keep: 6, star: 7.6, cross: 5.6, triangle: 5.6, anchor: 6.6, ruin: 5.4 };
export const signHalf = (p: Pick<DrawnPlace, 'what' | 'size' | 'sign' | 'settlement'>): number => HALF[signOf(p)] * (p.what === 'farm' && !p.sign ? 0.8 : 1);

/** Draws a sign about a point, `r` half its breadth, in ink with paper about it. */
export function drawSign(ctx: Ctx, sign: PlaceSign, x: number, y: number, r: number, ink: string, paper: string) {
  const path = new Path2D();
  const inner = new Path2D();
  const at = (a: number, k: number): [number, number] => [x + Math.cos(a) * k, y + Math.sin(a) * k];
  const poly = (to: Path2D, pts: [number, number][]) => {
    pts.forEach((p, i) => (i ? to.lineTo(...p) : to.moveTo(...p)));
    to.closePath();
  };
  let filled = true;
  if (sign === 'dot') path.arc(x, y, r, 0, Math.PI * 2);
  else if (sign === 'ring' || sign === 'target') {
    filled = false;
    path.arc(x, y, r, 0, Math.PI * 2);
    inner.arc(x, y, r * (sign === 'ring' ? 0.32 : 0.55), 0, Math.PI * 2);
  } else if (sign === 'square') path.rect(x - r, y - r, 2 * r, 2 * r);
  else if (sign === 'star') poly(path, Array.from({ length: 10 }, (_, i) => at((i / 10) * 2 * Math.PI - Math.PI / 2, i % 2 ? r * 0.45 : r)));
  else if (sign === 'triangle') poly(path, [at(-Math.PI / 2, r), at(Math.PI / 6, r), at((5 * Math.PI) / 6, r)]);
  else if (sign === 'keep') {
    // a wall's top with its merlons
    const k = (u: number, v: number): [number, number] => [x + u * r, y + v * r];
    poly(path, [k(-1, 0.9), k(-1, -0.9), k(-0.55, -0.9), k(-0.55, -0.35), k(-0.23, -0.35), k(-0.23, -0.9), k(0.23, -0.9), k(0.23, -0.35), k(0.55, -0.35), k(0.55, -0.9), k(1, -0.9), k(1, 0.9)]);
  } else if (sign === 'cross') {
    const w = r * 0.3;
    poly(path, [[x - w, y - r], [x + w, y - r], [x + w, y - r * 0.35 - w], [x + r * 0.8, y - r * 0.35 - w], [x + r * 0.8, y - r * 0.35 + w], [x + w, y - r * 0.35 + w], [x + w, y + r], [x - w, y + r], [x - w, y - r * 0.35 + w], [x - r * 0.8, y - r * 0.35 + w], [x - r * 0.8, y - r * 0.35 - w], [x - w, y - r * 0.35 - w]]);
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (sign === 'anchor' || sign === 'ruin') {
    // (of strokes alone)
    if (sign === 'anchor') {
      path.arc(x, y - r * 0.72, r * 0.24, 0, Math.PI * 2);
      path.moveTo(x, y - r * 0.48);
      path.lineTo(x, y + r * 0.9);
      path.moveTo(x - r * 0.45, y - r * 0.15);
      path.lineTo(x + r * 0.45, y - r * 0.15);
      path.moveTo(x - r * 0.85, y + r * 0.25);
      path.quadraticCurveTo(x - r * 0.6, y + r * 0.95, x, y + r * 0.9);
      path.quadraticCurveTo(x + r * 0.6, y + r * 0.95, x + r * 0.85, y + r * 0.25);
    } else
      for (const [u, v] of [[-0.75, -0.2], [-0.05, -0.8], [0.65, 0.1]]) {
        path.moveTo(x + u * r, y + r * 0.8);
        path.lineTo(x + u * r, y + v * r);
      }
    ctx.strokeStyle = paper;
    ctx.lineWidth = r * 0.95;
    ctx.stroke(path);
    ctx.strokeStyle = ink;
    ctx.lineWidth = r * (sign === 'ruin' ? 0.42 : 0.3);
    ctx.stroke(path);
    return;
  }
  ctx.strokeStyle = paper;
  ctx.lineWidth = r * 0.5 + 2.4;
  ctx.stroke(path);
  ctx.fillStyle = filled ? ink : paper;
  ctx.fill(path);
  if (!filled) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = r * 0.32;
    ctx.stroke(path);
    ctx.fillStyle = ink;
    ctx.fill(inner);
  }
}
