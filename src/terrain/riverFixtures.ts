import { flatMap } from '../core/planet';
import { nearestOnCurve, riverCurve } from '../model/rivers';
import type { PathFeature, Vec2 } from '../model/types';
import type { GenParams } from './generator';
import { TerrainModel } from './TerrainModel';
import { collectRunoff, type Catchment } from './catchment';
import type { SimRiver } from './waterSim';

/** 228 thin rivers with separate water outlets, shared by timing tests and browser profiling. */
export function riverPerformanceScene(lesser = false) {
  const model = new TerrainModel({ ...flatMap(6000, 6000), gridWidth: 2048, gridHeight: 2048, cellKm: 6000 / 2048, oceanFloor: 100 });
  const paths: Record<string, PathFeature> = {};
  for (let i = 0; i < 228; i++) {
    const x = 60 + i % 12 * 160, y = 50 + Math.floor(i / 12) * 100, id = `r${i}`;
    const points: Vec2[] = Array.from({ length: 17 }, (_, k) => [x + k * 7, y + 6 * Math.sin(k * 0.6 + i)]);
    paths[id] = { id, kind: 'river', width: 0.012 + i % 7 * 0.004, physicalWidth: true, lesser, points, color: '#4f86ad', style: 'solid', taper: true, name: '', hidden: false, locked: false, outlet: { kind: 'water' } };
    const end = points.at(-1)!;
    for (let cy = Math.floor(end[1]) - 3; cy <= Math.floor(end[1]) + 3; cy++) for (let cx = Math.floor(end[0]); cx <= Math.floor(end[0]) + 5; cx++) {
      model.height.ensureTile(Math.floor(cx / model.TS), Math.floor(cy / model.TS))[(cy % model.TS) * model.TS + cx % model.TS] = -100;
    }
  }
  return { model, paths };
}

/** Acceptance check in the wet climate (-800 mm/year): runoff exceeds the bed's 2 cm/day loss. */
export function wetFlowDrops(model: TerrainModel, rivers: SimRiver[], catchment: Catchment): Vec2[] {
  const collect = collectRunoff(catchment, -800);
  const drops: Vec2[] = [];
  let gathered = 0;
  for (const river of rivers) for (let i = 0; i < river.points.length; i++) {
    const at = river.points[i];
    const total = collect(Math.floor(at[1]) * model.W + model.geo.wrapX(Math.floor(at[0])));
    const gain = total - gathered;
    gathered = total;
    if (!i) continue; // Lake losses belong between reaches, not to a channel step.
    const before = river.flow[i - 1];
    const bedLoss = 0.02 / 86400 * (4.5 * Math.sqrt(before)) * (model.geo.kmPerCellY * 1000);
    if (gain > bedLoss + 1e-9 && river.flow[i] < before - 1e-9) drops.push(at);
  }
  return drops;
}

/** Sources of the 500 km scene, chosen once on seed 11: mountains, foothills and a plain. */
export const REGION_RIVER_SOURCES: { mountain: Vec2; foothill: Vec2; plain: Vec2 } = { mountain: [984.5, 280.5], foothill: [816.5, 208.5], plain: [960.5, 352.5] };

/**
 * Sources for a generated scene, chosen on the land itself (so the scenes follow the
 * generator): on the highest ground, on a foothill a third as high some way off, and on a low
 * plain well inland. `height`: the generated heights above the sea, row-major, `W` × `H`.
 */
