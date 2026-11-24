import { describe, expect, it } from 'vitest';
import { flatMap } from '../core/planet';
import { curveLengths, riverCurve, riverNet, riverShape } from '../model/rivers';
import type { PathFeature, Vec2, WaterSource } from '../model/types';
import { riverDistance, RiverField } from './riverField';
import { buildCatchment, collectRunoff } from './catchment';
import { generate } from './generators/earth/engine/generator';
import { generatedRiverParams, generatedRiverSources, wetFlowDrops } from './riverFixtures';
import { median, riverMetrics } from './riverMetrics';
import { RiverSegments, selfCrossing } from './riverSegments';
import { carvingDepth, runSources, type Water } from './sourceRun';
import { NO_WATER, TerrainModel } from './TerrainModel';
import { isOpenWater, lakeDepthAt } from './lakes';
import { simulateSource } from './waterSim';

const sourceAt = (id: string, at: Vec2): WaterSource => ({ id, at, name: '', q: 1, catchment: true, widthM: null, aridity: -800, made: { lakes: [], end: 'dry' }, locked: false });

function crossings(paths: Record<string, PathFeature>, model: TerrainModel) {
  const index = new RiverSegments<string>(model.geo);
  const errors: string[] = [];
  for (const p of Object.values(paths)) {
    const curve = riverCurve(p.points);
    if (selfCrossing(curve, model.geo)) errors.push(`${p.id} crosses itself`);
    for (let i = 1; i < curve.length; i++) {
      const hit = index.first(curve[i - 1], curve[i]);
      if (hit) errors.push(`${p.id} crosses ${hit.value}`);
    }
    for (let i = 1; i < curve.length; i++) index.add(curve[i - 1], curve[i], p.id);
  }
  return errors;
}

