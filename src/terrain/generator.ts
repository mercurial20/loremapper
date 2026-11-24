import { clamp, mulberry32, smoothstep } from '../core/math';
import { Simplex3, subSeed } from '../core/noise3';
import { BIOME_CHANNELS } from '../core/planet';
import { BIOME_DESERT, BIOME_FARM, BIOME_ROCK, BIOME_SNOW, biomeWeights, climate, type Climate, type Wind } from './gen/climate';
import { sketchClimate, sketchShape, type Shape, type Sketch } from './gen/sketch';
import { blurKm, cellAreaKm2, components, distanceField, dxKm, dyKm, latOf, lonOf, makeGrid, mercatorPatch, radPerCell, resample, resampleMoved, sampleAt, sphereTables, thresholdForFraction, worldBelts, worldForms, worldZoom, type Grid } from './gen/grid';
import { HEAD_KM2, accumulate, diffuse, drain, erode, frameOf, hiddenRelief, lakeEnds, openHollows, reliefWithin, steadyState, steepest, traceRivers, valleyFloorKm, type Drainage, type Lakes } from './gen/hydrology';
import { layoutMismatch, plateBase, tectonics, type Layout, type Tectonics } from './gen/plates';
import { findWindow, type Piece } from './gen/window';
import { carve } from './gen/carve';
import { landLibrary, layLand, type LandLevel } from './gen/realLand';
import { earth } from './gen/earth';
import { LAND_LEAST, NoPiece, fineJobs, fineLand, holds, jobsOn, landOn, ownersOn, planOf, quilt, type Laid, type Target } from './gen/pieces';
import { readJobs, type Job, type TileFetch } from './gen/tiles';
import { earthSized } from './earthSize';
import { crestLines } from './gen/crests';
import { applyBelts } from './gen/realBelts';
import { regionalRelief, type RegionLayout, type RegionPlan } from './gen/region';
import { cartographicWidthForFlow } from '../model/rivers';

/**
 * World generator, version 3: plate tectonics set where land rises and how
 * fast; the relief is the steady state of that uplift against river incision
 * (stream-power law), so valleys, ridges and river networks follow real
 * scaling laws. Wind-driven climate, drainage-basin rivers and biomes.
 * Deterministic: one version + settings + seed = one map (and, for a map whose land is laid of
 * pieces of the real Earth, the Earth's own data as it is read: see `generateOnEarth`).
 */
export const GENERATOR_VERSION = 6;

export type GenType = 'continents' | 'pangaea' | 'island' | 'archipelago';
export type Realism = 'easy' | 'medium' | 'high' | 'ultra';
/** Whole-world layouts beyond the basic types. */
export type Template = 'none' | 'twoWorlds' | 'innerSea' | 'polar' | 'shattered' | 'mainland' | 'part' | 'coast' | 'peninsula' | 'inland' | 'isle' | 'crater';

export interface GenParams {
  type: GenType;
  seed: number;
  W: number;
  H: number;
  /** Target land share of the generated area (true surface area). */
  landFraction: number;
  /** 0..1 — how much of the maximum elevation mountain ranges reach. */
  mountains: number;
  /** 0..1 — how much of the land mountain ranges cover (0.5: about a quarter, as on Earth). */
  ranges?: number;
  /**
   * −1 … +1 — how old the mountains are. 0 (or unset): as the world has them, young belts high
   * and sharp, old ones worn low and round, but for those of them that were raised anew. Toward
   * −1 every belt is drawn young, toward +1 ancient.
   */
  mountainAge?: number;
  /** 0..1 — hills between the plains (0 = flat plains and steppes almost everywhere). */
  roughness: number;
  seaLevel: number;
  maxElevation: number;
  minElevation: number;
  oceanFloor: number;
  /** Cell rectangle to generate into (island / archipelago); whole world otherwise. */
  region: { x0: number; y0: number; x1: number; y1: number } | null;
  biomes: boolean;
  /** Maximum number of rivers (0 = none). */
  rivers: number;
  realism?: Realism;
  template?: Template;
  radiusKm?: number;
  /** −1 colder … +1 warmer */
  warmth?: number;
  /** −1 drier … +1 wetter */
  wetness?: number;
  /**
   * Flat maps: W × H is the flat map, generated as a patch of a virtual planet
   * `spanLonDeg` wide; climate follows `climateLatDeg` (the map's centre) over a
   * band of `climateSpanDeg` from top to bottom.
   */
  flat?: { spanLonDeg: number; climateLatDeg: number; climateSpanDeg: number; cellKm?: number };
  /** Flat maps: the prevailing wind (else the planet's belts of winds at the map's latitude). */
  wind?: Wind;
  /** A drawn layout (built-in worlds): replaces the plate layout; `landFraction` is ignored. */
  sketch?: Sketch;
  /** A drawn layout at true size (flat maps): the map maker's coast and crest lines. */
  plan?: RegionPlan;
  /**
   * A world without water, all one surface: the ocean basins become dry
   * lowlands (sand seas, frozen plains), rivers are left out, and biomes are
   * sand or snow with bare rock and ground. Only these presets use it.
   */
  surface?: Surface;
}

export type Surface = 'sand' | 'snow';

export interface GenRiver {
  points: [number, number][];
  /** width at the mouth, km (on the virtual planet for flat maps) */
  widthKm: number;
  /** width at the mouth in map cells */
  widthCells: number;
}

/** A mountain range of the generated world, as the line objects a map maker draws. */
export interface GenRange {
  /** Points along its crest, world cells, x unwrapped. */
  points: [number, number][];
  /** Its highest summits, metres above sea level. */
  heightM: number;
  /** Its width, km. */
  widthKm: number;
}

export interface GenResult {
  /** Heights for the region (or world), row-major, region width × height. */
  height: Float32Array;
  /** The mountain ranges (whole worlds), and their relief over the land beneath (metres, same layout as `height`). */
  ranges?: GenRange[];
  relief?: Float32Array;
  /** Biome weights at half resolution over `biomeRegion` (half-res grid cells). */
  biome: Uint8Array | null;
  biomeRegion: { x0: number; y0: number; w: number; h: number };
  region: { x0: number; y0: number; w: number; h: number };
  rivers: GenRiver[];
  /**
   * The lakes: on the cells under a lake the level of its water, metres (as `height`); NO_LAKE
   * elsewhere. Same layout as `height`, which under a lake is its bed. None: no lakes.
   */
  lake?: Float32Array;
}

/** The lake layer's value where there is no lake (the editor's NO_WATER). */
export const NO_LAKE = -30000;

export type Progress = (stage: string, fraction: number) => void;

function layoutFor(p: GenParams): Layout {
  if (p.template === 'isle') return 'isle';
  // (the kinds that are a piece of a continent; a planet makes continents of them)
  if (p.template === 'part' || p.template === 'coast' || p.template === 'peninsula' || p.template === 'inland' || p.template === 'crater') return p.template === 'inland' ? 'pangaea' : 'continents';
  if (p.template && p.template !== 'none') return p.template;
  if (p.type === 'pangaea') return 'pangaea';
  if (p.type === 'archipelago') return 'archipelago';
  if (p.type === 'island') return 'mainland';
  return 'continents';
}

/** The presets that are a piece of a continent: land running off the map, at its true size whatever the map's. */
const PIECES: readonly Template[] = ['part', 'coast', 'peninsula', 'inland', 'crater'];

const gauss = (x: number, w: number) => Math.exp(-(x / w) * (x / w));
/** Erodibility for the stream-power law (per √km² of rain-weighted upstream area, per km). */
const ERODE_K = 0.02;
/**
 * Channel steepness by setting, m/km at 1 km² of upstream area: S = U · A^(−θ). Twice the
 * geomorphologists' steepness index ksn (m^0.9, θ = 0.45), which on Earth is a few units on the
 * plains of a craton, 20–80 in hills and old worn ranges (the Appalachians, the Urals), 100–250 in
 * the Alps and the Andes, more in the Himalaya. A range's is scaled by the mountains asked for.
 * (The values hold at any detail: a cell's height is its channel's and the relief hidden inside
 * the cell, see `hiddenRelief`.) Hills: measured on the Earth's relief at 240 m cells, where the
 * land has 100–400 m of relief within 2 km, slopes are 34–44 m/km where 1 km² drains and three
 * to four times that where 0.06 km² does, in the Alps' foothills, Bohemia and Pannonia alike.
 */
const UPLIFT = { level: 1.5, plain: 9, hills: 50, range: 500, old: 125, arc: 210 };
/** A belt's front: where its young uplift, or its old, is this strong the belt begins; and how far in from the front it stands at its full height, km. */
const FRONT_YOUNG = 0.25;
const FRONT_OLD = 0.4;
const FRONT_KM = 8;
/** Foothills reach about this far out before a belt's front, km. */
const FOOT_KM = 28;
/** A belt's ranges are this far apart at the most, km; and how much a trough between two of them rises, as a share of a range. */
const RANGES_KM = 42;
const TROUGH = 0.04;
/** The mean of a belt's rows (ranges, troughs and passes together), as a share of a range. */
const ROWS_MEAN = 0.6;
/** A plain's swells are about this far across, km. */
const SWELL_KM = 9;
/** Hill country's uplands are about this far across, km. */
const UPLAND_KM = 32;
/** The cell the land's fine valleys are carved on, km; and the most cells carved. */
const CARVE_KM = 0.24;
const CARVE_CELLS = 4_400_000;
/** How far soil creeps in a step of the carving, km (decides how closely valleys lie). */
const CREEP_KM = 0.14;
/** Carved land is this much steeper than the sketch of it (its rivers run lower: see `carvedLand`). */
const CARVED_STEEPER = 1.14;
/**
 * Rock, how easily it is cut: its spread (in the logarithm), the breadth of its greatest patches,
 * km; and its beds: their spread, the breadth of the field whose level lines they follow, km, and
 * how many of them cross that field's range.
 */
const ROCK = 1.2;
/** Land this steep (m/km at 1 km²) and steeper shows its rock in full. */
const ROCK_BARE = 45;
const ROCK_KM = 12;
const BEDS = 0.5;
const BEDS_KM = 60;
const BEDS_COUNT = 14;
/** Inside a belt: a bed's breadth across the belt, km, and the beds' spread. */
const STRIKE_KM = 3.2;
const BEDS_BELT = 0.75;
/** The working grid's land is smoothed over this far before its fine valleys are carved, km. */
const START_KM = 2.5;
/** Soil creep rounds the land between valleys over about this far, km: on plains, and on a hill's top. */
const CREEP_PLAIN_KM = 1.2;
const CREEP_HILL_KM = 0.25;
/** Concavity of river profiles (Flint's law); 0.45 is the usual reference value. */
/**
 * How strong the relief laid from real land is to be (see gen/realLand.ts): its spread about the
 * broad land, as a share of the mean height at which land of that steepness stands over the
 * channel that drains the ground the broad land smooths away. (Measured: with it mountains asked
 * for at full strength are as rough as the Earth's young ranges, 350 to 550 m over 8 km.)
 */
const LAID_ROUGH = 0.68;
/** The least relief any land has, m (the levellest plains of the Earth have 4 to 10 m over 8 km). */
const LAID_LEAST = 4;
/**
 * A plain that stands above its rivers is cut by their streams: as much more relief, m, as the
 * Earth's plains have (measured: the Ukraine, the Great Plains, the Kazakh steppe 10 to 27 m over
 * 8 km; the West Siberian lowland 4 to 11); on land that is to have less relief than
 * LAID_PLAIN_UNDER m of its own.
 */
const LAID_PLAIN = 12;
const LAID_PLAIN_UNDER = 60;
/**
 * The library's second level is laid on maps whose cells are under this share of its first
 * level's; and its relief (finer than 2 km) is this share of the first's (finer than 8 km:
 * measured, 0.62 in the Appalachians to 0.78 in the Tian Shan).
 */
const LAID_FINER_UNDER = 0.6;
const LAID_FINER_ROUGH = 0.7;
/** Land is laid from the library on maps whose cells are no more than this many of its first level's. */
const LAID_CELLS_UNDER = 2.2;
/** The laid relief fades out toward the shore, over land this high, m. */
const LAID_SHORE = 40;
/**
 * A great river on gentle land runs over a floor of its own sediment, level from bluff to bluff:
 * there the land is the river's, not the laid relief's. From this much land drained (km², by its
 * rain); the bluffs at least this broad, km; and only where the land is to be no rougher than a
 * few times this (m of relief): in mountains a river takes the valleys the land has.
 */
const LAID_FLOOR_FROM = 500;
const LAID_BLUFF_KM = 1.2;
const LAID_FLOOR_GENTLE = 40;
/**
 * Where two pieces of laid land meet, a valley of one may end against a ridge of the other. The
 * water cuts such a ridge through (see `openHollows`): no deeper than this, m, and no farther
 * than this, km; a hollow deeper than that keeps a level floor.
 */
const LAID_GAP_M = 120;
const LAID_GAP_KM = 40;
/**
 * A spur that stands across a valley is cut through however high, where the way through it is
 * short: a gorge, as deep as this, m, through no more than this, km, its sides no steeper than
 * this (a rise for a run).
 */
const LAID_GORGE_M = 450;
const LAID_GORGE_KM = 1.6;
const LAID_GORGE_SIDE = 0.8;
/** …and on the first level's own cells, where a gap is a valley's breadth: as deep and as far as this. */
const LAID_GAP_FIRST_M = 500;
const LAID_GAP_FIRST_KM = 60;
/**
 * A hollow the water could not open holds a lake where the land is wet enough (rain, as the
 * climate has it) and the ice has been, the hollow at least this broad, km², and filled this
 * deep on average, m. Any other keeps a level floor: what its streams laid down.
 */
const LAID_LAKE_KM2 = 1.5;
const LAID_LAKE_DEEP = 10;
const LAID_LAKE_RAIN = 0.35;
/** …and where the ice has been (the land cold enough: see `iceM`): lake country is the ice's work. */
const LAID_LAKE_ICE = 0.4;
/** A river's floor rises a little from the river to the foot of the slopes, m a km: what the side streams lay down. */
const LAID_FLOOR_RISE = 4;
/** …and no part of a river's floor where the land stands this high, m, over the river: that is a spur, not the valley's bottom. */
const LAID_FLOOR_OVER = 90;
/** …and no river's floor broader than twice this, km (the greatest rivers' floors are tens of km wide: on a map of a few hundred km that would be the whole plain). */
const LAID_FLOOR_MOST = 5;
const THETA = 0.45;
/** A region's relief is carved on its full grid up to this many cells (beyond, on one half as fine). */
const REGION_FULL_CELLS = 4_300_000;
/** Flat maps under this size (km) are a region of a land, made at its true size by the regional generator. */
export const REGION_KM = 3000;
/** A map laid from the Earth is planned on itself as it would be at this many cells of its longer side: the same plan, and so the same land, whatever the map's detail. */
const PLAN_CELLS = 256;
/** Land laid from the Earth is raised by no more than this, where the highest mountains are asked for (see where it is used). */
const EARTH_RAISE = 1.8;
/** More rivers than this are asked for only of a great map (the most a region is given). */
export const MANY_RIVERS = 70;
/** About 35°: steeper hillslopes fail. */
const MAX_SLOPE_M_PER_KM = 700;

/**
 * Evaluate a function of the place on every cell of a grid: of its unit-sphere position, times
 * the world's zoom (noise taken at it has, on a flat map's smaller world, forms as many times
 * smaller: see worldZoom).
 */
function lowField(g: Grid, f: (x: number, y: number, z: number) => number): Float32Array {
  const T = sphereTables(g);
  const Z = worldZoom(g);
  const out = new Float32Array(g.w * g.h);
  for (let j = 0; j < g.h; j++)
    for (let i = 0; i < g.w; i++) out[j * g.w + i] = f(Z * T.cosLat[j] * T.cosLon[i], Z * T.cosLat[j] * T.sinLon[i], Z * T.sinLat[j]);
  return out;
}


/** Hotspot volcanoes splatted onto a grid. */
function splatHotspots(g: Grid, t: Tectonics, seed: number): Float32Array {
  const out = new Float32Array(g.w * g.h);
  const T = sphereTables(g);
  const flanks = new Simplex3(subSeed(seed, 62));
  for (const s of t.hotspots) {
    const lat = Math.asin(s.p[2]);
    const lon = Math.atan2(s.p[1], s.p[0]);
    const rr = (s.radiusKm * 2.6) / g.R;
    let yc: number, xc: number, dy: number, dx: number;
    if (g.proj) {
      if (Math.abs(lon) > Math.PI * 0.95 || Math.abs(lat) > 1.5) continue;
      xc = g.proj.x(lon);
      yc = g.proj.y(lat);
      dx = dy = (s.radiusKm * 2.6) / g.proj.km(yc);
    } else {
      yc = ((Math.PI / 2 - lat) / Math.PI) * g.H;
      xc = ((((lon / (2 * Math.PI)) % 1) + 1) % 1) * g.W;
      dy = (rr / Math.PI) * g.H;
      dx = Math.min(g.W / 2, ((rr / (2 * Math.PI)) * g.W) / Math.max(0.05, Math.cos(lat)));
    }
    const j0 = Math.max(0, Math.floor((yc - dy - g.y0) / g.step));
    const j1 = Math.min(g.h - 1, Math.ceil((yc + dy - g.y0) / g.step));
    const i0 = Math.floor((xc - dx - g.x0) / g.step);
    const i1 = Math.ceil((xc + dx - g.x0) / g.step);
    for (let j = j0; j <= j1; j++)
      for (let ii = i0; ii <= i1; ii++) {
        let i = ii;
        if (g.wrap) i = ((i % g.w) + g.w) % g.w;
        else if (i < 0 || i >= g.w) continue;
        const x = T.cosLat[j] * T.cosLon[i];
        const y = T.cosLat[j] * T.sinLon[i];
        const z = T.sinLat[j];
        const chord = Math.hypot(x - s.p[0], y - s.p[1], z - s.p[2]);
        // (a volcano's foot is no circle: lava ran further on some sides, the sea cut into others)
        const q = (0.9 * g.R) / s.radiusKm;
        const lobed = 1 + 0.38 * flanks.fbm((x - s.p[0]) * q + 31 * s.p[2], (y - s.p[1]) * q + 17 * s.p[0], (z - s.p[2]) * q, 1, 2);
        const v = s.strength * gauss((chord * g.R) / lobed, s.radiusKm);
        const k = j * g.w + i;
        if (v > out[k]) out[k] = v;
      }
  }
  return out;
}

/**
 * Flat maps: land fades out toward the map's edges, so the world sits in a sea instead of being
 * cut off. The sea round the map is a frame between a circle and the map's rectangle, its width
 * wandering, so coasts near the edges are their own and do not follow the map's sides.
 */
function flatEdges(g: Grid, landness: Float32Array, seed: number, crust?: Float32Array): Float32Array {
  const n = new Simplex3(subSeed(seed, 61));
  for (let j = 0; j < g.h; j++)
    for (let i = 0; i < g.w; i++) {
      const u = (g.x0 + (i + 0.5) * g.step) / g.W;
      const v = (g.y0 + (j + 0.5) * g.step) / g.H;
      const se = ((Math.abs(u - 0.5) / 0.5) ** 6 + (Math.abs(v - 0.5) / 0.5) ** 6) ** (1 / 6);
      const out = se - 0.92 + 0.07 * n.fbm(u * 5, v * 5, 0.5, 1, 3);
      const f = smoothstep(-0.06, 0.05, out);
      landness[j * g.w + i] -= 3 * f;
      // (and the continental crust there with it: land cut off by the frame must not leave its
      // crust behind as a broad shallow shelf)
      if (crust) crust[j * g.w + i] *= 1 - f;
    }
  return landness;
}

/**
 * How much of a range an old, worn belt is beside a young one. On a piece of a continent the old
 * belts are ranges too (the Urals, the Appalachians): looked for, and made into range objects.
 */
const OLD_BELT = 0.55;
/**
 * An old belt is as much gentler than a young one of the same making: its relief over some km is
 * about a third of a young range's (measured over 8 km: the Appalachians 130 m, the Urals 90,
 * the Carpathians 175, against 350 to 575 in the Alps, the Caucasus, the Himalaya).
 */
const OLD_STEEP = 0.3;
/**
 * Where an old belt is raised anew, by a noise that wanders over the world (see where it is
 * used): from none of it to all of it. Two fifths of the noise lie above the upper bound, three
 * tenths below the lower.
 */
const ANEW_FROM = -0.14;
const ANEW_TO = 0.06;
/** How old land counts as, for the forms it is given (see gen/realLand.ts): a young belt's, an old belt's, hill country's. */
const AGE_YOUNG = 0.08;
const AGE_OLD = 0.9;
const AGE_HILLS = 0.85;
/**
 * The longest wave of the wandering of a world's plates' edges, km: about a plate's own size (an
 * eighth of the world across; 400 km on the small world about a region, 2000 km on a planet).
 */
const wanderKm = (g: Grid) => clamp((g.proj ? Math.max(g.W, g.H) * (dyKm(g) / g.step) : Math.PI * g.R) / 8, 400, 2000);
/**
 * How far, in world cells, each cell of a grid takes a world's tectonic fields from its own place:
 * a wandering at every scale between `fromKm` and `toKm` (waves of the world's longest, see
 * `wanderKm`, halved again and again), a tenth of each wave's length. On a world the plates' edges, and the mountain fronts
 * and old belts along them, are drawn in straight runs hundreds of km long: nothing on a map of
 * a few hundred km. Moved so, they run as such lines do: in salients and recesses at every scale.
 */
function wander(g: Grid, seed: number, fromKm: number, toKm: number): { dx: Float32Array; dy: Float32Array } {
  // (worked out on a grid no finer than the shortest wave needs, then enlarged)
  const cellKm = dyKm(g);
  const f = Math.max(1, Math.min(8, Math.floor(toKm / (4 * cellKm))));
  const c = f > 1 ? makeGrid(g.W, g.H, g.R, g.step * f, g.wrap ? undefined : { x0: g.x0, y0: g.y0, w: g.w * g.step, h: g.h * g.step }, g.proj) : g;
  const T = sphereTables(c);
  const nx = new Simplex3(subSeed(seed, 81));
  const ny = new Simplex3(subSeed(seed, 82));
  const dx = new Float32Array(c.w * c.h);
  const dy = new Float32Array(c.w * c.h);
  for (let o = 0, km = wanderKm(g); km >= toKm; o++, km /= 2) {
    if (km > fromKm) continue;
    const q = g.R / km;
    for (let j = 0; j < c.h; j++) {
      // (km to world cells)
      const amp = (0.1 * km) / (dyKm(c, j) / c.step);
      for (let i = 0; i < c.w; i++) {
        const x = T.cosLat[j] * T.cosLon[i] * q + o * 13.7;
        const y = T.cosLat[j] * T.sinLon[i] * q - o * 7.1;
        const z = T.sinLat[j] * q + o * 3.3;
        dx[j * c.w + i] += amp * nx.noise(x, y, z);
        dy[j * c.w + i] += amp * ny.noise(x, y, z);
      }
    }
  }
  return c === g ? { dx, dy } : { dx: resample(dx, c, g, 'bspline'), dy: resample(dy, c, g, 'bspline') };
}

