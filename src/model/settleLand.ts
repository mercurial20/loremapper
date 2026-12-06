import { runOf, type RoadLine } from './buildingRules';
import type { Scale } from './buildings';
import type { Water } from './site';

/*
 * A land settled: where its towns, villages, castles, monasteries and lone farms stand, told from
 * the lie of the land as it was on the ground.
 *
 * How many. Domesday Book counts some 13 400 places in England, one to about 10 square
 * kilometres; so a village is given to every 10 km² of good land (level, fertile, with water at
 * hand), half as many in a land thinly settled and more than half as many again in a crowded one
 * (the country about Paris about 1300). A market town served the villages within a morning's walk,
 * some two dozen of them, and by the lawyers' rule of the time (Bracton) two markets stood no
 * nearer than 6 2/3 miles, 11 km: so a town to 22 villages, towns 11 km apart. A castle to
 * a dozen villages or so (a lordship), a monastery to some thirty.
 *
 * Where. A town stands where the country about it is richest and the site trades: at a river,
 * better at its mouth or by a harbour. A castle takes a height that commands a river or a town.
 * A monastery is set apart, by water, hours from the nearest town (the Cistercians' rule: far
 * from the concourse of men). Villages fill the good land, the best first, nearer each other on
 * rich land than on poor, thickest about a town. And where the land is poor (woodland, hills)
 * people live scattered: there stand lone farms and not villages, as in the wooded west of
 * England beside the village country of the Midlands.
 *
 * Each settlement is given a place of its own on the map (see `placeKm`): no two places overlap.
 */

export type LandKind = 'town' | 'village' | 'castle' | 'monastery' | 'farm';
export type Density = 'sparse' | 'usual' | 'dense';
export const DENSITIES: readonly Density[] = ['sparse', 'usual', 'dense'];

export interface LandEnv {
  /** The land to settle, in the world's cells. */
  frame: { x: number; y: number; w: number; h: number };
  scale: Scale;
  /** The height of the ground at a point of the world, metres. */
  heightAt(x: number, y: number): number;
  waterAt(x: number, y: number): Water;
  /** The biome that holds most of a point, by its id. */
  biomeAt(x: number, y: number): string | undefined;
  /** The rivers as lines with their half breadths. */
  rivers: RoadLine[];
  /** The settlements that stand already, in the land and about it: what each is, and the place it has, km a side. */
  there: { x: number; y: number; kind: LandKind; placeKm: number }[];
  /** The places kept already: nothing new is set into one. */
  kept: { x: number; y: number; w: number; h: number }[];
  /** Settlements marked on the map and not yet built: each is built where it is marked, under its name. */
  marks: { id: string; x: number; y: number; kind: LandKind; name: string; great?: boolean }[];
  seed: string;
}

/** A settlement to be made. */
export interface Settled {
  kind: LandKind;
  x: number;
  y: number;
  /** The side of the place made for it, km. */
  placeKm: number;
  /** A town that is the chief of its land: a city. */
  great?: boolean;
  /** (Built for a mark of the map:) its name, and the mark. */
  name?: string;
  mark?: string;
}

export interface LandPlan {
  /** In the order they are built: the towns first, then castles and monasteries, the villages from each town outwards, the farms last. */
  settled: Settled[];
  /** Dry land, and what of it is good, km². */
  landKm2: number;
  goodKm2: number;
  /** There was room for more than the most a land is given at once. */
  capped: boolean;
}

/** The lattice the land is read on: so many steps a side at most, a step no finer and no coarser than this, metres. */
const STEPS = 110;
const STEP_LEAST_M = 250;
const STEP_MOST_M = 1200;
/** The most settlements made at once. */
export const LAND_MOST = 140;
/** A land is no smaller than this a side, km: room for a village's place. */
export const LAND_LEAST_KM = 2.2;

/** Good land to a village, km²; villages to a town, a castle, a monastery. */
const KM2_A_VILLAGE = 10;
const VILLAGES_A_TOWN = 22;
const VILLAGES_A_CASTLE = 13;
const VILLAGES_A_MONASTERY = 30;
/** Poor land (woodland, hills) to a lone farm, km². */
const KM2_A_FARM = 9;
const BY_DENSITY: Record<Density, number> = { sparse: 0.5, usual: 1, dense: 1.6 };
/** Towns stand this far apart at least, km (Bracton's 6 2/3 miles). */
const TOWNS_APART_KM = 11;

