import {
  COVER_TONES,
  eavesM,
  GATE_KINDS,
  isFence,
  isGatehouse,
  isWall,
  isWallJoint,
  onFigure,
  outline,
  partsOf,
  ridgeM,
  ROOF_PITCH,
  roofFaces,
  roofRiseM,
  TOWER_KINDS,
  type Building,
  type RoofCover,
} from '../../model/buildings';
import { localKind } from '../../model/architecture';
import { isDressed } from '../../model/holidayDress';
import { COVER } from '../buildingGeometry';
import { reached } from '../drawn/joined';
import { festiveList } from '../festive';
import type { FacadeAtlas, FacadeRect } from './facadeAtlas';
import { addHolidayDress, SNOW } from './holidayDress3d';
import type { Place3DData } from './sceneData';

/*
 * Procedural 3D architecture mesh builder for every building in a place.
 *
 * Vertex layout (14 floats per vertex):
 *   0..2  pos (x, groundY, z) — groundY is scaled by uReliefScale on GPU
 *   3     localY              — vertical offset in true metres above groundY (negative for foundation plinth)
 *   4..6  normal (nx, ny, nz)
 *   7..9  color (r, g, b)
 *   10..11 uv (uMetres, vMetres)
 *   12..13 mat (materialKind, seed)
 *
 * Material kinds (consumed by the building fragment shader):
 *   0  plain / plinth / trim / timber posts / stone battlements
 *   1..5 roof patterns (1 tile, 2 thatch, 3 slate, 4 shingle, 5 turf)
 *   6  glazed dome (specular shimmer)
 *   10 half-timbered plaster wall (beams + storey windows + ground door)
 *   11 dressed stone masonry wall (ashlar courses + narrow windows / arrow slits)
 *   12 adobe / beaten clay wall (mudbrick + recessed windows + roof beam ends)
 *   13 coastal lime plaster wall (crisp whitewash + shuttered windows)
 *   14 timber plank wall (barns, sheds, mills, stables)
 *   15 canvas / felt wall (tents, yurts)
 *   16 weathered ruin stone / bare site timber
 *   17 solid ashlar (curtain walls, parapets)
 *   20 a wall with its front laid on it (facadeAtlas.ts): uv is the front's place on its sheet, seed the sheet
 */

/** The material of a wall that has its front laid on it. */
export const FACADE_MAT = 20;
/** The same for a wall with a way through it: under its arch it is dark by evening, with no lamp lit behind it as in a window. */
const PASSAGE_MAT = 20.25;

/** What stands on posts, its ground floor open: no door or window is drawn there. */
const STILTED = new Set(['house-stilts', 'north-store', 'east-grain', 'ridge-grain', 'east-garden']);

export const STRUCT_STRIDE = 14;

export interface StructureMesh {
  vertices: Float32Array;
  indices: Uint32Array;
}

/** Buildings stood up, and the lamps of those in their holiday dress, for the light about them (see LAMP_STRIDE). */
export interface BuildingMesh extends StructureMesh {
  lamps: Float32Array;
}

/** Exact Loremapper roof cover palette (matches buildingGeometry.ts). */
/** A roof's colours are the map's own: a building is of one colour in 2D and in 3D. */
const ROOF_COLORS = COVER;

const ROOF_PAT: Record<RoofCover, number> = {
  tile: 1,
  thatch: 2,
  slate: 3,
  shingle: 4,
  turf: 5,
  canvas: 15,
  clay: 0,
  plaster: 0,
  glaze: 6,
  felt: 15,
};

// (what is a wall, a tower or a gate is told by the model, so a kind added there is of stone here too)
const STONE_KINDS = new Set([
  ...TOWER_KINDS, ...GATE_KINDS, 'castle',
  'church', 'chapel', 'monastery', 'barracks', 'townhall', 'guildhall',
  'temple', 'shrine', 'fountain', 'ovoo', 'towerhouse', 'lighthouse',
  'cathedral', 'campanile', 'belfry-clock', 'cistern', 'stupa',
]);

const FORTIFIED_KINDS = new Set(['castle', ...TOWER_KINDS, ...GATE_KINDS]);
/** A wall, a tower, a gate or a castle: its flat roofs bear battlements. */
const fortified = (b: { kind?: string }): boolean => isWall(b) || FORTIFIED_KINDS.has(b.kind ?? '');

const TIMBER_KINDS = new Set([
  'barn', 'shed', 'mill', 'byre', 'boathouse', 'shipyard', 'stalls',
  'crane', 'smokehouse', 'lodge', 'stable', 'granary', 'well', 'cart',
  'henhouse', 'dovecote', 'sheepfold', 'pigsty', 'sawmill', 'ferry', 'net-rack', 'saltworks',
  'gate-timber', 'lookout',
]);

/** A curtain wall by what it is built of: its colour and its face (17 dressed stone with no windows, 14 timber, 0 plain earth or clay). */
const WALL_FACES: Record<string, { col: [number, number, number]; mat: number }> = {
  'wall-timber': { col: [0.5, 0.39, 0.27], mat: 14 },
  'wall-earth': { col: [0.52, 0.45, 0.33], mat: 0 },
  'wall-adobe': { col: [0.76, 0.63, 0.46], mat: 0 },
  'wall-brick': { col: [0.62, 0.36, 0.28], mat: 17 },
};

/** A fence by its kind: its colour and its face, and whether it is a row of posts with rails between them (the others stand closed). */
const FENCE_LOOKS: Record<string, { col: [number, number, number]; mat: number; open?: boolean }> = {
  'fence-rail': { col: [0.46, 0.35, 0.24], mat: 0, open: true },
  'fence-wattle': { col: [0.48, 0.38, 0.25], mat: 2 },
  'fence-picket': { col: [0.62, 0.52, 0.38], mat: 14 },
  'fence-palisade': { col: [0.42, 0.32, 0.22], mat: 14 },
  'fence-stone': { col: [0.6, 0.58, 0.54], mat: 17 },
  'fence-hedge': { col: [0.24, 0.38, 0.19], mat: 5 },
  'fence-iron': { col: [0.16, 0.16, 0.17], mat: 0, open: true },
  'fence-gate': { col: [0.5, 0.39, 0.26], mat: 14 },
  'fence-cart': { col: [0.46, 0.35, 0.23], mat: 14 },
};

/** How wide a bay of a wall with windows is, metres, by the wall's material: what the shader draws it by (STRUCT_FS in shaders3d.ts). */
const BAY_M: Record<number, number> = { 10: 2.7, 11: 4.2, 12: 2.9, 13: 2.8 };

const CHIMNEY_KINDS = new Set([
  'house', 'house-wing', 'house-outshot', 'house-porch', 'house-two', 'house-cross',
  'cottage', 'farmhouse', 'longhouse', 'townhouse', 'townhouse-wing', 'townhouse-shop',
  'tenement', 'merchant', 'inn', 'bakery', 'smithy', 'brewery', 'manor', 'hall', 'lodge',
]);

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

/** Mutable builder for 3D architectural geometry (shared by buildings, bridges, fences, jetties). */
export class StructureBuilder {
  readonly verts: number[] = [];
  readonly idx: number[] = [];
  readonly lamps: number[] = [];

  pushVert(
    x: number,
    groundY: number,
    z: number,
    localY: number,
    nx: number,
    ny: number,
    nz: number,
    r: number,
    g: number,
    b: number,
    u: number,
    v: number,
    mat: number,
    seed: number,
  ): number {
    const id = this.verts.length / STRUCT_STRIDE;
    this.verts.push(x, groundY, z, localY, nx, ny, nz, r, g, b, u, v, mat, seed);
    return id;
  }

