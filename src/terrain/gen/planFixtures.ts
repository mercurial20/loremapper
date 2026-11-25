import type { RegionPlan } from './region';

/*
 * A drawn plan for tests: the kind of thing a built-in world gives the regional generator.
 */

/** A drawn map of a region, of W × H cells: a land with a gulf, and one of everything a plan can hold. */
export function drawnPlan(W: number, H = W): RegionPlan {
  const n = 64;
  const land = new Uint8Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      const v = (j + 0.5) / n;
      const main = ((u - 0.4) / 0.36) ** 2 + ((v - 0.5) / 0.4) ** 2 < 1;
      const gulf = ((u - 0.62) / 0.12) ** 2 + ((v - 0.3) / 0.09) ** 2 < 1;
      land[j * n + i] = main && !gulf ? 1 : 0;
    }
  // (a real system's heights, here a made one: two ridges and the valley between them)
  const src = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) src[y * 256 + x] = Math.max(0, 1800 + 1400 * Math.sin((x + 0.6 * y) / 17) * Math.cos((y - 0.3 * x) / 23) + 500 * Math.sin(x / 5) * Math.sin(y / 7));
  const c = (u: number, v: number): [number, number] => [u * W, v * H];
  return {
    land,
    landW: n,
    landH: n,
    ranges: [
      { points: [c(0.2, 0.3), c(0.34, 0.36), c(0.46, 0.34)], heightM: 3200, widthKm: 90, asymmetry: 0.3, seed: 5 },
      { points: [c(0.3, 0.72), c(0.44, 0.76)], heightM: 1500, widthKm: 60, asymmetry: 0, seed: 6 },
      { points: [c(0.8, 0.6), c(0.9, 0.8)], heightM: 2200, widthKm: 50, asymmetry: 0, seed: 7, marine: true },
    ],
    surfaces: [
      { pts: [[0.12, 0.42], [0.3, 0.42], [0.3, 0.6], [0.12, 0.6]], h0: 900, softKm: 30 },
      { pts: [[0.42, 0.5], [0.62, 0.5], [0.62, 0.7], [0.42, 0.7]], h0: 300, h1: 1300, from: [0.42, 0.6], to: [0.62, 0.6], warpKm: 40 },
    ],
    troughs: [{ pts: [[0.3, 0.2], [0.36, 0.4], [0.5, 0.52]], widthKm: 14, h0: 700, h1: 120 }],
    rifts: [{ pts: [[0.16, 0.66], [0.34, 0.6]], widthKm: 40, depthM: 500, shoulderM: 300 }],
    abyssM: 3600,
    seas: [{ pts: [[0.55, 0.22], [0.7, 0.22], [0.7, 0.38], [0.55, 0.38]], depthM: 180, softKm: 40 }],
    trenches: [{ pts: [[0.86, 0.1], [0.94, 0.4]], widthKm: 50, depthM: 2500 }],
    isles: [
      { u: 0.86, v: 0.3, rKm: 20, hM: 900 },
      { u: 0.84, v: 0.9, rKm: 16, hM: 500, stretch: 1.6, deg: 30, ring: 0.5, rough: 0.5 },
    ],
    seamounts: [{ u: 0.92, v: 0.62, rKm: 25, hM: 1500 }],
    marineDropM: 800,
    basins: [{ u: 0.24, v: 0.5, rxKm: 40, ryKm: 22, deg: 20, depthM: 200 }],
    drownM: 40,
    deltas: 2,
    belts: [{ axis: [c(0.5, 0.3), c(0.56, 0.44), c(0.66, 0.5)], src: { data: src, w: 256, h: 256, z: 6, x0: 40, y0: 24 }, path: [[45.6, 39.6], [47.4, 38.8], [49.6, 38.2]], heightScale: 1, halfL: 60, halfR: 50, endKm: 40, mirror: true }],
    winds: [{ fromDeg: 270, share: 0.7 }, { fromDeg: 200, share: 0.3 }],
    climate: [{ pts: [[0.1, 0.6], [0.4, 0.6], [0.4, 0.9], [0.1, 0.9]], rain: 0.4, temp: 3 }],
    oases: [{ u: 0.3, v: 0.75, rKm: 12 }],
  };
}
