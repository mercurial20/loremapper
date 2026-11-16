import { expect, it } from 'vitest';
import { Geo } from '../core/geo';
import { defaultPlanet, flatMap } from '../core/planet';
import type { Vec2 } from '../model/types';
import { sourceOxbows } from './oxbows';
import { RiverSegments } from './riverSegments';

const geo = new Geo(flatMap(100, 100));
const loop = (dx = 0): Vec2[] => Array.from({ length: 81 }, (_, i) => {
  const a = Math.PI * (-0.4 + 1.8 * i / 80);
  return [10 + dx + 3 * Math.cos(a), 3 + 3 * Math.sin(a)];
});
const channel: Vec2[] = [[0, 0], [20, 0]];

it('keeps one whole horseshoe from nearby generations, not a comb of parallel scraps', () => {
  const bows = [0, 0.1, 0.2].map((dx) => ({ points: loop(dx), along: 10 }));
  const kept = sourceOxbows(bows, channel, () => 0.3, geo);
  expect(kept).toHaveLength(1);
  expect(Math.max(...kept[0].points.map((p) => p[1]))).toBeGreaterThan(5.5);
});

it('discards a reclaimed loop whole instead of keeping the fragments on either side', () => {
  expect(sourceOxbows([{ points: loop(), along: 10 }], [[0, 3], [20, 3]], () => 0.3, geo)).toEqual([]);
});

it('keeps distinct abandoned bends along the river', () => {
  expect(sourceOxbows([0, 12].map((dx) => ({ points: loop(dx), along: 10 + dx })), [[0, 0], [35, 0]], () => 0.3, geo)).toHaveLength(2);
});

it('checks clearance to segments and across the planet seam, not just to their endpoints', () => {
  const planet = new Geo(defaultPlanet()), index = new RiverSegments<null>(planet);
  index.add([planet.W - 4, 100], [planet.W + 4, 100], null);
  expect(index.near([0, 100.1], 0.3)).toBe(true);
  expect(index.near([0, 101], 0.3)).toBe(false);
});
