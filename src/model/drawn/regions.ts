import { groundField, type Lattice } from './fields';
import { outlines, ringArea } from './outlines';
import { bareGround, groundRound, maskOf, type RegionMask } from './regionMask';
import { boxOf, type Box, type DrawnDoc, type Pt } from './types';

/*
 * The lake, the sea, the island or the mainland that a point lies in. None of them is a thing in
 * the map: they are what the brush's strokes come to together, so one is found by spreading from
 * the point as far as the same ground goes. The spreading begins as finely as the map is seen
 * and grows coarser the farther it has to go, so a pond and an ocean cost alike. Rivers neither
 * join two waters nor part a land in two.
 */

export type RegionKind = 'sea' | 'lake' | 'island' | 'land';

export interface Region {
  kind: RegionKind;
  /** The point it was found by. */
  at: Pt;
  box: Box;
  /** Square metres, the islands in a lake left out, and the lakes of an island. */
  area: number;
  /** Its shores, each a closed ring: the outer one first. */
  rings: Pt[][];
  /** A point well within it: where its name would stand. */
  heart: Pt;
  /** How finely the shores were told, metres. */
  step: number;
  water: boolean;
  /** Its points, for its shore to be lit where the map draws it. */
  own: RegionMask;
}

const POINTS = 220;

/**
 * A ring of a planet's sheet laid so that its area is its true area on the sphere: each point's
 * height told by the sine of its latitude (an equal-area projection), scaled so that the sheet's
 * breadth is the planet's girth.
 */
function onSphere(doc: DrawnDoc, ring: Pt[]): Pt[] {
  const r = doc.w / (2 * Math.PI);
  // (the lattice a region is found on reaches a step past the poles: there is no more of the sphere there)
  return ring.map(([x, y]) => [x, r * Math.sin(Math.PI / 2 - (Math.min(1, Math.max(0, y / doc.h)) * Math.PI))]);
}

/**
 * A ring of what goes round a planet, cut to one girth of it: the lattice it was found on is
 * broader than the sheet, so what lies past the seam is the same ground over again.
 */
function once(doc: DrawnDoc, box: Box, ring: Pt[]): Pt[] {
  if (box.x1 - box.x0 <= doc.w) return ring;
  return clipX(clipX(ring, box.x0, 1), box.x0 + doc.w, -1);
}

/** The part of a ring on one side of a line x = at: the side beyond it (`side` 1) or before it (-1). */
function clipX(ring: Pt[], at: number, side: 1 | -1): Pt[] {
  const out: Pt[] = [];
  const inside = (p: Pt) => (p[0] - at) * side >= 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (inside(a)) out.push(a);
    if (inside(a) !== inside(b)) out.push([at, a[1] + ((b[1] - a[1]) * (at - a[0])) / (b[0] - a[0])]);
  }
  return out;
}

export function regionAt(doc: DrawnDoc, x: number, y: number, step: number): Region | null {
  // (a planet has no west and east side: what goes over the seam is one)
  const round = doc.kind === 'planet';
  if ((!round && (x < 0 || x > doc.w)) || y < 0 || y > doc.h) return null;
  const bare = bareGround(doc);
  const whole = Math.max(doc.w, doc.h) / (POINTS - 4);
  // ---- how far it goes: a window about the point, twice as broad each time until all of it is inside
  let s = Math.min(whole, step);
  let found: Spread | null = null;
  for (;;) {
    const all = s >= whole;
    const g: Lattice = all && round ? { x0: x - doc.w / 2, y0: -whole, step: whole, nx: Math.ceil(doc.w / whole) + 1, ny: Math.ceil(doc.h / whole) + 3 } : all ? { x0: -whole, y0: -whole, step: whole, nx: Math.ceil(doc.w / whole) + 3, ny: Math.ceil(doc.h / whole) + 3 } : { x0: x - (POINTS / 2) * s, y0: y - (POINTS / 2) * s, step: s, nx: POINTS, ny: POINTS };
    const had = spread(bare, g, x, y);
    // (too small to be seen so coarsely: what the finer look saw of it stands)
    if (!had) break;
    found = had;
    if (all || !had.open) break;
    s *= 2;
  }
  if (!found) return null;
  // ---- its shore, told as finely as its size is worth
  const b = found.box;
  const side = Math.max(b.x1 - b.x0, b.y1 - b.y0);
  const fine = (side * 1.1) / (POINTS * 1.6);
  if (fine < found.g.step * 0.8) {
    const g: Lattice = { x0: b.x0 - side * 0.05, y0: b.y0 - side * 0.05, step: fine, nx: Math.ceil((b.x1 - b.x0 + side * 0.1) / fine) + 1, ny: Math.ceil((b.y1 - b.y0 + side * 0.1) / fine) + 1 };
    found = spread(bare, g, x, y) ?? found;
  }
  const rings = shores(found).sort((a, c) => Math.abs(ringArea(c)) - Math.abs(ringArea(a)));
  if (!rings.length) return null;
  const { water, g } = found;
  // (what goes all the way round a planet is its ocean, or its one land)
  const edge = found.edge || (round && found.open);
  return {
    kind: water ? (edge ? 'sea' : 'lake') : edge ? 'land' : 'island',
    at: [x, y],
    box: found.box,
    area: Math.max(0, rings.reduce((a, r, i) => a + (i ? -1 : 1) * Math.abs(ringArea(round ? onSphere(doc, once(doc, found.box, r)) : r)), 0)),
    rings,
    heart: heartOf(found),
    step: g.step,
    water,
    own: maskOf(g, found.mask, found.f, water),
  };
}

