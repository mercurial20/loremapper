import { boxOf, type Box, type DrawnDoc, type Fog, type FogStroke, type Pt } from './types';

/*
 * The fog of war of a drawn map: strokes that lay fog or clear it, each over those before it. It
 * is told as the ground is, by strokes and not by cells, so its edge is as soft close up as it is
 * from afar. Here it is asked about at a point; scene/FogLayer.ts paints it by the same rule.
 */

export const NO_FOG: Fog = { all: 0, strokes: [] };

/** Whether there is any fog that may be seen. */
export const hasFog = (f: Fog | undefined): f is Fog => !!f && (f.all > 0 || f.strokes.some((s) => s.hide));

const boxes = new WeakMap<FogStroke, Box>();
export function fogBox(s: FogStroke): Box {
  let b = boxes.get(s);
  if (!b) boxes.set(s, (b = boxOf(s.pts, s.r)));
  return b;
}

function offLine([ax, ay]: Pt, [bx, by]: Pt, x: number, y: number): number {
  const [dx, dy] = [bx - ax, by - ay];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
}

/** How fully a stroke covers a point, 0 … 1: whole about its middle, fading to nothing at its edge. */
function covers(s: FogStroke, x: number, y: number): number {
  const b = fogBox(s);
  if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) return 0;
  const { pts } = s;
  let within = false;
  let d = Infinity;
  for (let i = 0, q = s.ring ? pts.length - 1 : 0; i < pts.length; q = i++) {
    const [a, c] = [pts[q], pts[i]];
    if (s.ring && a[1] > y !== c[1] > y && x < a[0] + ((y - a[1]) * (c[0] - a[0])) / (c[1] - a[1])) within = !within;
    d = Math.min(d, offLine(a, c, x, y));
  }
  if (within) return 1;
  const t = Math.max(0, Math.min(1, (s.r - d) / Math.max(s.r * s.soft, 1e-9)));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** How dense the fog is at a point, 0 … 1. */
export function fogAt(d: Pick<DrawnDoc, 'fog' | 'kind' | 'w'>, x: number, y: number): number {
  if (!d.fog) return 0;
  // (a stroke over a planet's seam is kept where it was drawn, past the sheet's edge)
  const turns = d.kind === 'planet' ? [-d.w, 0, d.w] : [0];
  let v = d.fog.all;
  for (const s of d.fog.strokes) {
    const c = s.dense * Math.max(...turns.map((by) => covers(s, x + by, y)));
    if (c) v += ((s.hide ? 1 : 0) - v) * c;
  }
  return v;
}

/** The map with strokes of fog laid over what it has. */
export const withFog = (d: DrawnDoc, strokes: FogStroke[]): DrawnDoc => ({ ...d, fog: { all: d.fog?.all ?? 0, strokes: [...(d.fog?.strokes ?? []), ...strokes] } });
