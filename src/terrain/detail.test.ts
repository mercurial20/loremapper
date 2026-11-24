import { describe, expect, it } from 'vitest';
import { generate } from './generators/earth/engine/generator';
import type { GenParams } from './generators/earth/engine/params';
import { NO_LAKE } from './generators/contract';

/*
 * A map is the same land whatever its detail. A cell's height is the mean height of its ground
 * (its channel's, and the relief hidden inside the cell), so a map made with twice the cells is
 * no higher and no steeper: the finer map, averaged, is the coarser one. And the land is the
 * Earth's kind of land: a good share of it level. (`npm run detail` measures the same at the
 * details a user makes maps at, up to 4096 cells.)
 */

const base = { type: 'continents', realism: 'medium', seed: 8919, radiusKm: 6371, ranges: 0.5, roughness: 0.35, warmth: 0, wetness: 0, seaLevel: 0, maxElevation: 10000, minElevation: -11000, oceanFloor: -3800, region: null, biomes: false, rivers: 0 } as const;

function flat(km: number, cells: number, template: GenParams['template'], landFraction: number, mountains: number): GenParams {
  return { ...base, template, landFraction, mountains, W: cells, H: cells, flat: { spanLonDeg: km / ((Math.PI * 6371) / 180), climateLatDeg: 45, climateSpanDeg: Math.min(60, Math.max(2, km / 111.2)), cellKm: km / cells } };
}

/** The land's mean height, m, and the share of it that is level (under 20 m per km over `baseKm`). */
function land(p: GenParams, cellKm: number, baseKm: number) {
  const r = generate(p);
  const W = r.region.w, H = r.region.h, f = Math.max(1, Math.round(baseKm / 2 / cellKm));
  const w = Math.floor(W / f), h = Math.floor(H / f), mean = new Float32Array(w * h), whole = new Uint8Array(w * h);
  let sum = 0, cells = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let s = 0, n = 0;
    for (let b = 0; b < f; b++) for (let a = 0; a < f; a++) {
      const k = (j * f + b) * W + i * f + a;
      if (r.height[k] > 0 && !(r.lake && r.lake[k] !== NO_LAKE)) { s += r.height[k]; n++; }
    }
    sum += s; cells += n;
    mean[j * w + i] = n ? s / n : 0;
    whole[j * w + i] = n === f * f ? 1 : 0;
  }
  let level = 0, counted = 0;
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
    const k = j * w + i;
    if (!whole[k] || !whole[k - 1] || !whole[k + 1] || !whole[k - w] || !whole[k + w]) continue;
    counted++;
    if (Math.hypot(mean[k + 1] - mean[k - 1], mean[k + w] - mean[k - w]) / (2 * f * cellKm) < 20) level++;
  }
  return { mean: sum / cells, level: level / counted };
}

describe('the same land at every detail', { timeout: 120_000 }, () => {
  it.each([
    // (at cells of under a km: there, and at the cells of the maps a user makes, the land is laid from real land)
    ['a part of a continent, 500 km', 500, 512, 'part', 0.68, 0.4],
    ['a world of 5000 km', 5000, 512, 'none', 0.3, 0.75],
  ] as const)('%s: twice the cells, the same heights and as much level land', (_name, km, cells, template, landFraction, mountains) => {
    const baseKm = Math.max(2, (2 * km) / cells);
    const coarse = land(flat(km, cells, template, landFraction, mountains), km / cells, baseKm);
    const fine = land(flat(km, 2 * cells, template, landFraction, mountains), km / (2 * cells), baseKm);
    expect(Math.abs(fine.mean - coarse.mean) / coarse.mean).toBeLessThan(0.15);
    expect(Math.abs(fine.level - coarse.level)).toBeLessThan(0.12);
  });

  it('has plains: a third of a region and more is level land', () => {
    expect(land(flat(500, 512, 'part', 0.68, 0.4), 500 / 512, 2).level).toBeGreaterThan(0.33);
  });
});
