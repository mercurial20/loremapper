import { describe, expect, it } from 'vitest';
import { TileGrid } from '../terrain/TileGrid';
import { riverReaches } from './riverReach';

const TS = 16;
const C = 8;
const A = 4;
/** A field of 3 x 3 tiles; `put` sets a cell's channel in tile (tx, ty). */
function field(wrap = false) {
  const g = new TileGrid(TS * 3, TS * 3, TS, C, (n) => new Float32Array(n), 0, 1, wrap);
  const put = (tx: number, ty: number, x: number, y: number, c = 2, v = 5) => (g.ensureTile(tx, ty)[(y * TS + x) * C + c] = v);
  return { g, put };
}

describe('a tile has river textures where a river reaches it', () => {
  it('has none with no river about it, nor beside a neighbour with an empty field', () => {
    const { g } = field();
    expect(riverReaches(g, 1, 1, A)).toBe(false);
    g.ensureTile(0, 1);
    expect(riverReaches(g, 1, 1, A)).toBe(false);
  });
  it('has them with a river in it', () => {
    const { g, put } = field();
    put(1, 1, 8, 8);
    expect(riverReaches(g, 1, 1, A)).toBe(true);
  });
  it('has them with a neighbour’s river in the strip its textures hold, not farther off', () => {
    const { g, put } = field();
    // (the left neighbour: its rightmost columns face this tile)
    put(0, 1, TS - A - 1, 8);
    expect(riverReaches(g, 1, 1, A)).toBe(false);
    put(0, 1, TS - A, 8);
    expect(riverReaches(g, 1, 1, A)).toBe(true);
  });
  it('looks at a corner neighbour’s corner only', () => {
    const { g, put } = field();
    // (the one below and to the right: its top left corner faces this tile)
    put(2, 2, A, 0, 6);
    put(2, 2, 0, A, 6);
    expect(riverReaches(g, 1, 1, A)).toBe(false);
    put(2, 2, A - 1, A - 1, 6);
    expect(riverReaches(g, 1, 1, A)).toBe(true);
  });
  it('looks across the edge of a map that repeats, and not of one that does not', () => {
    for (const wrap of [false, true]) {
      const { g, put } = field(wrap);
      put(2, 1, TS - 1, 8);
      expect(riverReaches(g, 0, 1, A)).toBe(wrap);
    }
  });
});
