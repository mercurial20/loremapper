import { describe, expect, it } from 'vitest';
import { flatMap } from '../../core/planet';
import { BUILDING_PACK, PLACE_FORMAT, type Building } from '../../model/buildings';
import type { Plot } from '../../model/plots';
import { emptyDocument, type DetailArea } from '../../model/types';
import { AreaLand } from '../../terrain/areaLand';
import { DRY_LAND, TerrainModel } from '../../terrain/TerrainModel';
import { buildBuildings3D, buildBuildings3DList, raycastBuildings3D, STRUCT_STRIDE } from './buildings3d';
import { Camera3D, computeHorizonDistanceM, computeVisibilityRangeM, SUN_PRESETS } from './camera3d';
import { mat4Invert, mat4LookAt, mat4Multiply, mat4Perspective, shadowMatrix, unproject } from './math3d';
import { buildRoadsAndPlots3D, DRAPED_STRIDE } from './roadsAndPlots3d';
import { extractPlace3D, standingWater } from './sceneData';
import { buildBeyond, tendBeyond } from './beyond';
import { FlightGround } from './flightGround';
import { SURROUND_STRIDE } from './surroundMesh';
import { buildTerrainGeometry, buildWaterGeometry } from './terrainMesh';
import { buildVegetation3D, clearings, PROP_INST_STRIDE, PROP_VERT_STRIDE, type PropKind } from './vegetation3d';
import { COVER_INST_STRIDE, COVER_KINDS, COVER_VERT_STRIDE, coverPrototypes, GroundCover } from './groundCover';
import { BIRD_INST_STRIDE, BIRD_WINGS, Birds } from './birds';