  /** Push a flat-shaded CCW triangle. */
  tri(
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    groundY: number,
    col: [number, number, number],
    mat = 0,
    seed = 0,
    uvs?: [[number, number], [number, number], [number, number]],
  ) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const u0 = uvs ? uvs[0] : [0, 0];
    const u1 = uvs ? uvs[1] : [1, 0];
    const u2 = uvs ? uvs[2] : [0, 1];
    const v0 = this.pushVert(p0[0], groundY, p0[2], p0[1], nx, ny, nz, col[0], col[1], col[2], u0[0], u0[1], mat, seed);
    const v1 = this.pushVert(p1[0], groundY, p1[2], p1[1], nx, ny, nz, col[0], col[1], col[2], u1[0], u1[1], mat, seed);
    const v2 = this.pushVert(p2[0], groundY, p2[2], p2[1], nx, ny, nz, col[0], col[1], col[2], u2[0], u2[1], mat, seed);
    this.idx.push(v0, v1, v2);
  }

  /** A wall's face along the plan's edge `(a -> b)` from `y0` to `y1`, with its front laid on it: the front's left is at b, as it is drawn. */
  facadeQuad(ax: number, az: number, bx: number, bz: number, y0: number, y1: number, groundY: number, col: [number, number, number], at: FacadeRect, mat = FACADE_MAT) {
    const dx = bx - ax;
    const dz = bz - az;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1e-4 || y1 <= y0) return;
    const nx = dz / segLen;
    const nz = -dx / segLen;
    const b0 = this.pushVert(ax, groundY, az, y0, nx, 0, nz, col[0], col[1], col[2], at.x1, at.bottom, mat, at.sheet);
    const t0 = this.pushVert(ax, groundY, az, y1, nx, 0, nz, col[0], col[1], col[2], at.x1, at.top, mat, at.sheet);
    const t1 = this.pushVert(bx, groundY, bz, y1, nx, 0, nz, col[0], col[1], col[2], at.x0, at.top, mat, at.sheet);
    const b1 = this.pushVert(bx, groundY, bz, y0, nx, 0, nz, col[0], col[1], col[2], at.x0, at.bottom, mat, at.sheet);
    this.idx.push(b0, t0, t1, b0, t1, b1);
  }

  /** Push a vertical outward-facing quad along a CW-from-above plan edge `(a -> b)` from `y0` to `y1`. */
  wallQuad(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    y0: number,
    y1: number,
    groundY: number,
    col: [number, number, number],
    mat: number,
    seed: number,
    uStart = 0,
    vStart = 0,
    uLen?: number,
  ) {
    const dx = bx - ax;
    const dz = bz - az;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1e-4 || y1 <= y0) return;
    // Outward normal for CW-from-above edge (a->b): (t0-b0) × (t1-b0) = (0,1,0) × (dx,0,dz) = (dz, 0, -dx)
    const nx = dz / segLen;
    const nz = -dx / segLen;
    const h = y1 - y0;
    // (how much of the wall's pattern the face takes: its own length, unless it is to hold whole bays, see bayed)
    const uEnd = uStart + (uLen ?? segLen);
    const b0 = this.pushVert(ax, groundY, az, y0, nx, 0, nz, col[0], col[1], col[2], uStart, vStart, mat, seed);
    const t0 = this.pushVert(ax, groundY, az, y1, nx, 0, nz, col[0], col[1], col[2], uStart, vStart + h, mat, seed);
    const t1 = this.pushVert(bx, groundY, bz, y1, nx, 0, nz, col[0], col[1], col[2], uEnd, vStart + h, mat, seed);
    const b1 = this.pushVert(bx, groundY, bz, y0, nx, 0, nz, col[0], col[1], col[2], uEnd, vStart, mat, seed);
    this.idx.push(b0, t0, t1, b0, t1, b1);
  }

  /** Push a vertical quad along edge `(a -> b)` whose two ends follow distinct terrain heights `groundYA` and `groundYB`. */
  slopedWallQuad(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    groundYA: number,
    groundYB: number,
    y0: number,
    y1: number,
    col: [number, number, number],
    mat: number,
    seed: number,
  ) {
    const dx = bx - ax;
    const dz = bz - az;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1e-4 || y1 <= y0) return;
    const nx = dz / segLen;
    const nz = -dx / segLen;
    const h = y1 - y0;
    const b0 = this.pushVert(ax, groundYA, az, y0, nx, 0, nz, col[0], col[1], col[2], 0, 0, mat, seed);
    const t0 = this.pushVert(ax, groundYA, az, y1, nx, 0, nz, col[0], col[1], col[2], 0, h, mat, seed);
    const t1 = this.pushVert(bx, groundYB, bz, y1, nx, 0, nz, col[0], col[1], col[2], segLen, h, mat, seed);
    const b1 = this.pushVert(bx, groundYB, bz, y0, nx, 0, nz, col[0], col[1], col[2], segLen, 0, mat, seed);
    this.idx.push(b0, t0, t1, b0, t1, b1);
  }

  /** Push a flat upward-facing polygon (points given CW when looking down from +Y, reversed internally to CCW +Y). */
  topPoly(
    pts: [number, number][],
    y: number,
    groundY: number,
    col: [number, number, number],
    mat = 0,
    seed = 0,
  ) {
    if (pts.length < 3) return;
    const base = this.verts.length / STRUCT_STRIDE;
    for (let i = 0; i < pts.length; i++) {
      this.pushVert(pts[i][0], groundY, pts[i][1], y, 0, 1, 0, col[0], col[1], col[2], pts[i][0], pts[i][1], mat, seed);
    }
    // Reverse fan order (0, i+1, i) so CW-from-above polygon produces +Y CCW triangles.
    for (let i = 1; i + 1 < pts.length; i++) {
      this.idx.push(base, base + i + 1, base + i);
    }
  }

  /** Push an axis-aligned or rotated 3D box in a building's local plan frame. */
  localBox(
    toXZ: (u: number, v: number) => [number, number],
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    y0: number,
    y1: number,
    groundY: number,
    col: [number, number, number],
    mat = 0,
    seed = 0,
  ) {
    const ring: [number, number][] = [toXZ(u0, v0), toXZ(u1, v0), toXZ(u1, v1), toXZ(u0, v1)];
    for (let i = 0; i < 4; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % 4];
      this.wallQuad(a[0], a[1], b[0], b[1], y0, y1, groundY, col, mat, seed, 0, 0);
    }
    this.topPoly(ring, y1, groundY, col, mat, seed);
  }

  build(): BuildingMesh {
    return {
      vertices: new Float32Array(this.verts),
      indices: new Uint32Array(this.idx),
      lamps: new Float32Array(this.lamps),
    };
  }
}

