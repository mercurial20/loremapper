import { aroundDoc } from './around';
import { groundField, readField, type Lattice } from './fields';
import type { DrawnDoc } from './types';

/*
 * The painted ground asked about here and there: how far within the land a point lies, without
 * the rivers. It is worked out in squares, each when it is first asked about, so a way followed
 * over a continent costs no more than the squares it goes through.
 */

export interface Ground {
  /** Metres within the land; below nought out on the water. True near the shore, and no more than some steps anywhere. */
  at: (x: number, y: number) => number;
  /** How finely it is told, metres. */
  step: number;
}

/** Steps to a side of a square. */
const SIDE = 32;

export function groundOf(doc: DrawnDoc, step: number): Ground {
  const bare: DrawnDoc = { ...aroundDoc(doc), lines: {} };
  const squares = new Map<string, { g: Lattice; f: Float32Array }>();
  const broad = SIDE * step;
  return {
    step,
    at(x, y) {
      const [i, j] = [Math.floor(x / broad), Math.floor(y / broad)];
      const key = `${i}/${j}`;
      let s = squares.get(key);
      if (!s) {
        const g: Lattice = { x0: i * broad, y0: j * broad, step, nx: SIDE + 1, ny: SIDE + 1 };
        squares.set(key, (s = { g, f: groundField(bare, g, { reach: step * 6, riverFrom: Infinity }) }));
      }
      return readField(s.f, s.g, x, y);
    },
  };
}