function makeTestPlace() {
  const planet = flatMap(40, 40, 'standard');
  planet.gridWidth = 256;
  planet.gridHeight = 256;
  planet.cellKm = 0.25;
  const world = new TerrainModel(planet);

  // Sculpt a hill sloping down into a coastal sea on the east side and paint forest on the west.
  const h = new Float32Array(world.W * world.H);
  for (let y = 0; y < world.H; y++) {
    for (let x = 0; x < world.W; x++) {
      const dx = (x - 120) / 14;
      const dy = (y - 128) / 14;
      const hill = 90 * Math.exp(-(dx * dx + dy * dy));
      const coast = (138 - x) * 3.5;
      h[y * world.W + x] = coast + hill;
    }
  }
  world.height.loadFull(h);

  // Paint forest biome in the western half of the place.
  const bw = world.biome.W;
  const bh = world.biome.H;
  const bTile = world.biome.ensureTile(0, 0);
  for (let by = 56; by < 72; by++) {
    for (let bx = 56; bx < 66; bx++) {
      if (bx < bw && by < bh) {
        const o = (by * world.biome.TS + bx) * world.biome.channels;
        bTile[o + 1] = 220; // forest
      }
    }
  }

  const area: DetailArea = {
    id: 'area-test',
    name: 'Hillport',
    kind: 'city',
    x: 120,
    y: 120,
    w: 8, // 2 km
    h: 8, // 2 km
    cells: 512,
    createdAt: 1,
  };

  // Sample a wide variety of buildings (gable, hip, flat, dome, round, skew, multi-part, site, ruin)
  const buildings: Record<string, Building> = {
    b1: { id: 'b1', x: 123.5, y: 123.5, ...BUILDING_PACK.find((k) => k.id === 'church')!.shape, kind: 'church' },
    b2: { id: 'b2', x: 124.2, y: 124.0, ...BUILDING_PACK.find((k) => k.id === 'mosque')!.shape, kind: 'mosque' },
    b3: { id: 'b3', x: 123.0, y: 124.5, ...BUILDING_PACK.find((k) => k.id === 'castle')!.shape, kind: 'castle' },
    b4: { id: 'b4', x: 124.5, y: 123.0, ...BUILDING_PACK.find((k) => k.id === 'windmill')!.shape, kind: 'windmill' },
    b5: { id: 'b5', x: 123.8, y: 125.0, w: 9, d: 6, rot: 0.4, storeys: 2, roof: 'gable', cover: 'tile', figure: 'skew' },
    b6: { id: 'b6', x: 124.0, y: 125.3, w: 10, d: 7, rot: 0.2, storeys: 1, roof: 'gable', cover: 'thatch', state: 'site' },
    b7: { id: 'b7', x: 124.3, y: 125.6, w: 11, d: 8, rot: 1.1, storeys: 2, roof: 'hip', cover: 'slate', state: 'ruin' },
    b8: { id: 'b8', x: 123.6, y: 123.9, ...BUILDING_PACK.find((k) => k.id === 'fountain')!.shape, kind: 'fountain' },
    b9: { id: 'b9', x: 123.4, y: 124.1, ...BUILDING_PACK.find((k) => k.id === 'well')!.shape, kind: 'well' },
  };

  const plots: Record<string, Plot> = {
    p1: { id: 'p1', x: 123.2, y: 123.0, w: 80, d: 24, rot: 0.2, use: 'strip', crop: 0 },
    p2: { id: 'p2', x: 123.2, y: 123.3, w: 60, d: 20, rot: 0.2, use: 'strip', crop: 5 },
    p3: { id: 'p3', x: 123.9, y: 123.7, w: 22, d: 18, rot: 0, use: 'orchard' },
    p4: { id: 'p4', x: 124.0, y: 123.5, w: 16, d: 14, rot: 0, use: 'garden' },
    p5: { id: 'p5', x: 127.0, y: 124.0, w: 24, d: 6, rot: 0, use: 'jetty' },
    p6: { id: 'p6', x: 123.7, y: 123.8, w: 26, d: 22, rot: 0, use: 'square' },
  };

  area.content = { format: PLACE_FORMAT, data: { buildings, plots } };

  const doc = emptyDocument();
  doc.areas[area.id] = area;
  doc.paths['riv-1'] = {
    id: 'riv-1',
    kind: 'river',
    points: [[122, 118], [124.8, 122], [125.0, 126], [128, 130]],
    width: 0.12,
    physicalWidth: true,
    color: '#4f86ad',
    style: 'solid',
    taper: false,
    name: 'Hillbrook',
    hidden: false,
    locked: false,
  };
  doc.paths['road-1'] = {
    id: 'road-1',
    kind: 'road',
    points: [[121, 124], [124.8, 124], [126.5, 124]],
    width: 0.05,
    widthM: 6,
    roadClass: 'road',
    surface: 'stone',
    color: '#7a5532',
    style: 'solid',
    taper: false,
    name: 'King’s Way',
    hidden: false,
    locked: false,
  };

  const land = new AreaLand(world, area);
  land.bake(doc.paths);
  land.syncRivers(doc.paths, false);
  land.derive();

  return { world, doc, area, land };
}

