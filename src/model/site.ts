import { BIOMES } from '../core/planet';
import type { Building, Scale } from './buildings';
import { runOf, type RoadLine } from './buildingRules';

/*
 * The lie of a place, read before anything is built in it. A settlement is not put down where a
 * finger points: its builders looked for level, dry ground with water at hand but above the
 * flood, land to plough about it, a road if there was one, and room. The place is surveyed on a
 * lattice (the ground's height and slope, water and how far it is, what grows where, what is
 * built already), a site for a settlement is chosen from the survey, and what lies about the
 * site (forest, steppe, fertile land, a river, a lake) says what the settlement lives by.
 *
 * Villages are planned from this (model/village.ts) and towns are to be: nothing here knows
 * which.
 */

/** Dry land, a river's water, or still water: a lake or the sea. */
export type Water = 'dry' | 'river' | 'still';
const WATER: Water[] = ['dry', 'river', 'still'];

export interface SiteEnv {
  /** The place to survey, in the world's cells. */
  frame: { x: number; y: number; w: number; h: number };
  scale: Scale;
  /** The height of the ground at a point of the world, metres. */
  groundAt(x: number, y: number): number;
  waterAt(x: number, y: number): Water;
  /** Which biome holds most of a point: its place in BIOMES (-1: none). */
  biomeAt(x: number, y: number): number;
  /** The rivers as lines with their half breadths: a brook slips between the lattice's points, its line does not. */
  rivers: RoadLine[];
  roads: RoadLine[];
  buildings: Building[];
}

/** The lattice's step, metres: the least, and a place's side is no more than this many steps. */
const STEP_LEAST_M = 30;
const STEPS_MOST = 120;
/** Ground steeper than this is not built on; steeper than the second, not ploughed. */
export const BUILD_STEEP = 0.12;
export const PLOUGH_STEEP = 0.16;
/** Distances are followed no farther than this, metres. */
const FAR_M = 1e6;

/** A place surveyed: what is at every point of a lattice over it. */
export interface Survey {
  env: SiteEnv;
  cols: number;
  rows: number;
  stepM: number;
  height: Float32Array;
  /** The ground's slope, metres up per metre along. */
  slope: Float32Array;
  /** 0 dry, 1 a river, 2 still water. */
  water: Uint8Array;
  biome: Int8Array;
  /** How far the nearest water is, metres; which kind it is; and how high the point stands over it, metres. */
  toWater: Float32Array;
  nearWater: Uint8Array;
  rise: Float32Array;
  /** How far the nearest road and the nearest building are, metres. */
  toRoad: Float32Array;
  toBuilding: Float32Array;
  /** Where a point of the world lies on the lattice (not rounded), and a lattice point in the world. */
  at(x: number, y: number): [number, number];
  world(i: number, j: number): [number, number];
}

/** Distances over the lattice from the points marked, metres, and for every point which marked one is nearest (-1: none). */
function spread(marked: Uint8Array, cols: number, rows: number, stepM: number): { far: Float32Array; from: Int32Array } {
  const far = new Float32Array(cols * rows).fill(FAR_M);
  const from = new Int32Array(cols * rows).fill(-1);
  for (let k = 0; k < marked.length; k++)
    if (marked[k]) {
      far[k] = 0;
      from[k] = k;
    }
  const diag = stepM * Math.SQRT2;
  const take = (k: number, i: number, j: number, d: number) => {
    if (i < 0 || j < 0 || i >= cols || j >= rows) return;
    const o = j * cols + i;
    if (far[o] + d < far[k]) {
      far[k] = far[o] + d;
      from[k] = from[o];
    }
  };
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      take(k, i - 1, j, stepM);
      take(k, i, j - 1, stepM);
      take(k, i - 1, j - 1, diag);
      take(k, i + 1, j - 1, diag);
    }
  for (let j = rows - 1; j >= 0; j--)
    for (let i = cols - 1; i >= 0; i--) {
      const k = j * cols + i;
      take(k, i + 1, j, stepM);
      take(k, i, j + 1, stepM);
      take(k, i + 1, j + 1, diag);
      take(k, i - 1, j + 1, diag);
    }
  // (the true distance to the nearest marked point found: straight, not along the lattice's steps)
  for (let k = 0; k < far.length; k++) {
    if (from[k] < 0) continue;
    far[k] = Math.hypot((k % cols) - (from[k] % cols), Math.floor(k / cols) - Math.floor(from[k] / cols)) * stepM;
  }
  return { far, from };
}

