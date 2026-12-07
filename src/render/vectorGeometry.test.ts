import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../model/types';
import { MOST_MARKS, boxInView, boxOf, cutNearView, dashes, dots, stretchesIn, stripMesh, viewInside, waterSpans, windowAround, type ViewRect } from './vectorGeometry';

/** A wavy line from x = 0 to x = 1000. */
const line: Vec2[] = Array.from({ length: 401 }, (_, i) => [i * 2.5, 50 + 20 * Math.sin(i / 7)]);
const view: ViewRect = { x0: 400, y0: 0, x1: 410, y1: 100, wrapW: 0 };

const inWin = (w: ViewRect, [x, y]: Vec2) => x >= w.x0 && x <= w.x1 && y >= w.y0 && y <= w.y1;
const round = (p: Vec2) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;

describe('dashes near the view', () => {
  it('keeps the rhythm of a line cut in pieces', () => {
    const whole = dashes(line, 0.4, 0.2);
    const win = windowAround(view);
    const parts = stretchesIn(line, false, win).flatMap((s) => dashes(s.pts, 0.4, 0.2, false, s.at));
    // every dash that starts in the window is the same whichever way it was cut
    const a = whole.filter((d) => inWin(win, d[0]) && inWin(win, d[d.length - 1])).map((d) => d.map(round).join(' '));
    const b = new Set(parts.map((d) => d.map(round).join(' ')));
    expect(a.length).toBeGreaterThan(20);
    for (const d of a) expect(b.has(d)).toBe(true);
  });

  it('keeps the rhythm of dots too', () => {
    const whole = dots(line, 0.3);
    const win = windowAround(view);
    const parts = new Set(stretchesIn(line, false, win).flatMap((s) => dots(s.pts, 0.3, false, s.at)).map(round));
    const inside = whole.filter((p) => inWin(win, p));
    expect(inside.length).toBeGreaterThan(50);
    for (const p of inside) expect(parts.has(round(p))).toBe(true);
  });

  it('cuts a short line whole and a long one only near the view', () => {
    const few = cutNearView(line, false, 10, view, (q, c, at) => dashes(q, 6, 4, c, at));
    expect(few.window).toBeNull();
    const many = cutNearView(line, false, 0.01, view, (q, c, at) => dashes(q, 0.006, 0.004, c, at));
    expect(many.window).not.toBeNull();
    expect(many.marks.length).toBeLessThan(MOST_MARKS * 2);
    expect(many.marks.length).toBeGreaterThan(1000);
    // with no view yet nothing is cut, and the next view is outside the window it gives
    const none = cutNearView(line, false, 0.01, null, (q, c, at) => dashes(q, 0.006, 0.004, c, at));
    expect(none.marks).toEqual([]);
    expect(viewInside(none.window!, view)).toBe(false);
  });

  it('knows when the view has left the window, also across a planet’s seam', () => {
    const win = windowAround(view);
    expect(viewInside(win, view)).toBe(true);
    expect(viewInside(win, { ...view, x0: 425, x1: 435 })).toBe(false);
    expect(viewInside(win, { ...view, x0: 415, x1: 425 })).toBe(true);
    const seam: ViewRect = { x0: 2040, y0: 0, x1: 2050, y1: 10, wrapW: 2048 };
    const w2 = windowAround(seam);
    // the same view a turn of the planet away
    expect(viewInside(w2, { ...seam, x0: -8, x1: 2 })).toBe(true);
    // a line near x = 0 is in a window round x = 2048
    const near0: Vec2[] = [
      [-1, 5],
      [3, 5],
    ];
    expect(stretchesIn(near0, false, w2).length).toBe(1);
  });
});

describe('a strip along a line', () => {
  it('lies to both sides of the line, and tells each point how far along and how far aside it is, in metres', () => {
    // a line east along y = 10, cells of 100 m, a strip 0.05 cells (5 m) to each side
    const m = stripMesh([{ pts: [[0, 10], [2, 10], [5, 10]], at: 0 }], 0.05, 100);
    expect(m.positions.length).toBe(3 * 4);
    expect(m.indices.length).toBe(2 * 6);
    // (the middle point: one point 5 m to the left of the line, one to the right, 200 m along)
    expect(Array.from(m.positions.slice(4, 8)).map((v) => +v.toFixed(4))).toEqual([2, 10.05, 2, 9.95]);
    expect(Array.from(m.road.slice(4, 8)).map((v) => +v.toFixed(3))).toEqual([200, 5, 200, -5]);
    expect(m.road[8]).toBeCloseTo(500, 3);
    // (every triangle names points that are there)
    expect(Math.max(...m.indices)).toBe(5);
  });

  it('of a line cut into stretches: each stretch goes on from where it starts along the whole line, and none is joined to the next', () => {
    const m = stripMesh(
      [
        { pts: [[0, 0], [1, 0]], at: 0 },
        { pts: [[7, 0], [8, 0], [9, 0]], at: 7 },
        { pts: [[20, 0]], at: 20 },
      ],
      0.1,
      10,
    );
    // (the stretch of one point makes nothing)
    expect(m.positions.length).toBe(5 * 4);
    expect(m.indices.length).toBe((1 + 2) * 6);
    expect(m.road[2 * 4]).toBeCloseTo(70, 3);
    expect(m.road[4 * 4]).toBeCloseTo(90, 3);
    // (no triangle spans the gap between the stretches: points 0 … 3 are the first's, 4 … 9 the second's)
    for (let i = 0; i < m.indices.length; i += 3) {
      const tri = [m.indices[i], m.indices[i + 1], m.indices[i + 2]];
      expect(tri.every((k) => k < 4) || tri.every((k) => k >= 4)).toBe(true);
    }
  });
});