describe('3D math & camera', () => {
  it('inverts a view-projection matrix and unprojects cleanly', () => {
    const view = mat4LookAt([0, 80, 150], [0, 0, 0]);
    const proj = mat4Perspective(Math.PI / 4, 1.5, 1, 2000);
    const vp = mat4Multiply(proj, view);
    const inv = mat4Invert(vp);
    expect(inv).not.toBeNull();
    const ident = mat4Multiply(vp, inv!);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        expect(ident[c * 4 + r]).toBeCloseTo(r === c ? 1 : 0, 4);
      }
    }
    const nearP = unproject(inv!, 0, 0, -1);
    const farP = unproject(inv!, 0, 0, 1);
    expect(farP[2]).toBeLessThan(nearP[2]);
    const sm = shadowMatrix([-0.5, 0.7, -0.5], 10, 5, -10, 200, 2048);
    expect(sm.every(Number.isFinite)).toBe(true);
  });

  it('keeps the camera above terrain and raycasts cleanly onto the ground', () => {
    const cam = new Camera3D({ halfW: 500, halfD: 500, minY: 0, maxY: 60, seaY: 0 }, (x, z) => 20 + 0.02 * x - 0.01 * z);
    cam.resize(1200, 800);
    // Tilt down very low over a rising slope: eye must stay above surface + clearance.
    cam.dragRotate(0, -1000);
    for (let i = 0; i < 30; i++) cam.tick(0.05);
    const groundUnderEye = 20 + 0.02 * cam.eye[0] - 0.01 * cam.eye[2];
    expect(cam.eye[1]).toBeGreaterThan(groundUnderEye + 1.5);

    // Center of viewport should raycast close to the orbit target.
    cam.reset(true);
    const hit = cam.raycastTerrain(600, 400, 1200, 800);
    expect(hit).not.toBeNull();
    expect(Math.hypot(hit![0] - cam.tx, hit![2] - cam.tz)).toBeLessThan(5);

    // Walk mode sits cleanly at human eye level above ground and cannot leave the place bounds.
    cam.setMode('walk');
    for (let i = 0; i < 40; i++) cam.tick(0.05);
    const groundAtWalk = 20 + 0.02 * cam.tx - 0.01 * cam.tz;
    expect(cam.eye[1]).toBeGreaterThan(groundAtWalk + 2.0);
    expect(cam.eye[1]).toBeLessThan(groundAtWalk + 3.5);

    // Trying to walk, pan, or focus far outside the place remains strictly inside [-halfW, halfW] x [-halfD, halfD].
    for (let i = 0; i < 120; i++) {
      cam.moveHorizontal(1, 0.5, 0.2, true);
      cam.tick(0.05);
    }
    expect(Math.abs(cam.tx)).toBeLessThanOrEqual(500);
    expect(Math.abs(cam.tz)).toBeLessThanOrEqual(500);
    expect(Math.abs(cam.eye[0])).toBeLessThanOrEqual(500);
    expect(Math.abs(cam.eye[2])).toBeLessThanOrEqual(500);

    cam.setMode('orbit');
    cam.focusOn(9000, -9000);
    for (let i = 0; i < 40; i++) cam.tick(0.05);
    expect(Math.abs(cam.tx)).toBeLessThanOrEqual(500);
    expect(Math.abs(cam.tz)).toBeLessThanOrEqual(500);
  });

  it('computes physically bounded planetary horizon and altitude-dependent human visibility', () => {
    const earthR = 6_371_000;
    const inv2Reff = 1 / (2 * (earthR / 0.87));
    // Standing at 2 m on a beach: refracted sea horizon ≈ 5.4 km.
    const beachHor = computeHorizonDistanceM(2, inv2Reff);
    expect(beachHor).toBeGreaterThan(4500);
    expect(beachHor).toBeLessThan(6500);

    // Standing on a 2500 m mountain: refracted sea horizon ≈ 191 km.
    const peakHor = computeHorizonDistanceM(2500, inv2Reff);
    expect(peakHor).toBeGreaterThan(170_000);
    expect(peakHor).toBeLessThan(210_000);

    // Human atmospheric visibility increases with elevation from boundary-layer air up to alpine ceiling.
    const day = SUN_PRESETS.day;
    const visBeach = computeVisibilityRangeM(2, day, earthR);
    const visHill = computeVisibilityRangeM(1000, day, earthR);
    const visEverest = computeVisibilityRangeM(8848, day, earthR);
    expect(visBeach).toBeGreaterThan(40_000);
    expect(visBeach).toBeLessThan(55_000);
    expect(visHill).toBeGreaterThan(visBeach);
    expect(visEverest).toBeGreaterThan(visHill);
    expect(visEverest).toBeLessThanOrEqual(day.visMaxM);

    // Smaller planet tightens both geometric curvature horizon and visibility cap.
    const moonR = 1_000_000;
    const moonVis = computeVisibilityRangeM(5000, day, moonR);
    expect(moonVis).toBeLessThanOrEqual(day.visMaxM);
  });
});

