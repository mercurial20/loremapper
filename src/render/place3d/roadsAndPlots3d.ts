import { clamp } from '../../core/math';
import { pathLine } from '../../model/curves';
import { roadClass, roadRank, roadSurface, roadWidthM } from '../../model/roads';
import type { Plot, PlotUse } from '../../model/plots';
import type { PathFeature, RoadSurface } from '../../model/types';
import { StructureBuilder, type StructureMesh } from './buildings3d';
import type { Place3DData } from './sceneData';

/*
 * Terrain-conforming draped plots & roads, plus 3D architectural features derived from them:
 * fenced plot perimeters, wooden jetties on pilings, haystacks, log piles, and arched stone
 * or timber bridges wherever roads cross rivers or open water.
 */

export const DRAPED_STRIDE = 14;

export interface DrapedMesh {
  /** x, groundY, z, liftY, nx, ny, nz, r, g, b, u, v, kind, seed */
  vertices: Float32Array;
  indices: Uint32Array;
}

export interface OrchardTree {
  x: number;
  z: number;
  groundY: number;
  scale: number;
  rot: number;
  tint: number;
}

export interface RoadsAndPlots3D {
  draped: DrapedMesh;
  structures: StructureMesh;
  orchardTrees: OrchardTree[];
  /** Road polylines in 3D metres (used to keep wild vegetation off roads). */
  roadSegments: { ax: number; az: number; bx: number; bz: number; halfW: number }[];
}

const CROP_COLORS: [number, number, number][] = [
  [0.71, 0.63, 0.33], // 0 ripe grain
  [0.41, 0.32, 0.235], // 1 ploughland
  [0.5, 0.56, 0.32], // 2 fallow
  [0.44, 0.56, 0.27], // 3 young corn
  [0.74, 0.68, 0.46], // 4 stubble
  [0.53, 0.6, 0.33], // 5 hay meadow
];

const PLOT_LOOK: Record<PlotUse, { rgb: [number, number, number]; kind: number }> = {
  garden: { rgb: [0.42, 0.34, 0.24], kind: 16 },
  orchard: { rgb: [0.49, 0.56, 0.32], kind: 17 },
  pen: { rgb: [0.55, 0.47, 0.35], kind: 18 },
  strip: { rgb: [0.71, 0.63, 0.33], kind: 10 },
  green: { rgb: [0.5, 0.57, 0.32], kind: 19 },
  woodyard: { rgb: [0.58, 0.49, 0.35], kind: 18 },
  apiary: { rgb: [0.5, 0.56, 0.32], kind: 19 },
  racks: { rgb: [0.55, 0.47, 0.35], kind: 18 },
  paddock: { rgb: [0.54, 0.57, 0.35], kind: 19 },
  jetty: { rgb: [0.56, 0.45, 0.31], kind: 18 },
  square: { rgb: [0.63, 0.59, 0.52], kind: 20 },
  yard: { rgb: [0.56, 0.48, 0.36], kind: 18 },
  // (the colours the map gives them, see PLOT in render/buildingGeometry.ts: a churchyard's grass, a cloister's beds of herbs, a great house's lawns, a vineyard's rows, a fairground's trodden earth, a paved court)
  churchyard: { rgb: [0.5, 0.56, 0.32], kind: 19 },
  cloister: { rgb: [0.45, 0.48, 0.3], kind: 16 },
  pleasance: { rgb: [0.5, 0.58, 0.32], kind: 19 },
  vineyard: { rgb: [0.42, 0.45, 0.27], kind: 16 },
  fair: { rgb: [0.56, 0.52, 0.36], kind: 18 },
  court: { rgb: [0.55, 0.52, 0.46], kind: 20 },
};

/** The plots with a bound about them, and what it is (as BOUNDS in render/buildingGeometry.ts): a fence of rails about a house's own ground and where beasts or bees are kept; a low wall of stone about a churchyard and a cloister's garden; a clipped hedge about a great house's garden. */
type Bound = 'rails' | 'stone' | 'hedge';
const PLOT_BOUNDS: Partial<Record<PlotUse, Bound>> = {
  garden: 'rails',
  orchard: 'rails',
  pen: 'rails',
  apiary: 'rails',
  paddock: 'rails',
  churchyard: 'stone',
  cloister: 'stone',
  pleasance: 'hedge',
};

