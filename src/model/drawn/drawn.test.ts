import { describe, expect, it } from 'vitest';
import { applyPatch, changeOf } from './changes';
import { clearField, coverField, coverSampler, groundField, readField, type Lattice } from './fields';
import { broadWay, nearestOn, wayOf } from './lines';
import { emptyDrawn, meets, type DrawnDoc, type DrawnLine, type Stamp } from './types';

const doc = (p: Partial<DrawnDoc> = {}): DrawnDoc => ({ ...emptyDrawn('test', 10000, 8000), ...p });
const grid = (x0: number, y0: number, step: number, n: number): Lattice => ({ x0, y0, step, nx: n, ny: n });
const ALL = { x0: 0, y0: 0, x1: 10000, y1: 8000 };
const stamp = (id: string, x: number): Stamp => ({ id, art: 'mountain', variant: 0, x, y: 1000, size: 300 });

describe('the ground of a drawn map', () => {
  const needs = { reach: 2000, riverFrom: 20 };
  const at = (d: DrawnDoc, x: number, y: number, step = 100) => {
    const g = grid(x - step * 4, y - step * 4, step, 9);
    return readField(groundField(d, g, needs), g, x, y);
  };
  const land = { id: 'a', kind: 'land' as const, r: 1000, pts: [[5000, 4000]] as [number, number][], rough: 0 };

  it('is land under a stroke and sea beside it', () => {
    expect(at(doc({ ground: [land] }), 5000, 4000)).toBeGreaterThan(0);
    expect(at(doc({ ground: [land] }), 7500, 4000)).toBeLessThan(0);
  });
  it('lets the later stroke lie over the earlier', () => {
    const lake = { ...land, id: 'b', kind: 'water' as const, r: 300 };
    expect(at(doc({ ground: [land, lake] }), 5000, 4000)).toBeLessThan(0);
    expect(at(doc({ ground: [lake, land] }), 5000, 4000)).toBeGreaterThan(0);
  });
  it('has its shore in the same place however near one looks', () => {
    const d = doc({ ground: [{ ...land, rough: 0.6 }] });
    const shore = (step: number) => {
      let a = 5000;
      let b = 7500;
      for (let i = 0; i < 30; i++) {
        const m = (a + b) / 2;
        if (at(d, m, 4000, step) > 0) a = m;
        else b = m;
      }
      return a;
    };
    // (nearer it has finer bends, but stays within a few of the coarser picture's points)
    expect(Math.abs(shore(40) - shore(5))).toBeLessThan(120);
  });
  it('reads scattered biome samples like the whole field across window edges', () => {
    const g = grid(4500, 3500, 13.7, 67);
    const d = doc({ cover: [
      { id: 'a', ring: true, pts: [[4600, 3500], [5430, 3720], [5180, 4380], [4400, 4500]], r: 300, biome: 'forest', density: 1 },
      { id: 'b', pts: [[4640, 3570], [5180, 4290]], r: 160, biome: 'steppe', density: 1 },
      { id: 'c', pts: [[5100, 4060]], r: 80, biome: null, density: 1 },
    ] });
    const all = coverField(d, g, () => 0.42);
    const sample = coverSampler(d, g, () => 0.42);
    for (let i = -1; i < 69; i += 0.5) for (let j = -1; j < 69; j += 2) {
      const x = g.x0 + g.step * i;
      const y = g.y0 + g.step * j;
      const shares = all.share.map((a) => readField(a, g, x, y));
      const most = Math.max(...shares);
      expect(sample(x, y)).toBe(most > 0.4 ? all.ids[shares.indexOf(most)] : undefined);
    }
  });

  it('rubs a biome out with an empty stroke', () => {
    const lay = { id: 'c', biome: 'pine', r: 800, pts: [[5000, 4000]] as [number, number][], density: 1 };
    const g = grid(4800, 3800, 50, 9);
    const share = (d: DrawnDoc) => coverField(d, g, () => 0.2).share.reduce((s, f) => s + readField(f, g, 5000, 4000), 0);
    expect(share(doc({ cover: [lay] }))).toBeGreaterThan(0.95);
    expect(share(doc({ cover: [lay, { ...lay, id: 'd', biome: null }] }))).toBeLessThan(0.05);
  });
});

