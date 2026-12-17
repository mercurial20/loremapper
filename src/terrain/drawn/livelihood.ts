import { clamp, hash2 } from '../../core/math';
import { BIOME_PACK, worldBiome } from '../../model/drawn/biomes';
import { groundField } from '../../model/drawn/fields';
import type { Ground } from '../../model/drawn/ground';
import type { DrawnDoc, DrawnLine, PlaceWish, Pt } from '../../model/drawn/types';
import type { Culture } from '../../model/styles';
import { placeOf, stepsTo, type Grid } from './grid';
import type { Land } from './land';
import type { Climate, Clothing } from './nature';
import { distance, type Channels } from './passages';
import { society, type Resource, type SettlementInfo } from './society';
import type { Water } from './water';
import type { SketchWish } from './wish';

export interface Site {
  k: number;
  at: Pt;
  shore: boolean;
  wish: Pick<PlaceWish, 'what' | 'size'> & Partial<Pick<PlaceWish, 'culture' | 'form' | 'walls'>>;
  info: SettlementInfo;
  weight: number;
  seat?: number;
  degree: number;
}

const biome = new Map(BIOME_PACK.map((b) => [b.id, worldBiome(b)]));
const barren = new Set(['lava', 'ice', 'cliffs', 'basalt', 'snow', 'geyser', 'salt']);
const harsh = new Set(['waste', 'dunes', 'ash', 'swamp', 'mangrove', 'desert', 'dust']);
const forest = new Set(['forest', 'conifer', 'taiga', 'jungle', 'wood', 'woods']);

/** A metre-based minimum separates neighbouring frames, independently of
 * the planning grid. Spacious and close tiers share the same index. */
class Neighbours {
  private rows = new Map<number, Site[]>();
  private side: number;
  constructor(side: number) { this.side = side; }
  key([x, y]: Pt) { return Math.floor(x / this.side) + Math.floor(y / this.side) * 1048576; }
  add(s: Site) {
    const k = this.key(s.at);
    const row = this.rows.get(k) ?? [];
    row.push(s);
    this.rows.set(k, row);
  }
  clear(p: Pt, gap: number, radius: number) {
    const key = this.key(p);
    const n = Math.ceil(Math.max(3200 + radius, gap) / this.side);
    for (let dy = -n; dy <= n; dy++) for (let dx = -n; dx <= n; dx++) {
      const row = this.rows.get(key + dx + dy * 1048576);
      if (row?.some((s) => distance(p, s.at) < Math.max(gap, (radius + frameRadius(s.wish)) * 1.42))) return false;
    }
    return true;
  }
}
const frameRadius = (s: Site['wish']) => s.what === 'town' ? { town: 1300, city: 2100, metropolis: 3200 }[s.size] : 850;
const cellBiome = (c: Clothing, k: number) => c.ids[c.of[k]] ?? '';

/** Carrying capacity is independent of cartographic clutter. Only the sparse
 * centres are drawn at world scale, farms and hamlets have their own tier. */
interface Population {
  sites: Site[];
  alongRoads?: (lines: DrawnLine[]) => void;
}

