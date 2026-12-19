import { clamp, smoothstep } from '../../core/math';
import { inTurned } from '../../model/buildings';
import { hash } from '../../terrain/cover/forest';
import { fbm } from '../../terrain/pyramid/noise';
import type { OrchardTree } from './roadsAndPlots3d';
import type { Place3DData } from './sceneData';

/*
 * Instanced 3D vegetation & natural ground props (broadleaf trees, conifers,
 * snow firs, swamp snags, bushes, boulders).
 *
 * Each prototype mesh uses 10 floats/vertex:
 *   pos (x, y, z) in local metres, normal (nx, ny, nz), color (r, g, b), swayWeight (0..1)
 * Each instance uses 6 floats:
 *   x, groundY, z, scale, rotY, tint
 */

export const PROP_VERT_STRIDE = 10;
export const PROP_INST_STRIDE = 6;

export type PropKind = 'broadleaf' | 'conifer' | 'snowFir' | 'snag' | 'bush' | 'rock';

export interface PropPrototype {
  kind: PropKind;
  vertices: Float32Array;
  indices: Uint32Array;
}

export interface Vegetation3D {
  prototypes: Record<PropKind, PropPrototype>;
  instances: Record<PropKind, Float32Array>;
  counts: Record<PropKind, number>;
}

interface MeshBuf {
  verts: number[];
  idx: number[];
}

function pushTri(
  b: MeshBuf,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  col: [number, number, number],
  sway0: number,
  sway1: number,
  sway2: number,
) {
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
  let nx = ay * bz - az * by;
  let ny = az * bx - ax * bz;
  let nz = ax * by - ay * bx;
  const l = Math.hypot(nx, ny, nz) || 1;
  nx /= l; ny /= l; nz /= l;
  const base = b.verts.length / PROP_VERT_STRIDE;
  b.verts.push(p0[0], p0[1], p0[2], nx, ny, nz, col[0], col[1], col[2], sway0);
  b.verts.push(p1[0], p1[1], p1[2], nx, ny, nz, col[0], col[1], col[2], sway1);
  b.verts.push(p2[0], p2[1], p2[2], nx, ny, nz, col[0], col[1], col[2], sway2);
  b.idx.push(base, base + 1, base + 2);
}

/** Tapered cylinder/cone frustum (CCW outward). */
function addCone(
  b: MeshBuf,
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  r0: number,
  r1: number,
  segs: number,
  col: [number, number, number],
  sway0: number,
  sway1: number,
) {
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    const b0: [number, number, number] = [cx + c0 * r0, y0, cz + s0 * r0];
    const b1: [number, number, number] = [cx + c1 * r0, y0, cz + s1 * r0];
    const t0: [number, number, number] = [cx + c0 * r1, y1, cz + s0 * r1];
    const t1: [number, number, number] = [cx + c1 * r1, y1, cz + s1 * r1];
    if (r1 < 1e-3) {
      pushTri(b, b0, t0, b1, col, sway0, sway1, sway0);
    } else {
      pushTri(b, b0, t0, t1, col, sway0, sway1, sway1);
      pushTri(b, b0, t1, b1, col, sway0, sway1, sway0);
    }
  }
}

/** Low-poly faceted ellipsoid cluster (for painterly broadleaf canopies, bushes, boulders). */
function addBlob(
  b: MeshBuf,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  segs: number,
  rings: number,
  col: [number, number, number],
  sway: number,
  jagged = 0,
) {
  const pt = (r: number, s: number): [number, number, number] => {
    const phi = -Math.PI / 2 + (r / rings) * Math.PI;
    const th = (s / segs) * Math.PI * 2;
    // Share a single pole jitter at r = 0 and r = rings so crown poles stay completely watertight.
    const sKey = r === 0 || r === rings ? 0 : s;
    const jitter = jagged > 0 ? 1 + (hash(r * 17 + sKey, segs + r * 31, 913) - 0.5) * jagged : 1;
    const cp = Math.cos(phi);
    return [cx + Math.cos(th) * cp * rx * jitter, cy + Math.sin(phi) * ry * jitter, cz + Math.sin(th) * cp * rz * jitter];
  };
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const sn = (s + 1) % segs;
      const p00 = pt(r, s);
      const p10 = pt(r, sn);
      const p01 = pt(r + 1, s);
      const p11 = pt(r + 1, sn);
      // Slight vertical color gradient (brighter crown top, richer underside)
      const shade = 0.84 + 0.24 * ((r + 0.5) / rings);
      const c: [number, number, number] = [Math.min(1, col[0] * shade), Math.min(1, col[1] * shade), Math.min(1, col[2] * shade)];
      if (r > 0) pushTri(b, p00, p01, p11, c, sway, sway, sway);
      if (r < rings - 1) pushTri(b, p00, p11, p10, c, sway, sway, sway);
    }
  }
}