describe('3D place scene extraction and meshing', () => {
  it('builds valid finite geometry for terrain, water, buildings, roads, plots, bridges, and trees', () => {
    const { world, doc, area, land } = makeTestPlace();
    const scene = extractPlace3D(area, land, world, doc, null, 42.5);

    expect(scene.widthM).toBeCloseTo(2000, 0);
    expect(scene.depthM).toBeCloseTo(2000, 0);
    expect(scene.buildings.length).toBe(9);
    expect(scene.plots.length).toBe(6);
    expect(scene.roads.length).toBe(1);
    expect(scene.rivers.length).toBeGreaterThan(0);

    // Terrain geometry: upward normals (+Y) and finite vertices, segment counts divisible by 4 for 2:1 stitching
    const terrain = buildTerrainGeometry(scene);
    expect((scene.gridW - 1) % 4).toBe(0);
    expect((scene.gridH - 1) % 4).toBe(0);
    expect(terrain.indices.length).toBeGreaterThanOrEqual((scene.gridW - 1) * (scene.gridH - 1) * 6);
    expect(terrain.vertices.every(Number.isFinite)).toBe(true);
    let down = 0;
    for (let i = 4; i < terrain.vertices.length; i += 8) if (!(terrain.vertices[i] > 0)) down++; // ny > 0 (outward up)
    expect(down).toBe(0);

    // Surrounding world terrain & water mesh: watertight Ring 0 match, upward normals, reaches planetary horizon
    const sur = scene.surround;
    const surVertCount = sur.vertices.length / SURROUND_STRIDE;
    expect(surVertCount).toBeGreaterThan(2000);
    expect(sur.indices.length).toBeGreaterThan(6000);
    expect(sur.vertices.every(Number.isFinite)).toBe(true);
    expect(sur.maxRadiusM).toBeGreaterThanOrEqual(60_000);
    for (let i = 0; i < sur.indices.length; i++) {
      expect(sur.indices[i]).toBeLessThan(surVertCount);
    }
    for (let i = 4; i < sur.vertices.length; i += SURROUND_STRIDE) {
      expect(sur.vertices[i]).toBeGreaterThan(0); // ny > 0 (outward up)
    }
    // Ring 0 NW corner vertex (index 0) must exactly match inner terrain NW corner (-halfW, heights[0], -halfD).
    expect(sur.vertices[0]).toBeCloseTo(-scene.halfW, 4);
    expect(sur.vertices[1]).toBeCloseTo(scene.heights[0], 4);
    expect(sur.vertices[2]).toBeCloseTo(-scene.halfD, 4);
    // Surrounding ocean water must be emitted on the eastern coastal sea.
    expect(sur.waterIndices.length).toBeGreaterThan(0);
    expect(sur.waterVertices.every(Number.isFinite)).toBe(true);
    // Outer world height sampler matches real world.drawnHeightAt far outside the place.
    const farX = 6000;
    const farZ = -4000;
    const [fwx, fwy] = scene.toWorldFar(farX, farZ);
    expect(scene.worldHeightAt(farX, farZ) + scene.refY).toBeCloseTo(world.drawnHeightAt(fwx, fwy), 3);

    // Water geometry (sea + river ribbon)
    const water = buildWaterGeometry(scene);
    expect(water.indices.length).toBeGreaterThan(0);
    expect(water.vertices.every(Number.isFinite)).toBe(true);

    // Buildings (multi-part church, mosque dome, castle crenellations, windmill sails, skew, site, ruin, fountain, well)
    const buildings = buildBuildings3D(scene);
    const bVertCount = buildings.vertices.length / STRUCT_STRIDE;
    expect(bVertCount).toBeGreaterThan(200);
    expect(buildings.indices.length).toBeGreaterThan(300);
    expect(buildings.vertices.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < buildings.indices.length; i++) {
      expect(buildings.indices[i]).toBeLessThan(bVertCount);
    }

    // Single-building ghost mesh & true 3D OBB raycast picking against building volume
    const church = scene.buildings.find((b) => b.id === 'b1')!;
    const ghostMesh = buildBuildings3DList(scene, [church]);
    expect(ghostMesh.indices.length).toBeGreaterThan(30);
    expect(ghostMesh.vertices.every(Number.isFinite)).toBe(true);
    const [cx, cz] = scene.worldTo3D(church.x, church.y);
    const baseH = scene.heightAt(cx, cz);
    // Cast a horizontal ray at wall/roof height straight at the church from 60 m south
    const pickHit = raycastBuildings3D(scene, [cx, baseH + 4, cz + 60], [0, 0, -1], 1, scene.inv2Reff);
    expect(pickHit?.building.id).toBe('b1');
    // Excluding the church passes cleanly past it
    const pickSkip = raycastBuildings3D(scene, [cx, baseH + 4, cz + 60], [0, 0, -1], 1, scene.inv2Reff, new Set(['b1']));
    expect(pickSkip?.building.id).not.toBe('b1');

    // Plots, roads, fences, jetties, haystacks, bridges, orchard trees
    const rp = buildRoadsAndPlots3D(scene);
    const dVertCount = rp.draped.vertices.length / DRAPED_STRIDE;
    const sVertCount = rp.structures.vertices.length / STRUCT_STRIDE;
    expect(dVertCount).toBeGreaterThan(40);
    expect(sVertCount).toBeGreaterThan(40); // fences + jetty + haystacks + bridge over river
    expect(rp.draped.vertices.every(Number.isFinite)).toBe(true);
    expect(rp.structures.vertices.every(Number.isFinite)).toBe(true);
    expect(rp.orchardTrees.length).toBeGreaterThan(0);

    // Instanced vegetation & props
    const veg = buildVegetation3D(scene, rp.orchardTrees, rp.roadSegments);
    let totalProps = 0;
    for (const kind of Object.keys(veg.prototypes) as PropKind[]) {
      const proto = veg.prototypes[kind];
      expect(proto.vertices.length % PROP_VERT_STRIDE).toBe(0);
      expect(proto.vertices.every(Number.isFinite)).toBe(true);
      expect(veg.instances[kind].length).toBe(veg.counts[kind] * PROP_INST_STRIDE);
      totalProps += veg.counts[kind];
    }
    expect(totalProps).toBeGreaterThan(rp.orchardTrees.length);

    land.dispose();
  });
});

