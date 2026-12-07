import { describe, expect, it } from 'vitest';
import type { Building } from './buildings';
import { GAP_M, HAND_GAP_M, SETBACK_M, besideRoad, nearestOnRoad, onRoad, overlaps, pointAlong, refusal, roadLength, rowAlong, runOf, settleBeside, snapBeside, snapToRoad, type RoadLine } from './buildingRules';

/*
 * A building is drawn to a road near it and stands beside it; it does not stand on a road, into
 * another building, or on ground too steep for it.
 */

// (a map whose cell is 244 m, as the user's)
const s = { mx: 244, my: 244 };
/** A point told in metres east and south of the world's cell (100, 200). */
const at = (mx: number, my: number): [number, number] => [100 + mx / s.mx, 200 + my / s.my];
const house = (mx: number, my: number, over: Partial<Building> = {}): Building => ({ id: 'h', x: at(mx, my)[0], y: at(mx, my)[1], w: 10, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'tile', ...over });
/** A street 6 m wide running east for 200 m, then turning south-east. */
const street: RoadLine = { id: 'r', pts: [at(0, 0), at(200, 0), at(300, 100)], halfM: 3 };
const flat = () => 100;
const metres = (b: Building): [number, number] => [(b.x - 100) * s.mx, (b.y - 200) * s.my];

describe('a building by a road', () => {
  it('is drawn to the road near the pointer: beside it on the pointer’s side, its ridge along it, a step back from its edge', () => {
    // (the pointer 12 m south of the street, 50 m along it)
    const got = snapToRoad(house(50, 12), [street], s, ...at(50, 12))!;
    expect(got.side).toBe(1);
    expect(got.along).toBeCloseTo(50, 6);
    const [mx, my] = metres(got.b);
    expect(mx).toBeCloseTo(50, 6);
    // (the road's half breadth, the step back, and half the building's depth)
    expect(my).toBeCloseTo(3 + SETBACK_M + 3.5, 6);
    expect(got.b.rot).toBeCloseTo(0, 9);
    // (north of the street: the other side)
    const north = snapToRoad(house(50, -9), [street], s, ...at(50, -9))!;
    expect(north.side).toBe(-1);
    expect(metres(north.b)[1]).toBeCloseTo(-(3 + SETBACK_M + 3.5), 6);
    // (by the stretch that runs south-east its ridge runs south-east)
    const turned = snapToRoad(house(260, 40), [street], s, ...at(260, 40))!;
    expect(turned.b.rot).toBeCloseTo(Math.PI / 4, 6);
    // (far from any road it is left where it is)
    expect(snapToRoad(house(50, 80), [street], s, ...at(50, 80))).toBeNull();
  });

  it('does not stand on the road, and beside it does not', () => {
    expect(onRoad(house(50, 0), [street], s)).toBe(true);
    expect(onRoad(house(50, 5), [street], s)).toBe(true);
    expect(onRoad(besideRoad(house(0, 0), street, s, pointAlong(street, s, 50)!, 1), [street], s)).toBe(false);
    // (across the street's line between two of its points, far from both)
    expect(onRoad(house(100, 1, { rot: Math.PI / 2 }), [street], s)).toBe(true);
  });

  it('tells the road’s length and its points along it', () => {
    expect(roadLength(street, s)).toBeCloseTo(200 + Math.hypot(100, 100), 6);
    const p = pointAlong(street, s, 200 + Math.SQRT2 * 50)!;
    expect([(p.x - 100) * s.mx, (p.y - 200) * s.my].map((v) => +v.toFixed(6))).toEqual([250, 50]);
    expect(nearestOnRoad(street, s, ...at(250, 50))!.d).toBeCloseTo(0, 6);
  });
});