export function sitesOf(g: Grid, wish: SketchWish, land: Land, climate: Climate, water: Water, clothes: Clothing,
  taken: Uint8Array, steep: Uint8Array, sheet: DrawnDoc, ground: Ground, channels: Channels): Population {
  if (wish.towns <= 0) return { sites: [] };
  const { nx, ny, step } = g;
  const s = society(wish);
  const wet = stepsTo(g, (k) => water.stream[k] > 0 || water.lake[k] > 0);
  const foothills = stepsTo(g, (k) => land.ridge[k] > 0.13 || !!steep[k]);
  const score = new Float32Array(nx * ny);
  const cells: number[] = [];
  const springs = new Float32Array(nx * ny);
  let area = 0;
  for (let j = 2; j < ny - 2; j++) for (let i = 2; i < (g.round ?? nx) - 2; i++) {
    const k = j * nx + i;
    const id = cellBiome(clothes, k);
    if (land.level[k] <= 0 || taken[k] || water.lake[k] || steep[k] || barren.has(id) || land.ridge[k] > 0.32) continue;
    const waterAccess = Math.exp(-wet[k] * step / Math.max(3200, 1.6 * step));
    const coast = land.inland[k] <= 2.8;
    const warm = 1 - Math.min(1, 1.8 * Math.abs(climate.warm[k] - 0.58));
    const rain = climate.wet[k];
    const fertile = id === 'fertile' || id === 'meadow' ? 1 : 0.65 * warm + 0.35 * rain;
    const flood = water.stream[k] > 0.4 && land.ridge[k] < 0.025;
    const waterValue = 0.29 * waterAccess + (coast ? 0.15 + 0.14 * waterAccess : 0);
    const value = 0.13 + fertile * 0.38 + waterValue + 0.11 * rain - 1.25 * land.ridge[k]
      - (harsh.has(id) ? 0.34 : 0) - (flood ? 0.13 : 0);
    if (value <= 0.07) continue;
    area += value * (step / 1000) ** 2;
    springs[k] = waterAccess;
    score[k] = value;
    cells.push(k);
  }
  if (!cells.length) return { sites: [] };
  // At continental scales each visible centre represents a district. A bounded
  // sample avoids millions of React rows and an eager plan per farmhouse.
  const scale = Math.max(wish.w, wish.h);
  const density = (wish.towns / 0.5) ** 1.25;
  const settled = area * (0.85 + s.history * 0.3);
  const rural = (s.rural * 2) ** 1.15;
  const target = Math.min(cells.length, Math.round(density * (4 + 2.5 * settled ** 0.51) * (0.26 + 0.74 * rural)));
  const count = Math.max(1, Math.round(2300 * target / (2300 + target)));
  const urban = Math.min(count, Math.round((count ** 0.79 + 0.7) * s.urban * 0.94));
  const large = Math.min(urban, Math.max(1, Math.round(urban ** 0.65 * 0.7)));
  const sites: Site[] = [];
  const used = new Uint8Array(nx * ny);
  const index = new Neighbours(Math.max(8000, step * 3.2));
  const roomy = Math.sqrt(area * 1e6 / count);
  const sorted = (priority: (k: number) => number) => {
    const scores = new Float32Array(nx * ny);
    for (const k of cells) scores[k] = priority(k);
    return cells.slice().sort((a, b) => scores[b] - scores[a]);
  };
  const markets = sorted((k) => score[k] + 0.12 * hash2(k, wish.seed + 7));
  const place = (k: number, plan: Site['wish'], gap: number, onRoad?: Pt): boolean => {
    const radius = frameRadius(plan);
    const at = onRoad ?? placeOf(g, k, 0.44);
    if (used[k] || !score[k]) return false;
    let coast: number | undefined;
    // Refine a harbour at the landward end of the shortest approach to the sea.
    if (plan.what === 'town' && land.inland[k] < 2.8) {
      let shortest = Infinity;
      let target: Pt | undefined;
      for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
        const q = k + j * nx + i;
        if (!(land.level[q] <= 0)) continue;
        const sea = placeOf(g, q, 0);
        const d = distance(at, sea);
        if (d < shortest && ground.at(...sea) < 0) { shortest = d; target = sea; }
      }
      if (target) {
        let lo = 0, hi = 1;
        const dx = target[0] - at[0], dy = target[1] - at[1];
        for (let i = 0; i < 12; i++) {
          const t = (lo + hi) / 2;
          if (ground.at(at[0] + dx * t, at[1] + dy * t) > Math.min(600, radius * 0.35)) lo = t;
          else hi = t;
        }
        // A world cell may span tens of kilometres. Verify the actual quay
        // against the painted ground before committing to a port or sea lane.
        if (step > 2000) {
          if (!index.clear([at[0] + dx * lo, at[1] + dy * lo], gap, radius)) return false;
          const inland = (t: number) => groundField(sheet, { x0: at[0] + dx * t, y0: at[1] + dy * t, nx: 1, ny: 1, step: 25 }, { reach: 1800, riverFrom: Infinity })[0];
          coast = inland(lo);
          if (coast > 1000 || coast < 120) {
            lo = 0;
            hi = 1;
            for (let i = 0; i < 12; i++) {
              const t = (lo + hi) / 2;
              if (inland(t) > Math.min(600, radius * 0.35)) lo = t;
              else hi = t;
            }
            coast = inland(lo);
          }
        }
        at[0] += dx * lo;
        at[1] += dy * lo;
      }
    }
    if (at[0] < radius || at[1] < radius || at[0] > wish.w - radius || at[1] > wish.h - radius || !index.clear(at, gap, radius)) return false;
    if ((coast ?? ground.at(...at)) < Math.min(0.6 * step, radius * 0.23)) return false;
    const bank = channels.near(at, Math.max(1000, step * 1.4));
    if (bank.distance < Math.min(130, radius * 0.09)) return false;
    const dry = groundField(sheet, { x0: at[0], y0: at[1], nx: 1, ny: 1, step: 10 }, { reach: 500, riverFrom: 1 });
    if (dry[0] <= 0) return false;
    const shore = land.inland[k] < 2.8 && (coast ?? ground.at(...at)) <= 1400;
    const id = cellBiome(clothes, k);
    const grass = biome.get(id) === 'steppe';
    const wood = forest.has(id) || forest.has(biome.get(id) ?? '');
    const ore = (land.ridge[k] > 0.064 || foothills[k] < 4) && hash2(k, wish.seed + 23) < 0.36;
    const desert = harsh.has(id) && id !== 'swamp';
    const resource: Resource = ore ? 'ore' : desert && springs[k] > 0.45 ? 'water' : shore || bank.distance < 450 ? 'fish'
      : wood ? 'timber' : grass || climate.wet[k] < 0.23 ? 'herds' : 'grain';
    const regional: Culture = desert ? 'desert' : grass ? 'nomad' : land.ridge[k] > 0.09 ? 'highland'
      : shore && climate.warm[k] > 0.49 ? 'coast' : climate.warm[k] < 0.31 ? 'north' : 'west';
    const town = plan.what === 'town';
    if (!town && plan.what === 'village' && s.era === 'pastoral' && hash2(k, wish.seed) < 0.73) plan.what = 'aul';
    if (s.era === 'pastoral' && plan.size === 'metropolis') plan.what = 'orda';
    plan.culture = s.tradition === 'auto' ? regional : s.tradition;
    const weight = score[k] + (shore ? 0.18 * s.trade : 0) + springs[k] * 0.08;
    const seed = Math.floor(hash2(wish.seed + 73, k) * 1e9);
    const role = plan.what === 'monastery' ? 'sacred' : plan.what === 'castle' || plan.what === 'fort' ? 'citadel' :
      ore ? 'mining' : shore && town ? 'seaport' : bank.width >= 18 && bank.distance < 900 && town ? 'riverport' :
      resource === 'water' ? 'oasis' : desert ? 'caravan' : land.ridge[k] > 0.115 ? 'pass' : town ? 'market' : 'farming';
    const people = Math.round((town ? { town: 1700, city: 10500, metropolis: 44000 }[plan.size] : plan.what === 'farm' ? 23 : 245)
      * (0.45 + weight) * (0.6 + hash2(k, 814)) * (s.era === 'modern' ? 3.5 : 1));
    const showAt = (town ? plan.size === 'metropolis' ? Infinity : plan.size === 'city' ? scale / 300 : scale / 1150 :
      plan.what === 'farm' ? 45 : plan.what === 'castle' ? 330 : 130) * (0.8 + hash2(k, 912) * 0.7);
    const info: SettlementInfo = { seed, role, resource, people, showAt: Math.min(1e7, showAt) };
    if (role === 'seaport') info.feature = 'port';
    else if (bank.distance < 450) info.feature = 'brook';
    else if (wood) info.feature = 'wood';
    else if (land.ridge[k] > 0.07) info.feature = 'hill';
    const site = { k, at, wish: plan, info, shore, weight, degree: onRoad ? 2 : 0 };
    sites.push(site);
    used[k] = 1;
    index.add(site);
    return true;
  };
  const tier = (limit: number, gap: number, candidates: number[], choose: (k: number) => Site['wish']) => {
    for (const k of candidates) {
      if (sites.length >= limit) break;
      place(k, choose(k), gap);
    }
  };
  tier(large, Math.max(14500, roomy * 3.5), markets, () => ({ what: 'town', size: !sites.length && scale > 240000 ? 'metropolis' : 'city' }));
  tier(urban, Math.max(7900, roomy * 1.47), markets, () => ({ what: 'town', size: 'town' }));
  const hubs = stepsTo(g, (k) => !!used[k]);
  const country = sorted((k) => score[k] * 0.8 + 0.38 * hash2(k, wish.seed + 27) + 0.21 * Math.exp(-hubs[k] / 4));
  const outlying = (k: number): Site['wish'] => {
    const r = hash2(k, wish.seed + 3);
    const what = s.power > 0.1 && (foothills[k] < 5 || land.ridge[k] > 0.03) && r < 0.28 ? (r < 0.09 ? 'castle' : 'fort') : r < 0.028 ? 'monastery' : r > 0.82 ? 'farm' : 'village';
    return { what, size: 'town' };
  };
  const gap = clamp(roomy * 0.59, 2750, Math.max(4800, step * 1.35));
  if (s.urban > 0 && s.power > 0) {
    const defences = country.filter((k) => foothills[k] <= 3 || land.inland[k] < 2);
    tier(sites.length + Math.round(count * 0.048 * s.power), Math.max(gap * 2, 7000), defences,
      (k) => ({ what: hash2(k, wish.seed + 34) < 0.43 ? 'castle' : 'fort', size: 'town' }));
  }
  if (rural === 0) return { sites };
  tier(count, gap, country, outlying);
  if (sites.length < count && gap > 2800) tier(count, 2650, country, outlying);
  // A second generation of villages grows at stops on a long overland
  // journey. They use the same dry-land, resources and spacing checks.
  const alongRoads = (lines: DrawnLine[]) => {
    const stops = new Map<number, Pt>();
    for (const l of lines) {
      if (l.kind !== 'road' || l.crossing || l.rank === 'trail') continue;
      for (const at of l.pts) {
        const k = Math.round(at[0] / step) + nx * Math.round(at[1] / step);
        if (score[k] > 0.3 && !used[k]) stops.set(k, at);
      }
    }
    const limit = sites.length + Math.round(count * 0.36 * s.rural * (0.5 + s.trade));
    const interval = Math.max(11000, step * 0.94) / Math.sqrt(rural);
    for (const [k, at] of [...stops].sort(([a], [b]) => score[b] - score[a])) {
      if (sites.length >= limit) break;
      place(k, { what: 'village', size: 'town' }, interval, at);
    }
  };
  return { sites, alongRoads };
}