/** Pick wall base color and facade material ID from building kind, roof cover, and tone. */
function wallStyle(whole: Building, part: Building, tint: number): { col: [number, number, number]; mat: number; plinth: [number, number, number] } {
  const kind = whole.kind ?? '';
  const cover = part.cover;
  const plinth: [number, number, number] = [0.42 * tint, 0.4 * tint, 0.37 * tint];

  // (a curtain wall has no windows, whatever it is roofed with: of timber, of earth, of clay, of brick, or of stone)
  if (isWall(whole)) {
    const face = WALL_FACES[kind] ?? (cover === 'clay' ? WALL_FACES['wall-adobe'] : { col: [0.6, 0.58, 0.54] as [number, number, number], mat: 17 });
    return { col: [face.col[0] * tint, face.col[1] * tint, face.col[2] * tint], mat: face.mat, plinth: [face.col[0] * 0.74, face.col[1] * 0.73, face.col[2] * 0.7] };
  }
  if (TIMBER_KINDS.has(kind) && cover !== 'felt' && cover !== 'canvas') {
    return { col: [0.56 * tint, 0.44 * tint, 0.31 * tint], mat: 14, plinth };
  }
  if (cover === 'clay') {
    const base = ROOF_COLORS.clay[(part.tone ?? 0) % COVER_TONES];
    return { col: [base[0] * tint, base[1] * tint, base[2] * tint], mat: 12, plinth: [base[0] * 0.72, base[1] * 0.68, base[2] * 0.62] };
  }
  if (cover === 'plaster') {
    const base = ROOF_COLORS.plaster[(part.tone ?? 0) % COVER_TONES];
    return { col: [base[0] * tint, base[1] * tint, base[2] * tint], mat: 13, plinth: [0.68 * tint, 0.66 * tint, 0.62 * tint] };
  }
  if (cover === 'felt') {
    const base = ROOF_COLORS.felt[(part.tone ?? 0) % COVER_TONES];
    return { col: [base[0] * 0.96 * tint, base[1] * 0.94 * tint, base[2] * 0.9 * tint], mat: 15, plinth: [0.42, 0.36, 0.28] };
  }
  if (cover === 'canvas') {
    const base = ROOF_COLORS.canvas[(part.tone ?? 0) % COVER_TONES];
    return { col: [base[0] * 0.95 * tint, base[1] * 0.94 * tint, base[2] * 0.92 * tint], mat: 15, plinth: [0.46, 0.4, 0.3] };
  }
  if (STONE_KINDS.has(kind)) {
    const warm = kind === 'temple' || kind === 'shrine' ? [0.76, 0.72, 0.64] : [0.6, 0.58, 0.54];
    // Curtain walls (and thin flat curtain segments of a castle) are solid masonry without windows (mat 17).
    const isCurtain = FORTIFIED_KINDS.has(kind) && part.roof === 'flat' && Math.min(part.w, part.d) <= 3.6;
    const mat = isCurtain || kind === 'ovoo' || kind === 'fountain' ? 17 : 11;
    return { col: [warm[0] * tint, warm[1] * tint, warm[2] * tint], mat, plinth: [warm[0] * 0.74, warm[1] * 0.73, warm[2] * 0.7] };
  }
  // (a round part that is none of these, the drum under a dome or a minaret: plain, of the building's own clay or of pale stone; no timber frame goes round a drum)
  if (part.figure === 'round') {
    const base = whole.cover === 'clay' ? ROOF_COLORS.clay[(whole.tone ?? 0) % COVER_TONES] : ([0.78, 0.75, 0.69] as [number, number, number]);
    return { col: [base[0] * tint, base[1] * tint, base[2] * tint], mat: whole.cover === 'clay' ? 12 : 11, plinth };
  }
  // Default medieval half-timbered plaster house wall (warm cream / buff / soft ochre variation)
  const wv = hashId(whole.id + ':wall');
  const palettes: [number, number, number][] = [
    [0.83, 0.77, 0.66],
    [0.79, 0.74, 0.65],
    [0.85, 0.76, 0.61],
    [0.76, 0.7, 0.6],
    [0.82, 0.72, 0.62],
  ];
  const p = palettes[Math.floor(wv * palettes.length)];
  return { col: [p[0] * tint, p[1] * tint, p[2] * tint], mat: 10, plinth };
}

/**
 * Build the complete 3D geometry for an arbitrary list of buildings (full place, ghost, or selection). With an atlas
 * of fronts their walls have the fronts the map draws for them; with none, a pattern by the wall's material.
 */
export function buildBuildings3DList(scene: Place3DData, list: readonly Building[], fronts: FacadeAtlas | null = null): BuildingMesh {
  const builder = new StructureBuilder();
  // (a length of wall is drawn right up to the tower or the gatehouse at its end, as the map draws it: the plan leaves a step between them)
  const joints = scene.buildings.filter(isWallJoint);
  for (const whole of list) {
    addBuilding(builder, isWall(whole) && joints.length ? reached(whole, joints, scene.scale) : whole, scene, fronts);
  }
  return builder.build();
}

/** Build the complete 3D geometry for every building in the place. */
export function buildBuildings3D(scene: Place3DData, fronts: FacadeAtlas | null = null): BuildingMesh {
  return buildBuildings3DList(scene, scene.festive ? festiveList(scene.buildings, scene.scale) : scene.buildings, fronts);
}

/**
 * Cast a 3D world ray against every building's true 3D oriented bounding box (including multi-part
 * churches, castles, towers, and walls) and return the closest hit building, or null.
 */
export function raycastBuildings3D(
  scene: Place3DData,
  origin: [number, number, number],
  dir: [number, number, number],
  reliefScale: number,
  inv2Reff: number,
  excludeIds?: ReadonlySet<string>,
): { building: Building; dist: number } | null {
  let best: Building | null = null;
  let bestT = Infinity;
  const [ox, oy, oz] = origin;
  const [dx, dy, dz] = dir;
  const dHor2 = dx * dx + dz * dz;

  for (const whole of scene.buildings) {
    if (excludeIds?.has(whole.id)) continue;
    // Broad-phase horizontal distance reject against whole building reach
    const [wx, wz] = scene.worldTo3D(whole.x, whole.y);
    const reach = Math.hypot(whole.w, whole.d) * 0.75 + 6;
    const rx = wx - ox;
    const rz = wz - oz;
    if (dHor2 > 1e-8) {
      const proj = Math.max(0, (rx * dx + rz * dz) / dHor2);
      const px = rx - dx * proj;
      const pz = rz - dz * proj;
      if (px * px + pz * pz > reach * reach) continue;
    }

    const parts = partsOf(whole, scene.scale);
    for (let pi = 0; pi < parts.length; pi++) {
      const b = parts[pi];
      const [bx, bz] = scene.worldTo3D(b.x, b.y);
      const cos = Math.cos(b.rot);
      const sin = Math.sin(b.rot);

      const dCamX = bx - ox;
      const dCamZ = bz - oz;
      const baseY = scene.heightAt(bx, bz) * reliefScale - (dCamX * dCamX + dCamZ * dCamZ) * inv2Reff;
      const minY = baseY - 3.0;
      const extraH = b.kind === 'church' ? 6.5 : b.kind === 'lighthouse' || b.kind === 'windmill' ? 3.5 : 0.8;
      const maxY = baseY + Math.max(2.4, ridgeM(b) + extraH);

      const relX = ox - bx;
      const relZ = oz - bz;
      // Rotate ray into building local frame (inverse of u*cos - v*sin, u*sin + v*cos)
      const ou = relX * cos + relZ * sin;
      const ov = -relX * sin + relZ * cos;
      const du = dx * cos + dz * sin;
      const dv = -dx * sin + dz * cos;

      const hw = b.w * 0.5 + 0.35;
      const hd = b.d * 0.5 + 0.35;

      let tMin = 0.2;
      let tMax = bestT;

      // X slab (u in [-hw, hw])
      if (Math.abs(du) < 1e-8) {
        if (ou < -hw || ou > hw) continue;
      } else {
        let t1 = (-hw - ou) / du;
        let t2 = (hw - ou) / du;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tMin) tMin = t1;
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) continue;
      }

      // Y slab (y in [minY, maxY])
      if (Math.abs(dy) < 1e-8) {
        if (oy < minY || oy > maxY) continue;
      } else {
        let t1 = (minY - oy) / dy;
        let t2 = (maxY - oy) / dy;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tMin) tMin = t1;
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) continue;
      }

      // Z slab (v in [-hd, hd])
      if (Math.abs(dv) < 1e-8) {
        if (ov < -hd || ov > hd) continue;
      } else {
        let t1 = (-hd - ov) / dv;
        let t2 = (hd - ov) / dv;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tMin) tMin = t1;
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) continue;
      }

      if (tMin < bestT) {
        bestT = tMin;
        best = whole;
      }
    }
  }

  return best ? { building: best, dist: bestT } : null;
}

/**
 * A length of fence, or a fence's gate: as high as its kind stands (eavesM), following the ground
 * from end to end. A fence of rails or of iron is posts with rails between them; of wattle, pales,
 * logs, stone or a hedge, it stands closed; a gate is two posts and its leaves.
 */
