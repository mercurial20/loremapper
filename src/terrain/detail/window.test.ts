import { describe, expect, it } from 'vitest';
import { cutBeds, enlarge, type KernelRiver } from './v1';
import { TileGrid } from '../TileGrid';

/*
 * The kernel's relief is made tile by tile where a place's grid is too great to be held whole
 * (see AreaLand): a window of the grid must come out as that part of the grid made whole, to the
 * bit, or a tile made alone would not meet its neighbours, and a place kept by its hand detail
 * over the kernel's relief would open a little other than it was left.
 */

const world = (ix: number, iy: number) => 300 * Math.sin(ix * 0.7) * Math.cos(iy * 0.45) + 40 * Math.sin(ix * 2.1 + iy * 1.3);
const rivers: KernelRiver[] = [
  { points: [[-10, 20], [90, 70], [180, 60], [330, 210]], widths: [6, 14, 30, 22], cellM: 1.3 },
  { points: [[250, -5], [240, 120], [300, 290]], widths: [3, 3, 9], cellM: 1.3 },
];

describe('the detail kernel on a window of an area', () => {
  for (const frame of [
    { x: 12, y: 7, sx: 64, sy: 64 },
    // (a grid that is no whole number of cells to the world's: an area drawn by hand)
    { x: 12.37, y: 7.81, sx: 2048 / 31.7, sy: 2048 / 31.7 },
  ])
    it(`comes out as that part of the whole, to the bit (cells ${frame.sx.toFixed(2)} to one)`, () => {
      const W = 320;
      const H = 300;
      const whole = enlarge(world, frame, W, H);
      cutBeds(whole, W, H, rivers);
      for (const [i0, j0, w, h] of [[0, 0, 64, 64], [64, 128, 64, 64], [200, 170, 120, 130], [37, 11, 5, 280]]) {
        const part = enlarge(world, frame, w, h, i0, j0);
        cutBeds(part, w, h, rivers, i0, j0);
        let differ = 0;
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (part[j * w + i] !== whole[(j0 + j) * W + i0 + i]) differ++;
        expect(differ).toBe(0);
      }
    });

  it('leaves a window no river comes near as it was enlarged', () => {
    const frame = { x: 3, y: 3, sx: 32, sy: 32 };
    const part = enlarge(world, frame, 32, 32, 600, 600);
    const cut = part.slice();
    cutBeds(cut, 32, 32, rivers, 600, 600);
    expect(Array.from(cut)).toEqual(Array.from(part));
  });
});

describe('a grid whose tiles are made when asked for', () => {
  const make = () => {
    const g = new TileGrid(64, 64, 16, 1, (n) => new Float32Array(n), -5, 1, false);
    let asked = 0;
    g.source = (tx, ty) => {
      asked++;
      // (the tiles of the top row hold nothing)
      if (ty === 0) return null;
      const t = new Float32Array(16 * 16);
      for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) t[j * 16 + i] = (ty * 16 + j) * 100 + tx * 16 + i;
      return t;
    };
    return { g, asked: () => asked };
  };

  it('reads a cell of a tile not held by making the tile, once', () => {
    const { g, asked } = make();
    expect(g.tiles.size).toBe(0);
    expect(g.get(20, 40)).toBe(4020);
    expect(g.get(21, 40)).toBe(4021);
    expect(asked()).toBe(1);
    expect(g.tiles.size).toBe(1);
    // (between cells: the four about it, of two tiles)
    expect(g.sample(32, 40.5)).toBeCloseTo(4031.5, 5);
    expect(asked()).toBe(2);
  });

  it('holds no tile for the default, and does not ask twice', () => {
    const { g, asked } = make();
    expect(g.get(3, 3)).toBe(-5);
    expect(g.get(4, 3)).toBe(-5);
    expect(asked()).toBe(1);
    expect(g.tiles.size).toBe(0);
    expect(g.made(0, 0)).toBe(true);
    expect(g.made(1, 0)).toBe(false);
  });

  it('writes onto the tile as the source made it, and makes it again once forgotten', () => {
    const { g } = make();
    const t = g.ensureTile(1, 2);
    expect(t[0]).toBe(3216);
    t[0] = 7;
    expect(g.get(16, 32)).toBe(7);
    g.forget(1, 2);
    expect(g.get(16, 32)).toBe(3216);
    // (a tile of the default written to is held from then on)
    g.ensureTile(0, 0)[5] = 9;
    expect(g.get(5, 0)).toBe(9);
    expect(g.get(6, 0)).toBe(-5);
  });

  it('reads a row across tiles held and not', () => {
    const { g } = make();
    const out = new Float32Array(64);
    g.row(17, out);
    expect(out[0]).toBe(1700);
    expect(out[63]).toBe(1763);
  });
});
