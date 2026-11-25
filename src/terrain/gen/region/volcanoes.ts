import { clamp } from '../../../core/math';
import type { Belts } from './belts';
import type { Rifts } from './rifts';
import type { Setting } from './setting';

/**
 * Volcanoes on islands: an island without a range has its mountain in a volcano or two (Tenerife,
 * Etna, Hawaii's), the islands of an archipelago each their own cone. Added to the rifts' cones.
 */
export function islandVolcanoes(setting: Setting, rifts: Rifts, belts: Belts): void {
  const { o, w, N, fk, rnd, xKm, yKm, mountains } = setting;
  const { cones, land } = rifts;
  const { ranges, coastKm } = belts;
  if (o.layout === 'isle' || o.layout === 'archipelago') {
    const many = o.layout === 'archipelago';
    const want = many ? 6 + Math.floor(7 * rnd()) : ranges.length ? (rnd() < 0.4 ? 1 : 0) : 1 + (rnd() < 0.5 ? 1 : 0);
    const placed: { x: number; y: number }[] = [];
    for (let v = 0; v < want; v++) {
      // of some land cells tried, the one farthest from the coast (and from cones already there)
      let bestK = -1;
      let bestS = 0;
      for (let tries = 0; tries < 400; tries++) {
        const k = Math.floor(rnd() * N);
        if (!land[k]) continue;
        const x = xKm(k % w);
        const y = yKm((k / w) | 0);
        let sc = coastKm[k] * (0.6 + 0.4 * rnd());
        for (const q of placed) sc = Math.min(sc, Math.hypot(q.x - x, q.y - y) / 2.5);
        if (sc > bestS) {
          bestS = sc;
          bestK = k;
        }
      }
      if (bestK < 0 || coastKm[bestK] < 3) break;
      const x = xKm(bestK % w);
      const y = yKm((bestK / w) | 0);
      placed.push({ x, y });
      const r = clamp(coastKm[bestK] * 0.55, 3, many ? 0.02 * fk : 0.05 * fk) * (0.7 + 0.3 * rnd());
      cones.push({ x, y, r, hM: (many ? 600 + 1600 * rnd() : 1300 + 2600 * rnd()) * (0.4 + 0.6 * mountains) * Math.min(1, r / 10 + 0.3) });
    }
  }
}