/** What a biome is worth to those who would live off it. */
const FERTILE: Record<string, number> = { grass: 1, farm: 1.3, steppe: 0.7, forest: 0.4, rock: 0.15, desert: 0.06, swamp: 0.05, snow: 0 };
/** The place each kind is given, km a side. */
const PLACE_KM: Record<LandKind, number> = { town: 3, village: 2, castle: 2, monastery: 2, farm: 1 };
const CITY_KM = 5;
/** Two places keep this far apart, km: a place is laid on the map's tiles, a little off where it was asked for. */
const BETWEEN_KM = 0.35;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** A land read on a lattice: what every point is worth, and how far it lies from water. */
interface Read {
  cols: number;
  rows: number;
  stepM: number;
  at(k: number): [number, number];
  dry: Uint8Array;
  h: Float32Array;
  /** How level, 0 … 1; what the land bears, 0 … 1.3; the two with water at hand: what a point is worth. */
  level: Float32Array;
  fertile: Float32Array;
  worth: Float32Array;
  /** Metres to water of any kind, to a river, to still water (the sea, a lake). */
  waterM: Float32Array;
  riverM: Float32Array;
  stillM: Float32Array;
  /** The mean worth of the country within an hour's walk, and how far a point stands above the land about it, metres. */
  country: Float32Array;
  above: Float32Array;
}

/** Metres from every point of a lattice to the nearest marked one (two sweeps, a step and a diagonal counted). */
function farFrom(cols: number, rows: number, stepM: number, marked: (k: number) => boolean): Float32Array {
  const d = new Float32Array(cols * rows).fill(1e9);
  for (let k = 0; k < d.length; k++) if (marked(k)) d[k] = 0;
  const diag = stepM * Math.SQRT2;
  const take = (k: number, i: number, j: number, di: number, dj: number, by: number) => {
    const x = i + di;
    const y = j + dj;
    if (x >= 0 && y >= 0 && x < cols && y < rows && d[y * cols + x] + by < d[k]) d[k] = d[y * cols + x] + by;
  };
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      take(k, i, j, -1, 0, stepM);
      take(k, i, j, 0, -1, stepM);
      take(k, i, j, -1, -1, diag);
      take(k, i, j, 1, -1, diag);
    }
  for (let j = rows - 1; j >= 0; j--)
    for (let i = cols - 1; i >= 0; i--) {
      const k = j * cols + i;
      take(k, i, j, 1, 0, stepM);
      take(k, i, j, 0, 1, stepM);
      take(k, i, j, 1, 1, diag);
      take(k, i, j, -1, 1, diag);
    }
  return d;
}