/** The fields of a world's tectonics that are drawn on its grid. */
const DRAWN = ['landness', 'crust', 'orogen', 'plateau', 'basin', 'arc', 'trench', 'ridge', 'rift', 'old', 'age', 'active'] as const;

/** Whole-world shape from plate tectonics, retrying plate layouts that don't fit the requested type. */
function worldShape(p: GenParams, layout: Layout, mid: Grid, R: number, progress: Progress, given?: { coarse: Grid; t: Tectonics }, seaAt?: (landness: Float32Array) => number): Shape {
  // The plates move on a grid of their own, coarser than the map: a whole world's, or a flat
  // map's own patch of its planet (the plates are those about the map, of a size to put several
  // on it: a flat map is a world, however large).
  const coarse = given
    ? given.coarse
    : mid.proj
      ? makeGrid(p.W, p.H, R, Math.max(1, Math.max(p.W, p.H) / 320), { x0: 0, y0: 0, w: p.W, h: p.H }, mid.proj)
      : makeGrid(p.W, p.H, R, p.W / 512);
  // (a flat map's world lies in a sea, its land not cut off by the map's edges; but the lands
  // round a sea, on a map of a region's size, run on past them, and so does the land a map is a
  // piece of)
  const framed = !!mid.proj && !given && !(layout === 'innerSea' && worldZoom(mid) > 6);
  let best: Tectonics | null = given?.t ?? null;
  let bestScore = given ? 0 : Infinity;
  progress('Moving tectonic plates', 0);
  const base = given ? null : plateBase(coarse, p.seed);
  for (let a = 0; base && a < 8 && bestScore > 0; a++) {
    progress('Moving tectonic plates', (a + 1) / 9);
    const t = tectonics(coarse, subSeed(p.seed, 100 + a), layout, p.landFraction, base);
    const s = layoutMismatch(coarse, framed ? flatEdges(coarse, t.landness.slice(), p.seed) : t.landness, p.landFraction, layout);
    if (s < bestScore) {
      best = t;
      bestScore = s;
    }
  }
  const t = best!;
  progress('Shaping coasts', 0);
  // (the plates' straight edges made to wander, on every world: see `wander`; a piece's world
  // has it done already; and at the scales finer than the plates' own grid shows too)
  const far = given || p.sketch ? null : wander(coarse, p.seed, Infinity, 3 * dyKm(coarse));
  const fine = mid.step < coarse.step ? wander(mid, p.seed, 3 * dyKm(coarse) - 1e-6, 12 * dyKm(mid)) : null;
  const up = (f: Float32Array) => {
    const moved = far ? resampleMoved(f, coarse, coarse, far.dx, far.dy) : f;
    return fine ? resampleMoved(moved, coarse, mid, fine.dx, fine.dy) : resample(moved, coarse, mid, 'bspline');
  };
  const shape: Shape = {
    landness: up(t.landness),
    crust: up(t.crust),
    orogen: up(t.orogen),
    arc: up(t.arc),
    trench: up(t.trench),
    ridge: up(t.ridge),
    rift: up(t.rift),
    old: up(t.old),
    hot: splatHotspots(mid, t, p.seed),
    plateau: up(t.plateau),
    basin: up(t.basin),
    age: up(t.age),
    active: up(t.active),
  };
  const n = new Simplex3(subSeed(p.seed, 20));
  const T = sphereTables(mid);
  const arch = layout === 'archipelago';
  // island groups: a slow "where" field times a fast "which islands" field
  const groups = arch ? resample(lowField(coarse, (x, y, z) => smoothstep(-0.15, 0.45, n.fbm(x, y + 7, z, 2.6, 3))), coarse, mid, 'bspline') : null;
  // (the place for noise: on a flat map's smaller world its forms are as many times smaller)
  const Z = worldZoom(mid);
  const coastOctaves = Math.max(3, Math.floor(Math.log2((2 * Math.PI) / (4 * radPerCell(mid) * mid.step) / (5.5 * Z))) + 1);
  // fine coastline noise only matters near the coast: estimate where that is first
  const t0 = seaAt ? seaAt(shape.landness) : thresholdForFraction(shape.landness, mid, p.landFraction);
  for (let j = 0; j < mid.h; j++)
    for (let i = 0; i < mid.w; i++) {
      const k = j * mid.w + i;
      const x = Z * T.cosLat[j] * T.cosLon[i];
      const y = Z * T.cosLat[j] * T.sinLon[i];
      const z = Z * T.sinLat[j];
      let L = shape.landness[k];
      if (shape.arc[k] > 0.01) L += (arch ? 0.9 : 0.75) * shape.arc[k] * smoothstep(-0.05, 0.45, n.fbm(x, y, z, 17, 3));
      L += (arch ? 1.1 : 0.95) * shape.hot[k];
      if (arch) L += groups![k] * (0.35 + 0.45 * n.fbm(x, y - 3.3, z, 9, 4));
      // coasts are fractal (Mandelbrot 1967): bays within bays down to the grid's resolution,
      // with fine octaves fading slowly (gain 0.62) like real shorelines, D ≈ 1.1–1.25
      else if (Math.abs(L - t0) < 0.5) L += 0.4 * n.fbm(x + 2.7, y, z, 5.5, coastOctaves, 0.62);
      shape.landness[k] = L;
    }
  if (framed) flatEdges(mid, shape.landness, p.seed, shape.crust);
  return shape;
}

/** Island or archipelago shaped inside a rectangle of the map. */
function regionShape(p: GenParams, mid: Grid): Shape {
  const N = mid.w * mid.h;
  const rnd = mulberry32(subSeed(p.seed, 30));
  const n = new Simplex3(subSeed(p.seed, 31));
  const T = sphereTables(mid);
  const span = Math.max(mid.w, mid.h);
  const f = (2 * Math.PI) / (span * mid.step * radPerCell(mid)); // one wavelength across the region
  const s: Shape = {
    landness: new Float32Array(N),
    crust: new Float32Array(N),
    orogen: new Float32Array(N),
    arc: new Float32Array(N),
    trench: new Float32Array(N),
    ridge: new Float32Array(N),
    rift: new Float32Array(N),
    old: new Float32Array(N),
    hot: new Float32Array(N),
  };
  const ang = rnd() * Math.PI;
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const elong = 0.55 + 0.4 * rnd();
  const blobs: [number, number, number][] = [];
  if (p.type === 'archipelago') {
    const count = 6 + Math.floor(rnd() * 9);
    for (let b = 0; b < count; b++) blobs.push([0.15 + 0.7 * rnd(), 0.15 + 0.7 * rnd(), 0.04 + 0.09 * rnd()]);
  }
  const arcR = 0.5 + rnd() * 0.6;
  const arcC: [number, number] = [0.5 + Math.cos(ang) * arcR, 0.5 + Math.sin(ang) * arcR];
  for (let j = 0; j < mid.h; j++)
    for (let i = 0; i < mid.w; i++) {
      const k = j * mid.w + i;
      const x = T.cosLat[j] * T.cosLon[i];
      const y = T.cosLat[j] * T.sinLon[i];
      const z = T.sinLat[j];
      const u = (i + 0.5) / mid.w - 0.5;
      const v = (j + 0.5) / mid.h - 0.5;
      const edge = Math.min(0.5 - Math.abs(u), 0.5 - Math.abs(v));
      const fade = smoothstep(0.02, 0.14, edge);
      const warp = 0.18 * n.fbm(x, y, z, f * 1.3, 3);
      if (p.type === 'island') {
        const a = (u * ca + v * sa) / 0.5;
        const b = (-u * sa + v * ca) / (0.5 * elong);
        const d = Math.hypot(a, b) + warp;
        s.crust[k] = 1 - smoothstep(0.3, 0.95, d);
        // a mountain spine along the long axis
        const spine = Math.abs(b + 0.25 * n.fbm(x, y, z, f * 1.1, 2)) * elong;
        s.orogen[k] = gauss(spine, 0.13) * s.crust[k] * (0.55 + 0.45 * n.fbm(x + 4, y, z, f * 2, 2));
        s.landness[k] = s.crust[k] + 0.22 * n.fbm(x + 2.7, y, z, f * 3.5, 5) + 0.2 * s.orogen[k];
      } else {
        let best = 0;
        for (const [bx, by, br] of blobs) best = Math.max(best, gauss(Math.hypot(u + 0.5 - bx, v + 0.5 - by) + warp * 0.4, br));
        const arcD = Math.abs(Math.hypot(u + 0.5 - arcC[0], v + 0.5 - arcC[1]) - arcR);
        s.arc[k] = gauss(arcD, 0.035) * smoothstep(-0.05, 0.45, n.fbm(x, y, z, f * 9, 3));
        s.crust[k] = best * 0.5;
        s.landness[k] = best * 0.8 + 0.28 * n.fbm(x + 2.7, y, z, f * 4, 5) + 0.7 * s.arc[k];
      }
      s.landness[k] = s.landness[k] * fade - (1 - fade) * 0.8;
    }
  return s;
}

/** Densify a polyline to points at most `step` cells apart. */
function densify(pts: [number, number][], step: number): [number, number][] {
  const out: [number, number][] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let s = 1; s <= n; s++) out.push([ax + ((bx - ax) * s) / n, ay + ((by - ay) * s) / n]);
  }
  return out;
}

/**
 * Cut each river's bed into the full-resolution heights (metres above sea):
 * the bed never rises from source to mouth, and a shallow valley follows it.
 */
export function carveRivers(g: Grid, height: Float32Array, rivers: GenRiver[], cellKm: number, water?: Float32Array | null) {
  // the bed follows the terrain as it was, not the trench already cut behind it
  // (`water`: land laid from the Earth has its valleys already. Its rivers are cut no trench:
  // only what stands in a river's way above its water is cut down to it, the water's level being
  // the land with its small hollows full, as the rivers were traced; a pool under a river stays)
  const terrain = water ?? height.slice();
  for (const r of rivers) {
    // a river ends where it first reaches the sea (fine coastlines can cut it short of its traced mouth)
    const end = r.points.findIndex(([x, y]) => sampleAt(terrain, g, x, y) <= 0);
    if (end >= 0) r.points = r.points.slice(0, end + 1);
  }
  // twice: the second pass lets every river meet the beds cut near it by the others
  for (let pass = 0; pass < 2; pass++) for (const r of rivers) {
    const widthCells = r.widthKm / cellKm;
    const radius = water ? 1.3 : Math.min(4, 1.6 + widthCells * 0.7);
    const depth = water ? 0 : 4 + 3 * widthCells;
    let bed = Infinity;
    for (const [x, y] of densify(r.points, 0.5)) {
      // the river's own end was trimmed above; a dip into a narrow strait on the way is just skipped
      if (sampleAt(terrain, g, x, y) <= 0) continue;
      // the lowest cell under the river, so no pocket beside the bed sits below it
      let here = Infinity;
      for (let dj = 0; dj <= 1; dj++)
        for (let di = 0; di <= 1; di++) {
          let i = Math.floor(x - g.x0 - 0.5) + di;
          const j = Math.min(g.h - 1, Math.max(0, Math.floor(y - g.y0 - 0.5) + dj));
          if (g.wrap) i = ((i % g.w) + g.w) % g.w;
          else i = Math.min(g.w - 1, Math.max(0, i));
          // a deeper bed already cut beside us (another river) pulls ours down to meet it
          const v = Math.min(terrain[j * g.w + i], height[j * g.w + i] + depth);
          if (v > 0 && v < here) here = v;
        }
      if (here === Infinity) continue;
      bed = Math.min(bed, here);
      const cut = Math.max(1, bed - depth);
      const ci = Math.floor(x - g.x0);
      const cj = Math.floor(y - g.y0);
      const R = Math.ceil(radius);
      for (let dj = -R; dj <= R; dj++) {
        const j = cj + dj;
        if (j < 0 || j >= g.h) continue;
        for (let di = -R; di <= R; di++) {
          let i = ci + di;
          if (g.wrap) i = ((i % g.w) + g.w) % g.w;
          else if (i < 0 || i >= g.w) continue;
          const k = j * g.w + i;
          const v = height[k];
          if (v <= 0 || v <= cut) continue;
          // a flat bed about a cell wide, then the valley sides
          const d = Math.hypot(g.x0 + ci + di + 0.5 - x, g.y0 + j + 0.5 - y);
          if (d >= radius) continue;
          const sideT = Math.max(0, d - 0.8) / Math.max(0.01, radius - 0.8);
          height[k] = Math.min(v, cut + sideT * sideT * (v - cut));
        }
      }
    }
    // The bed itself never rises, cell by cell along the course: the side of a cut made farther
    // down lowers the cells above it by how near they lie, not by their order along the river
    // (where a steep course doubles back, a cell could be left higher than the one before it).
    let low = Infinity;
    if (!water) for (const [x, y] of r.points) {
      let i = Math.floor(x - g.x0);
      const j = Math.min(g.h - 1, Math.max(0, Math.floor(y - g.y0)));
      if (g.wrap) i = ((i % g.w) + g.w) % g.w;
      else i = Math.min(g.w - 1, Math.max(0, i));
      const k = j * g.w + i;
      if (height[k] <= 0) continue;
      if (height[k] > low) height[k] = low;
      else low = height[k];
    }
  }
}

/** Biome weights from climate, relief and water (rivers, flow, coasts). */
function paintBiomes(
  p: GenParams,
  mid: Grid,
  h: Float32Array,
  clim: Climate,
  coastKm: Float32Array,
  flow: Float32Array,
  maxFlow: number,
  rivers: GenRiver[],
  bg: { x0: number; y0: number; w: number; h: number },
  /** The finished land, where it is finer than the working grid's sketch: heights (m above the sea) over the region `x0, y0, w, h` of world cells of `km` km. */
  fine?: { height: Float32Array; x0: number; y0: number; w: number; h: number; km: number } | null,
): Uint8Array {
  const N = mid.w * mid.h;
  // round watered fields, whatever the climate (a drawn layout)
  const fields = p.plan?.oases ? new Uint8Array(bg.w * bg.h) : null;
  if (fields)
    for (const q of p.plan!.oases!) {
      const cx = (q.u * p.W) / 2;
      const cy = (q.v * p.H) / 2;
      const r = q.rKm / (2 * p.flat!.cellKm!);
      for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(bg.h - 1, Math.ceil(cy + r)); j++)
        for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(bg.w - 1, Math.ceil(cx + r)); i++) if (Math.hypot(i + 0.5 - cx, j + 0.5 - cy) <= r) fields[j * bg.w + i] = 1;
    }
  // slope (m per km) on the working grid
  const slope = new Float32Array(N);
  for (let j = 0; j < mid.h; j++) {
    // (a cell's true size: on a flat map's region it is a fraction of a km)
    const dy = dyKm(mid, j);
    const dx = dxKm(mid, j);
    for (let i = 0; i < mid.w; i++) {
      const k = j * mid.w + i;
      const l = mid.wrap ? j * mid.w + ((i - 1 + mid.w) % mid.w) : j * mid.w + Math.max(0, i - 1);
      const r = mid.wrap ? j * mid.w + ((i + 1) % mid.w) : j * mid.w + Math.min(mid.w - 1, i + 1);
      const u = Math.max(0, j - 1) * mid.w + i;
      const d = Math.min(mid.h - 1, j + 1) * mid.w + i;
      slope[k] = Math.hypot((Math.max(0, h[r]) - Math.max(0, h[l])) / (2 * dx), (Math.max(0, h[d]) - Math.max(0, h[u])) / (2 * dy));
    }
  }
  // distance to the nearest river, and how big that river is
  const onRiver = new Uint8Array(N);
  const size = new Float32Array(N);
  for (const r of rivers)
    for (const [x, y] of densify(r.points, mid.step * 0.5)) {
      let i = Math.floor((x - mid.x0) / mid.step);
      const j = Math.floor((y - mid.y0) / mid.step);
      if (mid.wrap) i = ((i % mid.w) + mid.w) % mid.w;
      if (i < 0 || i >= mid.w || j < 0 || j >= mid.h) continue;
      const k = j * mid.w + i;
      onRiver[k] = 1;
      size[k] = Math.max(size[k], r.widthKm);
    }
  const riv = distanceField(mid, onRiver, 2000);
  const patchN = new Simplex3(subSeed(p.seed, 70));
  // on a region a few hundred km across: fields and the reach of rivers and the sea at their own
  // size (a planet's cells are 11 km; there, they are the size of a few of them)
  const regional = !!p.flat?.cellKm;
  const riverKm = regional ? 12 : 110;
  const bigRiverKm = regional ? 8 : 75;
  const coastReachKm = regional ? 20 : 90;
  const patchF = regional ? 1600 : 40;
  const out = new Uint8Array(bg.w * bg.h * BIOME_CHANNELS);
  const wts = new Float32Array(BIOME_CHANNELS);
  const logMax = Math.log(maxFlow);
  for (let j = 0; j < bg.h; j++)
    for (let i = 0; i < bg.w; i++) {
      const wx = (bg.x0 + i) * 2 + 1;
      const wy = (bg.y0 + j) * 2 + 1;
      // nearest working-grid cell for the discrete fields
      let mi = Math.floor((wx - mid.x0) / mid.step);
      const mj = Math.min(mid.h - 1, Math.max(0, Math.floor((wy - mid.y0) / mid.step)));
      mi = mid.wrap ? ((mi % mid.w) + mid.w) % mid.w : Math.min(mid.w - 1, Math.max(0, mi));
      const mk = mj * mid.w + mi;
      // coastal lowlands sit only metres above the sea: land if either the cell or its neighbourhood is
      let e = sampleAt(h, mid, wx, wy);
      // The cover lies on the land as it was finished, not as it was sketched: a valley cut into
      // a range is as much warmer than the crest over it as it is lower (forest up the valley,
      // rock and snow on the crests), and its floor is level where the sketch had a slope.
      let warmer = 0;
      let steep = slope[mk];
      if (fine) {
        const fi = Math.floor(wx - 1 - fine.x0);
        const fj = Math.floor(wy - 1 - fine.y0);
        if (fi >= 0 && fj >= 0 && fi + 1 < fine.w && fj + 1 < fine.h) {
          const fk = fj * fine.w + fi;
          const a = fine.height[fk];
          const b = fine.height[fk + 1];
          const c = fine.height[fk + fine.w];
          const d = fine.height[fk + fine.w + 1];
          const here = (a + b + c + d) / 4;
          if (Math.max(a, b, c, d) <= 0) continue;
          const sketched = Math.max(1, e, h[mk]);
          e = Math.max(1, here);
          warmer = ((sketched - e) / 1000) * 6.5;
          // (over some cells about, as the sketch's slope is over a cell of its own)
          const r = Math.max(1, Math.round(mid.step / 2));
          const i0 = Math.max(0, fi - r);
          const i1 = Math.min(fine.w - 1, fi + 1 + r);
          const j0 = Math.max(0, fj - r);
          const j1 = Math.min(fine.h - 1, fj + 1 + r);
          const up = (v: number) => Math.max(0, v);
          steep = Math.hypot((up(fine.height[fj * fine.w + i1]) - up(fine.height[fj * fine.w + i0])) / ((i1 - i0) * fine.km), (up(fine.height[j1 * fine.w + fi]) - up(fine.height[j0 * fine.w + fi])) / ((j1 - j0) * fine.km));
        } else {
          if (e <= 0 && h[mk] <= 0) continue;
          e = Math.max(e, h[mk], 1);
        }
      } else {
        if (e <= 0 && h[mk] <= 0) continue;
        e = Math.max(e, h[mk], 1);
      }
      const dRiver = riv.dist[mk];
      const bigness = riv.near[mk] >= 0 ? smoothstep(3, 9, size[riv.near[mk]]) : 0;
      const lat = latOf(mid, wy);
      const lon = lonOf(mid, wx);
      biomeWeights(
        {
          t: sampleAt(clim.temp, mid, wx, wy) + warmer,
          // (a drawn layout: moisture uneven at every scale, wetter along rivers, so forest gives way to
          // steppe through groves and strips, not along one edge)
          r: p.plan
            ? sampleAt(clim.rain, mid, wx, wy) * (1 + 0.5 * patchN.fbm((wx * p.flat!.cellKm!) / 350, (wy * p.flat!.cellKm!) / 350, 5.5, 1, 5, 0.6)) + 0.3 * Math.exp(-dRiver / 16)
            : sampleAt(clim.rain, mid, wx, wy),
          elev: e,
          slope: steep,
          flow: flow[mk] > 1 ? Math.max(0, Math.log(flow[mk]) / logMax) : 0,
          river: Math.exp(-dRiver / riverKm),
          bigRiver: Math.exp(-dRiver / bigRiverKm) * bigness,
          // (as far, for the farmland a coast draws, as 90 km on a planet)
          coast: coastKm[mk] * (90 / coastReachKm),
          patch: 0.5 + 0.5 * patchN.fbm(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat), patchF, 2),
          dry: sampleAt(clim.dry, mid, wx, wy),
        },
        wts,
      );
      if (fields?.[j * bg.w + i]) {
        wts.fill(0);
        wts[BIOME_FARM] = 1;
      }
      let total = 0;
      for (let c = 0; c < BIOME_CHANNELS; c++) total += wts[c];
      total = Math.max(1, total);
      const o = (j * bg.w + i) * BIOME_CHANNELS;
      for (let c = 0; c < BIOME_CHANNELS; c++) out[o + c] = (wts[c] / total) * 235;
    }
  return out;
}

/**
 * A waterless world: the old ocean floors become lowland basins between 20 m
 * and the old coastline (now 400 m up), and the land keeps its own relief on
 * top, so mountains stay mountains. The mid grid `h` is changed in place; the
 * returned function applies the same mapping to other heights.
 */
function dryOut(h: Float32Array, maxE: number): (v: number) => number {
  const BASIN = 20;
  const SHORE = 400;
  let lo = -1;
  let hi = 1;
  for (const v of h) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  // land rises from the old shore; squeeze it only if it would pass the summit height
  const up = Math.min(1, (maxE * 0.95 - SHORE) / hi);
  const f = (v: number) => (v <= 0 ? BASIN + (SHORE - BASIN) * (1 - v / lo) : SHORE + v * up);
  for (let i = 0; i < h.length; i++) h[i] = f(h[i]);
  return (v) => Math.max(5, f(v));
}

/**
 * Biomes of a waterless world. Sand: dune seas in the basins and lowlands,
 * bare rock on slopes and in outcrops across the highlands. Snow: snowfields,
 * with bare rock and ground on slopes and in broad windswept patches.
 */
