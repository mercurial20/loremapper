import type { Building } from '../../model/buildings';
import type { Plot } from '../../model/plots';
import type { PathFeature } from '../../model/types';
import { buildBuildings3D, type BuildingMesh, type StructureMesh } from './buildings3d';
import type { FacadeAtlas } from './facadeAtlas';
import { buildRoadsAndPlots3D } from './roadsAndPlots3d';
import { clearings } from './vegetation3d';
import type { BeyondUnit, Place3DData } from './sceneData';
import { LITTLE_MEMORY } from '../../device';

/*
 * What stands beyond the place: the world's other places, with their buildings, walls and plots,
 * and the roads between them.
 *
 * The place one is in is built whole when its 3D view opens. The rest of the world is not: a map
 * may hold hundreds of places, a town's buildings alone are tens of megabytes of vertices, and a
 * flight sees only what is near it. So the world beyond is kept in units (a place, or the roads
 * of a square of the map: sceneData.ts lists them), and a unit is built when the camera comes
 * near it and let go when it is far and room is wanted.
 *
 * A unit is built by the place's own builders, on the world's ground instead of the place's: its
 * buildings and plots stand where the land of the flight is.
 */

/** How near the camera comes to a unit's edge before it is built, metres. */
export const BEYOND_NEAR_M = 14_000;
/** How much of built units is kept, bytes of vertices and indices; past it the farthest are let go. */
export const BEYOND_ROOM = (LITTLE_MEMORY ? 64 : 160) * 1024 * 1024;
/** How far apart a road's points are laid beyond the place, metres: the world's ground is smooth there. */
const ROAD_STEP_M = 18;

/** A unit built: its buildings, what stands on its plots and roads (fences, bridges, stacks), what is laid on the ground (plots, roads), and where, for all of these, nothing grows (see groundCover.ts). */
export interface BeyondMesh {
  buildings: BuildingMesh;
  structures: StructureMesh;
  draped: StructureMesh;
  taken: (x: number, z: number) => boolean;
  bytes: number;
}

const size = (m: StructureMesh) => m.vertices.byteLength + m.indices.byteLength;

/** The place's scene, but with no edge, on the world's ground, and holding these things alone. */
function worldView(scene: Place3DData, buildings: Building[], plots: Plot[], roads: PathFeature[], roadStepM: number): Place3DData {
  return {
    ...scene,
    halfW: 1e9,
    halfD: 1e9,
    heightAt: scene.worldHeightAt,
    surfaceAt: scene.worldSurfaceAt,
    waterAt: scene.worldWaterAt,
    rivers: [],
    roadStepM,
    buildings,
    plots,
    roads,
  };
}

/** A road being laid in the view, as it will lie: in the place or beyond it, wherever its points are. What is laid on the ground only: its bridges come when it is put on the map. */
export function buildRoadDraft(scene: Place3DData, road: PathFeature): StructureMesh {
  return buildRoadsAndPlots3D(worldView(scene, [], [], [road], 5.5)).draped;
}

/** A unit built on the world's ground. */
export function buildBeyond(scene: Place3DData, unit: BeyondUnit, fronts: FacadeAtlas | null = null): BeyondMesh {
  const view = worldView(scene, unit.buildings, unit.plots, unit.roads, ROAD_STEP_M);
  // (the lights' dress is a third of a walled town's weight again: where memory is short, the towns afar go without)
  if (LITTLE_MEMORY) view.festive = false;
  const buildings = buildBuildings3D(view, fronts);
  const laid = buildRoadsAndPlots3D(view);
  return {
    buildings,
    structures: laid.structures,
    draped: laid.draped,
    taken: clearings(view, laid.roadSegments, 0.6, false),
    bytes: size(buildings) + size(laid.structures) + size(laid.draped),
  };
}

/** How far the camera is from a unit's edge, metres along the ground (none: over it). */
export function beyondGap(unit: BeyondUnit, eyeX: number, eyeZ: number): number {
  return Math.max(0, Math.hypot(unit.x - eyeX, unit.z - eyeZ) - unit.radiusM);
}

/**
 * What to do about the units this frame: the one to build (the nearest not built that is near
 * enough; null: none) and those to let go (built, far, and more is kept than there is room for:
 * the farthest first, never one that is near).
 */
export function tendBeyond(
  units: readonly BeyondUnit[],
  built: ReadonlyMap<string, { bytes: number }>,
  eyeX: number,
  eyeZ: number,
  near = BEYOND_NEAR_M,
  room = BEYOND_ROOM,
): { build: BeyondUnit | null; drop: string[] } {
  let build: BeyondUnit | null = null;
  let gap = Infinity;
  let kept = 0;
  const far: { id: string; gap: number; bytes: number }[] = [];
  for (const u of units) {
    const g = beyondGap(u, eyeX, eyeZ);
    const have = built.get(u.id);
    if (have) {
      kept += have.bytes;
      if (g > near * 1.5) far.push({ id: u.id, gap: g, bytes: have.bytes });
    } else if (g <= near && g < gap) {
      build = u;
      gap = g;
    }
  }
  const drop: string[] = [];
  far.sort((a, b) => b.gap - a.gap);
  for (const f of far) {
    if (kept <= room) break;
    drop.push(f.id);
    kept -= f.bytes;
  }
  return { build, drop };
}
