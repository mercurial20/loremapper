import { afterEach, describe, expect, it } from 'vitest';
import { isWall, isWallJoint, kindOf, type Building } from '../../model/buildings';
import { changeOf } from '../../model/drawn/changes';
import { emptyDrawn, PLAIN_WISH, type DrawnDoc, type DrawnPlace } from '../../model/drawn/types';
import { useHoliday } from '../../store/holiday';
import { asLit } from './asLit';

const stand = (kind: string, id: string, x: number, y = 0): Building => ({ id, x, y, ...kindOf(kind)!.shape, kind });
const town = (id: string, x: number): DrawnPlace => ({
  ...PLAIN_WISH, id, name: id, x: x - 100, y: -100, w: 200, h: 200, settled: [], plots: [],
  buildings: [stand('tower', 't1', x - 40), { ...stand('wall', 'w1', x - 20), w: 36 }, stand('tower', 't2', x), { ...stand('wall', 'w2', x + 20), w: 36 }, stand('tower', 't3', x + 40), stand('cottage', 'c', x, 30)],
});
const map = (): DrawnDoc => ({ ...emptyDrawn('m', 9000, 4000, 'land'), places: { a: town('a', 500), b: town('b', 5000), c: { ...town('c', 8000), buildings: [stand('cottage', 'c', 8000)] } } });
const lights = (season: boolean, off = false) => useHoliday.setState({ season, off });

afterEach(() => lights(false));

describe('a drawn map while the New Year lights are up', () => {
  it('is shown with its walls dressed, and is not changed itself', () => {
    const doc = map();
    const kept = structuredClone(doc);
    lights(true);
    const lit = asLit(doc);
    for (const id of ['a', 'b']) for (const b of lit.places[id].buildings) expect(!!b.dress, id + b.id).toBe(isWall(b) || isWallJoint(b));
    expect(lit.places.c).toBe(doc.places.c);
    expect(doc).toEqual(kept);
    expect(asLit(doc)).toBe(lit);
  });

  it('is shown as it is with the lights turned off, out of season, and where there is no wall', () => {
    const doc = map();
    lights(true, true);
    expect(asLit(doc)).toBe(doc);
    lights(false);
    expect(asLit(doc)).toBe(doc);
    lights(true);
    const bare = { ...doc, places: { c: doc.places.c } };
    expect(asLit(bare)).toBe(bare);
  });

  it('is painted anew only where it was changed', () => {
    const doc = map();
    lights(true);
    const lit = asLit(doc);
    // (a map with another name has the same settlements: there is nothing to paint)
    expect(asLit({ ...doc, name: 'n' }).places).toBe(lit.places);
    const a = doc.places.a;
    const now = asLit({ ...doc, places: { ...doc.places, a: { ...a, buildings: a.buildings.map((b) => (b.id === 'c' ? { ...b, tone: 2 } : b)) } } });
    const { patch, boxes, all } = changeOf(lit, now);
    expect(all).toBe(false);
    expect(patch.built?.a.buildings.set.map((b) => b.id)).toEqual(['c']);
    expect(patch.places?.set ?? {}).toEqual({});
    expect(boxes.every((b) => b.x1 < 1000)).toBe(true);
  });
});
