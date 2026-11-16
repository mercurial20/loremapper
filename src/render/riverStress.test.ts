import { describe, expect, it } from 'vitest';
import { flatMap } from '../core/planet';
import { nearestOnCurve, riverCurve, riverNet, riverShape } from '../model/rivers';
import type { PathFeature, Vec2 } from '../model/types';
import { TerrainModel } from '../terrain/TerrainModel';
import { thinConfluenceScene, wideRiverScene } from '../terrain/riverFixtures';
import { registerPreparedRivers, riverDistance, RiverField } from './riverField';

/*
 * The rivers as drawn against their true shapes (each the union of discs along its centre line),
 * over random networks: winding rivers of any width, tributaries joining at any angle, close up.
 * Water where there is none, or land in a river, beyond a thin band at the banks, is a fault.
 */

const river = (id: string, points: Vec2[], width: number, outlet?: PathFeature['outlet']): PathFeature => ({
  id,
  kind: 'river',
  points,
  width,
  color: '#4f86ad',
  style: 'solid',
  taper: false,
  name: '',
  hidden: false,
  locked: false,
  ...(outlet ? { outlet } : {}),
});

export function land() {
  const model = new TerrainModel({ ...flatMap(100, 100, 'standard'), seaLevel: 0 });
  for (let y = 256; y < 768; y++) for (let x = 256; x < 768; x++) model.height.ensureTile((x / 256) | 0, (y / 256) | 0)[(y % 256) * 256 + (x % 256)] = 100;
  return model;
}

/** True distance to the nearest bank among shapes sampled finely (negative inside). */
export function trueDistance(shapes: { pts: Float64Array; hw: Float32Array }[], x: number, y: number): number {
  let best = Infinity;
  for (const s of shapes)
    for (let k = 1; k < s.hw.length; k++) {
      const ax = s.pts[2 * k - 2];
      const ay = s.pts[2 * k - 1];
      const dx = s.pts[2 * k] - ax;
      const dy = s.pts[2 * k + 1] - ay;
      // A lower bound for this segment's bank distance, including wide rivers.
      const bound = Math.max(Math.abs(ax - x) - Math.abs(dx), Math.abs(ay - y) - Math.abs(dy)) - Math.max(s.hw[k - 1], s.hw[k]);
      if (bound >= best) continue;
      const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / Math.max(1e-12, dx * dx + dy * dy)));
      const h = s.hw[k - 1] + f * (s.hw[k] - s.hw[k - 1]);
      best = Math.min(best, Math.hypot(x - ax - f * dx, y - ay - f * dy) - h);
    }
  return best;
}

export function network(seed: number) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const width = Math.exp(Math.log(0.04) + rnd() * Math.log(2 / 0.04));
  // a winding main river through (500, 500)
  const main: Vec2[] = [];
  let a = rnd() * Math.PI * 2;
  let x = 500 - Math.cos(a) * 8;
  let y = 500 - Math.sin(a) * 8;
  const step = 0.8 + rnd() * 2.5;
  for (let i = 0; i < 12; i++) {
    main.push([x, y]);
    a += (rnd() - 0.5) * 1.6;
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
  }
  const paths: Record<string, PathFeature> = { main: river('main', main, width) };
  const mc = riverCurve(main);
  // tributaries, as the river tool makes them: their last point moved onto the main river
  // (joins at least two cells apart along it: a cell keeps two rivers, see crowded joins below)
  const nt = 1 + Math.floor(rnd() * 3);
  const len0 = mc.reduce((a, q, i) => (i ? a + Math.hypot(q[0] - mc[i - 1][0], q[1] - mc[i - 1][1]) : 0), 0);
  const ts: number[] = [];
  for (let i = 0; i < nt; i++) {
    const t = 0.25 + rnd() * 0.5;
    if (ts.some((u) => Math.abs(u - t) * len0 < 2)) continue;
    ts.push(t);
    const n = nearestOnCurve(mc, mc[Math.floor(t * (mc.length - 1))]);
    const ang = rnd() * Math.PI * 2;
    const len = 2 + rnd() * 8;
    const pts: Vec2[] = [];
    const m = 3 + Math.floor(rnd() * 4);
    for (let k = 0; k < m; k++) {
      const f = 1 - k / (m - 1);
      pts.push([n.at[0] + Math.cos(ang) * len * f + (rnd() - 0.5) * len * 0.3 * f, n.at[1] + Math.sin(ang) * len * f + (rnd() - 0.5) * len * 0.3 * f]);
    }
    pts[pts.length - 1] = n.at;
    // (spikes sharper than a river is wide: see the test of them below)
    for (let k = pts.length - 2; k > 0; k--) if (Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]) < 0.6) pts.splice(k, 1);
    paths['t' + i] = river('t' + i, pts, width * (0.15 + rnd() * 0.7), { kind: 'path', id: 'main', t: n.t });
  }
  return { paths, rnd, width };
}