export function generatedRiverSources(height: Float32Array, W: number, H: number): { mountain: Vec2; foothill: Vec2; plain: Vec2 } {
  const edge = 24;
  let top = 0;
  for (let y = edge; y < H - edge; y++) for (let x = edge; x < W - edge; x++) if (height[y * W + x] > height[top]) top = y * W + x;
  const tx = top % W;
  const ty = (top - tx) / W;
  const peak = height[top];
  /** Land all round a cell, `r` cells away. */
  const inland = (x: number, y: number, r: number) => {
    for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) if (height[(y + dy) * W + x + dx] <= 0) return false;
    return true;
  };
  let foothill = top;
  let plain = top;
  let footBest = Infinity;
  let plainBest = -Infinity;
  for (let y = edge; y < H - edge; y += 8)
    for (let x = edge; x < W - edge; x += 8) {
      const v = height[y * W + x];
      if (v <= 0 || !inland(x, y, 16)) continue;
      const far = Math.hypot(x - tx, y - ty);
      // (a foothill: a third of the peak's height, 60 to 400 cells from it, the nearest such)
      if (far >= 60 && far <= 400 && v > 0.22 * peak && v < 0.45 * peak && far < footBest) {
        footBest = far;
        foothill = y * W + x;
      }
      // (a plain: low ground, the farthest inland of it)
      if (v > 40 && v < Math.max(260, 0.12 * peak)) {
        let room = 16;
        while (room < 160 && y - room - 16 >= 0 && y + room + 16 < H && x - room - 16 >= 0 && x + room + 16 < W && inland(x, y, room + 16)) room += 16;
        if (room > plainBest) {
          plainBest = room;
          plain = y * W + x;
        }
      }
    }
  const at = (k: number): Vec2 => [(k % W) + 0.5, Math.floor(k / W) + 0.5];
  return { mountain: at(top), foothill: at(foothill), plain: at(plain) };
}

/** Wide bend and an acute tributary, shared by field tests and the close-up browser check. */
export function wideRiverScene(width = 8, taper = false, radiusWidths = 1.5): Record<string, PathFeature> {
  const radius = width * radiusWidths;
  const points: Vec2[] = Array.from({ length: 17 }, (_, i) => {
    const a = -0.8 * Math.PI + i / 16 * 1.6 * Math.PI;
    return [500 + radius * Math.cos(a), 500 + radius * Math.sin(a)];
  });
  const main: PathFeature = { id: 'main', kind: 'river', points, width, taper, color: '#4f86ad', style: 'solid', name: '', hidden: false, locked: false };
  const curve = riverCurve(points);
  const join = nearestOnCurve(curve, [500 + radius, 500]);
  const [x, y] = join.at;
  const tributary: PathFeature = {
    ...main, id: 'tributary', width: width / 4, taper: false,
    points: [[x + width * 1.8, y - width * 3], [x + width * 0.8, y - width * 1.7], [x + width * 0.35, y - width * 0.7], join.at],
    outlet: { kind: 'path', id: 'main', t: join.t },
  };
  return { main, tributary };
}

/** Shared, deterministic river scenes (RIVERS-SPEC, C1–C6). Slopes are metres per kilometre. */
export function riverScene(scene: 1 | 2 | 3 | 4 | 5 | 6) {
  const cellKm = scene === 2 ? 2 : 0.25;
  const slope = scene === 3 ? 0.1 : 1;
  const W = 400;
  const H = 400;
  const sea = 380;
  const cx = 200.5;
  const cy = 200.5;
  const radius = 24;
  // The deep inland basin must remain above sea level: otherwise its bottom is sea to the
  // terrain renderer and the water simulation, so C5 would never exercise lake overflow.
  const plain = (y: number) => (sea - y) * cellKm * slope + ((scene === 4 || scene === 5) && y < sea ? 100 : 0);
  const heights = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let h = plain(y + 0.5);
    if (scene === 4 || scene === 5) {
      const r = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const depth = scene === 4 ? 8 : 80;
      if (r < radius) h = Math.min(h, plain(cy + radius) - depth * (1 - (r / radius) ** 2));
    } else if (scene === 6) h += 30 * Math.exp(-(((y + 0.5 - cy) / 4) ** 2));
    heights[y * W + x] = h;
  }
  const model = new TerrainModel({ ...flatMap(W * cellKm, H * cellKm), gridWidth: W, gridHeight: H, cellKm, seaLevel: 0 });
  model.height.loadFull(heights);
  return { model, at: [cx, 40.5] as Vec2, slope };
}