describe('a flight over the world', () => {
  it('takes off from where the camera is, keeps above the ground and within the world, and lands back over the place', () => {
    const { world, doc, area, land } = makeTestPlace();
    const scene = extractPlace3D(area, land, world, doc, null, 7);
    const cam = new Camera3D(
      { halfW: scene.halfW, halfD: scene.halfD, minY: scene.minY, maxY: scene.maxY, seaY: scene.seaY },
      (x, z) => scene.worldSurfaceAt(x, z),
      scene.inv2Reff,
    );
    cam.flightRect = scene.flightRect;
    const before = [...cam.eye];
    cam.setMode('fly');
    expect(cam.mode).toBe('fly');
    // (the take-off does not move the camera, and it looks down as the orbit did)
    for (let i = 0; i < 3; i++) expect(cam.eye[i]).toBeCloseTo(before[i], 3);
    expect(cam.target[1]).toBeLessThan(cam.eye[1]);

    // Forward and down for a long while: it comes to the ground and stays above it.
    for (let i = 0; i < 600; i++) {
      cam.moveFlight(1, 0, -1, 0.05, true);
      cam.tick(0.05);
      const ground = scene.worldSurfaceAt(cam.eye[0], cam.eye[2]);
      expect(cam.eye[1]).toBeGreaterThanOrEqual(ground + 2.2 - 1e-3);
    }
    // West for a long while, high up: it leaves the place and stops at the world's edge.
    cam.goalYaw = cam.yaw = Math.PI / 2;
    cam.goalFlyPitch = cam.flyPitch = 0;
    for (let i = 0; i < 4000; i++) {
      cam.moveFlight(1, 0, 0.4, 0.05, true);
      cam.tick(0.05);
    }
    expect(cam.eye[0]).toBeLessThan(-scene.halfW * 3);
    expect(cam.eye[0]).toBeGreaterThanOrEqual(scene.flightRect[0] - 1e-3);
    expect(cam.eye[0]).toBeCloseTo(scene.flightRect[0], 0);
    expect(cam.heightAboveGround).toBeGreaterThan(2);
    // (the higher, the faster; faster still with Shift)
    expect(cam.flightSpeed(true)).toBeGreaterThan(cam.flightSpeed(false));

    cam.setMode('orbit');
    expect(cam.mode).toBe('orbit');
    expect(Math.abs(cam.tx)).toBeLessThanOrEqual(scene.halfW);
    expect(Math.abs(cam.tz)).toBeLessThanOrEqual(scene.halfD);
    for (const v of cam.vp) expect(Number.isFinite(v)).toBe(true);
  });

  it('tells the ground at any point: the place\'s own within it, the world\'s beyond, the sea as water', () => {
    const { world, doc, area, land } = makeTestPlace();
    const scene = extractPlace3D(area, land, world, doc, null, 7);
    const out = new Float32Array(7);
    // (within the place: its own ground)
    scene.groundSample(-300, 200, out, 0);
    expect(out[0]).toBeCloseTo(scene.heightAt(-300, 200), 3);
    // (far west of it: the world's hill country, dry)
    scene.groundSample(-9000, 0, out, 0);
    expect(out[0]).toBeCloseTo(scene.worldSurfaceAt(-9000, 0), 3);
    expect(Number.isNaN(out[1])).toBe(true);
    // (far east: the sea, with its level above the bed)
    scene.groundSample(9000, 0, out, 0);
    expect(out[1]).toBeCloseTo(scene.seaY, 3);
    expect(out[0]).toBeLessThan(out[1]);
    for (let f = 2; f < 7; f++) {
      expect(out[f]).toBeGreaterThanOrEqual(0);
      expect(out[f]).toBeLessThanOrEqual(1);
    }
    // (a flat map ends at its edges, and a flight is kept to it)
    expect(scene.worldRect).not.toBeNull();
    expect(scene.flightRect[0]).toBeLessThan(-scene.halfW);
    expect(scene.flightRect[2]).toBeGreaterThan(scene.halfW);

    // The flight's ground made of it is whole and finite, with water over the sea.
    const sheets = new FlightGround(scene.groundSample, Math.max(2, scene.worldCellM / 16), 40_000).settle(0, 0, 800);
    expect(sheets.length).toBeGreaterThan(1);
    let water = 0;
    let broken = 0;
    for (const s of sheets) {
      for (const v of s.vertices) if (!Number.isFinite(v)) broken++;
      water += s.waterIndices.length;
    }
    expect(broken).toBe(0);
    expect(water).toBeGreaterThan(0);
  });

  it('lists what stands beyond the place, and builds it on the world\'s ground as the camera comes near', () => {
    const { world, doc, area, land } = makeTestPlace();
    // (a village in a place of its own nine kilometres to the west, and a road from the town out to it)
    const village: DetailArea = { id: 'area-far', name: 'Westham', kind: 'village', x: 80, y: 120, w: 4, h: 4, cells: 256, createdAt: 2 };
    village.content = {
      format: PLACE_FORMAT,
      data: {
        buildings: {
          f1: { id: 'f1', x: 82, y: 122, w: 9, d: 6, rot: 0.3, storeys: 1, roof: 'gable', cover: 'thatch' },
          f2: { id: 'f2', x: 82.2, y: 122.1, w: 8, d: 5, rot: 1.2, storeys: 2, roof: 'hip', cover: 'tile' },
        },
        plots: { q1: { id: 'q1', x: 82.1, y: 121.8, w: 60, d: 20, rot: 0.2, use: 'strip', crop: 1 } },
      },
    };
    doc.areas[village.id] = village;
    doc.paths['road-far'] = { ...doc.paths['road-1'], id: 'road-far', points: [[82, 122], [100, 123], [121, 124]] };
    const scene = extractPlace3D(area, land, world, doc, null, 7);

    const far = scene.beyond.find((u) => u.id === 'area-far')!;
    expect(far.buildings.map((b) => b.id).sort()).toEqual(['f1', 'f2']);
    expect(far.plots.length).toBe(1);
    expect(far.x).toBeLessThan(-scene.halfW - 8000);
    // (the place's own buildings are in no unit; the road that leaves the place is in one, the road within it in none)
    expect(scene.beyond.some((u) => u.buildings.some((b) => b.id === 'b1'))).toBe(false);
    const roads = scene.beyond.flatMap((u) => u.roads.map((r) => r.id));
    expect(roads).toEqual(['road-far']);

    // Nothing is built while the camera is over the place and the village far; near it, the village is built first.
    const built = new Map<string, { bytes: number }>();
    expect(tendBeyond([far], built, 0, 0, 3000).build).toBeNull();
    expect(tendBeyond(scene.beyond, built, far.x + 500, far.z, 3000).build).toBe(far);
    const mesh = buildBeyond(scene, far);
    expect(mesh.buildings.indices.length).toBeGreaterThan(0);
    expect(mesh.draped.indices.length).toBeGreaterThan(0);
    expect(mesh.bytes).toBeGreaterThan(0);
    // (it stands on the world's ground where the village is, not at the place)
    let broken = 0;
    let astray = 0;
    for (let v = 0; v < mesh.buildings.vertices.length; v += STRUCT_STRIDE) {
      const x = mesh.buildings.vertices[v];
      const y = mesh.buildings.vertices[v + 1];
      const z = mesh.buildings.vertices[v + 2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) broken++;
      if (Math.hypot(x - far.x, z - far.z) > far.radiusM + 50) astray++;
      if (Math.abs(y - scene.worldHeightAt(x, z)) > 12) astray++;
    }
    expect(broken).toBe(0);
    expect(astray).toBe(0);

    // Built, it is kept while near, and let go when far and room is wanted.
    built.set(far.id, { bytes: mesh.bytes });
    expect(tendBeyond([far], built, far.x, far.z, 3000, 0).drop).toEqual([]);
    expect(tendBeyond([far], built, far.x + 60_000, far.z, 3000, 0).drop).toEqual([far.id]);
    expect(tendBeyond([far], built, far.x + 60_000, far.z, 3000).drop).toEqual([]);
  });

  it('brings the land beyond the place to the place\'s own edge: its height and its colour there', () => {
    const { world, doc, area, land } = makeTestPlace();
    const scene = extractPlace3D(area, land, world, doc, null, 7);
    const inside = new Float32Array(7);
    const outside = new Float32Array(7);
    let apart = 0;
    for (let k = -4; k <= 4; k++) {
      const z = (k / 5) * scene.halfD;
      for (const side of [-1, 1]) {
        scene.groundSample(side * scene.halfW, z, inside, 0);
        scene.groundSample(side * (scene.halfW + 0.01), z, outside, 0);
        if (Math.abs(inside[0] - outside[0]) > 0.05) apart++;
        for (let f = 2; f < 7; f++) if (Math.abs(inside[f] - outside[f]) > 0.02) apart++;
      }
    }
    expect(apart).toBe(0);
    // (and the place's ground has a skirt let down about it, so that no sky shows under its edge)
    const terrain = buildTerrainGeometry(scene);
    const own = scene.gridW * scene.gridH;
    const skirt = terrain.vertices.length / 8 - own;
    expect(skirt).toBe(2 * (scene.gridW + scene.gridH));
    let lower = 0;
    for (let e = 0; e < scene.gridW; e++) if (terrain.vertices[(own + e) * 8 + 1] < terrain.vertices[e * 8 + 1] - 1) lower++;
    expect(lower).toBe(scene.gridW);
  });
});

