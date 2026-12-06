import { describe, expect, it } from 'vitest';
import { BUILDING_PACK } from '../model/buildings';
import { BUILDING_GROUPS } from './buildingGroups';

describe('the pack of buildings as the Building tool shows it', () => {
  it('holds every kind of the pack, each once', () => {
    const shown = BUILDING_GROUPS.flatMap((g) => g.kinds);
    expect([...shown].sort()).toEqual(BUILDING_PACK.map((k) => k.id).sort());
    expect(new Set(shown).size).toBe(shown.length);
  });
});
