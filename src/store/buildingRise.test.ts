import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildingRiseOf, keepBuildingRise, useDrawProbes } from './viewInfo';

describe('the local building view', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('defaults every map to half depth and remembers an explicit overhead view', () => {
    const settings = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => settings.get(key) ?? null,
      setItem: (key: string, value: string) => settings.set(key, value),
      removeItem: (key: string) => settings.delete(key),
    });
    expect(useDrawProbes.getInitialState().buildingRise).toBe(0.5);
    expect(buildingRiseOf('old')).toBe(0.5);
    expect(buildingRiseOf('new')).toBe(0.5);
    keepBuildingRise('old', 0);
    keepBuildingRise('new', 1);
    expect(buildingRiseOf('old')).toBe(0);
    expect(buildingRiseOf('new')).toBe(1);
    keepBuildingRise('old', 0.5);
    keepBuildingRise('new', null);
    expect(buildingRiseOf('old')).toBe(0.5);
    expect(settings.size).toBe(0);
  });

  it('ignores invalid saved values', () => {
    for (const value of ['', ' ', 'NaN', '-1', '1.5']) {
      vi.stubGlobal('localStorage', { getItem: () => value });
      expect(buildingRiseOf('a')).toBe(0.5);
    }
  });

  it('respects blocked browser storage', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error(); }, setItem: () => { throw new Error(); } });
    expect(() => keepBuildingRise('a', 0)).not.toThrow();
    expect(buildingRiseOf('a')).toBe(0.5);
  });
});
