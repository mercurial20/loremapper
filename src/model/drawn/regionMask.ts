import { aroundDoc } from './around';
import { groundField, type Lattice } from './fields';
import type { Box, DrawnDoc, Pt } from './types';

/*
 * Which points of the ground are a picked region's own, told on a lattice, for the map to light
 * its shore where it draws that shore itself. A region is found as coarsely as it is great: an
 * ocean by a point every several kilometres, which says nothing of a bay a few hundred metres
 * broad. So for a view from nearer it is told anew about the view, step by step finer: what of the
 * coarser lattice surely is the region's is where the finer one is spread from.
 */

export interface RegionMask {
  g: Lattice;
  /** 1 where the region is. */
  own: Uint8Array;
  /** For the card, two bytes a point: 255 where the region is and a point past its shore; and 255 by a shore the strokes made (a river's banks are none). */
  told: Uint8Array;
}

/** A finer lattice's step is so many times less than the one it is spread from. */
const FINER = 4;
/** Points along the lattices between the region's own and the view's. */
const BETWEEN = 160;
/** How far about a view its lattice goes, so that a small move needs no other: shares of the view's sides. */
const ROOM = 0.2;
/** A lattice's step in the view, css pixels: between this and twice it. */
const STEP_PX = 4.5;

/** The ground of a window that may reach over a planet's seam: each turn of it is asked for the columns that lie in it. */
export function groundRound(doc: DrawnDoc, g: Lattice, reach: number): Float32Array {
  const needs = { reach, riverFrom: Infinity };
  if (doc.kind !== 'planet' || (g.x0 >= 0 && g.x0 + (g.nx - 1) * g.step <= doc.w)) return groundField(doc, g, needs);
  const out = new Float32Array(g.nx * g.ny);
  for (let i = 0; i < g.nx; ) {
    const by = Math.floor((g.x0 + i * g.step) / doc.w) * doc.w;
    let e = i + 1;
    while (e < g.nx && g.x0 + e * g.step < by + doc.w) e++;
    const part: Lattice = { ...g, x0: g.x0 + i * g.step - by, nx: e - i };
    const f = groundField(doc, part, needs);
    for (let j = 0; j < g.ny; j++) out.set(f.subarray(j * part.nx, (j + 1) * part.nx), j * g.nx + i);
    i = e;
  }
  return out;
}

/** The ground as the strokes alone made it: no river joins two waters nor parts a land. */
export const bareGround = (doc: DrawnDoc): DrawnDoc => ({ ...aroundDoc(doc), lines: {} });

/** A region's points as the card is told them. `f`: how far each lies from the shore, true within three steps. */
export function maskOf(g: Lattice, own: Uint8Array, f: Float32Array, water: boolean): RegionMask {
  const { nx, ny, step } = g;
  const told = new Uint8Array(nx * ny * 2);
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++, k++) {
      // (a point past the shore is told as the region's too, so that the shore lies well within; never one of another water, or land)
      let mine = own[k];
      if (!mine && f[k] < 0 !== water)
        for (let v = Math.max(0, j - 1); v <= Math.min(ny - 1, j + 1) && !mine; v++) for (let u = Math.max(0, i - 1); u <= Math.min(nx - 1, i + 1); u++) if (own[v * nx + u]) mine = 1;
      if (mine) told[k * 2] = 255;
      if (Math.abs(f[k]) < step * 2.4) told[k * 2 + 1] = 255;
    }
  return { g, own, told };
}

