import { describe, expect, it } from 'vitest';
import { isOpenWater, setLake } from './lakes';
import { riverScene } from './riverFixtures';
import { flatMap } from '../core/planet';
import { TerrainModel } from './TerrainModel';
import { Geo } from '../core/geo';
import { Simplex3 } from '../core/noise3';
import { biomeIndex } from '../core/planet';
import { aridityAt, climateLatAt, EVAPORATION, LAKE_LEAK, simulateSource } from './waterSim';

/** A model whose ground is `f(x, y)` over a 1024-cell square (the sea around it). */
function land(f: (x: number, y: number) => number) {
  const model = new TerrainModel({ ...flatMap(100, 100, 'standard'), seaLevel: 0 });
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) model.height.ensureTile((x / 256) | 0, (y / 256) | 0)[(y % 256) * 256 + (x % 256)] = f(x, y);
  return model;
}

/** Land sloping down to the sea at x < 100, with a bowl 60 m deep around (600, 500). */
const bowl = (x: number, y: number) => {
  if (x < 100) return -50;
  const r = Math.hypot(x - 600, y - 500);
  const plain = (x - 100) * 0.3;
  return r < 60 ? Math.min(plain, plain - 60 * (1 - (r / 60) ** 2) + 0) : plain;
};

const params = (over: Partial<Parameters<typeof simulateSource>[1]> = {}) => ({ at: [900, 500] as [number, number], q: 50, aridity: 600, seepage: 0, carve: 5, ...over });