describe('sources on generated terrain', () => {
  it.each([500, 6000] as const)('collects water and winds without crossings on the %i km scene', (km) => {
    const params = generatedRiverParams(km);
    const generated = generate(params);
    const fresh = () => {
      const model = new TerrainModel({ ...flatMap(km, km), gridWidth: params.W, gridHeight: params.H, cellKm: km / params.W });
      model.height.loadFull(generated.height);
      // (and the generated lakes stand in their beds, as on a map made in the app)
      if (generated.lake) model.replaceLayer('lake', generated.lake, NO_WATER);
      return model;
    };
    // (on places found on the generated land: the highest ground, a foothill, a plain)
    const sources = generatedRiverSources(generated.height, params.W, params.H);
    const catchment = buildCatchment(fresh());
    const options = { seed: 11, color: '#4f86ad', catchment };
    const failures: string[] = [];
    for (const [place, at] of Object.entries(sources)) {
      const model = fresh(), source = sourceAt(place, at);
      const route = simulateSource(model, { at, q: 1, aridity: -800, seepage: 0, carve: carvingDepth, runoff: collectRunoff(catchment, -800), seed: 11 });
      expect(wetFlowDrops(model, route.rivers, catchment)).toEqual([]);
      const valleyKm = route.rivers.reduce((len, r) => len + r.points.slice(1).reduce((s, p, i) => s + model.geo.distanceKm(...r.points[i], ...p), 0), 0);
      const result = runSources(model, { paths: {}, sources: {} }, { [place]: source }, [place], [], [], options);
      const main = Object.values(result.after.paths).filter((p) => p.flow);
      const metrics = main.map((p) => ({ id: p.id, ...riverMetrics(p, model.geo, 0.3, ([x, y]) => !isOpenWater(model, x, y)) }));
      const slopes = route.rivers.flatMap((r) => r.points.slice(0, -10).filter((_, i) => i % 5 === 0).map((a, i) => {
        const b = r.points[i * 5 + 10];
        return 100 * Math.max(0, model.heightAt(...a) - model.heightAt(...b)) / Math.max(1e-9, 1000 * model.geo.distanceKm(...a, ...b));
      }));
      console.info(JSON.stringify({ km, place, valleyKm, slopePercent: median(slopes), end: result.after.sources[place].made.end, metrics }));
      failures.push(...crossings(result.after.paths, model));
      const field = new RiverField(model);
      field.sync(result.after.paths);
      const pixel = (5 / 71) / model.geo.kmPerCellY;
      for (const p of Object.values(result.after.paths)) {
        const curve = riverCurve(p.points);
        let drawn = curve;
        if (p.oxbow) {
          const length = curveLengths(curve).at(-1)!, a = curve[0], b = curve.at(-1)!;
          if (length < 8 * 0.3 || Math.hypot(a[0] - b[0], a[1] - b[1]) > length / 2) failures.push(`${place}/${p.id}: fragmented oxbow`);
        }
        if (p.outlet?.kind === 'water') {
          const shape = riverShape(p, result.after.paths, riverNet(result.after.paths), 0.025, true, (x, y) => isOpenWater(model, x, y))!;
          let entered = isOpenWater(model, shape.pts[2 * shape.end], shape.pts[2 * shape.end + 1]);
          for (let i = shape.end + 1; i < shape.hw.length; i++) {
            const wet = isOpenWater(model, shape.pts[2 * i], shape.pts[2 * i + 1]);
            if (entered && !wet) failures.push(`${place}/${p.id}: mouth extension returns to land`);
            entered ||= wet;
          }
          if (shape.hw.length > shape.end + 1 && !entered) failures.push(`${place}/${p.id}: mouth extension never reaches water`);
          // Check the input through its receiving water, not the retained shape.
          // A higher upstream lake must not hide a missing outlet. Beyond the
          // receiving sea/lake a final spline overshoot is deliberately removed.
          const end = curve.at(-1)!, level = lakeDepthAt(model, ...end).level;
          const length = curveLengths(curve), mouthStart = length.at(-1)! - Math.max(3, 3 * p.width);
          const meeting = curve.findIndex(([x, y], i) => i > 0 && length[i] >= mouthStart && !isOpenWater(model, ...curve[i - 1]) && (
            model.heightAt(...end) < model.seaLevel ? model.heightAt(x, y) < model.seaLevel :
            lakeDepthAt(model, x, y).level === level && isOpenWater(model, x, y)));
          if (meeting > 0) drawn = curve.slice(0, meeting + 1);
        }
        // Subpixel edge/cap coverage is antialiased. Catch visible breaks in the whole
        // channel, including abandoned loops, at the scale used in the comparison images.
        const gaps = drawn.filter(([x, y], i) => !isOpenWater(model, x, y) && riverDistance(field.grid, x, y, 0.35 * pixel, pixel) > (i === 0 || i === drawn.length - 1 ? 1 : 0.5) * pixel);
        if (gaps.length) failures.push(`${place}/${p.id}: ${gaps.length} gaps in the drawn channel, first at ${gaps[0]} (${riverDistance(field.grid, ...gaps[0], 0.35 * pixel, pixel) / pixel} px)`);
      }
      for (const m of metrics) {
        // (wherever the places fall on the land, a few on its smoothest slopes)
        if (m.straight > 0.15 * m.checked) failures.push(`${place}: ${m.straight}/${m.checked} straight reaches`);
      }
      const widthRatio = Math.sqrt(metrics.at(-1)!.qMouth / metrics[0].qSource);
      // (a place that falls on a great river's floor starts with that river's water: no doubling to ask of it)
      if (valleyKm > 100 && metrics[0].qSource < 10 && widthRatio < 2) failures.push(`${place}: width ratio ${widthRatio}`);
      const repeat = runSources(fresh(), { paths: {}, sources: {} }, { [place]: source }, [place], [], [], options);
      expect(repeat.after.paths).toEqual(result.after.paths);
    }
    const model = fresh(), [x, y] = sources.plain;
    let water: Water = { paths: {}, sources: {} };
    for (let i = 0; i < 5; i++) {
      const source = sourceAt(`nearby-${i}`, [x + (i - 2) * 4, y - Math.abs(i - 2) * 4]);
      water = runSources(model, water, { ...water.sources, [source.id]: source }, [source.id], [], [], options).after;
    }
    failures.push(...crossings(water.paths, model));
    expect(failures).toEqual([]);
  }, 180_000);
});
