import { describe, expect, it } from 'vitest';
import { keysOfLean } from './Stick3D';

describe('the stick of the 3D view', () => {
  it('stands still until it is leant', () => {
    expect(keysOfLean(0, 0)).toEqual([]);
    expect(keysOfLean(6, -6)).toEqual([]);
  });

  it('holds the key of the way it leans, two on a diagonal', () => {
    expect(keysOfLean(0, -25)).toEqual(['KeyW']);
    expect(keysOfLean(0, 25)).toEqual(['KeyS']);
    expect(keysOfLean(-25, 0)).toEqual(['KeyA']);
    expect(keysOfLean(25, 0)).toEqual(['KeyD']);
    expect(keysOfLean(18, -18)).toEqual(['KeyW', 'KeyD']);
  });

  it('goes faster when pushed to its edge', () => {
    expect(keysOfLean(0, -30)).not.toContain('ShiftLeft');
    expect(keysOfLean(0, -38)).toEqual(['KeyW', 'ShiftLeft']);
  });
});