/** Survey a place (see the file's head). */
export function survey(env: SiteEnv): Survey {
  const s = env.scale;
  const wM = env.frame.w * s.mx;
  const hM = env.frame.h * s.my;
  const stepM = Math.max(STEP_LEAST_M, Math.max(wM, hM) / STEPS_MOST);
  const cols = Math.max(2, Math.floor(wM / stepM) + 1);
  const rows = Math.max(2, Math.floor(hM / stepM) + 1);
  const world = (i: number, j: number): [number, number] => [env.frame.x + (i * stepM) / s.mx, env.frame.y + (j * stepM) / s.my];
  const at = (x: number, y: number): [number, number] => [((x - env.frame.x) * s.mx) / stepM, ((y - env.frame.y) * s.my) / stepM];
  const n = cols * rows;
  const height = new Float32Array(n);
  const water = new Uint8Array(n);
  const biome = new Int8Array(n);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const [x, y] = world(i, j);
      const k = j * cols + i;
      height[k] = env.groundAt(x, y);
      water[k] = WATER.indexOf(env.waterAt(x, y));
      biome[k] = env.biomeAt(x, y);
    }
  // ---- lines laid on the lattice: every point a line passes within half a step of
  const lay = (lines: RoadLine[], onto: Uint8Array, value: number) => {
    for (const line of lines)
      for (let p = 1; p < line.pts.length; p++) {
        const [ai, aj] = at(...line.pts[p - 1]);
        const [bi, bj] = at(...line.pts[p]);
        const steps = Math.max(1, Math.ceil(Math.hypot(bi - ai, bj - aj) * 2));
        for (let q = 0; q <= steps; q++) {
          const i = Math.round(ai + ((bi - ai) * q) / steps);
          const j = Math.round(aj + ((bj - aj) * q) / steps);
          if (i >= 0 && j >= 0 && i < cols && j < rows && !onto[j * cols + i]) onto[j * cols + i] = value;
        }
      }
  };
  lay(env.rivers, water, 1);
  // ---- the ground's slope: over dry ground alone (under water the height is the bed's, far below the bank)
  const slope = new Float32Array(n);
  const dryOr = (i: number, j: number, k: number) => (water[j * cols + i] ? height[k] : height[j * cols + i]);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(cols - 1, i + 1);
      const j0 = Math.max(0, j - 1);
      const j1 = Math.min(rows - 1, j + 1);
      slope[k] = Math.hypot((dryOr(i1, j, k) - dryOr(i0, j, k)) / ((i1 - i0) * stepM), (dryOr(i, j1, k) - dryOr(i, j0, k)) / ((j1 - j0) * stepM));
    }
  // ---- water: how far, which, and how high above it; the water's level is its bank's: the lowest dry ground beside it
  const wet = spread(water, cols, rows, stepM);
  const levelOf = (k: number): number => {
    const i = k % cols;
    const j = Math.floor(k / cols);
    let low = Infinity;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= cols || nj >= rows || water[nj * cols + ni]) continue;
        low = Math.min(low, height[nj * cols + ni]);
      }
    return low === Infinity ? height[k] : low;
  };
  const nearWater = new Uint8Array(n);
  const rise = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    if (wet.from[k] < 0) continue;
    nearWater[k] = water[wet.from[k]];
    rise[k] = Math.max(0, height[k] - levelOf(wet.from[k]));
  }
  const roadAt = new Uint8Array(n);
  lay(env.roads, roadAt, 1);
  const builtAt = new Uint8Array(n);
  for (const b of env.buildings) {
    const [i, j] = at(b.x, b.y).map(Math.round);
    if (i >= 0 && j >= 0 && i < cols && j < rows) builtAt[j * cols + i] = 1;
  }
  return { env, cols, rows, stepM, height, slope, water, biome, toWater: wet.far, nearWater, rise, toRoad: spread(roadAt, cols, rows, stepM).far, toBuilding: spread(builtAt, cols, rows, stepM).far, at, world };
}