function addFence(out: StructureBuilder, b: Building, scene: Place3DData, tint: number, seed: number) {
  const look = FENCE_LOOKS[b.kind ?? ''] ?? FENCE_LOOKS['fence-rail'];
  const col: [number, number, number] = [look.col[0] * tint, look.col[1] * tint, look.col[2] * tint];
  const post: [number, number, number] = [col[0] * 0.8, col[1] * 0.8, col[2] * 0.8];
  const [bx, bz] = scene.worldTo3D(b.x, b.y);
  const cos = Math.cos(b.rot);
  const sin = Math.sin(b.rot);
  const at = (u: number, v: number): [number, number] => [bx + u * cos - v * sin, bz + u * sin + v * cos];
  const h = eavesM(b);
  const hd = Math.max(0.05, b.d / 2);
  const gate = b.kind === 'fence-gate' || b.kind === 'fence-cart';
  // (cut into spans of two metres or so, each standing on its own ground)
  const spans = Math.max(1, Math.round(b.w / (look.open ? 2.2 : 2.6)));
  const pr = gate ? 0.14 : look.open ? 0.07 : 0;
  for (let k = 0; k < spans; k++) {
    const u0 = -b.w / 2 + (b.w * k) / spans;
    const u1 = -b.w / 2 + (b.w * (k + 1)) / spans;
    const [mx, mz] = at((u0 + u1) / 2, 0);
    const g = scene.heightAt(mx, mz);
    const [ax, az] = at(u0, 0);
    const [cx, cz] = at(u1, 0);
    const low = -Math.max(0.4, Math.abs(scene.heightAt(ax, az) - scene.heightAt(cx, cz)) + 0.3);
    if (gate) {
      // (the leaves, a little off the ground, between the posts)
      out.localBox(at, u0 + 0.12, -hd * 0.5, u1 - 0.12, hd * 0.5, 0.12, h * 0.86, g, col, look.mat, seed);
    } else if (look.open) {
      for (const y of b.kind === 'fence-iron' ? [0.18, h * 0.5, h * 0.92] : [h * 0.42, h * 0.84]) out.localBox(at, u0, -hd * 0.45, u1, hd * 0.45, y - 0.05, y + 0.05, g, col, look.mat, seed);
      if (b.kind === 'fence-iron') for (let i = 1; i < 8; i++) out.localBox(at, u0 + ((u1 - u0) * i) / 8 - 0.02, -0.02, u0 + ((u1 - u0) * i) / 8 + 0.02, 0.02, 0.18, h, g, col, 0, seed);
    } else {
      out.localBox(at, u0, -hd, u1, hd, low, h, g, col, look.mat, seed);
    }
    if (pr) {
      const top = gate ? h + (b.kind === 'fence-cart' ? 0.5 : 0.15) : h + 0.06;
      out.localBox(at, u0 - pr, -pr, u0 + pr, pr, low, top, g, post, 0, seed);
      if (k === spans - 1) out.localBox(at, u1 - pr, -pr, u1 + pr, pr, low, top, g, post, 0, seed);
    }
  }
  // (a cart gate has a beam over it)
  if (b.kind === 'fence-cart') {
    const [mx, mz] = at(0, 0);
    out.localBox(at, -b.w / 2 - 0.14, -0.12, b.w / 2 + 0.14, 0.12, h + 0.38, h + 0.6, scene.heightAt(mx, mz), post, 0, seed);
  }
}

