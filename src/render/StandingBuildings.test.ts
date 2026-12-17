import { describe, expect, it } from 'vitest';
import type { Building } from '../model/buildings';
import { frontM } from './buildingView';
import { standingPlan } from './StandingBuildings';

const house = (id: string, shape: Partial<Building> = {}): Building => ({
  id, x: 20, y: 40, w: 10, d: 6, rot: 0, storeys: 2, roof: 'gable', cover: 'tile', ...shape,
});

describe('standing buildings on a world map', () => {
  it('sorts at the same part of the ground plan as a drawn map, regardless of height', () => {
    const back = house('tower', { storeys: 8, rot: Math.PI / 2 });
    const front = house('house', { y: 41, storeys: 1 });
    const [a, b] = standingPlan('city', [back, front], () => ({ mx: 1, my: 2 }));
    expect(frontM(back)).toBeCloseTo(2.5);
    expect(a.front).toBeCloseTo(41.25);
    expect(a.front).toBeLessThan(b.front);
    expect(a.box.y0).toBeLessThan(back.y - 8 * 3 / 2);
    expect(a.b).toBe(back);
  });

  it('extends a wall to its tower in metres without moving or replacing the editable wall', () => {
    const wall = house('w', { kind: 'wall', w: 10, d: 2 });
    const tower = house('t', { kind: 'tower', x: wall.x + 4.5, w: 6 });
    const [f] = standingPlan('city', [wall, tower], () => ({ mx: 2, my: 4 }));
    expect(f.drawn.w).toBeGreaterThan(wall.w);
    expect(f.drawn.x - f.drawn.w / 4).toBeCloseTo(wall.x - wall.w / 4);
    expect(f.drawn.x + f.drawn.w / 4).toBeGreaterThan(tower.x - tower.w / 4);
    expect(f.b).toBe(wall);
    expect(wall.w).toBe(10);
    expect(wall.x).toBe(20);
  });

  it('uses the scale at each building on the globe, with the same vertical projection', () => {
    const [a, b] = standingPlan('port', [house('a'), house('b', { y: 90 })], (y) => ({ mx: y === 40 ? 2 : 1, my: 4 }));
    expect(b.box.x1 - b.box.x0).toBeCloseTo(2 * (a.box.x1 - a.box.x0));
    expect(a.front - a.b.y).toBeCloseTo(b.front - b.b.y);
  });
});
