import { clamp, mulberry32, smoothstep } from '../../../../core/math';
import { Simplex3, subSeed } from '../../../../core/noise3';
import type { Shape } from '../../../gen/sketch';
import { dyKm, makeGrid, radPerCell, resample, resampleMoved, sphereTables, thresholdForFraction, worldZoom, type Grid } from '../../../gen/grid';
import { layoutMismatch, plateBase, tectonics, type Layout, type Tectonics } from './plates';
import type { Progress } from '../../contract';
import { gauss } from './constants';
import type { GenParams } from './params';

/**
 * Evaluate a function of the place on every cell of a grid: of its unit-sphere position, times
 * the world's zoom (noise taken at it has, on a flat map's smaller world, forms as many times
 * smaller: see worldZoom).
 */
export function lowField(g: Grid, f: (x: number, y: number, z: number) => number): Float32Array {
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
export function wander(g: Grid, seed: number, fromKm: number, toKm: number): { dx: Float32Array; dy: Float32Array } {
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
export const DRAWN = ['landness', 'crust', 'orogen', 'plateau', 'basin', 'arc', 'trench', 'ridge', 'rift', 'old', 'age', 'active'] as const;

/** Whole-world shape from plate tectonics, retrying plate layouts that don't fit the requested type. */
export function worldShape(p: GenParams, layout: Layout, mid: Grid, R: number, progress: Progress, given?: { coarse: Grid; t: Tectonics }, seaAt?: (landness: Float32Array) => number): Shape {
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
export function regionShape(p: GenParams, mid: Grid): Shape {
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
export function densify(pts: [number, number][], step: number): [number, number][] {
  const out: [number, number][] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let s = 1; s <= n; s++) out.push([ax + ((bx - ax) * s) / n, ay + ((by - ay) * s) / n]);
  }
  return out;
}