function addBuilding(out: StructureBuilder, whole: Building, scene: Place3DData, fronts: FacadeAtlas | null) {
  const seed = hashId(whole.id);
  const tint = 0.93 + 0.14 * seed;
  if (isFence(whole)) {
    addFence(out, whole, scene, tint, seed);
    return;
  }
  const parts = partsOf(whole, scene.scale);
  const dressed = isDressed(whole);

  for (let pi = 0; pi < parts.length; pi++) {
    const b = parts[pi];
    const [bx, bz] = scene.worldTo3D(b.x, b.y);
    const cos = Math.cos(b.rot);
    const sin = Math.sin(b.rot);
    const toXZ = (u: number, v: number): [number, number] => [bx + u * cos - v * sin, bz + u * sin + v * cos];
    const onFig = (u: number, v: number): [number, number] => {
      const [fu, fv] = onFigure(b, u, v);
      return toXZ(fu, fv);
    };

    // Sample terrain height across footprint corners so foundation extends cleanly into hillsides.
    const ringPlan = outline(b, 0);
    const ringXZ = ringPlan.map(([u, v]) => toXZ(u, v));
    const centerH = scene.heightAt(bx, bz);
    let minH = centerH;
    let maxH = centerH;
    for (const [px, pz] of ringXZ) {
      const h = scene.heightAt(px, pz);
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
    // Seat base at upper-mid slope and extend stone foundation deep enough so buildings never float
    // on steep hillsides even at 3× vertical relief exaggeration.
    const baseGroundY = centerH * 0.65 + maxH * 0.35;
    const skirtBottom = -((baseGroundY - minH) * 3.2 + 2.4);

    const wallH = eavesM(b);
    const rise = roofRiseM(b);
    const partSeed = hashId(`${whole.id}:${pi}`);

    // Unfinished construction site or weathered ruin.
    if (whole.state === 'site') {
      addSitePart(out, b, toXZ, ringXZ, baseGroundY, skirtBottom, wallH, tint, partSeed);
      continue;
    }
    if (whole.state === 'ruin') {
      addRuinPart(out, b, toXZ, ringXZ, baseGroundY, skirtBottom, tint, partSeed);
      continue;
    }

    const { col: wallCol, mat: wallMat, plinth: plinthCol } = wallStyle(whole, b, tint);
    const roofBase = ROOF_COLORS[b.cover][(b.tone ?? 0) % COVER_TONES];
    const roofCol: [number, number, number] = [
      Math.min(1, roofBase[0] * tint),
      Math.min(1, roofBase[1] * tint),
      Math.min(1, roofBase[2] * tint),
    ];
    const roofMat = ROOF_PAT[b.cover];

    // Special compact height for fountains, wells, and cairns.
    const isFountain = whole.kind === 'fountain';
    const isWell = whole.kind === 'well';
    const isOvoo = whole.kind === 'ovoo';
    const isTent = whole.kind === 'tent' || whole.kind === 'tent-ridge' || whole.kind === 'pavilion';
    const isYurt = whole.kind === 'yurt' || whole.kind === 'yurt-great';
    const effectiveWallH = isFountain ? 1.1 : isWell ? 1.0 : isOvoo ? 0.6 : isTent ? wallH * 0.55 : isYurt ? 2.1 : wallH;

    // 1. Foundation plinth + vertical walls
    // A wall with windows is drawn in bays (see BAY_M), and holds whole ones: each face of a house by itself, a round
    // wall all the way round. Else the pattern ran on round the corners, and a window or a beam was cut by one.
    const bay = BAY_M[wallMat];
    // A wall that has a front: a house's, a hall's, a tower's or a gatehouse's straight one. Not a length of curtain
    // wall, a tent, or what is too low for a floor; a round wall keeps its pattern, fitted all the way round.
    const fronted = fronts && !isWall(whole) && b.figure !== 'round' && b.storeys >= 0.5 && effectiveWallH === wallH && wallH >= 1.8 && wallMat >= 10 && wallMat <= 14;
    const kind = whole.kind ?? '';
    const keep = isWallJoint(whole) || kind === 'castle' || localKind.get(kind)?.use === 'keep';
    const stone = wallMat === 11;
    const passage = !!fronted && (isGatehouse(whole) ? pi === (parts.length > 1 ? 1 : 0) : kind === 'townhouse-arch' && pi === 0);
    const defended = keep && (kind !== 'castle' || b.roof === 'flat');
    const main = parts.length === 1 || Math.abs(b.w - whole.w) < 1e-6;
    let around = 0;
    for (let i = 0; i < ringXZ.length; i++) around += Math.hypot(ringXZ[(i + 1) % ringXZ.length][0] - ringXZ[i][0], ringXZ[(i + 1) % ringXZ.length][1] - ringXZ[i][1]);
    const roundFit = bay && around > 0 ? (Math.max(1, Math.round(around / bay)) * bay) / around : 1;
    let uAccum = 0;
    for (let i = 0; i < ringXZ.length; i++) {
      const a = ringXZ[i];
      const c = ringXZ[(i + 1) % ringXZ.length];
      const seg = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (b.figure === 'round') {
        // Smooth radial normal for cylinders.
        const uLen = seg * roundFit;
        addRoundWallQuad(out, bx, bz, a, c, skirtBottom, 0, baseGroundY, plinthCol, 0, partSeed, uAccum, 0);
        addRoundWallQuad(out, bx, bz, a, c, 0, effectiveWallH, baseGroundY, wallCol, wallMat, partSeed, uAccum, 0, uLen);
        uAccum += uLen;
      } else {
        const uLen = bay ? Math.max(1, Math.round(seg / bay)) * bay : seg;
        out.wallQuad(a[0], a[1], c[0], c[1], skirtBottom, 0, baseGroundY, plinthCol, 0, partSeed, uAccum, 0);
        const front = fronted && seg >= 1.2
          ? fronts.wall({ kind: whole.kind, cover: b.cover, w: seg, height: wallH, storeys: b.storeys, side: i, stone, passage, defended, stilt: STILTED.has(kind), main })
          : null;
        if (front) out.facadeQuad(a[0], a[1], c[0], c[1], 0, effectiveWallH, baseGroundY, wallCol, front, passage ? PASSAGE_MAT : FACADE_MAT);
        else out.wallQuad(a[0], a[1], c[0], c[1], 0, effectiveWallH, baseGroundY, wallCol, wallMat, partSeed, uAccum, 0, uLen);
        uAccum += uLen;
      }
    }

    // 2. Special open-frame well roof supports & water basin for fountains
    if (isFountain) {
      const inner = outline(b, -0.55).map(([u, v]) => toXZ(u, v));
      out.topPoly(ringXZ, effectiveWallH, baseGroundY, [0.64, 0.63, 0.6], 11, partSeed);
      out.topPoly(inner, effectiveWallH + 0.08, baseGroundY, [0.24, 0.58, 0.72], 6, partSeed);
      // Central fountain spire
      const colR = Math.min(b.w, b.d) * 0.14;
      out.localBox(toXZ, -colR, -colR, colR, colR, effectiveWallH, effectiveWallH + 1.9, baseGroundY, [0.68, 0.67, 0.64], 11, partSeed);
      continue;
    }

    if (isWell) {
      // Posts supporting the small canopy roof
      const r = Math.min(b.w, b.d) * 0.38;
      const pw = 0.16;
      out.localBox(toXZ, -r - pw, -pw, -r + pw, pw, effectiveWallH, effectiveWallH + 1.4, baseGroundY, [0.42, 0.31, 0.2], 0, partSeed);
      out.localBox(toXZ, r - pw, -pw, r + pw, pw, effectiveWallH, effectiveWallH + 1.4, baseGroundY, [0.42, 0.31, 0.2], 0, partSeed);
      out.topPoly(ringXZ, effectiveWallH, baseGroundY, [0.2, 0.32, 0.4], 6, partSeed);
      addRoundConeRoof(out, bx, bz, b, toXZ, effectiveWallH + 1.35, rise * 0.9, baseGroundY, roofCol, roofMat, partSeed);
      continue;
    }

    // 3. Roofs
    if (b.figure === 'round') {
      if (b.roof === 'dome') {
        const domeH = isYurt ? Math.min(b.w, b.d) * 0.26 : Math.min(b.w, b.d) * 0.48;
        addDomeRoof(out, bx, bz, b, toXZ, effectiveWallH, domeH, baseGroundY, roofCol, roofMat, partSeed);
        // Tall finial on glazed mosque domes & lighthouses
        if (b.cover === 'glaze' || whole.kind === 'lighthouse') {
          const fw = Math.max(0.18, Math.min(b.w, b.d) * 0.04);
          const fh = Math.max(1.2, Math.min(b.w, b.d) * 0.32);
          out.localBox(toXZ, -fw, -fw, fw, fw, effectiveWallH + domeH - 0.1, effectiveWallH + domeH + fh, baseGroundY, [0.85, 0.72, 0.32], 6, partSeed);
        }
      } else if (b.roof === 'flat') {
        addFlatRoof(out, b, toXZ, ringXZ, effectiveWallH, baseGroundY, roofCol, wallCol, fortified(whole), partSeed, dressed);
      } else {
        addRoundConeRoof(out, bx, bz, b, toXZ, effectiveWallH, rise, baseGroundY, roofCol, roofMat, partSeed);
      }
    } else if (b.roof === 'flat') {
      addFlatRoof(out, b, toXZ, ringXZ, effectiveWallH, baseGroundY, roofCol, wallCol, fortified(whole), partSeed, dressed);
    } else {
      addPitchedRoof(out, b, onFig, effectiveWallH, baseGroundY, roofCol, wallCol, roofMat, wallMat, partSeed, fronted ? fronts : null);
    }

    // 4. Landmark architectural touches (windmill sails, church spire, gatehouse arch, crane jib, chimneys)
    if (whole.kind === 'windmill' && pi === 0) {
      addWindmillSails(out, toXZ, b.w / 2, effectiveWallH * 0.78, baseGroundY, partSeed);
    }
    if (whole.kind === 'crane' && pi === 0) {
      // Wooden harbour crane jib boom angled outward from the crane house
      const wood: [number, number, number] = [0.42, 0.3, 0.19];
      out.localBox(toXZ, b.w * 0.2, -0.22, b.w * 1.45, 0.22, effectiveWallH * 0.72, effectiveWallH * 0.72 + 0.42, baseGroundY, wood, 0, partSeed);
    }
    if (pi === 0 && (b.roof === 'gable' || b.roof === 'hip') && b.figure !== 'round' && (!whole.kind || CHIMNEY_KINDS.has(whole.kind)) && partSeed > 0.35) {
      // Brick/stone chimney stack beside the ridge
      const cu = (partSeed - 0.65) * b.w * 0.45;
      const cv = b.d * 0.16;
      const ch = effectiveWallH + rise + 0.9;
      const chCol: [number, number, number] = whole.kind === 'smithy' ? [0.38, 0.34, 0.32] : [0.56, 0.38, 0.3];
      out.localBox(toXZ, cu - 0.38, cv - 0.38, cu + 0.38, cv + 0.38, effectiveWallH, ch, baseGroundY, chCol, 17, partSeed);
    }
    if (whole.kind === 'church' && b.storeys >= 5) {
      // Slender spire rising above the bell tower roof
      const spW = Math.min(b.w, b.d) * 0.22;
      const topY = effectiveWallH + rise;
      const tipY = topY + Math.min(b.w, b.d) * 1.15;
      const spireCol: [number, number, number] = [roofCol[0] * 0.85, roofCol[1] * 0.85, roofCol[2] * 0.88];
      const basePts: [number, number][] = [toXZ(-spW, -spW), toXZ(spW, -spW), toXZ(spW, spW), toXZ(-spW, spW)];
      const tip = toXZ(0, 0);
      for (let i = 0; i < 4; i++) {
        const a = basePts[i];
        const c = basePts[(i + 1) % 4];
        out.tri([a[0], topY - 0.5, a[1]], [tip[0], tipY, tip[1]], [c[0], topY - 0.5, c[1]], baseGroundY, spireCol, roofMat, partSeed);
      }
    }
    // (the part the way goes through: the middle one of a gate of three parts, else the second, or the gate itself)
    if (isGatehouse(whole) && pi === (parts.length > 1 ? 1 : 0) && !passage) {
      // Dark recessed archway portals on front and back faces of the gate passage
      const gw = Math.min(b.w * 0.52, 3.6) / 2;
      const gh = Math.min(effectiveWallH * 0.72, 4.2);
      const hd = b.d / 2 + 0.08;
      const dark: [number, number, number] = [0.09, 0.08, 0.08];
      for (const sign of [-1, 1]) {
        const a = toXZ(sign > 0 ? gw : -gw, sign * hd);
        const c = toXZ(sign > 0 ? -gw : gw, sign * hd);
        out.wallQuad(a[0], a[1], c[0], c[1], 0, gh, baseGroundY, dark, 0, partSeed, 0, 0);
      }
    }
    if (dressed) addHolidayDress(out, whole, parts, pi, toXZ, baseGroundY, (x, z) => scene.heightAt(x, z));
  }
}

/** Cylinder wall quad with smooth horizontal normals. */
function addRoundWallQuad(
  out: StructureBuilder,
  cx: number,
  cz: number,
  a: [number, number],
  b: [number, number],
  y0: number,
  y1: number,
  groundY: number,
  col: [number, number, number],
  mat: number,
  seed: number,
  uStart: number,
  vStart: number,
  uLen?: number,
) {
  const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (segLen < 1e-4 || y1 <= y0) return;
  const uEnd = uStart + (uLen ?? segLen);
  const la = Math.hypot(a[0] - cx, a[1] - cz) || 1;
  const lb = Math.hypot(b[0] - cx, b[1] - cz) || 1;
  const nax = (a[0] - cx) / la, naz = (a[1] - cz) / la;
  const nbx = (b[0] - cx) / lb, nbz = (b[1] - cz) / lb;
  const h = y1 - y0;
  const b0 = out.pushVert(a[0], groundY, a[1], y0, nax, 0, naz, col[0], col[1], col[2], uStart, vStart, mat, seed);
  const t0 = out.pushVert(a[0], groundY, a[1], y1, nax, 0, naz, col[0], col[1], col[2], uStart, vStart + h, mat, seed);
  const t1 = out.pushVert(b[0], groundY, b[1], y1, nbx, 0, nbz, col[0], col[1], col[2], uEnd, vStart + h, mat, seed);
  const b1 = out.pushVert(b[0], groundY, b[1], y0, nbx, 0, nbz, col[0], col[1], col[2], uEnd, vStart, mat, seed);
  out.idx.push(b0, t0, t1, b0, t1, b1);
}

/** Pitched rectangular/skew roof (gable or hip) with overhanging eaves and closed gable triangles. */
function addPitchedRoof(
  out: StructureBuilder,
  b: Building,
  onFig: (u: number, v: number) => [number, number],
  eavesY: number,
  groundY: number,
  roofCol: [number, number, number],
  wallCol: [number, number, number],
  roofMat: number,
  wallMat: number,
  seed: number,
  fronts: FacadeAtlas | null,
) {
  const eavesPad = 0.34;
  const hw = b.w / 2;
  const hd = b.d / 2;
  const sx = (hw + eavesPad) / Math.max(0.5, hw);
  const sz = (hd + eavesPad) / Math.max(0.5, hd);

  const under: [number, number, number] = [roofCol[0] * 0.66, roofCol[1] * 0.64, roofCol[2] * 0.62];
  for (const face of roofFaces(b)) {
    // (the way the face slopes down, on the plan)
    const nl = Math.hypot(face.normal[0], face.normal[1]) || 1;
    const nu = face.normal[0] / nl;
    const nv = face.normal[1] / nl;
    const laid: [number, number, number, boolean][] = [];
    let low = Infinity;
    let far = -Infinity;
    for (const [u, v, zUp] of face.points) {
      // Extend eaves slightly beyond the walls, lowering eave edges by eavesPad * ROOF_PITCH.
      const isEave = zUp < 1e-4;
      const pu = isEave ? u * sx : b.roof === 'gable' ? u * sx : u;
      const pv = isEave ? v * sz : v;
      const py = eavesY + zUp - (isEave ? eavesPad * ROOF_PITCH * 0.65 : 0);
      laid.push([pu, pv, py, isEave]);
      low = Math.min(low, py);
      far = Math.max(far, pu * nu + pv * nv);
    }
    // The covering is laid in metres along the eaves and up the slope from them, so that its courses are level and
    // of their true size (they were laid by a measure that hardly grew up the slope, and drawn out into long stripes).
    const pts3: [number, number, number][] = [];
    const uvs: [number, number][] = [];
    for (const [pu, pv, py] of laid) {
      const [wx, wz] = onFig(pu, pv);
      pts3.push([wx, py, wz]);
      uvs.push([pv * nu - pu * nv, Math.hypot(far - (pu * nu + pv * nv), py - low)]);
    }
    // Reverse fan order (0, i+1, i) so CW-from-above roof face becomes CCW outward-upward!
    for (let i = 1; i + 1 < pts3.length; i++) {
      out.tri(pts3[0], pts3[i + 1], pts3[i], groundY, roofCol, roofMat, seed, [uvs[0], uvs[i + 1], uvs[i]]);
    }
    // (the roof's edge over the wall has a thickness: a board under it, all along the eaves)
    for (let i = 0; i < laid.length; i++) {
      const j = (i + 1) % laid.length;
      if (!laid[i][3] || !laid[j][3]) continue;
      out.wallQuad(pts3[i][0], pts3[i][2], pts3[j][0], pts3[j][2], low - 0.15, low + 0.02, groundY, under, 0, seed);
    }
  }
  // (a cap along the ridge, where the slopes meet)
  const ridgeY = eavesY + (b.roof === 'gable' || b.w > b.d ? hd : hw) * ROOF_PITCH;
  const cap: [number, number, number] = [roofCol[0] * 0.8, roofCol[1] * 0.78, roofCol[2] * 0.76];
  if (b.roof === 'gable') out.localBox(onFig, -hw * sx, -0.15, hw * sx, 0.15, ridgeY - 0.1, ridgeY + 0.09, groundY, cap, 0, seed);
  else if (b.w > b.d + 0.6) out.localBox(onFig, -(hw - hd) - 0.1, -0.15, hw - hd + 0.1, 0.15, ridgeY - 0.1, ridgeY + 0.09, groundY, cap, 0, seed);
  else if (b.d > b.w + 0.6) out.localBox(onFig, -0.15, -(hd - hw) - 0.1, 0.15, hd - hw + 0.1, ridgeY - 0.1, ridgeY + 0.09, groundY, cap, 0, seed);

  // Close the two triangular gable walls at u = -hw and u = +hw.
  if (b.roof === 'gable') {
    const rise = hd * ROOF_PITCH;
    // (a gable has a front of its own: the wall's pattern, run on up into it, had its windows and beams cut by the roof)
    const front = fronts?.gable(2 * hd, rise, wallMat === 10 || wallMat === 14) ?? null;
    const mat = front ? FACADE_MAT : wallMat === 10 || wallMat === 11 || wallMat === 12 || wallMat === 13 ? 0 : wallMat;
    const uvs: [[number, number], [number, number], [number, number]] = front
      ? [[front.x0, front.bottom], [(front.x0 + front.x1) / 2, front.top], [front.x1, front.bottom]]
      : [[0, eavesY], [hd, eavesY + rise], [2 * hd, eavesY]];
    const sheet = front ? front.sheet : seed;
    // West gable (-hw): looking down, wall goes SW (-hw, +hd) -> NW (-hw, -hd), outward normal = -u
    const sw = onFig(-hw, hd);
    const nw = onFig(-hw, -hd);
    const wPeak = onFig(-hw, 0);
    out.tri([sw[0], eavesY, sw[1]], [wPeak[0], eavesY + rise, wPeak[1]], [nw[0], eavesY, nw[1]], groundY, wallCol, mat, sheet, uvs);
    // East gable (+hw): wall goes NE (+hw, -hd) -> SE (+hw, +hd), outward normal = +u
    const ne = onFig(hw, -hd);
    const se = onFig(hw, hd);
    const ePeak = onFig(hw, 0);
    out.tri([ne[0], eavesY, ne[1]], [ePeak[0], eavesY + rise, ePeak[1]], [se[0], eavesY, se[1]], groundY, wallCol, mat, sheet, uvs);
  }
}

/** Flat roof with recessed deck, perimeter parapet, and crenellations on fortified structures. */
function addFlatRoof(
  out: StructureBuilder,
  b: Building,
  toXZ: (u: number, v: number) => [number, number],
  ringXZ: [number, number][],
  eavesY: number,
  groundY: number,
  roofCol: [number, number, number],
  wallCol: [number, number, number],
  crenellated: boolean,
  seed: number,
  snowy = false,
) {
  const parapetH = crenellated ? 0.95 : 0.45;
  const thick = Math.min(0.55, Math.min(b.w, b.d) * 0.18);
  const deckCol: [number, number, number] = [roofCol[0] * 0.88, roofCol[1] * 0.88, roofCol[2] * 0.88];
  const paraCol: [number, number, number] = [wallCol[0] * 0.94, wallCol[1] * 0.94, wallCol[2] * 0.94];

  // Recessed flat deck
  out.topPoly(ringXZ, eavesY + 0.05, groundY, deckCol, 0, seed);

  // Outer parapet wall (solid stone masonry when crenellated, no windows)
  const paraMat = crenellated ? 17 : 0;
  for (let i = 0; i < ringXZ.length; i++) {
    const a = ringXZ[i];
    const c = ringXZ[(i + 1) % ringXZ.length];
    out.wallQuad(a[0], a[1], c[0], c[1], eavesY, eavesY + parapetH, groundY, paraCol, paraMat, seed);
  }
  // Parapet cap & inner lip
  const innerXZ = outline(b, -thick).map(([u, v]) => toXZ(u, v));
  for (let i = 0; i < ringXZ.length; i++) {
    const j = (i + 1) % ringXZ.length;
    const o0 = ringXZ[i], o1 = ringXZ[j];
    const i0 = innerXZ[i], i1 = innerXZ[j];
    const py = eavesY + parapetH;
    // Inner face of parapet (faces inward -> reverse edge order i1 -> i0)
    out.wallQuad(i1[0], i1[1], i0[0], i0[1], eavesY, py, groundY, paraCol, paraMat, seed);
    // Top cap of parapet
    out.topPoly([o0, o1, i1, i0], py, groundY, snowy ? SNOW : paraCol, 0, seed);
  }

  // Crenellations / merlons along fortifications (walls, castles, gatehouses, towers)
  if (crenellated && b.figure !== 'round') {
    const hw = b.w / 2;
    const hd = b.d / 2;
    const merlonH = 0.7;
    const merlonW = 1.0;
    const step = 2.1;
    const y0 = eavesY + parapetH;
    const y1 = y0 + merlonH;
    // Along north & south sides
    for (const sign of [-1, 1]) {
      const v0 = sign > 0 ? hd - thick : -hd;
      const v1 = sign > 0 ? hd : -hd + thick;
      const count = Math.max(1, Math.floor((b.w - 0.6) / step));
      const actualStep = (b.w - 0.6) / count;
      for (let k = 0; k < count; k++) {
        const uMid = -hw + 0.3 + (k + 0.5) * actualStep;
        const mhw = Math.min(merlonW * 0.5, actualStep * 0.28);
        out.localBox(toXZ, uMid - mhw, v0, uMid + mhw, v1, y0, y1, groundY, paraCol, 0, seed);
        if (snowy) out.localBox(toXZ, uMid - mhw - 0.05, v0 - 0.05, uMid + mhw + 0.05, v1 + 0.05, y1, y1 + 0.15, groundY, SNOW, 0, seed);
      }
    }
    // Along west & east sides (only if deep enough, e.g., towers/gatehouses, not thin wall segments)
    if (b.d >= 4.5) {
      for (const sign of [-1, 1]) {
        const u0 = sign > 0 ? hw - thick : -hw;
        const u1 = sign > 0 ? hw : -hw + thick;
        const count = Math.max(1, Math.floor((b.d - 2 * thick) / step));
        const actualStep = (b.d - 2 * thick) / count;
        for (let k = 0; k < count; k++) {
          const vMid = -hd + thick + (k + 0.5) * actualStep;
          const mhv = Math.min(merlonW * 0.5, actualStep * 0.28);
          out.localBox(toXZ, u0, vMid - mhv, u1, vMid + mhv, y0, y1, groundY, paraCol, 0, seed);
          if (snowy) out.localBox(toXZ, u0 - 0.05, vMid - mhv - 0.05, u1 + 0.05, vMid + mhv + 0.05, y1, y1 + 0.15, groundY, SNOW, 0, seed);
        }
      }
    }
  }
}

/** Conical roof on a round building (round towers, windmills, tents, kilns, wells). */
function addRoundConeRoof(
  out: StructureBuilder,
  bx: number,
  bz: number,
  b: Building,
  toXZ: (u: number, v: number) => [number, number],
  eavesY: number,
  rise: number,
  groundY: number,
  roofCol: [number, number, number],
  roofMat: number,
  seed: number,
) {
  const ring = outline(b, 0.32).map(([u, v]) => toXZ(u, v));
  const tipY = eavesY + Math.max(0.8, rise);
  const r = Math.min(b.w, b.d) / 2;
  const slopeLen = Math.hypot(r, rise);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const c = ring[(i + 1) % ring.length];
    // CW-from-above: a -> c; outward-upward CCW triangle is (a, tip, c)
    out.tri([a[0], eavesY - 0.15, a[1]], [bx, tipY, bz], [c[0], eavesY - 0.15, c[1]], groundY, roofCol, roofMat, seed, [
      [i * 0.9, slopeLen],
      [(i + 0.5) * 0.9, 0],
      [(i + 1) * 0.9, slopeLen],
    ]);
  }
}

