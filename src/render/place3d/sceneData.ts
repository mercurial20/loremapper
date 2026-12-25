import { BIOME_CHANNELS } from '../../core/planet';
import { clamp } from '../../core/math';
import { buildingsOf, type Building, type Scale } from '../../model/buildings';
import { plotsOf, type Plot } from '../../model/plots';
import { riverNet, riverShape } from '../../model/rivers';
import { inside } from '../../model/areas';
import type { DetailArea, MapDocument, PathFeature } from '../../model/types';
import type { AreaLand } from '../../terrain/areaLand';
import { sampleWater, type WaterSurface } from '../../terrain/flowGrid';
import { DRY_LAND, isLake, type TerrainModel } from '../../terrain/TerrainModel';
import { riverDistance } from '../../terrain/riverField';
import type { TileGrid } from '../../terrain/TileGrid';
import { isOpenWater } from '../../terrain/lakes';
import { hexToRgb, STYLE_PRESETS, type StylePreset } from '../styles';
import type { GroundSampler } from './flightGround';
import { buildSurroundGeometry, makeLandPalette, sampleLandColor, sampleWorldBiomes, type SurroundGeometry3D } from './surroundMesh';

/*
 * Self-contained snapshot of everything inside a detail place, transformed into
 * a right-handed metric coordinate system (+X east, +Y up, +Z south, origin at
 * the place's middle) ready for 3D meshing.
 */

export interface RiverRibbon3D {
  /** Centerline points in 3D metres [X, Z], and river half-width in metres at each point. */
  pts: [number, number][];
  halfWidths: number[];
}

/** A piece of the world beyond the place: another place with its buildings and plots, or the roads of a square of the map. */
export interface BeyondUnit {
  id: string;
  /** Its middle (metres east and south of the scene's middle) and how far it reaches from it. */
  x: number;
  z: number;
  radiusM: number;
  buildings: Building[];
  plots: Plot[];
  roads: PathFeature[];
}

/** The side of a square of the map whose roads are built together, metres. */
const ROAD_SQUARE_M = 8000;
/** What the id of a unit of roads begins with (a unit of a place has the place's id). */
export const ROAD_UNIT = 'roads:';

/**
 * The roads a scene draws, of the map's visible ones. With the place: those that touch it or come
 * within a little of it. Beyond it: every road that leaves the place or lies outside it, by
 * squares of the map (see BeyondUnit). A road that crosses the place's edge is in both: within, it
 * is drawn with the place; beyond, with its square, cut at the place's edge. `to3D`: a point of
 * the map in the scene's metres; `halfW`, `halfD`: half the place's width and depth.
 */
export function sceneRoads(
  doc: MapDocument,
  to3D: (wx: number, wy: number) => [number, number],
  halfW: number,
  halfD: number,
): { roads: PathFeature[]; squares: BeyondUnit[] } {
  const roads: PathFeature[] = [];
  const squares = new Map<string, BeyondUnit>();
  if (!doc.systemLayers.roads.visible) return { roads, squares: [] };
  const padX = Math.max(halfW * 0.16, 60);
  const padZ = Math.max(halfD * 0.16, 60);
  for (const p of Object.values(doc.paths)) {
    if (p.kind !== 'road' || p.hidden || p.points.length < 2) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [px, py] of p.points) {
      const [x, z] = to3D(px, py);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    if (x1 >= -halfW - padX && x0 <= halfW + padX && z1 >= -halfD - padZ && z0 <= halfD + padZ) roads.push(p);
    if (x0 >= -halfW && x1 <= halfW && z0 >= -halfD && z1 <= halfD) continue;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const key = `${Math.floor(cx / ROAD_SQUARE_M)}:${Math.floor(cz / ROAD_SQUARE_M)}`;
    let unit = squares.get(key);
    if (!unit) {
      unit = { id: `${ROAD_UNIT}${key}`, x: (Math.floor(cx / ROAD_SQUARE_M) + 0.5) * ROAD_SQUARE_M, z: (Math.floor(cz / ROAD_SQUARE_M) + 0.5) * ROAD_SQUARE_M, radiusM: ROAD_SQUARE_M * 0.71, buildings: [], plots: [], roads: [] };
      squares.set(key, unit);
    }
    unit.roads.push(p);
    unit.radiusM = Math.max(unit.radiusM, Math.hypot(Math.max(x1 - unit.x, unit.x - x0), Math.max(z1 - unit.z, unit.z - z0)));
  }
  return { roads, squares: [...squares.values()] };
}

