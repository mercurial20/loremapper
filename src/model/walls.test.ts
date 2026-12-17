import { describe, expect, it } from 'vitest';
import { GATE_KINDS, WALL_KINDS, isWall, isWallJoint, kindOf, type Building, type BuildingShape } from './buildings';
import { overlaps, refusal, HAND_GAP_M, type RoadLine } from './buildingRules';
import { WALL_PIECE_M, anchorAt, astrideRoad, cornerTower, cutWall, ontoWall, stopOf, wallBetween, wallEnds, wallStep, type WallAnchor } from './walls';

/*
 * A wall laid by hand from corner to corner: lengths of wall between towers, a tower or a
 * gatehouse set into a wall that stands, a gatehouse set astride a road.
 */

const s = { mx: 244, my: 244 };
/** A point told in metres east and south of the world's cell (100, 200). */
const at = (mx: number, my: number): [number, number] => [100 + mx / s.mx, 200 + my / s.my];
const metres = (b: { x: number; y: number }): [number, number] => [(b.x - 100) * s.mx, (b.y - 200) * s.my];
const shape: BuildingShape = { ...kindOf('wall')!.shape, kind: 'wall', tone: 1 };
const open = (mx: number, my: number): WallAnchor => ({ x: at(mx, my)[0], y: at(mx, my)[1], joint: null, end: null });
const ids = () => {
  let n = 0;
  return () => `w${n++}`;
};
const tower = (mx: number, my: number, over: Partial<Building> = {}): Building => ({ id: 't', x: at(mx, my)[0], y: at(mx, my)[1], ...kindOf('tower')!.shape, kind: 'tower', ...over });
const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(metres(a)[0] - metres(b)[0], metres(a)[1] - metres(b)[1]);

describe('a length of wall between two points', () => {
  it('raises battered towers at the corners of a pakhsa wall', () => {
    const wall = { ...kindOf('wall-pakhsa')!.shape, kind: 'wall-pakhsa', tone: 2 };
    const corner = cornerTower(wall, open(4, 2), 't');
    expect(corner).toMatchObject({ kind: 'steppe-tower', cover: 'clay', tone: 2 });
    expect(isWallJoint(corner)).toBe(true);
  });

  it('runs from the one to the other, in pieces no longer than a building may be', () => {
    const run = wallBetween(open(0, 0), open(200, 0), s, shape, ids());
    expect(run.length).toBe(Math.ceil(200 / WALL_PIECE_M));
    for (const w of run) {
      expect(w.kind).toBe('wall');
      expect(w.w).toBeCloseTo(200 / run.length, 9);
      expect(w.rot).toBeCloseTo(0, 9);
      expect(w.tone).toBe(1);
    }
    // (end to end: the first begins at the one point, the last ends at the other)
    expect(metres({ x: wallEnds(run[0], s)[0][0], y: wallEnds(run[0], s)[0][1] })[0]).toBeCloseTo(0, 6);
    expect(metres({ x: wallEnds(run[2], s)[1][0], y: wallEnds(run[2], s)[1][1] })[0]).toBeCloseTo(200, 6);
  });

  it('stops short of its ends by what it is told, and is none where too little is left', () => {
    const [w] = wallBetween(open(0, 0), open(0, 60), s, shape, ids(), [3.5, 7]);
    expect(w.w).toBeCloseTo(49.5, 9);
    expect(w.rot).toBeCloseTo(Math.PI / 2, 9);
    expect(metres(w)[1]).toBeCloseTo(3.5 + 49.5 / 2, 6);
    expect(wallBetween(open(0, 0), open(0, 10), s, shape, ids(), [3.5, 3.5])).toEqual([]);
  });
});