describe('two buildings', () => {
  it('do not stand into each other, nor nearer than a metre', () => {
    const a = house(0, 0);
    expect(overlaps(a, house(5, 0, { id: 'b' }), s)).toBe(true);
    // (side by side along their ridges: 10 m long each, a gap of half a metre, then of a metre and a half)
    expect(overlaps(a, house(10.5, 0, { id: 'b' }), s)).toBe(true);
    expect(overlaps(a, house(10 + GAP_M + 0.5, 0, { id: 'b' }), s)).toBe(false);
    // (one turned a quarter: its end 3.5 m from its middle)
    expect(overlaps(a, house(9, 0, { id: 'b', rot: Math.PI / 2 }), s)).toBe(true);
    expect(overlaps(a, house(10, 0, { id: 'b', rot: Math.PI / 2 }), s)).toBe(false);
    // (corner to corner, turned an eighth: apart though their boxes cross)
    expect(overlaps(a, house(11, 9, { id: 'b', rot: Math.PI / 4 }), s)).toBe(false);
  });

  it('are refused for what is wrong: another building, a road, steep ground', () => {
    const others = [house(0, 20, { id: 'x' })];
    expect(refusal(house(40, 20), s, others, [street], flat)).toBeNull();
    expect(refusal(house(4, 20), s, others, [street], flat)).toBe('overlap');
    expect(refusal(house(40, 2), s, others, [street], flat)).toBe('road');
    // (ground rising three metres in ten eastwards under a building ten metres long)
    expect(refusal(house(40, 20), s, others, [street], (x) => (x - 100) * s.mx * 0.3)).toBe('steep');
    // (water under a corner of it: a river runs east of the 44th metre)
    expect(refusal(house(40, 20), s, others, [street], flat, (x) => (x - 100) * s.mx > 44)).toBe('water');
    expect(refusal(house(30, 20), s, others, [street], flat, (x) => (x - 100) * s.mx > 44)).toBeNull();
    // (a building is not in its own way)
    expect(refusal(house(0, 20, { id: 'x' }), s, others, [street], flat)).toBeNull();
    // (a gatehouse stands on a road, which goes through its gate; a tower does not)
    expect(refusal(house(40, 0, { kind: 'gatehouse' }), s, others, [street], flat)).toBeNull();
    expect(refusal(house(40, 0, { kind: 'tower' }), s, others, [street], flat)).toBe('road');
    // (two lengths of wall may meet, as at a wall's corner; a wall and a house may not)
    const wall = house(0, 20, { id: 'x', kind: 'wall', w: 40, d: 2.6 });
    expect(refusal(house(18, 30, { kind: 'wall', w: 40, d: 2.6, rot: Math.PI / 2 }), s, [wall], [street], flat)).toBeNull();
    expect(refusal(house(18, 22), s, [wall], [street], flat)).toBe('overlap');
  });

  it('by a road take their places in a row: one put where another stands is moved along to beside it', () => {
    const first = besideRoad(house(0, 0, { id: 'a' }), street, s, pointAlong(street, s, 50)!, 1);
    const free = (b: Building) => !overlaps(b, first, s);
    // (put 3 m farther along the same side: moved on until it clears the first by the gap)
    const second = settleBeside(house(0, 0, { id: 'b' }), street, 1, 53, s, free)!;
    const gap = metres(second)[0] - metres(first)[0] - 10;
    expect(gap).toBeGreaterThanOrEqual(GAP_M - 1e-6);
    expect(gap).toBeLessThan(GAP_M + 0.6);
    expect(metres(second)[1]).toBeCloseTo(metres(first)[1], 6);
    // (across the street it is free where it was put)
    expect(metres(settleBeside(house(0, 0, { id: 'c' }), street, -1, 53, s, free)!)[0]).toBeCloseTo(53, 6);
    // (no room within reach: none)
    expect(settleBeside(house(0, 0, { id: 'd' }), street, 1, 53, s, () => false, 10)).toBeNull();
  });
});