/** The mean of a field over the square of `r` points about each point. */
function meanAbout(cols: number, rows: number, v: Float32Array, r: number): Float32Array {
  const sum = new Float64Array((cols + 1) * (rows + 1));
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) sum[(j + 1) * (cols + 1) + i + 1] = v[j * cols + i] + sum[j * (cols + 1) + i + 1] + sum[(j + 1) * (cols + 1) + i] - sum[j * (cols + 1) + i];
  const out = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x0 = Math.max(0, i - r);
      const y0 = Math.max(0, j - r);
      const x1 = Math.min(cols, i + r + 1);
      const y1 = Math.min(rows, j + r + 1);
      out[j * cols + i] = (sum[y1 * (cols + 1) + x1] - sum[y0 * (cols + 1) + x1] - sum[y1 * (cols + 1) + x0] + sum[y0 * (cols + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    }
  return out;
}

function read(env: LandEnv): Read {
  const { frame: f, scale: s } = env;
  const wM = f.w * s.mx;
  const hM = f.h * s.my;
  const stepM = clamp(Math.max(wM, hM) / STEPS, STEP_LEAST_M, STEP_MOST_M);
  const cols = Math.max(2, Math.round(wM / stepM));
  const rows = Math.max(2, Math.round(hM / stepM));
  const n = cols * rows;
  const at = (k: number): [number, number] => [f.x + (((k % cols) + 0.5) * f.w) / cols, f.y + ((Math.floor(k / cols) + 0.5) * f.h) / rows];
  const dry = new Uint8Array(n);
  const still = new Uint8Array(n);
  const river = new Uint8Array(n);
  const h = new Float32Array(n);
  const level = new Float32Array(n);
  const fertile = new Float32Array(n);
  // (the slope is asked a short way off: over a whole step of the lattice a steep bank is lost)
  const d = Math.min(stepM / 2, 120);
  for (let k = 0; k < n; k++) {
    const [x, y] = at(k);
    const water = env.waterAt(x, y);
    h[k] = env.heightAt(x, y);
    if (water === 'still') still[k] = 1;
    else if (water === 'river') river[k] = 1;
    if (water !== 'dry') continue;
    dry[k] = 1;
    const slope = Math.max(Math.abs(env.heightAt(x + d / s.mx, y) - h[k]), Math.abs(env.heightAt(x - d / s.mx, y) - h[k]), Math.abs(env.heightAt(x, y + d / s.my) - h[k]), Math.abs(env.heightAt(x, y - d / s.my) - h[k])) / d;
    level[k] = clamp(1 - (slope - 0.04) / 0.14, 0, 1);
    fertile[k] = FERTILE[env.biomeAt(x, y) ?? ''] ?? 0.8;
  }
  // (a river narrower than a step lies between the lattice's points: its line is laid onto them)
  for (const r of env.rivers)
    for (let i = 0; i < r.pts.length; i++) {
      const [x, y] = r.pts[i];
      const ci = Math.floor(((x - f.x) / f.w) * cols);
      const cj = Math.floor(((y - f.y) / f.h) * rows);
      if (ci >= 0 && cj >= 0 && ci < cols && cj < rows) river[cj * cols + ci] = 1;
    }
  const riverM = farFrom(cols, rows, stepM, (k) => river[k] === 1);
  const stillM = farFrom(cols, rows, stepM, (k) => still[k] === 1);
  const waterM = new Float32Array(n);
  const worth = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    waterM[k] = Math.min(riverM[k], stillM[k]);
    if (!dry[k]) continue;
    // (a desert is lived in where there is water: an oasis, a river's banks)
    const land = fertile[k] < 0.1 && riverM[k] < 1500 ? 0.7 : fertile[k];
    // (the map knows the great waters; a brook or a well is found anywhere, so land far from them is worth a little less, not nothing)
    const water = waterM[k] <= 1200 ? 1.2 : waterM[k] <= 3500 ? 1 : waterM[k] <= 8000 ? 0.9 : 0.8;
    worth[k] = land * level[k] * water;
  }
  const mean = meanAbout(cols, rows, h, Math.max(1, Math.round(2200 / stepM)));
  const above = new Float32Array(n);
  for (let k = 0; k < n; k++) above[k] = h[k] - mean[k];
  return { cols, rows, stepM, at, dry, h, level, fertile, worth, waterM, riverM, stillM, country: meanAbout(cols, rows, worth, Math.max(1, Math.round(5000 / stepM))), above };
}

/**
 * A land settled (see the head of this file). `density`: how thickly. What stands there already
 * is counted: no town is set beside a town, and a land that has its villages is given no more.
 */
