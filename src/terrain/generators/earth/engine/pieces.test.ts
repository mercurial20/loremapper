import { describe, expect, it } from 'vitest';
import { bendOf, earth, known } from './earth';
import { BLOCK, HELD, PIECE, SEAM_TIE, cellGrain, cutLine, holds, joined, ownersOn, pieceCells, planOf, quilt, seamCost, type Laid } from './pieces';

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

describe('the seams of a laid land', () => {
  /** Of a laid land's shores (pairs of neighbouring cells, land and sea): all of them, and those a seam makes: the two cells are of two pieces, and neither piece has a shore just there itself. */
  const shores = (laid: Laid) => {
    const cells = laid.pieces.map((p) => {
      const out = new Float32Array(PIECE * PIECE);
      pieceCells(e, p, bendOf(p.bend, (PIECE * laid.km) / 2), laid.km, out);
      return out;
    });
    const of = (p: number, x: number, y: number) => {
      const i = x - laid.pieces[p].x0;
      const j = y - laid.pieces[p].y0;
      return i < 0 || j < 0 || i >= PIECE || j >= PIECE ? NaN : cells[p][j * PIECE + i];
    };
    let all = 0;
    let made = 0;
    for (let y = 0; y < laid.ch; y++)
      for (let x = 0; x < laid.cw; x++)
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          const x2 = x + dx;
          const y2 = y + dy;
          if (x2 >= laid.cw || y2 >= laid.ch) continue;
          const a = laid.owner[y * laid.cw + x];
          const b = laid.owner[y2 * laid.cw + x2];
          const va = of(a, x, y);
          const vb = of(b, x2, y2);
          if (va > 0 === vb > 0) continue;
          all++;
          if (a === b) continue;
          // (the other piece's word on each of the two cells)
          const ab = of(a, x2, y2);
          const ba = of(b, x, y);
          if (!((ab === ab && ab > 0 === vb > 0) || (ba === ba && ba > 0 === va > 0))) made++;
        }
    return { all, made };
  };

  it('keep to a way where the two lands differ less, turning any way to follow it', () => {
    const w = 32;
    const h = 96;
    const columns = (side: Uint8Array) => {
      const out: number[] = [];
      for (let j = 0; j < h; j++) {
        let x = 0;
        while (x < w && side[j * w + x]) x++;
        out.push(x);
      }
      return out;
    };
    // where the two differ alike all about, the line is a cell a row: what it costs is the difference times the rows
    for (const level of [0.01, 0.3]) {
      const cut = cutLine(new Float32Array(w * h).fill(level), w, h, 3);
      expect(cut.cost).toBeGreaterThanOrEqual(level * h * 0.999);
      expect(cut.cost).toBeLessThan(level * h * 1.2);
    }
    // a way that winds through the band where the two differ thirty times less: the line takes it
    const cost = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) cost[j * w + i] = Math.abs(i - (16 + 8 * Math.sin(j / 9))) < 2 ? 0.01 : 0.3;
    const cut = cutLine(cost, w, h, 5);
    expect(cut.cost).toBeLessThan(0.01 * h * 1.5);
    const cols = columns(cut.side);
    for (let j = 0; j < h; j++) expect(Math.abs(cols[j] - (16 + 8 * Math.sin(j / 9)))).toBeLessThan(4);
    // a way that doubles back (down the band, back up beside itself, down again): a line held to go on from row to row could not take it
    const back = new Float32Array(w * h).fill(1);
    for (let j = 0; j < 60; j++) back[j * w + 6] = 0.001;
    for (let i = 6; i <= 16; i++) back[59 * w + i] = 0.001;
    for (let j = 30; j < 60; j++) back[j * w + 16] = 0.001;
    for (let i = 16; i <= 26; i++) back[30 * w + i] = 0.001;
    for (let j = 30; j < h; j++) back[j * w + 26] = 0.001;
    const turned = cutLine(back, w, h, 7);
    expect(turned.cost).toBeLessThan(0.5);
    // (what lies on the first column's side of the line is all that is reached from that column without crossing it:
    // the strip left of the way's first run, and from under its turn the ground between its second run and its third)
    expect(turned.side[10 * w + 3]).toBe(1);
    expect(turned.side[10 * w + 20]).toBe(0);
    expect(turned.side[45 * w + 10]).toBe(0);
    expect(turned.side[45 * w + 20]).toBe(1);
    expect(turned.side[80 * w + 20]).toBe(1);
    expect(turned.side[80 * w + 29]).toBe(0);
  }, 60000);

  it('count the land\'s grain: a rough land against a smooth one of its height differs, and land against sea more than unlike lands', () => {
    // two fields of one mean height, 600 m: one level, one of ridges 4 cells apart and 300 m high
    const level = cellGrain(() => 600);
    const ridged = cellGrain((i) => 600 + 150 * Math.cos((Math.PI * i) / 2));
    const mid = 40 * PIECE + 40;
    expect(level[mid]).toBeCloseTo(Math.log(5), 5);
    expect(ridged[mid]).toBeGreaterThan(level[mid] + 2);
    // (no grain where there is no land, nor for a cell of land alone in the sea)
    expect(cellGrain(() => -10)[mid]).toBeNaN();
    expect(cellGrain((i, j) => (i === 40 && j === 40 ? 5 : -10))[mid]).toBeNaN();
    // alike in height and grain: nothing; alike in height, unlike in grain: something; and what is unlike in both: more
    expect(seamCost(600, 600, level[mid], level[mid])).toBe(0);
    const byGrain = seamCost(600, 600, ridged[mid], level[mid]);
    expect(byGrain).toBeGreaterThan(0.5);
    expect(seamCost(600, 900, ridged[mid], level[mid])).toBeGreaterThan(byGrain);
    // (where one has no grain to tell, the heights alone count)
    expect(seamCost(600, 900, NaN, level[mid])).toBeCloseTo(seamCost(600, 900, level[mid], level[mid]), 6);
    // land against sea, however low the land and shallow the sea: more than a plain against hills 500 m high, and than a land four times as rough
    expect(seamCost(2, -2, level[mid], NaN)).toBeGreaterThan(seamCost(50, 500, level[mid], level[mid]));
    expect(seamCost(2, -2, level[mid], NaN)).toBeGreaterThan(seamCost(300, 300, level[mid] + Math.log(4), level[mid]));
    // (deep sea against shallow: nothing)
    expect(seamCost(-3000, -5, NaN, NaN)).toBe(0);
  }, 60000);

  it('cross a shore where both pieces have it: a seam is seldom itself the shore', () => {
    // (four lands with shores every way: a coast, a slanting coast, a bay, an island)
    const plans = [
      planFor((x) => (x < 0.5 ? 300 : -1)),
      planFor((x, y) => (x + y < 1 ? 200 : -1)),
      planFor((x, y) => (Math.hypot(x - 0.5, y - 0.1) < 0.3 ? -1 : 400)),
      planFor((x, y) => (Math.hypot(x - 0.5, y - 0.5) < 0.33 ? 500 : -1)),
    ];
    let all = 0;
    let made = 0;
    plans.forEach((plan, k) => {
      for (const seed of [2, 7]) {
        const s = shores(quilt(e, plan, 500 / 128, { seed: seed + 10 * k }));
        all += s.all;
        made += s.made;
      }
    });
    expect(all).toBeGreaterThan(1500);
    // (none here; with pieces chosen by the whole overlap and the seam held to one cell a row and one sideways it was 19 of these 4500)
    expect(made / all).toBeLessThan(0.002);
  }, 120000);
});