const ROAD_COLORS: Record<RoadSurface, [number, number, number]> = {
  dirt: [0.66, 0.56, 0.42],
  gravel: [0.74, 0.71, 0.65],
  stone: [0.64, 0.62, 0.58],
  asphalt: [0.3, 0.31, 0.33],
};

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 4096) / 4096;
}

function terrainNormal(scene: Place3DData, x: number, z: number): [number, number, number] {
  const eps = 1.5;
  const hx0 = scene.heightAt(x - eps, z);
  const hx1 = scene.heightAt(x + eps, z);
  const hz0 = scene.heightAt(x, z - eps);
  const hz1 = scene.heightAt(x, z + eps);
  const dhdx = (hx1 - hx0) / (2 * eps);
  const dhdz = (hz1 - hz0) / (2 * eps);
  const len = Math.hypot(-dhdx, 1, -dhdz) || 1;
  return [-dhdx / len, 1 / len, -dhdz / len];
}

/** Check whether a 3D point lies over river or open water (returns water Y relative to refY, or null). */
function waterUnderPoint(scene: Place3DData, x: number, z: number): number | null {
  const open = scene.waterAt(x, z);
  if (open !== null) return open;
  // Also test smooth river ribbons (catches narrow streams between terrain vertices).
  for (const riv of scene.rivers) {
    const pts = riv.pts;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const dx = bx - ax;
      const dz = bz - az;
      const len2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1);
      const dist = Math.hypot(x - ax - dx * t, z - az - dz * t);
      const hw = riv.halfWidths[i - 1] + (riv.halfWidths[i] - riv.halfWidths[i - 1]) * t;
      if (dist <= hw * 1.15) {
        const g = scene.heightAt(x, z);
        return g + Math.min(1.6, 0.28 + hw * 0.045);
      }
    }
  }
  return null;
}

export function buildRoadsAndPlots3D(scene: Place3DData): RoadsAndPlots3D {
  const dVerts: number[] = [];
  const dIdx: number[] = [];
  const structs = new StructureBuilder();
  const orchardTrees: OrchardTree[] = [];
  const roadSegments: { ax: number; az: number; bx: number; bz: number; halfW: number }[] = [];

  // 1. Plots: fields, gardens, orchards, squares, yards, jetties, fences, haystacks
  for (const plot of scene.plots) {
    if (plot.use === 'jetty') {
      addJetty3D(structs, plot, scene);
      continue;
    }
    addDrapedPlot(dVerts, dIdx, plot, scene);
    const bound = PLOT_BOUNDS[plot.use];
    if (bound) addPlotFence3D(structs, plot, scene, bound);
    if (plot.use === 'orchard') {
      collectOrchardTrees(orchardTrees, plot, scene);
    }
    if (plot.use === 'strip' && (plot.crop ?? 0) === 5) {
      addHaystacks3D(structs, plot, scene);
    }
    if (plot.use === 'woodyard') {
      addWoodStacks3D(structs, plot, scene);
    }
  }

  // 2. Roads sorted by rank (lesser first, highways on top) + 3D bridges over water
  const sortedRoads = [...scene.roads].sort((a, b) => roadRank(a) - roadRank(b));
  for (let ri = 0; ri < sortedRoads.length; ri++) {
    addRoadAndBridges(dVerts, dIdx, structs, roadSegments, sortedRoads[ri], ri, scene);
  }

  return {
    draped: {
      vertices: new Float32Array(dVerts),
      indices: new Uint32Array(dIdx),
    },
    structures: structs.build(),
    orchardTrees,
    roadSegments,
  };
}

