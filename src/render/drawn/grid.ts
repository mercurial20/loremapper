import type { DrawnDoc } from '../../model/drawn/types';
import type { DrawnStyle } from './styles';

/*
 * The grid over a drawn map, as a world's map has it: over a planet the parallels and meridians,
 * over a flat map lines a round distance apart; as many as the view has room for. It is drawn in
 * the style's ink, faintly, under the names.
 */

/** The view it is drawn in: its corner, metres a device pixel, its size and device pixels a css pixel. */
export interface GridView {
  x0: number;
  y0: number;
  mpp: number;
  w: number;
  h: number;
  u: number;
}

/** Lines are at least so far apart, css pixels. */
const GAP_PX = 70;
const DEGREES = [1, 2, 5, 10, 15, 30];

/** A round distance, metres: 1, 2 or 5 of a power of ten, no less than `m`. */
function roundUp(m: number): number {
  const p = 10 ** Math.floor(Math.log10(m));
  return [1, 2, 5, 10].map((n) => n * p).find((n) => n >= m)!;
}

export function paintGrid(ctx: CanvasRenderingContext2D, doc: DrawnDoc, v: GridView, style: DrawnStyle) {
  const least = GAP_PX * v.u * v.mpp;
  const xs: number[] = [];
  const ys: number[] = [];
  const [left, right, top, bottom] = [v.x0, v.x0 + v.w * v.mpp, Math.max(0, v.y0), Math.min(doc.h, v.y0 + v.h * v.mpp)];
  if (doc.kind === 'planet') {
    // (a degree of longitude is the sheet's breadth over 360, of latitude its height over 180; each step of them goes into 90, so the equator is one)
    const deg = DEGREES.find((d) => (d * doc.w) / 360 >= least) ?? 30;
    const [xStep, yStep] = [(deg * doc.w) / 360, (deg * doc.h) / 180];
    for (let x = Math.ceil(left / xStep) * xStep; x <= right; x += xStep) xs.push(x);
    for (let y = Math.ceil(top / yStep) * yStep; y <= bottom; y += yStep) ys.push(y);
  } else {
    const step = roundUp(least);
    for (let x = Math.max(0, Math.ceil(left / step) * step); x <= Math.min(doc.w, right); x += step) xs.push(x);
    for (let y = Math.ceil(top / step) * step; y <= bottom; y += step) ys.push(y);
  }
  const [sx0, sx1] = doc.kind === 'planet' ? [left, right] : [Math.max(0, left), Math.min(doc.w, right)];
  const at = (x: number, y: number): [number, number] => [(x - v.x0) / v.mpp, (y - v.y0) / v.mpp];
  ctx.save();
  ctx.strokeStyle = style.ink;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 0.8 * v.u;
  ctx.beginPath();
  for (const x of xs) {
    ctx.moveTo(...at(x, top));
    ctx.lineTo(...at(x, bottom));
  }
  for (const y of ys) {
    ctx.moveTo(...at(sx0, y));
    ctx.lineTo(...at(sx1, y));
  }
  ctx.stroke();
  ctx.restore();
}
