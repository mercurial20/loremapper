import { smoothstep } from '../../../../core/math';
import { Simplex3, subSeed } from '../../../../core/noise3';
import { sphereTables, type Grid } from '../../../gen/grid';

/** Lines cut to a rectangle (the parts of them inside it, each of two points and more). */
export function withinMap<L extends { points: [number, number][] }>(lines: L[], x0: number, y0: number, w: number, h: number): L[] {
  const out: L[] = [];
  for (const line of lines) {
    let run: [number, number][] = [];
    const end = () => {
      if (run.length >= 3) out.push({ ...line, points: run });
      run = [];
    };
    for (const pt of line.points) {
      if (pt[0] >= x0 && pt[0] <= x0 + w && pt[1] >= y0 && pt[1] <= y0 + h) run.push(pt);
      else end();
    }
    end();
  }
  return out;
}

/** What made a lake's hollow: a sea the land closed round, a rift, a basin, a meteorite. */
export type LakeKind = 'pocket' | 'rift' | 'basin' | 'crater';

/** A meteorite's crater: its middle (a point on the unit sphere), its radius and how fresh it is (1: new, 0: worn away). */
export interface Crater {
  p: [number, number, number];
  radiusKm: number;
  fresh: number;
}

/**
 * Meteorites' craters stamped on a grid's land, by the measured shapes of impact craters (Pike
 * 1977; Grieve & Pesonen 1992, for the Earth's): a crater of D km across is about 0.15 · D^0.43 km
 * deep (a broad shallow dish, not a bowl: 0.5 km at 20 km, 1.1 km at 100), its rim some 0.12 ·
 * D^0.4 km above the land about it, the thrown-out rock thinning beyond the rim as the cube of the
 * distance; under 30 km a peak stands in its middle, a greater one has a ring of peaks half-way
 * out. Time wears the rim down and fills the floor (`fresh`). Its floor holds a lake (a crater has
 * no way out: Manicouagan, Bosumtwi), the peaks islands in it; a crater worn almost away is a ring
 * of hills. Returns what is added to the land's height, what is taken from it, and how rough the
 * ground is there; the lake's cells are written into `lakeId`.
 */
export function stampCraters(g: Grid, craters: Crater[], seed: number, land: Uint8Array, lakeId: Int32Array, lakeKind: LakeKind[], lakeDeep: (number | undefined)[]) {
  const N = g.w * g.h;
  const rise = new Float32Array(N);
  const drop = new Float32Array(N);
  const rough = new Float32Array(N);
  const T = sphereTables(g);
  const n = new Simplex3(subSeed(seed, 97));
  for (const c of craters) {
    const D = 2 * c.radiusKm;
    const depth = 150 * Math.pow(D, 0.43) * (0.3 + 0.7 * c.fresh);
    const rimH = 120 * Math.pow(D, 0.4) * Math.pow(c.fresh, 1.2);
    const lake = c.fresh > 0.2;
    const water = lake ? 0.5 * depth : 0;
    const sunk = lake ? 0.45 * depth : 0;
    const peakH = (D < 30 ? 0.6 : 0.5) * depth * c.fresh;
    const id = lake ? lakeKind.length : -1;
    let cells = 0;
    const q = g.R / (0.45 * c.radiusKm);
    for (let j = 0; j < g.h; j++)
      for (let i = 0; i < g.w; i++) {
        const x = T.cosLat[j] * T.cosLon[i];
        const y = T.cosLat[j] * T.sinLon[i];
        const z = T.sinLat[j];
        const km = Math.hypot(x - c.p[0], y - c.p[1], z - c.p[2]) * g.R;
        if (km > 3.2 * c.radiusKm) continue;
        const k = j * g.w + i;
        if (!land[k]) continue;
        // (no crater is a ruled circle: its rim wanders, slumped here, breached there)
        const d = (km / c.radiusKm) * (1 + 0.07 * n.fbm(x * q, y * q, z * q, 1, 3));
        const uneven = 0.75 + 0.5 * smoothstep(-0.4, 0.4, n.fbm(x * q + 7.1, y * q, z * q - 3.3, 0.8, 2));
        let up = rimH * uneven * Math.exp(-(((d - 1) / 0.11) ** 2));
        if (d > 1) up = Math.max(up, 0.3 * rimH * Math.pow(d, -3.5));
        const peak = D < 30 ? peakH * Math.exp(-((d / 0.11) ** 2)) : peakH * uneven * Math.exp(-(((d - 0.5) / 0.07) ** 2));
        const down = d < 1 ? sunk * smoothstep(1, 0.82, d) : 0;
        rough[k] = Math.max(rough[k], c.fresh * Math.exp(-(((d - 1) / 0.25) ** 2)));
        if (lake && d < 0.82 && peak <= water + 5) {
          lakeId[k] = id;
          cells++;
          drop[k] = sunk;
          continue;
        }
        if (lake && d < 0.82) up += peak - water;
        else if (!lake && d < 1) up += peak;
        if (lakeId[k] >= 0 && d < 1.1) lakeId[k] = -1;
        rise[k] += up;
        drop[k] = Math.max(drop[k], down);
      }
    if (lake) {
      lakeKind.push('crater');
      lakeDeep[id] = cells ? water : 0;
    }
  }
  return { rise, drop, rough };
}

/** What a meteorite did to a grid's land (see `stampCraters`). */
export type Struck = ReturnType<typeof stampCraters>;