/** Subdivided terrain-conforming draped quad for a plot (agricultural strips, gardens, squares, etc.). */
function addDrapedPlot(verts: number[], idx: number[], p: Plot, scene: Place3DData) {
  const [cx, cz] = scene.worldTo3D(p.x, p.y);
  const cos = Math.cos(p.rot);
  const sin = Math.sin(p.rot);
  const hw = p.w / 2;
  const hd = p.d / 2;

  const chance = hashStr(p.id);
  const tone = 0.93 + 0.14 * ((chance * 7) % 1);
  const crop = (p.crop ?? 0) % CROP_COLORS.length;
  const look =
    p.use === 'strip'
      ? { rgb: CROP_COLORS[crop].map((c) => c * tone) as [number, number, number], kind: 10 + crop }
      : PLOT_LOOK[p.use];

  // Subdivide long plots so fields hug rolling terrain tightly.
  const stepM = Math.max(8, Math.min(18, Math.max(scene.widthM, scene.depthM) / 140));
  const nu = clamp(Math.ceil(p.w / stepM), 1, 20);
  const nv = clamp(Math.ceil(p.d / stepM), 1, 20);
  const liftY = p.use === 'square' ? 0.14 : 0.08;

  const base = verts.length / DRAPED_STRIDE;
  for (let j = 0; j <= nv; j++) {
    const fv = j / nv;
    const lv = (fv - 0.5) * p.d;
    for (let i = 0; i <= nu; i++) {
      const fu = i / nu;
      const lu = (fu - 0.5) * p.w;
      const wx = clamp(cx + lu * cos - lv * sin, -scene.halfW, scene.halfW);
      const wz = clamp(cz + lu * sin + lv * cos, -scene.halfD, scene.halfD);
      const gy = scene.heightAt(wx, wz);
      const [nx, ny, nz] = terrainNormal(scene, wx, wz);
      verts.push(wx, gy, wz, liftY, nx, ny, nz, look.rgb[0], look.rgb[1], look.rgb[2], lu + hw, lv + hd, look.kind, chance);
    }
  }

  const row = nu + 1;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = base + j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      // Check orientation: lu increases along +u, lv increases along +v (90 deg CW from +u looking from +Y)
      // Same as terrain grid (i->+X, j->+Z), so CCW +Y is (a, c, d) and (a, d, b)!
      idx.push(a, c, d, a, d, b);
    }
  }
}

/** The bound about a plot, following the ground: a wooden rail fence about house crofts, orchards, pens and paddocks; a low wall of stone or a clipped hedge about the others (see PLOT_BOUNDS). */
function addPlotFence3D(out: StructureBuilder, p: Plot, scene: Place3DData, bound: Bound) {
  const [cx, cz] = scene.worldTo3D(p.x, p.y);
  const cos = Math.cos(p.rot);
  const sin = Math.sin(p.rot);
  const toXZ = (u: number, v: number): [number, number] => [cx + u * cos - v * sin, cz + u * sin + v * cos];
  const hw = p.w / 2 - 0.15;
  const hd = p.d / 2 - 0.15;
  if (hw < 0.8 || hd < 0.8) return;

  const corners: [number, number][] = [toXZ(-hw, -hd), toXZ(hw, -hd), toXZ(hw, hd), toXZ(-hw, hd)];
  const postCol: [number, number, number] = [0.36, 0.27, 0.19];
  const railCol: [number, number, number] = [0.46, 0.35, 0.24];
  const seed = hashStr(p.id);
  const fenceH = 1.05;

  for (let side = 0; side < 4; side++) {
    const a = corners[side];
    const b = corners[(side + 1) % 4];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const segs = Math.max(1, Math.min(10, Math.round(len / 4.5)));
    for (let k = 0; k < segs; k++) {
      const t0 = k / segs;
      const t1 = (k + 1) / segs;
      const x0 = a[0] + (b[0] - a[0]) * t0;
      const z0 = a[1] + (b[1] - a[1]) * t0;
      const x1 = a[0] + (b[0] - a[0]) * t1;
      const z1 = a[1] + (b[1] - a[1]) * t1;
      if (Math.abs(x0) > scene.halfW || Math.abs(z0) > scene.halfD || Math.abs(x1) > scene.halfW || Math.abs(z1) > scene.halfD) continue;
      const h0 = scene.heightAt(x0, z0);
      const h1 = scene.heightAt(x1, z1);
      if (bound !== 'rails') {
        // (a low wall of stone, or a hedge: closed from the ground up, as thick as it is)
        const stone = bound === 'stone';
        const thick = stone ? 0.35 : 0.55;
        const top = stone ? 0.95 : 1.25;
        const wallCol: [number, number, number] = stone ? [0.58, 0.56, 0.52] : [0.22, 0.36, 0.18];
        const sl = Math.hypot(x1 - x0, z1 - z0) || 1;
        const ox = ((z1 - z0) / sl) * thick;
        const oz = (-(x1 - x0) / sl) * thick;
        out.slopedWallQuad(x0 + ox, z0 + oz, x1 + ox, z1 + oz, h0, h1, -0.5, top, wallCol, stone ? 17 : 5, seed);
        out.slopedWallQuad(x1 - ox, z1 - oz, x0 - ox, z0 - oz, h1, h0, -0.5, top, wallCol, stone ? 17 : 5, seed);
        // (its top, each end on its own ground)
        const m = stone ? 17 : 5;
        const v = (x: number, z: number, g: number) => out.pushVert(x, g, z, top, 0, 1, 0, wallCol[0], wallCol[1], wallCol[2], x, z, m, seed);
        const q = [v(x0 + ox, z0 + oz, h0), v(x0 - ox, z0 - oz, h0), v(x1 - ox, z1 - oz, h1), v(x1 + ox, z1 + oz, h1)];
        // (wound to face up: the side its normal's Y is positive on)
        const up = (-2 * oz) * (x1 - x0 - 2 * ox) - (-2 * ox) * (z1 - z0 - 2 * oz) > 0;
        if (up) out.idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
        else out.idx.push(q[0], q[2], q[1], q[0], q[3], q[2]);
        continue;
      }
      // Thin double-sided wooden rail slat following the hillside slope cleanly
      out.slopedWallQuad(x0, z0, x1, z1, h0, h1, 0.35, fenceH * 0.88, railCol, 0, seed);
      out.slopedWallQuad(x1, z1, x0, z0, h1, h0, 0.35, fenceH * 0.88, railCol, 0, seed);
      // Fence post at segment start
      const pr = 0.11;
      const postXZ = (pu: number, pv: number): [number, number] => [x0 + pu, z0 + pv];
      out.localBox(postXZ, -pr, -pr, pr, pr, -0.6, fenceH, h0, postCol, 0, seed);
    }
  }
}