interface Spread {
  g: Lattice;
  f: Float32Array;
  /** 1 where the region is. */
  mask: Uint8Array;
  water: boolean;
  /** It comes to the window's side; and to the map's. */
  open: boolean;
  edge: boolean;
  box: Box;
}

function spread(doc: DrawnDoc, g: Lattice, x: number, y: number): Spread | null {
  const { nx, ny, step, x0, y0 } = g;
  const round = doc.kind === 'planet';
  const f = groundRound(doc, g, step * 3);
  const px = (x - x0) / step;
  const py = (y - y0) / step;
  // (the side the point is on is told by the point, not by the nearest point of the lattice)
  const here = groundField(doc, { x0: x, y0: y, step: Math.min(step, g.step) * 0.5, nx: 2, ny: 2 }, { reach: step * 3, riverFrom: Infinity })[0];
  const water = here < 0;
  const on = (k: number) => f[k] < 0 === water;
  let seed = -1;
  let near = Infinity;
  for (let j = Math.floor(py) - 1; j <= Math.floor(py) + 2; j++)
    for (let i = Math.floor(px) - 1; i <= Math.floor(px) + 2; i++) {
      if (i < 0 || j < 0 || i >= nx || j >= ny || !on(j * nx + i)) continue;
      const d = Math.hypot(i - px, j - py);
      if (d < near) {
        near = d;
        seed = j * nx + i;
      }
    }
  if (seed < 0) return null;
  const mask = new Uint8Array(nx * ny);
  const inMap = (k: number) => {
    const X = x0 + (k % nx) * step;
    const Y = y0 + Math.floor(k / nx) * step;
    return (round || (X >= 0 && X <= doc.w)) && Y >= 0 && Y <= doc.h;
  };
  const stack = [seed];
  mask[seed] = 1;
  let open = false;
  let edge = false;
  let [i0, i1, j0, j1] = [nx, 0, ny, 0];
  while (stack.length) {
    const k = stack.pop()!;
    const i = k % nx;
    const j = (k - i) / nx;
    i0 = Math.min(i0, i);
    i1 = Math.max(i1, i);
    j0 = Math.min(j0, j);
    j1 = Math.max(j1, j);
    if (!i || !j || i === nx - 1 || j === ny - 1) {
      open = true;
      continue;
    }
    for (const n of [k - 1, k + 1, k - nx, k + nx]) {
      if (mask[n] || !on(n)) continue;
      if (!inMap(n)) {
        edge = true;
        continue;
      }
      mask[n] = 1;
      stack.push(n);
    }
  }
  return { g, f, mask, water, open, edge, box: { x0: x0 + (i0 - 1) * step, y0: y0 + (j0 - 1) * step, x1: x0 + (i1 + 1) * step, y1: y0 + (j1 + 1) * step } };
}

/** The rings between what is of the region and what is not. */
const shores = ({ g, f, mask }: Spread): Pt[][] => {
  const { nx, ny, step, x0, y0 } = g;
  return outlines(nx, ny, (k) => (mask[k] ? 1 : -1) * (Math.min(step, Math.abs(f[k])) + step * 1e-3)).map((r) => r.map(([i, j]): Pt => [x0 + i * step, y0 + j * step]));
};

/** The point of a region farthest from its shores, near enough: peeled from outside until nothing is left. */
function heartOf({ g, mask }: Spread): Pt {
  const { nx, ny, step, x0, y0 } = g;
  const d = new Float32Array(nx * ny);
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= ny ? 0 : d[j * nx + i]);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (mask[j * nx + i]) d[j * nx + i] = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + 1.41, at(i + 1, j - 1) + 1.41);
  let best = 0;
  let heart: Pt = [x0, y0];
  for (let j = ny - 1; j >= 0; j--)
    for (let i = nx - 1; i >= 0; i--) {
      const k = j * nx + i;
      if (!mask[k]) continue;
      d[k] = Math.min(d[k], at(i + 1, j) + 1, at(i, j + 1) + 1, at(i + 1, j + 1) + 1.41, at(i - 1, j + 1) + 1.41);
      if (d[k] > best) {
        best = d[k];
        heart = [x0 + i * step, y0 + j * step];
      }
    }
  return heart;
}

/** A ring's points no nearer one another than `gap`. */
export function thinRing(r: Pt[], gap: number): Pt[] {
  const out: Pt[] = [];
  for (const p of r) {
    const l = out[out.length - 1];
    if (!l || Math.hypot(p[0] - l[0], p[1] - l[1]) >= gap) out.push(p);
  }
  return out.length > 3 ? out : r;
}

export const ringBox = (r: Region) => boxOf(r.rings[0]);