function paintSurface(p: GenParams, mid: Grid, h: Float32Array, bg: { x0: number; y0: number; w: number; h: number }): Uint8Array {
  const out = new Uint8Array(bg.w * bg.h * BIOME_CHANNELS);
  const n = new Simplex3(subSeed(p.seed, 71));
  const dy = dyKm(mid);
  const sand = p.surface === 'sand';
  // highlands: the upper part of the relief (the old continents)
  const sorted = Float32Array.from(h).sort();
  const q50 = sorted[Math.floor(sorted.length * 0.5)];
  const q80 = sorted[Math.floor(sorted.length * 0.8)];
  for (let j = 0; j < bg.h; j++)
    for (let i = 0; i < bg.w; i++) {
      const wx = (bg.x0 + i) * 2 + 1;
      const wy = (bg.y0 + j) * 2 + 1;
      // slope (m per km) from the working grid, a cell apart each way
      const st = mid.step;
      const e = sampleAt(h, mid, wx, wy);
      const gx = (sampleAt(h, mid, wx + st, wy) - sampleAt(h, mid, wx - st, wy)) / (2 * dy);
      const gy = (sampleAt(h, mid, wx, wy + st) - sampleAt(h, mid, wx, wy - st)) / (2 * dy);
      const slope = Math.hypot(gx, gy);
      const lat = latOf(mid, wy);
      const lon = lonOf(mid, wx);
      const x = Math.cos(lat) * Math.cos(lon);
      const y = Math.cos(lat) * Math.sin(lon);
      const z = Math.sin(lat);
      // broad patches with ragged edges
      const patch = 0.5 + 0.5 * (0.7 * n.fbm(x, y, z, 3.5, 4) + 0.3 * n.fbm(x + 4.1, y, z, 16, 2));
      const steep = smoothstep(6, 26, slope);
      const high = smoothstep(q50, q80, e);
      const bare = sand ? Math.max(steep, high * smoothstep(0.52, 0.68, patch) * 0.9) : Math.max(steep * 0.9, smoothstep(0.56, 0.7, patch) * (0.55 + 0.35 * high));
      const o = (j * bg.w + i) * BIOME_CHANNELS;
      out[o + (sand ? BIOME_DESERT : BIOME_SNOW)] = (1 - bare) * 235;
      out[o + BIOME_ROCK] = bare * 235;
    }
  return out;
}