/** The region on a finer lattice, spread from what of a coarser one is its own. `at`: a point surely in it. */
export function finerMask(bare: DrawnDoc, from: RegionMask, g: Lattice, water: boolean, at: Pt): RegionMask {
  const { nx, ny, step, x0, y0 } = g;
  const f = groundRound(bare, g, step * 3);
  const own = new Uint8Array(nx * ny);
  const round = bare.kind === 'planet' ? bare.w : 0;
  // (the points past the map's edge are nobody's)
  const inMap = (i: number, j: number) => {
    const x = x0 + i * step;
    const y = y0 + j * step;
    return (round > 0 || (x >= 0 && x <= bare.w)) && y >= 0 && y <= bare.h;
  };
  const stack: number[] = [];
  const take = (i: number, j: number) => {
    const k = j * nx + i;
    if (i < 0 || j < 0 || i >= nx || j >= ny || own[k] || f[k] < 0 !== water || !inMap(i, j)) return;
    own[k] = 1;
    stack.push(k);
  };
  const seed = (x: number, y: number) => {
    const shift = round ? Math.ceil((x0 - x) / round) * round : 0;
    for (let X = x + shift; X <= x0 + (nx - 1) * step; X += round) {
      take(Math.round((X - x0) / step), Math.round((y - y0) / step));
      if (!round) break;
    }
  };
  const c = from.g;
  const [j0, j1] = [Math.max(0, Math.ceil((y0 - c.y0) / c.step)), Math.min(c.ny - 1, Math.floor((y0 + (ny - 1) * step - c.y0) / c.step))];
  // (a point by itself may be a pond on an islet that the coarser look saw nothing of: one with its neighbours is asked first)
  for (const alone of [false, true]) {
    for (let j = j0; j <= j1; j++)
      for (let i = 0; i < c.nx; i++) {
        const k = j * c.nx + i;
        if (!from.own[k] || (!alone && !(from.own[k - 1] && from.own[k + 1] && from.own[k - c.nx] && from.own[k + c.nx]))) continue;
        seed(c.x0 + i * c.step, c.y0 + j * c.step);
      }
    if (stack.length) break;
  }
  seed(...at);
  while (stack.length) {
    const k = stack.pop()!;
    const i = k % nx;
    const j = (k - i) / nx;
    take(i - 1, j);
    take(i + 1, j);
    take(i, j - 1);
    take(i, j + 1);
  }
  return maskOf(g, own, f, water);
}

/** The lattice that the picked region is told by in a view, its step one of a row of doublings so that a little zoom changes nothing. */
export function viewLattice(view: Box, css: number): Lattice {
  const step = 2 ** Math.ceil(Math.log2(css * STEP_PX));
  const [w, h] = [view.x1 - view.x0, view.y1 - view.y0];
  const x0 = Math.floor((view.x0 - w * ROOM) / step) * step;
  const y0 = Math.floor((view.y0 - h * ROOM) / step) * step;
  return { x0, y0, step, nx: Math.ceil((w * (1 + 2 * ROOM)) / step) + 2, ny: Math.ceil((h * (1 + 2 * ROOM)) / step) + 2 };
}

const holds = (g: Lattice, b: Box) => b.x0 >= g.x0 && b.y0 >= g.y0 && b.x1 <= g.x0 + (g.nx - 1) * g.step && b.y1 <= g.y0 + (g.ny - 1) * g.step;

/** A region told as finely as views of it need, one after another; what still serves is kept. */
export class RegionNear {
  private steps: RegionMask[] = [];
  private bare: DrawnDoc;
  private own: RegionMask;
  private water: boolean;
  private at: Pt;

  constructor(doc: DrawnDoc, region: { own: RegionMask; water: boolean; at: Pt }) {
    this.bare = bareGround(doc);
    this.own = region.own;
    this.water = region.water;
    this.at = region.at;
  }

  /** Whether what was told last serves a view. */
  serves(view: Box, css: number): boolean {
    const g = viewLattice(view, css);
    if (g.step > this.own.g.step * 0.75) return !this.steps.length;
    const last = this.steps[this.steps.length - 1];
    return !!last && last.g.step === g.step && holds(last.g, view);
  }

  /** The region about a view; null: its own lattice is as fine as the view needs. */
  tell(view: Box, css: number): RegionMask | null {
    const last = viewLattice(view, css);
    if (last.step > this.own.g.step * 0.75) {
      this.steps = [];
      return null;
    }
    const row: Lattice[] = [last];
    const mid: Pt = [(view.x0 + view.x1) / 2, (view.y0 + view.y1) / 2];
    for (let step = last.step * FINER; step < this.own.g.step * 0.75; step *= FINER) {
      const under = row[0];
      const [nx, ny] = [Math.max(BETWEEN, Math.ceil(under.nx / FINER) + 8), Math.max(BETWEEN, Math.ceil(under.ny / FINER) + 8)];
      row.unshift({ x0: Math.floor(mid[0] / step - nx / 2) * step, y0: Math.floor(mid[1] / step - ny / 2) * step, step, nx, ny });
    }
    const had = this.steps;
    this.steps = [];
    let from = this.own;
    row.forEach((g, i) => {
      const next = row[i + 1];
      const need = next ? { x0: next.x0, y0: next.y0, x1: next.x0 + next.nx * next.step, y1: next.y0 + next.ny * next.step } : view;
      const kept = had.find((m) => m.g.step === g.step && holds(m.g, need));
      from = kept ?? finerMask(this.bare, from, g, this.water, this.at);
      this.steps.push(from);
    });
    return from;
  }
}