function makePrototypes(): Record<PropKind, PropPrototype> {
  const bark: [number, number, number] = [0.36, 0.26, 0.17];
  const make = (kind: PropKind, fn: (b: MeshBuf) => void): PropPrototype => {
    const b: MeshBuf = { verts: [], idx: [] };
    fn(b);
    return { kind, vertices: new Float32Array(b.verts), indices: new Uint32Array(b.idx) };
  };

  return {
    broadleaf: make('broadleaf', (b) => {
      addCone(b, 0, 0, -0.5, 4.2, 0.42, 0.2, 5, bark, 0, 0.2);
      addBlob(b, 0, 6.2, 0, 3.0, 2.7, 2.9, 7, 4, [0.27, 0.46, 0.21], 0.9, 0.14);
      addBlob(b, 1.4, 5.1, 0.9, 2.1, 1.9, 2.0, 6, 3, [0.31, 0.5, 0.23], 0.85, 0.12);
      addBlob(b, -1.3, 5.4, -0.8, 2.0, 1.8, 1.9, 6, 3, [0.23, 0.41, 0.18], 0.85, 0.12);
    }),
    conifer: make('conifer', (b) => {
      addCone(b, 0, 0, -0.5, 3.4, 0.36, 0.18, 5, bark, 0, 0.15);
      addCone(b, 0, 0, 2.2, 6.2, 2.5, 0.35, 6, [0.17, 0.33, 0.19], 0.35, 0.65);
      addCone(b, 0, 0, 4.4, 8.2, 1.95, 0.22, 6, [0.2, 0.37, 0.22], 0.6, 0.9);
      addCone(b, 0, 0, 6.6, 10.2, 1.35, 0.0, 6, [0.23, 0.41, 0.24], 0.8, 1.0);
    }),
    snowFir: make('snowFir', (b) => {
      addCone(b, 0, 0, -0.5, 3.2, 0.36, 0.18, 5, bark, 0, 0.1);
      addCone(b, 0, 0, 2.1, 5.8, 2.4, 0.4, 6, [0.21, 0.34, 0.26], 0.3, 0.55);
      addCone(b, 0, 0, 3.6, 6.1, 2.0, 0.35, 6, [0.88, 0.92, 0.95], 0.45, 0.65);
      addCone(b, 0, 0, 5.1, 8.2, 1.75, 0.22, 6, [0.89, 0.93, 0.96], 0.65, 0.85);
      addCone(b, 0, 0, 7.0, 9.8, 1.15, 0.0, 6, [0.94, 0.96, 0.98], 0.85, 1.0);
    }),
    snag: make('snag', (b) => {
      const dead: [number, number, number] = [0.38, 0.34, 0.28];
      addCone(b, 0, 0, -0.4, 5.8, 0.38, 0.08, 5, dead, 0, 0.25);
      addCone(b, 0.45, 0.2, 2.8, 4.9, 0.18, 0.04, 4, dead, 0.1, 0.35);
      addCone(b, -0.4, -0.15, 3.4, 5.2, 0.15, 0.03, 4, dead, 0.12, 0.35);
    }),
    bush: make('bush', (b) => {
      addBlob(b, 0, 0.75, 0, 1.25, 0.9, 1.2, 6, 3, [0.34, 0.49, 0.24], 0.4, 0.18);
      addBlob(b, 0.6, 0.6, 0.3, 0.85, 0.7, 0.8, 5, 3, [0.39, 0.52, 0.27], 0.35, 0.15);
    }),
    rock: make('rock', (b) => {
      addBlob(b, 0, 0.35, 0, 1.35, 0.9, 1.15, 6, 3, [0.63, 0.6, 0.55], 0.0, 0.38);
    }),
  };
}