/** Lines cut to a rectangle (the parts of them inside it, each of two points and more). */
function withinMap<L extends { points: [number, number][] }>(lines: L[], x0: number, y0: number, w: number, h: number): L[] {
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
type LakeKind = 'pocket' | 'rift' | 'basin' | 'crater';

/** A meteorite's crater: its middle (a point on the unit sphere), its radius and how fresh it is (1: new, 0: worn away). */
interface Crater {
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
function stampCraters(g: Grid, craters: Crater[], seed: number, land: Uint8Array, lakeId: Int32Array, lakeKind: LakeKind[], lakeDeep: (number | undefined)[]) {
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

/** The land about a working grid, worked out on a coarser one: what the grid's edge takes from it. */
interface Outer {
  g: Grid;
  /** Heights, m. */
  h: Float32Array;
  d: Drainage;
  /** Its channels' height over what is built, m (and without the young ranges). */
  rel: Float32Array;
  relB: Float32Array | null;
  /** What each cell's river carries: as the valleys are cut by it, and as the rain gives it. */
  flowE: Float32Array;
  flow: Float32Array;
  /** How moist the air is over each cell (a flat world with a prevailing wind). */
  air: Float32Array | null;
}

/**
 * Generate a world (or land inside a region). `progress` reports stages for
 * the busy indicator.
 */
export function generate(p: GenParams, progress: Progress = () => {}): GenResult {
  const run = stages(p, progress, null);
  let r = run.next();
  while (!r.done) r = run.next(undefined);
  return r.value;
}

/** What only the judge's rig says of how a map's land is taken from the Earth (see gen/pieces.ts). */
export interface EarthOptions {
  /** Pieces only of this part of the Earth, 0..3. */
  fold?: number;
  /** Ground no piece may touch. */
  withheld?: (lat: number, lon: number) => boolean;
  /** Told where the pieces a map is laid of lie on the Earth (their middles, degrees); and given the land as laid, with the map's rectangle on its canvas (cells) and the plan it was laid for (heights on cells of the canvas's size, `w` of them a row; NaN where the plan says nothing). */
  laid?: (pieces: { lat: number; lon: number }[], whole: { laid: Laid; map: { x0: number; y0: number; x1: number; y1: number }; wanted: { h: Float32Array; w: number } }) => void;
  /** The land as it is laid, its hollows neither opened nor filled (to tell what the land's making costs from what its water does). */
  bare?: boolean;
}

/** Is a map of these settings one whose land is laid of pieces of the real Earth, the Earth's library being at hand? */
export const fromEarth = (p: GenParams): boolean => !!earth() && earthSized(p);

/**
 * A map whose land is the real Earth's: whole pieces of it, found to fit the map's own geography
 * (its plan: where land and sea lie, how high the land stands), sewn, and read at the map's cells
 * from open elevation tiles (`fetchTile`: see gen/tiles.ts). Its climate, lakes, rivers and land
 * cover are then worked out on that land. Where a map is not of that kind (see `fromEarth`), or
 * the tiles cannot be had, the map is the generator's own, as `generate` makes it.
 */
export async function generateOnEarth(p: GenParams, progress: Progress, fetchTile: TileFetch, options: EarthOptions = {}): Promise<GenResult> {
  const e = earth();
  if (!e || !fromEarth(p)) return generate(p, progress);
  // the plan: the generator's own map of these settings, as it would be at PLAN_CELLS cells
  const k = PLAN_CELLS / Math.max(p.W, p.H);
  const even = (v: number) => Math.max(32, Math.round((v * k) / 2) * 2);
  let from: Draft | null = null;
  const plan = stages({ ...p, W: even(p.W), H: even(p.H), flat: { ...p.flat!, cellKm: p.flat!.cellKm! / k }, realism: 'easy', rivers: 0, biomes: false, region: null }, (stage, f) => progress(stage, f), { options, draft: (d) => (from = d) });
  for (let r = plan.next(); !r.done; r = plan.next(undefined));
  if (!from) return generate(p, progress);
  try {
    const run = stages(p, progress, { options, from });
    let r = run.next();
    while (!r.done) r = run.next(await readJobs(e, r.value, fetchTile, (f) => progress('Reading the land', f)));
    return r.value;
  } catch (err) {
    // (no piece of the Earth fits some part of this map's plan: the land is the generator's own)
    if (err instanceof NoPiece) return generate(p, progress);
    throw err;
  }
}

/** The generator's own map of some settings at PLAN_CELLS cells, as far as its land's first draft: the plan a land of the Earth is laid by. */
interface Draft {
  /** The cell's side, km. */
  cellKm: number;
  /** The world's size and where on it the map lies, cells. */
  WW: number;
  WH: number;
  ox: number;
  oy: number;
  /** The working grid: its corner on the world, its size, its heights (m; the sea below zero). */
  x0: number;
  y0: number;
  w: number;
  h: number;
  land: Float32Array;
  /** How moist the air is that comes to the map from the world about it, at a point of the world (0..1 each way); null where no world is made about the map. */
  air: ((u: number, v: number) => number) | null;
}

/** How a map is being made with the Earth: its plan asked for (`draft` is given it), or the plan given (`from`). */
interface OnEarth {
  options: EarthOptions;
  draft?: (d: Draft) => void;
  from?: Draft;
}

/**
 * A map's making, in stages. With the Earth (`on.from`) it stops once, when it knows which cells
 * of which places it needs, and goes on when given them (or undefined: they could not be had).
 */
function* stages(p: GenParams, progress: Progress, on: OnEarth | null): Generator<Job[], GenResult, Float32Array[] | undefined> {
  let R = p.radiusKm ?? 6371;
  const realism: Realism = p.realism ?? 'easy';
  const whole = !p.region || p.type === 'continents' || p.type === 'pangaea';
  // A flat map is a world of its own, generated as a planet is, on a patch of a virtual one: a
  // great map, and a small one of islands or of lands round a sea (a small world, its plates and
  // belts small in proportion). A piece of a continent on a map of a region's size (under
  // REGION_KM across), and a map made from a drawn plan, are generated by the regional generator.
  const flatKm = p.flat?.cellKm ? Math.max(p.W, p.H) * p.flat.cellKm : 0;
  const small = !!p.flat?.cellKm && whole && !p.sketch && !p.surface && flatKm < REGION_KM && PIECES.includes(p.template ?? 'none');
  // (a map made from a drawn plan is the regional generator's)
  const regional = !!p.flat?.cellKm && whole && !p.sketch && !p.surface && !!p.plan;
  // A piece of a continent, on a map of a region's size: the map is a window on a world made
  // about it, several times its size, its plates and belts of their true size (see gen/window.ts).
  const piece = small && !regional ? (p.template as Piece) : null;
  const layout = layoutFor(p);
  // the world's size in cells (the map's own, but for a piece's world), and where the map lies on it
  let WW = p.W;
  let WH = p.H;
  let ox = 0;
  let oy = 0;
  // flat maps are a conformal patch of a virtual planet; their grids never wrap
  let spanLon = p.flat ? (p.flat.spanLonDeg * Math.PI) / 180 : 0;
  if (piece) {
    // (six times the map across, and no less than a world with room for a continent and its sea)
    const worldKm = clamp(6 * flatKm, 3600, 9000);
    WW = WH = Math.round(worldKm / p.flat!.cellKm! / 2) * 2;
    spanLon = worldKm / R;
  } else if (p.flat?.cellKm && !regional) {
    // the patch at its true size on the planet, while a Mercator patch can hold it (its top and
    // bottom no nearer the poles than 70°, its width short of the whole way round); a map
    // greater than that lies on a planet as much greater
    spanLon = Math.min((p.W * p.flat.cellKm) / R, 5.5, (3.47 * p.W) / p.H);
    R = (p.W * p.flat.cellKm) / spanLon;
  }
  const proj = p.flat ? mercatorPatch(WW, WH, R, spanLon) : undefined;
  let given: { coarse: Grid; t: Tectonics } | undefined;
  if (piece && on?.from) {
    // (the map lies on its world where its plan was made: see `Draft`)
    const times = on.from.cellKm / p.flat!.cellKm!;
    ox = Math.max(0, Math.min(WW - p.W, Math.round((on.from.ox * times) / 2) * 2));
    oy = Math.max(0, Math.min(WH - p.H, Math.round((on.from.oy * times) / 2) * 2));
  } else if (piece) {
    progress('Moving tectonic plates', 0);
    const coarse = makeGrid(WW, WH, R, WW / 320, { x0: 0, y0: 0, w: WW, h: WH }, proj);
    const base = plateBase(coarse, p.seed);
    let found = { x: 0, y: 0, mismatch: Infinity };
    // (one map in six is of a quiet land, without mountains; the rest have a range to show)
    const quiet = subSeed(p.seed, 441) % 6 === 0;
    // (a few worlds are tried: the first with a place that keeps the preset's promise well is taken)
    for (let a = 0; a < 5 && found.mismatch > 0.12; a++) {
      progress('Moving tectonic plates', (a + 1) / 6);
      const t = tectonics(coarse, subSeed(p.seed, 100 + a), layout, 0.29, base);
      // (its plates' straight edges made to wander: see `wander`)
      const far = wander(coarse, p.seed, Infinity, 3 * dyKm(coarse));
      for (const name of DRAWN) t[name] = resampleMoved(t[name], coarse, coarse, far.dx, far.dy);
      // (the land as the map will have it: with its coasts' bays and capes, its arcs and volcanoes)
      const drawn = worldShape(p, layout, coarse, R, () => {}, { coarse, t }, (f) => thresholdForFraction(f, coarse, 0.29)).landness;
      const sea = thresholdForFraction(drawn, coarse, 0.29);
      const fields = { w: coarse.w, h: coarse.h, land: Float32Array.from(drawn, (v) => v - sea), raised: Float32Array.from(t.orogen, (v, k) => Math.max(v, OLD_BELT * t.old[k])) };
      const win = findWindow(fields, p.W / coarse.step, p.H / coarse.step, piece, subSeed(p.seed, 200 + a), quiet);
      if (win.mismatch < found.mismatch) {
        found = win;
        given = { coarse, t };
      }
    }
    ox = Math.max(0, Math.min(WW - p.W, Math.round((found.x * coarse.step) / 2) * 2));
    oy = Math.max(0, Math.min(WH - p.H, Math.round((found.y * coarse.step) / 2) * 2));
  }
  // (the part of the world to make, in the world's cells: the whole map, or the part of it in view)
  const rx0 = whole ? ox : Math.max(0, Math.floor(p.region!.x0));
  const ry0 = whole ? oy : Math.max(0, Math.floor(p.region!.y0));
  const rw = whole ? p.W : Math.max(16, Math.min(p.W, Math.ceil(p.region!.x1 - p.region!.x0)));
  const rh = whole ? p.H : Math.max(16, Math.min(p.H - ry0, Math.ceil(p.region!.y1 - p.region!.y0)));
  const region = whole ? (proj ? { x0: ox, y0: oy, w: p.W, h: p.H } : undefined) : { x0: rx0, y0: ry0, w: rw, h: rh };
  const G = (step: number) => makeGrid(WW, WH, R, step, region, proj);
  // (the working grid: about a thousand cells across at the most. The land's fine valleys are
  // carved on the map's own grid afterwards; a working grid finer than that only costs time, and
  // makes maps of one land differ with their detail)
  const midStep = Math.max(rw, rh) >= 1024 ? Math.max(2, 2 ** Math.ceil(Math.log2(Math.max(rw, rh) / 1024))) : 1;
  // A piece's working grid reaches a little past the map: the land runs on beyond the frame, and
  // what is worked out at a grid's very edge (where its water leaves it) is not for the map.
  const apron = piece ? Math.max(32, Math.round((0.1 * Math.max(p.W, p.H)) / 8) * 8) : 0;
  const work = apron
    ? (() => {
        const x0 = Math.max(0, ox - apron);
        const y0 = Math.max(0, oy - apron);
        return { x0, y0, w: Math.min(WW, ox + p.W + apron) - x0, h: Math.min(WH, oy + p.H + apron) - y0 };
      })()
    : region;
  const mid = makeGrid(WW, WH, R, midStep, work, proj);
  const N = mid.w * mid.h;
  // a region at its true size (a flat map up to a few thousand km)
  // (on the full grid when it is not too big: its valleys as fine as the map can hold)
  // (its relief on the full grid when that is not too big: valleys as fine as the map holds; its
  // climate, rivers and biomes on the working grid)
  if (regional) return generateRegion(p, p.W * p.H <= REGION_FULL_CELLS ? G(1) : G(2), mid, G(1), progress);

  // ---- shape: where land goes (on a working grid: the map's own, or the land about a piece of a
  // continent; `tGiven`: the sea's level, where it is already known; `win`: the part of the grid
  // that is the map, where the grid reaches past it)
  // Low, gently uplifted land is shaped more by soil creep than by rivers (a low Péclet number,
  // Perron et al. 2009): plains come out smooth, a hill's top rounded, ranges stay sharp. Over a
  // length on the ground: nothing on a grid whose cells are greater than it.
  const creepOver = (g: Grid, hh: Float32Array, isLand: Uint8Array, u: Float32Array) => {
    const cell = dyKm(g);
    if (cell < CREEP_PLAIN_KM) {
      const far = blurKm(hh, g, CREEP_PLAIN_KM, 2);
      for (let k = 0; k < hh.length; k++) if (isLand[k]) hh[k] = Math.max(2, hh[k] + (1 - smoothstep(10, 70, u[k])) * 0.7 * (far[k] - hh[k]));
    }
    if (cell < CREEP_HILL_KM) {
      const near = blurKm(hh, g, CREEP_HILL_KM, 2);
      for (let k = 0; k < hh.length; k++) if (isLand[k]) hh[k] = Math.max(2, hh[k] + 0.6 * (near[k] - hh[k]));
    }
  };
  // flat maps: a band of climate around the chosen latitude instead of the patch's own latitudes
  const climateLat =
    proj && p.flat
      ? (lat: number) => {
          // (from the map's top to its bottom, wherever the map lies on its patch)
          const middle = proj.lat(oy + p.H / 2);
          return ((p.flat!.climateLatDeg + ((lat - middle) / Math.max(1e-6, proj.lat(oy) - middle)) * (p.flat!.climateSpanDeg / 2)) * Math.PI) / 180;
        }
      : undefined;
  /** The climate's settings (`inflow`: the air that comes in over a grid's edge, where it is known). */
  const climOptsOf = (inflow?: (i: number, j: number) => number) => ({ warmth: p.warmth ?? 0, wetness: p.wetness ?? 0, winds: true, seed: subSeed(p.seed, 50), climateLat, wind: p.flat ? p.wind : undefined, rainBlurKm: p.flat ? 60 : 140, inflow });
  let beltGain = 1;
  // (whether the map's land is laid from the library of real land: see `realLand`)
  const willLay = !!proj && whole && !p.surface && !!landLibrary()?.levels[0] && (p.flat?.cellKm ?? Infinity) <= LAID_CELLS_UNDER * landLibrary()!.levels[0].cellKm;
  // (a meteorite's crater on the map's working grid, where one fell: see `stampCraters`)
  let struck: ReturnType<typeof stampCraters> | null = null;
  // (`about`: makes the land about the grid, once the sea's level is known)
  const shapeStage = (mid: Grid, tGiven: number | null, win: Grid | null, about?: (t: number) => void): { s: Shape; t: number; land: Uint8Array; coastKm: Float32Array; lakeId: Int32Array; lakeKind: LakeKind[]; lakeDeep: (number | undefined)[] } => {
    const N = mid.w * mid.h;
    // (lakes: on the map's own land; the land about a piece is worked out without)
    const lakesHere = whole && !p.sketch && !p.surface && tGiven === null;
    const lakeId = new Int32Array(N).fill(-1);
    const lakeKind: LakeKind[] = [];
    const mapKm2 = mid.proj ? p.W * p.H * (dyKm(mid) / mid.step) ** 2 : 4 * Math.PI * R * R;
    // (the sea's level gives the share of land asked for on the map itself)
    const seaAt = (f: Float32Array, fraction: number) => {
      if (tGiven !== null) return tGiven;
      const on = win ? resample(f, mid, win, 'catmull') : f;
      // (land all over: the sea below the lowest of it)
      if (fraction >= 0.995 && win) return on.reduce((a, v) => Math.min(a, v), Infinity) - 0.05;
      return thresholdForFraction(on, win ?? mid, fraction);
    };
    const s = p.sketch ? sketchShape(p.sketch, mid, p.seed) : whole ? worldShape(p, layout, mid, R, progress, given, (f) => seaAt(f, p.landFraction)) : regionShape(p, mid);
    // A map shows its mountains at their full strength: its strongest belt is a range as high as
    // the mountains asked for, whatever plates happened to meet on it (and on a piece of a
    // continent, wherever on its world the map lies).
    let t = p.sketch ? 0 : seaAt(s.landness, p.landFraction);
    // (the strongest belt on the map's own land: one under the sea, or beyond the map's frame,
    // raises no mountains the map shows)
    if (whole && !p.sketch && tGiven === null) {
      const i0 = win ? Math.round((win.x0 - mid.x0) / mid.step) : 0;
      const j0 = win ? Math.round((win.y0 - mid.y0) / mid.step) : 0;
      const i1 = win ? i0 + win.w : mid.w;
      const j1 = win ? j0 + win.h : mid.h;
      let most = 0;
      for (let j = j0; j < j1; j++)
        for (let i = i0; i < i1; i++) {
          const k = j * mid.w + i;
          if (s.landness[k] > t) most = Math.max(most, s.orogen[k], piece ? OLD_BELT * s.old[k] : 0);
        }
      // (a land with no more than a modest upland is a low land: its hills are not made a range)
      beltGain = most > 0.45 ? clamp(0.95 / most, 1, 2.2) : 1;
    }
    if (beltGain > 1 && !p.sketch) for (let k = 0; k < N; k++) s.orogen[k] = Math.min(1.1, s.orogen[k] * beltGain);
    const isCoast = new Uint8Array(N);
    const land = new Uint8Array(N);
    for (let k = 0; k < N; k++) land[k] = s.landness[k] > t ? 1 : 0;
    // pockets of sea inside the land read as noise, not lakes: keep only real inland seas
    {
      // Seas are told apart with the land's necks closed: a bay of the ocean behind a strait
      // narrower than about 2·NECK_KM counts as a sea of its own (else a ring of land broken by
      // straits leaves its whole inside as blotches of shelf "ocean")
      const inner = layout === 'innerSea';
      const narrowSeas = layout === 'archipelago' || layout === 'shattered' || !!p.sketch;
      // (on a world smaller than 3000 km the straits and seas are smaller in proportion)
      const forms = worldForms(mid);
      const NECK_KM = narrowSeas ? 0 : 90 * forms;
      let closedLand = land;
      if (NECK_KM > 0) {
        const toLand = distanceField(mid, land, NECK_KM * 2).dist;
        const grown = Uint8Array.from(toLand, (d) => (d <= NECK_KM ? 1 : 0));
        const toSea = distanceField(mid, Uint8Array.from(grown, (v) => 1 - v), NECK_KM * 2).dist;
        closedLand = Uint8Array.from(toSea, (d, k) => (land[k] || d > NECK_KM ? 1 : 0));
      }
      const water = new Uint8Array(N);
      for (let k = 0; k < N; k++) water[k] = closedLand[k] ? 0 : 1;
      const wc = components(mid, water);
      let biggest = 0;
      for (let c = 1; c < wc.count; c++) if (wc.area[c] > wc.area[biggest]) biggest = c;
      // (a sea worth the name: 0.15 % of a planet; on a flat map, 0.4 % of the map, whatever the
      // world the map is a piece of)
      const minSea = mid.proj ? 0.004 * mapKm2 : 4 * Math.PI * R * R * 1.5e-3;
      // and an inland sea is broad (the Caspian, the Black Sea), not a winding channel through the
      // land: one whose middle lies less than 120 km from its shores is land too
      const fromLand = distanceField(mid, land, 400 * forms).dist;
      const broad = new Float32Array(wc.count);
      for (let k = 0; k < N; k++) {
        const c = wc.label[k];
        if (c >= 0 && fromLand[k] > broad[c]) broad[c] = fromLand[k];
      }
      // and few of them: on Earth enclosed seas are about 1 % of the land (the Caspian, the Black
      // Sea); one is kept at most (an inner-sea world: its sea and one more), and outside the
      // inner-sea layout only one no larger than a few per cent of the land; the rest are land
      let landKm2 = 0;
      for (let k = 0; k < N; k++) if (land[k]) landKm2 += cellAreaKm2(mid, (k / mid.w) | 0);
      // the water the closing took (necks, and narrow bays all along the coasts) goes with the
      // nearer of the seas it lies between: kept with the ocean or a kept sea, land with a dropped one
      // (on a flat map the open sea is also any water that reaches the map's edge: the sea runs on
      // past it, however narrow its strip between the land and the edge)
      const reachesEdge = new Uint8Array(wc.count);
      // (the land about a piece of a continent is made now, with the sea's level known)
      about?.(t);
      if (mid.proj)
        for (let k = 0; k < N; k++) {
          const i = k % mid.w;
          const j = (k - i) / mid.w;
          if (wc.label[k] >= 0 && (i === 0 || j === 0 || i === mid.w - 1 || j === mid.h - 1)) reachesEdge[wc.label[k]] = 1;
        }
      const ocean = (c: number) => c === biggest || !!reachesEdge[c];
      // The waters the land truly closes round (a bay behind a strait is none) are lakes: water
      // with a level of its own, above the sea, on land that is land. No greater than the greatest
      // lake on Earth, the Caspian, and a small share of the map's land; the least are land.
      const lakeOf = new Int32Array(wc.count).fill(-1);
      if (lakesHere) {
        const least = Math.max(9 * cellAreaKm2(mid, mid.h >> 1), 0.0003 * mapKm2);
        const real = components(mid, Uint8Array.from(land, (v) => 1 - v));
        const joined = new Uint8Array(real.count);
        for (let k = 0; k < N; k++) if (wc.label[k] >= 0 && ocean(wc.label[k])) joined[real.label[k]] = 1;
        const closed = new Uint8Array(wc.count).fill(1);
        for (let k = 0; k < N; k++) if (wc.label[k] >= 0 && joined[real.label[k]]) closed[wc.label[k]] = 0;
        [...Array(wc.count).keys()]
          .filter((c) => !ocean(c) && closed[c] && wc.area[c] >= least && wc.area[c] <= Math.min(450000 * forms * forms, 0.08 * landKm2))
          .sort((a, b) => wc.area[b] - wc.area[a])
          .slice(0, 8)
          .forEach((c) => {
            lakeOf[c] = lakeKind.length;
            lakeKind.push('pocket');
          });
      }
      // A water too great for a lake is a sea at the ocean's level (the Caspian, the Black Sea).
      // Few of them: on Earth enclosed seas are about 1 % of the land; a world keeps one at most
      // (the lands round a sea: their sea and one more), and outside that layout only one no larger
      // than a few per cent of the land; the rest are land. On a piece of a continent every one
      // is kept: what the map shows closed round may be an arm of its world's sea.
      const ranked = [...Array(wc.count).keys()]
        .filter((c) => !ocean(c) && lakeOf[c] < 0 && wc.area[c] >= minSea && broad[c] >= (inner ? 120 : 200) * forms && (inner || !!win || wc.area[c] <= 0.04 * landKm2))
        .sort((a, b) => wc.area[b] - wc.area[a]);
      const keep = new Set(ranked.slice(0, inner ? 2 : win ? 8 : 1));
      const dropped = new Uint8Array(N);
      const open = new Uint8Array(N);
      for (let k = 0; k < N; k++) {
        const c = wc.label[k];
        if (c < 0) continue;
        if (ocean(c) || keep.has(c)) open[k] = 1;
        else dropped[k] = 1;
      }
      const dDrop = distanceField(mid, dropped, NECK_KM * 3 + 1).dist;
      const dOpen = distanceField(mid, open, NECK_KM * 3 + 1).dist;
      const filled = new Uint8Array(N);
      let filledKm2 = 0;
      let allKm2 = 0;
      // (counted on the map itself, where the grid reaches past it)
      const wi0 = win ? Math.round((win.x0 - mid.x0) / mid.step) : 0;
      const wj0 = win ? Math.round((win.y0 - mid.y0) / mid.step) : 0;
      const wi1 = win ? wi0 + win.w : mid.w;
      const wj1 = win ? wj0 + win.h : mid.h;
      for (let k = 0; k < N; k++) {
        const j = (k / mid.w) | 0;
        const i = k - j * mid.w;
        const onMap = i >= wi0 && i < wi1 && j >= wj0 && j < wj1;
        const a = onMap ? cellAreaKm2(mid, j) : 0;
        allKm2 += a;
        if (land[k]) continue;
        if (dropped[k] || (wc.label[k] < 0 && dDrop[k] < dOpen[k])) {
          land[k] = 1;
          filled[k] = 1;
          // (a lake is water still: no land beyond the share asked for)
          if (dropped[k] && lakeOf[wc.label[k]] >= 0) lakeId[k] = lakeOf[wc.label[k]];
          else filledKm2 += a;
        }
      }
      // And the narrow waters the land closes round (long lakes, too narrow to have counted as a
      // sea above): lakes too if great enough, else land. No water on the land is left at the
      // sea's level but a sea.
      if (lakesHere) {
        const real = components(mid, Uint8Array.from(land, (v) => 1 - v));
        const sea = new Uint8Array(real.count);
        for (let k = 0; k < N; k++) {
          if (land[k]) continue;
          const i = k % mid.w;
          const j = (k - i) / mid.w;
          if (open[k] || (mid.proj && (i === 0 || j === 0 || i === mid.w - 1 || j === mid.h - 1))) sea[real.label[k]] = 1;
        }
        const least = Math.max(6 * cellAreaKm2(mid, mid.h >> 1), 0.0002 * mapKm2);
        const most = Math.min(450000 * forms * forms, 0.08 * landKm2);
        const lake = new Int32Array(real.count).fill(-1);
        for (let c = 0; c < real.count; c++)
          if (!sea[c] && real.area[c] >= least && real.area[c] <= most && lakeKind.length < 24) {
            lake[c] = lakeKind.length;
            lakeKind.push('pocket');
          }
        for (let k = 0; k < N; k++) {
          if (land[k] || sea[real.label[k]]) continue;
          land[k] = 1;
          filled[k] = 1;
          if (lake[real.label[k]] >= 0) lakeId[k] = lake[real.label[k]];
          else {
            const j = (k / mid.w) | 0;
            const i = k - j * mid.w;
            if (i >= wi0 && i < wi1 && j >= wj0 && j < wj1) filledKm2 += cellAreaKm2(mid, j);
          }
        }
      }
      // The pockets made land are land beyond the share asked for: the sea rises a little on the
      // other coasts to give it back (some per cent at most: more would drown the land's shape).
      if (!p.sketch && tGiven === null && filledKm2 > 0.01 * allKm2) {
        const giveBack = Math.min(filledKm2 / allKm2, 0.14);
        const t2 = seaAt(s.landness, Math.max(0.01, p.landFraction - giveBack));
        for (let k = 0; k < N; k++) if (land[k] && !filled[k] && s.landness[k] <= t2) land[k] = 0;
        t = t2;
        // (the sea rises on the sea's own coasts: water it would leave closed round by land, or
        // by a lake's shore, stays land)
        const reached = new Uint8Array(N);
        const stack = new Int32Array(N);
        let sp = 0;
        for (let k = 0; k < N; k++)
          if (open[k] && !land[k]) {
            reached[k] = 1;
            stack[sp++] = k;
          }
        while (sp) {
          const k = stack[--sp];
          const j = (k / mid.w) | 0;
          const i = k - j * mid.w;
          for (let q = 0; q < 4; q++) {
            const jj = j + (q === 2 ? 1 : q === 3 ? -1 : 0);
            let ii = i + (q === 0 ? 1 : q === 1 ? -1 : 0);
            if (jj < 0 || jj >= mid.h) continue;
            if (mid.wrap) ii = (ii + mid.w) % mid.w;
            else if (ii < 0 || ii >= mid.w) continue;
            const n = jj * mid.w + ii;
            if (!reached[n] && !land[n]) {
              reached[n] = 1;
              stack[sp++] = n;
            }
          }
        }
        for (let k = 0; k < N; k++)
          if (!land[k] && !reached[k]) {
            land[k] = 1;
            filled[k] = 1;
          }
      }
    }
    for (let j = 0; j < mid.h; j++)
      for (let i = 0; i < mid.w; i++) {
        const k = j * mid.w + i;
        const r = mid.wrap ? j * mid.w + ((i + 1) % mid.w) : i + 1 < mid.w ? k + 1 : k;
        const d = j + 1 < mid.h ? k + mid.w : k;
        if (land[r] !== land[k]) isCoast[k] = isCoast[r] = 1;
        if (land[d] !== land[k]) isCoast[k] = isCoast[d] = 1;
      }
    const coastKm = distanceField(mid, isCoast, 4000).dist;
    // ---- lakes in the land's own hollows: long and deep along a rift where the land is pulled
    // apart (Tanganyika, Baikal); broad and shallow where it sags or is bent down before a range
    if (lakesHere) {
      const Zl = worldZoom(mid);
      const forms = worldForms(mid);
      const nearBy = Math.max(0.5, 1 / Zl) * forms;
      const n = new Simplex3(subSeed(p.seed, 90));
      const T = sphereTables(mid);
      const wet = new Uint8Array(N);
      const sigma = (layout === 'shattered' ? 230 : 150) * nearBy;
      for (let j = 0; j < mid.h; j++) {
        const dy = dyKm(mid, j);
        const dx = dxKm(mid, j);
        for (let i = 0; i < mid.w; i++) {
          const k = j * mid.w + i;
          if (!land[k] || lakeId[k] >= 0) continue;
          const x = Zl * T.cosLat[j] * T.cosLon[i];
          const y = Zl * T.cosLat[j] * T.sinLon[i];
          const z = Zl * T.sinLat[j];
          const rf = s.rift[k];
          if (rf > 0.42 && coastKm[k] > 50 * forms) {
            // (how far from the rift's axis: the trough's floor is where its sides level out)
            const l = mid.wrap ? j * mid.w + ((i - 1 + mid.w) % mid.w) : j * mid.w + Math.max(0, i - 1);
            const r = mid.wrap ? j * mid.w + ((i + 1) % mid.w) : j * mid.w + Math.min(mid.w - 1, i + 1);
            const u = Math.max(0, j - 1) * mid.w + i;
            const d = Math.min(mid.h - 1, j + 1) * mid.w + i;
            const axisKm = (Math.hypot((s.rift[r] - s.rift[l]) / (2 * dx), (s.rift[d] - s.rift[u]) / (2 * dy)) / rf) * sigma * sigma;
            // (some reaches of a rift hold water, others are dry floor; a lake swells and narrows)
            const half = Math.max(0.6 * dy, (12 + 20 * smoothstep(-0.2, 0.5, n.fbm(x + 5.1, y, z, 11, 2))) * nearBy);
            if (n.fbm(x, y, z, 5, 2) > 0.08 && axisKm < half) wet[k] = 1;
          }
          const b = s.basin?.[k] ?? 0;
          if (!wet[k] && b > 0.5 && coastKm[k] > 120 * forms && b + 0.3 * n.fbm(x - 3.3, y + 2.1, z, 6, 3) > 0.94) wet[k] = 2;
        }
      }
      // the greatest first, while the lakes are a couple of per cent of the land (as on Earth)
      let landKm2 = 0;
      for (let k = 0; k < N; k++) if (land[k]) landKm2 += cellAreaKm2(mid, (k / mid.w) | 0);
      const wc = components(mid, Uint8Array.from(wet, (v) => (v ? 1 : 0)));
      const least = 3 * cellAreaKm2(mid, mid.h >> 1);
      const lakeOf = new Int32Array(wc.count).fill(-1);
      let sum = 0;
      for (const c of [...Array(wc.count).keys()].sort((a, b) => wc.area[b] - wc.area[a])) {
        if (wc.area[c] < least || wc.area[c] > 0.012 * landKm2 || sum + wc.area[c] > 0.022 * landKm2) continue;
        sum += wc.area[c];
        lakeOf[c] = lakeKind.length;
        lakeKind.push('rift');
      }
      for (let k = 0; k < N; k++) {
        const c = wc.label[k];
        if (c < 0 || lakeOf[c] < 0) continue;
        lakeId[k] = lakeOf[c];
        if (wet[k] === 2) lakeKind[lakeOf[c]] = 'basin';
      }
    }
    return { s, t, land, coastKm, lakeId, lakeKind, lakeDeep: [] };
  };

  // ---- relief on a working grid (`outer`: the land about the grid, worked out on a coarser one)
  const reliefStage = (mid: Grid, shaped: ReturnType<typeof shapeStage>, outer: Outer | null, light: boolean) => {
    const N = mid.w * mid.h;
    const { s, land, coastKm } = shaped;
    // ---- elevation (metres above sea level) on the working grid
    progress('Raising mountains', 0);
    // h: a first sketch of the relief that only routes the rivers; the land's
    // final heights come from uplift (U) in balance with river incision
    const h = new Float32Array(N);
    const rug = new Float32Array(N);
    const U = new Float32Array(N);
    // (how old the land's mountains or uplands are, 0 young to 1 ancient, and how much that counts: nothing on a plain)
    const ageM = new Float32Array(N);
    const agedM = new Float32Array(N);
    // the young ranges' share of the uplift (they become range objects, carved over the land without them)
    const rangeU = new Float32Array(N);
    const built = new Float32Array(N);
    const nA = new Simplex3(subSeed(p.seed, 40));
    const nB = new Simplex3(subSeed(p.seed, 41));
    const nC = new Simplex3(subSeed(p.seed, 42));
    const T = sphereTables(mid);
    // slow-varying fields are computed 4× coarser and interpolated
    const lo = makeGrid(mid.W, mid.H, mid.R, mid.step * 4, mid.wrap ? undefined : { x0: mid.x0, y0: mid.y0, w: mid.w * mid.step, h: mid.h * mid.step }, mid.proj);
    const up = (f: (x: number, y: number, z: number) => number) => resample(lowField(lo, f), lo, mid, 'bspline');
    const plateauN = up((x, y, z) => smoothstep(0.12, 0.42, nA.fbm(x, y, z, 2.4, 3)));
    // (about half the land is level, a quarter hills, a quarter mountains: Meybeck et al. 2001)
    // (hill country is a land of its own kind with an edge to it, not a roughness that comes and
    // goes: beside it the plain is a plain)
    // (an upland's outline is no round patch: it runs out in lobes and takes in bays of the plain)
    const hillN = up((x, y, z) => {
      const wx = 0.24 * nC.fbm(x + 3.3, y - 1.7, z + 0.4, 2.1, 2);
      const wy = 0.24 * nC.fbm(x - 5.2, y + 2.9, z - 1.1, 2.1, 2);
      return smoothstep(0.36, 0.52, nA.fbm(x + 6.1 + wx, y + wy, z - wx + wy, 3.2, 3));
    });
    // broad sinking lowlands (sedimentary basins) between rising shields
    const basinN = up((x, y, z) => 0.3 + 1.1 * smoothstep(-0.35, 0.35, nA.fbm(x - 4.2, y + 1.3, z, 1.8, 3)));
    // broad swells of the land, a thousand km and more across: whole regions of a continent stand
    // high without being mountains (the African plateau, the high plains of Mongolia and Brazil)
    const swellN = up((x, y, z) => smoothstep(-0.25, 0.45, nA.fbm(x + 2.9, y - 5.7, z + 1.1, 1.25, 2)));
    const seaN = up((x, y, z) => 1.05 + 0.12 * nA.fbm(x, y, z, 2.2, 3) + 0.03 * nB.fbm(x, y, z, 9, 2));
    const maxE = p.maxElevation;
    const rough = clamp(p.roughness, 0, 1);
    const rangeScale = 0.4 + 1.2 * clamp(p.ranges ?? 0.5, 0, 1);
    const mtnTop = maxE * clamp(p.mountains, 0, 1);
    const abyssBase = Math.max(2500, -p.oceanFloor + p.seaLevel);
    const deepest = Math.max(abyssBase + 500, p.seaLevel - p.minElevation);
    // (the place for noise: on a flat map's smaller world its forms are as many times smaller)
    const Z = worldZoom(mid);
    // (and on a world smaller than 3000 km, how far inland and how broad a shelf: smaller in proportion)
    const forms = worldForms(mid);
    // as many octaves as take the crests' forms from the world's scale down to three cells
    // (a narrow belt stands nearly as high as a broad one, the Caucasus as the Andes: by Flint's
    // and Hack's laws a range's height grows only as the 0.24th power of its width; that little is
    // made up, so the mountains asked for are as high on a small world as on a great one)
    const lift = Math.pow(Math.max(0.2, worldBelts(mid)), -0.24);
    const crestKm = (2 * Math.PI * R) / (11 * Z);
    const ridgeOctaves = clamp(Math.ceil(Math.log2(crestKm / (3 * dyKm(mid)))), 4, 10);
    const warpOctaves = clamp(ridgeOctaves + 1, 2, 10);
    // A mountain belt is not a swelling of the land but a structure: slices of crust thrust up
    // one behind another along the belt, each a range, with troughs between them that fill with
    // what the ranges shed (the Tian Shan and its Issyk-Kul, Naryn and Ili basins; the Alps and
    // their long valleys), and it ends at a front, where the last slice stands over the plain.
    // So a belt's rise is in rows that follow its front, and stops at it.
    const young = new Float32Array(N);
    const worn = new Float32Array(N);
    const outside = new Uint8Array(N);
    // How old the mountains are. The plates leave belts of two ages: where plates meet today,
    // young ones; along the joins of an earlier arrangement, old ones. And an old belt does not
    // stay worn for good: where the crust is squeezed anew, far from the plates' edges, it is
    // raised again along its old lines and stands as high and as sharp as a young one (the Tian
    // Shan and the Altai, made as long ago as the Urals; the Rockies). So of a world's old belts
    // some stand high again, some lie worn low as the Appalachians do, and the rest are between,
    // stretch by stretch over a thousand km and more: of the maps of a piece of a continent that
    // show mountains, two in three have high ones (the height asked for), one in five ancient
    // ones (half of it), the rest between (measured over 72 maps). The setting draws all belts
    // toward one age: an old belt made young stands as the young do, a young one made ancient is
    // worn as the old.
    const older = clamp(p.mountainAge ?? 0, -1, 1);
    const anewN = piece ? up((x, y, z) => smoothstep(ANEW_FROM, ANEW_TO, nC.fbm(x - 6.3, y + 4.1, z + 8.2, 0.8, 2))) : null;
    const oro = new Float32Array(N);
    const anc = new Float32Array(N);
    for (let k = 0; k < N; k++) {
      const y = Math.max(0, s.orogen[k]);
      const o = s.old[k];
      const anew = anewN ? clamp(anewN[k], 0, 1) : 0;
      const again = older >= 0 ? anew * (1 - older) : anew - older * (1 - anew);
      oro[k] = Math.max(older >= 0 ? y * (1 - older) : y, again * o);
      anc[k] = Math.max(o * (1 - again), older >= 0 ? older * Math.min(1, y) : 0);
    }
    for (let k = 0; k < N; k++) {
      if (land[k]) {
        // (more or fewer mountains: the belts widen or narrow)
        young[k] = Math.min(1.2, oro[k] * smoothstep(0.08, 0.4, oro[k]) * rangeScale);
        worn[k] = anc[k] * smoothstep(0.1, 0.45, anc[k]);
      }
      // (on a whole world an old belt is worn country, not ranges; on a piece of a continent it is the mountains)
      outside[k] = land[k] && (young[k] >= FRONT_YOUNG || (piece && worn[k] >= FRONT_OLD)) ? 0 : 1;
    }
    // (how far inside a belt, from its front, km; and how far outside one)
    const into = distanceField(mid, outside, 600).dist;
    const before = distanceField(mid, Uint8Array.from(outside, (v) => 1 - v), 4 * FOOT_KM).dist;
    // (as far apart as the world's belts are broad: closer on a small world's narrow belts. A
    // length of the world's, not of this grid's: the same rows whatever the map's detail)
    const rowsKm = clamp(RANGES_KM * Math.sqrt(worldBelts(mid)), 14, RANGES_KM);
    // (the distance is counted along the grid's eight ways, so its level lines have corners and
    // straight runs between them, and rows of ranges drawn along them would too: rounded off)
    {
      const round = blurKm(into, mid, rowsKm / 3, 2);
      for (let k = 0; k < N; k++) into[k] = outside[k] ? 0 : Math.max(0.5 * dyKm(mid), round[k]);
    }
    const swayF = (2 * Math.PI * R) / (5 * rowsKm * Z);
    const uplandF = (2 * Math.PI * R) / (Math.max(UPLAND_KM, 4 * dyKm(mid)) * Z);
    // (no finer than the grid can show: three cells and more)
    const swellF = (2 * Math.PI * R) / (Math.max(SWELL_KM, 3 * dyKm(mid)) * Z);
    const rowsShown = smoothstep(rowsKm / 2.5, rowsKm / 5, dyKm(mid));
    const row = (k: number, x: number, y: number, z: number) => {
      if (outside[k]) return 0;
      // (land that is to be laid from real land has its ranges and troughs from that land, as
      // the Earth built them; the map says only where a belt stands higher, a massif, and where
      // lower, a saddle)
      if (willLay) return ROWS_MEAN * (0.7 + 0.6 * smoothstep(-0.35, 0.3, nC.fbm(x + 1.9, y + 6.4, z - 3.3, swayF * 1.3, 3)));
      // (the rows sway along the belt at every scale down to a few km: a range's foot is no
      // ruled line; here a trough lies open between two ranges, there they stand as one; and a
      // range is high along one stretch and low along the next, down to a pass)
      const sway = rowsKm * (0.35 * nC.fbm(x + 9.1, y - 4.7, z + 2.3, swayF * 0.6, 2) + 0.12 * nC.fbm(x - 2.6, y + 8.3, z - 5.1, swayF * 4, 3));
      const wave = 0.5 - 0.5 * Math.cos(2 * Math.PI * ((into[k] + sway) / rowsKm + 0.18));
      const open = smoothstep(-0.25, 0.05, nC.fbm(x - 4.1, y + 2.2, z + 0.9, swayF * 0.35, 2));
      const high = 0.55 + 0.45 * smoothstep(-0.35, 0.3, nC.fbm(x + 1.9, y + 6.4, z - 3.3, swayF * 1.3, 3));
      // (and here and there the rows are lost in a knot of mountains, a massif as broad as two or three of them)
      const knot = smoothstep(0.18, 0.4, nC.fbm(x - 7.7, y - 1.4, z + 6.2, swayF * 0.45, 2));
      // (cells too coarse to show a range and a trough apart show the belt as their mean)
      return ROWS_MEAN + (high * (1 - open * (1 - knot) * (1 - smoothstep(0.15, 0.7, wave))) - ROWS_MEAN) * rowsShown;
    };
    for (let j = 0; j < mid.h; j++)
      for (let i = 0; i < mid.w; i++) {
        const k = j * mid.w + i;
        const x = Z * T.cosLat[j] * T.cosLon[i];
        const y = Z * T.cosLat[j] * T.sinLon[i];
        const z = Z * T.sinLat[j];
        // (the distance to the coast, as on a world of true size)
        const d = coastKm[k] / forms;
        if (land[k]) {
          const o = young[k];
          // (a belt stands over the plain at its front, within a few km, and in rows)
          // (and higher behind the first range than at it)
          const front = smoothstep(0, FRONT_KM, into[k]) * (0.6 + 0.4 * smoothstep(0, 2 * rowsKm, into[k]));
          const rows = row(k, x, y, z);
          const standsY = front * smoothstep(FRONT_YOUNG - 0.06, FRONT_YOUNG, o) * (TROUGH + (1 - TROUGH) * rows);
          const standsO = front * smoothstep(FRONT_OLD - 0.08, FRONT_OLD, worn[k]) * (TROUGH + (1 - TROUGH) * rows);
          const inland = smoothstep(0, 900, d);
          // the land bent down at the mountains' foot: a low, level plain (and little raised or roughened there)
          // (and along a rift, where it is pulled apart: a trough's floor between raised shoulders)
          const sunk = (1 - 0.75 * (s.basin?.[k] ?? 0)) * (1 - 0.6 * smoothstep(0.45, 0.85, s.rift[k]));
          const shoulder = smoothstep(0.12, 0.4, s.rift[k]) * (1 - smoothstep(0.45, 0.8, s.rift[k]));
          const base = 6 + 170 * Math.pow(inland, 0.75) * sunk;
          // broad flat uplands (high plains / plateaus) away from coasts and ranges
          // (not under a belt: a belt is its own height; an old one worn low stands on low ground, not on a tableland)
          const plateau = (620 * plateauN[k] * smoothstep(120, 600, d) + (s.age ? 700 * swellN[k] * smoothstep(200, 900, d) : 0)) * (1 - Math.min(1, o * 1.5 + worn[k])) * sunk;
          // crust thickened behind a collision or within a broad cordillera: a high plateau (Tibet, the Altiplano)
          // (not a level slab: higher here and lower there)
          const thick = 4300 * clamp(p.mountains, 0, 1) * (s.plateau?.[k] ?? 0) * (0.8 + 0.3 * nC.fbm(x + 3.3, y, z - 2.1, 6, 3));
          // where hills grow at all; elsewhere the land stays flat (plains, steppe)
          const hillZone = hillN[k];
          const r = clamp(0.03 + 0.04 * rough + hillZone * (0.1 + 0.75 * rough) * sunk + 1.1 * o + 0.7 * anc[k] + 0.5 * s.arc[k] + 0.5 * s.hot[k], 0, 1);
          rug[k] = r;
          {
            const wy = smoothstep(FRONT_YOUNG - 0.06, FRONT_YOUNG, o);
            const wo = smoothstep(0.12, FRONT_OLD, worn[k]);
            const wh = 0.7 * hillZone;
            const all = wy + wo + wh;
            ageM[k] = all > 1e-3 ? (AGE_YOUNG * wy + AGE_OLD * wo + AGE_HILLS * wh) / all : 0.5;
            agedM[k] = Math.min(1, all);
          }
          const hills = r * (120 + 520 * rough) * (0.5 + 0.5 * nB.fbm(x, y, z, 16, 4));
          // (the crests wander at every scale down to a few cells: a ridge is not ruled across a
          // map that shows a hundred km of it)
          const wx = 0.08 * nC.fbm(x, y, z, 5, warpOctaves, 0.6);
          const wy = 0.08 * nC.fbm(x + 7.7, y - 3.1, z + 5.3, 5, warpOctaves, 0.6);
          const ridges = o > 0.01 ? nB.ridged(x + wx, y - wy, z + wx - wy, 11, ridgeOctaves) : 0;
          // a range is a raised massif with ridges on it (the Andes, the Himalaya and Tibet), not
          // ridges alone on low ground
          const mtn = mtnTop * Math.pow(Math.min(1, o), 1.15) * (0.5 + 0.6 * ridges) * (0.3 + 0.7 * standsY);
          const oldM = anc[k] > 0.01 ? 1700 * clamp(p.mountains, 0, 1) * anc[k] * (0.3 + 0.7 * nB.ridged(x - 3 + wy, y + wx, z + wy - wx, 13, ridgeOctaves)) * (piece ? 0.3 + 0.7 * standsO : 1) : 0;
          // (a hotspot under a continent makes no great cone: the thick crust spreads its heat)
          const volc = (s.arc[k] > 0.01 ? 2400 * s.arc[k] * (0.35 + 0.65 * smoothstep(-0.2, 0.6, nC.fbm(x, y, z, 20, 2))) : 0) + 3600 * Math.pow(s.hot[k], 1.6) * (1 - 0.8 * smoothstep(0.5, 0.9, s.crust[k]));
          const coastSoft = 0.45 + 0.55 * smoothstep(0, 60, d);
          h[k] = Math.max(2, base + plateau + (hills + mtn + oldM + volc + thick) * coastSoft);
          // channel steepness (m/km at 1 km² of upstream area): tens on plains, hundreds in young ranges
          const het = 0.65 + 0.7 * (0.5 + 0.5 * nC.fbm(x - 1.7, y, z, 7, 3));
          // (a piece's old belts are ranges too, and follow the mountains asked for; where a
          // young belt stands on an old one, the mountains are the young one's)
          rangeU[k] = lift * het * UPLIFT.range * clamp(p.mountains, 0, 1) * (standsY * (0.7 + 0.3 * Math.min(1, o)) + (piece ? OLD_STEEP * standsO * (0.6 + 0.4 * worn[k]) * (1 - smoothstep(FRONT_YOUNG - 0.06, FRONT_YOUNG, o)) : 0));
          // (a plateau stands high but is not steep: rivers cut canyons into it and wear its edges back)
          // (a plain hardly rises at all: what relief it has its rivers have laid down; only here
          // and there it rolls)
          // (and no plain is a ruled slope: low swells some km across, a few metres high, turn its
          // streams this way and that, so they gather into rivers instead of running side by side)
          const swell = Math.exp(1.3 * nB.fbm(x + 12.7, y - 8.1, z + 4.4, swellF, 3));
          // (hill country has a build of its own: uplands a dozen km and more across, standing
          // over vales between them, not one even roughness)
          const upland = 0.4 + 1.2 * nB.ridged(x - 5.5, y + 9.2, z + 1.1, uplandF, 2);
          // (along some stretches of its front a belt has foothills before it, the folded edge of
          // what it shed; along others it stands straight up from the plain)
          const foot = outside[k] ? smoothstep(FOOT_KM, 0.15 * FOOT_KM, before[k]) * smoothstep(-0.05, 0.3, nC.fbm(x + 6.6, y + 1.2, z - 7.4, swayF * 0.3, 2)) : 0;
          // (before a belt the plain is its fans, laid down lobe beside lobe and cut again: it
          // rolls more than a plain far from any mountains)
          const piedmont = outside[k] ? smoothstep(3 * FOOT_KM, 0, before[k]) : 0;
          // (and a high plain is an old land raised: it rolls too, and its streams have cut into it)
          U[k] = het * (UPLIFT.level * swell * (1 + 3 * piedmont + 2.5 * smoothstep(150, 700, plateau)) + 0.5 * UPLIFT.plain * basinN[k] * basinN[k] * sunk + UPLIFT.hills * Math.max(hillZone * sunk, 1.3 * foot) * (0.25 + rough) * upland + (piece ? 0 : UPLIFT.old * worn[k]) + UPLIFT.arc * s.arc[k] + 0.4 * UPLIFT.hills * (s.plateau?.[k] ?? 0) + 0.8 * UPLIFT.old * shoulder) + rangeU[k];
          // what uplift and incision don't make: tablelands and volcanoes
          // (arcs already rise through uplift; their volcanoes add only cones on top)
          built[k] = 6 + plateau + (thick + 0.45 * volc) * coastSoft;
        } else {
          const crust = s.crust[k];
          // a continent's shelf is wide and its slope long; an oceanic island's flanks drop to the deep
          // sea within tens of km (Hawaii, the Azores), so it stands alone, not in a broad halo; both
          // widths wander along the coast
          const wob = 0.6 + 0.8 * clamp((seaN[k] - 0.93) / 0.24, 0, 1);
          // (on Earth a shelf is ~80 km wide on average, a few hundred only in places: Siberia, the
          // North Sea; shelves are about 15 % of the land's area)
          // (broad where the continent trails its ocean behind it, a passive margin; a few tens of km
          // where plates meet at the coast and the floor falls to a trench)
          const shelfW = s.active ? (14 + 170 * clamp(1.6 * crust, 0, 1) * (1 - 0.88 * s.active[k])) * wob * wob : (12 + 150 * crust * crust * (1 - 0.6 * Math.min(1, s.orogen[k] * 2))) * wob * wob;
          const shelf = 20 + 130 * smoothstep(0, shelfW, d);
          // the ocean floor sinks as it cools: some 2.5 km deep at the ridge where it is made, 4 to
          // 5 km where it is old (depth grows as the square root of its age)
          const abyss = s.age ? abyssBase * (0.7 + 0.62 * Math.sqrt(s.age[k])) * (0.94 + 0.06 * seaN[k]) : abyssBase * seaN[k];
          let depth = shelf + (abyss - shelf) * smoothstep(shelfW, shelfW + (60 + 240 * crust) * wob, d);
          // a sea over a continent's own crust is a shallow one however far its shores (Hudson Bay,
          // the North Sea, the Sunda shelf): the deep begins where the crust ends
          if (s.age) depth = shelf + 60 * smoothstep(0, 400, d) + (depth - shelf - 60 * smoothstep(0, 400, d)) * (1 - smoothstep(0.55, 0.85, crust));
          depth -= (s.age ? 450 : 2300) * s.ridge[k] + 2400 * s.hot[k] + 1800 * Math.max(0, s.arc[k]);
          depth += (deepest - abyss) * 0.92 * s.trench[k];
          // seamounts and ridges stay submerged away from the coast (no almost-islands awash at the surface)
          h[k] = -clamp(depth, 3 + Math.min(60, 0.45 * d), deepest);
          rug[k] = 0.15;
        }
      }
    // a meteorite's crater: its rim and peaks built up, its floor sunk, its ground broken
    if (struck && !light)
      for (let k = 0; k < N; k++) {
        if (!land[k]) continue;
        // (its floor no lower than the sea: on low land a crater is as much shallower)
        const down = Math.min(struck.drop[k], 0.6 * h[k]);
        built[k] += struck.rise[k] - down;
        h[k] = Math.max(2, h[k] + struck.rise[k] - down);
        U[k] += UPLIFT.hills * struck.rough[k];
      }
    // the sea floor smoothed (over the sea alone): its depths come from the distance to the
    // nearest coast cell, whose rays and arcs would show as ribs, scallops and a sharp ledge at the
    // shelf's edge; the water by the shore keeps its own depth
    {
      const seaM = new Float32Array(N);
      const dep = new Float32Array(N);
      for (let k = 0; k < N; k++)
        if (!land[k]) {
          seaM[k] = 1;
          dep[k] = h[k];
        }
      const r = Math.max(35 * forms, 2.2 * dyKm(mid));
      const sd = blurKm(dep, mid, r, 3);
      const sm = blurKm(seaM, mid, r, 3);
      for (let k = 0; k < N; k++) {
        if (land[k] || sm[k] < 1e-3) continue;
        const t = smoothstep(4 * forms, 40 * forms, coastKm[k]);
        h[k] = Math.min(-3, h[k] + (sd[k] / sm[k] - h[k]) * t);
      }
    }

    // ---- climate: prevailing winds and rain shadows at every realism level, so previews match the result
    progress('Simulating climate', 0);
    // The air that comes in over the grid's edge. A map that is a window on a world takes it as
    // that world left it (after its seas, its plains and its ranges: a land behind mountains, or
    // deep in a continent, is steppe and desert). The world about an inland country lies itself
    // far from the ocean: its air has come a long way over land already.
    const hum = p.wind?.humidity ?? 0;
    const air = outer?.air;
    const inflow = air
      ? (i: number, j: number) => sampleAt(air, outer!.g, mid.x0 + (i + 0.5) * mid.step, mid.y0 + (j + 0.5) * mid.step)
      : light && (piece === 'inland' || piece === 'crater')
        ? () => 0.42 + 0.35 * hum
        : undefined;
    const climOpts = climOptsOf(inflow);
    let clim = climate(mid, h, coastKm, climOpts);
    if (p.sketch) sketchClimate(p.sketch, mid, clim.temp, clim.rain);

    // ---- lakes: each a level floor in the land (what is built under it as low as its lowest);
    // in a dry land a lake has no outflow (the Aral Sea, Lake Chad): it stands below its rim
    const { lakeId, lakeKind } = shaped;
    const lakes: Lakes | null = lakeKind.length ? { id: lakeId, closed: new Uint8Array(lakeKind.length), drop: new Float32Array(lakeKind.length) } : null;
    if (lakes) {
      const low = new Float32Array(lakeKind.length).fill(Infinity);
      const rain = new Float32Array(lakeKind.length);
      const cells = new Float32Array(lakeKind.length);
      for (let k = 0; k < N; k++) {
        const l = lakeId[k];
        if (l < 0) continue;
        low[l] = Math.min(low[l], built[k]);
        rain[l] += clim.rain[k];
        cells[l]++;
      }
      for (let k = 0; k < N; k++) if (lakeId[k] >= 0) built[k] = low[lakeId[k]];
      const rnd = mulberry32(subSeed(p.seed, 91));
      for (let l = 0; l < lakeKind.length; l++) {
        lakes.closed[l] = rain[l] / Math.max(1, cells[l]) < 0.4 ? 1 : 0;
        lakes.drop[l] = 6 + 30 * rnd();
      }
    }

    // ---- relief: uplift in balance with river incision (wetter land wears lower); more passes let the network settle
    const PASSES: Record<Realism, number> = { easy: 2, medium: 3, high: 4, ultra: 4 };
    const passes = light ? 2 : PASSES[realism];
    // dry land still wears down in flash floods: incision never sees less than a modest rainfall
    const erosionRain = clim.rain.map((r) => Math.max(0.4, r));
    // (the grid's edge, where the land runs on past it: as high as the land beyond, whose rivers
    // come in over it)
    const edge = outer ? frameOf(outer.g, outer.h, outer.d, [outer.rel, outer.relB ?? outer.rel], [outer.flowE, outer.flow], mid, h) : null;
    // (the relief hidden inside each cell: a cell's height is its channel's and this)
    const hid = hiddenRelief(mid, U, erosionRain, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM });
    if (lakes) for (let k = 0; k < N; k++) if (lakeId[k] >= 0) hid[k] = 0;
    const rel = steadyState(mid, h, U, erosionRain, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM, passes, lakes, frame: edge && { shut: edge.shut, base: edge.bases[0], inflow: edge.inflows[0] } }, (i) => progress('Carving valleys', (i + 1) / passes));
    // the land beneath the young ranges (what is left if one is reshaped or taken away): the same
    // balance without their uplift (whole worlds, not the small previews)
    const ranged = whole && !p.sketch && !p.surface && Math.max(p.W, p.H) >= 1024;
    let baseMid: Float32Array | null = null;
    let relB: Float32Array | null = null;
    let hidB: Float32Array | null = null;
    if (ranged) {
      const Ub = Float32Array.from(U, (u, k) => u - rangeU[k]);
      hidB = hiddenRelief(mid, Ub, erosionRain, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM });
      if (lakes) for (let k = 0; k < N; k++) if (lakeId[k] >= 0) hidB[k] = 0;
      relB = steadyState(mid, h, Ub, erosionRain, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM, passes: 1, lakes, frame: edge && { shut: edge.shut, base: edge.bases[1], inflow: edge.inflows[0] } });
      baseMid = new Float32Array(N);
      for (let k = 0; k < N; k++) baseMid[k] = land[k] ? Math.max(2, built[k] + relB[k] + hidB[k]) : h[k];
    }
    // the highest ranges ease into the chosen summit height instead of piling past it
    const knee = 0.55 * mtnTop;
    const soft = (v: number) => (v <= knee ? v : knee + (mtnTop - knee) * Math.tanh((v - knee) / Math.max(1, mtnTop - knee)));
    for (let k = 0; k < N; k++)
      if (land[k]) {
        h[k] = Math.max(2, soft(built[k] + rel[k] + hid[k]));
        rug[k] = clamp(U[k] / 500, 0.03, 1);
      }
    creepOver(mid, h, land, U);
    diffuse(mid, h, realism === 'easy' ? 1 : 2);
    // (a lake's surface is level, whatever smoothed the land about it)
    const lakeLevel = new Float32Array(lakeKind.length);
    if (lakes) {
      for (let k = 0; k < N; k++) if (lakeId[k] >= 0) lakeLevel[lakeId[k]] = Math.max(2, soft(built[k] + rel[k]));
      for (let k = 0; k < N; k++) if (lakeId[k] >= 0) h[k] = lakeLevel[lakeId[k]];
    }
    if (!light) {
      clim = climate(mid, h, coastKm, climOpts);
      if (p.sketch) sketchClimate(p.sketch, mid, clim.temp, clim.rain);
    }
    return { h, U, rug, built, baseMid, clim, erosionRain, rel, relB, hid, hidB, soft, edge, ranged, maxE, rough, lakes, lakeLevel, strike: into, ageM, agedM, oro, anc };
  };
  // The map's land is shaped first (its sea level gives the land asked for); a piece of a continent
  // then has the land about it worked out, coarsely, over its whole world: how high that land
  // stands at the map's frame and what rivers it sends across it.
  const mapMid = apron ? G(midStep) : null;
  let around: ReturnType<typeof shapeStage> | null = null;
  const world = piece && given ? given.coarse : null;
  // ---- The land itself from the real Earth (see gen/pieces.ts), where the map is of that kind
  // and its plan has been made (`on.from`: this same map as the generator makes it by its own
  // rules, coarsely). Whole pieces of the Earth are found that fit the plan and sewn; here they
  // are read at the working grid's cells and the map's own, and joined. The land's shape, its
  // shores and its lakes are then the Earth's; the climate, the rivers and the land cover are
  // worked out on it below as on any land.
  let real: { shaped: ReturnType<typeof shapeStage>; relief: ReturnType<typeof reliefStage>; ground: Float32Array; fine: { h: Float32Array; lake: Int32Array } | null } | null = null;
  if (on?.from && fromEarth(p)) {
    const e = earth()!;
    const d = on.from;
    progress('Laying the land', 0);
    // the plan on the canvas's cells (two of the draft's a side: a block of the plan is an eighth of the map)
    const cw = Math.ceil(d.w / 2);
    const ch = Math.ceil(d.h / 2);
    const wanted = new Float32Array(cw * ch).fill(NaN);
    for (let j = 0; j < ch; j++)
      for (let i = 0; i < cw; i++) {
        let all = 0;
        let count = 0;
        let sum = 0;
        for (let b = 0; b < 2; b++)
          for (let a = 0; a < 2; a++) {
            if (2 * i + a >= d.w || 2 * j + b >= d.h) continue;
            const v = d.land[(2 * j + b) * d.w + 2 * i + a];
            all++;
            if (v > 0) {
              count++;
              sum += v;
            }
          }
        if (all) wanted[j * cw + i] = 2 * count >= all ? Math.max(1, sum / count) : -1;
      }
    // (a map whose draft has the sea all along its frame is a map of land in the sea: its land keeps off the frame)
    const mx0 = Math.round(ox / (d.cellKm / p.flat!.cellKm!)) - d.x0;
    const my0 = Math.round(oy / (d.cellKm / p.flat!.cellKm!)) - d.y0;
    const mw = Math.round(flatKm / d.cellKm / (Math.max(p.W, p.H) / p.W));
    const mh = Math.round(flatKm / d.cellKm / (Math.max(p.W, p.H) / p.H));
    let dry = 0;
    for (let j = my0; j < my0 + mh; j++)
      for (let i = mx0; i < mx0 + mw; i++) {
        if (i < 0 || j < 0 || i >= d.w || j >= d.h) continue;
        if ((i < mx0 + 2 || j < my0 + 2 || i >= mx0 + mw - 2 || j >= my0 + mh - 2) && d.land[j * d.w + i] > 0) dry++;
      }
    const mapOn = { x0: mx0 / 2, y0: my0 / 2, x1: (mx0 + mw) / 2, y1: (my0 + mh) / 2 };
    const island = dry <= 0.005 * 4 * (mw + mh) ? mapOn : undefined;
    const laid = quilt(e, planOf(wanted, cw, ch), flatKm / (PLAN_CELLS / 2), { seed: subSeed(p.seed, 300), allLand: p.landFraction >= 0.995, fold: on.options.fold, withheld: on.options.withheld, island });
    on.options.laid?.(
      laid.pieces.map((q) => ({ lat: q.lat, lon: q.lon })),
      { laid, map: mapOn, wanted: { h: wanted, w: cw } },
    );
    const hold = holds(laid);
    // (the map's cells to one of the draft's; a grid's place on the canvas)
    const times = d.cellKm / p.flat!.cellKm!;
    const target = (x0: number, y0: number, step: number, w: number, h: number): Target => ({ x0: (x0 / times - d.x0) / 2, y0: (y0 / times - d.y0) / 2, cell: step / times / 2, w, h });
    const tm = target(mid.x0, mid.y0, mid.step, mid.w, mid.h);
    const ownM = ownersOn(laid, hold, tm);
    const jobsM = jobsOn(laid, tm, (q, k) => ownM[k] === q, 1);
    // (a map finer than the working grid: the same places read finer again, over the map alone)
    const tf = midStep > 1 ? target(rx0, ry0, 1, rw, rh) : null;
    const jobsF = tf ? fineJobs(laid, hold, tf) : [];
    const cells = yield [...jobsM, ...jobsF];
    // (the tiles could not be had: the map is the generator's own)
    if (!cells) return generate(p, progress);
    progress('Laying the land', 0.6);
    const landM = landOn(laid, tm, ownM, jobsM, cells.slice(0, jobsM.length));
    const fine = tf ? fineLand(laid, hold, tf, jobsF, cells.slice(jobsM.length), landM, tm) : null;
    // The mountains asked for. The land's heights are the Earth's own, and its highest summit is
    // what the pieces happen to hold. It is brought no higher than the height asked for ("up to"),
    // the whole land lowered in proportion; and where more than the usual is asked for (the
    // setting above its middle) the land is raised toward it, by no more than EARTH_RAISE at the
    // setting's end: a land half as high again is the Earth's land still, twice as high is not.
    {
      const asked = 0.95 * clamp(p.mountains, 0, 1) * p.maxElevation;
      let top = 0;
      for (let j = 0; j < mid.h; j++) {
        const y = mid.y0 + (j + 0.5) * mid.step;
        if (y < ry0 || y >= ry0 + rh) continue;
        for (let i = 0; i < mid.w; i++) {
          const x = mid.x0 + (i + 0.5) * mid.step;
          if (x >= rx0 && x < rx0 + rw && landM.h[j * mid.w + i] > top) top = landM.h[j * mid.w + i];
        }
      }
      const most = 1 + (EARTH_RAISE - 1) * clamp((p.mountains - 0.4) / 0.6, 0, 1);
      const gain = top > 0 ? Math.min(most, Math.max(0.05, asked / top)) : 1;
      if (gain !== 1) {
        for (let k = 0; k < landM.h.length; k++) if (landM.h[k] > 0) landM.h[k] = Math.max(LAND_LEAST, landM.h[k] * gain);
        if (fine) for (let k = 0; k < fine.h.length; k++) if (fine.h[k] > 0) fine.h[k] = Math.max(LAND_LEAST, fine.h[k] * gain);
        for (let l = 0; l < landM.level.length; l++) landM.level[l] = Math.max(LAND_LEAST, landM.level[l] * gain);
      }
    }
    const hM = new Float32Array(landM.h);
    const landMask = Uint8Array.from(hM, (v) => (v > 0 ? 1 : 0));
    const isCoast = new Uint8Array(N);
    for (let j = 0; j < mid.h; j++)
      for (let i = 0; i < mid.w; i++) {
        const k = j * mid.w + i;
        const r = i + 1 < mid.w ? k + 1 : k;
        const dn = j + 1 < mid.h ? k + mid.w : k;
        if (landMask[r] !== landMask[k]) isCoast[k] = isCoast[r] = 1;
        if (landMask[dn] !== landMask[k]) isCoast[k] = isCoast[dn] = 1;
      }
    const coast = distanceField(mid, isCoast, 4000).dist;
    const air = d.air;
    const clim = climate(mid, hM, coast, climOptsOf(air ? (i, j) => air((mid.x0 + (i + 0.5) * mid.step) / WW, (mid.y0 + (j + 0.5) * mid.step) / WH) : undefined));
    // (the lakes the Earth's own data holds: each a level water; in a dry land a lake's water ends in it)
    const kinds: LakeKind[] = landM.level.map(() => 'basin');
    const lakesM: Lakes | null = kinds.length ? { id: landM.lake, closed: new Uint8Array(kinds.length), drop: new Float32Array(kinds.length) } : null;
    if (lakesM) {
      const rain = new Float32Array(kinds.length);
      const count = new Float32Array(kinds.length);
      for (let k = 0; k < N; k++) {
        const l = landM.lake[k];
        if (l < 0) continue;
        rain[l] += clim.rain[k];
        count[l]++;
      }
      for (let l = 0; l < kinds.length; l++) lakesM.closed[l] = rain[l] / Math.max(1, count[l]) < 0.4 ? 1 : 0;
    }
    // (nothing of the generator's own relief is on this land: what stands for it below is level ground)
    const none = new Float32Array(N);
    real = {
      shaped: { s: null as unknown as Shape, t: 0, land: landMask, coastKm: coast, lakeId: landM.lake, lakeKind: kinds, lakeDeep: [] },
      relief: { h: hM, U: none, rug: none, built: none, baseMid: null, clim, erosionRain: clim.rain.map((r) => Math.max(0.4, r)), rel: none, relB: null, hid: none, hidB: null, soft: (v: number) => v, edge: null, ranged: false, maxE: p.maxElevation, rough: clamp(p.roughness, 0, 1), lakes: lakesM, lakeLevel: Float32Array.from(landM.level), strike: none, ageM: none, agedM: none, oro: none, anc: none },
      ground: landM.h,
      fine,
    };
  }
  const shaped = real ? real.shaped : shapeStage(mid, null, mapMid, world ? (t) => void (around = shapeStage(world, t, null)) : undefined);
  let outer: Outer | null = null;
  if (world && around) {
    const og = world;
    const a: ReturnType<typeof shapeStage> = around;
    const b = reliefStage(og, a, null, true);
    const d = steepest(og, b.h, drain(og, b.h, 'winding'));
    outer = { g: og, h: b.h, d, rel: b.rel, relB: b.relB, flowE: accumulate(og, d, b.erosionRain), flow: accumulate(og, d, b.clim.rain), air: b.clim.air ?? null };
  }
  const { s, land, coastKm, t } = shaped;
  // ---- a meteorite's crater: the "crater" preset's, in the map's middle; and, on one map in a
  // thousand of any kind, a crater of any size and age wherever on the land it fell
  {
    const craters: Crater[] = [];
    const rnd = mulberry32(subSeed(p.seed, 95));
    const mapKm = p.flat?.cellKm ? Math.max(p.W, p.H) * p.flat.cellKm : 2 * Math.PI * R;
    const cell = dyKm(mid);
    const at = (wx: number, wy: number): Crater['p'] => {
      const la = latOf(mid, wy);
      const lo = lonOf(mid, wx);
      return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
    };
    if (real) {
      // (land laid from the Earth is as the Earth has it)
    } else if (piece === 'crater') {
      // (as great as the greatest the Earth keeps, Vredefort and Chicxulub, on a map with room for one)
      const radiusKm = Math.max(5 * cell, Math.min(150, (0.16 + 0.1 * rnd()) * mapKm));
      craters.push({ p: at(ox + (0.4 + 0.2 * rnd()) * p.W, oy + (0.4 + 0.2 * rnd()) * p.H), radiusKm, fresh: 0.6 + 0.4 * rnd() });
    } else if (whole && !p.sketch && !p.surface && subSeed(p.seed, 96) % 1000 === 0) {
      const least = Math.max(4 * cell, 2);
      const most = Math.min(120, 0.15 * mapKm);
      if (most > least)
        for (let a = 0; a < 40; a++) {
          const wx = ox + rnd() * p.W;
          const wy = oy + (0.08 + 0.84 * rnd()) * p.H;
          const i = Math.min(mid.w - 1, Math.max(0, Math.floor((wx - mid.x0) / mid.step)));
          const j = Math.min(mid.h - 1, Math.max(0, Math.floor((wy - mid.y0) / mid.step)));
          if (!land[j * mid.w + i]) continue;
          craters.push({ p: at(wx, wy), radiusKm: least * Math.pow(most / least, rnd()), fresh: Math.pow(rnd(), 0.7) });
          break;
        }
    }
    if (craters.length) struck = stampCraters(mid, craters, p.seed, land, shaped.lakeId, shaped.lakeKind, shaped.lakeDeep);
  }
  const drafted = real ? real.relief : reliefStage(mid, shaped, outer, false);
  if (on?.draft) {
    // (only the plan was asked for: the land's first draft, and the air of the world about it)
    const air = (outer as Outer | null)?.air;
    const og = (outer as Outer | null)?.g;
    on.draft({ cellKm: p.flat!.cellKm!, WW, WH, ox, oy, x0: mid.x0, y0: mid.y0, w: mid.w, h: mid.h, land: drafted.h, air: air && og ? (u, v) => sampleAt(air, og, u * WW, v * WH) : null });
    return { height: new Float32Array(0), biome: null, biomeRegion: { x0: 0, y0: 0, w: 0, h: 0 }, region: { x0: 0, y0: 0, w: 0, h: 0 }, rivers: [] };
  }
  const { h, U, rug, built, baseMid, clim, erosionRain, rel, soft, edge, ranged, maxE, rough, lakes, lakeLevel, strike, ageM, agedM, oro, anc } = drafted;

  // ---- drainage: closed basins fill into flat alluvial plains; upstream area feeds rivers, swamps and farmland
  progress('Tracing rivers', 0);
  const midCellKm = dyKm(mid);
  const minRiverArea = 24 * midCellKm * midCellKm;
  // (a lake keeps its level: the water's way is found over it as over any hollow, filled to its
  // rim; a lake without an outflow is where its water ends)
  const drainOver = (g: Grid, hh: Float32Array, lk: Lakes | null, shut?: Uint8Array | null, sinks?: Uint8Array | null) => {
    const kept = lk ? hh.slice() : null;
    const d = steepest(g, hh, drain(g, hh, 'winding', undefined, shut, sinks));
    if (lk && kept) for (let k = 0; k < kept.length; k++) if (lk.id[k] >= 0) hh[k] = kept[k];
    return { d, ends: lk ? lakeEnds(d, lk) : null };
  };
  // ---- The water on land laid from the Earth. Real land has hollows no water runs out of: the
  // data's own small pits; valleys shut where two pieces meet; and whole basins without an
  // outlet (a fifth of the Earth's land drains to no sea). The water opens what it can, as rivers
  // do (see `openHollows`), and fills the small ones level. A hollow it cannot open, deep and
  // broad enough for a lake (LAID_LAKE_KM2, LAID_LAKE_DEEP), is a lake in a wet land (`lakesToo`:
  // on the map's own cells); in a dry one it is left as the Earth has it, and its streams end on
  // its floor. Changes `hh`; the lakes with the new ones, and the cells where water ends.
  const settleWater = (g: Grid, hh: Float32Array, lk: Lakes | null, levels: Float32Array, shut: Uint8Array | null, lakesToo: boolean): { lakes: Lakes | null; levels: Float32Array; sinks: Uint8Array | null } => {
    const gw = g.w;
    const gh = g.h;
    const cells = gw * gh;
    const km = dyKm(g);
    const was = openHollows(g, hh, { most: LAID_GAP_M, far: Math.max(2, Math.round(LAID_GAP_KM / km)), deep: LAID_GORGE_M, near: Math.max(2, Math.round(LAID_GORGE_KM / km)), side: LAID_GORGE_SIDE, shut, keep: lk?.id });
    const seen = new Uint8Array(cells);
    const stack = new Int32Array(cells);
    const found: { cells: Int32Array; level: number }[] = [];
    let sinks: Uint8Array | null = null;
    const filled = (k: number) => hh[k] > 0 && hh[k] - was[k] >= 1 && !(lk && lk.id[k] >= 0);
    for (let k0 = 0; k0 < cells; k0++) {
      if (seen[k0] || !filled(k0)) continue;
      let top = 0;
      let count = 0;
      let deep = 0;
      let level = Infinity;
      let bottom = k0;
      stack[top++] = k0;
      seen[k0] = 1;
      while (top > count) {
        const c = stack[count++];
        deep += hh[c] - was[c];
        if (hh[c] < level) level = hh[c];
        if (was[c] < was[bottom]) bottom = c;
        const ci = c % gw;
        const cj = (c / gw) | 0;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const i = ci + di;
            const j = cj + dj;
            if (i < 0 || j < 0 || i >= gw || j >= gh) continue;
            const q = j * gw + i;
            if (seen[q] || !filled(q)) continue;
            seen[q] = 1;
            stack[top++] = q;
          }
      }
      if (count * km * km < LAID_LAKE_KM2 || deep / count < LAID_LAKE_DEEP) continue;
      // (how wet the land is there, as the working grid has it)
      const mk = Math.min(mid.h - 1, Math.max(0, Math.floor((g.y0 + (((bottom / gw) | 0) + 0.5) * g.step - mid.y0) / mid.step))) * mid.w + Math.min(mid.w - 1, Math.max(0, Math.floor((g.x0 + ((bottom % gw) + 0.5) * g.step - mid.x0) / mid.step)));
      if (clim.rain[mk] >= LAID_LAKE_RAIN) {
        if (lakesToo) found.push({ cells: stack.slice(0, count), level });
        continue;
      }
      for (let q = 0; q < count; q++) hh[stack[q]] = was[stack[q]];
      (sinks ??= new Uint8Array(cells))[bottom] = 1;
    }
    if (!found.length) return { lakes: lk, levels, sinks };
    const before = levels.length;
    const all = new Float32Array(before + found.length);
    all.set(levels);
    const closed = new Uint8Array(before + found.length);
    const drop = new Float32Array(before + found.length);
    if (lk) {
      closed.set(lk.closed);
      drop.set(lk.drop);
    }
    const id = lk ? lk.id : new Int32Array(cells).fill(-1);
    found.forEach((lake, n) => {
      all[before + n] = lake.level;
      shaped.lakeKind.push('basin');
      shaped.lakeDeep.push(undefined);
      for (const c of lake.cells) {
        // (the water stands level: ground a little above it at the hollow's edge is its shore)
        if (was[c] >= lake.level) hh[c] = was[c];
        else {
          id[c] = before + n;
          hh[c] = lake.level;
        }
      }
    });
    return { lakes: { id, closed, drop }, levels: all, sinks };
  };
  const sinksM = real ? settleWater(mid, h, lakes, lakeLevel, null, false).sinks : null;
  const { d: drained, ends } = drainOver(mid, h, lakes, edge?.shut, sinksM);
  const flow = accumulate(mid, drained, clim.rain, undefined, edge?.inflows[1], ends);
  let maxFlow = 1;
  for (let k = 0; k < N; k++) if (h[k] > 0 && flow[k] > maxFlow) maxFlow = flow[k];
  const trace = (g: Grid, d: Drainage, A: Float32Array, hh: Float32Array, maxA: number, lk: Lakes | null): GenRiver[] =>
    traceRivers(g, d, A, hh, p.rivers, Math.max(minRiverArea, maxA * 0.004), undefined, lk?.id).map((r) => {
      // as wide as it truly is (about 4.5·√Q metres; Q from its basin, 300 mm a year of runoff), but
      // drawn as a map draws rivers on cells of km: a fine line, a little wider the more it carries
      // (true widths, under a km, would vanish; a width scaled to the cell made 15 km wedges)
      const widthKm = 0.0045 * Math.sqrt(0.01 * r.area);
      return { points: r.points, widthKm, widthCells: 0.5 + 1.6 * Math.sqrt(r.area / maxA) };
    });
  // (traced again on the map's own grid where its valleys are worked out there: see below)
  // (and on the map's own grid where the working grid reaches past the map)
  let rivers: GenRiver[] = realism === 'ultra' || p.rivers <= 0 || apron ? [] : trace(mid, drained, flow, h, maxFlow, lakes);

  // ---- full resolution
  progress('Adding detail', 0);
  const full = G(1);
  // (the working grid is the map's own, cell for cell)
  const same = midStep === 1 && !apron;
  // The frame of a flat map, where its land runs on past it: as high as the working grid has the
  // land there, with the rivers that grid brings in over it. `hF`: the map's own heights.
  const frameFor = (hF: Float32Array) => (full.wrap || same ? null : frameOf(mid, h, drained, [rel], [accumulate(mid, drained, erosionRain, undefined, edge?.inflows[0], ends), flow], full, hF));
  // the rivers, traced on the map's own grid along the valleys they run in
  const traceFull = (hF: Float32Array, rain: Float32Array, frame: ReturnType<typeof frameFor>, lk: Lakes | null, sinks?: Uint8Array | null) => {
    const over = drainOver(full, hF, lk, frame?.shut, sinks);
    const A = accumulate(full, over.d, rain, undefined, frame?.inflows[1], over.ends);
    let mA = 1;
    for (let k = 0; k < A.length; k++) if (hF[k] > 0 && A[k] > mA) mA = A[k];
    return trace(full, over.d, A, hF, mA, lk);
  };
  const nD = new Simplex3(subSeed(p.seed, 60));
  const FT = sphereTables(full);
  // about one full-resolution cell per feature
  const fineF = (2 * Math.PI) / (7 * radPerCell(full));
  // The lakes on the map's own grid: their shores drawn finer than the working grid's cells.
  // `isLandF`: the map's own land, where it is known.
  // (a lake in water the land closed round has a shore as a sea's: where the land's own shape
  // puts it, with bays and capes down to the cell; a lake in a rift, a basin or a crater has the
  // shape its hollow gave it, a little uneven)
  const lakesOn = (isLandF: Uint8Array | null): Lakes | null => {
    if (!lakes) return null;
    const id = new Int32Array(full.w * full.h).fill(-1);
    if (same) id.set(lakes.id);
    else {
      const kinds = shaped.lakeKind;
      const sideL = resample(Float32Array.from(lakes.id, (v) => (v >= 0 ? 1 : -1)), mid, full, 'bspline');
      // (how far inside its lake's water each cell of a closed-round lake lies, as the coast's `side`)
      const inside = new Float32Array(N).fill(-0.3);
      let shores = false;
      for (let k = 0; k < N; k++) {
        const l = lakes.id[k];
        if (l >= 0 && kinds[l] === 'pocket') {
          inside[k] = Math.max(0.02, t - s.landness[k]);
          shores = true;
        } else if (land[k]) inside[k] = Math.min(-0.02, t - s.landness[k]);
      }
      const insideF = shores ? resample(inside, mid, full, 'bspline') : null;
      const fw = full.w;
      for (let j = 0; j < full.h; j++)
        for (let i = 0; i < fw; i++) {
          const k = j * fw + i;
          if (sideL[k] < -0.7 || (isLandF && !isLandF[k])) continue;
          const x = FT.cosLat[j] * FT.cosLon[i];
          const y = FT.cosLat[j] * FT.sinLon[i];
          const z = FT.sinLat[j];
          const mk = Math.min(mid.h - 1, Math.max(0, Math.floor((full.y0 + j + 0.5 - mid.y0) / mid.step))) * mid.w + Math.min(mid.w - 1, Math.max(0, Math.floor((full.x0 + i + 0.5 - mid.x0) / mid.step)));
          const pocket = insideF && (lakes.id[mk] < 0 || kinds[lakes.id[mk]] === 'pocket') && insideF[k] > -0.25;
          if (pocket) {
            const l = insideF![j * fw + Math.max(0, i - 1)];
            const r = insideF![j * fw + Math.min(fw - 1, i + 1)];
            const u = insideF![Math.max(0, j - 1) * fw + i];
            const d = insideF![Math.min(full.h - 1, j + 1) * fw + i];
            if (insideF![k] + 1.6 * midStep * (Math.hypot(r - l, d - u) / 2) * nD.fbm(x, y, z, fineF * 0.6, 3, 0.6) <= 0) continue;
          } else if (sideL[k] + 0.45 * nD.fbm(x + 9.1, y, z, fineF * 0.6, 3, 0.6) <= 0) continue;
          // (the lake of the nearest working cell that has one)
          const mi = Math.floor((full.x0 + i + 0.5 - mid.x0) / mid.step);
          const mj = Math.floor((full.y0 + j + 0.5 - mid.y0) / mid.step);
          let best = -1;
          let bestD = Infinity;
          for (let dj = -2; dj <= 2; dj++)
            for (let di = -2; di <= 2; di++) {
              const jj = mj + dj;
              let ii = mi + di;
              if (jj < 0 || jj >= mid.h) continue;
              if (mid.wrap) ii = ((ii % mid.w) + mid.w) % mid.w;
              else if (ii < 0 || ii >= mid.w) continue;
              const l = lakes.id[jj * mid.w + ii];
              if (l >= 0 && di * di + dj * dj < bestD) {
                bestD = di * di + dj * dj;
                best = l;
              }
            }
          id[k] = best;
        }
    }
    return { id, closed: lakes.closed, drop: lakes.drop };
  };
  // ---- the land's valleys and ridges on a flat map: carved by rivers and rounded by creeping
  // soil together (see gen/carve.ts), from the working grid's land, whose great valleys stay where
  // they run. Carved on cells of about a quarter of a km (finer, valleys would lie closer than on
  // real land; and no more cells than can be carved in good time), then enlarged smoothly to the
  // map's own cells: the same land whatever the map's detail.
  const carving = !!full.proj && whole && !p.surface;
  const carvedLand = (isLandF: Uint8Array, hF: Float32Array): boolean => {
    if (!carving) return false;
    progress('Carving fine valleys', 0);
    // (a power of two of the map's cells, so that maps of one land at 1024, 2048 and 4096 cells
    // are carved on one and the same grid, and are the same land)
    let fineStep = Math.max(1, 2 ** Math.round(Math.log2(CARVE_KM / dyKm(full))));
    while ((full.w / fineStep) * (full.h / fineStep) > CARVE_CELLS) fineStep *= 2;
    // (the land to start from: what the working grid has above what is built, its great valleys
    // kept and its own fine gullies smoothed away: the carving cuts the small valleys anew, as
    // tributaries of the great ones)
    const startMid = blurKm(Float32Array.from(rel, (v, k) => (land[k] ? Math.max(0, v) : 0)), mid, START_KM, 2);
    const nR = new Simplex3(subSeed(p.seed, 64));
    // (a carving grid's frame, from the land worked out about the map: the working grid's where
    // it reaches past the map, else the world's)
    let flowMid: Float32Array | null = null;
    const frameOn = (S: Grid, hS: Float32Array) =>
      full.wrap
        ? null
        : !same
          ? frameOf(mid, h, drained, [rel], [(flowMid ??= accumulate(mid, drained, erosionRain, undefined, edge?.inflows[0], ends))], S, hS)
          : outer
            ? frameOf(outer.g, outer.h, outer.d, [outer.rel], [outer.flowE], S, hS)
            : null;
    // The land carved on a grid of `step` map cells, for `steps` steps, from the working grid's
    // land or from a coarser carving (`from`).
    const carveOn = (step: number, steps: number, from: { g: Grid; z: Float32Array } | null, done: number, share: number) => {
      const S = step === 1 ? full : G(step);
      const n = S.w * S.h;
      const onto = (f: Float32Array) => (S === mid ? f : resample(f, mid, S, 'bspline'));
      const builtS = onto(built);
      // (rivers that have had time to take each other's water run lower than the first sketch of
      // them on the working grid, by about an eighth: the land is that much steeper for it, so the
      // mountains asked for stand as high carved as sketched)
      const upliftS = onto(U);
      const strikeS = onto(strike);
      for (let k = 0; k < n; k++) upliftS[k] *= CARVED_STEEPER;
      const rainS = onto(erosionRain);
      const startS = from ? resample(from.z, from.g, S, 'bspline') : onto(startMid);
      const fixed = new Uint8Array(n);
      const lakeS = new Int32Array(n).fill(-1);
      const softS = new Float32Array(n);
      const TS = sphereTables(S);
      const rockOctaves = clamp(Math.floor(Math.log2(ROCK_KM / dyKm(S))), 1, 6);
      for (let j = 0; j < S.h; j++)
        for (let i = 0; i < S.w; i++) {
          const k = j * S.w + i;
          // (land where most of the cell's own cells are land)
          let landCells = 0;
          let all = 0;
          let lakeCell = -1;
          for (let b = 0; b < step; b++)
            for (let a = 0; a < step; a++) {
              const fi = i * step + a;
              const fj = j * step + b;
              if (fi >= full.w || fj >= full.h) continue;
              const fk = fj * full.w + fi;
              all++;
              if (isLandF[fk]) landCells++;
              if (lakesF && lakesF.id[fk] >= 0) lakeCell = lakesF.id[fk];
            }
          if (2 * landCells < all) {
            fixed[k] = 1;
            startS[k] = 0;
            continue;
          }
          if (lakeCell >= 0) {
            // (a lake keeps its level)
            fixed[k] = 1;
            lakeS[k] = lakeCell;
            startS[k] = Math.max(0.5, lakeLevel[lakeCell] - builtS[k]);
            continue;
          }
          startS[k] = Math.max(0.5, startS[k]);
          if (i === 0 || j === 0 || i === S.w - 1 || j === S.h - 1) fixed[k] = 1;
          // Nothing on real land is even. The land the carving starts from is a little rough at
          // every scale from a cell to some km, so the first channels pick their own ways and not
          // the grid's axes; and its rock is harder here and softer there, in patches some km
          // across, so valleys bunch and spread instead of lying at one spacing.
          const x = TS.cosLat[j] * TS.cosLon[i];
          const y = TS.cosLat[j] * TS.sinLon[i];
          const z = TS.sinLat[j];
          // Rock differs from place to place, at every scale from some km down to the grid's
          // cell (as many octaves as the grid shows), and it lies in beds: the level lines of a
          // broad field are the beds' traces, hard and soft by turns.
          // (inside a belt the beds lie along it, slice behind slice: strike ridges and the long
          // valleys between them)
          const beds = strikeS[k] > 0 ? strikeS[k] / STRIKE_KM + 0.5 * nR.fbm(x - 3.1, y + 4.4, z - 0.7, R / 25, 2) : nR.fbm(x - 3.1, y + 4.4, z - 0.7, R / BEDS_KM, 2) * BEDS_COUNT;
          // (level land lies under its own sediment, much the same everywhere: the rock beneath
          // shows the less the gentler the land)
          const bare = clamp(upliftS[k] / ROCK_BARE, 0.2, 1);
          softS[k] = Math.exp(bare * (ROCK * nR.fbm(x + 5.3, y - 2.2, z + 1.7, R / ROCK_KM, rockOctaves) + (strikeS[k] > 0 ? BEDS_BELT : BEDS) * nR.fbm(beds + 11.3, 0.37, -0.61, 1, 3)));
          if (!from) startS[k] *= 1 + 0.02 * nR.fbm(x, y, z, R / 3, 4, 0.6) + 0.02 * ((Math.imul(k ^ 0x9e3779b9, 0x85ebca6b) >>> 0) / 4294967296 - 0.5);
        }
      // The grid's rim, where the land runs on past it. Where the water of the land beyond runs
      // out, the rim stands at that land's level, an outlet; where it runs in, the rim is land
      // like any other, and the rivers that come in over it bring the land they drain with them
      // (without them a great river's valley across the map would be a dry one, and fill up).
      const frame = frameOn(S, Float32Array.from(startS, (v, k) => (fixed[k] && v <= 0 ? -1 : Math.max(1, builtS[k] + v))));
      let inflowS: Float32Array | null = null;
      if (frame) {
        inflowS = new Float32Array(n);
        for (let j = 0; j < S.h; j++) {
          const km2 = cellAreaKm2(S, j);
          const across = j === 0 || j === S.h - 1 ? 1 : S.w - 1;
          for (let i = 0; i < S.w; i += across) {
            const k = j * S.w + i;
            if (!fixed[k] || startS[k] <= 0 || lakeS[k] >= 0) continue;
            if (frame.shut[k]) fixed[k] = 0;
            else startS[k] = Math.max(0.5, frame.bases[0][k]);
            inflowS[k] = frame.inflows[0][k] / km2;
          }
        }
      }
      const z = carve({ g: S, scatter: step > fineStep, floorKm: valleyFloorKm, inflow: inflowS, start: startS, uplift: upliftS, rain: rainS, soft: softS, fixed, theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM, steps, creepKm: CREEP_KM, onStep: (i) => progress('Carving fine valleys', done + (share * (i + 1)) / steps) });
      // A cell's height is the mean height of its ground. Where cells are much finer than the
      // land that drains to a channel's head, the carving has cut the hillsides themselves; where
      // they are as coarse as that and coarser, every cell is a channel's, and its hillsides
      // stand hidden above the channel (see `hiddenRelief`).
      const hidS = hiddenRelief(S, upliftS, rainS, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM });
      for (let j = 0; j < S.h; j++) {
        const shown = smoothstep(HEAD_KM2 / 8, HEAD_KM2, cellAreaKm2(S, j));
        for (let i = 0; i < S.w; i++) {
          const k = j * S.w + i;
          hidS[k] = fixed[k] ? 0 : hidS[k] * shown;
        }
      }
      return { S, z, builtS, fixed, lakeS, startS, hidS };
    };
    // Coarse to fine. Rivers take each other's water a cell a step, so the great valleys and the
    // divides between them settle on coarse cells, where a step reaches far (and costs little);
    // each finer grid takes that land and cuts only the valleys the coarser could not show.
    const plan = realism === 'easy' ? [16, 8, 4, 3] : realism === 'medium' ? [40, 20, 10, 5] : realism === 'high' ? [60, 30, 14, 8] : [80, 40, 20, 12];
    const levels: [number, number][] = [];
    [8, 4, 2, 1].forEach((times, n) => {
      if (times === 1 || Math.min(full.w, full.h) / (fineStep * times) >= 96) levels.push([fineStep * times, plan[n]]);
    });
    let work = 0;
    for (const [step, steps] of levels) work += steps / (step * step);
    let done = 0;
    let fine: ReturnType<typeof carveOn> | null = null;
    for (const [step, steps] of levels) {
      const share = steps / (step * step) / work;
      fine = carveOn(step, steps, fine && { g: fine.S, z: fine.z }, done, share);
      done += share;
    }
    if (!fine) return false;
    const { S, z, builtS, fixed, lakeS, startS, hidS } = fine;
    const HS = new Float32Array(z.length);
    for (let k = 0; k < z.length; k++) HS[k] = fixed[k] && lakeS[k] < 0 && startS[k] <= 0 ? -1 : Math.max(1, soft(builtS[k] + z[k] + hidS[k]));
    const HF = S === full ? HS : resample(HS, S, full, 'bspline');
    for (let k = 0; k < HF.length; k++) if (isLandF[k]) hF[k] = Math.max(1, HF[k]);
    return true;
  };
  // ---- the land's relief from real land (see gen/realLand.ts). The working grid's land gives the
  // broad forms: where the land stands high and low, and how rough it is to be (as much relief
  // as land of its steepness holds, by the laws of rivers). The forms themselves are the Earth's:
  // laid on a canvas of the library's own cells, which depends on the map's place and size and
  // not on its detail, then brought to the map's cells. Level by level: the library's first
  // level lays the ranges and valleys of some km; on a map of finer cells its second lays, over
  // that land's own broad forms, the spurs and gullies of some hundreds of metres.
  const realLand = (isLandF: Uint8Array, hF: Float32Array, shut: Uint8Array | null): boolean => {
    const lib = landLibrary();
    const base = lib?.levels[0];
    // (on maps whose cells are no more than twice the library's: a map of coarser cells has no
    // room for forms so fine, and its land is carved as before)
    if (!carving || !lib || !base || dyKm(full) > LAID_CELLS_UNDER * base.cellKm) return false;
    progress('Laying the land', 0);
    const law = { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM };
    // (the ground the first level's broad land smooths away: the relief within it is what is laid)
    const within = (1.25 * base.sigma * base.cellKm) ** 2;
    const landM = new Float32Array(N);
    const dryM = new Float32Array(N);
    const iceM = new Float32Array(N);
    const plainM = new Float32Array(N);
    for (let k = 0; k < N; k++) {
      if (!land[k]) continue;
      landM[k] = 1;
      // (a land as dry as a desert, as wet as a forest's; and one cold enough for the ice of an
      // ice age to have shaped it: a few degrees above freezing today)
      dryM[k] = 1 - smoothstep(0.15, 0.7, clim.rain[k]);
      iceM[k] = smoothstep(7, -3, clim.temp[k]);
      // (low land by the sea and the great rivers is their sediment, level; a plain that stands
      // higher is cut by its streams)
      plainM[k] = LAID_PLAIN * smoothstep(20, 120, h[k]);
    }
    // One level of the library laid on a land: `from` on grid `fromG` (the working grid's land,
    // or the land a coarser level laid), on a canvas whose cells are `ratio` of the map's.
    const lay = (level: LandLevel, ratio: number, from: Float32Array, fromG: Grid, coarse: number, rough: number, seed: number, done: number, share: number) => {
      const P = 8 * level.pool;
      const O = 2 * level.pool;
      const part = P / 4;
      // (the map and an overlap's breadth about it, in whole patches)
      const span = (cells: number) => O + Math.max(1, Math.ceil((cells / ratio + O) / (P - O))) * (P - O);
      const cw = span(full.w);
      const ch = span(full.h);
      const x0 = full.x0 - O * ratio;
      const y0 = full.y0 - O * ratio;
      const grid = (step: number) => makeGrid(WW, WH, R, ratio * step, { x0, y0, w: (cw / step - 0.5) * ratio * step, h: (ch / step - 0.5) * ratio * step }, proj);
      const C = grid(1);
      const L = coarse === 1 ? C : grid(coarse);
      const parts = grid(part);
      const wishM = new Float32Array(N);
      for (let k = 0; k < N; k++) {
        if (!land[k]) continue;
        const v = LAID_ROUGH * reliefWithin(within, U[k], erosionRain[k], law);
        wishM[k] = rough * (Math.max(LAID_LEAST, v) + plainM[k] * (1 - smoothstep(0, LAID_PLAIN_UNDER, v)));
      }
      const onParts = (f: Float32Array) => resample(f, mid, parts, 'bspline');
      const share01 = onParts(landM);
      for (let k = 0; k < share01.length; k++) share01[k] = clamp(share01[k], 0, 1);
      const laid = layLand(level, { w: cw, h: ch, land: resample(from, fromG, L, fromG === mid ? 'bspline' : 'catmull'), coarse, share: share01, wish: onParts(wishM), dry: onParts(dryM), ice: onParts(iceM), age: onParts(ageM), aged: onParts(agedM), seed, onProgress: (f) => progress('Laying the land', done + share * f) });
      // the land laid: its broad forms and the relief on them, fading out toward the shore
      const H = coarse === 1 ? laid.broad : resample(laid.broad, L, C, 'bspline');
      for (let k = 0; k < H.length; k++) H[k] = H[k] + laid.relief[k] * clamp(H[k] / LAID_SHORE, 0, 1);
      return { C, H, O, ratio };
    };
    // (the canvas's cells: the library's, drawn to a whole power of two of the map's own where
    // that is within a tenth of them, so that the laid land comes to the map's cells unblurred)
    let ratio = base.cellKm / dyKm(full);
    const pow = 2 ** Math.round(Math.log2(ratio));
    if (Math.abs(ratio / pow - 1) < 0.1) ratio = pow;
    const finer = lib.levels[1] && dyKm(full) <= LAID_FINER_UNDER * base.cellKm ? lib.levels[1] : null;
    let laid = lay(base, ratio, h, mid, 1, 1, subSeed(p.seed, 66), 0, finer ? 0.15 : 1);
    {
      // (the sea stays the sea: its floor is no part of the land's forms)
      const seaC = resample(landM, mid, laid.C, 'bspline');
      for (let k = 0; k < seaC.length; k++) laid.H[k] = seaC[k] < 0.5 ? Math.min(laid.H[k], -1) : Math.max(laid.H[k], 1);
      // Where two pieces of the first level meet, a valley of one may end against a whole ridge
      // of the other. The water cuts it through here, on the first level's own cells: a gap as
      // broad as a valley of that land, however deep the ridge (the finer level then lays its
      // forms on a land whose valleys already run through).
      openHollows(laid.C, laid.H, { most: LAID_GAP_FIRST_M, far: Math.max(2, Math.round(LAID_GAP_FIRST_KM / dyKm(laid.C))) });
    }
    if (finer) {
      const times = Math.round(base.cellKm / finer.cellKm);
      laid = lay(finer, ratio / times, laid.H, laid.C, times, LAID_FINER_ROUGH, subSeed(p.seed, 67), 0.15, 0.85);
    }
    // ---- brought to the map's cells: as it is where the canvas's cells are the map's, averaged
    // where they are a whole number of times finer, enlarged smoothly where they are coarser
    let onMap: Float32Array;
    const fold = Math.round(1 / laid.ratio);
    if (fold >= 1 && Math.abs(laid.ratio * fold - 1) < 1e-6) {
      onMap = new Float32Array(full.w * full.h);
      const cw = laid.C.w;
      for (let j = 0; j < full.h; j++)
        for (let i = 0; i < full.w; i++) {
          let v = 0;
          for (let b = 0; b < fold; b++) {
            const row = (laid.O + j * fold + b) * cw + laid.O + i * fold;
            for (let a = 0; a < fold; a++) v += laid.H[row + a];
          }
          onMap[j * full.w + i] = v / (fold * fold);
        }
    } else onMap = resample(laid.H, laid.C, full, 'catmull');
    // ---- the floors of the great rivers, as the working grid has them: how much of each cell
    // is a river's floor, and how high that floor lies (the river's own level beside it)
    let floorF: Float32Array | null = null;
    let bedF: Float32Array | null = null;
    {
      const carried = accumulate(mid, drained, erosionRain, undefined, edge?.inflows[0], ends);
      const great = new Uint8Array(N);
      let some = false;
      for (let k = 0; k < N; k++)
        if (land[k] && carried[k] >= LAID_FLOOR_FROM && !(lakes && lakes.id[k] >= 0)) {
          great[k] = 1;
          some = true;
        }
      if (some) {
        const { dist, near } = distanceField(mid, great, 60);
        const floorM = new Float32Array(N);
        const levelM = new Float32Array(N);
        for (let k = 0; k < N; k++) {
          const r = near[k];
          if (!land[k] || r < 0) continue;
          const half = Math.min(LAID_FLOOR_MOST, valleyFloorKm(carried[r], U[r]));
          const gentle = 1 - smoothstep(LAID_FLOOR_GENTLE, 3 * LAID_FLOOR_GENTLE, LAID_ROUGH * reliefWithin(within, U[k], erosionRain[k], law));
          const part = (1 - smoothstep(half, half + Math.max(LAID_BLUFF_KM, 0.5 * half), dist[k])) * gentle;
          floorM[k] = part;
          levelM[k] = part * (h[r] + LAID_FLOOR_RISE * dist[k]);
        }
        floorF = resample(floorM, mid, full, 'bspline');
        bedF = resample(levelM, mid, full, 'bspline');
      }
    }
    for (let k = 0; k < hF.length; k++) {
      if (!isLandF[k]) continue;
      let v = onMap[k];
      if (floorF && bedF && floorF[k] > 1e-3) {
        // (the floor lies where the land is already the valley's bottom: a spur that stands
        // high over the river within the floor's breadth stays a spur)
        const bed = bedF[k] / floorF[k];
        const part = Math.min(1, floorF[k]) * (1 - smoothstep(LAID_FLOOR_OVER / 3, LAID_FLOOR_OVER, v - bed));
        v += part * (bed - v);
      }
      hF[k] = Math.max(1, soft(v));
    }
    // (the lakes level, and the land's hollows opened to the water about them)
    if (lakesF) for (let k = 0; k < hF.length; k++) if (lakesF.id[k] >= 0 && isLandF[k]) hF[k] = levelF[lakesF.id[k]];
    const was = openHollows(full, hF, { most: LAID_GAP_M, far: Math.max(2, Math.round(LAID_GAP_KM / dyKm(full))), deep: LAID_GORGE_M, near: Math.max(2, Math.round(LAID_GORGE_KM / dyKm(full))), side: LAID_GORGE_SIDE, shut, keep: lakesF?.id });
    // ---- a hollow the water could not open stands full: in a wet land a lake, where it is deep
    // and broad enough to be one (in a dry land its floor is a level pan, and stays as it was
    // filled). Each new lake joins the map's own, with its level.
    {
      const fw = full.w;
      const fh = full.h;
      const km2 = dyKm(full) ** 2;
      const seen = new Uint8Array(fw * fh);
      const stack = new Int32Array(fw * fh);
      const found: { cells: Int32Array; level: number }[] = [];
      for (let k0 = 0; k0 < fw * fh; k0++) {
        if (seen[k0] || !isLandF[k0] || hF[k0] - was[k0] < 1 || (lakesF && lakesF.id[k0] >= 0)) continue;
        let top = 0;
        let count = 0;
        let deep = 0;
        let level = Infinity;
        stack[top++] = k0;
        seen[k0] = 1;
        while (top > count) {
          const c = stack[count++];
          deep += hF[c] - was[c];
          if (hF[c] < level) level = hF[c];
          const ci = c % fw;
          const cj = (c / fw) | 0;
          for (let dj = -1; dj <= 1; dj++)
            for (let di = -1; di <= 1; di++) {
              const i = ci + di;
              const j = cj + dj;
              if (i < 0 || j < 0 || i >= fw || j >= fh) continue;
              const q = j * fw + i;
              if (seen[q] || !isLandF[q] || hF[q] - was[q] < 1 || (lakesF && lakesF.id[q] >= 0)) continue;
              seen[q] = 1;
              stack[top++] = q;
            }
        }
        if (count * km2 < LAID_LAKE_KM2 || deep / count < LAID_LAKE_DEEP) continue;
        // (how wet the land is there, as the working grid has it)
        const mk = Math.min(mid.h - 1, Math.max(0, Math.floor((full.y0 + ((k0 / fw) | 0) + 0.5 - mid.y0) / mid.step))) * mid.w + Math.min(mid.w - 1, Math.max(0, Math.floor((full.x0 + (k0 % fw) + 0.5 - mid.x0) / mid.step)));
        // (a lake where the land is wet and the ice has been: elsewhere the rivers have had
        // their time, and a hollow's floor is what they laid down)
        if (clim.rain[mk] < LAID_LAKE_RAIN || iceM[mk] < LAID_LAKE_ICE) continue;
        found.push({ cells: stack.slice(0, count), level });
      }
      if (found.length) {
        const before = levelF.length;
        const levels = new Float32Array(before + found.length);
        levels.set(levelF);
        const closed = new Uint8Array(before + found.length);
        const drop = new Float32Array(before + found.length);
        if (lakesF) {
          closed.set(lakesF.closed);
          drop.set(lakesF.drop);
        }
        const id = lakesF ? lakesF.id : new Int32Array(fw * fh).fill(-1);
        found.forEach((lake, n) => {
          levels[before + n] = lake.level;
          shaped.lakeKind.push('basin');
          shaped.lakeDeep.push(undefined);
          for (const c of lake.cells) {
            // (the water stands level: ground a little above it at the hollow's edge is its shore)
            if (was[c] >= lake.level) hF[c] = was[c];
            else {
              id[c] = before + n;
              hF[c] = lake.level;
            }
          }
        });
        lakesF = { id, closed, drop };
        levelF = levels;
      }
    }
    return true;
  };
  let lakesF: Lakes | null = null;
  // (land laid from the Earth: the level its rivers' water stands at, see `carveRivers`)
  let riverLevel: Float32Array | null = null;
  // (each lake's level on the map's own grid, m)
  let levelF = lakeLevel;
  let height: Float32Array;
  // Where the map is finer than the working grid (and but for the quickest setting), its valleys
  // and its coast are worked out again on the map's own grid: the land's small valleys, a cell
  // or two wide, are cut by the same balance of uplift and rivers that cut the great ones, and
  // the coast has its bays and capes down to the cell. (Else: the working grid's land enlarged
  // smoothly, with bumps where it is rough.)
  const refined = midStep > 1 && realism !== 'easy' && whole && !p.surface;
  if (real) {
    // ---- land laid from the Earth: on the map's own cells as it was read there (a map finer
    // than the working grid), else the working grid's own; then its water
    const fw = full.w;
    let lakeIdF: Int32Array;
    if (real.fine) {
      height = new Float32Array(real.fine.h);
      lakeIdF = real.fine.lake;
    } else {
      height = new Float32Array(fw * full.h);
      lakeIdF = new Int32Array(fw * full.h).fill(-1);
      const i0 = Math.round((full.x0 - mid.x0) / mid.step);
      const j0 = Math.round((full.y0 - mid.y0) / mid.step);
      for (let j = 0; j < full.h; j++)
        for (let i = 0; i < fw; i++) {
          const k = (j0 + j) * mid.w + i0 + i;
          height[j * fw + i] = real.ground[k];
          if (lakes) lakeIdF[j * fw + i] = lakes.id[k];
        }
    }
    lakesF = lakes ? { id: lakeIdF, closed: lakes.closed, drop: lakes.drop } : null;
    const frame = frameFor(height);
    const water = on?.options.bare ? { lakes: lakesF, levels: levelF, sinks: null } : settleWater(full, height, lakesF, levelF, frame?.shut ?? null, true);
    lakesF = water.lakes;
    levelF = new Float32Array(water.levels);
    if (lakesF) for (let k = 0; k < height.length; k++) if (lakesF.id[k] >= 0) height[k] = levelF[lakesF.id[k]];
    progress('Tracing rivers', 0);
    if (p.rivers > 0) {
      // (the water's ways are found over the land with its small hollows full; the land itself stays as the Earth has it)
      riverLevel = height.slice();
      const over = drainOver(full, riverLevel, lakesF, frame?.shut, water.sinks);
      const A = accumulate(full, over.d, same ? clim.rain : resample(clim.rain, mid, full, 'bspline'), undefined, frame?.inflows[1], over.ends);
      let mA = 1;
      for (let k = 0; k < A.length; k++) if (height[k] > 0 && A[k] > mA) mA = A[k];
      rivers = trace(full, over.d, A, riverLevel, mA, lakesF);
    }
  } else if (refined) {
    // the coast: how far each cell lies inside the land (positive) or the sea, enlarged smoothly,
    // with bays and capes finer than the working grid's cells
    const side = new Float32Array(N);
    // (a pocket of sea made land stays land: as far inside the land as it lay under the sea)
    for (let k = 0; k < N; k++) {
      const v = s.landness[k] - t;
      side[k] = land[k] ? Math.max(0.02, v < 0 ? 0.05 - 0.5 * v : v) : Math.min(-0.02, v);
    }
    const sideF = resample(side, mid, full, 'bspline');
    const hF = resample(h, mid, full, 'catmull');
    const builtF = resample(built, mid, full, 'bspline');
    const UF = resample(U, mid, full, 'bspline');
    const rainF = resample(erosionRain, mid, full, 'bspline');
    const fw = full.w;
    const fh = full.h;
    // (a piece of a continent asked for as land all over has no sea)
    const allLand = !!piece && p.landFraction >= 0.995;
    const isLand = new Uint8Array(fw * fh);
    for (let j = 0; j < fh; j++)
      for (let i = 0; i < fw; i++) {
        const k = j * fw + i;
        const x = FT.cosLat[j] * FT.cosLon[i];
        const y = FT.cosLat[j] * FT.sinLon[i];
        const z = FT.sinLat[j];
        // (the coast moves by about a cell of the working grid at most: by how fast the field
        // changes across it here)
        const l = sideF[j * fw + (full.wrap ? (i - 1 + fw) % fw : Math.max(0, i - 1))];
        const r = sideF[j * fw + (full.wrap ? (i + 1) % fw : Math.min(fw - 1, i + 1))];
        const u = sideF[Math.max(0, j - 1) * fw + i];
        const d = sideF[Math.min(fh - 1, j + 1) * fw + i];
        const grad = Math.hypot(r - l, d - u) / 2;
        const v = sideF[k] + 1.6 * midStep * grad * nD.fbm(x, y, z, fineF * 0.6, 3, 0.6);
        isLand[k] = v > 0 || allLand ? 1 : 0;
        // (a cell the coast gave to the land stands just above the sea, one it took just under)
        hF[k] = isLand[k] ? Math.max(2, hF[k]) : Math.min(-3, hF[k]);
      }
    const frame = frameFor(hF);
    lakesF = lakesOn(isLand);
    if (realLand(isLand, hF, frame?.shut ?? null) || carvedLand(isLand, hF)) {
      height = hF;
      if (lakesF) for (let k = 0; k < height.length; k++) if (lakesF.id[k] >= 0) height[k] = levelF[lakesF.id[k]];
      progress('Tracing rivers', 0);
      if (p.rivers > 0) rivers = traceFull(height, resample(clim.rain, mid, full, 'bspline'), frame, lakesF);
    } else {
    const hidF = hiddenRelief(full, UF, rainF, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM });
    if (lakesF) for (let k = 0; k < hidF.length; k++) if (lakesF.id[k] >= 0) hidF[k] = 0;
    if (lakesF) {
      const low = new Float32Array(lakeLevel.length).fill(Infinity);
      for (let k = 0; k < builtF.length; k++) if (lakesF.id[k] >= 0) low[lakesF.id[k]] = Math.min(low[lakesF.id[k]], builtF[k]);
      for (let k = 0; k < builtF.length; k++) if (lakesF.id[k] >= 0) builtF[k] = low[lakesF.id[k]];
    }
    const relF = steadyState(full, hF, UF, rainF, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM, passes: 1, lakes: lakesF, frame: frame && { shut: frame.shut, base: frame.bases[0], inflow: frame.inflows[0] } }, () => progress('Carving fine valleys', 0.6));
    height = hF;
    for (let k = 0; k < height.length; k++) if (isLand[k]) height[k] = Math.max(1, soft(builtF[k] + relF[k] + hidF[k]));
    if (lakesF) {
      levelF = new Float32Array(lakeLevel.length);
      for (let k = 0; k < height.length; k++) if (lakesF.id[k] >= 0) levelF[lakesF.id[k]] = height[k];
    }
    // (soil creep rounds the land between the smallest valleys)
    creepOver(full, height, isLand, UF);
    diffuse(full, height, 1);
    if (realism === 'ultra') erode(full, height, rainF, 6, ERODE_K, (i) => progress('Carving fine valleys', 0.6 + (0.4 * (i + 1)) / 6));
    if (lakesF) for (let k = 0; k < height.length; k++) if (lakesF.id[k] >= 0) height[k] = levelF[lakesF.id[k]];
    // the rivers, traced along the valleys they run in
    progress('Tracing rivers', 0);
    if (p.rivers > 0) rivers = traceFull(height, resample(clim.rain, mid, full, 'bspline'), frame, lakesF);
    }
  } else {
    height = same ? h.slice() : resample(h, mid, full, 'catmull');
    const rugF = same ? rug : resample(rug, mid, full, 'bspline');
    const coarseH = same ? null : h;
    // the bumps are about seven cells across, so their height scales with the cell: the same
    // slopes on a planet's ~10 km cells and a regional map's 250 m ones, as in real terrain
    // (300 m bumps every 1.7 km would make a regional map's every plain look like badlands)
    const amp = (40 + 260 * rough) * Math.min(1, dyKm(full) / 9);
    for (let j = 0; j < full.h; j++)
      for (let i = 0; i < full.w; i++) {
        const k = j * full.w + i;
        let v = height[k];
        const x = FT.cosLat[j] * FT.cosLon[i];
        const y = FT.cosLat[j] * FT.sinLon[i];
        const z = FT.sinLat[j];
        // keep the coastline where the working grid put it
        const wasLand = coarseH ? sampleAt(coarseH, mid, full.x0 + i + 0.5, full.y0 + j + 0.5) > 0 : v > 0;
        const r = rugF[k];
        if (wasLand && r > 0.06) v += r * r * amp * nD.fbm(x, y, z, fineF, 2);
        height[k] = wasLand ? Math.max(1, v) : Math.min(-2, v);
      }
    // (the lakes: level, as the working grid has them)
    lakesF = lakesOn(null);
    const level = () => {
      if (lakesF) for (let k = 0; k < height.length; k++) if (lakesF.id[k] >= 0) height[k] = height[k] > 0 ? levelF[lakesF.id[k]] : ((lakesF.id[k] = -1), height[k]);
    };
    level();
    // (a flat map's valleys carved on the map's own grid; its rivers then run in them)
    const isLand = Uint8Array.from(height, (v) => (v > 0 ? 1 : 0));
    const real = realLand(isLand, height, frameFor(height)?.shut ?? null) || carvedLand(isLand, height);
    if (real) level();
    if (realism === 'ultra' && !real) {
      // fine valleys cut into the full-resolution relief, then rivers that follow them
      const rainF = resample(clim.rain, mid, full, 'bspline');
      erode(full, height, rainF, 10, ERODE_K, (i) => progress('Carving fine valleys', (i + 1) / 10));
      level();
      progress('Tracing rivers', 0);
      if (p.rivers > 0) rivers = traceFull(height, rainF, frameFor(height), lakesF);
    } else if ((apron || real) && p.rivers > 0) rivers = traceFull(height, same ? clim.rain : resample(clim.rain, mid, full, 'bspline'), frameFor(height), lakesF);
  }
  // every river runs downhill in its own bed
  carveRivers(full, height, rivers, dyKm(full), riverLevel);

  // ---- the lakes: each cell's water level on the lake layer, and the lake's bed under it (deep
  // in a rift, shallow in a basin; never below the sea: a bed under the sea would be sea)
  let lake: Float32Array | undefined;
  if (lakesF && lakesF.id.some((v) => v >= 0)) {
    lake = new Float32Array(height.length).fill(NO_LAKE);
    const id = lakesF.id;
    const shore = distanceField(full, Uint8Array.from(id, (v) => (v < 0 ? 1 : 0)), 300).dist;
    const far = new Float32Array(levelF.length);
    for (let k = 0; k < id.length; k++) if (id[k] >= 0 && shore[k] > far[id[k]]) far[id[k]] = Math.min(300, shore[k]);
    const rnd = mulberry32(subSeed(p.seed, 92));
    const deep = shaped.lakeKind.map((kind, l) => {
      const v = rnd();
      // (a lake without an outflow is a shallow pan; a rift's lake is as deep as its trough)
      if (lakesF!.closed[l]) return 3 + 25 * v;
      return kind === 'rift' ? 250 + 900 * v : kind === 'crater' ? (shaped.lakeDeep[l] ?? 150) : kind === 'basin' ? 12 + 60 * v : 30 + 220 * v;
    });
    const cellKm = dyKm(full);
    for (let k = 0; k < id.length; k++) {
      const l = id[k];
      if (l < 0) continue;
      const L = levelF[l];
      // (deepest in the lake's middle, shelving to the shore)
      const depth = Math.min(L - 1.5, deep[l] * Math.pow(Math.min(1, (shore[k] + 0.5 * cellKm) / Math.max(cellKm, far[l])), 0.8));
      lake[k] = p.seaLevel + L;
      // (a lake that stands less than its depth above the sea, by a low shore of the real Earth, has its bed halfway down to the sea)
      const bed = L - Math.max(0.4, depth);
      height[k] = bed > 0 ? bed : 0.5 * L;
    }
  }

  // ---- biomes on the half-resolution biome grid, from climate, terrain and water
  progress('Painting biomes', 0);
  const bx0 = Math.floor(rx0 / 2);
  const by0 = Math.floor(ry0 / 2);
  const bw = Math.ceil(rw / 2);
  const bh = Math.ceil(rh / 2);
  let biome: Uint8Array | null = null;
  if (p.surface) {
    // no water: lift the whole relief above sea level, ocean basins and all
    const k = dryOut(h, maxE);
    for (let i = 0; i < height.length; i++) height[i] = k(height[i]);
    rivers = [];
    if (p.biomes) biome = paintSurface(p, mid, h, { x0: bx0, y0: by0, w: bw, h: bh });
  } else if (p.biomes) biome = paintBiomes(p, mid, h, clim, coastKm, flow, maxFlow, rivers, { x0: bx0, y0: by0, w: bw, h: bh }, { height, x0: rx0, y0: ry0, w: rw, h: rh, km: dyKm(full) });

  for (let k = 0; k < height.length; k++) height[k] = clamp(p.seaLevel + height[k], p.minElevation, p.seaLevel + maxE);

  // ---- the young ranges as crest lines, with their relief over the land beneath them
  let ranges: GenRange[] | undefined;
  let relief: Float32Array | undefined;
  if (ranged && baseMid) {
    progress('Tracing mountain ranges', 0);
    // (on a piece of a continent a belt is as long as the map shows of it)
    // (and no longer: the working grid's crests beyond the map's frame are not the map's)
    // (and its old belts ranges beside the young)
    const belts = piece ? Float32Array.from(oro, (v, k) => Math.max(v, OLD_BELT * anc[k])) : oro;
    // (a flat world's ranges are as long as its belts are broad: shorter on a smaller world)
    const crests = piece ? withinMap(crestLines(mid, belts, land, Math.min(350, 0.4 * flatKm), worldBelts(mid)), ox, oy, p.W, p.H) : crestLines(mid, belts, land, Math.max(120, 350 * worldBelts(mid)), worldBelts(mid));
    const baseF = same ? baseMid : resample(baseMid, mid, full, 'bspline');
    const beltF = same ? belts : resample(belts, mid, full, 'bspline');
    relief = new Float32Array(height.length);
    for (let k = 0; k < height.length; k++) {
      const top = height[k] - p.seaLevel;
      if (top <= 0 || beltF[k] < 0.05) continue;
      // (fading in over the belt's edge, so the land beneath meets the land around)
      // (a lake's bed is no part of a range's relief)
      if (lake && lake[k] !== NO_LAKE) continue;
      relief[k] = Math.max(0, top - Math.max(2, baseF[k])) * smoothstep(0.05, 0.2, beltF[k]);
    }
    ranges = crests.map((c) => {
      let top = 0;
      for (const [x, y] of c.points) {
        const i = Math.floor(x - full.x0);
        const j = Math.floor(y - full.y0);
        for (let dj = -3; dj <= 3; dj++)
          for (let di = -3; di <= 3; di++) {
            let ii = i + di;
            const jj = j + dj;
            if (jj < 0 || jj >= full.h) continue;
            if (full.wrap) ii = ((ii % full.w) + full.w) % full.w;
            else if (ii < 0 || ii >= full.w) continue;
            top = Math.max(top, height[jj * full.w + ii] - p.seaLevel);
          }
      }
      return { points: c.points, heightM: Math.round(Math.max(300, top) / 10) * 10, widthKm: Math.round(2 * c.halfWidthKm) };
    });
  }
  // (a piece of a continent was made in its world's cells: back to the map's own)
  if (ox || oy) {
    for (const r of rivers) r.points = r.points.map(([x, y]) => [x - ox, y - oy]);
    if (ranges) for (const r of ranges) r.points = r.points.map(([x, y]) => [x - ox, y - oy]);
  }
  progress('Done', 1);
  return {
    height,
    biome,
    biomeRegion: { x0: bx0 - ox / 2, y0: by0 - oy / 2, w: bw, h: bh },
    region: { x0: rx0 - ox, y0: ry0 - oy, w: rw, h: rh },
    rivers,
    ranges,
    relief,
    lake,
  };
}