/** Sums over the lattice's rectangles, quickly: the sum of a field over the points from (i0, j0) to (i1, j1), both in. */
function sums(of: ArrayLike<number>, cols: number, rows: number): (i0: number, j0: number, i1: number, j1: number) => number {
  const acc = new Float64Array((cols + 1) * (rows + 1));
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) acc[(j + 1) * (cols + 1) + i + 1] = of[j * cols + i] + acc[j * (cols + 1) + i + 1] + acc[(j + 1) * (cols + 1) + i] - acc[j * (cols + 1) + i];
  return (i0, j0, i1, j1) => {
    const a = Math.max(0, i0);
    const b = Math.max(0, j0);
    const c = Math.min(cols - 1, i1) + 1;
    const d = Math.min(rows - 1, j1) + 1;
    if (c <= a || d <= b) return 0;
    return acc[d * (cols + 1) + c] - acc[b * (cols + 1) + c] - acc[d * (cols + 1) + a] + acc[b * (cols + 1) + a];
  };
}

/** What a settlement's site needs about its middle, metres: room to build within the first, land to live off within the second. */
export interface SiteNeed {
  buildM: number;
  landM: number;
  /** No nearer another settlement than this, metres. */
  apartM: number;
  /** Water is best no farther than this from the middle, metres: a village's a stone's throw off, a town's as far as the town itself reaches (its middle stands back from the bank, its streets come down to it). */
  waterM: number;
  /** What ground that stands above the land about it is worth: so many points for every 15 m above the mean of its land (a castle is set on the height, a fort where it sees far). Not given: nothing. */
  high?: number;
  /** What open ground is worth: so many points where none of its land is wooded or marsh, as many taken off where all of it is (two armies meet on an open field). Not given: nothing. */
  open?: number;
}
export const VILLAGE_NEED: SiteNeed = { buildM: 150, landM: 600, apartM: 700, waterM: 160 };
/** A town's: far more ground to build on, and a village may stand a couple of kilometres off, not beside it. */
export const TOWN_NEED: SiteNeed = { buildM: 300, landM: 900, apartM: 1500, waterM: 290 };
/** A city's and a great city's: as much more of everything as they are larger. */
export const CITY_NEED: SiteNeed = { buildM: 430, landM: 1100, apartM: 2000, waterM: 400 };
export const METROPOLIS_NEED: SiteNeed = { buildM: 580, landM: 1300, apartM: 2500, waterM: 540 };
/**
 * What stands alone (see model/steads.ts). A farm: a yard's room and its own fields about it. A
 * fort: room for its walls, and a height if there is one. A castle: the height first of all,
 * with land below for the hamlet at its foot. A monastery: apart from the world, with water at
 * hand and land for its home farm. The camps of two armies: a broad open field between them.
 */
export const FARM_NEED: SiteNeed = { buildM: 70, landM: 330, apartM: 450, waterM: 120 };
export const FORT_NEED: SiteNeed = { buildM: 120, landM: 320, apartM: 600, waterM: 220, high: 0.5 };
export const CASTLE_NEED: SiteNeed = { buildM: 80, landM: 520, apartM: 700, waterM: 260, high: 1.6 };
export const MONASTERY_NEED: SiteNeed = { buildM: 150, landM: 520, apartM: 1200, waterM: 170 };
// (the camps stand some 350 m either side of the field's middle: so far and more from what is there)
export const CAMP_NEED: SiteNeed = { buildM: 400, landM: 450, apartM: 900, waterM: 320, open: 2.5 };

export interface Site {
  /** The site's middle, in the world's cells. */
  x: number;
  y: number;
  score: number;
  /** What the score is made of, for whoever asks why here. */
  parts: { room: number; land: number; level: number; water: number; flood: number; road: number; edge: number; high: number; open: number };
}

/**
 * The best site for a settlement in a place surveyed: ground to build on all about it (dry, not
 * steep), the more level the better; land to live off beyond; water at hand (best a few minutes'
 * walk off, not at the door) but the site standing above it, out of the flood; a road by it if
 * there is one; room to the place's edge for its fields; and apart from settlements that are
 * there already. Null: the place has no site (it is water, or steep, or full).
 */
export function chooseSite(sv: Survey, need: SiteNeed = VILLAGE_NEED, seed = ''): Site | null {
  return chooseSites(sv, need, seed, 1)[0] ?? null;
}

/**
 * The best sites for a settlement in a place surveyed (see chooseSite), the best first: `count`
 * of them at most, no two nearer one another than a settlement and its fields are broad, so they
 * are sites to choose among and not one site told several times.
 */
