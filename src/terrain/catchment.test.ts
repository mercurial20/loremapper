import { describe, expect, it } from 'vitest';
import { buildCatchment, collectRunoff } from './catchment';
import { riverScene } from './riverFixtures';
import { carvingDepth } from './sourceRun';
import { simulateSource } from './waterSim';

describe('water from a source and its catchment', () => {
  it.each([1, 2] as const)('collects land runoff down C%i without changing its relief', (scene) => {
    const { model, at } = riverScene(scene);
    const heights = model.height.toFull((n) => new Float32Array(n));
    const basin = buildCatchment(model);
    expect(model.height.toFull((n) => new Float32Array(n))).toEqual(heights);
    const res = simulateSource(model, { at, q: 1, aridity: -800, seepage: 0, carve: carvingDepth, runoff: collectRunoff(basin, -800) });
    expect(res.end).toBe('sea');
    const flow = res.rivers.flatMap((r) => r.flow);
    expect(flow.at(-1)!).toBeGreaterThan(flow[0]);
    // C2 is over 100 km long: hydraulic width, proportional to sqrt(Q), at least doubles.
    if (scene === 2) expect(Math.sqrt(flow.at(-1)! / flow[0])).toBeGreaterThanOrEqual(2);
  });

  it.each([
    [4, 1, -800, 'sea', 0],
    [4, 100, -800, 'sea', 0],
    [5, 1, -800, 'sea', 1],
    [5, 100, -800, 'sea', 1],
    [5, 1, 2000, 'closed-lake', 1],
  ] as const)('crosses or fills C%i with Q=%i and aridity=%i', (scene, q, aridity, end, lakes) => {
    const { model, at } = riverScene(scene);
    const basin = buildCatchment(model);
    const result = simulateSource(model, { at, q, aridity, seepage: 0, carve: carvingDepth, runoff: collectRunoff(basin, aridity) });
    expect(result.end).toBe(end);
    expect(result.lakes).toHaveLength(lakes);
    if (lakes) expect(result.lakes[0].kind).toBe(end === 'sea' ? 'open' : 'closed');
  });

  it('counts shared upstream land once, and adds independent side valleys', () => {
    const catchment = { start: new Uint32Array([0, 1, 2, 4]), end: new Uint32Array([4, 2, 4, 6]), runoff: new Float32Array([10, 2, 5, 7]), area: new Float32Array(4) };
    const collect = collectRunoff(catchment, null);
    expect(collect(1)).toBe(2);
    expect(collect(2)).toBe(7);
    expect(collect(0)).toBe(10);
    expect(collect(1)).toBe(10);
    expect(collect(3)).toBe(17);
  });

  it('continues from a closed lake without losing water, preserving the upstream course', () => {
    const { model, at } = riverScene(5), basin = buildCatchment(model);
    const params = { at, q: 1, aridity: 2000, seepage: 0, carve: carvingDepth };
    const stopped = simulateSource(model, { ...params, runoff: collectRunoff(basin, 2000) });
    expect(stopped.end).toBe('closed-lake');
    const keepWaterFrom = stopped.rivers.at(-1)!.points.at(-1)!;
    const continued = simulateSource(model, { ...params, runoff: collectRunoff(basin, 2000), keepWaterFrom });
    expect(continued.end).toBe('sea');
    expect(continued.rivers[0].points.slice(0, 20)).toEqual(stopped.rivers[0].points.slice(0, 20));
  });
});