/** Smooth hemispherical 3D dome roof (mosques, madrasas, domed chapels, yurts, lighthouses). */
function addDomeRoof(
  out: StructureBuilder,
  bx: number,
  bz: number,
  b: Building,
  toXZ: (u: number, v: number) => [number, number],
  baseY: number,
  domeH: number,
  groundY: number,
  roofCol: [number, number, number],
  roofMat: number,
  seed: number,
) {
  const segs = 16;
  const rings = 5;
  const rx = b.w / 2 + 0.12;
  const rz = b.d / 2 + 0.12;
  const start = out.verts.length / STRUCT_STRIDE;

  for (let r = 0; r <= rings; r++) {
    const phi = (r / rings) * (Math.PI / 2); // 0 at base, PI/2 at apex
    const cr = Math.cos(phi);
    const sr = Math.sin(phi);
    const y = baseY + sr * domeH;
    for (let s = 0; s < segs; s++) {
      const th = (s / segs) * Math.PI * 2;
      const u = Math.cos(th) * rx * cr;
      const v = Math.sin(th) * rz * cr;
      const [wx, wz] = toXZ(u, v);
      // Smooth outward surface normal
      let nx = (wx - bx) / Math.max(0.1, rx * rx);
      let nz = (wz - bz) / Math.max(0.1, rz * rz);
      let ny = sr / Math.max(0.1, domeH);
      if (r === rings) {
        nx = 0; ny = 1; nz = 0;
      } else {
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len; ny /= len; nz /= len;
      }
      out.pushVert(wx, groundY, wz, y, nx, ny, nz, roofCol[0], roofCol[1], roofCol[2], s * 0.6, r * 0.6, roofMat, seed);
    }
  }

  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const sn = (s + 1) % segs;
      const a = start + r * segs + s;
      const bIdx = start + r * segs + sn;
      const c = start + (r + 1) * segs + s;
      const d = start + (r + 1) * segs + sn;
      // Ring goes CW-from-above (+th turns East->South); outward CCW is (a, c, d) and (a, d, b)
      out.idx.push(a, c, d, a, d, bIdx);
    }
  }
}