describe('standing water', () => {
  it('stands nowhere the map draws dry lowland: not on the ground that goes under the sea\'s level beside a marked cell', () => {
    const planet = flatMap(8, 8, 'standard');
    planet.gridWidth = 64;
    planet.gridHeight = 64;
    planet.cellKm = 0.25;
    const world = new TerrainModel(planet);
    const sea = world.seaLevel;
    // (a lowland 20 m under the sea's level in the middle of land 12 m over it, each of its cells marked dry; and a bay
    // of the sea itself, as low and not marked, far from it)
    const h = new Float32Array(world.W * world.H).fill(sea + 12);
    const low = (x: number, y: number) => x >= 20 && x < 30 && y >= 20 && y < 30;
    const bay = (x: number, y: number) => x >= 44 && x < 54 && y >= 20 && y < 30;
    for (let y = 0; y < world.H; y++) for (let x = 0; x < world.W; x++) if (low(x, y) || bay(x, y)) h[y * world.W + x] = sea - 20;
    world.height.loadFull(h);
    const marks = new Float32Array(world.W * world.H).fill(world.lake.defaultValue);
    for (let y = 20; y < 30; y++) for (let x = 20; x < 30; x++) marks[y * world.W + x] = DRY_LAND;
    world.lake.loadFull(marks);

    let wetByLowland = 0;
    let under = 0;
    for (let y = 18; y < 32; y += 0.1) {
      for (let x = 18; x < 32; x += 0.1) {
        const at = world.heightAt(x, y);
        if (at >= sea) continue;
        under++;
        if (!Number.isNaN(standingWater(world, x, y, at))) wetByLowland++;
      }
    }
    // (the ground does go under the sea's level on cells that are not marked: that was the water that stood there)
    let underUnmarked = 0;
    for (let y = 18; y < 32; y += 0.1) for (let x = 18; x < 32; x += 0.1) if (world.heightAt(x, y) < sea && !low(Math.floor(x), Math.floor(y))) underUnmarked++;
    expect(underUnmarked).toBeGreaterThan(0);
    expect(under).toBeGreaterThan(5000);
    expect(wetByLowland).toBe(0);
    // (and the sea is the sea still)
    expect(standingWater(world, 49, 25, world.heightAt(49, 25))).toBe(sea);
    expect(Number.isNaN(standingWater(world, 38, 25, world.heightAt(38, 25)))).toBe(true);
  });
});

