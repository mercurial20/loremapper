import { expect, it } from 'vitest';
import { Geo } from '../core/geo';
import { flatMap } from '../core/planet';
import type { PathFeature, Vec2 } from '../model/types';
import { riverMetrics } from './riverMetrics';

it.each([0, 100])('measures eleven-width bends in a valley with radius %i', (radius) => {
  const points: Vec2[] = Array.from({ length: 2201 }, (_, i) => {
    const s = i / 10, across = Math.sin(2 * Math.PI * s / 11);
    return radius ? [(radius + across) * Math.cos(s / radius), (radius + across) * Math.sin(s / radius)] : [s, across];
  });
  const p: PathFeature = { id: 'river', kind: 'river', points, width: 1, name: '', color: '#4f86ad', style: 'solid', taper: false, hidden: false, locked: false };
  const metrics = riverMetrics(p, new Geo(flatMap(1000, 1000)));
  expect(metrics.wavelength).toBeGreaterThan(10.5);
  expect(metrics.wavelength).toBeLessThan(11.5);
});
