import { COVER_TONES, isFence, isWall, isWallJoint, outline, toWorld, type Building } from '../../model/buildings';
import { builtBox, FLAT } from '../../model/drawn/places';
import type { Box, DrawnDoc, DrawnPlace, PlaceMark } from '../../model/drawn/types';
import { lit } from './house';
import type { DrawnStyle } from './styles';

/*
 * A settlement at each distance, as the world's maps show theirs: a sign while it is small on the
 * screen, then its own shape, every building as a patch of its roof's colour, its walls as a
 * dark line; then its plots, and near by its houses themselves. All are told from what stands
 * there, so the shape one sees from afar is the town one comes to.
 */

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** From how many css pixels to a metre each is seen. */
export const MASS_FROM = 0.011;
export const PLOTS_FROM = 0.03;
export const HOUSES_FROM = 0.2;
/** A settlement is marked until its shape is so large on the screen, css pixels: a map's small sign gives way to the town itself sooner than a drawing. */
const SIGN_UNTIL: Record<PlaceMark, number> = { symbol: 15, drawing: 38, off: 0 };

const cores = new WeakMap<Building[], Box>();
/** The box about the body of a settlement: without the farms and hamlets far from it. */
export function coreBox(p: DrawnPlace): Box {
  if (p.buildings.length < 4) return builtBox(p);
  let b = cores.get(p.buildings);
  if (!b) {
    const at = (v: number[], k: number) => v[Math.round(k * (v.length - 1))];
    const xs = p.buildings.map((h) => h.x).sort((a, c) => a - c);
    const ys = p.buildings.map((h) => h.y).sort((a, c) => a - c);
    const [x0, x1, y0, y1] = [at(xs, 0.12), at(xs, 0.88), at(ys, 0.12), at(ys, 0.88)];
    const whole = builtBox(p);
    const [dx, dy] = [(x1 - x0) * 0.2 + 12, (y1 - y0) * 0.2 + 12];
    b = { x0: Math.max(whole.x0, x0 - dx), y0: Math.max(whole.y0, y0 - dy), x1: Math.min(whole.x1, x1 + dx), y1: Math.min(whole.y1, y1 + dy) };
    cores.set(p.buildings, b);
  }
  return b;
}

/** How much of a settlement's sign is seen at this scale, css pixels to a metre: it gives way to the shape softly, 1 … 0. */
export function signShare(p: DrawnPlace, perM: number, mark: PlaceMark): number {
  if (p.settlement && !p.mark && p.settlement.showAt * perM < 1) return 0;
  if (!p.buildings.length && !p.plots.length) return 1;
  if (mark === 'off') return 0;
  const b = coreBox(p);
  const t = Math.max(0, Math.min(1, ((Math.max(b.x1 - b.x0, b.y1 - b.y0) * perM) / SIGN_UNTIL[mark] - 0.75) / 0.5));
  return 1 - t * t * (3 - 2 * t);
}
/** Is a settlement still a sign at this scale? */
export const signShows = (p: DrawnPlace, perM: number, mark: PlaceMark): boolean => signShare(p, perM, mark) > 0.5;
/** How a place is marked from afar: in its own way, or as the map marks all. */
export const markOf = (d: Pick<DrawnDoc, 'view'>, p: DrawnPlace): PlaceMark => p.mark ?? d.view.marks;

/** How much wider than it is a building's patch is, metres: neighbours in a row grow together into a block. */
const PAD_M = 5;
const WALL_PAD_M = 2.5;

const dark = (b: Building) => isWall(b) || b.kind === 'castle' || isWallJoint(b);

/** The shape of a settlement from afar. */
export function mass(ctx: Ctx, p: DrawnPlace, view: { x0: number; y0: number; mpp: number; u: number; box: Box }, style: DrawnStyle) {
  const { x0, y0, mpp, u, box } = view;
  const tones = new Map<string, Path2D>();
  const all = new Path2D();
  for (const b of p.buildings) {
    // (a fence is too thin to be seen from there)
    if (isFence(b)) continue;
    const r = Math.hypot(b.w, b.d) / 2 + PAD_M;
    if (b.x + r < box.x0 || b.x - r > box.x1 || b.y + r < box.y0 || b.y - r > box.y1) continue;
    const key = dark(b) ? lit(style.ink, 1.16) : b.state === 'site' ? '#b79f76' : b.state === 'ruin' ? '#8a8878' : lit(style.roofs[b.cover][(b.tone ?? 0) % COVER_TONES], 0.9);
    let path = tones.get(key);
    if (!path) tones.set(key, (path = new Path2D()));
    outline({ ...b, figure: b.figure === 'skew' ? undefined : b.figure }, dark(b) ? WALL_PAD_M : PAD_M).forEach(([a, c], i) => {
      const [x, y] = toWorld(b, FLAT, a, c);
      const [X, Y] = [(x - x0) / mpp, (y - y0) / mpp];
      if (i) {
        path.lineTo(X, Y);
        all.lineTo(X, Y);
      } else {
        path.moveTo(X, Y);
        all.moveTo(X, Y);
      }
    });
    path.closePath();
    all.closePath();
  }
  // (the pen goes round the blocks, not each house: what it drew within is painted over)
  ctx.lineJoin = 'round';
  ctx.strokeStyle = style.ink;
  ctx.globalAlpha = 0.8;
  ctx.lineWidth = 1.5 * u;
  ctx.stroke(all);
  ctx.globalAlpha = 1;
  for (const [color, path] of tones) {
    ctx.fillStyle = color;
    ctx.fill(path);
  }
}
