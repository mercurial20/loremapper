import { describe, expect, it } from 'vitest';
import { withBuildings, type Building } from './buildings';
import { chiefOf, namesOf, settlementsOf, settlementSize, withName } from './settlements';
import type { DetailArea } from './types';

const s = { mx: 250, my: 250 };
const house = (id: string, xM: number, yM: number, over: Partial<Building> = {}): Building => ({ id, x: 100 + xM / s.mx, y: 100 + yM / s.my, w: 9, d: 6, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch', ...over });
const place = (id: string, name: string, bs: Building[]): DetailArea => withBuildings({ id, name, kind: 'village', x: 96, y: 96, w: 8, h: 8, cells: 2048, lattice: 256, createdAt: 0 } as DetailArea, Object.fromEntries(bs.map((b) => [b.id, b])));

describe('the settlements of a map', () => {
  it('are the groups of buildings standing together: a village and a hut apart from it are two', () => {
    const village = Array.from({ length: 20 }, (_, i) => house(`h${i}`, (i % 5) * 60, Math.floor(i / 5) * 60));
    const church = house('church', 120, 90, { w: 24, d: 9, kind: 'church' });
    const hut = house('hut', 1500, 1500);
    const found = settlementsOf({ a: place('a', 'Oakham', [...village, church, hut]) }, () => s);
    expect(found.length).toBe(2);
    expect(found[0]).toMatchObject({ id: 'a', name: 'Oakham', size: 'village', count: 21 });
    // (its mark stands at its church)
    expect(found[0].chief.id).toBe('church');
    expect(found[0].x).toBe(church.x);
    expect(found[0].reachM).toBeGreaterThan(100);
    expect(found[1]).toMatchObject({ id: 'a#1', name: '', size: 'building', count: 1 });
    // (each knows its buildings: so a settlement can be taken away or built anew whole)
    expect(found[0].members.length).toBe(21);
    expect(found[0].members).toContain('church');
    expect(found[1].members).toEqual(['hut']);
  });

  it('do not count the fences about its houses, which are its own all the same', () => {
    const found = settlementsOf({ a: place('a', 'Oakham', [house('h', 0, 0), house('f1', 20, 0, { kind: 'fence-rail', w: 40 }), house('far', 1500, 1500, { kind: 'fence-hedge' })]) }, () => s);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ count: 1, size: 'building', members: ['h', 'f1'] });
    expect(found[0].chief.id).toBe('h');
  });

  it('count a lodge out in the forest with the village it belongs to, not as a settlement of its own', () => {
    const village = Array.from({ length: 20 }, (_, i) => house(`h${i}`, (i % 5) * 60, Math.floor(i / 5) * 60));
    const lodge = house('lodge', 620, 300, { kind: 'lodge' });
    const kiln = house('kiln', -500, -300, { kind: 'kiln' });
    const found = settlementsOf({ a: place('a', 'Oakham', [...village, lodge, kiln]) }, () => s);
    expect(found.length).toBe(1);
    expect(found[0].count).toBe(22);
    // (a house so far off is a settlement of its own; a lodge with no village near is too)
    expect(settlementsOf({ a: place('a', 'Oakham', [...village, house('far', 620, 300)]) }, () => s).length).toBe(2);
    expect(settlementsOf({ a: place('a', 'Lodge', [lodge]) }, () => s).length).toBe(1);
  });

  it('bear names: the largest of a place the place\u2019s, another a name of its own where it was given one', () => {
    const village = Array.from({ length: 20 }, (_, i) => house(`h${i}`, (i % 5) * 60, Math.floor(i / 5) * 60));
    const other = Array.from({ length: 8 }, (_, i) => house(`o${i}`, 1500 + (i % 4) * 50, 1500 + Math.floor(i / 4) * 50));
    const church = house('kirk', 1560, 1530, { w: 20, d: 9, kind: 'church' });
    const a = place('a', 'Oakham', [...village, ...other, church]);
    expect(settlementsOf({ a }, () => s).map((v) => v.name)).toEqual(['Oakham', '']);
    const named = withName(a, 'kirk', 'Elmstow');
    expect(namesOf(named)).toEqual({ kirk: 'Elmstow' });
    expect(settlementsOf({ a: named }, () => s).map((v) => v.name)).toEqual(['Oakham', 'Elmstow']);
    expect(chiefOf([...other, church])!.id).toBe('kirk');
    // (the name taken away again)
    expect(settlementsOf({ a: withName(named, 'kirk', '') }, () => s).map((v) => v.name)).toEqual(['Oakham', '']);
  });

  it('are none where a place holds no building, and sized by their buildings', () => {
    expect(settlementsOf({ a: place('a', 'Empty', []) }, () => s)).toEqual([]);
    expect([1, 2, 3, 11, 12, 149, 150].map(settlementSize)).toEqual(['building', 'building', 'hamlet', 'hamlet', 'village', 'village', 'town']);
  });
});