export interface Place3DData {
  area: DetailArea;
  style: StylePreset;
  /** Place dimensions in metres. */
  widthM: number;
  depthM: number;
  halfW: number;
  halfD: number;
  /** Metres per world cell at the place's latitude. */
  scale: Scale;
  /** World-cell center of the place. */
  centerX: number;
  centerY: number;
  /** Reference elevation (metres, datum) subtracted from heights so Y stays near 0. */
  refY: number;
  /** Sea level in local Y (seaLevel - refY). */
  seaY: number;
  /** Terrain heightfield grid dimensions (vertices). */
  gridW: number;
  gridH: number;
  /** Ground elevation (metres relative to refY), gridW * gridH. */
  heights: Float32Array;
  /** Water surface elevation (metres relative to refY) or NaN where dry, gridW * gridH. */
  waterY: Float32Array;
  /** Dry lowland mask (1 where ground < seaLevel is dry land), gridW * gridH. */
  dryMask: Uint8Array;
  /** Biome weights per vertex (gridW * gridH * BIOME_CHANNELS, 0..255). */
  biomes: Uint8Array;
  /** River mask (0..255, higher = inside river channel) for ground coloring/wetness. */
  riverMask: Uint8Array;
  /** Pre-baked terrain albedo texture (RGBA, gridW * gridH * 4) faithful to the map style. */
  albedoTex: Uint8Array;
  /** Min/max heights (relative to refY). */
  minY: number;
  maxY: number;
  /** Exact height on the triangulated terrain mesh at any (X, Z) in metres. */
  heightAt(x: number, z: number): number;
  /** Surface height (max of terrain and water) at any (X, Z) in metres. */
  surfaceAt(x: number, z: number): number;
  /** Water surface height at (X, Z) relative to refY, or null if dry. */
  waterAt(x: number, z: number): number | null;
  /** Dominant biome share (0..1) for biome index at (X, Z). */
  biomeAt(x: number, z: number, biome: number): number;
  /** Convert world map cells (wx, wy) to 3D metres (X, Z). */
  worldTo3D(wx: number, wy: number): [number, number];
  /** Convert 3D metres (X, Z) to world map cells (wx, wy). */
  toWorld(x: number, z: number): [number, number];
  /** Latitude-accurate conversion from 3D metres (X, Z) to world cells across distant surrounding terrain. */
  toWorldFar(x: number, z: number): [number, number];
  /** Ground elevation anywhere (exact fine mesh inside place; exact world B-spline outside). */
  worldHeightAt(x: number, z: number): number;
  /** Water elevation anywhere (inside place or surrounding world sea/lakes), or null if dry. */
  worldWaterAt(x: number, z: number): number | null;
  /** Surface height (max of terrain and water) anywhere inside or around the place. */
  worldSurfaceAt(x: number, z: number): number;
  /** Biome share (0..1) anywhere inside or around the place. */
  worldBiomeAt(x: number, z: number, biome: number): number;
  /** Whether a point (inside or outside the place) is a dry lowland depression below sea level. */
  worldDryAt(x: number, z: number): boolean;
  /** Planet radius in metres (from map planet settings). */
  planetRadiusM: number;
  /** Curvature drop factor 1 / (2 * R_eff) in 1/metres, including standard atmospheric optical refraction. */
  inv2Reff: number;
  /** Maximum horizontal radius (metres) covered by the surrounding world mesh. */
  horizonMaxM: number;
  /** Watertight surrounding world terrain & water mesh extending to the planetary/human horizon. */
  surround: SurroundGeometry3D;
  /** What the ground is at any point, in the place or anywhere in the world: what a flight's ground is made of (see flightGround.ts). */
  groundSample: GroundSampler;
  /** The world's own rectangle in the scene's metres (west, north, east, south) on a flat map, which ends at its edges; null on a globe, which goes round. */
  worldRect: [number, number, number, number] | null;
  /** How far a flight may go: west, north, east, south, metres. */
  flightRect: [number, number, number, number];
  /** What stands beyond the place: the world's other places and the roads between them, each to be built when the camera comes near (see beyond.ts). */
  beyond: BeyondUnit[];
  /** How far apart a road's points are laid on the ground, metres (5.5 in the place; wider beyond it, where the ground is the world's and smooth). */
  roadStepM?: number;
  /** All buildings inside the place (including any nested child areas). */
  buildings: Building[];
  /** The walls are drawn in their holiday dress, all of them (see festive.ts); `buildings` are as the map has them. */
  festive?: boolean;
  /** All plots inside the place (including any nested child areas). */
  plots: Plot[];
  /** Visible roads intersecting the place. */
  roads: PathFeature[];
  /** River ribbons crossing the place and surrounding valley (smooth centerlines & widths in metres). */
  rivers: RiverRibbon3D[];
  /** Seed for deterministic procedural variation. */
  seed: number;
  /** Sea level datum in metres (for HUD elevation readouts). */
  seaLevel: number;
  /** World width in cells (for cover noise compatibility). */
  worldW: number;
  /** World cell size in metres. */
  worldCellM: number;
}

const MAX_SEG = 384;
const MIN_SEG = 96;

/**
 * Extract a complete 3D scene snapshot for `area` from its open `AreaLand` and the map document.
 * For large lattice places, automatically samples from `land.middle` when vertex spacing matches
 * the middle grid so huge 10 km places build in milliseconds without inflating sparse tile memory.
 * `flow`: the water calculated over the place's ground, if there is one (see editor/areaLands.ts):
 * the streams and ponds the map shows in the place stand in 3D at the same levels.
 */