/** Raised 3D wooden jetty on pilings extending out over coastal or river water. */
function addJetty3D(out: StructureBuilder, p: Plot, scene: Place3DData) {
  const [cx, cz] = scene.worldTo3D(p.x, p.y);
  const cos = Math.cos(p.rot);
  const sin = Math.sin(p.rot);
  const toXZ = (u: number, v: number): [number, number] => [cx + u * cos - v * sin, cz + u * sin + v * cos];
  const hw = p.w / 2;
  const hd = p.d / 2;
  const seed = hashStr(p.id);
  const plankCol: [number, number, number] = [0.56, 0.44, 0.3];
  const postCol: [number, number, number] = [0.38, 0.29, 0.19];

  // Deck elevation: at least 0.85 m above local water or shore ground.
  let deckGroundY = scene.surfaceAt(clamp(cx, -scene.halfW, scene.halfW), clamp(cz, -scene.halfD, scene.halfD));
  let lowestBed = deckGroundY;
  for (const [su, sv] of [[-hw, 0], [hw, 0], [0, -hd], [0, hd]]) {
    const [wx, wz] = toXZ(su, sv);
    const rx = clamp(wx, -scene.halfW, scene.halfW);
    const rz = clamp(wz, -scene.halfD, scene.halfD);
    const w = waterUnderPoint(scene, rx, rz);
    const g = scene.heightAt(rx, rz);
    if (w !== null) deckGroundY = Math.max(deckGroundY, w);
    lowestBed = Math.min(lowestBed, g);
  }
  const deckY = 0.85;
  const pileBottom = Math.min(-2.5, (lowestBed - deckGroundY) * 3.2 - 1.5);

  // Main wooden deck slab
  out.localBox(toXZ, -hw, -hd, hw, hd, deckY - 0.25, deckY, deckGroundY, plankCol, 14, seed);

  // Wooden pilings along both sides
  const postsAlong = Math.max(2, Math.min(8, Math.round(p.w / 3.5) + 1));
  const pr = 0.18;
  for (let i = 0; i < postsAlong; i++) {
    const u = -hw + 0.35 + (i / Math.max(1, postsAlong - 1)) * Math.max(0.1, p.w - 0.7);
    for (const side of [-1, 1]) {
      const v = side * Math.max(0.2, hd - 0.28);
      out.localBox(toXZ, u - pr, v - pr, u + pr, v + pr, pileBottom, deckY + 0.55, deckGroundY, postCol, 0, seed);
    }
  }
}