describe('a building set down by hand beside another', () => {
  const a = house(0, 0, { id: 'a' });

  it('is drawn to stand wall to wall with it, and into line with its front', () => {
    // (its end a metre and a half from the neighbour's end, its front 0.6 m out of line)
    const got = snapBeside(house(11.5, 0.6, { id: 'b' }), [a], s)!;
    expect(metres(got)[0]).toBeCloseTo(10, 6);
    expect(metres(got)[1]).toBeCloseTo(0, 6);
    // (set so, they may stand: by hand two buildings need no gap between them)
    expect(overlaps(got, a, s, HAND_GAP_M)).toBe(false);
    expect(refusal(got, s, [a], [], flat, undefined, HAND_GAP_M)).toBeNull();
    // (as a settlement is planned, they are too near)
    expect(overlaps(got, a, s)).toBe(true);
  });

  it('put a little into it, is moved out of it the shorter way', () => {
    const got = snapBeside(house(9, 3, { id: 'b' }), [a], s)!;
    expect(metres(got)[0]).toBeCloseTo(10, 6);
    expect(overlaps(got, a, s, HAND_GAP_M)).toBe(false);
    // (behind it: 7 m deep each, put 6 m back)
    const back = snapBeside(house(0.4, 6, { id: 'b' }), [a], s)!;
    expect(metres(back)[1]).toBeCloseTo(7, 6);
    expect(metres(back)[0]).toBeCloseTo(0, 6);
  });

  it('is turned as its neighbour is, the nearest of the neighbour’s four ways to its own', () => {
    const turned = house(0, 0, { id: 'a', rot: 0.3 });
    // (nearly along it: turned along it. Its place told in the neighbour’s own frame: 11 m along its ridge)
    const along = (m: number): [number, number] => [m * Math.cos(0.3), m * Math.sin(0.3)];
    const got = snapBeside(house(...along(11), { id: 'b', rot: 0.1 }), [turned], s)!;
    expect(got.rot).toBeCloseTo(0.3, 9);
    expect(metres(got)[0]).toBeCloseTo(along(10)[0], 6);
    expect(metres(got)[1]).toBeCloseTo(along(10)[1], 6);
    // (nearly square to it: turned square to it, its depth along the neighbour’s ridge)
    const square = snapBeside(house(...along(9.5), { id: 'b', rot: 0.3 + Math.PI / 2 - 0.2 }), [turned], s)!;
    expect(square.rot).toBeCloseTo(0.3 + Math.PI / 2, 9);
    expect(metres(square)[0]).toBeCloseTo(along(8.5)[0], 6);
  });

  it('by a road keeps its turn, and is drawn only to a neighbour square to it', () => {
    expect(snapBeside(house(11.5, 0, { id: 'b' }), [a], s, false)!.rot).toBe(0);
    expect(snapBeside(house(11.5, 0, { id: 'b', rot: 0.5 }), [a], s, false)).toBeNull();
  });

  it('is left where it is with none near, or met corner to corner', () => {
    expect(snapBeside(house(14, 0, { id: 'b' }), [a], s)).toBeNull();
    expect(snapBeside(house(11, 8, { id: 'b' }), [a], s)).toBeNull();
    expect(snapBeside(house(0, 0, { id: 'a' }), [a], s)).toBeNull();
  });

  it('of two neighbours is drawn to the one that moves it less', () => {
    const far = house(22.4, 0, { id: 'c' });
    // (between two houses 12.4 m apart end to end: 0.4 m from one, 2 m from the other)
    const got = snapBeside(house(10.4, 0, { id: 'b' }), [a, far], s)!;
    expect(metres(got)[0]).toBeCloseTo(10, 6);
  });
});

describe('a row along a road', () => {
  it('is built on the side asked for alone, between the points asked for', () => {
    const always = () => true;
    let n = 0;
    const row = rowAlong(street, house(0, 0), s, runOf('r'), () => `b${n++}`, always, 40, 160, 600, 5, GAP_M + 1, 0.18, [1]);
    expect(row.length).toBeGreaterThan(5);
    for (const b of row) {
      // (south of the street, which runs east: to the right of the way its line runs)
      expect(metres(b)[1]).toBeGreaterThan(3);
      expect(metres(b)[0]).toBeGreaterThan(40);
      expect(metres(b)[0]).toBeLessThan(160);
    }
    // (both sides, where no side is told: the same houses on this side, and others across the street)
    n = 0;
    const both = rowAlong(street, house(0, 0), s, runOf('r'), () => `b${n++}`, always, 40, 160);
    expect(both.slice(0, row.length).map(metres)).toEqual(row.map(metres));
    expect(both.some((b) => metres(b)[1] < -3)).toBe(true);
  });
});

/*
 * A line keeps boxes about its runs of points, so that a place far from a run does not walk it
 * (see roadBoxes). The answers must be the very ones that walking every point gives: the plans of
 * whole towns hang on them.
 */