export function extractPlace3D(
  area: DetailArea,
  land: AreaLand,
  world: TerrainModel,
  doc: MapDocument,
  worldRivers: TileGrid<Float32Array> | null,
  seed: number,
  flow: WaterSurface | null = null,
): Place3DData {
  const geo = world.geo;
  const centerX = area.x + area.w / 2;
  const centerY = area.y + area.h / 2;
  const mx = Math.max(1e-6, Math.abs(geo.kmPerCellX(centerY)) * 1000);
  const my = Math.max(1e-6, geo.kmPerCellY * 1000);
  const scale: Scale = { mx, my };
  const widthM = area.w * mx;
  const depthM = area.h * my;
  const halfW = widthM / 2;
  const halfD = depthM / 2;

  const worldTo3D = (wx: number, wy: number): [number, number] => [geo.deltaX(centerX, wx) * mx, (wy - centerY) * my];
  const toWorld = (x: number, z: number): [number, number] => [geo.wrapX(centerX + x / mx), centerY + z / my];
  const toWorldFar = (x: number, z: number): [number, number] => {
    const wy = centerY + z / my;
    if (geo.flat) return [centerX + x / mx, wy];
    const wyC = clamp(wy, 0.5, world.H - 0.5);
    const mxLoc = Math.max(mx * 0.1, Math.abs(geo.kmPerCellX(wyC)) * 1000);
    return [geo.wrapX(centerX + x / mxLoc), wyC];
  };

  // Planetary curvature (with standard terrestrial atmospheric refraction k ≈ 0.13 => R_eff = R / 0.87)
  // and maximum horizon mesh radius (covers up to the alpine human clear-air visibility ceiling).
  const planetRadiusM = Math.max(200, world.planet.radiusKm) * 1000;
  const inv2Reff = 1 / (2 * (planetRadiusM / 0.87));
  const horizonMaxM = Math.min(225_000, Math.max(60_000, planetRadiusM * 0.22));

  // Grid segments are multiples of 4 so concentric surrounding rings decimate 2:1 -> 2:1 with zero T-junctions.
  const longM = Math.max(widthM, depthM, 1);
  const targetStep = Math.max(longM / MAX_SEG, land.cellKm * 1000 * 0.9);
  const segX = clamp(Math.round(widthM / targetStep / 4) * 4, MIN_SEG, MAX_SEG);
  const segZ = clamp(Math.round(depthM / targetStep / 4) * 4, MIN_SEG, MAX_SEG);
  const gridW = segX + 1;
  const gridH = segZ + 1;

  // Use middle level for large lattice places whose sample step is near or coarser than middle cells,
  // while still reading directly from the fine grid on any tile with hand-sculpted relief, lakes, or biomes.
  const stepM = Math.max(widthM / (gridW - 1), depthM / (gridH - 1));
  const useMiddle = !!(land.sparse && land.middle && stepM >= land.middle.cellKm * 1000 * 0.55);
  const srcLand = useMiddle ? land.middle! : land;
  const fineModel = land.model;
  const fineTS = fineModel.TS;
  const maxFineAx = Math.max(0, land.nx - 1e-4);
  const maxFineAy = Math.max(0, land.ny - 1e-4);
  const hasFineWork = useMiddle && land.workTiles().length > 0;
  const seaLevel = world.seaLevel;

  const count = gridW * gridH;
  const rawHeights = new Float32Array(count);
  const rawWater = new Float32Array(count).fill(NaN);
  const dryMask = new Uint8Array(count);
  const biomes = new Uint8Array(count * BIOME_CHANNELS);
  const riverMask = new Uint8Array(count);

  const riverField = land.sparse ? worldRivers : land.rivers.grid;
  const worldCellM = geo.kmPerCellY * 1000;

  let minRaw = Infinity;
  let maxRaw = -Infinity;
  let landCount = 0;

  // Sample heights, lakes, sea, rivers and biomes across the grid.
  const maxAx = Math.max(0, srcLand.nx - 1e-4);
  const maxAy = Math.max(0, srcLand.ny - 1e-4);
  for (let j = 0; j < gridH; j++) {
    const v = j / (gridH - 1);
    const wy = area.y + v * area.h;
    for (let i = 0; i < gridW; i++) {
      const u = i / (gridW - 1);
      const wx = area.x + u * area.w;

      // Pick fine grid whenever this sample falls on a tile with hand-sculpted fine work.
      let sampleLand = srcLand;
      let ax: number;
      let ay: number;
      if (hasFineWork) {
        const [faxRaw, fayRaw] = land.toArea(wx, wy);
        const fax = clamp(faxRaw, 0, maxFineAx);
        const fay = clamp(fayRaw, 0, maxFineAy);
        if (land.holdsWork((fax / fineTS) | 0, (fay / fineTS) | 0)) {
          sampleLand = land;
          ax = fax;
          ay = fay;
        } else {
          const [axRaw, ayRaw] = srcLand.toArea(wx, wy);
          ax = clamp(axRaw, 0, maxAx);
          ay = clamp(ayRaw, 0, maxAy);
        }
      } else {
        const [axRaw, ayRaw] = srcLand.toArea(wx, wy);
        ax = clamp(axRaw, 0, maxAx);
        ay = clamp(ayRaw, 0, maxAy);
      }

      const sm = sampleLand.model;
      const h = sm.heightAt(ax, ay);
      const idx = j * gridW + i;
      rawHeights[idx] = h;
      if (h < minRaw) minRaw = h;
      if (h > maxRaw) maxRaw = h;

      // Lake / dry lowland / sea check
      const level = standingWater(sm, ax, ay, h);
      if (Number.isNaN(level)) {
        if (h < seaLevel) dryMask[idx] = 1;
        landCount++;
      } else {
        rawWater[idx] = level;
      }

      // The place's calculated water: where it stands deeper than the lake or the sea found above, or on ground they leave dry.
      if (flow) {
        const run = sampleWater(flow, u, v, h);
        if (run && (Number.isNaN(rawWater[idx]) || h + run.depth > rawWater[idx])) {
          if (Number.isNaN(rawWater[idx])) landCount--;
          rawWater[idx] = h + run.depth;
          riverMask[idx] = 255;
        }
      }

      // Painted water layer (streams / canals)
      const wp = sm.water.sample(ax / sm.water.scale, ay / sm.water.scale);
      if (wp > 120 && Number.isNaN(rawWater[idx])) {
        rawWater[idx] = h + 0.35;
        riverMask[idx] = Math.max(riverMask[idx], Math.min(255, Math.round(wp)));
      }

      // River field check (for wetting banks and narrow river channels)
      if (riverField) {
        let bankM: number;
        if (land.sparse) {
          bankM = riverDistance(riverField, geo.wrapX(wx), wy) * worldCellM;
        } else {
          bankM = riverDistance(riverField, ax, ay) * (land.cellKm * 1000);
        }
        if (bankM < stepM * 0.9) {
          const wet = clamp(1 - bankM / Math.max(2, stepM * 0.9), 0, 1);
          riverMask[idx] = Math.max(riverMask[idx], Math.round(wet * 255));
        }
      }

      // Biomes
      const bx = ax / sm.biome.scale;
      const by = ay / sm.biome.scale;
      const bo = idx * BIOME_CHANNELS;
      for (let c = 0; c < BIOME_CHANNELS; c++) {
        biomes[bo + c] = Math.round(clamp(sm.biome.sample(bx, by, c), 0, 255));
      }
    }
  }

  // Reference elevation: sea level if the place touches sea, else lowest land or mean.
  const hasSea = minRaw < seaLevel && landCount < count;
  const refY = hasSea ? seaLevel : Number.isFinite(minRaw) ? minRaw : 0;
  const seaY = seaLevel - refY;

  const heights = new Float32Array(count);
  const waterY = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    heights[i] = rawHeights[i] - refY;
    waterY[i] = Number.isNaN(rawWater[i]) ? NaN : rawWater[i] - refY;
  }
  const minY = minRaw - refY;
  const maxY = maxRaw - refY;

  // Build exact triangle-consistent height sampler matching terrainMesh's quad diagonal split.
  const heightAt = (x: number, z: number): number => {
    const gx = clamp(((x + halfW) / widthM) * (gridW - 1), 0, gridW - 1 - 1e-6);
    const gz = clamp(((z + halfD) / depthM) * (gridH - 1), 0, gridH - 1 - 1e-6);
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const o = j * gridW + i;
    const h00 = heights[o];
    const h10 = heights[o + 1];
    const h01 = heights[o + gridW];
    const h11 = heights[o + gridW + 1];
    // Quad split along (0,0)-(1,1) diagonal:
    if (fx >= fz) {
      // Upper-right triangle (0,0)-(1,1)-(1,0)
      return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
    }
    // Lower-left triangle (0,0)-(0,1)-(1,1)
    return h00 + (h01 - h00) * fz + (h11 - h01) * fx;
  };

  const waterAt = (x: number, z: number): number | null => {
    const gx = clamp(((x + halfW) / widthM) * (gridW - 1), 0, gridW - 1);
    const gz = clamp(((z + halfD) / depthM) * (gridH - 1), 0, gridH - 1);
    const i = Math.min(gridW - 2, Math.floor(gx));
    const j = Math.min(gridH - 2, Math.floor(gz));
    const o = j * gridW + i;
    // If any corner of the quad has water and ground is below it, return the water level.
    let wv = NaN;
    for (const k of [o, o + 1, o + gridW, o + gridW + 1]) {
      const v = waterY[k];
      if (!Number.isNaN(v) && (Number.isNaN(wv) || v > wv)) wv = v;
    }
    if (Number.isNaN(wv)) return null;
    const h = heightAt(x, z);
    return h < wv + 0.15 ? wv : null;
  };

  const surfaceAt = (x: number, z: number): number => {
    const h = heightAt(x, z);
    const w = waterAt(x, z);
    return w !== null && w > h ? w : h;
  };

  const biomeAt = (x: number, z: number, biome: number): number => {
    const gx = clamp(((x + halfW) / widthM) * (gridW - 1), 0, gridW - 1 - 1e-6);
    const gz = clamp(((z + halfD) / depthM) * (gridH - 1), 0, gridH - 1 - 1e-6);
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const o = j * gridW + i;
    const a = biomes[o * BIOME_CHANNELS + biome];
    const b = biomes[(o + 1) * BIOME_CHANNELS + biome];
    const c = biomes[(o + gridW) * BIOME_CHANNELS + biome];
    const d = biomes[(o + gridW + 1) * BIOME_CHANNELS + biome];
    return ((a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz) / 255;
  };

  const blendSpan = Math.max(45, Math.min(halfW, halfD) * 0.14);

  const worldHeightAt = (x: number, z: number): number => {
    if (Math.abs(x) <= halfW && Math.abs(z) <= halfD) return heightAt(x, z);
    const [wx, wy] = toWorldFar(x, z);
    let h = world.drawnHeightAt(wx, wy) - refY;
    const cx = clamp(x, -halfW, halfW);
    const cz = clamp(z, -halfD, halfD);
    const dOut = Math.hypot(x - cx, z - cz);
    if (dOut < blendSpan * 4.5) {
      const [ewx, ewy] = toWorldFar(cx, cz);
      const edgeDelta = heightAt(cx, cz) - (world.drawnHeightAt(ewx, ewy) - refY);
      h += edgeDelta * Math.exp(-dOut / blendSpan);
    }
    return h;
  };

  const worldWaterAt = (x: number, z: number): number | null => {
    if (Math.abs(x) <= halfW && Math.abs(z) <= halfD) return waterAt(x, z);
    const [wx, wy] = toWorldFar(x, z);
    const level = standingWater(world, wx, wy, world.drawnHeightAt(wx, wy));
    return Number.isNaN(level) ? null : level - refY;
  };

  const worldSurfaceAt = (x: number, z: number): number => {
    const h = worldHeightAt(x, z);
    const w = worldWaterAt(x, z);
    return w !== null && w > h ? w : h;
  };

  const worldBiomeAt = (x: number, z: number, biome: number): number => {
    if (Math.abs(x) <= halfW && Math.abs(z) <= halfD) return biomeAt(x, z, biome);
    const [wx, wy] = toWorldFar(x, z);
    return clamp(world.biome.sample(wx / world.biome.scale, wy / world.biome.scale, biome) / 255, 0, 1);
  };

  const worldDryAt = (x: number, z: number): boolean => {
    if (Math.abs(x) <= halfW && Math.abs(z) <= halfD) {
      const gx = clamp(Math.round(((x + halfW) / widthM) * (gridW - 1)), 0, gridW - 1);
      const gz = clamp(Math.round(((z + halfD) / depthM) * (gridH - 1)), 0, gridH - 1);
      return dryMask[gz * gridW + gx] === 1;
    }
    const [wx, wy] = toWorldFar(x, z);
    const h = world.drawnHeightAt(wx, wy);
    return h < seaLevel && Number.isNaN(standingWater(world, wx, wy, h));
  };

  // Extract river ribbons crossing the place and extending naturally through nearby valleys.
  const outerRiverPadM = Math.min(12_000, horizonMaxM * 0.16);
  const rivers = extractRivers(area, doc, world, centerX, centerY, mx, my, halfW, halfD, outerRiverPadM);

  // Also subtly depress/mark river channels where a ribbon runs over coarse terrain vertices.
  for (const riv of rivers) {
    for (let s = 1; s < riv.pts.length; s++) {
      const [ax, az] = riv.pts[s - 1];
      const [bx, bz] = riv.pts[s];
      const hw = Math.max(riv.halfWidths[s - 1], riv.halfWidths[s]);
      const pad = hw + stepM * 1.1;
      if (Math.max(ax, bx) < -halfW - pad || Math.min(ax, bx) > halfW + pad || Math.max(az, bz) < -halfD - pad || Math.min(az, bz) > halfD + pad) {
        continue;
      }
      const i0 = Math.max(0, Math.floor(((Math.min(ax, bx) - pad + halfW) / widthM) * (gridW - 1)));
      const i1 = Math.min(gridW - 1, Math.ceil(((Math.max(ax, bx) + pad + halfW) / widthM) * (gridW - 1)));
      const j0 = Math.max(0, Math.floor(((Math.min(az, bz) - pad + halfD) / depthM) * (gridH - 1)));
      const j1 = Math.min(gridH - 1, Math.ceil(((Math.max(az, bz) + pad + halfD) / depthM) * (gridH - 1)));
      const dx = bx - ax;
      const dz = bz - az;
      const len2 = dx * dx + dz * dz || 1;
      for (let j = j0; j <= j1; j++) {
        const pz = (j / (gridH - 1)) * depthM - halfD;
        for (let i = i0; i <= i1; i++) {
          const px = (i / (gridW - 1)) * widthM - halfW;
          const t = clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1);
          const dist = Math.hypot(px - ax - dx * t, pz - az - dz * t);
          const hwt = riv.halfWidths[s - 1] + (riv.halfWidths[s] - riv.halfWidths[s - 1]) * t;
          if (dist < hwt + stepM * 0.7) {
            const w = clamp(1 - (dist - hwt * 0.5) / Math.max(2, hwt * 0.6 + stepM * 0.7), 0, 1);
            const idx = j * gridW + i;
            riverMask[idx] = Math.max(riverMask[idx], Math.round(w * 255));
          }
        }
      }
    }
  }

  // Bake terrain albedo texture faithful to the active StylePreset + biomes.
  const style = STYLE_PRESETS[doc.view.style] ?? STYLE_PRESETS.parchment;
  const biomeVis = doc.systemLayers.biomes.visible ? doc.systemLayers.biomes.opacity : 0;
  const albedoTex = buildTerrainAlbedo(gridW, gridH, rawHeights, rawWater, dryMask, biomes, riverMask, style, world, biomeVis);

  // Build watertight concentric surrounding world terrain & water mesh out to the planetary/human horizon.
  const surround = buildSurroundGeometry({
    gridW,
    gridH,
    widthM,
    depthM,
    halfW,
    halfD,
    heights,
    waterY,
    biomes,
    albedoTex,
    refY,
    seaLevel,
    worldCellM,
    horizonMaxM,
    style,
    biomeVis,
    world,
    worldRivers,
    toWorldFar,
  });

  // What the ground is at any point, for a flight: the place's own inside it; beyond, the world's height, water, rivers and
  // cover, coloured as the rings about the place are, so the two are one land.
  const pal = makeLandPalette(style, world, biomeVis);
  const channelHex = hexToRgb(style.water[Math.min(1, style.water.length - 1)]?.[1] ?? '#4c88b0');
  const channelRgb = [channelHex[0] / 255, channelHex[1] / 255, channelHex[2] / 255];
  const biomeBuf = new Float32Array(BIOME_CHANNELS);
  const rgbBuf: [number, number, number] = [0, 0, 0];
  const riverReachM = Math.max(12, worldCellM * 0.25);
  /** How far out the land takes the colour of the place's edge: a few of its own cells, metres. */
  const edgeTintM = Math.max(20, (widthM / (gridW - 1)) * 2);
  const groundSample: GroundSampler = (x, z, out, at) => {
    if (Math.abs(x) <= halfW && Math.abs(z) <= halfD) {
      const gi = clamp(Math.round(((x + halfW) / widthM) * (gridW - 1)), 0, gridW - 1);
      const gj = clamp(Math.round(((z + halfD) / depthM) * (gridH - 1)), 0, gridH - 1);
      const o = (gj * gridW + gi) * 4;
      const w = waterAt(x, z);
      out[at] = heightAt(x, z);
      out[at + 1] = w === null ? NaN : w;
      out[at + 2] = albedoTex[o] / 255;
      out[at + 3] = albedoTex[o + 1] / 255;
      out[at + 4] = albedoTex[o + 2] / 255;
      out[at + 5] = albedoTex[o + 3] / 255;
      out[at + 6] = biomes[(gj * gridW + gi) * BIOME_CHANNELS + 1] / 255;
      return;
    }
    const [wx, wy] = toWorldFar(x, z);
    const rawH = worldHeightAt(x, z) + refY;
    const rawW = standingWater(world, wx, wy, rawH);
    const isDry = rawH < seaLevel && Number.isNaN(rawW);
    let wet = 0;
    let channel = false;
    const wp = world.water.sample(wx / world.water.scale, wy / world.water.scale);
    if (wp > 120) {
      wet = clamp(wp / 255, 0, 1);
      channel = wp > 180;
    }
    if (worldRivers && Number.isNaN(rawW)) {
      const bankM = riverDistance(worldRivers, wx, wy) * worldCellM;
      if (bankM < riverReachM) {
        wet = Math.max(wet, clamp(1 - bankM / riverReachM, 0, 1));
        if (bankM <= 0) channel = true;
      }
    }
    sampleWorldBiomes(world, wx, wy, biomeBuf);
    const info = sampleLandColor(pal, rawH, rawW, isDry, biomeBuf, 0, wet, rgbBuf);
    const k = channel && Number.isNaN(rawW) ? 0.55 : 0;
    out[at] = rawH - refY;
    out[at + 1] = Number.isNaN(rawW) ? NaN : rawW - refY;
    out[at + 2] = rgbBuf[0] * (1 - k) + channelRgb[0] * k;
    out[at + 3] = rgbBuf[1] * (1 - k) + channelRgb[1] * k;
    out[at + 4] = rgbBuf[2] * (1 - k) + channelRgb[2] * k;
    out[at + 5] = info.snow;
    out[at + 6] = info.forest;
    // Right by the place the land takes the colour of the place's own edge, so that the two meet as one: the place's
    // ground is coloured from its own finer land, and may have been painted. Only a little way out, or a river
    // crossing the edge would be drawn out into a streak.
    const cx = clamp(x, -halfW, halfW);
    const cz = clamp(z, -halfD, halfD);
    const dOut = Math.hypot(x - cx, z - cz);
    if (dOut < edgeTintM * 3) {
      const gi = clamp(Math.round(((cx + halfW) / widthM) * (gridW - 1)), 0, gridW - 1);
      const gj = clamp(Math.round(((cz + halfD) / depthM) * (gridH - 1)), 0, gridH - 1);
      const o = (gj * gridW + gi) * 4;
      const w = Math.exp(-dOut / edgeTintM) * (1 - dOut / (edgeTintM * 3));
      for (let c = 0; c < 4; c++) out[at + 2 + c] += (albedoTex[o + c] / 255 - out[at + 2 + c]) * w;
      out[at + 6] += (biomes[(gj * gridW + gi) * BIOME_CHANNELS + 1] / 255 - out[at + 6]) * w;
    }
  };

  // The world's own rectangle, and how far a flight may go. A flat map ends at its edges; a globe goes round, and a
  // flight over it is kept to half the way round and short of the poles.
  const west = geo.flat ? (0 - centerX) * mx : (-world.W / 2) * mx;
  const east = geo.flat ? (world.W - centerX) * mx : (world.W / 2) * mx;
  const north = (0 - centerY) * my;
  const south = (world.H - centerY) * my;
  const worldRect: [number, number, number, number] | null = geo.flat ? [west, north, east, south] : null;
  const flightRect: [number, number, number, number] = [Math.min(west, -halfW), Math.min(north, -halfD), Math.max(east, halfW), Math.max(south, halfD)];

  // Gather buildings & plots from this place and any child places contained inside it.
  const buildings: Building[] = [];
  const plots: Plot[] = [];
  for (const a of Object.values(doc.areas)) {
    if (a.id !== area.id && !inside(geo, a, area)) continue;
    for (const b of Object.values(buildingsOf(a))) buildings.push(b);
    for (const p of Object.values(plotsOf(a))) plots.push(p);
  }

  // The roads: those of the place, and those that go beyond it.
  const { roads, squares } = sceneRoads(doc, worldTo3D, halfW, halfD);

  // What stands beyond the place: every other place of the world (those within this one are part of it already), and
  // the roads that go beyond it, by squares of the map. A road that crosses the place's edge is in both: within, it is
  // drawn with the place; beyond, with its square, cut at the place's edge.
  const beyond: BeyondUnit[] = [];
  for (const a of Object.values(doc.areas)) {
    if (a.id === area.id || inside(geo, a, area)) continue;
    const theirs = Object.values(buildingsOf(a));
    const lots = Object.values(plotsOf(a));
    if (!theirs.length && !lots.length) continue;
    const [ax, az] = worldTo3D(geo.wrapX(a.x + a.w / 2), a.y + a.h / 2);
    beyond.push({ id: a.id, x: ax, z: az, radiusM: Math.hypot(a.w * mx, a.h * my) / 2, buildings: theirs, plots: lots, roads: [] });
  }
  beyond.push(...squares);

  return {
    beyond,
    area,
    style,
    widthM,
    depthM,
    halfW,
    halfD,
    scale,
    centerX,
    centerY,
    refY,
    seaY,
    gridW,
    gridH,
    heights,
    waterY,
    dryMask,
    biomes,
    riverMask,
    albedoTex,
    minY,
    maxY,
    heightAt,
    surfaceAt,
    waterAt,
    biomeAt,
    worldTo3D,
    toWorld,
    toWorldFar,
    worldHeightAt,
    worldWaterAt,
    worldSurfaceAt,
    worldBiomeAt,
    worldDryAt,
    planetRadiusM,
    inv2Reff,
    horizonMaxM,
    surround,
    groundSample,
    worldRect,
    flightRect,
    buildings,
    plots,
    roads,
    rivers,
    seed,
    seaLevel,
    worldW: world.W,
    worldCellM,
  };
}

