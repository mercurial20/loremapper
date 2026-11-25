import { describe, expect, it } from 'vitest';
import { defaultPlanet, flatMap } from '../core/planet';
import type { PathFeature, Vec2 } from '../model/types';
import { TerrainModel } from './TerrainModel';
import { nearestOnCurve, riverCurve, riverNet, riverShape } from '../model/rivers';
import { isOpenWater } from './lakes';
import { keptOffset, keptWidth, packOffset, packWidth, riverDistance, RiverField, slopeBits, slopeOf, unpackOffset, unpackWidth } from './riverField';

const river = (id: string, points: Vec2[], extra: Partial<PathFeature> = {}): PathFeature => ({
  id,
  kind: 'river',
  points,
  width: 3,
  color: '#4f86ad',
  style: 'solid',
  taper: true,
  name: '',
  hidden: false,
  locked: false,
  ...extra,
});

/** Land at 100 m with the sea west of x = 300. */
function coast() {
  const model = new TerrainModel({ ...flatMap(100, 100, 'standard'), seaLevel: 0 });
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) model.height.ensureTile((x / 256) | 0, (y / 256) | 0)[(y % 256) * 256 + (x % 256)] = x < 300 ? -50 : 100;
  return model;
}

/** The river data of a cell (the nearest river's half width; 0 where no river is near). */
const at = (f: RiverField, x: number, y: number) => {
  const v = f.grid.get(x, y, 2);
  return v === 0 ? 0 : unpackWidth(v)[0];
};

/** A number that changes with anything in the field. */
function fieldHash(f: RiverField): string {
  let h = 2166136261;
  for (const k of [...f.grid.tiles.keys()].sort((a, b) => a - b)) {
    const t = new Uint32Array(f.grid.tiles.get(k)!.buffer);
    h = Math.imul(h ^ k, 16777619);
    for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t[i], 16777619);
  }
  return `${f.grid.tiles.size}:${h >>> 0}`;
}

/** Rivers wandering across one another near (500, 500): more than two of them near many a cell. */
function tangle(seed: number, maxWidth = 3) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const wander = (id: string): PathFeature => {
    const pts: Vec2[] = [];
    let x = 420 + rnd() * 160;
    let y = 420 + rnd() * 160;
    let a = rnd() * Math.PI * 2;
    for (let k = 0; k < 30; k++) {
      pts.push([x, y]);
      a += (rnd() - 0.5) * 0.9;
      x += Math.cos(a) * 4;
      y += Math.sin(a) * 4;
    }
    return river(id, pts, { width: 0.1 + rnd() * maxWidth });
  };
  return { rnd, wander };
}

