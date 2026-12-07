import { describe, expect, it } from 'vitest';
import type { RoadLine } from './buildingRules';
import { partStrips, stripIndex } from './fieldRoads';
import type { Plot } from './plots';

/* A field gives way to a road made after it: the strips under the road are parted. */

/** A hundred metres to a unit. */
const s = { mx: 100, my: 100 };
const strip = (over: Partial<Plot> = {}): Plot => ({ id: 'a', x: 0, y: 0, w: 200, d: 18, rot: 0, use: 'strip', crop: 2, set: 'set-1', ...over });
const road = (pts: [number, number][], halfM = 2.5): RoadLine => ({ id: 'r', pts, halfM });
let made = 0;
const newId = () => `new-${++made}`;
/** How near a strip comes to a road's middle line, metres: by points of the strip a metre apart. */
const nearest = (p: Plot, r: RoadLine): number => {
  let best = Infinity;
  for (let a = -p.w / 2; a <= p.w / 2; a += 1)
    for (let b = -p.d / 2; b <= p.d / 2; b += 1) {
      const u = p.x * s.mx + a * Math.cos(p.rot) - b * Math.sin(p.rot);
      const v = p.y * s.my + a * Math.sin(p.rot) + b * Math.cos(p.rot);
      for (let k = 1; k < r.pts.length; k++)
        for (let f = 0; f <= 1; f += 0.01) best = Math.min(best, Math.hypot((r.pts[k - 1][0] + (r.pts[k][0] - r.pts[k - 1][0]) * f) * s.mx - u, (r.pts[k - 1][1] + (r.pts[k][1] - r.pts[k - 1][1]) * f) * s.my - v));
    }
  return best;
};

describe('a road led over a field', () => {
  it('parts the strip it crosses: a piece on either side, back from the road’s verge, the first under the strip’s own id', () => {
    const r = road([[0.3, -2], [0.3, 2]]);
    const parted = partStrips([strip()], [r], s, newId);
    const pieces = parted.get('a')!;
    expect(pieces.length).toBe(2);
    expect(pieces[0].id).toBe('a');
    expect(pieces[1].id).not.toBe('a');
    // (each is what the strip was: its crop, its breadth, its turn, its settlement)
    for (const p of pieces) expect([p.crop, p.d, p.rot, p.set, p.use]).toEqual([2, 18, 0, 'set-1', 'strip']);
    // (west of the road and east of it, each clear of the road's edge and its verge, and little of the strip lost)
    expect(pieces[0].x * 100 + pieces[0].w / 2).toBeLessThan(30 - 5);
    expect(pieces[1].x * 100 - pieces[1].w / 2).toBeGreaterThan(30 + 5);
    for (const p of pieces) expect(nearest(p, r)).toBeGreaterThanOrEqual(5);
    expect(pieces[0].w + pieces[1].w).toBeGreaterThan(200 - 40);
    // (the ends of the strip are where they were)
    expect(pieces[0].x * 100 - pieces[0].w / 2).toBeCloseTo(-100, 5);
    expect(pieces[1].x * 100 + pieces[1].w / 2).toBeCloseTo(100, 5);
  });

  it('crossing askew, leaves no strip under it; a strip turned is parted as one that is not', () => {
    const r = road([[-1.5, -1], [1.5, 1.2]], 3.5);
    const field = Array.from({ length: 10 }, (_, k) => strip({ id: `s${k}`, y: (k - 4.5) * 0.2, rot: 0.4 }));
    const parted = partStrips(field, [r], s, newId);
    expect(parted.size).toBeGreaterThanOrEqual(4);
    const after = field.flatMap((p) => parted.get(p.id) ?? [p]);
    for (const p of after) expect(nearest(p, r)).toBeGreaterThanOrEqual(3.5 + 2.5);
  });

  it('leaves alone a strip it does not touch, takes away one it runs along, and leaves no stub too short to plough', () => {
    expect(partStrips([strip()], [road([[-2, 0.4], [2, 0.4]])], s, newId).size).toBe(0);
    expect(partStrips([strip()], [road([[-2, 0.02], [2, 0.02]])], s, newId).get('a')).toEqual([]);
    // (a road 12 m from the strip's end: the stub beyond it is gone, the rest stays)
    const pieces = partStrips([strip()], [road([[0.88, -2], [0.88, 2]])], s, newId).get('a')!;
    expect(pieces.length).toBe(1);
    expect(pieces[0].id).toBe('a');
    expect(pieces[0].w).toBeGreaterThan(160);
    // (and nothing is asked of plots where there are no roads, or of roads where there are no plots)
    expect(partStrips([strip()], [], s, newId).size).toBe(0);
    expect(partStrips([], [road([[0, 0], [1, 1]])], s, newId).size).toBe(0);
  });

  it('knows a field by its strips and the balks between them', () => {
    const fields = stripIndex([strip(), strip({ id: 'b', y: 0.2 })], s);
    expect(fields.at(0, 0)).toBe(true);
    expect(fields.at(0.9, 0.2)).toBe(true);
    // (the balk between two strips is the field's)
    expect(fields.at(0, 0.1)).toBe(true);
    expect(fields.at(1.2, 0)).toBe(false);
    expect(fields.at(0, 0.5)).toBe(false);
  });
});