/** Fast spatial hash of building and plot footprints in 3D metres to keep trees off structures & fields. */
class ClearZone {
  private readonly cellM = 48;
  private buckets = new Map<number, number[]>();

  addRect(cx: number, cz: number, cos: number, sin: number, hw: number, hd: number) {
    const reach = Math.hypot(hw, hd);
    const gx0 = Math.floor((cx - reach) / this.cellM);
    const gx1 = Math.floor((cx + reach) / this.cellM);
    const gz0 = Math.floor((cz - reach) / this.cellM);
    const gz1 = Math.floor((cz + reach) / this.cellM);
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const key = gz * 4096 + gx;
        let list = this.buckets.get(key);
        if (!list) this.buckets.set(key, (list = []));
        list.push(cx, cz, cos, sin, hw, hd);
      }
    }
  }

  has(x: number, z: number): boolean {
    const key = Math.floor(z / this.cellM) * 4096 + Math.floor(x / this.cellM);
    const list = this.buckets.get(key);
    if (!list) return false;
    for (let i = 0; i < list.length; i += 6) {
      if (inTurned(x - list[i], z - list[i + 1], list[i + 2], list[i + 3], list[i + 4], list[i + 5])) return true;
    }
    return false;
  }
}

class RoadClearZone {
  private readonly cellM = 48;
  private buckets = new Map<number, number[]>();

  addSeg(ax: number, az: number, bx: number, bz: number, halfW: number) {
    const gx0 = Math.floor((Math.min(ax, bx) - halfW) / this.cellM);
    const gx1 = Math.floor((Math.max(ax, bx) + halfW) / this.cellM);
    const gz0 = Math.floor((Math.min(az, bz) - halfW) / this.cellM);
    const gz1 = Math.floor((Math.max(az, bz) + halfW) / this.cellM);
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const key = gz * 4096 + gx;
        let list = this.buckets.get(key);
        if (!list) this.buckets.set(key, (list = []));
        list.push(ax, az, bx, bz, halfW);
      }
    }
  }

  has(x: number, z: number): boolean {
    const key = Math.floor(z / this.cellM) * 4096 + Math.floor(x / this.cellM);
    const list = this.buckets.get(key);
    if (!list) return false;
    for (let i = 0; i < list.length; i += 5) {
      const ax = list[i], az = list[i + 1];
      const dx = list[i + 2] - ax, dz = list[i + 3] - az;
      const len2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1);
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < list[i + 4]) return true;
    }
    return false;
  }
}

export interface RoadSegment3D {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfW: number;
}

/**
 * Where nothing may grow: under a building and within `aboutM` of it, on a plot (a tilled field is not a meadow), on a
 * road, and in a river's bed where the scene is a place with its own ground (`riverBeds`; a view of the world beyond a
 * place has none of its own, see beyond.ts).
 */
export function clearings(scene: Place3DData, roadSegments: RoadSegment3D[], aboutM = 2.8, riverBeds = true): (x: number, z: number) => boolean {
  const lots = new ClearZone();
  for (const b of scene.buildings) {
    const [bx, bz] = scene.worldTo3D(b.x, b.y);
    lots.addRect(bx, bz, Math.cos(b.rot), Math.sin(b.rot), b.w / 2 + aboutM, b.d / 2 + aboutM);
  }
  for (const p of scene.plots) {
    const [px, pz] = scene.worldTo3D(p.x, p.y);
    lots.addRect(px, pz, Math.cos(p.rot), Math.sin(p.rot), p.w / 2 + aboutM / 2, p.d / 2 + aboutM / 2);
  }
  const roads = new RoadClearZone();
  for (const s of roadSegments) roads.addSeg(s.ax, s.az, s.bx, s.bz, s.halfW);
  return (x, z) => {
    if (riverBeds) {
      const gx = clamp(Math.round(((x + scene.halfW) / scene.widthM) * (scene.gridW - 1)), 0, scene.gridW - 1);
      const gz = clamp(Math.round(((z + scene.halfD) / scene.depthM) * (scene.gridH - 1)), 0, scene.gridH - 1);
      if (scene.riverMask[gz * scene.gridW + gx] > 140) return true;
    }
    return lots.has(x, z) || roads.has(x, z);
  };
}