/** The weights of the cubic B-spline for the four cells about a point that lies `t` of the way from the second's middle to the third's. */
function bspline(t: number): [number, number, number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  return [(1 - 3 * t + 3 * t2 - t3) / 6, (4 - 6 * t2 + 3 * t3) / 6, (1 + 3 * t + 3 * t2 - 3 * t3) / 6, t3 / 6];
}

/**
 * Whether a point is dry lowland as the map draws it (render/shaders.ts, "dry land under the sea's level"): the cells'
 * marks of dry land (DRY_LAND) blended between their middles as the ground is, and the point dry where the blend is
 * over a little. So dry land reaches a cell and a half past the marked cells, as it must: only a cell whose own height
 * is under the sea's level is marked, and the ground, smooth between the cells, goes under that level before the next
 * cell's middle, on ground of a cell that is not marked.
 */
function dryLowland(m: TerrainModel, x: number, y: number): boolean {
  const ix = Math.floor(x - 0.5);
  const iy = Math.floor(y - 0.5);
  const wx = bspline(x - 0.5 - ix);
  const wy = bspline(y - 0.5 - iy);
  let dry = 0;
  for (let j = 0; j < 4; j++) {
    const cy = clamp(iy + j - 1, 0, m.H - 1);
    for (let i = 0; i < 4; i++) {
      if (m.lake.get(clamp(ix + i - 1, 0, m.W - 1), cy) === DRY_LAND) dry += wx[i] * wy[j];
    }
  }
  // (the map's own measure: its smoothstep from 0.003 to 0.05 is a half here)
  return dry >= 0.0265;
}