/** Collect deterministic fruit tree positions inside an orchard plot. */
function collectOrchardTrees(out: OrchardTree[], p: Plot, scene: Place3DData) {
  const [cx, cz] = scene.worldTo3D(p.x, p.y);
  const cos = Math.cos(p.rot);
  const sin = Math.sin(p.rot);
  const hw = p.w / 2;
  const hd = p.d / 2;
  const gap = 6.2;
  const seed = hashStr(p.id);

  for (let lu = -hw + 2.4; lu <= hw - 2.4; lu += gap) {
    for (let lv = -hd + 2.4; lv <= hd - 2.4; lv += gap) {
      const jitter = hashStr(`${p.id}:${lu.toFixed(1)}:${lv.toFixed(1)}`);
      const jx = (jitter - 0.5) * 1.1;
      const jz = (((jitter * 13.7) % 1) - 0.5) * 1.1;
      const x = cx + (lu + jx) * cos - (lv + jz) * sin;
      const z = cz + (lu + jx) * sin + (lv + jz) * cos;
      if (Math.abs(x) > scene.halfW - 1 || Math.abs(z) > scene.halfD - 1) continue;
      if (scene.waterAt(x, z) !== null) continue;
      out.push({
        x,
        z,
        groundY: scene.heightAt(x, z),
        scale: 0.52 + 0.18 * ((jitter * 7.3 + seed) % 1),
        rot: jitter * Math.PI * 2,
        tint: 0.92 + 0.16 * ((jitter * 5.1) % 1),
      });
    }
  }
}

/** Small golden haystacks on mown hay meadows. */
function addHaystacks3D(out: StructureBuilder, p: Plot, scene: Place3DData) {
  const [cx, cz] = scene.worldTo3D(p.x, p.y);
  const cos = Math.cos(p.rot);
  const sin = Math.sin(p.rot);
  const hw = p.w / 2;
  const hd = p.d / 2;
  const col: [number, number, number] = [0.76, 0.67, 0.39];
  const seed = hashStr(p.id);
  const stepU = 18;
  const stepV = 12;

  for (let lu = -hw + 4; lu <= hw - 4; lu += stepU) {
    for (let lv = -hd + 4; lv <= hd - 4; lv += stepV) {
      const h = hashStr(`${p.id}:hay:${lu.toFixed(0)}:${lv.toFixed(0)}`);
      if (h < 0.58) continue;
      const x = cx + lu * cos - lv * sin;
      const z = cz + lu * sin + lv * cos;
      if (Math.abs(x) > scene.halfW - 2 || Math.abs(z) > scene.halfD - 2) continue;
      const gy = scene.heightAt(x, z);
      const r = 1.2 + 0.5 * ((h * 5) % 1);
      const height = 1.6 + 0.6 * ((h * 9) % 1);
      const segs = 7;
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI * 2;
        const a1 = ((s + 1) / segs) * Math.PI * 2;
        const p0: [number, number, number] = [x + Math.cos(a0) * r, 0, z + Math.sin(a0) * r];
        const p1: [number, number, number] = [x + Math.cos(a1) * r, 0, z + Math.sin(a1) * r];
        out.tri(p0, [x, height, z], p1, gy, col, 2, seed);
      }
    }
  }
}