describe('rivers drawn close up', () => {
  it.each([0.004529924159365, 0.4, 3])('keeps a reported thin confluence covered with main width %f in either drawing order', (width) => {
    const model = new TerrainModel({ ...flatMap(3125, 5000), gridWidth: 2560, gridHeight: 4096, cellKm: 1.220703125, oceanFloor: 100 });
    const paths = thinConfluenceScene();
    paths.main = { ...paths.main, width };
    const field = new RiverField(model);
    field.sync(paths);
    const net = riverNet(paths);
    let gap = 0;
    for (const p of Object.values(paths)) {
      const shape = riverShape(p, paths, net, 0.002)!;
      for (let k = 1; k < shape.end; k++) gap = Math.max(gap, riverDistance(field.grid, shape.pts[k * 2], shape.pts[k * 2 + 1], 0.35 / 128, 1 / 128) * 128);
    }
    expect(gap).toBeLessThan(0.5);
    const reverse = new RiverField(model);
    reverse.sync({ tributary: paths.tributary });
    reverse.sync({ tributary: paths.tributary, main: paths.main });
    expect(reverse.grid.tiles).toEqual(field.grid.tiles);
    const snapshot = structuredClone({ paths, fields: RiverField.prepareSources(model, paths, new Set(['tributary-source'])) });
    expect(snapshot.fields).toHaveLength(1);
    expect(snapshot.fields[0].ids.sort()).toEqual(['main', 'tributary']);
    const prepared = new RiverField(model);
    prepared.sync({ main: snapshot.paths.main });
    registerPreparedRivers(snapshot.paths, snapshot.fields);
    prepared.sync(snapshot.paths);
    expect(prepared.grid.tiles).toEqual(field.grid.tiles);
    prepared.sync({ main: snapshot.paths.main });
    const mainOnly = new RiverField(model);
    mainOnly.sync({ main: snapshot.paths.main });
    expect(prepared.grid.tiles).toEqual(mainOnly.grid.tiles);
  });

  it('keeps both banks of a thin channel smooth where packed arcs meet', () => {
    const points: Vec2[] = [
      [500.262, 499.169], [500.201, 499.339], [500.142, 499.507], [500.073, 499.669],
      [500.041, 499.847], [500.011, 500.024], [500.017, 500.197], [500.025, 500.361],
      [500.060, 500.526], [500.103, 500.705], [500.179, 500.887],
    ];
    let error = 0, worst = '';
    for (const width of [0.024, 0.0528, 0.1]) for (const ox of [0, 0.25, 0.5, 0.75]) for (const oy of [0, 0.25, 0.5, 0.75]) {
      const p = { ...river('bend', points.map(([x, y]) => [x + ox, y + oy]), width), physicalWidth: true };
      const paths = { bend: p }, field = new RiverField(land());
      field.sync(paths);
      const shape = riverShape(p, paths, riverNet(paths), 0.002)!;
      for (let k = 1; k < shape.hw.length - 1; k++) {
        const dx = shape.pts[2 * k + 2] - shape.pts[2 * k - 2], dy = shape.pts[2 * k + 3] - shape.pts[2 * k - 1];
        const len = Math.hypot(dx, dy);
        for (const side of [-1, 1]) {
          const x = shape.pts[2 * k] - side * dy / len * shape.hw[k], y = shape.pts[2 * k + 1] + side * dx / len * shape.hw[k];
          const e = Math.abs(riverDistance(field.grid, x, y) - trueDistance([shape], x, y));
          if (e > error) { error = e; worst = `width=${width}, offset=${ox},${oy}, bank=${x},${y}`; }
        }
      }
    }
    // At most one pixel at 250 px/cell, including the rounded ends of packed arcs.
    expect(error, worst).toBeLessThan(0.004);
  });

  it('keeps a narrow C8 bend continuous between cell centres', () => {
    const points: Vec2[] = [
      [498.531, 501.133], [498.694, 501.184], [498.863, 501.210], [499.047, 501.199],
      [499.207, 501.171], [499.366, 501.124], [499.557, 501.045], [499.754, 500.936],
      [499.932, 500.805], [500.079, 500.668], [500.194, 500.546], [500.374, 500.392],
      [500.622, 500.438], [500.642, 500.612], [500.668, 500.793], [500.690, 500.975],
      [500.717, 501.157], [500.732, 501.340], [500.742, 501.522], [500.713, 501.692],
      [500.702, 501.856], [500.657, 502.008], [500.632, 502.162], [500.577, 502.304],
      [500.553, 502.452], [500.490, 502.745], [500.457, 502.896], [500.463, 503.052],
      [500.490, 503.209], [500.500, 503.369], [500.546, 503.521],
    ];
    const p = { ...river('bend', points, 0.024), physicalWidth: true, source: 'spring' };
    const bow = { ...river('bow', [[501, 501], [501.6, 500.6], [502, 501.4]], 0.02), physicalWidth: true, oxbow: true, source: 'spring' };
    const field = new RiverField(land());
    field.sync({ bend: p, bow });
    expect(Math.max(...riverCurve(points).map(([x, y]) => riverDistance(field.grid, x, y, 0.35 / 41, 1 / 41)))).toBeLessThan(0);
    const shapes = [p, bow].map((r) => riverShape(r, { bend: p, bow }, riverNet({ bend: p, bow }), 0.01)!);
    const errors: number[] = [];
    const c = riverCurve(points);
    for (let i = 1; i < c.length - 1; i++) {
      const dx = c[i + 1][0] - c[i - 1][0], dy = c[i + 1][1] - c[i - 1][1], len = Math.hypot(dx, dy);
      for (const side of [-1, 1]) {
        const x = c[i][0] - side * dy / len * p.width / 2, y = c[i][1] + side * dx / len * p.width / 2;
        const error = Math.abs(riverDistance(field.grid, x, y) - trueDistance(shapes, x, y));
        errors.push(error);
      }
    }
    // About one screen pixel at 250 px/cell: a coarse-grid tolerance must not become
    // several pixels of bank error when a narrow river is viewed close up.
    expect(Math.max(...errors)).toBeLessThan(0.004);
    field.sync({ bow });
    field.sync({ bow, bend: p });
    const fresh = new RiverField(land());
    fresh.sync({ bend: p, bow });
    expect(field.grid.tiles).toEqual(fresh.grid.tiles);
    const neighbour = { ...river('neighbour', [[498, 498], [505, 498]], 0.8), physicalWidth: true };
    const paths = { bend: p, bow, neighbour };
    const snapshot = structuredClone({ paths, fields: RiverField.prepareSources(land(), paths, new Set(['spring'])) });
    const merged = new RiverField(land());
    merged.sync({ neighbour: snapshot.paths.neighbour });
    registerPreparedRivers(snapshot.paths, snapshot.fields);
    merged.sync(snapshot.paths);
    fresh.sync(paths);
    expect(merged.grid.tiles).toEqual(fresh.grid.tiles);
  });

  it('keeps wide bends, tapered rivers and acute joins within the bank tolerance', () => {
    const faults: string[] = [];
    let checked = 0;
    for (const width of [2, 4, 8, 16]) for (const profile of ['even', 'taper', 'flow']) for (const radius of [1, 2]) {
      const paths = wideRiverScene(width, profile === 'taper', radius);
      if (profile === 'flow') paths.main = { ...paths.main, physicalWidth: true, flow: paths.main.points.map((_, i) => [100, 100, 20, 20, 400, 400, 100, 100][i % 8]) };
      const f = new RiverField(land());
      f.sync(paths);
      const net = riverNet(paths);
      const shapes = Object.values(paths).map((p) => riverShape(p, paths, net, 0.01)!);
      const check = (x: number, y: number, hw: number) => {
        const t = trueDistance(shapes, x, y);
        if (Math.abs(t) < Math.max(0.15, 0.1 * hw)) return;
        checked++;
        const d = riverDistance(f.grid, x, y);
        if (Math.sign(d) !== Math.sign(t) && faults.length < 20) faults.push(`width=${width}, profile=${profile}, radius=${radius}: (${x},${y}) true=${t}, drawn=${d}`);
      };
      for (const sh of shapes) {
        for (let k = 1; k < sh.hw.length - 1; k += 11) {
          const dx = sh.pts[2 * k + 2] - sh.pts[2 * k - 2];
          const dy = sh.pts[2 * k + 3] - sh.pts[2 * k - 1];
          const len = Math.hypot(dx, dy);
          for (let j = -12; j <= 12; j++) {
            const r = j / 10 * (sh.hw[k] + 0.3);
            check(sh.pts[2 * k] - dy / len * r, sh.pts[2 * k + 1] + dx / len * r, sh.hw[k]);
          }
        }
        // Rounded sources and mouths: normals alone do not check the ends of a river.
        for (const k of [0, sh.hw.length - 1]) for (let a = 0; a < 32; a++) for (const r of [0.5, 0.9, 1.1, 1.5])
          check(sh.pts[2 * k] + Math.cos(a * Math.PI / 16) * sh.hw[k] * r, sh.pts[2 * k + 1] + Math.sin(a * Math.PI / 16) * sh.hw[k] * r, sh.hw[k]);
      }
    }
    expect(checked).toBeGreaterThan(10000);
    expect(faults).toEqual([]);
  }, 120000);

  it('deepens monotonically across a wide bend, without steps between 0.02-cell samples', () => {
    let increase = 0;
    let jump = 0;
    for (const width of [4, 8, 16]) for (const radius of [1, 2]) {
      const { main } = wideRiverScene(width, false, radius);
      const paths = { main };
      const f = new RiverField(land());
      f.sync(paths);
      const sh = riverShape(main, paths, riverNet(paths), 0.01)!;
      for (const fraction of [0.2, 0.4, 0.6, 0.8]) {
        const k = Math.floor(fraction * (sh.hw.length - 1));
        const dx = sh.pts[2 * k + 2] - sh.pts[2 * k - 2];
        const dy = sh.pts[2 * k + 3] - sh.pts[2 * k - 1];
        const len = Math.hypot(dx, dy);
        for (const side of [-1, 1]) {
          let previous = Infinity;
          for (let r = sh.hw[k] + 0.2; r >= 0; r -= 0.02) {
            const d = riverDistance(f.grid, sh.pts[2 * k] - side * dy / len * r, sh.pts[2 * k + 1] + side * dx / len * r);
            if (Number.isFinite(previous)) {
              increase = Math.max(increase, d - previous);
              jump = Math.max(jump, Math.abs(d - previous));
            }
            previous = d;
          }
        }
      }
    }
    expect(increase).toBeLessThanOrEqual(0.0001);
    expect(jump).toBeLessThanOrEqual(0.05);
  }, 120000);

  it('draw no water outside rivers and no land inside them, over random networks', () => {
    let faults = 0;
    let checked = 0;
    const worst: string[] = [];
    const perSeed: string[] = [];
    const deep: string[] = [];
    for (let seed = 1; seed <= 40; seed++) {
      const { paths, rnd } = network(seed * 7919);
      const f = new RiverField(land());
      f.sync(paths);
      const net = riverNet(paths);
      const shapes = Object.values(paths).map((p) => riverShape(p, paths, net, 0.01)!);
      let bad = 0;
      for (let i = 0; i < 3000; i++) {
        // points near the rivers
        const sh = shapes[Math.floor(rnd() * shapes.length)];
        const k = Math.floor(rnd() * sh.hw.length);
        const r = sh.hw[k] + 0.6;
        const px = sh.pts[2 * k] + (rnd() * 2 - 1) * r;
        const py = sh.pts[2 * k + 1] + (rnd() * 2 - 1) * r;
        const t = trueDistance(shapes, px, py);
        const tol = Math.max(0.012, 0.12 * sh.hw[k]);
        if (Math.abs(t) < tol) continue;
        checked++;
        const d = riverDistance(f.grid, px, py);
        if (Math.sign(d) !== Math.sign(t)) {
          bad++;
          deep.push(`${(t / sh.hw[k]).toFixed(2)}hw/${t.toFixed(3)}/${d.toFixed(3)}@${seed * 7919}:${px.toFixed(3)},${py.toFixed(3)}`);
          if (worst.length < 5) worst.push(`seed ${seed * 7919}: (${px.toFixed(3)}, ${py.toFixed(3)}) true ${t.toFixed(4)} drawn ${d.toFixed(4)}`);
        }
      }
      faults += bad;
      if (bad) perSeed.push(`${seed * 7919}:${bad}`);
    }
    expect(checked).toBeGreaterThan(50000);
    expect(faults, deep.join(' ')).toBe(0);
  }, 120000);

  it('draw no water outside rivers where several join at one place', () => {
    let phantom = 0;
    for (let seed = 1; seed <= 20; seed++) {
      let st = seed * 104729;
      const rnd = () => ((st = (st * 16807) % 2147483647) / 2147483647);
      const w = 0.05 + rnd() * 0.5;
      const main = river('main', [
        [490, 500 + rnd()],
        [500, 500],
        [510, 500 + rnd()],
      ], w);
      const paths: Record<string, PathFeature> = { main };
      const mc = riverCurve(main.points);
      for (let i = 0; i < 4; i++) {
        const n = nearestOnCurve(mc, [500 + (rnd() - 0.5) * 0.6, 500]);
        const a = rnd() * Math.PI * 2;
        paths['t' + i] = river('t' + i, [[n.at[0] + Math.cos(a) * 5, n.at[1] + Math.sin(a) * 5], [n.at[0] + Math.cos(a) * 2, n.at[1] + Math.sin(a) * 2.5], n.at], w * (0.2 + rnd() * 0.6), { kind: 'path', id: 'main', t: n.t });
      }
      const f = new RiverField(land());
      f.sync(paths);
      const net = riverNet(paths);
      const shapes = Object.values(paths).map((p) => riverShape(p, paths, net, 0.01)!);
      for (let y = 497; y <= 503; y += 0.05)
        for (let x = 497; x <= 503; x += 0.05) {
          const t = trueDistance(shapes, x, y);
          if (t > Math.max(0.008, 0.1 * w) && riverDistance(f.grid, x, y) < 0) phantom++;
        }
    }
    expect(phantom).toBe(0);
  }, 120000);

  it('draw no water outside a river that doubles back sharper than it is wide', () => {
    let phantom = 0;
    for (const w of [0.05, 0.13, 0.4]) {
      const r = river('r', [
        [498, 503],
        [500, 500],
        [500.2, 499.9],
        [499.6, 498.8],
        [499.5, 496],
      ], w);
      const f = new RiverField(land());
      f.sync({ r });
      const shapes = [riverShape(r, { r }, riverNet({ r }), 0.01)!];
      for (let y = 495; y <= 504; y += 0.03)
        for (let x = 497; x <= 502; x += 0.03) if (trueDistance(shapes, x, y) > Math.max(0.012, 0.12 * w) && riverDistance(f.grid, x, y) < 0) phantom++;
    }
    expect(phantom).toBe(0);
  }, 120000);
});
