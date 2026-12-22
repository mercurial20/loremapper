import type { Box } from '../../../model/drawn/types';
import { smooth } from './gl';
import type { Piece, Pieces } from './Pieces';

/*
 * What of a layer's pieces is shown over the view, so that no change of scale is ever seen to
 * happen. The view is laid out in cells of one scale, and each cell shows the best piece there is
 * for it: its own, or the part of a coarser one that covers it. When a better one comes the cell
 * goes over to it softly. Stepping back, the finer pieces stay until all the coarser ones that
 * the view needs are ready, and then all cells go over to them at once; or until there is no room
 * for the last of those beside the finer ones, which would wait for one another for ever: then too
 * all go over, the cells whose piece is still to come to a coarser one for the moment.
 */

/** How long a cell goes over from one piece to another, milliseconds. */
export const FADE_MS = 190;
/** More cells than this are never laid out: the view has run far ahead of its pieces. */
const MOST = 700;

export interface Cell<T> {
  i: number;
  j: number;
  a: Piece<T> | null;
  b: Piece<T> | null;
  since: number;
}

export class Cells<T> {
  /** The scale of the cells; the finest scale their pieces may be of. */
  level: number | null = null;
  source = 0;
  target = 0;
  cells = new Map<string, Cell<T>>();
  /** Something is going over: another frame is wanted. */
  moving = false;

  /** The scale to be shown for `g`, the exact one: it is held to a little past its bounds, so that a view at rest on one does not waver. */
  aim(g: number): number {
    if (this.level === null || Math.abs(g - (this.target + 0.5)) > 0.56) this.target = Math.floor(g);
    return this.target;
  }

  private best(pieces: Pieces<T>, i: number, j: number, top: number): Piece<T> | null {
    const level = this.level!;
    for (let k = Math.max(level, this.source); k <= Math.max(top, level); k++) {
      const p = pieces.peek(k, i >> (k - level), j >> (k - level));
      if (p && p.data !== undefined) return p;
    }
    return null;
  }

  /**
   * Lays the cells out over `box`. `top`: the coarsest scale there is. Returns the pieces of the
   * wanted scale that the view needs, those that are not as they should be among them.
   */
  plan(pieces: Pieces<T>, target: number, top: number, box: Box, w: number, h: number, now: number, instant: boolean): Piece<T>[] {
    const need: Piece<T>[] = [];
    const [a0, a1, b0, b1] = pieces.span(target, box, w, h);
    let ready = true;
    for (let j = b0; j <= b1; j++)
      for (let i = a0; i <= a1; i++) {
        const p = pieces.at(target, i, j);
        need.push(p);
        if (p.data === undefined) ready = false;
      }
    if (this.level === null || instant) {
      if (this.level !== target) this.cells.clear();
      this.level = this.source = target;
    }
    if (target < this.level) this.finer(target);
    else if (target < this.source || (target > this.source && (ready || pieces.full))) this.source = target;
    if (this.source > this.level && [...this.cells.values()].every((c) => !c.b && c.a && c.a.level >= this.source)) this.coarser(this.source);
    for (;;) {
      const [x0, x1, y0, y1] = pieces.span(this.level, box, w, h);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) <= MOST) break;
      this.coarser(this.level + 1);
    }
    const [i0, i1, j0, j1] = pieces.span(this.level, box, w, h);
    const seen = new Map<string, Cell<T>>();
    this.moving = false;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const key = `${i}/${j}`;
        const best = this.best(pieces, i, j, top);
        let c = this.cells.get(key);
        if (!c) c = { i, j, a: best, b: null, since: 0 };
        // (a piece let go of since is not to be shown)
        if (c.a && c.a.data === undefined) c.a = best;
        if (c.b && (c.b.data === undefined || now - c.since >= FADE_MS)) {
          if (c.b.data !== undefined) c.a = c.b;
          c.b = null;
        }
        if (!c.a) c.a = best;
        else if (!c.b && best && best !== c.a) {
          if (instant) c.a = best;
          else {
            c.b = best;
            c.since = now;
          }
        }
        if (c.b) this.moving = true;
        for (const p of [c.a, c.b]) if (p) p.used = pieces.clock;
        seen.set(key, c);
      }
    this.cells = seen;
    if (this.source > this.level) this.moving = true;
    return need;
  }

  /** The coarsest scale shown anywhere in the view: what only a finer piece has is not to be counted on. It is let down softly, as the pieces that bring it come. */
  coarsest(now: number): number {
    let most = -Infinity;
    for (const c of this.cells.values()) most = Math.max(most, c.a ? c.a.level : Infinity, c.b?.level ?? -Infinity);
    if (most >= this.shown.level || this.shown.level === Infinity) this.shown = { level: most, at: now };
    else {
      const down = (now - this.shown.at) / FADE_MS;
      this.shown = { level: Math.max(most, this.shown.level - down), at: now };
      if (this.shown.level > most) this.moving = true;
    }
    return this.shown.level;
  }
  private shown = { level: -Infinity, at: 0 };

  /** How far a cell has gone over to its second piece. */
  mix(c: Cell<T>, now: number) {
    return c.b ? smooth(0, 1, (now - c.since) / FADE_MS) : 0;
  }

  private finer(to: number) {
    const d = this.level! - to;
    const next = new Map<string, Cell<T>>();
    for (const c of this.cells.values()) {
      const had = c.b ?? c.a;
      if (!had) continue;
      const n = 2 ** d;
      // (only as many as a view can hold: the rest are laid out when they are seen)
      if (n > 32) continue;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) next.set(`${c.i * n + x}/${c.j * n + y}`, { i: c.i * n + x, j: c.j * n + y, a: had, b: null, since: 0 });
    }
    this.cells = next;
    this.level = this.source = to;
  }

  private coarser(to: number) {
    const d = to - this.level!;
    const next = new Map<string, Cell<T>>();
    for (const c of this.cells.values()) {
      const key = `${c.i >> d}/${c.j >> d}`;
      const had = c.b ?? c.a;
      if (had && had.level >= to && !next.has(key)) next.set(key, { i: c.i >> d, j: c.j >> d, a: had, b: null, since: 0 });
    }
    this.cells = next;
    this.level = to;
    this.source = Math.max(this.source, to);
  }
}

/** Which part of a piece covers a cell: where it begins in it and how much of it, as shares of its side. */
export function partOf(level: number, i: number, j: number, p: { level: number }): [number, number, number] {
  const n = 2 ** (p.level - level);
  return [(i % n) / n, (j % n) / n, 1 / n];
}