/** Four timber & canvas sails mounted on the face of a windmill. */
function addWindmillSails(
  out: StructureBuilder,
  toXZ: (u: number, v: number) => [number, number],
  radius: number,
  hubY: number,
  groundY: number,
  seed: number,
) {
  const offU = radius + 0.55;
  const sailLen = Math.max(4.5, radius * 1.9);
  const wood: [number, number, number] = [0.42, 0.3, 0.19];
  const cloth: [number, number, number] = [0.87, 0.83, 0.72];

  // Hub axle sticking out along +u
  out.localBox(toXZ, radius - 0.3, -0.35, offU + 0.25, 0.35, hubY - 0.35, hubY + 0.35, groundY, wood, 0, seed);

  const tilt = 0.35 + seed * 0.6;
  for (let k = 0; k < 4; k++) {
    const ang = tilt + (k * Math.PI) / 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    // Sail lies in the (v, y) plane at u = offU.
    const pt = (along: number, across: number): [number, number, number] => {
      const v = ca * along - sa * across;
      const y = hubY + sa * along + ca * across;
      const [wx, wz] = toXZ(offU, v);
      return [wx, y, wz];
    };
    // Main spar (thin front/back faces)
    const p0 = pt(0.2, -0.14), p1 = pt(sailLen, -0.14), p2 = pt(sailLen, 0.14), p3 = pt(0.2, 0.14);
    out.tri(p0, p1, p2, groundY, wood, 0, seed);
    out.tri(p0, p2, p3, groundY, wood, 0, seed);
    out.tri(p0, p2, p1, groundY, wood, 0, seed);
    out.tri(p0, p3, p2, groundY, wood, 0, seed);
    // Canvas lattice vane along one side of the spar
    const c0 = pt(1.1, 0.14), c1 = pt(sailLen - 0.2, 0.14), c2 = pt(sailLen - 0.2, 1.05), c3 = pt(1.1, 1.05);
    out.tri(c0, c1, c2, groundY, cloth, 15, seed);
    out.tri(c0, c2, c3, groundY, cloth, 15, seed);
    out.tri(c0, c2, c1, groundY, cloth, 15, seed);
    out.tri(c0, c3, c2, groundY, cloth, 15, seed);
  }
}