/**
 * The level of the water that stands over a point of a land, whose ground is at `h` there: a lake's or the sea's, or
 * NaN where the ground is dry. A lake's water is told by its cells, and the sea is where the ground is under the sea's
 * level and the map does not draw dry lowland (see dryLowland: the map's own rule, so that no water stands in the 3D
 * view where the map has none). The shore is the ground's: a lake's cell whose ground is over the lake's level is its
 * dry shore, not sea (it stood as a block of sea high over the lowland about the lake), and a lake's water goes on
 * into the cell beside it as far as the ground there is under its level, so that the shore is a line of the ground and
 * not the cells' own squares.
 */
export function standingWater(m: TerrainModel, x: number, y: number, h: number): number {
  const ix = clamp(Math.floor(x), 0, m.W - 1);
  const iy = clamp(Math.floor(y), 0, m.H - 1);
  const lv = m.lake.get(ix, iy);
  if (isLake(lv)) return h < lv + 0.05 ? lv : NaN;
  // (the cells this point is nearest to: across the nearer side each way, and across that corner)
  const nx = clamp(x - ix < 0.5 ? ix - 1 : ix + 1, 0, m.W - 1);
  const ny = clamp(y - iy < 0.5 ? iy - 1 : iy + 1, 0, m.H - 1);
  let level = NaN;
  for (const v of [m.lake.get(nx, iy), m.lake.get(ix, ny), m.lake.get(nx, ny)]) {
    if (isLake(v) && h < v + 0.05 && !(level >= v)) level = v;
  }
  if (!Number.isNaN(level)) return level;
  return h < m.seaLevel && lv !== DRY_LAND && !dryLowland(m, x, y) ? m.seaLevel : NaN;
}