describe('a wall laid from corner to corner', () => {
  it('has a tower at each corner on open ground, a square one and a round one in turn, and stands against them', () => {
    const newId = ids();
    const first = wallStep(open(0, 0), open(60, 0), s, shape, true, 0, newId)!;
    expect(first.made.map((b) => b.kind)).toEqual(['tower', 'wall', 'roundtower']);
    const [t0, w, t1] = first.made;
    // (the wall from the square tower's side, 3.5 m from its middle, to the round one's, 4 m from its middle)
    expect(w.w).toBeCloseTo(60 - 3.5 - 4, 6);
    expect(overlaps(w, t0, s, HAND_GAP_M)).toBe(false);
    expect(overlaps(w, t1, s, HAND_GAP_M)).toBe(false);
    // (the towers are of the wall's stone)
    expect(t0.cover).toBe(shape.cover);
    expect(t0.tone).toBe(1);
    // (on from the tower at the corner: no second tower there, and the next corner's is a square one again)
    expect(first.next.joint).toBe(t1);
    const second = wallStep(first.next, open(60, 50), s, shape, true, 1, newId)!;
    expect(second.made.map((b) => b.kind)).toEqual(['wall', 'tower']);
    expect(overlaps(second.made[0], t1, s, HAND_GAP_M)).toBe(false);
    // (closed on the first tower: a wall alone, standing against both)
    const third = wallStep(second.next, { x: t0.x, y: t0.y, joint: t0, end: null }, s, shape, true, 2, newId)!;
    expect(third.made.map((b) => b.kind)).toEqual(['wall']);
    expect(overlaps(third.made[0], t0, s, HAND_GAP_M)).toBe(false);
    expect(third.next.joint).toBe(t0);
  });

  it('may stand whatever way it leaves a corner: against a round tower from any side, and a square one turned any way', () => {
    // (as the owner found: a wall leaving a round tower askew of the way the last length came to it was refused,
    // the tower being asked of as the square about it)
    const flat = () => 100;
    for (let deg = 0; deg < 360; deg += 15) {
      const newId = ids();
      const first = wallStep(open(0, 0), open(60, 0), s, shape, true, 0, newId)!;
      const turn = (deg * Math.PI) / 180;
      // (from the round tower at the first corner, 50 m on, turned so many degrees from the way the wall came)
      const to = open(60 + 50 * Math.cos(turn), 50 * Math.sin(turn));
      // (straight back along the wall it came by: into that wall's tower)
      if (deg === 180) continue;
      const second = wallStep(first.next, to, s, shape, true, 1, newId)!;
      expect(second.made.map((b) => b.kind)).toEqual(['wall', 'tower']);
      for (const b of second.made) {
        const why = refusal(
          b,
          s,
          [...first.made, ...second.made.filter((o) => o !== b)],
          [],
          flat,
          undefined,
          HAND_GAP_M,
        );
        expect(why, `${b.kind} at ${deg} degrees`).toBeNull();
      }
      // (and from the square tower at the next corner on again, askew of it)
      const third = wallStep(second.next, open(60 + 50 * Math.cos(turn) + 40 * Math.cos(turn + 1), 50 * Math.sin(turn) + 40 * Math.sin(turn + 1)), s, shape, true, 2, newId)!;
      const [wall] = third.made;
      expect(refusal(wall, s, second.made, [], flat, undefined, HAND_GAP_M), `on from the square tower at ${deg} degrees`).toBeNull();
    }
    // (a wall run through a round tower is still refused, and a house by one is asked of as before)
    const round: Building = { ...tower(0, 0), ...kindOf('roundtower')!.shape, kind: 'roundtower' };
    const [through] = wallBetween(open(-20, 1), open(20, 1), s, shape, ids());
    expect(refusal(through, s, [round], [], flat, undefined, HAND_GAP_M)).toBe('overlap');
  });

  it('without towers runs corner into corner: each length half the wall’s breadth past the end of the last', () => {
    const newId = ids();
    const first = wallStep(open(0, 0), open(40, 0), s, shape, false, 0, newId)!;
    expect(first.made.map((b) => b.kind)).toEqual(['wall']);
    expect(first.next.end).toBe(first.made[0]);
    const second = wallStep(first.next, open(40, 30), s, shape, false, 1, newId)!;
    const [w] = second.made;
    // (it begins 1.3 m north of the corner, so the corner's outer angle is wall)
    expect(w.w).toBeCloseTo(30 + shape.d / 2, 6);
    expect(metres(w)[1] - w.w / 2).toBeCloseTo(-shape.d / 2, 6);
  });

  it('is none between two points too near each other', () => {
    expect(wallStep(open(0, 0), open(2, 1), s, shape, true, 0, ids())).toBeNull();
  });

  it('stands against a tower however the tower is turned, and against a gatehouse at its side', () => {
    // (a square tower turned an eighth: its corner 4.95 m from its middle towards the wall)
    expect(stopOf(tower(0, 0, { rot: Math.PI / 4 }), 0)).toBeCloseTo(7 * Math.SQRT1_2, 9);
    expect(stopOf(tower(0, 0), 0)).toBeCloseTo(3.5, 9);
    const gate: Building = { id: 'g', x: 0, y: 0, ...kindOf('gatehouse')!.shape, kind: 'gatehouse' };
    expect(stopOf(gate, 0)).toBeCloseTo(7, 9);
    expect(stopOf(gate, Math.PI / 2)).toBeCloseTo(3.5, 9);
    expect(stopOf({ ...tower(0, 0), ...kindOf('roundtower')!.shape, kind: 'roundtower' }, 1)).toBeCloseTo(4, 9);
  });
});

