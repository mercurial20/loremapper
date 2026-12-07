import { describe, expect, it } from 'vitest';
import { runOf } from './buildingRules';
import { layFurlongs, type Furlong } from './furlongs';

/** A furlong's corners, metres. */
const corners = (f: Furlong): [number, number][] => {
  const cs = Math.cos(f.rot);
  const sn = Math.sin(f.rot);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [f.u + (a * f.alongM * cs - b * f.acrossM * sn) / 2, f.v + (a * f.alongM * sn + b * f.acrossM * cs) / 2]);
};
/** Whether a point lies within a furlong. */
const holds = (f: Furlong, u: number, v: number): boolean => {
  const cs = Math.cos(f.rot);
  const sn = Math.sin(f.rot);
  return Math.abs((u - f.u) * cs + (v - f.v) * sn) < f.alongM / 2 && Math.abs(-(u - f.u) * sn + (v - f.v) * cs) < f.acrossM / 2;
};

describe('how ploughland is parted', () => {
  it('a village’s fields: several great fields, furlongs of differing length and breadth, strips broad here and narrow there', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const { furlongs, fieldAt } = layFurlongs(700, 0.3, runOf(seed));
      const near = furlongs.filter((f) => Math.hypot(f.u, f.v) < 700);
      expect(near.length).toBeGreaterThan(20);
      expect(new Set(near.map((f) => f.field)).size).toBe(3);
      const sides = near.flatMap((f) => [f.alongM, f.acrossM]);
      expect(Math.min(...sides)).toBeGreaterThan(45);
      expect(Math.max(...sides)).toBeLessThanOrEqual(320);
      // (not a chequerboard: the lengths are spread over a hundred metres and more, and no one length is that of most)
      const lengths = near.map((f) => Math.round(f.alongM / 20));
      expect(Math.max(...near.map((f) => f.alongM)) - Math.min(...near.map((f) => f.alongM))).toBeGreaterThan(100);
      const most = Math.max(...[...new Set(lengths)].map((l) => lengths.filter((x) => x === l).length));
      expect(most).toBeLessThan(near.length * 0.4);
      const breadths = near.map((f) => f.acrossM / f.strips);
      expect(Math.min(...breadths)).toBeGreaterThan(9);
      expect(Math.max(...breadths)).toBeLessThanOrEqual(30);
      expect(Math.max(...breadths) - Math.min(...breadths)).toBeGreaterThan(8);
      // (the furlongs of one great field lie side by side, none on another; and each has ground in its own great field)
      for (const f of near) {
        expect(near.some((g) => g !== f && g.field === f.field && corners(g).some(([u, v]) => holds(f, u, v)))).toBe(false);
        expect([[0, 0], ...corners(f).map(([u, v]) => [u - f.u, v - f.v])].some(([du, dv]) => fieldAt(f.u + du, f.v + dv) === f.field)).toBe(true);
      }
    }
  });

  it('a farm’s holding and a drawn field are one great field, laid the way they are turned', () => {
    const farm = layFurlongs(230, 0.5, runOf('farm'));
    expect(new Set(farm.furlongs.map((f) => f.field)).size).toBe(1);
    expect(farm.furlongs.every((f) => Math.abs(Math.sin(2 * (f.rot - 0.5))) < 1e-9)).toBe(true);
    expect(new Set(layFurlongs(900, 0, runOf('drawn'), true).furlongs.map((f) => f.field)).size).toBe(1);
  });

  it('is the same for the same chances', () => {
    expect(layFurlongs(700, 0.3, runOf('a')).furlongs).toEqual(layFurlongs(700, 0.3, runOf('a')).furlongs);
    expect(layFurlongs(700, 0.3, runOf('a')).furlongs).not.toEqual(layFurlongs(700, 0.3, runOf('b')).furlongs);
  });
});