/**
 * A region at its true size: land, belts and rivers as large as on Earth (see gen/region.ts), then
 * the same climate, rivers and biomes as a world.
 */
function generateRegion(p: GenParams, rg: Grid, mid: Grid, full: Grid, progress: Progress): GenResult {
  const N = mid.w * mid.h;
  const t = p.template ?? 'none';
  const regionKinds: Template[] = ['part', 'coast', 'peninsula', 'inland', 'isle', 'crater', 'innerSea', 'shattered', 'mainland'];
  const layout: RegionLayout = regionKinds.includes(t) ? (t as RegionLayout) : p.type === 'pangaea' ? 'pangaea' : p.type === 'archipelago' ? 'archipelago' : 'continents';
  const reg = regionalRelief(rg, {
    layout,
    seed: p.seed,
    cellKm: p.flat!.cellKm!,
    landFraction: p.landFraction,
    mountains: p.mountains,
    ranges: p.ranges ?? 0.5,
    roughness: p.roughness,
    maxElevation: p.maxElevation,
    maxDepth: Math.max(200, p.seaLevel - p.minElevation),
    plan: p.plan,
    progress,
  });
  // the relief on the working grid: averaged over its cells
  const f = Math.round(mid.step / rg.step);
  // (always a copy: tracing the rivers fills every hollow up to its spill, and on the map itself each
  // would stand as a level shelf)
  const h = f === 1 ? reg.h.slice() : new Float32Array(N);
  if (f > 1)
    for (let j = 0; j < mid.h; j++)
      for (let i = 0; i < mid.w; i++) {
        let sum = 0;
        let n = 0;
        for (let y = j * f; y < Math.min(rg.h, (j + 1) * f); y++)
          for (let x = i * f; x < Math.min(rg.w, (i + 1) * f); x++) {
            sum += reg.h[y * rg.w + x];
            n++;
          }
        h[j * mid.w + i] = sum / Math.max(1, n);
      }
  const land = Uint8Array.from(h, (v) => (v > 0 ? 1 : 0));
  const isCoast = new Uint8Array(N);
  for (let j = 0; j < mid.h; j++)
    for (let i = 0; i < mid.w; i++) {
      const k = j * mid.w + i;
      if (i + 1 < mid.w && land[k] !== land[k + 1]) isCoast[k] = isCoast[k + 1] = 1;
      if (j + 1 < mid.h && land[k] !== land[k + mid.w]) isCoast[k] = isCoast[k + mid.w] = 1;
    }
  const coastKm = distanceField(mid, isCoast, 4000).dist;

  progress('Simulating climate', 0);
  const proj = mid.proj!;
  const climateLat = (lat: number) => ((p.flat!.climateLatDeg + (lat / Math.max(1e-6, proj.lat(0))) * (p.flat!.climateSpanDeg / 2)) * Math.PI) / 180;
  // (a region's rain is smoothed over tens of km, not a planet's hundred and more: a range's rain
  // shadow shows)
  const regionKm = Math.max(full.W, full.H) * p.flat!.cellKm!;
  const clim = climate(mid, h, coastKm, { warmth: p.warmth ?? 0, wetness: p.wetness ?? 0, winds: true, seed: subSeed(p.seed, 50), climateLat, wind: p.wind, rainBlurKm: p.plan ? 40 : Math.min(80, Math.max(25, regionKm * 0.08)), rainScale: p.plan?.winds ? 1.15 : 0.95 + 0.5 * smoothstep(500, 3000, regionKm), winds2: p.plan?.winds });
  if (p.plan?.climate) sketchClimate({ land: [], climate: p.plan.climate }, mid, clim.temp, clim.rain);

  // ---- rivers: as wide as the water they carry (about 4.5·√Q metres; 300 mm a year of runoff)
  progress('Tracing rivers', 0);
  const drained = steepest(mid, h, drain(mid, h, 'winding'));
  const flow = accumulate(mid, drained, clim.rain);
  let maxFlow = 1;
  for (let k = 0; k < N; k++) if (h[k] > 0 && flow[k] > maxFlow) maxFlow = flow[k];
  const cellKm = dyKm(full);
  const manyRivers = p.rivers > MANY_RIVERS;
  const rivers: GenRiver[] =
    p.rivers <= 0
      ? []
      : traceRivers(
          mid,
          drained,
          flow,
          h,
          p.rivers,
          // a great map is asked for many more rivers than a region (as many as its land holds): the
          // least of them drain less of it in proportion, and their heads stand some 20 km apart on
          // the ground, not a share of the map
          Math.max(40, maxFlow * 0.004 * (manyRivers ? MANY_RIVERS / p.rivers : 1)),
          manyRivers ? Math.max(3, Math.round(20 / dyKm(mid))) : undefined,
        ).map((r) => {
          const q = 0.01 * r.area;
          return { points: r.points, widthKm: 0.0045 * Math.sqrt(q), widthCells: cartographicWidthForFlow(q, cellKm) };
        });

  // ---- full resolution
  progress('Adding detail', 0);
  const up = (a: Float32Array, kind: 'catmull' | 'bspline') => (rg.step === 1 ? a.slice() : resample(a, rg, full, kind));
  const height = up(reg.h, 'catmull');
  // the coast: on the full grid it follows the land's signed distance to it, interpolated
  // smoothly and a little uneven at the scale of the coarser cells (not their staircase)
  const coastF = rg.step === 1 ? null : resample(reg.coastSigned, rg, full, 'bspline');
  const coastN = new Simplex3(subSeed(p.seed, 63));
  const rgKm = p.flat!.cellKm! * rg.step;
  for (let k = 0; k < height.length; k++) {
    let wasLand: boolean;
    if (!coastF) wasLand = !!reg.land[k];
    else {
      const x = k % full.w;
      const y = (k / full.w) | 0;
      wasLand = coastF[k] + 0.45 * rgKm * coastN.fbm(x / 3.1, y / 3.1, 0.5, 1, 2) > 0;
    }
    height[k] = wasLand ? Math.max(1, height[k]) : Math.min(-2, height[k]);
  }
  const relief = up(reg.rangeRelief, 'bspline');
  // a region made on a grid twice as coarse: its ranges, stretched to the map's own cells, would
  // show smooth facets close up; the water cuts their small valleys again on the map's grid (only
  // round the ranges, where the cut shows)
  if (rg.step > 1 && reg.ranges.length) {
    progress('Carving fine valleys', 0);
    const carveBy = relief;
    let x0 = full.w;
    let y0 = full.h;
    let x1 = -1;
    let y1 = -1;
    for (let k = 0; k < relief.length; k++)
      if (carveBy[k] > 30) {
        const x = k % full.w;
        const y = (k / full.w) | 0;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    if (x1 > x0 && y1 > y0) {
      const win = makeGrid(full.W, full.H, full.R, 1, { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, full.proj);
      const hw = new Float32Array(win.w * win.h);
      for (let j = 0; j < win.h; j++) for (let i = 0; i < win.w; i++) hw[j * win.w + i] = height[(y0 + j) * full.w + x0 + i];
      const before = hw.slice();
      // (a drawn layout: its ground uneven in proportion to its slope, so water on it branches rather
      // than running in parallel lines, and cut harder: its valleys as fine as the map's own cell)
      if (p.plan) {
        const pn = new Simplex3(subSeed(p.seed, 64));
        const at = (i: number, j: number) => before[Math.min(win.h - 1, Math.max(0, j)) * win.w + Math.min(win.w - 1, Math.max(0, i))];
        for (let j = 0; j < win.h; j++)
          for (let i = 0; i < win.w; i++) {
            const k = j * win.w + i;
            if (before[k] <= 0) continue;
            const slopeCell = Math.hypot(at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1)) / 2;
            hw[k] += slopeCell * (1.5 * pn.fbm((x0 + i) / 5, (y0 + j) / 5, 0.5, 1, 2) + 1.2 * pn.fbm((x0 + i) / 14, (y0 + j) / 14, 3.5, 1, 2));
          }
      }
      const iters = p.plan ? 12 : 8;
      erode(win, hw, null, iters, p.plan ? 0.08 : 0.045, (i) => progress('Carving fine valleys', (i + 1) / iters));
      for (let j = 0; j < win.h; j++)
        for (let i = 0; i < win.w; i++) {
          const k = (y0 + j) * full.w + x0 + i;
          if (height[k] <= 0) continue;
          // in the ranges, fading out over their foothills
          const t = smoothstep(30, 400, carveBy[k]);
          const cut = (before[j * win.w + i] - hw[j * win.w + i]) * t;
          height[k] -= cut;
          relief[k] = Math.max(0, relief[k] - cut);
        }
    }
  }
  // (real mountains again at the map's own cell: the same land as on the coarser grid, finer)
  if (p.plan?.belts) applyBelts(full, p.flat!.cellKm!, p.plan.belts, height, subSeed(p.seed, 411));
  carveRivers(full, height, rivers, cellKm);
  // hollows for a drawn layout's lakes, dug after the rivers: a river across one is its outlet
  if (p.plan?.basins) {
    const bn = new Simplex3(subSeed(p.seed, 65));
    for (const q of p.plan.basins) {
      const cx = q.u * full.w;
      const cy = q.v * full.h;
      const a = (q.deg * Math.PI) / 180;
      const r = Math.ceil((1.6 * Math.max(q.rxKm, q.ryKm)) / cellKm);
      for (let j = Math.max(0, Math.floor(cy) - r); j <= Math.min(full.h - 1, Math.floor(cy) + r); j++)
        for (let i = Math.max(0, Math.floor(cx) - r); i <= Math.min(full.w - 1, Math.floor(cx) + r); i++) {
          const k = j * full.w + i;
          if (height[k] <= 0) continue;
          const dx = (i + 0.5 - cx) * cellKm;
          const dy = (j + 0.5 - cy) * cellKm;
          const al = (dx * Math.cos(a) + dy * Math.sin(a)) / q.rxKm;
          const ac = (-dx * Math.sin(a) + dy * Math.cos(a)) / q.ryKm;
          const d = Math.hypot(al, ac) * (1 + 0.3 * bn.fbm((i * cellKm) / Math.max(12, q.ryKm), (j * cellKm) / Math.max(12, q.ryKm), 7.5, 1, 3, 0.55));
          if (d < 1.5) height[k] = Math.max(3, height[k] - q.depthM * (1 - smoothstep(0.55, 1.5, d)));
        }
    }
  }

  progress('Painting biomes', 0);
  const bw = Math.ceil(full.w / 2);
  const bh = Math.ceil(full.h / 2);
  const biome = p.biomes ? paintBiomes(p, mid, h, clim, coastKm, flow, maxFlow, rivers, { x0: 0, y0: 0, w: bw, h: bh }) : null;
  const maxE = p.maxElevation;
  for (let k = 0; k < height.length; k++) height[k] = clamp(p.seaLevel + height[k], p.minElevation, p.seaLevel + maxE);

  for (let k = 0; k < relief.length; k++) relief[k] = Math.max(0, Math.min(relief[k], height[k] - p.seaLevel));
  progress('Done', 1);
  return {
    height,
    biome,
    biomeRegion: { x0: 0, y0: 0, w: bw, h: bh },
    region: { x0: 0, y0: 0, w: full.w, h: full.h },
    rivers,
    // (a drawn layout's mountains are plain terrain: there is more to them than lines could rebuild)
    ranges: p.plan ? [] : reg.ranges.map((r) => ({ points: r.points, heightM: r.heightM, widthKm: r.widthKm })),
    relief: p.plan ? undefined : relief,
  };
}

/** Small RGBA picture of a generated world for previews (biomes, depth and hill shading). */
export function previewImage(r: GenResult, w: number): Uint8ClampedArray {
  const H = r.region.h;
  const out = new Uint8ClampedArray(w * H * 4);
  const pal: [number, number, number][] = [
    [150, 170, 104],
    [79, 116, 62],
    [190, 170, 110],
    [214, 190, 135],
    [104, 120, 84],
    [240, 242, 246],
    [140, 132, 120],
    [196, 184, 120],
  ];
  for (let j = 0; j < H; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const lakeAt = r.lake && r.lake[k] !== NO_LAKE;
      const v = lakeAt ? -60 : r.height[k];
      const o = k * 4;
      if (v <= 0) {
        const d = Math.min(1, -v / 5000);
        out[o] = 92 - 50 * d;
        out[o + 1] = 140 - 60 * d;
        out[o + 2] = 170 - 50 * d;
      } else {
        let cr = 0;
        let cg = 0;
        let cb = 0;
        let tw = 0;
        if (r.biome) {
          const bo = (Math.min(r.biomeRegion.h - 1, j >> 1) * r.biomeRegion.w + Math.min(r.biomeRegion.w - 1, i >> 1)) * BIOME_CHANNELS;
          for (let c = 0; c < BIOME_CHANNELS; c++) {
            const wv = r.biome[bo + c];
            cr += pal[c][0] * wv;
            cg += pal[c][1] * wv;
            cb += pal[c][2] * wv;
            tw += wv;
          }
        }
        if (tw < 1) {
          [cr, cg, cb] = [160, 170, 115];
          tw = 1;
        }
        const e = Math.min(1, v / 6000);
        out[o] = (cr / tw) * (1 - e * 0.3) + 200 * e * 0.3;
        out[o + 1] = (cg / tw) * (1 - e * 0.3) + 190 * e * 0.3;
        out[o + 2] = (cb / tw) * (1 - e * 0.3) + 180 * e * 0.3;
      }
      const l = r.height[j * w + ((i - 1 + w) % w)];
      const u = r.height[Math.max(0, j - 1) * w + i];
      const shade = clamp(1 + ((Math.max(0, l) - Math.max(0, v)) + (Math.max(0, u) - Math.max(0, v))) / 1800, 0.6, 1.3);
      out[o] *= shade;
      out[o + 1] *= shade;
      out[o + 2] *= shade;
      out[o + 3] = 255;
    }
  return out;
}