describe('water from a source', () => {
  it('respects a low dam with cutting off, and drains its pool once a channel opens', () => {
    const model = new TerrainModel({ ...flatMap(128, 128), gridWidth: 128, gridHeight: 128, cellKm: 1 });
    const heights = Float32Array.from({ length: model.W * model.H }, (_, k) => {
      const x = k % model.W, y = Math.floor(k / model.W);
      return x > 110 ? -2 : 100 - 0.2 * x + Math.abs(y - 64) * 3 + (x === 48 ? 1.5 : 0);
    });
    model.height.loadFull(heights);
    const spring = params({ at: [10.5, 64.5], q: 20, aridity: -800, carve: 0 });
    const blocked = simulateSource(model, spring);
    expect(blocked.lakes).toHaveLength(1);
    expect(blocked.lakes[0].level).toBeCloseTo(91.9);
    expect(blocked.lakes[0].kind).toBe('open');
    expect(blocked.end).toBe('sea');
    expect(simulateSource(model, { ...spring, carve: 4 }).lakes).toHaveLength(0);
    heights[64 * model.W + 48] -= 1.5;
    model.height.loadFull(heights);
    expect(simulateSource(model, spring).lakes).toHaveLength(0);
  });

  it('takes an inlet as far as the lake surface drawn over the smoothed ground', () => {
    const { model, at } = riverScene(5);
    const result = simulateSource(model, params({ at, q: 10, aridity: -800 }));
    expect(result.lakes).toHaveLength(1);
    expect(result.lakes[0].kind).toBe('open');
    for (const lake of result.lakes) setLake(model, lake.cells, lake.level);
    expect(isOpenWater(model, ...result.rivers[0].points.at(-1)!)).toBe(true);
  });

  it('runs downhill to the sea', () => {
    const model = land((x) => (x < 100 ? -50 : (x - 100) * 0.3));
    const r = simulateSource(model, params());
    expect(r.end).toBe('sea');
    expect(r.rivers.length).toBe(1);
    const pts = r.rivers[0].points;
    expect(pts[pts.length - 1][0]).toBeLessThan(101);
    for (let i = 1; i < pts.length; i++) expect(model.heightAt(pts[i][0], pts[i][1])).toBeLessThanOrEqual(model.heightAt(pts[i - 1][0], pts[i - 1][1]) + 1e-6);
  });

  it('fills a hollow with plenty of water and goes on from its spill point', () => {
    const model = land(bowl);
    const r = simulateSource(model, params({ q: 200 }));
    expect(r.lakes.length).toBe(1);
    expect(r.lakes[0].kind).toBe('open');
    expect(r.end).toBe('sea');
    expect(r.rivers.length).toBe(2);
    expect(r.rivers[1].fromLake).toBe(true);
    // the river in ends where it meets the water, at the shore; the river out goes on from there
    const cell = ([x, y]: [number, number]) => Math.floor(y) * model.W + Math.floor(x);
    const into = r.rivers[0].points;
    expect(r.lakes[0].cells).toContain(cell(into[into.length - 1]));
    expect(r.lakes[0].cells).not.toContain(cell(into[into.length - 2]));
    expect(cell(r.rivers[1].points[0])).toBe(cell(into[into.length - 1]));
    // the river out carries what the lake did not take
    expect(r.rivers[1].flow[0]).toBeLessThan(200);
    expect(r.rivers[1].flow[0]).toBeGreaterThan(150);
  });

  it('ends in a closed lake as wide as the climate lets it grow', () => {
    const model = land(bowl);
    // (cells here are 49 m: the whole hollow is about 19 km²)
    const aridity = 2000;
    const q = 0.5;
    const r = simulateSource(model, params({ q, aridity }));
    expect(r.end).toBe('closed-lake');
    const lake = r.lakes[0];
    expect(lake.kind).toBe('closed');
    // what the lake loses to the air and into the ground about balances what flows in
    const km2 = lake.cells.length * model.geo.cellAreaKm2(500);
    const loss = km2 * (aridity + LAKE_LEAK) * EVAPORATION;
    const inflow = r.rivers[0].flow[r.rivers[0].flow.length - 1];
    expect(inflow).toBeLessThan(q);
    expect(loss).toBeGreaterThan(inflow * 0.8);
    expect(loss).toBeLessThan(inflow * 1.3);
  });

  it('ends in a lake of a cell or two on a coarse map, where that is hundreds of km²', () => {
    // cells of about 5 km: one cell of water loses some 1.5 m³/s to the air in a dry climate
    const model = new TerrainModel({ ...flatMap(10000, 10000, 'standard'), seaLevel: 0 });
    for (let y = 0; y < 1024; y++)
      for (let x = 0; x < 1024; x++) {
        const plain = x < 100 ? -50 : (x - 100) * 3;
        const r = Math.hypot(x - 600, y - 500);
        model.height.ensureTile((x / 256) | 0, (y / 256) | 0)[(y % 256) * 256 + (x % 256)] = r < 1.2 ? plain - 20 : plain;
      }
    // (close by: a stream this small soaks away into a desert's sands within a few hundred km)
    const r = simulateSource(model, params({ q: 1, aridity: 2000, at: [606, 500] }));
    expect(r.end).toBe('closed-lake');
    expect(r.lakes[0].cells.length).toBeLessThan(6);
  });

  it('makes one lake of two hollows that fill into each other', () => {
    // a trough below the plain with two hollows in it, a saddle between them
    const lerp = (pts: [number, number][], x: number) => {
      for (let i = 1; i < pts.length; i++)
        if (x <= pts[i][0]) return pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * (x - pts[i - 1][0])) / (pts[i][0] - pts[i - 1][0]);
      return pts[pts.length - 1][1];
    };
    const model = land((x, y) => {
      if (x < 100) return -50;
      const plain = (x - 100) * 0.3;
      if (x < 560 || x > 740 || Math.abs(y - 500) >= 40) return plain;
      const floor = lerp([[560, 138], [600, 40], [650, 100], [700, 60], [740, 192]], x);
      return floor + (plain - floor) * ((y - 500) / 40) ** 2;
    });
    const r = simulateSource(model, params({ q: 200 }));
    expect(r.lakes.length).toBe(1);
    expect(r.end).toBe('sea');
    // the lake covers both hollows, up to the trough's rim
    const W = model.W;
    expect(r.lakes[0].cells).toContain(500 * W + 600);
    expect(r.lakes[0].cells).toContain(500 * W + 700);
    expect(r.lakes[0].level).toBeGreaterThan(100);
    // the water runs on unbroken: the river out starts where the river in met the lake
    const end = r.rivers[0].points[r.rivers[0].points.length - 1];
    const start = r.rivers[1].points[0];
    expect(Math.hypot(end[0] - start[0], end[1] - start[1])).toBeLessThan(1.5);
  });

  it('crosses a flat by the shortest way, not back and forth over all of it', () => {
    // a terrace 300 cells wide across the slope, flat but for centimetres of roughness
    const rough = (x: number, y: number) => ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) * 0.05;
    const model = land((x, y) => (x < 100 ? -50 : x > 400 && x < 700 ? 90 + rough(x, y) : (x - 100) * 0.3));
    const r = simulateSource(model, params({ aridity: 0 }));
    expect(r.end).toBe('sea');
    const pts = r.rivers.flatMap((x) => x.points);
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    expect(len).toBeLessThan(1.3 * (900 - 100));
  });

  it('runs down a slope the way it falls, not in steps of 45°', () => {
    // a plane falling to the west-south-west (about 22° off west)
    const model = land((x, y) => (x < 100 ? -50 : (x - 100) * 0.3 + (y - 500) * 0.12));
    const r = simulateSource(model, params());
    const pts = r.rivers[0].points;
    // every stretch of 20 points heads the way the land falls
    for (let i = 20; i < pts.length; i += 20) {
      const a = Math.atan2(pts[i][1] - pts[i - 20][1], pts[i][0] - pts[i - 20][0]);
      expect(Math.abs(a - Math.atan2(-0.12, -0.3))).toBeLessThan(0.12);
    }
  });

  it('crosses a dip shallower than the carving depth without a lake', () => {
    const model = land((x, y) => {
      if (x < 100) return -50;
      const r = Math.hypot(x - 600, y - 500);
      return (x - 100) * 0.3 - (r < 20 ? 3 * (1 - r / 20) : 0);
    });
    const r = simulateSource(model, params({ carve: 10 }));
    expect(r.lakes.length).toBe(0);
    expect(r.end).toBe('sea');
  });

  it('loses a small river in a marsh painted on the map, and lets a great one through', () => {
    const model = land((x) => (x < 100 ? -50 : (x - 100) * 0.3));
    // swamp painted across the river's way (the biome layer is at half the resolution)
    const swamp = biomeIndex('swamp');
    const g = model.biome;
    for (let y = 400; y < 600; y += 2)
      for (let x = 300; x < 700; x += 2) {
        const bx = x / 2;
        const by = y / 2;
        g.ensureTile((bx / g.TS) | 0, (by / g.TS) | 0)[((by % g.TS) * g.TS + (bx % g.TS)) * g.channels + swamp] = 255;
      }
    const marsh = (k: number) => model.biomeAt((k % model.W) + 0.5, Math.floor(k / model.W) + 0.5) === swamp;
    const small = simulateSource(model, params({ q: 0.5, aridity: 600, marsh }));
    expect(small.end).toBe('marsh');
    const big = simulateSource(model, params({ q: 500, aridity: 600, marsh }));
    expect(big.end).toBe('sea');
    // and without the marsh, the small one would have got through
    const plain = simulateSource(land((x) => (x < 100 ? -50 : (x - 100) * 0.3)), params({ q: 0.5, aridity: 600 }));
    expect(plain.end).toBe('sea');
  });

  it('ends in a lake already on the map', () => {
    const model = land(bowl);
    const cells: number[] = [];
    for (let y = 480; y < 520; y++) for (let x = 700; x < 720; x++) cells.push(y * model.W + x);
    setLake(model, cells, 1e4);
    const r = simulateSource(model, params());
    expect(r.end).toBe('lake');
  });

  it('knows the dry belts from the wet tropics', () => {
    expect(aridityAt(25)).toBeGreaterThan(aridityAt(0) * 3);
    expect(aridityAt(-25)).toBe(aridityAt(25));
    expect(aridityAt(45)).toBeLessThan(aridityAt(25));
  });

  it('gives a flat map the climate of its chosen latitude, a band as tall as the map', () => {
    const planet = { ...flatMap(2000, 2000, 'standard'), climateLatDeg: 30 };
    const geo = new Geo(planet);
    expect(climateLatAt(planet, geo, geo.H / 2)).toBeCloseTo(30, 5);
    // 2,000 km is about 18° of latitude: the top is further from the equator
    expect(climateLatAt(planet, geo, 0)).toBeCloseTo(30 + 9, 0);
    expect(climateLatAt({}, geo, geo.H / 2)).toBe(45);
  });

  it('finds a way from anywhere on rough land, with every point of every river in place', () => {
    // hills and hollows of many sizes falling to a sea in the west
    const noise = new Simplex3(7);
    const model = land((x, y) => (x < 100 ? -50 : (x - 100) * 0.08 + 40 * noise.fbm(x, y, 0.5, 1 / 90, 5)));
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 40; i++) {
      const at: [number, number] = [150 + rnd() * 850, 20 + rnd() * 980];
      if (model.heightAt(at[0], at[1]) < 0) continue;
      const r = simulateSource(model, params({ at, q: 1 + rnd() * 500, aridity: -500 + rnd() * 2500 }));
      for (const river of r.rivers) {
        expect(river.points.length).toBe(river.flow.length);
        for (const pt of river.points) expect(Number.isFinite(pt[0]) && Number.isFinite(pt[1])).toBe(true);
      }
      expect(r.end).not.toBe('pit');
    }
  }, 60_000);

  it('lets a small river fade away and a great one go far, sooner in a dry land', () => {
    // a long plain sloping gently to the sea (cells of about 5 km: 900 cells are 4,400 km)
    const model = new TerrainModel({ ...flatMap(10000, 10000, 'standard'), seaLevel: 0 });
    for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) model.height.ensureTile((x / 256) | 0, (y / 256) | 0)[(y % 256) * 256 + (x % 256)] = x < 100 ? -50 : (x - 100) * 3;
    const run = (q: number, aridity: number) => simulateSource(model, params({ q, aridity, at: [1000, 500] }));
    const kmRun = (r: ReturnType<typeof run>) => r.rivers.reduce((s, x) => s + x.points.length, 0) * model.geo.kmPerCellY;
    // a brook fades within a few hundred km in middle latitudes, sooner in a desert
    const brook = run(1, 100);
    expect(brook.end).toBe('dry');
    expect(kmRun(brook)).toBeGreaterThan(150);
    expect(kmRun(brook)).toBeLessThan(900);
    expect(kmRun(run(1, 2000))).toBeLessThan(kmRun(brook));
    // a great river crosses even a desert, arriving weaker (the Nile loses about a third)
    const great = run(3000, 2000);
    expect(great.end).toBe('sea');
    const f = great.rivers[0].flow;
    expect(f[f.length - 1]).toBeLessThan(0.9 * f[0]);
    expect(f[f.length - 1]).toBeGreaterThan(0.3 * f[0]);
  });

  it('fills only a small lake from a small river, even where it rains more than the air takes', () => {
    const model = land(bowl);
    const small = simulateSource(model, params({ q: 0.1, aridity: -800 }));
    expect(small.end).toBe('closed-lake');
    const big = simulateSource(model, params({ q: 200, aridity: -800 }));
    expect(big.lakes[0].kind).toBe('open');
    expect(small.lakes[0].cells.length).toBeLessThan(big.lakes[0].cells.length);
  });

});

