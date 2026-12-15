import { describe, expect, it } from 'vitest';
import { applyPatch, changeOf } from './changes';
import { coverField, groundField, readField, type Lattice } from './fields';
import { wayOf, nearestOn } from './lines';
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
  it('rubs a biome out with an empty stroke', () => {
    const lay = { id: 'c', biome: 'pine', r: 800, pts: [[5000, 4000]] as [number, number][], density: 1 };
    const g = grid(4800, 3800, 50, 9);
    const share = (d: DrawnDoc) => coverField(d, g, () => 0.2).share.reduce((s, f) => s + readField(f, g, 5000, 4000), 0);
    expect(share(doc({ cover: [lay] }))).toBeGreaterThan(0.95);
    expect(share(doc({ cover: [lay, { ...lay, id: 'd', biome: null }] }))).toBeLessThan(0.05);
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