describe('a long road asked about quickly', () => {
  /** A number of [0, 1) after another, the same every time. */
  const chance = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0), seed / 4294967296);
  /** Every point walked: how a road was asked before its boxes. */
  const nearestWalked = (road: RoadLine, x: number, y: number) => {
    let best: { d: number; x: number; y: number; tx: number; ty: number; along: number; side: 1 | -1 } | null = null;
    let run = 0;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, ay] = road.pts[i - 1];
      const [bx, by] = road.pts[i];
      const dx = (bx - ax) * s.mx;
      const dy = (by - ay) * s.my;
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) continue;
      const px = (x - ax) * s.mx;
      const py = (y - ay) * s.my;
      const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (len * len)));
      const ex = px - t * dx;
      const ey = py - t * dy;
      const d = Math.hypot(ex, ey);
      if (!best || d < best.d) best = { d, x: ax + (bx - ax) * t, y: ay + (by - ay) * t, tx: dx / len, ty: dy / len, along: run + t * len, side: dx * ey - dy * ex >= 0 ? 1 : -1 };
      run += len;
    }
    return best;
  };
  const onRoadWalked = (b: Building, roads: RoadLine[]) => {
    const reach = Math.hypot(b.w, b.d) / 2;
    for (const road of roads)
      for (let i = 0; i < road.pts.length; i++) {
        const [x, y] = road.pts[i];
        const more = i + 1 < road.pts.length;
        const steps = more ? Math.max(1, Math.ceil(Math.hypot((road.pts[i + 1][0] - x) * s.mx, (road.pts[i + 1][1] - y) * s.my) / 2)) : 1;
        for (let k = 0; k < steps; k++) {
          const px = more ? x + ((road.pts[i + 1][0] - x) * k) / steps : x;
          const py = more ? y + ((road.pts[i + 1][1] - y) * k) / steps : y;
          if (Math.abs(px - b.x) * s.mx > reach + road.halfM || Math.abs(py - b.y) * s.my > reach + road.halfM) continue;
          const du = (px - b.x) * s.mx;
          const dv = (py - b.y) * s.my;
          const u = du * Math.cos(b.rot) + dv * Math.sin(b.rot);
          const v = -du * Math.sin(b.rot) + dv * Math.cos(b.rot);
          if (Math.abs(u) < b.w / 2 + road.halfM && Math.abs(v) < b.d / 2 + road.halfM) return true;
        }
      }
    return false;
  };
  /** Winding roads of 1 to 70 points over a square kilometre, some with a point twice. */
  const roadsOf = (rnd: () => number): RoadLine[] =>
    Array.from({ length: 24 }, (_, r) => {
      const n = r < 3 ? r + 1 : 2 + Math.floor(rnd() * 68);
      let [mx, my] = [rnd() * 1000, rnd() * 1000];
      let turn = rnd() * 6.28;
      const pts: [number, number][] = [];
      for (let i = 0; i < n; i++) {
        pts.push(at(mx, my));
        if (rnd() < 0.05) pts.push(at(mx, my));
        turn += (rnd() - 0.5) * 0.9;
        const step = 2 + rnd() * 30;
        mx += Math.cos(turn) * step;
        my += Math.sin(turn) * step;
      }
      return { id: `r${r}`, pts, halfM: 1.5 + rnd() * 4 };
    });

  it('finds the very point of a line that walking every piece of it finds, to the last digit', () => {
    const rnd = chance(7);
    const roads = roadsOf(rnd);
    let found = 0;
    for (let k = 0; k < 4000; k++) {
      const [x, y] = at(-200 + rnd() * 1400, -200 + rnd() * 1400);
      const road = roads[k % roads.length];
      const told = nearestOnRoad(road, s, x, y);
      expect(told).toEqual(nearestWalked(road, x, y));
      if (told) found++;
    }
    expect(found).toBeGreaterThan(3000);
  });

  it('asked for what is nearer than so far, tells it whenever there is such, and the very same', () => {
    const rnd = chance(11);
    const roads = roadsOf(rnd);
    let near = 0;
    for (let k = 0; k < 4000; k++) {
      const [x, y] = at(-200 + rnd() * 1400, -200 + rnd() * 1400);
      const road = roads[k % roads.length];
      const within = rnd() * 400;
      const walked = nearestWalked(road, x, y);
      const told = nearestOnRoad(road, s, x, y, within);
      if (walked && walked.d < within) {
        expect(told).toEqual(walked);
        near++;
      } else expect(!told || told.d >= within).toBe(true);
    }
    expect(near).toBeGreaterThan(500);
  });

  it('tells a building to stand on a road just where walking every point of every road tells it', () => {
    const rnd = chance(23);
    const roads = roadsOf(rnd);
    let on = 0;
    for (let k = 0; k < 6000; k++) {
      const [x, y] = at(rnd() * 1000, rnd() * 1000);
      const b: Building = { id: 'b', x, y, w: 4 + rnd() * 40, d: 4 + rnd() * 30, rot: rnd() * 6.28, storeys: 1, roof: 'gable', cover: 'thatch' };
      const told = onRoad(b, roads, s);
      expect(told).toBe(onRoadWalked(b, roads));
      if (told) on++;
    }
    expect(on).toBeGreaterThan(300);
    expect(on).toBeLessThan(5700);
  });

  it('follows a street given new points', () => {
    const street: RoadLine = { id: 'st', pts: [at(0, 0), at(50, 0)], halfM: 3 };
    const far = house(120, 0);
    expect(onRoad(far, [street], s)).toBe(false);
    street.pts = [...street.pts, at(150, 0)];
    expect(onRoad(far, [street], s)).toBe(true);
    expect(nearestOnRoad(street, s, ...at(120, 40))!.along).toBeCloseTo(120, 6);
  });
});
