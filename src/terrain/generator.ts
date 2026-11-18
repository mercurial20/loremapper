import { clamp, mulberry32, smoothstep } from '../core/math';
import { Simplex3, subSeed } from '../core/noise3';
import { BIOME_CHANNELS } from '../core/planet';
import { BIOME_DESERT, BIOME_FARM, BIOME_ROCK, BIOME_SNOW, biomeWeights, climate, type Climate, type Wind } from './gen/climate';
import { sketchClimate, sketchShape, type Shape, type Sketch } from './gen/sketch';
import { blurKm, cellAreaKm2, components, distanceField, dxKm, dyKm, latOf, lonOf, makeGrid, mercatorPatch, radPerCell, resample, sampleAt, sphereTables, thresholdForFraction, worldForms, worldZoom, type Grid } from './gen/grid';
import { accumulate, diffuse, drain, erode, steadyState, steepest, traceRivers, type Drainage } from './gen/hydrology';
import { layoutMismatch, plateBase, tectonics, type Layout, type Tectonics } from './gen/plates';
import { crestLines } from './gen/crests';
import { applyBelts } from './gen/realBelts';
import { regionalRelief, type RegionLayout, type RegionPlan } from './gen/region';
import { cartographicWidthForFlow } from '../model/rivers';

/**
 * World generator, version 3: plate tectonics set where land rises and how
 * fast; the relief is the steady state of that uplift against river incision
 * (stream-power law), so valleys, ridges and river networks follow real
 * scaling laws. Wind-driven climate, drainage-basin rivers and biomes.
 * Deterministic: one version + settings + seed = one map.
 */
export const GENERATOR_VERSION = 3;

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
}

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
 * Channel steepness by setting, m/km at 1 km² of upstream area: S = U · A^(−θ).
 * Earth's rivers span roughly 20 (cratons) to 1000+ (Himalaya) on this scale.
 */
const UPLIFT = { plain: 20, hills: 110, range: 700, old: 180, arc: 300 };
/** Concavity of river profiles (Flint's law); 0.45 is the usual reference value. */
const THETA = 0.45;
/** A region's relief is carved on its full grid up to this many cells (beyond, on one half as fine). */
const REGION_FULL_CELLS = 4_300_000;
/** Flat maps under this size (km) are a region of a land, made at its true size by the regional generator. */
export const REGION_KM = 3000;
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

