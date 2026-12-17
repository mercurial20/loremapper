import { describe, expect, it } from 'vitest';
import { snapPlot, type Plan } from './plotSnap';

const s = { mx: 1, my: 1 };
const at = (x: number, y: number, w = 10, d = 20, rot = 0): Plan => ({ x, y, w, d, rot });

describe('a plot set beside others', () => {
  it('lies against its neighbour, corner to corner', () => {
    const p = snapPlot(at(11.4, 1.2), [at(0, 0)], [], s, 3);
    expect([p.x, p.y]).toEqual([10, 0]);
  });
  it('is turned as its neighbour is when nearly so, and left as it is when far from it', () => {
    const p = snapPlot(at(11, 0, 10, 20, 0.2), [at(0, 0)], [], s, 3);
    expect(p.rot).toBeCloseTo(0);
    expect(p.x).toBeCloseTo(10);
    const own = at(40, 0, 10, 20, 0.2);
    expect(snapPlot(own, [at(0, 0)], [], s, 3)).toBe(own);
  });
  it('lies against a turned neighbour along its own sides', () => {
    const rot = 0.5;
    const p = snapPlot(at(11 * Math.cos(rot), 11 * Math.sin(rot), 10, 20, rot + 0.1), [at(0, 0, 10, 20, rot)], [], s, 3);
    expect(p.rot).toBeCloseTo(rot);
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(10);
  });
  it('fills the corner between two', () => {
    // one to the west of it, one to the south
    const p = snapPlot(at(11, -1.5), [at(0, 3), at(10.5, 20, 12)], [], s, 3);
    expect(p.x).toBeCloseTo(10);
    expect(p.y).toBeCloseTo(0);
  });
  it('has its front on the road', () => {
    const p = snapPlot(at(0, 14, 10, 20, 0.1), [], [{ id: 'r', pts: [[-50, 0], [50, 0]], halfM: 3 }], s, 3);
    expect(p.rot).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(13);
  });
  it('lies against a house’s wall whichever way that is turned, and may have it on its own bound', () => {
    const house = { ...at(0, 0, 10, 6, 0.75), stands: true };
    expect(snapPlot(at(-9 * Math.sin(0.75), 9 * Math.cos(0.75), 12, 10), [house], [], s, 3).rot % (Math.PI / 2)).toBeCloseTo(0.75);
    // the house within the yard, near its northern bound
    const yard = snapPlot(at(0.5, 6, 20, 20), [{ ...house, rot: 0 }], [], s, 3);
    expect([yard.x, yard.y]).toEqual([0, 7]);
    // another yard there does not draw it so
    expect(snapPlot(at(0.5, 6, 20, 20), [at(0, 0, 10, 6)], [], s, 3).y).toBe(6);
  });
  it('is drawn alike where the map is told in cells', () => {
    const cells = { mx: 40, my: 50 };
    const p = snapPlot(at(11.4 / 40, 1.2 / 50), [at(0, 0)], [], cells, 3);
    expect([p.x * 40, p.y * 50]).toEqual([expect.closeTo(10), expect.closeTo(0)]);
  });
});