describe('where a line crosses water', () => {
  // a river 2 cells wide running north to south about x = 10: its banks at x = 9 and x = 11
  const river = (x: number) => Math.abs(x - 10) - 1;
  const bank = (x: number, _y: number) => river(x);

  it('is told from bank to bank, with the approach at both ends', () => {
    const pts: Vec2[] = Array.from({ length: 41 }, (_, i) => [i * 0.5, 3]);
    const spans = waterSpans([{ pts, at: 0 }], bank, 0.1, 0.25, 0.5);
    expect(spans.length).toBe(1);
    expect(spans[0].from).toBeCloseTo(9 - 0.25, 6);
    expect(spans[0].to).toBeCloseTo(11 + 0.25, 6);
    expect(spans[0].mid[0]).toBeGreaterThan(9);
    expect(spans[0].mid[0]).toBeLessThan(11);
  });

  it('finds a stream narrower than the line’s points lie apart', () => {
    // a brook 0.2 cells wide at x = 10.3, the line's points 4 cells apart
    const brook = (x: number, _y: number) => Math.abs(x - 10.3) - 0.1;
    const spans = waterSpans([{ pts: [[0, 0], [4, 0], [8, 0], [12, 0], [16, 0]], at: 0 }], brook, 0.05, 0, 0.5);
    expect(spans.length).toBe(1);
    expect(spans[0].from).toBeCloseTo(10.2, 2);
    expect(spans[0].to).toBeCloseTo(10.4, 2);
    // (and no water, no span)
    expect(waterSpans([{ pts: [[0, 0], [4, 0], [8, 0]], at: 0 }], brook, 0.05, 0, 0.5).length).toBe(0);
  });

  it('two waters near one another are one span; a stretch that starts along the line is told from there; a line that ends on the water ends its span', () => {
    // two channels: 9 … 9.4 and 9.8 … 10.2
    const two = (x: number, _y: number) => Math.min(Math.abs(x - 9.2), Math.abs(x - 10)) - 0.2;
    const pts: Vec2[] = Array.from({ length: 81 }, (_, i) => [i * 0.25, 0]);
    expect(waterSpans([{ pts, at: 0 }], two, 0.05, 0, 0.5).length).toBe(1);
    expect(waterSpans([{ pts, at: 0 }], two, 0.05, 0, 0.3).length).toBe(2);
    const later = waterSpans([{ pts: pts.slice(20), at: 100 }], bank, 0.1, 0, 0.5);
    expect(later[0].from).toBeCloseTo(100 + 4, 6);
    const ends = waterSpans([{ pts: [[7, 0], [8, 0], [9.5, 0], [10, 0]], at: 0 }], bank, 0.1, 0, 0.5);
    expect(ends.length).toBe(1);
    expect(ends[0].from).toBeCloseTo(2, 6);
    expect(ends[0].to).toBeCloseTo(3, 6);
  });
});

describe('what shows in the view', () => {
  const v: ViewRect = { x0: 100, y0: 100, x1: 200, y1: 160, wrapW: 0 };

  it('finds the rectangle of points', () => {
    expect(boxOf([3, 9, -2, 4, 7, 5])).toEqual({ x0: -2, y0: 4, x1: 7, y1: 9 });
    expect(boxOf([3, 9, -2, 4], 1)).toEqual({ x0: -3, y0: 3, x1: 4, y1: 10 });
    expect(boxOf([])).toBeNull();
  });

  it('tells a rectangle any of which is in the view from one that is off it', () => {
    expect(boxInView({ x0: 150, y0: 120, x1: 151, y1: 121 }, v)).toBe(true);
    expect(boxInView({ x0: 50, y0: 50, x1: 100, y1: 100 }, v)).toBe(true);
    expect(boxInView({ x0: 0, y0: 0, x1: 1000, y1: 1000 }, v)).toBe(true);
    expect(boxInView({ x0: 201, y0: 120, x1: 260, y1: 130 }, v)).toBe(false);
    expect(boxInView({ x0: 150, y0: 161, x1: 160, y1: 170 }, v)).toBe(false);
  });

  it('counts in what lies a little off the view when asked', () => {
    const near = { x0: 205, y0: 120, x1: 260, y1: 130 };
    expect(boxInView(near, v)).toBe(false);
    expect(boxInView(near, v, 10)).toBe(true);
  });

  it('finds it in another copy of a map that repeats', () => {
    // (the view runs past the map's eastern edge: what lies by its western edge shows there)
    const east: ViewRect = { x0: 950, y0: 100, x1: 1050, y1: 160, wrapW: 1000 };
    expect(boxInView({ x0: 10, y0: 120, x1: 20, y1: 130 }, east)).toBe(true);
    expect(boxInView({ x0: 400, y0: 120, x1: 420, y1: 130 }, east)).toBe(false);
    // (a view as wide as the map shows all of it)
    expect(boxInView({ x0: 400, y0: 120, x1: 420, y1: 130 }, { x0: -200, y0: 100, x1: 900, y1: 160, wrapW: 1000 })).toBe(true);
  });
});
