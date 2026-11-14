import { flatMap } from '../core/planet';
import { nearestOnCurve, riverCurve } from '../model/rivers';
import type { PathFeature, Vec2 } from '../model/types';
import type { GenParams } from './generator';
import { TerrainModel } from './TerrainModel';

/** C7/C8 sources chosen once on seed 11: mountains, foothills and a plain. */
export const GENERATED_RIVER_SOURCES: Record<500 | 6000, { mountain: Vec2; foothill: Vec2; plain: Vec2 }> = {
  500: { mountain: [984.5, 280.5], foothill: [816.5, 208.5], plain: [960.5, 352.5] },
  6000: { mountain: [328.5, 680.5], foothill: [1400.5, 504.5], plain: [1112.5, 1088.5] },
};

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
  const plain = (y: number) => (sea - y) * cellKm * slope;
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
