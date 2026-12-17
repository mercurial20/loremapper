import { groundField, readField, riverHalf, type Lattice } from '../../model/drawn/fields';
import { alongOf, bendGap, broadWay, windOf } from '../../model/drawn/lines';
import type { Box, DrawnDoc, DrawnLine, Pt } from '../../model/drawn/types';

/*
 * Rivers, the roads of the country and borders as bands for the card (scene/LineLayer.ts): the
 * middle of each, and which way its sides lie. How broad a pen draws them, and its dashes, are
 * told there for the view's own scale. From near a road is drawn with the towns (built.ts), and a
 * river is cut into the ground (field.ts).
 */

/** Floats of a corner: where it is (from the window's corner), how far it lies elsewhere at the next coarser scale, its side's direction, which side, half its breadth, how far along, its share of the way, how far within the land, its colour, its dashes (LOOK), how broad the whole line is. */
export const RIBBON: [name: string, size: number][] = [['aAt', 2], ['aMove', 2], ['aOut', 2], ['aSide', 1], ['aHalf', 1], ['aAlong', 1], ['aShare', 1], ['aDeep', 1], ['aColor', 3], ['aLook', 1], ['aBroad', 1]];
const ROW = RIBBON.reduce((n, [, s]) => n + s, 0);

export interface LinesMade {
  kind: 'lines';
  corners: Float32Array;
  /** Triangles; slopes first, then rivers, then roads and routes, then borders. */
  order: Uint32Array;
  parts: [slopes: number, rivers: number, roads: number, borders: number];
}

const hex = (c: string): [number, number, number] => [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255];

/** The length over which dashes are told before they begin anew, at a scale: a number of any dashes' whole periods. */
export const WAY = (css: number) => css * 65536;

/** Which dashes a line has: as its kind has them, none, dots, or a route's. */
const LOOK = { own: 0, solid: 1, dots: 2, route: 3 };
const lookOf = (l: DrawnLine): number => {
  if (l.kind === 'slope') return l.both ? 1 : 0;
  if (l.kind === 'route') return LOOK.route;
  if (l.kind === 'road') return l.rank === 'highway' ? LOOK.solid : l.rank === 'trail' ? LOOK.dots : LOOK.own;
  return l.dash === 'solid' ? LOOK.solid : l.dash === 'dots' ? LOOK.dots : LOOK.own;
};

/** `ink`: the colours of borders and of roads that have none of their own. */
export function ribbons(doc: DrawnDoc, level: number, box: Box, ink: { border: string; road: string }): LinesMade {
  const css = 2 ** level;
  const corners: number[] = [];
  const order: number[] = [];
  const parts: LinesMade['parts'] = [0, 0, 0, 0];
  const gap = 3 * css;
  const lines = Object.values(doc.lines);
  let land: Float32Array | null = null;
  const g: Lattice = { x0: box.x0, y0: box.y0, step: 6 * css, nx: Math.ceil((box.x1 - box.x0) / (6 * css)) + 2, ny: Math.ceil((box.y1 - box.y0) / (6 * css)) + 2 };
  (['slope', 'river', 'road', 'border'] as const).forEach((kind, part) => {
    const from = order.length;
    for (const l of lines) {
      if (l.showAt && css > l.showAt) continue;
      if ((l.kind === 'route' ? 'road' : l.kind) !== kind || l.place) continue;
      // (a road broad enough is not drawn here, nor a river that is cut into the ground all along)
      if (l.kind === 'road' && l.width / 2 / css > 4) continue;
      const runs = broadWay(l, box, gap);
      if (!runs) continue;
      if (kind === 'river' && !land) land = groundField({ ...doc, lines: {} }, g, { reach: 12 * css, riverFrom: Infinity });
      const along = alongOf(l);
      const way = WAY(css);
      const color = hex(kind === 'river' || kind === 'slope' ? '#000000' : (l.color ?? ink[kind]));
      const look = lookOf(l);
      for (const r of runs) {
        const n = r.pts.length;
        if (n < 2) continue;
        const start = Math.floor(along(r.t[0]) / way) * way;
        const first = corners.length / ROW;
        for (let i = 0; i < n; i++) {
          const a = r.pts[Math.max(0, i - 1)];
          const b = r.pts[Math.min(n - 1, i + 1)];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const [mx, my] = calmer(l, r.pts[i], r.t[i], gap);
          const half = kind === 'river' ? riverHalf(l, r.t[i]) : kind === 'slope' ? slopeAt(l, along, r.t[i]) : l.kind === 'route' ? 0 : l.width / 2;
          const deep = kind === 'river' ? readField(land!, g, r.pts[i][0], r.pts[i][1]) : 1e6;
          for (const side of [-1, 1]) corners.push(r.pts[i][0] - box.x0, r.pts[i][1] - box.y0, mx, my, -(b[1] - a[1]) / len, (b[0] - a[0]) / len, side, half, along(r.t[i]) - start, r.t[i], deep, ...color, look, l.width);
          if (i) {
            const q = first + i * 2;
            order.push(q - 2, q - 1, q, q - 1, q + 1, q);
          }
        }
      }
    }
    parts[part] = order.length - from;
  });
  return { kind: 'lines', corners: new Float32Array(corners), order: new Uint32Array(order), parts };
}

/** How broad a slope is at a share of its way, metres: one that ends runs out to nothing. */
function slopeAt(l: DrawnLine, along: (t: number) => number, t: number): number {
  if (l.closed) return l.width;
  const s = along(t);
  return l.width * Math.sqrt(Math.min(1, Math.min(s, along(1) - s) / (l.width * 2.5)));
}

/** How far a point of a winding line lies elsewhere when its finest windings are left out, as they are at the next coarser scale. */
function calmer(l: DrawnLine, p: Pt, t: number, gap: number): Pt {
  if (l.wind <= 0) return [0, 0];
  // (the point is moved already: where it was is near enough to ask at)
  const fine = windOf(l, p, t, bendGap(l, gap));
  const broad = windOf(l, p, t, bendGap(l, gap * 2));
  return [broad[0] - fine[0], broad[1] - fine[1]];
}