describe('what lives on the land', () => {
  it('grows grass about the camera: none on water, a road, a plot or under a building, the same when grown again, none from high up', () => {
    const { world, doc, area, land } = makeTestPlace();
    const scene = extractPlace3D(area, land, world, doc, null, 7);
    const rp = buildRoadsAndPlots3D(scene);
    const taken = clearings(scene, rp.roadSegments, 0.6);
    const grow = () => {
      const cover = new GroundCover(scene, taken);
      let turns = 0;
      while (cover.tend(0, 0, 2) && turns < 2000) turns++;
      return { cover, turns };
    };
    const { cover, turns } = grow();
    // (a few squares a turn, so the first frames are not held up)
    expect(turns).toBeGreaterThan(10);
    expect(turns).toBeLessThan(2000);
    let total = 0;
    for (const kind of COVER_KINDS) {
      const data = cover.gather(kind);
      expect(data.length % COVER_INST_STRIDE).toBe(0);
      for (let i = 0; i < data.length; i += COVER_INST_STRIDE) {
        const x = data[i];
        const z = data[i + 2];
        expect(Number.isFinite(data[i + 1])).toBe(true);
        expect(scene.worldWaterAt(x, z)).toBeNull();
        if (Math.abs(x) <= scene.halfW && Math.abs(z) <= scene.halfD) expect(taken(x, z)).toBe(false);
        total++;
      }
    }
    expect(total).toBeGreaterThan(500);
    // (told anew, it stands as it stood until each square's turn comes, and then is the same)
    cover.retake();
    expect(cover.gather('tuft').length).toBeGreaterThan(0);
    const again = grow().cover;
    for (const kind of COVER_KINDS) expect(Array.from(again.gather(kind)).sort()).toEqual(Array.from(cover.gather(kind)).sort());
    // (what stood about the camera is let go when the camera rises out of its reach)
    cover.tend(0, 0, 5000);
    for (const kind of COVER_KINDS) expect(cover.gather(kind).length).toBe(0);
    const shapes = coverPrototypes();
    for (const kind of COVER_KINDS) {
      expect(shapes[kind].vertices.length % COVER_VERT_STRIDE).toBe(0);
      expect(Math.max(...shapes[kind].indices)).toBe(shapes[kind].vertices.length / COVER_VERT_STRIDE - 1);
    }
  });

  it('keeps flocks of birds over the land, each wheeling about its own point wherever the camera is', () => {
    const { world, doc, area, land } = makeTestPlace();
    const scene = extractPlace3D(area, land, world, doc, null, 7);
    const birds = new Birds(scene);
    const n = birds.fly(10, 0, 0, 1);
    expect(n).toBeGreaterThan(0);
    const at = Array.from(birds.instances.slice(0, n * BIRD_INST_STRIDE));
    expect(at.every(Number.isFinite)).toBe(true);
    // (the same birds from another point of view, and moved on a moment later)
    const m = new Birds(scene).fly(10, 300, -200, 1);
    expect(m).toBeGreaterThan(0);
    birds.fly(11, 0, 0, 1);
    const moved = Math.hypot(birds.instances[0] - at[0], birds.instances[2] - at[2]);
    expect(moved).toBeGreaterThan(5);
    expect(moved).toBeLessThan(25);
    expect(Math.max(...BIRD_WINGS.indices)).toBe(BIRD_WINGS.vertices.length / 3 - 1);
  });
});