/** C7/C8, also used for the three pre-change small-map river baselines. */
export function generatedRiverParams(km: number, cells = km === 6000 ? 2048 : 1024): GenParams {
  return {
    type: 'continents', template: km < 3000 ? 'part' : 'none', realism: 'medium', seed: 11,
    W: cells, H: cells, radiusKm: 6371,
    landFraction: 0.35, mountains: 0.75, ranges: 0.5, roughness: 0.4, warmth: 0, wetness: 0,
    seaLevel: 0, maxElevation: 10000, minElevation: -11000, oceanFloor: -3800,
    region: null, biomes: true, rivers: Math.round(32 * Math.max(1, (km / 3000) ** 2)),
    flat: { spanLonDeg: km / (Math.PI * 6371 / 180), climateLatDeg: 45, climateSpanDeg: Math.min(60, Math.max(2, km / 111.2)), cellKm: km / cells },
  };
}

/** Two sub-cell rivers from a reported confluence, keeping their position within the grid. */
export function thinConfluenceScene(): Record<string, PathFeature> {
  const main: PathFeature = {
    id: 'main', source: 'main-source', kind: 'river', width: 0.004529924159, physicalWidth: true,
    taper: false, color: '#4f86ad', style: 'solid', name: '', hidden: false, locked: false,
    points: [
      [798.824447, 3560.887220], [799.051951, 3560.708058], [799.291201, 3560.558336],
      [799.536828, 3560.409681], [799.777250, 3560.260118], [799.992976, 3560.081123],
      [800.215608, 3559.901420], [800.454002, 3559.731405], [800.715674, 3559.605081],
      [800.998316, 3559.529364], [801.144137, 3559.486717], [801.296897, 3559.465969],
      [801.443581, 3559.411520], [801.594414, 3559.369067], [801.727834, 3559.287363],
      [801.858203, 3559.199371], [801.966251, 3559.085592], [802.080308, 3558.970221],
      [802.163724, 3558.832329], [802.239243, 3558.692264], [802.316381, 3558.559195],
      [802.484988, 3558.318984], [802.692318, 3558.124249], [802.919910, 3557.931535],
      [803.049736, 3557.845544], [803.156151, 3557.731043], [803.269381, 3557.626095],
      [803.432414, 3557.373219], [803.486078, 3557.231468], [803.561094, 3557.092211],
      [803.605921, 3556.942995], [803.701617, 3556.666004], [803.781042, 3556.415994],
      [803.808131, 3556.159873], [803.792071, 3555.912460],
    ],
  };
  const tributary: PathFeature = {
    id: 'tributary', source: 'tributary-source', kind: 'river', width: 0.006157501964, physicalWidth: true,
    taper: false, color: '#4f86ad', style: 'solid', name: '', hidden: false, locked: false,
    points: [
      [805.606512, 3562.880562], [805.569150, 3562.698978], [805.583324, 3562.514815],
      [805.598346, 3562.335881], [805.666441, 3562.179128], [805.690371, 3562.017694],
      [805.696304, 3561.858644], [805.689220, 3561.703665], [805.669884, 3561.553425],
      [805.600769, 3561.269471], [805.501716, 3561.009287], [805.384459, 3560.770378],
      [805.261628, 3560.545188], [805.144149, 3560.323517], [805.037744, 3560.095870],
      [804.942240, 3559.855553], [804.853607, 3559.598939], [804.766421, 3559.325122],
      [804.720832, 3559.182132], [804.670243, 3559.035036], [804.606688, 3558.883097],
      [804.550199, 3558.720368], [804.470305, 3558.569291], [804.410403, 3558.416648],
      [804.349827, 3558.260086], [804.292320, 3558.097797], [804.262920, 3557.930481],
      [804.209173, 3557.767540], [804.153324, 3557.604772], [804.039135, 3557.477094],
      [803.912654, 3557.359989], [803.742677, 3557.314236], [803.563182, 3557.332626],
      [803.468680, 3557.471647], [803.240690, 3557.656597],
    ],
  };
  const join = nearestOnCurve(riverCurve(main.points), tributary.points.at(-1)!);
  tributary.outlet = { kind: 'path', id: main.id, t: join.t };
  return { main, tributary };
}
