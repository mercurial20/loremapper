import { describe, expect, it } from 'vitest';
import { eavesM, fitShape, kindOf, retyped, type Building, type BuildingShape } from './buildings';
import { refusal } from './buildingRules';
import { fenceAnchor } from './fences';
import type { Plot } from './plots';
import { astrideRoad, cutWall, ontoWall, partedBy, sameAnchor, wallStep, type WallAnchor } from './walls';

const s = { mx: 10, my: 10 };
const shape: BuildingShape = { ...kindOf('fence-rail')!.shape, kind: 'fence-rail' };
const open = (x: number, y: number): WallAnchor => ({ x, y, joint: null, end: null });
let n = 0;
const newId = () => `f${n++}`;
const house: Building = { id: 'h', x: 0, y: 0, w: 10, d: 6, rot: 0, storeys: 1, roof: 'gable', cover: 'tile' };
const at = (x: number, y: number, what: { b?: Building[]; p?: Plot[] }, snap = true) => fenceAnchor(x, y, what.b ?? [], what.p ?? [], s, 2, snap);

describe('a fence laid from corner to corner', () => {
  it('is of its own kind, has no towers, and closes where it began', () => {
    const corners = [open(0, 0), open(2, 0), open(2, 2), open(0, 2)];
    let from = corners[0];
    const made: Building[] = [];
    for (const to of corners.slice(1)) {
      const got = wallStep(from, to, s, shape, true, 0, newId)!;
      made.push(...got.made);
      from = got.next;
    }
    expect(made.map((b) => b.kind)).toEqual(['fence-rail', 'fence-rail', 'fence-rail']);
    const back = at(0.05, -0.05, { b: made }, false);
    expect(back.end?.id).toBe(made[0].id);
    expect(sameAnchor(back, corners[0], s)).toBe(true);
  });
  it('may be short, and no thicker than its kind is', () => {
    expect(wallStep(open(0, 0), open(0.1, 0), s, shape, false, 0, newId)!.made[0].w).toBeCloseTo(1);
    expect(wallStep(open(0, 0), open(0.1, 0), s, { ...shape, kind: 'wall' }, false, 0, newId)).toBeNull();
    expect(fitShape({ ...shape, w: 1.2, d: 9 })).toMatchObject({ w: 1.2, d: 0.3 });
    expect(eavesM(shape)).toBeLessThan(1.5);
  });
  it('takes hold of a house’s corner, else of its side, and of neither when that is not asked', () => {
    expect(at(0.6, 0.4, { b: [house] })).toMatchObject({ x: 0.5, y: 0.3 });
    const side = at(0.1, 0.38, { b: [house] });
    expect([side.x, side.y]).toEqual([expect.closeTo(0.1), expect.closeTo(0.3)]);
    expect(at(0.6, 0.4, { b: [house] }, false)).toEqual(open(0.6, 0.4));
    expect(at(3, 3, { b: [house] })).toEqual(open(3, 3));
  });
  it('takes hold of a yard’s corner', () => {
    expect(at(1.1, 1.1, { p: [{ id: 'y', x: 0, y: 0, w: 20, d: 20, rot: 0, use: 'yard' }] })).toMatchObject({ x: 1, y: 1 });
  });
});

describe('where a fence may stand', () => {
  const [fence] = wallStep(open(-2, 0), open(2, 0), s, shape, false, 0, newId)!.made;
  const why = (b: Building, o: { others?: Building[]; road?: number; wet?: (x: number, y: number) => boolean; gap?: number; slope?: number } = {}) =>
    refusal(b, s, o.others ?? [], o.road === undefined ? [] : [{ id: 'r', pts: [[-9, o.road], [9, o.road]], halfM: 2 }], (_x, y) => y * (o.slope ?? 0), o.wet, o.gap ?? -0.02);
  it('by a house and on any slope, and a house set by hand is not refused for it', () => {
    expect(why(fence, { others: [house], slope: 100 })).toBeNull();
    expect(why(house, { others: [fence] })).toBeNull();
    // (a settlement that is laid out does not build over it)
    expect(why(house, { others: [fence], gap: 1 })).toBe('overlap');
  });
  it('along a road’s edge and not across it', () => {
    expect(why(fence, { road: 0.2 })).toBeNull();
    expect(why({ ...fence, rot: Math.PI / 2 }, { road: 0.2 })).toBe('road');
  });
  it('not through a stream, however narrow', () => {
    expect(why(fence, { wet: (x) => Math.abs(x - 0.77) < 0.16 })).toBe('water');
  });
});

describe('a gate', () => {
  const gate: Building = { id: 'g', x: 0, y: 0, ...kindOf('fence-gate')!.shape, kind: 'fence-gate' };
  const run = () => wallStep(open(0, 0), open(2, 0), s, shape, false, 0, newId)!.made[0];
  it('cuts the two leaves of a cart gate into iron railings', () => {
    const iron = { ...run(), kind: 'fence-iron' };
    const cart = { ...gate, ...kindOf('fence-cart')!.shape, kind: 'fence-cart' };
    const on = ontoWall(cart, [iron], s, iron.x, iron.y)!;
    expect(partedBy(on, [iron], s)).toEqual([iron]);
    const parts = cutWall(iron, on, s, newId);
    expect(parts.map((part) => part.kind)).toEqual(['fence-iron', 'fence-iron']);
    expect(parts[0].w + parts[1].w).toBeCloseTo(iron.w - cart.w);
  });

  it('is set into a fence, which is parted about it and can be gone on with from its posts', () => {
    const fence = run();
    const side = { ...run(), id: 'side', x: 2, y: 1, rot: Math.PI / 2 };
    // (by the very corner: the whole of it is in the fence, and the fence round the corner is left)
    const on = ontoWall(gate, [fence, side], s, 1.98, 0.01, 2)!;
    expect(on.x).toBeCloseTo(1.85);
    expect(partedBy(on, [fence, side], s)).toEqual([fence]);
    const left = cutWall(fence, on, s, newId);
    expect(left.map((b) => b.w)).toEqual([expect.closeTo(17)]);
    expect(at(1.68, 0.02, { b: [on] }, false).end?.id).toBe('g');
    expect(ontoWall(gate, [{ ...fence, kind: 'wall' }], s, 1, 0)).toBeNull();
  });
  it('stands astride a road, as wide as it, and is not refused there', () => {
    const roads = [{ id: 'r', pts: [[-9, 0], [9, 0]] as [number, number][], halfM: 2.5 }];
    const on = astrideRoad(gate, roads, s, 1, 0.1)!;
    expect(on).toMatchObject({ x: 1, y: 0, w: 5.4 });
    expect(refusal(on, s, [], roads, () => 0)).toBeNull();
  });
});

describe('a building made another kind', () => {
  it('a length of fence stays as long as it is', () => {
    const to = retyped({ ...shape, w: 31, rot: 1 }, 'fence-hedge')!;
    expect(to).not.toHaveProperty('w');
    expect(to).toMatchObject({ kind: 'fence-hedge', rot: 1 });
    expect(retyped(house, 'barn')!.w).toBe(kindOf('barn')!.shape.w);
  });
});