describe('a great river from near by', () => {
  const river: DrawnLine = { id: 'r', kind: 'river', width: 2500, wind: 0.5, pts: [[0, 20000], [15000, 26000], [30000, 18000], [60000, 30000]] };
  const way = broadWay(river, { x0: 0, y0: 0, x1: 60000, y1: 40000 }, 1);
  const bank = (): [number, number] => {
    const run = way![0];
    const k = run.pts.length >> 1;
    const [a, b] = [run.pts[k - 1], run.pts[k + 1]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [run.pts[k][0] - ((b[1] - a[1]) / l) * 1250, run.pts[k][1] + ((b[0] - a[0]) / l) * 1250];
  };
  const [x, y] = bank();
  const win = { x0: x - 10, y0: y - 10, x1: x + 10, y1: y + 10 };

  it('is told by few points, and in the same place as by many', () => {
    const few = broadWay(river, win, 0.1)!;
    expect(few.reduce((s, r) => s + r.pts.length, 0)).toBeLessThan(6000);
    const g = grid(x - 10, y - 10, 0.5, 41);
    const away = (runs: { pts: [number, number][] }[]) => clearField(g, 50, runs.map((r) => ({ pts: r.pts, half: () => 1250 })));
    const [a, b] = [away(few), away(wayOf(river, win, 1)!)];
    for (let k = 0; k < a.length; k++) expect(Math.abs(a[k] - b[k])).toBeLessThan(0.1);
  });
  it('lies as far from each point when only the stretches near by are asked', () => {
    const g = grid(x - 10, y - 10, 0.5, 41);
    const { pts, t } = broadWay(river, win, 0.5)![0];
    const half = (i: number) => 300 + 950 * t[i];
    const all = clearField(g, 50, [{ pts, half }]);
    // (so short a line is asked whole)
    const each = clearField(g, 50, pts.slice(1).map((p, i) => ({ pts: [pts[i], p], half: (k: number) => half(i + k) })));
    expect([...all]).toEqual([...each]);
  });
});

describe('a drawn line', () => {
  const l: DrawnLine = { id: 'r', kind: 'river', width: 40, wind: 0.5, pts: [[1000, 1000], [4000, 2000], [6000, 1500], [9000, 5000]] };
  it('is told only where the window is', () => {
    expect(wayOf(l, { x0: 0, y0: 6000, x1: 500, y1: 7000 }, 10)).toBeNull();
    const near = wayOf(l, { x0: 3900, y0: 1900, x1: 4100, y1: 2100 }, 2)!;
    const far = wayOf(l, ALL, 2)!;
    const count = (runs: typeof near) => runs.reduce((s, r) => s + r.pts.length, 0);
    expect(count(near)).toBeGreaterThan(20);
    expect(count(near)).toBeLessThan(count(far) / 5);
  });
  it('is found near its way and not far from it', () => {
    expect(nearestOn(l, 4000, 2000, 10, 200)).not.toBeNull();
    expect(nearestOn(l, 4000, 6000, 10, 200)).toBeNull();
  });
});

describe('a change of a drawn map', () => {
  const g = (id: string, x: number) => ({ id, kind: 'land' as const, r: 200, pts: [[x, 1000]] as [number, number][], rough: 0 });
  const a = doc({ ground: [g('1', 1000), g('2', 3000), g('3', 5000)], stamps: { s: stamp('s', 2000), t: stamp('t', 8000) } });

  it('makes the copy what the map is', () => {
    const states: DrawnDoc[] = [
      { ...a, ground: [...a.ground, g('4', 7000)] },
      { ...a, ground: [a.ground[0], a.ground[2]] },
      { ...a, ground: [] },
      { ...a, stamps: { s: stamp('s', 2500), u: stamp('u', 100) } },
      { ...a, view: { ...a.view, style: 'atlas' }, base: 'land' },
    ];
    for (const b of states) expect(applyPatch(a, structuredClone(changeOf(a, b).patch))).toEqual(b);
  });
  it('tells where the picture is no longer true, and only there', () => {
    const c = changeOf(a, { ...a, stamps: { ...a.stamps, s: stamp('s', 4000) } });
    const dirty = (x: number) => c.boxes.some((q) => meets(q, { x0: x, y0: 900, x1: x + 1, y1: 901 }));
    expect([dirty(2000), dirty(4000), dirty(8000)]).toEqual([true, true, false]);
    expect(c.all).toBe(false);
    expect(changeOf(a, { ...a, labels: {} })).toMatchObject({ boxes: [], all: false });
  });
});