describe('the joining of pieces by their slopes', () => {
  it('is the answer of its equations: a seam\'s step had almost in full, held cells left as they are', () => {
    const w = 37;
    const h = 29;
    const over = 7;
    // (steps along a crooked seam down the grid and a straight one across it, changing from cell to cell)
    const steps: [number, number, number][] = [];
    for (let j = 0; j < h; j++) {
      const i = 14 + Math.round(5 * Math.sin(j / 4));
      steps.push([j * w + i, j * w + i + 1, 80 * Math.sin(j / 3) + 20 + 30 * Math.sin(j * 2.1)]);
    }
    for (let i = 4; i < 30; i++) steps.push([12 * w + i, 13 * w + i, 50 * Math.cos(i / 5)]);
    // (a corner of the grid is held: a sea beside the land)
    const held = new Uint8Array(w * h);
    for (let j = 20; j < h; j++) for (let i = 24; i < w; i++) held[j * w + i] = 1;
    const D = joined(
      w,
      h,
      over,
      (add) => {
        for (const [k, q, v] of steps) add(k, q, v);
      },
      held,
    );
    // the same equations solved outright
    const n = w * h;
    const A = Array.from({ length: n }, () => new Float64Array(n));
    const f = new Float64Array(n);
    const tie = new Map<string, number>();
    for (const [k, q] of steps) tie.set(`${k}:${q}`, SEAM_TIE);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const k = j * w + i;
        A[k][k] += held[k] ? HELD : 1 / (over * over);
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= w || jj >= h) continue;
          const q = jj * w + ii;
          const c = tie.get(`${Math.min(k, q)}:${Math.max(k, q)}`) ?? 1;
          A[k][k] += c;
          A[k][q] -= c;
        }
      }
    for (const [k, q, v] of steps) {
      f[k] -= SEAM_TIE * v;
      f[q] += SEAM_TIE * v;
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
      let sum = f[r];
      for (let q = r + 1; q < n; q++) sum -= A[r][q] * x[q];
      x[r] = sum / A[r][r];
    }
    let most = 0;
    let size = 0;
    for (let k = 0; k < n; k++) {
      most = Math.max(most, Math.abs(D[k] - x[k]));
      size = Math.max(size, Math.abs(x[k]));
    }
    expect(size).toBeGreaterThan(10);
    expect(most).toBeLessThan(0.05);
    // across the seams the step asked is had, all but a small part of it
    let left = 0;
    let asked = 0;
    for (const [k, q, v] of steps) {
      left += Math.abs(D[q] - D[k] - v);
      asked += Math.abs(v);
    }
    expect(left / asked).toBeLessThan(0.08);
    // the held cells take next to no correction, away from their edge none
    let heldMost = 0;
    let inner = 0;
    for (let j = 20; j < h; j++)
      for (let i = 24; i < w; i++) {
        heldMost = Math.max(heldMost, Math.abs(D[j * w + i]));
        if (j > 21 && i > 25) inner = Math.max(inner, Math.abs(D[j * w + i]));
      }
    expect(heldMost).toBeLessThan(0.12 * size);
    expect(inner).toBeLessThan(0.01 * size);
  }, 60000);
});