/** Whole-world shape from plate tectonics, retrying plate layouts that don't fit the requested type. */
function worldShape(p: GenParams, layout: Layout, mid: Grid, R: number, progress: Progress): Shape {
  // The plates move on a grid of their own, coarser than the map: a whole world's, or a flat
  // map's own patch of its planet (the plates are those about the map, of a size to put several
  // on it: a flat map is a world, however large).
  const coarse = mid.proj
    ? makeGrid(p.W, p.H, R, Math.max(1, Math.max(p.W, p.H) / 320), { x0: 0, y0: 0, w: p.W, h: p.H }, mid.proj)
    : makeGrid(p.W, p.H, R, p.W / 512);
  // (a flat map's world lies in a sea, its land not cut off by the map's edges; but the lands
  // round a sea, on a map of a region's size, run on past them)
  const framed = !!mid.proj && !(layout === 'innerSea' && worldZoom(mid) > 6);
  let best: Tectonics | null = null;
  let bestScore = Infinity;
  progress('Moving tectonic plates', 0);
  const base = plateBase(coarse, p.seed);
  for (let a = 0; a < 8 && bestScore > 0; a++) {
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
  const up = (f: Float32Array) => resample(f, coarse, mid, 'bspline');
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
  const t0 = thresholdForFraction(shape.landness, mid, p.landFraction);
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
export function carveRivers(g: Grid, height: Float32Array, rivers: GenRiver[], cellKm: number) {
  // the bed follows the terrain as it was, not the trench already cut behind it
  const terrain = height.slice();
  for (const r of rivers) {
    // a river ends where it first reaches the sea (fine coastlines can cut it short of its traced mouth)
    const end = r.points.findIndex(([x, y]) => sampleAt(terrain, g, x, y) <= 0);
    if (end >= 0) r.points = r.points.slice(0, end + 1);
  }
  // twice: the second pass lets every river meet the beds cut near it by the others
  for (let pass = 0; pass < 2; pass++) for (const r of rivers) {
    const widthCells = r.widthKm / cellKm;
    const radius = Math.min(4, 1.6 + widthCells * 0.7);
    const depth = 4 + 3 * widthCells;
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
      if (e <= 0 && h[mk] <= 0) continue;
      e = Math.max(e, h[mk], 1);
      const dRiver = riv.dist[mk];
      const bigness = riv.near[mk] >= 0 ? smoothstep(3, 9, size[riv.near[mk]]) : 0;
      const lat = latOf(mid, wy);
      const lon = lonOf(mid, wx);
      biomeWeights(
        {
          t: sampleAt(clim.temp, mid, wx, wy),
          // (a drawn layout: moisture uneven at every scale, wetter along rivers, so forest gives way to
          // steppe through groves and strips, not along one edge)
          r: p.plan
            ? sampleAt(clim.rain, mid, wx, wy) * (1 + 0.5 * patchN.fbm((wx * p.flat!.cellKm!) / 350, (wy * p.flat!.cellKm!) / 350, 5.5, 1, 5, 0.6)) + 0.3 * Math.exp(-dRiver / 16)
            : sampleAt(clim.rain, mid, wx, wy),
          elev: e,
          slope: slope[mk],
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

/**
 * Generate a world (or land inside a region). `progress` reports stages for
 * the busy indicator.
 */
export function generate(p: GenParams, progress: Progress = () => {}): GenResult {
  let R = p.radiusKm ?? 6371;
  const realism: Realism = p.realism ?? 'easy';
  const whole = !p.region || p.type === 'continents' || p.type === 'pangaea';
  // A flat map is a world of its own, generated as a planet is, on a patch of a virtual one: a
  // great map, and a small one of islands or of lands round a sea (a small world, its plates and
  // belts small in proportion). A piece of a continent on a map of a region's size (under
  // REGION_KM across), and a map made from a drawn plan, are generated by the regional generator.
  const flatKm = p.flat?.cellKm ? Math.max(p.W, p.H) * p.flat.cellKm : 0;
  const regional = !!p.flat?.cellKm && whole && !p.sketch && !p.surface && (!!p.plan || (flatKm < REGION_KM && PIECES.includes(p.template ?? 'none')));
  // flat maps are a conformal patch of a virtual planet; their grids never wrap
  let spanLon = p.flat ? (p.flat.spanLonDeg * Math.PI) / 180 : 0;
  if (p.flat?.cellKm && !regional) {
    // the patch at its true size on the planet, while a Mercator patch can hold it (its top and
    // bottom no nearer the poles than 70°, its width short of the whole way round); a map
    // greater than that lies on a planet as much greater
    spanLon = Math.min((p.W * p.flat.cellKm) / R, 5.5, (3.47 * p.W) / p.H);
    R = (p.W * p.flat.cellKm) / spanLon;
  }
  const proj = p.flat ? mercatorPatch(p.W, p.H, R, spanLon) : undefined;
  const rx0 = whole ? 0 : Math.max(0, Math.floor(p.region!.x0));
  const ry0 = whole ? 0 : Math.max(0, Math.floor(p.region!.y0));
  const rw = whole ? p.W : Math.max(16, Math.min(p.W, Math.ceil(p.region!.x1 - p.region!.x0)));
  const rh = whole ? p.H : Math.max(16, Math.min(p.H - ry0, Math.ceil(p.region!.y1 - p.region!.y0)));
  const region = whole ? (proj ? { x0: 0, y0: 0, w: p.W, h: p.H } : undefined) : { x0: rx0, y0: ry0, w: rw, h: rh };
  const G = (step: number) => makeGrid(p.W, p.H, R, step, region, proj);
  const midStep = Math.max(rw, rh) >= 1024 ? 2 : 1;
  const mid = G(midStep);
  const layout = layoutFor(p);
  const N = mid.w * mid.h;
  // a region at its true size (a flat map up to a few thousand km)
  // (on the full grid when it is not too big: its valleys as fine as the map can hold)
  // (its relief on the full grid when that is not too big: valleys as fine as the map holds; its
  // climate, rivers and biomes on the working grid)
  if (regional) return generateRegion(p, p.W * p.H <= REGION_FULL_CELLS ? G(1) : G(2), mid, G(1), progress);

  // ---- shape: where land goes
  const s = p.sketch ? sketchShape(p.sketch, mid, p.seed) : whole ? worldShape(p, layout, mid, R, progress) : regionShape(p, mid);
  let t = p.sketch ? 0 : thresholdForFraction(s.landness, mid, p.landFraction);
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
    // (a sea worth the name: 0.15 % of a planet; of a flat map's world, 0.4 % of the map)
    const minSea = mid.proj ? 0.004 * mid.W * mid.H * dyKm(mid) ** 2 / (mid.step * mid.step) : 4 * Math.PI * R * R * 1.5e-3;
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
    const ranked = [...Array(wc.count).keys()]
      .filter((c) => c !== biggest && wc.area[c] >= minSea && broad[c] >= (inner ? 120 : 200) * forms && (inner || wc.area[c] <= 0.04 * landKm2))
      .sort((a, b) => wc.area[b] - wc.area[a]);
    const keep = new Set(ranked.slice(0, inner ? 2 : 1));
    // the water the closing took (necks, and narrow bays all along the coasts) goes with the
    // nearer of the seas it lies between: kept with the ocean or a kept sea, land with a dropped one
    // (on a flat map the open sea is also any water that reaches the map's edge: the sea runs on
    // past it, however narrow its strip between the land and the edge)
    const reachesEdge = new Uint8Array(wc.count);
    if (mid.proj)
      for (let k = 0; k < N; k++) {
        const i = k % mid.w;
        const j = (k - i) / mid.w;
        if (wc.label[k] >= 0 && (i === 0 || j === 0 || i === mid.w - 1 || j === mid.h - 1)) reachesEdge[wc.label[k]] = 1;
      }
    const dropped = new Uint8Array(N);
    const open = new Uint8Array(N);
    for (let k = 0; k < N; k++) {
      const c = wc.label[k];
      if (c < 0) continue;
      if (c === biggest || keep.has(c) || reachesEdge[c]) open[k] = 1;
      else dropped[k] = 1;
    }
    const dDrop = distanceField(mid, dropped, NECK_KM * 3 + 1).dist;
    const dOpen = distanceField(mid, open, NECK_KM * 3 + 1).dist;
    const filled = new Uint8Array(N);
    let filledKm2 = 0;
    let allKm2 = 0;
    for (let k = 0; k < N; k++) {
      const a = cellAreaKm2(mid, (k / mid.w) | 0);
      allKm2 += a;
      if (land[k]) continue;
      if (dropped[k] || (wc.label[k] < 0 && dDrop[k] < dOpen[k])) {
        land[k] = 1;
        filled[k] = 1;
        filledKm2 += a;
      }
    }
    // The pockets made land are land beyond the share asked for: the sea rises a little on the
    // other coasts to give it back (a few per cent at most: more would drown the land's shape).
    if (!p.sketch && filledKm2 > 0.01 * allKm2) {
      const giveBack = Math.min(filledKm2 / allKm2, 0.06);
      const t2 = thresholdForFraction(s.landness, mid, Math.max(0.01, p.landFraction - giveBack));
      for (let k = 0; k < N; k++) if (land[k] && !filled[k] && s.landness[k] <= t2) land[k] = 0;
      t = t2;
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

  // ---- elevation (metres above sea level) on the working grid
  progress('Raising mountains', 0);
  // h: a first sketch of the relief that only routes the rivers; the land's
  // final heights come from uplift (U) in balance with river incision
  const h = new Float32Array(N);
  const rug = new Float32Array(N);
  const U = new Float32Array(N);
  // the young ranges' share of the uplift (they become range objects, carved over the land without them)
  const rangeU = new Float32Array(N);
  const built = new Float32Array(N);
  const nA = new Simplex3(subSeed(p.seed, 40));
  const nB = new Simplex3(subSeed(p.seed, 41));
  const nC = new Simplex3(subSeed(p.seed, 42));
  const T = sphereTables(mid);
  // slow-varying fields are computed 4× coarser and interpolated
  const lo = G(midStep * 4);
  const up = (f: (x: number, y: number, z: number) => number) => resample(lowField(lo, f), lo, mid, 'bspline');
  const plateauN = up((x, y, z) => smoothstep(0.12, 0.42, nA.fbm(x, y, z, 2.4, 3)));
  const hillN = up((x, y, z) => smoothstep(-0.05, 0.4, nA.fbm(x + 6.1, y, z, 3.2, 3)));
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
  for (let j = 0; j < mid.h; j++)
    for (let i = 0; i < mid.w; i++) {
      const k = j * mid.w + i;
      const x = Z * T.cosLat[j] * T.cosLon[i];
      const y = Z * T.cosLat[j] * T.sinLon[i];
      const z = Z * T.sinLat[j];
      // (the distance to the coast, as on a world of true size)
      const d = coastKm[k] / forms;
      if (land[k]) {
        // (more or fewer mountains: the belts widen or narrow)
        const o = Math.min(1.2, Math.max(0, s.orogen[k]) * rangeScale);
        const inland = smoothstep(0, 900, d);
        // the land bent down at the mountains' foot: a low, level plain (and little raised or roughened there)
        const sunk = 1 - 0.75 * (s.basin?.[k] ?? 0);
        const base = 6 + 170 * Math.pow(inland, 0.75) * sunk;
        // broad flat uplands (high plains / plateaus) away from coasts and ranges
        const plateau = (620 * plateauN[k] * smoothstep(120, 600, d) + (s.age ? 700 * swellN[k] * smoothstep(200, 900, d) : 0)) * (1 - Math.min(1, o * 1.5)) * sunk;
        // crust thickened behind a collision or within a broad cordillera: a high plateau (Tibet, the Altiplano)
        // (not a level slab: higher here and lower there)
        const thick = 4300 * clamp(p.mountains, 0, 1) * (s.plateau?.[k] ?? 0) * (0.8 + 0.3 * nC.fbm(x + 3.3, y, z - 2.1, 6, 3));
        // where hills grow at all; elsewhere the land stays flat (plains, steppe)
        const hillZone = hillN[k];
        const r = clamp(0.03 + 0.04 * rough + hillZone * (0.1 + 0.75 * rough) * sunk + 1.1 * o + 0.7 * s.old[k] + 0.5 * s.arc[k] + 0.5 * s.hot[k], 0, 1);
        rug[k] = r;
        const hills = r * (120 + 520 * rough) * (0.5 + 0.5 * nB.fbm(x, y, z, 16, 4));
        const wx = 0.08 * nC.fbm(x, y, z, 5, 2);
        const ridges = o > 0.01 ? nB.ridged(x + wx, y - wx, z + wx, 11, 5) : 0;
        // a range is a raised massif with ridges on it (the Andes, the Himalaya and Tibet), not
        // ridges alone on low ground
        const mtn = mtnTop * Math.pow(Math.min(1, o), 1.15) * (0.5 + 0.6 * ridges);
        const oldM = s.old[k] > 0.01 ? 1700 * clamp(p.mountains, 0, 1) * s.old[k] * (0.3 + 0.7 * nB.ridged(x - 3, y, z, 13, 4)) : 0;
        // (a hotspot under a continent makes no great cone: the thick crust spreads its heat)
        const volc = (s.arc[k] > 0.01 ? 2400 * s.arc[k] * (0.35 + 0.65 * smoothstep(-0.2, 0.6, nC.fbm(x, y, z, 20, 2))) : 0) + 3600 * Math.pow(s.hot[k], 1.6) * (1 - 0.8 * smoothstep(0.5, 0.9, s.crust[k]));
        const coastSoft = 0.45 + 0.55 * smoothstep(0, 60, d);
        h[k] = Math.max(2, base + plateau + (hills + mtn + oldM + volc + thick) * coastSoft);
        // channel steepness (m/km at 1 km² of upstream area): tens on plains, hundreds in young ranges
        const het = 0.65 + 0.7 * (0.5 + 0.5 * nC.fbm(x - 1.7, y, z, 7, 3));
        rangeU[k] = het * UPLIFT.range * clamp(p.mountains, 0, 1) * Math.pow(Math.min(1, o), 1.2);
        // (a plateau stands high but is not steep: rivers cut canyons into it and wear its edges back)
        U[k] = het * (UPLIFT.plain * basinN[k] * sunk + UPLIFT.hills * hillZone * (0.25 + rough) * sunk + UPLIFT.old * s.old[k] + UPLIFT.arc * s.arc[k] + UPLIFT.hills * (s.plateau?.[k] ?? 0)) + rangeU[k];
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
  // flat maps: a band of climate around the chosen latitude instead of the patch's own latitudes
  const climateLat =
    proj && p.flat
      ? (lat: number) => ((p.flat!.climateLatDeg + (lat / Math.max(1e-6, proj.lat(0))) * (p.flat!.climateSpanDeg / 2)) * Math.PI) / 180
      : undefined;
  const climOpts = { warmth: p.warmth ?? 0, wetness: p.wetness ?? 0, winds: true, seed: subSeed(p.seed, 50), climateLat, wind: p.flat ? p.wind : undefined, rainBlurKm: p.flat ? 60 : 140 };
  let clim = climate(mid, h, coastKm, climOpts);
  if (p.sketch) sketchClimate(p.sketch, mid, clim.temp, clim.rain);

  // ---- relief: uplift in balance with river incision (wetter land wears lower); more passes let the network settle
  const PASSES: Record<Realism, number> = { easy: 2, medium: 3, high: 4, ultra: 4 };
  const passes = PASSES[realism];
  // dry land still wears down in flash floods: incision never sees less than a modest rainfall
  const erosionRain = clim.rain.map((r) => Math.max(0.4, r));
  const rel = steadyState(mid, h, U, erosionRain, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM, passes }, (i) => progress('Carving valleys', (i + 1) / passes));
  // the land beneath the young ranges (what is left if one is reshaped or taken away): the same
  // balance without their uplift (whole worlds, not the small previews)
  const ranged = whole && !p.sketch && !p.surface && Math.max(p.W, p.H) >= 1024;
  let baseMid: Float32Array | null = null;
  if (ranged) {
    const Ub = Float32Array.from(U, (u, k) => u - rangeU[k]);
    const relB = steadyState(mid, h, Ub, erosionRain, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM, passes: 1 });
    baseMid = new Float32Array(N);
    for (let k = 0; k < N; k++) baseMid[k] = land[k] ? Math.max(2, built[k] + relB[k]) : h[k];
  }
  // the highest ranges ease into the chosen summit height instead of piling past it
  const knee = 0.55 * mtnTop;
  const soft = (v: number) => (v <= knee ? v : knee + (mtnTop - knee) * Math.tanh((v - knee) / Math.max(1, mtnTop - knee)));
  for (let k = 0; k < N; k++)
    if (land[k]) {
      h[k] = Math.max(2, soft(built[k] + rel[k]));
      rug[k] = clamp(U[k] / 500, 0.03, 1);
    }
  // low, gently uplifted land is shaped more by soil creep than by rivers (a low
  // Péclet number, Perron et al. 2009): plains come out smooth, ranges stay sharp
  const creep = blurKm(h, mid, 1.5 * dyKm(mid), 2);
  for (let k = 0; k < N; k++) if (land[k]) h[k] = Math.max(2, h[k] + (1 - smoothstep(25, 220, U[k])) * 0.5 * (creep[k] - h[k]));
  diffuse(mid, h, realism === 'easy' ? 1 : 2);
  clim = climate(mid, h, coastKm, climOpts);
  if (p.sketch) sketchClimate(p.sketch, mid, clim.temp, clim.rain);

  // ---- drainage: closed basins fill into flat alluvial plains; upstream area feeds rivers, swamps and farmland
  progress('Tracing rivers', 0);
  const midCellKm = dyKm(mid);
  const minRiverArea = 24 * midCellKm * midCellKm;
  const drained = steepest(mid, h, drain(mid, h, true));
  const flow = accumulate(mid, drained, clim.rain);
  let maxFlow = 1;
  for (let k = 0; k < N; k++) if (h[k] > 0 && flow[k] > maxFlow) maxFlow = flow[k];
  const trace = (g: Grid, d: Drainage, A: Float32Array, hh: Float32Array, maxA: number): GenRiver[] =>
    traceRivers(g, d, A, hh, p.rivers, Math.max(minRiverArea, maxA * 0.004)).map((r) => {
      // as wide as it truly is (about 4.5·√Q metres; Q from its basin, 300 mm a year of runoff), but
      // drawn as a map draws rivers on cells of km: a fine line, a little wider the more it carries
      // (true widths, under a km, would vanish; a width scaled to the cell made 15 km wedges)
      const widthKm = 0.0045 * Math.sqrt(0.01 * r.area);
      return { points: r.points, widthKm, widthCells: 0.5 + 1.6 * Math.sqrt(r.area / maxA) };
    });
  // (traced again on the map's own grid where its valleys are worked out there: see below)
  let rivers: GenRiver[] = realism === 'ultra' || p.rivers <= 0 ? [] : trace(mid, drained, flow, h, maxFlow);

  // ---- full resolution
  progress('Adding detail', 0);
  const full = G(1);
  const nD = new Simplex3(subSeed(p.seed, 60));
  const FT = sphereTables(full);
  // about one full-resolution cell per feature
  const fineF = (2 * Math.PI) / (7 * radPerCell(full));
  let height: Float32Array;
  // Where the map is finer than the working grid (and but for the quickest setting), its valleys
  // and its coast are worked out again on the map's own grid: the land's small valleys, a cell
  // or two wide, are cut by the same balance of uplift and rivers that cut the great ones, and
  // the coast has its bays and capes down to the cell. (Else: the working grid's land enlarged
  // smoothly, with bumps where it is rough.)
  const refined = midStep > 1 && realism !== 'easy' && whole && !p.surface;
  if (refined) {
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
        isLand[k] = v > 0 ? 1 : 0;
        // (a cell the coast gave to the land stands just above the sea, one it took just under)
        hF[k] = isLand[k] ? Math.max(2, hF[k]) : Math.min(-3, hF[k]);
      }
    const relF = steadyState(full, hF, UF, rainF, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM, passes: 1 }, () => progress('Carving fine valleys', 0.6));
    height = hF;
    for (let k = 0; k < height.length; k++) if (isLand[k]) height[k] = Math.max(1, soft(builtF[k] + relF[k]));
    // (soil creep rounds the land between the smallest valleys)
    diffuse(full, height, 1);
    if (realism === 'ultra') erode(full, height, rainF, 6, ERODE_K, (i) => progress('Carving fine valleys', 0.6 + (0.4 * (i + 1)) / 6));
    // the rivers, traced along the valleys they run in
    progress('Tracing rivers', 0);
    if (p.rivers > 0) {
      const d = steepest(full, height, drain(full, height, true));
      const A = accumulate(full, d, resample(clim.rain, mid, full, 'bspline'));
      let mA = 1;
      for (let k = 0; k < A.length; k++) if (height[k] > 0 && A[k] > mA) mA = A[k];
      rivers = trace(full, d, A, height, mA);
    }
  } else {
    height = midStep === 1 ? h.slice() : resample(h, mid, full, 'catmull');
    const rugF = midStep === 1 ? rug : resample(rug, mid, full, 'bspline');
    const coarseH = midStep === 1 ? null : h;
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
    if (realism === 'ultra') {
      // fine valleys cut into the full-resolution relief, then rivers that follow them
      const rainF = resample(clim.rain, mid, full, 'bspline');
      erode(full, height, rainF, 10, ERODE_K, (i) => progress('Carving fine valleys', (i + 1) / 10));
      progress('Tracing rivers', 0);
      if (p.rivers > 0) {
        const d = steepest(full, height, drain(full, height, true));
        const A = accumulate(full, d, rainF);
        let mA = 1;
        for (let k = 0; k < A.length; k++) if (height[k] > 0 && A[k] > mA) mA = A[k];
        rivers = trace(full, d, A, height, mA);
      }
    }
  }
  // every river runs downhill in its own bed
  carveRivers(full, height, rivers, dyKm(full));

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
  } else if (p.biomes) biome = paintBiomes(p, mid, h, clim, coastKm, flow, maxFlow, rivers, { x0: bx0, y0: by0, w: bw, h: bh });

  for (let k = 0; k < height.length; k++) height[k] = clamp(p.seaLevel + height[k], p.minElevation, p.seaLevel + maxE);

  // ---- the young ranges as crest lines, with their relief over the land beneath them
  let ranges: GenRange[] | undefined;
  let relief: Float32Array | undefined;
  if (ranged && baseMid) {
    progress('Tracing mountain ranges', 0);
    const crests = crestLines(mid, s.orogen, land);
    const baseF = midStep === 1 ? baseMid : resample(baseMid, mid, full, 'bspline');
    const beltF = midStep === 1 ? s.orogen : resample(s.orogen, mid, full, 'bspline');
    relief = new Float32Array(height.length);
    for (let k = 0; k < height.length; k++) {
      const top = height[k] - p.seaLevel;
      if (top <= 0 || beltF[k] < 0.05) continue;
      // (fading in over the belt's edge, so the land beneath meets the land around)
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
  progress('Done', 1);
  return {
    height,
    biome,
    biomeRegion: { x0: bx0, y0: by0, w: bw, h: bh },
    region: { x0: rx0, y0: ry0, w: rw, h: rh },
    rivers,
    ranges,
    relief,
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
  const drained = steepest(mid, h, drain(mid, h, true));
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
      const v = r.height[k];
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