export function chooseSites(sv: Survey, need: SiteNeed = VILLAGE_NEED, seed = '', count = 4): Site[] {
  const { cols, rows, stepM } = sv;
  const n = cols * rows;
  const buildable = new Uint8Array(n);
  const farmable = new Uint8Array(n);
  const clear = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const dry = sv.water[k] === 0;
    buildable[k] = dry && sv.slope[k] < BUILD_STEEP ? 1 : 0;
    // (land to live off: what can be ploughed or grazed; not bare rock, ice or sand)
    const id = BIOMES[sv.biome[k]]?.id;
    farmable[k] = dry && sv.slope[k] < PLOUGH_STEEP && id !== 'snow' && id !== 'rock' && id !== 'desert' ? 1 : 0;
    // (open ground: dry, and neither wood nor marsh)
    clear[k] = dry && id !== 'forest' && id !== 'swamp' ? 1 : 0;
  }
  const roomOf = sums(buildable, cols, rows);
  const landOf = sums(farmable, cols, rows);
  const slopeOf = sums(sv.slope, cols, rows);
  const heightOf = need.high ? sums(sv.height, cols, rows) : null;
  const clearOf = need.open ? sums(clear, cols, rows) : null;
  const rb = Math.max(1, Math.round(need.buildM / stepM));
  const rl = Math.max(rb + 1, Math.round(need.landM / stepM));
  const rnd = runOf('site-' + seed);
  const all: Site[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const chance = rnd();
      if (!buildable[k] || sv.toBuilding[k] < need.apartM) continue;
      // (the windows as they would be whole: a site by the place's edge has less of everything)
      const room = roomOf(i - rb, j - rb, i + rb, j + rb) / ((2 * rb + 1) * (2 * rb + 1));
      if (room < 0.7) continue;
      const land = landOf(i - rl, j - rl, i + rl, j + rl) / ((2 * rl + 1) * (2 * rl + 1));
      const cells = (Math.min(cols - 1, i + rb) - Math.max(0, i - rb) + 1) * (Math.min(rows - 1, j + rb) - Math.max(0, j - rb) + 1);
      const level = -6 * (slopeOf(i - rb, j - rb, i + rb, j + rb) / cells);
      // (water: at the door it floods and breeds fever; a few hundred metres off it is at hand; past a kilometre and a half it is of no use)
      const w = sv.toWater[k];
      // (a lake draws a village more than a river does, for its fish and its boats, and rises little: a village stands close by it)
      const still = sv.nearWater[k] === 2;
      // (best a stone's throw from the bank: from 50 m to what the settlement needs; still at hand a little farther; of little use past a kilometre)
      const near = still ? 1.8 : 1.3;
      const off = need.waterM;
      const water = w >= FAR_M ? 0 : w < 40 ? 0.2 : w <= off ? near : w <= off + 140 ? near - (0.4 * (w - off)) / 140 : Math.max(0, (near - 0.4) * (1 - (w - off - 140) / (still ? 600 : 1100)));
      const flood = w >= FAR_M || w > 400 ? 0 : still ? (sv.rise[k] < 0.4 ? -0.4 : 0.1) : sv.rise[k] < 1 ? -0.7 : sv.rise[k] < 2.5 ? -0.2 : 0.2;
      const road = sv.toRoad[k] <= 120 ? 0.8 : sv.toRoad[k] <= 400 ? 0.3 : 0;
      const edgeM = Math.min(i, j, cols - 1 - i, rows - 1 - j) * stepM;
      const edge = edgeM >= need.landM ? 0 : -1.5 * (1 - edgeM / need.landM);
      // (a height: how far the ground stands above the mean of the land about it, a castle's and a fort's worth)
      const about = (Math.min(cols - 1, i + rl) - Math.max(0, i - rl) + 1) * (Math.min(rows - 1, j + rl) - Math.max(0, j - rl) + 1);
      const high = heightOf ? need.high! * Math.max(-1, Math.min(2.5, (sv.height[k] - heightOf(i - rl, j - rl, i + rl, j + rl) / about) / 15)) : 0;
      const open = clearOf ? need.open! * ((2 * clearOf(i - rl, j - rl, i + rl, j + rl)) / about - 1) : 0;
      const parts = { room: 2 * room, land: 1.2 * land, level, water, flood, road, edge, high, open };
      const score = parts.room + parts.land + parts.level + parts.water + parts.flood + parts.road + parts.edge + parts.high + parts.open + 0.05 * chance;
      const [x, y] = sv.world(i, j);
      all.push({ x, y, score, parts });
    }
  all.sort((a, b) => b.score - a.score);
  const apart = Math.max(need.landM * 1.2, need.buildM * 3);
  const out: Site[] = [];
  for (const site of all) {
    if (out.length >= count) break;
    if (out.some((o) => Math.hypot((o.x - site.x) * sv.env.scale.mx, (o.y - site.y) * sv.env.scale.my) < apart)) continue;
    out.push(site);
  }
  return out;
}

