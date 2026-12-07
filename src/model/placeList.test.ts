import { describe, expect, it } from 'vitest';
import { PLACE_PORTION, listPlaces, placeKinds, shownCount } from './placeList';
import type { AreaKind, DetailArea } from './types';

const place = (name: string, kind: AreaKind = 'relief', createdAt = 0): DetailArea => ({ id: `${name}-${createdAt}`, name, kind, x: 0, y: 0, w: 1, h: 1, cells: 64, createdAt });
const map = (list: DetailArea[]) => Object.fromEntries(list.map((a) => [a.id, a]));
const names = (list: DetailArea[]) => list.map((a) => a.name);

describe('the list of places', () => {
  const areas = map([place('Place 10'), place('place 2', 'village'), place('Arden', 'city'), place('White Ford', 'village'), place('Вороний замок', 'castle'), place('белый брод', 'village')]);

  it('is in the order of the names: by the alphabet whatever the case, numbers by their value', () => {
    expect(names(listPlaces(areas, { query: '', kind: null }))).toEqual(['Arden', 'place 2', 'Place 10', 'White Ford', 'белый брод', 'Вороний замок']);
  });

  it('places of one name: the older first', () => {
    const twins = map([place('Mill', 'farm', 2), place('Mill', 'farm', 1)]);
    expect(listPlaces(twins, { query: '', kind: null }).map((a) => a.createdAt)).toEqual([1, 2]);
  });

  it('is narrowed by the words of a search, each of which the name must have, in any case and any order', () => {
    expect(names(listPlaces(areas, { query: 'ford', kind: null }))).toEqual(['White Ford']);
    expect(names(listPlaces(areas, { query: '  FORD  white ', kind: null }))).toEqual(['White Ford']);
    expect(names(listPlaces(areas, { query: 'БРОД', kind: null }))).toEqual(['белый брод']);
    expect(listPlaces(areas, { query: 'ford castle', kind: null })).toEqual([]);
  });

  it('is narrowed by a kind, and by a kind and a search together', () => {
    expect(names(listPlaces(areas, { query: '', kind: 'village' }))).toEqual(['place 2', 'White Ford', 'белый брод']);
    expect(names(listPlaces(areas, { query: 'place', kind: 'village' }))).toEqual(['place 2']);
  });

  it('the kinds are told with how many places each has, and a kind with none is not told', () => {
    const kinds = placeKinds(areas);
    expect(Object.fromEntries(kinds)).toEqual({ relief: 1, village: 3, city: 1, castle: 1 });
    expect(kinds.has('fort')).toBe(false);
  });
});

describe('how many places are shown', () => {
  const many = Array.from({ length: 701 }, (_, i) => place(`Village ${i + 1}`, 'village', i));

  it('a portion at first, a portion more each time, and never more than there are', () => {
    expect(shownCount(many, 1, null)).toBe(PLACE_PORTION);
    expect(shownCount(many, 3, null)).toBe(3 * PLACE_PORTION);
    expect(shownCount(many, 99, null)).toBe(701);
    expect(shownCount(many.slice(0, 7), 1, null)).toBe(7);
  });

  it('the picked place is in sight: the list is shown as far as the portion it lies in', () => {
    expect(shownCount(many, 1, many[10].id)).toBe(PLACE_PORTION);
    expect(shownCount(many, 1, many[120].id)).toBe(3 * PLACE_PORTION);
    expect(shownCount(many, 1, many[700].id)).toBe(701);
    // (a picked place that the filter leaves out asks for nothing)
    expect(shownCount(many.slice(0, 200), 1, many[650].id)).toBe(PLACE_PORTION);
  });
});
