import { mulberry32 } from '../../core/math';
import type { MapObject } from '../../model/types';
import type { GenResult } from '../../terrain/generators/contract';
import type { TerrainModel } from '../../terrain/TerrainModel';
import { newObject } from '../commands';
import { makeName } from './placeNames';
import { SMALL_MAP_KM } from './request';

/** The most settlements a map is given. */
const MOST_SETTLEMENTS = 400;

/** How many settlements a great flat map is given: a region's 26 at SMALL_MAP_KM, growing with the map's area. */
export const settlementCount = (sizeKm: number) => Math.min(MOST_SETTLEMENTS, Math.round(26 * (sizeKm / SMALL_MAP_KM) ** 2));

/**
 * Place named settlements where people would build them: capitals and towns
 * on flat, fertile land by rivers, river mouths and coasts; castles on hills
 * that watch over rivers and coasts; watchtowers in mountain passes. Never in
 * deserts far from water, on ice, or in swamps.
 */
export function scatterSettlements(model: TerrainModel, count: number, region: GenResult['region'], seed: number, rivers: GenResult['rivers'], great = false): MapObject[] {
  const geo = model.geo;
  const sea = model.seaLevel;
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const out: MapObject[] = [];
  const minSep = Math.max(region.w, region.h) / (Math.sqrt(count) * 2.2);
  const size = Math.max(2.5, Math.min(region.w, region.h) / 48);

  // river points in a coarse spatial hash
  const B = 16;
  const bins = new Map<number, [number, number][]>();
  const key = (bx: number, by: number) => by * 100000 + (((bx % 100000) + 100000) % 100000);
  for (const r of rivers)
    for (const [x, y] of r.points) {
      const wx = geo.wrapX(x);
      const k = key(Math.floor(wx / B), Math.floor(y / B));
      if (!bins.has(k)) bins.set(k, []);
      bins.get(k)!.push([wx, y]);
    }
  const nbx = Math.ceil(model.W / B);
  const riverDist = (x: number, y: number) => {
    let best = 99;
    const bx = Math.floor(x / B);
    const by = Math.floor(y / B);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        for (const [px, py] of bins.get(key((bx + dx + nbx) % nbx, by + dy)) ?? []) best = Math.min(best, Math.hypot(geo.deltaX(px, x), py - y));
    return best;
  };
  const coastDist = (x: number, y: number) => {
    for (const r of [2, 4, 8, 14])
      for (let a = 0; a < 12; a++) if (model.landHeightAt(x + Math.cos((a * Math.PI) / 6) * r, y + Math.sin((a * Math.PI) / 6) * r) <= sea) return r;
    return 99;
  };

  // candidate sites and what makes each one attractive
  interface Site { x: number; y: number; e: number; flat: number; river: number; coast: number; biome: number; jitter: number }
  const sites: Site[] = [];
  for (let tries = 0; tries < 9000 && sites.length < 3000; tries++) {
    const x = region.x0 + rnd() * region.w;
    const y = region.y0 + 8 + rnd() * Math.max(1, region.h - 16);
    const h = model.heightAt(x, y);
    const e = h - sea;
    if (e <= 2) continue;
    const flat = Math.abs(model.heightAt(x + 2, y) - h) + Math.abs(model.heightAt(x, y + 2) - h);
    sites.push({ x, y, e, flat, river: riverDist(x, y), coast: coastDist(x, y), biome: model.biomeAt(x, y), jitter: rnd() });
  }
  const livable = (s: Site) => {
    // 0 grass, 1 forest, 2 farmland, 3 desert, 4 swamp, 5 snow, 6 rock, 7 steppe
    if (s.biome === 5 || s.biome === 4) return 0;
    if (s.biome === 3) return s.river < 4 ? 0.8 : 0.05; // desert towns only on a river
    if (s.biome === 6) return 0.3;
    return s.biome === 2 ? 1.3 : s.biome === 1 ? 0.8 : 1;
  };
  const water = (s: Site) => (s.river < 3 && s.coast <= 8 ? 2.2 : s.river < 3 ? 1.7 : s.river < 8 ? 1.2 : s.coast <= 4 ? 1.3 : 0.35);
  const town = (s: Site) => (s.e < 1400 && s.flat < 160 ? livable(s) * water(s) : 0);
  // A great map's many settlements are of four ranks, each a good deal smaller on the map than the
  // one above, so that from afar the capitals and cities show and the towns and villages come in as
  // one nears (a symbol too small to make out is not drawn); the higher the rank, the further apart.
  const ranked: typeof kinds = [
    { asset: 'builtin:city-capital', kind: 'town', rank: 0, n: Math.max(1, Math.round(count * 0.04)), scale: 1, sep: 2.6, score: (s) => (s.e < 700 && s.flat < 90 ? livable(s) * water(s) * (1.2 - s.flat / 120) : 0) },
    { asset: 'builtin:city-fortified', kind: 'town', rank: 1, n: Math.round(count * 0.1), scale: 0.55, sep: 1.6, score: (s) => (s.e < 1000 && s.flat < 120 ? livable(s) * water(s) : 0) },
    { asset: 'builtin:city-merchant', kind: 'town', rank: 2, n: Math.round(count * 0.22), scale: 0.3, sep: 1, score: town },
    { asset: 'builtin:village', kind: 'town', rank: 3, n: Math.round(count * 0.4), scale: 0.16, sep: 0.6, score: town },
    { asset: 'builtin:castle', kind: 'castle', rank: 2, n: Math.round(count * 0.14), scale: 0.3, sep: 0.8, score: (s) => (s.e > 120 && s.e < 2800 && s.flat > 8 ? livable(s) * (s.river < 10 || s.coast <= 8 ? 1.5 : 0.8) * Math.min(1, 0.3 + s.flat / 80) : 0) },
    { asset: 'builtin:watchtower', kind: 'tower', rank: 3, n: Math.round(count * 0.1), scale: 0.16, sep: 0.5, score: (s) => (s.e > 600 && s.e < 4200 && s.biome !== 5 ? 0.6 + Math.min(1, s.flat / 200) : 0) },
  ];
  const kinds: { asset: string; kind: 'town' | 'castle' | 'tower'; rank?: number; n: number; score: (s: Site) => number; scale: number; sep: number }[] = [
    { asset: 'builtin:city-capital', kind: 'town', n: Math.max(1, Math.round(count * 0.08)), scale: 1.4, sep: 1, score: (s) => (s.e < 700 && s.flat < 90 ? livable(s) * water(s) * (1.2 - s.flat / 120) : 0) },
    { asset: 'builtin:village', kind: 'town', n: Math.round(count * 0.45), scale: 0.9, sep: 0.8, score: (s) => (s.e < 1400 && s.flat < 160 ? livable(s) * water(s) : 0) },
    { asset: 'builtin:castle', kind: 'castle', n: Math.round(count * 0.22), scale: 1, sep: 0.65, score: (s) => (s.e > 120 && s.e < 2800 && s.flat > 8 ? livable(s) * (s.river < 10 || s.coast <= 8 ? 1.5 : 0.8) * Math.min(1, 0.3 + s.flat / 80) : 0) },
    { asset: 'builtin:watchtower', kind: 'tower', n: Math.round(count * 0.15), scale: 0.8, sep: 0.5, score: (s) => (s.e > 600 && s.e < 4200 && s.biome !== 5 ? 0.6 + Math.min(1, s.flat / 200) : 0) },
  ];
  for (const k of great ? ranked : kinds) {
    const best = sites.map((s) => ({ s, v: k.score(s) * (0.75 + 0.5 * s.jitter) })).filter((r) => r.v > 0.05).sort((a, b) => b.v - a.v);
    let done = 0;
    for (const { s } of best) {
      if (done >= k.n) break;
      if (out.some((o) => Math.hypot(geo.deltaX(o.x, s.x), o.y - s.y) < minSep * k.sep)) continue;
      out.push(
        newObject({
          assetId: k.asset,
          x: geo.wrapX(s.x),
          y: s.y,
          size: size * k.scale,
          name: makeName(k.kind, rnd),
          ...(k.rank !== undefined ? { rank: k.rank } : {}),
          layerId: 'layer-settlements',
          z: out.length + 1,
        }),
      );
      done++;
    }
  }
  return out;
}
