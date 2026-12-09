import { describe, expect, it } from 'vitest';
import { flatMap } from '../../core/planet';
import { nearestOnCurve, riverCurve } from '../../model/rivers';
import type { Vec2 } from '../../model/types';
import { TerrainModel } from '../../terrain/TerrainModel';
import { layRivers, omegaFor } from './riverCourses';

/** Land falling gently to a sea in the east (x > 900): `fall` metres a cell. */
function plain(fall: number) {
  const model = new TerrainModel({ ...flatMap(100, 100, 'standard'), seaLevel: 0 });
  for (let y = 0; y < 1024; y++)
    for (let x = 0; x < 1024; x++) model.height.ensureTile((x / 256) | 0, (y / 256) | 0)[(y % 256) * 256 + (x % 256)] = x > 900 ? -20 : 2 + (900 - x) * fall;
  return model;
}

const length = (pts: Vec2[]) => {
  const c = riverCurve(pts);
  let L = 0;
  for (let i = 1; i < c.length; i++) L += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]);
  return L;
};

const straight = (x0: number, x1: number, y: number): Vec2[] => Array.from({ length: 1 + (x1 - x0) / 5 }, (_, i) => [x0 + 5 * i, y] as Vec2);

describe('generated rivers laid on the land', () => {
  it('winds a lowland river as Earth\'s winds, a steep one hardly, and keeps both to their valleys', () => {
    // 0.05 m a 100 m cell: 0.5 m a km, a lowland river
    const low = layRivers(plain(0.05), [{ points: straight(300, 905, 500), width: 0.3 }], 1)[0];
    const sLow = length(low.points) / 605;
    expect(sLow).toBeGreaterThan(1.3);
    expect(sLow).toBeLessThan(2.2);
    // 3 m a cell: 3 %, a mountain stream
    const steep = layRivers(plain(3), [{ points: straight(300, 905, 500), width: 0.3 }], 1)[0];
    expect(length(steep.points) / 605).toBeLessThan(1.12);
    // its loops stay near its valley's line (a few loop lengths at most), and end at its source and mouth
    expect(Math.max(...low.points.map((p) => Math.abs(p[1] - 500)))).toBeLessThan(8);
    expect(low.points[0]).toEqual([300, 500]);
  });

  it('ends a river in the sea at its mouth, and a tributary on the very line of the river it joins', () => {
    const model = plain(0.05);
    const main = straight(300, 905, 500);
    const tributary: Vec2[] = Array.from({ length: 41 }, (_, i) => [600, 300 + 5 * i] as Vec2);
    const laid = layRivers(model, [{ points: tributary, width: 0.1 }, { points: main, width: 0.3 }], 3);
    expect(laid[1].outlet?.kind).toBe('water');
    expect(laid[0].into).toBe(1);
    expect(laid[0].outlet?.kind).toBe('path');
    const end = laid[0].points[laid[0].points.length - 1];
    expect(nearestOnCurve(riverCurve(laid[1].points), end).d).toBeLessThan(0.05);
  });

  it('swings a sine-generated curve as far as its sinuosity asks', () => {
    expect(omegaFor(1)).toBe(0);
    // 1/J0(ω): 1.307 at ω = 1 (J0(1) = 0.7652), 2 at ω = 1.52 or so
    expect(omegaFor(1 / 0.7652)).toBeCloseTo(1, 2);
    expect(omegaFor(2)).toBeGreaterThan(1.4);
    expect(omegaFor(2)).toBeLessThan(1.6);
  });
});
