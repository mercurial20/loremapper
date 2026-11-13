import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../model/types';
import { MOST_MARKS, cutNearView, dashes, dots, stretchesIn, viewInside, windowAround, type ViewRect } from './vectorGeometry';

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