describe('where a wall is joined', () => {
  const t = tower(50, 0);
  const [w] = wallBetween(open(0, 20), open(40, 20), s, shape, ids());

  it('is a tower the pointer is on or near, before the end of a wall, before open ground', () => {
    expect(anchorAt(...at(53, 2), [t, w], s).joint).toBe(t);
    expect(metres(anchorAt(...at(53, 2), [t, w], s))).toEqual(metres(t));
    const end = anchorAt(...at(42, 23), [t, w], s);
    expect(end.end).toBe(w);
    expect(metres(end)[0]).toBeCloseTo(40, 6);
    expect(metres(end)[1]).toBeCloseTo(20, 6);
    const none = anchorAt(...at(20, 40), [t, w], s);
    expect(none.joint).toBeNull();
    expect(none.end).toBeNull();
    expect(metres(none)[0]).toBeCloseTo(20, 6);
    // (the middle of a wall is no end of it)
    expect(anchorAt(...at(20, 21), [t, w], s).end).toBeNull();
  });
});

describe('a tower or a gatehouse set into a wall', () => {
  const [w] = wallBetween(open(0, 0), open(60, 0), s, shape, ids());

  it('is drawn onto the wall’s line under the pointer, its ridge along the wall', () => {
    const got = ontoWall(tower(0, 0, { rot: 1 }), [w], s, ...at(22, 3))!;
    expect(metres(got)[0]).toBeCloseTo(22, 6);
    expect(metres(got)[1]).toBeCloseTo(0, 6);
    expect(got.rot).toBeCloseTo(0, 9);
    // (past the wall's end: at its end; away from any wall: not drawn)
    expect(metres(ontoWall(tower(0, 0), [w], s, ...at(62, 1))!)[0]).toBeCloseTo(60, 6);
    expect(ontoWall(tower(0, 0), [w], s, ...at(22, 9))).toBeNull();
  });

  it('parts the wall: a length either side of it, each standing against it', () => {
    const gate: Building = { id: 'g', x: at(25, 0)[0], y: at(25, 0)[1], ...kindOf('gatehouse')!.shape, kind: 'gatehouse' };
    const left = cutWall(w, gate, s, ids());
    expect(left.length).toBe(2);
    expect(left[0].w).toBeCloseTo(25 - 7, 6);
    expect(left[1].w).toBeCloseTo(60 - 25 - 7, 6);
    for (const piece of left) {
      expect(overlaps(piece, gate, s, HAND_GAP_M)).toBe(false);
      expect(piece.tone).toBe(1);
      expect(far(piece, gate)).toBeCloseTo(7 + piece.w / 2, 6);
    }
    // (at the wall's end: one length; taking the whole of a short wall: none)
    expect(cutWall(w, tower(60, 0), s, ids()).map((p) => p.w)).toEqual([expect.closeTo(56.5, 6)]);
    const [short] = wallBetween(open(0, 0), open(8, 0), s, shape, ids());
    expect(cutWall(short, tower(4, 0), s, ids())).toEqual([]);
  });
});

describe('a gatehouse set on a road', () => {
  const street: RoadLine = { id: 'r', pts: [at(0, 0), at(200, 0)], halfM: 3 };
  const gate: Building = { id: 'g', x: 0, y: 0, ...kindOf('gatehouse')!.shape, kind: 'gatehouse' };

  it('stands astride it: its middle on the road, its ridge across it', () => {
    const got = astrideRoad(gate, [street], s, ...at(80, 9))!;
    expect(metres(got)[0]).toBeCloseTo(80, 6);
    expect(metres(got)[1]).toBeCloseTo(0, 6);
    expect(Math.abs(Math.cos(got.rot))).toBeLessThan(1e-9);
    expect(astrideRoad(gate, [street], s, ...at(80, 30))).toBeNull();
  });
});

describe('walls of different materials', () => {
  it.each(WALL_KINDS)('keeps %s through corners, long runs, towers and gates', (kind) => {
    const line = { ...kindOf(kind)!.shape, kind };
    const nextId = ids();
    const run = wallStep(open(0, 0), open(180, 0), s, line, true, 0, nextId)!;
    expect(run.made.filter(isWallJoint)).toHaveLength(2);
    expect(run.made[0]).toEqual(cornerTower(line, open(0, 0), run.made[0].id));
    const more = wallStep(run.next, open(180, 60), s, line, true, 1, nextId)!;
    expect(more.made.filter(isWallJoint)).toHaveLength(1);
    const lengths = [...run.made, ...more.made].filter(isWall);
    expect(lengths.length).toBeGreaterThan(3);
    for (const b of lengths) expect(b.kind).toBe(kind);
    const middle = lengths[1];
    for (const gate of GATE_KINDS) {
      const on = ontoWall(tower(0, 0, { ...kindOf(gate)!.shape, kind: gate }), lengths, s, middle.x, middle.y)!;
      expect(on.rot).toBe(middle.rot);
      const left = cutWall(middle, on, s, nextId);
      expect(left.map((b) => b.kind)).toEqual([kind, kind]);
      expect(left[0].w + left[1].w + on.w).toBeCloseTo(middle.w, 6);
    }
  });
});