/** Stacked timber piles in woodyards. */
function addWoodStacks3D(out: StructureBuilder, p: Plot, scene: Place3DData) {
  const [cx, cz] = scene.worldTo3D(p.x, p.y);
  const cos = Math.cos(p.rot);
  const sin = Math.sin(p.rot);
  const toXZ = (u: number, v: number): [number, number] => [cx + u * cos - v * sin, cz + u * sin + v * cos];
  const hw = p.w / 2;
  const hd = p.d / 2;
  const col: [number, number, number] = [0.54, 0.41, 0.27];
  const seed = hashStr(p.id);
  const gy = scene.heightAt(clamp(cx, -scene.halfW, scene.halfW), clamp(cz, -scene.halfD, scene.halfD));

  for (let lu = -hw + 2.8; lu <= hw - 2.8; lu += 6.4) {
    for (let lv = -hd + 2; lv <= hd - 2; lv += 3.6) {
      const h = hashStr(`${p.id}:log:${lu.toFixed(0)}:${lv.toFixed(0)}`);
      if (h < 0.45) continue;
      out.localBox(toXZ, lu - 2.0, lv - 0.75, lu + 2.0, lv + 0.75, -0.2, 1.0 + 0.6 * h, gy, col, 14, seed);
    }
  }
}

/** Build terrain-conforming road ribbons and 3D arched bridges across water crossings. */
function addRoadAndBridges(
  dVerts: number[],
  dIdx: number[],
  structs: StructureBuilder,
  roadSegments: { ax: number; az: number; bx: number; bz: number; halfW: number }[],
  path: PathFeature,
  orderIdx: number,
  scene: Place3DData,
) {
  // Sample spline densely enough for crisp curves in metres.
  const zoomEst = Math.max(8, scene.scale.mx / 4);
  // (the road's own line: a smooth curve through its points, or straight from point to point if it was laid so)
  const worldPts = pathLine(path, zoomEst, 10);
  if (worldPts.length < 2) return;

  const surface = roadSurface(path);
  const cls = roadClass(path);
  const halfW = roadWidthM(path) / 2;
  const pad = halfW + 12;

  // Convert to 3D metres and split into contiguous runs inside the place rectangle.
  const runs: [number, number][][] = [];
  let cur: [number, number][] = [];
  for (let i = 0; i < worldPts.length; i++) {
    const [x, z] = scene.worldTo3D(worldPts[i][0], worldPts[i][1]);
    const inside = Math.abs(x) <= scene.halfW + pad && Math.abs(z) <= scene.halfD + pad;
    if (inside) {
      cur.push([clamp(x, -scene.halfW, scene.halfW), clamp(z, -scene.halfD, scene.halfD)]);
    } else if (cur.length) {
      runs.push(cur);
      cur = [];
    }
  }
  if (cur.length) runs.push(cur);

  const kind = surface === 'dirt' ? 0 : surface === 'gravel' ? 1 : surface === 'stone' ? 2 : 3;
  const col = ROAD_COLORS[surface];
  const seed = hashStr(path.id);
  // Slight height bias by rank so major roads cleanly layer above side lanes at junctions.
  const liftY = 0.16 + Math.min(0.14, orderIdx * 0.0004 + (cls === 'highway' ? 0.05 : cls === 'road' ? 0.025 : 0));

  for (const rawRun of runs) {
    if (rawRun.length < 2) continue;
    // Resample run at ~5 m steps (wider beyond the place) so road drapes cleanly across terrain undulations & bridges.
    const pts: [number, number][] = [rawRun[0]];
    const maxStep = scene.roadStepM ?? 5.5;
    for (let i = 1; i < rawRun.length; i++) {
      const a = pts[pts.length - 1];
      const b = rawRun[i];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d < 0.35 && i < rawRun.length - 1) continue;
      if (d > maxStep) {
        const sub = Math.ceil(d / maxStep);
        for (let k = 1; k <= sub; k++) {
          const t = k / sub;
          pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        }
      } else {
        pts.push(b);
      }
    }
    if (pts.length < 2) continue;

    // Record segments for vegetation clearance.
    for (let i = 1; i < pts.length; i++) {
      roadSegments.push({ ax: pts[i - 1][0], az: pts[i - 1][1], bx: pts[i][0], bz: pts[i][1], halfW: halfW + 2.4 });
    }

    // Detect water crossings along the resampled road points.
    const wet = new Uint8Array(pts.length);
    const wetY = new Float32Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      const w = waterUnderPoint(scene, pts[i][0], pts[i][1]);
      if (w !== null) {
        wet[i] = 1;
        wetY[i] = w;
      }
    }
    // Bridge short 1-point gaps between adjacent wet spans and extend 1 step onto each bank.
    for (let i = 1; i < pts.length - 1; i++) {
      if (!wet[i] && wet[i - 1] && wet[i + 1]) {
        wet[i] = 1;
        wetY[i] = Math.max(wetY[i - 1], wetY[i + 1]);
      }
    }

    // Find bridge ranges [start, end] inclusive.
    const bridges: { s: number; e: number; waterLevel: number }[] = [];
    for (let i = 0; i < pts.length; i++) {
      if (!wet[i]) continue;
      let j = i;
      let maxW = wetY[i];
      while (j + 1 < pts.length && wet[j + 1]) {
        j++;
        maxW = Math.max(maxW, wetY[j]);
      }
      // Expand by 1 bank sample on each end for smooth abutments.
      const s = Math.max(0, i - 1);
      const e = Math.min(pts.length - 1, j + 1);
      if (e > s) bridges.push({ s, e, waterLevel: maxW });
      i = j;
    }

    // Build 3D bridges for each water crossing.
    const onBridge = new Uint8Array(pts.length);
    for (const br of bridges) {
      for (let i = br.s; i <= br.e; i++) onBridge[i] = 1;
      addBridge3D(structs, pts.slice(br.s, br.e + 1), halfW, br.waterLevel, surface !== 'dirt', col, seed, scene);
    }

    // Emit draped road ribbon on dry sections (including abutment overlap by 1 step).
    let distAlong = 0;
    const base = dVerts.length / DRAPED_STRIDE;
    for (let i = 0; i < pts.length; i++) {
      const [px, pz] = pts[i];
      if (i > 0) distAlong += Math.hypot(px - pts[i - 1][0], pz - pts[i - 1][1]);
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const tx = next[0] - prev[0];
      const tz = next[1] - prev[1];
      const len = Math.hypot(tx, tz) || 1;
      // Right perpendicular: (-tz/len, tx/len)
      const rx = -tz / len;
      const rz = tx / len;
      const lx = clamp(px - rx * halfW, -scene.halfW, scene.halfW);
      const lz = clamp(pz - rz * halfW, -scene.halfD, scene.halfD);
      const rxp = clamp(px + rx * halfW, -scene.halfW, scene.halfW);
      const rzp = clamp(pz + rz * halfW, -scene.halfD, scene.halfD);
      const gl = scene.heightAt(lx, lz);
      const gr = scene.heightAt(rxp, rzp);
      const [nlx, nly, nlz] = terrainNormal(scene, lx, lz);
      const [nrx, nry, nrz] = terrainNormal(scene, rxp, rzp);
      // v in [-halfW, +halfW] lets the fragment shader draw wheel ruts, curbs, and shoulder fade.
      dVerts.push(lx, gl, lz, liftY, nlx, nly, nlz, col[0], col[1], col[2], distAlong, -halfW, kind, seed);
      dVerts.push(rxp, gr, rzp, liftY, nrx, nry, nrz, col[0], col[1], col[2], distAlong, halfW, kind, seed);
    }

    for (let i = 1; i < pts.length; i++) {
      // Skip underwater interior bridge segments so the draped ribbon doesn't lie on the riverbed under the bridge.
      if (onBridge[i - 1] && onBridge[i] && wet[i - 1] && wet[i]) continue;
      const p0 = base + (i - 1) * 2;
      const c0 = base + i * 2;
      // Same winding as river ribbon: (p0, p0+1, c0+1) and (p0, c0+1, c0) face +Y!
      dIdx.push(p0, p0 + 1, c0 + 1, p0, c0 + 1, c0);
    }
  }
}