export function settleLand(env: LandEnv, density: Density = 'usual'): LandPlan {
  const { frame: f, scale: s } = env;
  const r = read(env);
  const n = r.cols * r.rows;
  const rnd = runOf(env.seed + '-land');
  const by = BY_DENSITY[density];
  const cellKm2 = ((f.w * s.mx) / r.cols / 1000) * ((f.h * s.my) / r.rows / 1000);
  let landKm2 = 0;
  let goodKm2 = 0;
  let poorKm2 = 0;
  for (let k = 0; k < n; k++) {
    if (!r.dry[k]) continue;
    landKm2 += cellKm2;
    goodKm2 += cellKm2 * r.worth[k];
    if (r.worth[k] >= 0.1 && r.worth[k] < 0.55) poorKm2 += cellKm2;
  }
  const km = (a: { x: number; y: number }, x: number, y: number) => Math.hypot((a.x - x) * s.mx, (a.y - y) * s.my) / 1000;
  const inFrame = (p: { x: number; y: number }, more = 0) => p.x >= f.x - more / s.mx && p.y >= f.y - more / s.my && p.x <= f.x + f.w + more / s.mx && p.y <= f.y + f.h + more / s.my;
  const there = env.there.filter((t) => inFrame(t, 12000));
  // ---- how many
  const had = (kind: LandKind) => there.filter((t) => t.kind === kind && inFrame(t)).length;
  const room = Math.round((by * goodKm2) / KM2_A_VILLAGE);
  const capped = room > LAND_MOST;
  const peopled = Math.min(LAND_MOST, room);
  const villages = Math.max(0, peopled - had('village'));
  const towns = peopled >= 5 ? Math.max(0, Math.max(1, Math.round(peopled / VILLAGES_A_TOWN)) - had('town')) : 0;
  const castles = peopled >= 6 ? Math.max(0, Math.max(1, Math.round(peopled / VILLAGES_A_CASTLE)) - had('castle')) : 0;
  const monasteries = peopled >= 10 ? Math.max(0, Math.max(1, Math.round(peopled / VILLAGES_A_MONASTERY)) - had('monastery')) : 0;
  const farms = Math.max(0, Math.min(peopled + 4, Math.round((by * poorKm2) / KM2_A_FARM)) - had('farm'));

  const out: Settled[] = [];
  /** Whether a place of `placeKm` a side about a point lies in the land, across no place kept, and clear of every settlement's place; and `apartKm` from each of `from`. */
  const free = (x: number, y: number, placeKm: number, apartKm: number, from: { x: number; y: number }[]): boolean => {
    const half = (placeKm / 2 + 0.15) * 1000;
    if (x - half / s.mx < f.x || y - half / s.my < f.y || x + half / s.mx > f.x + f.w || y + half / s.my > f.y + f.h) return false;
    for (const a of env.kept) if (x + half / s.mx > a.x && x - half / s.mx < a.x + a.w && y + half / s.my > a.y && y - half / s.my < a.y + a.h) return false;
    for (const o of [...out, ...there]) {
      const gap = ((placeKm + o.placeKm) / 2 + BETWEEN_KM) * 1000;
      if (Math.abs(o.x - x) * s.mx < gap && Math.abs(o.y - y) * s.my < gap) return false;
    }
    return from.every((o) => km(o, x, y) >= apartKm);
  };
  const townsNow = () => [...out.filter((o) => o.kind === 'town'), ...there.filter((t) => t.kind === 'town')];
  /** How far a point lies from the nearest town, km. */
  const toTown = (x: number, y: number) => townsNow().reduce((best, o) => Math.min(best, km(o, x, y)), 1e9);
  /** The points of the lattice by a score, the best first: those that score nothing left out. */
  const ranked = (score: (k: number) => number): number[] => {
    const v = new Float32Array(n);
    const ks: number[] = [];
    for (let k = 0; k < n; k++) {
      if (!r.dry[k]) continue;
      v[k] = score(k);
      if (v[k] > 0) ks.push(k);
    }
    return ks.sort((a, b) => v[b] - v[a]);
  };

  // ---- what the map marks is built where it is marked
  for (const m of env.marks) {
    // (a mark set on the water, as a castle on its rock off the shore, is left a mark: there is no ground to build on)
    if (!inFrame(m) || env.waterAt(m.x, m.y) !== 'dry') continue;
    const placeKm = m.great ? CITY_KM : PLACE_KM[m.kind];
    if (free(m.x, m.y, placeKm, 0, [])) out.push({ kind: m.kind, x: m.x, y: m.y, placeKm, name: m.name, mark: m.id, ...(m.great ? { great: true } : {}) });
  }
  const count = (kind: LandKind) => out.filter((o) => o.kind === kind).length;

  // ---- the towns: where the country is richest and the site trades
  const townsApart = TOWNS_APART_KM / Math.sqrt(by);
  // (and not at the land's very edge, its country cut off on one side, where it can stand farther in)
  const inland = (k: number) => {
    const [x, y] = r.at(k);
    return clamp(Math.min((x - f.x) * s.mx, (f.x + f.w - x) * s.mx, (y - f.y) * s.my, (f.y + f.h - y) * s.my) / 4500, 0, 1);
  };
  for (const k of ranked((k) => (r.level[k] < 0.6 || r.fertile[k] < 0.3 ? 0 : r.country[k] * (r.riverM[k] < 900 ? 1.6 : r.waterM[k] < 1500 ? 1.15 : 0.8) * (r.stillM[k] < 1800 ? 1.3 : 1) * (0.6 + 0.4 * inland(k)) * (0.92 + 0.16 * rnd())))) {
    if (count('town') >= towns) break;
    const [x, y] = r.at(k);
    // (the chief town of a land of three towns and more is a city)
    const great = towns >= 3 && !out.some((o) => o.great);
    const placeKm = great ? CITY_KM : PLACE_KM.town;
    if (free(x, y, placeKm, townsApart, townsNow())) out.push({ kind: 'town', x, y, placeKm, ...(great ? { great: true } : {}) });
    else if (great && free(x, y, PLACE_KM.town, townsApart, townsNow())) out.push({ kind: 'town', x, y, placeKm: PLACE_KM.town });
  }

  // ---- the castles: a height that commands a river or a town
  // (within reach of the town it holds, where there is one near; not at its gate)
  const holds = (k: number) => {
    const d = toTown(...r.at(k));
    return d < 2.8 ? -9 : d < 9 ? 0.5 : 0;
  };
  for (const k of ranked((k) => (r.level[k] < 0.25 || r.fertile[k] <= 0 ? 0 : 0.2 + clamp(r.above[k] / 25, 0, 2) + (r.riverM[k] < 1500 ? 0.4 : 0) + holds(k) + 0.25 * rnd()))) {
    if (count('castle') >= castles) break;
    const [x, y] = r.at(k);
    if (free(x, y, PLACE_KM.castle, 7, out.filter((o) => o.kind === 'castle'))) out.push({ kind: 'castle', x, y, placeKm: PLACE_KM.castle });
  }

  // ---- the monasteries: apart from the towns, by water
  for (const k of ranked((k) => (r.level[k] < 0.5 || r.fertile[k] < 0.15 ? 0 : (r.waterM[k] < 900 ? 1 : 0.35) * (0.6 + 0.4 * r.level[k]) * (0.7 + 0.6 * rnd())))) {
    if (count('monastery') >= monasteries) break;
    const [x, y] = r.at(k);
    if (toTown(x, y) < 4) continue;
    if (free(x, y, PLACE_KM.monastery, 9, out.filter((o) => o.kind === 'monastery'))) out.push({ kind: 'monastery', x, y, placeKm: PLACE_KM.monastery });
  }

  // ---- the villages: the good land filled, the best first, thickest about a town
  // (rich land bears them nearer each other than poor; a village's place is no larger than the room between two)
  const apartKm = Math.sqrt(KM2_A_VILLAGE / by) * 0.72;
  const villageKm = clamp(apartKm - 0.5, 1.5, PLACE_KM.village);
  const ring = (d: number) => Math.exp(-(((d - 4.5) / 3) ** 2));
  const homes = () => [...out.filter((o) => o.kind === 'village' || o.kind === 'town'), ...there];
  const before = count('village');
  for (const k of ranked((k) => (r.worth[k] < 0.25 || r.level[k] < 0.5 ? 0 : r.worth[k] * (1 + 0.5 * ring(toTown(...r.at(k)))) * (0.85 + 0.3 * rnd())))) {
    if (count('village') - before >= villages) break;
    const [x, y] = r.at(k);
    if (free(x, y, villageKm, clamp(apartKm / Math.sqrt(Math.min(1.2, r.worth[k])), villageKm + BETWEEN_KM, 6), homes())) out.push({ kind: 'village', x, y, placeKm: villageKm });
  }

  // ---- the lone farms: where the land is poor and people live scattered, within reach of a village
  for (const k of ranked((k) => (r.worth[k] < 0.1 || r.level[k] < 0.4 ? 0 : (r.worth[k] < 0.55 ? 1 : 0.25) * (0.5 + rnd())))) {
    if (count('farm') >= farms) break;
    const [x, y] = r.at(k);
    const near = homes().reduce((best, o) => Math.min(best, km(o, x, y)), 1e9);
    if (near > 6) continue;
    if (free(x, y, PLACE_KM.farm, 1.5, out)) out.push({ kind: 'farm', x, y, placeKm: PLACE_KM.farm });
  }

  // ---- the order they are built in: the greater first (their roads are led first), the villages from each town outwards
  const order: Record<LandKind, number> = { town: 0, castle: 1, monastery: 2, village: 3, farm: 4 };
  const toTowns = new Map(out.map((o) => [o, toTown(o.x, o.y)] as const));
  out.sort((a, b) => order[a.kind] - order[b.kind] || Number(!!b.great) - Number(!!a.great) || toTowns.get(a)! - toTowns.get(b)!);
  return { settled: out, landKm2, goodKm2, capped };
}