function buildTerrainAlbedo(
  gridW: number,
  gridH: number,
  rawHeights: Float32Array,
  rawWater: Float32Array,
  dryMask: Uint8Array,
  biomes: Uint8Array,
  riverMask: Uint8Array,
  style: StylePreset,
  world: TerrainModel,
  biomeVis: number,
): Uint8Array {
  const out = new Uint8Array(gridW * gridH * 4);
  const pal = makeLandPalette(style, world, biomeVis);
  const rgb: [number, number, number] = [0, 0, 0];

  for (let i = 0; i < gridW * gridH; i++) {
    const info = sampleLandColor(
      pal,
      rawHeights[i],
      rawWater[i],
      dryMask[i] === 1,
      biomes,
      i * BIOME_CHANNELS,
      riverMask[i] / 255,
      rgb,
    );
    const o = i * 4;
    out[o] = Math.round(clamp(rgb[0], 0, 1) * 255);
    out[o + 1] = Math.round(clamp(rgb[1], 0, 1) * 255);
    out[o + 2] = Math.round(clamp(rgb[2], 0, 1) * 255);
    // Pack snow (0..1) into alpha for crisp alpine/non-rock shading, dampness into slight tint already.
    out[o + 3] = Math.round(clamp(Math.max(info.snow, info.wet * 0.01), 0, 1) * 255);
  }
  return out;
}