/** What lies about a site: how the land within reach is shared among the biomes, how near water is and of which kind, how steep and how high the land is. */
export interface Surroundings {
  /** The share of the dry land about the site each biome holds, by its id (all of them add to 1; 0 where there is none). */
  land: Record<string, number>;
  /** The share of all about the site that is water. */
  wet: number;
  /** How far the nearest river and the nearest still water are, metres (Infinity: none in the place). */
  riverM: number;
  stillM: number;
  /** The ground's mean slope, and how much higher its highest point stands than its lowest, metres. */
  slope: number;
  reliefM: number;
}

/** What lies within `radiusM` of a point of a place surveyed. */
export function surroundings(sv: Survey, x: number, y: number, radiusM = 800): Surroundings {
  const [ci, cj] = sv.at(x, y);
  const r = radiusM / sv.stepM;
  const land: Record<string, number> = Object.fromEntries(BIOMES.map((b) => [b.id, 0]));
  let dry = 0;
  let wet = 0;
  let slope = 0;
  let low = Infinity;
  let high = -Infinity;
  let riverM = Infinity;
  let stillM = Infinity;
  for (let j = Math.max(0, Math.floor(cj - r)); j <= Math.min(sv.rows - 1, Math.ceil(cj + r)); j++)
    for (let i = Math.max(0, Math.floor(ci - r)); i <= Math.min(sv.cols - 1, Math.ceil(ci + r)); i++) {
      const d = Math.hypot(i - ci, j - cj);
      if (d > r) continue;
      const k = j * sv.cols + i;
      if (sv.water[k]) {
        wet++;
        if (sv.water[k] === 1) riverM = Math.min(riverM, d * sv.stepM);
        else stillM = Math.min(stillM, d * sv.stepM);
        continue;
      }
      dry++;
      const id = BIOMES[sv.biome[k]]?.id;
      if (id) land[id]++;
      slope += sv.slope[k];
      low = Math.min(low, sv.height[k]);
      high = Math.max(high, sv.height[k]);
    }
  // (water beyond the reach is still told, as far as the survey knows it)
  const k = Math.min(sv.rows - 1, Math.max(0, Math.round(cj))) * sv.cols + Math.min(sv.cols - 1, Math.max(0, Math.round(ci)));
  if (sv.toWater[k] < FAR_M) {
    if (sv.nearWater[k] === 1) riverM = Math.min(riverM, sv.toWater[k]);
    else if (sv.nearWater[k] === 2) stillM = Math.min(stillM, sv.toWater[k]);
  }
  for (const id of Object.keys(land)) land[id] = dry ? land[id] / dry : 0;
  return { land, wet: dry + wet ? wet / (dry + wet) : 0, riverM, stillM, slope: dry ? slope / dry : 0, reliefM: dry ? high - low : 0 };
}

/** Which biome a point of a place surveyed is of, by its id (none: beyond the place, or bare of any). */
export function biomeIdAt(sv: Survey, x: number, y: number): string | undefined {
  const [i, j] = sv.at(x, y).map(Math.round);
  if (i < 0 || j < 0 || i >= sv.cols || j >= sv.rows) return undefined;
  return BIOMES[sv.biome[j * sv.cols + i]]?.id;
}

/**
 * A place surveyed, with other buildings in it than when it was surveyed: how far the nearest
 * building is from every point is worked out again, the rest is as it was. For settlements made
 * one after another in one place: the ground has not changed between them.
 */
export function withBuildings(sv: Survey, buildings: Building[]): Survey {
  const builtAt = new Uint8Array(sv.cols * sv.rows);
  for (const b of buildings) {
    const [i, j] = sv.at(b.x, b.y).map(Math.round);
    if (i >= 0 && j >= 0 && i < sv.cols && j < sv.rows) builtAt[j * sv.cols + i] = 1;
  }
  return { ...sv, env: { ...sv.env, buildings }, toBuilding: spread(builtAt, sv.cols, sv.rows, sv.stepM).far };
}
