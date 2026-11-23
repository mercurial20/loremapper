import { describe, expect, it } from 'vitest';
import { earth, known } from './earth';
import { BLOCK, PIECE, holds, joined, ownersOn, planOf, quilt } from './pieces';

/*
 * A land laid of whole pieces of the Earth: the pieces fit the plan, none is a place people know,
 * none is used twice; and the joining of pieces by their slopes is the true answer of its equations.
 */

// (the library as the tests' setup has it at hand: see vitest.setup.ts)
const e = earth()!;

/** A plan of 8 × 8 blocks from a field of heights by position (0..1 each way). */
const planFor = (height: (x: number, y: number) => number) => {
  const n = 8 * BLOCK;
  const h = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = height((i + 0.5) / n, (j + 0.5) / n);
  return planOf(h, n, n);
};

describe('a land laid of pieces of the Earth', () => {
  it('follows the plan: land where land is asked, sea where sea is', () => {
    // (a coast: land in the west, hills of a few hundred metres, the sea in the east)
    const laid = quilt(e, planFor((x) => (x < 0.5 ? 300 : -1)), 500 / 128, { seed: 11 });
    expect(laid.pieces.length).toBe(4);
    const n = 8 * BLOCK;
    let west = 0;
    let east = 0;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const land = laid.hard[j * laid.cw + i] > 0 ? 1 : 0;
        if (i < n / 2) west += land;
        else east += land;
      }
    expect(west / (n * n * 0.5)).toBeGreaterThan(0.7);
    expect(east / (n * n * 0.5)).toBeLessThan(0.3);
    // (every cell of the canvas is some piece's; no piece is a known place, none lies on another)
    for (const o of laid.owner) expect(o).toBeGreaterThanOrEqual(0);
    for (const p of laid.pieces) expect(known(p.lat, p.lon, p.theta, PIECE * laid.km)).toBe(false);
    for (let a = 0; a < laid.pieces.length; a++)
      for (let b = a + 1; b < laid.pieces.length; b++) {
        const p = laid.pieces[a];
        const q = laid.pieces[b];
        let d = p.lon - q.lon;
        d -= 360 * Math.round(d / 360);
        expect(Math.max(Math.abs(p.lat - q.lat) * 111.2, Math.abs(d) * 111.2 * Math.cos((p.lat * Math.PI) / 180))).toBeGreaterThanOrEqual(PIECE * laid.km);
      }
    // (the same land when laid again)
    const again = quilt(e, planFor((x) => (x < 0.5 ? 300 : -1)), 500 / 128, { seed: 11 });
    expect(again.pieces).toEqual(laid.pieces);
  }, 60000);

  it('lays no sea on a map that is to be land all over', () => {
    const laid = quilt(e, planFor(() => 400), 500 / 128, { seed: 5, allLand: true });
    let sea = 0;
    for (const v of laid.hard) if (v <= 0) sea++;
    expect(sea / laid.hard.length).toBeLessThan(0.01);
  }, 60000);

  it('draws each seam as one rounded line: a cell is of the piece that holds most of it', () => {
    const laid = quilt(e, planFor((x, y) => (x + y < 1 ? 500 : -1)), 500 / 128, { seed: 3 });
    const hold = holds(laid);
    const t = { x0: 0, y0: 0, cell: 0.25, w: laid.cw * 4, h: laid.ch * 4 };
    const owner = ownersOn(laid, hold, t);
    // (away from the seams a finer grid's cell is its canvas cell's piece)
    let same = 0;
    for (let j = 0; j < t.h; j++) for (let i = 0; i < t.w; i++) if (owner[j * t.w + i] === laid.owner[(j >> 2) * laid.cw + (i >> 2)]) same++;
    expect(same / owner.length).toBeGreaterThan(0.97);
  }, 60000);
});

describe('the joining of pieces by their slopes', () => {
  it('is the answer of its equations', () => {
    const w = 37;
    const h = 29;
    const over = 7;
    // (steps along a crooked seam down the grid and a straight one across it)
    const steps: [number, number, number][] = [];
    for (let j = 0; j < h; j++) {
      const i = 14 + Math.round(5 * Math.sin(j / 4));
      steps.push([j * w + i, j * w + i + 1, 80 * Math.sin(j / 3) + 20]);
    }
    for (let i = 4; i < 30; i++) steps.push([12 * w + i, 13 * w + i, 50 * Math.cos(i / 5)]);
    const D = joined(w, h, over, (add) => {
      for (const [k, q, v] of steps) add(k, q, v);
    });
    // the same equations solved outright: (1 / over² + the grid's Laplacian) D = f
    const n = w * h;
    const A = Array.from({ length: n }, () => new Float64Array(n));
    const f = new Float64Array(n);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const k = j * w + i;
        A[k][k] += 1 / (over * over);
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= w || jj >= h) continue;
          A[k][k] += 1;
          A[k][jj * w + ii] -= 1;
        }
      }
    for (const [k, q, v] of steps) {
      f[k] -= v;
      f[q] += v;
    }
    for (let c = 0; c < n; c++) {
      for (let r = c + 1; r < n; r++) {
        const m = A[r][c] / A[c][c];
        if (!m) continue;
        for (let q = c; q < n; q++) A[r][q] -= m * A[c][q];
        f[r] -= m * f[c];
      }
    }
    const x = new Float64Array(n);
    for (let r = n - 1; r >= 0; r--) {
      let s = f[r];
      for (let q = r + 1; q < n; q++) s -= A[r][q] * x[q];
      x[r] = s / A[r][r];
    }
    let most = 0;
    let size = 0;
    for (let k = 0; k < n; k++) {
      most = Math.max(most, Math.abs(D[k] - x[k]));
      size = Math.max(size, Math.abs(x[k]));
    }
    expect(size).toBeGreaterThan(10);
    expect(most).toBeLessThan(0.01);
  }, 60000);
});