/** Building under construction: hollow walls, open timber rafters, ridge beam, wooden scaffold. */
function addSitePart(
  out: StructureBuilder,
  b: Building,
  toXZ: (u: number, v: number) => [number, number],
  ringXZ: [number, number][],
  groundY: number,
  skirtBottom: number,
  wallH: number,
  tint: number,
  seed: number,
) {
  const newWall: [number, number, number] = [0.76 * tint, 0.7 * tint, 0.6 * tint];
  const timber: [number, number, number] = [0.8 * tint, 0.66 * tint, 0.44 * tint];
  const floor: [number, number, number] = [0.43, 0.38, 0.32];
  const hw = b.w / 2;
  const hd = b.d / 2;
  const thick = Math.min(0.6, Math.min(hw, hd) * 0.25);

  // Outer walls + foundation + inner cavity
  const innerXZ = outline(b, -thick).map(([u, v]) => toXZ(u, v));
  out.topPoly(innerXZ, 0.12, groundY, floor, 0, seed);
  for (let i = 0; i < ringXZ.length; i++) {
    const j = (i + 1) % ringXZ.length;
    const o0 = ringXZ[i], o1 = ringXZ[j];
    const i0 = innerXZ[i], i1 = innerXZ[j];
    out.wallQuad(o0[0], o0[1], o1[0], o1[1], skirtBottom, wallH, groundY, newWall, 16, seed);
    out.wallQuad(i1[0], i1[1], i0[0], i0[1], 0, wallH, groundY, newWall, 16, seed);
    out.topPoly([o0, o1, i1, i0], wallH, groundY, newWall, 0, seed);
  }

  if (b.figure === 'round') return;
  // Bare timber roof trusses and ridge beam
  const rise = hd * ROOF_PITCH * 0.85;
  const raised = 0.55 + 0.4 * seed;
  const u0 = -hw;
  const u1 = -hw + 2 * hw * raised;
  for (let u = u0 + 0.4; u <= u1 - 0.2; u += 1.6) {
    out.localBox(toXZ, u - 0.1, -hd, u + 0.1, hd, wallH, wallH + 0.22, groundY, timber, 0, seed);
    // Rafters rising to ridge
    const aL = toXZ(u, -hd), aR = toXZ(u, hd), peak = toXZ(u, 0);
    const bL = toXZ(u + 0.18, -hd), bR = toXZ(u + 0.18, hd), peakB = toXZ(u + 0.18, 0);
    out.tri([aL[0], wallH, aL[1]], [peak[0], wallH + rise, peak[1]], [bL[0], wallH, bL[1]], groundY, timber, 0, seed);
    out.tri([peak[0], wallH + rise, peak[1]], [peakB[0], wallH + rise, peakB[1]], [bL[0], wallH, bL[1]], groundY, timber, 0, seed);
    out.tri([aR[0], wallH, aR[1]], [bR[0], wallH, bR[1]], [peak[0], wallH + rise, peak[1]], groundY, timber, 0, seed);
    out.tri([peak[0], wallH + rise, peak[1]], [bR[0], wallH, bR[1]], [peakB[0], wallH + rise, peakB[1]], groundY, timber, 0, seed);
  }
  // Ridge beam
  out.localBox(toXZ, u0, -0.14, u1, 0.14, wallH + rise - 0.16, wallH + rise + 0.12, groundY, timber, 0, seed);
  // Wooden scaffold along one side
  const side = seed < 0.5 ? 1 : -1;
  const sv0 = side * (hd + 0.4);
  const sv1 = side * (hd + 1.35);
  out.localBox(toXZ, -hw - 0.3, Math.min(sv0, sv1), hw + 0.3, Math.max(sv0, sv1), wallH * 0.65, wallH * 0.65 + 0.14, groundY, timber, 0, seed);
  for (let u = -hw; u <= hw + 0.01; u += Math.max(2.2, b.w / 4)) {
    out.localBox(toXZ, u - 0.1, sv1 - 0.1, u + 0.1, sv1 + 0.1, skirtBottom * 0.5, wallH + 0.9, groundY, timber, 0, seed);
  }
}

/** Weathered ruin: broken jagged stone wall lengths, overgrown earth, scattered fallen blocks. */
function addRuinPart(
  out: StructureBuilder,
  b: Building,
  toXZ: (u: number, v: number) => [number, number],
  ringXZ: [number, number][],
  groundY: number,
  skirtBottom: number,
  tint: number,
  seed: number,
) {
  const stone: [number, number, number] = [0.58 * tint, 0.56 * tint, 0.52 * tint];
  const grass: [number, number, number] = [0.44, 0.48, 0.34];
  const hw = b.w / 2;
  const hd = b.d / 2;
  const thick = Math.min(0.8, Math.min(hw, hd) * 0.32);

  out.topPoly(ringXZ, 0.08, groundY, grass, 0, seed);

  const chance = (k: number) => hashId(`${b.id}:ruin:${k}`);
  if (b.figure === 'round') {
    const inner = outline(b, -thick).map(([u, v]) => toXZ(u, v));
    for (let i = 0; i < ringXZ.length; i++) {
      if (chance(i) < 0.35) continue;
      const j = (i + 1) % ringXZ.length;
      const h = 1.0 + 2.4 * chance(i + 50);
      const o0 = ringXZ[i], o1 = ringXZ[j];
      const i0 = inner[i], i1 = inner[j];
      out.wallQuad(o0[0], o0[1], o1[0], o1[1], skirtBottom, h, groundY, stone, 16, seed);
      out.wallQuad(i1[0], i1[1], i0[0], i0[1], 0, h, groundY, stone, 16, seed);
      out.topPoly([o0, o1, i1, i0], h, groundY, stone, 0, seed);
    }
    return;
  }

  let k = 0;
  for (const [long, fixed, sign] of [[hw, hd, -1], [hw, hd, 1], [hd, hw, -1], [hd, hw, 1]] as const) {
    const along = k < 2;
    const parts = Math.max(2, Math.round((2 * long) / 3.4));
    for (let i = 0; i < parts; i++, k += 7) {
      const corner = i === 0 || i === parts - 1;
      if (chance(20 + k + i) < (corner ? 0.2 : 0.5)) continue;
      const a0 = -long + (2 * long * i) / parts + (corner ? 0 : 0.4 * chance(40 + k + i));
      const a1 = -long + (2 * long * (i + 1)) / parts - (corner ? 0 : 0.4 * chance(60 + k + i));
      const f0 = sign * fixed;
      const f1 = sign * (fixed - thick);
      const h = (corner ? 1.8 : 0.9) + 2.2 * chance(90 + k + i);
      if (along) out.localBox(toXZ, Math.min(a0, a1), Math.min(f0, f1), Math.max(a0, a1), Math.max(f0, f1), skirtBottom, h, groundY, stone, 16, seed);
      else out.localBox(toXZ, Math.min(f0, f1), Math.min(a0, a1), Math.max(f0, f1), Math.max(a0, a1), skirtBottom, h, groundY, stone, 16, seed);
    }
    k++;
  }

  // Scattered fallen stone blocks inside
  for (let i = 0; i < 4; i++) {
    const u = (chance(120 + i) * 2 - 1) * Math.max(0.4, hw - thick - 0.5);
    const v = (chance(140 + i) * 2 - 1) * Math.max(0.4, hd - thick - 0.5);
    const r = 0.3 + 0.35 * chance(160 + i);
    out.localBox(toXZ, u - r, v - r * 0.8, u + r, v + r * 0.8, 0, r * 1.1, groundY, stone, 16, seed);
  }
}
