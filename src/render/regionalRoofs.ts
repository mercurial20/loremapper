import { localKind } from '../model/architecture';
import type { RoofKind } from '../model/buildings';
import type { Point } from './buildingDetails';

/** Sloping tiles between two eaves. Coordinates in the part's frame, relative to
 * its wall plate. The turned corners and raised ridge are visible from above too. */
export function sweptRoof(kind: string | undefined, roof: RoofKind) {
  return roof === 'hip' && !!kind && (kind === 'north-hall' || localKind.get(kind)?.culture === 'east');
}

type Panel = { points: Point[]; light: number; trim: boolean; tier?: number };

export function roofPanels(kind: string | undefined, w: number, d: number, turn: number, floors: number): Panel[] {
  if (kind === 'north-hall') return longhouse(w, d, turn);
  const panels = pagodaRoof(w, d, turn);
  if (kind === 'east-tower' || (kind === 'gate-east' && floors === 4)) {
    const lift = Math.min(w, d) * 0.54;
    for (const p of pagodaRoof(w * 0.76, d * 0.76, turn)) {
      for (const point of p.points) point[2] += lift;
      panels.push({ ...p, tier: 1 });
    }
  }
  return panels;
}

/** Turf laid over bowed rafters. The ridge turns up above the two gables. */
function longhouse(w: number, d: number, turn: number): Panel[] {
  const panels: Panel[] = [];
  const at = (x: number, y: number): Point =>
    [x * (w / 2 + 0.35), y * d * (0.62 - 0.14 * x * x), d * (0.52 * (1 - Math.abs(y)) + 0.12 * x ** 4)];
  for (const side of [-1, 1]) {
    for (let i = -4; i < 4; i++) {
      const a = i / 4;
      const b = a + 0.25;
      for (const [lo, hi] of [[0, 0.05], [0.05, 0.93], [0.93, 1]]) {
        panels.push({
          points: [at(a, side * hi), at(b, side * hi), at(b, side * lo), at(a, side * lo)],
          light: 1 - side * 0.22 * Math.cos(turn) - a * 0.1, trim: lo !== 0.05,
        });
      }
    }
  }
  return panels;
}

function pagodaRoof(w: number, d: number, turn: number): Panel[] {
  const panels: Panel[] = [];
  const r = Math.min(w, d) / 2;
  const rise = r * 0.85;
  const long = Math.max(0, (w - d) / 2);
  const deep = Math.max(0, (d - w) / 2);
  const over = Math.min(0.85, r * 0.23);
  // Corners curl up and flare out. A square cap comes to a point.
  const eave = (x: number, y: number): Point => {
    const curl = (x * y) ** 4;
    return [x * (w / 2 + over * (0.6 + curl)), y * (d / 2 + over * (0.6 + curl)), over * curl];
  };
  const corner = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) {
    const [x, y] = corner[i];
    const [u, v] = corner[(i + 1) % 4];
    const light = 1 - 0.23 * Math.cos(turn + (i - 1) * Math.PI / 2) - 0.12 * Math.sin(turn + (i - 1) * Math.PI / 2);
    const on = (k: number, t: number): Point => {
      const a = x + (u - x) * k;
      const b = y + (v - y) * k;
      const [px, py, z] = eave(a, b);
      return [px * (1 - t) + a * long * t, py * (1 - t) + b * deep * t, z * (1 - t) + rise * t * t];
    };
    const cuts = [0, 0.12, 0.5, 0.88, 1];
    for (let j = 1; j < cuts.length; j++) {
      const a = cuts[j - 1];
      const b = cuts[j];
      for (const [low, high] of [[0, 0.08], [0.08, 0.56], [0.56, 1]]) {
        panels.push({ points: [on(a, low), on(b, low), on(b, high), on(a, high)], light: light * (1 - 0.12 * low), trim: !low });
      }
    }
  }
  return panels;
}