/** Extract smooth 3D river centerlines & half-widths inside the place and surrounding valley from the world's rivers. */
function extractRivers(
  area: DetailArea,
  doc: MapDocument,
  world: TerrainModel,
  centerX: number,
  centerY: number,
  mx: number,
  my: number,
  halfW: number,
  halfD: number,
  outerPadM: number,
): RiverRibbon3D[] {
  if (!doc.systemLayers.paths.visible) return [];
  const geo = world.geo;
  const padX = outerPadM / mx;
  const padY = outerPadM / my;
  const near: Record<string, PathFeature> = {};
  const touching: PathFeature[] = [];
  const keep = (p: PathFeature) => {
    if (near[p.id]) return;
    near[p.id] = p;
    if (p.outlet?.kind === 'path' && doc.paths[p.outlet.id]) keep(doc.paths[p.outlet.id]);
  };
  for (const p of Object.values(doc.paths)) {
    if (p.kind !== 'river' || p.hidden || p.points.length < 2) continue;
    const mX = p.width * 2 + 1 + padX;
    const mY = p.width * 2 + 1 + padY;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of p.points) {
      const dx = geo.deltaX(area.x, x);
      x0 = Math.min(x0, dx); x1 = Math.max(x1, dx);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (x1 < -mX || x0 > area.w + mX || y1 < area.y - mY || y0 > area.y + area.h + mY) continue;
    touching.push(p);
    keep(p);
  }
  if (!touching.length) return [];

  const net = riverNet(near);
  const wet = (x: number, y: number) => isOpenWater(world, x, y);
  const out: RiverRibbon3D[] = [];
  const stepCells = Math.max(0.02, Math.min(0.08, 6 / mx));

  for (const p of touching) {
    const shape = riverShape(p, near, net, stepCells, p.outlet?.kind === 'water', wet);
    if (!shape) continue;
    const n = shape.hw.length;
    let maxHw = 0;
    for (let i = 0; i < n; i++) maxHw = Math.max(maxHw, shape.hw[i]);
    const marginX = maxHw + stepCells * 2 + padX;
    const marginY = maxHw + stepCells * 2 + padY;
    let run: number[] = [];
    const runs: number[][] = [];
    for (let i = 0; i < n; i++) {
      const dx = geo.deltaX(area.x, shape.pts[i * 2]);
      const y = shape.pts[i * 2 + 1];
      if (dx >= -marginX && dx <= area.w + marginX && y >= area.y - marginY && y <= area.y + area.h + marginY) {
        run.push(i);
      } else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);

    for (const idx of runs) {
      const first = Math.max(0, idx[0] - 1);
      const last = Math.min(n - 1, idx[idx.length - 1] + 1);
      const pts: [number, number][] = [];
      const halfWidths: number[] = [];
      for (let i = first; i <= last; i++) {
        const rwx = shape.pts[i * 2];
        const rwy = shape.pts[i * 2 + 1];
        const mxAt = geo.flat ? mx : Math.max(mx * 0.1, Math.abs(geo.kmPerCellX(clamp(rwy, 0.5, world.H - 0.5))) * 1000);
        const x3 = geo.deltaX(centerX, rwx) * mxAt;
        const z3 = (rwy - centerY) * my;
        const hwM = Math.max(1.2, shape.hw[i] * mxAt);
        if (pts.length && i !== last) {
          const prev = pts[pts.length - 1];
          const outDist = Math.max(0, Math.abs(x3) - halfW, Math.abs(z3) - halfD);
          const minSeg = outDist > 0 ? clamp(outDist * 0.035, 6, 85) : Math.min(4, hwM * 0.5);
          if (Math.hypot(x3 - prev[0], z3 - prev[1]) < minSeg) continue;
        }
        pts.push([x3, z3]);
        halfWidths.push(hwM);
      }
      if (pts.length >= 2) out.push({ pts, halfWidths });
    }
  }
  return out;
}
