import { describe, expect, it } from 'vitest';
import { BUILDING_PACK } from '../model/buildings';
import { BUILDING_GROUPS, RECENT_KINDS, findKinds, groupOf, withRecent } from './buildingGroups';

describe('the pack of buildings as the Building tool shows it', () => {
  it('holds every kind of the pack, each once', () => {
    const shown = BUILDING_GROUPS.flatMap((g) => g.kinds);
    expect([...shown].sort()).toEqual(BUILDING_PACK.map((k) => k.id).sort());
    expect(new Set(shown).size).toBe(shown.length);
  });

  it('a kind is of the group that shows it, and a plain house of the first', () => {
    expect(BUILDING_GROUPS[groupOf('gatehouse')].kinds).toContain('wall');
    expect(BUILDING_GROUPS[groupOf('church')].kinds).toContain('chapel');
    expect(groupOf(undefined)).toBe(0);
    expect(groupOf('house')).toBe(0);
    expect(groupOf('no such kind')).toBe(0);
  });

  it('the kinds lately used: the last used first, each once, no more than are kept', () => {
    expect(withRecent([], 'wall')).toEqual(['wall']);
    expect(withRecent(['wall', 'tower'], 'church')).toEqual(['church', 'wall', 'tower']);
    expect(withRecent(['wall', 'tower', 'church'], 'tower')).toEqual(['tower', 'wall', 'church']);
    const full = ['a', 'b', 'c', 'd'].slice(0, RECENT_KINDS);
    expect(withRecent(full, 'e')).toEqual(['e', 'a', 'b', 'c']);
  });

  it('kinds are found by the words of their names, in any case, in the pack’s order; an empty search finds none', () => {
    const names: Record<string, string> = { house: 'House', townhouse: 'Town house', 'townhouse-shop': 'Town house with a shop', tower: 'Tower', roundtower: 'Round tower', watchtower: 'Watchtower', towerhouse: 'Tower house' };
    const nameOf = (kind: string) => names[kind] ?? kind;
    expect(findKinds('', nameOf)).toEqual([]);
    expect(findKinds('   ', nameOf)).toEqual([]);
    expect(findKinds('round', nameOf)).toEqual(['roundtower']);
    expect(findKinds('TOWN shop', nameOf)).toEqual(['townhouse-shop']);
    expect(findKinds('tower', nameOf)).toEqual(['tower', 'roundtower', 'watchtower', 'towerhouse']);
    expect(findKinds('zzz', nameOf)).toEqual([]);
  });
});