/** Generate instanced trees, bushes, boulders, and orchard trees across the place. */
export function buildVegetation3D(
  scene: Place3DData,
  orchardTrees: OrchardTree[],
  roadSegments: RoadSegment3D[],
): Vegetation3D {
  const prototypes = makePrototypes();
  const lists: Record<PropKind, number[]> = {
    broadleaf: [],
    conifer: [],
    snowFir: [],
    snag: [],
    bush: [],
    rock: [],
  };

  // Seed orchard trees first so every village orchard looks lush.
  for (const ot of orchardTrees) {
    lists.broadleaf.push(ot.x, ot.groundY, ot.z, ot.scale, ot.rot, ot.tint);
  }

  const taken = clearings(scene, roadSegments);

  // Adaptive lattice spacing so small places have dense 7 m trees and huge 10 km places cap smoothly (~18k trees max).
  const areaM2 = scene.widthM * scene.depthM;
  const maxTrees = 18_000;
  const maxRocks = 4_500;
  const treeStep = Math.max(7.2, Math.sqrt(areaM2 / (maxTrees * 1.45)));
  const treeScaleBoost = clamp(Math.sqrt(treeStep / 7.2), 1, 2.2);
  const seed = Math.floor(scene.seed * 8);

  const canPlace = (x: number, z: number): boolean => {
    if (Math.abs(x) > scene.halfW - 2 || Math.abs(z) > scene.halfD - 2) return false;
    if (scene.waterAt(x, z) !== null) return false;
    return !taken(x, z);
  };

  let treeTotal = orchardTrees.length;

  // 1. Forest trees (broadleaf + conifer stands with natural glades)
  const i0 = Math.floor(-scene.halfW / treeStep);
  const i1 = Math.ceil(scene.halfW / treeStep);
  const j0 = Math.floor(-scene.halfD / treeStep);
  const j1 = Math.ceil(scene.halfD / treeStep);

  for (let j = j0; j <= j1 && treeTotal < maxTrees; j++) {
    for (let i = i0; i <= i1 && treeTotal < maxTrees; i++) {
      const x = (i + 0.5 + (hash(i, j, 100 + seed) - 0.5) * 0.85) * treeStep;
      const z = (j + 0.5 + (hash(i, j, 101 + seed) - 0.5) * 0.85) * treeStep;
      if (!canPlace(x, z)) continue;

      const forest = scene.biomeAt(x, z, 1);
      const snow = scene.biomeAt(x, z, 5);
      const swamp = scene.biomeAt(x, z, 4);
      const grass = scene.biomeAt(x, z, 0);
      const [wx, wy] = scene.toWorld(x, z);

      const a = hash(i, j, 102 + seed);
      const b = hash(i, j, 103 + seed);
      const c = hash(i, j, 104 + seed);

      if (forest > 0.08) {
        const glade = smoothstep(0.62, 0.74, fbm(wx, wy, scene.worldW, scene.worldCellM / 320, 77, 3));
        const density = smoothstep(0.06, 0.65, forest) * (1 - 0.9 * glade);
        if (a < density) {
          const gy = scene.heightAt(x, z);
          const firs = smoothstep(0.5, 0.62, fbm(wx, wy, scene.worldW, scene.worldCellM / 500, 131, 2));
          const isFir = b < 0.18 + 0.65 * firs;
          const kind: PropKind = isFir ? (snow > 0.35 ? 'snowFir' : 'conifer') : 'broadleaf';
          const sc = (0.78 + 0.42 * c) * treeScaleBoost;
          const tint = 0.86 + 0.28 * hash(i, j, 107 + seed);
          lists[kind].push(x, gy, z, sc, c * Math.PI * 2, tint);
          treeTotal++;
          continue;
        }
      }

      // Sparse snow firs on sub-alpine snowy uplands (below natural treeline), dead snags in swamps, meadow bushes
      if (snow > 0.45) {
        const gy = scene.heightAt(x, z);
        const elevOverSea = gy + scene.refY - scene.seaLevel;
        const treeline = 1 - smoothstep(2300, 3100, elevOverSea);
        if (treeline > 0.05 && a < 0.035 * treeline) {
          lists.snowFir.push(x, gy, z, (0.75 + 0.45 * c) * treeScaleBoost, c * Math.PI * 2, 0.92 + 0.14 * b);
          treeTotal++;
        }
      } else if (swamp > 0.45 && a < 0.05) {
        const gy = scene.heightAt(x, z);
        lists.snag.push(x, gy, z, (0.7 + 0.45 * c) * treeScaleBoost, c * Math.PI * 2, 0.85 + 0.25 * b);
        treeTotal++;
      } else if (grass > 0.4 && a < 0.025 && lists.bush.length / PROP_INST_STRIDE < maxRocks) {
        const gy = scene.heightAt(x, z);
        lists.bush.push(x, gy, z, (0.8 + 0.45 * c) * Math.min(1.5, treeScaleBoost), c * Math.PI * 2, 0.88 + 0.24 * b);
      }
    }
  }

  // 2. Boulders & bushes on rocky / steppe / desert / forest ground
  const propStep = Math.max(15, Math.sqrt(areaM2 / (maxRocks * 2.2)));
  const pi0 = Math.floor(-scene.halfW / propStep);
  const pi1 = Math.ceil(scene.halfW / propStep);
  const pj0 = Math.floor(-scene.halfD / propStep);
  const pj1 = Math.ceil(scene.halfD / propStep);
  let rockCount = 0;

  for (let j = pj0; j <= pj1 && rockCount < maxRocks; j++) {
    for (let i = pi0; i <= pi1 && rockCount < maxRocks; i++) {
      const x = (i + 0.5 + (hash(i, j, 400 + seed) - 0.5) * 0.86) * propStep;
      const z = (j + 0.5 + (hash(i, j, 401 + seed) - 0.5) * 0.86) * propStep;
      if (!canPlace(x, z)) continue;

      const rock = scene.biomeAt(x, z, 6);
      const desert = scene.biomeAt(x, z, 3);
      const steppe = scene.biomeAt(x, z, 7);
      const forest = scene.biomeAt(x, z, 1);
      const a = hash(i, j, 402 + seed);
      const b = hash(i, j, 403 + seed);
      const c = hash(i, j, 404 + seed);

      if (rock > 0.35 && a < 0.48) {
        lists.rock.push(x, scene.heightAt(x, z) - 0.15, z, (0.65 + 1.2 * c * c) * Math.min(1.8, treeScaleBoost), b * Math.PI * 2, 0.82 + 0.3 * b);
        rockCount++;
      } else if ((desert > 0.4 || steppe > 0.4) && a < 0.16) {
        // (a steppe has a boulder now and then, a desert many: grey stones all over a grassland are dark specks on it)
        if (b < (desert > 0.4 ? 0.55 : 0.15)) {
          lists.rock.push(x, scene.heightAt(x, z) - 0.12, z, 0.55 + 0.85 * c, b * Math.PI * 2, 0.9 + 0.2 * c);
        } else {
          lists.bush.push(x, scene.heightAt(x, z), z, 0.7 + 0.45 * c, b * Math.PI * 2, 0.76 + 0.2 * c);
        }
        rockCount++;
      } else if (forest > 0.3 && a < 0.14) {
        lists.bush.push(x, scene.heightAt(x, z), z, 0.85 + 0.5 * c, b * Math.PI * 2, 0.85 + 0.25 * c);
        rockCount++;
      }
    }
  }

  // 3. Soft outer forest collar around the place so wooded hills fade organically into the surrounding world.
  const collarM = clamp(Math.max(scene.widthM, scene.depthM) * 0.35, 300, 1100);
  const outerMaxTrees = 4_200;
  const collarAreaM2 = (scene.widthM + 2 * collarM) * (scene.depthM + 2 * collarM) - areaM2;
  const collarStep = Math.max(treeStep * 1.45, Math.sqrt(collarAreaM2 / (outerMaxTrees * 2.2)));
  const collarScale = clamp(Math.sqrt(collarStep / 7.2), 1.1, 2.5);
  const ci0 = Math.floor(-(scene.halfW + collarM) / collarStep);
  const ci1 = Math.ceil((scene.halfW + collarM) / collarStep);
  const cj0 = Math.floor(-(scene.halfD + collarM) / collarStep);
  const cj1 = Math.ceil((scene.halfD + collarM) / collarStep);
  let collarCount = 0;

  for (let j = cj0; j <= cj1 && collarCount < outerMaxTrees; j++) {
    for (let i = ci0; i <= ci1 && collarCount < outerMaxTrees; i++) {
      const x = (i + 0.5 + (hash(i, j, 700 + seed) - 0.5) * 0.85) * collarStep;
      const z = (j + 0.5 + (hash(i, j, 701 + seed) - 0.5) * 0.85) * collarStep;
      // Only place outside the inner place bounds, within the soft collar
      const ox = Math.max(0, Math.abs(x) - scene.halfW);
      const oz = Math.max(0, Math.abs(z) - scene.halfD);
      const outDist = Math.hypot(ox, oz);
      if (outDist <= 2 || outDist > collarM) continue;
      if (scene.worldWaterAt(x, z) !== null) continue;

      const fade = 1 - smoothstep(collarM * 0.15, collarM, outDist);
      const forest = scene.worldBiomeAt(x, z, 1);
      const snow = scene.worldBiomeAt(x, z, 5);
      if (forest <= 0.12 && snow <= 0.5) continue;

      const [wx, wy] = scene.toWorldFar(x, z);
      const a = hash(i, j, 702 + seed);
      const b = hash(i, j, 703 + seed);
      const c = hash(i, j, 704 + seed);

      if (forest > 0.12) {
        const glade = smoothstep(0.62, 0.74, fbm(wx, wy, scene.worldW, scene.worldCellM / 320, 77, 3));
        const density = smoothstep(0.1, 0.65, forest) * (1 - 0.88 * glade) * fade;
        if (a < density) {
          const gy = scene.worldHeightAt(x, z);
          const firs = smoothstep(0.5, 0.62, fbm(wx, wy, scene.worldW, scene.worldCellM / 500, 131, 2));
          const isFir = b < 0.2 + 0.65 * firs;
          const kind: PropKind = isFir ? (snow > 0.35 ? 'snowFir' : 'conifer') : 'broadleaf';
          const sc = (0.82 + 0.42 * c) * collarScale;
          const tint = 0.86 + 0.28 * hash(i, j, 707 + seed);
          lists[kind].push(x, gy, z, sc, c * Math.PI * 2, tint);
          collarCount++;
        }
      } else if (snow > 0.5) {
        const gy = scene.worldHeightAt(x, z);
        const elevOverSea = gy + scene.refY - scene.seaLevel;
        const treeline = 1 - smoothstep(2300, 3100, elevOverSea);
        if (treeline > 0.05 && a < 0.03 * fade * treeline) {
          lists.snowFir.push(x, gy, z, (0.8 + 0.45 * c) * collarScale, c * Math.PI * 2, 0.92 + 0.14 * b);
          collarCount++;
        }
      }
    }
  }

  const instances = {} as Record<PropKind, Float32Array>;
  const counts = {} as Record<PropKind, number>;
  for (const kind of Object.keys(lists) as PropKind[]) {
    instances[kind] = new Float32Array(lists[kind]);
    counts[kind] = lists[kind].length / PROP_INST_STRIDE;
  }

  return { prototypes, instances, counts };
}
