import type { GenParams, GenResult } from './release/generator';

/*
 * The maps by which the release's generator is known to be the release's still: two of them, with
 * the fingerprints of what the release itself made of them (v1.0.0-beta.2, commit efa307e; see
 * release.test.ts). Small ones: a second for both.
 */

const planet = { radiusKm: 6371, seaLevel: 0, maxElevation: 10000, minElevation: -11000, oceanFloor: -3800 };

/** A piece of a continent on a flat map of 500 km (the release's regional generator), and a whole planet (its world generator). */
export const PINNED: { name: string; params: GenParams; fingerprint: string }[] = [
  {
    name: 'a region of 500 km',
    params: { ...planet, type: 'continents', template: 'part', realism: 'medium', seed: 11, W: 256, H: 256, landFraction: 0.68, mountains: 0.4, ranges: 0.5, roughness: 0.35, warmth: 0, wetness: 0, region: null, biomes: true, rivers: 8, flat: { spanLonDeg: 500 / ((Math.PI * 6371) / 180), climateLatDeg: 45, climateSpanDeg: 4.5, cellKm: 500 / 256 } },
    fingerprint: '1e3b1c59a661301263a764f85088a6928faaa6d2a05b83887a15b97afd489931',
  },
  {
    name: 'a planet',
    params: { ...planet, type: 'continents', template: 'none', realism: 'easy', seed: 7, W: 256, H: 128, landFraction: 0.29, mountains: 0.75, ranges: 0.5, roughness: 0.35, warmth: 0, wetness: 0, region: null, biomes: true, rivers: 8 },
    fingerprint: '324da1ab80dfd86c523c8a09c322158489a33e66bfbbe8fa1de89531283c0f2f',
  },
];

/** What a world is told by: every height, every biome weight and every river's course, to the bit. */
export function worldBytes(r: GenResult): Uint8Array[] {
  const rivers = new TextEncoder().encode(JSON.stringify(r.rivers));
  return [new Uint8Array(r.height.buffer, r.height.byteOffset, r.height.byteLength), r.biome ?? new Uint8Array(0), rivers];
}