describe('river field', () => {
  it('preserves sub-cell geometry when the same thin river is moved far from the origin', () => {
    const r = river('r', [[200.01, 100.17], [200.26, 100.32], [200.5, 100.39], [200.74, 100.42], [201, 100.56]], { width: 0.004, physicalWidth: true });
    const shifted = { ...r, points: r.points.map(([x, y]) => [x + 3000, y + 3000] as Vec2) };
    const a = riverShape(r, { r }, riverNet({ r }), 0.01, false)!;
    const b = riverShape(shifted, { r: shifted }, riverNet({ r: shifted }), 0.01, false)!;
    expect(b.pts.length).toBe(a.pts.length);
    // Fitting directions must not turn coordinate rounding into tiny bends.
    // Quantization belongs to local field offsets, after the fit.
    for (let i = 0; i < a.pts.length; i++) expect(Math.abs(b.pts[i] - 3000 - a.pts[i])).toBeLessThan(1e-7);
  });

  it('keeps the channel leaving an upstream lake when its mouth approaches the next lake', () => {
    const r = river('r', [[500, 510], [500, 507], [500, 504], [500, 502], [500, 500]], { width: 0.006, physicalWidth: true, outlet: { kind: 'water' } });
    const water = (_x: number, y: number) => y > 501 && y < 509 || y < 499.5;
    const shape = riverShape(r, { r }, riverNet({ r }), 0.01, true, water)!;
    // This dry reach is part of the input course, independently of what riverShape
    // chooses to retain: sampling only its result would miss a truncated outlet.
    expect(shape.pts[shape.end * 2 + 1]).toBeCloseTo(500, 4);
    expect(shape.pts.at(-1)).toBeLessThan(499.5);
  });

  it('uses the continuing lake reach instead of drawing a second inlet', () => {
    const inlet = river('inlet', [[500, 510], [500, 505], [500, 500.4]], { source: 's', width: 0.006, physicalWidth: true, outlet: { kind: 'water' } });
    const across = river('across', [[500, 500.4], [499.7, 499], [499.7, 495]], { source: 's', width: 0.006, physicalWidth: true, outlet: { kind: 'water' } });
    const paths = { inlet, across };
    const water = (_x: number, y: number) => y < 500;
    const shape = riverShape(inlet, paths, riverNet(paths), 0.01, true, water)!;
    expect(shape.hw.length).toBe(shape.end + 1);
    expect(Array.from(shape.pts.slice(-2))).toEqual(inlet.points.at(-1));
    // Hiding the continuation makes this a terminal inlet again.
    const hidden = { inlet, across: { ...across, hidden: true } };
    const terminal = riverShape(inlet, hidden, riverNet(hidden), 0.01, true, water)!;
    expect(terminal.hw.length).toBeGreaterThan(terminal.end + 1);
  });

  it('bridges the dry gap between a simulated lake entry and its smoothed shore', () => {
    const r = river('r', [[500, 510], [500, 505], [500, 500.4]], { width: 0.006, physicalWidth: true, outlet: { kind: 'water' } });
    const water = (_x: number, y: number) => y < 500 && y > 499.5;
    const shape = riverShape(r, { r }, riverNet({ r }), 0.01, true, water)!;
    expect(shape.hw.length).toBeGreaterThan(shape.end + 1);
    expect(water(shape.pts.at(-2)!, shape.pts.at(-1)!)).toBe(true);
    let entered = false;
    for (let i = shape.end + 1; i < shape.hw.length; i++) {
      const wet = water(shape.pts[2 * i], shape.pts[2 * i + 1]);
      if (entered) expect(wet).toBe(true);
      entered ||= wet;
    }
  });

  it.each([0.024, 2])('does not extend a mouth across the opposite bank of a narrow lake (width %s)', (width) => {
    const r = river('r', [[510, 510], [504, 503], [500.4, 501], [500, 500]], { width, taper: false, physicalWidth: true, outlet: { kind: 'water' } });
    const water = (x: number, y: number) => Math.hypot(x - 500, y - 500) < 0.25;
    const shape = riverShape(r, { r }, riverNet({ r }), 0.02, true, water)!;
    expect(water(shape.pts.at(-2)!, shape.pts.at(-1)!)).toBe(true);
    expect(shape.hw.length).toBe(shape.end + 1);
  });

  it('refreshes a mouth when the opposite bank moves without changing the river', () => {
    const model = coast();
    const r = river('r', [[500.5, 510], [500.5, 505], [500.5, 499.3]], { width: 0.024, physicalWidth: true, outlet: { kind: 'water' } });
    const tile = model.height.ensureTile(1, 1);
    for (let y = 497; y <= 500; y++) for (let x = 499; x <= 501; x++) tile[(y - 256) * 256 + x - 256] = -100;
    const f = new RiverField(model);
    f.sync({ r });
    expect(riverDistance(f.grid, 500.5, 499.7)).toBeLessThan(0);
    for (let y = 497; y <= 499; y++) for (let x = 499; x <= 501; x++) tile[(y - 256) * 256 + x - 256] = 100;
    model.changed('height', null);
    f.sync({ r });
    expect(isOpenWater(model, 500.5, 500.5)).toBe(true);
    expect(riverDistance(f.grid, 500.5, 499.7)).toBeGreaterThan(0.1);
    const fresh = new RiverField(model);
    fresh.sync({ r });
    expect(fieldHash(f)).toBe(fieldHash(fresh));
  });

  it('keeps a dry connection between two pools when the final endpoint is submerged', () => {
    const r = river('r', [[500, 503], [500, 501.5], [500, 500]], { width: 0.006, physicalWidth: true, outlet: { kind: 'water' } });
    const water = (_x: number, y: number) => (y < 502 && y > 501.3) || y < 500.3;
    const shape = riverShape(r, { r }, riverNet({ r }), 0.01, true, water)!;
    expect(Array.from(shape.pts.slice(-2))).toEqual(r.points.at(-1));
    expect(shape.hw.length).toBe(shape.end + 1);
  });

  it('ends the mouth inside its receiving water before a final bend returns to land', () => {
    const r = river('r', [[510, 510], [504, 503], [500.4, 501], [500, 500], [500.8, 499.7]], { width: 0.024, physicalWidth: true, outlet: { kind: 'water' } });
    const water = (x: number, y: number) => Math.hypot(x - 500, y - 500) < 0.5;
    const shape = riverShape(r, { r }, riverNet({ r }), 0.01, true, water)!;
    const end: Vec2 = [shape.pts[shape.end * 2], shape.pts[shape.end * 2 + 1]];
    expect(water(...end)).toBe(true);
    expect(Math.hypot(end[0] - 500.8, end[1] - 499.7)).toBeGreaterThan(0.5);
    for (let i = shape.end + 1; i < shape.hw.length; i++) expect(water(shape.pts[2 * i], shape.pts[2 * i + 1])).toBe(true);
  });

  it('does not paint a landward tail after a bend at the coast', () => {
    const model = coast();
    // A small bay surrounded by land: continuing straight leaves water again.
    model.height.ensureTile(1, 1)[244 * 256 + 244] = -100;
    const r = river('r', [[510, 510], [504, 503], [500.9, 501.5], [500.5, 500.5]], { width: 0.024, taper: false, physicalWidth: true, outlet: { kind: 'water' } });
    const f = new RiverField(model);
    f.sync({ r });
    const curve = riverShape(r, { r }, riverNet({ r }), 0.02, false)!;
    // The known river remains visible, but the extra straight stroke must not cross dry land.
    for (let i = 0; i < curve.hw.length; i++) if (!isOpenWater(model, curve.pts[2 * i], curve.pts[2 * i + 1]))
      expect(riverDistance(f.grid, curve.pts[2 * i], curve.pts[2 * i + 1], 0.01)).toBeLessThan(0.025);
    const open = riverShape(r, { r }, riverNet({ r }), 0.02)!;
    const tail = Array.from({ length: open.hw.length - open.end - 1 }, (_, j) => [open.pts[2 * (open.end + j + 1)], open.pts[2 * (open.end + j + 1) + 1]] as Vec2)
      .filter(([x, y]) => !isOpenWater(model, x, y) && nearestOnCurve(riverCurve(r.points), [x, y]).d > 0.2);
    expect(tail.length).toBeGreaterThan(0);
    for (const [x, y] of tail) expect(riverDistance(f.grid, x, y)).toBeGreaterThan(0.01);
  });

  it('keeps a user river visible below the secondary-river threshold', () => {
    const f = new RiverField(coast());
    const a = river('a', [[400, 500.5], [600, 500.5]], { width: 0.004, taper: false, physicalWidth: true });
    f.sync({ a });
    expect(f.grid.get(500, 500, 2)).toBeGreaterThan(0);
    expect(riverDistance(f.grid, 500, 500.5, 0.7, 1)).toBeLessThan(0);
    f.sync({ a: { ...a, lesser: true } });
    expect(f.grid.get(500, 500, 2)).toBeLessThan(0);
    expect(riverDistance(f.grid, 500, 500.5, 0.7, 1)).toBe(1e6);
    expect(riverDistance(f.grid, 500, 500.5, 0.0007, 0.001)).toBeLessThan(0);
    // An older river has the same visibility as before, without a migration of its data.
    f.sync({ a: { ...a, physicalWidth: undefined } });
    expect(riverDistance(f.grid, 500, 500.5, 0.7, 1)).toBe(1e6);
    f.sync({});
    expect(f.grid.tiles.size).toBe(0);
  });

  it('keeps both visibility flags when an overlapping river is changed or removed', () => {
    const a = river('a', [[400, 500], [600, 500]], { width: 0.02, taper: false, physicalWidth: true });
    const b = river('b', [[400, 502], [600, 502]], { width: 0.01, taper: false, physicalWidth: true, lesser: true });
    const f = new RiverField(coast());
    f.sync({ a, b });
    f.sync({ b });
    const fresh = new RiverField(coast());
    fresh.sync({ b });
    expect(fieldHash(f)).toBe(fieldHash(fresh));
    f.sync({ b, a });
    fresh.sync({ a, b });
    expect(fieldHash(f)).toBe(fieldHash(fresh));
  });

  it('draws again only what changed', () => {
    const f = new RiverField(coast());
    const a = river('a', [
      [400, 200],
      [600, 200],
    ]);
    const b = river('b', [
      [400, 600],
      [600, 600],
    ]);
    expect(f.sync({ a, b })).not.toBeNull();
    expect(at(f, 500, 200)).not.toBe(0);
    expect(at(f, 500, 600)).not.toBe(0);
    // nothing changed: nothing drawn
    expect(f.sync({ a, b })).toBeNull();
    // a moved: only around a
    const a2 = { ...a, points: [[400, 260], [600, 260]] as Vec2[] };
    const r = f.sync({ a: a2, b })!;
    expect(r.y1).toBeLessThan(400);
    expect(at(f, 500, 200)).toBe(0);
    expect(at(f, 500, 260)).not.toBe(0);
    expect(at(f, 500, 600)).not.toBe(0);
    // a removed: nothing of it stays
    f.sync({ b });
    expect(at(f, 500, 260)).toBe(0);
  });

  it.each([3, 16])('comes out the same however its rivers came to be drawn (widths up to %s)', (maxWidth) => {
    const { rnd, wander } = tangle(7, maxWidth);
    let paths: Record<string, PathFeature> = {};
    for (let i = 0; i < 40; i++) paths[`r${i}`] = wander(`r${i}`);
    const f = new RiverField(coast());
    f.sync(paths);
    // rivers removed, drawn anew and moved, one after another
    for (let i = 0; i < 12; i++) {
      const id = `r${Math.floor(rnd() * 40)}`;
      const next = { ...paths };
      if (i % 3 === 0) delete next[id];
      else if (i % 3 === 1 || !next[id]) next[id] = wander(id);
      else next[id] = { ...next[id], points: next[id].points.map(([x, y]) => [x + 1.3, y - 0.7] as Vec2) };
      paths = next;
      expect(f.sync(paths)).not.toBeNull();
    }
    const fresh = new RiverField(coast());
    fresh.sync(paths);
    expect(fieldHash(f)).toBe(fieldHash(fresh));
    // and nothing is left of rivers that are gone
    f.sync({});
    expect(f.grid.tiles.size).toBe(0);
  });

  it('draws a map\'s rivers a few at a time when asked to, and the same in the end', async () => {
    const { wander } = tangle(11);
    const paths: Record<string, PathFeature> = {};
    for (let i = 0; i < 6; i++) paths[`r${i}`] = wander(`r${i}`);
    const whole = new RiverField(coast());
    whole.sync(paths);
    const f = new RiverField(coast());
    let shown = 0;
    f.onDrawn = () => shown++;
    // (one river at a stretch)
    f.sliceMs = 0;
    expect(f.sync(paths)).not.toBeNull();
    // the widest is drawn at once, the others wait their turn
    const widest = Object.values(paths).reduce((a, b) => (b.width > a.width ? b : a));
    expect(at(f, Math.floor(widest.points[15][0]), Math.floor(widest.points[15][1]))).not.toBe(0);
    expect(fieldHash(f)).not.toBe(fieldHash(whole));
    // (the rest are drawn in their turns: waited for, however busy the machine)
    for (let i = 0; i < 200 && fieldHash(f) !== fieldHash(whole); i++) await new Promise((r) => setTimeout(r, 20));
    expect(shown).toBeGreaterThan(0);
    expect(fieldHash(f)).toBe(fieldHash(whole));
    // all at once, when a picture of the whole map is wanted
    const g = new RiverField(coast());
    g.onDrawn = () => {};
    g.sliceMs = 0;
    g.sync(paths);
    expect(g.flush()).not.toBeNull();
    expect(fieldHash(g)).toBe(fieldHash(whole));
    g.dispose();
  });

  it('draws a river across the edge where a planet wraps round, and again when it moves', () => {
    const planet = () => new TerrainModel(defaultPlanet());
    const W = planet().W;
    // (x runs on past the map's width: the river is one line across the edge)
    const across = river('a', [[W - 30, 500], [W - 10, 504], [W + 12, 498], [W + 30, 503]], { width: 1.2 });
    const other = river('b', [[W - 20, 520], [W - 6, 500], [W + 8, 480]], { width: 0.6 });
    const f = new RiverField(planet());
    f.sync({ a: across, b: other });
    expect(at(f, W - 20, 501)).not.toBe(0);
    expect(at(f, 20, 500)).not.toBe(0);
    const moved = { ...across, points: across.points.map(([x, y]) => [x + 3, y + 40] as Vec2) };
    f.sync({ a: moved, b: other });
    expect(at(f, 20, 500)).toBe(0);
    expect(at(f, 20, 540)).not.toBe(0);
    const fresh = new RiverField(planet());
    fresh.sync({ a: moved, b: other });
    expect(fieldHash(f)).toBe(fieldHash(fresh));
  });

  it('opens a mouth only while it meets water', () => {
    const model = coast();
    const f = new RiverField(model);
    const r = river('r', [
      [600, 500],
      [301, 500],
    ], { outlet: { kind: 'water' } });
    f.sync({ r });
    const open = Math.abs(at(f, 303, 500));
    // the sea filled in: the same river's mouth no longer opens
    for (let y = 0; y < 1024; y++) for (let x = 0; x < 300; x++) model.height.ensureTile((x / 256) | 0, (y / 256) | 0)[(y % 256) * 256 + (x % 256)] = 100;
    expect(f.sync({ r })).not.toBeNull();
    expect(Math.abs(at(f, 303, 500))).toBeLessThan(open);
  });

  it('runs a thin tributary on into its river, without a gap at the join', () => {
    const f = new RiverField(coast());
    const main = river('main', [
      [400, 500],
      [500, 500],
      [600, 500],
    ], { width: 1.2, taper: false });
    // a tributary a tenth of a cell wide, joining from the north
    const trib = river('trib', [
      [500.3, 470],
      [499.6, 485],
      [500, 500],
    ], { width: 0.1, taper: false, outlet: { kind: 'path', id: 'main', t: 0.5 } });
    const paths = { main, trib };
    f.sync(paths);
    // along the tributary's line down to the main river's bank (at y = 499.4) it is water all the way
    const shape = riverShape(trib, paths, riverNet(paths), 0.05)!;
    let checked = 0;
    for (let k = 0; k < shape.hw.length; k++) {
      const [x, y] = [shape.pts[2 * k], shape.pts[2 * k + 1]];
      if (y < 490 || y > 499.4) continue;
      expect(riverDistance(f.grid, x, y)).toBeLessThan(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
    // and it ends in the main river: nothing pokes out of its far bank
    for (let x = 499.6; x <= 500.4; x += 0.05) expect(riverDistance(f.grid, x, 500.75)).toBeGreaterThan(0);
    // the main river keeps its bank beside the join: no notch
    for (let x = 497; x <= 503; x += 0.25) expect(riverDistance(f.grid, x, 500.55)).toBeLessThan(0);
    for (let x = 497; x <= 503; x += 0.25) expect(riverDistance(f.grid, x, 500.7)).toBeGreaterThan(0);
  });

  it('follows a river thinner than a cell round a tight bend', () => {
    const f = new RiverField(coast());
    // a half circle of radius 2 cells, a river 0.1 cells wide
    const pts: Vec2[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = Math.PI + (i / 12) * Math.PI;
      pts.push([500 + 2 * Math.cos(a), 500 + 2 * Math.sin(a)]);
    }
    f.sync({ r: river('r', pts, { width: 0.1, taper: false }) });
    let worstIn = -Infinity;
    let worstOut = Infinity;
    for (let i = 1; i < 60; i++) {
      const a = Math.PI + (i / 60) * Math.PI;
      // on the river's line: water; a third of a cell beside it, either side: land
      worstIn = Math.max(worstIn, riverDistance(f.grid, 500 + 2 * Math.cos(a), 500 + 2 * Math.sin(a)));
      for (const dr of [-0.15, 0.15]) worstOut = Math.min(worstOut, riverDistance(f.grid, 500 + (2 + dr) * Math.cos(a), 500 + (2 + dr) * Math.sin(a)));
    }
    expect(worstIn).toBeLessThan(0);
    expect(worstOut).toBeGreaterThan(0);
  });

  it('draws winding rivers of any width where they are, and nowhere else', () => {
    // the true distance to a river's bank: to its centre line, less its half width there
    const trueDist = (shape: { pts: Float64Array; hw: Float32Array }, x: number, y: number) => {
      let best = Infinity;
      const n = shape.hw.length;
      for (let k = 1; k < n; k++) {
        const ax = shape.pts[2 * k - 2], ay = shape.pts[2 * k - 1], bx = shape.pts[2 * k], by = shape.pts[2 * k + 1];
        const dx = bx - ax, dy = by - ay;
        const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / Math.max(1e-12, dx * dx + dy * dy)));
        const h = shape.hw[k - 1] + f * (shape.hw[k] - shape.hw[k - 1]);
        best = Math.min(best, Math.hypot(x - ax - f * dx, y - ay - f * dy) - h);
      }
      return best;
    };
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const width of [0.1, 0.4, 1.5, 6]) {
      const f = new RiverField(coast());
      // a meandering river, about 12 cells of it, bends tighter for thin rivers as drawn close up
      const pts: Vec2[] = [];
      let a = 0;
      for (let i = 0; i <= 10; i++) {
        pts.push([500 + i * 1.6 * Math.max(1, width / 1.5), 500 + Math.sin(a) * 2.2 * Math.max(1, width / 1.5)]);
        a += 0.9 + rnd() * 0.6;
      }
      const r = river('r', pts, { width, taper: false });
      f.sync({ r });
      const shape = riverShape(r, { r }, riverNet({ r }), 0.02)!;
      // the band at the bank where water and land may differ: a little of the width, or a 25th of a cell
      const tol = Math.max(0.04, 0.06 * width);
      let wrong = 0;
      let checked = 0;
      const span = 20 * Math.max(1, width / 1.5);
      for (let i = 0; i < 6000; i++) {
        const x = 499 + rnd() * span;
        const y = 494 + rnd() * 12 * Math.max(1, width / 1.5);
        const t = trueDist(shape, x, y);
        if (Math.abs(t) < tol || t > 3) continue;
        checked++;
        if (Math.sign(riverDistance(f.grid, x, y)) !== Math.sign(t)) wrong++;
      }
      expect(checked).toBeGreaterThan(1000);
      expect(wrong / checked).toBeLessThan(0.002);
    }
  });

  it('ends a tributary joining at a slant inside its river', () => {
    const f = new RiverField(coast());
    const main = river('main', [
      [400, 500],
      [500, 500],
      [600, 500],
    ], { width: 0.6, taper: false });
    const trib = river('trib', [
      [490, 490],
      [495, 495],
      [500, 500],
    ], { width: 0.08, taper: false, outlet: { kind: 'path', id: 'main', t: 0.5 } });
    f.sync({ main, trib });
    // beyond the main river's far bank (y > 500.3), on the tributary's line carried on: land
    for (let s2 = 0.45; s2 <= 1.4; s2 += 0.05) expect(riverDistance(f.grid, 500 + s2, 500 + s2)).toBeGreaterThan(0);
  });

  it('packs widths, curvatures and offsets into numbers a float keeps exactly, and back', () => {
    for (const hw of [0.001, 0.05, 0.3, 1, 7.5, 60])
      for (const k of [-16, -4, -0.7, 0, 0.002, 1.3, 16]) {
        const v = packWidth(hw, k);
        expect(v).toBeGreaterThan(0);
        expect(Number.isInteger(v) && v < 2 ** 24).toBe(true);
        const [h, kk] = unpackWidth(Math.fround(v));
        expect(Math.abs(h / Math.max(hw, 1 / 1024) - 1)).toBeLessThan(0.003);
        expect(Math.abs(kk - k)).toBeLessThan(0.005);
      }
    // (what the field reads back of a width and an offset, worked out without packing them)
    for (const hw of [0.0001, 0.001, 0.0437, 0.3, 1, 7.5, 60, 300]) expect(keptWidth(hw)).toBe(unpackWidth(packWidth(hw, 0))[0]);
    for (const off of [-40, -31.9, -2.3, -0.0004, 0, 0.71, 12.34567, 31.9, 40]) expect(keptOffset(off)).toBe(unpackOffset(packOffset(off, 0))[0]);
    for (const off of [-31.9, -2.3, -0.0004, 0, 0.71, 31.9])
      for (const r of [0, 0.03, 0.5, 0.999, 1])
        for (const bits of [0, 3, 7]) {
          const v = packOffset(off, r, bits);
          expect(Number.isInteger(v) && v >= 0 && v < 2 ** 24).toBe(true);
          const [o, rr, bb] = unpackOffset(Math.fround(v));
          expect(Math.abs(o - off)).toBeLessThanOrEqual(0.5 / 1024 + 1e-9);
          // a reach is kept rounded down (never further than it was)
          expect(rr).toBeLessThanOrEqual(r + 1e-9);
          expect(r - rr).toBeLessThan(1 / 31 + 1e-9);
          expect(bb).toBe(bits);
        }
    expect(slopeOf(slopeBits(0))).toBe(0);
    for (const rel of [-8, -2, -0.5, 0.01, 0.3, 2, 8]) expect(Math.abs(slopeOf(slopeBits(rel)) - rel)).toBeLessThanOrEqual(Math.max(0.004, 0.15 * Math.abs(rel)));
  });

});
