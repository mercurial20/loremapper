import { describe, expect, it } from 'vitest';
import { fromEarth, generate, generateOnEarth } from './generator';
import type { GenParams } from './params';
import { NO_LAKE } from '../../contract';
import { earth, earthAt, known } from './earth';
import type { Tile } from './tiles';

/*
 * A map whose land is laid of whole pieces of the real Earth (see pieces.ts). The app reads
 * the land from the Earth's own tiles over the net; here the tiles are made from the library of
 * the Earth itself (the Earth as the library holds it, in cells of 4 km, read at any zoom), so
 * the tests need no net and make the same maps every time.
 */

// (the library as the tests' setup has it at hand: see vitest.setup.ts)
const e = earth()!;
const made = new Map<string, Tile>();
const tile = async (z: number, x: number, y: number): Promise<Tile> => {
  const key = `${z}/${x}/${y}`;
  let t = made.get(key);
  if (!t) {
    t = new Float32Array(65536);
    const world = 256 * 2 ** z;
    for (let j = 0; j < 256; j++) {
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * 256 + j + 0.5)) / world))) * 180) / Math.PI;
      for (let i = 0; i < 256; i++) t[j * 256 + i] = earthAt(e, lat, ((x * 256 + i + 0.5) / world) * 360 - 180);
    }
    made.set(key, t);
  }
  return t;
};

const base = { type: 'continents', realism: 'medium', seed: 4242, radiusKm: 6371, ranges: 0.5, roughness: 0.35, mountains: 0.4, warmth: 0, wetness: 0, seaLevel: 0, maxElevation: 10000, minElevation: -11000, oceanFloor: -3800, region: null, biomes: true, rivers: 24 } as const;
const flat = (km: number, cells: number, template: GenParams['template'], landFraction: number, seed = 4242): GenParams => ({ ...base, seed, template, landFraction, W: cells, H: cells, flat: { spanLonDeg: km / ((Math.PI * 6371) / 180), climateLatDeg: 45, climateSpanDeg: Math.min(60, Math.max(2, km / 111.2)), cellKm: km / cells }, wind: { fromDeg: 270, strength: 0.5, humidity: 0, temp: 0 } });
const share = (h: Float32Array) => h.reduce((a, v) => a + (v > 0 ? 1 : 0), 0) / h.length;

describe('a map laid of pieces of the Earth', () => {
  it('is a flat map of a region: not a planet, not a great map, not a crater', () => {
    expect(fromEarth(flat(500, 256, 'part', 0.68))).toBe(true);
    expect(fromEarth(flat(120, 256, 'isle', 0.3))).toBe(true);
    expect(fromEarth(flat(500, 256, 'crater', 0.9))).toBe(false);
    expect(fromEarth(flat(4000, 256, 'none', 0.3))).toBe(false);
    expect(fromEarth({ ...base, template: 'none', landFraction: 0.3, W: 512, H: 256 })).toBe(false);
  }, 120000);

  it('has land and sea as asked, rivers, and every height a number', async () => {
    const p = flat(500, 256, 'coast', 0.5);
    const pieces: { lat: number; lon: number }[] = [];
    const r = await generateOnEarth(p, () => {}, tile, { laid: (q) => pieces.push(...q) });
    expect(r.height.length).toBe(256 * 256);
    for (const v of r.height) expect(Number.isFinite(v)).toBe(true);
    expect(Math.abs(share(r.height) - 0.5)).toBeLessThan(0.2);
    expect(r.rivers.length).toBeGreaterThan(3);
    expect(r.biome).not.toBeNull();
    // (a lake's water lies over its bed)
    if (r.lake) for (let k = 0; k < r.lake.length; k++) if (r.lake[k] !== NO_LAKE) expect(r.lake[k]).toBeGreaterThan(r.height[k]);
    // (of several pieces, none twice)
    expect(pieces.length).toBe(4);
    expect(new Set(pieces.map((q) => `${q.lat},${q.lon}`)).size).toBe(4);
    // the same map when made again
    const again = await generateOnEarth(p, () => {}, tile);
    expect(again.height).toEqual(r.height);
    expect(again.rivers).toEqual(r.rivers);
  }, 120000);

  it('is the same land whatever the map\'s detail', async () => {
    const coarse = await generateOnEarth({ ...flat(500, 256, 'part', 0.68), rivers: 0 }, () => {}, tile);
    const fine = await generateOnEarth({ ...flat(500, 512, 'part', 0.68), rivers: 0 }, () => {}, tile);
    let off = 0;
    let sum = 0;
    let both = 0;
    let shore = 0;
    for (let j = 0; j < 256; j++)
      for (let i = 0; i < 256; i++) {
        let land = 0;
        let mean = 0;
        for (let b = 0; b < 2; b++)
          for (let a = 0; a < 2; a++) {
            const v = fine.height[(2 * j + b) * 512 + 2 * i + a];
            if (v > 0) {
              land++;
              mean += v;
            }
          }
        const c = coarse.height[j * 256 + i];
        if ((c > 0) !== (land >= 2)) shore++;
        if (c > 0 && land === 4) {
          off += Math.abs(mean / 4 - c);
          sum += c;
          both++;
        }
      }
    expect(both).toBeGreaterThan(20000);
    // (the finer map's land, averaged, is the coarser map's: within a few per cent of its height; the shore within a cell)
    expect(off / sum).toBeLessThan(0.06);
    expect(shore / (256 * 256)).toBeLessThan(0.02);
  }, 120000);

  it('keeps off ground it is told to keep off, and takes no place people know', async () => {
    const pieces: { lat: number; lon: number }[] = [];
    await generateOnEarth({ ...flat(500, 256, 'peninsula', 0.3), rivers: 0, biomes: false }, () => {}, tile, { withheld: (lat) => lat > -5, laid: (q) => pieces.push(...q) });
    expect(pieces.length).toBe(4);
    for (const q of pieces) expect(q.lat).toBeLessThan(-5);
    // (a place people know lies in none of them, however a piece is turned)
    for (const q of pieces) expect(known(q.lat, q.lon, 0, 250)).toBe(false);
  }, 120000);

  it('keeps an island within its map, and its land no higher than the mountains asked for', async () => {
    const r = await generateOnEarth({ ...flat(500, 256, 'isle', 0.3), mountains: 0.1, rivers: 0, biomes: false }, () => {}, tile);
    let onFrame = 0;
    let top = 0;
    for (let j = 0; j < 256; j++)
      for (let i = 0; i < 256; i++) {
        const v = r.height[j * 256 + i];
        if (v > top) top = v;
        if ((i === 0 || j === 0 || i === 255 || j === 255) && v > 0) onFrame++;
      }
    expect(share(r.height)).toBeGreaterThan(0.1);
    expect(onFrame / (4 * 255)).toBeLessThan(0.03);
    // ("up to" 950 m: a tenth of the highest the map allows)
    expect(top).toBeLessThanOrEqual(951);
  }, 120000);

  it("is the generator's own map where the Earth's tiles cannot be had", async () => {
    const p = { ...flat(500, 256, 'part', 0.68), rivers: 0, biomes: false };
    const r = await generateOnEarth(p, () => {}, async () => undefined);
    expect(r.height).toEqual(generate(p).height);
  }, 120000);
});