/** 3D arched stone or wooden bridge with deck, parapets/railings, and support piers/pilings. */
function addBridge3D(
  out: StructureBuilder,
  pts: [number, number][],
  roadHalfW: number,
  waterLevel: number,
  stone: boolean,
  roadCol: [number, number, number],
  seed: number,
  scene: Place3DData,
) {
  const n = pts.length;
  if (n < 2) return;
  const hb = Math.max(roadHalfW, 1.45);
  const deckCol: [number, number, number] = stone ? roadCol : [0.54, 0.41, 0.27];
  const sideCol: [number, number, number] = stone ? [0.64, 0.62, 0.58] : [0.4, 0.3, 0.2];
  const pierCol: [number, number, number] = stone ? [0.5, 0.49, 0.46] : [0.34, 0.25, 0.17];

  // Compute cumulative distance along bridge.
  const dist = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    dist[i] = dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  const totalLen = Math.max(1, dist[n - 1]);
  const bankH0 = Math.max(scene.heightAt(pts[0][0], pts[0][1]), waterLevel + 0.15);
  const bankH1 = Math.max(scene.heightAt(pts[n - 1][0], pts[n - 1][1]), waterLevel + 0.15);
  const crownRise = stone ? clamp(totalLen * 0.065, 1.1, 3.2) : clamp(totalLen * 0.04, 0.75, 1.8);
  const parapetH = stone ? 1.05 : 0.9;
  const deckThick = stone ? 0.65 : 0.35;
  const baseGroundY = waterLevel;

  const deckLocalY = (i: number): number => {
    const f = dist[i] / totalLen;
    const base = bankH0 + (bankH1 - bankH0) * f;
    const arch = Math.sin(f * Math.PI) * crownRise;
    return Math.max(base, waterLevel + 0.45) + arch - baseGroundY;
  };

  for (let i = 1; i < n; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const rx = -dz / len;
    const rz = dx / len;
    const ya = deckLocalY(i - 1);
    const yb = deckLocalY(i);
    const yMid = (ya + yb) * 0.5;

    const aL: [number, number] = [a[0] - rx * hb, a[1] - rz * hb];
    const aR: [number, number] = [a[0] + rx * hb, a[1] + rz * hb];
    const bL: [number, number] = [b[0] - rx * hb, b[1] - rz * hb];
    const bR: [number, number] = [b[0] + rx * hb, b[1] + rz * hb];

    // Bridge road deck surface
    out.tri([aL[0], ya, aL[1]], [aR[0], ya, aR[1]], [bR[0], yb, bR[1]], baseGroundY, deckCol, stone ? 17 : 14, seed);
    out.tri([aL[0], ya, aL[1]], [bR[0], yb, bR[1]], [bL[0], yb, bL[1]], baseGroundY, deckCol, stone ? 17 : 14, seed);

    // Side deck fascia + parapets / railings on both sides
    out.wallQuad(aL[0], aL[1], bL[0], bL[1], yMid - deckThick, yMid + parapetH, baseGroundY, sideCol, stone ? 17 : 0, seed);
    out.wallQuad(bL[0], bL[1], aL[0], aL[1], yMid, yMid + parapetH, baseGroundY, sideCol, stone ? 17 : 0, seed);
    out.wallQuad(bR[0], bR[1], aR[0], aR[1], yMid - deckThick, yMid + parapetH, baseGroundY, sideCol, stone ? 17 : 0, seed);
    out.wallQuad(aR[0], aR[1], bR[0], bR[1], yMid, yMid + parapetH, baseGroundY, sideCol, stone ? 17 : 0, seed);

    // Support piers / wooden pilings spaced along the span
    const pierStep = stone ? 12 : 6.5;
    if (Math.floor(dist[i] / pierStep) > Math.floor(dist[i - 1] / pierStep) && i < n - 1) {
      const mx = (a[0] + b[0]) * 0.5;
      const mz = (a[1] + b[1]) * 0.5;
      const bedY = (scene.heightAt(mx, mz) - baseGroundY) * 3.2 - 2.5;
      const pr = stone ? Math.min(1.1, hb * 0.35) : 0.24;
      if (stone) {
        const toP = (u: number, v: number): [number, number] => [mx + (u * dx) / len - v * rx, mz + (u * dz) / len - v * rz];
        out.localBox(toP, -pr, -hb * 0.95, pr, hb * 0.95, bedY, yMid - deckThick + 0.1, baseGroundY, pierCol, 17, seed);
      } else {
        for (const side of [-0.82, 0.82]) {
          const px = mx + rx * hb * side;
          const pz = mz + rz * hb * side;
          const toP = (u: number, v: number): [number, number] => [px + u, pz + v];
          out.localBox(toP, -pr, -pr, pr, pr, bedY, yMid + parapetH + 0.15, baseGroundY, pierCol, 0, seed);
        }
      }
    }
  }
}
